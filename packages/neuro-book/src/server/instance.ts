/**
 * NeuroBook 的状态根认领档案（docs/specs/runtime/server-host.md 的“实例认领”）：认领协议在 `@notnotype/nb-host/server`，
 * 这里给 NeuroBook 的套接字名前缀、版本与应答里的第三方插件集合及实例运行身份，并把档案绑进认领与查询。产品入口、`nbook start`、
 * `nbook stop`、`nbook plugin`、桌面壳与测试的子进程入口都经这里认领或查询，应答的形状只有这一份。
 */

import {Type} from "typebox";
import type {Static} from "typebox";

import {claimStateRoot, defineClaimProfile, queryInstance, sendRequest} from "@notnotype/nb-host/server";
import type {ClaimOptions, ClaimProfile, ClaimResult as HostClaimResult, InstanceInfo as HostInstanceInfo, InstanceQuery as HostInstanceQuery, RequestResult, StateRootClaim as HostStateRootClaim} from "@notnotype/nb-host/server";

import {NotLoadedSchema} from "nbook/plugin-platform/shared/types";
import type {RestartUnavailableReason} from "nbook/shared/host";
import {PRODUCT_VERSION} from "nbook/shared/product";
import {InstanceRunFormSchema} from "nbook/shared/run-form";
import type {RunningWorkReport} from "nbook/shared/running-work";

const InstancePluginSchema = Type.Object({
    id: Type.String(),
    version: Type.String(),
    state: Type.Union([Type.Literal("enabled"), Type.Literal("disabled"), Type.Literal("uninstalling")]),
    /** 本次启动没有登记的原因；登记了为 null。 */
    notLoaded: Type.Union([NotLoadedSchema, Type.Null()]),
});
/** 运行中实例的一个第三方插件（本次启动的集合，`nbook plugin list` 拿它算待生效的变化）。 */
export type InstancePlugin = Static<typeof InstancePluginSchema>;

/**
 * 应答里 NeuroBook 自己的字段：本次启动的第三方插件，以及本次运行的身份与启动来源；还没就绪为 null。
 * 新增的四个运行身份字段标 Optional，以便旧版本（<= 0.21.4）实例的 hello 应答仍按 running 识别而不是误判为没有应答。
 */
const NBOOK_FIELDS = {
    plugins: Type.Object({safeMode: Type.Boolean(), items: Type.Array(InstancePluginSchema)}),
    runId: Type.Optional(Type.String()),
    runForm: Type.Optional(InstanceRunFormSchema),
    startedAt: Type.Optional(Type.Number()),
    supervisorPid: Type.Optional(Type.Union([Type.Integer(), Type.Null()])),
};
type NeuroBookFields = typeof NBOOK_FIELDS;

export type InstanceInfo = HostInstanceInfo<NeuroBookFields>;
export type StateRootClaim = HostStateRootClaim<NeuroBookFields>;
export type ClaimResult = HostClaimResult<NeuroBookFields>;
export type InstanceQuery = HostInstanceQuery<NeuroBookFields>;

function neuroBookClaim(version: string): ClaimProfile<NeuroBookFields> {
    return defineClaimProfile({socketPrefix: "nbook", version, fields: NBOOK_FIELDS});
}

const NBOOK_CLAIM = neuroBookClaim(PRODUCT_VERSION);

/**
 * 认领套接字上 `restart` 请求的应答（docs/specs/runtime/server-host.md 的“重启请求”第 5 条）。`not-ready` 是认领之后、
 * 服务端装配好之前收到请求：还没有谁能回答能不能重启。
 */
export type RestartRequestReply =
    | {readonly ok: true}
    | {readonly ok: false; readonly code: "restart-unavailable"; readonly reason: RestartUnavailableReason | "not-ready"};

/** 处理器同步核对能否重启、通过时同步发起重启（不等它完成），交回应答。 */
export type RestartRequestHandler = () => RestartRequestReply;

/** 认领套接字上 `stop` 请求的参数。 */
export interface StopRequestOptions {
    /** 为 true 时跳过在跑的工作检查，立即有序停止。 */
    readonly force?: boolean;
    /** 调用方期望停止的运行标识；不符时以 `instance-changed` 拒绝，防止并发竞态停错刚换上的实例。 */
    readonly runId?: string;
}

/**
 * 认领套接字上 `stop` 请求的应答（docs/specs/runtime/server-host.md 的“停止请求”）。
 * `not-ready` 表示认领刚完成、服务端尚未完成装配绑定。
 */
export type StopRequestReply =
    | {readonly ok: true; readonly pid: number; readonly runId: string}
    | {readonly ok: false; readonly code: "not-ready"}
    | {readonly ok: false; readonly code: "instance-changed"; readonly currentRunId: string}
    | {readonly ok: false; readonly code: "work-running"; readonly work: RunningWorkReport};

