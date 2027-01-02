/**
 * 宿主面：新建、打开、关闭会话，以及会话对外的 `SessionApi`（提案第 14 节）。
 *
 * 打开的顺序（session.md“状态与转换”）：取锁、修复与校验（存储）→ 按会话头解析 Profile 并装配 → 归约（要用扩展的
 * `reduce`，所以在装配之后）→ 比对 Profile 哈希，不同就写 `profileChanged{code-updated}` → 恢复 → 装上扩展。
 * 这些都完成之后才受理指令。Profile 解析不到或装配失败时会话以只读打开：能查询，不受理会改变对话的指令。
 *
 * 关闭的顺序：拒绝新指令 → 中止并等收口 → 等队列清空 → 摘下扩展 → 释放工具实现 → 关日志与锁。关闭之后迟到的回调不写日志。
 */

import {createHash, randomBytes} from "node:crypto";
import {Value} from "typebox/value";
import type {TSchema} from "typebox";
import type {AnyProfile, Frame, InputFate, LogHandle, ModelInfo, ModelResolution, OutboundContext, Resources, ToolSessionContext, CreateSessionOptions, Issuer, JsonValue, LogEvent, SessionApi, SessionEnv, SessionHeader, SessionSnapshot, StorageResult} from "../api/index.js";
import {LOG_FORMAT} from "../api/index.js";
import {byField} from "../run/input.js";
import {LogBrokenError, SessionCore, type EventDraft} from "../dispatch/core.js";
import {Mounts} from "../dispatch/mount.js";
import {SlashCommands, slashInfos, slashTable} from "./slash.js";
import {reactToWritten, writeAndReact, type ReactHost} from "../dispatch/reactions.js";
import type {ViewEnvironment} from "../extension/ctx.js";
import {assemble, type Assembly} from "../extension/assemble.js";
import {gateDraft} from "../run/wake.js";
import {abortCommand, accept, archiveCommand, type Outcome, changeSettingsCommand, clearCommand, editCommand, enqueueCommand, importHistoryCommand, noticeCommand, wakeIfDue, releaseCommand, reloadCommand, removeCommand, removeNoticeCommand, resumeCommand, retireCommand, sendCommand, setGeneratedMetaCommand, setTitleCommand, startCommand, type CommandHost} from "../run/commands.js";
import {compact, compactionCuts, estimateContext, triggerPoint} from "../compaction/compact.js";
import {requestEffort} from "../api/reasoning.js";
import {resolveCommand} from "../run/interaction.js";
import {previewRequest} from "./preview.js";
import {ProcessInterrupt} from "../run/writes.js";
import {replyText} from "../api/reply.js";
import type {ContentBlock} from "../api/model.js";
import {branchPointsOf, pathEventsAfter, rewindCommand, rewindTargets, siblingsOf, switchBranchCommand} from "../run/tree.js";
import {RunControl} from "../run/control.js";
import {recoveryDrafts} from "../run/recover.js";
import {runResultOf} from "../run/results.js";
import {toolInfo} from "../run/tool-call.js";
import {ToolBox} from "../run/tools.js";
import {canonicalJson} from "../log/json.js";
import {isSessionOwner} from "../log/validate.js";
import {releaseProviderSessionState} from "../model/omp.js";
import {deepFreeze} from "../state/freeze.js";

type CreateResult = StorageResult<SessionApi> | {ok: false; code: "profile-invalid" | "invalid-initial" | "invalid-owner"; detail?: Record<string, JsonValue>};

interface Internals {
    readonly core: SessionCore;
    readonly control: RunControl;
    readonly react: ReactHost;
    readonly mounts: Mounts;
    readonly box: ToolBox;
    readonly slash: SlashCommands;
    readonly environment: Omit<ViewEnvironment, "now">;
    /** 现在发对话请求会用哪个模型。 */
    turnModel(): ModelResolution;
    /** 会话为什么只读；可写时为 null。运行中发现必需工具缺失时变成 `tools-missing`（直到重开）。 */
    readOnly: string | null;
    closed: boolean;
    /** 换了 Profile 之后重建交给宿主的资源与工具实现。 */
    refreshContext(): Promise<void>;
    /** 插件贡献的扩展或 Profile 的代码变了、还没开始重新装配的部分（运行中时等这次运行结束）。 */
    pendingReassembly: Pending | null;
    /**
     * 打开着时 Profile 解析不到了（`profilesChanged`）：会话进只读 `unknown-profile`，`before` 记下丢之前的只读原因（例如
     * `tools-missing`）。之后的每次重新装配都重新解析，解析成功并装配完才回到 `before`，别的原因的只读不因 Profile 回来而解除。
     * 打开时就解析不到的会话（占位装配）不算：它没装上扩展、没跑恢复，要重开。
     */
    profileLost: {readonly before: string | null} | null;
    /**
     * 重新解析出的新 Profile 没装成（例如新版引用了还没提供的扩展）：会话留在只读，装配里还是旧的。下一次重新装配（例如提供方
     * 晚到、只带 `added`）要重新解析，不能拿旧 Profile 装上、解除只读。装成之后清掉。
     */
    profileStale: boolean;
    /** 正在做的重新装配（含装上扩展）与它处理的变化。指令等它做完再受理，关闭等它做完再摘下（extensions.md 输出 19）。 */
    reassembling: {readonly promise: Promise<void>; readonly change: Pending} | null;
    /** 关闭进行中或已完成：重复与并发的 `closeSession` 等同一个。 */
    closing: Promise<void> | null;
    /**
     * 等插件变化全部装配完的（`revoke`、`profilesChanged` 交回的 Promise）：没有待做与进行中的重新装配、或会话关闭时放行，
     * 句柄坏时转为等直接摘下（`releaseSettledWaiters`）。
     */
    settledWaiters: SettledWaiter[];
}
/** `removed`：这次通知要撤掉的扩展。`profile`：Profile 也变了，重新装配算出要撤掉的（`Pending.removed` 里后加的）也归它等。 */
type SettledWaiter = {readonly removed: readonly string[]; readonly profile: boolean; readonly resolve: () => void};
/** `profile`：要重新调 `profiles.resolve` 取 Profile（它的代码变了或提供方撤回了），不只是扩展列表变了。 */
type Pending = {readonly added: Set<string>; readonly removed: Set<string>; profile: boolean};
const mergePending = (...parts: (Pending | null | undefined)[]): Pending => {
    const merged: Pending = {added: new Set(), removed: new Set(), profile: false};
    for (const part of parts) {
        for (const id of part?.added ?? []) merged.added.add(id);
        for (const id of part?.removed ?? []) merged.removed.add(id);
        if (part?.profile === true) merged.profile = true;
    }
    return merged;
};
const internals = new WeakMap<SessionApi, Internals>();

/** 开发模式（冻结状态与事件、视图的开发检查）：测试与开发时开，生产环境关掉省遍历与比较。 */
const DEV = process.env.NODE_ENV !== "production";
/** 树的一页最多几个节点。字节上限归远程层：中文标签让一页比这个估的大。 */
const TREE_PAGE = 2000;
const TREE_LABEL_CHARS = 80;
const TREE_LABEL_TYPES = new Set(["input", "steer", "assistant", "toolStarted"]);

/** 树上一行显示的文字：用户的话、回复的文字、工具的名字。 */
function treeLabel(event: LogEvent): string | null {
    const data = event.data as {readonly text?: unknown; readonly content?: unknown; readonly tool?: unknown};
    const text = event.type === "input" || event.type === "steer" ? data.text
        : event.type === "assistant" && Array.isArray(data.content) ? replyText(data.content as readonly ContentBlock[])
        : event.type === "toolStarted" ? data.tool
        : null;
    return typeof text === "string" && text !== "" ? text.slice(0, TREE_LABEL_CHARS) : null;
}


function newSessionId(now: number): string {
    return `${now.toString(36)}-${randomBytes(5).toString("hex")}`;
}

/**
 * 打开时装不上的 Profile 的占位：只为能归约内核事件、给出只读的快照。记在 `placeholders` 里：解析得到、只是依赖缺失的会话，
 * 提供方晚到之后重新装配要先重新解析出真的 Profile，不能拿占位接着装（那样只读解除了，跑的却是没有系统提示词的空壳）。
 */
const placeholders = new WeakSet<AnyProfile>();

function placeholderProfile(id: string): AnyProfile {
    const placeholder = {id, version: "unknown", name: id, description: "", events: {}} as unknown as AnyProfile;
    placeholders.add(placeholder);
    return placeholder;
}

