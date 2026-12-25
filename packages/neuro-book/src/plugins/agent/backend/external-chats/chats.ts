/**
 * 外部对话（docs/specs/agent/external-sessions.md）：全部对话共用一个 `codex app-server` 进程，一场对话一个线程。
 *
 * - 一轮从 `send` 开始，在 `#finish` 结束，只有这两处改 `running`。`Turn` 对象就是这一轮的身份：每个异步步骤回来都先核对
 *   `live.turn === turn`，停止、崩溃已经收掉的那一轮，晚到的结果不起作用。
 * - 通知按 `threadId` 分路。没登记的线程是 Codex 自己派的子代理，整个忽略。
 * - 凭据（`credentials`）按线程每次开或续重新发，进程没了一起作废。
 */

import {randomBytes} from "node:crypto";
import {mkdir} from "node:fs/promises";
import {join} from "node:path";

import type {RuntimeClock} from "@notnotype/nb-runtime/lifecycle";

import {CHAT_PAGE_BYTES, CHAT_TITLE_LIMIT, resolveRuntime} from "../../shared/external-chats";
import type {ApprovalOutcome, ChatEvent, ChatFailure, ChatItem, ChatRecordItem, CodexCatalog, CodexOverview, CodexUsage, RuntimePick, TurnOutcome} from "../../shared/external-chats";
import type {ExternalCallResult} from "../../shared/contracts";
import {headOf} from "../external/text";
import {accountOf, bounded, catalogModel, configuredPick, itemCompleted, itemStarted, limitResetsAt, MCP_SERVER, requestFailure, threadParams, TOOL_TEXT_BYTES, turnFailure, usageOf} from "./codex";
import {locateCodex, startCodex} from "./process";
import type {CodexProcess} from "./process";
import {asObject} from "./rpc";
import type {JsonObject} from "./rpc";
import {createChat, loadChats, pickPatch} from "./store";
import type {ChatHeader, ChatRecord} from "./store";

/** 没有一场在跑满这么久就关掉 Codex。 */
export const IDLE_MS = 10 * 60_000;
/** 请 Codex 中断后等多久；还没收口就按已停止记下。 */
export const STOP_WAIT_MS = 10_000;
/** 增量攒多久写一条。 */
const FLUSH_MS = 100;
/** 开线程要等 Codex 把用户自己配的 MCP 也连一遍。 */
const THREAD_MS = 90_000;
const REQUEST_MS = 30_000;
const TITLE_FROM_TEXT = 40;
/** 模型清单至多翻这么多页：对方一直给下一页时不会没完。 */
const MODEL_PAGES = 10;
const NO_PICK: RuntimePick = {model: null, effort: null};

export type Report = (code: string, message: string, data?: Readonly<Record<string, unknown>>) => void;

export interface ExternalChatsOptions {
    /** 对话目录的父目录；Codex 的空工作目录也放在它旁边。 */
    readonly root: string;
    readonly clock: RuntimeClock;
    readonly env: NodeJS.ProcessEnv;
    /** 设置里写的可执行文件，没写为空串。 */
    readonly executable: () => string;
    /** 设置里新对话默认用的模型与思考等级。 */
    readonly defaults: () => RuntimePick;
    /** NeuroBook 的 MCP 入口此刻的地址；服务端还没在听时为 null。 */
    readonly endpoint: () => string | null;
    readonly toolTimeoutSeconds: number;
    /** 已登记作品的 id → 短名。 */
    readonly projectNames: () => Promise<ReadonlyMap<string, string>>;
    /** 撤下这场对话在等的审批。 */
    readonly cancelApprovals: (chat: string) => void;
    readonly waiting: (chat: string) => boolean;
    readonly report: Report;
}

interface Connection {
    readonly process: CodexProcess;
    readonly executable: string;
    /** 启动时读一次，看全貌时重读。 */
    catalog: CodexCatalog;
    /** 线程 id → 对话 id。 */
    readonly threads: Map<string, string>;
}

