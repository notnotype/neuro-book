/**
 * 版本历史窗口（同名 .md；docs/specs/workspace/history.md 输出 17–21）：接真实的窗口状态与内存里的来源，看作者看得到的结果。
 * 宽窄两种排版由 Lab 与截图看，happy-dom 不排版。
 */

import {flushPromises, mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";

import {provideText, testTextPort} from "nbook/shared/testing/text-port";

import {memoryVersions} from "../lab/memory-versions";
import {historyCatalogs} from "../text";
import {createVersionsSession} from "../versions";
import VersionWindow from "./VersionWindow.vue";

const cleanup: Array<() => void> = [];
afterEach(() => {
    for (const dispose of cleanup.splice(0)) dispose();
    document.body.innerHTML = "";
});

async function render(options: Parameters<typeof memoryVersions>[0] = {}, locale: "zh-CN" | "en-US" = "zh-CN") {
    const api = memoryVersions(options);
    const session = createVersionsSession(api);
    const wrapper = mount(VersionWindow, {props: {session}, global: {provide: provideText(testTextPort(locale, {"nbook.history": historyCatalogs}))}, attachTo: document.body});
    cleanup.push(() => wrapper.unmount());
    await session.show("project://雨夜.md", "雨夜");
    await flushPromises();
    return {api, session};
}

const all = (selector: string): HTMLElement[] => [...document.body.querySelectorAll<HTMLElement>(selector)];
const one = (selector: string): HTMLElement => {
    const found = all(selector)[0];
    if (found === undefined) throw new Error(`没有 ${selector}`);
    return found;
};
const rows = (): HTMLElement[] => all("[data-version-row]");
const words = (element: HTMLElement): string => element.textContent?.replace(/\s+/gu, " ").trim() ?? "";

describe("版本历史窗口", () => {
    it("按天列版本，写时刻、来源与字数；停在上一版，写出与现在差的字", async () => {
        await render();
        expect(words(one("[data-version-document]"))).toBe("雨夜");
        expect(rows().map((row) => words(row.children[1] as HTMLElement))).toEqual(["保存 · 现在", "AI 改动", "保存", "保存", "最初的样子"]);
        for (const row of rows()) expect(words(row.children[2] as HTMLElement)).toMatch(/^\d+ 字$/u);
        expect(rows()[1]!.getAttribute("aria-selected")).toBe("true");
        expect(all("[data-side='left'] del").map(words).join("")).not.toBe("");
        // AI 加的那一段后来删掉了：整段只在“那时”一侧。
        expect(all("[data-side='left'][data-whole]").map(words)).toEqual(["有人咳了一声。"]);
    });

    it("只看这一版：整篇正文，不带开头的 YAML 头", async () => {
        await render();
        all("[data-version-mode] button").find((button) => words(button) === "只看这一版")!.click();
        await flushPromises();
        const text = one("[data-version-text='read']");
        expect(text.querySelectorAll("p").length).toBe(7);
        expect(text.textContent).not.toContain("title:");
    });

    it("方向键换一版，焦点跟着走；现在这一版不能恢复，并写明原因", async () => {
        await render();
        rows()[1]!.focus();
        rows()[1]!.dispatchEvent(new KeyboardEvent("keydown", {key: "ArrowUp", bubbles: true}));
        await flushPromises();
        expect(document.activeElement).toBe(rows()[0]!);
        expect(one("[data-version-same]")).toBeDefined();
        const restore = one("[data-version-restore]") as HTMLButtonElement;
        expect(restore.disabled).toBe(true);
        expect(restore.title).toBe("现在就是这一版");
    });

    it("恢复以后列表最上面多一版“恢复”，恢复前的那一版还在", async () => {
        await render();
        one("[data-version-restore]").click();
        await flushPromises();
        expect(rows().map((row) => words(row.children[1] as HTMLElement))).toEqual(["恢复 · 现在", "保存", "AI 改动", "保存", "保存", "最初的样子"]);
        expect(words(one("[data-version-restored]"))).toBe("已恢复，恢复前的样子也在列表里");
    });

    it("恢复回最初的样子：两版内容相同，“现在”只写在最新的一版，最初那版照样有字数", async () => {
        await render();
        rows().at(-1)!.click();
        await flushPromises();
        one("[data-version-restore]").click();
        await flushPromises();
        expect(rows().map((row) => words(row.children[1] as HTMLElement)).filter((source) => source.includes("现在"))).toEqual(["恢复 · 现在"]);
        expect(words(rows().at(-1)!.children[2] as HTMLElement)).toBe(words(rows()[0]!.children[2] as HTMLElement));
    });

    it("恢复不成：页脚写原因，列表不变，还能再试", async () => {
        const {api} = await render();
        api.refuse({status: "documents-blocked", documents: []});
        one("[data-version-restore]").click();
        await flushPromises();
        expect(document.body.textContent).toContain("文稿还有没保存好的修改，先处理再恢复");
        expect(rows()).toHaveLength(5);
        api.refuse(null);
        one("[data-version-restore]").click();
        await flushPromises();
        expect(document.body.textContent).not.toContain("先处理再恢复");
        expect(rows()).toHaveLength(6);
    });

    it("还没有版本、读不到、由别的窗口记录：各说各的，没有恢复按钮", async () => {
        await render({empty: true});
        expect(one("[data-version-empty]").textContent).toContain("还没有版本");
        expect(all("[data-version-restore]")).toEqual([]);
        await render({broken: true});
        expect(one("[data-version-retry]")).toBeDefined();
        await render({available: false});
        expect(document.body.textContent).toContain("这本书在另一个窗口里也开着");
    });

    it("英文界面没有中文的界面文字", async () => {
        await render({english: true}, "en-US");
        const dialog = one("[data-version-window]").cloneNode(true) as HTMLElement;
        for (const row of [...dialog.querySelectorAll("[data-version-text]")]) row.remove();
        expect(dialog.textContent).not.toMatch(/\p{Script=Han}/u);
        expect(one("[data-version-restore]").textContent).not.toMatch(/\p{Script=Han}/u);
    });
});
