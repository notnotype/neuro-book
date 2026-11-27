/**
 * 本机日：这台机器的本地日期，写成 `YYYY-MM-DD`。项目的统计快照（`today.date`）与本机统计（docs/specs/stats/local.md 的“本机日”）
 * 用同一种写法，所以放在这里，前后端与各插件共用。时区取运行它的进程所在的机器。
 */

/** 毫秒时刻在本机时区里的日期 `YYYY-MM-DD`。 */
export function localDate(ms: number): string {
    const date = new Date(ms);
    const pad = (value: number): string => String(value).padStart(2, "0");
    return `${String(date.getFullYear()).padStart(4, "0")}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}
