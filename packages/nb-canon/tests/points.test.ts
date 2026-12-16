/**
 * 先后上的点（docs/specs/canon/model.md 输出 45）：核对点的 `place` 与条目的 `appears` 指向一条变更的先后。覆盖落空的两种原因、
 * 点的比较次序、写入时的 `invalid-point`、核对点缺省位置的三种取法，以及被指的变更改了键、没了键、离开视图、变成设想时，
 * 增量更新的结果与整本重算逐字相同（确定性用例：随机差分在缺省种子下不保证每次都碰到这几种）。
 */

import {createHash} from "node:crypto";

import {describe, expect, test} from "bun:test";

import {createIncrementalEngine} from "../src/engine/incremental";
import {createReferenceEngine} from "../src/engine/reference";
import type {EngineInputs} from "../src/engine/types";
import {buildRegistry, changeRank, ChapterOrder, compareRanks, type Check, type Entry, type Point, type StoryChange, type WriteRequest} from "../src/index";
import {isLost, resolvePoint} from "../src/order/points";
import {World, type WorldOptions, type WriteResult} from "../src/world/world";
import {add, chapter, end, keyAt, PANEL, PERSON, start, WorldBuilder, written} from "./fixtures/world";

describe("canon.model 输出 45：点落空与比较次序", () => {
    const changes = new Map<string, StoryChange>([
        ["x", {id: "x", text: "x", booked: true, at: keyAt(1, 10), told: [], involves: [], patches: [], status: "active", by: {kind: "author"}}],
        ["loose", {id: "loose", text: "loose", told: [], involves: [], patches: [], status: "active", by: {kind: "author"}}],
        ["idea", {id: "idea", text: "idea", certainty: "idea", at: keyAt(1, 20), told: [], involves: [], patches: [], status: "undone", by: {kind: "author"}}],
    ]);

    test("所指的变更没有先后是 unordered，不在这条线的视图里是 not-in-view；待定、已撤销或是设想不让点落空", () => {
        expect(resolvePoint(changes, {kind: "after", change: "loose"})).toEqual({lost: "unordered"});
        expect(resolvePoint(changes, {kind: "before", change: "nope"})).toEqual({lost: "not-in-view"});
        const settled = resolvePoint(changes, {kind: "after", change: "idea"});
        expect(isLost(settled)).toBe(false);
    });

    test("比较次序：初值点最早；同一拍的之前早于它自己，自己早于之后", () => {
        const initial = resolvePoint(changes, {kind: "initial"});
        const before = resolvePoint(changes, {kind: "before", change: "x"});
        const after = resolvePoint(changes, {kind: "after", change: "x"});
        if (isLost(initial) || isLost(before) || isLost(after)) throw new Error("不该落空");
        const own = changeRank("x", keyAt(1, 10));
        expect(compareRanks(initial, before)).toBeLessThan(0);
        expect(compareRanks(before, own)).toBeLessThan(0);
        expect(compareRanks(own, after)).toBeLessThan(0);
    });
});

