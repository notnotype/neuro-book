/**
 * 服务商报错的归类：类别按状态码与 OMP 的错误标记（搬自 master `run-result.ts` 的 `classifyProviderError`）；错误文字只用来认额度
 * （`quotaVerdict`），因为各家没钱时给的状态码从 400 到 429 都有。两个入口用同一份额度判断：`classifyProviderError` 看适配器交回的消息，
 * `classifyHttpFailure` 看还没进适配器的 HTTP 回应。
 *
 * 额度用尽排在最前：网关常以 403 回余额不足，OMP 同时打上 `AuthFailed`，按认证归类会让人去查密钥。没有状态码不等于网络故障：
 * 只有网关类状态码、超时标记，或没有状态码而带瞬时故障标记时才归 `network`，证据不够时归 `provider`。
 */

import type {AssistantMessage} from "@oh-my-pi/pi-ai";
import {Flag, retriable} from "@oh-my-pi/pi-ai/error/flags";
import {isBillingCapUsageLimit, isDashScopeTokenLimitText, isUsageLimitOutcome, parseRateLimitReason} from "@oh-my-pi/pi-ai/error/rate-limit";
import type {ModelErrorKind} from "../api/index.js";

const NETWORK_STATUSES = new Set([408, 502, 503, 504, 520, 521, 522, 523, 524]);

/** 说账上没钱的话里，OMP 认不出或认成“等一等就好”的几句；都是整句的说法，不收“余额”“账单”这种单个的词。 */
const OUT_OF_MONEY = [
    // Anthropic 的 400，经兼容中转原样回来的也是这一句。
    /credit balance is too low/iu,
    // 智谱的 429（码 1113）。
    /余额不足/u,
    // SiliconFlow 的 403。
    /\bbalance is insufficient\b/iu,
    // Moonshot 的 429：账户停用的那句，与它给没钱的错误类型。
    /\bsuspended\b[^\n]{0,40}\bcheck your plan and billing\b/iu,
    /\bexceeded_current_quota_error\b/iu,
    // OpenAI 账户自己设的花费上限。
    /\bbilling[ _]hard[ _]limit/iu,
];
/** OpenAI 与照它写的几家没钱时都说这一句，Gemini 按分钟的限额也说；后者另写着过多久再来。 */
const CHECK_BILLING = /\bcheck your plan and billing\b/iu;
const COMES_BACK = /\b(?:retry|try again) (?:in|after)\b/iu;
/** OpenAI 在按分钟的限流后面推销的那句，里面的 account 会让 OMP 当成账户的用量上限。 */
const PAYMENT_TAIL = /[^.\n"]*\badd(?:ing)? a payment method to your account\b[^\n"]*/giu;

function saysOutOfMoney(text: string): boolean {
    if (isDashScopeTokenLimitText(text)) return false;
    if (OUT_OF_MONEY.some((pattern) => pattern.test(text))) return true;
    return CHECK_BILLING.test(text) && !COMES_BACK.test(text) && parseRateLimitReason(text) === "QUOTA_EXHAUSTED";
}

/**
 * 额度用完没有。`money` 是账上没钱，等多久都没用；`wait` 是按时间恢复的额度，值得再发；null 是不关额度的事。OMP 把两种一律标成可重发，
 * 是因为它自己会换一把密钥再试，这里只有一把。`limited` 是 OMP 认不认它是用量上限。
 */
function quotaVerdict(status: number | null, text: string, limited: boolean): "money" | "wait" | null {
    if (status === 402 || saysOutOfMoney(text)) return "money";
    const bare = text.replace(PAYMENT_TAIL, "");
    // 带着那句推销时 OMP 认的不算数，去掉它再问一遍。
    if (bare === text ? !limited : !isUsageLimitOutcome(status ?? undefined, bare)) return null;
    return (status !== null && status !== 429) || isBillingCapUsageLimit(status ?? undefined, bare) ? "money" : "wait";
}

export function classifyProviderError(message: Pick<AssistantMessage, "errorStatus" | "errorId" | "errorMessage">): {kind: ModelErrorKind; status: number | null; retryable: boolean; code: "thinking-loop" | null} {
    const status = typeof message.errorStatus === "number" ? message.errorStatus : null;
    const flags = typeof message.errorId === "number" ? message.errorId : 0;
    const has = (flag: number): boolean => (flags & flag) !== 0;
    const quota = quotaVerdict(status, message.errorMessage ?? "", has(Flag.UsageLimit));
    let kind: ModelErrorKind;
    if (quota !== null) kind = "quota";
    else if (has(Flag.AuthFailed) || status === 401 || status === 403) kind = "auth";
    else if (status === 429) kind = "rate_limit";
    // 413 是请求太大：按溢出的路压缩后重发一次（t11 决定 4）。
    else if (has(Flag.ContextOverflow) || status === 413) kind = "context_overflow";
    else if (has(Flag.ContentBlocked) || has(Flag.ProviderFinishError)) kind = "provider";
    else if ((status !== null && NETWORK_STATUSES.has(status)) || has(Flag.Timeout) || (status === null && has(Flag.Transient))) kind = "network";
    else kind = "provider";
    // 可重发的判断交给 OMP（它和错误标记同一处维护）。重复循环例外：每次都是整段上下文加推理的费用，同样的输入大概率再循环。
    const looping = has(Flag.ThinkingLoop);
    return {kind, status, retryable: retriable(flags) && !looping && quota !== "money", code: looping ? "thinking-loop" : null};
}

/** 还没进适配器的 HTTP 失败：`maxHttpAttempts` 用完时以它为准，适配器再报什么都不算。`raw` 是回应的正文。 */
export function classifyHttpFailure(status: number, raw: string): {readonly kind: ModelErrorKind; readonly retryable: boolean} {
    const quota = quotaVerdict(status, raw, isUsageLimitOutcome(status, raw));
    if (quota !== null) return {kind: "quota", retryable: quota === "wait"};
    if (status === 429) return {kind: "rate_limit", retryable: true};
    if (status === 401 || status === 403) return {kind: "auth", retryable: false};
    if (status === 413 || (status === 400 && /maximum context length|context_length_exceeded|prompt is too long|too many tokens/iu.test(raw))) return {kind: "context_overflow", retryable: false};
    if (NETWORK_STATUSES.has(status)) return {kind: "network", retryable: true};
    return {kind: "provider", retryable: status >= 500};
}
