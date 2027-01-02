import {createHash} from "node:crypto";

import {describe, expect, test} from "bun:test";

import {buildRegistry, ChapterOrder, type Entry, type Patch, type StoryChange, type StoryChangeDraft, type TellingDraft, type WriteRequest} from "../src/index";
import {World, type WorldOptions, type WriteResult} from "../src/world/world";
import {chapter as chapterOf, keyAt, PANEL, PERSON, planned, written} from "./fixtures/world";

const TEXT: Record<string, string> = {
    ch1: "星瑕把卡插进机器，余额显示四万。",
    ch2: "她花了两千买药。又花了三千五。",
    ch3: "风信子来了。卡里还有38000。",
};

function options(chapters = ["ch1", "ch2", "ch3"]): WorldOptions {
    return {
        order: new ChapterOrder(chapters),
        registry: buildRegistry([PANEL, PERSON]),
        reductions: () => undefined,
        chapterText: (chapter) => TEXT[chapter],
        digest: (text) => createHash("sha256").update(text).digest("hex"),
    };
}

let sequence = 0;
function request(puts: WriteRequest["puts"], extra: Partial<WriteRequest> = {}): WriteRequest {
    return {requestId: `req-${String(++sequence)}`, by: {kind: "author"}, what: "edit", title: "测试", baseVersion: 0, puts, ...extra};
}

function entry(id: string, name: string, panel: Record<string, unknown> = {}, extra: Partial<Entry> = {}): Entry {
    return {
        id, type: "人物", parent: null, folder: "人物", order: 0,
        init: {name, aliases: [], summary: "", text: [], data: {panel: {type: "canon.panel", version: 1, enabled: true, fields: {存款: 0, 魔力上限: null, 魔力: null, 物品: [], ...panel}}}},
        ...extra,
    };
}

/** 每次取一个新的章内序号：同一个世界里先后键不能重（`order-taken`），测试里的变更也不靠“同一位置”判先后。 */
let slot = 0;
function change(id: string, chapter: string, patches: Patch[], extra: Partial<StoryChangeDraft> = {}): StoryChangeDraft {
    return written(id, chapterOf(chapter, ++slot), patches, extra);
}

const add = (entryId: string, value: number, extra: Partial<Patch> = {}): Patch => ({op: "add", at: {entry: entryId, path: "panel.存款"}, value, ...extra});

function ok(result: WriteResult): Extract<WriteResult, {ok: true}> {
    if (!result.ok) throw new Error(JSON.stringify(result.failure));
    return result;
}

/** 两个人、四万存款的起点，版本 1。 */
function start(): World {
    return ok(World.empty(options()).publish(request([
        {ref: {kind: "entry", id: "tmp:xia"}, after: entry("tmp:xia", "星瑕", {存款: 40000})},
        {ref: {kind: "entry", id: "tmp:jin"}, after: entry("tmp:jin", "星瑾", {存款: 0})},
    ], {what: "opening"}), "t1")).world;
}

describe("canon.revisions 输出 1、2、16：发布、只存变了的叶子、临时 id、请求 id", () => {
    test("临时 id 换成正式 id，新建存整份；转账两边在一次修订里", () => {
        const world = start();
        expect([...world.data.entries.keys()]).toEqual(["e1", "e2"]);
        expect(world.revisions[0]!.idMap).toEqual({"tmp:xia": "e1", "tmp:jin": "e2"});
        const result = ok(world.publish(request([{ref: {kind: "change", id: "tmp:c"}, after: change("tmp:c", "ch2", [add("e1", -2000), add("e2", 2000)])}], {baseVersion: 1}), "t2"));
        expect(result.revision.ops).toHaveLength(1);
        expect(result.world.line().engine.entry("e2", {kind: "chapter", chapter: "ch2", edge: "end"}, "actual")).toMatchObject({namespaces: {panel: {fields: {存款: {value: 2000}}}}});
    });

    test("修改只存变了的叶子", () => {
        const world = start();
        const next = structuredClone(world.data.entries.get("e1")!);
        next.init.data.panel!.fields.存款 = 41000;
        const result = ok(world.publish(request([{ref: {kind: "entry", id: "e1"}, after: next}], {baseVersion: 1}), "t2"));
        expect(result.revision.ops).toEqual([{ref: {kind: "entry", id: "e1"}, kind: "modify", fields: [{path: "init.data.panel.fields.存款", before: 40000, after: 41000}]}]);
    });

    test("同一个请求 id 再提交返回第一次的结果，不多出修订；内容不同得到 request-id-reused；重放后照样", () => {
        const world = start();
        const first = request([{ref: {kind: "change", id: "tmp:c"}, after: change("tmp:c", "ch2", [add("e1", -2000)])}], {baseVersion: 1, requestId: "same"});
        const published = ok(world.publish(first, "t2"));
        const again = ok(published.world.publish({...first, baseVersion: 2}, "t3"));
        expect(again.repeated).toBe(true);
        expect(again.revision.id).toBe(published.revision.id);
        expect(again.ids).toEqual(published.ids);
        expect(again.world.version).toBe(2);
        expect(published.world.publish({...first, title: "别的"}, "t3")).toEqual({ok: false, failure: {code: "request-id-reused"}});
        const reopened = World.replay(published.world.revisions, options());
        expect(ok(reopened.publish(first, "t4")).repeated).toBe(true);

        // 还原同样按内容判：用了别的请求的 id 拒收；同一个还原重发（重开项目后也一样）返回第一次的结果。
        expect(published.world.revert(published.revision.id, false, {requestId: "same", by: {kind: "author"}}, "t5")).toEqual({ok: false, failure: {code: "request-id-reused"}});
        const undo = {requestId: "undo-same", by: {kind: "author"}} as const;
        const undone = ok(published.world.revert(published.revision.id, false, undo, "t5") as WriteResult);
        expect((undone.world.revert(published.revision.id, false, undo, "t6") as WriteResult & {repeated?: boolean}).repeated).toBe(true);
        expect(undone.world.revert(published.revision.id, true, undo, "t6")).toEqual({ok: false, failure: {code: "request-id-reused"}});
        expect((World.replay(undone.world.revisions, options()).revert(published.revision.id, false, undo, "t7") as WriteResult & {repeated?: boolean}).repeated).toBe(true);
    });

    test("失败的请求不改世界、不占版本号", () => {
        const world = start();
        const result = world.publish(request([{ref: {kind: "change", id: "tmp:c"}, after: change("tmp:c", "ch2", [add("e1", -50000)])}], {baseVersion: 1}), "t2");
        expect(result.ok).toBe(false);
        expect(world.version).toBe(1);
        expect(ok(world.publish(request([{ref: {kind: "change", id: "tmp:c"}, after: change("tmp:c", "ch2", [add("e1", -1)])}], {baseVersion: 1}), "t3")).revision.version).toBe(2);
    });

    test("重放日志得到与发布出来相同的世界", () => {
        const published = ok(start().publish(request([{ref: {kind: "change", id: "tmp:c"}, after: change("tmp:c", "ch2", [add("e1", -2000)])}], {baseVersion: 1}), "t2")).world;
        const reopened = World.replay(published.revisions, options());
        expect([...reopened.data.changes.entries()]).toEqual([...published.data.changes.entries()]);
        expect([...reopened.data.entries.entries()]).toEqual([...published.data.entries.entries()]);
        expect(reopened.line().engine.entry("e1", {kind: "chapter", chapter: "ch3", edge: "end"}, "actual")).toEqual(published.line().engine.entry("e1", {kind: "chapter", chapter: "ch3", edge: "end"}, "actual"));
    });
});

