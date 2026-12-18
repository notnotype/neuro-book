/**
 * 一拍的章与读取位置的换算点（docs/specs/canon/model.md 输出 43、44；author-ui.md 术语“一拍的章”）：真实 `WorldService`、真实分段日志。
 * `changes` 与 `object` 给的 `chapter` 是这条变更在所读线讲述主序上第一次讲到的章，预叙与补叙不算；`pointAt` 把读取位置按
 * 同一份主序换算成先后上的点，作者界面存条目的出场点用它。
 */

import {join} from "node:path";

import {afterEach, beforeEach, describe, expect, test} from "bun:test";
import {createTestTmpRoot, removeMarkedTmpRoot, TMP_MARKER_FILE} from "@notnotype/neuro-book-test-support/tmp";

import {buildRegistry, type Entry, type Patch, type StoryChangeDraft, type Telling, type WriteRequest} from "../src/index";
import type {WorldService} from "../src/node/index";
import {openTestService} from "./fixtures/service";
import {chapter as at, PANEL, PERSON, written} from "./fixtures/world";

let root = "";
let services: WorldService[] = [];
beforeEach(async () => {
    root = await createTestTmpRoot("nb-canon-beat-chapter");
});
afterEach(async () => {
    for (const service of services) await service.stop();
    services = [];
    await removeMarkedTmpRoot(root, join(root, TMP_MARKER_FILE));
});

const CHAPTERS = ["ch1", "ch2", "ch3", "ch4"];
let sequence = 0;
async function write(service: WorldService, puts: WriteRequest["puts"]) {
    const result = await service.publish({requestId: `beat-${String(++sequence)}`, by: {kind: "author"}, what: "edit", title: "一拍的章", baseVersion: service.status().version, puts});
    if (!result.ok) throw new Error(JSON.stringify(result.failure));
    return result.ids;
}

const person = (id: string, name: string): Entry => ({id, type: "人物", parent: null, folder: "", order: 0, init: {name, aliases: [], summary: "", text: [], data: {panel: {type: PANEL.id, version: 1, enabled: true, fields: {存款: 0, 魔力上限: null, 魔力: null, 物品: []}}}}});
const outline = (chapter: string, order: number): Omit<Telling, "id"> => ({source: "outline", chapter, order, anchor: "测试"});
const deposit = (read: unknown) => (read as {view: {namespaces: {panel: {fields: {存款: {value: number}}}}}}).view.namespaces.panel.fields.存款.value;

/** 一拍：先后键由 `(章, 章内序号)` 给，讲述各写在哪一章与章里第几；`gain` 让星瑕的存款加这么多，读值时看得出这一拍套没套上。 */
function beat(id: string, where: readonly [string, number], told: readonly Omit<Telling, "id">[], xia: string, gain: number | null = 1, extra: Partial<StoryChangeDraft> = {}): StoryChangeDraft {
    const patches: Patch[] = gain === null ? [] : [{op: "add", at: {entry: xia, path: "panel.存款"}, value: gain}];
    return written(id, at(where[0], where[1]), patches, {told: told as StoryChangeDraft["told"], involves: [xia], ...extra});
}

const put = (draft: StoryChangeDraft) => ({ref: {kind: "change" as const, id: draft.id}, after: draft});

async function open() {
    const service = await openTestService(root, {texts: new Map(), chapters: CHAPTERS, registry: buildRegistry([PANEL, PERSON])});
    services.push(service);
    const people = await write(service, [{ref: {kind: "entry", id: "tmp:xia"}, after: person("tmp:xia", "星瑕")}]);
    return {service, xia: people["tmp:xia"]!};
}

/**
 * 主线：a、b、c、fall 按先后键依次排在第 1 到 4 章；讲述顺序（章序、章里第几）是 a、fall（第 1 章）、b、c、a（第 3 章）、fall（第 4 章）。
 * 最长的不降串是 a、b、c、fall：第 1 章讲到的 fall 是预叙，第 3 章再讲一遍的 a 是补叙，所以 fall 一拍的章是第 4 章而不是讲得最早的第 1 章。
 * d、e 有先后但没有任何讲述，夹在 b 与 c 之间。
 */
async function story() {
    const {service, xia} = await open();
    const ids = await write(service, [
        put(beat("tmp:a", ["ch1", 10], [outline("ch1", 1), outline("ch3", 2)], xia)),
        put(beat("tmp:b", ["ch2", 10], [outline("ch2", 1)], xia)),
        put(beat("tmp:d", ["ch2", 30], [], xia, 100)),
        put(beat("tmp:e", ["ch2", 40], [], xia, 1000)),
        put(beat("tmp:c", ["ch3", 10], [outline("ch3", 1)], xia)),
        put(beat("tmp:fall", ["ch4", 10], [outline("ch1", 2), outline("ch4", 1)], xia)),
        put(beat("tmp:idle", ["ch4", 20], [], xia)),
    ]);
    return {service, xia, id: (name: string) => ids[`tmp:${name}`]!};
}

