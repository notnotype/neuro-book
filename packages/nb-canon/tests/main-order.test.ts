/**
 * 讲述主序与读取位置的换算（docs/specs/canon/model.md 输出 43、44，验收场景 12）。场景走真实的引擎读值；主序的选取、分类与各章
 * 开头末尾另用暴力枚举核对：n 个讲述的全部子序列里取最长不降的，再按 Spec 的并列规则挑一串。
 */

import {describe, expect, test} from "bun:test";
import fc from "fast-check";

import {createIncrementalEngine} from "../src/engine/incremental";
import {createReferenceEngine} from "../src/engine/reference";
import type {Engine} from "../src/engine/types";
import {ChapterOrder, INITIAL_RANK, type Rank, type StoryChange, type Telling} from "../src/index";
import {timeGroups} from "../src/order/groups";
import {mainOrder} from "../src/order/main-order";
import {add, chapter, end, keyAt, set, start, WorldBuilder} from "./fixtures/world";

const ENGINES: ReadonlyArray<[string, (inputs: Parameters<typeof createIncrementalEngine>[0]) => Engine]> = [
    ["参照实现", createReferenceEngine],
    ["增量引擎", createIncrementalEngine],
];

const panel = (engine: Engine, position: Parameters<Engine["entry"]>[1]) => {
    const view = engine.entry("xia", position, "actual");
    if (view === null || typeof view === "string") throw new Error(`no view: ${String(view)}`);
    return {存款: view.namespaces.panel!.fields.存款!.value, 状态: view.namespaces.character!.fields.状态!.value};
};

const tell = (id: string, chapterId: string, order: number): Telling => ({id, source: "outline", chapter: chapterId, order, anchor: "测试"});

/** 星瑕：第 n 章讲 `b<n>`（存款加 1，n 从 2 到 24）；楔子 `fall`（坠落，键在全书最后）第 1 章先讲一遍（预叙），第 25 章又讲一遍。 */
function wedge(): WorldBuilder {
    const world = new WorldBuilder().entry("xia", "星瑕", {panel: {存款: 0}, character: {状态: null}});
    world.chapters = Array.from({length: 25}, (_, index) => `ch${String(index + 1)}`);
    for (let n = 2; n <= 24; n += 1) world.change(`b${String(n)}`, chapter(`ch${String(n)}`, 10), [add("xia", "panel.存款", 1)]);
    world.change("fall", chapter("ch25", 10), [set("xia", "character.状态", "坠落后")], {told: [tell("t-fall-ch1", "ch1", 1), tell("t-fall-ch25", "ch25", 1)]});
    return world;
}

describe.each(ENGINES)("canon.model 验收场景 12：楔子与讲述主序（%s）", (_name, create) => {
    test("楔子是预叙：第 1 到 24 章末尾读不到坠落，第 25 章末尾读得到；第 1 章只有楔子时末尾是初值", () => {
        const engine = create(wedge().inputs());
        expect(panel(engine, end("ch1"))).toEqual({存款: 0, 状态: null});
        expect(panel(engine, end("ch2"))).toEqual({存款: 1, 状态: null});
        expect(panel(engine, end("ch24"))).toEqual({存款: 23, 状态: null});
        expect(panel(engine, end("ch25"))).toEqual({存款: 23, 状态: "坠落后"});
        // 第 25 章开头：本章主序讲述所讲的变更里最早的一条之前，也就是坠落之前。
        expect(panel(engine, start("ch25"))).toEqual({存款: 23, 状态: null});
    });

    test("读“坠落之前”与“之后”只差坠落那一条的补丁", () => {
        const engine = create(wedge().inputs());
        expect(panel(engine, {kind: "before", change: "fall"})).toEqual({存款: 23, 状态: null});
        expect(panel(engine, {kind: "after", change: "fall"})).toEqual({存款: 23, 状态: "坠落后"});
    });

    test("第 10 章插一段讲第 3 章旧事的讲述是补叙：第 10 章开头与末尾都不倒回去", () => {
        const world = wedge();
        const b3 = world.changes.get("b3")!;
        world.changes.set("b3", {...b3, told: [...b3.told, tell("t-b3-ch10", "ch10", 2)]});
        const engine = create(world.inputs());
        expect(panel(engine, start("ch10"))).toEqual({存款: 8, 状态: null});
        expect(panel(engine, end("ch10"))).toEqual({存款: 9, 状态: null});
        expect(panel(engine, end("ch11"))).toEqual({存款: 10, 状态: null});
    });

    test("把第 25 章挪到第 1 章之后：没有任何变更的键变，换算点跟着新章序算", () => {
        const world = wedge();
        const keysBefore = [...world.changes.values()].map((change) => [change.id, change.at]);
        world.chapters = ["ch1", "ch25", ...world.chapters.filter((id) => id !== "ch1" && id !== "ch25")];
        expect([...world.changes.values()].map((change) => [change.id, change.at])).toEqual(keysBefore);
        const engine = create(world.inputs());
        // 坠落的两次讲述都不在主序上（它比后面各章的拍都晚），第 25 章（现在是第 2 章）末尾仍是初值，第 2 章末尾只有 b2。
        expect(panel(engine, end("ch25"))).toEqual({存款: 0, 状态: null});
        expect(panel(engine, end("ch2"))).toEqual({存款: 1, 状态: null});
        expect(panel(engine, end("ch24"))).toEqual({存款: 23, 状态: null});
    });

    test("章不在章序里是 chapter-not-found，某一拍之前不存在的变更是 position-invalid", () => {
        const engine = create(wedge().inputs());
        expect(engine.entry("xia", end("ch99"), "actual")).toBe("chapter-not-found");
        expect(engine.entry("xia", {kind: "before", change: "nope"}, "actual")).toBe("position-invalid");
    });
});

