import {describe, expect, it} from "bun:test";

import {CARD_LIMITS, cleanText, fillUser, openingTitle, plainName, readCard} from "../src";
import type {CardResult} from "../src";
import {buildCardPng, SAMPLE_CARD} from "../src/testing/build-card";

const json = (value: unknown): Uint8Array => new TextEncoder().encode(JSON.stringify(value));
const read = (value: unknown): Extract<CardResult, {ok: true}> => {
    const result = readCard(json(value), "文件名.json");
    if (!result.ok) throw new Error(`${result.code} ${result.detail}`);
    return result;
};
const v2 = (data: object): object => ({spec: "chara_card_v2", spec_version: "2.0", data: {name: "样例", first_mes: "开场。", ...data}});

describe("读卡（roleplay.card-import）", () => {
    it("PNG 与 JSON 归一结果相同；两种块都在时用 ccv3；读两次逐字相同（输出 2、3）", () => {
        const png = readCard(buildCardPng({chara: v2({name: "旧的"}), ccv3: SAMPLE_CARD}));
        const plain = readCard(json(SAMPLE_CARD));
        expect(png.ok && plain.ok).toBe(true);
        if (!png.ok || !plain.ok) return;
        expect({...png.card, format: "json"}).toEqual(plain.card);
        expect(png.report).toEqual(plain.report);
        expect(JSON.stringify(readCard(json(SAMPLE_CARD)))).toBe(JSON.stringify(plain));
    });

    it("样例卡：脚本、变量与占位开场去掉，留下的文字、条目与报告对得上（输出 4、5、12）", () => {
        const {card, report} = read(SAMPLE_CARD);
        expect(card.openings).toHaveLength(2);
        expect(card.openings[0]!.text).toStartWith("雨点顺着旧邮局的铅框窗");
        expect(card.description).toBe("雾港来信是灰雾港的邮差公会留下的一册旧档案，讲一座靠钟声报时的港城。\n{{user}}在一个雨夜来到这里。");
        expect(card.entries.map((entry) => [entry.name, entry.constant, entry.enabled])).toEqual([
            ["旧邮局", false, true], ["钟声报时", true, true], ["沈栖", false, true], ["灯塔", false, true], ["回收令", false, false],
        ]);
        expect(JSON.stringify(card)).not.toMatch(/<script|setvar|getvar|StatusPlaceHolder/iu);
        expect(report).toMatchObject({verdict: "heavy", emptyOpenings: 1, emptyEntries: 1, disabledEntries: 1, regexEntries: ["状态栏"]});
        expect(report.removed.map((item) => item.group).sort()).toEqual(["markup", "scripts", "variables"]);
        expect(report.sample).toMatchObject({removed: '<script>setvar("affection", 12); renderStatusBar();</script>'});
    });

    it("整体判断：只有正则或 HTML 是轻前端，都没有是文字卡（输出 4）", () => {
        expect(read(v2({})).report.verdict).toBe("text");
        expect(read(v2({description: "<b>粗</b>"})).report.verdict).toBe("light");
        expect(read(v2({extensions: {regex_scripts: [{scriptName: "x", findRegex: "/a/g", promptOnly: true}]}})).report.verdict).toBe("light");
        expect(read(v2({extensions: {regex_scripts: [{scriptName: "x", findRegex: "/a/g"}]}})).report.verdict).toBe("text");
        expect(read(v2({extensions: {tavern_helper: {scripts: [{name: "x"}]}}})).report.verdict).toBe("heavy");
    });

    it("附带的正则换成这里的写法带进来，不算去掉的；带不进来的写出名字", () => {
        const {card, report} = read(v2({extensions: {regex_scripts: [
            {scriptName: "隐藏调试标记", findRegex: "/\\[DEBUG:[^]*?\\]/gi", replaceString: "", placement: [2], markdownOnly: true},
            {scriptName: "两头都改", findRegex: "/^(喂)$/s", replaceString: "【{{match}}】$1 要价 $$", placement: [1, 2], disabled: true},
            {scriptName: "加粗", findRegex: "重点", replaceString: "<b style=\"color:red\">$0</b>，{{user}}"},
            {scriptName: "多行", findRegex: "/^\\s+$/gm", replaceString: "", placement: [2]},
            {scriptName: "只改提示词", findRegex: "/x/g", placement: [2], promptOnly: true},
            {scriptName: "状态栏网页", findRegex: "/<bar>/g", placement: [2], replaceString: "```html\n<html><body>1</body></html>\n```"},
            {scriptName: "裁掉一截", findRegex: "/y/g", placement: [2], trimStrings: ["y"]},
            {scriptName: "空的"},
        ]}}));
        expect(card.regexScripts).toEqual([
            {name: "隐藏调试标记", pattern: "\\[DEBUG:[\\s\\S]*?\\]", ignoreCase: true, replace: "", stage: "display", on: true},
            {name: "两头都改", pattern: "(?s-m)^(喂)$", ignoreCase: false, replace: "【$&】$1 要价 $$$$", stage: "input", on: false},
            {name: "两头都改", pattern: "(?s-m)^(喂)$", ignoreCase: false, replace: "【$&】$1 要价 $$$$", stage: "reply", on: false},
            {name: "加粗", pattern: "重点", ignoreCase: false, replace: "$&，{{user}}", stage: "reply", on: true},
            {name: "多行", pattern: "^\\s+$", ignoreCase: false, replace: "", stage: "reply", on: true},
        ]);
        expect(report.regexSkipped).toEqual(["只改提示词", "状态栏网页", "裁掉一截", "空的"]);
        expect(report.removed).toEqual([]);
        expect("regexScripts" in read(v2({})).card).toBe(false);
    });

    it("独立世界书也能读，名字取文件名", () => {
        const {card} = read({entries: {"0": {key: ["雾"], keysecondary: ["港"], selectiveLogic: 3, content: "雾从北边来。", comment: "雾", order: 5, disable: false}}});
        expect(card).toMatchObject({spec: "world-book", name: "文件名", openings: []});
        expect(card.entries[0]).toMatchObject({name: "雾", keys: ["雾"], secondary: ["港"], logic: "all", priority: 5});
    });

    it("条目没有标题时取第一个触发词，再没有写序号；同名的加序号（输出 8）", () => {
        const {card} = read(v2({character_book: {entries: [{keys: ["甲"], content: "a"}, {keys: [], content: "b"}, {keys: ["甲"], content: "c"}]}}));
        expect(card.entries.map((entry) => entry.name)).toEqual(["甲", "未命名条目 2", "甲 2"]);
    });

    it("各种坏文件得到表里的码（验收 2）", () => {
        const code = (bytes: Uint8Array) => {
            const result = readCard(bytes);
            return result.ok ? "ok" : `${result.code}:${result.detail}`;
        };
        const png = buildCardPng({chara: SAMPLE_CARD});
        expect(code(png.subarray(0, png.length - 20))).toBe("corrupt:png");
        const lying = png.slice();
        new DataView(lying.buffer).setUint32(8, 0x7fffffff);
        expect(code(lying)).toBe("corrupt:png");
        const flipped = png.slice();
        flipped[60] = flipped[60]! ^ 1;
        expect(code(flipped)).toBe("corrupt:png");
        expect(code(buildCardPng({}))).toBe("not-a-card:png-without-card");
        expect(code(json({name: "旧", first_mes: "x", personality: ""}))).toBe("unsupported-spec:v1");
        expect(code(json({spec: "chara_card_v9", data: {}}))).toBe("unsupported-spec:chara_card_v9");
        expect(code(json({prompts: [], prompt_order: []}))).toBe("not-a-card:preset");
        expect(code(json({hello: 1}))).toBe("not-a-card:shape");
        expect(code(new TextEncoder().encode("普通文字"))).toBe("not-a-card:json");
        expect(code(new TextEncoder().encode('{"spec":'))).toBe("corrupt:json");
        expect(code(Uint8Array.of(0x50, 0x4b, 3, 4))).toBe("unsupported-spec:charx");
        expect(code(new TextEncoder().encode(`{"a":${"[".repeat(100)}${"]".repeat(100)}}`))).toBe("limit-exceeded:depth");
        expect(code(json(v2({description: "长".repeat(CARD_LIMITS.textChars + 1)})))).toBe("limit-exceeded:text:description");
        expect(code(json(v2({character_book: {entries: Array.from({length: CARD_LIMITS.entries + 1}, () => ({content: "a"}))}})))).toBe("limit-exceeded:entries");
    });
});

