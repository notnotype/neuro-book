/**
 * NeuroBook 的状态根认领档案（docs/specs/runtime/server-host.md 的“实例认领”）：认领协议在 `@notnotype/nb-host/server`，
 * 这里给 NeuroBook 的套接字名前缀、版本与应答里的第三方插件集合，并把档案绑进认领与查询。产品入口、`nbook start`、
 * `nbook plugin` 与测试的子进程入口都经这里认领或查询，应答的形状只有这一份。
 */

import {Type} from "typebox";
import type {Static} from "typebox";

import {claimStateRoot, defineClaimProfile, queryInstance, sendRequest} from "@notnotype/nb-host/server";
import type {ClaimOptions, ClaimProfile, ClaimResult as HostClaimResult, InstanceInfo as HostInstanceInfo, InstanceQuery as HostInstanceQuery, RequestResult, StateRootClaim as HostStateRootClaim} from "@notnotype/nb-host/server";

import {NotLoadedSchema} from "nbook/plugin-platform/shared/types";
import type {RestartUnavailableReason} from "nbook/shared/host";
import {PRODUCT_VERSION} from "nbook/shared/product";

const InstancePluginSchema = Type.Object({
    id: Type.String(),
    version: Type.String(),
    state: Type.Union([Type.Literal("enabled"), Type.Literal("disabled"), Type.Literal("uninstalling")]),
    /** 本次启动没有登记的原因；登记了为 null。 */
    notLoaded: Type.Union([NotLoadedSchema, Type.Null()]),
});
/** 运行中实例的一个第三方插件（本次启动的集合，`nbook plugin list` 拿它算待生效的变化）。 */
export type InstancePlugin = Static<typeof InstancePluginSchema>;

/** 应答里 NeuroBook 自己的字段：本次启动的第三方插件，还没就绪为 null。 */
const NBOOK_FIELDS = {plugins: Type.Object({safeMode: Type.Boolean(), items: Type.Array(InstancePluginSchema)})};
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

/**
 * 认领时就要登记请求处理器，而能回答“能不能重启”的服务端装配在认领之后：所以认领交出的句柄在这里记下“接上处理器”的
 * 开关，`bindRestartRequest` 由装配服务端的地方（`start.ts`）调用。没有经 `claimNeuroBook` 认领的句柄（测试替身）不在表里，
 * 绑定时什么也不做。
 */
const restartBinders = new WeakMap<object, (handler: RestartRequestHandler) => void>();

const NOT_READY: RestartRequestReply = {ok: false, code: "restart-unavailable", reason: "not-ready"};

/** 认领状态根。`version` 缺省是本产品的版本，只有测试给别的值（模拟版本不同的已有实例）。 */
export async function claimNeuroBook(options: Omit<ClaimOptions<NeuroBookFields>, "profile" | "requests" | "unknownReply"> & {readonly version?: string}): Promise<ClaimResult> {
    const profile = options.version === undefined ? NBOOK_CLAIM : neuroBookClaim(options.version);
    let handler: RestartRequestHandler | null = null;
    const claimed = await claimStateRoot({stateRoot: options.stateRoot, kind: options.kind, report: options.report, profile, requests: {restart: () => handler?.() ?? NOT_READY}});
    if (claimed.ok) {
        restartBinders.set(claimed.claim, (next) => {
            handler = next;
        });
    }
    return claimed;
}

/** 把 `restart` 请求接到服务端的重启上（认领句柄必须来自 `claimNeuroBook`）。 */
export function bindRestartRequest(claim: StateRootClaim, handler: RestartRequestHandler): void {
    restartBinders.get(claim)?.(handler);
}

/** 问状态根上的实例要不要重启（`nbook restart`）：交回应答的原样内容，由调用方校验；没有实例或没有应答照 `queryNeuroBook` 的分类。 */
export async function requestNeuroBookRestart(stateRoot: string): Promise<RequestResult> {
    return sendRequest(stateRoot, NBOOK_CLAIM, {type: "restart"});
}

/** 问状态根上有没有实例；应答按 NeuroBook 的形状完整校验。 */
export function queryNeuroBook(stateRoot: string, timeoutMs?: number): Promise<InstanceQuery> {
    return queryInstance(stateRoot, NBOOK_CLAIM, timeoutMs);
}
