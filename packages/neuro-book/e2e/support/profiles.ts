/**
 * 设置窗口“Bot”页里“岗位”一组的共用步骤（docs/specs/agent/profile-settings.md 输出 1、2）：一个岗位一行，进来时都收着，点开才有详情，
 * 一次只开一个。
 */

import {expect} from "@playwright/test";
import type {Locator, Page} from "@playwright/test";

import {enterIdeMode} from "../fixtures";
import {openSettingsAt} from "./settings";

export const profileRow = (page: Page, key: string): Locator => page.locator(`[data-profile-item='${key}']`);

/** 打开作品与设置窗口，走到“岗位”；给了 `key` 就点开那一个。 */
export async function openProfiles(page: Page, serverUrl: string, key?: string): Promise<void> {
    await page.goto(new URL("/?project=book", serverUrl).href);
    await enterIdeMode(page);
    await expect(page.locator("[data-explorer-row]").first()).toBeVisible();
    await openSettingsAt(page, "bots");
    await expect(profileRow(page, "nbook.agent.main")).toBeVisible();
    if (key !== undefined) await openProfile(page, key);
}

export async function openProfile(page: Page, key: string): Promise<void> {
    await profileRow(page, key).click();
    await expect(page.locator(`[data-profile-detail='${key}']`)).toBeVisible();
}
