/**
 * 扩展与 Profile 的测试工具（提案第 15 节）：内核是真的（日志、归约、视图、单写者），假的只有模型、工具、时钟、资源。
 * 存储缺省是内存存储（与 JSONL 同一份编码与校验），也可以给一个临时根用 JSONL。
 *
 * 这一版有：`say`、请求的 `outline`、事件与状态、重开、假工具与审批策略。手动模式、严格模式随后续切片加入。
 */

import type {AttachmentPort, AnyExtension, AnyProfile, ApproveHook, ContributedExtension, JsonValue, LogEvent, LogStore, ModelInfo, ModelQuery, ModelRequest, RunResult, SessionHeader, ToolContext, ToolDeclaration, ToolImplementation, ToolResult, ToolSessionContext, SessionApi, SessionEnv, StateOfExtension} from "../api/index.js";
import {defineProfile} from "../extension/profile.js";
import {createJsonlStore} from "../log/jsonl-store.js";
import {createMemoryStore} from "../log/memory-store.js";
import {closeSession, createSession, extensionState, openSession} from "../session/session.js";
import {outline} from "../view/outline.js";
import {createTestClock, type TestClock} from "./clock.js";
import {createTestModel, type TestModel} from "./model.js";

/**
 * 假工具：声明的字段都有缺省值（`exclusive`、`read`、参数是任意对象）。实现给 `execute`（与可选的 `dispose`），
 * 或者给 `create`：要数“建了几次”时用它，每次宿主建实现都调用一次。
 */
export interface TestTool extends Partial<Omit<ToolDeclaration, "id">> {
    readonly id: string;
    execute?(args: Readonly<Record<string, unknown>>, context: ToolContext): Promise<ToolResult | string> | ToolResult | string;
    dispose?(): void | Promise<void>;
    create?(): ToolImplementation | Promise<ToolImplementation>;
}

export function testToolDeclaration(tool: TestTool): ToolDeclaration {
    const {execute: _execute, dispose: _dispose, create: _create, ...fields} = tool;
    return {description: tool.id, parameters: {type: "object"}, provider: "test", version: "1", finish: false, concurrency: "exclusive", strict: false, effect: "read", ...fields};
}

export interface TestSessionOptions {
    /** 缺省一个最小的 Profile：缺省布局、没有工具。 */
    readonly profile?: AnyProfile;
    /** 要测的扩展；直接给扩展时所属插件为 null，要测插件 id 前缀时给 `{extension, plugin}`。 */
    readonly extensions?: readonly (AnyExtension | ContributedExtension)[];
    readonly initial?: JsonValue;
    /** 读用户附件的端口（runtime.md 输出 82）。 */
    readonly attachments?: AttachmentPort;
    /** 缺省内存存储；给 `{root}` 用会话目录上的 JSONL。 */
    readonly store?: {readonly root: string};
    readonly startAt?: number;
    /** 测试自己拿着的时钟（例如新建会话时就要推进时间，测 `mount` 超时）。 */
    readonly clock?: TestClock;
    /** 宿主给的工具；给函数时每次请求重新取（测工具集变化）。 */
    readonly tools?: readonly TestTool[] | (() => readonly TestTool[]);
    /** 审批钩子；缺省是“全部放行”这一种显式的测试策略。 */
    readonly approve?: ApproveHook;
    /** 会话头的 `result`（要求交回结果的会话）。 */
    readonly result?: SessionHeader["result"];
    /** 打开存储里已有的这个会话（例如另一个进程崩溃后留下的），而不是新建。要和 `store` 一起给。 */
    readonly open?: string;
    /** 另外能解析到的 Profile（测 `changeProfile`）。 */
    readonly profiles?: readonly AnyProfile[];
    /** 会话头的 `caller` 与 `questions`（子会话：提问交给父会话）。 */
    readonly caller?: SessionHeader["caller"];
    readonly questions?: SessionHeader["questions"];
    /** 后台会话（`agent.startTask` 的 `background`）。 */
    readonly background?: boolean;
    /** 会话头的归属（session.md 输出 25）。 */
    readonly owner?: SessionHeader["owner"];
    /** 资源（`ctx.resources`）：缺省只认 `read` 为空、`resolve` 原样交回；要让依赖地址解析的扩展（例如把 `bot://` 解到真实根）跑起来时给。 */
    readonly resources?: SessionEnv["resources"];
    /** 测试模型的模型信息（缺省 `TEST_MODEL_INFO`）。 */
    readonly modelInfo?: ModelInfo;
    /** 测试模型按解析请求给的角色默认档（`ModelResolution.defaultEffort`）。 */
    readonly defaultEffort?: (query: ModelQuery) => string | undefined;
    /** 出站过滤（`SessionEnv.outbound`）。 */
    readonly outbound?: SessionEnv["outbound"];
    /** 压缩方法与放回的内容（`SessionEnv.compaction`）。 */
    readonly compaction?: SessionEnv["compaction"];
    /** 模型请求的重发（`SessionEnv.retry`）。 */
    readonly retry?: SessionEnv["retry"];
    /** 换掉假模型（接真实适配器与本机端点）。`session.model` 仍是那个假模型，不会被调用。 */
    readonly models?: SessionEnv["models"];
    /** 包一层存储（例如在某个写入批上失败，测写失败时内存不领先日志）。 */
    readonly wrapStore?: (store: LogStore) => LogStore;
    /** 宿主的斜杠命令与保留的名字（`SessionEnv.slashCommands`）。 */
    readonly slashCommands?: SessionEnv["slashCommands"];
}