describe("canon.revisions 输出 3、17：写入时校验", () => {
    const fails = (result: WriteResult, code: string) => {
        expect(result.ok).toBe(false);
        if (result.ok) return;
        expect(result.failure.code).toBe("validation-failed");
        if (result.failure.code === "validation-failed") expect(result.failure.problems.map((problem) => problem.code)).toContain(code);
    };

    test.each<[string, (world: World) => WriteResult]>([
        ["entry-missing", (world) => world.publish(request([{ref: {kind: "change", id: "tmp:c"}, after: change("tmp:c", "ch2", [add("e9", 1)])}], {baseVersion: 1}), "t")],
        ["constraint-violated", (world) => world.publish(request([{ref: {kind: "change", id: "tmp:c"}, after: change("tmp:c", "ch2", [add("e1", -50000)])}], {baseVersion: 1}), "t")],
        ["unknown-field", (world) => world.publish(request([{ref: {kind: "change", id: "tmp:c"}, after: change("tmp:c", "ch2", [{op: "set", at: {entry: "e1", path: "panel.不存在"}, value: 1}])}], {baseVersion: 1}), "t")],
        ["invalid-at", (world) => world.publish(request([{ref: {kind: "change", id: "tmp:c"}, after: change("tmp:c", "ch2", [], {at: "!!"})}], {baseVersion: 1}), "t")],
        ["invalid-certainty", (world) => world.publish(request([{ref: {kind: "change", id: "tmp:c"}, after: change("tmp:c", "ch2", [], {certainty: "idea", booked: true})}], {baseVersion: 1}), "t")],
        // 先后键全书一个：同一请求里两条变更用同一个键，后写的被拒。
        ["order-taken", (world) => world.publish(request([
            {ref: {kind: "change", id: "tmp:a"}, after: change("tmp:a", "ch2", [], {at: keyAt(2, 5)})},
            {ref: {kind: "change", id: "tmp:b"}, after: change("tmp:b", "ch2", [], {at: keyAt(2, 5)})},
        ], {baseVersion: 1}), "t")],
        ["quote-not-found", (world) => world.publish(request([{ref: {kind: "change", id: "tmp:c"}, after: change("tmp:c", "ch2", [], {told: [{source: "chapter", chapter: "ch2", quote: "根本没有这句"}]})}], {baseVersion: 1}), "t")],
        // 形状不对的列表（项是 null、列表是字符串）：报 type-mismatch，不在补缺省值或换临时 id 时抛错。
        ...(["when", "cast", "causedBy", "told", "patches"] as const).flatMap((field): [string, (world: World) => WriteResult][] => [
            ["type-mismatch", (world) => world.publish(request([{ref: {kind: "change", id: "tmp:c"}, after: {...change("tmp:c", "ch2", []), [field]: [null]}}], {baseVersion: 1}), "t")],
            ["type-mismatch", (world) => world.publish(request([{ref: {kind: "change", id: "tmp:c"}, after: {...change("tmp:c", "ch2", []), [field]: "x"}}], {baseVersion: 1}), "t")],
        ]),
        ["type-mismatch", (world) => world.publish(request([{ref: {kind: "entry", id: "tmp:e"}, after: {...entry("tmp:e", "新人"), retold: "x"}}], {baseVersion: 1}), "t")],
        ["invalid-tree", (world) => {
            const next = structuredClone(world.data.entries.get("e1")!);
            next.parent = "e1";
            return world.publish(request([{ref: {kind: "entry", id: "e1"}, after: next}], {baseVersion: 1}), "t");
        }],
        ["component-unknown", (world) => {
            const next = structuredClone(world.data.entries.get("e1")!);
            next.init.data.magic = {type: "other.magic", version: 1, enabled: true, fields: {}};
            return world.publish(request([{ref: {kind: "entry", id: "e1"}, after: next}], {baseVersion: 1}), "t");
        }],
    ])("%s", (code, write) => fails(write(start()), code));

    test("Agent 写的数要有依据：原文里读得出这个数（中文也认）、核对点推出的差额复算相等，或标估计", () => {
        const world = start();
        const agent = {kind: "agent", session: "记账"} as const;
        const write = (patch: Patch) => world.publish(request([{ref: {kind: "change", id: "tmp:c"}, after: change("tmp:c", "ch2", [patch], {told: [{source: "chapter", chapter: "ch2", quote: "她花了两千买药"}]})}], {baseVersion: 1, by: agent}), "t");
        expect(write(add("e1", -2000, {basis: {kind: "quote", quote: "她花了两千买药"}})).ok).toBe(true);
        expect(write(add("e1", -3500, {basis: {kind: "quote", quote: "又花了三千五"}})).ok).toBe(true);
        fails(write(add("e1", -2000)), "number-without-basis");
        fails(write(add("e1", -1500, {basis: {kind: "quote", quote: "她花了两千买药"}})), "basis-mismatch");
        expect(write(add("e1", -7, {basis: {kind: "estimate", note: "估"}})).ok).toBe(true);
    });

    test("初值的依据写成“由核对点推出”：核对点要在、在同一个地址上；原样留着的旧依据不再查", () => {
        const world = start();
        const withBasis = (check: string) => {
            const next = structuredClone(world.data.entries.get("e1")!);
            next.initBasis = {"panel.存款": {kind: "derived", check}};
            return next;
        };
        const check = {id: "tmp:k", at: {entry: "e1", path: "panel.存款"}, value: 40000, told: {source: "chapter" as const, chapter: "ch1", quote: "余额显示四万"}, place: {kind: "initial" as const}};
        fails(world.publish(request([{ref: {kind: "entry", id: "e1"}, after: withBasis("k404")}], {baseVersion: 1}), "t"), "basis-mismatch");
        fails(world.publish(request([{ref: {kind: "check", id: "tmp:k"}, after: {...check, at: {entry: "e2", path: "panel.存款"}}}, {ref: {kind: "entry", id: "e1"}, after: withBasis("tmp:k")}], {baseVersion: 1}), "t"), "basis-mismatch");
        const based = ok(world.publish(request([{ref: {kind: "check", id: "tmp:k"}, after: check}, {ref: {kind: "entry", id: "e1"}, after: withBasis("tmp:k")}], {baseVersion: 1}), "t"));
        // 核对点删了以后，只改这个条目的名字照常通过。
        const removed = ok(based.world.publish(request([{ref: {kind: "check", id: based.ids["tmp:k"]!}, after: null}], {baseVersion: 2}), "t")).world;
        const renamed = structuredClone(removed.data.entries.get("e1")!);
        renamed.init.name = "星瑕（改名）";
        expect(removed.publish(request([{ref: {kind: "entry", id: "e1"}, after: renamed}], {baseVersion: 3}), "t").ok).toBe(true);
    });

    test("马甲（sameAs）指向已删除的条目被拒；本体之后被删，已有的马甲照常能改别的字段", () => {
        const world = start();
        const deleted = ok(world.publish(request([{ref: {kind: "entry", id: "e2"}, after: {...structuredClone(world.data.entries.get("e2")!), deleted: true}}], {baseVersion: 1}), "t")).world;
        fails(deleted.publish(request([{ref: {kind: "entry", id: "tmp:mask"}, after: entry("tmp:mask", "夜行人", {}, {sameAs: "e2"})}], {baseVersion: 2}), "t"), "invalid-tree");

        const masked = ok(world.publish(request([{ref: {kind: "entry", id: "tmp:mask"}, after: entry("tmp:mask", "夜行人", {}, {sameAs: "e2"})}], {baseVersion: 1}), "t"));
        const mask = masked.ids["tmp:mask"]!;
        const gone = ok(masked.world.publish(request([{ref: {kind: "entry", id: "e2"}, after: {...structuredClone(masked.world.data.entries.get("e2")!), deleted: true}}], {baseVersion: 2}), "t")).world;
        const renamed = structuredClone(gone.data.entries.get(mask)!);
        renamed.init.name = "夜行人（改名）";
        expect(gone.publish(request([{ref: {kind: "entry", id: mask}, after: renamed}], {baseVersion: 3}), "t").ok).toBe(true);
    });

    test("命名空间在安放上没启用时，剧情变更对它的数据字段打补丁被拒（component-disabled）", () => {
        const world = start();
        const next = structuredClone(world.data.entries.get("e1")!);
        next.init.data.panel!.enabled = false;
        const disabled = ok(world.publish(request([{ref: {kind: "entry", id: "e1"}, after: next}], {baseVersion: 1}), "t")).world;
        fails(disabled.publish(request([{ref: {kind: "change", id: "tmp:c"}, after: change("tmp:c", "ch2", [add("e1", 1)])}], {baseVersion: 2}), "t"), "component-disabled");
    });

    test("出场之前的安放上记它的变化被拒（not-appeared）", () => {
        const world = start();
        // 星瑾在第 3 章那一拍之前出场：比这一拍更早的先后上，记她的变化被拒。
        const next = {...structuredClone(world.data.entries.get("e2")!), appears: {kind: "before" as const, change: "tmp:gate"}};
        const later = ok(world.publish(request([
            {ref: {kind: "change", id: "tmp:gate"}, after: change("tmp:gate", "ch3", [])},
            {ref: {kind: "entry", id: "e2"}, after: next},
        ], {baseVersion: 1}), "t")).world;
        fails(later.publish(request([{ref: {kind: "change", id: "tmp:c"}, after: change("tmp:c", "ch2", [add("e2", 1)])}], {baseVersion: 2}), "t"), "not-appeared");
    });

    test("待定的变更转为生效时按新写的生效变更完整校验（输出 17）", () => {
        const written = ok(start().publish(request([{ref: {kind: "change", id: "tmp:c"}, after: change("tmp:c", "ch2", [add("e1", -50000)], {status: "held", held: {reason: "unsure", note: "不确定"}})}], {baseVersion: 1}), "t"));
        const id = written.ids["tmp:c"]!;
        const held = written.world.data.changes.get(id)!;
        fails(written.world.publish(request([{ref: {kind: "change", id}, after: {...held, status: "active"}}], {baseVersion: 2}), "t"), "constraint-violated");
    });
});

