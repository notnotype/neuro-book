/**
 * “本章剧情”的条目与细纲列的是同一批拍、同一个次序（docs/specs/plot/outline.md）：两边一个在浏览器里从快照算，一个在服务端从视图算，
 * 只能各走一遍再比。取拍的口径在 `core/beats/read.ts` 的 `chapterTellingsView`。
 */

import {describe, expect, test} from "bun:test";

import {MAIN_LINE} from "@notnotype/nb-canon/schema";
import type {CanonReadView} from "@notnotype/nb-canon/schema";
import {GREGORIAN} from "@notnotype/nb-time";

import {chapterOutline} from "../../core/outline";
import {emptyCanvasPlacement} from "../../shared/beats";
import {RECORD_IDS} from "../../shared/declarations";
import {randomBook, seeded} from "../../testing/random-edits";
import {chapter, drafts, PlotWorld} from "../../testing/world";
import {createBrowserCanonReadView, projectToBeatState} from "./canon-bridge";
import type {WorldBeatsSnapshot} from "./canon-bridge";
import {chapterDigests} from "./chapter-digest";
import {chapterItems} from "./chapter-items";
import {beatsSeen, chapterLineOf, stateSeen} from "./chapter-line";
import {buildBeatIndex} from "./story-beat-model";
import type {BeatIndex, BeatState} from "./story-beat-model";

/** 浏览器读到的那份快照，从同一个视图直接取。 */
function snapshotOf(view: CanonReadView): WorldBeatsSnapshot {
    // 和世界服务一样：没给线时列全书每条线的讲述，类别按主线（canonRead `tellings`）。
    const views = [view, ...view.lines().map((line) => view.onLine(line.id) as CanonReadView)];
    const tellings = [...new Map(views.reverse().flatMap((item) => item.tellings().map((telling) => [telling.telling.id, telling] as const))).values()];
    return {
        version: view.version,
        stamp: view.stamp,
        bookTitle: "",
        lines: view.lines().map((line) => ({...line, exists: true})) as unknown as WorldBeatsSnapshot["lines"],
        chapters: view.chapters.map((id, index) => ({id, index: index + 1, title: "", lines: view.chapterLines(id)})) as unknown as WorldBeatsSnapshot["chapters"],
        binderGroups: [],
        changes: view.allChanges(),
        writtenBeatIds: new Set(),
        tellings,
        recordsByKind: Object.fromEntries(Object.values(RECORD_IDS).map((kind) => [kind, view.records(kind, true)])),
        decisions: view.decisions(),
        decisionViews: [],
        entries: [],
        entryById: new Map(),
        calendar: GREGORIAN,
        fuzzy: {words: {}, approx: {}} as unknown as WorldBeatsSnapshot["fuzzy"],
        placement: emptyCanvasPlacement(),
    };
}

/** 逐章比：没选线时按这一章讲的线，再把每条线都当成选中的比一遍。返回比过多少条。 */
function compare(view: CanonReadView): number {
    const snapshot = snapshotOf(view);
    const all = projectToBeatState(snapshot);
    const states = new Map<string, {readonly state: BeatState; readonly index: BeatIndex; readonly digests: ReturnType<typeof chapterDigests>}>();
    const stateOn = (line: string) => {
        const known = states.get(line);
        if (known !== undefined) return known;
        const state = stateSeen(all, beatsSeen(createBrowserCanonReadView(snapshot, line)));
        const built = {state, index: buildBeatIndex(state), digests: chapterDigests(state)};
        states.set(line, built);
        return built;
    };
    let compared = 0;
    for (const picked of ["", MAIN_LINE, ...view.lines().map((line) => line.id)]) {
        for (const id of view.chapters) {
            const line = chapterLineOf(snapshot, id, picked);
            const {state, index, digests} = stateOn(line);
            const panel = chapterItems(id, {state, index, changes: snapshot.changes, tellings: snapshot.tellings, entries: snapshot.entryById, patches: []});
            const lineView = line === view.line ? view : view.onLine(line) as CanonReadView;
            const outline = chapterOutline(lineView, id).groups.flatMap((group) => group.beats);
            const look = (items: readonly {readonly text: string; readonly state: string}[], beats: readonly string[], tellings: readonly string[]) => items.map((item, at) => [beats[at], tellings[at], item.text, item.state]);
            expect(look(outline, outline.map((beat) => beat.beat), outline.map((beat) => beat.telling)), `${id} on ${line}`).toEqual(look(panel, panel.map((item) => item.beatId), panel.map((item) => item.tellingId)));
            // 章节目录的微摘也列同一批。
            expect((digests.get(id)?.list ?? []).map((item) => item.id), `${id} on ${line}`).toEqual(panel.map((item) => item.tellingId));
            compared += panel.length;
        }
    }
    return compared;
}

describe("细纲与“本章剧情”是同一批拍、同一个次序", () => {
    // 一份种子一条用例：每步都是真实发布，合在一起会超过单条用例的时限。
    test.each([3, 17, 91])("随便改一部书（几条线、撤销、待定、设想、讲几次、正文找不到了），每一章都对得上：种子 %d", (seed) => {
        const book = randomBook(seeded(seed));
        for (let index = 0; index < 160; index += 1) book.step(index);
        expect(compare(book.w.view())).toBeGreaterThan(100);
    }, 30_000);

    test("落选的备选与分叉不列；倒着排的章照章里第几", () => {
        const w = new PlotWorld(["1", "2"]);
        const beats = Array.from({length: 12}, (_, key) => w.change(chapter("1", key), {kind: "plan", ...(key === 5 || key === 6 ? {certainty: "idea"} : {}), text: `第 ${String(key)} 拍`, told: [{source: "outline", chapter: "1", anchor: "细纲"}]}));
        // 一条条挪到章首，次序就整个倒过来。
        for (const beat of beats) {
            const stored = w.world.data.changes.get(beat)!;
            w.publish([{ref: {kind: "change", id: beat}, after: {...stored, told: stored.told.map((telling) => ({...telling, order: 1}))}}]);
        }
        w.publish([{ref: {kind: "change", id: "tmp:fork"}, after: {...drafts.change("tmp:fork", chapter("1", 50)), nature: "fork", fork: {line: "tmp:l", name: "支线", parent: MAIN_LINE, cut: beats[3]!, type: "branch"}}}]);
        w.decision("选哪个", {groups: [{id: "g1", label: "甲", changes: [beats[5]!]}, {id: "g2", label: "乙", changes: [beats[6]!]}], chosen: "g1", conclusion: "甲"});
        expect(compare(w.view())).toBeGreaterThan(0);
        expect(chapterOutline(w.view(), "1").groups.flatMap((group) => group.beats.map((beat) => beat.beat))).toEqual(beats.filter((beat) => beat !== beats[6]).reverse());
    });
});
