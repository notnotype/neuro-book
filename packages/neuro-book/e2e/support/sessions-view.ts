/**
 * 资源管理器会话视图在浏览器测试里的定位与操作（docs/specs/workbench/files-explorer.md）。视图缺省只列开着的对话，
 * 标题行里的“已打开 / 全部”切范围。两个开关记在用户作用域，同一个服务端上的用例之间会带过去，要用哪一个先设好。
 */

import {expect} from "@playwright/test";
import type {Locator, Page} from "@playwright/test";

import {explorerRow, viewHead, viewRoot, widenSidebar} from "./explorer";

export type SessionScope = "open" | "all";

export const sessionsView = (page: Page): Locator => viewRoot(page, "sessions");
export const sessionRow = (page: Page, id: string): Locator => explorerRow(page, `sessions://${id}`);
export const sessionsAction = (page: Page, name: "new-conversation" | "toggle-session-log"): Locator => viewHead(page, "sessions").locator(`[data-title-action="nbook.files.${name}"]`);
/** 标题行里“已打开 / 全部”中的一个。 */
export const sessionsScope = (page: Page, scope: SessionScope): Locator => page.locator(`[data-session-scopes] [role="radio"][data-value="${scope}"]`);
export const sessionsFooter = (page: Page): Locator => sessionsView(page).locator("[data-session-footer]");
export const sessionsEmpty = (page: Page, kind: "open" | "all" | "search"): Locator => sessionsView(page).locator(`[data-session-empty="${kind}"]`);
export const sessionsError = (page: Page, kind: "initial" | "search" | "more"): Locator => sessionsView(page).locator(`[data-session-error="${kind}"]`);
export const sessionsButton = (page: Page, name: "new" | "view-all" | "clear-search" | "retry"): Locator => sessionsView(page).locator(`[data-session-action="${name}"]`);
export const sessionSearch = (page: Page): Locator => sessionsView(page).locator("[data-session-search] input");

/** 会话行上的标记，挂在行元素本身或行里的子元素上都认。 */
export const sessionMark = (page: Page, id: string, attribute: "data-explorer-current" | "data-explorer-open"): Locator => {
    const row = `[data-explorer-row="sessions://${id}"]`;
    return sessionsView(page).locator(`${row}[${attribute}], ${row} [${attribute}]`);
};

/** 画出来的会话行的 id，自上而下，不含“子会话”分组行（虚拟列表的行是绝对定位，DOM 顺序不算，按位置排）。 */
export const shownSessions = (page: Page): Promise<string[]> => sessionsView(page).locator("[data-explorer-row]").evaluateAll((rows) => rows
    .filter((row) => /^sessions:\/\/[^/#]+$/u.test(row.getAttribute("data-explorer-row") ?? ""))
    .sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top)
    .map((row) => (row.getAttribute("data-explorer-row") as string).slice("sessions://".length)));

export async function setSessionScope(page: Page, scope: SessionScope): Promise<void> {
    const view = sessionsView(page);
    await expect(view).toHaveAttribute("data-session-scope", /^(open|all)$/u);
    if (await view.getAttribute("data-session-scope") !== scope) await sessionsScope(page, scope).click();
    await expect(view).toHaveAttribute("data-session-scope", scope);
}

export async function setSessionLog(page: Page, shown: boolean): Promise<void> {
    const button = sessionsAction(page, "toggle-session-log");
    // 缺省宽度下这个开关收在“⋯”里。
    await widenSidebar(page);
    await expect(button).toHaveAttribute("aria-pressed", /^(true|false)$/u);
    if (await button.getAttribute("aria-pressed") !== String(shown)) await button.click();
    await expect(button).toHaveAttribute("aria-pressed", String(shown));
}

/** 在会话列表上滚轮：正数向下。给一个很大的数就是滚到底。 */
export async function wheelSessions(page: Page, delta: number): Promise<void> {
    await sessionsView(page).getByRole("tree").hover();
    await page.mouse.wheel(0, delta);
}

export const WHEEL_TO_END = 100_000;