function assembleOrPlaceholder(env: SessionEnv, profile: AnyProfile | undefined, id: string): {assembly: Assembly; readOnly: string | null} {
    if (profile !== undefined) {
        const assembled = assemble(profile, env.extensions?.() ?? []);
        if (assembled.ok) return {assembly: assembled.assembly, readOnly: null};
    }
    const fallback = assemble(placeholderProfile(id), []);
    if (!fallback.ok) throw new Error("placeholder profile failed to assemble");
    return {assembly: fallback.assembly, readOnly: profile === undefined ? "unknown-profile" : "dependency-missing"};
}

/** 视图与反应用的模型信息：按当前的核心设置解析；解析不到时给一个占位（视图仍能算，发请求时才失败）。 */
const UNKNOWN_MODEL: ModelInfo = {id: "unknown/unknown", contextWindow: 0, capabilities: {vision: false, thinking: false}, efforts: []};

/** 一个会话的内部对象：运行控制、反应与装上的宿主。`as()` 得到的视图共用它。 */
function internalsFor(env: SessionEnv, core: SessionCore, readOnly: string | null): Internals {
    // 交给宿主的上下文按当前装配取 Profile：换过 Profile（或重开时按最后一条 profileChanged 装配）后不是会话头里最初的。
    const context = (): ToolSessionContext => Object.freeze({
        sessionId: core.header.id,
        profile: core.assembly.profile.id,
        ...(core.header.project === undefined ? {} : {project: core.header.project}),
        ...(core.header.background === true ? {background: true as const} : {}),
        ...(core.header.owner === undefined ? {} : {owner: core.header.owner}),
    });
    const box = new ToolBox(core, env, context);
    const tools = () => box.current().map(toolInfo);
    // 初始输入在 sessionCreated 里；新建会话时它在这个对象建好之后才写下，所以用到时再找（找到一次就记住）。
    let initialCache: {value: unknown} | null = null;
    const initialOf = (): unknown => {
        if (initialCache !== null) return initialCache.value;
        const created = core.events.find((event) => event.type === "sessionCreated");
        if (created === undefined) return null;
        initialCache = {value: (created.data as {initial?: unknown}).initial ?? null};
        return initialCache.value;
    };
    let modelResolveReported = false;
    const turnModel = (): ModelResolution => {
        try {
            return env.models.resolve({settings: core.session.kernel.core, purpose: "turn", profile: core.assembly.profile.id});
        } catch (error) {
            // 视图、反应与快照只拿模型信息来读（runtime.md 输出 75）：宿主这时可能正在停止、服务已撤回，不能让它打断收口。
            if (!modelResolveReported) core.diagnostics.add({code: "model-resolve-threw", entry: "host", subject: "models", message: "the host's model port threw; the view sees an unknown model", cause: error}, core.head);
            modelResolveReported = true;
            return {ok: false, code: "no-model"};
        }
    };
    const modelInfo = (): ModelInfo => {
        const resolution = turnModel();
        return resolution.ok ? resolution.info : UNKNOWN_MODEL;
    };
    const environment = {get tools() {
        return tools();
    }, get model() {
        return modelInfo();
    }, get initial() {
        return initialOf();
    }, get session() {
        return context();
    }};
    // 资源按上下文建；换 Profile 时重建（`refreshContext`），各处拿着的都是这个转发对象。
    let currentResources = env.resources(context());
    const resources: Resources = {read: (uri) => currentResources.read(uri), resolve: (uri) => currentResources.resolve(uri)};
    const react: ReactHost = {environment: () => ({tools: tools(), model: modelInfo(), now: core.clock.now(), initial: initialOf(), session: context()}), resources, session: context};
    const mounts = new Mounts(core, {...react, running: () => !control.idle, closing: () => state.closed});
    // 句柄坏的那一刻（写失败的同一个同步步骤里），broken 监听者按登记的先后调用：这里先登记，全部扩展的信号先触发，
    // 之后 RunControl 的监听者才向订阅者发 broken 状态帧，订阅者在帧里重入时扩展已全部失效（runtime.md 输出 128）。
    core.onBroken(() => mounts.abortAll());
    const control = new RunControl(core);
    const slash = new SlashCommands({
        core,
        control,
        react,
        commands: () => env.slashCommands,
        api: () => env.sessions.get(core.header.id, {kind: "user"}),
        readOnly: () => state.readOnly,
        closed: () => state.closed,
        assemblyBusy: () => assemblyBusy(state),
        model: () => {
            const resolution = turnModel();
            return resolution.ok ? resolution.info : null;
        },
    });
    // 句柄坏的那一刻在执行的命令收口（runtime.md 输出 128、136）。
    core.onBroken(() => slash.stopAll("log-broken"));
    const state: Internals = {core, control, react, mounts, box, slash, environment, turnModel, readOnly, closed: false, pendingReassembly: null, profileLost: null, profileStale: false, reassembling: null, closing: null, settledWaiters: [], refreshContext: async () => {
        currentResources = env.resources(context());
        // 工具实现是按上一个 Profile 的上下文建的：全部释放，下次调用按新上下文重建。
        await box.retire([]);
    }};
    // 句柄坏的那一刻，在运行中止与状态帧之后：已在等的撤回转为直接摘下（runtime.md 输出 129）。
    core.onBroken(() => detachOnBroken(state));
    control.attach({
        core,
        react,
        checks: {
            closed: () => state.closed,
            reassemblyPending: () => state.pendingReassembly !== null || state.reassembling !== null,
            startProblem: () => {
                if (core.session.kernel.retired) return "session-retired";
                if (state.readOnly !== null) return "read-only";
                const resolution = env.models.resolve({settings: core.session.kernel.core, purpose: "turn", profile: core.assembly.profile.id});
                return resolution.ok ? null : resolution.code;
            },
        },
        models: env.models,
        ...(env.retry === undefined ? {} : {retry: env.retry}),
        box,
        resources,
        approve: env.approve,
        compaction: {
            estimate: () => estimateContext(core),
            // Profile 写了 compaction: false 时不按阈值压缩，也就不必每个边界估算。
            trigger: (model) => ((core.assembly.profile as {compaction?: unknown}).compaction === false ? Number.POSITIVE_INFINITY : triggerPoint(model)),
            run: (args) => compact({
                core,
                resources,
                methods: env.compaction?.methods ?? {},
                ...(env.compaction?.order === undefined ? {} : {order: env.compaction.order}),
                ...(env.compaction?.restore === undefined ? {} : {restore: (restoreContext, restoreArgs) => env.compaction!.restore!(restoreContext, restoreArgs)}),
                context: context(),
                model: args.caller,
                modelInfo: args.modelInfo,
                write: args.write,
            }, args),
        },
        environment: (model, list) => ({tools: list, model, now: core.clock.now(), initial: initialOf(), session: context()}),
        markReadOnly: (code) => {
            state.readOnly = code;
        },
    });
    return state;
}

/**
 * 进行中的重新装配或装上；都没有时为 null。指令要等它做完再受理（extensions.md 输出 19）：换 Profile 的装上在它的受理项之外跑，
 * 不等的话装上途中到达的指令照常受理、开起运行。
 */
function assemblyBusy(state: Internals): Promise<void> | null {
    if (state.reassembling !== null) return state.reassembling.promise;
    return state.mounts.busy() ? state.mounts.idle() : null;
}

/** 指令用的宿主面：每个视图与重新装配之后的唤起判定（runtime.md 输出 116）共用。 */
function commandHostOf(state: Internals, env: SessionEnv): CommandHost {
    return {
        core: state.core,
        control: state.control,
        react: state.react,
        models: env.models,
        resources: state.react.resources,
        environment: () => state.react.environment(),
        readOnly: () => state.readOnly,
        closed: () => state.closed,
        reassembling: () => assemblyBusy(state),
    };
}