describe("canon.model 输出 45：核对点与出场按所指变更的先后算", () => {
    const base = () =>
        new WorldBuilder()
            .entry("xia", "星瑕", {panel: {存款: 1000}})
            .change("c1", chapter("ch1", 10), [add("xia", "panel.存款", 500)])
            .change("c2", chapter("ch1", 20), [add("xia", "panel.存款", -300)])
            .check("k1", "xia", "panel.存款", 1500, {kind: "after", change: "c1"});

    /** 在哪个位置读待处理：键挪到别的拍之后以后，章末（按讲述主序）不再包括这条变更，所以那一例改在“这一拍之后”读。 */
    type Where = Parameters<ReturnType<typeof createReferenceEngine>["pending"]>[0];
    const mismatches = (engine: ReturnType<typeof createReferenceEngine>, where: Where = end("ch6")) => {
        const pending = engine.pending(where);
        if (typeof pending === "string") throw new Error(pending);
        return pending.map((item) => (item.kind === "check-mismatch" ? {kind: item.kind, check: item.check, computed: item.computed} : item.kind === "point-lost" ? {kind: item.kind, ref: item.ref, reason: item.reason} : {kind: item.kind}));
    };

    /** 引擎拿到的世界表不能随后面的改动变：拷一份，之后在 builder 里改的是新的世界。 */
    const snapshot = (inputs: EngineInputs): EngineInputs => ({...inputs, world: {...inputs.world, changes: new Map(inputs.world.changes), checks: new Map(inputs.world.checks)}});

    /** 改世界后用增量更新，再与整本重算比：两边的待处理必须相同，并且等于调用方写的期望。 */
    function expectUpdated(edit: (builder: WorldBuilder) => void, changed: string[], expected: unknown, where: Where = end("ch6")): void {
        const builder = base();
        const before = createIncrementalEngine(snapshot(builder.inputs()));
        expect(mismatches(before, where)).toEqual([]);
        edit(builder);
        const inputs = builder.inputs();
        const updated = before.update(inputs, {changes: changed});
        expect(mismatches(updated, where)).toEqual(expected as never);
        expect(mismatches(createReferenceEngine(inputs), where)).toEqual(expected as never);
    }

    test("被指的变更改了键：指向它的核对点跟着换位置，原先对得上的现在对不上", () => {
        expectUpdated(
            (builder) => {
                builder.changes.set("c1", {...builder.changes.get("c1")!, at: keyAt(1, 30)});
            },
            ["c1"],
            [{kind: "check-mismatch", check: "k1", computed: 1000 - 300 + 500}],
            {kind: "after", change: "c1"},
        );
    });

    test("被指的变更改了键，而它不碰核对点所在的条目：核对点照样跟着换位置", () => {
        // c1 只改星瑕，c3 只改白灵；白灵的核对点指向 c1。c1 挪到 c3 之后，白灵的值在核对点处多了 c3 的补丁，
        // 这时重算的起点不能只看 c1 碰到的条目。
        const builder = new WorldBuilder()
            .entry("xia", "星瑕", {panel: {存款: 0}})
            .entry("bai", "白灵", {panel: {存款: 100}})
            .change("c1", chapter("ch1", 10), [add("xia", "panel.存款", 1)])
            .change("c3", chapter("ch1", 20), [add("bai", "panel.存款", 50)])
            .check("k2", "bai", "panel.存款", 100, {kind: "after", change: "c1"});
        const before = createIncrementalEngine(snapshot(builder.inputs()));
        expect(mismatches(before, {kind: "after", change: "c3"})).toEqual([]);
        builder.changes.set("c1", {...builder.changes.get("c1")!, at: keyAt(1, 30)});
        const inputs = builder.inputs();
        const expected = [{kind: "check-mismatch" as const, check: "k2", computed: 150}];
        expect(mismatches(before.update(inputs, {changes: ["c1"]}), {kind: "after", change: "c1"})).toEqual(expected);
        expect(mismatches(createReferenceEngine(inputs), {kind: "after", change: "c1"})).toEqual(expected);
    });

    test("被指的变更去掉键：点落空（unordered），核对点不比较，不再有对不上", () => {
        expectUpdated(
            (builder) => {
                const {at: _at, ...loose} = builder.changes.get("c1")!;
                builder.changes.set("c1", loose);
            },
            ["c1"],
            [{kind: "point-lost", ref: {kind: "check", id: "k1"}, reason: "unordered"}],
        );
    });

    test("被指的变更离开线的视图：点落空（not-in-view）", () => {
        expectUpdated(
            (builder) => {
                builder.changes.delete("c1");
            },
            ["c1"],
            [{kind: "point-lost", ref: {kind: "check", id: "k1"}, reason: "not-in-view"}],
        );
    });

    test("被指的变更变成设想：点不落空，核对点仍在原先的位置，只是它的补丁不再套上", () => {
        expectUpdated(
            (builder) => {
                builder.changes.set("c1", {...builder.changes.get("c1")!, certainty: "idea"});
            },
            ["c1"],
            [{kind: "check-mismatch", check: "k1", computed: 1000}],
        );
    });

    test("条目的出场点所指的变更没有先后时，条目当作从头就有，并给一条 point-lost", () => {
        const builder = new WorldBuilder()
            .entry("bai", "白灵", {}, {appears: {kind: "after", change: "c1"}})
            .change("c1", {kind: "unscheduled"}, []);
        const engine = createReferenceEngine(builder.inputs());
        const view = engine.entry("bai", start("ch1"), "actual");
        if (view === null || typeof view === "string") throw new Error("no view");
        expect(view.appeared).toBe(true);
        expect(engine.pending(end("ch6"))).toEqual([{kind: "point-lost", ref: {kind: "entry", id: "bai"}, reason: "unordered"}]);
    });

    test("读同一个位置：增量更新后的值与整本重算一致（键挪动之后）", () => {
        const builder = base();
        const before = createIncrementalEngine(snapshot(builder.inputs()));
        builder.changes.set("c1", {...builder.changes.get("c1")!, at: keyAt(1, 30)});
        const inputs = builder.inputs();
        const updated = before.update(inputs, {changes: ["c1"]});
        const reference = createReferenceEngine(inputs);
        for (const position of [start("ch1"), end("ch1"), end("ch6"), {kind: "after", change: "c1"} as const, {kind: "before", change: "c2"} as const]) {
            expect(updated.entry("xia", position, "actual")).toEqual(reference.entry("xia", position, "actual"));
        }
    });
});

