/** 按段合并（docs/specs/workbench/editor.md 输出 13、16）：不是同一段的两边都留，拿不准的一律不并。 */

import {describe, expect, it} from "bun:test";
import fc from "fast-check";

import {mergeParagraphs} from "./web/documents/merge";

const base = "第一段\n\n第二段\n\n第三段\n";

describe("两边改的不是同一段：两边都留", () => {
    const cases: ReadonlyArray<readonly [name: string, base: string, mine: string, theirs: string, merged: string]> = [
        ["隔着一段", base, "第一段甲\n\n第二段\n\n第三段\n", "第一段\n\n第二段\n\n第三段乙\n", "第一段甲\n\n第二段\n\n第三段乙\n"],
        ["相邻的两段", base, "第一段甲\n\n第二段\n\n第三段\n", "第一段\n\n第二段乙\n\n第三段\n", "第一段甲\n\n第二段乙\n\n第三段\n"],
        ["一边改、一边在它后面插一段", base, "第一段甲\n\n第二段\n\n第三段\n", "第一段\n\n新段\n\n第二段\n\n第三段\n", "第一段甲\n\n新段\n\n第二段\n\n第三段\n"],
        ["一边改、一边在它前面插一段", base, "第一段\n\n第二段甲\n\n第三段\n", "第一段\n\n新段\n\n第二段\n\n第三段\n", "第一段\n\n新段\n\n第二段甲\n\n第三段\n"],
        ["一边改、一边删掉别的段", base, "第一段\n\n第二段\n\n第三段甲\n", "第二段\n\n第三段\n", "第二段\n\n第三段甲\n"],
        ["两边做了同一处改动，另有一处不同", base, "第一段同\n\n第二段\n\n第三段甲\n", "第一段同\n\n第二段\n\n第三段\n", "第一段同\n\n第二段\n\n第三段甲\n"],
        ["重复的段落各改各的", "同\n\n同\n\n同\n", "同甲\n\n同\n\n同\n", "同\n\n同\n\n同乙\n", "同甲\n\n同\n\n同乙\n"],
        ["没动过的地方逐字节不变：换行符、多余的空行、行尾空格", "甲\r\n\r\n\r\n乙  \r\n\r\n丙", "甲一\r\n\r\n\r\n乙  \r\n\r\n丙", "甲\r\n\r\n\r\n乙  \r\n\r\n丙三", "甲一\r\n\r\n\r\n乙  \r\n\r\n丙三"],
        ["frontmatter 与正文", "---\na: 1\n---\n\n甲\n", "---\na: 1\n---\n\n甲乙\n", "---\na: 2\n---\n\n甲\n", "---\na: 2\n---\n\n甲乙\n"],
    ];
    for (const [name, from, mine, theirs, merged] of cases) {
        it(name, () => {
            expect(mergeParagraphs(from, mine, theirs)).toBe(merged);
            expect(mergeParagraphs(from, theirs, mine)).toBe(merged);
        });
    }
});

describe("撞在一起或说不清：不并", () => {
    const cases: ReadonlyArray<readonly [name: string, base: string, mine: string, theirs: string]> = [
        ["同一段各改几个字，哪怕不是同几个字", base, "第一段\n\n甲第二段\n\n第三段\n", "第一段\n\n第二段乙\n\n第三段\n"],
        ["一边改、一边删掉这一段", base, "第一段\n\n第二段甲\n\n第三段\n", "第一段\n\n第三段\n"],
        ["同一处各插一段：先后说不清", base, "第一段\n\n甲\n\n第二段\n\n第三段\n", "第一段\n\n乙\n\n第二段\n\n第三段\n"],
        ["一边把两段接成一段、一边改其中一段", base, "第一段第二段\n\n第三段\n", "第一段\n\n第二段乙\n\n第三段\n"],
        ["文末各接一段", base, `${base}\n甲\n`, `${base}\n乙\n`],
        ["一段之内按行分开改也算同一段", "一\n二\n三\n", "一甲\n二\n三\n", "一\n二\n三乙\n"],
        ["原来是空的，两边各写各的", "", "甲", "乙"],
    ];
    for (const [name, from, mine, theirs] of cases) {
        it(name, () => {
            expect(mergeParagraphs(from, mine, theirs)).toBeNull();
            expect(mergeParagraphs(from, theirs, mine)).toBeNull();
        });
    }

    it("两份几乎不相干的长正文不并，也不会算很久", () => {
        const many = (mark: string): string => Array.from({length: 4000}, (_unused, index) => `${mark}${String(index)}`).join("\n\n");
        expect(mergeParagraphs(many("a"), many("b"), many("c"))).toBeNull();
    });
});

it("随便怎么改，并成的正文里两边新写的字都在；只有一边改过时就是那一边", () => {
    const paragraph = fc.constantFrom("甲", "乙", "丙", "丁");
    /** 每边对每一段的处置；新写的字带着这一边独有的记号。 */
    const edits = fc.array(fc.constantFrom("keep", "keep", "change", "remove", "insert"), {minLength: 8, maxLength: 8});
    const apply = (paragraphs: readonly string[], plan: readonly string[], mark: string): {text: string; written: string[]} => {
        const written: string[] = [];
        const out = paragraphs.flatMap((text, index) => {
            const fresh = `${mark}${String(index)}`;
            switch (plan[index]) {
                case "change": written.push(fresh); return [`${text}${fresh}`];
                case "remove": return [];
                case "insert": written.push(fresh); return [fresh, text];
                default: return [text];
            }
        });
        return {text: `${out.join("\n\n")}\n`, written};
    };
    let merges = 0;
    fc.assert(fc.property(fc.array(paragraph, {minLength: 1, maxLength: 8}), edits, edits, (paragraphs, left, right) => {
        const from = `${paragraphs.join("\n\n")}\n`;
        const mine = apply(paragraphs, left, "L");
        const theirs = apply(paragraphs, right, "R");
        expect(mergeParagraphs(from, mine.text, from)).toBe(mine.text);
        expect(mergeParagraphs(from, from, theirs.text)).toBe(theirs.text);
        const merged = mergeParagraphs(from, mine.text, theirs.text);
        if (merged === null) return;
        merges += 1;
        for (const word of [...mine.written, ...theirs.written]) expect(merged).toContain(word);
    }), {numRuns: 2000, seed: 251});
    // 全都不并也能让上面的断言通过。
    expect(merges).toBeGreaterThan(200);
});
