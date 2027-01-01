/**
 * 服务商报错的归类：类别按状态码与 OMP 的错误标记，不看错误文字（搬自 master `run-result.ts` 的 `classifyProviderError`）。
 * 余额与配额用尽在 OMP 里是 `UsageLimit` 标记（可能带 402、403 或 429），排在最前：网关常以 403 回余额不足，
 * OMP 同时打上 `AuthFailed`，按认证归类会让人去查密钥。没有状态码不等于网络故障：只有网关类状态码、超时标记，
 * 或没有状态码而带瞬时故障标记时才归 `network`，证据不够时归 `provider`。
 *
 * 额度用尽要不要重发另算：OMP 把 `UsageLimit` 一律标成可重发，是因为它自己会换一把密钥再试；这里只有一把。账上没钱等多久都没用，
 * 只有按时间恢复的额度（限流样子的 429）才值得再发。哪些话是“没钱”由 OMP 的 `isBillingCapUsageLimit` 认，它与标记同一处维护。
 */

import type {AssistantMessage} from "@oh-my-pi/pi-ai";
import {Flag, retriable} from "@oh-my-pi/pi-ai/error/flags";
import {isBillingCapUsageLimit} from "@oh-my-pi/pi-ai/error/rate-limit";
import type {ModelErrorKind} from "../api/index.js";

const NETWORK_STATUSES = new Set([408, 502, 503, 504, 520, 521, 522, 523, 524]);

export function classifyProviderError(message: Pick<AssistantMessage, "errorStatus" | "errorId" | "errorMessage">): {kind: ModelErrorKind; status: number | null; retryable: boolean; code: "thinking-loop" | null} {
    const status = typeof message.errorStatus === "number" ? message.errorStatus : null;
    const flags = typeof message.errorId === "number" ? message.errorId : 0;
    const has = (flag: number): boolean => (flags & flag) !== 0;
    let kind: ModelErrorKind;
    if (has(Flag.UsageLimit) || status === 402) kind = "quota";
    else if (has(Flag.AuthFailed) || status === 401 || status === 403) kind = "auth";
    else if (status === 429) kind = "rate_limit";
    // 413 是请求太大：按溢出的路压缩后重发一次（t11 决定 4）。
    else if (has(Flag.ContextOverflow) || status === 413) kind = "context_overflow";
    else if (has(Flag.ContentBlocked) || has(Flag.ProviderFinishError)) kind = "provider";
    else if ((status !== null && NETWORK_STATUSES.has(status)) || has(Flag.Timeout) || (status === null && has(Flag.Transient))) kind = "network";
    else kind = "provider";
    // 可重发的判断交给 OMP（它和错误标记同一处维护）。重复循环例外：每次都是整段上下文加推理的费用，同样的输入大概率再循环。
    const looping = has(Flag.ThinkingLoop);
    const outOfMoney = kind === "quota" && ((status !== null && status !== 429) || isBillingCapUsageLimit(status ?? undefined, message.errorMessage));
    return {kind, status, retryable: retriable(flags) && !looping && !outOfMoney, code: looping ? "thinking-loop" : null};
}
