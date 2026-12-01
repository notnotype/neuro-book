/**
 * PanelView（同名 .md，docs/specs/canon/author-ui.md 输出 14）：值卡、选中哪张、流水的标题与各行；点值卡发 select；没有字段时
 * 写一句。
 */

import {mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";

import {provideText, testTextPort} from "nbook/shared/testing/text-port";

import type {FieldRow} from "../../rows";
import {canonCatalogs} from "../../text";
import PanelView from "./PanelView.vue";

const port = testTextPort("zh-CN", {"nbook.canon": canonCatalogs});
const mounted: Array<{unmount(): void}> = [];
afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
});

const card = (path: string, label: string, display: string, extra: Partial<FieldRow> = {}): FieldRow => ({path, label, display, unknown: false, incomplete: false, mark: null, ...extra});

describe("PanelView", () => {
    it("值卡写显示名、标记与值；选中的那张旁边是它的流水；点值卡发 select", async () => {
        const wrapper = mount(PanelView, {props: {
            cards: [card("panel.存款", "存款", "900 元", {mark: "第 2 章改过"}), card("panel.物品", "随身物品", "", {items: ["魔杖"]})],
            selected: "panel.存款",
            ledger: [{key: "init", where: "", what: "最初", result: "1,000 元"}],
        }, global: {provide: provideText(port)}});
        mounted.push(wrapper);
        expect(wrapper.get("[data-card='panel.存款']").text()).toBe("存款第 2 章改过900 元");
        expect(wrapper.get("[data-card='panel.存款']").attributes("aria-pressed")).toBe("true");
        expect(wrapper.get("[data-card='panel.物品']").text()).toBe("随身物品魔杖");
        expect(wrapper.get("h3").text()).toBe("存款的流水");
        expect(wrapper.findAll("[data-origin-row]")).toHaveLength(1);
        await wrapper.get("[data-card='panel.物品']").trigger("click");
        expect(wrapper.emitted("select")).toEqual([["panel.物品"]]);
    });

    it("带上限的卡写“值 / 上限”与细条；流水头上切到上限时标题写上限的名字、旁边“改”改的是上限；没有上限路径的卡没有切换", async () => {
        const capped = {...card("panel.魔力", "魔力", "3,110"), bare: "3,110", cap: {path: "panel.魔力上限", label: "魔力上限", display: "12,000", ratio: 0.25}, editable: true};
        const constant = {...card("panel.体力", "体力", "130"), bare: "130", cap: {path: null, label: "", display: "100", ratio: 1}};
        const wrapper = mount(PanelView, {props: {cards: [capped, constant], selected: "panel.魔力", editing: true}, global: {provide: provideText(port)}});
        mounted.push(wrapper);
        expect(wrapper.get("[data-card='panel.魔力']").text()).toBe("魔力3,110/ 12,000");
        expect(wrapper.get("[data-card='panel.魔力'] [data-card-bar]").attributes("style")).toContain("width: 25%");
        expect(wrapper.get("[data-card='panel.体力'] [data-card-bar]").attributes("style")).toContain("width: 100%");
        // 本体的“改”在卡里；流水看本体时头上没有“改”。
        expect(wrapper.findAll("[data-edit='panel.魔力']")).toHaveLength(1);
        expect(wrapper.find("[data-edit='panel.魔力上限']").exists()).toBe(false);
        await wrapper.get("[data-ledger-switch] [role='radio']:last-child").trigger("click");
        expect(wrapper.emitted("update:ledgerOn")).toEqual([["max"]]);
        await wrapper.setProps({ledgerOn: "max"});
        expect(wrapper.get("h3").text()).toBe("魔力上限的流水");
        await wrapper.get("[data-edit='panel.魔力上限']").trigger("click");
        expect(wrapper.emitted("edit")).toEqual([["panel.魔力上限"]]);
        await wrapper.setProps({selected: "panel.体力", ledgerOn: "value"});
        expect(wrapper.find("[data-ledger-switch]").exists()).toBe(false);
    });

    it("编辑时只有可改的卡里有“改”；比例为 null（值或上限未知、上限不大于 0）的卡写“/ 上限”、不画细条", () => {
        const unknown = {...card("panel.魔力", "魔力", "未知", {unknown: true}), bare: "未知", cap: {path: "panel.魔力上限", label: "魔力上限", display: "12,000", ratio: null}};
        const wrapper = mount(PanelView, {props: {cards: [{...card("panel.存款", "存款", "900 元"), editable: true}, unknown], editing: true}, global: {provide: provideText(port)}});
        mounted.push(wrapper);
        expect(wrapper.find("[data-edit='panel.存款']").exists()).toBe(true);
        expect(wrapper.find("[data-edit='panel.魔力']").exists()).toBe(false);
        expect(wrapper.find("[data-card='panel.魔力'] [data-card-max]").exists()).toBe(true);
        expect(wrapper.find("[data-card='panel.魔力'] [data-card-bar]").exists()).toBe(false);
    });

    it("没有字段时写“还没有数值”", () => {
        const wrapper = mount(PanelView, {props: {cards: []}, global: {provide: provideText(port)}});
        mounted.push(wrapper);
        expect(wrapper.text()).toBe("还没有数值");
    });
});
