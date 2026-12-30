/** “本章剧情”的归纳：细纲概要、本章在卷里的位置、伏笔分组。知情与提醒跟着真实服务测，在 `ide-carriers.dom.test.ts`。 */

import {describe, expect, it} from "bun:test";

import {GREGORIAN} from "@notnotype/nb-time";

import type {AuthorLedgerRow} from "../../core/author/ledger";
import {chapterBeats, chapterForeshadows, chapterOutline, chapterPlace} from "./chapter-cheat";
import {buildBeatIndex} from "./story-beat-model";
import type {Beat, BeatState, Telling} from "./story-beat-model";

const beat = (id: string, more: Partial<Beat> = {}): Beat => ({id, text: `${id} 的一句话`, certainty: "settled", worldId: "main", at: null, when: [], causes: [], tags: [], participants: [], canonChanges: [], ...more});
const telling = (id: string, beatId: string, chapterId: string, order: number, more: Partial<Telling> = {}): Telling => ({id, beatId, chapterId, order, perspectiveId: "p1", written: false, breakBefore: false, ...more});

const state: BeatState = {
    bookTitle: "",
    worlds: [{id: "main", name: "主线", parentId: null, forkBeatId: null}],
    volumes: [{id: "v1", order: 1, label: "第一卷", title: "伪装日常"}, {id: "v2", order: 2, label: "第二卷", title: ""}],
    chapters: [
        {id: "0", volumeId: "v1", order: 0, label: "前史", shortLabel: "前", title: ""},
        {id: "1", volumeId: "v1", order: 1, label: "第 1 章", shortLabel: "1", title: "甲"},
        {id: "2", volumeId: "v1", order: 2, label: "第 2 章", shortLabel: "2", title: "乙"},
        {id: "3", volumeId: "v2", order: 3, label: "第 3 章", shortLabel: "3", title: "丙"},
    ],
    perspectives: [{id: "p1", name: "星瑕", hue: "#456"} as BeatState["perspectives"][number]],
    tags: [],
    scenes: [{id: "s1", title: "钟楼", place: "旧钟楼"} as BeatState["scenes"][number]],
    beats: [beat("a", {participants: ["星瑕", "星瑾"]}), beat("b", {sceneId: "s1", participants: ["星瑾"], causes: [{beatId: "a"} as Beat["causes"][number]]}), beat("c")],
    tellings: [
        telling("t2", "b", "2", 2, {lostReason: "moved"}),
        telling("t1", "a", "2", 1, {writtenEffective: true}),
        telling("t3", "c", "3", 1),
    ],
    decisions: [],
    time: {calendar: GREGORIAN},
};
const index = buildBeatIndex(state);

describe("本章的拍与细纲", () => {
    it("按讲述先后列，标明写了、没写、对应的正文找不到了", () => {
        const beats = chapterBeats(state, index, "2");
        expect(beats.map((item) => [item.beat.id, item.orderIndex, item.status])).toEqual([["a", 1, "written"], ["b", 2, "lost"]]);
        expect(beats[1]!.cause).toBe("a 的一句话");
        expect(chapterBeats(state, index, "3").map((item) => item.status)).toEqual(["planned"]);
    });

    it("概要去重：人物只列一次，拍没写地点时用它那一场的", () => {
        const outline = chapterOutline(chapterBeats(state, index, "2"), index);
        expect(outline).toEqual({lines: ["a 的一句话", "b 的一句话"], perspectives: ["星瑕"], people: ["星瑕", "星瑾"], places: ["旧钟楼"]});
    });

    it("本章在卷里的位置不算前史；前后章跨卷，头尾没有", () => {
        expect(chapterPlace(state, "1")).toEqual({volume: "伪装日常", index: 1, count: 2, previous: null, next: "2"});
        expect(chapterPlace(state, "3")).toEqual({volume: "第二卷", index: 1, count: 1, previous: "2", next: null});
        expect(chapterPlace(state, "9")).toBeNull();
    });
});

describe("本章的伏笔", () => {
    const row = (id: string, nodes: ReadonlyArray<{chapter: string; role: string; written?: boolean}>, more: object = {}): AuthorLedgerRow =>
        ({id, name: id, nodes: nodes.map((node) => ({written: true, ...node})), silence: null, dropped: false, stage: "planted", ...more}) as unknown as AuthorLedgerRow;

    it("分成本章埋设、本章呼应、久未提起；久的排前面，了结与放弃的不提醒", () => {
        const items = chapterForeshadows("2", [
            row("埋", [{chapter: "2", role: "plant", written: false}]),
            row("应", [{chapter: "1", role: "plant"}, {chapter: "2", role: "echo"}], {lastMentioned: "2", silence: {chapters: 9, long: true}}),
            row("久", [{chapter: "1", role: "plant"}], {silence: {chapters: 4, long: true}}),
            row("更久", [{chapter: "1", role: "plant"}], {lastMentioned: "1", silence: {chapters: 7, long: true}}),
            row("不久", [{chapter: "1", role: "plant"}], {silence: {chapters: 1, long: false}}),
            row("了结", [{chapter: "1", role: "payoff"}], {silence: {chapters: 9, long: true}, stage: "paidOff"}),
            row("放弃", [{chapter: "1", role: "plant"}], {silence: {chapters: 9, long: true}, dropped: true}),
        ], {埋: {name: "怀表"}});
        expect(items.map((item) => [item.name, item.group, item.silentChapters])).toEqual([["怀表", "planted", null], ["应", "echoed", null], ["更久", "silent", 7], ["久", "silent", 4]]);
        expect(items[0]!.written).toBe(false);
        // 埋在哪、上次在哪提到只写别的章：就在本章的不重复说。
        expect(items.map((item) => item.plantedIn)).toEqual([null, "1", "1", "1"]);
        expect(items.map((item) => item.lastMentioned)).toEqual([null, null, "1", null]);
    });
});
