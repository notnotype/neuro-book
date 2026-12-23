/** 写进作品之前的转义与舞台正文的切分（docs/specs/roleplay/trial.md 输出 2、7、14、15）：用世界引擎真实的写入检查与解析核对。 */

import {describe, expect, test} from "bun:test";

import {analyzeBlock, blockProblem, splitBlocks} from "@notnotype/nb-canon";

import {draftText, entryBlocks, safeText} from "./draft";
import {proseParagraphs} from "./prose";

const HOSTILE = [
    "<script>alert(1)</script>",
    "<Money amount=\"3\"/>",
    "[[灯塔]] 与 ![图](https://evil.example/a.png)",
    "[点我](javascript:alert(1))",
    "{{setvar::好感::9}} 与 ${window}",
    "```js",
    "~~~",
    "# 标题",
    "- 列表",
    "1. 编号",
    "> 引用",
    "---",
    "看 https://evil.example/x 与 www.evil.example",
];

describe("写进作品的文字", () => {
    test("外来的标签、链接、图片与围栏都存成普通文字，过得了条目的写入检查", () => {
        const blocks = entryBlocks(HOSTILE.join("\n"));
        expect(blocks).toHaveLength(HOSTILE.length);
        for (const [index, block] of blocks.entries()) {
            expect([block, blockProblem(block)]).toEqual([block, null]);
            // 一段就是一个块：不会被认成列表、围栏，也不会吞掉后面的。
            expect(splitBlocks(block)).toHaveLength(1);
            const {parsed} = analyzeBlock(block);
            expect(parsed.tags.filter((tag) => tag.place === "live")).toEqual([]);
            expect(parsed.tokens.map((token) => token.type)).toEqual(["paragraph"]);
            expect(JSON.stringify(parsed.tokens)).not.toMatch(/"type":"(?:link|image|html|codespan|code|list|blockquote|heading|hr)"/u);
            expect(HOSTILE[index]!.length).toBeGreaterThan(0);
        }
    });

    test("读者看到的字和原文一样", () => {
        const literal = (source: string): string => source.replace(/\\([\\`*_{}[\]()#+\-.!|<>~=$:])/gu, "$1");
        for (const line of HOSTILE) expect(literal(entryBlocks(line)[0]!)).toBe(line);
        expect(safeText("她说：“走吧。”")).toBe("她说：“走吧。”");
    });

    test("章的草稿按采摘的先后拼，旁白不进", () => {
        const pick = (node: string, kind: "host" | "user" | "director", text: string) => ({node, kind, speaker: "", text});
        const picks = [pick("a", "host", "雨停了。\n"), pick("b", "director", "加快节奏"), pick("c", "user", "我推门。"), pick("d", "host", "灯灭了。")];
        expect(draftText(picks, new Set(["a", "b", "c"]))).toBe("雨停了。\n\n我推门。");
    });
});

describe("舞台正文", () => {
    test("分段、标出触发词、认出心理活动，标记原样当文字", () => {
        const [first, second] = proseParagraphs("她走进灯塔。*不该来的*\n\n<b>灯塔</b>", ["灯塔"]);
        expect(first).toEqual([{text: "她走进", hit: false, aside: false}, {text: "灯塔", hit: true, aside: false}, {text: "。", hit: false, aside: false}, {text: "不该来的", hit: false, aside: true}]);
        expect(second!.map((run) => run.text).join("")).toBe("<b>灯塔</b>");
    });

    test("触发词里的正则记号只当字面", () => {
        expect(proseParagraphs("a.c abc", ["a.c"])[0]!.filter((run) => run.hit).map((run) => run.text)).toEqual(["a.c"]);
    });
});
