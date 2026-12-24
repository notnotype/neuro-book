/** 舞台正文的切分（docs/specs/roleplay/trial.md 输出 7、25）。 */

import {describe, expect, test} from "bun:test";

import {proseParagraphs} from "./prose";

const shape = (text: string, words: readonly string[] = [], off: Parameters<typeof proseParagraphs>[2] = []) =>
    proseParagraphs(text, words, off).map((paragraph) => [...(paragraph.notice ? ["notice"] : []), ...paragraph.runs.map((run) => `${run.kind}${run.hit ? "!" : ""}:${run.text}`)]);

describe("正文的切分", () => {
    test("对白、动作、场外话与剧透各自成一截，触发词在里面照样标出", () => {
        expect(shape("他说：“灯塔不亮了。”*他低头*\n((慢一点))，||凶手是灯塔的人||", ["灯塔"])).toEqual([
            ["plain:他说：", "say:“", "say!:灯塔", "say:不亮了。”", "aside:他低头"],
            ["ooc:((慢一点))", "plain:，", "secret:凶手是灯塔的人"],
        ]);
        expect(shape("看<secret>底牌</secret>。")).toEqual([["plain:看", "secret:底牌", "plain:。"]]);
    });

    test("外来的标记原样当文字，触发词里的正则记号只当字面", () => {
        expect(shape("<b>灯塔</b>", ["灯塔"])).toEqual([["plain:<b>", "plain!:灯塔", "plain:</b>"]]);
        expect(shape("a.c abc", ["a.c"])).toEqual([["plain!:a.c", "plain: abc"]]);
    });

    test("整行的系统播报单独成段，句子里的方头括号不算", () => {
        expect(shape("【任务更新：找到灯油】\n系统提示：潮水退了\n他念出【灯塔】二字。").map((runs) => runs[0])).toEqual(["notice", "notice", "plain:他念出【灯塔】二字。"]);
    });

    test("关掉一个预设，那一种原样显示，别的不受影响", () => {
        expect(shape("*他低头*||底牌||", [], ["layout"])).toEqual([["plain:*他低头*", "secret:底牌"]]);
        expect(shape("*他低头*||底牌||", [], ["spoiler"])).toEqual([["aside:他低头", "plain:||底牌||"]]);
    });

    test("成堆的半个标记在半秒内切完，字一个不少", () => {
        const began = performance.now();
        for (const text of ["*".repeat(30_000), "||".repeat(15_001), "“".repeat(30_000), "((".repeat(15_000), "<secret>".repeat(4000)]) {
            expect(proseParagraphs(text, []).length).toBe(1);
        }
        expect(performance.now() - began).toBeLessThan(500);
        expect(proseParagraphs("“没有收尾", [])[0]!.runs.map((run) => run.text).join("")).toBe("“没有收尾");
    });
});
