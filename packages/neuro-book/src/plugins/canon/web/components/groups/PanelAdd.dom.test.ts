/**
 * PanelAdd（同名 .md，docs/specs/canon/author-ui.md 输出 14）：菜单列什么、带单位的预设填进自己写的一栏、自己写的一项发出什么。
 */

import {flushPromises, mount, type VueWrapper} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";
import {nextTick} from "vue";

import {provideText, testTextPort} from "nbook/shared/testing/text-port";

import {canonCatalogs} from "../../text";
import PanelAdd from "./PanelAdd.vue";

const port = testTextPort("zh-CN", {"nbook.canon": canonCatalogs});
const mounted: VueWrapper[] = [];
afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
});

const body = (): HTMLElement => document.body;
const typeInto = (input: HTMLInputElement, value: string): void => {
    input.value = value;
    input.dispatchEvent(new Event("input", {bubbles: true}));
};

function open(props: Record<string, unknown> = {}): VueWrapper {
    const wrapper = mount(PanelAdd, {props: {presets: [{id: "体力", label: "体力", withCap: true}, {id: "金钱", label: "金钱", withCap: false, unit: "元"}], removed: [{id: "回溯", label: "回溯"}], caps: [{id: "魔力", label: "魔力"}], open: true, ...props}, global: {provide: provideText(port)}, attachTo: document.body});
    mounted.push(wrapper);
    return wrapper;
}

describe("PanelAdd", () => {
    it("写不了时“添加数值”不可用、悬停写原因", () => {
        const wrapper = mount(PanelAdd, {props: {presets: [], editReason: "先不算计划"}, global: {provide: provideText(port)}});
        mounted.push(wrapper);
        expect(wrapper.get("[data-add-number]").attributes("disabled")).toBeDefined();
        expect(wrapper.get("[data-add-number]").attributes("title")).toBe("先不算计划");
    });

    it("成对的预设写“含上限”，点了发 add-preset；去掉过的写“恢复”；带单位的预设不发事件，名字与单位填进下面一栏", async () => {
        const wrapper = open();
        // 气泡第一次打开时内容要等分块加载，不止一拍。
        await flushPromises();
        const preset = body().querySelector<HTMLButtonElement>("[data-preset='体力']")!;
        expect(preset.textContent?.replace(/\s+/gu, "")).toBe("体力含上限");
        preset.click();
        expect(wrapper.emitted("add-preset")).toEqual([["体力"]]);
        expect(body().querySelector("[data-restore='回溯']")?.textContent?.trim()).toBe("恢复“回溯”");
        body().querySelector<HTMLButtonElement>("[data-preset='金钱']")!.click();
        await nextTick();
        expect(wrapper.emitted("add-preset")).toHaveLength(1);
        expect(body().querySelector<HTMLInputElement>("[data-own-name] input, input[data-own-name]")!.value).toBe("金钱");
        expect(body().querySelector<HTMLInputElement>("[data-own-unit] input, input[data-own-unit]")!.value).toBe("元");
    });

    it("自己写一项：名字空着时“添加”不可用；回车发出名字、单位与上限（缺省没有上限）；关上以后再开是空的", async () => {
        const wrapper = open();
        // 气泡第一次打开时内容要等分块加载，不止一拍。
        await flushPromises();
        const name = body().querySelector<HTMLInputElement>("[data-own-name] input, input[data-own-name]")!;
        const submit = [...body().querySelectorAll<HTMLButtonElement>("[data-own-number] button[type='submit']")][0]!;
        expect(submit.disabled).toBe(true);
        typeInto(name, " 好感度 ");
        typeInto(body().querySelector<HTMLInputElement>("[data-own-unit] input, input[data-own-unit]")!, "点");
        await nextTick();
        body().querySelector<HTMLFormElement>("[data-own-number]")!.dispatchEvent(new Event("submit", {bubbles: true, cancelable: true}));
        expect(wrapper.emitted("add-own")).toEqual([[{label: "好感度", unit: "点", cap: {kind: "none"}}]]);
        // 上限选已有的一项：发出的是那一项的 id。
        wrapper.findComponent({name: "Select"}).vm.$emit("update:modelValue", "field:魔力");
        await nextTick();
        body().querySelector<HTMLFormElement>("[data-own-number]")!.dispatchEvent(new Event("submit", {bubbles: true, cancelable: true}));
        expect(wrapper.emitted("add-own")![1]).toEqual([{label: "好感度", unit: "点", cap: {kind: "field", id: "魔力"}}]);
        await wrapper.setProps({open: false});
        await wrapper.setProps({open: true});
        await nextTick();
        expect(body().querySelector<HTMLInputElement>("[data-own-name] input, input[data-own-name]")!.value).toBe("");
    });
});
