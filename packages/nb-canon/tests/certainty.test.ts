/**
 * 确定度与已记账（docs/specs/canon/model.md 输出 40、46、验收场景 13；revisions.md 输出 29）：
 * 定了的变更有没有记账、什么时候由写入自动记上、记上以后撤回不会再被记。
 */

import {createHash} from "node:crypto";

import {describe, expect, test} from "bun:test";

import {buildRegistry, ChapterOrder, type StoryChange, type StoryChangeDraft, type Telling, type WriteRequest} from "../src/index";
import {changeItem} from "../src/service/reads";
import {TellingLocator} from "../src/world/tellings";
import {World, type WriteResult} from "../src/world/world";
import {PANEL, PERSON} from "./fixtures/world";

const digest = (text: string) => createHash("sha256").update(text).digest("hex");

function fresh(): World {
    return World.empty({order: new ChapterOrder(["ch1", "ch2", "ch3"]), registry: buildRegistry([PANEL, PERSON]), chapterText: () => "钟停了。", digest, reductions: () => undefined});
}

type Source = "chapter" | "outline";
const telling = (source: Source, chapter = "ch1"): Omit<Telling, "id"> => (source === "chapter" ? {source, chapter, quote: "钟停了"} : {source, chapter, anchor: "钟"}) as Omit<Telling, "id">;

const draft = (id: string, told: readonly Omit<Telling, "id">[], extra: Partial<StoryChangeDraft> = {}): StoryChangeDraft => ({
    id, text: id.replace(/^tmp:/u, ""), told: told as StoryChangeDraft["told"], involves: [], patches: [], status: "active", by: {kind: "author"}, ...extra,
});

let seq = 0;
function write(world: World, puts: WriteRequest["puts"], what: WriteRequest["what"] = "edit"): WriteResult {
    return world.publish({requestId: `c-${String(++seq)}`, by: {kind: "author"}, what, title: "写入", baseVersion: world.version, puts}, "2026-12-16T00:00:00.000Z");
}
function ok(result: WriteResult): Extract<WriteResult, {ok: true}> {
    if (!result.ok) throw new Error(JSON.stringify(result.failure));
    return result;
}
const put = (change: StoryChangeDraft | StoryChange) => ({ref: {kind: "change" as const, id: change.id}, after: change});
const codes = (result: WriteResult): string[] => (!result.ok && result.failure.code === "validation-failed" ? result.failure.problems.map((problem) => problem.code) : []);
const stored = (world: World, id: string): StoryChange => world.data.changes.get(id)!;

/** 建一条变更并返回它的真 id 与世界。 */
function create(world: World, change: StoryChangeDraft, what: WriteRequest["what"] = "edit"): {world: World; id: string} {
    const result = ok(write(world, [put(change)], what));
    return {world: result.world, id: result.ids[change.id]!};
}

/** 从成员判断“实际模式”：定了、已记账、生效。 */
const actual = (change: StoryChange): boolean => change.certainty !== "idea" && change.booked === true && change.status === "active";

describe("canon.revisions 输出 29：自动记账的四种触发", () => {
    test("新建就有正文讲述的定了的变更，写入后已记账", () => {
        const {world, id} = create(fresh(), draft("tmp:b", [telling("chapter")]));
        expect(stored(world, id).booked).toBe(true);
        expect(actual(stored(world, id))).toBe(true);
    });

    test("已有的定了、没记账的变更，加上第一条正文讲述的写入把它记上；只有细纲讲述时不记", () => {
        const {world: planned, id} = create(fresh(), draft("tmp:b", [telling("outline")]));
        expect(stored(planned, id).booked).toBeUndefined();
        const told = [...stored(planned, id).told, telling("chapter")] as StoryChange["told"];
        const booked = ok(write(planned, [put({...stored(planned, id), told})])).world;
        expect(stored(booked, id).booked).toBe(true);
    });

    test("细纲讲述换成正文讲述（同一条讲述改来源）也记上", () => {
        const {world: planned, id} = create(fresh(), draft("tmp:b", [telling("outline")]));
        const converted = {...stored(planned, id), told: [{...telling("chapter"), id: stored(planned, id).told[0]!.id}] as StoryChange["told"]};
        expect(stored(ok(write(planned, [put(converted)])).world, id).booked).toBe(true);
    });

    test("设想改成定了：已有正文讲述的设想转定了时记上；没有正文讲述的不记", () => {
        const {world: ideas, id} = create(fresh(), draft("tmp:i", [telling("chapter")], {certainty: "idea"}));
        expect(stored(ideas, id).booked).toBeUndefined();
        const {certainty: _certainty, ...defined} = stored(ideas, id);
        expect(stored(ok(write(ideas, [put(defined as StoryChange)])).world, id).booked).toBe(true);

        const {world: bare, id: bareId} = create(fresh(), draft("tmp:j", [telling("outline")], {certainty: "idea"}));
        const {certainty: _c, ...bareDefined} = stored(bare, bareId);
        expect(stored(ok(write(bare, [put(bareDefined as StoryChange)])).world, bareId).booked).toBeUndefined();
    });

    test("作者撤回记账以后，同一拍照旧定了、有正文讲述，之后的写入不会再把它记上", () => {
        const {world, id} = create(fresh(), draft("tmp:b", [telling("chapter")]));
        expect(stored(world, id).booked).toBe(true);
        const {booked: _booked, ...unbooked} = stored(world, id);
        const retracted = ok(write(world, [put(unbooked as StoryChange)])).world;
        expect(stored(retracted, id).booked).toBeUndefined();
        // 无关的改动与再次写这一条（改文字）都不重新触发。
        const edited = ok(write(retracted, [put({...stored(retracted, id), text: "改了文字"})])).world;
        expect(stored(edited, id).booked).toBeUndefined();
        // 再加一条正文讲述：写入前它已经是“定了、有正文讲述”，也不触发。
        const more = ok(write(edited, [put({...stored(edited, id), told: [...stored(edited, id).told, telling("chapter", "ch2")] as StoryChange["told"]})])).world;
        expect(stored(more, id).booked).toBeUndefined();
    });

    test("设想不会被记账；设想带 booked 被拒（invalid-certainty）", () => {
        const {world, id} = create(fresh(), draft("tmp:i", [telling("chapter")], {certainty: "idea"}));
        expect(stored(world, id).booked).toBeUndefined();
        expect(codes(write(world, [put({...stored(world, id), booked: true})]))).toContain("invalid-certainty");
    });
});

