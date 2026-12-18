/**
 * 模型请求失败的原因怎么写（docs/specs/agent/conversation.md 输出 18）：状态码取失败请求自己的，按状态码与类别分开说，
 * 不一概写成“网络连接出错”。重发行用短语（`harness.cause.*`，不带句号），错误块用整句（`harness.causeLine.*`），两套键由同一张表
 * 生成，目录测试逐对核对；空回复与首事件超时的整句另在 `kernel.error.*`（见 `CODE_LINE_NAMES`）。错误块只写原因，不写“按回车继续”：错误块是历史，之后运行正常结束它仍在；下一步只在输入框占位里写。
 */

import type {Text, TextRef} from "@notnotype/nb-ui/text";

import {agentRef, type AgentTextKey} from "./text";
import type {Cause} from "./types";

export const CAUSE_NAMES = [
    "overloaded", "gateway", "requestTimeout", "disconnected", "providerStatus", "provider", "rateLimit", "rateLimitPlain",
    "quota", "auth", "contextOverflow", "emptyReply", "firstEventTimeout", "local",
] as const;
export type CauseName = (typeof CAUSE_NAMES)[number];

/**
 * 整句不在 `harness.causeLine.*`、而在 `kernel.error.*` 的名字：这两个码的错误块说得比类别更具体（还带下一步的提示），
 * 所以 `causeLine` 对它们交回内核那句；短语表（重发行用，`harness.cause.*`）里照样有。
 */
export const CODE_LINE_NAMES: readonly CauseName[] = ["emptyReply", "firstEventTimeout"];

/** 带 `{{status}}` 参数的名字：目录里的文字写了状态码，引用时要给。 */
const WITH_STATUS: ReadonlySet<CauseName> = new Set(["overloaded", "gateway", "requestTimeout", "providerStatus", "rateLimit"]);

/** 按码与类别选名字。码优先（空回复与首事件超时的类别是 `local`）；`provider` 的 529、`network` 的 503 都是服务繁忙。 */
export function causeName(cause: Cause): CauseName {
    const {kind, status, code} = cause;
    if (code === "empty-reply") return "emptyReply";
    if (code === "first-event-timeout") return "firstEventTimeout";
    switch (kind) {
        case "network":
            if (status === 503) return "overloaded";
            if (status === 502 || status === 504 || (status !== undefined && status >= 520 && status <= 529)) return "gateway";
            if (status === 408) return "requestTimeout";
            // 归类只把 408、502、503、504、52x 与没有状态码的传输故障算 `network`（`classify.ts`）；别的状态码按服务商出错写。
            return status === undefined ? "disconnected" : "providerStatus";
        case "provider":
            if (status === 529) return "overloaded";
            return status === undefined ? "provider" : "providerStatus";
        case "rate_limit":
            return status === undefined ? "rateLimitPlain" : "rateLimit";
        case "quota":
            return "quota";
        case "auth":
            return "auth";
        case "context_overflow":
            return "contextOverflow";
        default:
            return "local";
    }
}

/** 原因的短语（不带句号），重发行用。 */
export function causePhrase(cause: Cause): Text {
    const name = causeName(cause);
    return agentRef(`harness.cause.${name}` as AgentTextKey, WITH_STATUS.has(name) && cause.status !== undefined ? {status: cause.status} : undefined);
}

/** 原因的整句，错误块用。 */
export function causeLine(cause: Cause): Text {
    const name = causeName(cause);
    if (name === "emptyReply") return agentRef("kernel.error.emptyReply");
    if (name === "firstEventTimeout") return agentRef("kernel.error.firstEventTimeout");
    return agentRef(`harness.causeLine.${name}` as AgentTextKey, WITH_STATUS.has(name) && cause.status !== undefined ? {status: cause.status} : undefined);
}

/**
 * 按模型出错的大类（`ModelErrorKind`）给的粗粒度整句（`harness.error.*`），不带状态码；有完整 `Cause` 的错误块用上面的 `causeLine`。
 * 宿主只拿到类别字符串时（子代理的收口结果）才用这一张表。
 */
const ERROR_KEYS = {
    network: "harness.error.network",
    rate_limit: "harness.error.rateLimit",
    auth: "harness.error.auth",
    quota: "harness.error.quota",
    context_overflow: "harness.error.contextOverflow",
    provider: "harness.error.provider",
    local: "harness.error.local",
} as const;

/** 模型出错的类别（`ModelErrorKind`）对应的那句话；认不出的类别按 `local`。宿主在消息流之外写出错原因时用（例如子代理的收口结果）。 */
export function modelErrorText(kind: string): TextRef {
    return agentRef(Object.hasOwn(ERROR_KEYS, kind) ? ERROR_KEYS[kind as keyof typeof ERROR_KEYS] : ERROR_KEYS.local);
}