describe("canon.revisions 输出 4、5、6：带来的变化与预览", () => {
    test("改初值让后面的变更套不上：不拒收，记在带来的变化里，待处理按这次修订合并（model.md 输出 22）", () => {
        const transfer = ok(start().publish(request([{ref: {kind: "change", id: "tmp:c"}, after: change("tmp:c", "ch2", [add("e1", -2000), add("e2", 2000)])}], {baseVersion: 1}), "t"));
        const id = transfer.ids["tmp:c"]!;
        let world = transfer.world;
        const next = structuredClone(world.data.entries.get("e1")!);
        next.init.data.panel!.fields.存款 = 1000;
        const result = ok(world.publish(request([{ref: {kind: "entry", id: "e1"}, after: next}], {baseVersion: 2, chapter: "ch2"}), "t"));
        expect(result.revision.impact).toMatchObject({where: {kind: "chapter", chapter: "ch2", edge: "end"}, broken: [id], pendingAdded: [`cannot:${id}`]});
        expect(result.revision.impact.values).toContainEqual({at: {entry: "e1", path: "panel.存款"}, before: 38000, after: 1000});
        world = result.world;
        expect(world.pending({kind: "chapter", chapter: "ch3", edge: "end"})).toEqual([{kind: "cannot-apply", root: result.revision.id, changes: [id]}]);
    });

    test("语义档还没归纳时，带来的变化只存起点与事件条数，不存拼起来的全文", () => {
        const withAttitude = structuredClone(start().data.entries.get("e2")!);
        withAttitude.init.data.character = {type: PERSON.id, version: 1, enabled: true, fields: {外观: null, 状态: null, 态度: "冷淡"}};
        let world = ok(start().publish(request([{ref: {kind: "entry", id: "e2"}, after: withAttitude}], {baseVersion: 1}), "t")).world;
        const note = (text: string): Patch => ({op: "note", at: {entry: "e2", path: "character.态度"}, value: text});
        world = ok(world.publish(request([{ref: {kind: "change", id: "tmp:a"}, after: change("tmp:a", "ch1", [note("软了一点".repeat(50))])}], {baseVersion: 2}), "t")).world;
        const second = ok(world.publish(request([{ref: {kind: "change", id: "tmp:b"}, after: change("tmp:b", "ch2", [note("叫了一声哥")])}], {baseVersion: 3}), "t"));
        expect(second.revision.impact.values).toContainEqual({at: {entry: "e2", path: "character.态度"}, before: {notReduced: true, anchor: "冷淡", events: 1}, after: {notReduced: true, anchor: "冷淡", events: 2}});
    });

    test("预览与随后发布存下的带来的变化逐字相同（场景 4）", () => {
        const world = start();
        const write = request([{ref: {kind: "change", id: "tmp:c"}, after: change("tmp:c", "ch2", [add("e1", -2000)])}], {baseVersion: 1, chapter: "ch2"});
        const preview = ok(world.preview(write, "t"));
        const published = ok(world.publish(write, "t"));
        expect(preview.revision.impact).toEqual(published.revision.impact);
        expect(world.version).toBe(1);
    });
});

describe("canon.revisions 输出 7、18、20 与场景 1", () => {
    test("两人同时改：改过的对象报冲突并给出当前值，没改过的对象不冲突", () => {
        const world = start();
        const agentEdit = structuredClone(world.data.entries.get("e1")!);
        agentEdit.init.summary = "Agent 改的";
        const v2 = ok(world.publish(request([{ref: {kind: "entry", id: "e1"}, after: agentEdit}], {baseVersion: 1}), "t")).world;
        const authorEdit = structuredClone(world.data.entries.get("e1")!);
        authorEdit.init.data.panel!.fields.存款 = 1;
        const conflict = v2.publish(request([{ref: {kind: "entry", id: "e1"}, after: authorEdit}], {baseVersion: 1}), "t");
        expect(conflict.ok).toBe(false);
        if (!conflict.ok && conflict.failure.code === "version-conflict") expect(conflict.failure.objects[0]).toMatchObject({ref: {kind: "entry", id: "e1"}, changed: true, current: {init: {summary: "Agent 改的"}}});
        const other = structuredClone(world.data.entries.get("e2")!);
        other.init.summary = "作者改的";
        expect(ok(v2.publish(request([{ref: {kind: "entry", id: "e2"}, after: other}], {baseVersion: 1}), "t")).revision.version).toBe(3);
    });

    test("没给先后键的变更照常写入：没有先后（at 缺省），第一次讲到时才排先后属另一个能力（输出 27）", () => {
        const {at: _at, ...draft} = change("tmp:c", "ch2", []);
        const result = ok(start().publish(request([{ref: {kind: "change", id: "tmp:c"}, after: {...draft, told: []}}], {baseVersion: 1}), "t"));
        expect(result.world.data.changes.get(result.ids["tmp:c"]!)!.at).toBeUndefined();
    });

    test("条目与剧情变更不能删除（not-deletable）", () => {
        expect(start().publish(request([{ref: {kind: "entry", id: "e1"}, after: null}], {baseVersion: 1}), "t")).toEqual({ok: false, failure: {code: "not-deletable", ref: {kind: "entry", id: "e1"}}});
    });
});

describe("canon.revisions 输出 13：章序调整", () => {
    test("章序与记下的不同时发布一次 reorder，之后相同不再发", () => {
        const world = start();
        const result = world.reorder(new ChapterOrder(["ch2", "ch1", "ch3"]), "t", "reorder-1");
        expect(result?.ok).toBe(true);
        if (result === null || !result.ok) return;
        expect(result.revision.ops).toEqual([{kind: "chapters", before: [], after: ["ch2", "ch1", "ch3"]}]);
        expect(result.world.reorder(new ChapterOrder(["ch2", "ch1", "ch3"]), "t", "reorder-2")).toBeNull();
        const after = ok(result.world.publish(request([{ref: {kind: "entry", id: "tmp:new"}, after: entry("tmp:new", "新人", {})}], {baseVersion: result.world.version}), "t"));
        expect(after.revision.id).not.toBe(result.revision.id);
        expect(World.replay(result.world.revisions, {...options(), order: new ChapterOrder(["ch2", "ch1", "ch3"])}).recordedChapters).toEqual(["ch2", "ch1", "ch3"]);
    });
});

describe("canon.revisions 输出 13（新模型）：章序调整只改读取位置的换算", () => {
    test("章序调整不改任何变更的先后键；同一个读取位置读到的值随之变", () => {
        const base = ok(start().publish(request([{ref: {kind: "change", id: "tmp:c"}, after: change("tmp:c", "ch2", [add("e1", -2000)])}], {baseVersion: 1}), "t")).world;
        const keys = [...base.data.changes.values()].map((item) => [item.id, item.at]);
        const savings = (world: World, chapter: string) => {
            const view = world.line().engine.entry("e1", {kind: "chapter", chapter, edge: "end"}, "actual");
            return view !== null && typeof view !== "string" && view.namespaces.panel!.fields.存款!.value;
        };
        // 记下的章序是 ch1、ch2、ch3：第 2 章那一笔在第 1 章末尾之后。
        expect([savings(base, "ch1"), savings(base, "ch2")]).toEqual([40000, 38000]);
        const result = base.reorder(new ChapterOrder(["ch2", "ch1", "ch3"]), "t", "reorder-keys");
        if (result === null || !result.ok) throw new Error("no reorder");
        expect([...result.world.data.changes.values()].map((item) => [item.id, item.at])).toEqual(keys);
        // 第 2 章排到第 1 章前面：键没动，第 1 章末尾换算出的点在第 2 章那一笔之后，读到扣过之后的值。
        expect([savings(result.world, "ch1"), savings(result.world, "ch2")]).toEqual([38000, 38000]);
    });
});

