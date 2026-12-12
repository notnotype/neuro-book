/**
 * 模型请求的重发策略（docs/specs/harness/runtime.md 输出 62–69）。这里只判断，写日志与等待在调用方：对话请求回到运行循环的边界，
 * 所以退避期间到达的插话、设置都在下一次请求生效，拦截链（费用检查）也每次都跑。
 */

import type {ModelResponse, RetryPolicy} from "../api/index.js";

const RETRY_BASE_MS = 500;
const RETRY_BACKOFF_CAP_MS = 8_000;
const RETRY_AFTER_CAP_MS = 300_000;
export const EMPTY_REPLY_RETRIES = 3;
/** 模型端口交回的首事件超时的码（docs/specs/harness/models.md 输出 18）。 */
const FIRST_EVENT_TIMEOUT = "first-event-timeout";
/**
 * 首事件超时在同一个请求的失败序列里连续至多重发几次（输出 62）。一个模型一直不开口时，每次都要等满超时（缺省 300 秒），
 * 按 `maxRetries` 全重发会让用户等一小时才看到出错；本机大模型预填充慢、重发一次已能区分“偶发”与“它就是这么慢”。
 */
export const FIRST_EVENT_TIMEOUT_RETRIES = 1;

export const NO_RETRY: RetryPolicy = {maxRetries: 0};

/** 第 `retries` 次（从 0 算）重发前的退避。不加随机抖动：单人本地应用，抖动防的是大量客户端同时重试。 */
export const backoffDelay = (retries: number): number => Math.min(RETRY_BASE_MS * 2 ** retries, RETRY_BACKOFF_CAP_MS);

/**
 * 这次失败要不要重发；要就交回等多久（毫秒）。可不可重发由模型端口判断（`error.retryable`），这里只多看一个码：
 * `timeouts` 是这次之前已连续几次首事件超时，这次也是首事件超时且已到上限时不重发（输出 62）。
 */
export function retryDelay(response: ModelResponse, retries: number, policy: RetryPolicy, timeouts: number): number | null {
    if (response.stopReason !== "error" || response.error?.retryable !== true || retries >= policy.maxRetries) return null;
    if (isFirstEventTimeout(response) && timeouts >= FIRST_EVENT_TIMEOUT_RETRIES) return null;
    const asked = response.error.retryAfterMs ?? 0;
    if (asked > RETRY_AFTER_CAP_MS) return null;
    return Math.max(backoffDelay(retries), asked);
}

const isFirstEventTimeout = (response: ModelResponse): boolean => response.error?.code === FIRST_EVENT_TIMEOUT;

/**
 * 这次失败之后连续首事件超时的次数：本次是首事件超时就加一，别的失败清零。调用方每次失败都要用它更新自己的计数，
 * 写下回复、空回复重发、溢出压缩后重发这三处则直接清零。
 */
export const nextTimeouts = (response: ModelResponse, timeouts: number): number => (isFirstEventTimeout(response) ? timeouts + 1 : 0);

/**
 * 写进 `modelFailed.retry` 的进度（输出 65）：首事件超时写“连续超时次数与它的上限”，界面于是看到“第 1/1 次”，
 * 不会等一次不存在的第 2 次（走到写进度时 `retryDelay` 已保证 `maxRetries` 至少为 1，所以上限恒为 1）；其余失败写总重发次数与 `maxRetries`。`timeouts` 是含这次的连续次数，`retries` 是含这次的总重发次数。
 */
export const retryProgress = (response: ModelResponse, retries: number, timeouts: number, policy: RetryPolicy): {attempt: number; max: number} =>
    isFirstEventTimeout(response) ? {attempt: timeouts, max: FIRST_EVENT_TIMEOUT_RETRIES} : {attempt: retries, max: policy.maxRetries};

/**
 * 对话回复算不算空：没有工具调用、没有非空白文字。只有思考块也算。停止原因 `length` 只在内容完全为空时算：
 * 真被截断的内容不为空，而网关只送 `[DONE]` 不送结束原因时适配器也记 `length`。
 */
export function isEmptyReply(response: ModelResponse): boolean {
    if (response.toolCalls.length > 0) return false;
    if (response.stopReason === "length") return response.content.length === 0;
    if (response.stopReason !== "stop" && response.stopReason !== "tool") return false;
    return !response.content.some((block) => block.kind === "text" && /\S/u.test(block.text));
}
