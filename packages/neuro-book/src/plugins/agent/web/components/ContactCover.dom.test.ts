/**
 * 聊天区上的盖层（同名 .md）的英文界面：联系人不能用时原因原样写全（归属插件按当前语言写好的，docs/specs/bots/view.md 输出 7），
 * 按钮与打不开的文字走英文目录；找不到 bot 在消息视图与书房面板里的两种出口（conversation.md 输出 53）。中文与各步的切换在 DeskCompanion.dom.test.ts 与 messages-model.test.ts 里测。
 */

import {mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";

import {provideText, testTextPort} from "nbook/shared/testing/text-port";
import {windowDragRegion} from "nbook/plugins/workbench/web/layout-drag";

import {AGENT_TEXT_NAMESPACE} from "../../shared/text";
import {agentCatalogs} from "../text";
import ContactCover from "./ContactCover.vue";
import type {ContactCoverState} from "./ContactCover.vue";

const english = {provide: provideText(testTextPort("en-US", {[AGENT_TEXT_NAMESPACE]: agentCatalogs}))};
const chinese = {provide: provideText(testTextPort("zh-CN", {[AGENT_TEXT_NAMESPACE]: agentCatalogs}))};

const mounted: Array<{unmount(): void}> = [];
afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
    document.body.innerHTML = "";
});

function show(cover: ContactCoverState, closable = true, global = english) {
    const wrapper = mount(ContactCover, {props: {cover, closable}, global, attachTo: document.body});
    mounted.push(wrapper);
    return wrapper;
}

describe("盖层的英文界面", () => {
    it("不能用：原因原样写全，“Retry”发回这个联系人的键；右上角“Close”", async () => {
        const reason = "The role Profile user.writer isn't usable: missing tools read_file, web_search";
        const wrapper = show({kind: "pending", pending: {key: "nbook.bots/lyra", name: "Lyra", step: "unavailable", reason}});
        expect(wrapper.get("[data-messages-unavailable]").text()).toBe(reason);
        const retry = wrapper.get("[data-messages-open-retry]");
        expect(retry.text()).toBe("Retry");
        await retry.trigger("click");
        expect(wrapper.emitted("retry")).toEqual([["nbook.bots/lyra"]]);
        expect(wrapper.get("[data-messages-cover-close]").attributes("aria-label")).toBe("Close");
    });

    it("没有模型：第一屏写出是哪个 bot 要用模型，“接上模型”发 connect", async () => {
        const wrapper = show({kind: "pending", pending: {key: "nbook.bots/lyra", name: "Lyra", step: "no-model"}});
        expect(wrapper.get(".model-door__body").text()).toBe("Connect an AI model and\nLyra can talk through the plot and read your pages.");
        await wrapper.get("[data-model-door-connect]").trigger("click");
        expect(wrapper.emitted("connect")).toHaveLength(1);
    });

    it("没有模型（中文）：名字是中文时与后面的字之间没有空格", () => {
        const wrapper = show({kind: "no-model", name: "星璃"}, true, chinese);
        expect(wrapper.get(".model-door__body").text()).toBe("接上一个 AI 模型，\n星璃就能陪你聊剧情、看稿子。");
    });

    it("第一屏：没有联系人时名字写 AI；别的 bot 给了头像就画头像（裁成圆），否则画星璃的立绘", () => {
        const none = show({kind: "no-model", name: ""}, true, chinese);
        expect(none.get(".model-door__body").text()).toBe("接上一个 AI 模型，\nAI就能陪你聊剧情、看稿子。");
        expect(none.get(".model-door__image").attributes("src")).toContain("model-door");
        const other = show({kind: "no-model", name: "老陈", avatar: "/api/bots/chen.png"}, true, chinese);
        expect(other.get(".model-door__image").attributes("src")).toBe("/api/bots/chen.png");
        expect(other.get(".model-door__image").classes()).toContain("model-door__image--avatar");
    });

    it("正在打开、打不开：文字走英文目录", () => {
        expect(show({kind: "pending", pending: {key: "nbook.bots/lyra", name: "Lyra", step: "opening"}}).get("[data-messages-opening]").text()).toBe("Opening the conversation…");
        const failed = show({kind: "pending", pending: {key: "nbook.bots/lyra", name: "Lyra", step: "failed", code: "session-busy"}});
        expect(failed.get("[data-messages-open-failed]").text()).toContain("Lyra");
        expect(failed.get("[data-messages-open-failed]").text()).toContain("session-busy");
        expect(failed.get("[data-messages-open-retry]").text()).toBe("Retry");
    });

    it("找不到 bot（conversation.md 输出 53）：消息视图里（不带“关闭”）有主按钮“All bots”，点了发 show-bots；书房面板里只留右上角“Close”", async () => {
        const inView = show({kind: "pending", pending: {key: "nbook.bots/lyra-2", name: "lyra-2", step: "missing"}}, false);
        expect(inView.get("[data-messages-missing]").text()).toBe("This bot couldn't be found.");
        expect(inView.find("[data-messages-cover-close]").exists()).toBe(false);
        const allBots = inView.get("[data-messages-pick-bot-open]");
        expect(allBots.text()).toBe("All bots");
        await allBots.trigger("click");
        expect(inView.emitted("show-bots")).toHaveLength(1);

        const inDesk = show({kind: "missing"});
        expect(inDesk.get("[data-messages-missing]").text()).toBe("This bot couldn't be found.");
        expect(inDesk.find("[data-messages-pick-bot-open]").exists()).toBe(false);
        expect(inDesk.get("[data-messages-cover-close]").attributes("aria-label")).toBe("Close");
    });

    it("自绘头的浮动窗盖着无模型第一屏时，顶端留出 data-window-drag 拖动带；非浮窗不画", () => {
        const plain = mount(ContactCover, {props: {cover: {kind: "no-model", name: "星璃"}}, global: chinese, attachTo: document.body});
        mounted.push(plain);
        expect(plain.find("[data-window-drag]").exists()).toBe(false);

        const floating = mount(ContactCover, {props: {cover: {kind: "no-model", name: "星璃"}, windowDrag: true}, global: chinese, attachTo: document.body});
        mounted.push(floating);
        const band = floating.get("[data-window-drag]");
        expect(windowDragRegion(band.element)).toBe(band.element);
        expect(windowDragRegion(floating.get("[data-model-door-connect]").element)).toBeNull();
    });
});
