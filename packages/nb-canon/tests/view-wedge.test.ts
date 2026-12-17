import {join} from "node:path";

import {afterEach, beforeEach, describe, expect, test} from "bun:test";
import {createTestTmpRoot, removeMarkedTmpRoot, TMP_MARKER_FILE} from "@notnotype/neuro-book-test-support/tmp";

import {buildRegistry, type Entry, type StoryChangeDraft, type WriteRequest} from "../src/index";
import type {WorldService} from "../src/node/index";
import {openTestService} from "./fixtures/service";
import {add, chapter as at, PANEL, PERSON, written} from "./fixtures/world";

let root = "";
let services: WorldService[] = [];
beforeEach(async () => {
    root = await createTestTmpRoot("nb-canon-view-wedge");
});
afterEach(async () => {
    for (const service of services) await service.stop();
    services = [];
    await removeMarkedTmpRoot(root, join(root, TMP_MARKER_FILE));
});

const CHAPTERS = ["ch1", "ch2", "ch3", "ch4"];
const TEXTS = new Map(CHAPTERS.map((id) => [id, `${id} 的正文。`]));

let sequence = 0;
async function write(service: WorldService, puts: WriteRequest["puts"]) {
    const result = await service.publish({requestId: `wedge-${String(++sequence)}`, by: {kind: "author"}, what: "edit", title: "楔子", baseVersion: service.status().version, puts});
    if (!result.ok) throw new Error(JSON.stringify(result.failure));
    return result.ids;
}

const star = (): Entry => ({id: "tmp:xia", type: "人物", parent: null, folder: "", order: 0, init: {name: "星瑕", aliases: [], summary: "", text: [], data: {panel: {type: PANEL.id, version: 1, enabled: true, fields: {存款: 100, 魔力上限: null, 魔力: null, 物品: []}}}}});
const beat = (id: string, chapter: string, xia: string, amount: number, extra: Partial<StoryChangeDraft> = {}): StoryChangeDraft => written(id, at(chapter, 10), [add(xia, "panel.存款", -amount)], {text: id, ...extra});

/**
 * 星瑕：第 2、3 章各花 1（b2、b3）；坠落 `fall` 的先后键在全书最后（第 4 章），第 1 章先讲一遍（楔子，预叙）、第 4 章又讲一遍。
 * 楔子讲的拍不在讲述主序上，所以第 1 章末尾读到的仍是初值，也不会把视图的上限推到第 4 章。
 */
async function setup() {
    const service = await openTestService(root, {texts: TEXTS, chapters: CHAPTERS, registry: buildRegistry([PANEL, PERSON])});
    services.push(service);
    const people = await write(service, [{ref: {kind: "entry", id: "tmp:xia"}, after: star()}]);
    const xia = people["tmp:xia"]!;
    const ids = await write(service, [
        {ref: {kind: "change", id: "tmp:b2"}, after: beat("tmp:b2", "ch2", xia, 1)},
        {ref: {kind: "change", id: "tmp:b3"}, after: beat("tmp:b3", "ch3", xia, 1)},
        {ref: {kind: "change", id: "tmp:fall"}, after: beat("tmp:fall", "ch4", xia, 50, {told: [{source: "outline", chapter: "ch1", anchor: "楔子"}, {source: "outline", chapter: "ch4", anchor: "坠落"}]})},
    ]);
    return {service, xia, b2: ids["tmp:b2"]!, b3: ids["tmp:b3"]!, fall: ids["tmp:fall"]!};
}

function open(service: WorldService, chapter: string, edge: "start" | "end") {
    const opened = service.openView({viewer: null, line: "main", until: {kind: "chapter", chapter, edge}, purpose: "writer"});
    if (typeof opened === "string" || !("token" in opened)) throw new Error(JSON.stringify(opened));
    return service.viewed(opened.token);
}
const deposit = (read: unknown) => (read as {view: {namespaces: {panel: {fields: {存款: {value: number}}}}}}).view.namespaces.panel.fields.存款.value;

describe("canon.project 验收场景 11：楔子与视图", () => {
    test("上限是第 3 章末尾：changes 只列先后键在上限之内的变更，坠落不在；读坠落之前、之后都得 view-denied，读 b3 之后放行", async () => {
        const {service, xia, b2, b3, fall} = await setup();
        const view = open(service, "ch3", "end");
        const changes = view.changes({});
        expect(changes !== "view-denied" && changes !== "cursor-stale" && changes.items.map((item) => item.change.id)).toEqual([b2, b3]);
        expect(deposit(view.entry(xia, {kind: "chapter", chapter: "ch3", edge: "end"}))).toBe(98);
        expect(view.entry(xia, {kind: "after", change: fall})).toBe("view-denied");
        // 坠落“之前”的点按它的先后键算，也在上限（第 3 章末尾换算出的点，即 b3 之后）之外。
        expect(view.entry(xia, {kind: "before", change: fall})).toBe("view-denied");
        expect(deposit(view.entry(xia, {kind: "after", change: b3}))).toBe(98);
        expect(view.entry(xia, {kind: "chapter", chapter: "ch4", edge: "end"})).toBe("view-denied");
    });

    test("上限是楔子所在的第 1 章末尾：楔子讲的坠落不把上限推到后面，第 2 章开头已在上限之外", async () => {
        const {service, xia, b2, fall} = await setup();
        const view = open(service, "ch1", "end");
        expect(deposit(view.entry(xia, {kind: "chapter", chapter: "ch1", edge: "end"}))).toBe(100);
        const changes = view.changes({});
        expect(changes !== "view-denied" && changes !== "cursor-stale" && changes.items).toEqual([]);
        // 按章筛：第 1 章里讲了坠落（楔子），但坠落的先后键在上限之外，仍不列。
        const inChapter = view.changes({chapter: "ch1"});
        expect(inChapter !== "view-denied" && inChapter !== "cursor-stale" && inChapter.items).toEqual([]);
        expect(view.entry(xia, {kind: "chapter", chapter: "ch2", edge: "start"})).toBe("view-denied");
        expect(view.entry(xia, {kind: "after", change: b2})).toBe("view-denied");
        expect(view.entry(xia, {kind: "after", change: fall})).toBe("view-denied");
        // 坠落的先后键在上限之外，读它“之前”也不放行。
        expect(view.entry(xia, {kind: "before", change: fall})).toBe("view-denied");
    });

    test("presence 的两端是先后上的点：带令牌时晚于上限的点得 view-denied，上限之内的点放行；线不同也拒", async () => {
        const {service, xia, b2, b3, fall} = await setup();
        const view = open(service, "ch3", "end");
        const inside = view.presence(xia, {from: {kind: "before", change: b2}, to: {kind: "after", change: b3}});
        expect(inside === "view-denied" || typeof inside === "string").toBe(false);
        expect(view.presence(xia, {to: {kind: "after", change: fall}})).toBe("view-denied");
        expect(view.presence(xia, {to: "ch4"})).toBe("view-denied");
    });
});
