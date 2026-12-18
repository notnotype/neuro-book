import {join} from "node:path";

import {afterEach, beforeEach, describe, expect, test} from "bun:test";
import fc from "fast-check";
import {createTestTmpRoot, removeMarkedTmpRoot, TMP_MARKER_FILE} from "@notnotype/neuro-book-test-support/tmp";

import {buildRegistry, ChapterOrder, type Entry, type Patch, type ReadPosition, type StoryChange, type WriteRequest} from "../src/index";
import type {WorldService} from "../src/node/index";
import {recordDelta} from "../src/world/edits";
import {World} from "../src/world/world";
import {openTestService} from "./fixtures/service";
import {chapter as at, PANEL, PERSON, written} from "./fixtures/world";

let root = "";
let services: WorldService[] = [];
beforeEach(async () => {
    root = await createTestTmpRoot("nb-canon-reading-tellings");
});
afterEach(async () => {
    for (const service of services) await service.stop();
    services = [];
    await removeMarkedTmpRoot(root, join(root, TMP_MARKER_FILE));
});

const author = {kind: "author"} as const;
const agent = {kind: "agent", session: "s1"} as const;
const start = (chapter: string): ReadPosition => ({kind: "chapter", chapter, edge: "start"});
const end = (chapter: string): ReadPosition => ({kind: "chapter", chapter, edge: "end"});

let sequence = 0;
const requestId = () => `reading-${String(++sequence)}`;

async function open(chapters: readonly string[]): Promise<WorldService> {
    const service = await openTestService(root, {texts: new Map(chapters.map((chapter) => [chapter, `${chapter}的正文。`])), chapters, registry: buildRegistry([PANEL, PERSON])});
    services.push(service);
    return service;
}

async function write(service: WorldService, puts: WriteRequest["puts"]) {
    const result = await service.publish({requestId: requestId(), by: author, what: "edit", title: "写入", baseVersion: service.status().version, puts});
    if (!result.ok) throw new Error(JSON.stringify(result.failure));
    return result.ids;
}

function ok<T extends {ok: boolean}>(result: T): Extract<T, {ok: true}> {
    if (!result.ok) throw new Error(JSON.stringify((result as {failure?: unknown}).failure));
    return result as Extract<T, {ok: true}>;
}

const deposit = (entry: string) => ({entry, path: "panel.存款"});
const look = (entry: string) => ({entry, path: "character.外观"});
const attitude = (entry: string) => ({entry, path: "character.态度"});

/** 星瑕：初值银白发、存款 40000、态度“冷淡”。 */
const xiaEntry: Entry = {
    id: "tmp:xia", type: "人物", parent: null, folder: "", order: 0,
    init: {name: "星瑕", aliases: [], summary: "", text: [], data: {
        panel: {type: PANEL.id, version: 1, enabled: true, fields: {存款: 40000, 魔力上限: null, 魔力: null, 物品: []}},
        character: {type: PERSON.id, version: 1, enabled: true, fields: {外观: "银白", 状态: null, 态度: "冷淡"}},
    }},
};

/** model 场景 16 的世界：第 3 章主序上讲 c3a（染成黑色）、c3b（存款加 2800），第 4 章讲 c4a（存款加 1）。 */
async function scene(chapters: readonly string[] = ["ch3", "ch4"]) {
    const service = await open(chapters);
    const xia = (await write(service, [{ref: {kind: "entry", id: "tmp:xia"}, after: xiaEntry}]))["tmp:xia"]!;
    const patch = (op: "set" | "add", path: string, value: unknown): Patch => ({op, at: {entry: xia, path}, value}) as Patch;
    const ids = await write(service, [
        {ref: {kind: "change", id: "tmp:c3a"}, after: written("tmp:c3a", at("ch3", 10), [patch("set", "character.外观", "黑色")], {text: "c3a", involves: [xia]})},
        {ref: {kind: "change", id: "tmp:c3b"}, after: written("tmp:c3b", at("ch3", 20), [patch("add", "panel.存款", 2800)], {text: "c3b", involves: [xia]})},
        {ref: {kind: "change", id: "tmp:c4a"}, after: written("tmp:c4a", at("ch4", 10), [patch("add", "panel.存款", 1)], {text: "c4a", involves: [xia]})},
    ]);
    return {service, xia, c3a: ids["tmp:c3a"]!, c3b: ids["tmp:c3b"]!, c4a: ids["tmp:c4a"]!};
}

