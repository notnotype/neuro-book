/**
 * 粗纲改过以后再拆（docs/specs/plot/split.md 输出 4、5）：没动过的节拍换成新的说法，作者动过的留着，设定不多不少。
 * 写入都接在真实的 `World` 上，发布以后再读。
 */

import {describe, expect, test} from "bun:test";

import {MARK_IDS} from "../../shared/declarations";
import {pay, SAVINGS, splitWorld} from "../../testing/split-world";
import {composeDeleteBeat, composeSetBeatText} from "../beats/beats";
import {composeMoveItemToChapter, composeSetAsideItem} from "../beats/chapter-items";
import {composeDropPatch, composeRemoveBeats, goneBeats} from "./compose";

describe("设定变化跟着新的说法走", () => {
    const line = (text: string) => ({from: [1, 2], text, people: ["$陈屿"], change: [{who: "$陈屿", field: "panel.存款", to: 100}, {who: "$陈屿", field: "panel.生死", to: "已故"}, {who: "$林星瑕", with: "$陈屿", relation: "恋人"}]});

    test("改两个字，变化还是那几处：存款、生死、关系都不退回去", () => {
        const {split, read, row, chen, xia, beats} = splitWorld();
        split("陈屿死的时候存款只剩100，星瑕一直当他是恋人", [line("陈屿死了，存款只剩一百")]);
        const [before] = beats();
        for (const text of ["陈屿死的那天存款只剩100，星瑕一直当他是恋人", "陈屿死的那天夜里存款只剩100，星瑕一直当他是恋人"]) {
            split(text, [line("陈屿死的那天，存款只剩一百")]);
            expect([read(chen, "panel", "存款"), read(chen, "panel", "生死"), row(xia, "rel", "关系", chen)?.关系]).toEqual([100, "已故", "恋人"]);
        }
        expect(beats().map((beat) => [beat.id, beat.text])).toEqual([[before!.id, "陈屿死的那天，存款只剩一百"]]);
    });

    test("拆分时新增的关系行、知情行，再拆以后还在；怀疑改成认定也生效", () => {
        const {split, row, chen, xia, secret} = splitWorld();
        const learn = (degree: string) => ({from: [2, 2], text: "星瑕疑心陈屿是举报人", learn: [{who: "$林星瑕", what: "$陈屿就是当年的举报人", degree}]});
        split("陈屿认了星瑕做恋人。星瑕怀疑陈屿是举报人", [{from: [1, 1], text: "陈屿认星瑕做恋人", change: [{who: "$陈屿", with: "$林星瑕", relation: "恋人"}]}, learn("suspects")]);
        expect([row(chen, "rel", "关系", xia)?.关系, row(xia, "know", "知情", secret)?.程度]).toEqual(["恋人", "suspects"]);
        split("陈屿认了星瑕做他的恋人。星瑕确认陈屿就是举报人", [{from: [1, 1], text: "陈屿认星瑕做恋人", change: [{who: "$陈屿", with: "$林星瑕", relation: "恋人"}]}, learn("knows")]);
        expect([row(chen, "rel", "关系", xia)?.关系, row(xia, "know", "知情", secret)?.程度]).toEqual(["恋人", "knows"]);
    });

    test("前面那条加出来的一行没了，后面接着改这一行的照样生效", () => {
        const {split, row, xia, secret, w, write, ctx} = splitWorld();
        const learn = (at: number, text: string, degree: string) => ({from: [at, at], text, learn: [{who: "$林星瑕", what: "$陈屿就是当年的举报人", degree}]});
        split("星瑕怀疑陈屿是举报人。星瑕去了天台。星瑕确认了陈屿就是举报人", [learn(1, "星瑕起疑", "suspects"), {from: [2, 2], text: "去天台"}, learn(3, "星瑕认定", "knows")]);
        expect(row(xia, "know", "知情", secret)?.程度).toBe("knows");
        const now = "星瑕去了天台。星瑕确认了陈屿就是举报人";
        write(composeRemoveBeats(ctx(), {chapter: "ch1", beats: goneBeats(w.view(), "ch1", now).map(({change}) => change.id)}));
        expect(row(xia, "know", "知情", secret)?.程度).toBe("knows");
    });

    test("去掉过的一处，改一句再拆也不写回来；别的照新的说法", () => {
        const {split, read, chen, xia, write, ctx, beats, texts} = splitWorld();
        const line = (words: string, sum: number) => ({from: [1, 1], text: `星瑕给陈屿${words}`, change: pay("$林星瑕", "$陈屿", sum)});
        split("星瑕把三百块给了陈屿", [line("三百块", 300)]);
        const [beat] = beats();
        write(composeDropPatch(ctx(), {chapter: "ch1", beat: beat!.id, patch: beat!.patches[0]!}));
        split("星瑕把五百块给了陈屿", [line("五百块", 500)]);
        expect([read(xia, "panel", "存款"), read(chen, "panel", "存款"), texts()]).toEqual([SAVINGS, SAVINGS + 500, ["星瑕给陈屿五百块"]]);
    });
});

