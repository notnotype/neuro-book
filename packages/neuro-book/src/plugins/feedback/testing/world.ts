/**
 * `nbook.feedback` 服务端入口的测试场地：在遥测的场地（`telemetry/testing/world.ts`：真实服务端、真实设置文件、真实的存储、统计、
 * 网络与遥测）上另装问卷的服务端入口。遥测装成发行构建、收件地址为空（它不发任何请求）；问卷的收件地址由调用方给（真实的反馈模块，
 * `testing/ingest.ts`）。时钟是手动的，由调用方交进来：同一个根、同一只时钟再开一次就是重启，时间接着走。
 *
 * “告知在这次运行之前就已写下”照真实的路径做：`notice: true`（缺省）时以遥测的身份在它激活之前写下告知记录，遥测的只读查询因此回真。
 * “更早的运行取到过清单”同理：`stateBeforeStart` 在问卷激活之前以它的身份写下状态记录（收件端起不来的测试环境用它备好清单）。
 *
 * 场地拿着问卷自己的 Storage 与配置门面（包一层激活，记下它取到的服务），用来读问卷的状态记录、改“邀请我参加问卷”：记录按调用方分区，
 * 别的插件读不到问卷的记录。窗口（`window`）只装一个测试页，交回它拿到的问卷远程合同；窗口随场地一起关，`disconnect` 断开它的链路。
 *
 * 只由测试使用，不含断言。
 */

import {Database} from "bun:sqlite";
import {join} from "node:path";

import type {ToolContext, ToolResult} from "@notnotype/nb-harness/kernel/contracts";
import type {DiagnosticRecord} from "@notnotype/nb-runtime/diagnostics";
import type {ManualClock} from "@notnotype/nb-runtime/lifecycle/testing";
import {defineEntry} from "@notnotype/nb-runtime/plugins";
import type {ActivationContext, PluginDefinition, PluginEntryDefinition} from "@notnotype/nb-runtime/plugins";
import type {RemoteUse} from "@notnotype/nb-runtime/remote";
import type {ServiceKey} from "@notnotype/nb-runtime/services";

import {definitionAt} from "nbook/manifest";
import {agentKey, TOOLS_POINT} from "nbook/plugins/agent/shared/contracts";
import type {AgentService, AgentToolImplementation, ToolCatalogEntry, ToolFailureNotice} from "nbook/plugins/agent/shared/contracts";
import {settingsKey} from "nbook/plugins/settings/shared/contracts";
import {storageKey} from "nbook/plugins/storage/shared/contracts";
import {NOTICE, telemetryWorld} from "nbook/plugins/telemetry/testing/world";
import type {TelemetryWorld} from "nbook/plugins/telemetry/testing/world";
import {userDirectoriesKey} from "nbook/shared/host";
import {projectsKey} from "nbook/shared/projects";
import type {SettingsService} from "nbook/shared/settings";
import type {RecordDefinition, StorageService} from "nbook/shared/storage";

import {createFeedbackBackendPlugin} from "../backend/plugin";
import type {FeedbackBackendParams} from "../backend/plugin";
import {descriptor} from "../plugin";
import {testProjects} from "./projects";
import type {TestProject, TestProjects} from "./projects";
import {FEEDBACK_PLUGIN, FEEDBACK_STATE, feedbackContract, feedbackSettings} from "../shared/contracts";
import {emptyIssues, FEEDBACK_ISSUES, FEEDBACK_REPORT_TOOL, issuesContract} from "../shared/issues";
import type {IssuesState} from "../shared/issues";
import {FEEDBACK_DRAFT_TOOL, FEEDBACK_DRAFTS, FEEDBACK_OUTBOX, messagesContract} from "../shared/messages";
import type {DraftsState, OutboxState} from "../shared/messages";
import type {FeedbackState} from "../shared/contracts";

