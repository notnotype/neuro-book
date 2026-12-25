/**
 * 时间轴的版面、一天的几遍、对账与世界线轨（docs/specs/plot/timeline-worldlines-ui.md 输出 1、3、4、9、10、32、33）。历法是一年三个
 * 月、每月十天、一天 24 小时的小历法，数得过来。
 */

import {describe, expect, test} from "bun:test";

import {compileCalendar, dayNumbers, DEFAULT_FUZZY} from "@notnotype/nb-time";
import type {Calendar} from "@notnotype/nb-time";
import type {TimelineRow, TimeRepairRow} from "@notnotype/nb-canon/schema";

import type {WindowClose} from "nbook/shared/host";
import {testTextPort} from "nbook/shared/testing/text-port";
import {boundText} from "nbook/shared/use-plugin-text";

import type zhCN from "../../locales/zh-CN.json";
import type {WorldLineSummary} from "../beats/canon-bridge";
import {plotCatalogs} from "../text";
import {guardCalendarDraft, newCalendarDraftSlot} from "./calendar-keep";
import {dayLayout, landingOf} from "./day-layout";
import {flowLayout, MAX_LANES, rowAt, visibleRows} from "./layout";
import type {FlowInput, FlowUnitRow} from "./layout";
import {chainOf, ledgerOf, suggestion} from "./ledger";
import {railLayout} from "./rail-layout";
import {fetchTimeline, linesToRead} from "./read";
import type {TimelineBeat, TimelineRead} from "./read";
import {createTimeText} from "./time-text";

const CALENDAR: Calendar = {
    version: 1, unit: "hour", hoursPerDay: 24, minutesPerHour: 60,
    months: [{id: "a", name: "甲月", days: 10}, {id: "b", name: "乙月", days: 10}, {id: "c", name: "丙月", days: 10}],
    eras: [{id: "old", name: "旧历", start: 1}, {id: "new", name: "新历", start: 101}],
    periods: [{id: "dawn", name: "清晨", from: 5, to: 8}, {id: "night", name: "夜里", from: 20, to: 5}, {id: "late", name: "深夜", from: 23, to: 3}],
};
const compiled = compileCalendar(CALENDAR);
const day = (year: number, month: number, date: number): number => (compiled.monthStart(year, month) + date - 1) * 24;
const beat = (id: string, lo: number, hi = lo + 23, extra: Partial<TimelineBeat> = {}): TimelineBeat => ({id, text: id, written: true, chapters: [], row: null, lo, hi, end: null, inherited: false, ghost: false, together: [], ...extra});
const layout = (beats: readonly TimelineBeat[], extra: Partial<FlowInput> = {}) => flowLayout({compiled, beats, scale: "day", width: 300, measure: () => 60, ...extra});
const units = (rows: ReturnType<typeof layout>["rows"]): readonly FlowUnitRow[] => rows.filter((row) => row.kind === "unit");
const basis = {kind: "author"} as const;

