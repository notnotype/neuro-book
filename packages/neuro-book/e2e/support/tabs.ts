/**
 * 编辑器标签在浏览器测试里的操作（docs/specs/workbench/editor.md 输出 75 到 77）。
 *
 * 一行放不下时横向滚动：标签都在 DOM 里，点之前由 Playwright 滚到看得见。选中的那张总会滚到完整可见，关它最稳。
 */

import type {Locator, Page} from "@playwright/test";

/** 关掉一个标签：先关选中的；选中的是固定标签（没有关闭按钮）时关别的。没有能关的标签时不做事。 */
export async function closeShownTab(page: Page): Promise<void> {
    const selected = page.locator("[data-editor-tabs] :has(> [data-editor-tab][aria-selected=\"true\"]) [data-editor-tab-close]");
    const any = page.locator("[data-editor-tabs] [data-editor-tab-close]");
    const target = await selected.count() > 0 ? selected : any;
    if (await target.count() > 0) await target.first().click();
}

/** 换到这个标签。 */
export async function openTab(_page: Page, tab: Locator): Promise<void> {
    await tab.click();
}

/** 标签栏此刻的样子：只看活动组。 */
export interface TabBarLook {
    /** 从左到右：名字、左右边、名字显示不全没有、是不是选中的、有没有整张露出来。 */
    readonly tabs: ReadonlyArray<{readonly name: string; readonly left: number; readonly right: number; readonly cut: boolean; readonly active: boolean; readonly seen: boolean; readonly pinned: boolean}>;
    readonly rows: number;
    /** 有几对标签互相盖住。 */
    readonly overlaps: number;
    /** 普通标签那一段、或者整排，横着滚了多少、最多能滚多少。 */
    readonly scroll: {readonly left: number; readonly most: number};
    /** 固定标签没有停在左边，整排一起滚。 */
    readonly flow: boolean;
}

export const tabBarLook = (bar: Locator): Promise<TabBarLook> => bar.evaluate((element) => {
    const list = element.querySelector<HTMLElement>("[role=tablist]")!;
    const flow = element.hasAttribute("data-pins-flow");
    const scroller = flow ? list : element.querySelector<HTMLElement>('[data-tab-row="normal"]')!;
    const frames = [...element.querySelectorAll<HTMLElement>(".nb-tab-frame")];
    const tabs = frames.map((frame) => {
        const box = frame.getBoundingClientRect();
        const row = frame.closest<HTMLElement>("[data-tab-row]")!;
        const view = (flow ? list : row).getBoundingClientRect();
        const label = frame.querySelector<HTMLElement>("[data-editor-tab-label]")!;
        return {name: label.textContent ?? "", left: box.left, right: box.right, cut: label.scrollWidth > label.clientWidth, active: frame.querySelector("[aria-selected=true]") !== null, seen: box.left >= view.left - 0.5 && box.right <= view.right + 0.5, pinned: frame.querySelector("[data-editor-tab-pinned]") !== null};
    });
    return {
        tabs,
        rows: new Set(frames.map((frame) => Math.round(frame.getBoundingClientRect().top))).size,
        overlaps: tabs.filter((one, at) => tabs.slice(at + 1).some((other) => one.left < other.right - 0.5 && other.left < one.right - 0.5 && one.seen && other.seen)).length,
        scroll: {left: scroller.scrollLeft, most: scroller.scrollWidth - scroller.clientWidth},
        flow,
    };
});
