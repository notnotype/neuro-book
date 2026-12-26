/**
 * 一次改几处（docs/specs/canon/revisions.md 输出 25）：一批操作发布成一次修订；两种意图；只写初值的增删与 `element-from-change`；
 * 这一批新建的东西不能再改；同一处不改两次；临时 id 的引用；顺序用尽；预览与写入相同；章首写剧情变化能读回；显式主线；请求 id。
 * 世界是真的 `World`，夹具同 `edits.test.ts`。
 */

import {createHash} from "node:crypto";

import {describe, expect, test} from "bun:test";

import {buildRegistry, ChapterOrder, type Entry, type WriteRequest, type StoryChangeDraft} from "../src/index";
import {editEntries, previewEntries, type EntryEdits, type EntryOp} from "../src/world/entry-edits";
import {World, type WriteResult} from "../src/world/world";
import {chapter as chapterOf, keyAt, PANEL, PERSON, written as writtenDraft} from "./fixtures/world";

/** 位置换成先后键与这一章的细纲讲述：键由章号与章内序号合成，同一章里的几条变更要用不同的序号（同键写入拒收 order-taken）。 */
const placed = (chapterId: string, key: number): Pick<StoryChangeDraft, "at" | "told"> => {
    const {at, told} = writtenDraft("tmp:placed", chapterOf(chapterId, key));
    return {at, told};
};
import {readStampOf} from "../src/service/reads";
import {STAT_BAR_TAGS} from "./fixtures/tags";

const options = (chapterText = "") => ({
    order: new ChapterOrder(["ch44", "ch45", "ch50"]),
    registry: buildRegistry([PANEL, PERSON]),
    reductions: () => undefined,
    chapterText: () => chapterText,
    digest: (text: string) => createHash("sha256").update(text).digest("hex"),
});

let sequence = 0;
const id = () => `req-${String(++sequence)}`;
const author = {kind: "author"} as const;

function ok<T extends {ok: boolean}>(result: T): Extract<T, {ok: true}> {
    if (!result.ok) throw new Error(JSON.stringify((result as {failure?: unknown}).failure));
    return result as Extract<T, {ok: true}>;
}

/**
 * 星瑕（e1）：初值银白发、存款 40000，物品里初值有“魔杖”（i1）；第 44 章“买了药水”加了物品 i2，第 45 章“染成黑色”。星瑾（e2）是她的
 * 兄弟条目，顺序 1。版本 2。
 */
function world(chapterText = ""): World {
    const xia: Entry = {
        id: "tmp:xia", type: "人物", parent: null, folder: "", order: 0,
        init: {name: "星瑕", aliases: ["小瑕"], summary: "", text: [{id: "b1", source: "她是学生。"}], data: {
            panel: {type: PANEL.id, version: 1, enabled: true, fields: {存款: 40000, 魔力上限: null, 魔力: null, 物品: [{id: "i1", label: "魔杖", 数量: 1}]}, declared: []},
            character: {type: PERSON.id, version: 1, enabled: true, fields: {外观: "银白", 状态: null, 态度: null}},
        }},
    };
    const jin: Entry = {id: "tmp:jin", type: "人物", parent: null, folder: "", order: 1, init: {name: "星瑾", aliases: [], summary: "", text: [], data: {}}};
    const first = ok(World.empty(options(chapterText)).publish({requestId: id(), by: author, what: "opening", title: "开局", baseVersion: 0, puts: [{ref: {kind: "entry", id: "tmp:xia"}, after: xia}, {ref: {kind: "entry", id: "tmp:jin"}, after: jin}]} as WriteRequest, "t") as WriteResult);
    const change = (tmp: string, chapter: string, key: number, patches: unknown[]) => ({ref: {kind: "change" as const, id: tmp}, after: {id: tmp, booked: true, text: tmp.slice("tmp:".length), ...placed(chapter, key), involves: ["e1"], patches, status: "active", by: author}});
    return ok(first.world.publish({requestId: id(), by: author, what: "bookkeeping", title: "记账", baseVersion: 1, puts: [
        change("tmp:potion", "ch44", 10, [{op: "listAdd", at: {entry: "e1", path: "panel.物品"}, value: {id: "i2", label: "药水", 数量: 3}}]),
        change("tmp:dye", "ch45", 10, [{op: "set", at: {entry: "e1", path: "character.外观"}, value: "黑色"}]),
    ]} as WriteRequest, "t") as WriteResult).world;
}

const end = (chapter: string) => ({kind: "chapter" as const, chapter, edge: "end" as const});
const start = (chapter: string) => ({kind: "chapter" as const, chapter, edge: "start" as const});

function batch(ops: EntryOp[], extra: Partial<EntryEdits> = {}): EntryEdits {
    return {requestId: id(), by: author, what: "edit", baseVersion: 2, title: "改几处", position: end("ch50"), ops, ...extra};
}

function read(base: World, path: string, position = end("ch50"), entry = "e1"): unknown {
    const view = base.line().engine.entry(entry, position, "actual");
    if (view === null || typeof view === "string") return undefined;
    const [namespace, field] = path.split(".") as [string, string];
    return view.namespaces[namespace]?.fields[field]?.value;
}

function problemCode(result: {ok: boolean; failure?: unknown}): string | undefined {
    const failure = (result as {failure?: {code: string; problems?: Array<{code: string}>}}).failure;
    return failure?.code === "validation-failed" ? failure.problems?.[0]?.code : failure?.code;
}