// ---------------------------------------------------------------------------------------------
// 写入：invalid-point 与核对点缺省位置

const CHAPTERS = ["ch1", "ch2", "ch3"];
const TEXTS: Record<string, string> = {ch1: "雨下了一夜。钟停了。第二天雾散了。账户余额四万一千八百。", ch2: "天亮了。后来她去了钟楼。"};
function options(): WorldOptions {
    return {order: new ChapterOrder(CHAPTERS), registry: buildRegistry([PANEL, PERSON]), reductions: () => undefined, chapterText: (id) => TEXTS[id], digest: (text) => createHash("sha256").update(text).digest("hex")};
}
let sequence = 0;
const request = (puts: WriteRequest["puts"], baseVersion: number): WriteRequest => ({requestId: `pt-${String(++sequence)}`, by: {kind: "author"}, what: "edit", title: "点", baseVersion, puts});
function ok(result: WriteResult): Extract<WriteResult, {ok: true}> {
    if (!result.ok) throw new Error(JSON.stringify(result.failure));
    return result;
}
const problems = (result: WriteResult) => (!result.ok && result.failure.code === "validation-failed" ? result.failure.problems.map((problem) => [problem.code, problem.path]) : [JSON.stringify(result.ok ? "ok" : result.failure)]);
const person = (id: string): Entry => ({id, type: "人物", parent: null, folder: "人物", order: 0, init: {name: "星瑕", aliases: [], summary: "", text: [], data: {panel: {type: "canon.panel", version: 1, enabled: true, fields: {存款: 0, 魔力上限: null, 魔力: null, 物品: []}}}}});
const told = (chapterId: string, quote: string) => ({source: "chapter" as const, chapter: chapterId, quote});
/** 不是正文的讲述（细纲）：没有发生点。 */
const outlined = (chapterId: string) => ({source: "outline" as const, chapter: chapterId, anchor: "测试"});
const checkOf = (id: string, entry: string, quote: string, chapterId = "ch1", extra: Partial<Check> = {}) => ({id, at: {entry, path: "panel.存款"}, value: 1, told: told(chapterId, quote), ...extra}) as Check;

