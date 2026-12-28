import {mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";
import {h, nextTick} from "vue";

import ChoiceGroup from "./ChoiceGroup.vue";
import Field from "./Field.vue";

const OPTIONS = [
    {value: "light", label: "浅色", iconClass: "i-lucide-sun"},
    {value: "dark", label: "深色", iconClass: "i-lucide-moon"},
    {value: "system", label: "跟随系统", iconClass: "i-lucide-monitor"},
];

afterEach(() => {
    document.body.innerHTML = "";
});

describe("ChoiceGroup", () => {
    it("分开的小块无底槽：未选使用独立块样式、选中浮起带强调边，切换发出新值", async () => {
        const wrapper = mount(ChoiceGroup, {
            props: {modelValue: "light", options: OPTIONS, ariaLabel: "外观"},
        });
        const group = wrapper.get("[role='radiogroup']");
        expect(group.attributes("aria-label")).toBe("外观");
        expect(group.classes()).not.toContain("nb-ui-trough");

        const radios = wrapper.findAll("[role='radio']");
        expect(radios).toHaveLength(3);
        expect(radios[0]!.attributes("aria-checked")).toBe("true");
        expect(radios[0]!.classes()).toContain("nb-ui-plate-lift");
        expect(radios[1]!.classes()).toContain("nb-ui-choice-idle");
        expect(radios[0]!.find(".nb-ui-bold-stable").attributes("data-label")).toBe("浅色");

        await radios[2]!.trigger("click");
        expect(wrapper.emitted("update:modelValue")).toEqual([["system"]]);
    });

    it("键盘方向键、Home、End 循环切换并跳过禁用项", async () => {
        const options = [
            {value: "a", label: "甲"},
            {value: "b", label: "乙", disabled: true},
            {value: "c", label: "丙"},
        ];
        const wrapper = mount(ChoiceGroup, {
            props: {modelValue: "a", options},
            attachTo: document.body,
        });
        const radios = wrapper.findAll("[role='radio']");
        (radios[0]!.element as HTMLElement).focus();

        await radios[0]!.trigger("keydown", {key: "ArrowRight"});
        await nextTick();
        expect(wrapper.emitted("update:modelValue")?.[0]).toEqual(["c"]);
        expect(document.activeElement).toBe(radios[2]!.element);

        await wrapper.setProps({modelValue: "c"});
        await radios[2]!.trigger("keydown", {key: "Home"});
        await nextTick();
        expect(wrapper.emitted("update:modelValue")?.[1]).toEqual(["a"]);
        expect(document.activeElement).toBe(radios[0]!.element);

        await wrapper.setProps({modelValue: "a"});
        await radios[0]!.trigger("keydown", {key: "End"});
        await nextTick();
        expect(wrapper.emitted("update:modelValue")?.[2]).toEqual(["c"]);
        expect(document.activeElement).toBe(radios[2]!.element);

        wrapper.unmount();
    });

    it("接入 Field 组形态：继承 id、aria-labelledby、aria-describedby、required 与 invalid", () => {
        const wrapper = mount(Field, {
            props: {label: "界面明暗", description: "随时可以切换", error: "请选一项", required: true, group: true},
            slots: {default: () => h(ChoiceGroup, {options: OPTIONS, modelValue: "light"})},
        });
        const group = wrapper.get("[role='radiogroup']");
        const labelId = group.attributes("aria-labelledby");
        expect(wrapper.element.querySelector(`[id="${labelId ?? ""}"]`)?.textContent?.trim()).toContain("界面明暗");
        expect(group.attributes("aria-required")).toBe("true");
        expect(group.attributes("aria-invalid")).toBe("true");
        const described = (group.attributes("aria-describedby") ?? "").split(/\s+/u).filter(Boolean);
        expect(described.map((id) => wrapper.element.querySelector(`[id="${id}"]`)?.textContent ?? "").join(" ")).toContain("随时可以切换");
        expect(wrapper.findAll("[role='radio']").every((item) => item.classes().join(" ").includes("--status-danger"))).toBe(true);
    });

    it("支持 touch 44px 档与 option-prefix 插槽", () => {
        const wrapper = mount(ChoiceGroup, {
            props: {modelValue: "dark", options: OPTIONS, size: "touch"},
            slots: {
                "option-prefix": ({option}: {option: {value: unknown}}) => h("span", {"data-swatch": String(option.value)}),
            },
        });
        const radios = wrapper.findAll("[role='radio']");
        expect(radios[0]!.classes()).toContain("h-[44px]");
        expect(radios[1]!.find("[data-swatch='dark']").exists()).toBe(true);
    });
});
