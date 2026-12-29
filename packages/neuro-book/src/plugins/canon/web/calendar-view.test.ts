/** 月历上正看着哪一天、一页有哪些格子（docs/specs/plot/timeline-worldlines-ui.md 输出 21、25、26）。 */

import {describe, expect, it} from "bun:test";

import {compileCalendar, GREGORIAN} from "@notnotype/nb-time";
import type {Calendar} from "@notnotype/nb-time";

import {draftOf, marksOf} from "./calendar-draft";
import type {UsedDate} from "./calendar-draft";
import {dateOf, dayNumberOf, homeOf, longerYearNear, monthPage, viewOf, viewOfDayNumber, viewText} from "./calendar-view";

const STAR: Calendar = {
    version: 1, unit: "day", hoursPerDay: 24, minutesPerHour: 60,
    months: [{id: "jin", name: "金月", days: 36}, {id: "ye", name: "夜月", days: 36}],
    leap: [{every: 4, offset: 2, months: {ye: 37}}],
    eras: [{id: "old", name: "旧历", start: 1}, {id: "xing", name: "星纪", start: 601}],
};
const compiled = compileCalendar(STAR);
const draft = () => draftOf({calendar: STAR, dayOne: null, fuzzy: null})!;
const used = (day: number, year = 21): UsedDate => ({change: `c${String(year)}-${String(day)}`, text: "录下证词", statement: {kind: "date", era: "xing", year, month: "ye", day, basis: {kind: "author"}}});
const pageOf = (year: number, days: readonly number[] = []) => monthPage(draft(), compiled, {year, month: "ye", day: 1}, marksOf(STAR, compiled, days.map((day) => used(day))), null);
const after = (page: ReturnType<typeof pageOf>) => page.cells.slice(page.days).map(({day, kind}) => [day, kind]);

describe("月历", () => {
    it("年在里面一律是绝对的，写出来带上它所在的那一纪；第几天跨年也数得对", () => {
        const start = viewOf(compiled, {era: "xing", year: 21, month: "jin", day: 26})!;
        expect(start).toEqual({year: 621, month: "jin", day: 26});
        expect(dateOf(compiled, start)).toEqual({era: "xing", year: 21, month: "jin", day: 26});
        expect(dateOf(compiled, {...start, year: 600})).toMatchObject({era: "old", year: 600});
        expect(viewText(compiled, start, "金月")).toBe("星纪 21 年 金月 26 日");
        for (const n of [1, 42, 100, 400]) expect(dayNumberOf(compiled, start, viewOfDayNumber(compiled, dateOf(compiled, start), n)!)).toBe(n);
    });

    it("平年里闰年才有的那天是虚的，闰年里是真的一天；点它去得到最近的闰年", () => {
        expect([pageOf(621).days, after(pageOf(621))]).toEqual([36, [[37, "leap-off"]]]);
        expect(pageOf(622).cells.at(-1)).toMatchObject({day: 37, kind: "leap"});
        expect(longerYearNear(compiled, "ye", 621)).toBe(622);
        expect(longerYearNear(compiled, "jin", 621)).toBeNull();
    });

    it("放不下的日子接在月末之后，中间空着的补上；离得太远就不一格一格补", () => {
        const near = pageOf(621, [39]);
        expect(after(near)).toEqual([[37, "leap-off"], [38, "gap"], [39, "out"]]);
        expect(near.fit).toBe(39);
        expect(pageOf(621, [900]).cells.at(-1)).toMatchObject({day: 900, kind: "out"});
        expect(pageOf(621, [900]).cells.length).toBeLessThan(80);
    });

    it("打开时先看第 1 天，没定就看最早写着的一天，都没有时公历停在今年、自定的停在最后一纪元年", () => {
        const origin = {year: 621, month: "jin", day: 26};
        expect(homeOf(draft(), compiled, origin, [used(5)], 2026)).toEqual(origin);
        expect(homeOf(draft(), compiled, null, [used(5, 22), used(9, 21)], 2026)).toMatchObject({year: 621, month: "ye", day: 9});
        expect(homeOf(draft(), compiled, null, [], 2026)).toMatchObject({year: 601, month: "jin", day: 1});
        expect(homeOf(draftOf({calendar: null, dayOne: null, fuzzy: null})!, compileCalendar(GREGORIAN), null, [], 2026).year).toBe(2026);
    });
});
