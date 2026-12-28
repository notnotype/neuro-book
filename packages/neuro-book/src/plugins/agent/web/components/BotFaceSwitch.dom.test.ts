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
    {value: "files", label: "记忆与文件", iconClass: "i-lucide-folder-open", attention: true},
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
        expect(wrapper.get("[data-value='files'] .bf-switch__label").attributes("data-label")).toBe("记忆与文件");

        // 切到 delegates 选中态后，橙色计数徽标继续占位不消失
        await wrapper.setProps({modelValue: "delegates"});
        await nextTick();
        expect(wrapper.get("[data-value='delegates']").classes()).toContain("is-active");
        expect(wrapper.get("[data-value='delegates'] .bf-switch__count").text()).toBe("2");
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
        expect(wrapper.get("[data-value='chat']").attributes("aria-label")).toBe("聊天");
        wrapper.unmount();
    });
});