/** 一轮。`id` 是 Codex 的轮 id，交话的应答或 `turn/started` 先到的那个给出。 */
interface Turn {
    id: string | null;
    stopping: boolean;
    cancelTimer: () => void;
    /** 已经由自己的 MCP 写下结果的条目：Codex 随后报的同一个结果不再写。 */
    readonly answered: Set<string>;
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

type Prepared = {readonly ok: true; readonly connection: Connection} | {readonly ok: false; readonly failure: ChatFailure};
type Refusal<Code extends string> = {readonly ok: false; readonly code: Code};
type Done<Code extends string> = {readonly ok: true} | Refusal<Code>;

const NOT_FOUND = {ok: false, code: "not-found"} as const;
const DONE = {ok: true} as const;

/** `missing`：要登录而没登录。用自己的模型服务、不需要登录的配置没有账号，也不算没登录。 */
async function readAccount(codex: CodexProcess): Promise<{readonly account: CodexOverview["account"]; readonly missing: boolean}> {
    const response = await codex.rpc.request("account/read", {refreshToken: false}, REQUEST_MS);
    const account = accountOf(response);
    return {account, missing: account === null && response["requiresOpenaiAuth"] === true};
}

export class ExternalChats {
    readonly #live = new Map<string, Live>();
    readonly #credentials = new Map<string, string>();
    readonly #changed = new Set<() => void>();
    readonly #log = new Map<string, Set<(item: ChatRecordItem) => void>>();
    #connecting: Promise<Prepared> | null = null;
    #connection: Connection | null = null;
    /** 最近一次起来的那个程序是什么版本：没登录时进程已经关了，设置页照样写得出。 */
    #version: {readonly executable: string; readonly version: string | null} | null = null;
    #cancelIdle: () => void = () => undefined;
    #stopped: Promise<void> | null = null;

    private constructor(private readonly options: ExternalChatsOptions) {}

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
    async create(project: string | null, pick: RuntimePick = NO_PICK): Promise<string> {
        const record = createChat(this.options.root, {project, pick, now: this.options.clock.now()}, this.options.report);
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

    /** 在跑的那一轮不受影响：模型与思考等级随下一句话交给 Codex。 */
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
        this.#revoke(chat);
        this.#forgetThread(chat);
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

    async prepare(): Promise<{readonly ok: true; readonly catalog: CodexCatalog} | {readonly ok: false; readonly failure: ChatFailure}> {
        const prepared = await this.#ready();
        return prepared.ok ? {ok: true, catalog: prepared.connection.catalog} : prepared;
    }

    /** 程序、账号、模型清单与额度，都现问 Codex。额度走它自己的 `account/rateLimits/read`，NeuroBook 不碰登录凭据。 */
    async overview(reconnect: boolean): Promise<CodexOverview> {
        if (reconnect) this.#closeWhenIdle();
        const prepared = await this.#ready();
        const executable = prepared.ok ? prepared.connection.executable : (await locateCodex(this.options.executable(), this.options.env)).executable;
        const at = this.options.clock.now();
        const unusable = (failure: ChatFailure): CodexOverview => ({
            executable, version: this.#version?.executable === executable ? this.#version.version : null,
            failure, account: null, catalog: {models: [], configured: NO_PICK}, usage: {state: "none"}, at,
        });
        if (!prepared.ok) return unusable(prepared.failure);
        const {connection} = prepared;
        try {
            const {account} = await readAccount(connection.process);
            const [catalog, usage] = await Promise.all([readCatalog(connection.process, account !== null), readUsage(connection.process, account)]);
            // 清单这次没取到时留着上次的，免得选好的模型一下子没了。
            if (catalog.models.length > 0 || account === null) connection.catalog = catalog;
            return {executable, version: connection.process.version, failure: null, account, catalog: connection.catalog, usage, at};
        } catch (error) {
            return unusable({code: "start-failed", detail: error instanceof Error ? error.message : String(error)});
        }
    }

    /** 现在能不能用。开着的进程也要核对：启动之后用户可能退出了登录，或在设置里换了程序的位置。 */
    async #ready(): Promise<Prepared> {
        const running = this.#connection;
        if (running !== null) {
            const [login, {executable}] = await Promise.all([readAccount(running.process).catch(() => null), locateCodex(this.options.executable(), this.options.env)]);
            const missing = login?.missing === true;
            // 退出了登录的也关：登录回来之后要新起的进程才认。
            if (this.#connection === running && (missing || executable !== running.executable)) this.#closeWhenIdle();
            if (missing) return {ok: false, failure: {code: "not-logged-in"}};
        }
        const prepared = await this.#connect();
        if (prepared.ok) this.#scheduleIdle();
        return prepared;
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
        const turn: Turn = {id: null, stopping: false, cancelTimer: () => undefined, answered: new Set()};
        live.turn = turn;
        this.#cancelIdle();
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
        // 轮 id 还没到：`#start` 交完话会看到 `stopping`，由它来中断。
        if (turn.id !== null) this.#interrupt(live, turn.id);
        return DONE;
    }

    #interrupt(live: Live, turnId: string): void {
        // 中断不成（多半是刚好说完）不用管：收口由 `turn/completed` 或上面的计时给出。
        void this.#connection?.process.rpc.request("turn/interrupt", {threadId: live.record.header.thread, turnId}, REQUEST_MS).catch(() => undefined);
    }

