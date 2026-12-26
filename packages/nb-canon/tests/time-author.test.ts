import {rm} from "node:fs/promises";

import {describe, expect, test} from "bun:test";
import {compileCalendar, GREGORIAN, type Calendar, type Statement} from "@notnotype/nb-time";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {buildRegistry, type Entry, type StoryChange, type StoryChangeDraft} from "../src/index";
import type {ServiceEvent, WorldService} from "../src/node/index";
import {openTestService} from "./fixtures/service";
import {chapter, PERSON, written, type Placed} from "./fixtures/world";

const author = {kind: "author"} as const;
const person = (id: string, name: string): Entry => ({id, type: "人物", parent: null, folder: "", order: 0, init: {name, aliases: [], summary: "", text: [], data: {}}});
const on = (month: number, day: number, year = 2025): Statement => ({kind: "date", year, month: `m${String(month)}`, day, basis: author});
const after = (of: string, days: number, quote?: string): Statement => ({kind: "after", of, gap: {min: days, max: days, unit: "day"}, basis: author, ...(quote === undefined ? {} : {quote})});

/** 起一个服务、按顺序写几拍；`$名` 换成那一拍的 id。 */
async function open(name: string, run: (service: WorldService, put: (beats: Record<string, readonly [Placed, readonly Statement[], Partial<StoryChangeDraft>?]>) => Promise<Record<string, string>>) => Promise<void>) {
    const root = await createTestTmpRoot("nb-canon-time-author", name);
    const service = await openTestService(root, {texts: new Map([["ch1", "一"], ["ch2", "二"]]), chapters: ["ch1", "ch2"], registry: buildRegistry([PERSON])});
    let sequence = 0;
    try {
        await run(service, async (beats) => {
            sequence += 1;
            const result = await service.publish({requestId: `r${String(sequence)}`, by: author, what: "edit", title: "写", baseVersion: service.world.version, puts: Object.entries(beats).map(([key, [at, when, extra]]) => ({ref: {kind: "change" as const, id: `tmp:${key}`}, after: written(`tmp:${key}`, at, [], {text: key, when: when as StoryChangeDraft["when"], ...extra})}))});
            if (!result.ok) throw new Error(JSON.stringify(result.failure));
            return Object.fromEntries(Object.keys(beats).map((key) => [key, result.ids[`tmp:${key}`]!]));
        });
    } finally {
        await service.stop();
        await rm(root, {recursive: true, force: true});
    }
}
const good = <T>(value: T | string): T => {
    if (typeof value === "string") throw new Error(value);
    return value;
};

describe("canon.time 输出 8：历法的查询给出完整历法", () => {
    test("完整历法（每日小时数、闰年、时段）、第 1 天与来源随设置变；换了设置发一次 inputChanged，内容没变不发", async () => {
        await open("calendar", async (service) => {
            const events: ServiceEvent[] = [];
            service.subscribe((event) => events.push(event));
            const read = () => good(service.time({kind: "calendar"})).answer as {readonly calendar: Calendar; readonly source: string; readonly dayOne?: unknown};
            expect([read().calendar, read().source, read().dayOne]).toEqual([GREGORIAN, "builtin", undefined]);
            const royal: Calendar = {version: 2, unit: "hour", hoursPerDay: 12, minutesPerHour: 60, months: [{id: "frost", name: "霜月", days: 30}], leap: [{every: 4, months: {frost: 31}}], periods: [{id: "late", name: "深夜", from: 10, to: 2}]};
            await service.setTime({calendar: royal, dayOne: {year: 5, month: "frost", day: 2}});
            expect(read()).toMatchObject({calendar: royal, source: "settings", dayOne: {year: 5, month: "frost", day: 2}});
            await service.setTime({calendar: royal, dayOne: {year: 5, month: "frost", day: 2}});
            expect(events).toEqual([{kind: "inputChanged", what: "time"}]);
            await service.setTime({calendar: {...royal, months: []}, dayOne: {year: 5, month: "frost", day: 2}});
            expect(read()).toMatchObject({calendar: royal, source: "previous"});
            expect(events).toHaveLength(2);
        });
    });
});