describe("canon.revisions 输出 25：一次改几处", () => {
    test("几项一起发布成一次修订；有一项不过时整批拒收、世界不变", () => {
        const base = world();
        const done = ok(editEntries(base, batch([
            {op: "set", at: {entry: "e1", path: "panel.存款"}, value: 50000},
            {op: "set", at: {entry: "e1", path: "character.外观"}, value: "深棕"},
            {op: "aliases", entry: "e1", add: ["瑕"]},
        ]), "t"));
        expect(done.world.version).toBe(3);
        expect(done.routes.map((route) => route.kind)).toEqual(["init", "patch", "init"]);
        expect(read(done.world, "panel.存款")).toBe(50000);
        expect(read(done.world, "character.外观")).toBe("深棕");
        expect(read(done.world, "character.外观", end("ch44"))).toBe("银白");

        const refused = editEntries(base, batch([
            {op: "set", at: {entry: "e1", path: "panel.存款"}, value: 50000},
            {op: "set", at: {entry: "e1", path: "character.不存在"}, value: "x"},
        ]), "t");
        expect(refused.ok === false && refused.failure).toEqual({code: "field-unavailable", op: 1});
        expect(base.version).toBe(2);
    });

    test("设定修改给出的数，依据是作者给的：Agent 给初值写数、改写带原文依据的那一笔都收下，依据换成作者给的；Agent 直接发布没有依据的数仍拒收", () => {
        const agent = {kind: "agent", session: "s1"} as const;
        const raised = {id: "tmp:up", booked: true, text: "上限提到 120", at: placed("ch44", 20).at, told: [{source: "chapter", chapter: "ch44", quote: "上限提到 120"}], involves: ["e1"], patches: [{op: "set", at: {entry: "e1", path: "panel.魔力上限"}, value: 120, basis: {kind: "quote", quote: "上限提到 120"}}], status: "active", by: author};
        const quoted = ok(world("她把魔力上限提到 120。").publish({requestId: id(), by: author, what: "bookkeeping", title: "记账", baseVersion: 2, puts: [{ref: {kind: "change", id: "tmp:up"}, after: raised}]} as WriteRequest, "t") as WriteResult).world;
        const done = ok(editEntries(quoted, batch([
            {op: "set", at: {entry: "e1", path: "panel.存款"}, value: 50000},
            {op: "set", at: {entry: "e1", path: "panel.魔力上限"}, value: 150},
            {op: "create", id: "tmp:li", entry: {name: "星璃", kind: "人物", components: [{type: PANEL.id, fields: {存款: 300}}]}},
        ], {by: agent, what: "creative", baseVersion: 3}), "t"));
        expect(done.routes.map((route) => route.kind)).toEqual(["init", "patch", "entry"]);
        expect(read(done.world, "panel.魔力上限")).toBe(150);
        const xia = done.world.data.entries.get("e1")!;
        expect(xia.initBasis?.["panel.存款"]).toEqual({kind: "author"});
        const li = [...done.world.data.entries.values()].find((entry) => entry.init.name === "星璃")!;
        expect(li.initBasis?.["panel.存款"]).toEqual({kind: "author"});
        const up = [...done.world.data.changes.values()].find((change) => change.text === "上限提到 120")!;
        expect(up.patches[0]).toMatchObject({value: 150, basis: {kind: "author"}});
        // 作者改同一笔也照收（原来只换值、留着引文，作者同样被拒成 basis-mismatch）。
        expect(editEntries(quoted, batch([{op: "set", at: {entry: "e1", path: "panel.魔力上限"}, value: 140}], {baseVersion: 3}), "t").ok).toBe(true);
        // 记账一类的写入不走 editEntries：Agent 直接发布、初值里的数没有依据，照旧拒收。
        const bare = structuredClone(xia);
        bare.init.data.panel!.fields.存款 = 60000;
        delete bare.initBasis;
        const refused = done.world.publish({requestId: id(), by: agent, what: "bookkeeping", title: "记账", baseVersion: done.world.version, puts: [{ref: {kind: "entry", id: "e1"}, after: bare}]} as WriteRequest, "t");
        expect(problemCode(refused)).toBe("number-without-basis");
    });

    test("补“作者给的”的边界：只补这次新写或改了的数，没改的、同值写回的依据照旧；加字段带初值也补；任务写的数不补、照旧拒收", () => {
        const agent = {kind: "agent", session: "s1"} as const;
        const raised = {id: "tmp:up", booked: true, text: "上限提到 120", at: placed("ch44", 20).at, told: [{source: "chapter", chapter: "ch44", quote: "上限提到 120"}], involves: ["e1"], patches: [{op: "set", at: {entry: "e1", path: "panel.魔力上限"}, value: 120, basis: {kind: "quote", quote: "上限提到 120"}}], status: "active", by: author};
        const quoted = ok(world("她把魔力上限提到 120。").publish({requestId: id(), by: author, what: "bookkeeping", title: "记账", baseVersion: 2, puts: [{ref: {kind: "change", id: "tmp:up"}, after: raised}]} as WriteRequest, "t") as WriteResult).world;
        // 改的是同一个条目初值里的文字：存款没动，不补依据。
        const text = ok(editEntries(quoted, batch([{op: "set", at: {entry: "e1", path: "character.状态"}, value: "受伤"}], {by: agent, what: "creative", baseVersion: 3}), "t"));
        expect(text.routes).toEqual([{kind: "init"}]);
        expect(text.world.data.entries.get("e1")!.initBasis?.["panel.存款"]).toBeUndefined();
        // 同值写回那一笔：补丁没有变化，不写（同原来的 accumulated-value），引文不被换掉。
        const same = editEntries(quoted, batch([{op: "set", at: {entry: "e1", path: "panel.魔力上限"}, value: 120}], {by: agent, what: "creative", baseVersion: 3}), "t");
        expect(same.ok === false && same.failure.code).toBe("accumulated-value");
        const added = ok(editEntries(quoted, batch([{op: "fieldAdd", entry: "e1", namespace: "panel", field: {label: "幸运", kind: "number"}, value: 7}], {by: agent, what: "creative", baseVersion: 3}), "t"));
        expect(added.world.data.entries.get("e1")!.initBasis?.["panel.幸运"]).toEqual({kind: "author"});
        const task = editEntries(quoted, batch([{op: "set", at: {entry: "e1", path: "panel.存款"}, value: 50000}], {by: {kind: "task", name: "记账"}, what: "creative", baseVersion: 3}), "t");
        expect(problemCode(task)).toBe("number-without-basis");
    });

    test("名字空着：新建与改名只有空白都拒收、世界不变；改名去掉首尾空白", () => {
        const base = world();
        for (const op of [
            {op: "set", at: {entry: "e1", path: "entry.name"}, value: "  　"},
            {op: "create", id: "tmp:blank", entry: {name: " ", kind: "人物"}},
        ] satisfies EntryOp[]) expect(problemCode(editEntries(base, batch([op]), "t"))).toBe("name-empty");
        expect(base.version).toBe(2);
        const done = ok(editEntries(base, batch([{op: "set", at: {entry: "e1", path: "entry.name"}, value: " 夜王 "}]), "t"));
        expect(done.world.data.entries.get("e1")!.init.name).toBe("夜王");
    });

    test("剧情变化：这一批的字段操作合成一条变更，落在读取位置；章首写下的值在它之后读得回", () => {
        const base = world();
        const done = ok(editEntries(base, batch([
            {op: "set", at: {entry: "e1", path: "character.状态"}, value: "受伤"},
            {op: "listAdd", at: {entry: "e1", path: "panel.物品"}, element: {label: "绷带", 数量: 2}},
            {op: "add", at: {entry: "e1", path: "panel.存款"}, delta: -500},
        ], {intent: "story", position: start("ch50")}), "t"));
        const created = done.revision.ops.filter((op) => op.kind === "create");
        expect(created).toHaveLength(1);
        const change = created[0]!.after as {patches: Array<{op: string}>; at: string};
        // 第 50 章开头落在第 45 章那条之后（先后键比它大）。
        expect(change.at > keyAt(45, 10)).toBe(true);
        expect(change.patches.map((patch) => patch.op)).toEqual(["set", "listAdd", "add"]);
        expect(read(done.world, "character.状态")).toBe("受伤");
        expect(read(done.world, "panel.存款")).toBe(39500);
        // 元素 id 按 i 加序号生成，避开初值（i1）与变更（i2）里用过的。
        expect((read(done.world, "panel.物品") as Array<{id: string}>).map((item) => item.id)).toEqual(["i1", "i2", "i3"]);
        expect(read(done.world, "panel.存款", end("ch45"))).toBe(40000);
    });

    test("改设定的列表元素：只有完全来自初值、没被变更碰过的才按初值改或去掉", () => {
        const base = world();
        // i1 只在初值里（第 44 章加的是 i2）：改它的数量写回初值。
        const own = ok(editEntries(base, batch([{op: "set", at: {entry: "e1", path: "panel.物品[i1].数量"}, value: 2}]), "t"));
        expect(own.routes).toEqual([{kind: "init"}]);
        expect(own.world.data.entries.get("e1")!.init.data.panel!.fields.物品).toEqual([{id: "i1", label: "魔杖", 数量: 2}]);
        // i2 是第 44 章的变更加的：改设定拒收，指向剧情变化。
        expect(problemCode(editEntries(base, batch([{op: "set", at: {entry: "e1", path: "panel.物品[i2].数量"}, value: 5}]), "t"))).toBe("element-from-change");
        expect(problemCode(editEntries(base, batch([{op: "listRemove", at: {entry: "e1", path: "panel.物品[i2]"}}]), "t"))).toBe("element-from-change");
        // 剧情变化可以去掉它。
        const removed = ok(editEntries(base, batch([{op: "listRemove", at: {entry: "e1", path: "panel.物品[i2]"}}], {intent: "story"}), "t"));
        expect((read(removed.world, "panel.物品") as Array<{id: string}>).map((item) => item.id)).toEqual(["i1"]);
        // 初值里的 i1 可以按改设定去掉。
        const gone = ok(editEntries(base, batch([{op: "listRemove", at: {entry: "e1", path: "panel.物品[i1]"}}]), "t"));
        expect((read(gone.world, "panel.物品") as Array<{id: string}>).map((item) => item.id)).toEqual(["i2"]);
    });

    test("同一个 id 被变更去掉又加回、整个列表被赋值过：都算碰过", () => {
        const base = world();
        const touched = ok(editEntries(base, batch([{op: "listRemove", at: {entry: "e1", path: "panel.物品[i1]"}}, {op: "listAdd", at: {entry: "e1", path: "panel.物品"}, element: {id: "i9", label: "铃", 数量: 1}}], {intent: "story", position: end("ch45")}), "t")).world;
        const readded = ok(editEntries(touched, batch([{op: "listAdd", at: {entry: "e1", path: "panel.物品"}, element: {id: "i1", label: "魔杖", 数量: 4}}], {intent: "story", baseVersion: 3}), "t")).world;
        expect(problemCode(editEntries(readded, batch([{op: "set", at: {entry: "e1", path: "panel.物品[i1].数量"}, value: 9}], {baseVersion: 4}), "t"))).toBe("element-from-change");
        const assigned = ok(editEntries(base, batch([{op: "set", at: {entry: "e1", path: "panel.物品"}, value: [{id: "i1", label: "魔杖", 数量: 1}]}], {intent: "story"}), "t")).world;
        expect(problemCode(editEntries(assigned, batch([{op: "listRemove", at: {entry: "e1", path: "panel.物品[i1]"}}], {baseVersion: 3}), "t"))).toBe("element-from-change");
    });

    test("改设定的别名与主文字的块：增加写进初值，去掉只去初值里没被碰过的", () => {
        const base = world();
        const done = ok(editEntries(base, batch([
            {op: "aliases", entry: "e1", add: ["夜王"], remove: ["小瑕"]},
            {op: "addBlock", entry: "e1", source: "她住在学院宿舍。"},
        ]), "t"));
        const stored = done.world.data.entries.get("e1")!;
        expect(stored.init.aliases).toEqual(["夜王"]);
        expect(stored.init.text.map((block) => block.source)).toEqual(["她是学生。", "她住在学院宿舍。"]);
        const block = stored.init.text[1]!.id;
        const story = ok(editEntries(done.world, batch([{op: "aliases", entry: "e1", add: ["黑发的"]}], {intent: "story", baseVersion: 3}), "t")).world;
        expect(problemCode(editEntries(story, batch([{op: "aliases", entry: "e1", remove: ["黑发的"]}], {baseVersion: 4}), "t"))).toBe("element-from-change");
        const removed = ok(editEntries(story, batch([{op: "removeBlock", at: {entry: "e1", path: `text[${block}]`}}], {baseVersion: 4}), "t"));
        expect(removed.world.data.entries.get("e1")!.init.text.map((item) => item.id)).toEqual(["b1"]);
    });

    test("这一批新建的东西只在建它的那一项里给初值；可以引用它的临时 id", () => {
        const base = world();
        expect(problemCode(editEntries(base, batch([
            {op: "create", id: "tmp:a", entry: {name: "雾崎", kind: "人物"}},
            {op: "set", at: {entry: "tmp:a", path: "entry.summary"}, value: "x"},
        ]), "t"))).toBe("created-in-batch");
        expect(problemCode(editEntries(base, batch([
            {op: "component", entry: "e2", type: PERSON.id, action: "add"},
            {op: "set", at: {entry: "e2", path: "character.外观"}, value: "黑发"},
        ]), "t"))).toBe("created-in-batch");
        const done = ok(editEntries(base, batch([
            {op: "create", id: "tmp:group", entry: {name: "学院", kind: "组织", components: [{type: PERSON.id, fields: {外观: "古旧的塔"}}]}},
            {op: "place", entry: "e2", parent: "tmp:group"},
        ]), "t"));
        const group = done.ids["tmp:group"]!;
        expect(done.world.data.entries.get("e2")!.parent).toBe(group);
        expect(done.world.data.entries.get(group)!.init.data.character!.fields.外观).toBe("古旧的塔");
        expect(done.world.data.entries.get(group)!.order).toBe(2);
    });

    test("同一批里改同一处，或一个是另一个下面的地址：拒收", () => {
        const base = world();
        expect(problemCode(editEntries(base, batch([
            {op: "set", at: {entry: "e1", path: "panel.存款"}, value: 1},
            {op: "set", at: {entry: "e1", path: "panel.存款"}, value: 2},
        ]), "t"))).toBe("duplicate-address");
        expect(problemCode(editEntries(base, batch([
            {op: "listRemove", at: {entry: "e1", path: "panel.物品[i1]"}},
            {op: "set", at: {entry: "e1", path: "panel.物品[i1].数量"}, value: 2},
        ]), "t"))).toBe("duplicate-address");
        // 同一个临时 id 建两次、新建时同一类型列两次：不让后一份盖掉前一份，整批拒收。
        expect(problemCode(editEntries(base, batch([
            {op: "create", id: "tmp:dup", entry: {name: "甲", kind: "人物"}},
            {op: "create", id: "tmp:dup", entry: {name: "乙", kind: "人物"}},
        ]), "t"))).toBe("id-taken");
        expect(problemCode(editEntries(base, batch([
            {op: "create", id: "tmp:twice", entry: {name: "丙", kind: "人物", components: [{type: PERSON.id, fields: {外观: "金发"}}, {type: PERSON.id}]}},
        ]), "t"))).toBe("duplicate-address");
        // 同一个列表加两项不算同一处。
        ok(editEntries(base, batch([
            {op: "listAdd", at: {entry: "e1", path: "panel.物品"}, element: {label: "铃", 数量: 1}},
            {op: "listAdd", at: {entry: "e1", path: "panel.物品"}, element: {label: "镜", 数量: 1}},
        ]), "t"));
    });

    test("模块：加上的字段都是未知；去掉保留数据，再加回来去掉标记；条目读取列出去掉过的", () => {
        const base = world();
        const added = ok(editEntries(base, batch([{op: "component", entry: "e2", type: PERSON.id, action: "add"}]), "t")).world;
        expect(added.data.entries.get("e2")!.init.data.character).toEqual({type: PERSON.id, version: 1, enabled: true, fields: {外观: null, 状态: null, 态度: null}});
        const removed = ok(editEntries(base, batch([{op: "component", entry: "e1", type: PERSON.id, action: "remove"}]), "t")).world;
        const view = removed.line().engine.entry("e1", end("ch50"), "actual");
        expect(view !== null && typeof view !== "string" && view.removedComponents).toEqual([{namespace: "character", type: PERSON.id}]);
        const back = ok(editEntries(removed, batch([{op: "component", entry: "e1", type: PERSON.id, action: "add"}], {baseVersion: 3}), "t")).world;
        expect(back.data.entries.get("e1")!.init.data.character!.removed).toBeUndefined();
        expect(back.data.entries.get("e1")!.init.data.character!.fields.外观).toBe("银白");
    });

    test("移动：放在某项之后取中数，数用尽时拒收；删除与恢复", () => {
        const base = world();
        const moved = ok(editEntries(base, batch([{op: "place", entry: "e2", after: null}]), "t")).world;
        expect(moved.data.entries.get("e2")!.order).toBeLessThan(moved.data.entries.get("e1")!.order);
        const tight = ok(editEntries(base, batch([{op: "create", id: "tmp:x", entry: {name: "甲", kind: "物品"}}]), "t")).world;
        // 把两个兄弟的顺序挤到相邻的两个浮点数：中数落不进两者之间。
        const squeezed = ok(tight.publish({requestId: id(), by: author, what: "edit", title: "挤", baseVersion: 3, puts: [{ref: {kind: "entry", id: "e1"}, after: {...tight.data.entries.get("e1")!, order: 1}}, {ref: {kind: "entry", id: "e2"}, after: {...tight.data.entries.get("e2")!, order: 1 + Number.EPSILON}}]}, "t") as WriteResult).world;
        expect(problemCode(editEntries(squeezed, batch([{op: "place", entry: [...squeezed.data.entries.keys()].at(-1)!, after: "e1"}], {baseVersion: 4}), "t"))).toBe("order-exhausted");
        const deleted = ok(editEntries(base, batch([{op: "delete", entry: "e2"}]), "t")).world;
        expect(deleted.data.entries.get("e2")!.deleted).toBe(true);
        const restored = ok(editEntries(deleted, batch([{op: "restore", entry: "e2"}], {baseVersion: 3}), "t")).world;
        expect(restored.data.entries.get("e2")!.deleted).toBeUndefined();
    });

    test("预览与写入走同一份方案：修订的操作与带来的变化相同", () => {
        const base = world();
        const input = batch([{op: "set", at: {entry: "e1", path: "character.外观"}, value: "深棕"}, {op: "listAdd", at: {entry: "e1", path: "panel.物品"}, element: {label: "铃", 数量: 1}}]);
        const preview = ok(previewEntries(base, input, "t"));
        const written = ok(editEntries(base, input, "t"));
        expect(preview.revision.ops).toEqual(written.revision.ops);
        expect(preview.revision.impact).toEqual(written.revision.impact);
        expect(preview.routes).toEqual(written.routes);
        expect(base.version).toBe(2);
    });

    test("同一个请求 id 重发同样的输入得到第一次的结果；输入不同拒收", () => {
        const base = world();
        const input = batch([{op: "set", at: {entry: "e1", path: "panel.存款"}, value: 50000}]);
        const first = ok(editEntries(base, input, "t"));
        const again = ok(editEntries(first.world, input, "t"));
        expect(again.repeated).toBe(true);
        expect(again.revision.id).toBe(first.revision.id);
        expect(problemCode(editEntries(first.world, {...input, ops: [{op: "set", at: {entry: "e1", path: "panel.存款"}, value: 1}]}, "t"))).toBe("request-id-reused");
    });

    test("读取戳：之间有新修订，或版本没变而读取的输入变了，都拒收 stale-read", () => {
        const base = world();
        const stamp = {version: 2, input: "aaaa"};
        const now = (version: number, inputDigest: string) => ({stamp: () => ({now: {version, inputDigest}, revisions: [{id: "r3", version: 3, title: "作者改了", by: author}]})});
        const input = batch([{op: "set", at: {entry: "e1", path: "panel.存款"}, value: 1}], {readStamp: stamp});
        const newer = editEntries(base, input, "t", now(3, "aaaa1111"));
        expect(newer.ok === false && newer.failure).toMatchObject({code: "stale-read", inputChanged: false, revisions: [{id: "r3", title: "作者改了"}]});
        const drifted = editEntries(base, input, "t", now(2, "bbbb1111"));
        expect(drifted.ok === false && drifted.failure).toMatchObject({code: "stale-read", inputChanged: true});
        ok(editEntries(base, input, "t", now(2, "aaaa1111")));
    });
});