    async #start(live: Live, turn: Turn, text: string): Promise<void> {
        const gone = (): boolean => live.turn !== turn;
        const prepared = await this.#connect();
        if (gone()) return;
        if (!prepared.ok) return this.#finish(live, "failed", prepared.failure);
        const {connection} = prepared;
        let step: "thread" | "turn" = "thread";
        try {
            const thread = await this.#thread(live, connection);
            if (gone()) return;
            if (typeof thread !== "string") return await this.#finish(live, "failed", thread);
            if (turn.stopping) return await this.#finish(live, "stopped");
            const {model, effort} = this.#runtime(live, connection);
            // 第一次用上的就定下来：之后改默认值只影响新对话。清单为空时没有核对过，不定。
            if (connection.catalog.models.length > 0) live.record.update(pickPatch({model: live.record.header.model ?? model, effort: live.record.header.effort ?? effort}));
            await this.#append(live, {type: "turn-started", model});
            step = "turn";
            // 模型与等级每一轮都写：Codex 把它们当作“这一轮与之后”的值，不写就是沿用上一轮的。
            const started = await connection.process.rpc.request("turn/start", {threadId: thread, input: [{type: "text", text, text_elements: []}], ...(model === null ? {} : {model}), ...(effort === null ? {} : {effort})}, REQUEST_MS);
            if (gone()) return;
            const id = asObject(started["turn"])["id"];
            if (typeof id === "string") turn.id = id;
            if (turn.stopping && turn.id !== null) this.#interrupt(live, turn.id);
        } catch (error) {
            if (gone()) return;
            await this.#finish(live, turn.stopping ? "stopped" : "failed", turn.stopping ? undefined : requestFailure(error, step));
        }
    }