function buildApi(env: SessionEnv, core: SessionCore, readOnly: string | null, issuer: Issuer, shared?: Internals): SessionApi {
    const state: Internals = shared ?? internalsFor(env, core, readOnly);
    const {control} = state;
    const host = commandHostOf(state, env);
    // 指令等进行中的重新装配、装上做完（装上扩展之前不受理指令，extensions.md 输出 19）；关闭之后得 session-closed。
    const closedGuard = async <T>(run: () => Promise<T>): Promise<T> => {
        for (let busy = assemblyBusy(state); busy !== null && !state.closed; busy = assemblyBusy(state)) await busy;
        return state.closed ? ({ok: false, code: "session-closed"} as T) : run();
    };
    // 出站过滤（runtime.md 输出 54）：推帧与日志查询之前按这个视图的发出者过滤；过滤可以是异步的，按日志顺序逐条等
    // （nb-story 的防剧透处理工具结果时要用前面那条调用记下的词）。过滤函数抛错或失败时不给看，写诊断。
    const outbound = env.outbound;
    const withheld = (subject: string, error: unknown) => core.diagnostics.add({code: "outbound-filter-threw", entry: "host", subject, message: `the outbound filter failed on ${subject}; it is withheld`, cause: error}, core.head);
    // 调用 id → 实际执行的参数：按日志顺序增量建，toolStarted 覆盖回复里的。
    const calls = new Map<string, {tool: string; args: Readonly<Record<string, JsonValue>>}>();
    let indexed = 0;
    const context: OutboundContext = {
        sessionId: core.header.id,
        toolCall: (callId) => {
            for (; indexed < core.events.length; indexed += 1) {
                const event = core.events[indexed]!;
                if (event.type === "assistant") for (const call of (event.data as {toolCalls: readonly {id: string; tool: string; args: Readonly<Record<string, JsonValue>>}[]}).toolCalls) calls.set(call.id, {tool: call.tool, args: call.args});
                else if (event.type === "toolStarted") {
                    const data = event.data as {callId: string; tool: string; args: Readonly<Record<string, JsonValue>>};
                    calls.set(data.callId, {tool: data.tool, args: data.args});
                }
            }
            return calls.get(callId);
        },
    };
    const visible = async (event: LogEvent): Promise<LogEvent | null> => {
        if (outbound === undefined) return event;
        try {
            return await outbound.event(event, issuer, context);
        } catch (error) {
            withheld(event.type, error);
            return null;
        }
    };
    const visibleAll = async (events: readonly LogEvent[]): Promise<LogEvent[]> => {
        if (outbound === undefined) return [...events];
        const out: LogEvent[] = [];
        for (const event of events) {
            const shown = await visible(event);
            if (shown !== null) out.push(shown);
        }
        return out;
    };
    const api: SessionApi = {
        id: core.header.id,
        issuer,
        as: (next) => buildApi(env, core, state.readOnly, next, state),
        send: (args) => closedGuard(() => sendCommand(host, issuer, args)),
        enqueue: (args) => closedGuard(() => enqueueCommand(host, issuer, args)),
        start: (args) => closedGuard(() => startCommand(host, issuer, args)),
        resume: (args) => closedGuard(() => resumeCommand(host, issuer, args)),
        release: (args) => closedGuard(() => releaseCommand(host, issuer, args)),
        abort: (args) => closedGuard(() => abortCommand(host, issuer, args)),
        edit: (args) => closedGuard(() => editCommand(host, issuer, args)),
        remove: (args) => closedGuard(() => removeCommand(host, issuer, args)),
        notice: (args) => closedGuard(() => noticeCommand(host, issuer, args)),
        removeNotice: (args) => closedGuard(() => removeNoticeCommand(host, issuer, args)),
        resolve: (args) => closedGuard(() => resolveCommand({...host, interactions: control.interactions}, issuer, args)),
        rewind: (args) => closedGuard(() => rewindCommand(host, issuer, args)),
        switchBranch: (args) => closedGuard(() => switchBranchCommand(host, args)),
        fork: (args) => closedGuard(() => accept(host, "fork", args, async (): Promise<Outcome<"fork">> => {
            if (!control.idle) return {fail: "running", detail: {runId: control.active?.runId ?? ""}};
            const leaf = args.leaf === undefined ? core.leaf : args.leaf;
            if (leaf !== null && core.byId.get(leaf)?.scope !== "path") return {fail: "unknown-node"};
            const forked = await forkSession(env, core, leaf, args.commandId);
            if (!forked.ok) return {fail: forked.code};
            return {value: {sessionId: forked.id}, drafts: []};
        })),
        compact: (args) => closedGuard(() => accept(host, "compact", args, async (): Promise<Outcome<"compact">> => {
            if (state.readOnly !== null) return {fail: "read-only"};
            const asked = args.requirement === undefined || args.requirement.trim() === "" ? [] : [args.requirement];
            if (!env.models.resolve({settings: core.session.kernel.core, purpose: "compaction", profile: core.assembly.profile.id}).ok) return {fail: "no-compaction-model"};
            // 运行中（或叶子上有暂停的运行）：到这次运行的下一个边界做；空闲：开一次只压缩的运行（runtime.md 输出 52）。
            if (!control.idle || control.paused !== null) {
                const runId = control.active?.runId ?? control.paused!;
                // 受理批写下之后才登记：运行的边界在队列外取请求，在这里登记会让压缩先于受理记录开始，受理批随后写失败时
                // 压缩已在一条没有受理记录的指令上做了（runtime.md 输出 33、52）。登记与受理写入在同一个队列项里，
                // 所以边界要么取不到、留到下一个边界，要么取到时受理记录已在日志里。用 `written` 而不用 `committed`：
                // 反应批写失败时会话已坏、运行会被中止，不必登记；`committed` 还会让这时的回执由 log-broken 变成成功。
                return {value: {scheduled: "next-boundary"}, drafts: [], written: async () => control.requestCompaction(runId, asked)};
            }
            if (compactionCuts(core).cuts.length === 0) return {fail: "nothing-to-compact"};
            const runId = core.newId();
            return {value: {scheduled: "now", runId}, drafts: [{type: "runStarted", kind: "ctrl", scope: "path", data: {runId, kind: "compact", ...byField(issuer)} as JsonValue}], launch: runId, launchOptions: {compact: {require: asked}}};
        })),
        reload: (args) => closedGuard(() => reloadCommand(host, issuer, args)),
        clear: (args) => closedGuard(() => clearCommand(host, issuer, args)),
        changeSettings: (args) => closedGuard(() => changeSettingsCommand(host, args)),
        changeProfile: (args) => closedGuard(() => accept(host, "changeProfile", args, async (): Promise<Outcome<"changeProfile">> => {
            if (!control.idle) return {fail: "running", detail: {runId: control.active?.runId ?? ""}};
            const profile = await env.profiles.resolve(args.profile);
            if (profile === undefined) return {fail: "unknown-profile"};
            const assembled = assemble(profile, env.extensions?.() ?? []);
            if (!assembled.ok) {
                const problem = assembled.problems[0]!;
                if (problem.code === "dependency-missing") return {fail: problem.code, detail: {extension: problem.extension, dependency: problem.dependency ?? ""}};
                return {fail: problem.code === "dependency-cycle" ? problem.code : "profile-invalid"};
            }
            const next = assembled.assembly;
            if (next.hash === core.assembly.hash) return {value: {changed: false, hash: next.hash, diagnostics: 0}, drafts: []};
            // 换装配（harness/profile.md 输出 11）：profileChanged 写下之后才摘下旧扩展、按新的归约函数重新归约（写失败时
            // 内存不领先日志）；装上新扩展在队列项之外，并等它写的外部事实落盘再返回，与打开会话一样。
            const from = core.assembly.hash;
            return {
                value: {changed: true, hash: next.hash, diagnostics: next.warnings.length},
                drafts: [{type: "profileChanged", kind: "ctrl", scope: "session", data: {profile: profile.id, hash: next.hash, from, reason: "user", manifest: next.manifest as unknown as JsonValue}}],
                written: async () => {
                    stopReplacedCommands(state, next);
                    await state.mounts.unmountAll();
                    core.reassemble(next);
                    state.readOnly = null;
                    await state.refreshContext();
                    reportAssemblyWarnings(core);
                },
                after: async () => {
                    await state.mounts.mountAll(state.environment);
                    await core.queue.drain();
                    reportSlashCommands(state, env);
                },
            };
        })),
        setTitle: (args) => closedGuard(() => setTitleCommand(host, args)),
        archive: (args) => closedGuard(() => archiveCommand(host, args)),
        setGeneratedMeta: (args) => closedGuard(() => setGeneratedMetaCommand(host, args)),
        importHistory: (args) => closedGuard(() => importHistoryCommand(host, issuer, args)),
        retire: (args) => closedGuard(() => retireCommand(host, issuer, args)),
        async snapshot(): Promise<SessionSnapshot> {
            const kernel = core.session.kernel;
            const errors = core.diagnostics.all().filter((item) => item.level === "error").length;
            return {
                sessionId: core.header.id,
                header: core.header,
                head: core.head,
                leaf: core.leaf,
                profile: {id: core.assembly.profile.id, hash: core.assembly.hash},
                extensions: core.assembly.order.filter((item) => item.role !== "profile").map((item) => ({id: item.definition.id, plugin: item.plugin, version: item.version, status: core.revoked.has(item.definition.id) ? "revoked" : core.failedExtensions.has(item.definition.id) ? "failed" : "active", tags: item.definition.tags ?? []})),
                status: control.status,
                usage: core.spend,
                model: (() => {
                    const resolution = state.turnModel();
                    if (resolution.ok) {
                        const effort = requestEffort(kernel.core.effort, resolution);
                        return {ok: true as const, id: resolution.info.id, contextWindow: resolution.info.contextWindow, efforts: resolution.info.efforts, ...(resolution.info.reasoning === undefined ? {} : {reasoning: resolution.info.reasoning, effectiveEffort: effort.effective, effortSource: effort.source, ...(resolution.role === undefined ? {} : {role: resolution.role}), ...(resolution.defaultEffort === undefined ? {} : {defaultEffort: resolution.defaultEffort})})};
                    }
                    return {ok: false as const, code: resolution.code, ...(resolution.role === undefined ? {} : {role: resolution.role}), ...(resolution.provider === undefined ? {} : {provider: resolution.provider})};
                })(),
                buffer: [...kernel.buffer],
                notices: [...kernel.notices],
                wakeGate: {...kernel.wakeGate},
                settings: kernel.core,
                extensionSettings: kernel.settings,
                title: kernel.title,
                description: kernel.description,
                archived: kernel.archived,
                readOnly: kernel.retired ? {code: "session-retired"} : state.readOnly === null ? null : {code: state.readOnly as "unknown-profile"},
                // 句柄坏了之后不再重新装配（runtime.md 输出 129）：停在解析上的那次还挂在 `reassembling` 上，要撤的已经摘下，不报待做。
                pendingReassembly: core.broken || (state.pendingReassembly === null && state.reassembling === null) ? null : (() => {
                    const pending = mergePending(state.reassembling?.change, state.pendingReassembly);
                    return {added: [...pending.added], removed: [...pending.removed], ...(pending.profile ? {profile: true} : {})};
                })(),
                diagnostics: {errors, warnings: core.diagnostics.all().length - errors},
                slashCommands: slashInfos(slashTable(core, env.slashCommands)),
            };
        },
        async log({afterSeq, limit}) {
            const size = limit === undefined || !Number.isFinite(limit) ? 500 : Math.min(Math.max(Math.floor(limit), 1), 2000);
            // 分页的边界在读取时就定下：过滤是异步的，等待期间新写下的事件不算这一页，`head`、`more` 与 `through`
            // 都按这一刻的日志算。过滤掉的事件也算扫描过，下一页从 `through` 接着读（整页被过滤时 events 为空、through 照样前进）。
            const head = core.head;
            const total = core.events.length;
            const start = core.events.findIndex((event) => event.seq > afterSeq);
            const page = start < 0 ? [] : core.events.slice(start, Math.min(start + size, total));
            const events: LogEvent[] = await visibleAll(page);
            return {events, head, more: start >= 0 && start + size < total, through: page.at(-1)?.seq ?? Math.max(afterSeq, head)};
        },
        rewindTargets: async () => rewindTargets(core),
        async path(args) {
            return await visibleAll(core.pathTo(args?.leaf === undefined ? core.leaf : args.leaf));
        },
        async pathPage(args) {
            const leaf = args?.leaf === undefined ? core.leaf : args.leaf;
            if (leaf !== null && core.byId.get(leaf)?.scope !== "path") return null;
            const size = args?.limit === undefined || !Number.isFinite(args.limit) ? 128 : Math.min(Math.max(Math.floor(args.limit), 1), 2000);
            const events: LogEvent[] = [];
            let next = leaf;
            while (next !== null && events.length < size) {
                const event = core.byId.get(next)!;
                events.push(event);
                next = event.parent;
            }
            return {events: await visibleAll(events.reverse()), next};
        },
        siblings: async ({node}) => siblingsOf(core, node),
        branchPoints: async () => branchPointsOf(core),
        async treeNodes(args) {
            const limit = Math.max(1, Math.min(Math.floor(args?.limit ?? TREE_PAGE) || TREE_PAGE, TREE_PAGE));
            const {events, more} = pathEventsAfter(core, args?.afterSeq ?? 0, limit);
            // 文字开头经出站过滤：过滤掉的节点还在树上，只是没有文字。只过有文字的类型：工具结果可能很大，结构查询不该为它付过滤的代价。
            const visible = new Map((await visibleAll(events.filter((event) => TREE_LABEL_TYPES.has(event.type)))).map((event) => [event.id, event]));
            return {
                nodes: events.map((event) => {
                    const shown = visible.get(event.id);
                    const label = shown === undefined ? null : treeLabel(shown);
                    return {id: event.id, parent: event.parent, type: event.type, seq: event.seq, ...(label === null ? {} : {label})};
                }),
                more,
                through: events.at(-1)?.seq ?? args?.afterSeq ?? 0,
            };
        },
        async runResult({runId}) {
            return runResultOf(core.events, runId, core.byId);
        },
        async inputFate({inputId}) {
            return inputFateOf(core, inputId);
        },
        preview: (args) => previewRequest({core, models: env.models, box: state.box, resources: state.react.resources, environment: (model, tools) => ({tools, model, now: core.clock.now(), initial: state.environment.initial, session: state.environment.session})}, args),
        // 过滤按查询参数：`afterSeq` 取最后一次出现在它之后的（合并过的诊断按最后一次算），`extension` 与 `level` 按值。
        async diagnostics(args = {}) {
            return core.diagnostics.all().filter((item) => (args.afterSeq === undefined || item.lastSeq > args.afterSeq) && (args.extension === undefined || item.extension === args.extension) && (args.level === undefined || item.level === args.level));
        },
        subscribe: (listener) => {
            if (outbound === undefined) return core.subscribe(listener);
            // 有出站过滤时帧排成一条队列：异步的过滤完一帧再交下一帧，订阅者看到的先后与日志一致。取消订阅或会话关闭之后，
            // 已排进队列的帧不再交出（过滤返回之后、交出之前再查一次）；订阅者抛错只写诊断，不让后面的帧停掉。
            let queue: Promise<void> = Promise.resolve();
            let active = true;
            // 增量按这个订阅者收到的重新编号：过滤掉的不占号，界面按“n 不连续就是丢了帧”判断仍然成立。请求是一个接一个发的，只记最近一个。
            let numbering = {request: -1, n: 0};
            const deliver = (frame: Frame) => {
                if (!active || state.closed) return;
                if (frame.type === "delta") {
                    numbering = {request: frame.request, n: frame.request === numbering.request ? numbering.n + 1 : 1};
                    frame = {...frame, n: numbering.n};
                }
                try {
                    listener(frame);
                } catch (error) {
                    if (frame.type !== "diagnostic") core.diagnostics.add({code: "subscriber-threw", entry: "host", subject: frame.type, message: `a subscriber threw on a ${frame.type} frame`, cause: error}, core.head);
                }
            };
            // 这个订阅者此前收到的同一次请求、同一部分的原文（过滤前）：在推帧时同步记下，排队过滤时先后不乱。
            // 请求是一个接一个发的，只记最近一个请求的各部分。
            let streamed = {request: -1, parts: new Map<string, string>()};
            const unsubscribe = core.subscribe((frame) => {
                let before = "";
                if (frame.type === "delta") {
                    if (streamed.request !== frame.request) streamed = {request: frame.request, parts: new Map()};
                    const key = `${frame.part}|${frame.callId ?? ""}`;
                    before = streamed.parts.get(key) ?? "";
                    streamed.parts.set(key, before + frame.text);
                }
                queue = queue.then(async () => {
                    if (!active || state.closed) return;
                    if (frame.type === "log") {
                        const event = await visible(frame.event);
                        deliver(event === null ? {type: "progress", through: frame.event.seq} : event === frame.event ? frame : {...frame, event});
                        return;
                    }
                    if (frame.type === "delta" && outbound.delta !== undefined) {
                        let delta: typeof frame | null = null;
                        try {
                            delta = await outbound.delta(frame, issuer, {...context, before});
                        } catch (error) {
                            withheld("delta", error);
                        }
                        if (delta !== null) deliver(delta);
                        return;
                    }
                    deliver(frame);
                });
            });
            return () => {
                active = false;
                unsubscribe();
            };
        },
        waitRun: (runId) => control.waitRun(runId),
        runSlashCommand: (args) => state.slash.run(issuer, args),
    };
    internals.set(api, state);
    return api;
}

