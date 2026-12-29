/**
 * ModelEditDialog（同名 .md）的压缩触发点（docs/specs/models/service.md 输出 17）：模型自己的配置盖过全局设置；
 * 不改就不写，改了写新的形状；百分比不能超过 100。缺上下文窗口的模型打开时焦点在窗口字段（settings-pages.md 输出 22）。
 */

import type {ModelRow} from "@notnotype/nb-models/contract";
import {NumberInput, Select} from "@notnotype/nb-ui/components";
import {flushPromises, mount} from "@vue/test-utils";
import type {VueWrapper} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {provideText, testTextPort} from "nbook/shared/testing/text-port";

import {MODELS_TEXT_NAMESPACE} from "../../shared/text";
import {modelsCatalogs} from "../text";
import ModelEditDialog from "./ModelEditDialog.vue";

const global = {provide: provideText(testTextPort("zh-CN", {[MODELS_TEXT_NAMESPACE]: modelsCatalogs}))};
const mounted: VueWrapper[] = [];
afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
    document.body.innerHTML = "";
});

const model = (patch: Partial<ModelRow> = {}): ModelRow => ({id: "m", name: "m", group: "g", enabled: true, origin: "manual", kind: "chat", contextWindow: 200_000, maxOutput: null, vision: false, reasoning: false, efforts: [], thinking: {kind: "none"}, compaction: null, price: null, headers: {}, status: "ok", usable: true, unlisted: false, overridden: [], source: null, ...patch});

async function open(snapshot: ModelRow) {
    const wrapper = mount(ModelEditDialog, {global, props: {open: true, model: snapshot}, attachTo: document.body});
    mounted.push(wrapper);
    await flushPromises();
    return wrapper;
}

/** 触发点的那个 Select 是对话框里的最后一个（别的 Select 都不在这个窗口里，这里只有它）。 */
const modeSelect = (wrapper: VueWrapper) => wrapper.findAllComponents(Select).at(-1)!;
const valueInput = (wrapper: VueWrapper) => wrapper.findAllComponents(NumberInput).find((input) => input.attributes("data-field") === "compactValue" || input.html().includes('data-field="compactValue"'));

async function save(wrapper: VueWrapper): Promise<void> {
    const button = [...document.body.querySelectorAll<HTMLButtonElement>("button")].find((item) => item.textContent?.trim() === "保存");
    if (button === undefined) throw new Error("没有保存按钮");
    button.click();
    await flushPromises();
}

describe("触发点", () => {
    it("默认跟随全局：不显示数值框，保存的配置里没有 compaction", async () => {
        const wrapper = await open(model());
        expect(modeSelect(wrapper).props("modelValue")).toBe("follow");
        expect(valueInput(wrapper)).toBeUndefined();
        await save(wrapper);
        const saved = wrapper.emitted("save")!.at(-1)![0] as Record<string, unknown>;
        expect(saved).not.toHaveProperty("compaction");
        expect(saved).not.toHaveProperty("compactAt");
    });

    it("选百分比并填 50：保存新的形状；旧配置的固定触发点打开时就是“固定的 token 数”，值带进来", async () => {
        const wrapper = await open(model());
        await modeSelect(wrapper).vm.$emit("update:modelValue", "percent");
        await flushPromises();
        valueInput(wrapper)!.vm.$emit("update:modelValue", "50");
        await flushPromises();
        await save(wrapper);
        expect((wrapper.emitted("save")!.at(-1)![0] as {compaction: unknown}).compaction).toEqual({mode: "percent", value: 50});

        const old = await open(model({compaction: {mode: "tokens", value: 40_000}}));
        expect(modeSelect(old).props("modelValue")).toBe("tokens");
        expect(valueInput(old)!.props("modelValue")).toBe("40000");
    });

    it("百分比超过 100 不能保存；预留量的基数可以留空", async () => {
        const wrapper = await open(model());
        await modeSelect(wrapper).vm.$emit("update:modelValue", "percent");
        await flushPromises();
        valueInput(wrapper)!.vm.$emit("update:modelValue", "150");
        await flushPromises();
        await save(wrapper);
        expect(wrapper.emitted("save")).toBeUndefined();
        expect(document.body.textContent).toContain("要是 1 到 100 的整数");

        await modeSelect(wrapper).vm.$emit("update:modelValue", "reserve");
        valueInput(wrapper)!.vm.$emit("update:modelValue", "");
        await flushPromises();
        await save(wrapper);
        expect((wrapper.emitted("save")!.at(-1)![0] as {compaction: unknown}).compaction).toEqual({mode: "reserve"});
    });

    it("固定的 token 数必填；换模式时清掉上一种模式的数值，不让 80（百分比）当成 80 token 保存", async () => {
        const wrapper = await open(model());
        await modeSelect(wrapper).vm.$emit("update:modelValue", "percent");
        await flushPromises();
        valueInput(wrapper)!.vm.$emit("update:modelValue", "80");
        await flushPromises();
        await modeSelect(wrapper).vm.$emit("update:modelValue", "tokens");
        await flushPromises();
        expect(valueInput(wrapper)!.props("modelValue")).toBe("");
        await save(wrapper);
        expect(wrapper.emitted("save")).toBeUndefined();
        expect(document.body.textContent).toContain("要是正整数");
    });
});

