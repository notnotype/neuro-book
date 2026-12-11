/** 触控档（`size="touch"`，各组件同名 `.md`）：点按区 44px，带文字的控件字号不小于 16px；缺省档的类名不受影响。 */
import {mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";
import {nextTick} from "vue";

import SegmentedControl from "../controls/SegmentedControl.vue";
import Select from "../popup/Select.vue";
import ColorSwatches from "./ColorSwatches.vue";
import Input from "./Input.vue";
import Textarea from "./Textarea.vue";

const mounted: Array<{unmount(): void}> = [];
afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
    document.body.innerHTML = "";
});

const TOUCH_TEXT = "text-[length:max(16px,var(--text-lg))]";

function render<T>(component: T, props: Record<string, unknown>): HTMLElement {
    const wrapper = mount(component as never, {attachTo: document.body, props: props as never});
    mounted.push(wrapper);
    return wrapper.element as HTMLElement;
}

describe("触控档", () => {
    it("Input、Textarea、Select 高 44px、字号不小于 16px；不给 size 时仍是 md", () => {
        const input = render(Input, {size: "touch"});
        expect([...input.classList]).toEqual(expect.arrayContaining(["h-[44px]", TOUCH_TEXT]));
        const textarea = render(Textarea, {size: "touch"});
        expect([...textarea.classList]).toEqual(expect.arrayContaining(["min-h-[44px]", TOUCH_TEXT]));
        render(Select, {size: "touch", options: [{label: "左", value: "left"}], modelValue: "left"});
        const trigger = document.querySelector<HTMLElement>("[role='combobox']")!;
        expect([...trigger.classList]).toEqual(expect.arrayContaining(["h-[44px]", TOUCH_TEXT]));

        for (const element of [render(Input, {}), render(Textarea, {})]) {
            expect([...element.classList]).not.toContain(TOUCH_TEXT);
            expect([...element.classList]).toContain("text-[length:var(--text-sm)]");
        }
    });

    it("Input 的清空按钮在触控档仍清空，点按区宽 44px", async () => {
        const wrapper = mount(Input, {props: {size: "touch", clearable: true, modelValue: "书名"}});
        mounted.push(wrapper);
        const clear = wrapper.get("button");
        expect(clear.classes()).toContain("w-[44px]");
        await clear.trigger("click");
        expect(wrapper.emitted("update:modelValue")).toEqual([[""]]);
    });

    it("Select 展开的列表行高 44px", async () => {
        render(Select, {size: "touch", options: [{label: "左", value: "left"}, {label: "右", value: "right"}], modelValue: "left"});
        document.querySelector<HTMLElement>("[role='combobox']")!.dispatchEvent(new KeyboardEvent("keydown", {key: "Enter", bubbles: true}));
        await nextTick();
        await nextTick();
        const list = document.querySelector<HTMLElement>(".nb-ui-menu-surface")!;
        expect(list.style.getPropertyValue("--menu-item-h")).toBe("44px");
    });

    it("SegmentedControl 与 ColorSwatches 接受 touch，选择照常", async () => {
        const segmented = mount(SegmentedControl, {props: {size: "touch", modelValue: "left", options: [{label: "左", value: "left"}, {label: "右", value: "right"}]}});
        mounted.push(segmented);
        const segments = segmented.findAll("[role='radio']");
        expect(segments[0]!.classes()).toContain("h-[calc(44px-4px-var(--border-w)*2)]");
        await segments[1]!.trigger("click");
        expect(segmented.emitted("update:modelValue")).toEqual([["right"]]);

        const swatches = mount(ColorSwatches, {attachTo: document.body, props: {size: "touch", modelValue: null, colors: ["#aa0000"]}});
        mounted.push(swatches);
        expect(swatches.get("[data-color-swatches]").classes()).toContain("nb-swatches--touch");
    });
});

describe("Select 的 width", () => {
    it("给了就定在触发器上，不给时没有行内宽度", () => {
        const options = [{label: "左", value: "left"}];
        render(Select, {options, modelValue: "left", width: 92});
        render(Select, {options, modelValue: "left", width: "12rem"});
        render(Select, {options, modelValue: "left"});
        expect([...document.querySelectorAll<HTMLElement>("[role='combobox']")].map((trigger) => trigger.style.width)).toEqual(["92px", "12rem", ""]);
    });
});
