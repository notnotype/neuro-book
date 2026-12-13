/**
 * 模型调用经模型拦截链（docs/specs/harness/runtime.md 输出 21、22）：链的最里层写 `modelStarted` 再交给模型端口，
 * 所以一层调两次 `next` 就有两条 `modelStarted`；一层不调 `next` 直接给回复时没有 `modelStarted`。
 *
 * 写日志都经 `write`（排进单写者队列）。链本身不和中止赛跑；调用方拿 `signal` 赛跑决定还等不等。
 */

import {limitImages} from "../dispatch/attachments.js";
import {createHash} from "node:crypto";
import type {Message, ModelCaller, ModelCallMeta, ModelDraft, ModelInfo, ModelRequest, ModelResolution, ModelResponse, RequestPurpose, Resources, RetryPolicy, RetryWait} from "../api/index.js";
import type {EventDraft, SessionCore} from "../dispatch/core.js";
import {HANDLER_TIMEOUT_MS} from "../dispatch/reactions.js";
import {interceptCtx, type ViewEnvironment} from "../extension/ctx.js";
import {requestEffort, type RequestEffort} from "../api/reasoning.js";
import {isSealed, seal} from "../state/freeze.js";
import type {HistoryState} from "../state/history.js";
import {chainLayers, failureDrafts, runChain, type ChainFailure} from "./chain.js";
import {NO_RETRY, nextTimeouts, retryDelay, retryProgress} from "./retry.js";
import {ctrl} from "./writes.js";

export interface ModelCallHost {
    readonly core: SessionCore;
    readonly resources: Resources;
    environment(model: ModelInfo): ViewEnvironment;
    write(drafts: EventDraft[]): Promise<unknown>;
    /** 开始流式接收（推状态帧用）。 */
    streaming?(request: number): void;
    readonly retry?: () => RetryPolicy;
    /** 在等重发（推状态帧用）；null 表示等完了。 */
    retrying?(wait: RetryWait | null): void;
}

export interface ModelCallOutcome {
    readonly response: ModelResponse;
    /** 写进 `assistant`、`modelEnded` 或 `modelFailed` 的请求序号：最后一次真正发出的；被拦下时新分配一个。 */
    readonly request: number;
    readonly failures: readonly ChainFailure[];
}

/**
 * 交给拦截层的请求是冻结的：改要返回新对象（提案第 9 节），原地修改抛错、按这一层出错处理，所以 `modifiedBy` 不会漏记。
 * `tools` 只冻结数组本身：里面是宿主的声明对象（含共享的 schema），内核不替宿主冻结。
 */
export function freezeRequest(request: ModelRequest): ModelRequest {
    for (const [key, value] of Object.entries(request)) {
        if (key === "tools") Object.freeze(value);
        else seal(value);
    }
    return Object.freeze(request);
}

/**
 * 请求的哈希由除消息之外的字段与逐条消息的摘要合成（提案第 19 节的增量哈希）：已提交的消息来自提交缓存，跨请求是同一个对象，
 * 摘要按对象记下，每次请求只序列化、哈希新出现的消息。只记整个封住了的消息（`seal`）：只冻结了顶层的对象下面仍能改，
 * 按身份记的摘要会过时。交到最里层的请求都经过 `freezeRequest`，所以实际上每条都记。
 */
const messageDigests = new WeakMap<Message, Buffer>();
function messageDigest(message: Message): Buffer {
    const known = messageDigests.get(message);
    if (known !== undefined) return known;
    const digest = createHash("sha256").update(JSON.stringify(message)).digest();
    if (isSealed(message)) messageDigests.set(message, digest);
    return digest;
}
function requestHash(request: ModelRequest): string {
    const {messages, ...rest} = request;
    const hash = createHash("sha256").update(JSON.stringify(rest));
    for (const message of messages) hash.update(messageDigest(message));
    return hash.digest("hex");
}

/** 模型拦截交回的值是不是一条回复（真实调用与预览共用同一条校验）。 */
export const isResponse = (value: unknown): value is ModelResponse => {
    const response = value as Partial<ModelResponse> | null;
    return typeof response === "object" && response !== null && Array.isArray(response.content) && Array.isArray(response.toolCalls) && typeof response.stopReason === "string" && typeof response.usage === "object" && typeof response.model === "string";
};

/** 非对话的请求（以及一层调两次 `next` 时前一次）的结算：对话请求的回复由运行循环写成 `assistant`。 */
function settlement(request: number, purpose: RequestPurpose, response: ModelResponse, retry?: {attempt: number; max: number; delayMs: number}): EventDraft {
    if (response.stopReason === "error" || response.stopReason === "aborted") return ctrl("modelFailed", {request, kind: response.stopReason === "aborted" ? "aborted" : (response.error?.kind ?? "provider"), ...(response.error?.code === undefined ? {} : {code: response.error.code}), usage: response.usage, ...(retry === undefined ? {} : {retry})});
    return ctrl("modelEnded", {request, purpose, stopReason: response.stopReason, usage: response.usage, model: response.model, ...(response.origin === undefined ? {} : {origin: response.origin})});
}