describe("认身份", () => {
    const give = (words: string, sum: number, more: object = {}) => ({from: [1, 1], text: `星瑕给陈屿${words}`, change: pay("$林星瑕", "$陈屿", sum), ...more});

    test("模型说还是那一条：没动过的照样换成新的说法，以后也还跟着改", () => {
        const {split, texts, read, chen, beats} = splitWorld();
        split("星瑕把三百块给了陈屿。她走了", [give("三百块", 300), {from: [2, 2], text: "星瑕走了"}]);
        const ids = beats().map((beat) => beat.id);
        split("星瑕把五百块给了陈屿。她走了", [give("五百块", 500, {same: "@星瑕给陈屿三百块@"})]);
        expect([texts(), read(chen, "panel", "存款")]).toEqual([["星瑕给陈屿五百块", "星瑕走了"], SAVINGS + 500]);
        split("星瑕把六百块给了陈屿。她走了", [give("六百块", 600)]);
        expect([texts(), read(chen, "panel", "存款"), beats().map((beat) => beat.id)]).toEqual([["星瑕给陈屿六百块", "星瑕走了"], SAVINGS + 600, ids]);
    });

    test("一句话拆成的几条，前面多出一件事：各认各的，多出来的是新的一条", () => {
        const {split, texts, beats} = splitWorld();
        split("星瑕又哭又闹然后摔门走了", [{from: [1, 1], text: "星瑕哭闹"}, {from: [1, 1], text: "星瑕摔门走了", because: ["#1"]}]);
        const [cry, leave] = beats().map((beat) => beat.id);
        split("星瑕先笑了一下又哭又闹然后摔门走了", [{from: [1, 1], text: "她忽然笑起来"}, {from: [1, 1], text: "接着又大哭又大闹，哭闹不停"}, {from: [1, 1], text: "甩门走了"}]);
        expect(texts()).toHaveLength(3);
        expect(beats().map((beat) => [beat.id, beat.text]).slice(1)).toEqual([[cry!, "接着又大哭又大闹，哭闹不停"], [leave!, "甩门走了"]]);
        expect(beats()[2]!.causedBy).toEqual([{change: cry!}]);
    });

    test("一句话的几条并成一条：不留下说着同一件事的旧条，设定只算一次", () => {
        const {split, texts, read, chen} = splitWorld();
        split("星瑕把三百块给了陈屿然后摔门走了", [give("三百块", 300), {from: [1, 1], text: "星瑕摔门走了"}]);
        split("星瑕把三百块给了陈屿接着摔门走了", [{from: [1, 1], text: "星瑕给陈屿三百块，摔门走了", change: pay("$林星瑕", "$陈屿", 300)}]);
        expect([texts(), read(chen, "panel", "存款")]).toEqual([["星瑕给陈屿三百块，摔门走了"], SAVINGS + 300]);
    });

    test.each([["三百", 300], ["五百", 500]] as const)("两条里作者改过一条，两条又并成一条：改过的留着，那笔钱不算两遍（粗纲写着%s）", (words, sum) => {
        const {split, texts, read, chen, xia, write, ctx, beats} = splitWorld();
        split("星瑕把三百块给了陈屿然后摔门走了", [give("三百块", 300), {from: [1, 1], text: "星瑕摔门走了"}]);
        write(composeSetBeatText(ctx(), beats()[0]!.id, "星瑕狠狠把钱甩给陈屿"));
        split(`星瑕把${words}块给了陈屿接着摔门走了`, [give(`${words}块，摔门走了`, sum)]);
        expect(texts()).toContain("星瑕狠狠把钱甩给陈屿");
        expect([read(chen, "panel", "存款"), read(xia, "panel", "存款")]).toEqual([SAVINGS + 300, SAVINGS - 300]);
    });

    test("上次两条都写了同一笔（模型重复了），作者改过一条，再拆并成一条：照粗纲只剩一笔", () => {
        const {split, read, chen, write, ctx, beats} = splitWorld();
        split("星瑕把三百块给了陈屿然后摔门走了", [give("三百块", 300), {...give("钱就走了", 300), text: "星瑕给完钱摔门走了"}]);
        write(composeSetBeatText(ctx(), beats()[0]!.id, "作者自己的说法"));
        split("星瑕把三百块给了陈屿接着摔门走了", [{...give("", 300), text: "星瑕给完钱接着摔门走了"}]);
        expect(read(chen, "panel", "存款")).toBe(SAVINGS + 300);
    });

    test("说的是上一章的事：不另建，上一章那条的来处不动", () => {
        const {split, texts, beats, quoteOf, pending} = splitWorld();
        split("星瑕去过车站", [{from: [1, 1], text: "星瑕去车站"}]);
        split("星瑕去过车站以后。陈屿来了", [{from: [1, 1], text: "星瑕去车站", same: "@星瑕去车站@"}, {from: [2, 2], text: "陈屿来了"}], {chapter: "ch2"});
        expect([texts("ch1"), texts("ch2")]).toEqual([["星瑕去车站"], ["陈屿来了"]]);
        expect(quoteOf(beats("ch1")[0]!)).toBe("星瑕去过车站");
        expect([pending("星瑕去过车站"), pending("星瑕去过车站以后。陈屿来了", {chapter: "ch2"})]).toEqual([[], []]);
    });
});

