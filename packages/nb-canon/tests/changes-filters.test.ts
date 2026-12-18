/**
 * `changes` 的筛选与顺序（docs/specs/canon/project.md 输出 31、37）：确定度、已记账、有没有先后、讲述、落选、先后的范围与 `before`；
 * 顺序按先后键、没有先后的最后按 id，筛选进游标的读取参数。走真实的世界服务与分段日志。
 */

import {join} from "node:path";

import {afterEach, beforeEach, describe, expect, test} from "bun:test";
import {createTestTmpRoot, removeMarkedTmpRoot, TMP_MARKER_FILE} from "@notnotype/neuro-book-test-support/tmp";

import {buildRegistry, type Decision, type StoryChangeDraft, type WriteRequest} from "../src/index";
import type {ChangeFilter, WorldService} from "../src/node/index";
import {PROJECT, sign, verify} from "./fixtures/authorization";
import {openTestService} from "./fixtures/service";
import {keyAt, PANEL, PERSON} from "./fixtures/world";

let root = "";
let services: WorldService[] = [];
beforeEach(async () => {
    root = await createTestTmpRoot("nb-canon-changes-filters");
});
afterEach(async () => {
    for (const service of services) await service.stop();
    services = [];
    await removeMarkedTmpRoot(root, join(root, TMP_MARKER_FILE));
});

const CHAPTERS = ["ch1", "ch2", "ch3"];
const TEXTS = (): Map<string, string> => new Map([["ch1", "她把钟拨慢了一刻。"], ["ch2", "他回来了。"], ["ch3", "无事。"]]);

let sequence = 0;
async function write(service: WorldService, puts: WriteRequest["puts"]): Promise<Record<string, string>> {
    const result = await service.publish({requestId: `filters-${String(++sequence)}`, by: {kind: "author"}, what: "edit", title: "筛选", baseVersion: service.status().version, puts});
    if (!result.ok) throw new Error(JSON.stringify(result.failure));
    return result.ids;
}

const base = (id: string, extra: Partial<StoryChangeDraft> = {}): StoryChangeDraft => ({id, text: id.replace(/^tmp:/u, ""), told: [], involves: [], patches: [], status: "active", by: {kind: "author"}, ...extra});
const put = (change: StoryChangeDraft) => ({ref: {kind: "change" as const, id: change.id}, after: change});
const outline = (chapter: string) => ({source: "outline" as const, chapter, anchor: "测试"});

/**
 * 八拍：
 * - w：定了、已记账、正文讲述能定位（写了），ch1，键 `a1…`
 * - u：定了、没记账、只有细纲讲述（有讲述没写），ch2
 * - k：定了、已记账、写下以后作者改了正文，讲述的原句找不到（正文讲述失联，没写），ch2
 * - n：定了、没记账、没有讲述、没有先后
 * - i：设想、细纲讲述 ch3
 * - a1、b1：待定决策的两组，决定选甲以后乙组 b1 落选（设想）
 */
async function setup() {
    const texts = TEXTS();
    const service = await openTestService(root, {texts, chapters: CHAPTERS, registry: buildRegistry([PANEL, PERSON]), project: PROJECT, verifyAuthorSource: verify});
    services.push(service);
    const ids = await write(service, [
        put(base("tmp:w", {booked: true, at: keyAt(1, 1), told: [{source: "chapter", chapter: "ch1", quote: "她把钟拨慢了一刻"}]})),
        put(base("tmp:u", {at: keyAt(2, 1), told: [outline("ch2")]})),
        put(base("tmp:k", {booked: true, at: keyAt(2, 2), told: [{source: "chapter", chapter: "ch2", quote: "他回来了"}]})),
        put(base("tmp:n")),
        put(base("tmp:i", {certainty: "idea", at: keyAt(3, 1), told: [outline("ch3")]})),
        put(base("tmp:a1", {certainty: "idea", at: keyAt(3, 2)})),
        put(base("tmp:b1", {certainty: "idea", at: keyAt(3, 3)})),
        {ref: {kind: "decision" as const, id: "tmp:d"}, after: {id: "tmp:d", text: "回不回来", status: "pending", about: [], hints: [], groups: [{id: "甲", label: "回来", changes: ["tmp:a1"]}, {id: "乙", label: "不回来", changes: ["tmp:b1"]}]} satisfies Decision},
    ]);
    const decision = ids["tmp:d"]!;
    const adopt: WriteRequest = {requestId: "filters-adopt", by: {kind: "author"}, what: "edit", title: "拍板", baseVersion: service.status().version, puts: [{ref: {kind: "decision", id: decision}, after: {id: decision, text: "回不回来", status: "decided", about: [], hints: [], groups: [{id: "甲", label: "回来", changes: [ids["tmp:a1"]!]}, {id: "乙", label: "不回来", changes: [ids["tmp:b1"]!]}], conclusion: "回来", chosen: "甲"} satisfies Decision}]};
    const adopted = await service.publish({...adopt, authorizations: [sign(adopt, decision, "pending→decided")]});
    if (!adopted.ok) throw new Error(JSON.stringify(adopted.failure));
    texts.set("ch2", "她回来了。");
    service.textChanged("ch2");
    return {service, ids};
}

