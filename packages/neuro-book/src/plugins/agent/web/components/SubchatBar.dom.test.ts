import {mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";
import {nextTick} from "vue";

import {provideText, testTextPort} from "nbook/shared/testing/text-port";

import {AGENT_TEXT_NAMESPACE} from "../../shared/text";
import type {SubchatBarView} from "../subchat-bar";
import {agentCatalogs} from "../text";
import SubchatBar from "./SubchatBar.vue";

const port = testTextPort("zh-CN", {[AGENT_TEXT_NAMESPACE]: agentCatalogs});

afterEach(() => {
    document.body.innerHTML = "";
});

const VIEW: SubchatBarView = {
    sessionId: "bot-lyra.c1",
    botName: "星璃",
    mainSessionId: "bot-lyra",
    title: "第二卷大纲",
    canRename: true,
    problem: null,
};

describe("SubchatBar（C2 副聊天轻标题流）", () => {
    it("显示所属 Bot 名与副聊天标题，点 Bot 名回主聊天，点改名支持 Enter 保存与 Esc 放弃并还原焦点", async () => {
        const wrapper = mount(SubchatBar, {
            global: {provide: provideText(port)},
            props: {view: VIEW},
            attachTo: document.body,
        });
        expect(wrapper.get("[data-subchat-main]").text()).toBe("星璃");
        expect(wrapper.get("[data-subchat-title]").text()).toBe("第二卷大纲");

        await wrapper.get("[data-subchat-main]").trigger("click");
        expect(wrapper.emitted("openMain")).toEqual([[]]);

        // Esc 放弃改名并把焦点还回改名按钮
        await wrapper.get("[data-subchat-rename]").trigger("click");
        await nextTick();
        const input1 = wrapper.get("[data-subchat-rename-input] input, input[data-subchat-rename-input]");
        await input1.setValue("临时名称");
        await input1.trigger("keydown", {key: "Escape"});
        await nextTick();
        expect(wrapper.emitted("rename")).toBeUndefined();
        expect(document.activeElement).toBe(wrapper.get("[data-subchat-rename]").element);

        // Enter 提交新标题
        await wrapper.get("[data-subchat-rename]").trigger("click");
        await nextTick();
        const input2 = wrapper.get("[data-subchat-rename-input] input, input[data-subchat-rename-input]");
        await input2.setValue("  第三卷伏笔  ");
        await input2.trigger("keydown", {key: "Enter"});
        await nextTick();
        expect(wrapper.emitted("rename")).toEqual([["第三卷伏笔"]]);
        wrapper.unmount();
    });
});