describe("canon.revisions 输出 11、12：还原与依赖（场景 3）", () => {
    test("还原新建条目的修订：后面引用了它的修订是依赖，不单独还原；连同依赖一起还原后都消失，再还原补偿又回来", () => {
        const base = start();
        const a = ok(base.publish(request([{ref: {kind: "entry", id: "tmp:star"}, after: entry("tmp:star", "守护之星", {物品: []})}], {baseVersion: 1, what: "bookkeeping", chapter: "ch2"}), "t"));
        const star = a.ids["tmp:star"]!;
        const b = ok(a.world.publish(request([{ref: {kind: "change", id: "tmp:c"}, after: change("tmp:c", "ch3", [{op: "listAdd", at: {entry: star, path: "panel.物品"}, value: {id: "i1", label: "碎片"}}])}], {baseVersion: 2, what: "bookkeeping", chapter: "ch3"}), "t"));
        const world = b.world;
        expect(world.revert(a.revision.id, false, {requestId: "undo-1", by: {kind: "author"}}, "t")).toEqual({ok: false, failure: {code: "has-dependents", dependents: [b.revision.id]}});
        const undone = ok(world.revert(a.revision.id, true, {requestId: "undo-2", by: {kind: "author"}}, "t") as WriteResult);
        expect(undone.revision.reverts).toEqual([a.revision.id, b.revision.id]);
        expect(undone.world.data.entries.has(star)).toBe(false);
        expect(undone.world.data.changes.has(b.ids["tmp:c"]!)).toBe(false);
        const redone = ok(undone.world.revert(undone.revision.id, false, {requestId: "redo", by: {kind: "author"}}, "t") as WriteResult);
        expect(redone.world.data.entries.has(star)).toBe(true);
        expect(redone.world.data.changes.has(b.ids["tmp:c"]!)).toBe(true);
    });

    test("只往列表末尾追加的修改互不依赖（讲述是有 id 的列表，各加各的）；补偿只移除本次加的元素", () => {
        const base = ok(start().publish(request([{ref: {kind: "change", id: "tmp:c"}, after: change("tmp:c", "ch2", [add("e1", -2000)], {told: []})}], {baseVersion: 1}), "t"));
        const id = base.ids["tmp:c"]!;
        const tell = (world: World, quote: string, version: number) => {
            const current = world.data.changes.get(id)!;
            return ok(world.publish(request([{ref: {kind: "change", id}, after: {...current, told: [...current.told, {source: "chapter", chapter: "ch2", quote}]}}], {baseVersion: version}), "t"));
        };
        const first = tell(base.world, "她花了两千买药", 2);
        const second = tell(first.world, "又花了三千五", 3);
        expect(second.world.dependents(first.revision.id)).toEqual([first.revision.id]);
        const undone = ok(second.world.revert(first.revision.id, false, {requestId: "undo-tell", by: {kind: "author"}}, "t") as WriteResult);
        expect(undone.world.data.changes.get(id)!.told.map((telling) => telling.quote)).toEqual(["又花了三千五"]);
    });

    test("还原改初值：恢复改前的值；之后又改了同一个字段的修订是依赖", () => {
        const world = start();
        const edit = (from: World, value: number, version: number) => {
            const next = structuredClone(from.data.entries.get("e1")!);
            next.init.data.panel!.fields.存款 = value;
            return ok(from.publish(request([{ref: {kind: "entry", id: "e1"}, after: next}], {baseVersion: version}), "t"));
        };
        const first = edit(world, 50000, 1);
        const undone = ok(first.world.revert(first.revision.id, false, {requestId: "u", by: {kind: "author"}}, "t") as WriteResult);
        expect(undone.world.data.entries.get("e1")!.init.data.panel!.fields.存款).toBe(40000);
        const second = edit(first.world, 60000, 2);
        expect(second.world.dependents(first.revision.id)).toEqual([first.revision.id, second.revision.id]);
    });

    test("一步步往回撤：还原过的修订与它的补偿抵消，不挡着还原更早的一次；补偿又被还原（重做）以后重新算数", () => {
        const edit = (from: World, value: number) => {
            const next = structuredClone(from.data.entries.get("e1")!);
            next.init.data.panel!.fields.存款 = value;
            return ok(from.publish(request([{ref: {kind: "entry", id: "e1"}, after: next}], {baseVersion: from.version}), "t"));
        };
        const deposit = (world: World): unknown => world.data.entries.get("e1")!.init.data.panel!.fields.存款;
        const undo = (from: World, target: string) => from.revert(target, false, {requestId: `undo-${target}-${String(from.version)}`, by: {kind: "author"}}, "t") as WriteResult;
        const first = edit(start(), 50000);
        const second = edit(first.world, 60000);
        const third = edit(second.world, 70000);

        const one = ok(undo(third.world, third.revision.id));
        const two = ok(undo(one.world, second.revision.id));
        const three = ok(undo(two.world, first.revision.id));
        expect([one, two, three].map((item) => deposit(item.world))).toEqual([60000, 50000, 40000]);

        // 重做第三次写入：它重新算数，不能越过它去还原第二次。
        const redone = ok(undo(one.world, one.revision.id));
        expect(deposit(redone.world)).toBe(70000);
        expect(undo(redone.world, second.revision.id)).toEqual({ok: false, failure: {code: "has-dependents", dependents: [third.revision.id]}} as unknown as WriteResult);

        // 补偿还原的是更早的一次：它恢复的值不能被盖掉。
        const both = ok(second.world.revert(first.revision.id, true, {requestId: "undo-both", by: {kind: "author"}}, "t") as WriteResult);
        expect(undo(both.world, second.revision.id)).toEqual({ok: false, failure: {code: "has-dependents", dependents: [both.revision.id]}} as unknown as WriteResult);
    });

    test("章序调整不能还原", () => {
        const result = start().reorder(new ChapterOrder(["ch3", "ch1", "ch2"]), "t", "r");
        if (result === null || !result.ok) throw new Error("no reorder");
        expect(result.world.revert(result.revision.id, true, {requestId: "x", by: {kind: "author"}}, "t")).toEqual({ok: false, failure: {code: "not-revertable"}});
    });
});

describe("canon.revisions 输出 6、12 与 canon.components 输出 10：带来的变化、依赖与类型版本的边界", () => {
    test("改主文字的块：带来的变化记那一块改前改后的源文（输出 6）", () => {
        const base = start();
        const withText = structuredClone(base.data.entries.get("e1")!);
        withText.init.text = [{id: "b1", source: "旧文"}];
        const added = ok(base.publish(request([{ref: {kind: "entry", id: "e1"}, after: withText}], {baseVersion: 1}), "t"));
        const changed = structuredClone(added.world.data.entries.get("e1")!);
        changed.init.text = [{id: "b1", source: "新文"}];
        const result = ok(added.world.publish(request([{ref: {kind: "entry", id: "e1"}, after: changed}], {baseVersion: 2}), "t"));
        expect(result.revision.impact.values).toContainEqual({at: {entry: "e1", path: "text[b1]"}, before: "旧文", after: "新文"});
    });

    test("后面的修订只在自由文字里写到新建对象的 id：不算依赖，可以单独还原（输出 12）", () => {
        const created = ok(start().publish(request([{ref: {kind: "entry", id: "tmp:new"}, after: entry("tmp:new", "新人")}], {baseVersion: 1}), "t"));
        const newId = created.ids["tmp:new"]!;
        const later = ok(created.world.publish(request([{ref: {kind: "change", id: "tmp:c"}, after: change("tmp:c", "ch1", [], {text: newId})}], {baseVersion: 2}), "t"));
        expect(later.world.dependents(created.revision.id)).toEqual([created.revision.id]);
    });

    test("改已有的变更给列表加了一个元素：之后改这个元素子字段的修订依赖它（输出 12“改过它新建的列表元素”）", () => {
        const base = ok(start().publish(request([{ref: {kind: "change", id: "tmp:c"}, after: change("tmp:c", "ch2", [])}], {baseVersion: 1}), "t"));
        const id = base.ids["tmp:c"]!;
        const current = base.world.data.changes.get(id)!;
        const added = ok(base.world.publish(request([{ref: {kind: "change", id}, after: {...current, patches: [{op: "listAdd", at: {entry: "e1", path: "panel.物品"}, value: {id: "药", label: "药", 数量: 1}}]}}], {baseVersion: 2}), "t"));
        const later = ok(added.world.publish(request([{ref: {kind: "change", id: "tmp:d"}, after: change("tmp:d", "ch3", [{op: "set", at: {entry: "e1", path: "panel.物品[药].数量"}, value: 2}])}], {baseVersion: 3}), "t"));
        expect(later.world.dependents(added.revision.id)).toEqual([added.revision.id, later.revision.id]);
        // 之后把这个元素去掉，同样是依赖。
        const removed = ok(added.world.publish(request([{ref: {kind: "change", id: "tmp:r"}, after: change("tmp:r", "ch3", [{op: "listRemove", at: {entry: "e1", path: "panel.物品"}, value: "药"}])}], {baseVersion: 3}), "t"));
        expect(removed.world.dependents(added.revision.id)).toEqual([added.revision.id, removed.revision.id]);
    });

    test("对命名空间的补丁记上写入时登记的类型版本（components.md 输出 10）", () => {
        const result = ok(start().publish(request([{ref: {kind: "change", id: "tmp:c"}, after: change("tmp:c", "ch2", [add("e1", -100)])}], {baseVersion: 1}), "t"));
        const created = result.revision.ops.find((op) => op.kind === "create");
        expect(created !== undefined && created.kind === "create" && (created.after as StoryChange).patches[0]).toMatchObject({op: "add", version: 1});
    });
});

