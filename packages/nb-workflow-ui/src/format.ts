/** 界面上的数字：耗时、token 与金额。单位是通行的缩写，两种语言写法相同，所以不进消息目录。 */

/** 一秒以内给两位小数，一分钟以内给一位小数，再长写成分秒、时分；负数按 0 算（时钟回拨）。 */
export function formatDuration(milliseconds: number): string {
    const ms = Math.max(0, milliseconds);
    if (ms < 1000) return `${(ms / 1000).toFixed(2)}s`;
    // 59.96 秒按一位小数会写成 60.0s，先取整再选档。
    if (Math.round(ms / 100) < 600) return `${(ms / 1000).toFixed(1)}s`;
    const seconds = Math.round(ms / 1000);
    if (seconds < 3600) return `${Math.floor(seconds / 60)}m ${String(seconds % 60).padStart(2, "0")}s`;
    const minutes = Math.round(seconds / 60);
    return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, "0")}m`;
}

export function formatTokens(count: number): string {
    if (count < 1000) return String(count);
    if (count < 999_950) return `${(count / 1000).toFixed(1)}k`;
    return `${(count / 1_000_000).toFixed(2)}M`;
}

/** 不足一分钱时多给两位，免得一次便宜的调用显示成 0。 */
export function formatCost(usd: number): string {
    return `$${usd.toFixed(usd > 0 && usd < 0.01 ? 4 : 2)}`;
}

/** 预览可能是后端截断过的 JSON 原文：图上的一行字不显示它，检视器里照原文显示。 */
export function isReadablePreview(text: string | undefined): text is string {
    return text !== undefined && text.trim() !== "" && !/^\s*[[{]/u.test(text);
}
