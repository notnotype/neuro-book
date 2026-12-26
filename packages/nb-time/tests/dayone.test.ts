import {describe, expect, test} from "bun:test";

import {compileCalendar, dateOfDayNumber, dateRange, dayNumbers, dayOneProblem, formatRange, GREGORIAN, type Calendar, type DayOne} from "../src/index";

const ROYAL: Calendar = {
    version: 1,
    unit: "minute",
    hoursPerDay: 48,
    minutesPerHour: 60,
    months: ["初月", "冰月", "雪月", "风月", "花月", "雨月", "夏月", "火月", "谷月", "叶月", "雾月", "霜月"].map((name, index) => ({id: `r${String(index + 1)}`, name, days: 30})),
    leap: [{every: 3, months: {r12: 31}}],
    eras: [{id: "royal", name: "王历", start: 1}],
};
const compiled = compileCalendar(ROYAL);
const dayOne: DayOne = {era: "royal", year: 612, month: "r12", day: 1};
const range = (parts: Parameters<typeof dateRange>[1]) => {
    const result = dateRange(compiled, parts);
    if ("invalid" in result) throw new Error(result.invalid);
    return result;
};

describe("canon.time 输出 20：第 1 天", () => {
    test("合法的第 1 天通过；不合历法的给 calendar-invalid 并指出这一项", () => {
        expect(dayOneProblem(compiled, dayOne)).toBeNull();
        expect(dayOneProblem(compileCalendar(GREGORIAN), {year: 2025, month: "m3", day: 1})).toBeNull();
        const bad: unknown[] = [
            {era: "royal", year: 612, month: "nope", day: 1},
            {era: "royal", year: 613, month: "r12", day: 31},
            {era: "royal", year: 612, month: "r12"},
            {era: "royal", year: 612, day: 1},
            {era: "nobody", year: 612, month: "r12", day: 1},
            {...dayOne, period: "dawn"},
            {...dayOne, day: 1.5},
            "霜月1日",
            null,
        ];
        for (const value of bad) expect(dayOneProblem(compiled, value)).toMatchObject({path: "/dayOne", code: "calendar-invalid"});
    });

    test("第 N 天：第 1 天之后 N−1 天，跨月跨年按历法算，带纪时结果也带纪", () => {
        expect(dateOfDayNumber(compiled, dayOne, 1)).toEqual({era: "royal", year: 612, month: "r12", day: 1});
        expect(dateOfDayNumber(compiled, dayOne, 31)).toEqual({era: "royal", year: 612, month: "r12", day: 31});
        expect(dateOfDayNumber(compiled, dayOne, 32)).toEqual({era: "royal", year: 613, month: "r1", day: 1});
        expect(dateOfDayNumber(compiled, dayOne, 0)).toBeNull();
        expect(dateOfDayNumber(compiled, dayOne, 1.5)).toBeNull();
        expect(dateOfDayNumber(compiled, dayOne, 1e12)).toBeNull();
    });

    test("查询结果的范围另给第 N 天到第 M 天；范围早于第 1 天或没有下限时不给", () => {
        const day3 = range({era: "royal", year: 612, month: "r12", day: 3});
        expect(dayNumbers(compiled, dayOne, day3.lo, day3.hi)).toEqual({first: 3, last: 3, text: "第 3 天"});
        const month = range({era: "royal", year: 612, month: "r12"});
        expect(dayNumbers(compiled, dayOne, month.lo, month.hi)).toEqual({first: 1, last: 31, text: "第 1 天到第 31 天"});
        // 范围的一部分早于第 1 天：整年从初月开始
        const year = range({era: "royal", year: 612});
        expect(dayNumbers(compiled, dayOne, year.lo, year.hi)).toBeNull();
        const before = range({era: "royal", year: 612, month: "r11", day: 30});
        expect(dayNumbers(compiled, dayOne, before.lo, before.hi)).toBeNull();
        expect(dayNumbers(compiled, dayOne, Number.NEGATIVE_INFINITY, day3.hi)).toBeNull();
        expect(dayNumbers(compiled, dayOne, day3.lo, Number.POSITIVE_INFINITY)).toEqual({first: 3, last: null, text: "第 3 天之后"});
    });
});

describe("canon.time 输出 20：跨零点的时段在历法写法与第 N 天里落在同一天", () => {
    const night = compileCalendar({...GREGORIAN, periods: [{id: "day", name: "白天", from: 6, to: 22}, {id: "late", name: "深夜", from: 22, to: 2}]});
    const first: DayOne = {year: 2025, month: "m3", day: 1};
    const at = (day: number, hour: number) => (dateRange(night, {year: 2025, month: "m3", day}) as {lo: number}).lo + hour * night.ticksPerHour;

    test("整个深夜写成它开头那一天的深夜；停在深夜结束那一刻的多日范围算到前一天；过了那一刻才算下一天", () => {
        expect(dayNumbers(night, first, at(3, 22), at(4, 2) - 1)).toEqual({first: 3, last: 3, text: "第 3 天深夜"});
        expect(formatRange(night, at(3, 22), at(4, 2) - 1).text).toBe("公元2025年3月3日深夜");
        expect(dayNumbers(night, first, at(1, 0), at(4, 2) - 1)).toEqual({first: 1, last: 3, text: "第 1 天到第 3 天"});
        expect(dayNumbers(night, first, at(1, 0), at(4, 3) - 1)).toEqual({first: 1, last: 4, text: "第 1 天到第 4 天"});
    });

    test("几天的范围停在深夜结束的那一刻：历法写法也写到前一天；只有晚端时同样；后半夜自己的一段仍写它所在的日子", () => {
        expect(formatRange(night, (dateRange(night, {year: 2024, month: "m12", day: 30}) as {lo: number}).lo, at(4, 2) - 1).text).toBe("公元2024年12月30日至公元2025年3月3日");
        expect(formatRange(night, Number.NEGATIVE_INFINITY, at(4, 2) - 1).text).toBe("公元2025年3月3日之前");
        expect(formatRange(night, at(3, 10), at(4, 2) - 1)).toMatchObject({level: "day", from: {day: 3}, to: {day: 3}});
        expect(formatRange(night, at(3, 10), at(4, 3) - 1)).toMatchObject({level: "month"});
        expect(formatRange(night, at(4, 1), at(4, 2) - 1)).toMatchObject({from: {day: 4}, to: {day: 4}});
    });
});
