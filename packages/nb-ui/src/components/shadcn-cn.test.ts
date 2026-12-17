/**
 * L2 8 个核心交互原语的 shadcn `cn()` 合并与外观扩展合同测试：
 * 验证调用方通过 `class`（及各组件内容覆写入口）可以经 `tailwind-merge` 安全覆盖圆角、高度、内边距与底色，
 * 而不被旧默认值或 scoped CSS 锁死。
 */
import {flushPromises, mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";
import {defineComponent, h, nextTick, ref} from "vue";

import Button from "./controls/Button.vue";
import IconButton from "./controls/IconButton.vue";
import SegmentedControl from "./controls/SegmentedControl.vue";
import Switch from "./controls/Switch.vue";
import ModalDialog from "./feedback/ModalDialog.vue";
import Popover from "./feedback/Popover.vue";
import SidePanel from "./feedback/SidePanel.vue";
import Input from "./form/Input.vue";

const mounted: Array<{unmount(): void}> = [];
afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
    document.body.innerHTML = "";
});

describe("L2 核心交互原语 cn() 样式覆盖", () => {
    it("Button：外部 class 覆盖默认圆角、高度、内边距与底色", () => {
        const wrapper = mount(Button, {
            props: {variant: "primary", size: "md"},
            attrs: {class: "rounded-full h-7 px-2 bg-[var(--bg-panel)]"},
            slots: {default: "操作"},
        });
        const classes = wrapper.get("button").classes();
        expect(classes).toEqual(expect.arrayContaining(["rounded-full", "h-7", "px-2", "bg-[var(--bg-panel)]"]));
        expect(classes).not.toContain("rounded-[var(--radius-button-md)]");
        expect(classes).not.toContain("h-[var(--control-h-md)]");
        expect(classes).not.toContain("px-3.5");
        expect(classes).not.toContain("bg-[var(--accent-main)]");
    });

    it("IconButton：外部 class 覆盖默认圆角与尺寸", () => {
        const wrapper = mount(IconButton, {
            props: {title: "设置", size: "md"},
            attrs: {class: "rounded-full h-7 w-7 bg-[var(--bg-subtle)]"},
        });
        const classes = wrapper.get("button").classes();
        expect(classes).toEqual(expect.arrayContaining(["rounded-full", "h-7", "w-7", "bg-[var(--bg-subtle)]"]));
        expect(classes).not.toContain("rounded-[var(--radius-button-md)]");
        expect(classes).not.toContain("h-[var(--control-h-md)]");
        expect(classes).not.toContain("w-[var(--control-h-md)]");
    });

    it("SegmentedControl：支持 pill 极简胶囊外观及 class / indicatorClass / itemClass / activeItemClass 覆盖", () => {
        const wrapper = mount(SegmentedControl, {
            props: {
                modelValue: "write",
                variant: "pill",
                options: [
                    {label: "写作", value: "write"},
                    {label: "设定", value: "lore"},
                ],
                indicatorClass: "bg-[var(--glass-bg)] shadow-none",
                itemClass: "px-4",
                activeItemClass: "text-[var(--accent-text)]",
            },
            attrs: {class: "p-1 bg-transparent"},
        });
        const root = wrapper.get("[role='radiogroup']");
        expect(root.classes()).toEqual(expect.arrayContaining(["rounded-[var(--radius-pill)]", "p-1", "bg-transparent"]));
        expect(root.classes()).not.toContain("p-[2px]");

        const indicator = wrapper.get("[data-segmented-indicator]");
        expect(indicator.classes()).toContain("bg-[var(--glass-bg)]");
        expect(indicator.classes()).not.toContain("bg-[var(--accent-main)]");

        const [first, second] = wrapper.findAll("button[role='radio']");
        expect(first!.classes()).toEqual(expect.arrayContaining(["px-4", "text-[var(--accent-text)]"]));
        expect(first!.classes()).not.toContain("text-[var(--text-inverse)]");
        expect(second!.classes()).toContain("px-4");
    });

    it("Input：裸输入框与装饰容器均经 cn() 合并外部 class", () => {
        const bare = mount(Input, {
            props: {modelValue: "星瑕"},
            attrs: {class: "w-[220px] rounded-full bg-transparent"},
        });
        const bareInput = bare.get("input");
        expect(bareInput.classes()).toEqual(expect.arrayContaining(["w-[220px]", "rounded-full", "bg-transparent"]));
        expect(bareInput.classes()).not.toContain("w-full");
        expect(bareInput.classes()).not.toContain("rounded-[var(--radius-control)]");

        const decorated = mount(Input, {
            props: {modelValue: "星瑕", clearable: true},
            attrs: {class: "w-[260px] rounded-full"},
        });
        expect(decorated.element.classList).toContain("w-[260px]");
        expect(decorated.element.classList).toContain("rounded-full");
        expect(decorated.element.classList).not.toContain("w-full");
    });

    it("Switch：无 label 时覆盖轨道 class，有 label 时覆盖外层 label class", () => {
        const plain = mount(Switch, {
            props: {modelValue: false, ariaLabel: "自动保存"},
            attrs: {class: "h-6 w-12"},
        });
        const track = plain.get("[role='switch']");
        expect(track.classes()).toEqual(expect.arrayContaining(["h-6", "w-12"]));
        expect(track.classes()).not.toContain("h-5");
        expect(track.classes()).not.toContain("w-9");

        const labelled = mount(Switch, {
            props: {modelValue: true, label: "专注模式"},
            attrs: {class: "w-full justify-between gap-2"},
        });
        expect(labelled.element.tagName).toBe("LABEL");
        expect(labelled.classes()).toEqual(expect.arrayContaining(["w-full", "justify-between", "gap-2"]));
        expect(labelled.classes()).not.toContain("gap-[var(--space-4)]");
    });

    it("Popover：默认消费 L1 .nb-surface-glass-elevated，contentClass 与透传 class 可安全覆盖内边距与圆角", async () => {
        const wrapper = mount(Popover, {
            props: {open: true, contentClass: "p-0 rounded-2xl"},
            attrs: {class: "w-[300px]"},
            slots: {default: () => h("div", "弹出内容")},
            attachTo: document.body,
        });
        mounted.push(wrapper);
        await flushPromises();

        const surface = document.querySelector<HTMLElement>(".nb-ui-popover-surface")!;
        expect(surface.classList).toContain("nb-surface-glass-elevated");
        expect(surface.classList).toContain("p-0");
        expect(surface.classList).toContain("rounded-2xl");
        expect(surface.classList).toContain("w-[300px]");
        expect(surface.classList).not.toContain("p-3");
    });

    it("ModalDialog：contentClass、透传 class 与 bodyClass 经 cn() 合并到对话框外框与正文", async () => {
        const wrapper = mount(ModalDialog, {
            props: {open: true, title: "新建设定", contentClass: "rounded-2xl", bodyClass: "leading-normal"},
            attrs: {class: "p-6"},
            slots: {default: () => h("p", "正文")},
            attachTo: document.body,
        });
        mounted.push(wrapper);
        await flushPromises();

        const surface = document.querySelector<HTMLElement>("[data-dialog-surface]")!;
        expect(surface.classList).toContain("rounded-2xl");
        expect(surface.classList).toContain("p-6");
        const body = document.querySelector<HTMLElement>("[data-dialog-body]")!;
        expect(body.classList).toContain("leading-normal");
        expect(body.classList).not.toContain("leading-relaxed");
    });

    it("SidePanel：支持 floating 呼吸留白外观并经 cn() 合并外部 class", async () => {
        const wrapper = mount(SidePanel, {
            props: {open: true, label: "伴写抽屉", width: "372px", floating: true, inset: 14, contentClass: "rounded-3xl"},
            attrs: {class: "p-2"},
            slots: {default: () => h("div", "抽屉正文")},
            attachTo: document.body,
        });
        mounted.push(wrapper);
        await flushPromises();

        const panel = document.querySelector<HTMLElement>("[data-side-panel]")!;
        expect(panel.hasAttribute("data-side-panel-floating")).toBe(true);
        expect(panel.classList).toContain("nb-surface-glass-elevated");
        expect(panel.classList).toContain("rounded-3xl");
        expect(panel.classList).toContain("p-2");
        expect(panel.classList).not.toContain("rounded-[var(--radius-window)]");
        expect(panel.style.right).toBe("14px");
        expect(panel.style.bottom).toBe("14px");
    });

    it("动态透传属性（aria-disabled / aria-busy / tabindex / aria-labelledby / data-*）随父级响应更新，不被初始快照或 undefined 覆写", async () => {
        const busy = ref(false);
        const labelledby = ref("q-1");
        const Host = defineComponent({
            setup() {
                return () =>
                    h("div", [
                        h(
                            Button,
                            {
                                "aria-busy": busy.value ? "true" : undefined,
                                "aria-disabled": busy.value ? "true" : undefined,
                                tabindex: busy.value ? "-1" : "0",
                                "data-cancel": busy.value ? "" : undefined,
                            },
                            {default: () => "检测"},
                        ),
                        h(SegmentedControl, {
                            modelValue: "a",
                            options: [
                                {label: "甲", value: "a"},
                                {label: "乙", value: "b"},
                            ],
                            "aria-labelledby": labelledby.value,
                            "aria-required": "true",
                        }),
                    ]);
            },
        });
        const wrapper = mount(Host);
        const btn = wrapper.get("button");
        const group = wrapper.get("[role='radiogroup']");
        expect(btn.attributes("tabindex")).toBe("0");
        expect(btn.attributes("aria-busy")).toBeUndefined();
        expect(group.attributes("aria-labelledby")).toBe("q-1");
        expect(group.attributes("aria-required")).toBe("true");

        busy.value = true;
        labelledby.value = "q-2";
        await nextTick();
        expect(btn.attributes("aria-busy")).toBe("true");
        expect(btn.attributes("aria-disabled")).toBe("true");
        expect(btn.attributes("tabindex")).toBe("-1");
        expect(btn.attributes("data-cancel")).toBe("");
        expect(group.attributes("aria-labelledby")).toBe("q-2");
    });
});