function valueAt(service: WorldService, entry: string, position: ReadPosition, path: string): unknown {
    const view = service.world.line().engine.entry(entry, position, "actual");
    if (view === null || typeof view === "string") throw new Error(String(view));
    const [namespace, field] = path.split(".") as [string, string];
    return view.namespaces[namespace]?.fields[field]?.value;
}

async function delta(service: WorldService, xia: string, position: ReadPosition, amount: number, by: typeof author | typeof agent = author) {
    const read = valueAt(service, xia, position, "panel.存款");
    return ok(await service.recordDelta({requestId: requestId(), by, position, at: deposit(xia), delta: amount, reason: "记一笔", read: {value: read, version: service.status().version}}));
}

/** 一次记一笔新建的那条变更的 id。 */
const createdId = (result: Awaited<ReturnType<typeof delta>>): string => result.revision.ops.flatMap((op) => (op.kind === "create" ? [op.ref.id] : []))[0]!;

/** 这一章的讲述：属主、章里第几、边（读取位置的讲述才有）、类别，按章里第几排。 */
function tellingsOf(service: WorldService, chapter: string) {
    const result = service.tellings({from: chapter, to: chapter});
    if (result === "cursor-stale") throw new Error(result);
    return result.items
        .filter((item) => item.owner.kind === "change" && item.telling.chapter === chapter)
        .map((item) => ({change: item.owner.id, order: item.telling.order, edge: item.telling.edge, source: item.telling.source, class: item.class}))
        .sort((a, b) => a.order! - b.order!);
}

