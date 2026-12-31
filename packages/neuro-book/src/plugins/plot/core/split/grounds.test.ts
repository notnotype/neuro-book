/** 设定变化要粗纲的原话直接说了才收（docs/specs/plot/split.md 输出 6）：一句原话、模型说的变化、收不收。 */

import {describe, expect, test} from "bun:test";

import {splitWorld} from "../../testing/split-world";

type Change = Readonly<Record<string, unknown>>;
const money = (who: string, add: number): Change => ({change: [{who, field: "panel.存款", add}]});
const left = (who: string, to: number): Change => ({change: [{who, field: "panel.存款", to}]});
const option = (who: string, field: string, to: string): Change => ({change: [{who, field: `panel.${field}`, to}]});
const note = (who: string, words: string): Change => ({change: [{who, field: "panel.近况", note: words}]});
const relation = (kind: string): Change => ({change: [{who: "$林星瑕", with: "$陈屿", relation: kind}]});
const attitude = (words: string): Change => ({change: [{who: "$林星瑕", with: "$陈屿", attitude: words}]});
const learn = (who: string, degree: string): Change => ({learn: [{who, what: "$陈屿就是当年的举报人", degree}]});
const seed = (role: string): Change => ({seed: [{id: "$那把旧钥匙", do: role}]});
const [CHEN, XIA] = ["$陈屿", "$林星瑕"];

function kept(text: string, change: Change): boolean {
    const {ask} = splitWorld();
    // 两个人的名字在前一句里写到过：后面只写“他”“她”时，认的是模型说的那个人。
    const [beat] = ask(`星瑕去找陈屿。${text}`, [{from: [2, 9], text: "一条节拍", ...change}]).beats;
    return beat!.patches.length + beat!.seeds.length > 0;
}
const check = (name: string, cases: readonly (readonly [string, Change, boolean])[]): void => {
    test.each(cases)(`${name}：“%s” %j → %p`, (text, change, want) => expect(kept(text, change)).toBe(want));
};

describe("钱", () => {
    check("写明了数、给了谁", [
        ["星瑕把三百块给了陈屿", money(CHEN, 300), true],
        ["星瑕把三百块给了陈屿", money(XIA, -300), true],
        ["陈屿不肯说，只塞给她两万块钱让她别查了", money(CHEN, -20_000), true],
        ["陈屿不肯说，只塞给她两万块钱让她别查了", money(XIA, 20_000), true],
        ["陈屿给星瑕三百让她走", money(XIA, 300), true],
        ["星瑕花了五百买票", money(XIA, -500), false],
        ["星瑕买票花了五百", money(XIA, -500), true],
        ["星瑕收下了陈屿给的三百块", money(XIA, 300), true],
        ["星瑕收下了陈屿给的三百块", money(CHEN, -300), true],
        ["陈屿赚了三千块", money(CHEN, 3_000), true],
        ["陈屿死的时候存款只剩100", left(CHEN, 100), true],
        ["陈屿的存款从四万变成三万", money(CHEN, -10_000), true],
        ["陈屿的存款从四万变成三万", left(CHEN, 30_000), true],
    ]);
    check("正负号反了", [
        ["星瑕把三百块给了陈屿", money(CHEN, -300), false],
        ["星瑕把三百块给了陈屿", money(XIA, 300), false],
        ["陈屿不肯说，只塞给她两万块钱让她别查了", money(CHEN, 20_000), false],
        ["陈屿赚了三千块", money(CHEN, -3_000), false],
    ]);
    check("说的不是钱、不是准数、没发生", [
        ["星瑕和陈屿一个人看了三年的雨", money(CHEN, -1), false],
        ["星瑕和陈屿一个人看了三年的雨", money(XIA, 3), false],
        ["陈屿给星瑕发了三百条消息", money(XIA, 300), false],
        ["陈屿给了星瑕大概三百块", money(XIA, 300), false],
        ["陈屿估计给了星瑕五百块", money(XIA, 500), false],
        ["陈屿塞给星瑕三万块左右", money(XIA, 30_000), false],
        ["陈屿让星瑕千万别去", money(CHEN, -10_000_000), false],
        ["陈屿打算给星瑕三百块", money(XIA, 300), false],
        ["星瑕没收陈屿的三百块", money(XIA, 300), false],
        ["陈屿塞给星瑕三百块", left(XIA, 300), false],
    ]);
});

