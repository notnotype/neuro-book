/**
 * MCP 入口的地址与本地服务管理远程合同（docs/specs/agent/mcp-server.md）：
 * - 服务端的 `/api/nbook.mcp-server/mcp` 路由、`nbook mcp` 转发与设置页生成的接入配置共用 `mcpUrl`；
 * - 设置页“外部 Agent”顶部的本地服务总控台与工作台状态栏胶囊经 `localServiceContract`（内核 RPC WebSocket，`Origin` 校验保护）
 *   读取当前服务与本机同用户其它活跃实例，以及请求有序重启或停止。
 */

import {defineRemoteService} from "@notnotype/nb-runtime/remote";
import {defineServiceKey} from "@notnotype/nb-runtime/services";
import type {ServiceKey} from "@notnotype/nb-runtime/services";
import {Type} from "typebox";
import type {Static} from "typebox";

import type {AdoptServerResult, ServerOwnershipInfo} from "nbook/shared/desktop-bridge";
import {InstanceRunFormSchema} from "nbook/shared/run-form";
import {RunningWorkReportSchema} from "nbook/shared/running-work";

/** 应用 HTTP 端口上的完整路径。 */
export const MCP_ENDPOINT_PATH = "/api/nbook.mcp-server/mcp";

/** 设置窗口“外部 Agent”页首屏的本地服务与多实例管理分区 id。 */
export const LOCAL_SERVICE_SECTION = "nbook.mcp-server.local-service";

/** 地址没写 `client` 时的客户端名。 */
export const DEFAULT_CLIENT = "mcp";

/** 等一次写入被批准最长 5 分钟（agent/external.md 输出 18），外部 Agent 的工具超时要比它长。 */
export const TOOL_TIMEOUT_SECONDS = 360;

/**
 * 一条连接的地址：`origin` 形如 `http://127.0.0.1:3000`；`project` 是作品的 id、短名或目录的绝对路径。`discovered`：作品是命令行从工作
 * 目录里认出来的，没登记时当没有绑定，不当失败。
 */
export function mcpUrl(origin: string, options: {readonly client?: string; readonly project?: string | null; readonly discovered?: boolean} = {}): string {
    const url = new URL(MCP_ENDPOINT_PATH, origin);
    if (options.client !== undefined) url.searchParams.set("client", options.client);
    if (options.project !== undefined && options.project !== null) url.searchParams.set("project", options.project);
    if (options.discovered === true) url.searchParams.set("discovered", "1");
    return url.href;
}

const InstanceKindSchema = Type.Union([
    Type.Literal("product"),
    Type.Literal("development"),
    Type.Literal("fixture"),
]);

const RestartUnavailableReasonSchema = Type.Union([
    Type.Literal("not-supervised"),
    Type.Literal("safe-mode"),
]);

export const CurrentLocalServiceSchema = Type.Object({
    runId: Type.String({minLength: 1}),
    pid: Type.Integer({minimum: 1}),
    supervisorPid: Type.Union([Type.Integer({minimum: 1}), Type.Null()]),
    version: Type.String({minLength: 1}),
    kind: InstanceKindSchema,
    runForm: InstanceRunFormSchema,
    startedAt: Type.Number(),
    url: Type.Union([Type.String(), Type.Null()]),
    httpPort: Type.Union([Type.Integer({minimum: 1}), Type.Null()]),
    rpcPort: Type.Union([Type.Integer({minimum: 1}), Type.Null()]),
    portShifted: Type.Boolean(),
    /** 当前状态根是否就是平台缺省状态根（不传 `--state-root` 时 `nbook` 默认连接的那个）。 */
    defaultStateRoot: Type.Boolean(),
    /** 状态根的简短可读标识（相对用户主目录缩写或末尾两段目录），不向通用总览暴露完整文件系统路径。 */
    stateRootLabel: Type.String({minLength: 1}),
    restartAvailable: Type.Boolean(),
    restartUnavailableReason: Type.Union([RestartUnavailableReasonSchema, Type.Null()]),
}, {additionalProperties: false});
export type CurrentLocalService = Static<typeof CurrentLocalServiceSchema>;

export const OtherLocalInstanceSchema = Type.Object({
    runId: Type.String({minLength: 1}),
    pid: Type.Integer({minimum: 1}),
    supervisorPid: Type.Union([Type.Integer({minimum: 1}), Type.Null()]),
    version: Type.String({minLength: 1}),
    kind: InstanceKindSchema,
    runForm: InstanceRunFormSchema,
    startedAt: Type.Union([Type.Number(), Type.Null()]),
    status: Type.Union([Type.Literal("starting"), Type.Literal("ready"), Type.Literal("stopping")]),
    url: Type.Union([Type.String(), Type.Null()]),
    httpPort: Type.Union([Type.Integer({minimum: 1}), Type.Null()]),
    rpcPort: Type.Union([Type.Integer({minimum: 1}), Type.Null()]),
    stateRootLabel: Type.String({minLength: 1}),
}, {additionalProperties: false});
export type OtherLocalInstance = Static<typeof OtherLocalInstanceSchema>;

