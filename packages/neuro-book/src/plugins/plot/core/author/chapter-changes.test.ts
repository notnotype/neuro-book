/** 一章的拍改了设定里的什么（docs/specs/plot/author-ui.md 输出 34、35），接在真实的 `World` 上。 */

import {describe, expect, test} from "bun:test";

import type {ComponentDeclaration} from "@notnotype/nb-canon";

import {addRow, chapter, PlotWorld, setSub} from "../../testing/world";
import {chapterChanges} from "./chapter-changes";

const MONEY: ComponentDeclaration = {id: "test.money", label: "钱", namespace: "money", version: 1, fields: [{id: "存款", label: "存款", kind: "number"}]};
const BAG: ComponentDeclaration = {id: "test.bag", label: "随身", namespace: "bag", version: 1, fields: [{id: "物品", label: "物品", kind: "list", item: []}]};
const outline = (id: string) => ({source: "outline" as const, chapter: id, anchor: "细纲"});

function world() {
    const w = new PlotWorld(["ch1", "ch2"], [MONEY, BAG]);
    const xia = w.entry({type: "人物", parent: null, folder: "", order: 1, init: {name: "星瑕", aliases: [], summary: "", text: [], data: {
        money: {type: "test.money", version: 1, enabled: true, fields: {存款: 19_800}},
        bag: {type: "test.bag", version: 1, enabled: true, fields: {物品: []}},
        know: {type: "nbook.plot.knowing", version: 1, enabled: true, fields: {知情: [], 听过的说法: null}},
    }}});
    return {w, xia};
}

describe("一章的拍改了什么", () => {
    test("数写改前与改后，计划里没写的拍也算；别的章的不列", () => {
        const {w, xia} = world();
        const spend = (delta: number) => ({op: "add" as const, at: {entry: xia, path: "money.存款"}, value: delta});
        const first = w.change(chapter("ch1"), {kind: "plan", patches: [spend(-10_000)], told: [outline("ch1")]});
        w.change(chapter("ch2"), {kind: "plan", patches: [spend(-300)], told: [outline("ch2")]});
        expect(chapterChanges(w.view(), "ch1")).toMatchObject([{change: first, patches: [{entry: xia, namespace: "money", field: "存款", label: "存款", before: 19_800, after: 9_800}]}]);
        expect(chapterChanges(w.view(), "ch2")[0]!.patches[0]).toMatchObject({before: 9_800, after: 9_500});
    });

    test("同一拍在一章里讲两次只列一次；没改设定的拍不列", () => {
        const {w, xia} = world();
        const twice = w.change(chapter("ch1"), {kind: "plan", patches: [{op: "set", at: {entry: xia, path: "money.存款"}, value: 5}], told: [outline("ch1"), outline("ch1")]});
        w.change(chapter("ch1", 1), {kind: "plan", told: [outline("ch1")]});
        expect(chapterChanges(w.view(), "ch1").map((item) => item.change)).toEqual([twice]);
    });

    test("知情的一行写知道的是哪件事、改成什么程度、信错了以为的是什么", () => {
        const {w, xia} = world();
        const point = w.point("哥哥就是星瑕", xia);
        w.change(chapter("ch1"), {kind: "plan", patches: [addRow(xia, point, {程度: "misbelieves", 他以为的: "他只是出门了"})], told: [outline("ch1")]});
        w.change(chapter("ch2"), {kind: "plan", patches: [setSub(xia, point, "程度", "knows")], told: [outline("ch2")]});
        expect(chapterChanges(w.view(), "ch1")[0]!.patches[0]).toMatchObject({namespace: "know", field: "知情", element: point, degree: "misbelieves", belief: "他只是出门了"});
        expect(chapterChanges(w.view(), "ch2")[0]!.patches[0]).toMatchObject({element: point, degree: "knows", before: "misbelieves", after: "knows"});
    });

    test("物品加一件、去掉一件都带着那一件自己的名字；行指向条目时不带，界面按条目取", () => {
        const {w, xia} = world();
        const watch = {entry: xia, path: "bag.物品"};
        w.change(chapter("ch1"), {kind: "plan", patches: [{op: "listAdd", at: watch, value: {id: "watch", label: "旧怀表"}}], told: [outline("ch1")]});
        w.change(chapter("ch2"), {kind: "plan", patches: [{op: "listRemove", at: watch, value: "watch"}], told: [outline("ch2")]});
        expect(chapterChanges(w.view(), "ch1")[0]!.patches[0]).toMatchObject({element: "watch", elementName: "旧怀表"});
        expect(chapterChanges(w.view(), "ch2")[0]!.patches[0]).toMatchObject({element: "watch", elementName: "旧怀表"});
        const point = w.point("哥哥就是星瑕", xia);
        w.change(chapter("ch1", 1), {kind: "plan", patches: [addRow(xia, point, {程度: "knows"})], told: [outline("ch1")]});
        expect(chapterChanges(w.view(), "ch1")[1]!.patches[0]).toMatchObject({element: point, elementName: null});
    });
});
