import {mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";
import {nextTick} from "vue";

import BotFaceSwitch from "./BotFaceSwitch.vue";

afterEach(() => {
    document.body.innerHTML = "";
});

const OPTIONS = [
    {value: "chat", label: "聊天", iconClass: "i-lucide-message-square"},
    {value: "delegates", label: "委托单", iconClass: "i-lucide-clipboard-list", count: 2},
    {value: "files", label: "记忆", title: "记忆与文件", iconClass: "i-lucide-folder-open", attention: true},
];

describe("BotFaceSwitch", () => {
    it("渲染全部选项、橙色待处理计数与提醒点，支持点击与方向键切换", async () => {
        const wrapper = mount(BotFaceSwitch, {
            props: {modelValue: "chat", options: OPTIONS, label: "切换聊天、委托单或记忆与文件"},
            attachTo: document.body,
        });
        expect(wrapper.findAll("[role='radio']").map((item) => item.attributes("data-value"))).toEqual(["chat", "delegates", "files"]);
        expect(wrapper.get("[data-value='chat']").attributes("aria-checked")).toBe("true");
        expect(wrapper.get("[data-value='delegates'] .bf-switch__count").text()).toBe("2");
        expect(wrapper.find("[data-value='files'] .bf-switch__dot").exists()).toBe(true);

        await wrapper.get("[data-value='delegates']").trigger("click");
        expect(wrapper.emitted("update:modelValue")).toEqual([["delegates"]]);

        await wrapper.setProps({modelValue: "delegates"});
        await wrapper.get("[role='radiogroup']").trigger("keydown", {key: "ArrowRight"});
        await nextTick();
        expect(wrapper.emitted("update:modelValue")?.at(-1)).toEqual(["files"]);
        wrapper.unmount();
    });

    it("无浅色底槽分段条：不画滑动槽指示器，文字预留粗体宽度，切到带角标项时角标继续占位不消失", async () => {
        const wrapper = mount(BotFaceSwitch, {
            props: {modelValue: "chat", options: OPTIONS, label: "切换"},
            attachTo: document.body,
        });
        expect(wrapper.find("[data-segmented-indicator]").exists()).toBe(false);
        expect(wrapper.get("[data-value='chat'] .bf-switch__label").attributes("data-label")).toBe("聊天");
        expect(wrapper.get("[data-value='delegates'] .bf-switch__label").attributes("data-label")).toBe("委托单");
        expect(wrapper.get("[data-value='files'] .bf-switch__label").attributes("data-label")).toBe("记忆");
        expect(wrapper.get("[data-value='files']").attributes("aria-label")).toBe("记忆与文件");

        // 切到 delegates 选中态后，橙色计数徽标继续占位不消失
        await wrapper.setProps({modelValue: "delegates"});
        await nextTick();
        expect(wrapper.get("[data-value='delegates']").classes()).toContain("is-active");
        expect(wrapper.get("[data-value='delegates'] .bf-switch__count").text()).toBe("2");
        wrapper.unmount();
    });

    it("宽头只写字不画图标，选中项也一样", async () => {
        const header = document.createElement("header");
        header.setAttribute("data-panel-head", "right");
        header.getBoundingClientRect = () => ({width: 620, height: 44, top: 0, left: 0, right: 620, bottom: 44, x: 0, y: 0, toJSON: () => ({})});
        document.body.append(header);

        const wrapper = mount(BotFaceSwitch, {props: {modelValue: "chat", options: OPTIONS, label: "切换"}, attachTo: header});
        await nextTick();
        expect(wrapper.findAll(".bf-switch__icon")).toHaveLength(0);
        expect(wrapper.get("[data-value='chat']").text()).toBe("聊天");
        wrapper.unmount();
    });

    it("所在面板头宽小于 compactBelow 时自动收成图标与角标，不丢无障碍名称", async () => {
        const header = document.createElement("header");
        header.setAttribute("data-panel-head", "right");
        header.getBoundingClientRect = () => ({width: 360, height: 44, top: 0, left: 0, right: 360, bottom: 44, x: 0, y: 0, toJSON: () => ({})});
        document.body.append(header);

        const wrapper = mount(BotFaceSwitch, {
            props: {modelValue: "chat", options: OPTIONS, label: "切换", compactBelow: 480},
            attachTo: header,
        });
        await nextTick();
        expect(wrapper.get("[data-delegates-switch]").classes()).toContain("is-compact");
        expect(wrapper.get("[data-value='chat'] .bf-switch__label").classes()).toContain("sr-only");
        expect(wrapper.findAll(".bf-switch__icon")).toHaveLength(3);
        expect(wrapper.get("[data-value='chat']").attributes("aria-label")).toBe("聊天");
        wrapper.unmount();
    });

    it("B5：先在宽头（Agent 景）挂载，再经 Teleport 切入窄头（IDE 右栏），再切回宽头，is-compact 随新容器正确往返翻转", async () => {
        const observed = new Map<Element, ResizeObserverCallback>();
        const OriginalRO = globalThis.ResizeObserver;
        globalThis.ResizeObserver = class MockRO implements ResizeObserver {
            private cb: ResizeObserverCallback;
            constructor(cb: ResizeObserverCallback) {
                this.cb = cb;
            }
            observe(target: Element): void {
                observed.set(target, this.cb);
            }
            unobserve(target: Element): void {
                observed.delete(target);
            }
            disconnect(): void {
                for (const [el, fn] of [...observed]) if (fn === this.cb) observed.delete(el);
            }
        };
        try {
            const makeHead = (id: string, width: number) => {
                const head = document.createElement("header");
                head.setAttribute("data-panel-head", id);
                head.getBoundingClientRect = () => ({width, height: 44, top: 0, left: 0, right: width, bottom: 44, x: 0, y: 0, toJSON: () => ({})});
                const slot = document.createElement("div");
                head.append(slot);
                document.body.append(head);
                return {head, slot};
            };
            const wide = makeHead("agent-stage", 1120);
            const narrow = makeHead("ide-right", 302.5);

            const wrapper = mount(BotFaceSwitch, {
                props: {modelValue: "chat", options: OPTIONS, label: "切换", hostEl: wide.slot},
                attachTo: wide.slot,
            });
            await nextTick();
            expect(wrapper.get("[data-delegates-switch]").classes()).not.toContain("is-compact");
            expect(observed.has(wide.head)).toBe(true);

            // 模拟跨布局 Teleport 迁移到 IDE 窄右栏（302.5px）
            narrow.slot.append(wrapper.element);
            await wrapper.setProps({hostEl: narrow.slot});
            await nextTick();
            expect(observed.has(wide.head)).toBe(false);
            expect(observed.has(narrow.head)).toBe(true);
            expect(wrapper.get("[data-delegates-switch]").classes()).toContain("is-compact");

            // 再切回 Agent 景宽栏（1120px）
            wide.slot.append(wrapper.element);
            await wrapper.setProps({hostEl: wide.slot});
            await nextTick();
            expect(observed.has(narrow.head)).toBe(false);
            expect(observed.has(wide.head)).toBe(true);
            expect(wrapper.get("[data-delegates-switch]").classes()).not.toContain("is-compact");
            wrapper.unmount();
        } finally {
            globalThis.ResizeObserver = OriginalRO;
        }
    });
});
