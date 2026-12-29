/**
 * `SessionCore`：一个打开的会话的共享对象，持有日志句柄、全部事件、各节点的状态、队列与装配结果。
 * `run/`、`view/`、`session/` 只经它读写。
 *
 * 写入的顺序固定为“先落盘、再归约、再推帧”（session.md 输出 12）：`write` 先在临时状态上给每条事件分配 id、seq、
 * 父节点与位置章，交给存储；存储成功之后才把事件与状态提交进内存、推出 `log` 帧。存储失败时句柄进损坏状态，
 * 这一批不归约、不推帧，之后的写入都得 `LogBrokenError`。`write` 只能在队列的一项里调用。
 *
 * 状态：path 一侧每个节点存一份“这条事件之后”的快照（没变的片共享对象），回退与切分支只换叶子；
 * session 一侧只有当前一份（session 事件线性、不随回退）。
 */

import type {AttachmentPort} from "../api/index.js";
import {DISPLAY_TEXT_BYTES} from "../api/index.js";
import {hasUsage} from "../api/model.js";
import {createAttachmentResolver} from "./attachments.js";
import type {AttachmentResolver} from "./attachments.js";
import {randomBytes} from "node:crypto";
import type {Clock, EventDisplay, Frame, JsonValue, LogEvent, LogHandle, LogStore, Position, SessionHeader, Spend, StorageResult, Usage} from "../api/index.js";
import type {Assembly} from "../extension/assemble.js";
import type {StateAt} from "../extension/ctx.js";
import {deepFreeze} from "../state/freeze.js";
import {initialPathKernel, initialSessionKernel, reducePathKernel, reduceSessionKernel, type PathKernelState, type SessionKernelState} from "../state/kernel-state.js";
import {initialSnapshot, reduceSnapshot, type ReduceProblem, type Snapshot} from "../state/snapshot.js";
import type {EventDraft} from "../state/draft.js";
import {ViewCache} from "../view/cache.js";
import {modelTextOf} from "../view/format.js";
import {renderSources} from "../view/request.js";
import {Diagnostics, type DiagnosticInput} from "./diagnostics.js";

export type {EventDraft};
import {WriteQueue} from "./queue.js";

export interface PathState {
    readonly kernel: PathKernelState;
    readonly extensions: Snapshot;
}
export interface SessionState {
    readonly kernel: SessionKernelState;
    readonly extensions: Snapshot;
}

export class LogBrokenError extends Error {
    constructor(readonly detail: unknown) {
        super("the session log is broken: a write failed earlier");
        this.name = "LogBrokenError";
    }
}

/** 位置章：进行中的轮还没有回复时是附带内容，有了回复就是最后一步之后，没有进行中的轮是“等下一轮”。 */
function positionFor(state: PathKernelState): Position {
    const current = state.history.current;
    if (current === null) return {kind: "next-turn"};
    const last = current.steps.at(-1);
    return last === undefined ? {kind: "attachment", turn: current.id} : {kind: "after-step", turn: current.id, step: last.reply.id};
}
/** 回复与工具结果的位置由轮的结构决定，不盖章。 */
const STRUCTURAL = new Set(["assistant", "toolResult"]);

/**
 * 只有运行循环会写的内核路径事件。暂停期间内核也可能写的（`extensionFailed`、`reactionLimit`、异步提问的 `interactionResolved`）
 * 不在里面；扩展的事件类型都带扩展前缀，不会撞上。
 */
const RUN_CONTENT = new Set([
    "turnStarted", "input", "steer", "hostNotice", "toolsAnnounced", "modelStarted", "assistant", "modelEnded", "modelFailed", "continued",
    "toolStarted", "toolResult", "nestedToolStarted", "nestedToolResult", "interactionRequested", "compaction", "notice", "turnEnded", "runEnded",
]);

