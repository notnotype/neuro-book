/**
 * 用问答配置向模型发一个最小请求（`nbstory config test`，docs/specs/story/qa.md 的“配置”）：证明服务地址、模型名、
 * 密钥环境变量和推理档能被服务接受。不证明服务端真的按推理档思考。
 *
 * 结果不带模型回的正文：要证明的只是连通，而正文是上游给的任意文字（可能回显请求里的密钥），不该进命令输出。
 */

import {complete, systemClock, type ModelErrorKind, type ModelPort, type Usage} from "@notnotype/nb-harness/kernel";

import type {KeyEnv} from "../platform/startup-env";
import type {QaConfig} from "./config";
import {keyVariables, onlyKeysIn, qaModelPort, resolveQaModel} from "./harness-model";
import {PROBE_PROFILE_ID, probeProfile} from "./probe.profile";

export type ProbeResult =
    | {ok: true; ms: number; usage: Usage}
    | {ok: false; reason: "failed"; error: {kind: ModelErrorKind; message: string}; ms: number}
    | {ok: false; reason: "aborted"; ms: number}
    | {ok: false; reason: "not_finished"; stopReason: "length" | "stop"; ms: number};

/**
 * 经 nb-harness 内核的 `complete()` 向模型发一个最小请求。结果映射：`completed` 且 `stop` 为通过；`completed` 但
 * `length`（撞上输出上限）为没有正常结束；`aborted` 为中断；`error` 与模型端口解析不出模型（没有 `ok`）都是失败，后者按
 * 本机错误（`local`）。`keyEnv` 给了就只认这份环境里的密钥（与问答同口径，docs/adr/0032）。`models` 只给测试用：换掉按
 * 配置选出的模型端口。
 */
export async function probeModel(config: QaConfig, options: {signal?: AbortSignal; keyEnv?: KeyEnv; models?: ModelPort} = {}): Promise<ProbeResult> {
    const started = Date.now();
    const chosen = resolveQaModel(config);
    const model = options.keyEnv === undefined ? chosen : {...chosen, resolved: onlyKeysIn(chosen.resolved, keyVariables(config, chosen.ref), options.keyEnv)};
    const outcome = await complete(
        {
            models: options.models ?? qaModelPort(model),
            profiles: {resolve: key => (key === PROBE_PROFILE_ID ? probeProfile : undefined)},
            resources: () => ({read: async () => undefined, resolve: uri => uri}),
            clock: systemClock,
        },
        {profile: PROBE_PROFILE_ID, input: {text: "请回复。"}, ...(options.signal === undefined ? {} : {signal: options.signal})},
    );
    const ms = Date.now() - started;
    if (!outcome.ok) return {ok: false, reason: "failed", error: {kind: "local", message: `模型不可用（${outcome.code}）`}, ms};
    const {result} = outcome;
    if (result.reason === "error") return {ok: false, reason: "failed", error: {kind: result.error?.kind ?? "provider", message: result.error?.message ?? "模型请求失败"}, ms};
    if (result.reason === "aborted" || result.reason === "interrupted") return {ok: false, reason: "aborted", ms};
    if (result.stopReason === "length") return {ok: false, reason: "not_finished", stopReason: "length", ms};
    return {ok: true, ms, usage: result.usage};
}