export interface RequestView {
    readonly raw: ModelRequest;
    /** 一行一条消息，块以来源标出：`user: event:input | slot:clock@x`（harness/profile.md 输出 20）。 */
    outline(): string[];
}

export interface RunReport {
    readonly result: RunResult;
    /** 这次运行写进日志的事件。 */
    readonly events: readonly LogEvent[];
    readonly requests: readonly RequestView[];
}

export interface TestSession extends AsyncDisposable {
    readonly id: string;
    readonly model: TestModel;
    readonly clock: TestClock;
    readonly raw: SessionApi;
    readonly requests: readonly RequestView[];
    /** 宿主收到的上下文（建资源、建工具实现时），按先后。 */
    readonly hostContexts: readonly ToolSessionContext[];
    /** 当前叶子路径上的事件：只有 path 事件，session 事件（设置、缓冲区、标题）不在里面；全部事件用 `raw.log`。 */
    events(): Promise<readonly LogEvent[]>;
    /** 当前叶子路径上这一种的事件。session 事件（`settingsChanged`、扩展的 `ext.session` 事件）不在路径上，用 `raw.log` 查。 */
    eventsOf(type: string): Promise<readonly LogEvent[]>;
    say(text: string): Promise<RunReport>;
    state<X extends AnyExtension>(extension: X): Promise<StateOfExtension<X>>;
    /** 像重启一样：关掉会话，从同一份日志重新打开（归约、恢复，不跑反应）。 */
    reopen(): Promise<void>;
    close(): Promise<void>;
}

export const defaultTestProfile = defineProfile({id: "test.profile", version: "1", name: "测试", description: "测试用的最小 Profile", system: "你是测试 Profile。"});

export function viewOf(request: ModelRequest): RequestView {
    return {raw: request, outline: () => outline(request)};
}

let sessionCounter = 0;

