/**
 * 世界服务上的一次改几处与按名字找条目（docs/specs/canon/revisions.md 输出 25、project.md 的 `findEntries`）：真实 `WorldService`、
 * 真实分段日志。读取戳在写队列里比：之间有新修订、或版本没变而活页夹改了章讲的线，都整批拒收、日志不动。
 */

import {createHash} from "node:crypto";

import {describe, expect, test} from "bun:test";

import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {buildRegistry, type Entry, type EntryEdits, type WriteRequest, type StoryChangeDraft} from "../src/index";
import {openTestService} from "./fixtures/service";
import {chapter as chapterOf, PANEL, PERSON, written as writtenDraft} from "./fixtures/world";

/** 位置换成先后键与这一章的细纲讲述：键由章号与章内序号合成，同一章里的几条变更要用不同的序号（同键写入拒收 order-taken）。 */
const placed = (chapterId: string, key: number): Pick<StoryChangeDraft, "at" | "told"> => {
    const {at, told} = writtenDraft("tmp:placed", chapterOf(chapterId, key));
    return {at, told};
};

const CHAPTERS = ["ch1", "ch2", "ch3"];
const registry = buildRegistry([PANEL, PERSON]);
const author = {kind: "author"} as const;
const agent = {kind: "agent", session: "s1"} as const;
let sequence = 0;
const id = () => `req-${String(++sequence)}`;
const end = (chapter: string) => ({kind: "chapter" as const, chapter, edge: "end" as const});

function person(tmp: string, name: string, extra: Partial<Entry> = {}, aliases: string[] = []): Entry {
    return {id: tmp, type: "人物", parent: null, folder: "人物", order: 0, init: {name, aliases, summary: "", text: [], data: {character: {type: PERSON.id, version: 1, enabled: true, fields: {外观: "银白", 状态: null, 态度: null}}}}, ...extra};
}

async function service(label: string) {
    const root = await createTestTmpRoot("nb-canon-entry-edits", label);
    return openTestService(root, {texts: new Map(CHAPTERS.map((chapter) => [chapter, ""])), chapters: CHAPTERS, registry});
}

async function publish(world: Awaited<ReturnType<typeof service>>, puts: WriteRequest["puts"]): Promise<Record<string, string>> {
    const result = await world.publish({requestId: id(), by: author, what: "edit", title: "写", baseVersion: world.status().version, puts});
    if (!result.ok) throw new Error(JSON.stringify(result.failure));
    return result.ids;
}

