/**
 * 起步用的历法（docs/specs/plot/timeline-worldlines-ui.md 输出 22）：公历、古风纪年、星历，外加一份什么都不带、从头写的。月、纪与时段的名字是作品内容，照作品的语言
 * 写成中文；套用以后都能改。月的 id 都从 `m1` 数，换模板时“第几个月”跟着对上，已有的日期多半还认得出。
 */

import {GREGORIAN} from "@notnotype/nb-time";
import type {Calendar} from "@notnotype/nb-time";

export const CALENDAR_TEMPLATES = ["gregorian", "dynasty", "star", "blank"] as const;
export type CalendarTemplate = (typeof CALENDAR_TEMPLATES)[number];

const months = (names: readonly string[], days: number): Calendar["months"] => names.map((name, index) => ({id: `m${String(index + 1)}`, name, days}));
/** 十二时辰：子时从夜里 23 点起，每个两小时。 */
const WATCHES = [..."子丑寅卯辰巳午未申酉戌亥"].map((name, index) => ({id: `p${String(index + 1)}`, name: `${name}时`, from: (index * 2 + 23) % 24, to: (index * 2 + 1) % 24}));

export const TEMPLATE_CALENDARS: Readonly<Record<CalendarTemplate, Calendar>> = {
    gregorian: GREGORIAN,
    dynasty: {
        version: 1, unit: "minute", hoursPerDay: 24, minutesPerHour: 60,
        months: months(["正月", "二月", "三月", "四月", "五月", "六月", "七月", "八月", "九月", "十月", "冬月", "腊月"], 30),
        eras: [{id: "e1", name: "开元", start: 1}],
        periods: WATCHES,
    },
    star: {
        version: 1, unit: "minute", hoursPerDay: 24, minutesPerHour: 60,
        months: months(["霜月", "雪月", "融月", "花月", "雨月", "炎月", "金月", "穗月", "枯月", "夜月"], 36),
        leap: [{every: 4, months: {m10: 37}}],
        eras: [{id: "e1", name: "旧历", start: 1}, {id: "e2", name: "星纪", start: 601}],
        periods: [{id: "p1", name: "清晨", from: 5, to: 8}, {id: "p2", name: "上午", from: 8, to: 12}, {id: "p3", name: "中午", from: 12, to: 14}, {id: "p4", name: "下午", from: 14, to: 18}, {id: "p5", name: "傍晚", from: 18, to: 20}, {id: "p6", name: "夜里", from: 20, to: 5}],
    },
    blank: {
        version: 1, unit: "minute", hoursPerDay: 24, minutesPerHour: 60,
        months: months(["一月", "二月", "三月", "四月", "五月", "六月", "七月", "八月", "九月", "十月", "十一月", "十二月"], 30),
    },
};
