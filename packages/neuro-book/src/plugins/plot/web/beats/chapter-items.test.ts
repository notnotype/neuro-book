/** “写这章”条目的推导（docs/specs/plot/author-ui.md 输出 34）：从写进世界的拍算，不靠草稿。 */

import {describe, expect, test} from "bun:test";

import type {StoryChange, TellingItem} from "@notnotype/nb-canon/schema";

import {MARK_IDS} from "../../shared/declarations";
import {chapterItems, itemEdges, knownNames, namesIn, splitNames} from "./chapter-items";
import type {ItemSource, NamedEntry} from "./chapter-items";
import {buildBeatIndex} from "./story-beat-model";
import type {Beat, BeatState, Telling} from "./story-beat-model";
import {GREGORIAN} from "@notnotype/nb-time";

const entry = (id: string, name: string, kind: string, aliases: readonly string[] = []): NamedEntry => ({id, name, kind, aliases});
const ENTRIES = [entry("xia", "星瑕", "人物", ["哥哥"]), entry("jin", "星瑾", "人物"), entry("card", "饭卡", "伏笔"), entry("who", "父母是谁", "知识点"), entry("tower", "旧钟楼", "地点"), entry("tower2", "旧钟楼二层", "地点"), entry("rain", "雨", "物品"), entry("goal", "找到父母", "目标")];

const beat = (id: string, causes: readonly string[] = []): Beat => ({id, text: `${id}的一句话`, certainty: "certain", worldId: "", at: 1, when: [], causes: causes.map((beatId) => ({beatId})), tags: [], participants: [], canonChanges: []}) as unknown as Beat;
const telling = (id: string, beatId: string, chapterId: string, order: number, over: Partial<Telling> = {}): Telling => ({id, beatId, chapterId, order, perspectiveId: "", written: false, breakBefore: false, ...over});

function source(beats: readonly Beat[], tellings: readonly Telling[], over: Partial<ItemSource> = {}, more: Partial<BeatState> = {}): ItemSource {
    const state: BeatState = {bookTitle: "", worlds: [], volumes: [], chapters: ["1", "2", "3"].map((id) => ({id, volumeId: "", order: Number(id), label: id, shortLabel: id, title: ""})), perspectives: [], tags: [], scenes: [], beats, tellings, decisions: [], time: {calendar: GREGORIAN}, ...more};
    return {state, index: buildBeatIndex(state), changes: [], tellings: [], entries: new Map(ENTRIES.map((item) => [item.id, item])), patches: [], ...over};
}

