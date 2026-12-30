/**
 * 外部对话（docs/specs/agent/external-sessions.md）：编排层按每场对话的 `runtime`（`"codex"` 或 `"antigravity"`）分发给各自的官方引擎驱动，
 * 两个引擎的子进程按需独立起停、满 10 分钟空闲各自关闭、互不串流。
 *
 * - 一轮从 `send` 开始，在 `#finish` 结束，只有这两处改 `running`。`Turn` 对象就是这一轮的身份：每个异步步骤回来都先核对
 *   `live.turn === turn`，停止、崩溃已经收掉的那一轮，晚到的结果不起作用。
 * - 凭据（`credentials`）按会话每次开或续重新发，停止超时、所属引擎进程没了或对话删除时一起作废。
 */

import {randomBytes} from "node:crypto";
import {homedir} from "node:os";

import type {RuntimeClock} from "@notnotype/nb-runtime/lifecycle";

import {activeChain, CHAT_PAGE_BYTES, CHAT_TITLE_LIMIT} from "../../shared/external-chats";
import type {
    ApprovalOutcome,
    ChatEvent,
    ChatFailure,
    ChatImageAttachment,
    ChatItem,
    ChatRecordItem,
    CodexCatalog,
    CodexOverview,
    ExternalRuntime,
    RuntimePick,
    TurnOutcome,
} from "../../shared/external-chats";
import type {ExternalCallResult} from "../../shared/contracts";
import {headOf} from "../external/text";
import {AntigravityAcpDriver} from "./antigravity-driver";
import {bounded, CodexRuntimeDriver, TOOL_TEXT_BYTES} from "./codex";
import {leadIn} from "./digest";
import type {ExternalRuntimeDriver, TurnSink} from "./driver";
import {
    clearChatDraftStaging,
    prepareUserTurnMedia,
    snapshotToolImages,
    sweepExternalChatStaging,
} from "./media";
import type {TurnInputPart} from "./media";
import {ChatWriteError, createChat, loadChats, pickPatch} from "./store";
import type {ChatHandoff, ChatHeader, ChatRecord} from "./store";

/** 某个引擎没有一场在跑满这么久就关掉它的进程。 */
export const IDLE_MS = 10 * 60_000;
/** 请引擎中断后等多久；还没收口就按已停止记下。 */
export const STOP_WAIT_MS = 10_000;
/** 增量攒多久写一条。 */
const FLUSH_MS = 100;
const TITLE_FROM_TEXT = 40;
const NO_PICK: RuntimePick = {model: null, effort: null};

const DELIVERED_TURN_EVENTS: ReadonlySet<ChatEvent["type"]> = new Set([
    "turn-started",
    "text",
    "assistant",
    "thinking",
    "thought",
    "tool-started",
    "tool-called",
    "tool-result",
]);

/** 引擎回过话、想过或动过工具：与对话视图的 `ChatTranscript.answered` 同一个意思。 */
const hasAnswer = (events: readonly ChatRecordItem[]): boolean => events.some(({event}) => {
    switch (event.type) {
        case "text":
        case "thinking": return event.delta !== "";
        case "assistant":
        case "thought": return event.text !== "";
        case "tool-started":
        case "tool-called": return true;
        default: return false;
    }
});

export type Report = (code: string, message: string, data?: Readonly<Record<string, unknown>>) => void;

export type ProjectBindingResult =
    | {readonly kind: "bound"; readonly path: string}
    | {readonly kind: "unregistered"}
    | {readonly kind: "unavailable"; readonly detail: string};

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
    /** 设置里各外部引擎的逐模型开关与单模型默认思考档覆盖。 */
    readonly modelOverrides?: (runtime: ExternalRuntime) => Readonly<Record<string, {readonly enabled?: boolean; readonly defaultEffort?: string}>>;
    /** NeuroBook 的 MCP 入口此刻的地址；服务端还没在听时为 null。 */
    readonly endpoint: () => string | null;
    readonly toolTimeoutSeconds: number;
    /** 已登记作品的 id → 短名。 */
    readonly projectNames: () => Promise<ReadonlyMap<string, string>>;
    /** 已登记作品的目录（旧测试入口）；给出 `resolveProject` 时优先走 `resolveProject`。 */
    readonly projectPath?: (project: string) => Promise<string | null>;
    /** 区分作品正常在架、已移出书架（退回主目录）与目录损坏或 `.nbook/` 身份冲突（拒绝在本轮乱跑）。 */
    readonly resolveProject?: (project: string) => Promise<ProjectBindingResult>;
    /** 撤下这场对话在等的审批。 */
    readonly cancelApprovals: (chat: string) => void;
    /** Bot 的人设与常驻记忆，读不出（Bot 删了、归属插件没启用）为 null。 */
    readonly persona?: (botId: string) => Promise<string | null>;
    readonly waiting: (chat: string) => boolean;
    readonly report: Report;
}

