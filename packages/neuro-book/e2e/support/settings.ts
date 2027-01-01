/**
 * 设置窗口的共用步骤（docs/specs/settings/settings-window.md 输出 1、2）。左栏固定十一页，插件的分区按 `place` 归进其中一页；占满整块的
 * 分区在它那一页里是一行，点进去才打开。各文件都从这里走到某一页，左栏再调整时只改这一处。
 */

import {expect} from "@playwright/test";
import type {Locator, Page} from "@playwright/test";

/** 左栏的十一页（`src/plugins/settings/shared` 的 `place`）；没有写 `place` 的插件分区用自己的 id 当一页。 */
export type SettingsPlaceId = "appearance" | "writing" | "palette" | "works" | "models" | "bots" | "skills" | "external" | "network" | "privacy" | "plugins" | "advanced";

export const settingsWindow = (page: Page): Locator => page.locator("[data-settings-window]");

/** 一个分区在窗口里的那一段：普通分区一直在它那一页上，占满整块的分区点进去才有。 */
export const settingsSection = (page: Page, id: string): Locator => settingsWindow(page).locator(`[data-settings-section="${id}"]`);

/**
 * 打开设置窗口（工作台与书架都点齿轮；窄屏里没有齿轮，按快捷键）：已经开着就什么都不做。打开后焦点落到左栏当前
 * 那一页，等到它再往下走，免得后面的焦点步骤被抢。
 */
export async function openSettingsWindow(page: Page): Promise<void> {
    if (await settingsWindow(page).isVisible()) return;
    const button = page.locator("[data-shelf-settings], [data-scene-bottom-settings], [data-titlebar-settings]").first();
    await expect(async () => {
        if (!(await settingsWindow(page).isVisible())) await (await button.isVisible() ? button.click() : page.keyboard.press("Control+,"));
        await expect(page.locator("[data-settings-nav-current]")).toBeFocused({timeout: 1_000});
    }).toPass();
}

/** 在开着的窗口里走到某一页；给了 `inside` 就再点进那一行（占满整块的分区）。 */
export async function gotoSettings(page: Page, place: SettingsPlaceId | (string & {}), inside?: string): Promise<void> {
    await settingsWindow(page).locator(`[data-settings-nav="${place}"]`).click();
    await expect(settingsWindow(page).locator(`[data-settings-place="${place}"]`)).toBeVisible();
    if (inside === undefined) return;
    await settingsWindow(page).locator(`[data-settings-page-list-item="${inside}"]`).click();
    await expect(settingsWindow(page).locator(`[data-settings-inside="${inside}"]`)).toBeVisible();
}

/** 打开设置窗口并走到某一页。 */
export async function openSettingsAt(page: Page, place: SettingsPlaceId | (string & {}), inside?: string): Promise<void> {
    await openSettingsWindow(page);
    await gotoSettings(page, place, inside);
}