export const LocalServiceOverviewSchema = Type.Object({
    current: CurrentLocalServiceSchema,
    others: Type.Array(OtherLocalInstanceSchema),
}, {additionalProperties: false});
export type LocalServiceOverview = Static<typeof LocalServiceOverviewSchema>;

export const RestartCurrentResultSchema = Type.Union([
    Type.Object({ok: Type.Literal(true)}, {additionalProperties: false}),
    Type.Object({
        ok: Type.Literal(false),
        code: Type.Literal("restart-unavailable"),
        reason: Type.Union([RestartUnavailableReasonSchema, Type.Null()]),
    }, {additionalProperties: false}),
    Type.Object({
        ok: Type.Literal(false),
        code: Type.Literal("work-running"),
        work: RunningWorkReportSchema,
    }, {additionalProperties: false}),
]);
export type RestartCurrentResult = Static<typeof RestartCurrentResultSchema>;

export const StopCurrentResultSchema = Type.Union([
    Type.Object({ok: Type.Literal(true)}, {additionalProperties: false}),
    Type.Object({ok: Type.Literal(false), code: Type.Literal("unavailable")}, {additionalProperties: false}),
    Type.Object({
        ok: Type.Literal(false),
        code: Type.Literal("work-running"),
        work: RunningWorkReportSchema,
    }, {additionalProperties: false}),
]);
export type StopCurrentResult = Static<typeof StopCurrentResultSchema>;

export const StopOtherInstanceResultSchema = Type.Union([
    Type.Object({ok: Type.Literal(true)}, {additionalProperties: false}),
    Type.Object({
        ok: Type.Literal(false),
        code: Type.Union([
            Type.Literal("not-found"),
            Type.Literal("cannot-stop-self"),
            Type.Literal("stop-unsupported"),
            Type.Literal("stop-timeout"),
            Type.Literal("failed"),
        ]),
        detail: Type.Optional(Type.String()),
    }, {additionalProperties: false}),
    Type.Object({
        ok: Type.Literal(false),
        code: Type.Literal("work-running"),
        work: RunningWorkReportSchema,
    }, {additionalProperties: false}),
]);
export type StopOtherInstanceResult = Static<typeof StopOtherInstanceResultSchema>;

export const LocalServiceCommandTargetSchema = Type.Object({
    defaultStateRoot: Type.Boolean(),
    /** 仅当 `defaultStateRoot === false` 时返回当前实例的状态根路径，供 MCP 命令显式附带 `--state-root`。 */
    stateRoot: Type.Union([Type.String({minLength: 1}), Type.Null()]),
}, {additionalProperties: false});
export type LocalServiceCommandTarget = Static<typeof LocalServiceCommandTargetSchema>;

const Empty = Type.Object({}, {additionalProperties: false});

export const localServiceContract = defineRemoteService({
    id: "nbook.mcp-server/local-service",
    version: 1,
    provider: "server",
    callers: ["browser"],
    methods: {
        overview: {
            input: Empty,
            output: LocalServiceOverviewSchema,
            effect: "read",
            errors: {"service-unavailable": Empty},
        },
        commandTarget: {
            input: Empty,
            output: LocalServiceCommandTargetSchema,
            effect: "read",
            errors: {"service-unavailable": Empty},
        },
        restartCurrent: {
            input: Type.Object({force: Type.Boolean()}, {additionalProperties: false}),
            output: RestartCurrentResultSchema,
            effect: "write",
            errors: {},
        },
        stopCurrent: {
            input: Type.Object({force: Type.Boolean()}, {additionalProperties: false}),
            output: StopCurrentResultSchema,
            effect: "write",
            errors: {},
        },
        stopInstance: {
            input: Type.Object({runId: Type.String({minLength: 1}), force: Type.Boolean()}, {additionalProperties: false}),
            output: StopOtherInstanceResultSchema,
            effect: "write",
            errors: {},
        },
    },
});

export interface LocalServiceBrowserSnapshot {
    readonly overview: LocalServiceOverview | null;
    readonly loadError: string | null;
    readonly inDesktop: boolean;
    readonly ownership: ServerOwnershipInfo | null;
}

/**
 * 窗口内单一的本地服务快照与动作源（由 `nbook.mcp-server` 浏览器入口提供，`nbook.workbench` 状态栏与设置页共用）：
 * 停止或接管实例后两处立即看到同一份最新快照，不各自维护第二份缓存。
 */
export interface LocalServiceBrowserState {
    snapshot(): LocalServiceBrowserSnapshot;
    subscribe(listener: () => void): () => void;
    refresh(): Promise<void>;
    loadCommandTarget(): Promise<LocalServiceCommandTarget | null>;
    adoptServer(options: {readonly force: boolean; readonly expectedRunId?: string}): Promise<AdoptServerResult>;
    restartCurrent(options: {readonly force: boolean}): Promise<RestartCurrentResult>;
    stopCurrent(options: {readonly force: boolean}): Promise<StopCurrentResult>;
    stopInstance(options: {readonly runId: string; readonly force: boolean}): Promise<StopOtherInstanceResult>;
}

export const localServiceStateKey: ServiceKey<LocalServiceBrowserState> = defineServiceKey<LocalServiceBrowserState>("nbook.mcp-server/browser-state");