/** 这场对话挂在哪：承载它的内置会话与它的 Bot。 */
export interface ChatPlace {
    readonly caller?: string;
    readonly botId?: string;
    /** 从别的模型换过来接着聊的。 */
    readonly handoff?: ChatHandoff;
}

interface PendingMcpCall {
    readonly item: string;
    readonly toolName: string;
    readonly args: unknown;
}

interface Turn {
    stopping: boolean;
    cancelTimer: () => void;
    /** 接纳这一轮时同步拍下的对话选择与设置默认，避免启动期间并发 `configure` 或改设置篡改本轮或被本轮反写覆盖。 */
    readonly frozenChatPick: RuntimePick;
    readonly frozenDefaults: RuntimePick;
    readonly frozenModelOverrides: Readonly<Record<string, {readonly enabled?: boolean; readonly defaultEffort?: string}>>;
    readonly hadExplicitModel: boolean;
    readonly hadExplicitEffort: boolean;
    /** 已经由自己的 MCP 写下结果的条目：引擎随后报的同一个结果不再写。 */
    readonly answered: Set<string>;
    /** 引擎侧已发出 `tool-started`、尚未配对到 MCP 请求的在途 NeuroBook 工具调用。 */
    readonly pendingMcpCalls: PendingMcpCall[];
    /** 收口写入 `turn-finished` 前必须先落定的工具图片异步快照任务。 */
    readonly pendingTasks: Set<Promise<void>>;
}

interface Live {
    readonly record: ChatRecord;
    turn: Turn | null;
    /** 上一轮因停止超时在本地强制收口：下一轮必须轮换凭据并隔离重开远端会话。 */
    forceReopenNext: boolean;
    /** 条目 id → 发起它的那一轮引用，防止已停止旧轮在后台跑完的 MCP 工具结果串写进新一轮。 */
    readonly itemTurns: Map<string, Turn>;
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
const WRITE_FAILED = {ok: false, code: "write-failed"} as const;
const DONE = {ok: true} as const;

export class ExternalChats {
    readonly #live = new Map<string, Live>();
    readonly #credentials = new Map<string, CredentialEntry>();
    readonly #changed = new Set<() => void>();
    readonly #log = new Map<string, Set<(item: ChatRecordItem) => void>>();
    /** 正在换模型的对话：读到的历史要与提交时的一样，这期间不收新的话、不归档不删除。 */
    readonly #held = new Set<string>();
    readonly #drivers: ReadonlyMap<ExternalRuntime, ExternalRuntimeDriver>;
    #stopped: Promise<void> | null = null;