describe("来源模型的覆盖", () => {
    const edited = model({
        id: "deepseek-pro", name: "自己起的名字", origin: "source", maxOutput: 777, vision: true, price: [9, 9, 0, 0],
        overridden: ["name", "maxOutput", "vision", "price"],
        source: {name: "DeepSeek Pro", contextWindow: 200_000, maxOutput: 16_384, vision: false, reasoning: false, price: [0.55, 2.19, 0.14, 0]},
    });

    it("改过的字段旁有“恢复来源值”：点了表单换成来源值、按钮消失，保存交出的就是来源值（服务端据此不再存覆盖）", async () => {
        const wrapper = await open(edited);
        const restorable = () => [...document.body.querySelectorAll("[data-restore]")].map((button) => button.getAttribute("data-restore"));
        expect(restorable()).toEqual(["name", "maxOutput", "vision", "price"]);
        for (const field of ["name", "maxOutput", "vision", "price"]) document.body.querySelector<HTMLButtonElement>(`[data-restore="${field}"]`)!.click();
        await flushPromises();
        expect(restorable()).toEqual([]);
        expect(document.body.querySelector<HTMLInputElement>("[data-field='name'] input, input[data-field='name']")!.value).toBe("DeepSeek Pro");
        await save(wrapper);
        expect(wrapper.emitted("save")!.at(-1)![0]).toMatchObject({id: "deepseek-pro", name: "DeepSeek Pro", maxOutput: 16_384, vision: false, price: [0.55, 2.19, 0.14, 0]});
    });

    it("S-03：订阅登录模型编辑窗口不显示美元单价输入框，改写“订阅包含”且保存照常", async () => {
        const subModel = model({id: "gpt-5", name: "GPT-5", origin: "source", contextWindow: 400_000, price: [2.5, 10, 0, 0]});
        const wrapper = mount(ModelEditDialog, {global, props: {open: true, model: subModel, includedInPlan: true}, attachTo: document.body});
        mounted.push(wrapper);
        await flushPromises();
        expect(document.body.querySelector("[data-price-included]")?.textContent).toContain("订阅包含");
        expect(document.body.querySelectorAll("[data-price-field]")).toHaveLength(0);
        await save(wrapper);
        expect(wrapper.emitted("save")).toHaveLength(1);
    });

    it("没有改过的字段、手加的模型都没有“恢复来源值”", async () => {
        await open(model({origin: "manual"}));
        expect(document.body.querySelectorAll("[data-restore]").length).toBe(0);
    });
});

describe("没保存的改动", () => {
    const closeButton = (): HTMLButtonElement => document.body.querySelector<HTMLButtonElement>("button[aria-label='关闭']")!;
    const discardConfirm = (): HTMLElement | null => document.body.querySelector<HTMLElement>("[role=alertdialog]");
    const confirmButton = (label: string): HTMLButtonElement => [...discardConfirm()!.querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent?.trim() === label)!;

    it("没改过就关：不问；改过再关：先问，“继续编辑”不关，“放弃”才关", async () => {
        const untouched = await open(model());
        closeButton().click();
        await flushPromises();
        expect(discardConfirm()).toBeNull();
        expect(untouched.emitted("update:open")).toEqual([[false]]);
        untouched.unmount();
        mounted.pop();
        document.body.innerHTML = "";

        const wrapper = await open(model());
        const name = document.body.querySelector<HTMLInputElement>("[data-field='name'] input, input[data-field='name']")!;
        name.value = "改了名";
        name.dispatchEvent(new Event("input", {bubbles: true}));
        await flushPromises();
        closeButton().click();
        await waitUntil("出现放弃确认", () => discardConfirm() !== null);
        expect(discardConfirm()!.textContent).toContain("放弃没保存的修改？");
        expect(wrapper.emitted("update:open")).toBeUndefined();

        confirmButton("继续编辑").click();
        await waitUntil("确认收起", () => discardConfirm() === null);
        expect(wrapper.emitted("update:open")).toBeUndefined();

        closeButton().click();
        await waitUntil("再次出现放弃确认", () => discardConfirm() !== null);
        confirmButton("放弃").click();
        await flushPromises();
        expect(wrapper.emitted("update:open")).toEqual([[false]]);
    });

    it("改了又改回原值：不算有改动，直接关", async () => {
        const wrapper = await open(model());
        const name = document.body.querySelector<HTMLInputElement>("[data-field='name'] input, input[data-field='name']")!;
        name.value = "临时";
        name.dispatchEvent(new Event("input", {bubbles: true}));
        await flushPromises();
        // 与原模型同名时表单里的名称是空的（名称只在改过时才写）。
        name.value = "";
        name.dispatchEvent(new Event("input", {bubbles: true}));
        await flushPromises();
        closeButton().click();
        await flushPromises();
        expect(discardConfirm()).toBeNull();
        expect(wrapper.emitted("update:open")).toEqual([[false]]);
    });
});

const onWindowField = (): boolean => document.activeElement?.matches("input[data-field='contextWindow']") === true || document.activeElement?.closest("[data-field='contextWindow']") != null;

describe("初始焦点", () => {
    it("缺上下文窗口的模型：打开时焦点在“上下文窗口”字段", async () => {
        await open(model({contextWindow: null, status: "incomplete", usable: false, enabled: false}));
        await waitUntil("焦点在上下文窗口", onWindowField, {timeoutMs: 5_000});
    });

    it("有窗口的模型：焦点进了窗口，但不在“上下文窗口”字段", async () => {
        await open(model());
        await waitUntil("焦点进了窗口", () => document.activeElement !== document.body, {timeoutMs: 5_000});
        expect(onWindowField()).toBe(false);
    });
});