export async function createSession(env: SessionEnv, given: CreateSessionOptions): Promise<CreateResult> {
    // 第一个 await 之前先复制一份：之后的校验与会话头都用这份，调用方在建会话期间改自己的参数，写下的仍是校验过的值（session.md 输出 25）。
    const options = structuredClone(given);
    // 与读日志同一个校验：建时写得下的，重开时一定读得懂（session.md 输出 25）。
    if (options.owner !== undefined && !isSessionOwner(options.owner)) return {ok: false, code: "invalid-owner"};
    const profile = await env.profiles.resolve(options.profile);
    if (profile === undefined) return {ok: false, code: "unknown-profile"};
    const assembled = assemble(profile, env.extensions?.() ?? []);
    if (!assembled.ok) return {ok: false, code: "profile-invalid", detail: {problems: assembled.problems as unknown as JsonValue}};
    const initial = (options.initial ?? {}) as JsonValue;
    const schema = (profile as {initial?: TSchema}).initial;
    if (schema !== undefined && !Value.Check(schema, initial)) return {ok: false, code: "invalid-initial"};
    const now = env.clock.now();
    const declaredResult = (profile as {result?: {mode: "optional" | "required"; schema: JsonValue}}).result;
    const result = options.result ?? declaredResult;
    // 会话头是不能改的值（session.md 输出 25）：嵌套的部分先复制成自己的再深冻结，调用方之后改自己的参数、或改快照里交出的
    // 会话头，都影响不到会话（`result.schema` 直接成为 `yield` 的参数）。
    const header: SessionHeader = deepFreeze(structuredClone({
        format: LOG_FORMAT,
        id: options.id ?? newSessionId(now),
        createdAt: now,
        profile: profile.id,
        ...(options.project === undefined ? {} : {project: options.project}),
        ...(options.caller === undefined ? {} : {caller: options.caller}),
        questions: options.questions ?? "user",
        ...(result === undefined ? {} : {result}),
        ...(options.background === true ? {background: true as const} : {}),
        ...(options.owner === undefined ? {} : {owner: {plugin: options.owner.plugin, id: options.owner.id}}),
    }) as SessionHeader);
    const refused = await refusedBeforeWriting(env.store, header);
    if (refused !== null) return refused;
    // 会话头与建会话那一批由存储一次写下（session.md 输出 29），所以会话核心在没有句柄时就建好、给第一批编号。
    // 建好核心之后的每一步都在这个 try 里：宿主建资源、建上下文抛错时也要收掉已建的资源；拿到句柄（也就拿到了锁）之后
    // 失败还要放掉句柄，否则修好之后重开得 session-busy（输出 11、12）。
    const owned: Owned = {store: env.store, handle: null};
    try {
        const core = new SessionCore({...(env.attachments === undefined ? {} : {attachments: env.attachments}), header, store: env.store, handle: null, assembly: assembled.assembly, clock: env.clock, dev: DEV});
        owned.core = core;
        const {assembly} = assembled;
        reportAssemblyWarnings(core);
        const api = buildApi(env, core, null, {kind: "user"});
        const state = internals.get(api)!;
        owned.state = state;
        const first = await core.queue.run(async () => {
            const drafts: EventDraft[] = [
                {type: "sessionCreated", kind: "ctrl", scope: "path", data: {initial}},
                {type: "profileChanged", kind: "ctrl", scope: "session", data: {profile: profile.id, hash: assembly.hash, from: null, reason: "created", manifest: assembly.manifest as unknown as JsonValue}},
                // 新会话的门是开的；没有门事件的旧日志按关着算（runtime.md 输出 117）。
                gateDraft(true, "created"),
            ];
            let written = await core.create(drafts);
            // 同一个 id 只留下会话头（旧版建到一半）：会话头除建立时刻外与这次的相同，说明调用方带着原来的参数在重建，
            // 用这次的会话头与第一批整个换掉；不同就原样交回 session-incomplete（session.md 输出 30）。只重试一次：
            // 持锁再核对时别处已补好或正在补，交回那时的 session-exists、session-busy。
            if (!written.ok && written.code === "session-incomplete") {
                const existing = (written.detail as unknown as {header: SessionHeader}).header;
                if (sameExceptCreatedAt(existing, header)) written = await core.create(drafts, {replaces: existing});
            }
            // 建会话那一批引出的反应在写下之后照常派发，写成之后的批。
            if (written.ok) await reactToWritten(core, written.value, state.react);
            return written;
        });
        if (!first.ok) {
            // 存储的失败照它的码交回（不是 log-broken）：日志不在或原样，没有句柄、也就没有锁要放。
            await release(owned);
            return first;
        }
        await state.mounts.mountAll(state.environment);
        await core.queue.drain();
        throwIfMountBroke(core);
        reportSlashCommands(state, env);
        return {ok: true, value: api};
    } catch (error) {
        return await abandon(owned, error);
    }
}

