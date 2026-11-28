/**
 * 热力图与条形共用的悬停提示（docs/specs/stats/local.md 输出 13）：写什么（日期或起始日、净增或净减、当天打开的作品共多少字）与放在
 * 哪儿。两个组件各自只挂一个提示、跟着指针或键盘的当前格换内容与位置，不给几百个格子各挂一个 `Tooltip`。
 */

import type {Bar, BarUnit, DayWords} from "./dashboard";
import {formatDay, formatMonth} from "./dashboard";
import type {StatsText} from "./text";

/** 一段（一天、一周或一个月）的提示：第一行是日期或起始日，下面是净增或净减与总字数；缺测写“没有打开作品”。 */
export function hintLines(text: StatsText, label: string, words: Pick<DayWords, "added" | "total"> | null): string[] {
    if (words === null) return [label, text("hint.none")];
    const change = words.added === 0 ? text("hint.unchanged") : words.added > 0 ? text("hint.added", {count: words.added}) : text("hint.removed", {count: -words.added});
    return [label, change, text("hint.total", {count: words.total})];
}

/** 条形的第一行：按天写日期，按周写“某日起”，按月写年月。 */
export function barLabel(text: StatsText, unit: BarUnit, bar: Bar, locale: string): string {
    if (unit === "day") return formatDay(bar.from, locale);
    if (unit === "week") return text("hint.weekFrom", {day: formatDay(bar.from, locale)});
    return formatMonth(bar.from, locale, "long");
}

export type HintAlign = "start" | "center" | "end";

export interface HintPlacement {
    /** 相对宿主框左上角，提示对齐点的横坐标（`align` 决定提示的哪条边或中线对着它）。 */
    readonly left: number;
    /** 锚点顶边相对宿主框的纵坐标；提示画在它上方。 */
    readonly top: number;
    readonly align: HintAlign;
}

interface Box {
    readonly left: number;
    readonly top: number;
    readonly width: number;
}

/**
 * 提示放在锚点（格子或条）正上方。锚点落在宿主框左右各三分之一以内时提示改为左缘或右缘对齐锚点，免得最近一周（热力图的最右列）
 * 的提示伸出页面。
 */
export function hintPlacement(anchor: Box, host: Box): HintPlacement {
    const center = anchor.left + anchor.width / 2 - host.left;
    const top = anchor.top - host.top;
    if (center < host.width / 3) return {left: anchor.left - host.left, top, align: "start"};
    if (center > (host.width * 2) / 3) return {left: anchor.left + anchor.width - host.left, top, align: "end"};
    return {left: center, top, align: "center"};
}