describe("canon.model 输出 43：一拍的章取所读线主序上第一次讲到的章", () => {
    test("预叙与补叙不算：楔子 fall 讲得最早的是第 1 章，一拍的章是主序上的第 4 章；没讲述的拍没有这一项；changes 与 object 同值", async () => {
        const {service, id} = await story();
        const items = service.changes({}, undefined, 50);
        if (typeof items === "string") throw new Error(items);
        const chapters = Object.fromEntries(items.items.map((item) => [item.change.id, item.chapter]));
        expect(chapters).toEqual({[id("a")]: "ch1", [id("b")]: "ch2", [id("c")]: "ch3", [id("d")]: undefined, [id("e")]: undefined, [id("fall")]: "ch4", [id("idle")]: undefined});
        for (const name of ["a", "fall", "d"]) expect(service.object({kind: "change", id: id(name)}).chapter).toBe(chapters[id(name)]);
        expect("chapter" in service.object({kind: "change", id: id("idle")})).toBe(false);
        // 别的对象没有这一项。
        expect("chapter" in service.object({kind: "entry", id: items.items[0]!.change.involves[0]!})).toBe(false);
    });

    test("改章序后跟着重算：把第 4 章挪到最前面，fall 的第 4 章讲述成了主序的头一条", async () => {
        const {service, id} = await story();
        service.setChapters(["ch4", "ch1", "ch2", "ch3"]);
        const read = service.object({kind: "change", id: id("fall")});
        // 挪章后讲述顺序是 fall(ch4)、a、fall(ch1)、b、c、a：fall 先出现的那条在主序上（后面全是更晚的拍），第 1 章那条成了预叙。
        expect(read.chapter).toBe("ch4");
        expect(service.object({kind: "change", id: id("a")}).chapter).toBe("ch1");
    });

    test("读取位置的讲述并入主序时也算：第 3 章开头记一笔，新变更一拍的章是第 3 章，换算点读到的值含这一笔", async () => {
        const {service, xia, id} = await story();
        const position = {kind: "chapter", chapter: "ch3", edge: "start"} as const;
        const read = deposit(service.entry(xia, position, "actual"));
        const result = await service.recordDelta({requestId: "beat-delta", by: {kind: "author"}, position, at: {entry: xia, path: "panel.存款"}, delta: 5, reason: "记一笔", read: {value: read, version: service.status().version}});
        if (!result.ok) throw new Error(JSON.stringify(result.failure));
        const created = result.revision.ops.flatMap((op) => (op.kind === "create" ? [op.ref.id] : []))[0]!;
        expect(service.object({kind: "change", id: created}).chapter).toBe("ch3");
        // 新变更排在 c 紧前面，第 3 章开头算进它：开头点读到的值含这一笔。
        const point = service.pointAt(position);
        if (typeof point === "string") throw new Error(point);
        expect(deposit(service.entry(xia, point.point, "actual"))).toBe(read + 5);
        expect(service.object({kind: "change", id: id("c")}).chapter).toBe("ch3");
    });
});

describe("canon.model 输出 43：子线按子线的主序", () => {
    test("子线自己的拍把主线上的讲述挤出子线的主序：同一条变更主线上一拍的章是第 1 章，子线上没有", async () => {
        const {service, xia} = await open();
        // 主线：m 键在第 1 章、第 1 章讲到一遍，是主序。
        const base = await write(service, [put(beat("tmp:m", ["ch1", 30], [outline("ch1", 3)], xia))]);
        const m = base["tmp:m"]!;
        const forkIds = await write(service, [
            put(beat("tmp:f", ["ch2", 10], [], xia, null, {nature: "fork", fork: {line: "tmp:l", name: "分支", parent: "main", cut: m, type: "branch"}})),
            // 子线自己的三拍键都晚于 m，讲述先在第 1 章（排在 m 的讲述前面）、第 2 章，把最长不降串占满，m 落出子线的主序。
            put(beat("tmp:s1", ["ch3", 1], [outline("ch1", 1)], xia, 1, {line: "tmp:l"})),
            put(beat("tmp:s2", ["ch3", 2], [outline("ch1", 2)], xia, 1, {line: "tmp:l"})),
            put(beat("tmp:s3", ["ch3", 3], [outline("ch2", 1)], xia, 1, {line: "tmp:l"})),
        ]);
        const line = forkIds["tmp:l"]!;
        const onMain = service.changes({}, undefined, 50);
        const onBranch = service.changes({worldline: line, inView: line}, undefined, 50);
        if (typeof onMain === "string" || typeof onBranch === "string") throw new Error(JSON.stringify([onMain, onBranch]));
        expect(onMain.items.find((item) => item.change.id === m)!.chapter).toBe("ch1");
        const mOnBranch = onBranch.items.find((item) => item.change.id === m)!;
        expect(mOnBranch.chapter).toBeUndefined();
        // 子线自己的拍：s1 一拍的章是第 1 章，s3 是第 2 章。
        expect(Object.fromEntries(onBranch.items.map((item) => [item.change.id, item.chapter]))).toMatchObject({[forkIds["tmp:s1"]!]: "ch1", [forkIds["tmp:s3"]!]: "ch2"});
    });
});

