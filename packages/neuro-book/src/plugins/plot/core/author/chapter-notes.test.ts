/**
 * 正文里的提醒（docs/specs/plot/author-ui.md 的“正文里的提醒”）接在真实的 `World` 上：哪一句给、说谁、说到什么程度，哪几种情况不给。
 */

import {describe, expect, test} from "bun:test";

import type {Mark, TellingDraft} from "@notnotype/nb-canon";

import {MARK_IDS} from "../../shared/declarations";
import {addRow, chapter, learns, PlotWorld, present, setSub} from "../../testing/world";
import {chapterNotes} from "./chapter-notes";

const CHAPTERS = ["ch1", "ch2", "ch3"];
const reveal = (point: string): Mark => ({kind: MARK_IDS.reveal, version: 1, point, mode: "explicit"});
const node = (foreshadow: string, role: string, note?: string): Mark => ({kind: MARK_IDS.node, version: 1, foreshadow, role, ...(note === undefined ? {} : {note})});
const quoted = (id: string, quote: string, ...marks: Mark[]): TellingDraft => ({source: "chapter", chapter: id, quote, marks});
const outlined = (id: string, ...marks: Mark[]): TellingDraft => ({source: "outline", chapter: id, anchor: "细纲", marks});

function world() {
    const w = new PlotWorld(CHAPTERS);
    const xia = w.person("星瑕", {order: 1});
    const jin = w.person("星瑾", {order: 2});
    const hui = w.person("彗", {order: 3});
    const brother = w.point("哥哥就是星瑕", xia);
    w.texts.set("ch1", "早餐桌上，两个人都没说话。\n\n镜子里的**少年**晃了晃，散开了。\n\n电话响了。\n\n电话又响了。\n");
    return {w, xia, jin, hui, brother};
}

describe("碰到在场的人不知道的事", () => {
    test("揭示的那一句给出这一章在场、还不知道的人；知道的、怀疑的、不在这一章的不列", () => {
        const {w, xia, jin, hui, brother} = world();
        const parents = w.person("父母");
        w.change({kind: "prehistory", order: 1}, {patches: [addRow(xia, brother, {程度: "knows"}), addRow(hui, brother, {程度: "suspects"})]});
        w.change(chapter("ch1"), {told: [quoted("ch1", "早餐桌上")], cast: [present(xia), present(jin), present(hui), {who: parents, role: "mentioned"}]});
        w.change(chapter("ch1", 1), {told: [quoted("ch1", "镜子里的**少年**晃了晃", reveal(brother))], cast: [present(xia)]});
        // 原句里的加粗记号在编辑器里看不见，交出去的是看得见的字。
        expect(chapterNotes(w.view(), "ch1").knowing).toEqual([{anchor: {quote: "镜子里的少年晃了晃", context: null}, point: brother, degree: "unaware", people: [jin], belief: null}]);
    });

    test("信错了的各一条、写明以为的是什么；忘了的、不知道的各并成一条", () => {
        const {w, xia, jin, hui, brother} = world();
        const [ye, shu, mo] = [w.person("夜莺"), w.person("舒"), w.person("墨")];
        w.change(chapter("ch1"), {
            told: [quoted("ch1", "散开了", reveal(brother))],
            cast: [xia, jin, hui, ye, shu, mo].map(present),
            patches: [addRow(xia, brother, {程度: "knows"}), addRow(jin, brother, {程度: "misbelieves", 他以为的: "哥哥是哥哥"}), addRow(hui, brother, {程度: "forgot"}), addRow(ye, brother, {程度: "unaware"})],
        });
        expect(chapterNotes(w.view(), "ch1").knowing.map(({degree, people, belief}) => ({degree, people: [...people].sort(), belief}))).toEqual([
            {degree: "misbelieves", people: [jin], belief: "哥哥是哥哥"},
            {degree: "unaware", people: [ye, shu, mo].sort(), belief: null},
            {degree: "forgot", people: [hui], belief: null},
        ]);
    });

    test("在这一拍里刚知道的人不列；动了知情的一拍没标揭示时，写在它第一次讲到的那一句下面", () => {
        const {w, xia, jin, hui, brother} = world();
        w.change({kind: "prehistory", order: 1}, {patches: [addRow(xia, brother, {程度: "knows"})]});
        w.change(chapter("ch1"), {told: [quoted("ch1", "早餐桌上")], cast: [present(xia), present(hui)]});
        w.change(chapter("ch1", 1), {told: [quoted("ch1", "少年"), quoted("ch1", "散开了")], cast: [present(jin)], marks: [learns(brother)]});
        const notes = chapterNotes(w.view(), "ch1").knowing;
        expect(notes.map(({anchor, people}) => [anchor.quote, people])).toEqual([["少年", [hui]]]);
    });

    test("取的是这一拍之后：同一章稍后才知道的，前面那一句仍写他不知道", () => {
        const {w, xia, jin, brother} = world();
        w.change(chapter("ch1"), {told: [quoted("ch1", "早餐桌上", reveal(brother))], cast: [present(xia), present(jin)], patches: [addRow(xia, brother, {程度: "knows"}), addRow(jin, brother, {程度: "unaware"})]});
        w.change(chapter("ch1", 1), {told: [quoted("ch1", "散开了", reveal(brother))], cast: [present(jin)], patches: [setSub(jin, brother, "程度", "knows")]});
        expect(chapterNotes(w.view(), "ch1").knowing.map(({anchor, people}) => [anchor.quote, people])).toEqual([["早餐桌上", [jin]]]);
    });

    test("没有保密的事，没记过知情的人不算不知道", () => {
        const {w, xia, jin} = world();
        const shop = w.point("城里有家蛋糕店", null, {保密: "common"});
        w.change(chapter("ch1"), {told: [quoted("ch1", "散开了", reveal(shop))], cast: [present(xia), present(jin)]});
        expect(chapterNotes(w.view(), "ch1").knowing).toEqual([]);
    });

    test("原句在正文里找不到、只写了细纲、章里没有字：都不给", () => {
        const {w, xia, jin, brother} = world();
        w.change(chapter("ch1"), {told: [quoted("ch1", "散开了", reveal(brother))], cast: [present(xia), present(jin)]});
        w.change(chapter("ch2"), {told: [outlined("ch2", reveal(brother))], cast: [present(jin)]});
        expect(chapterNotes(w.view(), "ch1").knowing).toHaveLength(1);
        expect(chapterNotes(w.view(), "ch2")).toEqual({knowing: [], foreshadows: []});
        w.texts.set("ch1", "整章重写过了。\n");
        expect(chapterNotes(w.view(), "ch1").knowing).toEqual([]);
        expect(chapterNotes(w.view(), "nowhere")).toEqual({knowing: [], foreshadows: []});
    });
});

