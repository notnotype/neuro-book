/**
 * 后台模型调用失败时的服务端诊断摘要：提取 HTTP 状态码、错误码与精简脱敏摘要。
 * 适配器（`ompCall`）虽已遮盖已知密钥，但自定义端口、测试替身或上游回显的认证头仍可能带凭据字样，
 * 写入服务端诊断日志前在这里做第二道模式级脱敏与长度截断，严禁泄露 API Key、Token 或认证头。
 */

import type {ModelResponse} from "@notnotype/nb-harness/kernel/contracts";

const REDACTED = "[REDACTED]";
const DEFAULT_SUMMARY_LIMIT = 300;

/** 对上游错误正文做单行折叠、敏感凭据脱敏与截断，供服务端诊断日志记录。 */
export function sanitizeErrorSummary(message: string | undefined, maxChars = DEFAULT_SUMMARY_LIMIT): string {
    if (message === undefined || message.trim() === "") return "";
    const singleLine = message
        .replace(/[\u0000-\u001F\u007F]/gu, " ")
        .replace(/\s+/gu, " ")
        .trim();
    if (singleLine === "") return "";
    const redacted = singleLine
        // 网址里的用户信息与查询串（如 `?key=...`）
        .replace(/\b([a-z][a-z0-9+.-]*:\/\/)[^\s/@]+@/giu, `$1${REDACTED}@`)
        .replace(/(\bhttps?:\/\/[^\s?#]+)\?[^\s#]*/giu, `$1?${REDACTED}`)
        // HTTP 认证头及其值（含纯文本、引号包裹、JSON 键值与 Bearer/Basic/Token/ApiKey/Key 等认证方案）
        .replace(
            /(?<![A-Za-z0-9_-])(["']?)(authorization|proxy-authorization|x-api-key|x-goog-api-key|api-key)\1(?![A-Za-z0-9_-])\s*[:=]\s*(?:(["'])(?:(?:bearer|basic|token|api[-_]?key|key)\s+)?[^"'\r\n]+?\3|(?:(?:bearer|basic|token|api[-_]?key|key)\s+)?[^\s"',;}]+)/giu,
            (_match, keyQuote: string, name: string, valueQuote?: string) => (
                valueQuote !== undefined
                    ? `${keyQuote}${name}${keyQuote}: ${valueQuote}${REDACTED}${valueQuote}`
                    : `${keyQuote}${name}${keyQuote}: ${REDACTED}`
            ),
        )
        // 独立的 Bearer / Basic 令牌
        .replace(/\b(bearer|basic)\s+[0-9A-Za-z._~+/=-]{4,}/giu, `$1 ${REDACTED}`)
        // JSON / 键值形式里的密钥或令牌字段
        .replace(
            /(?<![A-Za-z0-9_-])(["']?)(api[_-]?key|access[_-]?token|refresh[_-]?token|id[_-]?token|auth[_-]?token|client[_-]?secret|secret[_-]?key|token|secret)\1(?![A-Za-z0-9_-])\s*[:=]\s*(?:(["'])[^"'\r\n]+?\3|[^\s"',;}]+)/giu,
            (_match, keyQuote: string, name: string, valueQuote?: string) => (
                valueQuote !== undefined
                    ? `${keyQuote}${name}${keyQuote}: ${valueQuote}${REDACTED}${valueQuote}`
                    : `${keyQuote}${name}${keyQuote}: ${REDACTED}`
            ),
        )
        // 常见服务商密钥前缀（OpenAI/Anthropic/Google/Groq/xAI/GitHub 等，保留大小写匹配）
        .replace(/\b(?:sk-[0-9A-Za-z_-]{6,}|AIza[0-9A-Za-z_-]{10,}|gsk_[0-9A-Za-z_-]{8,}|xai-[0-9A-Za-z_-]{8,}|gh[po]_[0-9A-Za-z_-]{8,})\b/gu, REDACTED);
    if (redacted.length <= maxChars) return redacted;
    return `${redacted.slice(0, maxChars)}…`;
}

export interface ModelFailureLogFields {
    readonly kind: string;
    readonly status?: number;
    readonly code?: string;
    readonly retryable: boolean;
    readonly summary?: string;
}

/** 从模型失败回复提取结构化日志字段（不含任何未脱敏正文）。 */
export function modelFailureLogFields(error: ModelResponse["error"]): ModelFailureLogFields {
    const summary = sanitizeErrorSummary(error?.message);
    return {
        kind: error?.kind ?? "provider",
        ...(error?.status === undefined ? {} : {status: error.status}),
        ...(error?.code === undefined ? {} : {code: error.code}),
        retryable: error?.retryable === true,
        ...(summary === "" ? {} : {summary}),
    };
}
