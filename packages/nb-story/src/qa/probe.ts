/**
 * 用问答配置向模型发一个最小请求（`nbstory config test`，docs/specs/story/qa.md 的“配置”）：证明服务地址、模型名、
 * 密钥环境变量和推理档能被服务接受。不证明服务端真的按推理档思考。
 *
 * 结果不带模型回的正文：要证明的只是连通，而正文是上游给的任意文字（可能回显请求里的密钥），不该进命令输出。
 */

import {createHarness, createToolRegistry, type HarnessOptions, type RunError, type TurnResult} from "@notnotype/nb-harness";
import {complete, systemClock, type ModelErrorKind, type ModelPort, type Usage} from "@notnotype/nb-harness/kernel";
import {createMemorySessionLog} from "@notnotype/nb-session";

import type {KeyEnv} from "../platform/startup-env";
import type {QaConfig} from "./config";
import {keyVariables, onlyKeysIn, qaModelPort, resolveQaModel, thinkingOption} from "./harness-model";
import probeProfile from "./probe.profile";
import {PROBE_PROFILE_ID, probeProfile as kernelProbeProfile} from "./probe-kernel.profile";

export type ProbeResult =
    | {ok: true; ms: number; usage: TurnResult["usage"]}
    | {ok: false; reason: "failed"; error: RunError; ms: number}
    | {ok: false; reason: "aborted"; ms: number}
    | {ok: false; reason: "not_finished"; stopReason: TurnResult["stopReason"]; ms: number};

/** `keyEnv` 给了就只认这份环境里的密钥（与问答同口径，docs/adr/0032）。 */
export async function probeModel(config: QaConfig, options: {signal?: AbortSignal; streamFn?: HarnessOptions["streamFn"]; keyEnv?: KeyEnv} = {}): Promise<ProbeResult> {
    const started = Date.now();
    const chosen = resolveQaModel(config);
    const model = options.keyEnv === undefined ? chosen : {...chosen, resolved: onlyKeysIn(chosen.resolved, keyVariables(config, chosen.ref), options.keyEnv)};
    const harness = await createHarness({
        profile: probeProfile,
        initial: {},
        registry: createToolRegistry(),
        model: model.resolved,
        sessionLog: createMemorySessionLog({sessionId: "config-test"}),
        ...thinkingOption(model),
        ...(options.streamFn === undefined ? {} : {streamFn: options.streamFn}),
    });
    try {
        const result = await harness.turn("请回复。", options.signal === undefined ? undefined : {signal: options.signal});
        const ms = Date.now() - started;
        if (result.stopReason === "error") return {ok: false, reason: "failed", error: result.error!, ms};
        if (result.stopReason === "aborted") return {ok: false, reason: "aborted", ms};
        if (result.stopReason !== "stop") return {ok: false, reason: "not_finished", stopReason: result.stopReason, ms};
        return {ok: true, ms, usage: result.usage};
    } finally {
        await harness.close();
    }
}

/** `probeModelKernel` 的结果：与 `ProbeResult` 同一组字段，只是用量与错误是内核的形状。 */
export type KernelProbeResult =
    | {ok: true; ms: number; usage: Usage}
    | {ok: false; reason: "failed"; error: {kind: ModelErrorKind; message: string}; ms: number}
    | {ok: false; reason: "aborted"; ms: number}
    | {ok: false; reason: "not_finished"; stopReason: "length" | "stop"; ms: number};

/**
 * `probeModel` 的新内核版本：经 `complete()` 向模型发一个最小请求。结果映射：`completed` 且 `stop` 为通过；`completed` 但
 * `length`（撞上输出上限）为没有正常结束；`aborted` 为中断；`error` 与模型端口解析不出模型（没有 `ok`）都是失败，后者按
 * 本机错误（`local`）。`models` 只给测试用：换掉按配置选出的模型端口。
 */
export async function probeModelKernel(config: QaConfig, options: {signal?: AbortSignal; keyEnv?: KeyEnv; models?: ModelPort} = {}): Promise<KernelProbeResult> {
    const started = Date.now();
    const chosen = resolveQaModel(config);
    const model = options.keyEnv === undefined ? chosen : {...chosen, resolved: onlyKeysIn(chosen.resolved, keyVariables(config, chosen.ref), options.keyEnv)};
    const outcome = await complete(
        {
            models: options.models ?? qaModelPort(model),
            profiles: {resolve: key => (key === PROBE_PROFILE_ID ? kernelProbeProfile : undefined)},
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