export interface FeedbackWorldOptions {
    /** 问卷的装配参数；缺省是发行构建、收件地址为空、`Math.random`。 */
    readonly params?: Partial<FeedbackBackendParams>;
    /** 遥测激活之前写下告知记录（缺省 true）。 */
    readonly notice?: boolean;
    /** 启动环境（`startupEnvKey`）。 */
    readonly env?: Readonly<Record<string, string>>;
    /** 第一次开这个根时写进用户设置文件的内容（文件已有时不动），例如 `{"nbook.telemetry/basic": false}`。 */
    readonly userSettings?: Readonly<Record<string, unknown>>;
    /** 问卷激活之前以它的身份写下的状态记录：等于“更早的运行写下的”。只用在新的根上，根里已有记录时抛错。 */
    readonly stateBeforeStart?: FeedbackState;
    /** 项目登记表的初值（`testing/projects.ts`）；缺省是空的。 */
    readonly projects?: readonly TestProject[];
    /**
     * 工具目录（`agentKey.toolCatalog()` 交出的数据）：给了就装一个只有 `toolCatalog` 的 `agentKey` 替身。真实的 `nbook.agent` 要带上
     * 整套 Profile 与模型服务，归类用到的只有目录；不给时没有 `nbook.agent`，报告里的工具一律是 other。
     */
    readonly toolCatalog?: readonly ToolCatalogEntry[];
}

/** 被挂住的一次存储调用（`FeedbackWorld.holdNext`）：真实的存储，只是调用在进入存储之前停着，等测试放行。 */
export interface HeldStorageCall {
    /** 调用到达（已停住，还没进存储）。 */
    readonly arrived: Promise<void>;
    release(): void;
}

/** 可挂住的记录与操作。 */
export type HoldableRecord = "drafts" | "outbox";
export type HoldableOperation = "read" | "update";

/** 一个窗口：测试页拿到的问卷远程合同，与断开它的链路。 */
export interface FeedbackWindow {
    readonly remote: RemoteUse<typeof feedbackContract>;
    /** 反馈与草稿的远程合同。 */
    readonly messages: RemoteUse<typeof messagesContract>;
    /** 问题报告的远程合同。 */
    readonly issues: RemoteUse<typeof issuesContract>;
    disconnect(): void;
}

