/** 批注卡上的时间：刚刚、今天 09:40、昨天 22:18，更早写日期。 */

import {fullTime} from "nbook/shared/short-time";

const JUST_MS = 60_000;

export type CommentTimeLabel = (key: "commentTimeJust" | "commentTimeToday" | "commentTimeYesterday", params?: {readonly time: string}) => string;

const dayOf = (at: Date): number => new Date(at.getFullYear(), at.getMonth(), at.getDate()).getTime();

/** `at` 是文件里写的时刻；没有或读不懂（作者手改过）为 null，卡片就不写时间。 */
export function commentTime(at: string | null, now: number, locale: string, label: CommentTimeLabel): string | null {
    const time = at === null ? Number.NaN : Date.parse(at);
    if (Number.isNaN(time)) return null;
    if (Math.abs(now - time) < JUST_MS) return label("commentTimeJust");
    const date = new Date(time);
    // 按日历日算，跨夏令时的那天不是整 24 小时。
    const days = Math.round((dayOf(new Date(now)) - dayOf(date)) / 86_400_000);
    if (days !== 0 && days !== 1) return fullTime(time, locale);
    const clock = new Intl.DateTimeFormat(locale, {hour: "2-digit", minute: "2-digit", hourCycle: "h23"}).format(date);
    return label(days === 0 ? "commentTimeToday" : "commentTimeYesterday", {time: clock});
}