function changeOf(id: string, key: string, told: Telling[], extra: Partial<StoryChange> = {}): StoryChange {
    return {id, text: id, booked: true, at: key, told, involves: [], patches: [], status: "active", by: {kind: "author"}, ...extra};
}

describe("canon.model 输出 43：讲述主序的选取与分类", () => {
    const chapters = new ChapterOrder(["ch1", "ch2", "ch3"]);
    const simultaneous = (of: string) => [{kind: "after" as const, of, gap: {min: 0, max: 0, unit: "day" as const}, basis: {kind: "author" as const}}];

    test("叙述拍与普通拍一样进主序", () => {
        const changes = new Map([
            changeOf("c1", keyAt(1, 10), [tell("t1", "ch1", 1)]),
            changeOf("n1", keyAt(1, 20), [tell("tn", "ch1", 2)], {nature: "narration", text: "一句预言"}),
            changeOf("c2", keyAt(1, 30), [tell("t2", "ch1", 3)]),
        ].map((change) => [change.id, change]));
        const order = mainOrder(changes, chapters, timeGroups(changes));
        expect(order.main).toEqual(["t1", "tn", "t2"]);
        expect(order.classify("tn")).toBe("main");
    });

    test("同一同时组的两拍算同一个先后（取组里键最小的）：讲述主序因此不同", () => {
        const make = (grouped: boolean) => {
            const changes = new Map([
                changeOf("z", keyAt(1, 20), [tell("tz", "ch1", 1)]),
                changeOf("y", keyAt(1, 30), [tell("ty", "ch2", 1)], grouped ? {when: simultaneous("x")} : {}),
                changeOf("x", keyAt(1, 10), [tell("tx", "ch3", 1)]),
            ].map((change) => [change.id, change]));
            return mainOrder(changes, chapters, timeGroups(changes));
        };
        // 不是同时：z、y 键递增是最长的一串，x 讲得比 y 早，是补叙。
        const apart = make(false);
        expect(apart.main).toEqual(["tz", "ty"]);
        expect(apart.classify("tx")).toBe("flashback");
        // y 与 x 同时：y 取组里最小的键，讲述 y、x 的先后相同，成为最长的一串；z 在它们之前、前面没有主序讲述，是预叙。
        const together = make(true);
        expect(together.main).toEqual(["ty", "tx"]);
        expect(together.classify("tz")).toBe("foreshadow");
    });

    test("跨章讲时章末点取所讲变更自己的键：同时组里键较大的那一拍讲在前面时，章末不取组的最小键", () => {
        const changes = new Map([
            changeOf("x", keyAt(1, 10), [tell("tx", "ch2", 1)]),
            changeOf("y", keyAt(1, 30), [tell("ty", "ch1", 1)], {when: [{kind: "after", of: "x", gap: {min: 0, max: 0, unit: "day"}, basis: {kind: "author"}}]}),
        ].map((change) => [change.id, change]));
        const order = mainOrder(changes, chapters, timeGroups(changes));
        // 比较用的先后相同（都是 x 的键），两条都在主序上；第 1 章末尾是 y 自己的键（不是组的最小键）。
        expect(order.main).toEqual(["ty", "tx"]);
        expect(order.resolve({kind: "chapter", chapter: "ch1", edge: "end"})).toEqual([keyAt(1, 30), "y", 1, ""]);
    });
});