describe("一次改几处：读取戳（revisions.md 输出 25）", () => {
    test("作者在 Agent 读过之后另记了一条剧情变更：Agent 带着读取戳的写入整批拒收，日志与版本不动；戳没变时写得进去", async () => {
        const world = await service("stale");
        try {
            const xia = (await publish(world, [{ref: {kind: "entry", id: "tmp:xia"}, after: person("tmp:xia", "星瑕")}]))["tmp:xia"]!;
            const read = world.snapshot().stamp;
            const stamp = {version: read.version, input: read.inputDigest.slice(0, 12)};
            await publish(world, [{ref: {kind: "change", id: "tmp:c"}, after: {id: "tmp:c", booked: true, text: "染发", ...placed("ch2", 10), involves: [xia], patches: [{op: "set", at: {entry: xia, path: "character.外观"}, value: "黑色"}], status: "active", by: author}}]);
            const before = world.status().version;
            const refused = await world.editEntries({requestId: id(), by: agent, what: "creative", baseVersion: read.version, readStamp: stamp, title: "改外观", intent: "story", position: end("ch3"), ops: [{op: "set", at: {entry: xia, path: "character.外观"}, value: "金色"}]});
            expect(refused.ok === false && refused.failure).toMatchObject({code: "stale-read", inputChanged: false, revisions: [{title: "写"}]});
            expect(world.status().version).toBe(before);
            const fresh = world.snapshot().stamp;
            const done = await world.editEntries({requestId: id(), by: agent, what: "creative", baseVersion: fresh.version, readStamp: {version: fresh.version, input: fresh.inputDigest.slice(0, 12)}, title: "改外观", intent: "story", position: end("ch3"), ops: [{op: "set", at: {entry: xia, path: "character.外观"}, value: "金色"}]});
            expect(done.ok && done.revision.by).toEqual(agent);
            expect(world.status().version).toBe(before + 1);
        } finally {
            await world.stop();
        }
    });

    test("发布了的结果带发布后的读取戳（project.md 的 editEntries）：写入者接着带它写得进去；之间作者写过就拒收；重发同一请求 id 不带", async () => {
        const world = await service("chained");
        try {
            const xia = (await publish(world, [{ref: {kind: "entry", id: "tmp:xia"}, after: person("tmp:xia", "星瑕")}]))["tmp:xia"]!;
            const edit = (stamp: {readonly version: number; readonly inputDigest: string}, value: string): EntryEdits => ({requestId: id(), by: agent, what: "creative", baseVersion: stamp.version, readStamp: {version: stamp.version, input: stamp.inputDigest.slice(0, 12)}, title: "改外观", ops: [{op: "set", at: {entry: xia, path: "character.外观"}, value}]});
            const first = edit(world.snapshot().stamp, "金色");
            const done = await world.editEntries(first);
            if (!done.ok) throw new Error(JSON.stringify(done.failure));
            expect(done.stamp).toEqual(world.snapshot().stamp);
            const again = await world.editEntries(first);
            expect(again.ok && again.repeated).toBe(true);
            expect(again.ok && again.stamp).toBeUndefined();
            const chained = await world.editEntries(edit(done.stamp!, "红色"));
            if (!chained.ok) throw new Error(JSON.stringify(chained.failure));
            await publish(world, [{ref: {kind: "entry", id: "tmp:jin"}, after: person("tmp:jin", "星瑾")}]);
            const refused = await world.editEntries(edit(chained.stamp!, "蓝色"));
            expect(refused.ok === false && refused.failure).toMatchObject({code: "stale-read", revisions: [{title: "写"}]});
        } finally {
            await world.stop();
        }
    });

    test("版本没变而活页夹改了一章讲的线：读取的输入变了，同样拒收并写明", async () => {
        const world = await service("drift");
        try {
            const xia = (await publish(world, [{ref: {kind: "entry", id: "tmp:xia"}, after: person("tmp:xia", "星瑕")}]))["tmp:xia"]!;
            const ids = await publish(world, [
                {ref: {kind: "change", id: "tmp:c1"}, after: {id: "tmp:c1", booked: true, text: "起点", ...placed("ch1", 10), involves: [xia], patches: [], status: "active", by: author}},
            ]);
            await publish(world, [{ref: {kind: "change", id: "tmp:f"}, after: {id: "tmp:f", booked: true, text: "分叉", ...placed("ch1", 20), involves: [], patches: [], status: "active", by: author, nature: "fork", fork: {line: "tmp:l", name: "支线", parent: "main", cut: ids["tmp:c1"]!, type: "branch"}} as never}]);
            const read = world.snapshot().stamp;
            const line = world.snapshot().view.lines()[0]!.id;
            await world.setChapters(CHAPTERS, new Map([["ch3", [{from: 1, line}]]]));
            expect(world.status().version).toBe(read.version);
            const refused = await world.editEntries({requestId: id(), by: agent, what: "creative", baseVersion: read.version, readStamp: {version: read.version, input: read.inputDigest.slice(0, 12)}, title: "改外观", position: end("ch3"), ops: [{op: "set", at: {entry: xia, path: "character.外观"}, value: "金色"}]});
            expect(refused.ok === false && refused.failure).toMatchObject({code: "stale-read", inputChanged: true});
        } finally {
            await world.stop();
        }
    });
});

