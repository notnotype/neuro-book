/**
 * 字段的名字怎样到控件上（docs/specs/ui/forms.md 输出 27）：单个控件经 `<label for>`，组合控件经组形态的 `labelId` 与
 * `aria-labelledby`；组里的复选框看不到字段的上下文。读屏器按这些关联算可访问名称，这里核对关联指向的元素与文字。
 */

import {mount} from "@vue/test-utils";
import {defineComponent, h} from "vue";
import {describe, expect, it} from "vitest";

import Switch from "../controls/Switch.vue";
import {Field, NB_FIELD_CONTEXT_KEY, useFieldContext} from "../index";
import CheckboxGroup from "./CheckboxGroup.vue";
import ChoiceGroup from "./ChoiceGroup.vue";
import RadioGroup from "./RadioGroup.vue";
import SegmentedControl from "../controls/SegmentedControl.vue";

const OPTIONS = [{value: "a", label: "甲"}, {value: "b", label: "乙"}];

/** `aria-labelledby` 指向的元素的文字，按 id 的顺序连起来。 */
function labelledName(root: Element, control: Element): string {
    const ids = (control.getAttribute("aria-labelledby") ?? "").split(/\s+/u).filter(Boolean);
    return ids.map((id) => root.querySelector(`[id="${id}"]`)?.textContent?.trim() ?? "").join(" ");
}