describe("清洗", () => {
    const clean = (source: string) => cleanText(source, "沈栖");

    it("宏：换名字、留玩家、去注释与变量、随机写成说明、不认识的原样留下并报告（输出 10）", () => {
        const result = clean("{{char}}与{{user}}{{// 注释}}{{setvar::a::1}}，{{random::红::蓝}}，{{roll 1d6}}，{{time}}");
        expect(result.text).toBe("沈栖与{{user}}，（任选其一：红、蓝），（掷骰：1d6），{{time}}");
        expect(result.unknownMacros).toEqual(["{{time}}"]);
    });

    it("整页 HTML 写的开场：文档声明与标签一起去掉，只留正文；只是提到它的句子不动", () => {
        const page = '<!DOCTYPE html>\n<html><head><style>p{}</style></head><body><p>灯亮了。</p></body></html>';
        expect(clean(page).text.trim()).toBe("灯亮了。");
        expect(clean('<!doctype HTML PUBLIC "-//W3C//DTD XHTML 1.0//EN"\n "http://www.w3.org/TR/xhtml1.dtd"><p>灯亮了。</p>').text.trim()).toBe("灯亮了。");
        expect(clean("先写 <!doctype 再写别的").text).toBe("先写 <!doctype 再写别的");
        expect(read(v2({first_mes: page})).card.openings).toEqual([{title: "灯亮了。", text: "灯亮了。"}]);
    });

    it("开场标题至多 24 字，`{{user}}` 算一个字，不从它中间断开", () => {
        for (let lead = 15; lead <= 26; lead += 1) {
            const title = openingTitle(`\n${"长".repeat(lead)}{{user}}推开了那扇很久没有人碰过的门。`);
            expect(title.replaceAll("{{user}}", "").includes("{")).toBe(false);
            expect([...fillUser(title, "林")].length).toBe(24);
        }
        expect(openingTitle("{{user}}来了。\n第二行")).toBe("{{user}}来了。");
    });

    it("拼接出来的标签与宏也去掉；没有结束标签的脚本去到末尾", () => {
        expect(clean("前<scr<script>a</script>ipt>b</script>后").text).toBe("前后");
        expect(clean("前{{set{{// x}}var::a::1}}后").text).toBe("前后");
        expect(clean("前<script>alert(1)").text).toBe("前");
    });

    it("不是网页的尖括号与文字原样留着", () => {
        expect(clean("<世界观>甲 < 乙</世界观> <scripture>经文</scripture>").text).toBe("<世界观>甲 < 乙</世界观> <scripture>经文</scripture>");
    });

    it("恶意的长输入在上限内做完，不随长度平方增长", () => {
        const started = performance.now();
        for (const piece of ["<a x=\"", "<a x='\"' ", "```html\n", "<script", "<!--", "{{", "<%", "<a ", "![", "@@a", "```\n"]) clean(piece.repeat(Math.floor(CARD_LIMITS.textChars / piece.length)));
        expect(performance.now() - started).toBeLessThan(5000);
    });

    it("名字：单行、去掉改变书写方向的字符、截到 80 字（untrusted-text 输出 13）", () => {
        expect(plainName("甲\n乙\u202e丙\u0007")).toBe("甲 乙丙");
        expect([...plainName("长".repeat(200))]).toHaveLength(80);
    });
});
