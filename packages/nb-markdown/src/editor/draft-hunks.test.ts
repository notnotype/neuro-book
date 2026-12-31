/** 改稿与原文的对照（docs/specs/workbench/inline-ai.md 输出 6）：取舍全收等于新稿，全拒等于原文，碎片并起来、按句分处。 */
import {describe, expect, test} from "bun:test";

import {draftHunks, draftParagraphs} from "./draft-hunks";
import type {DraftHunk} from "./draft-hunks";

/** 把收下的几处用到原文上：与编辑器那边各写一遍，用来核对这里给的位置。 */
function applied(segments: readonly string[], hunks: readonly DraftHunk[], accept: (hunk: DraftHunk) => boolean): string[] {
    const out: string[] = [];
    const taken = hunks.filter(accept);
    const added = (after: number): readonly string[] => taken.flatMap((hunk) => (hunk.added?.after === after ? hunk.added.paragraphs : []));
    out.push(...added(-1));
    segments.forEach((segment, index) => {
        let text = segment;
        const edits = taken.flatMap((hunk) => hunk.edits).filter((edit) => edit.segment === index).sort((a, b) => b.from - a.from);
        for (const edit of edits) text = text.slice(0, edit.from) + edit.insert + text.slice(edit.to);
        if (!taken.some((hunk) => hunk.removed === index)) out.push(text);
        out.push(...added(index));
    });
    return out;
}

const CASES: ReadonlyArray<readonly [string, readonly string[], string]> = [
    ["一段里改两句", ["星瑾的目光只停了两秒，星瑕便上前。“包起来。”他语气平板，没看标价牌。"], "星瑾的目光才停了半拍，星瑕便上前。“包起来。”他垂眼核对钞票边角，没看标价牌。"],
    ["整段重写", ["天黑了。"], "雾从海面上压过来，码头的灯一盏接一盏灭了。"],
    ["三段并成两段", ["第一段话。", "第二段话。", "第三段话。"], "第一段话改了。\n第二段与第三段话。"],
    ["一段拆成三段", ["他推开门，雨还在下。"], "他推开门。\n\n雨还在下。\n\n没有人说话。"],
    ["只删", ["他非常非常慢地走过去。"], "他慢地走过去。"],
    ["只加", ["他走过去。"], "他慢慢走过去。"],
    ["重复的字很多", ["的的的地的的得的"], "的地的的的得得的的"],
];

describe("改稿的对照", () => {
    test.each(CASES)("%s：全收等于新稿，全拒等于原文", (_name, segments, draft) => {
        const hunks = draftHunks(segments, draft);
        expect(hunks.length).toBeGreaterThan(0);
        expect(applied(segments, hunks, () => true)).toEqual(draftParagraphs(draft));
        expect(applied(segments, hunks, () => false)).toEqual([...segments]);
    });

    test("一处改动的两头没有原样重写的字：不会划掉几个字又写一遍", () => {
        for (const [, segments, draft] of [...CASES, ["加长一句", ["她看着字，看了很久。"], "她看着字，一笔一画地看过去，像在认一封写错了地址的信。她也没去擦，看了很久。"] as const]) {
            for (const {segment, from, to, insert} of draftHunks(segments, draft).flatMap((hunk) => hunk.edits)) {
                const before = segments[segment]!.slice(from, to);
                if (before === "" || insert === "") continue;
                expect([before[0] === insert[0], before.at(-1) === insert.at(-1)]).toEqual([false, false]);
            }
        }
    });

    test("与原文相同时没有改动", () => {
        expect(draftHunks(["他走过去。"], "他走过去。\n")).toEqual([]);
    });

    test("不同句的改动各算一处，只收其中一处时另一句不动", () => {
        const [, segments, draft] = CASES[0]!;
        const hunks = draftHunks(segments, draft);
        expect(hunks).toHaveLength(2);
        expect(applied(segments, hunks, (hunk) => hunk.id === 1)).toEqual(["星瑾的目光只停了两秒，星瑕便上前。“包起来。”他垂眼核对钞票边角，没看标价牌。"]);
    });

    test("两处改动之间碰巧相同的一两个字并进改动，不切成碎片", () => {
        const [hunk, ...rest] = draftHunks(["他只停了两秒"], "他才停下半拍");
        expect(rest).toEqual([]);
        expect(hunk!.edits).toEqual([{segment: 0, from: 1, to: 6, insert: "才停下半拍"}]);
    });

    test("只选了最后一段的前半：多出来的段并进这一段，不插到没选中的字后面", () => {
        const hunks = draftHunks(["他推开门"], "他推开门，\n雨还在下，", true);
        expect(applied(["他推开门"], hunks, () => true)).toEqual(["他推开门，雨还在下，"]);
    });

    test("模型把稿子包进代码围栏、带段首缩进与空行时照样按段认", () => {
        expect(draftParagraphs("```markdown\n　　他走过去。\n\n　　门开着。\n```")).toEqual(["他走过去。", "门开着。"]);
    });
});