describe("canon.model 验收场景 16：读取位置的剧情变化读得到自己", () => {
    test("第 3 章末尾记一笔：排在 c3b 紧后面并入主序；读第 3 章末尾含它，第 3 章开头不含，第 4 章开头含", async () => {
        const {service, xia, c3b, c4a} = await scene();
        const added = await delta(service, xia, end("ch3"), -800);
        const created = service.world.data.changes.get(createdId(added))!;
        expect(created.told).toMatchObject([{source: "ui", chapter: "ch3", edge: "end"}]);
        expect(created.at! > service.world.data.changes.get(c3b)!.at!).toBe(true);
        expect(created.at! < service.world.data.changes.get(c4a)!.at!).toBe(true);
        expect(valueAt(service, xia, end("ch3"), "panel.存款")).toBe(42000);
        expect(valueAt(service, xia, start("ch3"), "panel.存款")).toBe(40000);
        expect(valueAt(service, xia, start("ch4"), "panel.存款")).toBe(42000);
        // 讲述排在本章最后，来源是界面。
        expect(tellingsOf(service, "ch3").map((item) => [item.edge, item.order])).toEqual([[undefined, 1], [undefined, 2], ["end", 3]]);
    });

    test("第 3 章开头记发色：排在 c3a 紧前面；读第 3 章开头是新值，且读不到 c3a、c3b 的补丁；再记一笔排在前一笔之后、c3a 之前，两笔都读得到", async () => {
        const {service, xia, c3a} = await scene();
        const first = ok(await service.editInPlace({requestId: requestId(), by: author, position: start("ch3"), at: look(xia), value: "深棕", read: {value: "银白", version: service.status().version}, intent: "story"}));
        expect(first.ok).toBe(true);
        expect(valueAt(service, xia, start("ch3"), "character.外观")).toBe("深棕");
        expect(valueAt(service, xia, start("ch3"), "panel.存款")).toBe(40000);
        expect(valueAt(service, xia, end("ch3"), "character.外观")).toBe("黑色");

        await delta(service, xia, start("ch3"), 5);
        expect(valueAt(service, xia, start("ch3"), "character.外观")).toBe("深棕");
        expect(valueAt(service, xia, start("ch3"), "panel.存款")).toBe(40005);
        const told = tellingsOf(service, "ch3");
        expect(told.map((item) => [item.edge, item.order])).toEqual([["start", 1], ["start", 2], [undefined, 3], [undefined, 4]]);
        expect(told[2]!.change).toBe(c3a);
        expect(valueAt(service, xia, end("ch3"), "panel.存款")).toBe(42805);
    });

    test("第 4 章又讲一次 c3b（重讲）：第 3 章末尾仍含 −800", async () => {
        const {service, xia, c3b} = await scene();
        await delta(service, xia, end("ch3"), -800);
        const current = service.object({kind: "change", id: c3b}).object as StoryChange;
        await write(service, [{ref: {kind: "change", id: c3b}, after: {...current, told: [...current.told, {source: "outline", chapter: "ch4", anchor: "重讲"}]}}]);
        expect(valueAt(service, xia, end("ch3"), "panel.存款")).toBe(42000);
        expect(valueAt(service, xia, start("ch4"), "panel.存款")).toBe(42000);
    });

    test("Agent 在第 3 章末尾记的一笔讲述来源是 note；两条读取位置的讲述标“并入”，不标补叙、预叙，按章筛变更时列出", async () => {
        const {service, xia} = await scene();
        await delta(service, xia, start("ch3"), 5);
        const note = ok(await service.recordNote({requestId: requestId(), by: agent, position: end("ch3"), at: attitude(xia), text: "把卡推了回去", read: {value: "冷淡", version: service.status().version}}));
        expect(note.ok).toBe(true);
        const told = tellingsOf(service, "ch3");
        expect(told.map((item) => [item.edge, item.source, item.class])).toEqual([["start", "ui", "merged"], [undefined, "outline", "main"], [undefined, "outline", "main"], ["end", "note", "merged"]]);
        const listed = service.changes({chapter: "ch3"});
        if (typeof listed === "string") throw new Error(listed);
        expect(listed.items.map((item) => item.change.told.some((telling) => telling.edge !== undefined))).toEqual([true, false, false, true]);
    });

    test("写入请求不能自己写带 edge 的讲述，也不能改已有读取位置讲述的 edge、来源与章", async () => {
        const {service, xia} = await scene();
        const refused = await service.publish({requestId: requestId(), by: author, what: "edit", title: "冒充", baseVersion: service.status().version, puts: [{ref: {kind: "change", id: "tmp:x"}, after: written("tmp:x", at("ch3", 15), [], {text: "冒充", involves: [xia], told: [{source: "ui", chapter: "ch3", order: 1, edge: "end", anchor: "r"}]})}]});
        expect(!refused.ok && refused.failure.code).toBe("validation-failed");
        const added = await delta(service, xia, end("ch3"), -800);
        const id = createdId(added);
        const current = service.object({kind: "change", id}).object as StoryChange;
        const moved = await service.publish({requestId: requestId(), by: author, what: "edit", title: "挪", baseVersion: service.status().version, puts: [{ref: {kind: "change", id}, after: {...current, told: current.told.map((telling) => ({...telling, edge: "start" as const}))}}]});
        expect(!moved.ok && moved.failure.code).toBe("validation-failed");
    });
});

describe("canon.revisions 验收场景 12：读取位置在新书与子线上", () => {
    test("只有两章、一拍也没讲过的新书：第 1 章末尾记一笔，新变更排在最前面并入主序；第 1 章末尾读回含它，开头仍是初值；初值位置得到 intent-not-allowed", async () => {
        const service = await open(["ch1", "ch2"]);
        const xia = (await write(service, [{ref: {kind: "entry", id: "tmp:xia"}, after: xiaEntry}]))["tmp:xia"]!;
        await delta(service, xia, end("ch1"), 100);
        expect(valueAt(service, xia, end("ch1"), "panel.存款")).toBe(40100);
        expect(valueAt(service, xia, start("ch1"), "panel.存款")).toBe(40000);
        expect(tellingsOf(service, "ch1").map((item) => [item.edge, item.class])).toEqual([["end", "merged"]]);
        const initial = await service.recordDelta({requestId: requestId(), by: author, position: {kind: "initial"}, at: deposit(xia), delta: 1, reason: "初值", read: {value: 40000, version: service.status().version}});
        expect(!initial.ok && initial.failure.code).toBe("intent-not-allowed");
    });
});

