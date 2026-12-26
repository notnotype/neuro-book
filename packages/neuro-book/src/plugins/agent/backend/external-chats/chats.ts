/**
 * 外部对话（docs/specs/agent/external-sessions.md）：编排层按每场对话的 `runtime`（`"codex"` 或 `"antigravity"`）分发给各自的官方引擎驱动，
 * 两个引擎的子进程按需独立起停、满 10 分钟空闲各自关闭、互不串流。
 *
 * - 一轮从 `send` 开始，在 `#finish` 结束，只有这两处改 `running`。`Turn` 对象就是这一轮的身份：每个异步步骤回来都先核对
 *   `live.turn === turn`，停止、崩溃已经收掉的那一轮，晚到的结果不起作用。
 * - 凭据（`credentials`）按会话每次开或续重新发，所属引擎进程没了或对话删除时一起作废。
 */

import {randomBytes} from "node:crypto";
import {homedir} from "node:os";

import type {RuntimeClock} from "@notnotype/nb-runtime/lifecycle";

import {CHAT_PAGE_BYTES, CHAT_TITLE_LIMIT} from "../../shared/external-chats";
import type {ApprovalOutcome, ChatEvent, ChatFailure, ChatItem, ChatRecordItem, CodexCatalog, CodexOverview, ExternalRuntime, RuntimePick, TurnOutcome} from "../../shared/external-chats";
import type {ExternalCallResult} from "../../shared/contracts";
import {headOf} from "../external/text";
import {AntigravityAcpDriver} from "./antigravity-driver";
import {bounded, CodexRuntimeDriver, TOOL_TEXT_BYTES} from "./codex";
import type {ExternalRuntimeDriver, TurnSink} from "./driver";
import {createChat, loadChats, pickPatch} from "./store";
import type {ChatHeader, ChatRecord} from "./store";

/** 某个引擎没有一场在跑满这么久就关掉它的进程。 */
export const IDLE_MS = 10 * 60_000;
/** 请引擎中断后等多久；还没收口就按已停止记下。 */
export const STOP_WAIT_MS = 10_000;
/** 增量攒多久写一条。 */
const FLUSH_MS = 100;
const TITLE_FROM_TEXT = 40;
const NO_PICK: RuntimePick = {model: null, effort: null};

export type Report = (code: string, message: string, data?: Readonly<Record<string, unknown>>) => void;

export interface ExternalChatsOptions {
    /** 对话目录的父目录。 */
    readonly root: string;
    readonly clock: RuntimeClock;
    readonly env: NodeJS.ProcessEnv;
    /** 设置里写的 Codex 可执行文件，没写为空串。 */
    readonly executable: () => string;
    /** 设置里 Codex 新对话默认用的模型与思考等级。 */
    readonly defaults: () => RuntimePick;
    /** 设置里写的 Antigravity（`agy`）可执行文件，没写为空串。 */
    readonly antigravityExecutable?: () => string;
    /** 设置里 Antigravity 新对话默认用的模型与思考等级。 */
    readonly antigravityDefaults?: () => RuntimePick;
    /** NeuroBook 的 MCP 入口此刻的地址；服务端还没在听时为 null。 */
    readonly endpoint: () => string | null;
    readonly toolTimeoutSeconds: number;
    /** 已登记作品的 id → 短名。 */
    readonly projectNames: () => Promise<ReadonlyMap<string, string>>;
    /** 已登记作品的目录；作品已移出书架、登记表读不了时为 null。 */
    readonly projectPath: (project: string) => Promise<string | null>;
    /** 撤下这场对话在等的审批。 */
    readonly cancelApprovals: (chat: string) => void;
    readonly waiting: (chat: string) => boolean;
    readonly report: Report;
}

interface PendingMcpCall {
    readonly item: string;
    readonly toolName: string;
}

interface Turn {
    stopping: boolean;
    cancelTimer: () => void;
    /** 已经由自己的 MCP 写下结果的条目：引擎随后报的同一个结果不再写。 */
    readonly answered: Set<string>;
    /** 引擎侧已发出 `tool-started`、尚未配对到 MCP 请求的在途 NeuroBook 工具调用（供不带 `_meta.callId` 的客户端如 `agy` 配对）。 */
    readonly pendingMcpCalls: PendingMcpCall[];
}

