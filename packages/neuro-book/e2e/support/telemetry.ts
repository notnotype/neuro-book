/**
 * 遥测告知的 e2e 共用的定位与打开方式（docs/specs/telemetry/client.md 输出 2、3、15）。
 *
 * 属性与文字是 w00053 t07 计划“测试分工”约定的：通知按通知栈与标题定位（通知的公开合同不加测试属性），首次引导最后一步里的
 * `data-finish-telemetry` 与两行开关 `data-telemetry-option`，设置页根 `data-telemetry-settings`。
 */

import {expect} from "@playwright/test";
import type {Locator, Page} from "@playwright/test";

import {enterIdeMode} from "../fixtures";

/** 遥测自己的用例传给应用的环境：空串不是 `off`，也不影响别的行为（夹具缺省是 `off`）。 */
export const TELEMETRY_ON = {NBOOK_TELEMETRY: ""} as const;

export const NOTICE_TITLE = "下次启动起将发送基础统计";

/** 告知的工作台通知；按标题文字找，同一页里本该至多一条。 */
export const telemetryNotice = (page: Page): Locator => page.locator("[data-notification-stack] [role='status']").filter({hasText: NOTICE_TITLE});

/** 清单变了之后的再次告知（输出 14）：几档新增字段或记录比这份构建新时的标题。 */
export const RENOTICE_TITLE = "发送的内容有变化";

export const telemetryRenotice = (page: Page): Locator => page.locator("[data-notification-stack] [role='status']").filter({hasText: RENOTICE_TITLE});

/** 打开工作台页，等到它连上后端。 */
export async function openWorkbench(page: Page, baseUrl: string): Promise<void> {
    await page.goto(new URL("/workbench", baseUrl).href);
    await expect(page.locator("[data-workbench-root]")).toHaveAttribute("data-rpc-state", "online");
}

/** 设置窗口里“隐私”页的根。 */
export const privacyPage = (page: Page): Locator => page.locator("[data-telemetry-settings]");

/**
 * 打开设置窗口并进“隐私”页，等页面读到发送状态（`data-telemetry-last-sent` 出现）。这一步走的是遥测自己的服务调用，
 * 与告知的读写同一条路：它读完之后再断言“没有通知”，不是在页面还没来得及发通知时空过。
 */
export async function openPrivacyPage(page: Page): Promise<void> {
    // 工作台页默认是场景模式，没有活动栏：设置入口在 IDE 模式里。书架页没有外壳，直接点它的设置按钮。
    await page.locator("[data-workbench-shell], [data-bookshelf-page]").first().waitFor();
    if (await page.locator("[data-workbench-shell]").count() > 0) await enterIdeMode(page);
    await page.locator("[data-shelf-settings], [data-activity-item='nbook.settings']").first().click();
    await page.locator("[data-settings-nav]").filter({hasText: "隐私"}).click();
    await expect(privacyPage(page)).toBeVisible();
    await expect(privacyPage(page).locator("[data-telemetry-last-sent]")).toBeVisible();
}

/** 设置页里某个开关（基础统计 `basic`、在线心跳 `heartbeat`、使用统计 `usage`）；属性可能在行上也可能在开关上，两处都认。 */
export const privacySwitch = (page: Page, key: "basic" | "heartbeat" | "usage"): Locator =>
    privacyPage(page).locator(`[data-telemetry-setting='${key}'][role='switch'], [data-telemetry-setting='${key}'] [role='switch']`);

/** 关掉设置窗口（Esc），等“隐私”页从页面上消失；之后可以再用 `openPrivacyPage` 重开。 */
export async function closeSettingsWindow(page: Page): Promise<void> {
    await page.keyboard.press("Escape");
    await expect(privacyPage(page)).toHaveCount(0);
}

/** 设置页里一个开关所在的行（带 `data-settings-row` 的祖先），量行的位置用。 */
export const privacyRow = (page: Page, key: "basic" | "heartbeat" | "usage"): Locator => privacySwitch(page, key).locator("xpath=ancestor::*[@data-settings-row][1]");

/** “查看将要发送的内容”：展开的按钮、原文与状态（docs/specs/telemetry/client.md 输出 13）。 */
export const previewButton = (page: Page): Locator => privacyPage(page).locator("[data-telemetry-preview]");
export const previewBody = (page: Page): Locator => privacyPage(page).locator("[data-telemetry-preview-body]");
export const previewNext = (page: Page): Locator => privacyPage(page).locator("[data-telemetry-next]");
export const lastSent = (page: Page): Locator => privacyPage(page).locator("[data-telemetry-last-sent]");
