import {describe, expect, it} from "vitest";
import {flushPromises, mount, type VueWrapper} from "@vue/test-utils";
import {defineComponent, h, nextTick, shallowRef} from "vue";

import type {SystemMessageView} from "../../types";
import {provideAgentView} from "../host";
import AgentInsertedEntry from "./AgentInsertedEntry.vue";

function message(patch: Partial<SystemMessageView> = {}): SystemMessageView {
    return {kind: "system", id: "m1", timestamp: 0, source: "custom", label: "字数统计", text: "全书 12.4 万字\n\n比昨天多 3,210 字。", ...patch};
}

function mountEntry(entry: SystemMessageView, options: {entering?: boolean; locale?: "zh-CN" | "en-US"} = {}): VueWrapper {
    const Host = defineComponent({
        setup() {
            provideAgentView({locale: () => options.locale ?? "zh-CN"});
            return () => h(AgentInsertedEntry, {message: entry, services: {resolveAttachmentUrl: () => null, resolveTriggerMenu: () => ({items: []})}, entering: options.entering});
        },
    });
    return mount(Host, {attachTo: document.body});
}

describe("AgentInsertedEntry", () => {
    it("平时是一行：标签与正文首行，全文不在页面上", () => {
        const wrapper = mountEntry(message());
        const row = wrapper.get("button");
        expect(row.text()).toContain("字数统计");
        expect(row.text()).toContain("全书 12.4 万字");
        expect(row.text()).not.toContain("比昨天多");
        expect(row.attributes("aria-expanded")).toBe("false");
        expect(wrapper.text()).not.toContain("比昨天多");
        wrapper.unmount();
    });

    it("“仅你可见”只在 modelVisible 为 false 时出现；缺省与 true 都不出现，英文界面跟着换", () => {
        for (const modelVisible of [undefined, true]) {
            const wrapper = mountEntry(message(modelVisible === undefined ? {} : {modelVisible}));
            expect(wrapper.text()).not.toContain("仅你可见");
            expect(wrapper.get("[data-inserted]").attributes("data-model-hidden")).toBeUndefined();
            wrapper.unmount();
        }
        const hidden = mountEntry(message({modelVisible: false}));
        expect(hidden.text()).toContain("仅你可见");
        expect(hidden.get("[data-inserted]").attributes("data-model-hidden")).toBeDefined();
        hidden.unmount();
        const english = mountEntry(message({modelVisible: false}), {locale: "en-US"});
        expect(english.text()).toContain("Only visible to you");
        english.unmount();
    });

    it("换了 message 属性：“仅你可见”跟着换，不停在挂载时的样子", async () => {
        const entry = shallowRef(message());
        const Host = defineComponent({
            setup() {
                provideAgentView({locale: () => "zh-CN"});
                return () => h(AgentInsertedEntry, {message: entry.value, services: {resolveAttachmentUrl: () => null, resolveTriggerMenu: () => ({items: []})}});
            },
        });
        const wrapper = mount(Host, {attachTo: document.body});
        expect(wrapper.text()).not.toContain("仅你可见");
        entry.value = message({modelVisible: false});
        await nextTick();
        expect(wrapper.text()).toContain("仅你可见");
        expect(wrapper.get("[data-inserted]").attributes("data-model-hidden")).toBeDefined();
        wrapper.unmount();
    });

    it("点开后全文在卡片里、aria-expanded 为真，再点收起", async () => {
        const wrapper = mountEntry(message());
        const row = wrapper.get("button");
        await row.trigger("click");
        await flushPromises();
        expect(row.attributes("aria-expanded")).toBe("true");
        expect(wrapper.text()).toContain("比昨天多 3,210 字。");
        await row.trigger("click");
        await flushPromises();
        expect(row.attributes("aria-expanded")).toBe("false");
        wrapper.unmount();
    });

    it("正文为空：不可点开，没有按钮、没有展开箭头，标签仍在；只有空白也一样", () => {
        for (const text of ["", "  \n "]) {
            const wrapper = mountEntry(message({text, modelVisible: false}));
            expect(wrapper.find("button").exists()).toBe(false);
            expect(wrapper.find("[aria-expanded]").exists()).toBe(false);
            expect(wrapper.find(".i-lucide-chevron-right").exists()).toBe(false);
            expect(wrapper.text()).toContain("字数统计");
            expect(wrapper.text()).toContain("仅你可见");
            wrapper.unmount();
        }
    });

    it("刚到的才带入场标记，历史里挂上来的不带", () => {
        const fresh = mountEntry(message(), {entering: true});
        expect(fresh.get("[data-inserted]").attributes("data-entering")).toBeDefined();
        fresh.unmount();
        const old = mountEntry(message());
        expect(old.get("[data-inserted]").attributes("data-entering")).toBeUndefined();
        old.unmount();
    });
});