export interface FeedbackWorld {
    readonly telemetry: TelemetryWorld;
    readonly clock: ManualClock;
    /** 读问卷的状态记录；没有为 null。 */
    state(): Promise<FeedbackState | null>;
    /**
     * 以问卷的身份直接改写状态记录，不经服务端入口：等于共用这份记录的别的进程写的，入口下一次读记录时才看到，不推 `changed`。
     */
    writeState(change: (state: FeedbackState) => FeedbackState): Promise<void>;
    /** 项目登记表的替身：测试随时增删项目、让它读失败。 */
    readonly projects: TestProjects;
    /** 宿主给的主目录（`userDirectoriesKey`）与状态根。 */
    readonly home: string;
    readonly stateRoot: string;
    /** 以某个会话与 Profile 的身份调工具 `report_issue`（同 `callDraftTool`，直接用入口交出的实现）；参数原样交给工具。 */
    callReportTool(sessionId: string, profile: string, args: Readonly<Record<string, unknown>>): Promise<ToolResult>;
    /** 模拟 `nbook.agent` 推送一条工具失败事件（`onToolFailed`），用于验证 `recentErrors` 采集与防泄漏。 */
    emitToolFailure(event: ToolFailureNotice): void;
    /** 读问题报告的记录；没有为 null。 */
    issues(): Promise<IssuesState | null>;
    /** 以插件的身份直接改写问题报告的记录，不经服务端入口：等于更早的运行或别的进程写的。 */
    writeIssues(change: (state: IssuesState) => IssuesState): Promise<void>;
    /** 以问卷的身份在用户层写发送设置（`feedbackSettings.issueReports`）；`null` 是没问过。 */
    setIssueSetting(value: "auto" | "never" | null): Promise<void>;
    /**
     * 把问题报告的记录改成别的版本写下的：之后读写它都失败（`unsupported-version`），等于存储坏了。只用来造“本机存不下”。
     */
    corruptIssues(): Promise<void>;
    /** 同 `corruptIssues`，对草稿的记录：用来造“草稿存不下”。 */
    corruptDrafts(): Promise<void>;
    /** 同 `corruptIssues`，对待发与已发送的记录：用来造“确认时存不下待发”。 */
    corruptOutbox(): Promise<void>;
    /** 以某个会话的身份调工具 `feedback_draft`（不经 agent 插件：直接用入口交出的实现）。 */
    callDraftTool(sessionId: string, args: {readonly title: string; readonly body: string; readonly draft?: string}): Promise<ToolResult>;
    /** 读草稿与待发、已发送的记录；没有为 null。 */
    drafts(): Promise<DraftsState | null>;
    outbox(): Promise<OutboxState | null>;
    /** 以插件的身份直接改写这两条记录，不经服务端入口：等于崩溃时写了一半、或别的进程写的。 */
    writeDrafts(change: (state: DraftsState) => DraftsState): Promise<void>;
    writeOutbox(change: (state: OutboxState) => OutboxState): Promise<void>;
    /** 以问卷的身份在用户层改“邀请我参加问卷”。 */
    setInvites(value: boolean): Promise<void>;
    /** 服务端诊断里问卷记的、`event` 为它的。 */
    events(event: string): ReadonlyArray<DiagnosticRecord>;
    /**
     * 挂住问卷插件下一次对这条记录的这种调用（`read` 或 `update`）：调用在进入真实存储之前停着，直到 `release`，之后照常执行。
     * 只挂一次；场地自己的读写（`drafts()`、`writeDrafts` 等）不受影响。用来在两步存储调用之间插进别的操作（断线、放弃发送），
     * 不靠固定时长去撞时序。
     */
    holdNext(record: HoldableRecord, operation: HoldableOperation): HeldStorageCall;
    /** 起一个只装测试页的窗口。窗口随场地一起关。 */
    window(id: string): Promise<FeedbackWindow>;
    close(): Promise<void>;
}