describe("不会停在“更新节拍”", () => {
    test("又说了一遍同一件事：不另建，也不再送去拆", () => {
        const {split, texts, pending} = splitWorld();
        split("星瑕一个人去了车站", [{from: [1, 1], text: "星瑕独自去车站"}]);
        const now = "星瑕一个人去了车站。没有人陪她";
        split(now, [{from: [2, 2], text: "星瑕独自去车站", same: "@星瑕独自去车站@"}]);
        expect([texts(), pending(now)]).toEqual([["星瑕独自去车站"], []]);
    });

    test("删掉的一条，原话跨两段又改了一个字：不复活，也不再送", () => {
        const {split, texts, pending, write, ctx, beats} = splitWorld();
        const lines = (words: string) => [{from: [1, 2], text: `星瑕把${words}塞给陈屿，说是学校退的`}];
        split("星瑕把三百块钱塞给陈屿，说是学校退的。她走了", [...lines("三百块"), {from: [3, 3], text: "她走了"}]);
        write(composeSetAsideItem(ctx(), {chapter: "ch1", beatId: beats()[0]!.id}));
        const now = "星瑕把三万块钱塞给陈屿，说是学校退的。她走了";
        split(now, lines("三万块"));
        expect([texts(), pending(now)]).toEqual([["她走了"], []]);
    });

    test("一句话的两条删了一条，那句话改过又改回原样：还在的那条跟着改回来，删掉的不回来", () => {
        const {split, texts, pending, write, ctx, beats} = splitWorld();
        const lines = (sum: string) => [{from: [1, 1], text: "陈屿翻墙进了后院"}, {from: [1, 1], text: `陈屿留给星瑕${sum}块`}];
        const [before, after] = ["陈屿清早翻墙进了后院又在石桌上留给星瑕三百块", "陈屿清早翻墙进了后院又在石桌上留给星瑕五百块"];
        split(before, lines("三百"));
        write(composeSetAsideItem(ctx(), {chapter: "ch1", beatId: beats()[0]!.id}));
        split(after, lines("五百"));
        expect(texts()).toEqual(["陈屿留给星瑕五百块"]);
        split(before, lines("三百"));
        expect([texts(), pending(before)]).toEqual([["陈屿留给星瑕三百块"], []]);
    });

    test("同一句话写了两遍：第二遍也拆得出，不会一直剩着", () => {
        const {split, texts, pending} = splitWorld();
        split("她笑了。她走了", [{from: [1, 1], text: "星瑕笑了"}, {from: [2, 2], text: "星瑕走了"}]);
        const now = "她笑了。她走了。她笑了";
        split(now, [{from: [3, 3], text: "星瑕又笑了"}]);
        expect([texts(), pending(now)]).toEqual([["星瑕笑了", "星瑕走了", "星瑕又笑了"], []]);
    });

    describe("同一句话写了两遍，各拆成一条", () => {
        const [text, lines] = ["她笑了。她走了。她笑了", [{from: [1, 1], text: "星瑕笑了"}, {from: [2, 2], text: "星瑕走了"}, {from: [3, 3], text: "星瑕又苦笑"}]] as const;

        test("第一次拆就照粗纲的先后；再写一次什么都不加", () => {
            const {split, texts, pending} = splitWorld();
            split(text, lines);
            expect([texts(), pending(text)]).toEqual([["星瑕笑了", "星瑕走了", "星瑕又苦笑"], []]);
        });

        test.each([
            ["改了第一遍", "她忽然笑了。她走了。她笑了", [0], [{from: [1, 1], text: "星瑕忽然笑了"}], ["星瑕忽然笑了", "星瑕走了", "星瑕又苦笑"], []],
            ["改了第二遍", "她笑了。她走了。她忽然笑了", [2], [{from: [3, 3], text: "星瑕又忽然苦笑"}], ["星瑕笑了", "星瑕走了", "星瑕又忽然苦笑"], []],
            ["第一遍改成了别的事", "雨停了。她走了。她笑了", [0], [{from: [1, 1], text: "雨停了"}], ["星瑕笑了", "雨停了", "星瑕走了", "星瑕又苦笑"], ["星瑕笑了"]],
            ["删了第一遍", "她走了。她笑了", [], [], ["星瑕笑了", "星瑕走了", "星瑕又苦笑"], ["星瑕笑了"]],
            ["删了第二遍", "她笑了。她走了", [], [], ["星瑕笑了", "星瑕走了", "星瑕又苦笑"], ["星瑕又苦笑"]],
            ["又写了一遍", "她笑了。她走了。她笑了。雨停了。她笑了", [3, 4], [{from: [4, 4], text: "雨停了"}, {from: [5, 5], text: "星瑕第三次笑"}], ["星瑕笑了", "星瑕走了", "星瑕又苦笑", "雨停了", "星瑕第三次笑"], []],
        ] as const)("%s：只动那一遍的，别的照旧，去掉的那条问留不留", (_how, now, sent, again, want, asked) => {
            const {split, texts, beats, pending, w} = splitWorld();
            split(text, lines);
            const before = new Map(beats().map((beat) => [beat.text, beat.id]));
            expect(pending(now)).toEqual(sent);
            if (again.length > 0) split(now, again);
            expect([texts(), pending(now), goneBeats(w.view(), "ch1", now).map(({change}) => change.text)]).toEqual([[...want], [], [...asked]]);
            for (const beat of beats()) if (before.has(beat.text)) expect(beat.id).toBe(before.get(beat.text)!);
            expect(beats().filter((beat) => [...before.values()].includes(beat.id))).toHaveLength(3);
        });
    });

    describe("挪到别的章的节拍，原章那句改了", () => {
        const setup = () => {
            const world = splitWorld();
            world.split("星瑕把三百块给了陈屿。她走了", [{from: [1, 1], text: "星瑕给陈屿三百块", change: pay("$林星瑕", "$陈屿", 300)}, {from: [2, 2], text: "星瑕走了"}]);
            const [moved] = world.beats();
            world.write(composeMoveItemToChapter(world.ctx(), {chapter: "ch1", beatId: moved!.id, to: "ch2", at: "end"}));
            return {...world, moved: world.beats("ch2")[0]!};
        };

        test("那条的来处与内容都不动，这一章不另建，告诉作者；不会一直要更新，再改还是这样", () => {
            const {split, texts, beats, pending, moved, read, chen} = setup();
            for (const [words, sum] of [["五百", 500], ["八百", 800]] as const) {
                const now = `星瑕把${words}块给了陈屿。她走了`;
                const {report} = split(now, [{from: [1, 1], text: `星瑕给陈屿${words}块`, change: pay("$林星瑕", "$陈屿", sum)}]);
                expect(report).toMatchObject({added: [], changed: [], untouched: [], elsewhere: [moved.id]});
                expect([texts(), beats("ch2"), pending(now), read(chen, "panel", "存款", "ch2")]).toEqual([["星瑕走了"], [moved], [], SAVINGS + 300]);
            }
        });

        test("那句话还说了别的事：新的一条照建，挪走的那笔钱不再写一遍", () => {
            const {split, texts, read, chen, write, ctx, beats} = splitWorld();
            split("星瑕把三百块给了陈屿然后摔门走了", [{from: [1, 1], text: "星瑕给陈屿三百块", change: pay("$林星瑕", "$陈屿", 300)}, {from: [1, 1], text: "星瑕摔门走了"}]);
            write(composeMoveItemToChapter(ctx(), {chapter: "ch1", beatId: beats()[0]!.id, to: "ch2", at: "end"}));
            const {report} = split("星瑕把三百块给了陈屿接着摔门走了", [{from: [1, 1], text: "星瑕给陈屿三百块，摔门走了", change: pay("$林星瑕", "$陈屿", 300)}]);
            expect(report.elsewhere).toHaveLength(1);
            expect([texts(), texts("ch2"), read(chen, "panel", "存款", "ch2")]).toEqual([["星瑕给陈屿三百块，摔门走了"], ["星瑕给陈屿三百块"], SAVINGS + 300]);
        });
    });

    test("一章的节拍全移出了：平时不再拆，点“再拆一遍”才拆", () => {
        const {split, texts, pending, write, ctx, beats} = splitWorld();
        const [text, lines] = ["甲去了车站。乙买了票", [{from: [1, 1], text: "甲去车站"}, {from: [2, 2], text: "乙买票"}]] as const;
        split(text, lines);
        for (const beat of beats()) write(composeSetAsideItem(ctx(), {chapter: "ch1", beatId: beat.id}));
        expect([pending(text), pending(text, {again: true})]).toEqual([[], [0, 1]]);
        split(text, lines, {again: true});
        expect([texts(), pending(text)]).toEqual([["甲去车站", "乙买票"], []]);
    });
});

