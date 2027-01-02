/** 细纲页组底的汇总、无变化补丁过滤、全章守密去重、哪几条算变了、重算后哪一组还是原来那一组。 */

import {describe, expect, test} from "bun:test";

import type {ChapterPatch} from "../../core/author/chapter-changes";
import type {OutlineBeat, OutlineGroup, OutlineKnowing} from "../../core/outline";
import {beatLooks, chapterGuardedSecrets, keepGroupKeys, outlineLedger, touchedBeats} from "./chapter-outline-view";
import type {LedgerSource} from "./chapter-outline-view";

const beat = (id: string, more: Partial<OutlineBeat> = {}): OutlineBeat => ({beat: id, text: id, state: "planned", seeds: [], reveals: [], patches: [], learns: [], causes: [], present: [], notes: [], ...more}) as unknown as OutlineBeat;
const group = (key: string, beats: readonly OutlineBeat[], knowing: readonly OutlineKnowing[] = []): OutlineGroup => ({key, scene: null, beats, knowing, notes: []}) as unknown as OutlineGroup;
const names: Readonly<Record<string, string>> = {s1: "哥哥就是星瑕", s2: "软禁处留着的是魔偶", s3: "大家都知道的", s4: "父母没有死", jin: "星瑾", xia: "星瑕", f1: "那张卡"};
const source: LedgerSource = {
    text: ((key: string, params?: Readonly<Record<string, unknown>>) => (params === undefined ? key : `${key}(${Object.values(params).join("|")})`)) as LedgerSource["text"],
    nameOf: (id) => names[id] ?? null,
};

describe("细纲一组的汇总", () => {
    test("动到的秘密写名字和读者知不知道；没动到又还有人不知道的另列名字；都知道的不列", () => {
        const knowing = [
            {point: "s1", secret: true, touched: true, reader: "suspects", people: [{person: "xia", degree: "knows"}, {person: "jin", degree: "unaware"}]},
            {point: "s2", secret: true, touched: false, reader: "unaware", people: [{person: "xia", degree: "knows"}]},
            {point: "s3", secret: true, touched: false, reader: "knows", people: [{person: "xia", degree: "knows"}]},
        ] as unknown as readonly OutlineKnowing[];
        const {secrets, guarded} = outlineLedger(group("g", [beat("b1")], knowing), source);
        expect(secrets).toEqual([{key: "s1", name: "哥哥就是星瑕", reader: "cheat.outline.readerSuspects"}]);
        expect(guarded).toEqual(["软禁处留着的是魔偶"]);
    });

    test("过滤前后值完全相同的无变化补丁（消灭“原身 → 原身”噪音），保留真实变化", () => {
        const noopPatch: ChapterPatch = {
            entry: "xia", namespace: "look", field: "样子", path: "look.样子", label: "样子",
            op: "set", before: "原身", after: "原身", element: null, elementName: null, degree: null, belief: null,
        };
        const realPatch: ChapterPatch = {
            entry: "xia", namespace: "panel", field: "余额", path: "panel.余额", label: "余额",
            op: "set", before: 41800, after: 19800, element: null, elementName: null, degree: null, belief: null,
        };
        const {changes} = outlineLedger(group("g", [beat("b1", {patches: [noopPatch, realPatch]})]), source);
        expect(changes).toHaveLength(1);
        expect(changes[0]!.label).toContain("余额");
        expect(changes[0]!.label).not.toContain("原身");
    });

    test("同一枚伏笔同一步只写一次，收了又写了正文的画成做完", () => {
        const seed = {foreshadow: "f1", role: "payoff", note: null};
        const {seeds} = outlineLedger(group("g", [
            beat("b1", {state: "written", seeds: [seed, seed] as unknown as OutlineBeat["seeds"]}),
            beat("b2"),
        ]), source);
        expect(seeds.map((pill) => pill.tone)).toEqual(["done"]);
    });
});

describe("全章守密清单去重", () => {
    test("多个分组重复携带同一批守密条目时，卷首只收拢展示一次且跳过所有人与读者均已知的条目", () => {
        const k1 = {point: "s2", secret: true, touched: false, reader: "unaware", people: [{person: "xia", degree: "knows"}]} as unknown as OutlineKnowing;
        const k2 = {point: "s4", secret: true, touched: false, reader: "unaware", people: [{person: "xia", degree: "knows"}]} as unknown as OutlineKnowing;
        const kKnown = {point: "s3", secret: true, touched: false, reader: "knows", people: [{person: "xia", degree: "knows"}]} as unknown as OutlineKnowing;
        const kTouched = {point: "s1", secret: true, touched: true, reader: "knows", people: [{person: "xia", degree: "knows"}]} as unknown as OutlineKnowing;
        const groups = [
            group("g1", [beat("b1")], [k1, k2, kKnown]),
            group("g2", [beat("b2")], [k1, k2, kTouched]),
            group("g3", [beat("b3")], [k2]),
        ];
        expect(chapterGuardedSecrets(groups, source)).toEqual([
            {key: "s2", name: "软禁处留着的是魔偶", reader: "cheat.outline.readerUnaware"},
            {key: "s4", name: "父母没有死", reader: "cheat.outline.readerUnaware"},
        ]);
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