/** 星瑕与三条拍：c1、c2、c3 在第 1 章依次讲“雨下了一夜”“钟停了”“第二天雾散了”；第 2 章的拍 c4 讲“后来她去了钟楼”。 */
function story() {
    const opened = ok(World.empty(options()).publish(request([{ref: {kind: "entry", id: "tmp:xia"}, after: person("tmp:xia")}], 0), "t"));
    const xia = opened.ids["tmp:xia"]!;
    const quoted = (id: string, key: number, chapterId: string, quote: string) => written(id, chapter(chapterId, key), [], {told: [{source: "chapter", chapter: chapterId, quote}]});
    const done = ok(opened.world.publish(request([
        {ref: {kind: "change", id: "tmp:c1"}, after: quoted("tmp:c1", 10, "ch1", "雨下了一夜")},
        {ref: {kind: "change", id: "tmp:c2"}, after: quoted("tmp:c2", 20, "ch1", "钟停了")},
        {ref: {kind: "change", id: "tmp:c3"}, after: quoted("tmp:c3", 30, "ch1", "第二天雾散了")},
        {ref: {kind: "change", id: "tmp:c4"}, after: quoted("tmp:c4", 40, "ch2", "后来她去了钟楼")},
    ], 1), "t"));
    return {world: done.world, xia, ids: done.ids};
}

describe("canon.revisions 输出 3：invalid-point", () => {
    test("点所指的变更没有先后：核对点的 place 与条目的 appears 都被拒", () => {
        const {world, xia} = story();
        const loose = ok(world.publish(request([{ref: {kind: "change", id: "tmp:l"}, after: written("tmp:l", {kind: "unscheduled"})}], world.version), "t"));
        const target = loose.ids["tmp:l"]!;
        expect(problems(loose.world.publish(request([{ref: {kind: "check", id: "tmp:k"}, after: checkOf("tmp:k", xia, "钟停了", "ch1", {place: {kind: "after", change: target}})}], loose.world.version), "t"))).toEqual([["invalid-point", "place"]]);
        const appears = {kind: "entry", id: "tmp:b"} as const;
        expect(problems(loose.world.publish(request([{ref: appears, after: {...person("tmp:b"), appears: {kind: "after", change: target}}}], loose.world.version), "t"))).toEqual([["invalid-point", "appears"]]);
    });

    test("所指的变更在另一条世界线的视图里：核对点在主线上指向它被拒", () => {
        const {world, xia, ids} = story();
        const branch = ok(world.publish(request([
            {ref: {kind: "change", id: "tmp:f"}, after: written("tmp:f", chapter("ch2", 50), [], {nature: "fork", fork: {line: "tmp:l", name: "分支", parent: "main", cut: ids["tmp:c2"]!, type: "branch"}})},
            {ref: {kind: "change", id: "tmp:own"}, after: written("tmp:own", chapter("ch3", 5), [], {line: "tmp:l"})},
        ], world.version), "t"));
        const own = branch.ids["tmp:own"]!;
        const result = branch.world.publish(request([{ref: {kind: "check", id: "tmp:k"}, after: checkOf("tmp:k", xia, "钟停了", "ch1", {place: {kind: "after", change: own, line: "main"}})}], branch.world.version), "t");
        expect(problems(result)).toEqual([["invalid-point", "place"]]);
    });

    test("所指的变更不存在时仍是引用校验的事，不是 invalid-point", () => {
        const {world, xia} = story();
        const result = world.publish(request([{ref: {kind: "check", id: "tmp:k"}, after: checkOf("tmp:k", xia, "钟停了", "ch1", {place: {kind: "after", change: "c404"}})}], world.version), "t");
        expect(problems(result).every(([code]) => code !== "invalid-point")).toBe(true);
        expect(result.ok).toBe(false);
    });
});

