/**
 * 数值分页的纯计算（panel-cards.ts，docs/specs/canon/author-ui.md 输出 14）：成对的合成一张卡、细条的比例、菜单里列哪些预设、
 * 自己写的一项交出去的声明。
 */

import {describe, expect, it} from "bun:test";

import type {FieldDeclaration, FieldState} from "@notnotype/nb-canon";

import {capChoices, ownDrafts, panelCards, panelPresets, presetDrafts} from "./panel-cards";
import type {FieldRow} from "./rows";

const row = (id: string, display: string, extra: Partial<FieldRow> = {}): FieldRow => ({path: `panel.${id}`, label: id, display, unknown: false, incomplete: false, mark: null, ...extra});
const bare = (value: unknown): string => (typeof value === "number" ? value.toLocaleString("zh-CN") : "未知");

describe("panelCards", () => {
    const declarations: FieldDeclaration[] = [
        {id: "魔力上限", label: "魔力上限", kind: "number"},
        {id: "魔力", label: "魔力", kind: "number", max: "魔力上限"},
        {id: "存款", label: "存款", kind: "number", unit: "联邦币"},
        {id: "体力", label: "体力", kind: "number", max: 100},
    ];
    const state = (value: unknown): FieldState => ({value} as FieldState);

    it("被当作上限的字段不单列，本体卡带上限的显示与比例；没有上限的卡原样", () => {
        const rows = [row("魔力上限", "12,000"), row("魔力", "3,110"), row("存款", "2,400 联邦币"), row("体力", "130")];
        const cards = panelCards("panel", rows, declarations, {魔力上限: state(12000), 魔力: state(3110), 存款: state(2400), 体力: state(130)}, bare);
        expect(cards.map((card) => card.path)).toEqual(["panel.魔力", "panel.存款", "panel.体力"]);
        expect(cards[0]).toMatchObject({bare: "3,110", cap: {path: "panel.魔力上限", label: "魔力上限", display: "12,000"}});
        expect(cards[0]!.cap!.ratio).toBeCloseTo(3110 / 12000, 6);
        expect(cards[1]!.cap).toBeUndefined();
        // 上限写成常数：没有路径（流水切不过去）；超过上限画满。
        expect(cards[2]!.cap).toEqual({path: null, label: "", display: "100", ratio: 1});
    });

    it("值或上限未知、上限不大于 0 时没有比例（不画细条）；上限那一项不在卡里（去掉了、没读到）时本体照旧单张、不带上限", () => {
        const unknown = panelCards("panel", [row("魔力上限", "未知", {unknown: true}), row("魔力", "3,110")], declarations, {魔力上限: state(null), 魔力: state(3110)}, bare);
        expect(unknown).toHaveLength(1);
        expect(unknown[0]!.cap).toEqual({path: "panel.魔力上限", label: "魔力上限", display: "未知", ratio: null});
        const negative = panelCards("panel", [row("魔力上限", "12,000"), row("魔力", "-5")], declarations, {魔力上限: state(12000), 魔力: state(-5)}, bare);
        expect(negative[0]!.cap!.ratio).toBe(0);
        const valueUnknown = panelCards("panel", [row("魔力上限", "12,000"), row("魔力", "未知", {unknown: true})], declarations, {魔力上限: state(12000), 魔力: state(null)}, bare);
        expect(valueUnknown[0]!.cap!.ratio).toBeNull();
        for (const cap of [0, -10]) expect(panelCards("panel", [row("魔力上限", String(cap)), row("魔力", "5")], declarations, {魔力上限: state(cap), 魔力: state(5)}, bare)[0]!.cap!.ratio).toBeNull();
        expect(panelCards("panel", [row("魔力", "3,110")], declarations, {魔力: state(3110)}, bare)[0]!.cap).toBeUndefined();
    });

    it("只合掉末端的上限：链上的中间一项照旧单列、带自己的上限；互指与自指的哪张都不藏；上限是 0 时没有比例", () => {
        const chain: FieldDeclaration[] = [{id: "丙", label: "丙", kind: "number"}, {id: "乙", label: "乙", kind: "number", max: "丙"}, {id: "甲", label: "甲", kind: "number", max: "乙"}];
        const values = {甲: state(1), 乙: state(2), 丙: state(4)};
        const linked = panelCards("panel", [row("丙", "4"), row("乙", "2"), row("甲", "1")], chain, values, bare);
        expect(linked.map((card) => [card.path, card.cap?.path ?? null])).toEqual([["panel.乙", "panel.丙"], ["panel.甲", "panel.乙"]]);
        const mutual: FieldDeclaration[] = [{id: "甲", label: "甲", kind: "number", max: "乙"}, {id: "乙", label: "乙", kind: "number", max: "甲"}];
        expect(panelCards("panel", [row("甲", "1"), row("乙", "2")], mutual, values, bare).map((card) => card.path)).toEqual(["panel.甲", "panel.乙"]);
        const self: FieldDeclaration[] = [{id: "甲", label: "甲", kind: "number", max: "甲"}];
        expect(panelCards("panel", [row("甲", "1")], self, values, bare).map((card) => card.path)).toEqual(["panel.甲"]);
        const zero = panelCards("panel", [row("魔力上限", "0"), row("魔力", "3")], declarations, {魔力上限: state(0), 魔力: state(3)}, bare);
        expect(zero[0]!.cap!.ratio).toBeNull();
    });
});