describe("canon.components 输出 4、canon.revisions 输出 25：实例字段的四个操作", () => {
    const LUCK = {op: "fieldAdd", entry: "e1", namespace: "panel", field: {label: "幸运", kind: "number"}, value: 7} as const;
    /** 校验细项的码（世界层报的没有序号）。 */
    const codes = (result: {ok: boolean; failure?: unknown}): string[] => {
        const failure = (result as {failure?: {code: string; problems?: Array<{code: string; path?: string}>}}).failure;
        return failure === undefined ? ["ok"] : failure.code === "validation-failed" ? failure.problems!.map((item) => `${item.code}:${item.path ?? ""}`) : [failure.code];
    };
    const declared = (base: World) => base.data.entries.get("e1")!.init.data.panel!.declared!;

    test("新增：id 按显示名生成、带初值、读得到；修订按字段记；给的 id 占着时拒收，免得之后按这个 id 写到别的字段上", () => {
        const done = ok(editEntries(world(), batch([LUCK]), "t"));
        expect(declared(done.world)).toEqual([{id: "幸运", label: "幸运", kind: "number"}]);
        expect(read(done.world, "panel.幸运")).toBe(7);
        expect(done.routes).toEqual([{kind: "entry"}]);
        expect(done.revision.ops[0]).toMatchObject({kind: "modify", fields: [{path: "init.data.panel.declared[幸运]"}, {path: "init.data.panel.declared#order"}, {path: "init.data.panel.fields.幸运", after: 7}]});

        // “存款”是类型固定的字段；“幸运”改了名以后 id 还占着。
        const fixed = editEntries(done.world, batch([{op: "fieldAdd", entry: "e1", namespace: "panel", field: {id: "存款", label: "金库", kind: "number"}}], {baseVersion: 3}), "t");
        expect(fixed.ok ? null : fixed.failure).toMatchObject({code: "validation-failed", problems: [{code: "id-taken", path: "ops[0]"}]});
        const renamed = ok(editEntries(done.world, batch([{op: "fieldRename", at: {entry: "e1", path: "panel.幸运"}, label: "好运"}], {baseVersion: 3}), "t")).world;
        expect(problemCode(editEntries(renamed, batch([{op: "fieldAdd", entry: "e1", namespace: "panel", field: {id: "幸运", label: "幸运", kind: "number"}, value: 50}], {baseVersion: 4}), "t"))).toBe("id-taken");
        // 不给 id：按显示名生成，避开占着的。
        const generated = ok(editEntries(renamed, batch([{op: "fieldAdd", entry: "e1", namespace: "panel", field: {label: "幸运", kind: "number"}}], {baseVersion: 4}), "t"));
        expect(declared(generated.world).map((field) => field.id)).toEqual(["幸运", "幸运2"]);
    });

    test("一对数值（本体与它的上限）在同一批里加：上限在前，本体的上限指向它，一次修订；只加本体被拒", () => {
        const pair = [
            {op: "fieldAdd", entry: "e1", namespace: "panel", field: {id: "体力上限", label: "体力上限", kind: "number"}},
            {op: "fieldAdd", entry: "e1", namespace: "panel", field: {id: "体力", label: "体力", kind: "number", max: "体力上限"}},
        ] as const;
        const done = ok(editEntries(world(), batch([...pair]), "t"));
        expect(declared(done.world)).toEqual([{id: "体力上限", label: "体力上限", kind: "number"}, {id: "体力", label: "体力", kind: "number", max: "体力上限"}]);
        expect(done.revision.ops).toHaveLength(1);
        expect(codes(editEntries(world(), batch([pair[1]]), "t"))).toEqual(["field-referenced:init.data.panel.declared[体力].max"]);
    });

    test("改名、去掉、恢复：去掉后读不到、值留着，恢复后回来；去掉过的 id 不分给新加的，同名的可以再加，这时恢复旧的被拒", () => {
        const added = ok(editEntries(world(), batch([LUCK]), "t")).world;
        const at = {entry: "e1", path: "panel.幸运"};
        const renamed = ok(editEntries(added, batch([{op: "fieldRename", at, label: "运气"}], {baseVersion: 3}), "t")).world;
        expect(declared(renamed)[0]).toMatchObject({id: "幸运", label: "运气"});

        const removed = ok(editEntries(renamed, batch([{op: "fieldRemove", at}], {baseVersion: 4}), "t")).world;
        expect(read(removed, "panel.幸运")).toBeUndefined();
        expect(removed.data.entries.get("e1")!.init.data.panel!.fields.幸运).toBe(7);
        expect(problemCode(editEntries(removed, batch([{op: "set", at, value: 9}], {baseVersion: 5}), "t"))).toBe("field-unavailable");

        const again = ok(editEntries(removed, batch([{op: "fieldAdd", entry: "e1", namespace: "panel", field: {label: "运气", kind: "text"}, value: "不错"}], {baseVersion: 5}), "t")).world;
        expect(declared(again).map((field) => [field.id, field.label, field.removed ?? false])).toEqual([["幸运", "运气", true], ["运气", "运气", false]]);
        expect(codes(editEntries(again, batch([{op: "fieldRestore", at}], {baseVersion: 6}), "t"))).toEqual(["label-taken:init.data.panel.declared[幸运].label"]);

        const restored = ok(editEntries(removed, batch([{op: "fieldRestore", at}], {baseVersion: 5}), "t")).world;
        expect(read(restored, "panel.幸运")).toBe(7);
    });

    test("初值里留着键、剧情变更的补丁指过的 id 不分给新加的字段", () => {
        const added = ok(editEntries(world(), batch([LUCK]), "t")).world;
        const told = ok(editEntries(added, batch([{op: "add", at: {entry: "e1", path: "panel.幸运"}, delta: 2}], {baseVersion: 3, intent: "story"}), "t")).world;
        // 照老办法直接删掉声明（不经操作）：值留在初值里，第 50 章的补丁还指着它。
        const entry = structuredClone(told.data.entries.get("e1")!) as Entry;
        entry.init.data.panel!.declared = [];
        const dropped = ok(told.publish({requestId: id(), by: author, what: "edit", title: "删声明", baseVersion: told.version, puts: [{ref: {kind: "entry", id: "e1"}, after: entry}]} as WriteRequest, "t") as WriteResult).world;
        const again = ok(editEntries(dropped, batch([{op: "fieldAdd", entry: "e1", namespace: "panel", field: {label: "幸运", kind: "text"}, value: "好"}], {baseVersion: dropped.version}), "t")).world;
        expect(declared(again)).toEqual([{id: "幸运2", label: "幸运", kind: "text"}]);
        expect(read(again, "panel.幸运2")).toBe("好");
        // 初值里的键也删掉、只剩补丁指着它：照样避开。
        const bare = structuredClone(dropped.data.entries.get("e1")!) as Entry;
        delete bare.init.data.panel!.fields.幸运;
        const keyless = ok(dropped.publish({requestId: id(), by: author, what: "edit", title: "删值", baseVersion: dropped.version, puts: [{ref: {kind: "entry", id: "e1"}, after: bare}]} as WriteRequest, "t") as WriteResult).world;
        const third = ok(editEntries(keyless, batch([{op: "fieldAdd", entry: "e1", namespace: "panel", field: {label: "幸运", kind: "text"}}], {baseVersion: keyless.version}), "t")).world;
        expect(declared(third).map((field) => field.id)).toEqual(["幸运2"]);
    });

    test("拒收：类型固定的字段、没有这个声明、去掉两次、恢复没去掉的、地址不是字段、类型不允许、显示名重复、上限落空", () => {
        const base = ok(editEntries(world(), batch([LUCK]), "t")).world;
        const attempt = (...ops: EntryOp[]) => editEntries(base, batch(ops, {baseVersion: 3}), "t");
        const at = {entry: "e1", path: "panel.幸运"};
        expect(problemCode(attempt({op: "fieldRemove", at: {entry: "e1", path: "panel.存款"}}))).toBe("field-fixed");
        expect(problemCode(attempt({op: "fieldRename", at: {entry: "e1", path: "panel.没有"}, label: "名字"}))).toBe("field-missing");
        expect(problemCode(attempt({op: "fieldRestore", at}))).toBe("field-missing");
        expect(problemCode(attempt({op: "fieldRemove", at: {entry: "e1", path: "panel.物品[i1]"}}))).toBe("type-mismatch");
        expect(problemCode(attempt({op: "fieldRemove", at: {entry: "e1", path: "没有这一组.幸运"}}))).toBe("element-missing");
        const removed = ok(attempt({op: "fieldRemove", at})).world;
        expect(problemCode(editEntries(removed, batch([{op: "fieldRemove", at}], {baseVersion: 4}), "t"))).toBe("field-missing");
        expect(codes(attempt({op: "fieldAdd", entry: "e1", namespace: "character", field: {label: "种族", kind: "text"}}))).toEqual(["fields-not-declarable:init.data.character.declared"]);
        expect(codes(attempt({op: "fieldAdd", entry: "e1", namespace: "panel", field: {label: "存款", kind: "number"}}))).toEqual(["label-taken:init.data.panel.declared[存款2].label"]);
        expect(codes(attempt({op: "fieldRename", at, label: "存款"}))).toEqual(["label-taken:init.data.panel.declared[幸运].label"]);
        expect(codes(attempt({op: "fieldAdd", entry: "e1", namespace: "panel", field: {label: "耐力", kind: "number", max: "没有"}}))).toEqual(["field-referenced:init.data.panel.declared[耐力].max"]);
        expect(problemCode(attempt({op: "fieldAdd", entry: "e1", namespace: "panel", field: {label: "耐力", kind: "number", removed: true} as never}))).toBe("type-mismatch");
        // 世界层报的问题对回是第几项（输出 25）：新增、改名、去掉、恢复各一例，前面垫一项别的。
        const located = (result: {ok: boolean; failure?: unknown}) => ((result as {failure?: {problems?: Array<{code: string; op?: number}>}}).failure?.problems ?? []).map((item) => `${item.code}@${String(item.op)}`);
        const filler: EntryOp = {op: "aliases", entry: "e2", add: ["小号"]};
        expect(located(attempt(filler, {op: "fieldAdd", entry: "e1", namespace: "panel", field: {label: "存款", kind: "number"}}))).toEqual(["label-taken@1"]);
        expect(located(attempt(filler, {op: "fieldAdd", entry: "e1", namespace: "panel", field: {label: "备注", kind: "text"}, value: 3}))).toEqual(["type-mismatch@1"]);
        expect(located(attempt(filler, {op: "fieldRename", at, label: "存款"}))).toEqual(["label-taken@1"]);
        const capped = ok(attempt({op: "fieldAdd", entry: "e1", namespace: "panel", field: {label: "耐力", kind: "number", max: "幸运"}})).world;
        expect(located(editEntries(capped, batch([filler, {op: "fieldRemove", at}], {baseVersion: 4}), "t"))).toEqual(["field-referenced@1"]);
        const again = ok(editEntries(removed, batch([{op: "fieldAdd", entry: "e1", namespace: "panel", field: {label: "幸运", kind: "text"}}], {baseVersion: 4}), "t")).world;
        expect(located(editEntries(again, batch([filler, {op: "fieldRestore", at}], {baseVersion: 5}), "t"))).toEqual(["label-taken@1"]);
        expect(base.version).toBe(3);
    });

    test("同一批：两项新增并存、上限可以指向同一批前一项；对刚加的字段再改、同一个字段既改名又去掉都拒收", () => {
        const base = world();
        const cap = {op: "fieldAdd", entry: "e1", namespace: "panel", field: {label: "幸运上限", kind: "number"}, value: 10} as const;
        const done = ok(editEntries(base, batch([cap, {...LUCK, field: {...LUCK.field, max: "幸运上限"}}]), "t")).world;
        expect(declared(done).map((field) => field.id)).toEqual(["幸运上限", "幸运"]);
        expect(problemCode(editEntries(base, batch([LUCK, {op: "set", at: {entry: "e1", path: "panel.幸运"}, value: 9}]), "t"))).toBe("created-in-batch");
        const at = {entry: "e1", path: "panel.幸运"};
        expect(problemCode(editEntries(done, batch([{op: "fieldRename", at, label: "运气"}, {op: "fieldRemove", at}], {baseVersion: 3}), "t"))).toBe("duplicate-address");
        expect(problemCode(editEntries(done, batch([{op: "set", at, value: 9}, {op: "fieldRemove", at}], {baseVersion: 3}), "t"))).toBe("duplicate-address");
    });

    test("新加一个模块、新建条目时带上它自己的字段声明；同一批里再给这个模块加字段被拒", () => {
        const base = world();
        const removed = ok(editEntries(base, batch([{op: "component", entry: "e1", type: PANEL.id, action: "remove"}]), "t")).world;
        expect(problemCode(editEntries(base, batch([{op: "component", entry: "e2", type: PANEL.id, action: "add"}, {op: "fieldAdd", entry: "e2", namespace: "panel", field: {label: "幸运", kind: "number"}}]), "t"))).toBe("created-in-batch");
        const added = ok(editEntries(removed, batch([{op: "component", entry: "e2", type: PANEL.id, action: "add", declare: [{label: "幸运", kind: "number"}], fields: {幸运: 3}}], {baseVersion: 3}), "t")).world;
        expect(added.data.entries.get("e2")!.init.data.panel).toMatchObject({declared: [{id: "幸运", label: "幸运", kind: "number"}], fields: {幸运: 3, 存款: null}});

        const created = ok(editEntries(base, batch([{op: "create", id: "tmp:n", entry: {name: "彗", kind: "人物", components: [{type: PANEL.id, declare: [{label: "战绩", kind: "text"}, {id: "幸运", label: "幸运", kind: "number"}], fields: {战绩: "三胜"}}]}}]), "t"));
        expect(created.world.data.entries.get(created.ids["tmp:n"]!)!.init.data.panel).toMatchObject({declared: [{id: "战绩"}, {id: "幸运"}], fields: {战绩: "三胜", 幸运: null}});

        // 新建的模块里给的 id 撞了固定字段或同一批的另一条、初值写到不是这个模块字段的键上：拒收，不把值落到别处。
        const create = (component: Record<string, unknown>) => editEntries(base, batch([{op: "create", id: "tmp:m", entry: {name: "雾", kind: "人物", components: [{type: PANEL.id, ...component}]}} as EntryOp]), "t");
        expect(problemCode(create({declare: [{id: "存款", label: "私房钱", kind: "number"}], fields: {存款: 5}}))).toBe("id-taken");
        expect(problemCode(create({declare: [{id: "幸运", label: "幸运", kind: "number"}, {id: "幸运", label: "运气", kind: "number"}]}))).toBe("id-taken");
        expect(problemCode(create({fields: {运气: "abc"}}))).toBe("unknown-field");

        // 去掉过的模块加回来时带的声明照加（同 fieldAdd），去掉时不能带声明与初值。
        const told = ok(editEntries(base, batch([{op: "fieldAdd", entry: "e1", namespace: "panel", field: {label: "幸运", kind: "number"}}]), "t")).world;
        const gone = ok(editEntries(told, batch([{op: "component", entry: "e1", type: PANEL.id, action: "remove"}], {baseVersion: 3}), "t")).world;
        const back = ok(editEntries(gone, batch([{op: "component", entry: "e1", type: PANEL.id, action: "add", declare: [{label: "运气", kind: "number"}], fields: {运气: 3}}], {baseVersion: 4}), "t")).world;
        expect(back.data.entries.get("e1")!.init.data.panel).toMatchObject({declared: [{id: "幸运"}, {id: "运气"}], fields: {运气: 3}});
        expect(problemCode(editEntries(told, batch([{op: "component", entry: "e1", type: PANEL.id, action: "remove", declare: [{label: "x", kind: "text"}]}], {baseVersion: 3}), "t"))).toBe("type-mismatch");
        expect(problemCode(editEntries(told, batch([{op: "component", entry: "e1", type: PANEL.id, action: "remove", fields: {存款: 1}}], {baseVersion: 3}), "t"))).toBe("type-mismatch");
    });

    test("还原：加一项、去掉各还原一次；旧条目的数据里没有声明的列表时，第一次加的那一项要连同之后的一起还原", () => {
        const added = ok(editEntries(world(), batch([LUCK]), "t"));
        const removed = ok(editEntries(added.world, batch([{op: "fieldRemove", at: {entry: "e1", path: "panel.幸运"}}], {baseVersion: 3}), "t"));
        const back = removed.world.revert(removed.revision.id, false, {requestId: id(), by: author}, "t") as WriteResult;
        expect(read(ok(back).world, "panel.幸运")).toBe(7);
        const gone = ok(back).world.revert(added.revision.id, false, {requestId: id(), by: author}, "t") as {ok: false; failure: {code: string; dependents: readonly string[]}};
        // 还原“去掉”的那次修订之后，加它的那一次仍然有依赖（去掉、再还原去掉，改的都是这条声明）。
        expect(gone.failure.code).toBe("has-dependents");
        expect(declared(ok(ok(back).world.revert(added.revision.id, true, {requestId: id(), by: author}, "t") as WriteResult).world)).toEqual([]);

        // 人物后来才允许实例字段：星瑕的人物数据里没有 `declared`。
        const allowing = world().withOptions({...options(), registry: buildRegistry([PANEL, {...PERSON, instanceFields: true}])});
        const first = ok(editEntries(allowing, batch([{op: "fieldAdd", entry: "e1", namespace: "character", field: {label: "种族", kind: "text"}}]), "t"));
        const second = ok(editEntries(first.world, batch([{op: "fieldAdd", entry: "e1", namespace: "character", field: {label: "生日", kind: "text"}}], {baseVersion: 3}), "t"));
        expect(first.revision.ops[0]).toMatchObject({fields: [{path: "init.data.character.declared"}, {path: "init.data.character.fields.种族"}]});
        expect((second.world.revert(first.revision.id, false, {requestId: id(), by: author}, "t") as {failure: {code: string; dependents: readonly string[]}}).failure).toMatchObject({code: "has-dependents", dependents: [second.revision.id]});
    });
});