export interface CoreOptions {
    readonly header: SessionHeader;
    readonly store: LogStore;
    /** 打开的会话一开始就有句柄；新建的会话没有，第一批由 `create` 连同会话头一起写下之后才有。 */
    readonly handle: LogHandle | null;
    readonly assembly: Assembly;
    readonly clock: Clock;
    /** 开发模式：冻结状态与事件（改了就抛错），视图做前缀与提交检查（harness/profile.md 输出 19）。 */
    readonly dev: boolean;
    readonly attachments?: AttachmentPort;
}

/** 会话关闭之后还有写入（迟到的回调）。只写诊断，不进日志。 */
export class SessionClosedError extends Error {
    constructor() {
        super("the session is closed; the write is dropped");
        this.name = "SessionClosedError";
    }
}

/**
 * 收件箱的一项：一个写入批与写它的扩展。`leaf` 只有斜杠命令的写入有：命令开始那一刻的叶子，写出前再判一次（runtime.md 输出 137）。
 */
export interface InboxEntry {
    readonly drafts: EventDraft[];
    readonly source: string;
    readonly leaf?: string | null;
}

export const NO_SPEND: Spend = {cost: 0, unpriced: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0};

export class SessionCore {
    readonly header: SessionHeader;
    readonly store: LogStore;
    readonly clock: Clock;
    readonly dev: boolean;
    readonly queue = new WriteQueue();
    readonly diagnostics = new Diagnostics();
    /** 视图记住的已提交轮的渲染与开发检查的上一次渲染（不进日志）。 */
    readonly view = new ViewCache();
    /** 把请求里的附件引用换成图片（runtime.md 输出 82）。 */
    readonly attachments: AttachmentResolver;
    readonly events: LogEvent[] = [];
    readonly byId = new Map<string, LogEvent>();
    /** 受理过的指令：`commandId` → 第一次的结果。由 `commandAccepted` 建，重开时从日志重建。 */
    readonly commands = new Map<string, {name: string; value: JsonValue; seq: number; argsHash?: string}>();
    assembly: Assembly;
    leaf: string | null = null;
    /**
     * 回退、切分支（`leafChanged`）停在一次没收口的运行上之后，还没有人接着跑它（`runResumed`）或开新运行（`runStarted`）。
     * 此时叶子上的运行是暂停的，不是进程崩溃留下的半截（runtime.md 输出 35、session.md 输出 15、27）。
     * 由这三种事件改，另加运行循环才写的内核事件（`RUN_CONTENT`，给旧日志用）。暂停期间扩展反应、`mount` 的外部事实、
     * `setState` 写下的 path 事件都不说明运行被接着跑了，按“叶子最后由谁写”判会把暂停误判成中断。
     */
    runPaused = false;
    /** 会话内单调增加的模型请求序号（跨分支不重复）。 */
    requestCounter = 0;
    /**
     * 会话累计的费用（docs/specs/harness/runtime.md 输出 70）：按日志里全部事件算，不分分支，所以放在这里而不是 path 或 session 的状态里，
     * 回退不减，早于这段代码写下的日志打开时也算得出来。
     */
    spend: Spend = NO_SPEND;
    broken = false;
    /** 会话已关闭：之后的写入得 `SessionClosedError`，订阅已清空（runtime.md 输出 53）。 */
    closed = false;
    /** `mount` 超时或抛错的扩展：不再派发给它，归约照常。 */
    readonly failedExtensions = new Set<string>();
    /** 运行中被撤回的插件扩展：这次运行里跳过它的处理函数、拦截与槽，归约照常；空闲时重新装配后清空（runtime.md 输出 57）。 */
    readonly revoked = new Set<string>();

    /**
     * 这个扩展此刻不参与派发（反应、拦截链、预览的拦截都只经这里）：`mount` 失败过，运行中被撤回，或句柄坏了。句柄坏了时
     * 对全部扩展为真，含 Profile 自己的处理函数与拦截（runtime.md 输出 128）。
     */
    inactive(id: string): boolean {
        return this.broken || this.failedExtensions.has(id) || this.revoked.has(id);
    }