    /** 这场对话的下一轮用什么。 */
    #runtime(live: Live, connection: Connection): RuntimePick {
        return resolveRuntime(connection.catalog, [pickOf(live.record.header), this.options.defaults()]);
    }

    /** 这场对话的线程：已经开着就用它，否则开或续一个并关掉它的记忆。 */
    async #thread(live: Live, connection: Connection): Promise<string | ChatFailure> {
        const {header} = live.record;
        if (header.thread !== null && connection.threads.get(header.thread) === header.id) return header.thread;
        const endpoint = this.options.endpoint();
        if (endpoint === null) return {code: "tools-unavailable"};
        const {rpc} = connection.process;
        this.#revoke(header.id);
        const credential = randomBytes(32).toString("base64url");
        this.#credentials.set(credential, header.id);
        const cwd = join(this.options.root, "workdir");
        await mkdir(cwd, {recursive: true});
        const params = threadParams({cwd, model: this.#runtime(live, connection).model, endpoint, credential, toolTimeoutSeconds: this.options.toolTimeoutSeconds});
        const start = (): Promise<JsonObject> => rpc.request("thread/start", params, THREAD_MS);
        const opened = header.thread === null ? await start() : await rpc.request("thread/resume", {...params, threadId: header.thread, excludeTurns: true}, THREAD_MS).catch(async (error: unknown) => {
            // Codex 一句话都没说过的线程可能还没存盘：续不上也没丢什么，开一个新的。
            const talked = (await live.record.events()).some(({event}) => event.type === "text" || event.type === "assistant");
            if (talked || requestFailure(error, "thread").code !== "thread-gone") throw error;
            return start();
        });
        const thread = asObject(opened["thread"])["id"];
        if (typeof thread !== "string") return {code: "failed", detail: "Codex did not return a thread id"};
        try {
            await rpc.request("thread/memoryMode/set", {threadId: thread, mode: "disabled"}, REQUEST_MS);
        } catch (error) {
            return {code: "memory-not-isolated", detail: error instanceof Error ? error.message : String(error)};
        }
        connection.threads.set(thread, header.id);
        if (header.thread !== thread) live.record.update({thread});
        return thread;
    }

    /** 这一轮的唯一出口。 */
    async #finish(live: Live, outcome: TurnOutcome, failure?: ChatFailure): Promise<void> {
        const {turn} = live;
        live.turn = null;
        live.closing = true;
        turn?.cancelTimer();
        if (turn !== null) this.options.cancelApprovals(live.record.header.id);
        const resetsAt = failure?.code === "usage-limit" ? await this.#limitResetsAt() : null;
        const {seq} = await this.#append(live, {type: "turn-finished", outcome, ...(failure === undefined ? {} : {failure: {...failure, ...(resetsAt === null ? {} : {resetsAt})}})});
        live.record.update({running: false, outcome, finished: seq, updatedAt: this.options.clock.now()});
        live.closing = false;
        await live.record.flush();
        this.#notify();
        this.#scheduleIdle();
        // 运行着的进程未必会重新读登录状态：关掉它，用户在终端里登录之后再发就是新的。
        if (failure?.code === "not-logged-in") this.#closeWhenIdle();
    }

    async #limitResetsAt(): Promise<number | null> {
        const response = await this.#connection?.process.rpc.request("account/rateLimits/read", {}, REQUEST_MS).catch(() => undefined);
        return response === undefined ? null : limitResetsAt(response);
    }

    // ─── Codex 进程 ─────────────────────────────────────────────────────

    #connect(): Promise<Prepared> {
        if (this.#connection !== null) return Promise.resolve({ok: true, connection: this.#connection});
        return (this.#connecting ??= this.#open().finally(() => {
            this.#connecting = null;
        }));
    }

    async #open(): Promise<Prepared> {
        const failed = (failure: ChatFailure): Prepared => ({ok: false, failure});
        const located = await locateCodex(this.options.executable(), this.options.env);
        if (located.executable === null) return failed({code: located.failure});
        const {executable} = located;
        const cwd = join(this.options.root, "workdir");
        await mkdir(cwd, {recursive: true});
        const threads = new Map<string, string>();
        let codex: CodexProcess;
        try {
            codex = await startCodex(executable, {cwd, env: this.options.env, clock: this.options.clock, onNotification: (method, params) => this.#notified(threads, method, params), onRequest: answer});
        } catch (error) {
            const detail = error instanceof Error ? error.message : String(error);
            this.options.report("codex-start-failed", "the Codex process did not start", {message: detail});
            return failed({code: "start-failed", detail});
        }
        this.#version = {executable, version: codex.version};
        let connection: Connection;
        try {
            const {account, missing} = await readAccount(codex);
            if (missing) {
                await codex.terminate();
                return failed({code: "not-logged-in"});
            }
            connection = {process: codex, executable, catalog: await readCatalog(codex, account !== null), threads};
        } catch (error) {
            await codex.terminate();
            return failed({code: "start-failed", detail: error instanceof Error ? error.message : String(error)});
        }
        // 等握手的这会儿应用开始停止了：`stop` 看不到还没登记的进程，由这里收掉。
        if (this.stopping) {
            await codex.terminate();
            return failed({code: "start-failed"});
        }
        this.#connection = connection;
        // 登记之后才挂：握手刚完就没了的进程也走这里，不会留下一个死连接。
        void codex.ended.then(() => this.#lost(connection));
        return {ok: true, connection};
    }

    /** 进程没了（崩溃，或空闲、停止时自己关的）：在跑的都按中断收口，线程与凭据作废。 */
    #lost(connection: Connection): void {
        if (this.#connection !== connection) return;
        this.#connection = null;
        this.#cancelIdle();
        this.#credentials.clear();
        for (const live of this.#live.values()) {
            const {turn} = live;
            // 还在等 `#connect` 的那一轮会自己重连，只收已经交给这个进程的。
            if (turn !== null && live.record.header.thread !== null && connection.threads.has(live.record.header.thread)) void this.#finish(live, turn.stopping ? "stopped" : "interrupted");
        }
    }

    #scheduleIdle(): void {
        this.#cancelIdle();
        this.#cancelIdle = this.options.clock.schedule(() => this.#closeWhenIdle(), IDLE_MS);
    }

    #closeWhenIdle(): void {
        const connection = this.#connection;
        if (connection === null || [...this.#live.values()].some(busy)) return;
        this.#lost(connection);
        void connection.process.terminate();
    }

    /** 应用停止：在跑的记成中断，等 Codex 的整棵进程树结束。 */
    stopAll(): Promise<void> {
        return (this.#stopped ??= (async () => {
            const connection = this.#connection;
            const connecting = this.#connecting;
            this.#connection = null;
            this.#cancelIdle();
            await Promise.all([...this.#live.values()].filter((live) => live.turn !== null).map((live) => this.#finish(live, "interrupted")));
            this.#cancelIdle();
            await connection?.process.terminate();
            await connecting;
            await Promise.all([...this.#live.values()].map((live) => live.record.flush()));
        })());
    }

    // ─── Codex 的通知 ───────────────────────────────────────────────────

    #notified(threads: ReadonlyMap<string, string>, method: string, params: JsonObject): void {
        const chat = typeof params["threadId"] === "string" ? threads.get(params["threadId"]) : undefined;
        const live = chat === undefined ? undefined : this.#live.get(chat);
        const turn = live?.turn ?? null;
        if (live === undefined || turn === null) return;
        // 上一轮等不到收口、已按停止记下之后，它剩下的条目带着旧的轮 id。
        const turnId = params["turnId"] ?? asObject(params["turn"])["id"];
        if (typeof turnId === "string") {
            if (turn.id === null) turn.id = turnId;
            else if (turn.id !== turnId) return;
        }
        switch (method) {
            case "item/agentMessage/delta": return this.#delta(live, "text", params);
            case "item/reasoning/summaryTextDelta":
            case "item/reasoning/textDelta": return this.#delta(live, "thinking", params);
            case "item/started": {
                const event = itemStarted(asObject(params["item"]));
                if (event !== null) void this.#append(live, event);
                return;
            }
            case "item/completed": {
                const item = asObject(params["item"]);
                if (item["server"] === MCP_SERVER && turn.answered.has(String(item["id"]))) return;
                const event = itemCompleted(item);
                if (event !== null) void this.#append(live, event);
                return;
            }
            case "turn/completed": {
                const {status, error} = asObject(params["turn"]);
                const outcome = turn.stopping || status === "interrupted" ? "stopped" : status === "failed" ? "failed" : "completed";
                void this.#finish(live, outcome, outcome === "failed" ? turnFailure(asObject(error)) : undefined);
                return;
            }
            default: return;
        }
    }

    #delta(live: Live, type: "text" | "thinking", params: JsonObject): void {
        const {itemId, delta} = params;
        if (typeof itemId !== "string" || typeof delta !== "string") return;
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
    credential(token: string): {readonly id: string; readonly project: string | null} | null {
        const id = this.#credentials.get(token);
        const live = id === undefined ? undefined : this.#live.get(id);
        return live === undefined ? null : {id: live.record.header.id, project: live.record.header.project};
    }

    called(chat: string, item: string | null, tool: string, args: unknown): void {
        const live = this.#live.get(chat);
        if (item !== null && live !== undefined && live.turn !== null) void this.#append(live, {type: "tool-called", item, tool, args: bounded(args) ?? {}});
    }

    answered(chat: string, item: string | null, result: ExternalCallResult): void {
        const live = this.#live.get(chat);
        if (item === null || live === undefined || live.turn === null) return;
        live.turn.answered.add(item);
        const text = headOf(result.text, TOOL_TEXT_BYTES);
        const details = result.details === undefined ? undefined : bounded(result.details);
        void this.#append(live, {
            type: "tool-result", item, ok: result.status === "ok", text,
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

    #revoke(chat: string): void {
        for (const [token, id] of [...this.#credentials]) if (id === chat) this.#credentials.delete(token);
    }

    #forgetThread(chat: string): void {
        for (const [thread, id] of [...(this.#connection?.threads ?? [])]) if (id === chat) this.#connection!.threads.delete(thread);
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

/** 模型清单与用户 Codex 配置里写的那一份。不是 OpenAI 账号（自己配的服务商）时没有清单可核对。 */
async function readCatalog(codex: CodexProcess, account: boolean): Promise<CodexCatalog> {
    const configured = configuredPick(await codex.rpc.request("config/read", {includeLayers: false}, REQUEST_MS).catch((): JsonObject => ({})));
    const models: CodexCatalog["models"] = [];
    let cursor: string | null = null;
    for (let page = 0; account && page < MODEL_PAGES; page += 1) {
        const listed: JsonObject = await codex.rpc.request("model/list", cursor === null ? {} : {cursor}, REQUEST_MS).catch((): JsonObject => ({}));
        if (Array.isArray(listed["data"])) models.push(...listed["data"].map(catalogModel).filter((model) => model !== null));
        cursor = typeof listed["nextCursor"] === "string" ? listed["nextCursor"] : null;
        if (cursor === null) break;
    }
    return {models, configured};
}

/** 只有 ChatGPT 账号有套餐额度；取不到不影响别的，照实说没取到。 */
async function readUsage(codex: CodexProcess, account: CodexOverview["account"]): Promise<CodexUsage> {
    if (account?.kind !== "chatgpt") return {state: "none"};
    return codex.rpc.request("account/rateLimits/read", {}, REQUEST_MS).then(usageOf, (error: unknown) => ({state: "failed", detail: headOf(error instanceof Error ? error.message : String(error), 2048)}));
}

/** Codex 来要的一律不给：命令、补丁、权限的询问在 `approvalPolicy: "never"` 下本不该来，来了也拒绝；其余回“不支持”。 */
function answer(method: string): JsonObject {
    switch (method) {
        case "item/commandExecution/requestApproval":
        case "item/fileChange/requestApproval": return {decision: "decline"};
        case "execCommandApproval":
        case "applyPatchApproval": return {decision: "denied"};
        case "mcpServer/elicitation/request": return {action: "decline", content: null, _meta: null};
        default: throw new Error(`NeuroBook does not support ${method}`);
    }
}