describe("伏笔的节点", () => {
    test("埋下的一句带着后面哪一章回收：写了的和打算写的都算；回收的一句带着哪一章埋的", () => {
        const {w} = world();
        w.texts.set("ch2", "她把卡推了回来。\n");
        const [card, egg] = [w.foreshadow("那张卡"), w.foreshadow("煎蛋")];
        w.change(chapter("ch1"), {told: [quoted("ch1", "早餐桌上", node(card, "plant")), quoted("ch1", "散开了", node(egg, "plant", "别点破"))]});
        w.change(chapter("ch2"), {told: [quoted("ch2", "她把卡推了回来", node(card, "payoff"))]});
        w.change(chapter("ch3"), {kind: "plan", told: [outlined("ch3", node(egg, "payoff"))]});
        const base = {dropped: false, note: null, summary: null};
        const [paid, planned] = [{chapter: 2, written: true}, {chapter: 3, written: false}];
        expect(chapterNotes(w.view(), "ch1").foreshadows).toEqual([
            {...base, anchor: {quote: "早餐桌上", context: null}, foreshadow: card, role: "plant", next: {role: "payoff", ...paid}, planted: null, origin: {chapter: 1, quote: "早餐桌上"}, payoff: paid},
            {...base, anchor: {quote: "散开了", context: null}, foreshadow: egg, role: "plant", next: {role: "payoff", ...planned}, planted: null, origin: {chapter: 1, quote: "散开了"}, payoff: planned, note: "别点破"},
        ]);
        expect(chapterNotes(w.view(), "ch2").foreshadows).toEqual([{...base, anchor: {quote: "她把卡推了回来", context: null}, foreshadow: card, role: "payoff", next: null, planted: 1, origin: {chapter: 1, quote: "早餐桌上"}, payoff: paid}]);
    });

    test("放弃了的写明，不再说后面", () => {
        const {w} = world();
        const fifth = w.foreshadow("第五条", {意图: "dropped"});
        w.change(chapter("ch1"), {told: [quoted("ch1", "散开了", node(fifth, "plant"))]});
        w.change(chapter("ch2"), {kind: "plan", told: [outlined("ch2", node(fifth, "payoff"))]});
        expect(chapterNotes(w.view(), "ch1").foreshadows).toMatchObject([{dropped: true, next: null}]);
    });

    test("同样几个字在这一章里不止一处时，带上前后的字", () => {
        const {w} = world();
        const call = w.foreshadow("那通电话");
        w.texts.set("ch1", "电话响了，没人接。\n\n她听着，电话响了又停。\n");
        w.change(chapter("ch1"), {told: [{...quoted("ch1", "电话响了", node(call, "plant")), nth: 2}]});
        expect(chapterNotes(w.view(), "ch1").foreshadows.map(({anchor}) => anchor)).toEqual([{quote: "电话响了", context: {before: "她听着，", after: "又停。"}}]);
        w.texts.set("ch1", "电话响了。\n\n电话响了。\n");
        expect(chapterNotes(w.view(), "ch1").foreshadows).toEqual([]);
    });
});
