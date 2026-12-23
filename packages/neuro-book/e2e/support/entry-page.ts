/**
 * 条目页 e2e 的公用辅助（docs/specs/canon/author-ui.md）：只按角色与元素标记定位，不读业务代码。
 */

import {expect} from "@playwright/test";
import type {Locator, Page} from "@playwright/test";

/**
 * 换到条目页的一个分页（页头下面横排的模块轻轨，author-ui 输出 9）：已经选中就不点。
 */
export async function selectTab(tab: Locator): Promise<void> {
    if ((await tab.getAttribute("aria-selected")) !== "true") await tab.click();
    await expect(tab).toHaveAttribute("aria-selected", "true");
    // 分页之间先出后进：旧的一页退场时还在页面里，“全部模块”的卡片里有和模块分页一样的值，等它走了再往下点。
    await expect(tab.page().locator(".entry-page-tab-leave-active")).toHaveCount(0);
}

/** 页头右上角的时光胶囊（author-ui 输出 7）：写着这一页看的是哪一章、哪条线；悬停的一句写全（开头还是末尾、算没算计划）。 */
export const timeCapsule = (page: Page): Locator => page.locator("[data-entry-page] [data-time-capsule]");

/** 展开时光胶囊：“在看”、故事线、“算上还没发生的情节”与时光书签带收在里面，缺省收着。已经展开就不点。 */
export async function openTime(page: Page): Promise<void> {
    const capsule = timeCapsule(page);
    if ((await capsule.getAttribute("aria-expanded")) !== "true") await capsule.click();
    await expect(capsule).toHaveAttribute("aria-expanded", "true");
}