/**
 * 不建宿主资源就看得出这次新建只会被拒的情况（session.md 输出 1、30）：id 不合法、目标已是完整的会话（读不懂的也算，
 * 不覆盖）、只有会话头而会话头与这次的不同。资源工厂抛错时调用方照样拿到这些码，而不是一个拒绝的 Promise。
 * 其余（不在、会话头对得上的只有会话头）交回 null，由 `create` 持锁时再判断：两次之间别处可能建好或补好。
 */
async function refusedBeforeWriting(store: SessionEnv["store"], header: SessionHeader): Promise<CreateResult | null> {
    const existing = await store.inspect(header.id);
    if (existing.ok) {
        if (existing.value.complete) return {ok: false, code: "session-exists"};
        return sameExceptCreatedAt(existing.value.header, header) ? null : {ok: false, code: "session-incomplete", detail: {header: existing.value.header as unknown as JsonValue}};
    }
    switch (existing.code) {
        case "session-not-found":
            return null;
        case "log-corrupt":
        case "needs-migration":
            return {ok: false, code: "session-exists"};
        default:
            return existing;
    }
}

/** 两个会话头除建立时刻外逐字段相同（键的顺序不算）。 */
function sameExceptCreatedAt(a: SessionHeader, b: SessionHeader): boolean {
    return canonicalJson({...a, createdAt: 0}) === canonicalJson({...b, createdAt: 0});
}

/**
 * 装上扩展时写坏了日志：建会话、打开都按写失败交回 log-broken、放锁（session.md 输出 12）。`mount` 里写的外部事实
 * 由队列各自写，失败只让句柄进损坏状态、不抛给 `mountAll`，所以要在队列排空之后看句柄。
 */
function throwIfMountBroke(core: SessionCore): void {
    if (core.broken) throw new LogBrokenError(null);
}

/**
 * 建会话、打开会话途中已经拿到的东西：打开时句柄一开始就有；建会话时句柄在第一批写下之后才有（在会话核心上）。
 * 会话核心与内部状态建出来之后才有。失败时由 `release`、`abandon` 按有的收。
 */
interface Owned {
    readonly store: SessionEnv["store"];
    readonly handle: LogHandle | null;
    core?: SessionCore;
    state?: Internals;
}

/** 收掉建会话、打开途中已经拿到的：摘下已装上的、释放工具实现，有句柄就释放（也就释放了锁）。收口里的次生错误不再报。 */
async function release(owned: Owned): Promise<void> {
    const {state, core} = owned;
    if (state !== undefined) {
        state.closed = true;
        await state.mounts.unmountAll().catch(() => undefined);
        await state.box.dispose().catch(() => undefined);
    }
    core?.close();
    const handle = owned.handle ?? core?.handle ?? null;
    if (handle !== null) await owned.store.close(handle).catch(() => undefined);
}

/**
 * 建会话或打开时写入、装上失败或宿主抛错：按 `release` 收掉已拿到的，写失败以 `log-broken` 交回，别的错误照常抛出。
 * 已写下的部分以文件为准，下次打开时再恢复。调用方要知道的是第一个失败。
 */
async function abandon(owned: Owned, error: unknown): Promise<{ok: false; code: "log-broken"; detail: {message: string}}> {
    await release(owned);
    if (error instanceof LogBrokenError) return {ok: false, code: "log-broken", detail: {message: error.message}};
    throw error;
}

