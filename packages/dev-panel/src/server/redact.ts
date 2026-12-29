import {homedir} from "node:os";

/**
 * 会话文字下发给浏览器之前的脱敏：代理的回复里可能复述命令、环境变量与配置。
 * 顺序固定为先脱敏再截断：先截的话，被截断的半截密钥认不出来，会原样漏出去。
 */
const MASK = "（已隐去）";
/** 键名里含这些词就当密钥。放在前瞻里用：判断一次就定下来，不参与后面的回溯。 */
const KEY = "(?=[A-Za-z0-9_-]*(?:token|secret|password|passwd|api[_-]?key|access[_-]?key|credential))[A-Za-z0-9_-]+";
/** 键值里的值：带引号的取整段（没有收尾引号的取到行末），不带引号的到空白或标点为止。 */
const VALUE = String.raw`(?:"(?:[^"\\\n]|\\.)*"?|'(?:[^'\\\n]|\\.)*'?|[^\s,;"'，；。]+)`;
/** 键名后面允许收尾的引号或 Markdown 记号，再接半角或全角的冒号、等号。 */
const SEPARATOR = "[\"'`*”’」]{0,3}\\s*[=:：＝]\\s*";
/**
 * 输入来自会话文字，可能是几万字符没有空格的长串，而面板是单线程的：每条规则都要能在线性时间内失败。
 * 做法是用左边界让一段连续字符只从开头试一次（`\b` 不够：`.`、`-` 两侧都算边界），
 * 边界之后不放两段能匹配同样字符的重复。`redact.test.ts` 用 6 万字符的输入盯着这件事。
 */
const RULES: ReadonlyArray<[RegExp, string]> = [
    [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/gu, MASK],
    // 没有闭合的代码块（回复被 Orca 截断过）一直盖到末尾。
    [/```[\s\S]*?(?:```|$)/gu, "（代码块略）"],
    // `~~~` 只认行首的：中文里常拿它当语气（“好的~~~”）。带 m 时 `$` 是行末，所以用否定前瞻表示全文末尾。
    [/^[ \t>*+-]*~~~[\s\S]*?(?:^[ \t>*+-]*~~~+|(?![\s\S]))/gmu, "（代码块略）"],
    [/(?<![a-z0-9+.-])([a-z0-9+.-]*:\/\/)[^\s/]+@/giu, `$1${MASK}@`],
    // 这两种请求头的值里有空格、分号与引号，整行盖掉。
    [/\b(authorization|(?:set-)?cookie)(["']?[ \t]*[:=：＝][ \t]*)[^\n]+/giu, `$1$2${MASK}`],
    [/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}/giu, `$1 ${MASK}`],
    [/\beyJ[A-Za-z0-9_-]{8,}(?:\.[A-Za-z0-9_-]+){0,2}/gu, MASK],
    [/\b(?:sk|pk|rk)-[A-Za-z0-9_-]{8,}|\bgh[pousr]_[A-Za-z0-9]{8,}|\bgithub_pat_[A-Za-z0-9_]{8,}|\bglpat-[A-Za-z0-9_-]{8,}|\bgsk_[A-Za-z0-9]{8,}|\bnpm_[A-Za-z0-9]{8,}|\bxox[a-z]-[A-Za-z0-9-]{8,}|\bAKIA[A-Z0-9]{8,}|\bAIza[A-Za-z0-9_-]{16,}/gu, MASK],
    [new RegExp(`(?<![A-Za-z0-9_-])(${KEY}${SEPARATOR})${VALUE}`, "giu"), `$1${MASK}`],
    [new RegExp(`((?:密码|口令|密钥|令牌)${SEPARATOR})${VALUE}`, "gu"), `$1${MASK}`],
    // 命令行写法：`--password <值>`、`-u 用户:密码`。
    [new RegExp(`(?<![A-Za-z0-9_-])(--${KEY}[ \\t]+)${VALUE}`, "giu"), `$1${MASK}`],
    [/(?<![A-Za-z0-9_-])(-u[ \t]*|--(?:proxy-)?user(?:[ \t]+|=))(?:"[^"\n:]*:[^"\n]*"?|'[^'\n:]*:[^'\n]*'?|[^\s:"']+:[^\s"']+)/gu, `$1${MASK}`],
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