describe("版面", () => {
    test("日刻度一月一行、一天一格；空着的月收成一条写几个月，隔年写几年", () => {
        const {rows, height} = layout([beat("a", day(1, 0, 3)), beat("b", day(1, 2, 1)), beat("c", day(9, 0, 1))]);
        expect(rows.map((row) => (row.kind === "unit" ? `${String(row.year)}/${String(row.month)}` : row.kind === "fold" ? `隔${String(row.count)}${row.unit}` : `年${String(row.year)}`))).toEqual(["年1", "1/0", "隔1month", "1/2", "隔7year", "年9", "9/0"]);
        const [first] = units(rows);
        expect(first!.cells).toHaveLength(10);
        expect(first!.cells.map((cell) => cell.sure)).toEqual([0, 0, 1, 0, 0, 0, 0, 0, 0, 0]);
        expect(first!.labels[0]).toMatchObject({beat: "a", x: 60, stem: 75});
        // 行一条接一条，高度加起来就是总高
        rows.forEach((row, index) => expect(row.y).toBe(index === 0 ? 0 : rows[index - 1]!.y + rows[index - 1]!.height));
        expect(height).toBe(rows.at(-1)!.y + rows.at(-1)!.height);
    });

    test("范围从最早铺到最晚，跨月时接着画、名字只写一次；确定与可能的拍数分开", () => {
        const [one, two] = units(layout([beat("r", day(1, 0, 8), day(1, 1, 2) + 23), beat("x", day(1, 0, 9))]).rows);
        expect(one!.bars).toEqual([{beat: "r", from: 7, to: 9, openStart: false, openEnd: true, kind: "range", lane: 0}]);
        expect(two!.bars).toEqual([{beat: "r", from: 0, to: 1, openStart: true, openEnd: false, kind: "range", lane: 0}]);
        expect([one!.labels.map((label) => label.beat).sort(), two!.labels]).toEqual([["r", "x"], []]);
        expect(one!.cells[8]).toMatchObject({sure: 1, maybe: 1});
    });

    test("跨过零点的时段算在它开始的那一天，不铺到第二天；不是整段的照样铺", () => {
        const night = day(1, 0, 3) + 20;
        const [row] = units(layout([beat("night", night, night + 8)]).rows);
        expect([row!.cells.map((cell) => cell.sure), row!.bars]).toEqual([[0, 0, 1, 0, 0, 0, 0, 0, 0, 0], []]);
        const [loose] = units(layout([beat("loose", night, night + 9)]).rows);
        expect(loose!.bars).toMatchObject([{from: 2, to: 3, kind: "range"}]);
    });

    test("只有一头的范围：画在有界的那一头，另一头敞着", () => {
        const [row] = units(layout([beat("after", day(2, 1, 4), Number.POSITIVE_INFINITY)]).rows);
        expect(row).toMatchObject({year: 2, month: 1, bars: [{from: 3, to: 9, openStart: false, openEnd: true}], labels: [{beat: "after"}]});
        const [before] = units(layout([beat("before", Number.NEGATIVE_INFINITY, day(2, 1, 4))]).rows);
        expect(before).toMatchObject({bars: [{from: 0, to: 3, openStart: true, openEnd: false}], labels: [{beat: "before"}]});
    });

    test("持续的事：一定还在画实线、可能还在画虚线，跨很多年不把空年撑开", () => {
        const lasts = beat("war", day(1, 0, 2), day(1, 0, 2) + 23, {end: {lo: day(1, 0, 6), hi: day(30, 0, 6)}});
        const rows = layout([lasts]).rows;
        expect(units(rows)).toHaveLength(2);
        expect(units(rows)[0]!.bars.map(({kind, from, to, openEnd}) => ({kind, from, to, openEnd}))).toEqual([{kind: "solid", from: 1, to: 5, openEnd: false}, {kind: "dashed", from: 5, to: 9, openEnd: true}]);
        expect(rows.find((row) => row.kind === "fold")).toMatchObject({unit: "year", count: 28, crossing: ["war"]});
    });

    test("一格放不下时写另几拍，选中的那拍总露出来；上千拍也只给看得见的几行", () => {
        const many = Array.from({length: 40}, (_, index) => beat(`m${String(index)}`, day(1, 0, 1)));
        const [row] = units(layout(many, {pinned: "m39", measure: () => 280}).rows);
        expect(row!.labels.length + row!.hidden.length).toBe(40);
        expect(row!.labelLanes).toBe(MAX_LANES + 1);
        expect(row!.hidden).not.toContain("m39");

        const long = Array.from({length: 2000}, (_, index) => beat(`l${String(index)}`, index * 24 * 3));
        const big = layout(long);
        const shown = visibleRows(big.rows, 4000, 4800);
        expect(shown.length).toBeLessThan(30);
        expect(shown[0]!.y).toBeLessThanOrEqual(3600);
        expect(shown.at(-1)!.y + shown.at(-1)!.height).toBeGreaterThanOrEqual(4800);
        expect(rowAt(big.rows, long[1000]!.lo)).toMatchObject({lo: expect.any(Number)});
        expect(rowAt(big.rows, long[1000]!.lo)!.labels.some((label) => label.beat === "l1000")).toBe(true);
    });

    test("名字旁边要写什么随格子宽窄变：量宽时拿到的就是那一行的格宽", () => {
        const asked = new Set<number>();
        const [row] = units(layout([beat("a", day(1, 0, 3))], {measure: (_beat, cellWidth) => (asked.add(cellWidth), 60)}).rows);
        expect([...asked]).toEqual([row!.cellWidth]);
    });

    test("粗一级的刻度：月刻度一年一行、年刻度十年一行、纪刻度一纪一行，同一拍都数得到", () => {
        const beats = [beat("a", day(3, 1, 1)), beat("b", day(120, 0, 1))];
        const months = units(layout(beats, {scale: "month"}).rows);
        expect(months.map((row) => [row.year, row.cells.length, row.cells.findIndex((cell) => cell.sure === 1)])).toEqual([[3, 3, 1], [120, 3, 0]]);
        const years = units(layout(beats, {scale: "year"}).rows);
        expect(years.map((row) => [row.year, row.cells.findIndex((cell) => cell.sure === 1)])).toEqual([[0, 3], [120, 0]]);
        const eras = units(layout(beats, {scale: "era"}).rows);
        expect(eras.map((row) => [row.era, row.cells.reduce((sum, cell) => sum + cell.sure, 0)])).toEqual([[0, 1], [1, 1]]);
        expect(Math.max(...eras.map((row) => row.cells.length))).toBeLessThanOrEqual(36);
    });
});

