/**
 * 选项框外观（`RadioGroup`、`CheckboxGroup` 的 `variant="tile"`），
 * 各自同名 .md 的“选项框外观”一段：选中标记、两列、出错只写 aria-invalid。
 */

import {mount} from "@vue/test-utils";
import {nextTick} from "vue";
import {describe, expect, it} from "vitest";

import CheckboxGroup from "./CheckboxGroup.vue";
import RadioGroup from "./RadioGroup.vue";

const OPTIONS = [
    {value: "editor", label: "正文编辑"},
    {value: "agent", label: "Agent 对话"},
    {value: "canon", label: "设定与世界"},
    {value: "plot", label: "剧情与伏笔"},
];

describe("RadioGroup 的选项框", () => {
    it("每项是一个选项框，选中的那一项带 data-checked；点框里的文字就选中", async () => {
        const wrapper = mount(RadioGroup, {props: {options: OPTIONS, variant: "tile", modelValue: "agent"}, attachTo: document.body});
        const tiles = wrapper.findAll("label.nb-radio-tile");
        expect(tiles).toHaveLength(4);
        expect(tiles.map((tile) => tile.attributes("data-checked") !== undefined)).toEqual([false, true, false, false]);
        await tiles[2]!.trigger("click");
        expect(wrapper.emitted("update:modelValue")?.at(-1)).toEqual(["canon"]);
        wrapper.unmount();
    });

    it("两列时组是两列的网格，并且不设方向（四个方向键都走）", () => {
        const wrapper = mount(RadioGroup, {props: {options: OPTIONS, variant: "tile", columns: 2}});
        const root = wrapper.get("[role='radiogroup']");
        expect(root.classes()).toEqual(expect.arrayContaining(["grid", "grid-cols-2"]));
        expect(root.attributes("aria-orientation")).toBeUndefined();
        const single = mount(RadioGroup, {props: {options: OPTIONS, variant: "tile"}});
        expect(single.get("[role='radiogroup']").classes()).not.toContain("grid");
    });

    it("出错时组上写 aria-invalid，圆钮不描红；普通外观照旧描红", () => {
        const tile = mount(RadioGroup, {props: {options: OPTIONS, variant: "tile", invalid: true}});
        expect(tile.get("[role='radiogroup']").attributes("aria-invalid")).toBe("true");
        expect(tile.findAll("[role='radio']").some((radio) => radio.classes().some((name) => name.includes("status-danger")))).toBe(false);
        const plain = mount(RadioGroup, {props: {options: OPTIONS, invalid: true}});
        expect(plain.findAll("[role='radio']").every((radio) => radio.classes().some((name) => name.includes("status-danger")))).toBe(true);
    });

    it("停用的一项带 data-disabled，点它不改值", async () => {
        const options = OPTIONS.map((option, index) => ({...option, disabled: index === 1}));
        const wrapper = mount(RadioGroup, {props: {options, variant: "tile", modelValue: "editor"}, attachTo: document.body});
        const tiles = wrapper.findAll("label.nb-radio-tile");
        expect(tiles[1]!.attributes("data-disabled")).toBeDefined();
        await tiles[1]!.trigger("click");
        expect(wrapper.emitted("update:modelValue")).toBeUndefined();
        wrapper.unmount();
    });
});

describe("CheckboxGroup 的选项框", () => {
    it("样式加在勾选框的 label 上，勾上的带 data-checked；点框切换", async () => {
        const wrapper = mount(CheckboxGroup, {props: {options: OPTIONS, variant: "tile", columns: 2, modelValue: ["editor"]}, attachTo: document.body});
        const tiles = wrapper.findAll("label.nb-checkbox-tile");
        expect(tiles).toHaveLength(4);
        expect(tiles.map((tile) => tile.attributes("data-checked") !== undefined)).toEqual([true, false, false, false]);
        expect(wrapper.get("[role='group']").classes()).toEqual(expect.arrayContaining(["grid", "grid-cols-2"]));
        await tiles[1]!.get("input").setValue(true);
        expect(wrapper.emitted("update:modelValue")?.at(-1)).toEqual([["editor", "agent"]]);
        wrapper.unmount();
    });

    it("出错时组上写 aria-invalid，方框不描红；普通外观的方框照旧描红", async () => {
        const tile = mount(CheckboxGroup, {props: {options: OPTIONS, variant: "tile", invalid: true}});
        await nextTick();
        expect(tile.get("[role='group']").attributes("aria-invalid")).toBe("true");
        expect(tile.html()).not.toContain("status-danger");
        const plain = mount(CheckboxGroup, {props: {options: OPTIONS, invalid: true}});
        await nextTick();
        expect(plain.html()).toContain("status-danger");
    });
});
