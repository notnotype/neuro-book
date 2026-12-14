/**
 * 聊天区上的盖层（同名 .md）的英文界面：联系人不能用时原因原样写全（归属插件按当前语言写好的，docs/specs/bots/view.md 输出 7），
 * 按钮与打不开的文字走英文目录；找不到 bot 在消息视图与书房面板里的两种出口（conversation.md 输出 53）。中文与各步的切换在 DeskCompanion.dom.test.ts 与 messages-model.test.ts 里测。
 */

import {mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";

import {provideText, testTextPort} from "nbook/shared/testing/text-port";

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

    it("没有模型：正文写出是哪个 bot 要用模型才能回话", () => {
        const wrapper = show({kind: "pending", pending: {key: "nbook.bots/lyra", name: "Lyra", step: "no-model"}});
        expect(wrapper.get(".contact-cover__body").text()).toBe("Lyra needs a model to reply. Add a provider, then come back here.");
    });

    it("没有模型（中文）：名字是中文时与后面的字之间没有空格", () => {
        const wrapper = show({kind: "pending", pending: {key: "nbook.bots/lyra", name: "星璃", step: "no-model"}}, true, chinese);
        expect(wrapper.get(".contact-cover__body").text()).toBe("星璃要用模型才能回话。添加服务商之后回到这里就能聊。");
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
});
