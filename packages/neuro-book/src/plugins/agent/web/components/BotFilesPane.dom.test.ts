import {mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";

import {provideText, testTextPort} from "nbook/shared/testing/text-port";

import {AGENT_TEXT_NAMESPACE} from "../../shared/text";
import type {BotFilesView} from "../bot-files";
import {agentCatalogs} from "../text";
import BotFilesPane from "./BotFilesPane.vue";

const port = testTextPort("zh-CN", {[AGENT_TEXT_NAMESPACE]: agentCatalogs});

afterEach(() => {
    document.body.innerHTML = "";
});

const makeView = (selectedAddress: string): BotFilesView => ({
    persona: {kind: "persona", id: "persona", name: "人设说明", address: "bots://lyra/persona.md"},
    memoriesAddress: "bots://lyra/memory",
    memoriesState: {
        kind: "ready",
        files: [
            {kind: "memory-file", id: "伏笔.md", name: "伏笔.md", address: "bots://lyra/memory/伏笔.md"},
        ],
    },
    selectedAddress,
    preview: {kind: "ready", text: "人设正文"},
    reminders: [],
});

describe("BotFilesPane（B6 无障碍选中态与完整交互）", () => {
    it("当前选中行带有 aria-current='true'，未选中行不带；支持打开编辑器与资源管理器定位", async () => {
        const wrapper = mount(BotFilesPane, {
            global: {provide: provideText(port)},
            props: {view: makeView("bots://lyra/persona.md")},
            attachTo: document.body,
        });
        expect(wrapper.get("[data-bot-file-item='persona']").attributes("aria-current")).toBe("true");
        expect(wrapper.get("[data-bot-file-item='伏笔.md']").attributes("aria-current")).toBeUndefined();

        await wrapper.setProps({view: makeView("bots://lyra/memory/伏笔.md")});
        expect(wrapper.get("[data-bot-file-item='persona']").attributes("aria-current")).toBeUndefined();
        expect(wrapper.get("[data-bot-file-item='伏笔.md']").attributes("aria-current")).toBe("true");

        await wrapper.get("[data-bot-files-open-editor]").trigger("click");
        await wrapper.get("[data-bot-files-reveal]").trigger("click");
        expect(wrapper.emitted("open")).toEqual([["memory-file", "bots://lyra/memory/伏笔.md"]]);
        expect(wrapper.emitted("reveal")).toEqual([[]]);
        wrapper.unmount();
    });
});