const ROLLBACK: WorldLineSummary = {id: "r", name: "第二次", parent: "main", fork: "f", type: "rollback", cut: "open", trigger: "fall", back: {min: 8, max: 10, unit: "hour"}, exists: true, unbuildable: null, built: true, resident: true};
const row = (change: string, lo: number, hi: number): TimelineRow => ({change, placed: true, start: {state: "ok", anchored: true, lo, hi, text: "", basis: {earliest: {refs: [], total: 0}, latest: {refs: [], total: 0}}}} as unknown as TimelineRow);
const base = day(5, 0, 6);
const read: TimelineRead = {version: 1, lines: {
    main: {line: "main", rows: [row("open", base + 5, base + 7), row("alarm", base + 12, base + 13), row("fall", base + 14, base + 18)], problems: {items: [], statements: {}}},
    r: {line: "r", rows: [row("open", base + 5, base + 7), row("knock", base + 5, base + 8)], problems: {items: [], statements: {}}},
}};

describe("重来过的一天", () => {
    const input = {compiled, fuzzy: DEFAULT_FUZZY, read, lines: [ROLLBACK], serial: base / 24, wiped: () => ["alarm", "fall"]};
    test("看父线时两遍并排、不划掉；换到回溯线，第一遍里被抹掉的划掉", () => {
        const main = dayLayout({...input, line: "main"})!;
        expect(main.passes.map((pass) => pass.line)).toEqual(["main", "r"]);
        expect(main.shared.map((block) => block.beat)).toEqual(["open"]);
        expect(main.passes[0]!.blocks.map((block) => [block.beat, block.wiped])).toEqual([["alarm", false], ["fall", false]]);
        const second = dayLayout({...input, line: "r"})!;
        expect(second.passes[0]!.blocks.map((block) => block.wiped)).toEqual([true, true]);
        expect(second.passes[1]!.blocks.map((block) => [block.beat, block.from, block.to, block.wiped])).toEqual([["knock", 5, 9, false]]);
        expect(second.loops).toEqual([{line: "r", from: 19, landing: {from: 4, to: 11, lo: base + 4, hi: base + 10}}]);
    });
    test("没有重来过的一天只有一栏；重叠的拍并排，深夜套在夜里里面", () => {
        const plain = dayLayout({...input, lines: [], line: "main", serial: base / 24})!;
        expect(plain.passes).toHaveLength(1);
        expect(plain.shared).toEqual([]);
        const crowded: TimelineRead = {version: 1, lines: {main: {line: "main", rows: [row("a", base + 21, base + 26), row("b", base + 23, base + 26), row("c", base + 6, base + 6)], problems: {items: [], statements: {}}}}};
        const night = dayLayout({...input, lines: [], read: crowded, line: "main"})!;
        expect(night.passes[0]!.blocks.map(({beat, lane, lanes}) => ({beat, lane, lanes}))).toEqual([{beat: "c", lane: 0, lanes: 1}, {beat: "a", lane: 0, lanes: 2}, {beat: "b", lane: 1, lanes: 2}]);
        expect(night.lastHour).toBeGreaterThan(24);
        expect(night.periods.filter((period) => period.from >= 20).map((period) => [period.name, period.nested])).toEqual([["夜里", false], ["深夜", true]]);
    });
    test("算不出落在哪里时不画回折线", () => {
        expect(landingOf(compiled, DEFAULT_FUZZY, {lo: base, hi: base}, {word: "没有的词"})).toBeNull();
        expect(landingOf(compiled, DEFAULT_FUZZY, null, {min: 1, max: 1, unit: "hour"})).toBeNull();
    });
});