export async function openSession(env: SessionEnv, id: string): Promise<StorageResult<SessionApi>> {
    const opened = await env.store.open(id);
    if (!opened.ok) return opened;
    const handle = opened.value;
    // 拿到句柄（也就拿到了锁）之后的每一步都在这个 try 里：宿主解析 Profile、装配、建上下文抛错时也要放掉句柄，否则修好之后
    // 重开得 session-busy（session.md 输出 11、12）。
    const owned: Owned = {store: env.store, handle};
    try {
        // 会话现在用的 Profile：最后一条 profileChanged 的（`changeProfile` 换过时与会话头里最初的不同）。
        const lastChange = [...handle.events].reverse().find((event) => event.type === "profileChanged");
        const profileId = (lastChange?.data as {profile?: string} | undefined)?.profile ?? handle.header.profile;
        const {assembly, readOnly} = assembleOrPlaceholder(env, await env.profiles.resolve(profileId), profileId);
        // 会话头是不能改的值（session.md 输出 25）：读回的这一份归会话所有，冻结后快照与工具上下文交出的都改不动。
        const core = new SessionCore({...(env.attachments === undefined ? {} : {attachments: env.attachments}), header: deepFreeze(handle.header), store: env.store, handle, assembly, clock: env.clock, dev: DEV});
        owned.core = core;
        core.load(handle.events);
        core.reportOpenNotices();
        reportAssemblyWarnings(core);
        // 已退役的只供查询与复制（runtime.md 输出 145）：不记装配的变化，也不装上扩展。
        const {retired} = core.session.kernel;
        if (readOnly === null && !retired) {
            const previous = core.session.kernel.profile;
            const drafts: EventDraft[] = [];
            if (previous?.hash !== assembly.hash) {
                drafts.push({type: "profileChanged", kind: "ctrl", scope: "session", data: {profile: assembly.profile.id, hash: assembly.hash, from: previous?.hash ?? null, reason: "code-updated", manifest: assembly.manifest as unknown as JsonValue}});
            }
            await core.queue.run(() => core.write(drafts));
        } else if (readOnly !== null) {
            core.diagnostics.add({code: "unknown-profile", entry: "host", params: {profile: profileId, reason: readOnly}, message: `profile ${profileId} could not be assembled; the session is read-only`}, core.head);
        }
        // 上次没收口的运行：只读打开也在这里收口（session.md 输出 15）。恢复批只有内核事件、不派发反应，用不到解析不到的 Profile；
        // 不收口的话，换回能用的 Profile 之后那次运行会被当成暂停的接着跑。只读限制的是调用方的指令，不是内核补齐中断。
        const recovery = recoveryDrafts(core);
        await core.queue.run(() => core.write(recovery));
        const api = buildApi(env, core, readOnly, {kind: "user"});
        const state = internals.get(api)!;
        owned.state = state;
        if (readOnly === null && !retired) {
            await state.mounts.mountAll(state.environment);
            await core.queue.drain();
            throwIfMountBroke(core);
            reportSlashCommands(state, env);
        }
        return {ok: true, value: api};
    } catch (error) {
        return await abandon(owned, error);
    }
}

/**
 * fork：把到 `leaf` 为止的路径复制成新会话（session.md 输出 20、runtime.md 输出 37）。事件保留 id 与父节点、重新编号；
 * 另带上最后一条 `profileChanged` 与全部 `settingsChanged`（新会话沿用 Profile 与设置），缓冲区、标题与说明不带。会话头记来源。
 *
 * 新会话的 id 由来源会话与 `commandId` 定：原会话的受理批没写下就崩溃、或写失败，重发同一个 `commandId` 撞到已有的
 * 会话时按它的会话头记的来源与起点判断交回它、补上它还是冲突，不会多出第二个 fork（session.md 输出 31）。
 */
async function forkSession(env: SessionEnv, core: SessionCore, leaf: string | null, commandId: string): Promise<{ok: true; id: string} | {ok: false; code: "command-id-conflict" | "session-busy" | "log-corrupt" | "needs-migration" | "log-broken"}> {
    const now = core.clock.now();
    const id = `fork-${createHash("sha256").update(`${core.header.id}\u0000${commandId}`).digest("hex").slice(0, 24)}`;
    const header: SessionHeader = {
        format: LOG_FORMAT,
        id,
        createdAt: now,
        profile: core.assembly.profile.id,
        ...(core.header.project === undefined ? {} : {project: core.header.project}),
        origin: {session: core.header.id, entry: leaf},
        // caller 与 questions 一起带上：复制过去的待处理提问仍归那个父会话应答（runtime.md 输出 41）。
        ...(core.header.caller === undefined ? {} : {caller: core.header.caller}),
        questions: core.header.questions,
        ...(core.header.result === undefined ? {} : {result: core.header.result}),
    };
    const lastProfile = [...core.events].reverse().find((event) => event.type === "profileChanged");
    const carried = [...(lastProfile === undefined ? [] : [lastProfile]), ...core.events.filter((event) => event.type === "settingsChanged")];
    // fork 出来的是新会话：门是开的，不带来源会话的门与待发提醒（runtime.md 输出 117）。
    const gate: LogEvent = {...gateDraft(true, "created"), id: core.newId(), seq: 0, at: now, parent: null, version: 1, source: "kernel"};
    let seq = 0;
    const events = [...core.pathTo(leaf), ...carried, gate].map((event): LogEvent => ({...event, seq: (seq += 1)}));
    // 复制批就是新会话的第一批，与会话头一次写下（session.md 输出 29）。
    let created = await env.store.create(header, events);
    if (!created.ok && created.code === "session-incomplete") {
        // 目标只有会话头：来源与起点都对上才用这次的复制批补上（session.md 输出 30、31）；只重试一次，持锁再核对时的
        // session-exists、session-busy 照下面同样处理。
        const existing = (created.detail as unknown as {header: SessionHeader}).header;
        if (!sameOrigin(existing, header)) return {ok: false, code: "command-id-conflict"};
        created = await env.store.create(header, events, {replaces: existing});
    }
    if (created.ok) {
        await env.store.close(created.value);
        return {ok: true, id};
    }
    switch (created.code) {
        case "session-exists": {
            // 目标已有：只读、不打开，别处正开着它也不受影响（session.md 输出 31）。第一批读不懂或缺大块内容的不算建好了：
            // 交与打开相同的码，不记成功的受理，否则之后同键只按受理记录重放、目标一直打不开。
            const existing = await env.store.inspect(id);
            if (!existing.ok) return existing.code === "log-corrupt" || existing.code === "needs-migration" ? {ok: false, code: existing.code} : {ok: false, code: "log-broken"};
            // 完整的日志不会退回只有会话头（替换只换只有会话头的）；读到不完整只可能是文件被外部改过，按起点不同处理。
            if (!existing.value.complete) return {ok: false, code: "command-id-conflict"};
            return sameOrigin(existing.value.header, header) ? {ok: true, id} : {ok: false, code: "command-id-conflict"};
        }
        // 补写时持锁再核对，会话头已不是刚才读到的那个：与起点不同一样处理。
        case "session-incomplete":
            return {ok: false, code: "command-id-conflict"};
        // 别处正在建或打开目标：可以用同一个 commandId 重发（runtime.md 失败表）。
        case "session-busy":
            return {ok: false, code: "session-busy"};
        default:
            return {ok: false, code: "log-broken"};
    }
}

/** fork 目标的会话头记的来源会话与起点都与这次相同（session.md 输出 31）。 */
function sameOrigin(existing: SessionHeader, wanted: SessionHeader): boolean {
    return existing.origin !== undefined && wanted.origin !== undefined && existing.origin.session === wanted.origin.session && existing.origin.entry === wanted.origin.entry;
}

/**
 * 装配的输入变了（runtime.md 输出 57）：插件贡献的扩展有增减，或 `profile` 为 true 时 Profile 的代码变了、提供方撤回了。
 * 空闲的会话立刻重新装配，运行中的会话把撤回的扩展标为不参与、等这次运行结束再装配；Profile 在运行中不换，这次运行
 * 用到结束。
 *
 * 交回的 Promise 在这次变化装配完成（运行中的会话要等这次运行结束）、或会话关闭时完成：插件宿主的 `revoke` 等它，
 * 平台在它之后释放插件自己的资源时，扩展的清理函数已经跑过。重新装配失败（进只读）也算完成。
 */