test.each(["移出", "删掉"] as const)("前面有节拍%s过：新的几条照样落在粗纲里的位置", (how) => {
    const {split, texts, write, ctx, beats} = splitWorld();
    const sentences = ["甲去了车站", "乙买了票", "丙回了家", "丁关了灯"];
    const all = (list: readonly string[]) => list.map((text, at) => ({from: [at + 1, at + 1], text}));
    split(sentences.join("。"), all(sentences));
    const second = beats()[1]!.id;
    write(how === "移出" ? composeSetAsideItem(ctx(), {chapter: "ch1", beatId: second}) : composeDeleteBeat(ctx(), second));
    const now = ["乙买了票", "戊在门口等", "丙回了家", "己打来电话", "丁关了灯"];
    split(["甲去了车站", ...now].join("。"), [{from: [3, 3], text: "戊在门口等"}, {from: [5, 5], text: "己打来电话"}]);
    expect(texts()).toEqual(["甲去了车站", ...now.slice(1)]);
});

describe("拆的途中作者动了", () => {
    test("把旧的一条移出本章：新的那句照样写进来", () => {
        const {split, texts, write, ctx, beats, pending} = splitWorld();
        split("星瑕把三百块钱塞给陈屿说是学校退的。她走了", [{from: [1, 1], text: "星瑕给陈屿三百块"}, {from: [2, 2], text: "星瑕走了"}]);
        const now = "星瑕把五百块钱塞给陈屿说是学校退的。她走了";
        split(now, [{from: [1, 1], text: "星瑕给陈屿五百块"}], {meanwhile: () => write(composeRemoveBeats(ctx(), {chapter: "ch1", beats: [beats()[0]!.id]}))});
        expect([texts(), pending(now)]).toEqual([["星瑕给陈屿五百块", "星瑕走了"], []]);
    });

    test("改了节拍的字：不盖掉，只认下新的原话", () => {
        const {split, texts, write, ctx, beats, quoteOf} = splitWorld();
        split("星瑕把三百块给了陈屿", [{from: [1, 1], text: "星瑕给陈屿三百块"}]);
        const now = "星瑕把五百块给了陈屿";
        split(now, [{from: [1, 1], text: "星瑕给陈屿五百块"}], {meanwhile: () => write(composeSetBeatText(ctx(), beats()[0]!.id, "作者自己的说法"))});
        expect([texts(), quoteOf(beats()[0]!)]).toEqual([["作者自己的说法"], now]);
    });
});