describe("canon.model 的版式、canon.revisions 输出 25 的 layout：模块的版式", () => {
    const LAYOUT = '<StatBar of="panel.魔力" />\n\n### 外观\n\n<V of="character.外观" />';
    /** `layout` 为 null 时人物类型不给默认版式。 */
    const layoutOptions = (layout: string | null = LAYOUT) => ({...options(), registry: buildRegistry([PANEL, layout === null ? PERSON : {...PERSON, layout}]), tags: STAT_BAR_TAGS});
    /** 星瑕（e1）的人物模块是 t08 以前加的、没存版式；星瑾（e2）没有模块。版本 1。 */
    const layoutWorld = (layout: string | null = LAYOUT): World => {
        const xia: Entry = {id: "tmp:xia", type: "人物", parent: null, folder: "", order: 0, init: {name: "星瑕", aliases: [], summary: "", text: [], data: {
            panel: {type: PANEL.id, version: 1, enabled: true, fields: {存款: null, 魔力上限: null, 魔力: 3, 物品: []}, declared: []},
            character: {type: PERSON.id, version: 1, enabled: true, fields: {外观: "银白", 状态: null, 态度: null}},
        }}};
        const jin: Entry = {id: "tmp:jin", type: "人物", parent: null, folder: "", order: 1, init: {name: "星瑾", aliases: [], summary: "", text: [], data: {}}};
        return ok(World.empty(layoutOptions(layout)).publish({requestId: id(), by: author, what: "opening", title: "开局", baseVersion: 0, puts: [{ref: {kind: "entry", id: "tmp:xia"}, after: xia}, {ref: {kind: "entry", id: "tmp:jin"}, after: jin}]} as WriteRequest, "t") as WriteResult).world;
    };
    const layoutOf = (base: World, entry = "e1") => base.data.entries.get(entry)!.init.data.character?.layout;
    const setLayout = (source: string | null, entry = "e1"): EntryOp => ({op: "layout", entry, type: PERSON.id, source}) as EntryOp;
    const write = (base: World, ops: EntryOp[], extra: Partial<EntryEdits> = {}) => editEntries(base, batch(ops, {baseVersion: base.version, ...extra}), "t");

    test("加模块与新建条目带的模块都存下类型此刻的默认版式；去掉再加回，存下的版式不动", () => {
        const base = layoutWorld();
        expect(layoutOf(ok(write(base, [{op: "component", entry: "e2", type: PERSON.id, action: "add"}])).world, "e2")).toBe(LAYOUT);
        const created = ok(write(base, [{op: "create", id: "tmp:new", entry: {name: "新人", kind: "人物", components: [{type: PERSON.id}]}}])).world;
        const fresh = [...created.data.entries.values()].find((entry) => entry.init.name === "新人")!;
        expect(fresh.init.data.character!.layout).toBe(LAYOUT);
        const edited = ok(write(base, [setLayout("只有一行")])).world;
        const removing = ok(write(edited, [{op: "component", entry: "e1", type: PERSON.id, action: "remove"}]));
        const adding = ok(write(removing.world, [{op: "component", entry: "e1", type: PERSON.id, action: "add"}]));
        expect(layoutOf(adding.world)).toBe("只有一行");
        // 加模块、去掉模块不算改了版式（revisions.md 输出 6）。
        expect([removing.revision.impact.layouts, adding.revision.impact.layouts]).toEqual([undefined, undefined]);
    });

    test("写版式：存规范写法；写坏的块拒收、问题对回这一项；整段太长拒收", () => {
        const base = layoutWorld();
        expect(layoutOf(ok(write(base, [setLayout('<V   of="character.外观"/>\n\n\n\n第二段')])).world)).toBe('<V of="character.外观" />\n\n第二段');
        const broken = write(base, [setLayout("第一段\n\n<div>坏掉的一块</div>")]);
        expect(broken.ok ? null : broken.failure).toMatchObject({code: "validation-failed", problems: [{code: "unsupported-markdown", op: 0, path: "init.data.character.layout", message: expect.stringContaining("(3:1)")}]});
        expect(problemCode(write(base, [setLayout("字".repeat(50_001))]))).toBe("block-too-large");
    });

    test("写版式被拒的几种：剧情意图、条目已删除、条目上没有这个模块、同一批里去掉这个模块", () => {
        const base = layoutWorld();
        expect(problemCode(write(base, [setLayout("一行")], {intent: "story", position: end("ch50")}))).toBe("op-not-in-intent");
        const deleted = ok(write(base, [{op: "delete", entry: "e1"}])).world;
        expect(problemCode(write(deleted, [setLayout("一行")]))).toBe("field-unavailable");
        expect(problemCode(write(base, [setLayout("一行", "e2")]))).toBe("element-missing");
        expect(problemCode(write(base, [setLayout("一行", "e9")]))).toBe("not-found");
        expect(problemCode(write(base, [{op: "layout", entry: "e1", type: "acme.none", source: "一行"} as EntryOp]))).toBe("component-unknown");
        expect(problemCode(write(base, [{op: "component", entry: "e1", type: PERSON.id, action: "remove"}, setLayout("一行")]))).toBe("duplicate-address");
    });

    test("从类型复制默认版式不查（没登记的标签、写坏的块）；存下的版式里原样留着的照样能存；新写的拒收", () => {
        const gauge = '<Gauge of="panel.魔力" />\n\n<V of="character.外观" />';
        const base = layoutWorld(gauge);
        const added = ok(write(base, [{op: "component", entry: "e2", type: PERSON.id, action: "add"}])).world;
        expect(layoutOf(added, "e2")).toBe(gauge);
        expect(write(added, [setLayout(`${gauge}\n\n多写一段`, "e2")]).ok).toBe(true);
        expect(problemCode(write(added, [setLayout('<Plot of="panel.魔力" />', "e2")]))).toBe("unknown-tag");
        // 默认版式里有写坏、不能放行的块（插件的默认写错了）：作者没写过它，照样能加模块；之后改别的块，原样留着的坏块不挡。
        const broken = layoutWorld("<div>坏的默认</div>\n\n第二段");
        const withBroken = ok(write(broken, [{op: "component", entry: "e2", type: PERSON.id, action: "add"}])).world;
        expect(layoutOf(withBroken, "e2")).toBe("<div>坏的默认</div>\n\n第二段");
        expect(layoutOf(ok(write(withBroken, [setLayout("<div>坏的默认</div>\n\n第二段改了", "e2")])).world, "e2")).toBe("<div>坏的默认</div>\n\n第二段改了");
        expect(problemCode(write(withBroken, [setLayout("<div>新写的坏块</div>", "e2")]))).toBe("unsupported-markdown");
    });

    test("各类型默认版式里的没登记标签进版式的基线：并进同一段新写的文字也放行（不只是原样留着的块）", () => {
        const base = layoutWorld('<Gauge of="panel.魔力" />');
        expect(write(base, [setLayout('前缀 <Gauge of="panel.魔力" />')]).ok).toBe(true);
    });

    test("插件交来的默认版式写得不规范：加模块照样能加（复制不查）、存下的就是默认，恢复默认不算改了版式", () => {
        const sloppy = '<Gone>x</Gone>  <V   of="panel.魔力"/>\r\n\r\n第二段';
        const base = layoutWorld(sloppy);
        const added = ok(write(base, [{op: "component", entry: "e2", type: PERSON.id, action: "add"}]));
        expect(layoutOf(added.world, "e2")).toBe('<Gone>x</Gone>  <V of="panel.魔力" />\n\n第二段');
        const changed = ok(write(added.world, [setLayout("改了", "e2")])).world;
        const restored = ok(write(changed, [setLayout(null, "e2")]));
        expect(restored.revision.impact.layouts).toEqual([{entry: "e2", namespace: "character"}]);
        expect(ok(write(restored.world, [setLayout(null, "e2")])).revision.impact.layouts).toBeUndefined();
    });

    test("版式的旧写法不放行主文字（rendering.md 输出 19 只看主文字）：默认版式里没登记的标签，版式里能写、主文字里拒收", () => {
        const base = layoutWorld('<Gauge of="panel.魔力" />');
        expect(write(base, [setLayout('<Gauge of="panel.魔力" />\n\n一行')]).ok).toBe(true);
        expect(problemCode(write(base, [{op: "addBlock", entry: "e1", source: '<Gauge of="panel.魔力" />'}]))).toBe("unknown-tag");
    });

    test("类型 id 有前缀关系的两个模块（acme.pre.x 与 acme.pre.x.extra）：同一批里各加、各写版式都不算改同一处", () => {
        const short = {id: "acme.pre.x", label: "短", namespace: "px", version: 1, fields: [{id: "名", label: "名", kind: "text"}]};
        const long = {id: "acme.pre.x.extra", label: "长", namespace: "pxe", version: 1, fields: [{id: "名", label: "名", kind: "text"}]};
        const jin: Entry = {id: "tmp:jin", type: "人物", parent: null, folder: "", order: 0, init: {name: "星瑾", aliases: [], summary: "", text: [], data: {}}};
        const base = ok(World.empty({...options(), registry: buildRegistry([PANEL, PERSON, short, long] as never)}).publish({requestId: id(), by: author, what: "opening", title: "开局", baseVersion: 0, puts: [{ref: {kind: "entry", id: "tmp:jin"}, after: jin}]} as WriteRequest, "t") as WriteResult).world;
        const added = ok(write(base, [{op: "component", entry: "e1", type: short.id, action: "add"}, {op: "component", entry: "e1", type: long.id, action: "add"}])).world;
        const both = ok(write(added, [{op: "layout", entry: "e1", type: short.id, source: "短的"}, {op: "layout", entry: "e1", type: long.id, source: "长的"}] as EntryOp[])).world;
        expect([both.data.entries.get("e1")!.init.data.px!.layout, both.data.entries.get("e1")!.init.data.pxe!.layout]).toEqual(["短的", "长的"]);
        // 同一个类型的结构与版式仍算同一处。
        expect(problemCode(write(added, [{op: "component", entry: "e1", type: long.id, action: "remove"}, {op: "layout", entry: "e1", type: long.id, source: "长的"}] as EntryOp[]))).toBe("duplicate-address");
    });

    test("恢复默认写进类型此刻默认版式的副本；类型换了默认，存了的不变、没存的照新的读", () => {
        const base = layoutWorld();
        const restored = ok(write(ok(write(base, [setLayout("只有一行")])).world, [setLayout(null)])).world;
        expect(layoutOf(restored)).toBe(LAYOUT);
        const upgraded = restored.withOptions(layoutOptions("新的默认"));
        expect(layoutOf(upgraded)).toBe(LAYOUT);
        expect(upgraded.options.registry.byNamespace("character")?.layout).toBe("新的默认");
        expect(layoutOf(base)).toBeUndefined();
    });

    test("只改版式的修订，带来的变化里另记一类（哪个条目的哪个模块），不算字段的值；第一次存下与默认相同的版式不算改了", () => {
        const base = layoutWorld();
        const written = ok(write(base, [setLayout("只有一行")]));
        expect([written.revision.impact.values, written.revision.impact.layouts]).toEqual([[], [{entry: "e1", namespace: "character"}]]);
        expect(ok(write(base, [setLayout(null)])).revision.impact.layouts).toBeUndefined();
    });

    test("同一批里新加的模块：要改它的版式下一批再写（created-in-batch）；去掉了的模块写版式拒收", () => {
        const base = layoutWorld();
        expect(problemCode(write(base, [{op: "component", entry: "e2", type: PERSON.id, action: "add"}, setLayout("一行", "e2")]))).toBe("created-in-batch");
        const removed = ok(write(base, [{op: "component", entry: "e1", type: PERSON.id, action: "remove"}])).world;
        expect(problemCode(write(removed, [setLayout("一行")]))).toBe("element-missing");
    });

    test("类型没给默认版式时，加模块不存版式；恢复默认是去掉存下的这一项", () => {
        const base = layoutWorld(null);
        const added = ok(write(base, [{op: "component", entry: "e2", type: PERSON.id, action: "add"}])).world;
        expect(added.data.entries.get("e2")!.init.data.character).not.toHaveProperty("layout");
        const edited = ok(write(base, [setLayout("一行")])).world;
        expect(layoutOf(edited)).toBe("一行");
        expect(layoutOf(ok(write(edited, [setLayout(null)])).world)).toBeUndefined();
    });

    test("原样写对象（puts）的版式：同样存规范写法、经写入检查", () => {
        const base = layoutWorld();
        const put = (layout: string) => {
            const next = structuredClone(base.data.entries.get("e1")!);
            next.init.data.character!.layout = layout;
            return base.publish({requestId: id(), by: author, what: "edit", title: "改", baseVersion: base.version, puts: [{ref: {kind: "entry", id: "e1"}, after: next}]} as WriteRequest, "t") as WriteResult;
        };
        expect(layoutOf(ok(put('<V   of="character.外观"/>')).world)).toBe('<V of="character.外观" />');
        expect(problemCode(put("<div>坏</div>"))).toBe("unsupported-markdown");
    });

    test("类型的默认版式变了，读取输入的摘要跟着变（model.md 输出 36）", () => {
        const base = layoutWorld();
        const stamp = (target: World) => readStampOf(target, () => null, []).inputDigest;
        expect(stamp(base.withOptions(layoutOptions("新的默认")))).not.toBe(stamp(base));
        expect(stamp(base.withOptions(layoutOptions(LAYOUT)))).toBe(stamp(base));
        // 没写默认版式与默认版式是空的不是一回事：读出来一个是“默认”、一个是存下的空，摘要要分得开。
        expect(stamp(base.withOptions(layoutOptions(null)))).not.toBe(stamp(base.withOptions(layoutOptions(""))));
    });
});
