/**
 * PanelDataView（同名 .md，docs/specs/canon/author-ui.md 输出 14）：一个数值都没有时照常画（空的一句加“添加数值”），加上第一个以后画成卡；
 * 流水看本体还是上限跟着选中的卡。
 */

import {flushPromises, mount, type VueWrapper} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";
import {reactive} from "vue";

import type {FieldDeclaration, FieldDraft, FieldState} from "@notnotype/nb-canon";

import {provideText, testTextPort} from "nbook/shared/testing/text-port";

import type {ComponentViewContext} from "../../component-views";
import {canonCatalogs} from "../../text";
import PanelDataView from "./PanelDataView.vue";

const port = testTextPort("zh-CN", {"nbook.canon": canonCatalogs});
const mounted: VueWrapper[] = [];
afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
    document.body.innerHTML = "";
});

const MANA = {id: "魔力", label: "魔力", kind: "number", max: "魔力上限"} as unknown as FieldDeclaration;
const MANA_CAP = {id: "魔力上限", label: "魔力上限", kind: "number"} as unknown as FieldDeclaration;
const state = (value: unknown): FieldState => ({value}) as unknown as FieldState;

/** 条目页给的入口里这个界面用到的几样；写入记下来，读来历一律空页。 */
function panel(given: {fields?: Record<string, FieldState>; declarations?: FieldDeclaration[]} = {}) {
    const added: FieldDraft[][] = [];
    const context = reactive({
        entry: "e1", namespace: "panel", position: {kind: "latest"}, mode: "actual", version: 1,
        fields: given.fields ?? {}, declarations: given.declarations ?? [], state: {}, blocked: null, presets: [MANA, MANA_CAP], removedFields: [],
        place: () => "", origins: async () => ({items: [], total: 0, initial: null}), edit: () => undefined, open: () => undefined, record: async () => ({ok: true}),
        fieldAdd: async (drafts: FieldDraft | readonly FieldDraft[]) => {
            added.push([drafts].flat() as FieldDraft[]);
            return {ok: true};
        },
    });
    const wrapper = mount(PanelDataView, {props: {context: context as unknown as ComponentViewContext}, global: {provide: provideText(port)}, attachTo: document.body});
    mounted.push(wrapper);
    return {wrapper, context, added};
}

describe("PanelDataView", () => {
    it("一个数值都没有（新建的主要角色）：写空的一句，能添加；加上以后画成卡", async () => {
        const {wrapper, context, added} = panel();
        await flushPromises();
        expect(wrapper.get("[data-panel-view]").text()).toContain("还没有数值");
        expect(wrapper.findAll("[data-card]")).toHaveLength(0);
        await wrapper.get("[data-add-number]").trigger("click");
        await flushPromises();
        document.body.querySelector<HTMLButtonElement>("[data-preset='魔力']")!.click();
        await flushPromises();
        expect(added.map((drafts) => drafts.map((draft) => draft.id))).toEqual([["魔力上限", "魔力"]]);

        Object.assign(context, {declarations: [MANA, MANA_CAP], fields: {魔力: state(3200), 魔力上限: state(12000)}, version: 2});
        await flushPromises();
        expect(wrapper.findAll("[data-card]").map((card) => card.attributes("data-card"))).toEqual(["panel.魔力"]);
        expect(wrapper.get("[data-card]").text()).toContain("3,200");
    });

    it("流水切到上限以后，最后一个数值被去掉：回到空的一句，不出错", async () => {
        const {wrapper, context} = panel({declarations: [MANA, MANA_CAP], fields: {魔力: state(1), 魔力上限: state(2)}});
        await flushPromises();
        Object.assign(context.state, {ledgerOn: {for: "panel.魔力", on: "max"}});
        await flushPromises();
        expect(wrapper.text()).toContain("魔力上限");
        Object.assign(context, {declarations: [], fields: {}, version: 2});
        await flushPromises();
        expect(wrapper.get("[data-panel-view]").text()).toContain("还没有数值");
    });
});
