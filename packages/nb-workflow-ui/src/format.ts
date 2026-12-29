/** 界面上的数字：耗时、token 与金额。单位是通行的缩写，两种语言写法相同，所以不进消息目录。 */

/** 一秒以内写毫秒，十秒以内给两位小数，一分钟以内给一位，再长写成分秒、时分；负数按 0 算（时钟回拨）。 */
export function formatDuration(milliseconds: number): string {
    const ms = Math.max(0, milliseconds);
    // 先取整再选档：999.6 毫秒不写成 1000ms，9.996 秒不写成 10.00s。
    if (Math.round(ms) < 1000) return `${Math.round(ms)}ms`;
    if (Math.round(ms / 10) < 1000) return `${(ms / 1000).toFixed(2)}s`;
    if (Math.round(ms / 100) < 600) return `${(ms / 1000).toFixed(1)}s`;
    const seconds = Math.round(ms / 1000);
    if (seconds < 3600) return `${Math.floor(seconds / 60)}m ${String(seconds % 60).padStart(2, "0")}s`;
    const minutes = Math.round(seconds / 60);
    return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, "0")}m`;
}

/** 十万以内写全、带千位分隔，再多换单位。 */
export function formatTokens(count: number): string {
    if (count < 100_000) return String(Math.round(count)).replace(/\B(?=(?:\d{3})+$)/gu, ",");
    if (count < 999_950) return `${(count / 1000).toFixed(1)}k`;
    return `${(count / 1_000_000).toFixed(2)}M`;
}

/** 一次调用多在几分钱以内，一美元以下给三位小数；不足一分再多给一位，免得显示成 0。 */
export function formatCost(usd: number): string {
    return `$${usd.toFixed(usd >= 1 || usd === 0 ? 2 : usd < 0.01 ? 4 : 3)}`;
}

/** 预览可能是后端截断过的 JSON 原文：图上的一行字不显示它，检视器里照原文显示。 */
export function isReadablePreview(text: string | undefined): text is string {
    return text !== undefined && text.trim() !== "" && !/^\s*[[{]/u.test(text);
}