    /**
     * 取出收件箱里此刻的全部条目，按到达顺序交回写入批。写它的扩展此刻已不参与（运行中被撤回）的丢掉、写诊断：撤回之后它的
     * 入口都跳过（extensions.md 输出 26），排着的外部事实同样不写。斜杠命令的写入另判叶子：命令开始那一刻的叶子已不在当前路径上
     * （回退、切分支）的丢掉（runtime.md 输出 137）。句柄坏了时整箱丢掉，同样逐条留诊断（同 `mount` 里句柄已坏时的写入）。
     */
    takeInbox(): EventDraft[][] {
        const entries = this.inbox.splice(0);
        const dropped = (entry: InboxEntry, subject: string, why: string) => this.diagnostics.add({code: "late-result-dropped", extension: entry.source, entry: entry.leaf === undefined ? "mount" : "slash", subject, message: `${entry.source} ${entry.leaf === undefined ? "queued external facts" : "has writes of a slash command queued"}; ${why}`}, this.head);
        if (this.broken) {
            for (const entry of entries) dropped(entry, "log-broken", "the session log broke before they were written, so they are dropped");
            return [];
        }
        const batches: EventDraft[][] = [];
        for (const entry of entries) {
            if (this.inactive(entry.source)) dropped(entry, "inactive", "the extension is no longer active in this session, so they are dropped");
            else if (entry.leaf !== undefined && !this.onPath(entry.leaf)) dropped(entry, "leaf-changed", "the conversation moved off the leaf the command started on, so they are dropped");
            else batches.push(entry.drafts);
        }
        return batches;
    }

    /** 这个节点在当前叶子到根的路径上（null 是根，总在）。 */
    onPath(node: string | null): boolean {
        if (node === null) return true;
        for (let id: string | null = this.leaf; id !== null; id = this.byId.get(id)?.parent ?? null) if (id === node) return true;
        return false;
    }

    /**
     * 视图不拼这个扩展的槽：运行中被撤回，或句柄坏了（全部扩展，含 Profile 的 `contribute`；Profile 的模板照用，runtime.md 输出 128）。
     * 与 `inactive` 不同：`mount` 失败的扩展的槽照拼，这是闸门之前就有的行为，这里不改。
     */
    excludedFromView(id: string): boolean {
        return this.broken || this.revoked.has(id);
    }
    /**
     * 运行中到达的外部事实，每项一个写入批，`source` 是写它的扩展。经 `takeInbox` 取出：运行的边界与收口都写出它们
     * （runtime.md 输出 139），不留到下一次运行。
     */
    readonly inbox: InboxEntry[] = [];
    /** 幂等键：`来源\0键`。 */
    readonly #keys = new Set<string>();
    /** 刚写下的这一批里每条事件之后的状态：反应要读“这条事件写入之后”的状态。下一次写入时清空。 */
    #batchStates = new Map<string, StateAt>();
    #pathStates = new Map<string, PathState>();
    #initialPath: PathState;
    #session: SessionState;
    #listeners = new Set<(frame: Frame) => void>();
    #brokenListeners = new Set<() => void>();
    #noticesSeen = 0;
    #handle: LogHandle | null;
    /** path 事件按父节点的子节点索引（回退、切分支、兄弟节点的查询用）。 */
    readonly #children = new Map<string | null, string[]>();