/** 说明里的轮（docs/specs/harness/runtime.md 输出 89）：序号是当前路径上结束了的轮数加一。 */
function turnOf(history: HistoryState): Pick<ModelCallMeta, "turn"> {
    const current = history.current;
    if (current === null) return {};
    const input = current.input?.data.text;
    return {turn: {id: current.id, index: history.turns + 1, ...(input === undefined ? {} : {input})}};
}

export async function callModel(host: ModelCallHost, resolution: Extract<ModelResolution, {ok: true}>, request: ModelRequest, signal: AbortSignal): Promise<ModelCallOutcome> {
    const {core} = host;
    /**
     * 每个请求对象一路被哪些层改过：一层调两次 `next`（可能并发）时，两支交下去的是不同的对象，各算各的。
     * 没改（原样交下去）的对象沿用收到的那一份。
     */
    const modifications = new WeakMap<ModelRequest, readonly {readonly extension: string; readonly fields: readonly string[]}[]>();
    let lastRequest: number | null = null;
    const environment = host.environment(resolution.info);
    const state = core.stateAt();
    /** 一层多次调 `next`（可能并发）时每次的结果：除了调用方结算的最后一次，其余的用量没有别的地方记（docs/specs/harness/runtime.md 输出 71）。 */
    const sent: {readonly number: number; readonly purpose: RequestPurpose; readonly response: ModelResponse}[] = [];
    const outcome = await runChain<ModelRequest, ModelResponse>({
        core,
        method: "model",
        layers: chainLayers(core, "model"),
        input: freezeRequest(request),
        signal,
        timeoutMs: (item) => item.definition.timeoutMs ?? HANDLER_TIMEOUT_MS,
        ctxFor: (item, invocation, layerSignal) => interceptCtx({assembly: core.assembly, item, state, environment, resources: host.resources, signal: layerSignal, invocation, phase: "run"}),
        onNext: (item, received, passed) => {
            // 端口在进链之前就按设置解析好了，拦截改 model 换不了作答的模型，日志却会记成改后的名字：不允许，这一层出错跳过。
            if (passed.model !== received.model) throw new TypeError(`model interceptor of ${item.definition.id} changed the model from ${received.model} to ${passed.model}; interceptors cannot route requests (change core.model with changeSettings, or choose the model by purpose in the ModelPort)`);
            freezeRequest(passed);
            if (received === passed) return;
            const fields = Object.keys({...received, ...passed}).filter((key) => (received as unknown as Record<string, unknown>)[key] !== (passed as unknown as Record<string, unknown>)[key]);
            const before = modifications.get(received) ?? [];
            modifications.set(passed, fields.length > 0 ? [...before, {extension: item.definition.id, fields}] : before);
        },
        terminal: async (received) => {
            // 放在链的最里面：拦截层加的图也算进上限，`modelCaller` 的请求也走这里。哈希按引用算，图的字节不进哈希。
            const final = limitImages(received);
            const number = core.reserveRequest();
            const hash = requestHash(final);
            const modifiedBy = (modifications.get(received) ?? []).map((item) => ({extension: item.extension, fields: [...item.fields]}));
            await host.write([ctrl("modelStarted", {request: number, purpose: final.purpose, model: final.model, hash, now: core.clock.now(), invocation: core.newId(), modifiedBy})]);
            lastRequest = number;
            // 只有对话请求让运行进入 streaming：压缩与审批模型的请求流式时，运行状态仍是 compacting、tools。
            if (final.purpose === "turn") host.streaming?.(number);
            let deltaNumber = 0;
            const meta: ModelCallMeta = {session: core.header.id, request: number, hash, ...turnOf(state.history), ...(modifiedBy.length === 0 ? {} : {modifiedBy})};
            const response = await resolution.call(await core.attachments.resolve(final, signal), signal, (delta) => {
                deltaNumber += 1;
                core.emit({type: "delta", request: number, purpose: final.purpose, n: deltaNumber, part: delta.part, text: delta.text, ...(delta.callId === undefined ? {} : {callId: delta.callId}), ...(delta.tool === undefined ? {} : {tool: delta.tool})});
            }, meta);
            sent.push({number, purpose: final.purpose, response});
            return response;
        },
        // 之前出错跳过这一层；之后出错用里层的回复（模型已经回复、花了钱，不丢）。
        onFailure: () => ({kind: "skip"}),
        normalize: (item, returned) => {
            if (!isResponse(returned)) throw new TypeError(`model interceptor of ${item.definition.id} did not return a model response`);
            return returned;
        },
    });
    const earlier = sent.filter((item) => item.number !== lastRequest).map((item) => settlement(item.number, item.purpose, item.response));
    if (earlier.length > 0) await host.write(earlier);
    return {response: outcome.value, request: lastRequest ?? core.reserveRequest(), failures: outcome.failures};
}

