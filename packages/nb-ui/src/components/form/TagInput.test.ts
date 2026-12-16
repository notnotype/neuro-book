/**
 * 一组短文字的输入（同名 .md 的“交互”）：经末尾输入的按键与输入事件加项，经 × 与退格删项；值去空白、去重，空的不加。
 * 换行与小块的样子在 Lab 的场景里看。
 */

import {flushPromises, mount, type VueWrapper} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";

import TagInput from "./TagInput.vue";

const mounted: VueWrapper[] = [];
afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
    document.body.innerHTML = "";
});

/** 受控挂载：像真实的父组件一样把发出的值写回 `modelValue`。 */
async function mountTags(props: Record<string, unknown> = {}): Promise<VueWrapper> {
    const wrapper: VueWrapper = mount(TagInput, {
        props: {modelValue: ["青石镇"], ...props, "onUpdate:modelValue": (value: string[]) => wrapper.setProps({modelValue: value})},
        attachTo: document.body,
    });
    mounted.push(wrapper);
    await flushPromises();
    return wrapper;
}

const field = (wrapper: VueWrapper) => wrapper.get("input");
const items = (wrapper: VueWrapper) => wrapper.findAll("[data-reka-collection-item]").map((item) => item.text());
const emitted = (wrapper: VueWrapper) => (wrapper.emitted("update:modelValue") ?? []).map(([value]) => value);

async function typeAndEnter(wrapper: VueWrapper, text: string): Promise<void> {
    (field(wrapper).element as HTMLInputElement).value = text;
    await field(wrapper).trigger("input");
    await field(wrapper).trigger("keydown", {key: "Enter"});
    await flushPromises();
}

/** 像键盘那样一个字一个字打：分隔符在 `input` 事件的 `data` 里。 */
async function typeChars(wrapper: VueWrapper, text: string): Promise<void> {
    const element = field(wrapper).element as HTMLInputElement;
    for (const char of text) {
        element.value += char;
        await field(wrapper).trigger("input", {data: char});
    }
    await flushPromises();
}

const CAST = ["星瑾", "星瑕", "彗", "旧部下"];
const optionTexts = () => [...document.querySelectorAll<HTMLElement>("[role='option']")].map((option) => option.textContent?.trim());
const highlighted = () => document.querySelector<HTMLElement>("[role='option'][data-highlighted]")?.textContent?.trim();

async function typeText(wrapper: VueWrapper, text: string): Promise<void> {
    (field(wrapper).element as HTMLInputElement).value = text;
    await field(wrapper).trigger("input");
    await flushPromises();
}

async function key(wrapper: VueWrapper, name: string): Promise<KeyboardEvent> {
    const event = new KeyboardEvent("keydown", {key: name, bubbles: true, cancelable: true});
    field(wrapper).element.dispatchEvent(event);
    await flushPromises();
    return event;
}

describe("TagInput 的候选", () => {
    it("打字时列出包含这段字的候选，已加的不列；不默认高亮，回车照旧把打的字加成一项", async () => {
        const wrapper = await mountTags({modelValue: ["星瑾"], suggestions: CAST});
        expect(field(wrapper).attributes("role")).toBe("combobox");
        expect(field(wrapper).attributes("aria-expanded")).toBe("false");

        await typeText(wrapper, "星");
        expect(optionTexts()).toEqual(["星瑕"]);
        expect(field(wrapper).attributes("aria-expanded")).toBe("true");
        expect(highlighted()).toBeUndefined();

        await key(wrapper, "Enter");
        expect(emitted(wrapper)).toEqual([["星瑾", "星"]]);
        expect(optionTexts()).toEqual([]);
    });

    it("下键高亮第一项、回车加它而不是打的字；列表留着接着选，Escape 收起且不冒到外面", async () => {
        const wrapper = await mountTags({modelValue: [], suggestions: CAST});
        await typeText(wrapper, "星");
        await key(wrapper, "ArrowDown");
        expect(highlighted()).toBe("星瑾");
        expect(field(wrapper).attributes("aria-activedescendant")).toBe(document.querySelector("[role='option'][data-highlighted]")?.id);

        // 选候选的回车与收列表的 Escape 都不冒到外面：外面的表单、窗口不把它们当成提交或关闭。
        let escaped = 0;
        document.body.addEventListener("keydown", () => (escaped += 1));
        await key(wrapper, "Enter");
        expect(escaped).toBe(0);
        expect(emitted(wrapper)).toEqual([["星瑾"]]);
        expect((field(wrapper).element as HTMLInputElement).value).toBe("");
        expect(optionTexts()).toEqual(["星瑕", "彗", "旧部下"]);

        const event = await key(wrapper, "Escape");
        expect(event.defaultPrevented).toBe(true);
        expect(escaped).toBe(0);
        expect(optionTexts()).toEqual([]);
        expect(field(wrapper).attributes("aria-expanded")).toBe("false");
    });

    it("末尾的箭头：按下不让输入失焦，列出全部候选；点一项加进去", async () => {
        const wrapper = await mountTags({modelValue: ["彗"], suggestions: CAST});
        (field(wrapper).element as HTMLInputElement).focus();
        const toggle = wrapper.get("[data-nb-tag-input-toggle]");
        const press = new MouseEvent("mousedown", {bubbles: true, cancelable: true});
        toggle.element.dispatchEvent(press);
        await flushPromises();
        expect(press.defaultPrevented).toBe(true);
        expect(document.activeElement).toBe(field(wrapper).element);
        expect(optionTexts()).toEqual(["星瑾", "星瑕", "旧部下"]);

        document.querySelectorAll<HTMLElement>("[role='option']")[2]!.click();
        await flushPromises();
        expect(emitted(wrapper)).toEqual([["彗", "旧部下"]]);
    });

    it("候选都加了以后不显示箭头；删掉一项、又有能加的，箭头回来", async () => {
        const wrapper = await mountTags({modelValue: [...CAST], suggestions: CAST});
        expect(wrapper.find("[data-nb-tag-input-toggle]").exists()).toBe(false);
        await wrapper.setProps({modelValue: CAST.slice(1)});
        await flushPromises();
        expect(wrapper.find("[data-nb-tag-input-toggle]").exists()).toBe(true);
    });

    it("没给候选、只读或停用时没有箭头与列表，末尾的输入不是 combobox", async () => {
        const plain = await mountTags();
        expect(plain.find("[data-nb-tag-input-toggle]").exists()).toBe(false);
        expect(field(plain).attributes("role")).toBeUndefined();
        const disabled = await mountTags({suggestions: CAST, disabled: true});
        expect(disabled.find("[data-nb-tag-input-toggle]").exists()).toBe(false);
    });
});