    private constructor(private readonly options: ExternalChatsOptions) {
        const hasBusyFor = (runtime: ExternalRuntime): boolean => [...this.#live.values()].some((live) => live.record.header.runtime === runtime && this.#busy(live));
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
            onSessionsEvicted: (evictedChatIds) => {
                for (const chatId of evictedChatIds) this.#revokeChat(chatId);
            },
            report: options.report,
        });
        this.#drivers = new Map<ExternalRuntime, ExternalRuntimeDriver>([
            ["codex", codex],
            ["antigravity", antigravity],
        ]);
    }

    /** 读出全部对话；按 `events.jsonl` 实际末尾幂等修复崩溃残留的运行态，不重复补记中断。 */
    static async open(options: ExternalChatsOptions): Promise<ExternalChats> {
        await sweepExternalChatStaging(options.root, options.clock.now());
        const chats = new ExternalChats(options);
        for (const record of await loadChats(options.root, options.report)) {
            const live = chats.#add(record);
            if (!record.header.running) continue;
            const events = await record.events();
            if (record.eventsUnreadable) continue;
            const last = events.at(-1);
            if (!record.wasTruncated && last?.event.type === "turn-finished") {
                await record.saveHeader({running: false, outcome: last.event.outcome, answered: hasAnswer(events), finished: last.seq});
            } else {
                await chats.#finish(live, "interrupted");
            }
        }
        return chats;
    }

    get stopping(): boolean {
        return this.#stopped !== null;
    }

    hasChat(chat: string): boolean {
        return this.#live.has(chat);
    }

    canUploadToChat(chat: string): "ok" | "not-found" | "archived" {
        const live = this.#live.get(chat);
        if (live === undefined) return "not-found";
        return live.record.header.archived ? "archived" : "ok";
    }

    #driver(runtime: ExternalRuntime = "codex"): ExternalRuntimeDriver {
        return this.#drivers.get(runtime) ?? this.#drivers.get("codex")!;
    }

    #defaults(runtime: ExternalRuntime): RuntimePick {
        if (runtime === "antigravity") return this.options.antigravityDefaults?.() ?? NO_PICK;
        return this.options.defaults();
    }

    #modelOverrides(runtime: ExternalRuntime): Readonly<Record<string, {readonly enabled?: boolean; readonly defaultEffort?: string}>> {
        return this.options.modelOverrides?.(runtime) ?? {};
    }

    async #resolveProjectBinding(project: string | null): Promise<ProjectBindingResult> {
        if (project === null) return {kind: "unregistered"};
        if (this.options.resolveProject !== undefined) return this.options.resolveProject(project);
        const path = this.options.projectPath === undefined ? null : await this.options.projectPath(project);
        return path === null ? {kind: "unregistered"} : {kind: "bound", path};
    }

    // ─── 换模型（`switch.ts`） ──────────────────────────────────────────

    /** 这个内置会话此刻接着的几场外部对话，从早到晚。 */
    chain(caller: string): readonly ChatHeader[] {
        const links = [...this.#live.values()].map(({record: {header}}) => ({...linkOf(header), header}));
        return activeChain(links, caller).map(({header}) => header);
    }

    /** 一场对话此刻的会话头；不在为 null。 */
    headerOf(chat: string): ChatHeader | null {
        return this.#live.get(chat)?.record.header ?? null;
    }

    /** 从此由这个内置会话承载。 */
    async carryBy(chat: string, caller: string): Promise<Done<"not-found" | "write-failed">> {
        const live = this.#live.get(chat);
        return live === undefined ? NOT_FOUND : this.#update(live, {caller});
    }

    /** 有一场在说话、在收口或被别的交接占着时交回 null；占住之后由交回的函数放开。 */
    hold(chats: readonly string[]): (() => void) | null {
        const lives = chats.map((chat) => this.#live.get(chat));
        if (lives.some((live) => live === undefined || this.#busy(live))) return null;
        for (const chat of chats) this.#held.add(chat);
        return () => {
            for (const chat of chats) this.#held.delete(chat);
        };
    }

    /** 一场的全部记录；读不出来为 null，不当作空的。 */
    async records(chat: string): Promise<readonly ChatRecordItem[] | null> {
        const live = this.#live.get(chat);
        if (live === undefined) return null;
        const events = await live.record.events();
        return live.record.eventsUnreadable ? null : [...events];
    }

    /** 换模型时丢下的一场：没有说过话的删掉，说过的（那句失败了）收进归档。要在放开 `hold` 之后调。 */
    async discard(chat: string): Promise<void> {
        const said = (await this.records(chat))?.length !== 0;
        await (said ? this.archive(chat, true) : this.remove(chat));
    }

    /** 标记迁回内置会话的进度；`false` 是没写成。 */
    async markReturn(chat: string, state: "returning" | "returned" | "kept"): Promise<boolean> {
        const live = this.#live.get(chat);
        if (live === undefined) return false;
        const patch = {returning: state === "returning" ? true : undefined, returned: state === "returned" ? true : undefined};
        // 历史已经在内置会话里了：写盘没成也不能让这次运行里看到两份，盘上的 `returning` 留给下次启动核对。
        if (state === "returned") {
            live.record.update(patch);
            this.#notify();
            return true;
        }
        return (await this.#update(live, patch)).ok;
    }

    /** 上次停在迁入前后的那些，交给启动时的核对。 */
    returning(): readonly ChatHeader[] {
        return [...this.#live.values()].map(({record}) => record.header).filter((header) => header.returning === true);
    }

    /** 此刻的人设与常驻记忆；读不出为 null。 */
    async persona(chat: string, botId: string): Promise<string | null> {
        return await (this.options.persona?.(botId) ?? Promise.resolve(null)).catch((error: unknown) => {
            this.options.report("external-chat-persona-failed", "the persona of an external bot chat could not be read", {chat, bot: botId, message: error instanceof Error ? error.message : String(error)});
            return null;
        });
    }

    overridesOf(runtime: ExternalRuntime): ReturnType<NonNullable<ExternalChatsOptions["modelOverrides"]>> {
        return this.#modelOverrides(runtime);
    }

    #busy(live: Live): boolean {
        return live.turn !== null || live.closing || this.#held.has(live.record.header.id);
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
            ...(header.botId === undefined ? {} : {botId: header.botId}),
            running: header.running,
            waiting: this.options.waiting(header.id),
            outcome: header.outcome,
            answered: answeredOf(header),
            unread: header.finished > header.seen,
            archived: header.archived,
            createdAt: header.createdAt,
            updatedAt: header.updatedAt,
            pick: pickOf(header),
            ...(header.handoff === undefined ? {} : {switched: {from: header.handoff.from, to: header.handoff.to, at: header.createdAt, ...(header.handoff.previous === undefined ? {} : {previous: header.handoff.previous})}}),
            ...(header.returned === true ? {returned: true as const} : {}),
        }));
    }

    /** `project` 是已登记作品的 id；落盘失败抛 `ChatWriteError`，不在内存里留幽灵会话。 */
    async create(project: string | null, pick: RuntimePick = NO_PICK, runtime: ExternalRuntime = "codex", place: ChatPlace = {}): Promise<string> {
        const record = await createChat(this.options.root, {project, runtime, pick, ...place, now: this.options.clock.now()}, this.options.report);
        this.#add(record);
        this.#notify();
        return record.header.id;
    }

    async createChecked(project: string | null, pick: RuntimePick = NO_PICK, runtime: ExternalRuntime = "codex", place: ChatPlace = {}): Promise<{readonly ok: true; readonly chat: string} | Refusal<"write-failed">> {
        try {
            return {ok: true, chat: await this.create(project, pick, runtime, place)};
        } catch (error) {
            if (error instanceof ChatWriteError) return WRITE_FAILED;
            throw error;
        }
    }

    async rename(chat: string, title: string): Promise<Done<"not-found" | "invalid-title" | "write-failed">> {
        const live = this.#live.get(chat);
        if (live === undefined) return NOT_FOUND;
        const trimmed = title.trim();
        if (trimmed === "" || trimmed.length > CHAT_TITLE_LIMIT) return {ok: false, code: "invalid-title"};
        return this.#update(live, {title: trimmed});
    }

    /** 在跑的那一轮不受影响：模型与思考等级随下一句话交给外部引擎。 */
    async configure(chat: string, pick: RuntimePick): Promise<Done<"not-found" | "write-failed">> {
        const live = this.#live.get(chat);
        return live === undefined ? NOT_FOUND : this.#update(live, pickPatch(pick));
    }

    async archive(chat: string, archived: boolean): Promise<Done<"not-found" | "running" | "write-failed">> {
        const live = this.#live.get(chat);
        if (live === undefined) return NOT_FOUND;
        if (this.#busy(live)) return {ok: false, code: "running"};
        return this.#update(live, {archived});
    }

    async remove(chat: string): Promise<Done<"not-found" | "running">> {
        const live = this.#live.get(chat);
        if (live === undefined) return NOT_FOUND;
        if (this.#busy(live)) return {ok: false, code: "running"};
        this.#live.delete(chat);
        this.#revokeChat(chat);
        this.#driver(live.record.header.runtime).forgetChat(chat);
        await Promise.all([
            live.record.remove(),
            clearChatDraftStaging(this.options.root, chat),
        ]);
        this.#notify();
        return DONE;
    }

    async seen(chat: string, seq: number): Promise<Done<"not-found" | "write-failed">> {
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
        for (let index = Math.max(0, after); index < events.length; index += 1) {
            const item = events[index]!;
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

    /** 受控拉起所选引擎的官方命令行登录，不读写凭据、不反代。 */
    login(runtime: ExternalRuntime = "codex"): Promise<{readonly ok: true} | {readonly ok: false; readonly failure: ChatFailure}> {
        return this.#driver(runtime).login();
    }

    async send(
        chat: string,
        text: string,
        attachments?: readonly ChatImageAttachment[],
    ): Promise<Done<"not-found" | "running" | "archived" | "agent-stopping" | "invalid-attachment" | "write-failed">> {
        const live = this.#live.get(chat);
        if (live === undefined) return NOT_FOUND;
        const existingEvents = await live.record.events();
        if (live.record.eventsUnreadable) return WRITE_FAILED;
        if (this.stopping) return {ok: false, code: "agent-stopping"};
        const {header} = live.record;
        if (!this.#live.has(chat)) return NOT_FOUND;
        if (header.archived) return {ok: false, code: "archived"};
        if (this.#busy(live)) return {ok: false, code: "running"};

        const media = await prepareUserTurnMedia(this.options.root, chat, text, attachments);
        if (!media.ok) return media;
        if (this.stopping) return {ok: false, code: "agent-stopping"};
        if (!this.#live.has(chat)) return NOT_FOUND;
        if (live.record.header.archived) return {ok: false, code: "archived"};
        if (this.#busy(live)) return {ok: false, code: "running"};

        const currentHeader = live.record.header;
        const turn: Turn = {
            stopping: false,
            cancelTimer: () => undefined,
            frozenChatPick: pickOf(currentHeader),
            frozenDefaults: this.#defaults(currentHeader.runtime),
            frozenModelOverrides: this.#modelOverrides(currentHeader.runtime),
            hadExplicitModel: currentHeader.model !== undefined,
            hadExplicitEffort: currentHeader.effort !== undefined,
            answered: new Set(),
            pendingMcpCalls: [],
            pendingTasks: new Set(),
        };
        live.turn = turn;
        this.#driver(currentHeader.runtime).cancelIdle();

        const userEvent: ChatEvent = {
            type: "user",
            text: media.value.storedText,
            ...(media.value.storedAttachments.length === 0 ? {} : {attachments: media.value.storedAttachments}),
        };
        const patch: Partial<ChatHeader> = {
            running: true,
            updatedAt: this.options.clock.now(),
            ...(currentHeader.title === "" ? {title: titleOf(media.value.titleText)} : {}),
        };
        const committed = await live.record.commitUserEvent(existingEvents, this.options.clock.now(), userEvent, patch);
        if (committed === null) {
            live.turn = null;
            this.#driver(currentHeader.runtime).scheduleIdle();
            return WRITE_FAILED;
        }
        for (const listener of [...(this.#log.get(currentHeader.id) ?? [])]) listener(committed);
        await media.value.cleanupStaging();
        this.#notify();
        void this.#start(live, turn, media.value.storedText, media.value.parts);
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
            if (live.turn !== turn) return;
            live.forceReopenNext = true;
            this.#revokeChat(chat);
            this.#driver(live.record.header.runtime).abandonTurn(chat, live.record.header.thread);
            void this.#finish(live, "stopped");
        }, STOP_WAIT_MS);
        this.#driver(live.record.header.runtime).interruptTurn(chat, live.record.header.thread);
        return DONE;
    }

    async #start(live: Live, turn: Turn, text: string, parts: readonly TurnInputPart[]): Promise<void> {
        const gone = (): boolean => live.turn !== turn;
        const {header} = live.record;
        const driver = this.#driver(header.runtime);

        const binding = await this.#resolveProjectBinding(header.project);
        if (gone()) return;
        if (binding.kind === "unavailable") {
            await this.#finish(live, "failed", {code: "project-unavailable", detail: binding.detail});
            return;
        }
        const cwd = binding.kind === "bound" ? binding.path : homedir();
        const cwdKind = binding.kind === "bound" ? "project" : "home";

        const hasDeliveredTurn = (await live.record.events()).some(({event}) => DELIVERED_TURN_EVENTS.has(event.type));
        if (gone()) return;

        // 每一轮都现读：引擎会话还开着时用不上它，但 Bot 已经删掉的对话在这里就停下，不顶着旧人设接着说。
        let persona: string | null = null;
        if (header.botId !== undefined) {
            persona = await this.persona(header.id, header.botId);
            if (gone()) return;
            if (persona === null) {
                await this.#finish(live, "failed", {code: "persona-unavailable"});
                return;
            }
        }

        const forceReopen = live.forceReopenNext;
        const opened = await driver.openSession({
            chatId: header.id,
            existingSessionId: header.thread,
            hasDeliveredTurn,
            cwd,
            cwdKind,
            forceReopen,
            chatPick: turn.frozenChatPick,
            defaults: turn.frozenDefaults,
            modelOverrides: turn.frozenModelOverrides,
            toolTimeoutSeconds: this.options.toolTimeoutSeconds,
            ...(persona === null ? {} : {persona}),
            ...(header.handoff === undefined ? {} : {history: header.handoff.digest}),
            acquireMcpAccess: () => {
                const currentEndpoint = this.options.endpoint();
                if (currentEndpoint === null) return null;
                this.#revokeChat(header.id);
                const credential = randomBytes(32).toString("base64url");
                this.#credentials.set(credential, {chatId: header.id, runtime: header.runtime, client: driver.clientName});
                return {endpoint: currentEndpoint, credential};
            },
        });
        if (gone()) return;
        if (!opened.ok) {
            await this.#finish(live, "failed", opened.failure);
            return;
        }
        live.forceReopenNext = false;
        if (live.record.header.thread !== opened.sessionId) live.record.update({thread: opened.sessionId});
        if (turn.stopping) {
            await this.#finish(live, "stopped");
            return;
        }
        const {model, effort} = opened.pick;
        // 第一次用上的就定下来：若启动期间用户调过 `configure` 明确换了值，绝不反写覆盖用户的最新选择。
        if (opened.catalog.models.length > 0) {
            const nextModel = turn.hadExplicitModel || live.record.header.model !== undefined ? live.record.header.model ?? null : model;
            const nextEffort = turn.hadExplicitEffort || live.record.header.effort !== undefined ? live.record.header.effort ?? null : effort;
            live.record.update(pickPatch({model: nextModel, effort: nextEffort}));
        }
        await this.#append(live, {type: "turn-started", model});
        if (gone()) return;

        const sink: TurnSink = {
            active: () => live.turn === turn,
            stopping: () => turn.stopping,
            answered: turn.answered,
            registerMcpToolCall: (item, toolName, args) => {
                if (live.turn !== turn) return;
                live.itemTurns.set(item, turn);
                turn.pendingMcpCalls.push({item, toolName, args});
            },
            onModelRerouted: (reroutedModel) => {
                if (live.turn === turn) void this.#append(live, {type: "turn-started", model: reroutedModel});
            },
            onToolFinishedWithImages: (event, images) => {
                if (live.turn !== turn) return;
                const task = (async () => {
                    const savedImages = await snapshotToolImages(this.options.root, live.record.header.id, images);
                    if (live.turn !== turn && !live.closing) return;
                    await this.#append(live, savedImages.length === 0 ? event : {...event, images: savedImages});
                })();
                turn.pendingTasks.add(task);
                void task.finally(() => turn.pendingTasks.delete(task));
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
        // 没有地方收系统说明的引擎：前情随第一句话交过去；记录里只留用户的原话。
        const lead = opened.instructed === false && !hasDeliveredTurn ? header.handoff?.digest : undefined;
        await driver.startTurn({
            chatId: live.record.header.id,
            sessionId: opened.sessionId,
            text: lead === undefined ? text : `${leadIn(lead)}${text}`,
            parts: lead === undefined || parts.length === 0 ? parts : [{kind: "text", text: leadIn(lead)}, ...parts],
            pick: opened.pick,
            sink,
        });
    }

    /** 这一轮的唯一出口。 */
    async #finish(live: Live, outcome: TurnOutcome, failure?: ChatFailure): Promise<void> {
        const {turn} = live;
        const driver = this.#driver(live.record.header.runtime);
        live.turn = null;
        live.closing = true;
        turn?.cancelTimer();
        if (turn !== null) {
            if (turn.pendingTasks.size > 0) await Promise.allSettled([...turn.pendingTasks]);
            this.options.cancelApprovals(live.record.header.id);
            for (const [itemId, owner] of [...live.itemTurns]) {
                if (owner === turn) live.itemTurns.delete(itemId);
            }
        }
        const resetsAt = failure?.code === "usage-limit" ? await driver.limitResetsAt() : null;
        const {seq} = await this.#append(live, {type: "turn-finished", outcome, ...(failure === undefined ? {} : {failure: {...failure, ...(resetsAt === null ? {} : {resetsAt})}})});
        const answered = live.record.header.answered === true || hasAnswer(await live.record.events());
        live.record.update({running: false, outcome, answered, finished: seq, updatedAt: this.options.clock.now()});
        live.closing = false;
        await live.record.flush();
        this.#notify();
        driver.scheduleIdle();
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

    /** 这场对话归哪个 Bot；普通对话与认不出的为 null。 */
    botOf(chat: string): string | null {
        return this.#live.get(chat)?.record.header.botId ?? null;
    }

    /** 记录一次 MCP 工具调用并返回关联后的条目 id（请求未带 `_meta.callId` 时按同轮同名且参数匹配配对在途 NeuroBook 条目）。 */
    called(chat: string, item: string | null, tool: string, args: unknown): string | null {
        const live = this.#live.get(chat);
        const turn = live?.turn ?? null;
        if (live === undefined || turn === null) return null;
        const resolved = item ?? claimPendingMcpCall(turn.pendingMcpCalls, tool, args) ?? `mcp_${crypto.randomUUID()}`;
        live.itemTurns.set(resolved, turn);
        void this.#append(live, {type: "tool-called", item: resolved, tool, args: bounded(args) ?? {}});
        return resolved;
    }

    async answered(chat: string, item: string | null, result: ExternalCallResult): Promise<void> {
        const live = this.#live.get(chat);
        const turn = live?.turn ?? null;
        if (item === null || live === undefined || turn === null || live.itemTurns.get(item) !== turn) return;
        turn.answered.add(item);
        const savedImages = result.images !== undefined && result.images.length > 0
            ? await snapshotToolImages(this.options.root, chat, result.images)
            : [];
        if (live.turn !== turn) return;
        const text = headOf(result.text, TOOL_TEXT_BYTES);
        const details = result.details === undefined ? undefined : bounded(result.details);
        await this.#append(live, {
            type: "tool-result",
            item,
            ok: result.status === "ok",
            text,
            ...(result.code === undefined ? {} : {code: result.code}),
            ...(details === undefined ? {} : {details}),
            ...(text === result.text && result.truncated !== true ? {} : {truncated: true}),
            ...(savedImages.length === 0 ? {} : {images: savedImages}),
        });
    }

    approvalEnded(chat: string, item: string | null, tool: string, outcome: ApprovalOutcome, note?: string): void {
        const live = this.#live.get(chat);
        const turn = live?.turn ?? null;
        if (live === undefined || turn === null) return;
        if (item !== null && live.itemTurns.get(item) !== turn) return;
        void this.#append(live, {type: "approval", item, tool, outcome, ...(note === undefined ? {} : {note})});
    }

    /** 在等的审批多了或少了：列表上的“等你”跟着变。 */
    approvalsChanged(): void {
        this.#notify();
    }

    // ─── 内部 ───────────────────────────────────────────────────────────

    #add(record: ChatRecord): Live {
        const live: Live = {
            record,
            turn: null,
            forceReopenNext: false,
            itemTurns: new Map(),
            closing: false,
            pending: null,
            cancelFlush: () => undefined,
        };
        this.#live.set(record.header.id, live);
        return live;
    }

    async #update(live: Live, patch: Parameters<ChatRecord["update"]>[0]): Promise<Done<"write-failed">> {
        const ok = await live.record.saveHeader(patch);
        if (!ok) return WRITE_FAILED;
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

const answeredOf = (header: ChatHeader): boolean => header.answered ?? header.outcome === "completed";
const linkOf = (header: ChatHeader) => ({
    id: header.id,
    ...(header.caller === undefined ? {} : {caller: header.caller}),
    returned: header.returned === true,
    archived: header.archived,
    answered: answeredOf(header),
    createdAt: header.createdAt,
    ...(header.handoff?.previous === undefined ? {} : {switched: {previous: header.handoff.previous}}),
});

function titleOf(text: string): string {
    const line = text.trim().split("\n")[0]!.trim();
    const characters = [...line];
    return characters.length <= TITLE_FROM_TEXT ? line : `${characters.slice(0, TITLE_FROM_TEXT).join("")}…`;
}

const pickOf = ({model, effort}: ChatHeader): RuntimePick => ({model: model ?? null, effort: effort ?? null});

function canonicalJson(value: unknown): string {
    if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "undefined";
    if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
    const entries = Object.entries(value as Record<string, unknown>)
        .filter(([, entryValue]) => entryValue !== undefined)
        .sort(([left], [right]) => left.localeCompare(right));
    return `{${entries.map(([key, entryValue]) => `${JSON.stringify(key)}:${canonicalJson(entryValue)}`).join(",")}}`;
}

function isEmptyArgsObject(value: unknown): boolean {
    return typeof value === "object" && value !== null && !Array.isArray(value) && Object.keys(value).length === 0;
}

function matchesToolName(fullToolId: string, candidateName: string): boolean {
    const slash = fullToolId.lastIndexOf("/");
    const rawTool = (slash >= 0 ? fullToolId.slice(slash + 1) : fullToolId).replaceAll(".", "_");
    const subSlash = candidateName.lastIndexOf("/");
    const normalizedName = (subSlash >= 0 ? candidateName.slice(subSlash + 1) : candidateName).replaceAll(".", "_");
    return rawTool === normalizedName
        || rawTool.endsWith(`_${normalizedName}`)
        || (normalizedName === "edit" && (rawTool === "edit-replace" || rawTool.endsWith("_edit-replace")));
}

/**
 * 按工具名与参数认领一条在途的 NeuroBook MCP 调用条目：
 * - 绝不跨不同工具名配对（避免把 `read` 的回图挂到未带 `_meta.callId` 的另一个工具卡上）；
 * - 同一工具仅有单条在途时直接配对；多条同名调用并发时按归一化参数精确匹配，无法唯一确定时退回独立卡片。
 */
export function claimPendingMcpCall(queue: PendingMcpCall[], fullToolId: string, mcpArgs: unknown): string | null {
    if (queue.length === 0) return null;
    const matchingIndices: number[] = [];
    for (let index = 0; index < queue.length; index += 1) {
        if (matchesToolName(fullToolId, queue[index]!.toolName)) matchingIndices.push(index);
    }
    if (matchingIndices.length === 0) return null;
    if (matchingIndices.length === 1) {
        const [claimed] = queue.splice(matchingIndices[0]!, 1);
        return claimed?.item ?? null;
    }
    const targetJson = canonicalJson(mcpArgs);
    const exactIndex = matchingIndices.find((index) => canonicalJson(queue[index]!.args) === targetJson);
    if (exactIndex !== undefined) {
        const [claimed] = queue.splice(exactIndex, 1);
        return claimed?.item ?? null;
    }
    const emptyArgsIndices = matchingIndices.filter((index) => isEmptyArgsObject(queue[index]!.args));
    if (emptyArgsIndices.length === 1) {
        const [claimed] = queue.splice(emptyArgsIndices[0]!, 1);
        return claimed?.item ?? null;
    }
    return null;
}
