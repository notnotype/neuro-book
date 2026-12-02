/**
 * 聊天区上的盖层（同名 .md）的英文界面：联系人不能用时原因原样写全（归属插件按当前语言写好的，docs/specs/bots/view.md 输出 7），
 * 按钮与打不开的文字走英文目录。中文与各步的切换在 DeskCompanion.dom.test.ts 与 messages-model.test.ts 里测。
 */

import {mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";

import {provideText, testTextPort} from "nbook/shared/testing/text-port";

import {AGENT_TEXT_NAMESPACE} from "../../shared/text";
import {agentCatalogs} from "../text";
import ContactCover from "./ContactCover.vue";
import type {ContactCoverState} from "./ContactCover.vue";

const english = {provide: provideText(testTextPort("en-US", {[AGENT_TEXT_NAMESPACE]: agentCatalogs}))};

const mounted: Array<{unmount(): void}> = [];
afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
    document.body.innerHTML = "";
});

function show(cover: ContactCoverState) {
    const wrapper = mount(ContactCover, {props: {cover, closable: true}, global: english, attachTo: document.body});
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

    it("正在打开、打不开：文字走英文目录", () => {
        expect(show({kind: "pending", pending: {key: "nbook.bots/lyra", name: "Lyra", step: "opening"}}).get("[data-messages-opening]").text()).toBe("Opening the conversation…");
        const failed = show({kind: "pending", pending: {key: "nbook.bots/lyra", name: "Lyra", step: "failed", code: "session-busy"}});
        expect(failed.get("[data-messages-open-failed]").text()).toContain("Lyra");
        expect(failed.get("[data-messages-open-failed]").text()).toContain("session-busy");
        expect(failed.get("[data-messages-open-retry]").text()).toBe("Retry");
    });
});