describe("按名字找条目（project.md 的 findEntries）", () => {
    test("名字与别名按读取位置取；不列删除的；还没出场的列出、标出；全等、前缀、包含依次排；可按种类筛；翻页", async () => {
        const world = await service("find");
        try {
            // 星瑾在第 3 章开头那一拍之前出场：第 1 章末尾还没有，第 3 章末尾有了。
            const ids = await publish(world, [
                {ref: {kind: "change", id: "tmp:gate"}, after: {id: "tmp:gate", booked: true, text: "星瑾到场", ...placed("ch3", 0), involves: [], patches: [], status: "active", by: author}},
                {ref: {kind: "entry", id: "tmp:a"}, after: person("tmp:a", "星瑕", {order: 2}, ["小瑕"])},
                {ref: {kind: "entry", id: "tmp:b"}, after: person("tmp:b", "星", {order: 1})},
                {ref: {kind: "entry", id: "tmp:c"}, after: person("tmp:c", "流星雨", {order: 0})},
                {ref: {kind: "entry", id: "tmp:d"}, after: person("tmp:d", "星辰议会", {type: "组织", order: 3})},
                {ref: {kind: "entry", id: "tmp:e"}, after: person("tmp:e", "星瑾", {order: 4, appears: {kind: "before", change: "tmp:gate"}})},
                {ref: {kind: "entry", id: "tmp:gone"}, after: person("tmp:gone", "星屑", {order: 5, deleted: true})},
            ]);
            await publish(world, [{ref: {kind: "change", id: "tmp:n"}, after: {id: "tmp:n", booked: true, text: "改名", ...placed("ch2", 10), involves: [ids["tmp:a"]!], patches: [{op: "set", at: {entry: ids["tmp:a"]!, path: "entry.name"}, value: "夜王"}], status: "active", by: author}}]);

            const atEnd = world.findEntries({query: "星", position: end("ch3")});
            if (typeof atEnd === "string") throw new Error(atEnd);
            expect(atEnd.items.map((item) => item.name)).toEqual(["星", "星辰议会", "星瑾", "流星雨"]);
            expect(atEnd.items.find((item) => item.name === "星瑾")!.appeared).toBe(true);
            const early = world.findEntries({query: "星", position: end("ch1")});
            if (typeof early === "string") throw new Error(early);
            expect(early.items.map((item) => item.name)).toEqual(["星", "星瑕", "星辰议会", "星瑾", "流星雨"]);
            expect(early.items.find((item) => item.name === "星瑾")!.appeared).toBe(false);

            const alias = world.findEntries({query: "小瑕", position: end("ch3")});
            if (typeof alias === "string") throw new Error(alias);
            expect(alias.items).toEqual([{id: ids["tmp:a"]!, name: "夜王", kind: "人物", parent: null, appeared: true, matchedAlias: "小瑕"}]);

            const groups = world.findEntries({query: "", kinds: ["组织"], position: end("ch3")});
            if (typeof groups === "string") throw new Error(groups);
            expect(groups.items.map((item) => item.name)).toEqual(["星辰议会"]);

            const first = world.findEntries({query: "星", position: end("ch3")}, undefined, 2);
            if (typeof first === "string" || first.cursor === undefined) throw new Error("no cursor");
            const second = world.findEntries({query: "星", position: end("ch3")}, first.cursor, 2);
            if (typeof second === "string") throw new Error(second);
            expect([...first.items, ...second.items].map((item) => item.name)).toEqual(["星", "星辰议会", "星瑾", "流星雨"]);
            expect(world.findEntries({query: "瑾", position: end("ch3")}, first.cursor, 2)).toBe("cursor-stale");
        } finally {
            await world.stop();
        }
    });

    test("同档按树序：上级在前、它的子条目紧跟着，再到下一个上级；同层的 order 不跨上级比", async () => {
        const world = await service("find-tree");
        try {
            await publish(world, [
                {ref: {kind: "entry", id: "tmp:p"}, after: person("tmp:p", "门甲", {order: 0})},
                {ref: {kind: "entry", id: "tmp:q"}, after: person("tmp:q", "门丙", {order: 1})},
                {ref: {kind: "entry", id: "tmp:c2"}, after: person("tmp:c2", "门子丁", {parent: "tmp:p", order: 6})},
                {ref: {kind: "entry", id: "tmp:c1"}, after: person("tmp:c1", "门子乙", {parent: "tmp:p", order: 5})},
            ]);
            const found = world.findEntries({query: "门", position: end("ch3")});
            if (typeof found === "string") throw new Error(found);
            expect(found.items.map((item) => item.name)).toEqual(["门甲", "门子乙", "门子丁", "门丙"]);
        } finally {
            await world.stop();
        }
    });
});