describe("canon.model 输出 25 与 canon.revisions 输出 3、20：讲述的 id、讲述的形状、决策不删除", () => {
    const told = (telling: Record<string, unknown>) => change("tmp:c", "ch2", [], {told: [telling as TellingDraft]});

    test("新的讲述不带 id，由程序发 t 开头的号；改别的字段时 id 不变；写入者自带的新 id 被拒收", () => {
        const world = start();
        const first = ok(world.publish(request([{ref: {kind: "change", id: "tmp:c"}, after: told({source: "chapter", chapter: "ch2", quote: "她花了两千买药"})}], {baseVersion: 1}), "t"));
        const id = first.ids["tmp:c"]!;
        const stored = first.world.data.changes.get(id)!;
        expect(stored.told.map((telling) => telling.id)).toEqual(["t1"]);
        const edited = ok(first.world.publish(request([{ref: {kind: "change", id}, after: {...stored, text: "改了描述"}}], {baseVersion: 2}), "t"));
        expect(edited.world.data.changes.get(id)!.told.map((telling) => telling.id)).toEqual(["t1"]);
        const invented = first.world.publish(request([{ref: {kind: "change", id}, after: {...stored, told: [...stored.told, {id: "t99", source: "chapter", chapter: "ch2", quote: "又花了三千五"}]}}], {baseVersion: 2}), "t");
        expect(!invented.ok && invented.failure.code === "validation-failed" && invented.failure.problems.map((problem) => problem.code)).toEqual(["invalid-telling"]);
    });

    test("只在发号表里出现过的号也不重发：重放、吸收别的进程的修订都一样", () => {
        // 从旧格式转换来的修订：条目换成了标签，改动里没有它，号只剩 `idMap` 记得。
        const world = start();
        const last = world.revisions.at(-1)!;
        const converted = {...last, id: `r${String(world.version + 1)}`, version: world.version + 1, baseVersion: world.version, requestId: "converted", ops: [], idMap: {"tmp:l": "e90"}};
        for (const next of [World.replay([...world.revisions, converted], world.options), world.absorb(converted)]) {
            const result = ok(next.publish(request([{ref: {kind: "entry", id: "tmp:n"}, after: entry("tmp:n", "新人物")}], {baseVersion: next.version}), "t"));
            expect(result.ids["tmp:n"]).toBe("e91");
        }
    });

    test("删掉最后一条讲述、重放以后再写，讲述的号不重发", () => {
        const world = start();
        const first = ok(world.publish(request([{ref: {kind: "change", id: "tmp:c"}, after: told({source: "chapter", chapter: "ch2", quote: "她花了两千买药"})}], {baseVersion: 1}), "t"));
        const id = first.ids["tmp:c"]!;
        const emptied = ok(first.world.publish(request([{ref: {kind: "change", id}, after: {...first.world.data.changes.get(id)!, told: []}}], {baseVersion: 2}), "t"));
        const reopened = World.replay(emptied.world.revisions, options());
        const again = ok(reopened.publish(request([{ref: {kind: "change", id}, after: {...reopened.data.changes.get(id)!, told: [{source: "chapter", chapter: "ch2", quote: "又花了三千五"}]}}], {baseVersion: 3}), "t"));
        expect(again.world.data.changes.get(id)!.told.map((telling) => telling.id)).toEqual(["t2"]);
    });

    test.each<[string, Record<string, unknown>]>([
        ["细纲没有锚点", {source: "outline", chapter: "ch2"}],
        ["作者消息没有锚点", {source: "message", quote: "定在第 20 章"}],
        ["正文的原句跨行", {source: "chapter", chapter: "ch2", quote: "她花了两千买药。\n又花了"}],
        ["nth 超出出现的次数", {source: "chapter", chapter: "ch2", quote: "花了", nth: 3}],
        ["nth 只用于正文", {source: "outline", chapter: "ch2", anchor: "b1", nth: 1}],
    ])("讲述的形状不对：%s → invalid-telling", (_name, telling) => {
        const result = start().publish(request([{ref: {kind: "change", id: "tmp:c"}, after: told(telling)}], {baseVersion: 1}), "t");
        expect(!result.ok && result.failure.code === "validation-failed" && result.failure.problems.map((problem) => problem.code)).toEqual(["invalid-telling"]);
    });

    test("原句在章里出现两次时 nth 为 2 可以写；改稿后失联的讲述原样留着，改这条变更的别的字段照常发布", () => {
        const texts: Record<string, string> = {...TEXT};
        const world = ok(World.empty({...options(), chapterText: (chapter) => texts[chapter]}).publish(request([{ref: {kind: "entry", id: "tmp:xia"}, after: entry("tmp:xia", "星瑕")}], {what: "opening"}), "t")).world;
        const written = ok(world.publish(request([{ref: {kind: "change", id: "tmp:c"}, after: told({source: "chapter", chapter: "ch2", quote: "花了", nth: 2})}], {baseVersion: 1}), "t"));
        const id = written.ids["tmp:c"]!;
        texts.ch2 = "她什么也没买。";
        const later = World.replay(written.world.revisions, {...options(), chapterText: (chapter) => texts[chapter]});
        expect(later.publish(request([{ref: {kind: "change", id}, after: {...later.data.changes.get(id)!, text: "改描述"}}], {baseVersion: 2}), "t").ok).toBe(true);
    });

    test("决策不能删，给 after 为空得到 not-deletable", () => {
        const world = start();
        const decided = ok(world.publish(request([{ref: {kind: "decision", id: "tmp:d"}, after: {id: "tmp:d", text: "哥哥的秘密在哪一章揭开", status: "pending", about: [], hints: []}}], {baseVersion: 1}), "t"));
        const result = decided.world.publish(request([{ref: {kind: "decision", id: decided.ids["tmp:d"]!}, after: null}], {baseVersion: 2}), "t");
        expect(!result.ok && result.failure.code).toBe("not-deletable");
        expect(decided.ids["tmp:d"]).toBe("d1");
    });
});

describe("canon.components 输出 14、15：补丁的值按字段核对", () => {
    const failure = (result: WriteResult) => (result.ok ? "ok" : result.failure.code === "validation-failed" ? result.failure.problems.map((problem) => problem.code).join() : result.failure.code);

    test("场景 4：直接发布 0.1 加 0.2 读到 0.3；加 0.00001 拒收，不悄悄舍掉", () => {
        const world = ok(World.empty(options()).publish(request([{ref: {kind: "entry", id: "tmp:x"}, after: entry("tmp:x", "星瑕", {存款: 0.1})}], {what: "opening"}), "t")).world;
        const summed = ok(world.publish(request([{ref: {kind: "change", id: "tmp:a"}, after: change("tmp:a", "ch1", [add("e1", 0.2)])}], {baseVersion: 1}), "t"));
        expect(summed.world.line().engine.entry("e1", {kind: "chapter", chapter: "ch1", edge: "end"}, "actual")).toMatchObject({namespaces: {panel: {fields: {存款: {value: 0.3}}}}});
        expect(failure(world.publish(request([{ref: {kind: "change", id: "tmp:b"}, after: change("tmp:b", "ch1", [add("e1", 0.00001)])}], {baseVersion: 1}), "t"))).toBe("number-out-of-range");
    });

    test("补丁写坏图片路径：invalid-asset-path，与写在初值里同一个码", () => {
        const IMAGE = {id: "test.image", label: "图", namespace: "pic", version: 1, fields: [{id: "图", label: "图", kind: "image"}, {id: "相册", label: "相册", kind: "list", item: [{id: "图", label: "图", kind: "image"}]}]};
        const base = {...options(), registry: buildRegistry([IMAGE as never])};
        const made: Entry = {id: "tmp:x", type: "物", parent: null, folder: "", order: 0, init: {name: "画", aliases: [], summary: "", text: [], data: {pic: {type: IMAGE.id, version: 1, enabled: true, fields: {图: null, 相册: [{id: "a", label: "a", 图: null}]}}}}};
        const world = ok(World.empty(base).publish(request([{ref: {kind: "entry", id: "tmp:x"}, after: made}], {what: "opening"}), "t")).world;
        const write = (patch: Patch) => failure(world.publish(request([{ref: {kind: "change", id: "tmp:c"}, after: change("tmp:c", "ch1", [patch])}], {baseVersion: 1}), "t"));
        const bad = {"图片": "https://x/y.png"};
        expect(write({op: "set", at: {entry: "e1", path: "pic.图"}, value: bad})).toBe("invalid-asset-path");
        expect(write({op: "set", at: {entry: "e1", path: "pic.相册[a].图"}, value: bad})).toBe("invalid-asset-path");
        expect(write({op: "listAdd", at: {entry: "e1", path: "pic.相册"}, value: {id: "b", label: "b", 图: bad}})).toBe("invalid-asset-path");
        expect(write({op: "set", at: {entry: "e1", path: "pic.图"}, value: {"图片": "assets/y.png"}})).toBe("ok");
        const inInit = {...made, init: {...made.init, data: {pic: {...made.init.data.pic!, fields: {图: bad, 相册: []}}}}};
        expect(failure(World.empty(base).publish(request([{ref: {kind: "entry", id: "tmp:x"}, after: inInit}]), "t"))).toBe("invalid-asset-path");
    });
});

describe("canon.components 失败码 unknown-field：地址指到没声明的字段、子键或图片的一部分", () => {
    const IMAGE = {id: "test.image", label: "图", namespace: "pic", version: 1, fields: [{id: "图", label: "图", kind: "image"}]};
    const failure = (result: WriteResult) => (result.ok ? ["ok"] : result.failure.code === "validation-failed" ? result.failure.problems.map((problem) => problem.code) : [result.failure.code]);

    test("单写图片的路径或说明（图片值是整体）被拒；整体写入可以", () => {
        const base = {...options(), registry: buildRegistry([IMAGE as never])};
        const made: Entry = {id: "tmp:x", type: "物", parent: null, folder: "", order: 0, init: {name: "画", aliases: [], summary: "", text: [], data: {pic: {type: IMAGE.id, version: 1, enabled: true, fields: {图: null}}}}};
        const world = ok(World.empty(base).publish(request([{ref: {kind: "entry", id: "tmp:x"}, after: made}], {what: "opening"}), "t")).world;
        const write = (path: string, value: unknown) => failure(world.publish(request([{ref: {kind: "change", id: "tmp:c"}, after: change("tmp:c", "ch1", [{op: "set", at: {entry: "e1", path}, value: value as never}])}], {baseVersion: 1}), "t"));
        expect(write("pic.图.图片", "assets/y.png")).toContain("unknown-field");
        expect(write("pic.图.说明", "原身")).toContain("unknown-field");
        expect(write("pic.图", {"图片": "assets/y.png", "说明": "原身"})).toEqual(["ok"]);
    });
});

