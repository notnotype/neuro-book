import {flushPromises, mount} from "@vue/test-utils";
import {nextTick} from "vue";
import {afterEach, describe, expect, it} from "vitest";

import Select from "./Select.vue";

const WITH_EMPTY = [
    {label: "不限", value: ""},
    {label: "第 1 章", value: "ch-1"},
    {label: "第 2 章", value: "ch-2"},
];

afterEach(() => {
    document.body.innerHTML = "";
});

async function open(wrapper: ReturnType<typeof mount>): Promise<void> {
    await wrapper.get("[role='combobox']").trigger("keydown", {key: "Enter"});
    await nextTick();
    await nextTick();
}

/** 键盘选：聚焦那一项按 Enter（happy-dom 里 reka 的指针选择路径不完整，键盘路径是同一个 `handleSelect`）。 */
async function choose(label: string): Promise<void> {
    const option = [...document.querySelectorAll<HTMLElement>("[role='option']")].find((item) => item.textContent?.includes(label));
    if (option === undefined) throw new Error(`没有选项「${label}」`);
    option.focus();
    option.dispatchEvent(new KeyboardEvent("keydown", {key: "Enter", bubbles: true, cancelable: true}));
    await nextTick();
    await nextTick();
}

describe("Select 值为空字符串的选项", () => {
    it("modelValue 为空且有空值选项时，触发器显示它的名称而不是占位", () => {
        const wrapper = mount(Select, {props: {modelValue: "", options: WITH_EMPTY, placeholder: "选一章"}});
        expect(wrapper.text()).toContain("不限");
        expect(wrapper.text()).not.toContain("选一章");
    });

    it("没有空值选项时，空值仍显示占位", () => {
        const wrapper = mount(Select, {props: {modelValue: "", options: WITH_EMPTY.slice(1), placeholder: "选一章"}});
        expect(wrapper.text()).toContain("选一章");
    });

    it("打开不抛错，选“不限”发出空字符串，选别的发出它的值", async () => {
        const wrapper = mount(Select, {props: {modelValue: "ch-1", options: WITH_EMPTY}, attachTo: document.body});
        await open(wrapper);
        const labels = [...document.querySelectorAll("[role='option']")].map((item) => item.textContent?.trim());
        expect(labels).toEqual(["不限", "第 1 章", "第 2 章"]);
        await choose("不限");
        expect(wrapper.emitted("update:modelValue")?.at(-1)).toEqual([""]);
        wrapper.unmount();
    });

    it("选别的发出它的值", async () => {
        const wrapper = mount(Select, {props: {modelValue: "", options: WITH_EMPTY}, attachTo: document.body});
        await open(wrapper);
        await choose("第 2 章");
        expect(wrapper.emitted("update:modelValue")?.at(-1)).toEqual(["ch-2"]);
        wrapper.unmount();
    });

    it("给了 name 时表单提交的是真实的值，不是占位值", async () => {
        const form = document.createElement("form");
        document.body.append(form);
        const wrapper = mount(Select, {props: {modelValue: "", name: "from", options: WITH_EMPTY}, attachTo: form});
        expect(new FormData(form).get("from")).toBe("");
        await wrapper.setProps({modelValue: "ch-2"});
        expect(new FormData(form).get("from")).toBe("ch-2");
        wrapper.unmount();
    });

    it("没有空值选项时 name 仍交给 reka，不另画隐藏输入框", () => {
        const wrapper = mount(Select, {props: {modelValue: "ch-1", name: "from", options: WITH_EMPTY.slice(1)}, attachTo: document.body});
        expect(wrapper.find("input[type='hidden']").exists()).toBe(false);
        wrapper.unmount();
    });
});

describe("Select 禁用", () => {
    it("有空值选项、给了 name 时，禁用的下拉框不提交", () => {
        const wrapper = mount(Select, {props: {modelValue: "ch-1", options: WITH_EMPTY, name: "from", disabled: true}, attachTo: document.body});
        expect(document.querySelector<HTMLInputElement>("input[type='hidden'][name='from']")!.disabled).toBe(true);
        wrapper.unmount();
    });
});

describe("Select 只读", () => {
    it("关着的触发器上按字母键不改值", async () => {
        const wrapper = mount(Select, {props: {modelValue: "zh", readonly: true, options: [{value: "zh", label: "简体中文"}, {value: "en", label: "English"}]}, attachTo: document.body});
        await flushPromises();
        await wrapper.get('[role="combobox"]').trigger("keydown", {key: "E"});
        await flushPromises();
        expect(wrapper.emitted("update:modelValue")).toBeUndefined();
    });
});

describe("Select variant=inline", () => {
    it("没有外框与控件底，不挂字段控件的类", () => {
        const wrapper = mount(Select, {props: {modelValue: "ch-1", options: WITH_EMPTY, variant: "inline"}});
        const trigger = wrapper.get("[role='combobox']");
        expect(trigger.classes()).not.toContain("nb-ui-control");
        expect(trigger.classes()).not.toContain("w-full");
        expect(trigger.classes()).toContain("border-0");
    });

    it("size 与 invalid 不改外观：invalid 只写 aria-invalid", () => {
        const wrapper = mount(Select, {props: {modelValue: "ch-1", options: WITH_EMPTY, variant: "inline", size: "touch", invalid: true}});
        const trigger = wrapper.get("[role='combobox']");
        expect(trigger.attributes("aria-invalid")).toBe("true");
        expect(trigger.classes()).not.toContain("nb-ui-control-invalid");
        expect(trigger.classes().filter((name) => name.startsWith("h-[44px]"))).toEqual([]);
    });

    it("列表宽度至少 10rem，不夹成触发器那几十像素", async () => {
        const wrapper = mount(Select, {props: {modelValue: "ch-1", options: WITH_EMPTY, variant: "inline"}, attachTo: document.body});
        await open(wrapper);
        const surface = document.querySelector<HTMLElement>(".nb-ui-menu-surface");
        expect(surface?.style.minWidth).toContain("10rem");
        wrapper.unmount();
    });

    it("缺省的 field 外观不变", () => {
        const wrapper = mount(Select, {props: {modelValue: "ch-1", options: WITH_EMPTY}});
        const trigger = wrapper.get("[role='combobox']");
        expect(trigger.classes()).toContain("nb-ui-control");
        expect(trigger.classes()).toContain("w-full");
    });
});
