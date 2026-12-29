/**
 * WorkbenchViewsMenu（同名 .md）：右栏顶头的“更多”。内置与第三方分组、搜索、钉、每行的菜单与键盘。
 * 浮层的位置与尺寸在 Lab 与 e2e 里看。
 */

import {waitUntil} from "@notnotype/neuro-book-test-support/wait";
import {mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";
import {nextTick} from "vue";

import type {AuxiliaryHeaderEntry} from "../auxiliary-header";
import WorkbenchViewsMenu from "./WorkbenchViewsMenu.vue";

const entry = (id: string, label: string, over: Partial<AuxiliaryHeaderEntry> = {}): AuxiliaryHeaderEntry => ({id, label, icon: "i-lucide-square", tooltip: label, viewId: id, current: false, pressed: false, role: "tool", avatar: null, detail: null, waiting: 0, external: false, pinned: false, ...over});
const ENTRIES = [
    entry("canon", "此刻与设定", {pressed: true}),
    entry("flow", "工作流", {waiting: 2, detail: "2 个等你处理"}),
    entry("acme.stats", "字数统计", {external: true, detail: "acme.stats", pinned: true}),
];
const LABELS = {
    menu: "更多视图", search: "筛选", clear: "清除筛选", builtin: "内置工具", plugins: "扩展插件", empty: "没有找到匹配视图", pin: "钉到顶头", unpin: "取消钉住",
    rowMenu: (name: string) => `${name}的更多操作`,
    waiting: (name: string, count: number) => `${name}，${String(count)} 件等你处理`,
};

const mounted: Array<{unmount(): void}> = [];
afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
    document.body.innerHTML = "";
});

async function openMenu(over: {readonly menuOpen?: boolean; readonly entries?: AuxiliaryHeaderEntry[]} = {}) {
    const anchor = document.body.appendChild(document.createElement("button"));
    const wrapper = mount(WorkbenchViewsMenu, {props: {open: true, anchor, boundary: document.body, entries: ENTRIES, labels: LABELS, ...over}, attachTo: document.body});
    mounted.push(wrapper);
    await waitUntil("浮层画出来", () => document.querySelector("[data-auxiliary-search]") !== null);
    return wrapper;
}
const all = (selector: string): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(selector)];
const rows = (): Array<string | undefined> => all("[data-view-row]").map((row) => row.dataset.viewRow);
const press = (key: string): void => {
    document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", {key, bubbles: true, cancelable: true}));
};
async function search(text: string): Promise<void> {
    const input = document.querySelector<HTMLInputElement>("[data-auxiliary-search]")!;
    input.value = text;
    input.dispatchEvent(new Event("input", {bubbles: true}));
    await nextTick();
}

describe("WorkbenchViewsMenu", () => {
    it("内置与第三方各一组，写出状况；此刻看着的有标记，等处理的读得出件数", async () => {
        await openMenu();
        expect(all("[data-view-group]").map((group) => [group.dataset.viewGroup, group.getAttribute("aria-label"), [...group.querySelectorAll<HTMLElement>("[data-view-row]")].map((row) => row.dataset.viewRow)])).toEqual([
            ["builtin", "内置工具", ["canon", "flow"]],
            ["plugins", "扩展插件", ["acme.stats"]],
        ]);
        expect(all("[data-view-row]").map((row) => [row.getAttribute("aria-label"), row.getAttribute("aria-current")])).toEqual([["此刻与设定", "true"], ["工作流，2 件等你处理", null], ["字数统计", null]]);
        expect(all("[data-view-waiting]")).toHaveLength(1);
        expect(document.querySelector("[data-view-row='flow']")?.textContent).toContain("2 个等你处理");
    });

    it("搜名称与第二行，不分大小写；没有匹配时能一键清除", async () => {
        await openMenu();
        await search("ACME");
        expect(rows()).toEqual(["acme.stats"]);
        await search("没有这个");
        expect(rows()).toEqual([]);
        const reset = all("[role='status'] button")[0]!;
        expect(document.querySelector("[role='status']")?.textContent).toContain("没有找到匹配视图");
        reset.click();
        await nextTick();
        expect(rows()).toEqual(["canon", "flow", "acme.stats"]);
    });

    it("点一行：选中它、关掉；钉只改钉选，菜单留着", async () => {
        const wrapper = await openMenu();
        document.querySelector<HTMLElement>("[data-view-pin='flow']")!.click();
        document.querySelector<HTMLElement>("[data-view-pin='acme.stats']")!.click();
        expect(wrapper.emitted("pin")).toEqual([["flow", true], ["acme.stats", false]]);
        expect(all("[data-view-pin]").map((button) => button.getAttribute("aria-pressed"))).toEqual(["false", "false", "true"]);
        expect(wrapper.emitted("update:open")).toBeUndefined();
        document.querySelector<HTMLElement>("[data-view-row='flow']")!.click();
        expect(wrapper.emitted("select")).toEqual([["flow"]]);
        expect(wrapper.emitted("update:open")).toEqual([[false]]);
    });

    it("右键与行尾按钮都开这一行的菜单；右键在指针处", async () => {
        const wrapper = await openMenu();
        const event = new MouseEvent("contextmenu", {bubbles: true, cancelable: true, button: 2, clientX: 40, clientY: 60});
        document.querySelector("[data-view-row='flow']")!.dispatchEvent(event);
        expect(event.defaultPrevented).toBe(true);
        document.querySelector<HTMLElement>("[data-view-menu='canon']")!.click();
        const opened = wrapper.emitted("context-menu")!;
        expect(opened[0]).toEqual(["flow", {x: 40, y: 60}]);
        expect(opened[1]?.[0]).toBe("canon");
    });

    it("一行的菜单开着时 Escape 与外面的点击归那个菜单，这里不跟着关；菜单关了再按才关", async () => {
        const wrapper = await openMenu({menuOpen: true});
        const escape = () => document.dispatchEvent(new KeyboardEvent("keydown", {key: "Escape", bubbles: true, cancelable: true}));
        escape();
        await nextTick();
        expect(wrapper.emitted("update:open")).toBeUndefined();
        // 关掉那个菜单的按键同一刻也传到这里。
        const closing = wrapper.setProps({menuOpen: false});
        escape();
        await closing;
        expect(wrapper.emitted("update:open")).toBeUndefined();
        await waitUntil("之后再按就关", () => {
            escape();
            return wrapper.emitted("update:open") !== undefined;
        });
        expect(wrapper.emitted("update:open")![0]).toEqual([false]);
    });

    it("键盘：上下在搜索框与各行之间走，左右在一行的按钮之间走，搜索框里回车选第一个", async () => {
        const wrapper = await openMenu();
        const input = document.querySelector<HTMLInputElement>("[data-auxiliary-search]")!;
        const focused = () => (document.activeElement as HTMLElement).dataset;
        input.focus();
        press("ArrowDown");
        expect(focused().viewRow).toBe("canon");
        press("End");
        expect(focused().viewRow).toBe("acme.stats");
        press("ArrowUp");
        expect(focused().viewRow).toBe("flow");
        press("ArrowRight");
        expect(focused().viewMenu).toBe("flow");
        press("ArrowRight");
        expect(focused().viewPin).toBe("flow");
        press("Home");
        press("ArrowUp");
        expect(document.activeElement).toBe(input);
        await search("字数");
        press("Enter");
        expect(wrapper.emitted("select")).toEqual([["acme.stats"]]);
    });
});