export function notifyAssemblyChanged(session: SessionApi, env: SessionEnv, change: {readonly added?: readonly string[]; readonly removed?: readonly string[]; readonly profile?: boolean}): Promise<void> {
    const state = internals.get(session);
    if (state === undefined || state.closed) return Promise.resolve();
    // 句柄坏了（runtime.md 输出 129）：撤掉的扩展直接摘下，不重新装配、不写日志、不等运行收口；新加的扩展与 Profile 的变化
    // 不做，重开时按那时的装配。
    if (state.core.broken) return detachBroken(state, change.removed ?? []);
    const settled = new Promise<void>((resolve) => state.settledWaiters.push({removed: change.removed ?? [], profile: change.profile === true, resolve}));
    const {core, control} = state;
    const pending = state.pendingReassembly ?? {added: new Set<string>(), removed: new Set<string>(), profile: false};
    for (const id of change.added ?? []) pending.added.add(id);
    for (const id of change.removed ?? []) {
        pending.removed.add(id);
        if (!control.idle && core.assembly.order.some((item) => item.definition.id === id)) {
            core.revoked.add(id);
            // 撤回的扩展在 mount 里拿着的信号立刻触发：之后它的外部写入与回调都不再生效。它在执行的斜杠命令同时收口（runtime.md 输出 136）。
            state.mounts.revoke(id);
            state.slash.stopExtensions((extension) => extension !== id);
            core.diagnostics.add({code: "extension-revoked", extension: id, entry: "host", message: `${id} was revoked while a run is in progress; its handlers, interceptors and slots are skipped until the run ends`}, core.head);
        }
    }
    if (change.profile === true) pending.profile = true;
    state.pendingReassembly = pending;
    if (control.idle) scheduleReassembly(state, env);
    else control.onIdle = () => {
        control.onIdle = null;
        scheduleReassembly(state, env);
    };
    return settled;
}

/** 会话现在用的 Profile 的 key（换过 Profile 后不是会话头里的）；已关闭的为 undefined。 */
export function currentProfileOf(session: SessionApi): string | undefined {
    const state = internals.get(session);
    return state === undefined || state.closed ? undefined : state.core.assembly.profile.id;
}

/**
 * 放行等装配的撤回。每个只等它自己要撤的扩展在途的清理做完（`Mounts.settled`）：撤回在这个扩展的清理跑完之后完成，别的扩展
 * 卡住的清理不拖住它（runtime.md 输出 129）。`batch` 是句柄坏时这一批要直接摘下的，Profile 变了的等待者等它们全部。重新装配
 * 健康地做完或关闭时清理已经跑过，只剩超过时限之后才返回的 `mount` 的清理可能在途。
 */
function releaseSettledWaiters(state: Internals, batch: ReadonlySet<string> = new Set()): void {
    for (const waiter of state.settledWaiters.splice(0)) {
        void state.mounts.settled(waiter.profile ? [...waiter.removed, ...batch] : waiter.removed).then(waiter.resolve);
    }
}

/**
 * 句柄坏的那一刻（runtime.md 输出 129）：攒着的（含挂在 `control.onIdle` 上等运行收口的）与正在做的那次重新装配要撤掉的扩展
 * 直接摘下，不等运行退出；坏会话上不再重新装配，待做的清空。正在做的那次之后自己在进队列项前后看到句柄坏了就停下。
 * 关闭已开始时照样摘下：关闭可能正等着一次停在 Profile 解析上的重新装配、还没到 `unmountAll`；已到 `unmountAll` 的，
 * 它取出的扩展 `detach` 找不到、不会再清理一次，放行等它们清理完（`Mounts.detaching`）。
 */
function detachOnBroken(state: Internals): void {
    const removed = mergePending(state.reassembling?.change, state.pendingReassembly).removed;
    state.pendingReassembly = null;
    void detachBroken(state, removed);
    releaseSettledWaiters(state, removed);
}

/**
 * 坏会话与已退役的会话上摘下扩展（runtime.md 输出 129、145）：先记为已撤回，快照报 revoked，与运行中撤回的一样（输出 128 不另加“失效”）；
 * 坏了之后 `inactive` 对所有扩展都为真，这一笔不改变派发。再交给 `detach` 调清理，交回的 Promise 只 resolve。
 */
function detachBroken(state: Internals, ids: Iterable<string>): Promise<void> {
    const {core} = state;
    const list = [...ids];
    for (const id of list) if (core.assembly.order.some((item) => item.definition.id === id)) core.revoked.add(id);
    return state.mounts.detach(list);
}

/** 重新装配一次只做一个：进行中时新的变化攒在 `pendingReassembly` 里，等这一次做完接着做。 */
function scheduleReassembly(state: Internals, env: SessionEnv): void {
    if (state.reassembling !== null || state.pendingReassembly === null || state.closed || state.core.broken) return;
    const change = state.pendingReassembly;
    state.pendingReassembly = null;
    // 已退役（输出 145）：不再重新装配，要撤的直接摘下。
    if (state.core.session.kernel.retired) {
        void detachBroken(state, change.removed);
        releaseSettledWaiters(state, change.removed);
        return;
    }
    const promise = reassembleNow(state, env, change).finally(() => {
        state.reassembling = null;
        scheduleReassembly(state, env);
        if (state.reassembling === null && state.pendingReassembly === null) {
            releaseSettledWaiters(state);
            // 收口时因为待做的重新装配没唤起的，装好之后再判一次（runtime.md 输出 116）。
            void wakeIfDue(commandHostOf(state, env)).catch((error: unknown) => state.core.diagnostics.add({code: "handler-threw", entry: "host", subject: "wake", message: "checking for a wake after reassembly failed", cause: error}, state.core.head));
        }
    });
    state.reassembling = {promise, change};
}

/**
 * 一次重新装配。交回的 Promise 不会 reject：没有调用方在等它（插件发布、代码变化触发），关闭也等它；中途的任何失败都进只读
 * 并写诊断（runtime.md 输出 57）。
 */
async function reassembleNow(state: Internals, env: SessionEnv, pending: Pending): Promise<void> {
    try {
        await reassembleOnce(state, env, pending);
    } catch (error) {
        // 写日志失败：句柄已进损坏状态，之后的指令得 log-broken。
        if (error instanceof LogBrokenError) return;
        // 宿主在重新装配中途失败（解析 Profile、建资源、建工具上下文）：日志与内存可能已是新装配、资源还是旧的，不再受理指令，
        // 重开以日志为准。
        state.readOnly = "reassembly-failed";
        state.profileLost = null;
        state.core.diagnostics.add({code: "reassembly-failed", entry: "host", message: "the host failed while reassembling after a plugin or profile change; the session is read-only until it is reopened", cause: error}, state.core.head);
    }
}