describe("对账", () => {
    const repair = (change: string, statement: TimeRepairRow["statement"], value: TimeRepairRow["repair"]): TimeRepairRow => ({key: change, change, title: change, statement, repair: value});
    const said = repair("note", {kind: "after", of: "taken", gap: {min: 50, max: 50, unit: "day"}, quote: "整整五十天", basis}, {kind: "gap", unit: "day", min: 28, max: 29});
    test("间隔改成离原话最近的可行数，原话与依据留着；两把尺之间撕开的正是差的那段", () => {
        expect(suggestion(said, compiled, DEFAULT_FUZZY)).toEqual({kind: "after", of: "taken", gap: {min: 29, max: 29, unit: "day"}, quote: "整整五十天", basis});
        const ledger = ledgerOf(said, compiled, DEFAULT_FUZZY)!;
        expect(ledger.tear).toEqual({lo: ledger.allowed.hi!, hi: ledger.said.lo});
        expect((ledger.said.lo - ledger.allowed.hi!) / 24).toBe(21);
    });
    test("日期按原来的精度改到最近的一天；只改这句没用的不给办法", () => {
        const date = repair("knock", {kind: "date", year: 5, month: "a", day: 9, basis}, {kind: "date", lo: day(5, 1, 1), hi: day(5, 1, 3) + 23, text: ""});
        expect(suggestion(date, compiled, DEFAULT_FUZZY)).toMatchObject({kind: "date", month: "b", day: 1});
        expect(ledgerOf(date, compiled, DEFAULT_FUZZY)).toMatchObject({kind: "date", tear: {lo: day(5, 0, 9) + 23, hi: day(5, 1, 1)}});
        expect(suggestion(repair("x", said.statement, {kind: "none"}), compiled, DEFAULT_FUZZY)).toBeNull();
        expect(suggestion(repair("y", {kind: "age", who: "e", years: {min: 14, max: 14}, basis}, {kind: "age", min: 16, max: 17}), compiled, DEFAULT_FUZZY)).toMatchObject({years: {min: 16, max: 16}});
    });
    test("一圈从写着日期的那句出发，首尾相接", () => {
        const rows = [said, repair("note", {kind: "before", of: "knock", gap: {min: 0, max: 12, unit: "hour"}, basis}, {kind: "none"}), repair("knock", {kind: "date", year: 5, month: "a", day: 9, basis}, {kind: "none"})];
        expect(chainOf(rows).map((item) => [item.change, item.statement.kind])).toEqual([["knock", "date"], ["note", "before"], ["note", "after"]]);
    });
});

