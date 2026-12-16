import {createHash} from "node:crypto";

import {describe, expect, test} from "bun:test";

import {buildMarkRegistry, buildRegistry, ChapterOrder, type Entry, type StoryChangeDraft, type WriteRequest} from "../src/index";
import {createWorldReadView} from "../src/node/index";
import {World, type WriteResult} from "../src/world/world";
import {chapter, PANEL, planned, written} from "./fixtures/world";

const FLAG = {id: "test.mark.flag", version: 1, label: "旗", attachTo: ["telling" as const], schema: {type: "object", properties: {who: {type: "string"}}}, refs: [{path: "who"}]};

let sequence = 0;
const request = (puts: WriteRequest["puts"], baseVersion: number): WriteRequest => ({requestId: `rv-${String(++sequence)}`, by: {kind: "author"}, what: "edit", title: "读取视图", baseVersion, puts});
function ok(result: WriteResult): Extract<WriteResult, {ok: true}> {
    if (!result.ok) throw new Error(JSON.stringify(result.failure));
    return result;
}

/** 星瑕在第 2 章第一拍之前出场；第 2 章一条已记账、一条没记账（计划）；第 4 章一条没记账；一条没排先后的计划。 */
function build() {
    const world = World.empty({order: new ChapterOrder(["ch1", "ch2", "ch3", "ch4", "ch5", "ch6"]), registry: buildRegistry([PANEL]), marks: buildMarkRegistry([{plugin: "test.mark", declaration: FLAG}]), reductions: () => undefined, chapterText: () => "", digest: (text) => createHash("sha256").update(text).digest("hex")});
    const xia: Entry = {id: "tmp:xia", type: "人物", parent: null, folder: "", order: 0, appears: {kind: "before", change: "tmp:w2"}, init: {name: "星瑕", aliases: [], summary: "", text: [], data: {panel: {type: PANEL.id, version: 1, enabled: true, fields: {存款: 100, 魔力上限: null, 魔力: null, 物品: []}}}}};
    const spend = (value: number): StoryChangeDraft["patches"] => [{op: "add", at: {entry: "tmp:xia", path: "panel.存款"}, value}];
    const made = ok(world.publish(request([
        {ref: {kind: "entry", id: "tmp:xia"}, after: xia},
        {ref: {kind: "change", id: "tmp:w2"}, after: written("tmp:w2", chapter("ch2", 1), spend(-10))},
        {ref: {kind: "change", id: "tmp:p2"}, after: planned("tmp:p2", chapter("ch2", 2), spend(-1))},
        {ref: {kind: "change", id: "tmp:p4"}, after: planned("tmp:p4", chapter("ch4", 1), spend(-1))},
        {ref: {kind: "change", id: "tmp:u"}, after: planned("tmp:u", {kind: "unscheduled"}, [])},
    ], 0), "t"));
    return {view: createWorldReadView(made.world, new Map()), xia: made.ids["tmp:xia"]!, w2: made.ids["tmp:w2"]!, p2: made.ids["tmp:p2"]!, p4: made.ids["tmp:p4"]!, u: made.ids["tmp:u"]!};
}

describe("CanonReadView：插件比较先后、找引用位置要用的几项", () => {
    test("没记账的变更按计划模式排在这一章的已记账之后（与计算用的先后相同），实际模式里没有它；出场点排在它所指那一拍的前面；没排先后的没有先后", () => {
        const {view, w2, p2, u} = build();
        const written = view.eventKey(w2, "planned")!;
        const plan = view.eventKey(p2, "planned")!;
        expect(view.compareKeys(written, plan)).toBeLessThan(0);
        expect(view.eventKey(p2, "actual")).toBeNull();
        const before = view.pointKey({kind: "before", change: w2});
        const after = view.pointKey({kind: "after", change: w2});
        if ("lost" in before || "lost" in after) throw new Error("点落空了");
        expect(view.compareKeys(before, written)).toBeLessThan(0);
        expect(view.compareKeys(after, written)).toBeGreaterThan(0);
        expect(view.eventKey(u, "planned")).toBeNull();
    });

    test("套用结果、字段声明、标注种类与来历照引擎给出", () => {
        const {view, xia, w2} = build();
        expect(view.outcome(w2)).toEqual({applied: true});
        expect(view.fields(xia, "panel")?.map((field) => field.id)).toEqual(PANEL.fields!.map((field) => field.id));
        expect(view.markType(FLAG.id)?.refs).toEqual([{path: "who", kind: "entry"}]);
        const steps = view.origins({entry: xia, path: "panel.存款"}, {kind: "chapter", chapter: "ch6", edge: "end"}, "actual");
        expect(typeof steps !== "string" && steps.map((step) => (step.kind === "patch" ? step.change : step.kind))).toEqual(["init", w2]);
        expect(view.line).toBe("main");
    });
});

describe("CanonReadView：插件拿到的东西改不了（canon.model 输出 36）", () => {
    test("存下来的条目与变更、引擎读出的条目与来历都冻结：改它们抛错，世界与之后的读取不变", () => {
        const {view, xia, w2} = build();
        const end = {kind: "chapter", chapter: "ch6", edge: "end"} as const;
        const stored = view.entries().find((entry) => entry.id === xia)! as {init: {name: string}};
        expect(() => {
            stored.init.name = "改了";
        }).toThrow(TypeError);
        const written = view.object({kind: "change", id: w2}) as {patches: unknown[]};
        expect(() => written.patches.push({})).toThrow(TypeError);
        const read = view.entry(xia, end, "actual");
        if (read === null || typeof read === "string") throw new Error("no entry");
        expect(() => {
            (read.namespaces.panel!.fields.存款 as {value: unknown}).value = 1;
        }).toThrow(TypeError);
        const steps = view.origins({entry: xia, path: "panel.存款"}, end, "actual");
        if (typeof steps === "string") throw new Error(steps);
        expect(() => (steps as unknown[]).pop()).toThrow(TypeError);

        expect(view.entries().find((entry) => entry.id === xia)!.init.name).toBe("星瑕");
        expect(view.entry(xia, end, "actual")).toMatchObject({namespaces: {panel: {fields: {存款: {value: 90}}}}});
    });
});

describe("CanonReadView：视图本身、章序与戳也改不了", () => {
    test("改章序、改戳、替换视图的方法都抛错", () => {
        const {view} = build();
        expect(() => (view.chapters as string[]).reverse()).toThrow(TypeError);
        expect(() => {
            (view.stamp as {inputDigest: string}).inputDigest = "x";
        }).toThrow(TypeError);
        expect(() => {
            (view as {entry: unknown}).entry = () => null;
        }).toThrow(TypeError);
        expect(view.chapters).toEqual(["ch1", "ch2", "ch3", "ch4", "ch5", "ch6"]);
    });
});