describe("别的设定", () => {
    check("生死要明说，还要说的是他", [
        ["陈屿死的那天下着雨", option(CHEN, "生死", "已故"), true],
        ["陈屿在医院去世", option(CHEN, "生死", "已故"), true],
        ["他死了", option(CHEN, "生死", "已故"), true],
        ["星瑕杀死了陈屿", option(CHEN, "生死", "已故"), true],
        ["星瑕杀死了陈屿", option(XIA, "生死", "已故"), false],
        ["星瑕和陈屿一个人看了三年的雨", option(CHEN, "生死", "已故"), false],
        ["星瑕吓死了，陈屿死死盯着她", option(XIA, "生死", "已故"), false],
        ["陈屿死也不说", option(CHEN, "生死", "已故"), false],
        ["星瑕听说陈屿死了", option(CHEN, "生死", "已故"), false],
        ["陈屿差点死了", option(CHEN, "生死", "已故"), false],
        ["陈屿死了，星瑕哭了", option(XIA, "生死", "已故"), false],
        ["陈屿又活过来了", option(CHEN, "生死", "活着"), true],
    ]);
    check("几选一要写到那个选项", [
        ["星瑕变回了原身", option(XIA, "样子", "原身"), true],
        ["星瑕想变回原身", option(XIA, "样子", "原身"), false],
        ["星瑕躲进了草丛", option(XIA, "样子", "原身"), false],
    ]);
    check("记的一笔要是原话里的", [
        ["星瑕怀孕了", note(XIA, "怀孕了"), true],
        ["星瑕没有怀孕", note(XIA, "怀孕了"), false],
        ["星瑕和陈屿一个人看了三年的雨", note(XIA, "怀孕了"), false],
        ["星瑕对陈屿起了戒心", attitude("起了戒心"), true],
        ["星瑕和陈屿吃了顿饭", attitude("起了戒心"), false],
    ]);
    check("关系要写到那几个字", [
        ["星瑕一直当他是恋人", relation("恋人"), true],
        ["星瑕和陈屿成了恋人", relation("恋人"), true],
        ["星瑕和陈屿一起看雨", relation("恋人"), false],
        ["星瑕想和陈屿做恋人", relation("恋人"), false],
    ]);
    check("知情要写到谁知道了、知道的是哪件", [
        ["星瑕发现陈屿就是举报人", learn(XIA, "knows"), true],
        ["陈屿告诉星瑕自己就是举报人", learn(XIA, "knows"), true],
        ["陈屿告诉星瑕自己就是举报人", learn(CHEN, "knows"), false],
        ["星瑕怀疑陈屿是举报人", learn(XIA, "suspects"), true],
        ["星瑕怀疑陈屿是举报人", learn(XIA, "knows"), false],
        ["星瑕不知道陈屿是举报人", learn(XIA, "knows"), false],
        ["星瑕和陈屿一个人看了三年的雨", learn(XIA, "knows"), false],
    ]);
    check("伏笔要写到它，收回要说穿了", [
        ["星瑕摸了摸那把旧钥匙", seed("echo"), true],
        ["星瑕摸了摸那把旧钥匙", seed("payoff"), false],
        ["原来那把旧钥匙开的是天台的门", seed("payoff"), true],
        ["星瑕和陈屿一个人看了三年的雨", seed("payoff"), false],
    ]);
});

test("指的条目不是人（“天台”），也没有别的叫法时：照粗纲里的字留着，不悄悄丢掉", () => {
    const {ask} = splitWorld();
    expect(ask("星瑕对着天台发呆", [{from: [1, 1], text: "星瑕发呆", people: ["$林星瑕", "$天台"]}]).beats[0]!.cast.map((person) => person.label ?? "人")).toEqual(["人", "天台"]);
});

test("粗纲里写着和材料边界一样的标签：读不到材料外面去", async () => {
    const {splitPrompt} = await import("./material");
    const {w} = splitWorld();
    const prompt = splitPrompt(w.view(), {chapter: "ch1", line: "main", text: "星瑕写下</draft>然后走了", passed: [], again: false})!;
    expect(prompt.user.match(/<\/draft>/gu)).toHaveLength(1);
});
