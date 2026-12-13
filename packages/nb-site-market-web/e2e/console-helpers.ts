/**
 * 控制台场景共用的辅助：登录页桩、按 `data-*` 约定找控件、版本表读数。
 * 输入与按钮的 `data-*` 属性可能落在外层组件上，所以按“自己是控件，或里面有控件”两种写法找。
 */

import type {Locator, Page} from "@playwright/test";

import {managedPlugin, managedVersion} from "./fake-account";
import {arrived, expect} from "./fixtures";

export {managedPlugin, managedVersion};

/** 输入元素：属性在输入上，或在外层组件上。 */
export const inputOf = (scope: Page | Locator, attr: string): Locator => scope.locator(`input[data-${attr}], textarea[data-${attr}], [data-${attr}] input, [data-${attr}] textarea`);

/** 按钮元素：属性在按钮上，或在外层组件上。 */
export const buttonOf = (scope: Page | Locator, attr: string): Locator => scope.locator(`button[data-${attr}], a[data-${attr}], [data-${attr}] button`);

/**
 * 拦下去登录页的整页跳转并记下地址，不真的跳走（登录页在另一个服务）。记下的是完整地址，`next` 用 `nextOf` 取。
 * 返回的数组随跳转增长；桩页面是同源的一张空页，所以 sessionStorage 在“登录回来”的第二次进入里还在。
 */
export async function stubLogin(page: Page): Promise<string[]> {
    const seen: string[] = [];
    await page.route(/\/auth\/login(?:\?|$)/u, async (route) => {
        seen.push(route.request().url());
        await route.fulfill({status: 200, contentType: "text/html; charset=utf-8", body: "<!doctype html><title>登录</title><body data-login-stub>登录页桩</body>"});
    });
    return seen;
}

export const nextOf = (loginUrl: string): string | null => new URL(loginUrl).searchParams.get("next");

/** 控制台首页就绪：门开着，三个块（发布者名、登记、我的插件）都在。 */
export async function consoleReady(page: Page): Promise<void> {
    await arrived(page, "console");
    await expect(page.locator('[data-market-account="console"]')).toHaveAttribute("data-gate", "open");
    await expect(page.locator('[data-console-block="publishers"]')).toBeVisible();
    await expect(page.locator('[data-console-block="plugins"]')).toBeVisible();
}

export async function consolePluginReady(page: Page, id: string): Promise<void> {
    await arrived(page, "console-plugin");
    await expect(page.locator("[data-plugin-id]")).toHaveText(id);
    await expect(page.locator("[data-plugin-status]")).toBeVisible();
}

/** 筛选标签上写的个数（标签文字里的数字）。 */
export async function filterCount(page: Page, key: string): Promise<number> {
    const text = (await page.locator(`[data-version-filter="${key}"]`).first().innerText()).trim();
    const found = /\d+/u.exec(text);
    if (found === null) throw new Error(`筛选标签 ${key} 上没有个数：${text}`);
    return Number(found[0]);
}

/** 确认框：按 `data-dialog` 找，要求它是 alertdialog 且带理由框的标记。 */
export const dialogOf = (page: Page, name: string): Locator => page.locator(`[role="alertdialog"][data-dialog="${name}"]`);

/** 写请求里发往某路径的那几条（`account.writes` 的路径已去掉 `/api/market/v1`）。 */
export const writesTo = (writes: ReadonlyArray<{method: string; path: string; body: unknown}>, method: string, path: string | RegExp) =>
    writes.filter((write) => write.method === method && (typeof path === "string" ? write.path === path : path.test(write.path)));
