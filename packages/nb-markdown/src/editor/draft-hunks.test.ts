/** 改稿与原文的对照（docs/specs/workbench/inline-ai.md 输出 6、8）：取舍全收等于新稿，全拒等于原文，碎片并起来、按句分处；拆段、合段只动分界。 */
import {describe, expect, test} from "bun:test";

import {draftHunks, keptRuns} from "./draft-hunks";
import type {DraftHunk, DraftHunksOptions} from "./draft-hunks";
import {EMPHASIS, readDraft} from "./draft-voice";

const hunksOf = (segments: readonly string[], draft: string, options: DraftHunksOptions = {}): readonly DraftHunk[] => draftHunks(segments.map((text) => ({text})), readDraft(draft), options);

/** 把收下的几处用到原文上：与编辑器那边各写一遍，用来核对这里给的位置。 */
function applied(segments: readonly string[], hunks: readonly DraftHunk[], accept: (hunk: DraftHunk) => boolean): string[] {
    const taken = hunks.filter(accept);
    const added = (after: number): readonly string[] => taken.flatMap((hunk) => (hunk.added?.after === after ? hunk.added.paragraphs.map((paragraph) => paragraph.text) : []));
    const texts: Array<string | null> = segments.map((segment, index) => (taken.some((hunk) => hunk.removed === index) ? null : segment));
    for (const {segment, from, to, toSegment = segment, insert} of taken.flatMap((hunk) => hunk.edits).toReversed()) {
        texts[segment] = texts[segment]!.slice(0, from) + insert + texts[toSegment]!.slice(to);
        for (let index = segment + 1; index <= toSegment; index += 1) texts[index] = null;
    }
    return [...added(-1), ...texts.flatMap((text, index) => [...(text === null ? [] : text.split("\n")), ...added(index)])];
}
/** 没进改动的原文：它们的格式不会被碰。换掉的写成 `·`，段与段之间一个 `/`。 */
const untouched = (segments: readonly string[], hunks: readonly DraftHunk[]): string => segments.map((text, index) => [...text].map((char, at) => {
    const hit = hunks.some((hunk) => hunk.removed === index || hunk.edits.some(({segment, from, to, toSegment = segment}) => (index > segment || (index === segment && at >= from)) && (index < toSegment || (index === toSegment && at < to))));
    return hit ? "·" : char;
}).join("")).join("/");

const CASES: ReadonlyArray<readonly [string, readonly string[], string]> = [
    ["一段里改两句", ["星瑾的目光只停了两秒，星瑕便上前。“包起来。”他语气平板，没看标价牌。"], "星瑾的目光才停了半拍，星瑕便上前。“包起来。”他垂眼核对钞票边角，没看标价牌。"],
    ["整段重写", ["天黑了。"], "雾从海面上压过来，码头的灯一盏接一盏灭了。"],
    ["三段并成两段", ["第一段话。", "第二段话。", "第三段话。"], "第一段话改了。\n第二段与第三段话。"],
    ["一段拆成三段", ["他推开门，雨还在下。"], "他推开门。\n\n雨还在下。\n\n没有人说话。"],
    ["只删", ["他非常非常慢地走过去。"], "他慢地走过去。"],
    ["只加", ["他走过去。"], "他慢慢走过去。"],
    ["从中间拆成两段", ["雨檐很窄，谁也没动。水声落下来。"], "雨檐很窄，\n谁也没动。水声落下来。"],
    ["两段并成一段", ["雨檐很窄。", "谁也没动。"], "雨檐很窄。谁也没动。"],
    ["分界往前挪", ["他推开门，雨还在下。门关上了。", "没有人说话。"], "他推开门，雨还在下。\n门关上了。没有人说话。"],
    ["前面加一段，后面改一段", ["他走过去。"], "雨停了。\n他慢慢走过去。"],
    ["三段全重写成两段", ["天黑了。", "风很大。", "没有灯。"], "雾压过来。\n码头空着。"],
    ["重复的字很多", ["的的的地的的得的"], "的地的的的得得的的"],
];

