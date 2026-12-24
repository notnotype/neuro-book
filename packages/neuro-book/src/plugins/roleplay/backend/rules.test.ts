/** 正则的入模前与落盘前两个阶段（docs/specs/roleplay/trial.md 输出 23、24）：八个预设里在服务端的六个、自写规则与防卡死。 */

import {describe, expect, test} from "bun:test";

import {NO_RULES} from "../shared/rules";
import type {CustomRule, Rules} from "../shared/rules";
import {cleanInput, cleanReply, cleanStream, ruleProblem, runRule} from "./rules";

const NAMES = {user: "陈默", char: "沈砚"};
const reply = (raw: string, rules: Rules = NO_RULES) => cleanReply(raw, NAMES, rules);
/** 每颗骰子依次取一个点数。 */
const dice = (...faces: number[]) => (): number => faces.shift() ?? 1;
const input = (raw: string, rules: Rules = NO_RULES, roll: (sides: number) => number = dice()) => cleanInput(raw, NAMES, rules, roll);
const rule = (pattern: string, replace: string, extra: Partial<CustomRule> = {}): CustomRule => ({id: "r", name: "规则", pattern, replace, ignoreCase: false, stage: "reply", on: true, ...extra});

describe("落盘前", () => {
    test("思考拿出正文：成对的、嵌套的、没写完的、只有收尾的；关掉就原样留着", () => {
        expect(reply("<think>先想想</think>灯灭了。")).toEqual({text: "灯灭了。", thought: "先想想"});
        expect(reply("开头<Reasoning>一<think>二</think>三</Reasoning>结尾")).toEqual({text: "开头结尾", thought: "一<think>二</think>三"});
        expect(reply("灯灭了。<think>还没想完")).toEqual({text: "灯灭了。", thought: "还没想完"});
        expect(reply("没有开头的思考</think>灯灭了。")).toEqual({text: "灯灭了。", thought: "没有开头的思考"});
        expect(reply("<think>想</think>灯灭了。", {...NO_RULES, off: ["think"]})).toEqual({text: "<think>想</think>灯灭了。", thought: ""});
    });

    test("状态块与变量注释去掉，普通的书名号与小于号不动", () => {
        expect(reply("他坐下。\n<status>生命 3</status>\n<!-- var:hp=3 -->\n<StatusPlaceHolderImpl/>\n“走吧。”").text).toBe("他坐下。\n\n“走吧。”");
        expect(reply("他坐下。<UpdateVariable>没有写完").text).toBe("他坐下。");
        expect(reply("气温 <3 度，《灯塔》。").text).toBe("气温 <3 度，《灯塔》。");
    });

    test("末尾的招呼与它带的选项去掉，空行收成一行；故事里的话与清单不动", () => {
        expect(reply("灯灭了。\n\n\n\n他没回头。\n\n接下来你打算怎么做？\n1. 追上去\n2. 留下").text).toBe("灯灭了。\n\n他没回头。");
        expect(reply("灯灭了。\n（等待玩家行动）").text).toBe("灯灭了。");
        for (const story of ["灯灭了。\n“接下来你打算怎么做？”", "他念着清单：\n1. 灯油\n2. 火柴"]) expect(reply(story).text).toBe(story);
        // 整段都是招呼时留着：不能变成一段空的。
        expect(reply("接下来你打算怎么做？").text).toBe("接下来你打算怎么做？");
    });

    test("占位与别名换成对的称呼", () => {
        expect(reply("{{User}}看着{{char}}。旅者没说话。", {...NO_RULES, aliases: [{from: "旅者", to: "陈默"}]}).text).toBe("陈默看着沈砚。陈默没说话。");
    });

    test("正在写的文字里，没写完的思考与半个标记先不露", () => {
        expect(cleanStream("<think>想到一半", NO_RULES)).toBe("");
        expect(cleanStream("<think>想</think>灯灭了。<sta", NO_RULES)).toBe("灯灭了。");
    });
});