describe("canon.model 输出 26、43：讲述的两条新提示与类别", () => {
    test("细纲讲述所在的章不在章序里：标“章已不在”并提示 telling-chapter-missing，它不是主序上的候选", async () => {
        const {service, xia} = await scene(["ch3", "ch4", "ch5"]);
        await write(service, [{ref: {kind: "change", id: "tmp:gone"}, after: written("tmp:gone", at("ch5", 10), [], {text: "gone", involves: [xia]})}]);
        // 宿主把第 5 章删掉：章序里没有它了。
        await service.setChapters(["ch3", "ch4"]);
        const result = service.tellings({});
        if (result === "cursor-stale") throw new Error(result);
        const gone = result.items.find((item) => item.telling.chapter === "ch5")!;
        expect(gone.chapterMissing).toBe(true);
        expect(gone.hints).toEqual([{code: "telling-chapter-missing", detail: "ch5"}]);
        expect(gone.class).toBeUndefined();
    });

    test("同一章里章里第几与正文先后相反：给后一条 telling-order-mismatch，不改章里第几", async () => {
        const texts = new Map([["ch3", "先发生的事。\n后发生的事。"], ["ch4", "第四章。"]]);
        const service = await openTestService(root, {texts, chapters: ["ch3", "ch4"], registry: buildRegistry([PANEL, PERSON])});
        services.push(service);
        const xia = (await write(service, [{ref: {kind: "entry", id: "tmp:xia"}, after: xiaEntry}]))["tmp:xia"]!;
        const later = {...written("tmp:later", at("ch3", 10), [], {text: "后", involves: [xia]}), told: [{source: "chapter" as const, chapter: "ch3", quote: "后发生的事", order: 1}]};
        const earlier = {...written("tmp:earlier", at("ch3", 20), [], {text: "先", involves: [xia]}), told: [{source: "chapter" as const, chapter: "ch3", quote: "先发生的事", order: 2}]};
        const ids = await write(service, [{ref: {kind: "change", id: "tmp:later"}, after: later}, {ref: {kind: "change", id: "tmp:earlier"}, after: earlier}]);
        const result = service.tellings({from: "ch3", to: "ch3"});
        if (result === "cursor-stale") throw new Error(result);
        const hinted = result.items.filter((item) => item.hints?.some((hint) => hint.code === "telling-order-mismatch"));
        expect(hinted.map((item) => [item.owner.id, item.telling.order])).toEqual([[ids["tmp:earlier"]!, 2]]);
        expect(result.items.filter((item) => item.owner.id === ids["tmp:later"]).map((item) => item.telling.order)).toEqual([1]);
    });

    test("候选讲述带主序、补叙或预叙：第 4 章先讲了第 5 章的一拍（预叙），第 5 章回头补讲第 3 章的一拍（补叙）", async () => {
        const {service, xia, c3b} = await scene(["ch3", "ch4", "ch5"]);
        await write(service, [
            {ref: {kind: "change", id: "tmp:later"}, after: written("tmp:later", at("ch5", 10), [], {text: "之后的事", involves: [xia], told: [{source: "outline", chapter: "ch4", anchor: "预告"}]})},
            {ref: {kind: "change", id: "tmp:x"}, after: written("tmp:x", at("ch5", 5), [], {text: "x", involves: [xia]})},
            {ref: {kind: "change", id: "tmp:y"}, after: written("tmp:y", at("ch5", 6), [], {text: "y", involves: [xia]})},
        ]);
        const current = service.object({kind: "change", id: c3b}).object as StoryChange;
        await write(service, [{ref: {kind: "change", id: c3b}, after: {...current, told: [...current.told, {source: "outline", chapter: "ch5", anchor: "回忆"}]}}]);
        const result = service.tellings({});
        if (result === "cursor-stale") throw new Error(result);
        const classOf = (chapter: string, change: string) => result.items.find((item) => item.owner.id === change && item.telling.chapter === chapter)?.class;
        expect(classOf("ch3", c3b)).toBe("main");
        expect(classOf("ch5", c3b)).toBe("flashback");
        const later = [...service.world.data.changes.values()].find((change) => change.text === "之后的事")!;
        expect(classOf("ch4", later.id)).toBe("foreshadow");
    });
});

