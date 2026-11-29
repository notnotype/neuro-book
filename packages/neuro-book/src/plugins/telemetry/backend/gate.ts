/**
 * 遥测的关卡（docs/specs/telemetry/client.md 输出 1、4、5、14、15、17 与“状态与转换”）：每条发送路径此刻放不放行、不放行的原因。
 * 纯函数：输入由服务端入口现取（设置、告知记录、环境变量与装配参数），发送器、预览与设置页都只读这里的结果；出口 `post()` 在发出
 * 之前再问一次（`egress.ts`），所以别处判错了也发不出去。
 */

import type {GateDecision, GateItem, GateReason} from "../shared/contracts";

/** 告知记录的状态：没有、这次运行写下的、更早的运行写下的（client.md 输出 4）。 */
export type NoticeState = "missing" | "this-run" | "earlier";

export interface GateInput {
    /** 装配参数：是不是发行构建。 */
    readonly release: boolean;
    /** 启动环境里 `NBOOK_TELEMETRY` 的值（没设为 undefined）。 */
    readonly envValue: string | undefined;
    /** 装配参数：写入口地址；空串是还没定。 */
    readonly origin: string;
    readonly notice: NoticeState;
    /** 三个设置此刻的有效值。 */
    readonly settings: {readonly basic: boolean; readonly heartbeat: boolean; readonly usage: boolean};
    /** 清单变更后停发的档（client.md 输出 14）。 */
    readonly paused: {readonly anonymous: boolean; readonly usage: boolean};
    /** 本机统计的只读服务拿得到。 */
    readonly statsAvailable: boolean;
}

/** `NBOOK_TELEMETRY` 只认关：`off`（不分大小写、去掉首尾空白）关掉遥测，别的值什么都不做（client.md“输入与前置条件”）。 */
export function envTurnsOff(value: string | undefined): boolean {
    return value?.trim().toLowerCase() === "off";
}

const OK: GateItem = {ok: true};
const closed = (reason: GateReason): GateItem => ({ok: false, reason});

/**
 * 判定的先后：先看这份构建与这次运行能不能发（构建、环境变量、地址、告知），再看基础统计，最后看每条路径自己的开关与档。先报
 * 前面的：设置页据此写“此构建不上报”，而不是用户能改的某个开关。
 */
export function decide(input: GateInput): GateDecision {
    const common = commonReason(input);
    if (common !== null) {
        const item = closed(common);
        return {daily: {anonymous: item, usage: item}, heartbeat: item, event: item};
    }
    const anonymous = input.paused.anonymous ? closed("manifest-paused") : OK;
    // 使用档跟着每日上报走：匿名档停发时整份不发，使用档也就不发。立即事件属于使用档（协议的 `POST /v1/event`），
    // 不读本机统计，所以不看统计可不可用。
    const usageTier = !input.settings.usage ? closed("setting-off") : input.paused.usage ? closed("manifest-paused") : OK;
    const usage = !anonymous.ok ? anonymous : !usageTier.ok ? usageTier : input.statsAvailable ? OK : closed("stats-unavailable");
    const heartbeat = !input.settings.heartbeat ? closed("setting-off") : anonymous;
    return {daily: {anonymous, usage}, heartbeat, event: usageTier};
}

function commonReason(input: GateInput): GateReason | null {
    if (!input.release) return "not-release";
    if (envTurnsOff(input.envValue)) return "env-off";
    if (input.origin === "") return "no-address";
    if (input.notice === "missing") return "no-notice";
    if (input.notice === "this-run") return "notice-this-run";
    if (!input.settings.basic) return "basic-off";
    return null;
}