export async function feedbackWorld(root: string, clock: ManualClock, options: FeedbackWorldOptions = {}): Promise<FeedbackWorld> {
    let storage: StorageService | null = null;
    let settings: SettingsService | null = null;
    let draftTool: AgentToolImplementation | null = null;
    let reportTool: AgentToolImplementation | null = null;
    const registry = testProjects(options.projects);
    const holds = new Map<string, {arrive(): void; readonly released: Promise<void>}>();
    const failureListeners = new Set<(event: ToolFailureNotice) => void>();
    const home = join(root, "home");
    const stateRoot = join(root, "state");
    const definition = createFeedbackBackendPlugin({release: true, origin: "", random: Math.random, ...options.params});
    const wrapped: PluginDefinition = {
        ...definition,
        entries: definition.entries.map((entry): PluginEntryDefinition => entry.location !== "server" ? entry : {
            ...entry,
            activate: async (context: ActivationContext) => {
                const own = context.services.require(storageKey);
                storage = own;
                settings = context.services.require(settingsKey);
                if (options.stateBeforeStart !== undefined) await seedState(own, options.stateBeforeStart);
                const output = await entry.activate(withHoldableStorage(context, own, holds));
                const tools = (output as {readonly contributions?: Readonly<Record<string, Readonly<Record<string, AgentToolImplementation>>>>}).contributions?.[TOOLS_POINT];
                draftTool = tools?.[FEEDBACK_DRAFT_TOOL] ?? null;
                reportTool = tools?.[FEEDBACK_REPORT_TOOL] ?? null;
                return output;
            },
        }),
    };
    const telemetry = await telemetryWorld(root, clock, {
        params: {release: true, origin: "", random: Math.random},
        ...(options.notice === false ? {} : {noticeBeforeStart: NOTICE}),
        ...(options.env === undefined ? {} : {env: options.env}),
        hostCapabilities: [
            {id: "host.projects", key: projectsKey, create: () => registry.service},
            {id: "host.user-directories", key: userDirectoriesKey, create: () => ({home, documents: null})},
            ...(options.toolCatalog === undefined ? [] : [{
                id: "host.agent-catalog",
                key: agentKey,
                create: () => ({
                    toolCatalog: () => options.toolCatalog ?? [],
                    onToolFailed: (listener: (event: ToolFailureNotice) => void) => {
                        failureListeners.add(listener);
                        return () => void failureListeners.delete(listener);
                    },
                }) as unknown as AgentService,
            }]),
        ],
        ...(options.userSettings === undefined ? {} : {userSettings: options.userSettings}),
        serverPlugins: [definitionAt("server", descriptor, wrapped)],
    });
    const own = (): {storage: StorageService; settings: SettingsService} => {
        if (storage === null || settings === null) throw new Error("nbook.feedback did not activate");
        return {storage, settings};
    };
    own();
    return {
        telemetry,
        clock,
        projects: registry,
        home,
        stateRoot,
        callReportTool: async (sessionId, profile, args) => {
            if (reportTool === null) throw new Error("nbook.feedback did not contribute report_issue");
            const implementation = await reportTool.create({sessionId, profile}, {} as never);
            return implementation.execute(args, {signal: new AbortController().signal, callId: "c", invocation: "i", sessionId, initial: undefined, read: () => undefined} as unknown as ToolContext) as Promise<ToolResult>;
        },
        emitToolFailure: (event) => {
            for (const listener of [...failureListeners]) listener(event);
        },
        setIssueSetting: async (value) => {
            const written = await own().settings.update(feedbackSettings.settings.issueReports, value, {layer: "user"});
            if (!written.ok) throw new Error(`issueReports was not written: ${JSON.stringify(written)}`);
        },
        corruptIssues: () => corruptRecord(stateRoot, own().storage, FEEDBACK_ISSUES, FEEDBACK_PLUGIN),
        corruptDrafts: () => corruptRecord(stateRoot, own().storage, FEEDBACK_DRAFTS, FEEDBACK_PLUGIN),
        corruptOutbox: () => corruptRecord(stateRoot, own().storage, FEEDBACK_OUTBOX, FEEDBACK_PLUGIN),
        issues: async () => {
            const opened = await own().storage.open(FEEDBACK_ISSUES);
            if (!opened.ok) throw new Error(`feedback issues did not open: ${opened.detail}`);
            const snapshot = await opened.handle.read();
            if (snapshot.status === "missing") return null;
            if (snapshot.status !== "ok") throw new Error(`feedback issues are ${snapshot.status}`);
            return snapshot.value;
        },
        writeIssues: async (change) => {
            const opened = await own().storage.open(FEEDBACK_ISSUES);
            if (!opened.ok) throw new Error(`feedback issues did not open: ${opened.detail}`);
            const written = await opened.handle.update((current) => change(current ?? emptyIssues()));
            if (!written.ok) throw new Error(`feedback issues were not rewritten: ${JSON.stringify(written)}`);
        },
        state: async () => {
            const opened = await own().storage.open(FEEDBACK_STATE);
            if (!opened.ok) throw new Error(`feedback state did not open: ${opened.detail}`);
            const snapshot = await opened.handle.read();
            if (snapshot.status === "missing") return null;
            if (snapshot.status !== "ok") throw new Error(`feedback state is ${snapshot.status}`);
            return snapshot.value;
        },
        writeState: async (change) => {
            const opened = await own().storage.open(FEEDBACK_STATE);
            if (!opened.ok) throw new Error(`feedback state did not open: ${opened.detail}`);
            const written = await opened.handle.update((current) => {
                if (current === null) throw new Error("the feedback state was not written yet");
                return change(current);
            });
            if (!written.ok) throw new Error(`feedback state was not rewritten: ${JSON.stringify(written)}`);
        },
        callDraftTool: async (sessionId, args) => {
            if (draftTool === null) throw new Error("nbook.feedback did not contribute feedback_draft");
            const implementation = await draftTool.create({sessionId, profile: "nbook.agent.main"}, {} as never);
            // 工具只用到参数；别的上下文字段在这个工具里没人读。
            return implementation.execute(args, {signal: new AbortController().signal, callId: "c", invocation: "i", sessionId, initial: undefined, read: () => undefined} as unknown as ToolContext) as Promise<ToolResult>;
        },
        drafts: async () => {
            const opened = await own().storage.open(FEEDBACK_DRAFTS);
            if (!opened.ok) throw new Error(`feedback drafts did not open: ${opened.detail}`);
            const snapshot = await opened.handle.read();
            if (snapshot.status === "missing") return null;
            if (snapshot.status !== "ok") throw new Error(`feedback drafts are ${snapshot.status}`);
            return snapshot.value;
        },
        outbox: async () => {
            const opened = await own().storage.open(FEEDBACK_OUTBOX);
            if (!opened.ok) throw new Error(`feedback outbox did not open: ${opened.detail}`);
            const snapshot = await opened.handle.read();
            if (snapshot.status === "missing") return null;
            if (snapshot.status !== "ok") throw new Error(`feedback outbox is ${snapshot.status}`);
            return snapshot.value;
        },
        writeDrafts: async (change) => {
            const opened = await own().storage.open(FEEDBACK_DRAFTS);
            if (!opened.ok) throw new Error(`feedback drafts did not open: ${opened.detail}`);
            const written = await opened.handle.update((current) => change(current ?? {drafts: []}));
            if (!written.ok) throw new Error(`feedback drafts were not rewritten: ${JSON.stringify(written)}`);
        },
        writeOutbox: async (change) => {
            const opened = await own().storage.open(FEEDBACK_OUTBOX);
            if (!opened.ok) throw new Error(`feedback outbox did not open: ${opened.detail}`);
            const written = await opened.handle.update((current) => change(current ?? {pending: [], sent: []}));
            if (!written.ok) throw new Error(`feedback outbox was not rewritten: ${JSON.stringify(written)}`);
        },
        setInvites: async (value) => {
            const written = await own().settings.update(feedbackSettings.settings.invites, value, {layer: "user"});
            if (!written.ok) throw new Error(`invites was not written: ${JSON.stringify(written)}`);
        },
        events: (event) => telemetry.settings.diagnostics("hub").query({}).records.filter((record) => record.event === event && record.origin.plugin === FEEDBACK_PLUGIN),
        holdNext: (record, operation) => {
            const key = `${record}.${operation}`;
            let arrive = (): void => undefined;
            let release = (): void => undefined;
            const arrived = new Promise<void>((resolve) => {
                arrive = resolve;
            });
            const released = new Promise<void>((resolve) => {
                release = resolve;
            });
            holds.set(key, {arrive, released});
            return {arrived, release};
        },
        window: async (id) => {
            let captured: ActivationContext | null = null;
            const page: PluginDefinition = {id: `test.page-${id}`, entries: [defineEntry({id: "browser", location: "browser", activationEvents: ["onStartup"], activate: (context) => {
                captured = context;
                return {};
            }})]};
            const opened = await telemetry.settings.window(id, [page], {bound: false});
            // 赋值在激活回调里，类型检查看不到，按声明的类型读。
            const context = captured as ActivationContext | null;
            if (context === null) throw new Error("the test page did not activate");
            return {remote: context.remote.use(feedbackContract), messages: context.remote.use(messagesContract), issues: context.remote.use(issuesContract), disconnect: () => opened.disconnect()};
        },
        close: () => telemetry.close(),
    };
}