describe("一次读一批条目（project.md 的 entries）", () => {
    test("按树序列出没删除的；按名字或别名、种类、子孙筛；还没出场的标出；带字段时给类型的声明，条目自己声明过字段的另给全；带主文字给按块的渲染；翻页与写入后游标作废", async () => {
        const world = await service("entries");
        try {
            const panel = (fields: Record<string, unknown>, declared: Entry["init"]["data"][string]["declared"] = []) => ({panel: {type: PANEL.id, version: 1, enabled: true, fields: {存款: null, 魔力上限: null, 魔力: null, 物品: [], ...fields}, declared}});
            // 先放“路人”：存下的先后与树序不同，排序要按树来。
            const ids = await publish(world, [
                {ref: {kind: "change", id: "tmp:gate"}, after: {id: "tmp:gate", booked: true, text: "星瑾到场", ...placed("ch3", 0), involves: [], patches: [], status: "active", by: author}},
                {ref: {kind: "entry", id: "tmp:out"}, after: person("tmp:out", "路人", {order: 1})},
                {ref: {kind: "entry", id: "tmp:hall"}, after: person("tmp:hall", "学院", {type: "组织", order: 0})},
                {ref: {kind: "entry", id: "tmp:xia"}, after: {...person("tmp:xia", "星瑕", {parent: "tmp:hall", order: 1}, ["小瑕"]), init: {...person("tmp:xia", "星瑕").init, aliases: ["小瑕"], text: [{id: "b1", source: "她有 <V of=\"panel.存款\" /> 存款。"}], data: panel({存款: 300, 幸运: 7}, [{id: "幸运", label: "幸运", kind: "number"}])}}},
                {ref: {kind: "entry", id: "tmp:jin"}, after: person("tmp:jin", "星瑾", {parent: "tmp:xia", order: 0, appears: {kind: "before", change: "tmp:gate"}})},
                {ref: {kind: "entry", id: "tmp:gone"}, after: person("tmp:gone", "星屑", {parent: "tmp:hall", order: 2})},
                {ref: {kind: "entry", id: "tmp:bit"}, after: person("tmp:bit", "碎片", {parent: "tmp:gone", order: 0})},
            ]);
            // 子条目在的时候删掉上级（写入检查不让把新条目挂在已删除的条目下）。
            const removed = await world.editEntries({requestId: id(), by: author, what: "edit", baseVersion: world.status().version, title: "删", ops: [{op: "delete", entry: ids["tmp:gone"]!}]});
            if (!removed.ok) throw new Error(JSON.stringify(removed.failure));
            const read = (query: Parameters<typeof world.entries>[0], cursor?: string, limit?: number) => {
                const page = world.entries(query, cursor, limit);
                if (typeof page === "string") throw new Error(page);
                return page;
            };
            // 已删除的不列（同 findEntries）；它下面没删除的照样列，上级仍是它的 id。
            expect(read({position: end("ch1")}).items.map((item) => [item.name, item.appeared])).toEqual([["学院", true], ["星瑕", true], ["星瑾", false], ["碎片", true], ["路人", true]]);
            expect(read({name: "碎片"}).items[0]!.parent).toBe(ids["tmp:gone"]!);
            expect(read({under: ids["tmp:gone"]!}).items.map((item) => item.name)).toEqual(["碎片"]);
            expect(read({types: [PANEL.id]}).items.map((item) => item.name)).toEqual(["星瑕"]);
            expect(read({name: "小瑕"}).items.map((item) => item.name)).toEqual(["星瑕"]);
            expect(read({kinds: ["组织"]}).items.map((item) => item.name)).toEqual(["学院"]);
            expect(read({under: ids["tmp:hall"]!}).items.map((item) => item.name)).toEqual(["星瑕", "星瑾", "碎片"]);
            expect(world.entries({under: "e999"})).toBe("not-found");

            const plain = read({name: "星瑕"}).items[0]!;
            expect("namespaces" in plain || "blocks" in plain).toBe(false);
            const full = read({name: "星瑕", include: {fields: true, text: true}});
            const xia = full.items[0]!;
            expect(xia.namespaces?.panel?.fields.存款?.value).toBe(300);
            expect(full.types?.panel?.fields.map((field) => field.id)).toEqual(["存款", "魔力上限", "魔力", "物品"]);
            expect(xia.declarations?.panel?.map((field) => field.id)).toContain("幸运");
            expect(xia.declarations?.character).toBeUndefined();
            expect(JSON.stringify(xia.blocks)).toContain(">300</V>");

            const first = read({}, undefined, 3);
            const second = read({}, first.cursor, 3);
            expect([...first.items, ...second.items].map((item) => item.name)).toEqual(["学院", "星瑕", "星瑾", "碎片", "路人"]);
            expect(first.total).toBe(5);
            await publish(world, [{ref: {kind: "entry", id: "tmp:new"}, after: person("tmp:new", "新人", {order: 3})}]);
            expect(world.entries({}, first.cursor, 3)).toBe("cursor-stale");
        } finally {
            await world.stop();
        }
    });
});