describe("canon.revisions 输出 3、26：id 与先后键", () => {
    test("同一请求里两个 put 写同一个对象：id-taken，不让后一个悄悄盖掉前一个", () => {
        const result = start().publish(request([
            {ref: {kind: "change", id: "tmp:a"}, after: change("tmp:a", "ch1", [])},
            {ref: {kind: "change", id: "tmp:a"}, after: change("tmp:a", "ch2", [])},
        ], {baseVersion: 1}), "t");
        expect(result.ok === false && result.failure.code === "validation-failed" && result.failure.problems.map((problem) => problem.code)).toEqual(["id-taken"]);
    });

    test("先后键上的前后也比：出场在“前史 5 那一拍之后”的条目，不能被排在前史 2 的变更引用", () => {
        const prehistory = (order: number) => ({kind: "prehistory" as const, order});
        const world = ok(World.empty(options()).publish(request([
            {ref: {kind: "change", id: "tmp:p5"}, after: written("tmp:p5", prehistory(5), [])},
            {ref: {kind: "entry", id: "tmp:x"}, after: entry("tmp:x", "星瑕", {}, {appears: {kind: "after", change: "tmp:p5"}})},
        ], {what: "opening"}), "t")).world;
        const write = (order: number) => world.publish(request([{ref: {kind: "change", id: "tmp:a"}, after: written("tmp:a", prehistory(order), [add("e1", 1)])}], {baseVersion: 1}), "t");
        const early = write(2);
        expect(early.ok === false && early.failure.code === "validation-failed" && early.failure.problems.map((problem) => problem.code)).toContain("not-appeared");
        expect(write(7).ok).toBe(true);
    });
});

describe("canon.model 输出 23：条目树与身份同一的约束", () => {
    const problemCodes = (result: WriteResult) => (!result.ok && result.failure.code === "validation-failed" ? result.failure.problems.map((problem) => `${problem.code}@${problem.path}`) : result.ok ? ["发布成功"] : [result.failure.code]);
    const modified = (world: World, id: string, change: (next: Entry) => void) => {
        const next = structuredClone(world.data.entries.get(id)!);
        change(next);
        return next;
    };
    const put = (world: World, entryValue: Entry, extra: Partial<WriteRequest> = {}) => world.publish(request([{ref: {kind: "entry", id: entryValue.id}, after: entryValue}], {baseVersion: world.version, ...extra}), "t");

    test("马甲不嵌套：指向的条目自己已经是马甲，被拒；指向本体可以", () => {
        const masked = ok(put(start(), entry("tmp:mask", "夜行人", {}, {sameAs: "e2"})));
        const mask = masked.ids["tmp:mask"]!;
        expect(problemCodes(put(masked.world, entry("tmp:mask2", "夜行人二号", {}, {sameAs: mask})))).toEqual(["invalid-tree@sameAs"]);
        expect(put(masked.world, entry("tmp:mask3", "夜行人三号", {}, {sameAs: "e2"})).ok).toBe(true);
    });

    test("sameAs 指向自己被拒", () => {
        const world = start();
        expect(problemCodes(put(world, modified(world, "e1", (next) => (next.sameAs = "e1"))))).toEqual(["invalid-tree@sameAs"]);
    });

    test("parent 指向已删除的条目被拒；删除父条目本身可以，子条目照常存在", () => {
        const world = start();
        const gone = ok(put(world, modified(world, "e2", (next) => (next.deleted = true)))).world;
        expect(problemCodes(put(gone, entry("tmp:child", "新人", {}, {parent: "e2"})))).toEqual(["invalid-tree@parent"]);

        const parented = ok(put(world, entry("tmp:child", "孩子", {}, {parent: "e2"})));
        const child = parented.ids["tmp:child"]!;
        const orphaned = ok(put(parented.world, modified(parented.world, "e2", (next) => (next.deleted = true)))).world;
        expect(orphaned.data.entries.get(child)).toMatchObject({parent: "e2", init: {name: "孩子"}});
        expect(orphaned.line().engine.entry(child, {kind: "chapter", chapter: "ch1", edge: "end"}, "actual")).toMatchObject({name: "孩子", deleted: false});
    });

    test("非自指的环被拒：甲的父是乙之后，乙的父不能是甲；同一请求里互为父子同样被拒", () => {
        const world = start();
        const first = ok(put(world, modified(world, "e1", (next) => (next.parent = "e2")))).world;
        expect(problemCodes(put(first, modified(first, "e2", (next) => (next.parent = "e1"))))).toEqual(["invalid-tree@parent"]);

        const both = world.publish(request([
            {ref: {kind: "entry", id: "e1"}, after: modified(world, "e1", (next) => (next.parent = "e2"))},
            {ref: {kind: "entry", id: "e2"}, after: modified(world, "e2", (next) => (next.parent = "e1"))},
        ], {baseVersion: 1}), "t");
        expect(problemCodes(both)).toContain("invalid-tree@parent");
        expect(both.ok).toBe(false);
    });
});

describe("canon.model 输出 23：父条目删除后", () => {
    test("子条目照常存在、照常能改；新写的 parent 指向已删除的条目才拒收", () => {
        const base = start();
        const moved = ok(base.publish(request([{ref: {kind: "entry", id: "e2"}, after: {...structuredClone(base.data.entries.get("e2")!), parent: "e1"}}], {baseVersion: 1}), "t"));
        const parent = moved.world.data.entries.get("e1")!;
        const gone = ok(moved.world.publish(request([{ref: {kind: "entry", id: "e1"}, after: {...structuredClone(parent), deleted: true}}], {baseVersion: 2}), "t"));
        const child = gone.world.data.entries.get("e2")!;
        expect(gone.world.publish(request([{ref: {kind: "entry", id: "e2"}, after: {...structuredClone(child), folder: "别处"}}], {baseVersion: 3}), "t").ok).toBe(true);
        const orphan = ok(gone.world.publish(request([{ref: {kind: "entry", id: "tmp:x"}, after: entry("tmp:x", "新人")}], {baseVersion: 3}), "t"));
        const newId = orphan.ids["tmp:x"]!;
        const moveUnder = orphan.world.publish(request([{ref: {kind: "entry", id: newId}, after: {...structuredClone(orphan.world.data.entries.get(newId)!), parent: "e1"}}], {baseVersion: 4}), "t");
        expect(moveUnder.ok === false && moveUnder.failure.code === "validation-failed" && moveUnder.failure.problems.map((problem) => problem.code)).toEqual(["invalid-tree"]);
    });
});

describe("canon.project 失败码 not-found（补）：对象、修订不存在", () => {
    test("还原不存在的修订、改一个不存在又不是 tmp: 的对象：各得 not-found", () => {
        const world = start();
        expect(world.revert("r404", false, {requestId: "undo-404", by: {kind: "author"}}, "t")).toEqual({ok: false, failure: {code: "not-found"}});
        const missing = world.publish(request([{ref: {kind: "entry", id: "e404"}, after: entry("e404", "没有的人")}], {baseVersion: world.version}), "t");
        expect(missing.ok === false && missing.failure.code === "validation-failed" && missing.failure.problems.map((problem) => [problem.code, problem.ref])).toEqual([["not-found", {kind: "entry", id: "e404"}]]);
    });
});

describe("canon.components 输出 14（审查补）：列表元素子字段的差额", () => {
    test("元素子字段的加减也不悄悄舍掉", () => {
        const LIST = {id: "test.bag", label: "包", namespace: "bag", version: 1, fields: [{id: "物", label: "物", kind: "list", item: [{id: "数", label: "数", kind: "number"}]}]};
        const base = {...options(), registry: buildRegistry([LIST as never])};
        const made: Entry = {id: "tmp:x", type: "物", parent: null, folder: "", order: 0, init: {name: "包", aliases: [], summary: "", text: [], data: {bag: {type: LIST.id, version: 1, enabled: true, fields: {物: [{id: "a", label: "a", 数: 1}]}}}}};
        const world = ok(World.empty(base).publish(request([{ref: {kind: "entry", id: "tmp:x"}, after: made}], {what: "opening"}), "t")).world;
        const result = world.publish(request([{ref: {kind: "change", id: "tmp:c"}, after: change("tmp:c", "ch1", [{op: "add", at: {entry: "e1", path: "bag.物[a].数"}, value: 0.00001}])}], {baseVersion: 1}), "t");
        expect(result.ok === false && result.failure.code === "validation-failed" && result.failure.problems.map((problem) => problem.code)).toEqual(["number-out-of-range"]);
    });
});

describe("canon.model 输出 23（审查补）：只要求直接的父条目没删", () => {
    test("挂到一个活的条目下，它的上一级删了：照常写", () => {
        const base = start();
        const third = ok(base.publish(request([{ref: {kind: "entry", id: "tmp:y"}, after: entry("tmp:y", "第三人")}], {baseVersion: 1}), "t"));
        const nested = ok(third.world.publish(request([{ref: {kind: "entry", id: "e2"}, after: {...structuredClone(third.world.data.entries.get("e2")!), parent: "e1"}}], {baseVersion: 2}), "t"));
        const gone = ok(nested.world.publish(request([{ref: {kind: "entry", id: "e1"}, after: {...structuredClone(nested.world.data.entries.get("e1")!), deleted: true}}], {baseVersion: 3}), "t"));
        const newId = third.ids["tmp:y"]!;
        expect(gone.world.publish(request([{ref: {kind: "entry", id: newId}, after: {...structuredClone(gone.world.data.entries.get(newId)!), parent: "e2"}}], {baseVersion: 4}), "t").ok).toBe(true);
    });
});