describe("添加数值", () => {
    const presets: FieldDeclaration[] = [
        {id: "体力上限", label: "体力上限", kind: "number"},
        {id: "体力", label: "体力", kind: "number", max: "体力上限"},
        {id: "魔力上限", label: "魔力上限", kind: "number"},
        {id: "魔力", label: "魔力", kind: "number", max: "魔力上限"},
        {id: "金钱", label: "金钱", kind: "number", unit: "元"},
    ];

    it("列还没有的预设：成对的写成一项“含上限”；已经有的、去掉过的不列；本体已经有了、只差上限的上限单列", () => {
        const declarations: FieldDeclaration[] = [{id: "魔力上限", label: "魔力上限", kind: "number"}];
        expect(panelPresets(presets, declarations, [{id: "金钱"}])).toEqual([
            {id: "体力", label: "体力", withCap: true},
            {id: "魔力", label: "魔力", withCap: false},
        ]);
        expect(panelPresets(presets, [], [])).toContainEqual({id: "金钱", label: "金钱", withCap: false, unit: "元"});
    });

    it("加预设：带上限时上限在前；只差本体时只加本体", () => {
        expect(presetDrafts(presets, "体力", true).map((field) => field.id)).toEqual(["体力上限", "体力"]);
        expect(presetDrafts(presets, "魔力", false).map((field) => field.id)).toEqual(["魔力"]);
    });

    it("自己写的一项：不带上限、指向已有的一项、新加上限（上限在前，id 避开已有的与去掉过的，单位同本体）", () => {
        const declarations: FieldDeclaration[] = [{id: "存款", label: "存款", kind: "number"}, {id: "称号", label: "称号", kind: "text"}];
        expect(capChoices(declarations)).toEqual([{id: "存款", label: "存款"}]);
        expect(ownDrafts({label: " 好感度 ", unit: "", cap: {kind: "none"}, capLabel: "好感度上限"}, declarations, [])).toEqual([{label: "好感度", kind: "number"}]);
        expect(ownDrafts({label: "好感度", unit: "点", cap: {kind: "field", id: "存款"}, capLabel: "好感度上限"}, declarations, [])).toEqual([{label: "好感度", kind: "number", unit: "点", max: "存款"}]);
        expect(ownDrafts({label: "好感度", unit: "点", cap: {kind: "new"}, capLabel: "好感度上限"}, declarations, [{id: "好感度上限"}])).toEqual([
            {id: "好感度上限2", label: "好感度上限", kind: "number", unit: "点"},
            {label: "好感度", kind: "number", unit: "点", max: "好感度上限2"},
        ]);
        // 已经有一项叫“好感度上限”（只去掉过本体）：拿它当上限，不再加一项撞名的。
        expect(ownDrafts({label: "好感度", unit: "", cap: {kind: "new"}, capLabel: "好感度上限"}, [...declarations, {id: "f1", label: "好感度上限", kind: "number"}], [])).toEqual([{label: "好感度", kind: "number", max: "f1"}]);
    });
});