    constructor(options: CoreOptions) {
        this.header = options.header;
        this.attachments = createAttachmentResolver(options.attachments, (input) => this.diagnostics.add(input, this.head));
        this.store = options.store;
        this.#handle = options.handle;
        this.clock = options.clock;
        this.dev = options.dev;
        this.assembly = options.assembly;
        this.#initialPath = {kernel: initialPathKernel, extensions: initialSnapshot(options.assembly.reducers, "path", options.dev)};
        this.#session = {kernel: initialSessionKernel(), extensions: initialSnapshot(options.assembly.reducers, "session", options.dev)};
        this.diagnostics.subscribe((diagnostic) => this.#emit({type: "diagnostic", diagnostic}));
    }

    /** 日志句柄；新建的会话在 `create` 成功之前是 null，之后不再变。 */
    get handle(): LogHandle | null {
        return this.#handle;
    }

    get head(): number {
        return this.events.at(-1)?.seq ?? 0;
    }

    get session(): SessionState {
        return this.#session;
    }

    pathState(id: string | null): PathState {
        if (id === null) return this.#initialPath;
        const state = this.#pathStates.get(id);
        if (state === undefined) throw new Error(`no state for node ${id}`);
        return state;
    }

    get leafState(): PathState {
        return this.pathState(this.leaf);
    }

    /** 某个叶子上扩展看到的全部状态。 */
    /**
     * 占一个请求序号。要在写 `modelStarted` 之前同步占：并发的审批请求都在等写入，读 `requestCounter + 1` 会拿到同一个号。
     * 序号只要单调，没写下事件的（被拦下、写失败）留空洞。
     */
    reserveRequest(): number {
        this.requestCounter += 1;
        return this.requestCounter;
    }

    stateAt(leaf: string | null = this.leaf): StateAt {
        const path = this.pathState(leaf);
        return {path: path.extensions, session: this.#session.extensions, history: path.kernel.history, settings: this.#session.kernel.settings, continued: path.kernel.continued, spend: this.spend};
    }

    /** 从根到 `leaf` 的路径上的事件。 */
    pathTo(leaf: string | null = this.leaf): LogEvent[] {
        const out: LogEvent[] = [];
        for (let event = leaf === null ? undefined : this.byId.get(leaf); event !== undefined; event = event.parent === null ? undefined : this.byId.get(event.parent)) out.push(event);
        return out.reverse();
    }

    newId(): string {
        for (;;) {
            const id = randomBytes(6).toString("hex");
            if (!this.byId.has(id)) return id;
        }
    }

    // ---------- 归约 ----------

    #reduceProblem = (problem: ReduceProblem): void => {
        const event = problem.event;
        this.diagnostics.add({code: "reduce-threw", extension: problem.extension, entry: "reduce", event: {id: event.id, type: event.type, seq: event.seq}, message: `reduce of ${problem.extension} threw on ${event.type}; the patch is ignored`, cause: problem.error}, event.seq);
    };

    /** 在给定状态上归约一条事件（纯计算，不改内存里的会话）。 */
    #reduce(path: PathState, session: SessionState, event: LogEvent, onProblem: (problem: ReduceProblem) => void = this.#reduceProblem): {path: PathState; session: SessionState} {
        // 扩展事件的版本高于拥有者现在声明的（插件降级后打开新日志）：留在日志里，扩展不归约它（session.md 输出 14）。
        const declared = this.assembly.eventVersions.get(event.type);
        const reducers = declared !== undefined && event.version > declared ? [] : this.assembly.reducers;
        if (reducers.length === 0 && declared !== undefined) {
            this.diagnostics.add({code: "event-version-unsupported", extension: event.source, entry: "reduce", event: {id: event.id, type: event.type, seq: event.seq}, params: {version: event.version, declared}, message: `${event.type} has version ${event.version} but ${event.source} declares ${declared}; the event is not reduced`}, event.seq);
        }
        const options = {freeze: this.dev, onProblem};
        if (event.scope === "path") {
            return {path: {kernel: reducePathKernel(path.kernel, event), extensions: reduceSnapshot(reducers, path.extensions, event, "path", options)}, session};
        }
        return {path, session: {kernel: reduceSessionKernel(session.kernel, event), extensions: reduceSnapshot(reducers, session.extensions, event, "session", options)}};
    }