describe("条目", () => {
    test("一拍一条，讲了几次只列一次、排在第一次讲到的地方；别的章的不列", () => {
        const items = chapterItems("2", source([beat("a"), beat("b"), beat("c")], [telling("t3", "a", "2", 3), telling("t1", "b", "2", 1), telling("t2", "a", "2", 2), telling("t4", "c", "3", 1)]));
        expect(items.map((item) => [item.beatId, item.tellingId])).toEqual([["b", "t1"], ["a", "t2"]]);
    });

    test("章里第几并列时按讲述的号码排，不按字母：t9 在 t10 前面", () => {
        const items = chapterItems("2", source([beat("a"), beat("b")], [telling("t10", "a", "2", 1), telling("t9", "b", "2", 1)]));
        expect(items.map((item) => item.beatId)).toEqual(["b", "a"]);
    });

    test("前因后果：在本章的连线，别的章的写章号，哪儿都没讲的没有章号；承上启下的一条加重", () => {
        const beats = [beat("old"), beat("dark"), beat("a", ["old", "dark"]), beat("b", ["a"]), beat("c", ["b"]), beat("next", ["c"])];
        const items = chapterItems("2", source(beats, [telling("t0", "old", "1", 1), telling("t1", "a", "2", 1), telling("t2", "b", "2", 2), telling("t3", "c", "2", 3), telling("t4", "next", "3", 1)]));
        expect(items[0]!.causes).toEqual([{beatId: "old", text: "old的一句话", chapter: "1", here: false}, {beatId: "dark", text: "dark的一句话", chapter: null, here: false}]);
        expect(items[2]!.effects).toEqual([{beatId: "next", text: "next的一句话", chapter: "3", here: false}]);
        expect(items.map((item) => item.hub)).toEqual([false, true, false]);
        expect(itemEdges(items)).toEqual([{from: 0, to: 1}, {from: 1, to: 2}]);
    });

    test("重点：作者设过的只看作者设的，别的章里设的不算；一条都没设时照规则，与没有这种标志的旧作品一样", () => {
        const beats = [beat("a"), beat("b", ["a"]), beat("c", ["b"])];
        const tellings = [telling("t1", "a", "2", 1), telling("t2", "b", "2", 2), telling("t3", "c", "2", 3), telling("t4", "a", "3", 1)];
        const told = (id: string, ...at: readonly (readonly [chapter: string, key: boolean])[]): StoryChange => ({id, text: "", told: at.map(([chapter, key], n) => ({id: `${id}${String(n)}`, chapter, ...(key ? {marks: [{kind: MARK_IDS.key, version: 1}]} : {})}))}) as unknown as StoryChange;
        const hubs = (chapter: string, changes: readonly StoryChange[]): (readonly [boolean, boolean])[] => chapterItems(chapter, source(beats, tellings, {changes})).map((item) => [item.hub, item.keyed] as const);
        const ruled = [[false, false], [true, false], [false, false]] as const;
        expect(hubs("2", [])).toEqual([...ruled]);
        expect(hubs("2", [told("a", ["2", false], ["3", true]), told("b", ["2", false]), told("c", ["2", false])])).toEqual([...ruled]);
        expect(hubs("2", [told("a", ["2", false]), told("b", ["2", false]), told("c", ["2", true])])).toEqual([[false, false], [false, false], [true, true]]);
        expect(hubs("3", [told("a", ["2", true], ["3", false])])).toEqual([[false, false]]);
    });

    test("哪一场、谁的视角：写了才有；视角就是唯一在场的那个人时不再说一遍", () => {
        const cast = (id: string, ...who: string[]): StoryChange => ({id, text: "", cast: who.map((person) => ({who: person, role: "present"})), told: []}) as unknown as StoryChange;
        const state = {perspectives: [{id: "p", name: "星瑕", hue: ""}], scenes: [{id: "s", title: "雨夜钟楼"}]} as unknown as Partial<BeatState>;
        const pov = {perspectiveId: "p"};
        const items = chapterItems("2", source([{...beat("a"), sceneId: "s"}, beat("b"), beat("c")], [telling("t1", "a", "2", 1, pov), telling("t2", "b", "2", 2, pov), telling("t3", "c", "2", 3)], {changes: [cast("a", "xia", "jin"), cast("b", "xia")]}, state));
        expect(items.map((item) => [item.scene, item.pov])).toEqual([["雨夜钟楼", "星瑕"], [null, null], [null, null]]);
    });

    test("写没写与原句的位置取写进正文的那一次；写过又找不到了是另一种", () => {
        const located = {telling: {id: "t2", source: "chapter", chapter: "2", quote: "钟停了"}, located: {kind: "found", occurrence: {chapter: "2", paragraph: 4, offset: 7}, count: 1}} as unknown as TellingItem;
        const items = chapterItems("2", source([beat("a"), beat("b")], [telling("t1", "a", "2", 1), telling("t2", "a", "2", 2, {writtenEffective: true}), telling("t3", "b", "2", 3, {lostReason: "不在了"})], {tellings: [located]}));
        expect(items.map((item) => [item.state, item.spot])).toEqual([["written", {paragraph: 4, offset: 7, quote: "钟停了"}], ["lost", null]]);
    });

    test("在场只列写着在场的人；伏笔只看这一章的讲述，揭示与当场得知都算碰到秘密", () => {
        const change = {id: "a", text: "", cast: [{who: "xia", role: "present"}, {who: "jin", role: "mentioned"}, {who: "xia", role: "present"}, {who: "gone", role: "present"}], marks: [{kind: MARK_IDS.presentLearns, version: 1, point: "who"}], told: [
            {id: "t1", marks: [{kind: MARK_IDS.node, version: 1, foreshadow: "card", role: "payoff"}, {kind: MARK_IDS.reveal, version: 1, point: "who", mode: "hint"}]},
            {id: "t0", marks: [{kind: MARK_IDS.node, version: 1, foreshadow: "card", role: "plant"}]},
        ]} as unknown as StoryChange;
        const [item] = chapterItems("2", source([beat("a")], [telling("t0", "a", "1", 1), telling("t1", "a", "2", 1)], {changes: [change]}));
        expect(item!.cast).toEqual([{id: "xia", name: "星瑕"}]);
        expect(item!.marks).toEqual([{kind: "seed", id: "card", name: "饭卡", role: "payoff"}, {kind: "secret", id: "who", name: "父母是谁"}]);
    });
});

describe("认出名字", () => {
    const names = knownNames(ENTRIES);
    test("长的名字先认，别名也认，一个字的与目标不认；拼起来还是原文", () => {
        const line = "哥哥冒雨上了旧钟楼二层，要找到父母留下的饭卡";
        const pieces = splitNames(line, names);
        expect(pieces.map((piece) => piece.text).join("")).toBe(line);
        expect(pieces.flatMap((piece) => (piece.name === null ? [] : [[piece.text, piece.name.entry, piece.name.kind]]))).toEqual([["哥哥", "xia", "person"], ["旧钟楼二层", "tower2", "entry"], ["饭卡", "card", "seed"]]);
    });
    test("一个条目只列一次，不管写的是名字还是别名", () => {
        expect(namesIn("星瑕，也就是哥哥，看着星瑾", names).map((name) => name.entry)).toEqual(["xia", "jin"]);
    });
});