describe("canon.project 输出 24：受限视图里一拍的章不泄露上限之后的章", () => {
    test("上限是章时照常带；上限写成某一拍之后时没有“读到哪一章”可说，不带 chapter", async () => {
        const {service, xia} = await open();
        const ids = await write(service, [
            put(beat("tmp:early", ["ch1", 10], [outline("ch1", 1)], xia)),
            put(beat("tmp:next", ["ch2", 10], [outline("ch2", 1)], xia)),
        ]);
        const early = ids["tmp:early"]!;
        const items = (until: Parameters<WorldService["openView"]>[0]["until"]) => {
            const opened = service.openView({viewer: null, line: "main", until, purpose: "writer"});
            if (typeof opened === "string" || !("token" in opened)) throw new Error(JSON.stringify(opened));
            const viewed = service.viewed(opened.token).changes({}, undefined, 50);
            if (typeof viewed === "string") throw new Error(viewed);
            return viewed.items.map((item) => [item.change.id, item.chapter]);
        };
        expect(items({kind: "chapter", chapter: "ch1", edge: "end"})).toEqual([[early, "ch1"]]);
        expect(items({kind: "after", change: early})).toEqual([[early, undefined]]);
        expect(items({kind: "chapter", chapter: "ch2", edge: "end"})).toEqual([[early, "ch1"], [ids["tmp:next"]!, "ch2"]]);
    });
});

describe("canon.model 输出 44、45：pointAt 把读取位置换算成先后上的点", () => {
    test("第 N 章开头与末尾：中间夹着没讲述的拍时，开头是第 N 章第一拍之前，不是夹着的最后一拍之后", async () => {
        const {service, id} = await story();
        const point = (position: Parameters<WorldService["pointAt"]>[0]) => {
            const read = service.pointAt(position);
            return typeof read === "string" ? read : read.point;
        };
        // 第 3 章开头：上一章末尾（b 之后）与本章第一条主序讲述所讲的拍之前（c 之前）里较晚的：c 之前。d、e 夹在中间、没讲述，不参与。
        expect(point({kind: "chapter", chapter: "ch3", edge: "start"})).toEqual({kind: "before", change: id("c")});
        expect(point({kind: "chapter", chapter: "ch2", edge: "end"})).toEqual({kind: "after", change: id("b")});
        expect(point({kind: "chapter", chapter: "ch1", edge: "start"})).toEqual({kind: "before", change: id("a")});
        expect(point({kind: "initial"})).toEqual({kind: "initial"});
        expect(point({kind: "after", change: id("e")})).toEqual({kind: "after", change: id("e")});
        // 第 4 章开头是 fall 之前（主序上的讲述是第 4 章那条），不是第 1 章预叙那条的位置。
        expect(point({kind: "chapter", chapter: "ch4", edge: "start"})).toEqual({kind: "before", change: id("fall")});
    });

    test("换算出的点读到的就是读取位置读到的（用存款区分：d、e 在第 3 章开头之前）", async () => {
        const {service, xia, id} = await story();
        const read = (position: Parameters<WorldService["entry"]>[1]) => deposit(service.entry(xia, position, "actual"));
        for (const position of [{kind: "chapter", chapter: "ch3", edge: "start"}, {kind: "chapter", chapter: "ch2", edge: "end"}, {kind: "chapter", chapter: "ch4", edge: "end"}, {kind: "chapter", chapter: "ch1", edge: "start"}] as const) {
            const point = service.pointAt(position);
            if (typeof point === "string") throw new Error(point);
            expect(read(point.point)).toBe(read(position));
        }
        expect(read({kind: "chapter", chapter: "ch3", edge: "start"})).toBe(1 + 1 + 100 + 1000);
        expect(read({kind: "before", change: id("c")})).toBe(1102);
    });

    test("失败：章不在章序里、某一拍不存在、线不存在；子线上的点带线", async () => {
        const {service, id} = await story();
        expect(service.pointAt({kind: "chapter", chapter: "ch99", edge: "start"})).toBe("chapter-not-found");
        expect(service.pointAt({kind: "before", change: "c999"})).toBe("position-invalid");
        expect(service.pointAt({kind: "initial", line: "l99"})).toBe("line-not-found");
        const opened = await write(service, [put(beat("tmp:f", ["ch4", 30], [], (service.object({kind: "change", id: id("a")}).object as {involves: string[]}).involves[0]!, null, {nature: "fork", fork: {line: "tmp:l", name: "分支", parent: "main", cut: id("c"), type: "branch"}}))]);
        const line = opened["tmp:l"]!;
        const initial = service.pointAt({kind: "initial", line});
        if (typeof initial === "string") throw new Error(initial);
        expect(initial.point).toEqual({kind: "initial", line});
        const start = service.pointAt({kind: "chapter", chapter: "ch3", edge: "start", line});
        if (typeof start === "string") throw new Error(start);
        // c 在主线上、与点所在的子线不同，所以点要写明线。
        expect(start.point).toEqual({kind: "before", change: id("c"), line});
    });
});
