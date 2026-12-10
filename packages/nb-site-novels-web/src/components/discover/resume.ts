/** “继续阅读”条的纯逻辑：相对时间与章序文字。组件只管取数与画。 */
import type {ReadingResumeItem} from "@notnotype/nb-site-novels-contract/constants";

import {parseChapterOrdinal} from "../../reader/chapter-ordinal";
import type {NovelsTextKey} from "../../text";

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

export interface RelativeAge {
    readonly key: NovelsTextKey;
    readonly count?: number;
}

/** 距上次阅读多久：按文字档位取整，不写具体日期；时钟回拨时当作“刚刚”。 */
export function relativeAge(updatedAt: number, nowMs: number): RelativeAge {
    const diff = Math.max(0, nowMs - updatedAt);
    if (diff < MINUTE_MS) return {key: "resume.justNow"};
    if (diff < HOUR_MS) return {key: "resume.minutesAgo", count: Math.floor(diff / MINUTE_MS)};
    if (diff < DAY_MS) return {key: "resume.hoursAgo", count: Math.floor(diff / HOUR_MS)};
    const days = Math.floor(diff / DAY_MS);
    if (days === 1) return {key: "resume.yesterday"};
    if (days < 30) return {key: "resume.daysAgo", count: days};
    const months = Math.floor(days / 30);
    if (months < 12) return {key: "resume.monthsAgo", count: months};
    return {key: "resume.yearsAgo", count: Math.floor(months / 12)};
}

/**
 * 章序以标题自带的“第N章”为准（与详情页主按钮、阅读器章扉同一个来源）；标题没有序号（序章、尾声）时返回 `null`，
 * 不用接口给的已发布章序号顶替：序章会被写成“第1章”，与详情页只写“继续阅读”不一致。
 * 只在下拉的单行“书名 · 章”里用；主条显示章标题原文。
 */
export function resumeOrdinal(item: Pick<ReadingResumeItem, "chapterTitle">): string | null {
    return parseChapterOrdinal(item.chapterTitle);
}