describe("TagInput", () => {
    it("回车加一项，值去掉首尾空白", async () => {
        const wrapper = await mountTags();
        await typeAndEnter(wrapper, "  北山 ");
        expect(emitted(wrapper)).toEqual([["青石镇", "北山"]]);
        expect(items(wrapper)).toEqual(["青石镇", "北山"]);
        expect((field(wrapper).element as HTMLInputElement).value).toBe("");
    });

    it("打出半角逗号、全角逗号或顿号就加一项", async () => {
        const wrapper = await mountTags({modelValue: []});
        await typeChars(wrapper, "渡口，");
        await typeChars(wrapper, "客栈、");
        await typeChars(wrapper, "inn,");
        expect(items(wrapper)).toEqual(["渡口", "客栈", "inn"]);
    });

    it("空白的与已有的不加，列表不变", async () => {
        const wrapper = await mountTags();
        await typeAndEnter(wrapper, "   ");
        await typeAndEnter(wrapper, "青石镇");
        expect(emitted(wrapper)).toEqual([]);
        expect(items(wrapper)).toEqual(["青石镇"]);
    });

    it("粘贴含分隔符的文字拆成几项，空段丢掉", async () => {
        const wrapper = await mountTags({modelValue: []});
        const paste = new Event("paste", {bubbles: true, cancelable: true});
        Object.defineProperty(paste, "clipboardData", {value: {getData: () => "北山,,渡口、 客栈 "}});
        field(wrapper).element.dispatchEvent(paste);
        await flushPromises();
        expect(items(wrapper)).toEqual(["北山", "渡口", "客栈"]);
    });

    it("点 × 删掉这一项；输入为空时退格先选中最后一项、再按一次删掉", async () => {
        const wrapper = await mountTags({modelValue: ["青石镇", "北山", "渡口"]});
        await wrapper.get("button[aria-label='移除 北山']").trigger("click");
        await flushPromises();
        expect(items(wrapper)).toEqual(["青石镇", "渡口"]);
        await field(wrapper).trigger("keydown", {key: "Backspace"});
        expect(items(wrapper)).toEqual(["青石镇", "渡口"]);
        await field(wrapper).trigger("keydown", {key: "Backspace"});
        await flushPromises();
        expect(items(wrapper)).toEqual(["青石镇"]);
    });

    it("只读：没有末尾的输入与 ×，各项照样显示", async () => {
        const wrapper = await mountTags({modelValue: ["青石镇", "北山"], readonly: true});
        expect(wrapper.find("input").exists()).toBe(false);
        expect(wrapper.find("button").exists()).toBe(false);
        expect(items(wrapper)).toEqual(["青石镇", "北山"]);
    });

    it("读屏属性落在末尾的输入上", async () => {
        const wrapper = await mountTags({"aria-label": "地点"});
        expect(field(wrapper).attributes("aria-label")).toBe("地点");
    });
});

describe("TagInput 项的分类色", () => {
    it("列到的项按分类色上底与字色，没列到的仍是缺省的灰", async () => {
        const wrapper = await mountTags({modelValue: ["林雪", "钟表铺"], itemColors: {"林雪": "#79519a"}});
        const [colored, plain] = wrapper.findAll("[data-reka-collection-item]");
        expect(colored!.attributes("style")).toContain("#79519a");
        expect(plain!.attributes("style")).toBeUndefined();
    });
});
