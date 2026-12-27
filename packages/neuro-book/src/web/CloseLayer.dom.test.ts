/**
 * CloseLayer（同名 .md）：宿主自己的询问是 AlertDialog。点“仍然关闭”答复 close，点“取消”与按 Escape 都答复 cancel。
 */

import {mount} from "@vue/test-utils";
import {afterEach, describe, expect, it, vi} from "vitest";

import {TEXT_PORT_KEY} from "@notnotype/nb-ui/text-port";

import CloseLayer from "./CloseLayer.vue";
import type {ClosePrompt} from "./host/close-query";
import {createCloseUi} from "./host/close-ui";
import {createHostTextEngine} from "./host/text-engine";

const mounted: Array<{unmount(): void}> = [];
afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
    document.body.innerHTML = "";
});

/** 挂上层，再开一个询问；返回询问的答复。 */
function ask(prompt: ClosePrompt = {kind: "participant-failed", detail: "Error: cannot read drafts"}) {
    const ui = createCloseUi({document, exemptRoots: () => []});
    const port = createHostTextEngine({locale: "zh-CN", strict: true}).port;
    mounted.push(mount(CloseLayer, {props: {ui}, global: {provide: {[TEXT_PORT_KEY as symbol]: port}}, attachTo: document.body}));
    const answer = ui.prompts.ask(prompt, new AbortController().signal);
    return answer;
}

const button = (name: string): HTMLButtonElement | undefined => [...document.body.querySelectorAll<HTMLButtonElement>("[data-close-prompt] button")].find((item) => item.textContent?.trim() === name);

describe("CloseLayer 的询问", () => {
    it("原文收在“详情”里，给两颗按钮；点“仍然关闭”答复 close", async () => {
        const answer = ask();
        await vi.waitFor(() => expect(button("仍然关闭")).toBeDefined());
        expect(document.body.querySelector("[data-close-prompt]")?.textContent).not.toContain("cannot read drafts");
        document.body.querySelector<HTMLButtonElement>("[data-close-detail] button")?.click();
        await vi.waitFor(() => expect(document.body.querySelector("[data-close-reason]")?.textContent).toBe("Error: cannot read drafts"));
        button("仍然关闭")?.click();
        await expect(answer).resolves.toBe("close");
    });

    it("点“取消”答复 cancel", async () => {
        const answer = ask();
        await vi.waitFor(() => expect(button("取消")).toBeDefined());
        button("取消")?.click();
        await expect(answer).resolves.toBe("cancel");
    });

    it("按 Escape 答复 cancel", async () => {
        const answer = ask();
        await vi.waitFor(() => expect(button("取消")).toBeDefined());
        document.activeElement?.dispatchEvent(new KeyboardEvent("keydown", {key: "Escape", bubbles: true, cancelable: true}));
        await expect(answer).resolves.toBe("cancel");
    });

    it("外部命令行服务的末窗询问：三颗按钮分别答复 cancel、stop-server 与 close", async () => {
        const closeOnly = ask({kind: "external-server"});
        await vi.waitFor(() => expect(button("仅关闭窗口")).toBeDefined());
        expect(button("一并停止服务")).toBeDefined();
        expect(button("取消")).toBeDefined();
        button("仅关闭窗口")?.click();
        await expect(closeOnly).resolves.toBe("close");

        for (const wrapper of mounted.splice(0)) wrapper.unmount();
        document.body.innerHTML = "";
        const stopBoth = ask({kind: "external-server"});
        await vi.waitFor(() => expect(button("一并停止服务")).toBeDefined());
        button("一并停止服务")?.click();
        await expect(stopBoth).resolves.toBe("stop-server");
    });
});