describe("canon.model 输出 44：读取位置写下的剧情变化在同一位置读得到", () => {
    // 三章，第 2 章没有任何拍；各章的拍随机：同一份主序下，任意连着记几笔，每一笔只多算进它该进的位置。
    const chapters = ["ch1", "ch2", "ch3"];
    const options = {order: new ChapterOrder(chapters), registry: buildRegistry([PANEL, PERSON]), reductions: () => undefined, chapterText: () => "", digest: (text: string) => `d${text}`};

    function base(told: readonly boolean[]): World {
        const empty = World.empty(options);
        const opened = ok(empty.publish({requestId: requestId(), by: author, what: "opening", title: "开局", baseVersion: 0, puts: [{ref: {kind: "entry", id: "tmp:xia"}, after: xiaEntry}]}, "t"));
        const puts = chapters.flatMap((chapter, index) => (told[index] ? [{ref: {kind: "change" as const, id: `tmp:c${chapter}`}, after: written(`tmp:c${chapter}`, at(chapter, 10), [{op: "add", at: {entry: "e1", path: "panel.存款"}, value: 1000}] as Patch[], {text: chapter, involves: ["e1"]})}] : []));
        return puts.length === 0 ? opened.world : ok(opened.world.publish({requestId: requestId(), by: author, what: "edit", title: "拍", baseVersion: opened.world.version, puts}, "t")).world;
    }

    const read = (world: World, position: ReadPosition): number => {
        const view = world.line().engine.entry("e1", position, "actual");
        if (view === null || typeof view === "string") throw new Error(String(view));
        return view.namespaces.panel!.fields.存款!.value as number;
    };

    test("在某章开头或末尾记一笔：同一位置读回多了这一笔；本章开头（末尾写）、上一章末尾（开头写）不含；下一章开头含", () => {
        fc.assert(
            fc.property(
                fc.array(fc.boolean(), {minLength: 3, maxLength: 3}),
                fc.array(fc.record({chapter: fc.integer({min: 0, max: 2}), edge: fc.constantFrom("start" as const, "end" as const), amount: fc.integer({min: 1, max: 9})}), {minLength: 1, maxLength: 6}),
                (told, records) => {
                    let world = base(told);
                    for (const {chapter, edge, amount} of records) {
                        const here: ReadPosition = {kind: "chapter", chapter: chapters[chapter]!, edge};
                        const probe = (position: ReadPosition) => read(world, position);
                        const [self, previousEnd, ownStart, nextStart] = [probe(here), chapter > 0 ? probe(end(chapters[chapter - 1]!)) : undefined, probe(start(chapters[chapter]!)), chapter < 2 ? probe(start(chapters[chapter + 1]!)) : undefined];
                        world = ok(recordDelta(world, {requestId: requestId(), by: author, position: here, at: {entry: "e1", path: "panel.存款"}, delta: amount, reason: "记一笔", read: {value: self, version: world.version}}, "t")).world;
                        expect(read(world, here)).toBe(self + amount);
                        if (previousEnd !== undefined) expect(read(world, end(chapters[chapter - 1]!))).toBe(previousEnd);
                        if (edge === "end") expect(read(world, start(chapters[chapter]!))).toBe(ownStart);
                        if (nextStart !== undefined) expect(read(world, start(chapters[chapter + 1]!))).toBe(nextStart + amount);
                    }
                },
            ),
            {seed: 20261220, numRuns: 100},
        );
    });
});