interface Live {
    readonly record: ChatRecord;
    turn: Turn | null;
    /** 正在写收口（可能要先问一次限额何时恢复）：这时还不收新的话，免得新一轮的状态被这次收口盖掉。 */
    closing: boolean;
    /** 攒着还没写的增量；同一刻只有一段在说。 */
    pending: {readonly type: "text" | "thinking"; readonly item: string; delta: string} | null;
    cancelFlush: () => void;
}

interface CredentialEntry {
    readonly chatId: string;
    readonly runtime: ExternalRuntime;
    readonly client: string;
}

type Refusal<Code extends string> = {readonly ok: false; readonly code: Code};
type Done<Code extends string> = {readonly ok: true} | Refusal<Code>;

const NOT_FOUND = {ok: false, code: "not-found"} as const;
const DONE = {ok: true} as const;

export class ExternalChats {
    readonly #live = new Map<string, Live>();
    readonly #credentials = new Map<string, CredentialEntry>();
    readonly #changed = new Set<() => void>();
    readonly #log = new Map<string, Set<(item: ChatRecordItem) => void>>();
    readonly #drivers: ReadonlyMap<ExternalRuntime, ExternalRuntimeDriver>;
    #stopped: Promise<void> | null = null;

    private constructor(private readonly options: ExternalChatsOptions) {
        const hasBusyFor = (runtime: ExternalRuntime): boolean => [...this.#live.values()].some((live) => live.record.header.runtime === runtime && busy(live));
        const codex = new CodexRuntimeDriver({
            clock: options.clock,
            env: options.env,
            idleMs: IDLE_MS,
            executable: options.executable,
            hasBusyChats: () => hasBusyFor("codex"),
            onProcessLost: (activeChatIds) => this.#onDriverLost("codex", activeChatIds),
            report: options.report,
        });
        const antigravity = new AntigravityAcpDriver({
            clock: options.clock,
            env: options.env,
            idleMs: IDLE_MS,
            executable: options.antigravityExecutable ?? (() => ""),
            hasBusyChats: () => hasBusyFor("antigravity"),
            onProcessLost: (activeChatIds) => this.#onDriverLost("antigravity", activeChatIds),
            report: options.report,
        });
        this.#drivers = new Map<ExternalRuntime, ExternalRuntimeDriver>([
            ["codex", codex],
            ["antigravity", antigravity],
        ]);
    }

    /** 读出全部对话；上次运行在一轮中间没了的，补记中断。 */
    static async open(options: ExternalChatsOptions): Promise<ExternalChats> {
        const chats = new ExternalChats(options);
        for (const record of await loadChats(options.root, options.report)) {
            const live = chats.#add(record);
            if (!record.header.running) continue;
            await record.events();
            await chats.#finish(live, "interrupted");
        }
        return chats;
    }

    get stopping(): boolean {
        return this.#stopped !== null;
    }

    #driver(runtime: ExternalRuntime = "codex"): ExternalRuntimeDriver {
        return this.#drivers.get(runtime) ?? this.#drivers.get("codex")!;
    }

    #defaults(runtime: ExternalRuntime): RuntimePick {
        if (runtime === "antigravity") return this.options.antigravityDefaults?.() ?? NO_PICK;
        return this.options.defaults();
    }

    // ─── 列表与管理 ─────────────────────────────────────────────────────

    async list(): Promise<ChatItem[]> {
        const names = await this.options.projectNames();
        return [...this.#live.values()].map(({record: {header}}) => ({
            id: header.id,
            runtime: header.runtime,
            title: header.title,
            project: header.project === null ? null : {id: header.project, name: names.get(header.project) ?? null},
            ...(header.caller === undefined ? {} : {caller: header.caller}),
            running: header.running,
            waiting: this.options.waiting(header.id),
            outcome: header.outcome,
            unread: header.finished > header.seen,
            archived: header.archived,
            updatedAt: header.updatedAt,
            pick: pickOf(header),
        }));
    }

    /** `project` 是已登记作品的 id。 */
    async create(project: string | null, pick: RuntimePick = NO_PICK, runtime: ExternalRuntime = "codex"): Promise<string> {
        const record = createChat(this.options.root, {project, runtime, pick, now: this.options.clock.now()}, this.options.report);
        this.#add(record);
        await record.flush();
        this.#notify();
        return record.header.id;
    }

    async rename(chat: string, title: string): Promise<Done<"not-found" | "invalid-title">> {
        const live = this.#live.get(chat);
        if (live === undefined) return NOT_FOUND;
        const trimmed = title.trim();
        if (trimmed === "" || trimmed.length > CHAT_TITLE_LIMIT) return {ok: false, code: "invalid-title"};
        return this.#update(live, {title: trimmed});
    }

    /** 在跑的那一轮不受影响：模型与思考等级随下一句话交给外部引擎。 */
    async configure(chat: string, pick: RuntimePick): Promise<Done<"not-found">> {
        const live = this.#live.get(chat);
        return live === undefined ? NOT_FOUND : this.#update(live, pickPatch(pick));
    }

    async archive(chat: string, archived: boolean): Promise<Done<"not-found" | "running">> {
        const live = this.#live.get(chat);
        if (live === undefined) return NOT_FOUND;
        if (busy(live)) return {ok: false, code: "running"};
        return this.#update(live, {archived});
    }

    async remove(chat: string): Promise<Done<"not-found" | "running">> {
        const live = this.#live.get(chat);
        if (live === undefined) return NOT_FOUND;
        if (busy(live)) return {ok: false, code: "running"};
        this.#live.delete(chat);
        this.#revokeChat(chat);
        this.#driver(live.record.header.runtime).forgetChat(chat);
        await live.record.remove();
        this.#notify();
        return DONE;
    }

    async seen(chat: string, seq: number): Promise<Done<"not-found">> {
        const live = this.#live.get(chat);
        if (live === undefined) return NOT_FOUND;
        const {header} = live.record;
        // 看到的不会超过最近结束的那一轮：写大了会把以后的回复也算成看过。
        const next = Math.min(seq, header.finished);
        return next > header.seen ? this.#update(live, {seen: next}) : DONE;
    }

    async read(chat: string, after: number): Promise<{readonly ok: true; readonly items: ChatRecordItem[]; readonly done: boolean} | Refusal<"not-found">> {
        const live = this.#live.get(chat);
        if (live === undefined) return NOT_FOUND;
        const events = await live.record.events();
        const items: ChatRecordItem[] = [];
        let bytes = 0;
        for (const item of events.slice(after)) {
            bytes += Buffer.byteLength(JSON.stringify(item));
            if (items.length > 0 && bytes > CHAT_PAGE_BYTES) return {ok: true, items, done: false};
            items.push(item);
        }
        return {ok: true, items, done: true};
    }

    onChanged(listener: () => void): () => void {
        this.#changed.add(listener);
        return () => this.#changed.delete(listener);
    }

    onLog(chat: string, listener: (item: ChatRecordItem) => void): () => void {
        const listeners = this.#log.get(chat) ?? new Set();
        this.#log.set(chat, listeners.add(listener));
        return () => {
            listeners.delete(listener);
            if (listeners.size === 0 && this.#log.get(chat) === listeners) this.#log.delete(chat);
        };
    }

    /** 在跑的对话的标题（没有标题为空串），给宿主的“在跑的工作”。 */
    running(): readonly string[] {
        return [...this.#live.values()].filter((live) => live.turn !== null).map((live) => live.record.header.title);
    }

    // ─── 一轮 ───────────────────────────────────────────────────────────

    prepare(runtime: ExternalRuntime = "codex"): Promise<{readonly ok: true; readonly catalog: CodexCatalog} | {readonly ok: false; readonly failure: ChatFailure}> {
        return this.#driver(runtime).prepare();
    }

    /** 程序、账号、模型清单与额度，按所选引擎现查，不碰登录凭据文件。 */
    overview(reconnect: boolean, runtime: ExternalRuntime = "codex"): Promise<CodexOverview> {
        return this.#driver(runtime).overview(reconnect);
    }

    async send(chat: string, text: string): Promise<Done<"not-found" | "running" | "archived" | "agent-stopping">> {
        const live = this.#live.get(chat);
        if (live === undefined) return NOT_FOUND;
        await live.record.events();
        if (this.stopping) return {ok: false, code: "agent-stopping"};
        const {header} = live.record;
        if (!this.#live.has(chat)) return NOT_FOUND;
        if (header.archived) return {ok: false, code: "archived"};
        if (busy(live)) return {ok: false, code: "running"};
        const turn: Turn = {stopping: false, cancelTimer: () => undefined, answered: new Set(), pendingMcpCalls: []};
        live.turn = turn;
        this.#driver(header.runtime).cancelIdle();
        live.record.update({running: true, updatedAt: this.options.clock.now(), ...(header.title === "" ? {title: titleOf(text)} : {})});
        await this.#append(live, {type: "user", text});
        await live.record.flush();
        this.#notify();
        void this.#start(live, turn, text);
        return DONE;
    }

    async stop(chat: string): Promise<Done<"not-found">> {
        const live = this.#live.get(chat);
        if (live === undefined) return NOT_FOUND;
        const {turn} = live;
        if (turn === null || turn.stopping) return DONE;
        turn.stopping = true;
        this.options.cancelApprovals(chat);
        turn.cancelTimer = this.options.clock.schedule(() => {
            if (live.turn === turn) void this.#finish(live, "stopped");
        }, STOP_WAIT_MS);
        this.#driver(live.record.header.runtime).interruptTurn(chat, live.record.header.thread);
        return DONE;
    }

    async #start(live: Live, turn: Turn, text: string): Promise<void> {
        const gone = (): boolean => live.turn !== turn;
        const {header} = live.record;
        const driver = this.#driver(header.runtime);
        const alreadyOpen = header.thread !== null && driver.hasOpenSession(header.id, header.thread);
        const endpoint = this.options.endpoint();
        if (!alreadyOpen && endpoint === null) {
            await this.#finish(live, "failed", {code: "tools-unavailable"});
            return;
        }
        let credential = "";
        if (!alreadyOpen) {
            this.#revokeChat(header.id);
            credential = randomBytes(32).toString("base64url");
            this.#credentials.set(credential, {chatId: header.id, runtime: header.runtime, client: driver.clientName});
        }
        const cwd = alreadyOpen ? homedir() : ((header.project === null ? null : await this.options.projectPath(header.project)) ?? homedir());
        if (gone()) return;
        const hasPriorReply = (await live.record.events()).some(({event}) => event.type === "text" || event.type === "assistant");
        if (gone()) return;
        const opened = await driver.openSession({
            chatId: header.id,
            existingSessionId: header.thread,
            hasPriorReply,
            cwd,
            chatPick: pickOf(live.record.header),
            defaults: this.#defaults(header.runtime),
            endpoint: endpoint ?? "",
            credential,
            toolTimeoutSeconds: this.options.toolTimeoutSeconds,
        });
        if (gone()) return;
        if (!opened.ok) {
            await this.#finish(live, "failed", opened.failure);
            return;
        }
        if (live.record.header.thread !== opened.sessionId) live.record.update({thread: opened.sessionId});
        if (turn.stopping) {
            await this.#finish(live, "stopped");
            return;
        }
        const {model, effort} = opened.pick;
        // 第一次用上的就定下来：之后改默认值只影响新对话。清单为空时没有核对过，不定。
        if (opened.catalog.models.length > 0) {
            live.record.update(pickPatch({model: live.record.header.model ?? model, effort: live.record.header.effort ?? effort}));
        }
        await this.#append(live, {type: "turn-started", model});
        if (gone()) return;

        const sink: TurnSink = {
            active: () => live.turn === turn,
            stopping: () => turn.stopping,
            answered: turn.answered,
            registerMcpToolCall: (item, toolName) => {
                turn.pendingMcpCalls.push({item, toolName});
            },
            onDelta: (type, item, delta) => {
                if (live.turn === turn) this.#delta(live, type, item, delta);
            },
            onEvent: (event) => {
                if (live.turn === turn) void this.#append(live, event);
            },
            onFinished: (outcome, failure) => {
                if (live.turn === turn) void this.#finish(live, outcome, failure);
            },
        };
        await driver.startTurn({chatId: live.record.header.id, sessionId: opened.sessionId, text, pick: opened.pick, sink});
    }

    /** 这一轮的唯一出口。 */
    async #finish(live: Live, outcome: TurnOutcome, failure?: ChatFailure): Promise<void> {
        const {turn} = live;
        const driver = this.#driver(live.record.header.runtime);
        live.turn = null;
        live.closing = true;
        turn?.cancelTimer();
        if (turn !== null) this.options.cancelApprovals(live.record.header.id);
        const resetsAt = failure?.code === "usage-limit" ? await driver.limitResetsAt() : null;
        const {seq} = await this.#append(live, {type: "turn-finished", outcome, ...(failure === undefined ? {} : {failure: {...failure, ...(resetsAt === null ? {} : {resetsAt})}})});
        live.record.update({running: false, outcome, finished: seq, updatedAt: this.options.clock.now()});
        live.closing = false;
        await live.record.flush();
        this.#notify();
        driver.scheduleIdle();
        // 运行着的进程未必会重新读登录状态：关掉它，用户在终端里登录之后再发就是新的。
        if (failure?.code === "not-logged-in") driver.closeWhenIdle();
    }

    /** 某个引擎进程没了（崩溃，或空闲、停止时关掉）：只作废该引擎的凭据，只把已在该进程上跑着的对话按中断收口。 */
    #onDriverLost(runtime: ExternalRuntime, activeChatIds: ReadonlySet<string>): void {
        for (const [token, entry] of [...this.#credentials]) {
            if (entry.runtime === runtime) this.#credentials.delete(token);
        }
        for (const chatId of activeChatIds) {
            const live = this.#live.get(chatId);
            const {turn} = live ?? {turn: null};
            if (live !== undefined && turn !== null) void this.#finish(live, turn.stopping ? "stopped" : "interrupted");
        }
    }

    /** 应用停止：在跑的记成中断，等所有已启动外部引擎的整棵进程树结束。 */
    stopAll(): Promise<void> {
        return (this.#stopped ??= (async () => {
            for (const driver of this.#drivers.values()) driver.cancelIdle();
            await Promise.all([...this.#live.values()].filter((live) => live.turn !== null).map((live) => this.#finish(live, "interrupted")));
            for (const driver of this.#drivers.values()) driver.cancelIdle();
            await Promise.all([...this.#drivers.values()].map((driver) => driver.stop()));
            await Promise.all([...this.#live.values()].map((live) => live.record.flush()));
        })());
    }

    // ─── 流式增量缓冲 ───────────────────────────────────────────────────

    #delta(live: Live, type: "text" | "thinking", itemId: string, delta: string): void {
        if (live.pending !== null && (live.pending.type !== type || live.pending.item !== itemId)) this.#flushDelta(live);
        if (live.pending === null) {
            live.pending = {type, item: itemId, delta};
            live.cancelFlush = this.options.clock.schedule(() => this.#flushDelta(live), FLUSH_MS);
        } else live.pending.delta += delta;
    }

    #flushDelta(live: Live): void {
        const {pending} = live;
        if (pending === null) return;
        live.cancelFlush();
        live.pending = null;
        void this.#write(live, pending);
    }

    // ─── 经 MCP 进来的调用 ──────────────────────────────────────────────

    /** 凭据属于哪场对话；认不出、已作废为 null。 */
    credential(token: string): {readonly id: string; readonly project: string | null; readonly client: string} | null {
        const entry = this.#credentials.get(token);
        const live = entry === undefined ? undefined : this.#live.get(entry.chatId);
        return entry === undefined || live === undefined ? null : {id: live.record.header.id, project: live.record.header.project, client: entry.client};
    }

    /** 记录一次 MCP 工具调用并返回关联后的条目 id（请求未带 `_meta.callId` 时自动配对同轮在途的 NeuroBook MCP 条目）。 */
    called(chat: string, item: string | null, tool: string, args: unknown): string | null {
        const live = this.#live.get(chat);
        if (live === undefined || live.turn === null) return item;
        const resolved = item ?? claimPendingMcpCall(live.turn.pendingMcpCalls, tool) ?? `mcp_${crypto.randomUUID()}`;
        void this.#append(live, {type: "tool-called", item: resolved, tool, args: bounded(args) ?? {}});
        return resolved;
    }

    answered(chat: string, item: string | null, result: ExternalCallResult): void {
        const live = this.#live.get(chat);
        if (item === null || live === undefined || live.turn === null) return;
        live.turn.answered.add(item);
        const text = headOf(result.text, TOOL_TEXT_BYTES);
        const details = result.details === undefined ? undefined : bounded(result.details);
        void this.#append(live, {
            type: "tool-result",
            item,
            ok: result.status === "ok",
            text,
            ...(result.code === undefined ? {} : {code: result.code}),
            ...(details === undefined ? {} : {details}),
            ...(text === result.text && result.truncated !== true ? {} : {truncated: true}),
        });
    }

    approvalEnded(chat: string, item: string | null, tool: string, outcome: ApprovalOutcome, note?: string): void {
        const live = this.#live.get(chat);
        if (live !== undefined) void this.#append(live, {type: "approval", item, tool, outcome, ...(note === undefined ? {} : {note})});
    }

    /** 在等的审批多了或少了：列表上的“等你”跟着变。 */
    approvalsChanged(): void {
        this.#notify();
    }

    // ─── 内部 ───────────────────────────────────────────────────────────

    #add(record: ChatRecord): Live {
        const live: Live = {record, turn: null, closing: false, pending: null, cancelFlush: () => undefined};
        this.#live.set(record.header.id, live);
        return live;
    }

    async #update(live: Live, patch: Parameters<ChatRecord["update"]>[0]): Promise<{readonly ok: true}> {
        live.record.update(patch);
        await live.record.flush();
        this.#notify();
        return DONE;
    }

    /** 写一条；攒着的增量先写，记录里的先后就是说话的先后。 */
    #append(live: Live, event: ChatEvent): Promise<ChatRecordItem> {
        this.#flushDelta(live);
        return this.#write(live, event);
    }

    /** `events()` 在一轮开始前已经读进来，所以同一轮里几次调用按调用的先后编号。 */
    async #write(live: Live, event: ChatEvent): Promise<ChatRecordItem> {
        const item = live.record.append(await live.record.events(), this.options.clock.now(), event);
        for (const listener of [...(this.#log.get(live.record.header.id) ?? [])]) listener(item);
        return item;
    }

    #revokeChat(chat: string): void {
        for (const [token, entry] of [...this.#credentials]) {
            if (entry.chatId === chat) this.#credentials.delete(token);
        }
    }

    #notify(): void {
        for (const listener of [...this.#changed]) listener();
    }
}

const busy = (live: Live): boolean => live.turn !== null || live.closing;

function titleOf(text: string): string {
    const line = text.trim().split("\n")[0]!.trim();
    const characters = [...line];
    return characters.length <= TITLE_FROM_TEXT ? line : `${characters.slice(0, TITLE_FROM_TEXT).join("")}…`;
}

const pickOf = ({model, effort}: ChatHeader): RuntimePick => ({model: model ?? null, effort: effort ?? null});

/** 按工具名后缀或先进先出认领一条在途的 NeuroBook MCP 调用条目。 */
function claimPendingMcpCall(queue: PendingMcpCall[], fullToolId: string): string | null {
    if (queue.length === 0) return null;
    const normalizedId = fullToolId.replaceAll(".", "_");
    const matchIndex = queue.findIndex(({toolName}) => {
        const normalizedName = toolName.replaceAll(".", "_");
        return normalizedId === normalizedName || normalizedId.endsWith(`_${normalizedName}`) || (normalizedName === "edit" && normalizedId.endsWith("_edit-replace"));
    });
    const index = matchIndex >= 0 ? matchIndex : 0;
    const [claimed] = queue.splice(index, 1);
    return claimed?.item ?? null;
}