describe("canon.time 输出 21：整条线的时间", () => {
    test("按先后分页给每一拍的起止、第几天、岁数与涉及的待处理；待处理只在第一页；无穷的一端是 null；点名两件出生事件的人得 ambiguous", async () => {
        await open("timeline", async (service, put) => {
            const people = await service.publish({requestId: "p", by: author, what: "edit", title: "人", baseVersion: 0, puts: [{ref: {kind: "entry", id: "tmp:x"}, after: person("tmp:x", "星瑕")}, {ref: {kind: "entry", id: "tmp:y"}, after: person("tmp:y", "双生")}]});
            if (!people.ok) throw new Error("people");
            const [x, y] = [people.ids["tmp:x"]!, people.ids["tmp:y"]!];
            await service.setTime({dayOne: {year: 2025, month: "m3", day: 1}});
            const ids = await put({
                born: [{kind: "prehistory", order: 1}, [{kind: "birth", who: x, basis: author}, on(3, 1, 2005)]],
                twin1: [{kind: "prehistory", order: 2}, [{kind: "birth", who: y, basis: author}]],
                twin2: [{kind: "prehistory", order: 3}, [{kind: "birth", who: y, basis: author}]],
                trip: [chapter("ch1", 10), [on(3, 3), {kind: "lasts", lasts: {min: 2, max: 2, unit: "day"}, basis: author}]],
                later: [chapter("ch1", 20), [{kind: "after", of: "tmp:trip", basis: author}]],
                clash: [chapter("ch2", 0), [on(3, 5), on(3, 9)]],
                plain: [chapter("ch2", 10), []],
            });
            const first = good(service.timeline({who: [x, y]}, undefined, 4));
            const second = good(service.timeline({who: [x, y]}, first.cursor, 4));
            expect([first.total, second.cursor, second.problems]).toEqual([7, undefined, undefined]);
            const rows = new Map([...first.items, ...second.items].map((row) => [row.change, row]));
            expect([...rows.keys()]).toEqual([ids.born!, ids.twin1!, ids.twin2!, ids.trip!, ids.later!, ids.clash!, ids.plain!]);
            expect(rows.get(ids.trip!)).toMatchObject({placed: true, start: {state: "ok", anchored: true, text: "公元2025年3月3日", days: {first: 3, last: 3}}, end: {days: {first: 5, last: 5}}, ages: {[x]: {kind: "years", min: 20, max: 20}, [y]: {kind: "ambiguous"}}});
            expect(rows.get(ids.later!)!.start).toMatchObject({state: "ok", hi: null, days: {first: 3, last: null}});
            expect(rows.get(ids.plain!)!.start).toEqual({state: "unconstrained"});
            const clash = rows.get(ids.clash!)!;
            expect(clash.start.state).toBe("conflict");
            const item = first.problems!.items[clash.problems![0]!]!;
            expect(item.kind).toBe("time-conflict");
            expect(Object.values(first.problems!.statements).map((info) => [info.change, info.title, info.statement.kind])).toEqual([[ids.clash!, "clash", "date"], [ids.clash!, "clash", "date"]]);
            // 换一个问法不能接着旧游标翻。
            expect(service.timeline({who: [x]}, first.cursor, 4)).toBe("cursor-stale");
            expect(service.timeline({line: "nowhere"})).toBe("line-not-found");
        });
    });
});

describe("canon.time 输出 22、23：改一条说法会怎样、改成多少解得开", () => {
    test("照试算的结果改完就不打架；预览不写世界，说法不合规则时给问题", async () => {
        await open("repair", async (service, put) => {
            const {a, b} = await put({a: [chapter("ch1", 0), [on(3, 1)]], b: [chapter("ch1", 10), [{kind: "after", of: "tmp:a", gap: {min: 3, max: 3, unit: "day"}, quote: "三天后", basis: author}, on(3, 10)]]}) as {a: string; b: string};
            const conflict = good(service.timeline()).problems!.items[0]!;
            if (conflict.kind !== "time-conflict") throw new Error("conflict expected");
            const repairs = good(service.timeRepairs({statements: conflict.statements})).items;
            expect(repairs).toHaveLength(3);
            const gap = repairs.find((row) => row.statement.kind === "after")!;
            expect([gap.change, gap.statement.quote, gap.repair]).toEqual([b, "三天后", {kind: "gap", unit: "day", min: 9, max: 9}]);
            expect(repairs.find((row) => row.change === a)!.repair).toMatchObject({kind: "date", text: "公元2025年3月7日"});
            const version = service.world.version;
            expect(good(service.previewWhen({change: b, when: [after(a, 9), on(3, 10)]}))).toMatchObject({ok: true, start: {state: "ok", text: "公元2025年3月10日"}, added: {items: []}, removed: {items: [conflict]}, remaining: {items: []}});
            expect(good(service.previewWhen({change: b, when: [after(a, 4), on(3, 10)]}))).toMatchObject({ok: true, start: {state: "conflict"}, remaining: {items: [{kind: "time-conflict"}]}});
            expect(good(service.previewWhen({change: b, when: [after("c404", 4)]}))).toMatchObject({ok: false, problems: [{index: 0, code: "invalid-time"}]});
            expect(service.previewWhen({change: "c404", when: []})).toBe("not-found");
            expect([service.world.version, good(service.timeline()).problems!.items]).toEqual([version, [conflict]]);
        });
    });

    test("回溯线：改父线上触发处的时间，子线的预览按改后的父线重算回溯到的那一刻", async () => {
        await open("repair-rollback", async (service, put) => {
            const base = await put({cut: [chapter("ch1", 0), [on(3, 1)]], trigger: [chapter("ch1", 20), [on(3, 10)]]});
            const forked = await service.publish({requestId: "fork", by: author, what: "edit", title: "回溯", baseVersion: service.world.version, puts: [
                {ref: {kind: "change", id: "tmp:f"}, after: written("tmp:f", chapter("ch1", 30), [], {nature: "fork", text: "回溯", fork: {line: "tmp:r", name: "第二遍", parent: "main", cut: base.cut!, trigger: base.trigger!, back: {min: 1, max: 1, unit: "day"}, type: "rollback"}} as never)},
                {ref: {kind: "change", id: "tmp:own"}, after: written("tmp:own", {kind: "chapter", chapter: "ch1", key: 40, line: "tmp:r"}, [], {text: "重来", when: [on(3, 9)]})},
            ]});
            if (!forked.ok) throw new Error(JSON.stringify(forked.failure));
            const [line, own] = [forked.ids["tmp:r"]!, forked.ids["tmp:own"]!];
            expect(service.lines().lines).toMatchObject([{id: line, back: {min: 1, max: 1, unit: "day"}, trigger: base.trigger}]);
            // 分叉记录不是一拍，不在时间轴里。
            expect(good(service.timeline({line})).items.map((row) => row.change)).toEqual([base.cut!, own]);
            const moved = {...structuredClone(service.world.data.changes.get(base.trigger!)!), when: [on(3, 20)]} as StoryChange;
            expect(good(service.previewWhen({change: own, when: [on(3, 9)], line}))).toMatchObject({ok: true, remaining: {items: []}});
            const result = await service.publish({requestId: "move", by: author, what: "edit", title: "挪", baseVersion: service.world.version, puts: [{ref: {kind: "change", id: moved.id}, after: moved}]});
            expect(result.ok).toBe(true);
            expect(good(service.previewWhen({change: own, when: [on(3, 9)], line}))).toMatchObject({ok: true, remaining: {items: [{kind: "time-conflict"}]}});
        });
    });
});

