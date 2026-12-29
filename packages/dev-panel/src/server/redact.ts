import {homedir} from "node:os";

/**
 * 会话文字下发给浏览器之前的脱敏：代理的回复里可能复述命令、环境变量与配置。
 * 顺序固定为先脱敏再截断：先截的话，被截断的半截密钥认不出来，会原样漏出去。
 */
const MASK = "（已隐去）";
const RULES: ReadonlyArray<[RegExp, string]> = [
    [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/gu, MASK],
    // 没有闭合的代码块（回复被 Orca 截断过）一直盖到末尾。
    [/```[\s\S]*?(?:```|$)/gu, "（代码块略）"],
    [/\b([a-z][a-z0-9+.-]*:\/\/)[^\s/@]+@/giu, `$1${MASK}@`],
    [/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}/giu, `$1 ${MASK}`],
    [/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)?/gu, MASK],
    [/\b(?:sk|pk|rk)-[A-Za-z0-9_-]{8,}|\bgh[pousr]_[A-Za-z0-9]{8,}|\bgithub_pat_[A-Za-z0-9_]{8,}|\bnpm_[A-Za-z0-9]{8,}|\bxox[a-z]-[A-Za-z0-9-]{8,}|\bAKIA[A-Z0-9]{8,}|\bAIza[A-Za-z0-9_-]{16,}/gu, MASK],
    [/([A-Za-z0-9_-]*(?:token|secret|password|passwd|api[_-]?key|access[_-]?key|credential)[A-Za-z0-9_-]*["']?\s*[=:]\s*)(?:"[^"\n]*"|'[^'\n]*'|[^\s,;"']+)/giu, `$1${MASK}`],
];
/** 又长又含大小写与数字的连续串：多半是密钥。40 位十六进制的提交号没有大写，不会命中。 */
const OPAQUE = /(?<![A-Za-z0-9_/+=-])(?=[A-Za-z0-9_+=-]*[a-z])(?=[A-Za-z0-9_+=-]*[A-Z])(?=[A-Za-z0-9_+=-]*\d)[A-Za-z0-9_+=-]{32,}/gu;

export function redactSecrets(text: string): string {
    let result = text;
    for (const [pattern, replacement] of RULES) result = result.replace(pattern, replacement);
    return result.replace(OPAQUE, MASK).replaceAll(homedir(), "~");
}

/** 脱敏、压成一行、按字符数截断（按码点，不截断半个表情）。 */
export function publicText(text: string, limit: number): string {
    const flat = [...redactSecrets(text).replace(/[\p{Cc}\s]+/gu, " ").trim()];
    return flat.length > limit ? `${flat.slice(0, limit - 1).join("")}…` : flat.join("");
}
