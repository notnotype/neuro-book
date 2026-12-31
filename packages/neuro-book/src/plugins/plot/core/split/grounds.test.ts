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

/** 收下了几处。 */
function kept(text: string, change: Change): number {
    const {ask} = splitWorld();
    // 两个人的名字在前一句里写到过：后面只写“他”“她”时，认的是模型说的那个人。
    const [beat] = ask(`星瑕去找陈屿。${text}`, [{from: [2, 9], text: "一条节拍", ...change}]).beats;
    return beat!.patches.length + beat!.seeds.length;
}
const check = (name: string, cases: readonly (readonly [string, Change, boolean])[]): void => {
    test.each(cases)(`${name}：“%s” %j → %p`, (text, change, want) => expect(kept(text, change) > 0).toBe(want));
};

describe("钱", () => {
    check("没有另一头的一笔：写明了数，也写到了人", [
        ["星瑕花了五百买票", money(XIA, -500), true],
        ["星瑕买票花了五百", money(XIA, -500), true],
        ["陈屿赚了三千块", money(CHEN, 3_000), true],
        ["陈屿给了掌柜三百块", money(CHEN, -300), true],
        ["陈屿死的时候存款只剩100", left(CHEN, 100), true],
        ["陈屿的存款从四万变成三万", money(CHEN, -10_000), true],
        ["陈屿的存款从四万变成三万", left(CHEN, 30_000), true],
    ]);
    const transfer = (...sums: readonly (readonly [string, number])[]): Change => ({change: sums.map(([who, add]) => ({who, field: "panel.存款", add}))});
    test.each([
        "星瑕把三百块给了陈屿", "星瑕给陈屿三百让他走", "陈屿收下了星瑕给的三百块", "星瑕转了陈屿三百块", "星瑕去车站时陈屿收了她三百块", "陈屿不肯说，星瑕只塞给他三百块钱让他别查了", "陈屿骗走星瑕三百块",
    ])("一笔转账，不管话怎么说：“%s”两头都写，只写一头时两头都不写", (text) => {
        expect(kept(text, transfer([XIA, -300], [CHEN, 300]))).toBe(2);
        for (const half of [transfer([XIA, -300]), transfer([CHEN, 300]), transfer([XIA, 300], [CHEN, 300]), transfer([XIA, -300], [CHEN, 500])]) expect([half, kept(text, half)]).toEqual([half, 0]);
    });
    test("这条的原话从半句起，省掉的主语在同一句的前面：照样认得出是谁", () => {
        const {ask} = splitWorld();
        const [beat] = ask("放学以后星瑕一个人去了车站，最后把三百块钱塞给了陈屿", [{from: [2, 2], text: "塞钱", ...transfer([XIA, -300], [CHEN, 300])}]).beats;
        expect(beat!.patches).toHaveLength(2);
    });
    test("掏出来与递过去写在两个小句里、拆成了两条：每条只有一头，都不写", () => {
        const {ask} = splitWorld();
        const beats = ask("星瑕掏出三百块，塞给陈屿", [{from: [1, 1], text: "掏钱", ...money(XIA, -300)}, {from: [2, 2], text: "塞钱", ...money(CHEN, 300)}]).beats;
        expect(beats.map((beat) => beat.patches)).toEqual([[], []]);
    });
    const both = transfer([CHEN, -300], [XIA, 300]);
    check("说的不是钱、不是准数、钱没有动、没发生", [
        ["星瑕和陈屿一个人看了三年的雨", money(CHEN, -1), false],
        ["星瑕和陈屿一个人看了三年的雨", money(XIA, 3), false],
        ["星瑕花了三百天才找到他", money(XIA, -300), false],
        ["陈屿给星瑕发了三百条消息", both, false],
        ["陈屿给了星瑕大概三百块", both, false],
        ["陈屿估计给了星瑕三百块", both, false],
        ["陈屿塞给星瑕三百块左右", both, false],
        ["陈屿让星瑕千万别去", money(CHEN, -10_000_000), false],
        ["陈屿欠星瑕三百块", both, false],
        ["陈屿打算给星瑕三百块", both, false],
        ["陈屿塞给星瑕三百块，星瑕没收", both, false],
        ["陈屿给的三百块星瑕没收", both, false],
        ["陈屿塞给星瑕三百块", left(XIA, 300), false],
    ]);
});