    /** 把一条已经在盘上的事件放进内存：事件表、索引、叶子与状态。 */
    #commit(event: LogEvent, path: PathState, session: SessionState): void {
        this.events.push(event);
        this.byId.set(event.id, event);
        if (event.scope === "path") {
            this.#pathStates.set(event.id, path);
            this.leaf = event.id;
            const siblings = this.#children.get(event.parent);
            if (siblings === undefined) this.#children.set(event.parent, [event.id]);
            else siblings.push(event.id);
        } else if (event.type === "leafChanged") {
            this.leaf = (event.data as {leaf: string | null}).leaf;
            this.runPaused = true;
        }
        // 接着跑暂停的运行或开了新运行：之后在它写下第一条路径事件之前中断的，重开时按中断恢复，不再当成暂停。
        if (event.type === "runResumed" || event.type === "runStarted") this.runPaused = false;
        // 有 `runResumed` 之前写下的旧日志，接着跑暂停的运行时只写受理记录：之后循环写下的运行内容同样说明它被接着跑了。
        // 新日志里这些事件总在 `runResumed` 或 `runStarted` 之后，结论不变。
        else if (event.scope === "path" && RUN_CONTENT.has(event.type)) this.runPaused = false;
        this.#session = session;
        if (event.type === "commandAccepted") {
            const data = event.data as {commandId: string; name: string; value: JsonValue; argsHash?: string};
            this.commands.set(data.commandId, {name: data.name, value: data.value, seq: event.seq, ...(data.argsHash === undefined ? {} : {argsHash: data.argsHash})});
        }
        if (event.key !== undefined) this.#keys.add(`${event.source}\u0000${event.key}`);
        // 被模型拦截直接给出的回复、拦下的请求没有 modelStarted，序号也要算进来（runtime.md 输出 22）。
        if (event.type === "modelStarted" || event.type === "assistant" || event.type === "modelEnded" || event.type === "modelFailed") this.requestCounter = Math.max(this.requestCounter, (event.data as {request: number}).request);
        if (event.type === "assistant" || event.type === "modelEnded" || event.type === "modelFailed") {
            const usage = (event.data as {usage?: Usage}).usage;
            if (usage !== undefined && hasUsage(usage)) {
                const {spend} = this;
                this.spend = {
                    cost: spend.cost + (usage.cost ?? 0),
                    unpriced: spend.unpriced + (usage.cost === null ? 1 : 0),
                    input: spend.input + usage.input,
                    output: spend.output + usage.output,
                    cacheRead: spend.cacheRead + usage.cacheRead,
                    cacheWrite: spend.cacheWrite + usage.cacheWrite,
                };
            }
        }
    }

    /** 打开会话时照日志归约，不跑反应。 */
    load(events: readonly LogEvent[]): void {
        for (const event of events) {
            const base = event.scope === "path" ? this.pathState(event.parent) : this.leafState;
            const next = this.#reduce(base, this.#session, event);
            this.#commit(this.dev ? deepFreeze(event) : event, next.path, next.session);
        }
    }

    /**
     * 换了装配（`changeProfile`）：按新的归约函数从头重新归约内存里的全部事件。只在会话空闲、队列的一项里调用。
     * 事件、叶子、幂等键都不变；视图的提交缓存按装配对象作废。
     */
    reassemble(assembly: Assembly): void {
        this.assembly = assembly;
        this.#initialPath = {kernel: initialPathKernel, extensions: initialSnapshot(assembly.reducers, "path", this.dev)};
        this.#session = {kernel: initialSessionKernel(), extensions: initialSnapshot(assembly.reducers, "session", this.dev)};
        this.#pathStates = new Map();
        this.#batchStates = new Map();
        // mount 失败与撤回的标记属于上一次装配；新装配的 mount 重新判定。
        this.failedExtensions.clear();
        this.revoked.clear();
        for (const event of this.events) {
            const next = this.#reduce(event.scope === "path" ? this.pathState(event.parent) : this.#initialPath, this.#session, event);
            if (event.scope === "path") this.#pathStates.set(event.id, next.path);
            this.#session = next.session;
        }
    }

    /** path 事件的子节点（按 seq），走子节点索引。 */
    childrenOf(id: string | null): LogEvent[] {
        return (this.#children.get(id) ?? []).map((child) => this.byId.get(child)!);
    }

    /** 一个节点所在子树里最近写入的 path 事件（切分支落到那条分支的末端），O(子树大小)。 */
    latestIn(id: string): LogEvent {
        let latest = this.byId.get(id)!;
        const stack = [id];
        while (stack.length > 0) {
            const node = this.byId.get(stack.pop()!)!;
            if (node.seq > latest.seq) latest = node;
            stack.push(...(this.#children.get(node.id) ?? []));
        }
        return latest;
    }

    // ---------- 写入 ----------

    /**
     * 写一个批。只能在队列的一项里调用。返回写下的事件（带 id 与 seq）。
     * 批里的 path 事件依次接在上一条下面；conv 事件按写入时的轮盖位置章。
     */
    async write(drafts: readonly EventDraft[]): Promise<LogEvent[]> {
        if (this.closed) throw new SessionClosedError();
        if (this.broken) throw new LogBrokenError(null);
        if (this.#handle === null) throw new Error("write before the session log was created");
        if (drafts.length === 0) return [];
        const staged = this.#stage(drafts, this.#reduceProblem, this.#report);
        if (staged.length === 0) return [];
        const stored = await this.store.append(this.#handle, staged.map((item) => item.event));
        this.#drainNotices();
        if (!stored.ok) {
            this.broken = true;
            for (const listener of this.#brokenListeners) listener();
            throw new LogBrokenError(stored);
        }
        return this.#commitStaged(staged);
    }

    /**
     * 新建会话的第一批（session.md 输出 29）：编号与 `write` 相同，写入交给 `store.create`，会话头与这一批一次写下，成功后才有句柄。
     * 存储失败按它的码交回，核心不进损坏状态、内存不变，可以带 `replaces` 再调（输出 30）。只能在队列的一项里调用；
     * 写下之后紧接着派发这一批的反应（`reactToWritten`），与 `write` 一样。
     */
    async create(drafts: readonly EventDraft[], options?: {readonly replaces?: SessionHeader}): Promise<StorageResult<LogEvent[]>> {
        if (this.closed) throw new SessionClosedError();
        if (this.#handle !== null) throw new Error("the session log was already created");
        const staged = this.#stage(drafts, this.#reduceProblem, this.#report);
        const created = await this.store.create(this.header, staged.map((item) => item.event), options);
        if (!created.ok) return created;
        this.#handle = created.value;
        this.#drainNotices();
        return {ok: true, value: this.#commitStaged(staged)};
    }

    /** 已落盘的一批进内存：归约结果、各条事件之后的状态，推 `log` 帧。 */
    #commitStaged(staged: readonly {event: LogEvent; path: PathState; session: SessionState}[]): LogEvent[] {
        this.#batchStates = new Map();
        for (const item of staged) {
            this.#commit(this.dev ? deepFreeze(item.event) : item.event, item.path, item.session);
            this.#batchStates.set(item.event.id, {path: item.path.extensions, session: item.session.extensions, history: item.path.kernel.history, settings: item.session.kernel.settings, continued: item.path.kernel.continued, spend: this.spend});
            this.#emit({type: "log", event: item.event});
        }
        return staged.map((item) => item.event);
    }

    /**
     * 这些事件接在当前叶子之后时的状态：只在内存里归约，不写日志、不改会话（预览下一次请求用，runtime.md 输出 55）。
     * 投影里归约抛错不写诊断：真正写下时会再归约一次、那时再报。
     */
    project(drafts: readonly EventDraft[]): StateAt {
        const last = this.#stage(drafts, () => undefined, () => undefined).at(-1);
        if (last === undefined) return this.stateAt();
        return {path: last.path.extensions, session: last.session.extensions, history: last.path.kernel.history, settings: last.session.kernel.settings, continued: last.path.kernel.continued, spend: this.spend};
    }

    #report = (input: DiagnosticInput): void => {
        this.diagnostics.add(input, this.head);
    };

    /**
     * 要显示的扩展事件的显示信息（session.md 输出 32、extensions.md 输出 40）；不显示的交回 undefined。
     * 所有扩展事件的写入（反应、`mount` 的外部事实、斜杠命令的写入批）都经 `#stage`，所以盖章只在这一处，不会漏路径。
     * `conv` 的文字用 `format` 渲染它的同一套优先级（`modelTextOf`），界面上的字就是模型看到的字；
     * 内核自己的事件、片的 `stateSet` 没有声明，不在 `eventDisplays` 里，天然不盖。
     */
    #displayOf(event: LogEvent, report: (input: DiagnosticInput) => void): EventDisplay | undefined {
        const declared = this.assembly.eventDisplays.get(event.type);
        if (declared === undefined) return undefined;
        const slash = event.type.lastIndexOf("/");
        const extension = event.type.slice(0, slash);
        const name = event.type.slice(slash + 1);
        let text: unknown;
        if (event.kind === "conv") {
            text = modelTextOf(renderSources(this.assembly, ({extension: owner, event: rendered, error}) => report({
                code: "render-threw",
                extension: owner,
                entry: "render",
                event: {id: rendered.id, type: rendered.type, seq: rendered.seq},
                message: `render of ${rendered.type} in ${owner} threw; the default text is used`,
                cause: error,
            })), event);
            // render 交回 null 或空串时模型看不到这条（format.ts 不出块），界面也不显示。
            if (text === null || text === "") return undefined;
        } else {
            text = (event.data as {text?: unknown} | null)?.text;
        }
        // 绕过类型的 render 可能交回数字、对象或 Promise；不当成文字写进日志（extensions.md 输出 40）。
        if (typeof text !== "string") {
            report({code: "display-text-missing", extension, entry: "host", subject: name, params: {event: name}, message: `${event.type} is displayed but its text is not a string; it is written without display`, hint: event.kind === "conv" ? "make render return a string or null" : "put the text to show in data.text, or drop display from the event declaration"});
            return undefined;
        }
        // 内核不知道插件的显示名，没写标题时用扩展 id 的最后一段加事件名。
        const label = declared.label ?? `${extension.slice(extension.lastIndexOf(".") + 1)} · ${name}`;
        const own = (event.data as {text?: unknown} | null)?.text;
        return text === own ? {label, modelVisible: event.kind === "conv"} : {label, text: fitDisplayText(text), modelVisible: event.kind === "conv"};
    }

    /**
     * 给一批草稿编上 id、seq、父节点与位置章、显示信息，并在当前叶子上依次归约（纯计算）。
     * `onProblem` 与 `report` 收归约与盖章时的问题；投影（`project`）不写诊断，真正写下时再报。
     */
    #stage(drafts: readonly EventDraft[], onProblem: (problem: ReduceProblem) => void, report: (input: DiagnosticInput) => void): {event: LogEvent; path: PathState; session: SessionState}[] {
        let leaf = this.leaf;
        let path = this.leafState;
        let session = this.#session;
        let seq = this.head;
        const at = this.clock.now();
        const staged: {event: LogEvent; path: PathState; session: SessionState}[] = [];
        // 幂等键在这里统一判：反应与 mount 在排进队列之前只查得到已提交的键，同一批里、或排在同一队列里的两条同键事件
        // 都会走到这里。命中的不写，也就不引出反应；写下两条同来源同键的事件会让日志重开时校验不过。
        const keys = new Set<string>();
        for (const draft of drafts) {
            if (draft.key !== undefined) {
                const key = `${draft.source ?? "kernel"}\u0000${draft.key}`;
                if (this.#keys.has(key) || keys.has(key)) continue;
                keys.add(key);
            }
            seq += 1;
            const base: LogEvent = {
                id: this.newId(),
                seq,
                at: draft.at ?? at,
                parent: draft.scope === "path" ? leaf : null,
                scope: draft.scope,
                kind: draft.kind,
                type: draft.type,
                version: draft.version ?? 1,
                source: draft.source ?? "kernel",
                ...(draft.cause === undefined ? {} : {cause: draft.cause}),
                ...(draft.depth === undefined ? {} : {depth: draft.depth}),
                ...(draft.key === undefined ? {} : {key: draft.key}),
                ...(draft.kind === "conv" && !STRUCTURAL.has(draft.type) ? {position: positionFor(path.kernel)} : {}),
                data: draft.data,
            };
            const display = this.#displayOf(base, report);
            const event: LogEvent = display === undefined ? base : {...base, display};
            const next = this.#reduce(path, session, event, onProblem);
            if (event.scope === "path") leaf = event.id;
            else if (event.type === "leafChanged") {
                leaf = (event.data as {leaf: string | null}).leaf;
                next.path = this.pathState(leaf);
            }
            path = next.path;
            session = next.session;
            staged.push({event, path: next.path, session: next.session});
        }
        return staged;
    }

    /** 刚写下的那一批里某条事件之后的状态（只在下一次写入之前有效）。 */
    stateAfter(eventId: string): StateAt {
        const state = this.#batchStates.get(eventId);
        if (state === undefined) throw new Error(`no state recorded for ${eventId}; read it right after the write`);
        return state;
    }

    hasKey(source: string, key: string): boolean {
        return this.#keys.has(`${source}\u0000${key}`);
    }

    /** 存储层累积的通知转成诊断。 */
    #drainNotices(): void {
        if (this.#handle === null) return;
        const notices = this.#handle.notices;
        for (; this.#noticesSeen < notices.length; this.#noticesSeen += 1) {
            const notice = notices[this.#noticesSeen]!;
            const params = Object.fromEntries(Object.entries(notice.detail).filter((entry): entry is [string, string | number | boolean] => ["string", "number", "boolean"].includes(typeof entry[1])));
            this.diagnostics.add({code: notice.code, entry: "storage", params, message: `storage: ${notice.code}`}, this.head);
        }
    }

    /** 打开会话之后把存储层在打开时留下的通知报出来。 */
    reportOpenNotices(): void {
        this.#drainNotices();
    }

    // ---------- 帧 ----------

    /**
     * 帧在落盘与归约之后推出，订阅者抛错不能反过来打断提交（一批里后面的事件还没归约），只写诊断，后面的订阅者与帧照常。
     * 在诊断帧上抛错不再写诊断：写了又推一帧诊断，会一直循环。
     */
    #emit(frame: Frame): void {
        for (const listener of [...this.#listeners]) {
            try {
                listener(frame);
            } catch (error) {
                if (frame.type !== "diagnostic") this.diagnostics.add({code: "subscriber-threw", entry: "host", subject: frame.type, message: `a subscriber threw on a ${frame.type} frame`, cause: error}, this.head);
            }
        }
    }

    emit(frame: Frame): void {
        this.#emit(frame);
    }

    /** 关闭的最后一步（日志关闭之前）：之后不再写入、不再推帧。 */
    close(): void {
        this.closed = true;
        this.#listeners.clear();
    }

    subscribe(listener: (frame: Frame) => void): () => void {
        this.#listeners.add(listener);
        return () => this.#listeners.delete(listener);
    }

    /** 句柄坏的那一刻（写失败的同一个同步步骤里，`broken` 已为真）按登记的先后同步调用；会话靠这个先后让扩展先于状态帧失效。 */
    onBroken(listener: () => void): () => void {
        this.#brokenListeners.add(listener);
        return () => this.#brokenListeners.delete(listener);
    }
}

/** 截到 `DISPLAY_TEXT_BYTES` 字节以内（按码点，不切开字符），截了的以“…”结尾。 */
function fitDisplayText(text: string): string {
    const encoder = new TextEncoder();
    if (encoder.encode(text).length <= DISPLAY_TEXT_BYTES) return text;
    const budget = DISPLAY_TEXT_BYTES - encoder.encode("…").length;
    let used = 0;
    let end = 0;
    for (const char of text) {
        const size = encoder.encode(char).length;
        if (used + size > budget) break;
        used += size;
        end += char.length;
    }
    return `${text.slice(0, end)}…`;
}