/**
 * 非对话请求的档位：草稿自己带了档、或已经显式关了思考（审批草稿）的不动；否则按这次解析补。就地压缩（`sessionModel`）
 * 沿用本轮对话的会话档，摘要压缩等按它自己模型解析到的角色默认档，不吃会话档（档位对另一个模型没有意义）。
 */
function draftReasoning(draft: ModelDraft, reasoning: RequestEffort): {readonly effort?: string; readonly params?: ModelRequest["params"]} {
    if (draft.effort !== undefined || draft.params.disableReasoning === true) return {};
    return {
        ...(reasoning.effort === undefined ? {} : {effort: reasoning.effort}),
        ...(reasoning.disableReasoning === true ? {params: {...draft.params, disableReasoning: true}} : {}),
    };
}

/**
 * 给审批钩子、压缩方法的 `ctx.model`：非对话的请求同样经模型拦截链；成功写 `modelEnded`，失败写 `modelFailed`。
 * 失败不抛错，以 `stopReason: "error"` 的回复交回。
 */
/**
 * 解析失败时不写任何模型事件（没有发出请求），码放在交回的回复的 `error.code` 里，由压缩方法、审批钩子处理
 * （docs/specs/harness/runtime.md）。
 */
/** 当前请求边界上对话已经解析好的模型与档位；就地压缩（`sessionModel`）沿用它，不再解析第二次。 */
export interface PinnedSessionModel {
    readonly resolution: Extract<ModelResolution, {ok: true}>;
    readonly effort: RequestEffort;
}

/**
 * `pinned` 给了就用它：压缩拦截、等待之间设置可能被改（另一个窗口给角色加了默认档、换了绑定），第二次解析会让就地压缩的
 * 请求与同一边界上的对话请求用不同的模型或档位（前缀也不再相同）。没给时（审批钩子等没有边界的调用方）按调用时的设置解析。
 */
export function modelCaller(host: ModelCallHost & {resolve(purpose: RequestPurpose, role: string | undefined): ModelResolution}, runSignal: AbortSignal, pinned?: PinnedSessionModel): ModelCaller {
    return async (draft, options) => {
        const signal = options.signal === undefined ? runSignal : AbortSignal.any([runSignal, options.signal]);
        const usePinned = options.sessionModel === true && pinned !== undefined;
        const resolution = usePinned ? pinned.resolution : options.sessionModel === true ? host.resolve("turn", undefined) : host.resolve(options.purpose, options.role);
        if (!resolution.ok) return {content: [], toolCalls: [], stopReason: "error", usage: {input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: null, complete: true}, model: draft.model ?? "unknown", error: {kind: "local", code: resolution.code, message: `no model for ${options.purpose} requests (${resolution.code})`}};
        const request: ModelRequest = {...draft, ...draftReasoning(draft, usePinned ? pinned.effort : requestEffort(options.sessionModel === true ? host.core.session.kernel.core.effort : null, resolution)), purpose: options.purpose, model: draft.model ?? resolution.info.id};
        // 每次重新进链：费用这类检查要看发请求这一刻的累计（docs/specs/harness/runtime.md 输出 67）。
        // 连续首事件超时的次数按每次调用各记（输出 62）：压缩方法连发两个请求时，第一个请求的超时不算进第二个。
        let timeouts = 0;
        for (let retries = 0; ; retries += 1) {
            const {response, request: number, failures} = await callModel(host, resolution, request, signal);
            const policy = host.retry?.() ?? NO_RETRY;
            const delayMs = signal.aborted ? null : retryDelay(response, retries, policy, timeouts);
            const intercepted = failureDrafts(host.core, "intercept.model", failures);
            if (delayMs === null) {
                await host.write([...intercepted, settlement(number, options.purpose, response)]);
                return response;
            }
            timeouts = nextTimeouts(response, timeouts);
            const progress = retryProgress(response, retries + 1, timeouts, policy);
            await host.write([...intercepted, settlement(number, options.purpose, response, {...progress, delayMs})]);
            host.retrying?.({...progress, resumeAt: host.core.clock.now() + delayMs});
            const waited = await host.core.clock.wait(delayMs, signal).then(() => true, () => false);
            host.retrying?.(null);
            // 等待时被中止：这次失败已经写过了，不再写第二条。
            if (!waited) return {...response, stopReason: "aborted"};
        }
    };
}