describe("canon.time 输出 24：换一份历法会怎样", () => {
    test("改短月份：列出会落空的说法与原话，不保存；不合法的历法、词表与第 1 天各指明是哪一项", async () => {
        await open("preview-time", async (service, put) => {
            const {late} = await put({early: [chapter("ch1", 0), [on(3, 5)]], late: [chapter("ch1", 10), [{...on(3, 31), quote: "三月的最后一天"} as Statement]]});
            const short: Calendar = {...GREGORIAN, months: GREGORIAN.months.map((month) => (month.id === "m3" ? {...month, days: 20} : month))};
            const preview = service.previewTime({calendar: short});
            if (!preview.ok) throw new Error("valid calendar expected");
            expect(preview.lines.map((line) => [line.line, line.added.items.map((item) => [item.kind, "change" in item ? item.change : ""])])).toEqual([["main", [["time-invalid", late!]]]]);
            expect(Object.values(preview.lines[0]!.added.statements)[0]).toMatchObject({change: late!, title: "late", statement: {quote: "三月的最后一天"}});
            expect(good(service.timeline()).problems!.items).toEqual([]);
            expect(service.previewTime({calendar: GREGORIAN})).toMatchObject({ok: true, lines: []});
            expect(service.previewTime({calendar: {...short, months: [], leap: []}})).toMatchObject({ok: false, problems: [{setting: "calendar"}]});
            expect(service.previewTime({calendar: short, dayOne: {year: 2025, month: "m3", day: 25}, fuzzy: {words: {片刻: {min: 9, max: 1, unit: "minute"}}}})).toMatchObject({ok: false, problems: [{setting: "dayOne"}, {setting: "fuzzy"}]});
            expect(compileCalendar(short).monthDays(2025)[2]).toBe(20);
        });
    });

    test("换成没有纪年的公历：写着纪年的说法全部列出来，原因是没有这个纪；没写纪年的不受影响", async () => {
        const royal: Calendar = {...GREGORIAN, eras: [{id: "royal", name: "王历", start: 1}, {id: "star", name: "星纪", start: 601}]};
        await open("preview-eras", async (service, put) => {
            await service.setTime({calendar: royal});
            const dated = (era: string, year: number): Statement => ({kind: "date", era, year, month: "m3", day: 5, basis: {kind: "author"}});
            const {old, young} = await put({old: [chapter("ch1", 0), [dated("royal", 12)]], young: [chapter("ch1", 10), [dated("star", 21)]], plain: [chapter("ch1", 20), [on(3, 9)]]});
            const preview = service.previewTime({calendar: GREGORIAN});
            if (!preview.ok) throw new Error("valid calendar expected");
            expect(preview.lines.flatMap((line) => line.added.items.map((item) => [item.kind, "change" in item ? item.change : "", "reason" in item ? item.reason : ""])).sort()).toEqual([["time-invalid", old!, "era-missing"], ["time-invalid", young!, "era-missing"]].sort());
        });
    });
});