describe("canon.revisions 输出 26、33：相对位置与上限", () => {
    const at = (world: World, id: string): string => world.data.changes.get(id)!.at!;
    /** 一条已在 ch1 排好键的变更（世界 `start()` 之上），后面的用例在它们的空隙里放别的。 */
    function twoBeats(): {world: World; a: string; b: string} {
        const first = ok(start().publish(request([
            {ref: {kind: "change", id: "tmp:a"}, after: change("tmp:a", "ch1", [add("e1", -1)])},
            {ref: {kind: "change", id: "tmp:b"}, after: change("tmp:b", "ch1", [add("e1", -1)])},
        ], {baseVersion: 1}), "t2"));
        return {world: first.world, a: first.ids["tmp:a"]!, b: first.ids["tmp:b"]!};
    }
    const relative = (id: string, spec: Record<string, unknown>) => ({ref: {kind: "change" as const, id}, after: change(id, "ch1", [add("e1", -1)], {at: spec as never})});
    const keysOf = (world: World, ids: readonly string[]) => ids.map((id) => at(world, id));

    test("同请求里新建的拍用临时 id 指：换成键后先后与写的一致", () => {
        const {world, a, b} = twoBeats();
        const result = ok(world.publish(request([relative("tmp:x", {after: a}), relative("tmp:y", {after: "tmp:x"}), relative("tmp:z", {before: "tmp:x"})], {baseVersion: 2}), "t3"));
        const [x, y, z] = ["tmp:x", "tmp:y", "tmp:z"].map((id) => result.ids[id]!) as [string, string, string];
        const sequence = [a, z, x, y, b].map((id) => at(result.world, id));
        expect(sequence).toEqual([...sequence].sort());
        expect(new Set(sequence).size).toBe(5);
    });

    test("同一空隙几项按 puts 先后：两项 after 先写的在前，两项 before 先写的在前，after 与 before 混写也一样", () => {
        const {world, a, b} = twoBeats();
        const afters = ok(world.publish(request([relative("tmp:p", {after: a}), relative("tmp:q", {after: a})], {baseVersion: 2}), "t3"));
        expect(keysOf(afters.world, [a, afters.ids["tmp:p"]!, afters.ids["tmp:q"]!, b]).every((key, position, list) => position === 0 || list[position - 1]! < key)).toBe(true);
        const befores = ok(world.publish(request([relative("tmp:p", {before: b}), relative("tmp:q", {before: b})], {baseVersion: 2}), "t3"));
        expect(keysOf(befores.world, [a, befores.ids["tmp:p"]!, befores.ids["tmp:q"]!, b]).every((key, position, list) => position === 0 || list[position - 1]! < key)).toBe(true);
        // `{after: a}` 与 `{before: b}` 落在同一空隙：按 puts 先后，q 写在前面所以在 p 之前。
        const mixed = ok(world.publish(request([relative("tmp:q", {before: b}), relative("tmp:p", {after: a})], {baseVersion: 2}), "t3"));
        expect(keysOf(mixed.world, [a, mixed.ids["tmp:q"]!, mixed.ids["tmp:p"]!, b]).every((key, position, list) => position === 0 || list[position - 1]! < key)).toBe(true);
    });

    test("edge 取所在线视图的最前与最后", () => {
        const {world, a, b} = twoBeats();
        const result = ok(world.publish(request([relative("tmp:first", {edge: "start"}), relative("tmp:last", {edge: "end"})], {baseVersion: 2}), "t3"));
        const [first, last] = [result.ids["tmp:first"]!, result.ids["tmp:last"]!];
        const all = [first, a, b, last].map((id) => at(result.world, id));
        expect(all).toEqual([...all].sort());
    });

    test("相对位置的拒收：互相指的成环、锚点没有先后、锚点不存在、写法不对", () => {
        const {world, a} = twoBeats();
        const codes = (puts: WriteRequest["puts"]) => {
            const result = world.publish(request(puts, {baseVersion: 2}), "t3");
            if (result.ok || result.failure.code !== "validation-failed") throw new Error("expected validation failure");
            return result.failure.problems.map((problem) => problem.code);
        };
        expect(codes([relative("tmp:x", {after: "tmp:y"}), relative("tmp:y", {after: "tmp:x"})])).toEqual(["invalid-at"]);
        // 没有先后的锚点：同请求里没写 `at` 的拍要等第一次讲到时才有先后，不能当锚点。
        const unplaced = {ref: {kind: "change" as const, id: "tmp:u"}, after: written("tmp:u", {kind: "unscheduled"}, [add("e1", -1)])};
        expect(codes([unplaced, relative("tmp:x", {after: "tmp:u"})])).toEqual(["invalid-at"]);
        expect(codes([relative("tmp:x", {after: "c999"})])).toEqual(["invalid-at"]);
        expect(codes([relative("tmp:x", {after: a, before: a})])).toEqual(["invalid-at"]);
        expect(codes([relative("tmp:x", {edge: "middle"})])).toEqual(["invalid-at"]);
    });

    test("一次请求写的对象超过 2000：too-large，不发布", () => {
        const puts = Array.from({length: 2001}, (_, index) => relative(`tmp:n${String(index)}`, {edge: "end"}));
        expect(start().publish(request(puts, {baseVersion: 1}), "t2")).toEqual({ok: false, failure: {code: "too-large", objects: 2001, limit: 2000}});
    });
});