describe("实例字段的操作经世界服务（components.md 输出 4）", () => {
    test("去掉的字段不在生效的声明里，另列在 removedFields；恢复以后回到声明里", async () => {
        const world = await service("instance-fields");
        try {
            const entry: Entry = {...person("tmp:xia", "星瑕"), init: {...person("tmp:xia", "星瑕").init, data: {panel: {type: PANEL.id, version: 1, enabled: true, fields: {存款: 100, 魔力上限: null, 魔力: null, 物品: []}, declared: []}}}};
            const xia = (await publish(world, [{ref: {kind: "entry", id: "tmp:xia"}, after: entry}]))["tmp:xia"]!;
            const edit = async (ops: EntryEdits["ops"]) => {
                const result = await world.editEntries({requestId: id(), by: author, what: "edit", baseVersion: world.status().version, title: "改字段", position: end("ch3"), ops});
                if (!result.ok) throw new Error(JSON.stringify(result.failure));
            };
            /** 条目读取里与字段声明有关的两项。 */
            const reading = () => {
                const read = world.entry(xia, end("ch3"), "actual");
                if (typeof read === "string" || !("declarations" in read)) throw new Error("entry is not readable");
                return {labels: (read.declarations.panel ?? []).map((field) => field.label), removed: read.removedFields};
            };
            await edit([{op: "fieldAdd", entry: xia, namespace: "panel", field: {label: "幸运", kind: "number"}, value: 7}]);
            expect(reading().labels).toContain("幸运");
            expect(reading().removed).toBeUndefined();

            await edit([{op: "fieldRemove", at: {entry: xia, path: "panel.幸运"}}]);
            expect(reading().labels).not.toContain("幸运");
            expect(reading().removed).toEqual({panel: [{id: "幸运", label: "幸运"}]});

            await edit([{op: "fieldRestore", at: {entry: xia, path: "panel.幸运"}}]);
            expect(reading().labels).toContain("幸运");
            expect(reading().removed).toBeUndefined();

            // 去掉以后类型加了一个同 id 的固定字段：生效的是固定的那一条，去掉过的这一条不再列出来给“恢复”。
            await edit([{op: "fieldRemove", at: {entry: xia, path: "panel.幸运"}}]);
            expect(reading().removed).toEqual({panel: [{id: "幸运", label: "幸运"}]});
            await world.setRegistries({registry: buildRegistry([{...PANEL, fields: [...PANEL.fields!, {id: "幸运", label: "气运", kind: "number"}]}, PERSON])});
            expect(reading()).toMatchObject({removed: undefined});
            expect(reading().labels).toContain("气运");
        } finally {
            await world.stop();
        }
    });
});