describe("没发生的一律拦下，不分是哪种变化", () => {
    const claims = [["受了重伤", note(CHEN, "受了重伤")], ["死了", option(CHEN, "生死", "已故")], ["和星瑕成了恋人", relation("恋人")], ["认出了星瑕是举报人", learn(CHEN, "knows")], ["怀疑星瑕是举报人", learn(CHEN, "suspects")], ["花了三百块", money(CHEN, -300)]] as const;
    test.each(claims)("“陈屿%s”照收；听说、假设、梦见、假装、打算、差点、没有、反问的都不收", (words, change) => {
        expect(kept(`陈屿${words}`, change)).toBe(1);
        const unreal = [`听说陈屿${words}`, `星瑕听说，陈屿${words}`, `如果陈屿${words}，星瑕就走`, `星瑕梦见陈屿${words}`, `陈屿假装${words}`, `陈屿打算${words}`, `陈屿差点${words}`, `陈屿没有${words}`, `难道陈屿${words}？`, `陈屿${words}吗？`];
        expect(unreal.filter((text) => kept(text, change) > 0)).toEqual([]);
    });
    test("换了一个人、写出了结果以后，前面的打算管不到后面", () => {
        for (const text of ["星瑕想走，陈屿受了重伤", "陈屿想躲开，最后受了重伤", "陈屿不小心受了重伤"]) expect([text, kept(text, note(CHEN, "受了重伤"))]).toEqual([text, 1]);
        for (const text of ["陈屿想躲开，受了重伤", "星瑕以为他出了事，陈屿受了重伤"]) expect([text, kept(text, note(CHEN, "受了重伤"))]).toEqual([text, 0]);
    });
    test("“以为”只有误信自己用得上", () => {
        expect([kept("星瑕以为陈屿是举报人", learn(XIA, "misbelieves")), kept("听说星瑕以为陈屿是举报人", learn(XIA, "misbelieves")), kept("星瑕以为陈屿受了重伤", note(CHEN, "受了重伤"))]).toEqual([1, 0, 0]);
    });
});

describe("模型标明发生了没有", () => {
    const [promise, rumor] = ["陈屿许诺等发了工资就给星瑕两千块", "街坊都在传，陈屿被人砍伤了胳膊"];
    /** 字眼核对拦不住的两句，与原话说得明明白白的一句：每一种变化都看标注。 */
    const claims = (state: string | null): readonly (readonly [string, Change])[] => [
        [promise, {change: [{who: CHEN, field: "panel.存款", add: -2_000, state}, {who: XIA, field: "panel.存款", add: 2_000, state}]}],
        [rumor, {change: [{who: CHEN, field: "panel.近况", note: "砍伤了胳膊", state}]}],
        ["陈屿死了", {change: [{who: CHEN, field: "panel.生死", to: "已故", state}]}],
        ["星瑕和陈屿成了恋人", {change: [{who: XIA, with: CHEN, relation: "恋人", state}]}],
        ["星瑕发现陈屿就是举报人", {learn: [{who: XIA, what: "$陈屿就是当年的举报人", degree: "knows", state}]}],
    ];
    test.each(["planned", "heard", "supposed", "other", "发生了", null])("标成 %p：一处都不收", (state) => {
        expect(claims(state).filter(([text, change]) => kept(text, change) > 0)).toEqual([]);
    });
    test("标了发生了、原话也说了才收；转账只有一头标了发生了，两头都不收", () => {
        expect(claims("done").slice(2).map(([text, change]) => kept(text, change))).toEqual([1, 1, 1]);
        expect(kept("陈屿给了星瑕两千块", {change: [{who: CHEN, field: "panel.存款", add: -2_000}, {who: XIA, field: "panel.存款", add: 2_000, state: "planned"}]})).toBe(0);
        expect(kept("星瑕听说陈屿死了", option(CHEN, "生死", "已故"))).toBe(0);
    });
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
        ["星瑕在巷子里被人打伤了左臂", note(XIA, "左臂受伤"), true],
        ["星瑕的女儿生病了", note(XIA, "生了女儿"), false],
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
