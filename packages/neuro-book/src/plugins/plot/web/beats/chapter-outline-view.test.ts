/** 细纲页组底的汇总、哪几条算变了、重算后哪一组还是原来那一组。 */

import {describe, expect, test} from "bun:test";

import type {OutlineBeat, OutlineGroup, OutlineKnowing} from "../../core/outline";
import {keepGroupKeys, outlineLedger, touchedBeats, beatLooks} from "./chapter-outline-view";
import type {LedgerSource} from "./chapter-outline-view";

const beat = (id: string, more: Partial<OutlineBeat> = {}): OutlineBeat => ({beat: id, text: id, state: "planned", seeds: [], reveals: [], patches: [], learns: [], causes: [], present: [], notes: [], ...more}) as unknown as OutlineBeat;
const group = (key: string, beats: readonly OutlineBeat[], knowing: readonly OutlineKnowing[] = []): OutlineGroup => ({key, scene: null, beats, knowing, notes: []}) as unknown as OutlineGroup;
const names: Readonly<Record<string, string>> = {s1: "哥哥就是星瑕", s2: "软禁处留着的是魔偶", s3: "大家都知道的", jin: "星瑾", xia: "星瑕", f1: "那张卡"};
const source: LedgerSource = {
    text: ((key: string, params?: Readonly<Record<string, unknown>>) => (params === undefined ? key : `${key}(${Object.values(params).join("|")})`)) as LedgerSource["text"],
    nameOf: (id) => names[id] ?? null,
    sealOf: (id) => names[id]!.slice(-1),
    chapterLabel: (chapter) => `第${chapter}章`,
    effectsOf: (id) => (id === "b1" ? [{chapter: "3", text: "后来的事"}] : []),
};

describe("细纲一组的汇总", () => {
    test("动到的秘密逐件写谁知道；没动到又还有人不知道的合成一行；都知道的不列", () => {
        const knowing = [
            {point: "s1", secret: true, touched: true, reader: "suspects", people: [{person: "xia", degree: "knows"}, {person: "jin", degree: "unaware"}]},
            {point: "s2", secret: true, touched: false, reader: "unaware", people: [{person: "xia", degree: "knows"}]},
            {point: "s3", secret: true, touched: false, reader: "knows", people: [{person: "xia", degree: "knows"}]},
        ] as unknown as readonly OutlineKnowing[];
        const {secrets} = outlineLedger(group("g", [beat("b1", {reveals: [{point: "s1", mode: "hint"}] as unknown as OutlineBeat["reveals"]})], knowing), source);
        expect(secrets.map((item) => item.quiet)).toEqual([false, true]);
        expect(secrets[0]!.line).toContain("哥哥就是星瑕");
        expect(secrets[0]!.line).toContain("cheat.outline.hinted");
        expect(secrets[1]!.line).toContain("软禁处留着的是魔偶");
        expect(secrets[1]!.line).not.toContain("大家都知道的");
    });

    test("前因后果按章合成一枚，同一枚伏笔同一步只写一次，收了又写了正文的画成做完", () => {
        const seed = {foreshadow: "f1", role: "payoff", note: null};
        const {echoes, seeds} = outlineLedger(group("g", [
            beat("b1", {state: "written", seeds: [seed, seed] as unknown as OutlineBeat["seeds"], causes: [{chapter: "1", text: "甲"}] as unknown as OutlineBeat["causes"]}),
            beat("b2", {causes: [{chapter: "1", text: "乙"}] as unknown as OutlineBeat["causes"]}),
        ]), source);
        expect(echoes.map((pill) => [pill.label, pill.title])).toEqual([["← 第1章", "甲\n乙"], ["→ 第3章", "后来的事"]]);
        expect(seeds.map((pill) => pill.tone)).toEqual(["done"]);
    });
});

describe("重算前后", () => {
    test("改了字的、新来的算变；只换了位置、只有别的条变了的不算", () => {
        const before = beatLooks([group("g", [beat("b1"), beat("b2"), beat("b3")])]);
        const now = beatLooks([group("g", [beat("b3"), beat("b1", {text: "改过"}), beat("b2"), beat("b4")])]);
        expect(touchedBeats(before, now)).toEqual(["b1", "b4"]);
    });

    test("没归场的一组前面插了一条，还是原来那一组；拆成两组时多的那半沿用，另一半是新的", () => {
        const first = keepGroupKeys([], [group("beat:b1", [beat("b1"), beat("b2"), beat("b3")])]);
        const inserted = keepGroupKeys(first, [group("beat:b0", [beat("b0"), beat("b1"), beat("b2"), beat("b3")])]);
        expect(inserted.map((item) => item.key)).toEqual(["beat:b1"]);
        const split = keepGroupKeys(inserted, [group("beat:b0", [beat("b0")]), group("beat:b1", [beat("b1"), beat("b2"), beat("b3")])]);
        expect(new Set(split.map((item) => item.key)).size).toBe(2);
    });
});