export type StopRequestHandler = (options: StopRequestOptions) => StopRequestReply | Promise<StopRequestReply>;

interface BoundHandlers {
    setRestart(handler: RestartRequestHandler): void;
    setStop(handler: StopRequestHandler): void;
}

/**
 * 认领时就要登记请求处理器，而能回答“能不能重启/停止”的服务端装配在认领之后：所以认领交出的句柄在这里记下“接上处理器”的
 * 开关，`bindRestartRequest` 与 `bindStopRequest` 由装配服务端的地方（`start.ts`）调用。没有经 `claimNeuroBook` 认领的句柄
 * （测试替身）不在表里，绑定时什么也不做。
 */
const claimBinders = new WeakMap<object, BoundHandlers>();

const RESTART_NOT_READY: RestartRequestReply = {ok: false, code: "restart-unavailable", reason: "not-ready"};
const STOP_NOT_READY: StopRequestReply = {ok: false, code: "not-ready"};
/** `stop` 请求在不带 `force` 时需汇总活跃项目子进程的在跑工作（项目 IPC 上限 5 秒），客户端等待时限设为 10 秒。 */
export const STOP_REQUEST_TIMEOUT_MS = 10_000;

function parseStopOptions(raw: unknown): StopRequestOptions {
    if (typeof raw !== "object" || raw === null) return {};
    const record = raw as Record<string, unknown>;
    const force = record.force === true;
    const runId = typeof record.runId === "string" && record.runId.length > 0 ? record.runId : undefined;
    return {force, ...(runId === undefined ? {} : {runId})};
}

/** 认领状态根。`version` 缺省是本产品的版本，只有测试给别的值（模拟版本不同的已有实例）。 */
export async function claimNeuroBook(options: Omit<ClaimOptions<NeuroBookFields>, "profile" | "requests" | "unknownReply"> & {readonly version?: string}): Promise<ClaimResult> {
    const profile = options.version === undefined ? NBOOK_CLAIM : neuroBookClaim(options.version);
    let restartHandler: RestartRequestHandler | null = null;
    let stopHandler: StopRequestHandler | null = null;
    const claimed = await claimStateRoot({
        stateRoot: options.stateRoot,
        kind: options.kind,
        report: options.report,
        profile,
        requests: {
            restart: () => restartHandler?.() ?? RESTART_NOT_READY,
            stop: (raw) => (stopHandler === null ? STOP_NOT_READY : stopHandler(parseStopOptions(raw))),
        },
    });
    if (claimed.ok) {
        claimBinders.set(claimed.claim, {
            setRestart: (next) => {
                restartHandler = next;
            },
            setStop: (next) => {
                stopHandler = next;
            },
        });
    }
    return claimed;
}

/** 把 `restart` 请求接到服务端的重启上（认领句柄必须来自 `claimNeuroBook`）。 */
export function bindRestartRequest(claim: StateRootClaim, handler: RestartRequestHandler): void {
    claimBinders.get(claim)?.setRestart(handler);
}

/** 把 `stop` 请求接到服务端的有序停止上（认领句柄必须来自 `claimNeuroBook`）。 */
export function bindStopRequest(claim: StateRootClaim, handler: StopRequestHandler): void {
    claimBinders.get(claim)?.setStop(handler);
}

/** 问状态根上的实例要不要重启（`nbook restart`）：交回应答的原样内容，由调用方校验；没有实例或没有应答照 `queryNeuroBook` 的分类。 */
export async function requestNeuroBookRestart(stateRoot: string): Promise<RequestResult> {
    return sendRequest(stateRoot, NBOOK_CLAIM, {type: "restart"});
}

/** 请求状态根上的实例有序停止（`nbook stop`、桌面壳接管或设置页停止多余实例）：交回应答的原样内容，由调用方校验。 */
export async function requestNeuroBookStop(stateRoot: string, options: StopRequestOptions = {}, timeoutMs: number = STOP_REQUEST_TIMEOUT_MS): Promise<RequestResult> {
    return sendRequest(
        stateRoot,
        NBOOK_CLAIM,
        {type: "stop", ...(options.force === true ? {force: true} : {}), ...(options.runId === undefined ? {} : {runId: options.runId})},
        timeoutMs,
    );
}

/** 问状态根上有没有实例；应答按 NeuroBook 的形状完整校验。 */
export function queryNeuroBook(stateRoot: string, timeoutMs?: number): Promise<InstanceQuery> {
    return queryInstance(stateRoot, NBOOK_CLAIM, timeoutMs);
}