describe("回话不规整", () => {
    test("同一行回了两遍只有一条；段号从 0 数起时整份跟着换算", () => {
        const {split, texts, beats, quoteOf} = splitWorld();
        const text = "甲去了车站。乙买了票。丙回了家";
        split(text, [{from: [0, 0], text: "甲去车站"}, {from: [0, 0], text: "甲去车站"}, {from: [1, 1], text: "乙买票"}, {from: [2, 2], text: "丙回家"}]);
        expect(texts()).toEqual(["甲去车站", "乙买票", "丙回家"]);
        expect(beats().map(quoteOf)).toEqual(["甲去了车站。", "乙买了票。", "丙回了家"]);
    });

    test("伏笔跟着新的说法：不再提的去掉，作者自己加的留着", () => {
        const {split, beats} = splitWorld();
        const nodes = () => beats()[0]!.told[0]!.marks?.filter((mark) => mark.kind === MARK_IDS.node) ?? [];
        split("星瑕摸到那把旧钥匙", [{from: [1, 1], text: "星瑕摸到旧钥匙", seed: [{id: "$那把旧钥匙", do: "echo"}]}]);
        expect(nodes()).toHaveLength(1);
        split("星瑕摸到那把旧伞", [{from: [1, 1], text: "星瑕摸到旧伞", same: "@星瑕摸到旧钥匙@"}]);
        expect(nodes()).toHaveLength(0);
    });
});