async function reassembleOnce(state: Internals, env: SessionEnv, pending: Pending): Promise<void> {
    const {core} = state;
    // 打开时就解析不到 Profile 的会话装的是占位：没装扩展、没跑恢复，重新装配补不回来，要重开。
    if (state.readOnly === "unknown-profile" && state.profileLost === null) return;
    const key = core.assembly.profile.id;
    const current = core.assembly.profile;
    // Profile 丢了时任何变化都重新解析：恢复只能凭一次成功的解析，不能拿丢之前的对象接着用。打开时依赖缺失的会话装的是占位，
    // 同样先重新解析。
    const fromPlaceholder = placeholders.has(current);
    let profile = current;
    let lost = false;
    if (pending.profile || state.profileLost !== null || state.profileStale || fromPlaceholder) {
        const resolved = await env.profiles.resolve(key);
        if (resolved === undefined) lost = true;
        else profile = resolved;
    }
    // 换 Profile 的装上在它的队列项之外跑：先等它做完再进下面的队列项，否则这一项的 `unmountAll` 看不到正在装的扩展，
    // 换上新装配后又装一份。不能放进队列项里等：装上每个扩展之后都要排空队列，会等到这一项自己。
    await state.mounts.idle();
    // 等解析与装上期间句柄坏了：要撤掉的扩展已由 broken 监听者直接摘下（runtime.md 输出 129），这次不再往下做。
    if (state.closed || core.broken) return;
    const pluginsChanged = pending.added.size > 0 || pending.removed.size > 0;
    if (lost) {
        if (state.profileLost === null) {
            state.profileLost = {before: state.readOnly};
            state.readOnly = "unknown-profile";
            core.diagnostics.add({code: "unknown-profile", entry: "host", params: {profile: key, reason: "unknown-profile"}, message: `profile ${key} is no longer available; the session is read-only until it comes back`}, core.head);
        }
        // 解析不到：留着当前装配（只读，不会再跑），这批撤回的扩展照样摘下，撤回的 Promise 才能在清理之后完成。装着占位时
        // 没装任何插件扩展，没有要摘的；也不能往下拿占位装配，那会把占位写进日志。
        if (!pluginsChanged || fromPlaceholder) {
            core.revoked.clear();
            return;
        }
    }
    // 重新装配整个做完才解除：先回到 Profile 丢之前的只读原因，再解除因依赖缺失进的只读（别的原因的只读留到重开）。
    const settled = () => {
        if (!lost && state.profileLost !== null) {
            state.readOnly = state.profileLost.before;
            state.profileLost = null;
        }
        if (state.readOnly === "dependency-missing") state.readOnly = null;
    };
    let requeued = false;
    let mounting = false;
    await core.queue.run(async () => {
        // 排队期间前面的写入坏了句柄：同上，不换装配、不摘下其余扩展。
        if (core.broken) return;
        // 排队期间会话退役了（输出 145）：同样不写、不换，要撤的摘下；等撤回的在这次重新装配结束时放行。
        if (core.session.kernel.retired) {
            void detachBroken(state, pending.removed);
            return;
        }
        // 等解析的这段时间里用户可能换了 Profile（`changeProfile` 也在这个队列里），它的装上可能还在跑：这次的结果作废，
        // 按现在的 Profile 再来一次（下一次开头先等那次装上做完）。
        if (core.assembly.profile.id !== key || state.mounts.busy()) {
            state.pendingReassembly = mergePending(pending, state.pendingReassembly);
            requeued = true;
            return;
        }
        const assembled = assemble(profile, env.extensions?.() ?? []);
        if (!assembled.ok) {
            const problem = assembled.problems[0]!;
            if (profile !== current) state.profileStale = true;
            if (state.profileLost === null) state.readOnly = "dependency-missing";
            core.revoked.clear();
            core.diagnostics.add({code: "dependency-missing", extension: problem.extension, entry: "assembly", params: {...(problem.dependency === undefined ? {} : {dependency: problem.dependency})}, message: `reassembling after a plugin change failed (${problem.message}); the session is read-only`, persisted: false}, core.head);
            return;
        }
        const next = assembled.assembly;
        state.profileStale = false;
        // 哈希没变而 Profile 对象换了（改了提示词没升 version）：照样换上新对象，不写日志。会话不留着旧对象，旧的包才能回收。
        // 从占位换上真的：和打开时一样跟日志里最后记的哈希比（占位的哈希从没写进日志）。
        const logged = fromPlaceholder ? (core.session.kernel.profile?.hash ?? null) : core.assembly.hash;
        const sameHash = next.hash === logged;
        if (sameHash && profile === core.assembly.profile) {
            core.revoked.clear();
            settled();
            return;
        }
        if (!sameHash) {
            // Profile 自己的版本变了就是代码更新，否则按插件的增减。从占位换上真的也落在前一种：占位的版本是 `unknown`。
            const reason = profile !== current && profile.version !== current.version ? "code-updated" : pending.added.size > 0 && pending.removed.size > 0 ? "plugin-updated" : pending.added.size > 0 ? "plugin-added" : pending.removed.size > 0 ? "plugin-removed" : "code-updated";
            // 新装配里没有了的旧扩展（例如新版 Profile 去掉了它自己的扩展）在写之前登记进这一批的摘下计划：这一笔写坏时
            // `unmountAll` 不会再跑，broken 监听者按计划直接摘下它们（runtime.md 输出 129）。原因已按通知带来的增减算好。
            for (const item of core.assembly.order) if (!next.order.some((each) => each.definition.id === item.definition.id)) pending.removed.add(item.definition.id);
            await writeAndReact(core, [{type: "profileChanged", kind: "ctrl", scope: "session", data: {profile: profile.id, hash: next.hash, from: logged, reason, manifest: next.manifest as unknown as JsonValue}}], state.react);
        }
        stopReplacedCommands(state, next);
        await state.mounts.unmountAll();
        core.reassemble(next);
        await state.refreshContext();
        reportAssemblyWarnings(core);
        mounting = true;
    });
    if (requeued || !mounting) return;
    await state.mounts.mountAll(state.environment);
    await core.queue.drain();
    // 装上时写坏了日志（扩展的外部事实或失败标记没写下）：重新装配没有整个做完，只读不解除（runtime.md 输出 57）。
    if (core.broken) return;
    reportSlashCommands(state, env);
    settled();
}

/**
 * 换装配之前（`unmountAll` 之前）：新装配里没有了、或换成另一份定义的扩展，它们在执行的斜杠命令收口（runtime.md 输出 136）。
 */
function stopReplacedCommands(state: Internals, next: Assembly): void {
    state.slash.stopExtensions((id, definition) => next.order.find((item) => item.definition.id === id)?.definition === definition);
}

/** 登记的诊断（extensions.md 输出 37）：全部 `mount` 完成之后与每次重新装配之后各写一次。 */
function reportSlashCommands(state: Internals, env: SessionEnv): void {
    slashTable(state.core, env.slashCommands, {report: true});
}

function reportAssemblyWarnings(core: SessionCore): void {
    for (const warning of core.assembly.warnings) core.diagnostics.add({code: warning.code, extension: warning.extension, entry: "assembly", params: warning.params, subject: Object.values(warning.params).join("|"), message: warning.message, hint: warning.hint}, core.head);
}

/**
 * 关闭（runtime.md 输出 53）：拒绝新指令 → 中止在跑的运行并等收口 → 等队列清空 → 摘下扩展（等清理）→ 释放工具实现 →
 * 清空订阅 → 关日志与锁。重复调用无事。`reason: "interrupted"` 是进程收尾：在跑的运行按 `interrupted` 收口
 * （session.md 输出 16），否则按 `aborted`。
 */
export function closeSession(session: SessionApi, options: {readonly reason?: "interrupted"} = {}): Promise<void> {
    const state = internals.get(session);
    if (state === undefined) return Promise.resolve();
    state.closing ??= closeNow(state, options);
    return state.closing;
}

async function closeNow(state: Internals, options: {readonly reason?: "interrupted"}): Promise<void> {
    state.core.attachments.clear();
    state.closed = true;
    // 在执行的斜杠命令收口，不等它们（runtime.md 输出 136）。
    state.slash.stopAll("session-closed");
    try {
        // 进行中的重新装配先做完：它装上的扩展要在下面一起摘下，清理函数才不会漏调。重新装配只在空闲时做、指令等它，这时没有运行。
        if (state.reassembling !== null) await state.reassembling.promise;
        if (!state.core.broken) await state.control.shutdown(options.reason === "interrupted" ? new ProcessInterrupt() : undefined);
        // 先中止运行再等在途的装上（换 Profile 的、装上第一个扩展时同步发起关闭的）：装上有时限，最长要等到时限，
        // 在跑的运行不该陪着等。等它做完再排空队列，它写的外部事实也一起落盘，之后摘下时它装上的扩展已登记。
        await state.mounts.idle();
        await state.core.queue.drain();
        await state.mounts.unmountAll();
        await state.box.dispose();
    } finally {
        // 前面哪一步抛错，日志与锁都要放掉：否则这个会话在进程结束前都打不开（session-busy）。等待者也要放行，撤回扩展在等它们。
        try {
            state.core.close();
            // 会话只在第一批写下（有了句柄）之后才交给调用方，这里总有句柄。
            if (state.core.handle !== null) await state.core.store.close(state.core.handle);
        } finally {
            releaseProviderSessionState(state.core.header.id);
            releaseSettledWaiters(state);
        }
    }
}

/**
 * 某个扩展在当前叶子上的片（path 与 session 合在一起）。公开接口里没有“读某个扩展的片”，只给测试工具用，不从包入口导出。
 */
export function extensionState(session: SessionApi, id: string): Record<string, unknown> {
    const state = internals.get(session);
    if (state === undefined) throw new Error("not a kernel session");
    const at = state.core.stateAt();
    return {...at.path[id], ...at.session[id]};
}

/**
 * 一条输入的结局（runtime.md 输出 110）：被哪次运行取走、被移除、留着，还是就绪地在缓冲区里。没入过这个会话的队为 null。
 * 按日志顺序找最后的那条结局事件；旧日志的 `inputConsumed` 没有 `runId`，交回 null。
 */
function inputFateOf(core: SessionCore, inputId: string): InputFate | null {
    let queued = false;
    for (const event of core.events) {
        const data = event.data as {id?: string; runId?: string; reason?: string};
        if (data.id !== inputId) continue;
        if (event.type === "inputQueued") queued = true;
        else if (event.type === "inputConsumed") return {taken: data.runId ?? null};
        else if (event.type === "inputRemoved") return {removed: data.reason === "user" ? "cancelled" : data.reason!};
    }
    if (!queued) return null;
    const entry = core.session.kernel.buffer.find((item) => item.id === inputId);
    return entry?.state === "held" && entry.cause !== undefined ? {held: entry.cause} : {pending: true};
}
