/**
 * 叠页标签在浏览器测试里的操作（docs/specs/workbench/editor.md 输出 75 到 77）。
 *
 * 标签固定一行，放不下的收进左右两摞：它们还在 DOM 里，但看不见、点不到。挑“第一个关闭按钮”来点，标签一多就会挑到收起来的那张，
 * 一直等到超时。选中的那张一定露面，关它最稳。
 */

import type {Locator, Page} from "@playwright/test";

/** 关掉一个点得到的标签：先关选中的；选中的是固定标签（没有关闭按钮）时关别的露面的。没有能关的标签时不做事。 */
export async function closeShownTab(page: Page): Promise<void> {
    const selected = page.locator("[data-editor-tabs] :has(> [data-editor-tab][aria-selected=\"true\"]) [data-editor-tab-close]");
    const shown = page.locator("[data-editor-tabs] :not([data-tab-tucked]):has(> [data-editor-tab]) [data-editor-tab-close]");
    const target = await selected.count() > 0 ? selected : shown;
    if (await target.count() > 0) await target.first().click();
}

/** 换到这个标签：露面的直接点；收在摞里的从那一摞的名单里选（名单按标签的顺序，同名的也分得清）。 */
export async function openTab(page: Page, tab: Locator): Promise<void> {
    const tucked = await tab.evaluate((element) => {
        const frame = element.closest<HTMLElement>("[data-tab-tucked]");
        if (frame === null) return null;
        const side = frame.dataset.tabTucked ?? "";
        const group = [...frame.closest("[data-editor-tabs]")!.querySelectorAll(`[data-tab-tucked="${side}"]`)];
        return {side, index: group.indexOf(frame)};
    });
    if (tucked === null) {
        await tab.click();
        return;
    }
    await tab.locator("xpath=ancestor::*[@data-editor-tabs]").locator(`[data-tab-pile="${tucked.side}"]`).click();
    await page.getByRole("menu").getByRole("menuitem").nth(tucked.index).click();
}