describe("canon.revisions 输出 30：讲述的写入", () => {
    // ch2 的正文是“她花了两千买药。又花了三千五。”：下面的原句在这一章里的先后是 买药 < 三千五 之前的“她花了”……
    const FIRST = "她花了两千买药";
    const SECOND = "又花了三千五";
    const MIDDLE = "两千";

    const told = (id: string, source: "chapter" | "outline", extra: Record<string, unknown> = {}) => ({id, source, chapter: "ch2", ...(source === "chapter" ? {quote: FIRST} : {anchor: "测试"}), ...extra});
    /** 一条只有正文讲述的变更（没有先后键、不写 `order`）。 */
    function spoken(id: string, quote: string, extra: Partial<StoryChangeDraft> = {}) {
        return {ref: {kind: "change" as const, id}, after: written(id, {kind: "unscheduled"}, [], {told: [{source: "chapter", chapter: "ch2", quote}], ...extra})};
    }
    const orderOf = (world: World, id: string, position = 0) => world.data.changes.get(id)!.told[position]!.order;

    test("没给 order：正文讲述排在发生点在它前面的最后一条之后，没有时排最前，后面的各加一；细纲排在已有之后", () => {
        const first = ok(start().publish(request([spoken("tmp:late", SECOND)], {baseVersion: 1}), "t2"));
        const late = first.ids["tmp:late"]!;
        expect(orderOf(first.world, late)).toBe(1);
        // 发生点更靠前：排在最前，原来那条顺延成 2（不在请求里，走派生）。
        const second = ok(first.world.publish(request([spoken("tmp:early", FIRST)], {baseVersion: 2}), "t3"));
        const early = second.ids["tmp:early"]!;
        expect([orderOf(second.world, early), orderOf(second.world, late)]).toEqual([1, 2]);
        expect(second.revision.ops.map((op) => (op.kind === "chapters" ? "chapters" : `${op.kind}:${op.ref.id}`)).sort()).toEqual([`create:${early}`, `modify:${late}`].sort());
        // 发生点在两条之间：排在前一条之后，后一条顺延。
        const third = ok(second.world.publish(request([spoken("tmp:mid", MIDDLE)], {baseVersion: 3}), "t4"));
        const mid = third.ids["tmp:mid"]!;
        expect([early, mid, late].map((id) => orderOf(third.world, id))).toEqual([1, 2, 3]);
        // 细纲讲述排在本章已有之后。
        const outline = ok(third.world.publish(request([{ref: {kind: "change", id: "tmp:o"}, after: written("tmp:o", {kind: "unscheduled"}, [], {told: [{source: "outline", chapter: "ch2", anchor: "纲"}]})}], {baseVersion: 4}), "t5"));
        expect(orderOf(outline.world, outline.ids["tmp:o"]!)).toBe(4);
    });

    test("order 超过 1 000 000：写入者给的与顺延以后的都拒收（order-out-of-range）", () => {
        const reasons = (result: WriteResult) => (result.ok || result.failure.code !== "validation-failed" ? [] : result.failure.problems.map((problem) => [problem.code, problem.reason]));
        expect(reasons(start().publish(request([spoken("tmp:x", FIRST, {told: [{source: "chapter", chapter: "ch2", quote: FIRST, order: 1_000_001}] as never})], {baseVersion: 1}), "t2"))).toEqual([["invalid-telling", "order-out-of-range"]]);
        const full = ok(start().publish(request([spoken("tmp:late", SECOND, {told: [{source: "chapter", chapter: "ch2", quote: SECOND, order: 1_000_000}] as never})], {baseVersion: 1}), "t2"));
        expect(reasons(full.world.publish(request([spoken("tmp:early", FIRST)], {baseVersion: 2}), "t3"))).toEqual([["invalid-telling", "order-out-of-range"]]);
    });

    test("来源只能从细纲转正文且同章同 id；正文讲述不换章", () => {
        const base = ok(start().publish(request([{ref: {kind: "change", id: "tmp:c"}, after: written("tmp:c", {kind: "unscheduled"}, [], {told: [{source: "outline", chapter: "ch2", anchor: "纲"}, {source: "chapter", chapter: "ch2", quote: FIRST}]})}], {baseVersion: 1}), "t2"));
        const id = base.ids["tmp:c"]!;
        const current = base.world.data.changes.get(id)!;
        const [outline, chapterTelling] = current.told as [(typeof current.told)[number], (typeof current.told)[number]];
        const edit = (nextTold: unknown[]) => base.world.publish(request([{ref: {kind: "change", id}, after: {...structuredClone(current), told: nextTold} as never}], {baseVersion: 2}), "t3");
        const reasons = (result: WriteResult) => (result.ok || result.failure.code !== "validation-failed" ? ["ok"] : result.failure.problems.map((problem) => String(problem.reason)));
        expect(reasons(edit([{...outline, source: "chapter", quote: SECOND}, chapterTelling]))).toEqual(["ok"]);
        expect(reasons(edit([{...outline, source: "chapter", chapter: "ch3", quote: "风信子来了"}, chapterTelling]))).toEqual(["source-change"]);
        expect(reasons(edit([outline, {...chapterTelling, source: "outline", anchor: "x"}]))).toEqual(["source-change"]);
        expect(reasons(edit([outline, {...chapterTelling, chapter: "ch3", quote: "风信子来了"}]))).toEqual(["written-telling-moved"]);
        // 同一章里只改 order 照常。
        expect(reasons(edit([outline, {...chapterTelling, order: 7}]))).toEqual(["ok"]);
    });

    test("不给 id 的转正文：并入同章恰好一条原样留着的细纲讲述；几条时 telling-ambiguous；没有时新建", () => {
        const base = ok(start().publish(request([{ref: {kind: "change", id: "tmp:c"}, after: written("tmp:c", {kind: "unscheduled"}, [], {told: [{source: "outline", chapter: "ch2", anchor: "纲"}]})}, {ref: {kind: "change", id: "tmp:d"}, after: written("tmp:d", {kind: "unscheduled"}, [], {told: [{source: "outline", chapter: "ch2", anchor: "甲"}, {source: "outline", chapter: "ch2", anchor: "乙"}]})}], {baseVersion: 1}), "t2"));
        const [c, d] = [base.ids["tmp:c"]!, base.ids["tmp:d"]!];
        const put = (id: string, extraTold: unknown) => base.world.publish(request([{ref: {kind: "change", id}, after: {...structuredClone(base.world.data.changes.get(id)!), told: [...base.world.data.changes.get(id)!.told, extraTold]} as never}], {baseVersion: 2}), "t3");
        const outlineOf = base.world.data.changes.get(c)!.told[0]!;
        const merged = ok(put(c, {source: "chapter", chapter: "ch2", quote: FIRST}));
        expect(merged.world.data.changes.get(c)!.told).toEqual([{id: outlineOf.id, source: "chapter", chapter: "ch2", order: outlineOf.order, quote: FIRST}]);
        const ambiguous = put(d, {source: "chapter", chapter: "ch2", quote: FIRST});
        expect(ambiguous.ok === false && ambiguous.failure.code === "validation-failed" && ambiguous.failure.problems.map((problem) => [problem.code, problem.detail])).toEqual([["telling-ambiguous", base.world.data.changes.get(d)!.told.map((telling) => telling.id)]]);
        // 别的章的细纲不算候选：新建。
        const elsewhere = ok(put(c, {source: "chapter", chapter: "ch3", quote: "风信子来了"}));
        expect(elsewhere.world.data.changes.get(c)!.told).toHaveLength(2);
    });

    test("派生对象的版本冲突：别的修订改过同章别的拍之后，带旧 baseVersion 往章首插一条正文讲述得 version-conflict，列出被顺延的拍", () => {
        const first = ok(start().publish(request([spoken("tmp:late", SECOND)], {baseVersion: 1}), "t2"));
        const late = first.ids["tmp:late"]!;
        const touched = structuredClone(first.world.data.changes.get(late)!);
        const second = ok(first.world.publish(request([{ref: {kind: "change", id: late}, after: {...touched, text: "改过"}}], {baseVersion: 2}), "t3"));
        const stale = second.world.publish(request([spoken("tmp:early", FIRST)], {baseVersion: 2}), "t4");
        expect(stale.ok).toBe(false);
        if (stale.ok || stale.failure.code !== "version-conflict") throw new Error("expected version-conflict");
        expect(stale.failure.objects.filter((object) => object.changed).map((object) => object.ref.id)).toEqual([late]);
        expect(stale.failure.objects.filter((object) => !object.changed)).toHaveLength(1);
    });

    test("给了 order 且与同章已有讲述撞号：未动 order 的讲述从撞处依次顺延并记进 impact.shifted（插在前面、挪到前面、跨章挪入、多条插入、不撞号不顺延）", () => {
        // 先放两条细纲讲述 order 1、2，再插一条 order 5（中间留空隙）。
        const r1 = ok(start().publish(request([
            {ref: {kind: "change", id: "tmp:a"}, after: written("tmp:a", {kind: "unscheduled"}, [], {told: [{source: "outline", chapter: "ch2", anchor: "甲", order: 1}]})},
            {ref: {kind: "change", id: "tmp:b"}, after: written("tmp:b", {kind: "unscheduled"}, [], {told: [{source: "outline", chapter: "ch2", anchor: "乙", order: 2}]})},
            {ref: {kind: "change", id: "tmp:c"}, after: written("tmp:c", {kind: "unscheduled"}, [], {told: [{source: "outline", chapter: "ch2", anchor: "丙", order: 5}]})},
        ], {baseVersion: 1}), "t2"));
        const [a, b, c] = [r1.ids["tmp:a"]!, r1.ids["tmp:b"]!, r1.ids["tmp:c"]!];
        expect([a, b, c].map((id) => orderOf(r1.world, id))).toEqual([1, 2, 5]);

        // 新建一条给 order 1：a、b 依次顺延成 2、3 进 impact.shifted，隔着空隙的 c 留在 5 不动。
        const r2 = ok(r1.world.publish(request([
            {ref: {kind: "change", id: "tmp:x"}, after: written("tmp:x", {kind: "unscheduled"}, [], {told: [{source: "outline", chapter: "ch2", anchor: "插", order: 1}]})},
        ], {baseVersion: 2}), "t3"));
        const x = r2.ids["tmp:x"]!;
        expect([x, a, b, c].map((id) => orderOf(r2.world, id))).toEqual([1, 2, 3, 5]);
        expect([...(r2.revision.impact.shifted ?? [])].sort()).toEqual([a, b].sort());

        // 把 c 挪到 order 2：a(2)→3、b(3)→4，x(1) 不受影响。
        const curC = structuredClone(r2.world.data.changes.get(c)!);
        const r3 = ok(r2.world.publish(request([
            {ref: {kind: "change", id: c}, after: {...curC, told: curC.told.map((t) => ({...t, order: 2}))}},
        ], {baseVersion: 3}), "t4"));
        expect([x, c, a, b].map((id) => orderOf(r3.world, id))).toEqual([1, 2, 3, 4]);
        expect([...(r3.revision.impact.shifted ?? [])].sort()).toEqual([a, b].sort());

        // 同章里不撞号的 order（如 10）：不顺延任何讲述。
        const r4 = ok(r3.world.publish(request([
            {ref: {kind: "change", id: "tmp:y"}, after: written("tmp:y", {kind: "unscheduled"}, [], {told: [{source: "outline", chapter: "ch2", anchor: "末", order: 10}]})},
        ], {baseVersion: 4}), "t5"));
        expect(r4.revision.impact.shifted).toBeUndefined();
        expect(orderOf(r4.world, r4.ids["tmp:y"]!)).toBe(10);

        // 顺延超过 MAX_TELLING_ORDER 仍被拒（order-out-of-range）。
        const rMax = ok(start().publish(request([
            {ref: {kind: "change", id: "tmp:m"}, after: written("tmp:m", {kind: "unscheduled"}, [], {told: [{source: "outline", chapter: "ch2", anchor: "满", order: 1_000_000}]})},
        ], {baseVersion: 1}), "t2"));
        const overflow = rMax.world.publish(request([
            {ref: {kind: "change", id: "tmp:n"}, after: written("tmp:n", {kind: "unscheduled"}, [], {told: [{source: "outline", chapter: "ch2", anchor: "撞", order: 1_000_000}]})},
        ], {baseVersion: 2}), "t3");
        expect(overflow.ok === false && overflow.failure.code === "validation-failed" && overflow.failure.problems.map((p) => [p.code, p.reason])).toEqual([["invalid-telling", "order-out-of-range"]]);
    });
});
