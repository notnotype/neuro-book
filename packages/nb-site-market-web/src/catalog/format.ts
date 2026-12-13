/** 公开页上的日期与大小：全部按浏览器所在的本地时区显示，数字用等宽数字样式（调用方加 `tabular-nums`）。 */

function parts(iso: string): {year: number; month: number; day: number} | null {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return null;
    return {year: date.getFullYear(), month: date.getMonth() + 1, day: date.getDate()};
}

/** 列表里的短日期：`12月10日`；解析不了时原样返回。 */
export function shortDate(iso: string): string {
    const p = parts(iso);
    return p === null ? iso : `${String(p.month)}月${String(p.day)}日`;
}

/** 版本表与元信息里的日期：`2026.12.10`。 */
export function fullDate(iso: string): string {
    const p = parts(iso);
    return p === null ? iso : `${String(p.year)}.${String(p.month).padStart(2, "0")}.${String(p.day).padStart(2, "0")}`;
}

/** 包大小：`1.8 MB`、`320 KB`、`12 B`。 */
export function byteSize(bytes: number): string {
    if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
    if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
    return `${String(bytes)} B`;
}