describe("改稿的对照", () => {
    test.each(CASES)("%s：全收等于新稿，全拒等于原文", (_name, segments, draft) => {
        const hunks = hunksOf(segments, draft);
        expect(hunks.length).toBeGreaterThan(0);
        expect(applied(segments, hunks, () => true)).toEqual(readDraft(draft).text.split("\n"));
        expect(applied(segments, hunks, () => false)).toEqual([...segments]);
    });

    test("一处改动的两头没有原样重写的字：不会划掉几个字又写一遍", () => {
        for (const [, segments, draft] of [...CASES, ["加长一句", ["她看着字，看了很久。"], "她看着字，一笔一画地看过去，像在认一封写错了地址的信。她也没去擦，看了很久。"] as const]) {
            for (const {segment, from, to, insert} of hunksOf(segments, draft).flatMap((hunk) => hunk.edits)) {
                const before = segments[segment]!.slice(from, to);
                if (before === "" || insert === "") continue;
                expect([before[0] === insert[0], before.at(-1) === insert.at(-1)]).toEqual([false, false]);
            }
        }
    });

    test("与原文相同时没有改动", () => {
        expect(hunksOf(["他走过去。"], "他走过去。\n")).toEqual([]);
    });

    test("不同句的改动各算一处，只收其中一处时另一句不动", () => {
        const [, segments, draft] = CASES[0]!;
        const hunks = hunksOf(segments, draft);
        expect(hunks).toHaveLength(2);
        expect(applied(segments, hunks, (hunk) => hunk.id === 1)).toEqual(["星瑾的目光只停了两秒，星瑕便上前。“包起来。”他垂眼核对钞票边角，没看标价牌。"]);
    });

    test("两处改动之间碰巧相同的一两个字并进改动，不切成碎片", () => {
        const [hunk, ...rest] = hunksOf(["他只停了两秒"], "他才停下半拍");
        expect(rest).toEqual([]);
        expect(hunk!.edits).toEqual([{segment: 0, from: 1, to: 6, insert: "才停下半拍"}]);
    });

    test("拆段、合段：没变的字一个都不进改动，只多或少一个分界", () => {
        const long = "雨檐很窄，两个人站着，谁也没有先开口。水声一阵一阵地落下来。";
        for (let at = 1; at < long.length; at += 1) {
            const halves = [long.slice(0, at), long.slice(at)];
            const split = hunksOf([long], halves.join("\n"));
            expect(untouched([long], split)).toBe(long);
            expect(applied([long], split, () => true)).toEqual(halves);
            const merged = hunksOf(halves, long);
            expect(untouched(halves, merged)).toBe(halves.join("/"));
            expect(applied(halves, merged, () => true)).toEqual([long]);
        }
        const three = hunksOf([long], "雨檐很窄，\n两个人站着，谁也没有先开口。\n水声一阵一阵地落下来。");
        expect(untouched([long], three)).toBe(long);
    });

    test("拆段的同时改了几个字：只有那几个字进改动", () => {
        const segments = ["雨檐很窄，两个人站着，谁也没有先开口。水声一阵一阵地落下来。"];
        const hunks = hunksOf(segments, "雨檐很窄，两个人并肩站着。\n谁也没有先开口。水声落下来。");
        // “站着”只有两个字，夹在两处改动之间，画的时候并进改动；写进文档时照旧（`keptRuns`）。
        expect(untouched(segments, hunks)).toBe("雨檐很窄，两个人···谁也没有先开口。水声·····落下来。");
    });

    test("并进改动的那几个字认得出没改", () => {
        expect(keptRuns("站着，", "并肩站着。")).toEqual([{from: 0, at: 2, length: 2}]);
        expect(keptRuns("", "并肩")).toEqual([]);
    });

    test("只选了一段的中间：多出来的段从那里拆开，不越过没选中的字", () => {
        const tail = hunksOf(["他推开门"], "他推开门，\n雨还在下，", {openEnd: true});
        expect(tail.flatMap((hunk) => hunk.edits).map((edit) => edit.insert).join("")).toBe("，\n雨还在下，");
        expect(tail.every((hunk) => hunk.added === null)).toBe(true);
        const head = hunksOf(["他推开门"], "雨停了。\n他推开门", {openStart: true});
        expect(head).toEqual([{id: 0, edits: [{segment: 0, from: 0, to: 0, insert: "雨停了。\n"}], removed: null, added: null}]);
    });

    test("模型给没变的字加了星号：那几个字算一处改动；原文里本来就有的写法不算", () => {
        const draft = readDraft("*别看我。*他想。");
        expect(draftHunks([{text: "别看我。他想。"}], draft)).toEqual([{id: 0, edits: [{segment: 0, from: 0, to: 4, insert: "别看我。", styles: Array.from({length: 4}, () => EMPHASIS), restyle: true}], removed: null, added: null}]);
        expect(draftHunks([{text: "别看我。他想。", styles: [1, 1, 1, 1, 0, 0, 0]}], draft)).toEqual([]);
    });

    test("随便怎么改：全收等于新稿，全拒等于原文", () => {
        // 固定的种子，每次跑的是同一批。
        let seed = 7;
        const next = (below: number): number => {
            seed = (seed * 48271) % 2147483647;
            return seed % below;
        };
        const words = ["他", "她", "雨", "，", "。", "走过去", "没有说话", "灯灭了", "门外", "的"];
        const text = (): string => Array.from({length: 1 + next(9)}, () => words[next(words.length)]).join("");
        for (let round = 0; round < 1500; round += 1) {
            const segments = Array.from({length: 1 + next(4)}, text);
            const body = segments.join("\n").split("");
            for (let edit = next(5); edit >= 0; edit -= 1) body.splice(next(body.length + 1), next(4), ...(next(3) === 0 ? ["\n"] : next(2) === 0 ? [text()] : []));
            const draft = body.join("");
            const read = readDraft(draft);
            if (read.text === "") continue;
            for (const options of [{}, {openStart: true, openEnd: true}]) {
                const hunks = hunksOf(segments, draft, options);
                expect({segments, draft, got: applied(segments, hunks, () => true)}).toEqual({segments, draft, got: read.text.split("\n")});
                expect(applied(segments, hunks, () => false)).toEqual(segments);
            }
        }
    });
});