describe("canon.model 输出 45 第 3 条：核对点缺省位置", () => {
    const placeOf = (result: WriteResult, id: string): Point => {
        const written = ok(result);
        const key = written.ids[id]!;
        return written.world.data.checks.get(key)!.place;
    };

    test("核对点的讲述是能定位的正文讲述：落在同一章里发生点不晚于它的最后一条讲述所讲的变更之后", () => {
        const {world, xia, ids} = story();
        const publish = (quote: string) => world.publish(request([{ref: {kind: "check", id: "tmp:k"}, after: checkOf("tmp:k", xia, quote)}], world.version), "t");
        // “账户余额”在 c3 的讲述之后；“停了”在 c2 的讲述（钟停了）里、c3 之前。
        expect(placeOf(publish("账户余额四万一千八百"), "tmp:k")).toEqual({kind: "after", change: ids["tmp:c3"]!});
        expect(placeOf(publish("停了"), "tmp:k")).toEqual({kind: "after", change: ids["tmp:c2"]!});
    });

    test("新拍与它的核对点同一请求写下、新拍没给先后：缺省位置按新拍第一次讲到时排上的先后算，落在它之后", () => {
        const {world, xia, ids} = story();
        const quote = "账户余额四万一千八百";
        const bare = written("tmp:n", chapter("ch1", 1), [], {told: [{source: "chapter", chapter: "ch1", quote}]});
        const {at: _given, ...unplaced} = bare;
        const result = ok(world.publish(request([
            {ref: {kind: "change", id: "tmp:n"}, after: unplaced},
            {ref: {kind: "check", id: "tmp:k"}, after: checkOf("tmp:k", xia, quote)},
        ], world.version), "t"));
        const fresh = result.ids["tmp:n"]!;
        // 新拍排在 c3 之后（第 1 章里它的发生点最晚），核对点落在它之后，不是 c3 之后。
        expect(result.world.data.changes.get(fresh)!.at! > result.world.data.changes.get(ids["tmp:c3"]!)!.at!).toBe(true);
        expect(result.world.data.checks.get(result.ids["tmp:k"]!)!.place).toEqual({kind: "after", change: fresh});
    });

    test("这一章主序上没有这样的讲述：取这一章开头换算出的点", () => {
        const {world, xia, ids} = story();
        // 第 2 章的拍 c4 讲在“后来她去了钟楼”；核对点的讲述（“天亮了”）在它之前：本章主序上没有发生点不晚于它的讲述，取第 2 章开头。
        const early = world.publish(request([{ref: {kind: "check", id: "tmp:k"}, after: checkOf("tmp:k", xia, "天亮了", "ch2")}], world.version), "t");
        expect(placeOf(early, "tmp:k")).toEqual({kind: "before", change: ids["tmp:c4"]!});
        // 第 3 章没有任何拍：开头等于上一章末尾，在 c4 之后。
        const empty = world.publish(request([{ref: {kind: "check", id: "tmp:k"}, after: {...checkOf("tmp:k", xia, "x", "ch3"), told: outlined("ch3")}}], world.version), "t");
        expect(placeOf(empty, "tmp:k")).toEqual({kind: "after", change: ids["tmp:c4"]!});
    });

    test("核对点的讲述没有发生点（来源不是正文）：取这一章开头", () => {
        const {world, xia, ids} = story();
        const lost = world.publish(request([{ref: {kind: "check", id: "tmp:k"}, after: {...checkOf("tmp:k", xia, "x"), told: outlined("ch1")}}], world.version), "t");
        // 第 1 章开头：本章主序讲述最早那一条（c1）之前。
        expect(placeOf(lost, "tmp:k")).toEqual({kind: "before", change: ids["tmp:c1"]!});
    });

    test("那一章不在章序里：拒收，invalid-point", () => {
        const {world, xia} = story();
        const result = world.publish(request([{ref: {kind: "check", id: "tmp:k"}, after: checkOf("tmp:k", xia, "钟停了", "ch99")}], world.version), "t");
        expect(problems(result)).toContainEqual(["invalid-point", "place"]);
    });

    test("写了 place 的核对点按写的存下，不被缺省位置改写", () => {
        const {world, xia, ids} = story();
        const result = world.publish(request([{ref: {kind: "check", id: "tmp:k"}, after: checkOf("tmp:k", xia, "钟停了", "ch1", {place: {kind: "before", change: ids["tmp:c4"]!}})}], world.version), "t");
        expect(placeOf(result, "tmp:k")).toEqual({kind: "before", change: ids["tmp:c4"]!});
    });
});
