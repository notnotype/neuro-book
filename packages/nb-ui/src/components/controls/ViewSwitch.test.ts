import {mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";
import {h, nextTick} from "vue";

import Field from "../form/Field.vue";
import ViewSwitch from "./ViewSwitch.vue";

const OPTIONS = [
    {value: "tree", label: "目录树", iconClass: "i-lucide-folder-tree"},
    {value: "kind", label: "按分类", iconClass: "i-lucide-layers"},
    {value: "timeline", label: "时间线", iconClass: "i-lucide-clock", disabled: true},
    {value: "grid", label: "卡片", iconClass: "i-lucide-layout-grid", count: 8},
];

afterEach(() => {
    document.body.innerHTML = "";
});

describe("ViewSwitch", () => {
    it("点击切换看法、选中态无底槽单独浮起，且不响应禁用项", async () => {
        const wrapper = mount(ViewSwitch, {
            props: {modelValue: "tree", options: OPTIONS, ariaLabel: "视图方式"},
        });
        const group = wrapper.get("[role='radiogroup']");
        expect(group.attributes("aria-label")).toBe("视图方式");
        expect(group.classes()).not.toContain("nb-ui-trough");

        const radios = wrapper.findAll("[role='radio']");
        expect(radios).toHaveLength(4);
        expect(radios[0]!.attributes("aria-checked")).toBe("true");
        expect(radios[0]!.classes()).toContain("nb-ui-plate");
        expect(radios[1]!.classes()).not.toContain("nb-ui-plate");
        // 零跳动占位结构存在，计数使用等宽数字与同量级最小宽度。
        expect(radios[0]!.find(".nb-ui-bold-stable").attributes("data-label")).toBe("目录树");
        expect(radios[3]!.text()).toContain("8");
        expect(radios[3]!.find(".tabular-nums").attributes("style")).toContain("min-width: 2ch");

        await radios[1]!.trigger("click");
        expect(wrapper.emitted("update:modelValue")).toEqual([["kind"]]);

        await radios[2]!.trigger("click");
        expect(wrapper.emitted("update:modelValue")).toHaveLength(1);
    });

    it("键盘左右键、Home、End 在启用项间循环切换并同步聚焦，跳过禁用项", async () => {
        const wrapper = mount(ViewSwitch, {
            props: {modelValue: "tree", options: OPTIONS, ariaLabel: "视图方式"},
            attachTo: document.body,
        });
        const radios = wrapper.findAll("[role='radio']");
        (radios[0]!.element as HTMLElement).focus();

        await radios[0]!.trigger("keydown", {key: "ArrowRight"});
        await nextTick();
        expect(wrapper.emitted("update:modelValue")?.[0]).toEqual(["kind"]);
        expect(document.activeElement).toBe(radios[1]!.element);

        await wrapper.setProps({modelValue: "kind"});
        await radios[1]!.trigger("keydown", {key: "ArrowRight"});
        await nextTick();
        // 跳过被禁用的 timeline，直接落到 grid。
        expect(wrapper.emitted("update:modelValue")?.[1]).toEqual(["grid"]);
        expect(document.activeElement).toBe(radios[3]!.element);

        await wrapper.setProps({modelValue: "grid"});
        await radios[3]!.trigger("keydown", {key: "Home"});
        await nextTick();
        expect(wrapper.emitted("update:modelValue")?.[2]).toEqual(["tree"]);
        expect(document.activeElement).toBe(radios[0]!.element);

        await wrapper.setProps({modelValue: "tree"});
        await radios[0]!.trigger("keydown", {key: "End"});
        await nextTick();
        expect(wrapper.emitted("update:modelValue")?.[3]).toEqual(["grid"]);
        expect(document.activeElement).toBe(radios[3]!.element);

        wrapper.unmount();
    });

    it("只读时方向键只移动焦点不改值；整组停用时无 Tab 停靠点", async () => {
        const wrapper = mount(ViewSwitch, {
            props: {modelValue: "tree", options: OPTIONS, readonly: true},
            attachTo: document.body,
        });
        expect(wrapper.get("[role='radiogroup']").attributes("aria-readonly")).toBe("true");
        const radios = wrapper.findAll("[role='radio']");
        (radios[0]!.element as HTMLElement).focus();
        await radios[1]!.trigger("click");
        await radios[0]!.trigger("keydown", {key: "ArrowRight"});
        await nextTick();
        expect(wrapper.emitted("update:modelValue")).toBeUndefined();
        expect(document.activeElement).toBe(radios[1]!.element);

        await wrapper.setProps({readonly: false, disabled: true});
        expect(wrapper.findAll("[role='radio']").every((item) => item.attributes("disabled") !== undefined && item.attributes("tabindex") === "-1")).toBe(true);
        wrapper.unmount();
    });

    it("未知值或指向禁用项时 Tab 停在第一个启用项；放入 Field 组形态时继承名字与描述", () => {
        const unknown = mount(ViewSwitch, {props: {modelValue: "missing", options: OPTIONS}});
        expect(unknown.findAll("[role='radio']").map((r) => r.attributes("tabindex"))).toEqual(["0", "-1", "-1", "-1"]);

        const fieldWrap = mount(Field, {
            props: {label: "排版方式", description: "切换查看结构", group: true},
            slots: {default: () => h(ViewSwitch, {options: OPTIONS.slice(0, 2), modelValue: "tree"})},
        });
        const group = fieldWrap.get("[role='radiogroup']");
        const labelId = group.attributes("aria-labelledby");
        expect(fieldWrap.element.querySelector(`[id="${labelId ?? ""}"]`)?.textContent?.trim()).toBe("排版方式");
        const descId = group.attributes("aria-describedby");
        expect(fieldWrap.element.querySelector(`[id="${descId ?? ""}"]`)?.textContent?.trim()).toBe("切换查看结构");
    });

    it("支持 option-prefix 插槽自定义前缀，且仅有图标时以 title 作可访问名称", () => {
        const wrapper = mount(ViewSwitch, {
            props: {
                modelValue: "a",
                options: [
                    {value: "a", iconClass: "i-lucide-list", title: "列表"},
                    {value: "b", iconClass: "i-lucide-layout-grid", title: "网格"},
                ],
            },
            slots: {
                "option-prefix": ({option, selected}: {option: {value: unknown}; selected: boolean}) =>
                    h("span", {"data-prefix": String(option.value), "data-selected": String(selected)}),
            },
        });
        const radios = wrapper.findAll("[role='radio']");
        expect(radios[0]!.attributes("aria-label")).toBe("列表");
        expect(radios[0]!.get("[data-prefix='a']").attributes("data-selected")).toBe("true");
        expect(radios[1]!.get("[data-prefix='b']").attributes("data-selected")).toBe("false");
    });
});
