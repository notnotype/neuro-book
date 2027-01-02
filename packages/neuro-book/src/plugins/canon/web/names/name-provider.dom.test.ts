/**
 * 设定名词的贡献方接在进程内的真实世界服务上（docs/specs/workbench/prose-marks.md 的“设定名词”）：按章取开头的名字、改名、没出场的人、
 * 换线的章、断线。合并变化的时钟由用例推进。
 */

import {mkdir, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {afterEach, beforeEach, expect, it} from "vitest";

import type {StoryChangeDraft} from "@notnotype/nb-canon";
import {ManualClock} from "@notnotype/nb-runtime/lifecycle/testing";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import type {AnnotationProvider} from "nbook/plugins/markdown/web/contracts";

import {countedClient} from "../../testing/counted-client";
import {canonNodeWorld} from "../../testing/node-world";
import type {CanonNodeWindow, CanonNodeWorld} from "../../testing/node-world";
import {change, keyOf, person, publish, startOf} from "../../testing/world-fixtures";
import {NAME_KINDS} from "../../shared/name-marks";
import type {EntryCautionSource} from "../../shared/contracts";
import type {NameRules} from "./name-index";
import {createNameProvider} from "./name-provider";

const CHAPTER_1 = "project://manuscripts.binder/00001-入学.md";
const CHAPTER_2 = "project://manuscripts.binder/00002-打工.md";

let tmp: string;
let venue: CanonNodeWorld;
let mine: CanonNodeWindow;
let other: CanonNodeWindow;
let stop: AbortController;

beforeEach(async () => {
    tmp = await createTestTmpRoot("neuro-book-canon", "names");
    await mkdir(join(tmp, "Book", "manuscripts.binder"), {recursive: true});
    await writeFile(join(tmp, "Book", "manuscripts.binder", "binder.xml"), '<binder nextId="3"><chapter id="1" title="入学"/><chapter id="2" title="打工"/></binder>');
    venue = await canonNodeWorld(tmp);
    mine = await venue.window("mine");
    other = await venue.window("other");
    stop = new AbortController();
});

afterEach(async () => {
    stop.abort();
    await venue.close();
    await rm(tmp, {recursive: true, force: true});
});

function provide(rules: Partial<NameRules> = {}, caution: EntryCautionSource["caution"] = async () => null) {
    const clock = new ManualClock();
    const counted = countedClient(mine.canon);
    const held: NameRules = {aliases: true, kinds: NAME_KINDS, skipCommon: true, always: [], never: [], ...rules};
    const provider = createNameProvider({client: counted.client, clock, rules: () => held, hiddenKinds: () => ["伏笔"], cautions: {caution}, enable: async () => true, disable: async () => true, onRulesChange: () => () => undefined, signal: stop.signal});
    let invalidated = 0;
    provider.onDidInvalidate!(() => (invalidated += 1));
    const reads = (): number => counted.calls.filter(({method}) => method === "entries").length;
    return {provider, clock, reads, invalidated: () => invalidated};
}

async function marks(provider: AnnotationProvider, address: string, text: string): Promise<{readonly status: string; readonly names: readonly string[]}> {
    const opened = await provider.open!({binding: address, address}, new AbortController().signal);
    if (!opened.ok) return {status: opened.code, names: []};
    const scanned = await provider.scan({binding: address, address, blocks: [{key: "0", text}]}, new AbortController().signal);
    if (!scanned.ok) throw new Error(scanned.code);
    return {status: opened.value.status, names: scanned.value.map(({from, to}) => text.slice(from, to))};
}

it("按这一章开头的名字标：第 1 章里改的名，第 1 章认旧名，第 2 章认新名", async () => {
    const star = person("星瑕", {type: "人物"});
    const id = (await publish(other.canon, [star]))[star.id]!;
    const renamed = change(id, "1", "改了名", 0);
    await publish(other.canon, [{ref: renamed.ref, after: {...(renamed.after as StoryChangeDraft), patches: [{op: "set", at: {entry: id, path: "entry.name"}, value: "沈星"}]}}]);
    const {provider} = provide();
    expect(await marks(provider, CHAPTER_1, "星瑕与沈星")).toEqual({status: "ready", names: ["星瑕"]});
    expect(await marks(provider, CHAPTER_2, "星瑕与沈星")).toEqual({status: "ready", names: ["沈星"]});
});

it("第 2 章才出场的人，第 1 章里不标；剧情自己用的条目从不标", async () => {
    await publish(other.canon, [person("星瑕", {type: "人物"}), person("断剑之约", {type: "伏笔"})]);
    const appears = await startOf(other.canon, "2");
    await publish(other.canon, [person("陆沉舟", {type: "人物", appears})]);
    const {provider} = provide();
    expect((await marks(provider, CHAPTER_1, "星瑕、陆沉舟、断剑之约")).names).toEqual(["星瑕"]);
});

it("没有条目时说“还没有”；普通笔记不标，也不去读世界", async () => {
    const {provider, reads} = provide();
    expect(await marks(provider, "project://notes/大纲.md", "星瑕")).toEqual({status: "ready", names: []});
    expect(reads()).toBe(0);
    expect((await marks(provider, CHAPTER_1, "星瑕")).status).toBe("empty");
});

it("设定里改名：变化合成一次重取，叫编辑器重标后认新名；和名字无关的改动取回来一样，不叫", async () => {
    const star = person("星瑕", {type: "人物"});
    const id = (await publish(other.canon, [star]))[star.id]!;
    const {provider, clock, reads, invalidated} = provide();
    expect((await marks(provider, CHAPTER_1, "星瑕与沈星")).names).toEqual(["星瑕"]);
    const once = reads();

    await publish(other.canon, [change(id, "2", "花了钱", -10)]);
    await waitUntil("变化取回来了", () => {
        clock.advance(200);
        return reads() > once;
    });
    const stored = await other.canon.call("object", {ref: {kind: "entry", id}});
    if (!stored.ok || stored.value === null) throw new Error("读不到条目");
    const entry = stored.value.object as typeof star;
    const before = reads();
    await publish(other.canon, [{...entry, init: {...entry.init, name: "沈星"}}]);
    await waitUntil("叫编辑器重标", () => {
        clock.advance(200);
        return invalidated() > 0;
    });
    expect(reads()).toBeGreaterThan(before);
    expect(invalidated()).toBe(1);
    expect((await marks(provider, CHAPTER_1, "星瑕与沈星")).names).toEqual(["沈星"]);
});

it("写到一半换了世界线的章先不标，别的章照标", async () => {
    const star = person("星瑕", {type: "人物"});
    const id = (await publish(other.canon, [star]))[star.id]!;
    const cut = change(id, "1", "切口", 0);
    const cutId = (await publish(other.canon, [cut]))[cut.ref.id]!;
    const fork: StoryChangeDraft = {id: "tmp:fork", booked: true, text: "分叉", at: keyOf("1", 900), told: [{source: "outline", chapter: "1", anchor: "测试"}], involves: [], status: "active", by: {kind: "author"}, patches: [], nature: "fork", fork: {line: "tmp:line", name: "回溯以后", parent: "main", cut: cutId, type: "branch"}};
    const line = (await publish(other.canon, [{ref: {kind: "change", id: "tmp:fork"}, after: fork}]))["tmp:line"]!;
    await writeFile(join(tmp, "Book", "manuscripts.binder", "binder.xml"), `<binder nextId="3"><chapter id="1" title="入学"/><chapter id="2" title="打工"><segment from="3" line="${line}"/></chapter></binder>`);
    await waitUntil("章表里第 2 章有两条线", async () => {
        const table = await other.canon.call("chapters", {});
        return table.ok && (table.value.items[1]?.lines.length ?? 0) > 1;
    }, {timeoutMs: 10_000});
    const {provider} = provide();
    expect((await marks(provider, CHAPTER_1, "星瑕")).names).toEqual(["星瑕"]);
    expect(await marks(provider, CHAPTER_2, "星瑕")).toEqual({status: "ready", names: []});
});

it("断线后打不开、说得出失败；连回来叫编辑器重标，又标得出", async () => {
    await publish(other.canon, [person("星瑕", {type: "人物"})]);
    const {provider, clock, invalidated} = provide();
    expect((await marks(provider, CHAPTER_1, "星瑕")).names).toEqual(["星瑕"]);
    mine.disconnect();
    // 手上已有的那一章照用；没取过的取不到。
    expect((await marks(provider, CHAPTER_2, "星瑕")).names).toEqual([]);
    await publish(other.canon, [person("陆沉舟", {type: "人物"})]);
    await mine.reconnect();
    await waitUntil("连回来以后叫重标", () => {
        clock.advance(200);
        return invalidated() > 0;
    }, {timeoutMs: 10_000});
    expect((await marks(provider, CHAPTER_1, "星瑕与陆沉舟")).names).toEqual(["星瑕", "陆沉舟"]);
});

const written = (name: string, type: string, init: {readonly summary: string; readonly aliases?: readonly string[]}): ReturnType<typeof person> => {
    const made = person(name, {type});
    return {...made, init: {...made.init, summary: init.summary, aliases: [...(init.aliases ?? [])]}};
};

/** 停在正文里的这个名字上：打开、标、拿着那一处的引用问小卡片。 */
async function cardOf(provider: AnnotationProvider, address: string, name: string) {
    await provider.open!({binding: address, address}, new AbortController().signal);
    const scanned = await provider.scan({binding: address, address, blocks: [{key: "0", text: name}]}, new AbortController().signal);
    if (!scanned.ok || scanned.value[0]?.detail === undefined) throw new Error(`没有标出 ${name}`);
    return provider.describe!({binding: address, address, text: name, detail: scanned.value[0].detail}, new AbortController().signal);
}

it("小卡片读的是这一章开头的样子：第 1 章里改的名，在第 2 章的卡片上才是新名", async () => {
    const star = written("星瑕", "人物", {summary: "替妹妹扛下一切", aliases: ["阿瑕"]});
    const id = (await publish(other.canon, [star]))[star.id]!;
    const renamed = change(id, "1", "改了名", 0);
    await publish(other.canon, [{ref: renamed.ref, after: {...(renamed.after as StoryChangeDraft), patches: [{op: "set", at: {entry: id, path: "entry.name"}, value: "沈星"}]}}]);
    const {provider} = provide();
    expect(await cardOf(provider, CHAPTER_1, "阿瑕")).toMatchObject({ok: true, value: {items: [{title: "星瑕", lead: "替妹妹扛下一切", rows: [{text: "阿瑕"}]}]}});
    expect(await cardOf(provider, CHAPTER_2, "阿瑕")).toMatchObject({ok: true, value: {items: [{title: "沈星"}]}});
});

it("两个同名的条目：卡片上两项都在", async () => {
    await publish(other.canon, [written("明月", "人物", {summary: "歌女"}), written("明月", "地点", {summary: "城南的酒楼"})]);
    const {provider} = provide();
    const card = await cardOf(provider, CHAPTER_1, "明月");
    if (!card.ok) throw new Error(card.code);
    expect(card.value.items.map(({kind, lead}) => [kind, lead]).sort()).toEqual([["人物", "歌女"], ["地点", "城南的酒楼"]].sort());
});

it("剧情的提醒抛错时卡片照出，只少那一行", async () => {
    await publish(other.canon, [written("星瑕", "人物", {summary: "哥哥"})]);
    const {provider} = provide({}, async () => {
        throw new Error("剧情坏了");
    });
    expect(await cardOf(provider, CHAPTER_1, "星瑕")).toMatchObject({ok: true, value: {items: [{lead: "哥哥", rows: []}]}});
});