describe("入模前", () => {
    test("场外话拿出来，关掉就留在原话里", () => {
        expect(input("我推门。((别让他死)) [OOC: 慢一点]（（雨停了））")).toEqual({text: "我推门。", asides: ["别让他死", "慢一点", "雨停了"], rolls: []});
        expect(input("我推门。((慢一点))", {...NO_RULES, off: ["ooc"]}).text).toBe("我推门。((慢一点))");
    });

    test("掷骰用给的点数、加上修正；超出范围的不掷", () => {
        const got = input("我撬锁 /r 2d6+3，再听动静 /r d20 - 1", NO_RULES, dice(4, 5, 17));
        expect(got.rolls.map((item) => [item.result.text, item.result.dice, item.result.total, item.visibility])).toEqual([["2d6+3", [4, 5], 12, "public"], ["1d20-1", [17], 16, "public"]]);
        expect(got.text).toBe("我撬锁 ，再听动静");
        for (const bad of ["/r 0d6", "/r 101d6", "/r 1d1", "/r 1d1001", "/r 1d6abc", "C:/r 1d6"]) expect(input(bad)).toEqual({text: bad, asides: [], rolls: []});
    });

    test("各种写法都认；暗骰、私下掷与不让玩家知道的各记各的", () => {
        const got = input("/r 2d20kh1+2>=15 闪开 /rb 1d100<=40 /rw 4dF /rd 1d6!", NO_RULES, dice(9, 16, 77, 3, 3, 3, 1, 2));
        expect(got.rolls.map((item) => [item.result.text, item.result.total, item.result.outcome, item.visibility])).toEqual([["2d20kh1+2>=15", 18, "success", "public"], ["1d100<=40", 77, "failure", "blind"], ["4dF", 2, null, "whisper"], ["1d6!", 2, null, "dm_only"]]);
        expect(got.text.replace(/\s+/gu, " ")).toBe("闪开");
        expect(input("/rx 1d6").rolls).toEqual([]);
    });

    test("一条把整句去掉的规则：照原话发", () => {
        expect(input("我推门。", {...NO_RULES, custom: [rule(".*", "", {stage: "input"})]}).text).toBe("我推门。");
    });
});

describe("自写的规则", () => {
    test("分组、整个命中与美元号；只跑开着的、对得上时机的", () => {
        expect(runRule("甲1乙2", {pattern: "([甲乙])(\\d)", replace: "$2$1$$[$&]$9", ignoreCase: false})).toEqual({text: "1甲$[甲1]2乙$[乙2]", hits: 2, problem: null});
        const custom = [rule("灯", "烛"), rule("塔", "楼", {on: false}), rule("港", "湾", {stage: "display"})];
        expect(reply("灯塔港", {...NO_RULES, custom}).text).toBe("烛塔港");
    });

    test("空匹配不死循环；整段去光时留下规则之前的", () => {
        expect(runRule("ab", {pattern: "x*", replace: "-", ignoreCase: false}).problem).toBeNull();
        expect(reply("灯灭了。", {...NO_RULES, custom: [rule("(?s).*", "")]}).text).toBe("灯灭了。");
    });

    test("写错的、不支持的写法与展开过大的都说明原因，文字原样", () => {
        expect(ruleProblem({pattern: "(灯", ignoreCase: false})).toBe("syntax");
        expect(ruleProblem({pattern: "(?=灯)塔", ignoreCase: false})).toBe("syntax");
        expect(ruleProblem({pattern: "((a{100}){100}){10}", ignoreCase: false})).not.toBeNull();
        expect(runRule("a".repeat(40_000), {pattern: "a", replace: "b".repeat(300), ignoreCase: false})).toMatchObject({text: "a".repeat(40_000), problem: "too-long"});
    });

    test("会让回溯引擎爆炸的规则与成堆的标记，都在两秒内跑完", () => {
        const hostile = `${"a".repeat(40_000)}!`;
        const began = performance.now();
        for (const pattern of ["(a+)+$", "(a|a)*$", "(a|aa)+$", "(.*a){12}$"]) runRule(hostile, {pattern, replace: "", ignoreCase: true});
        for (const text of ["<think>".repeat(6000), "</status>".repeat(4000), "<!-- var".repeat(5000), "((".repeat(20_000), "/r ".repeat(13_000), "\n \n".repeat(13_000), "[OOC:".repeat(8000)]) {
            reply(text);
            input(text);
        }
        expect(performance.now() - began).toBeLessThan(2000);
    });
});