function listed(service: WorldService, filter: ChangeFilter, ids: Record<string, string>): string[] {
    const read = service.changes(filter, undefined, 50);
    if (typeof read === "string") throw new Error(read);
    const byId = new Map(Object.entries(ids).map(([tmp, id]) => [id, tmp.slice(4)]));
    return read.items.map((item) => byId.get(item.change.id) ?? item.change.id);
}

describe("canon.project 输出 31、37：changes 的筛选", () => {
    test("顺序按先后键，没有先后的排最后；desc 反过来", async () => {
        const {service, ids} = await setup();
        expect(listed(service, {}, ids)).toEqual(["w", "u", "k", "i", "a1", "b1", "n"]);
        expect(listed(service, {order: "desc"}, ids)).toEqual(["n", "b1", "a1", "i", "k", "u", "w"]);
    });

    test("确定度、已记账、有没有先后", async () => {
        const {service, ids} = await setup();
        // 甲组拍板以后由内核从设想改成定了。
        expect(listed(service, {certainty: "idea"}, ids)).toEqual(["i", "b1"]);
        expect(listed(service, {certainty: "settled"}, ids)).toEqual(["w", "u", "k", "a1", "n"]);
        expect(listed(service, {booked: true}, ids)).toEqual(["w", "k"]);
        expect(listed(service, {booked: false, certainty: "settled"}, ids)).toEqual(["u", "a1", "n"]);
        expect(listed(service, {ordered: false}, ids)).toEqual(["n"]);
        expect(listed(service, {ordered: true, certainty: "settled"}, ids)).toEqual(["w", "u", "k", "a1"]);
    });

    test("讲述：none 没有正文或细纲讲述，unwritten 有而没写（正文讲述失联也算没写），written 写了", async () => {
        const {service, ids} = await setup();
        expect(listed(service, {told: "none"}, ids)).toEqual(["a1", "b1", "n"]);
        expect(listed(service, {told: "unwritten"}, ids)).toEqual(["u", "k", "i"]);
        expect(listed(service, {told: "written"}, ids)).toEqual(["w"]);
        // 条目页的读取项带写没写，与筛选同一个口径。
        const read = service.changes({}, undefined, 50);
        if (typeof read === "string") throw new Error(read);
        expect(read.items.filter((item) => item.written).map((item) => item.change.id)).toEqual([ids["tmp:w"]!]);
    });

    test("落选：拍板以后乙组的拍落选，读取项带决策与组", async () => {
        const {service, ids} = await setup();
        expect(listed(service, {discarded: true}, ids)).toEqual(["b1"]);
        expect(listed(service, {discarded: false}, ids)).toEqual(["w", "u", "k", "i", "a1", "n"]);
        const read = service.changes({discarded: true}, undefined, 50);
        if (typeof read === "string") throw new Error(read);
        expect(read.items[0]!.discarded).toEqual({decision: expect.any(String), group: "乙"});
    });

    test("先后的范围按键：after 不含、through 含，没有先后的不在任何范围里；两头要是有先后的变更", async () => {
        const {service, ids} = await setup();
        expect(listed(service, {range: {after: ids["tmp:w"]!, through: ids["tmp:k"]!}}, ids)).toEqual(["u", "k"]);
        expect(listed(service, {range: {after: ids["tmp:k"]!}}, ids)).toEqual(["i", "a1", "b1"]);
        expect(listed(service, {range: {through: ids["tmp:w"]!}}, ids)).toEqual(["w"]);
        // 范围的一头是没有先后的变更：一条也不在范围里。
        expect(listed(service, {range: {after: ids["tmp:n"]!}}, ids)).toEqual([]);
        expect(listed(service, {range: {through: "c999"}}, ids)).toEqual([]);
    });

    test("before：实际模式列已记账的，按计划模式另列没记账、定了的；设想只在筛选写了确定度时列", async () => {
        const {service, ids} = await setup();
        // “甲组那一拍之后”：先后上在它之前或就是它的都算在内，乙组那一拍在它后面。
        const before = (mode: "actual" | "planned") => ({position: {kind: "after" as const, change: ids["tmp:a1"]!}, mode});
        expect(listed(service, {before: before("actual")}, ids)).toEqual(["w", "k"]);
        expect(listed(service, {before: before("planned")}, ids)).toEqual(["w", "u", "k", "a1"]);
        expect(listed(service, {before: before("planned"), certainty: "idea"}, ids)).toEqual(["i"]);
    });

    test("筛选与顺序进游标的读取参数：换了筛选拿旧游标得 cursor-stale", async () => {
        const {service, ids} = await setup();
        const first = service.changes({told: "unwritten"}, undefined, 1);
        if (typeof first === "string" || first.cursor === undefined) throw new Error("no cursor");
        expect(first.total).toBe(3);
        expect(service.changes({told: "unwritten", certainty: "settled"}, first.cursor, 1)).toBe("cursor-stale");
        expect(service.changes({told: "unwritten", order: "desc"}, first.cursor, 1)).toBe("cursor-stale");
        const rest = service.changes({told: "unwritten"}, first.cursor, 5);
        if (typeof rest === "string") throw new Error(rest);
        expect(rest.items.map((item) => item.change.id)).toEqual([ids["tmp:k"]!, ids["tmp:i"]!]);
    });
});