/**
 * 把一条记录改成别的版本写下的：之后读写它都失败（`unsupported-version`），等于存储坏了。存储服务不肯用别的版本的定义打开同一把键，
 * 所以直接改库里的一行：版本写成 2，读出来是 unsupported-version，普通保存被保护拒绝。
 */
async function corruptRecord<T>(stateRoot: string, storage: StorageService, definition: RecordDefinition<T>, owner: string): Promise<void> {
    const opened = await storage.open(definition);
    if (!opened.ok) throw new Error(`${definition.key} did not open: ${opened.detail}`);
    await opened.handle.read();
    const db = new Database(join(stateRoot, "storage", "user.sqlite"));
    try {
        const changed = db.query("UPDATE records SET version = 2, value = '{}', revision = '900' WHERE key = ?1").run(definition.key).changes;
        if (changed === 0) {
            db.query("INSERT INTO records (owner, key, resource, client, revision, version, value, updated_at) VALUES (?1, ?2, '', '', '900', 2, '{}', 0)").run(owner, definition.key);
        }
    } finally {
        db.close();
    }
}

async function seedState(storage: StorageService, state: FeedbackState): Promise<void> {
    const opened = await storage.open(FEEDBACK_STATE);
    if (!opened.ok) throw new Error(`feedback state did not open: ${opened.detail}`);
    const saved = await opened.handle.save(state, {expect: null});
    if (!saved.ok) throw new Error(`feedback state was not seeded: ${JSON.stringify(saved)}`);
}