describe("世界线轨与读取", () => {
    test("子线从切口引出、排在各自的一行，回溯从触发处绕回来；拍太密只留关键的点", () => {
        const main = ["a", "open", "alarm", "fall", "end"].map((id) => ({id, written: true}));
        const own = (line: string) => (line === "main" ? main : [{id: "knock", written: false}]);
        const rail = railLayout({lines: [ROLLBACK], own, width: 500, selected: null});
        expect(rail.rows).toBe(2);
        expect(rail.lines[1]).toMatchObject({id: "r", row: 1, branch: {parentRow: 0, x: 39}, loop: {row: 0, from: 91, to: 39}, dots: [{beat: "knock", x: 65, written: false}]});
        const dense = railLayout({lines: [ROLLBACK], own: (line) => (line === "main" ? Array.from({length: 1000}, (_, index) => ({id: index === 3 ? "open" : index === 9 ? "fall" : `b${String(index)}`, written: true})) : []), width: 500, selected: "b700"});
        expect(dense.lines[0]!.dots.map((dot) => dot.beat)).toEqual(["open", "fall", "b700"]);
    });
    test("看回溯线时连父线与同辈一起读；分页接起来，读的中途换了版本就重读", async () => {
        expect(linesToRead([ROLLBACK, {...ROLLBACK, id: "r2"}], "r")).toEqual(["r", "main", "r2"]);
        expect(linesToRead([ROLLBACK], "main")).toEqual(["main", "r"]);
        let calls = 0;
        const canonRead = async (_method: string, input: {readonly line: string; readonly cursor?: string}) => {
            calls += 1;
            const version = calls <= 2 ? calls : 9;
            return {ok: true, value: {version, line: input.line, total: 2, items: [row(`${input.line}${input.cursor ?? ""}`, 0, 0)], ...(input.cursor === undefined && calls > 2 ? {cursor: "2", problems: {items: [], statements: {}}} : {problems: {items: [], statements: {}}})}};
        };
        const read = await fetchTimeline({canonRead} as never, {lines: ["main", "r"], who: []});
        expect(read).toMatchObject({ok: true, value: {version: 9}});
        if (read.ok) expect(read.value.lines.main!.rows.map((item) => item.change)).toEqual(["main", "main2"]);
    });
});

describe("写日期", () => {
    const dayOne = {era: "new", year: 1, month: "a", day: 1} as const;
    const words = createTimeText({compiled, dayOne, fuzzy: DEFAULT_FUZZY, t: boundText<typeof zhCN>(testTextPort("zh-CN", {"nbook.plot": plotCatalogs}), "nbook.plot"), beat: () => null, person: () => null});

    test("几天的范围停在夜里结束的那一刻：按历法写与写第 N 天是同一天", () => {
        // 甲月 2 日夜里到 4 日夜里：夜里到次日 5 点
        const [lo, hi] = [day(101, 0, 2) + 20, day(101, 0, 5) + 4];
        expect(words.range(lo, hi, "date", true)).toBe("甲月 2 到 4 日");
        expect(words.range(lo, hi, "n")).toBe("第 2 到 4 天");
        expect(dayNumbers(compiled, dayOne, lo, hi)).toMatchObject({first: 2, last: 4});
        expect(words.range(lo, hi + 1, "date", true)).toBe("甲月 2 到 5 日");
        expect(words.range(day(101, 0, 9) + 20, day(101, 1, 2) + 4, "date", true)).toBe("甲月 9 日 到 乙月 1 日");
        expect(words.range(Number.NEGATIVE_INFINITY, hi, "date", true)).toContain("4 日");
        // 单独一个夜里照旧写时段；第一天里开始、收在当天夜里的不写成两天
        expect(words.range(day(101, 0, 2) + 20, day(101, 0, 3) + 4, "date", true)).toBe("甲月 2 日 夜里");
        expect(words.range(day(101, 0, 2), day(101, 0, 3) + 4, "date", true)).toBe("甲月 2 日");
    });
});

describe("没存的历法草稿", () => {
    const leave = (page: EventTarget): boolean => !page.dispatchEvent(new Event("beforeunload", {cancelable: true}));

    test("有草稿时刷新先问、没有不问；桌面壳关窗先不关并把草稿翻出来，都同意了以后不再问第二次", async () => {
        const [slot, page] = [newCalendarDraftSlot(), new EventTarget()];
        const asked: Parameters<WindowClose["participate"]>[0][] = [];
        let agreed = false;
        let revealed = 0;
        const stop = guardCalendarDraft(slot, page, {agreed: () => agreed, participate: (participant) => (asked.push(participant), () => void asked.pop())}, () => void (revealed += 1));
        const close = () => asked[0]!({reason: "window", signal: new AbortController().signal} as never);
        expect(leave(page)).toBe(false);
        expect(await close()).toBe("allow");

        slot.draft = {};
        expect(leave(page)).toBe(true);
        expect(await close()).toBe("deny");
        expect([slot.asking, revealed]).toEqual([true, 1]);
        agreed = true;
        expect(leave(page)).toBe(false);

        agreed = false;
        stop();
        expect(leave(page)).toBe(false);
        expect(asked).toEqual([]);
    });
});
