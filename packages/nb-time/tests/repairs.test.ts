import {describe, expect, test} from "bun:test";

import {assembleNetwork, compileCalendar, dateRange, DEFAULT_FUZZY, formatRange, dayNumbers, GREGORIAN, lowerStatement, repairStatement, solveNetwork, type Calendar, type Statement} from "../src/index";

const compiled = compileCalendar(GREGORIAN);
const basis = {kind: "author"} as const;
const day = (n: number) => ({min: n, max: n, unit: "day" as const});

function world(events: Record<string, Statement[]>) {
    const statements = new Map<string, Statement>();
    const assembled = assembleNetwork({
        events: Object.entries(events).map(([id, list]) => ({id, statements: list.map((statement, index) => {
            const ref = `${id}#${String(index)}`;
            statements.set(ref, statement);
            return {ref, lowered: lowerStatement(statement, compiled, DEFAULT_FUZZY)};
        })})),
        exists: () => true,
        bodyOf: (id) => id,
    });
    return {assembled, network: solveNetwork(assembled), repair: (ref: string) => repairStatement(assembled, ref, statements.get(ref)!, compiled, DEFAULT_FUZZY)};
}

describe("canon.time 输出 21：打架的说法各自改成多少解得开", () => {
    // a 是 3 月 1 日，b 在 a 之后三天，b 又写着 3 月 10 日。
    const base = {a: [{kind: "date", year: 2025, month: "m3", day: 1, basis}], b: [{kind: "after", of: "a", gap: day(3), basis}, {kind: "date", year: 2025, month: "m3", day: 10, basis}]} satisfies Record<string, Statement[]>;

    test("间隔给可行的天数、日期给可行的范围；照着改完就不再打架", () => {
        const before = world(base);
        expect(before.network.conflicts).toHaveLength(1);
        const gap = before.repair("b#0");
        expect(gap).toEqual({kind: "gap", unit: "day", min: 9, max: 9});
        for (const n of [9]) expect(world({...base, b: [{kind: "after", of: "a", gap: day(n), basis}, base.b[1]!]}).network.conflicts).toEqual([]);
        for (const n of [8, 10]) expect(world({...base, b: [{kind: "after", of: "a", gap: day(n), basis}, base.b[1]!]}).network.conflicts).toHaveLength(1);
        const date = before.repair("b#1");
        const lo = dateRange(compiled, {year: 2025, month: "m3", day: 4});
        const hi = dateRange(compiled, {year: 2025, month: "m3", day: 4});
        expect(date).toEqual({kind: "date", lo: (lo as {lo: number}).lo, hi: (hi as {hi: number}).hi});
    });

    test("持续：终点另有说法时，按终点到起点还剩的范围给；别处还有打架或先后反了时单改这一句没用", () => {
        const lasts = world({a: [{kind: "date", year: 2025, month: "m3", day: 1, hour: 0, minute: 0, basis}, {kind: "lasts", lasts: day(2), basis}], b: [{kind: "after", of: "a", edge: "end", gap: day(0), basis}, {kind: "date", year: 2025, month: "m3", day: 6, hour: 0, minute: 0, basis}]});
        expect(lasts.repair("a#1")).toEqual({kind: "gap", unit: "day", min: 5, max: 5});
        const reversed = world({a: [{kind: "date", year: 2025, month: "m3", day: 10, basis}], b: [{kind: "after", of: "a", gap: day(3), basis}, {kind: "date", year: 2025, month: "m3", day: 1, basis}]});
        expect(reversed.repair("b#0")).toEqual({kind: "none"});
        const twice = world({...base, b: [...base.b, {kind: "date", year: 2025, month: "m3", day: 20, basis}]});
        expect(twice.repair("b#0")).toEqual({kind: "none"});
    });

    test("年龄：按出生算出可行的岁数", () => {
        const age = world({born: [{kind: "birth", who: "x"}, {kind: "date", year: 2000, month: "m1", day: 1, basis}] as Statement[], b: [{kind: "age", who: "x", years: {min: 20, max: 20}, basis}, {kind: "date", year: 2015, month: "m6", day: 1, basis}]});
        expect(age.repair("b#0")).toEqual({kind: "age", min: 15, max: 15});
    });
});

describe("canon.time 输出 8、20：跨零点的时段算在它开头的那一天", () => {
    const calendar: Calendar = {...GREGORIAN, periods: [{id: "dawn", name: "清晨", from: 5, to: 8}, {id: "late", name: "深夜", from: 23, to: 3}]};
    const own = compileCalendar(calendar);
    const dayOne = {year: 2025, month: "m3", day: 1};
    const show = (parts: Parameters<typeof dateRange>[1]) => {
        const range = dateRange(own, parts) as {lo: number; hi: number};
        return [formatRange(own, range.lo, range.hi).text, dayNumbers(own, dayOne, range.lo, range.hi)!.text];
    };

    test("历法写法与第 N 天说的是同一天，月末也不跨到下个月", () => {
        expect(show({year: 2025, month: "m3", day: 3, period: "late"})).toEqual(["公元2025年3月3日深夜", "第 3 天深夜"]);
        expect(show({year: 2025, month: "m3", day: 31, period: "late"})).toEqual(["公元2025年3月31日深夜", "第 31 天深夜"]);
        expect(show({year: 2025, month: "m3", day: 3, period: "dawn"})).toEqual(["公元2025年3月3日清晨", "第 3 天清晨"]);
        expect(show({year: 2025, month: "m3", day: 3})).toEqual(["公元2025年3月3日", "第 3 天"]);
    });
});