/**
 * 交给问卷插件的上下文：存储服务换成一层只在被挂住时停一下的包装（`FeedbackWorld.holdNext`），别的原样。
 * 包装不改存储的行为：挂住的调用放行后原样转给真实的句柄。
 */
function withHoldableStorage(
    context: ActivationContext,
    storage: StorageService,
    holds: Map<string, {arrive(): void; readonly released: Promise<void>}>,
): ActivationContext {
    const records: Readonly<Record<string, HoldableRecord>> = {[FEEDBACK_DRAFTS.key]: "drafts", [FEEDBACK_OUTBOX.key]: "outbox"};
    /** 有挂着的就取出它（一次性），没有为 undefined。 */
    const takeHold = (record: HoldableRecord, operation: HoldableOperation): {arrive(): void; readonly released: Promise<void>} | undefined => {
        const key = `${record}.${operation}`;
        const hold = holds.get(key);
        holds.delete(key);
        return hold;
    };
    const holdable: StorageService = {
        open: async (definition, resource) => {
            const opened = await storage.open(definition, resource);
            const record = records[definition.key];
            if (!opened.ok || record === undefined) return opened;
            const handle = opened.handle;
            // `update` 内部的读写走句柄自己，不经这层：被挂住的只是插件直接发起的那一次调用。
            const wrapped = new Proxy(handle, {
                get: (target, property) => {
                    if (property === "read" || property === "update") {
                        const operation: HoldableOperation = property;
                        // 没有挂着的时候原样转给句柄、不多加一层 async：多出来的微任务会改变通知先后这类时序，被测的行为不该因此不同。
                        return (...args: unknown[]) => {
                            const call = (): unknown => Reflect.apply(target[operation] as (...inner: unknown[]) => unknown, target, args);
                            const hold = takeHold(record, operation);
                            if (hold === undefined) return call();
                            hold.arrive();
                            return hold.released.then(call);
                        };
                    }
                    const value: unknown = Reflect.get(target, property, target);
                    return typeof value === "function" ? value.bind(target) : value;
                },
            }) as typeof handle;
            return {...opened, handle: wrapped};
        },
    };
    const services: ActivationContext["services"] = {
        require: <T>(key: ServiceKey<T>): T => (key === (storageKey as unknown) ? (holdable as unknown as T) : context.services.require(key)),
        resolve: (key, options) => context.services.resolve(key, options),
    };
    return new Proxy(context, {
        get: (target, property) => {
            if (property === "services") return services;
            const value: unknown = Reflect.get(target, property, target);
            return typeof value === "function" ? value.bind(target) : value;
        },
    });
}