export async function createTestSession(options: TestSessionOptions = {}): Promise<TestSession> {
    const model = createTestModel(options.modelInfo, options.defaultEffort === undefined ? {} : {defaultEffort: options.defaultEffort});
    const clock = options.clock ?? createTestClock(options.startAt);
    const profile = options.profile ?? defaultTestProfile;
    const baseStore: LogStore = options.store === undefined ? createMemoryStore() : createJsonlStore({root: options.store.root, now: clock.now});
    const store = options.wrapStore === undefined ? baseStore : options.wrapStore(baseStore);
    const hostContexts: ToolSessionContext[] = [];
    const toolList = (): readonly TestTool[] => (typeof options.tools === "function" ? options.tools() : (options.tools ?? []));
    const contributed: ContributedExtension[] = (options.extensions ?? []).map((item) => ("extension" in item && "plugin" in item ? item : {extension: item as AnyExtension, plugin: null}));
    const env: SessionEnv = {
        store,
        profiles: {resolve: (key) => [profile, ...(options.profiles ?? [])].find((item) => item.id === key)},
        extensions: () => contributed,
        models: options.models ?? model.port,
        tools: {
            declarations: () => toolList().map(testToolDeclaration),
            create: (id, context) => {
                hostContexts.push(context);
                const tool = toolList().find((item) => item.id === id);
                if (tool === undefined) return Promise.reject(new Error(`the test session has no tool ${id}`));
                if (tool.create !== undefined) return tool.create();
                if (tool.execute === undefined) return Promise.reject(new Error(`test tool ${id} has neither execute nor create`));
                const execute = tool.execute;
                return {execute: async (args, context) => execute(args, context), ...(tool.dispose === undefined ? {} : {dispose: () => tool.dispose!()})};
            },
        },
        resources: (context) => {
            hostContexts.push(context);
            return options.resources?.(context) ?? {read: async () => undefined, resolve: (uri) => uri};
        },
        // 只认这个会话自己（斜杠命令经它发会话指令）；别的会话测试会话打不开。
        sessions: {get: (id, issuer) => (id === session.id ? Promise.resolve(session.raw.as(issuer)) : Promise.reject(new Error(`the test session cannot open session ${id}`)))},
        clock,
        // “全部放行”只是测试的一种显式策略，不是产品缺省。
        approve: options.approve ?? (async () => ({verdict: "allow", by: "test-policy"})),
        // 内核没有缺省顺序（宿主给）：测试里的方法就叫这几个名字。
        ...(options.compaction === undefined ? {} : {compaction: {order: {onThreshold: ["shake", "inplace"], onOverflow: ["shake", "summary"]}, ...options.compaction}}),
        ...(options.outbound === undefined ? {} : {outbound: options.outbound}),
        ...(options.attachments === undefined ? {} : {attachments: options.attachments}),
        ...(options.retry === undefined ? {} : {retry: options.retry}),
        ...(options.slashCommands === undefined ? {} : {slashCommands: options.slashCommands}),
    };
    sessionCounter += 1;
    const created = options.open !== undefined
        ? await openSession(env, options.open)
        : await createSession(env, {profile: profile.id, id: `test-${sessionCounter}`, ...(options.initial === undefined ? {} : {initial: options.initial}), ...(options.result === undefined ? {} : {result: options.result}), ...(options.background === undefined ? {} : {background: options.background}), ...(options.owner === undefined ? {} : {owner: options.owner}), ...(options.caller === undefined ? {} : {caller: options.caller}), ...(options.questions === undefined ? {} : {questions: options.questions})});
    if (!created.ok) throw new Error(`createTestSession failed: ${created.code} ${JSON.stringify("detail" in created ? created.detail : null)}`);
    let api = created.value;
    let commands = 0;
    const commandId = () => `cmd-${(commands += 1)}`;
    const session: TestSession = {
        id: api.id,
        model,
        clock,
        get raw() {
            return api;
        },
        get requests() {
            return model.requests.map(viewOf);
        },
        hostContexts,
        events: () => api.path(),
        eventsOf: async (type) => (await api.path()).filter((event) => event.type === type),
        async say(text) {
            const before = (await api.snapshot()).head;
            const requestsBefore = model.requests.length;
            const sent = await api.send({commandId: commandId(), input: {text}});
            if (!sent.ok) throw new Error(`send failed: ${sent.code}`);
            if (sent.value.runId === null) throw new Error("send did not start a run (a run is already in progress)");
            const result = await api.waitRun(sent.value.runId);
            // log 每页最多 2,000 条：按页读完这次运行写下的。
            const events: LogEvent[] = [];
            for (let afterSeq = before, more = true; more;) {
                const page = await api.log({afterSeq, limit: 2000});
                events.push(...page.events);
                ({through: afterSeq, more} = page);
            }
            return {result, events, requests: model.requests.slice(requestsBefore).map(viewOf)};
        },
        async state(extension) {
            return extensionState(api, extension.id) as StateOfExtension<typeof extension>;
        },
        async reopen() {
            await closeSession(api);
            const opened = await openSession(env, session.id);
            if (!opened.ok) throw new Error(`reopen failed: ${opened.code}`);
            api = opened.value;
        },
        close: () => closeSession(api),
        [Symbol.asyncDispose]: () => closeSession(api),
    };
    return session;
}