/** 暴力枚举的参照：不读被测代码里的任何一个函数，只按 Spec 文字算。 */
interface Candidate {
    readonly telling: string;
    readonly change: string;
    readonly chapter: number;
    readonly key: string;
    readonly value: readonly [string, string];
    /** 读取位置的讲述：`start` 或 `end`；候选讲述没有。 */
    readonly edge?: "start" | "end";
}

function compareValue(a: readonly [string, string], b: readonly [string, string]): number {
    if (a[0] !== b[0]) return a[0] < b[0] ? -1 : 1;
    const x = Number(a[1].slice(1));
    const y = Number(b[1].slice(1));
    return x - y;
}

function oracle(changes: readonly StoryChange[], chapterCount: number) {
    const live = changes.filter((change) => change.at !== undefined && change.status === "active" && change.certainty !== "idea");
    // 同时组：有先后、不是 undone 的变更按“同时”连成的连通分量，取组里最小的 [键, id] 为比较值。
    const connected = changes.filter((change) => change.at !== undefined && change.status !== "undone");
    const parent = new Map(connected.map((change) => [change.id, change.id]));
    const find = (id: string): string => (parent.get(id) === id ? id : find(parent.get(id)!));
    for (const change of connected) {
        for (const statement of change.when ?? []) if (statement.kind === "after" && parent.has(statement.of)) parent.set(find(change.id), find(statement.of));
    }
    const smallest = new Map<string, readonly [string, string]>();
    for (const change of connected) {
        const root = find(change.id);
        const own: readonly [string, string] = [change.at!, change.id];
        const known = smallest.get(root);
        if (known === undefined || compareValue(own, known) < 0) smallest.set(root, own);
    }
    const valueOf = (change: StoryChange): readonly [string, string] => (parent.has(change.id) ? smallest.get(find(change.id))! : [change.at!, change.id]);

    const list: Candidate[] = [];
    for (const change of live) for (const telling of change.told) list.push({telling: telling.id, change: change.id, chapter: Number(telling.chapter!.slice(2)) - 1, key: change.at!, value: valueOf(change), ...(telling.edge === undefined ? {} : {edge: telling.edge})});
    // 讲述顺序：章序、章里第几、讲述 id（这里的 id 都带同样前缀，按数值部分比）。
    const order = new Map(changes.flatMap((change) => change.told.map((telling) => [telling.id, telling.order ?? 0] as const)));
    list.sort((a, b) => a.chapter - b.chapter || order.get(a.telling)! - order.get(b.telling)! || Number(a.telling.slice(1)) - Number(b.telling.slice(1)));

    // 最长的不降串只在候选讲述里选；读取位置的讲述不参与（按下面的“并入”逐条看）。
    const candidates = list.map((_, index) => index).filter((index) => list[index]!.edge === undefined);
    // 全部子序列里最长的不降串；几串一样长时从结尾往前逐条比，较小的优先，相同时较晚的优先。
    let best: number[] = [];
    const better = (a: number[], b: number[]): boolean => {
        if (a.length !== b.length) return a.length > b.length;
        for (let back = 1; back <= a.length; back += 1) {
            const x = a[a.length - back]!;
            const y = b[b.length - back]!;
            if (x === y) continue;
            const compared = compareValue(list[x]!.value, list[y]!.value);
            return compared !== 0 ? compared < 0 : x > y;
        }
        return false;
    };
    for (let mask = 0; mask < 2 ** candidates.length; mask += 1) {
        const picked = candidates.filter((_, index) => (mask >> index) & 1);
        if (picked.some((index, at) => at > 0 && compareValue(list[picked[at - 1]!]!.value, list[index]!.value) > 0)) continue;
        if (better(picked, best)) best = picked;
    }
    const main = new Set(best);
    const classes = new Map<string, "main" | "flashback" | "foreshadow" | "merged" | "unmerged">();
    // 按讲述顺序逐条看：`last` 是前面最近的主序候选讲述（补叙、预叙用），`lastAny` 还含先并入的读取位置讲述（并入用）。
    let last: Candidate | undefined;
    let lastAny: Candidate | undefined;
    const merged = new Set<number>();
    for (const [index, candidate] of list.entries()) {
        if (candidate.edge !== undefined) {
            if (lastAny === undefined || compareValue(lastAny.value, candidate.value) <= 0) {
                merged.add(index);
                classes.set(candidate.telling, "merged");
                lastAny = candidate;
            } else classes.set(candidate.telling, "unmerged");
        } else if (main.has(index)) {
            classes.set(candidate.telling, "main");
            last = candidate;
            lastAny = candidate;
        } else classes.set(candidate.telling, last !== undefined && compareValue(candidate.value, last.value) < 0 ? "flashback" : "foreshadow");
    }

    // 各章末尾与开头。
    const own = (candidate: Candidate): readonly [string, string] => [candidate.key, candidate.change];
    const ends: Rank[] = [];
    const starts: Rank[] = [];
    let latest: readonly [string, string] | undefined;
    for (let chapterIndex = 0; chapterIndex < chapterCount; chapterIndex += 1) {
        // 末尾看主序与并入的读取位置讲述；开头第一项只看主序上的候选讲述，第三项只看并入的 `start` 讲述。
        const here = [...main, ...merged].map((index) => list[index]!).filter((candidate) => candidate.chapter === chapterIndex);
        let first: readonly [string, string] | undefined;
        let latestStart: readonly [string, string] | undefined;
        for (const candidate of here) {
            if (candidate.edge === undefined && (first === undefined || compareValue(own(candidate), first) < 0)) first = own(candidate);
            if (candidate.edge === "start" && (latestStart === undefined || compareValue(own(candidate), latestStart) > 0)) latestStart = own(candidate);
            if (latest === undefined || compareValue(own(candidate), latest) > 0) latest = own(candidate);
        }
        const end: Rank = latest === undefined ? INITIAL_RANK : [latest[0], latest[1], 1, ""];
        const previous = ends[chapterIndex - 1] ?? INITIAL_RANK;
        const firstRank: Rank | undefined = first === undefined ? undefined : [first[0], first[1], -1, ""];
        const startedRank: Rank | undefined = latestStart === undefined ? undefined : [latestStart[0], latestStart[1], 1, ""];
        const rankValue = (rank: Rank): readonly [string, string] => [rank[0], rank[1]];
        // 开头：三点里最晚的一点（“之前”早于同一拍的“之后”）。
        const later = (a: Rank, b: Rank): Rank => {
            const compared = compareValue(rankValue(a), rankValue(b)) || a[2] - b[2];
            return compared >= 0 ? a : b;
        };
        const candidatesOfStart = [firstRank, previous, startedRank].filter((rank): rank is Rank => rank !== undefined);
        starts.push(candidatesOfStart.reduce(later));
        ends.push(end);
    }
    return {main: [...main, ...merged].sort((a, b) => a - b).map((index) => list[index]!.telling), classes, ends, starts};
}

