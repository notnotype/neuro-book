/**
 * 条目页 e2e 的公用辅助（docs/specs/canon/author-ui.md）：只按角色与元素标记定位，不读业务代码。
 */

import {expect} from "@playwright/test";
import type {Locator, Page} from "@playwright/test";

/** 分页条整行：标签带与放不下时收起来的“更多 N”。 */
const tabStrip = (root: Locator): Locator => root.locator(".nb-ui-tabs-adapt").filter({has: root.page().getByRole("tablist", {name: "条目的分页"})});
/** “更多 N”：放不下的分页收在它的菜单里（author-ui 输出 9）；都放得下时没有。 */
const moreTabs = (root: Locator): Locator => tabStrip(root).locator("[data-tabs-more]");
const startsWith = (name: string): RegExp => new RegExp(`^\\s*${name}`, "u");

/**
 * 换到条目页的一个分页（页头下面横排的模块轻轨，author-ui 输出 9）：已经选中就不点；收进“更多 N”的从菜单里选，选了它就换到外面。
 */
export async function selectTab(root: Locator, name: string): Promise<void> {
    const page = root.page();
    const tab = root.getByRole("tab", {name: startsWith(name)});
    const item = page.getByRole("menuitem", {name: startsWith(name)});
    await expect(root.getByRole("tab", {selected: true})).toBeVisible();
    // 模块读回来、宽度变化都会让一个分页在外面与“更多”里来回换：看的时候在哪就在哪里点，换走了重来一次。
    await expect(async () => {
        if (await tab.count() === 0) {
            if (await item.count() === 0) await moreTabs(root).click({timeout: 5_000});
            await item.click({timeout: 5_000});
        } else if ((await tab.getAttribute("aria-selected", {timeout: 5_000})) !== "true") await tab.click({timeout: 5_000});
        await expect(tab).toHaveAttribute("aria-selected", "true", {timeout: 5_000});
    }).toPass();
    // 分页之间先出后进：旧的一页退场时还在页面里，“全部模块”的卡片里有和模块分页一样的值，等它走了再往下点。
    await expect(page.locator(".entry-page-tab-leave-active")).toHaveCount(0);
}

/** 条目页全部分页的名字，按次序：先是外面看得见的，再是“更多 N”菜单里的；条数不算。菜单看完关上。 */
export async function tabNames(root: Locator): Promise<string[]> {
    const page = root.page();
    const clean = (texts: string[]): string[] => texts.map((text) => text.replace(/\s*\d+$/u, "").trim());
    const shown = clean(await root.getByRole("tab").allTextContents());
    const more = moreTabs(root);
    if (await more.count() === 0) return shown;
    await more.click();
    const menu = page.getByRole("menu");
    await expect(menu).toBeVisible();
    const hidden = clean(await menu.getByRole("menuitem").allTextContents());
    await page.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);
    return [...shown, ...hidden];
}

/** 页头右上角的时光胶囊（author-ui 输出 7）：写着这一页看的是哪一章、哪条线；悬停的一句写全（开头还是末尾、算没算计划）。 */
export const timeCapsule = (page: Page): Locator => page.locator("[data-entry-page] [data-time-capsule]");

/** 展开时光胶囊：“在看”、故事线、“算上还没发生的情节”与时光书签带收在里面，缺省收着。已经展开就不点。 */
export async function openTime(page: Page): Promise<void> {
    const capsule = timeCapsule(page);
    if ((await capsule.getAttribute("aria-expanded")) !== "true") await capsule.click();
    await expect(capsule).toHaveAttribute("aria-expanded", "true");
}