describe("字段的名字", () => {
    it("hideLabel：标签只给读屏，输入框仍有名字、必填照常，标签在左也不留空的一列", async () => {
        const wrapper = mount(Field, {
            attachTo: document.body,
            props: {label: "正文", required: true, hideLabel: true, layout: "inline", labelWidth: "80px"},
            slots: {default: ({inputId}: {inputId: string}) => h("input", {id: inputId})},
        });
        const input = wrapper.get("input").element as HTMLInputElement;
        const label = [...(input.labels ?? [])][0]!;
        expect(label.textContent?.trim()).toBe("正文");
        expect(label.textContent).not.toContain("*");
        // 视觉上看不见：标签是 sr-only，没有可见的必填星；版面按标签在上排（没有网格的标签列）。
        expect(wrapper.get("[id$='-label']").classes()).toContain("sr-only");
        expect(wrapper.classes()).not.toContain("grid");
        wrapper.unmount();
    });

    it("标签行有操作：根不是 label，输入框的名字只有字段标签、不带操作的字", async () => {
        const wrapper = mount(Field, {
            attachTo: document.body,
            props: {label: "设定变化"},
            slots: {
                default: ({inputId}: {inputId: string}) => h("input", {id: inputId}),
                "label-extra": () => h("button", {type: "button"}, "添加变化"),
            },
        });
        expect(wrapper.element.tagName).toBe("DIV");
        const input = wrapper.get("input").element as HTMLInputElement;
        const labels = [...(input.labels ?? [])];
        expect(labels.map((label) => label.textContent?.trim())).toEqual(["设定变化"]);
        expect(wrapper.get("[data-nb-field-label-extra] button").text()).toBe("添加变化");
        expect(labels[0]!.htmlFor).toBe(input.id);
        wrapper.unmount();
    });

    it("标签在左：输入框的名字仍是字段标签，描述照常关联；不画标签行的操作", () => {
        const wrapper = mount(Field, {
            attachTo: document.body,
            props: {label: "视角", description: "作者命名的叙事轴", layout: "inline", labelWidth: "40px"},
            slots: {
                default: ({inputId, ariaDescribedby}: {inputId: string; ariaDescribedby: string | undefined}) => h("input", {id: inputId, "aria-describedby": ariaDescribedby}),
                "label-extra": () => h("button", {type: "button"}, "添加"),
            },
        });
        const input = wrapper.get("input").element as HTMLInputElement;
        // happy-dom 的 labels 会把同一个祖先 label 列两次，按元素去重；根 label 的文字含描述，与标签在上时相同。
        const labels = [...new Set(input.labels ?? [])];
        expect(labels).toHaveLength(1);
        expect(labels[0]!.htmlFor).toBe(input.id);
        expect(labels[0]!.textContent?.trim().startsWith("视角")).toBe(true);
        expect(document.getElementById(input.getAttribute("aria-describedby") ?? "")?.textContent).toBe("作者命名的叙事轴");
        expect(wrapper.find("[data-nb-field-label-extra]").exists()).toBe(false);
        wrapper.unmount();
    });

    it("组形态：根不是 label；单选组的名字是字段标签，说明经 aria-describedby 关联", () => {
        const wrapper = mount(Field, {
            attachTo: document.body,
            props: {label: "状态", description: "新建时的状态", group: true},
            slots: {default: () => h(RadioGroup, {options: OPTIONS, modelValue: "a"})},
        });
        expect(wrapper.element.tagName).toBe("DIV");
        const group = wrapper.get("[role='radiogroup']");
        expect(labelledName(wrapper.element, group.element)).toBe("状态");
        const described = group.attributes("aria-describedby") ?? "";
        expect(wrapper.element.querySelector(`[id="${described}"]`)?.textContent).toBe("新建时的状态");
        wrapper.unmount();
    });

    it("组形态：分段控件的名字是字段标签，说明与出错接在组上", () => {
        const wrapper = mount(Field, {
            attachTo: document.body,
            props: {label: "明暗", description: "界面的明暗", error: "选一项", group: true},
            slots: {default: () => h(SegmentedControl, {options: OPTIONS, modelValue: "a"})},
        });
        const group = wrapper.get("[role='radiogroup']");
        expect(labelledName(wrapper.element, group.element)).toBe("明暗");
        const described = (group.attributes("aria-describedby") ?? "").split(/\s+/u);
        expect(described.map((id) => wrapper.element.querySelector(`[id="${id}"]`)?.textContent ?? "").join(" ")).toContain("界面的明暗");
        expect(group.attributes("aria-invalid")).toBe("true");
        wrapper.unmount();
    });

    it("组形态：表单定值组（ChoiceGroup）的名字是字段标签，说明与出错接在组上", () => {
        const wrapper = mount(Field, {
            attachTo: document.body,
            props: {label: "明暗", description: "界面的明暗", error: "选一项", group: true},
            slots: {default: () => h(ChoiceGroup, {options: OPTIONS, modelValue: "a"})},
        });
        const group = wrapper.get("[role='radiogroup']");
        expect(labelledName(wrapper.element, group.element)).toBe("明暗");
        const described = (group.attributes("aria-describedby") ?? "").split(/\s+/u);
        expect(described.map((id) => wrapper.element.querySelector(`[id="${id}"]`)?.textContent ?? "").join(" ")).toContain("界面的明暗");
        expect(group.attributes("aria-invalid")).toBe("true");
        wrapper.unmount();
    });

    it("复选组：名字与出错标在组上；组里的复选框不拿字段的 id，也不各自标红，id 互不相同", () => {
        const wrapper = mount(Field, {
            attachTo: document.body,
            props: {label: "题材", error: "至少选一项", group: true},
            slots: {default: () => h(CheckboxGroup, {options: OPTIONS, modelValue: []})},
        });
        const group = wrapper.get("[role='group']");
        expect(labelledName(wrapper.element, group.element)).toBe("题材");
        expect(group.attributes("aria-invalid")).toBe("true");
        const boxes = wrapper.findAll("input[type='checkbox']");
        expect(boxes).toHaveLength(2);
        expect(boxes.some((box) => box.attributes("aria-invalid") === "true")).toBe(false);
        const ids = boxes.map((box) => box.attributes("id"));
        expect(ids).not.toContain(group.attributes("id"));
        expect(new Set(ids.filter((id) => id !== undefined && id !== "")).size).toBe(ids.filter((id) => id !== undefined && id !== "").length);
        wrapper.unmount();
    });

    it("字段的必填、说明到组合控件与开关上", () => {
        const radios = mount(Field, {props: {label: "状态", required: true, group: true}, slots: {default: () => h(RadioGroup, {options: OPTIONS})}});
        expect(radios.get("[role='radiogroup']").attributes("aria-required")).toBe("true");
        const segments = mount(Field, {props: {label: "明暗", required: true, group: true}, slots: {default: () => h(SegmentedControl, {options: OPTIONS, modelValue: "a"})}});
        expect(segments.get("[role='radiogroup']").attributes("aria-required")).toBe("true");
        expect(mount(SegmentedControl, {props: {options: OPTIONS, modelValue: "a", required: true}}).get("[role='radiogroup']").attributes("aria-required")).toBe("true");
        expect(mount(SegmentedControl, {props: {options: OPTIONS, modelValue: "a"}}).get("[role='radiogroup']").attributes("aria-required")).toBeUndefined();
        const toggle = mount(Field, {attachTo: document.body, props: {label: "换行", description: "长行折到下一行"}, slots: {default: () => h(Switch, {modelValue: false})}});
        const described = toggle.get("button").attributes("aria-describedby") ?? "";
        expect(toggle.element.querySelector(`[id="${described}"]`)?.textContent).toBe("长行折到下一行");
        toggle.unmount();
    });

    it("开关没有缺省名称：在字段里经 label for 拿到字段标签；调用方给的名字照用", () => {
        const wrapper = mount(Field, {attachTo: document.body, props: {label: "自动换行"}, slots: {default: () => h(Switch, {modelValue: true})}});
        const button = wrapper.get("button[role='switch']");
        expect(button.attributes("aria-label")).toBeUndefined();
        expect(wrapper.element.tagName).toBe("LABEL");
        expect(button.attributes("id")).toBe(wrapper.attributes("for"));
        wrapper.unmount();
        const named = mount(Switch, {props: {modelValue: false, ariaLabel: "只看有差异的"}});
        expect(named.get("button").attributes("aria-label")).toBe("只看有差异的");
    });

    it("字段上下文从组件入口导出：别的包可以写自己的组合控件", () => {
        const Probe = defineComponent({
            setup: () => {
                const field = useFieldContext();
                return () => h("span", {"data-probe": field?.labelId.value ?? "none"});
            },
        });
        const wrapper = mount(Field, {props: {label: "书名", for: "title", group: true}, slots: {default: () => h(Probe)}});
        expect(wrapper.get("[data-probe]").attributes("data-probe")).toBe("title-label");
        expect(typeof NB_FIELD_CONTEXT_KEY).toBe("symbol");
    });
});