describe("canon.model 输出 40：写入种类决定新建时记不记账", () => {
    test.each([["opening", true], ["bookkeeping", true], ["plan", false], ["edit", false]] as const)("%s 新建的定了的变更，记账为 %s", (what, expected) => {
        const {world, id} = create(fresh(), draft("tmp:b", [telling("outline")]), what);
        expect(stored(world, id).booked === true).toBe(expected);
    });

    test("开局新建的设想不记账；请求自己写了 booked 的照写", () => {
        const {world, id} = create(fresh(), draft("tmp:i", [], {certainty: "idea"}), "opening");
        expect(stored(world, id).booked).toBeUndefined();
        const kept = create(fresh(), draft("tmp:k", [telling("outline")], {booked: true}), "plan");
        expect(stored(kept.world, kept.id).booked).toBe(true);
    });
});

describe("canon.model 验收场景 13：记账与删除正文", () => {
    test("定了没记账的拍在按计划模式里、不在实际模式里；正文讲述写进来后进实际模式；之后删掉这条讲述仍已记账", () => {
        const {world: planned, id} = create(fresh(), draft("tmp:b", [telling("outline")]));
        expect(actual(stored(planned, id))).toBe(false);
        expect(stored(planned, id).certainty).toBeUndefined();

        const told = [...stored(planned, id).told, telling("chapter")] as StoryChange["told"];
        const booked = ok(write(planned, [put({...stored(planned, id), told})])).world;
        expect(actual(stored(booked, id))).toBe(true);

        // 正文讲述删了：记账不跟着取消。
        const withoutBody = booked.data.changes.get(id)!.told.filter((entry) => entry.source !== "chapter");
        const after = ok(write(booked, [put({...stored(booked, id), told: withoutBody})])).world;
        expect(actual(stored(after, id))).toBe(true);
    });

    test("正文里那句删掉（讲述失联）：照旧已记账，读取时标没写", () => {
        const {world, id} = create(fresh(), draft("tmp:b", [telling("chapter")]));
        const read = (text: string) => changeItem(world, stored(world, id), "main", new TellingLocator(() => text, () => world.options.order));
        expect([read("钟停了。").written, stored(world, id).booked]).toEqual([true, true]);
        expect([read("钟走了。").written, stored(world, id).booked]).toEqual([false, true]);
    });

    test("只有读取位置的讲述（记一笔）的变更照样已记账、在实际模式里，读取时标没写", () => {
        const {world, id} = create(fresh(), draft("tmp:n", [{source: "note", note: "记一笔"} as never], {booked: true}), "bookkeeping");
        expect(actual(stored(world, id))).toBe(true);
        expect(changeItem(world, stored(world, id), "main", new TellingLocator(() => "钟停了。", () => world.options.order)).written).toBe(false);
    });

    test("已记账的拍不能直接改成设想；先撤回记账，再改成设想", () => {
        const {world, id} = create(fresh(), draft("tmp:b", [telling("chapter")]));
        expect(codes(write(world, [put({...stored(world, id), certainty: "idea"})]))).toContain("invalid-certainty");
        const {booked: _booked, ...unbooked} = stored(world, id);
        const retracted = ok(write(world, [put(unbooked as StoryChange)])).world;
        const idea = ok(write(retracted, [put({...stored(retracted, id), certainty: "idea"})])).world;
        expect(stored(idea, id).certainty).toBe("idea");
        expect(actual(stored(idea, id))).toBe(false);
    });
});