describe("canon.model 输出 43、44：对暴力枚举的核对", () => {
    const CHAPTERS = 3;
    const chapterOrder = new ChapterOrder(Array.from({length: CHAPTERS}, (_, index) => `ch${String(index + 1)}`));

    /** 至多 8 个候选讲述加 3 个读取位置的讲述：变更 0 到 4 条，键从四个里随机取（会重复），每条变更被讲 1 到 3 次；随机同时关系与状态。 */
    const scene = fc
        .record({
            keys: fc.array(fc.integer({min: 0, max: 3}), {minLength: 1, maxLength: 5}),
            tellings: fc.array(fc.record({change: fc.nat(4), chapter: fc.integer({min: 0, max: CHAPTERS - 1}), order: fc.integer({min: 1, max: 3})}), {minLength: 1, maxLength: 8}),
            // 读取位置的讲述：编辑入口写下的 `edge: start | end`，不参与最长一串，按并入的规则逐条看。
            readings: fc.array(fc.record({change: fc.nat(4), chapter: fc.integer({min: 0, max: CHAPTERS - 1}), order: fc.integer({min: 1, max: 3}), edge: fc.constantFrom("start" as const, "end" as const)}), {maxLength: 3}),
            simultaneous: fc.array(fc.tuple(fc.nat(4), fc.nat(4)), {maxLength: 3}),
            states: fc.array(fc.constantFrom("active", "active", "active", "undone", "idea"), {minLength: 5, maxLength: 5}),
        })
        .map(({keys, tellings, readings, simultaneous, states}) => {
            const ids = keys.map((_, index) => `c${String(index + 1)}`);
            const told = new Map<string, Telling[]>(ids.map((id) => [id, []]));
            for (const [index, item] of tellings.entries()) told.get(ids[item.change % ids.length]!)!.push({id: `t${String(index + 1)}`, source: "outline", chapter: `ch${String(item.chapter + 1)}`, order: item.order, anchor: "测试"});
            for (const [index, item] of readings.entries()) told.get(ids[item.change % ids.length]!)!.push({id: `t${String(tellings.length + index + 1)}`, source: "ui", chapter: `ch${String(item.chapter + 1)}`, order: item.order, edge: item.edge, anchor: "请求"});
            return keys.map((key, index): StoryChange => {
                const edges = simultaneous.filter(([from, of]) => from % ids.length === index && of % ids.length !== index);
                const when = edges.map(([, of]) => ({kind: "after" as const, of: ids[of % ids.length]!, gap: {min: 0, max: 0, unit: "day" as const}, basis: {kind: "author" as const}}));
                const state = states[index]!;
                return changeOf(ids[index]!, keyAt(1, key + 1), told.get(ids[index]!)!, {...(when.length === 0 ? {} : {when}), ...(state === "undone" ? {status: "undone" as const} : state === "idea" ? {certainty: "idea" as const} : {})});
            });
        });

    test("主序集合、补叙与预叙的分类、各章开头与末尾都与暴力枚举一致", () => {
        fc.assert(
            fc.property(scene, (changes) => {
                const map = new Map(changes.map((change) => [change.id, change]));
                const order = mainOrder(map, chapterOrder, timeGroups(map));
                const expected = oracle(changes, CHAPTERS);
                expect([...order.main].sort()).toEqual([...expected.main].sort());
                for (const [telling, kind] of expected.classes) expect(order.classify(telling)).toBe(kind);
                for (let index = 0; index < CHAPTERS; index += 1) {
                    expect(order.resolve({kind: "chapter", chapter: `ch${String(index + 1)}`, edge: "end"})).toEqual(expected.ends[index]!);
                    expect(order.resolve({kind: "chapter", chapter: `ch${String(index + 1)}`, edge: "start"})).toEqual(expected.starts[index]!);
                }
            }),
            {seed: 20261218, numRuns: 200},
        );
    });

    test("各章末尾随章序不降，开头不晚于同一章的末尾", () => {
        fc.assert(
            fc.property(scene, (changes) => {
                const map = new Map(changes.map((change) => [change.id, change]));
                const order = mainOrder(map, chapterOrder, timeGroups(map));
                const rank = (index: number, edge: "start" | "end") => order.resolve({kind: "chapter", chapter: `ch${String(index + 1)}`, edge}) as Rank;
                const cmp = (a: Rank, b: Rank) => (a[0] === b[0] ? (a[1] === b[1] ? a[2] - b[2] : a[1] < b[1] ? -1 : 1) : a[0] < b[0] ? -1 : 1);
                for (let index = 0; index < CHAPTERS; index += 1) {
                    expect(cmp(rank(index, "start"), rank(index, "end"))).toBeLessThanOrEqual(0);
                    if (index > 0) expect(cmp(rank(index - 1, "end"), rank(index, "end"))).toBeLessThanOrEqual(0);
                }
            }),
            {seed: 20261219, numRuns: 200},
        );
    });
});
