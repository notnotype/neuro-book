/** 一处设定变化写成小片（docs/specs/plot/author-ui.md 输出 34）：数看得出差别，态度读得出意思。 */

import {describe, expect, test} from "bun:test";

import {testTextPort} from "nbook/shared/testing/text-port";
import {boundText} from "nbook/shared/use-plugin-text";

import type {ChapterPatch} from "../../core/author/chapter-changes";
import type zhCN from "../../locales/zh-CN.json";
import {plotCatalogs} from "../text";
import {patchLook} from "./item-patch";

const text = boundText<typeof zhCN>(testTextPort("zh-CN", {"nbook.plot": plotCatalogs}), "nbook.plot");
const patch = (over: Partial<ChapterPatch>): ChapterPatch => ({entry: "xia", path: "panel.金钱", namespace: "panel", field: "金钱", label: "金钱", op: "set", element: null, elementName: null, before: null, after: null, degree: null, belief: null, ...over});
const look = (over: Partial<ChapterPatch>) => patchLook(patch(over), (id) => (id === "xia" ? "星瑕" : null), text);
const pair = (before: number, after: number): string => {
    const {before: from, after: to} = look({before, after});
    return `${String(from)} ${String(to)}`;
};

describe("小片上的数", () => {
    test("一万以上写成万，两边小数一样多，取到看得出差别；一万以下写全数；末尾的 0 不留", () => {
        expect(pair(41_800, 39_800)).toBe("4.18 万 3.98 万");
        expect(pair(41_800, 41_770)).toBe("4.180 万 4.177 万");
        expect(pair(41_801, 41_800)).toBe("4.1801 万 4.1800 万");
        expect(pair(50_000, 40_000)).toBe("5 万 4 万");
        expect(pair(19_800, 9_800)).toBe("1.98 万 9800");
        expect(pair(4_200, 1_950)).toBe("4200 1950");
        expect(pair(-41_800, 41_800)).toBe("-4.18 万 4.18 万");
        expect(pair(41_800.5, 41_800.25)).toBe("41800.5 41800.25");
        expect(pair(20_000, 20_000)).toBe("2 万 2 万");
    });
});

describe("态度的小片", () => {
    const attitude = (after: string) => look({namespace: "rel", path: "rel.关系[jin].现在的态度", field: "关系", label: "现在的态度", op: "note", element: "xia", after});
    test("短的照写；一整句只写变了，全文留在展开里", () => {
        expect(attitude("生气").chip).toBe("态度 · 生气");
        const sentence = "没碰那张卡，说“你走的那几年，一个电话都没有”";
        expect(attitude(sentence)).toMatchObject({chip: "态度变了", after: sentence});
        expect(attitude("好了，睡吧").chip).toBe("态度变了");
        // 作品自己在人物上声明的态度字段一样。
        expect(look({namespace: "character", path: "character.态度", field: "态度", label: "现在的态度", op: "note", after: sentence})).toMatchObject({chip: "态度变了", after: sentence});
    });
});

describe("列表里加的一行", () => {
    const added = (elementName: string | null) => look({path: "panel.物品", field: "物品", label: "物品", op: "listAdd", element: "book", elementName}).chip;
    test("写那一行自己的名字；没有名字时写是哪一项，不露编号", () => {
        expect(added("旧怀表")).toBe("+ 旧怀表");
        expect(added(null)).toBe("+ 物品");
    });
});
