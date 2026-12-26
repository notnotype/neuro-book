/** 改时间说法、表单与说法互换、先后与时间对不上的两拍（docs/specs/plot/timeline-worldlines-ui.md 输出 10、13、16）。 */

import {describe, expect, test} from "bun:test";

import {compileCalendar, GREGORIAN} from "@notnotype/nb-time";
import type {Statement} from "@notnotype/nb-time";
import type {TimelineRow} from "@notnotype/nb-canon/schema";

import {lateOf} from "./order";
import {applyWhen, quoteOnly} from "./when-edit";
import {emptyForm, fromForm, toForm} from "./when-form";
import type {WhenForm} from "./when-form";

const compiled = compileCalendar(GREGORIAN);
const basis = {kind: "author"} as const;
const date: Statement = {kind: "date", year: 1934, month: "m11", day: 3, quote: "十一月初三", basis};
const after: Statement = {kind: "after", of: "a", gap: {min: 3, max: 3, unit: "day"}, quote: "三天后", basis};

describe("改说法", () => {
    test("只动点名的那一条，别处同时加的留着；写过的不重复加", () => {
        const longer: Statement = {...after, gap: {min: 5, max: 5, unit: "day"}};
        expect(applyWhen([date, after], [{kind: "replace", from: {...after}, to: longer}])).toEqual([date, longer]);
        expect(applyWhen([date, after], [{kind: "remove", from: date}])).toEqual([after]);
        expect(applyWhen([date], [{kind: "add", statement: {basis, quote: "十一月初三", day: 3, month: "m11", year: 1934, kind: "date"}}])).toEqual([date]);
    });

    test("要改的那一条已经被别处改掉：不猜，交回 null", () => {
        expect(applyWhen([date], [{kind: "replace", from: after, to: date}])).toBeNull();
        expect(applyWhen([], [{kind: "remove", from: date}])).toBeNull();
    });

    test("只留原话：约束去掉，那句话与依据还在；没有原话的没有东西可留", () => {
        expect(quoteOnly(after)).toEqual({kind: "quote", quote: "三天后", basis});
        expect(quoteOnly({...after, quote: undefined} as Statement)).toBeNull();
        expect(quoteOnly({kind: "quote", quote: "雪化的时候", basis})).toBeNull();
    });
});

describe("表单", () => {
    test("各种说法放进表单再写回来一字不差", () => {
        const all: Statement[] = [
            date,
            {kind: "date", year: 1934, month: "m11", day: 3, hour: 3, minute: 7, basis},
            {kind: "date", year: 1922, approx: true, uncertain: true, basis},
            after,
            {kind: "before", of: "a", edge: "end", gap: {word: "几天"}, basis},
            {kind: "after", of: "a", basis},
            {kind: "after", of: "a", gap: {min: 0, max: 0, unit: "day"}, basis},
            {kind: "lasts", lasts: {min: 2, unit: "year"}, basis},
            {kind: "age", who: "x", years: {min: 17, max: 18}, basis},
            {kind: "birth", who: "x", basis},
            {kind: "quote", quote: "雪化的时候", basis},
        ];
        for (const statement of all) expect(fromForm(toForm(statement, compiled), compiled, statement.basis)).toEqual({ok: true, statement});
    });

    test("没写好时指出是哪一格", () => {
        const wrong = (part: Partial<WhenForm>) => {
            const result = fromForm({...emptyForm(), ...part}, compiled);
            return result.ok ? null : result.field;
        };
        expect([
            wrong({}),
            wrong({year: "1934", day: "3"}),
            wrong({year: "1934", month: "m11", day: "3", minute: "5"}),
            wrong({kind: "after"}),
            wrong({kind: "after", of: "a", min: "5", max: "3"}),
            wrong({kind: "lasts"}),
            wrong({kind: "age", who: "x", ageMin: "18", ageMax: "17"}),
            wrong({kind: "birth"}),
            wrong({kind: "quote", quote: "  "}),
        ]).toEqual(["year", "day", "clock", "of", "gap", "gap", "age", "who", "quote"]);
    });
});

test("先后与时间对不上：说出排在后面却更早的是谁、早了多久", () => {
    const row = (change: string, lo: number, hi: number): TimelineRow => ({change, placed: true, start: {state: "ok", anchored: true, lo, hi, text: "", basis: {earliest: {refs: [], total: 0}, latest: {refs: [], total: 0}}}});
    const frame = {line: "main", model: {sequence: ["meet", "confess"]}, read: {version: 1, lines: {main: {line: "main", rows: [row("meet", 200, 223), row("confess", 100, 123)], problems: {items: [], statements: {}}}}}} as unknown as Parameters<typeof lateOf>[0];
    for (const [change, partner] of [["meet", "confess"], ["confess", "meet"]] as const) {
        expect(lateOf(frame, {kind: "time-placement-mismatch", change, partner, count: 1, criterion: "range"})).toEqual({early: "confess", after: "meet", lo: 77, hi: 123});
    }
});
