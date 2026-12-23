/**
 * 设置窗口“插件”页的共用步骤（docs/specs/runtime/plugin-install.md、plugin-marketplace.md）。一个插件一行，点开就地看详情；开关与
 * “更多”菜单在行右端；“市场”是页里的一层，打开时列表不在页面上。
 */

import {expect} from "@playwright/test";
import type {Locator, Page} from "@playwright/test";

import {openSettingsAt, settingsWindow} from "./settings";

export const openPluginsPage = (page: Page): Promise<void> => openSettingsAt(page, "plugins");

/** 一个第三方插件的行：展开它的那个按钮，带 `data-plugin-status`（主状态）。没出问题的内置插件没有行，见 `builtinPlugins`。 */
export const pluginRow = (page: Page, id: string): Locator => page.locator(`[data-plugins-list] [data-plugin-row="${id}"]`);

/** 一个插件的整块：行、行右端的开关与菜单、展开后的详情。 */
export const pluginBlock = (page: Page, id: string): Locator => page.locator("[data-plugins-list] [data-settings-disclosure]").filter({has: page.locator(`[data-plugin-row="${id}"]`)});

/** 展开一个插件，交回它的整块。市场开着时先回到列表；页面自己可能刚把它展开（装好之后），所以看着展开状态点。 */
export async function openPlugin(page: Page, id: string): Promise<Locator> {
    await closeMarket(page);
    const row = pluginRow(page, id);
    await expect(async () => {
        if ((await row.getAttribute("aria-expanded", {timeout: 1_000})) !== "true") await row.click({timeout: 1_000});
        await expect(row).toHaveAttribute("aria-expanded", "true", {timeout: 500});
    }).toPass();
    const block = pluginBlock(page, id);
    await expect(block.locator(`[data-plugin-detail="${id}"]`)).toBeVisible();
    return block;
}

/** 展开“内置的插件”那一行，交回里面的一份份名字。 */
export async function builtinPlugins(page: Page): Promise<Locator> {
    const toggle = page.locator("[data-plugins-builtin-toggle]");
    await expect(toggle).toBeVisible();
    if ((await toggle.getAttribute("aria-expanded")) !== "true") await toggle.click();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    return page.locator("[data-plugin-builtin]");
}

export const marketPage = (page: Page): Locator => page.locator("[data-plugin-market-page]");

/** 打开市场：窗口的标题换成“市场”，列表收走。 */
export async function openMarket(page: Page): Promise<void> {
    if (!(await marketPage(page).isVisible())) await page.locator("[data-plugins-market-entry]").click();
    await expect(marketPage(page)).toBeVisible();
    await expect(settingsWindow(page).locator("[data-settings-heading]")).toContainText("市场");
}

/** 从市场回到列表；没有打开市场时什么都不做。 */
export async function closeMarket(page: Page): Promise<void> {
    if (!(await marketPage(page).isVisible())) return;
    await settingsWindow(page).locator("[data-settings-heading-back]").click();
    await expect(page.locator("[data-plugins-list]")).toBeVisible();
}
