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

import type {ToolContext, ToolResult} from "@notnotype/nb-harness/kernel/contracts";
import type {DiagnosticRecord} from "@notnotype/nb-runtime/diagnostics";
import type {ManualClock} from "@notnotype/nb-runtime/lifecycle/testing";
import {defineEntry} from "@notnotype/nb-runtime/plugins";
import type {ActivationContext, PluginDefinition, PluginEntryDefinition} from "@notnotype/nb-runtime/plugins";
import type {RemoteUse} from "@notnotype/nb-runtime/remote";

import {definitionAt} from "nbook/manifest";
import {TOOLS_POINT} from "nbook/plugins/agent/shared/contracts";
import type {AgentToolImplementation} from "nbook/plugins/agent/shared/contracts";
import {settingsKey} from "nbook/plugins/settings/shared/contracts";
import {storageKey} from "nbook/plugins/storage/shared/contracts";
import {NOTICE, telemetryWorld} from "nbook/plugins/telemetry/testing/world";
import type {TelemetryWorld} from "nbook/plugins/telemetry/testing/world";
import type {SettingsService} from "nbook/shared/settings";
import type {StorageService} from "nbook/shared/storage";

import {createFeedbackBackendPlugin} from "../backend/plugin";
import type {FeedbackBackendParams} from "../backend/plugin";
import {descriptor} from "../plugin";
import {FEEDBACK_PLUGIN, FEEDBACK_STATE, feedbackContract, feedbackSettings} from "../shared/contracts";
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
}

/** 一个窗口：测试页拿到的问卷远程合同，与断开它的链路。 */
export interface FeedbackWindow {
    readonly remote: RemoteUse<typeof feedbackContract>;
    /** 反馈与草稿的远程合同。 */
    readonly messages: RemoteUse<typeof messagesContract>;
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
    /** 起一个只装测试页的窗口。窗口随场地一起关。 */
    window(id: string): Promise<FeedbackWindow>;
    close(): Promise<void>;
}

export async function feedbackWorld(root: string, clock: ManualClock, options: FeedbackWorldOptions = {}): Promise<FeedbackWorld> {
    let storage: StorageService | null = null;
    let settings: SettingsService | null = null;
    let draftTool: AgentToolImplementation | null = null;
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
                const output = await entry.activate(context);
                const tools = (output as {readonly contributions?: Readonly<Record<string, Readonly<Record<string, AgentToolImplementation>>>>}).contributions?.[TOOLS_POINT];
                draftTool = tools?.[FEEDBACK_DRAFT_TOOL] ?? null;
                return output;
            },
        }),
    };
    const telemetry = await telemetryWorld(root, clock, {
        params: {release: true, origin: "", random: Math.random},
        ...(options.notice === false ? {} : {noticeBeforeStart: NOTICE}),
        ...(options.env === undefined ? {} : {env: options.env}),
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
            return {remote: context.remote.use(feedbackContract), messages: context.remote.use(messagesContract), disconnect: () => opened.disconnect()};
        },
        close: () => telemetry.close(),
    };
}

async function seedState(storage: StorageService, state: FeedbackState): Promise<void> {
    const opened = await storage.open(FEEDBACK_STATE);
    if (!opened.ok) throw new Error(`feedback state did not open: ${opened.detail}`);
    const saved = await opened.handle.save(state, {expect: null});
    if (!saved.ok) throw new Error(`feedback state was not seeded: ${JSON.stringify(saved)}`);
}
