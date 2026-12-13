/**
 * 管理区场景共用的辅助：分区就绪、种子样本、按 `data-*` 约定找控件。
 * 输入与按钮的 `data-*` 属性可能落在外层组件上，控件查找沿用 `console-helpers.ts` 的 `inputOf`、`buttonOf`。
 */

import type {AdminPublisherItem, AuditItem, Ban, DelistedPluginItem, FeaturedAdminItem, HostedProblemItem} from "@notnotype/nb-site-market-contract";
import type {Locator, Page} from "@playwright/test";

import {arrived, expect} from "./fixtures";

export {buttonOf, dialogOf, inputOf} from "./console-helpers";

/** 管理区九个分区：导航值与路径。 */
export const SECTIONS = [
    {key: "queue", path: "/admin"},
    {key: "plugins", path: "/admin/plugins"},
    {key: "featured", path: "/admin/featured"},
    {key: "bans", path: "/admin/bans"},
    {key: "publishers", path: "/admin/publishers"},
    {key: "delisted", path: "/admin/delisted"},
    {key: "problems", path: "/admin/problems"},
    {key: "name-alerts", path: "/admin/name-alerts"},
    {key: "audit", path: "/admin/audit"},
] as const;

export type SectionKey = (typeof SECTIONS)[number]["key"];

/**
 * 分区就绪：门开着、页面过渡落定、当前分区容器可见、里面没有还在加载的块。
 * 分区之间导航时页面过渡期间新旧两份页根并存，先等到只剩一份再看分区，免得点到旧页里的元素。
 */
export async function adminReady(page: Page, section: SectionKey): Promise<Locator> {
    await expect(page.locator('[data-market-page="admin"]')).toHaveCount(1);
    await arrived(page, "admin");
    await expect(page.locator('[data-market-account="admin"]')).toHaveAttribute("data-gate", "open");
    const container = page.locator(`[data-admin-section="${section}"]`);
    await expect(container).toBeVisible();
    await expect(container.locator('[data-state="loading"]')).toHaveCount(0);
    return container;
}

/** 元素自己或里面的某个子元素带删除线。 */
export const isStruck = (locator: Locator): Promise<boolean> =>
    locator.evaluate((element) => [element, ...element.querySelectorAll("*")].some((node) => getComputedStyle(node).textDecorationLine.includes("line-through")));

const AT = "2026-12-10T12:00:00.000Z";
const USER = {userId: 3, username: "lin"};

export const featuredItem = (pluginId: string, note: string | null, patch: Partial<FeaturedAdminItem> = {}): FeaturedAdminItem => ({
    pluginId,
    note,
    createdAt: AT,
    createdBy: {userId: 7, username: "chen"},
    visible: true,
    displayName: null,
    ...patch,
});

export const publisherItem = (name: string, patch: Partial<AdminPublisherItem> = {}): AdminPublisherItem => ({
    name,
    state: "active",
    frozenReason: null,
    owner: USER,
    createdAt: AT,
    plugins: 2,
    visiblePlugins: 1,
    ...patch,
});

export const delistedItem = (pluginId: string, patch: Partial<DelistedPluginItem> = {}): DelistedPluginItem => ({
    pluginId,
    publisher: pluginId.slice(0, pluginId.indexOf(".")),
    repository: `${pluginId.slice(0, pluginId.indexOf("."))}/${pluginId.slice(pluginId.indexOf(".") + 1)}`,
    delistedAt: AT,
    delistedBy: {kind: "admin", userId: 7},
    reason: "违反规则",
    includedVersions: 2,
    ...patch,
});

export const problemItem = (pluginId: string, version: string, patch: Partial<HostedProblemItem> = {}): HostedProblemItem => ({
    pluginId,
    version,
    problem: "checksum-mismatch",
    recordedAt: AT,
    sha256: "c".repeat(64),
    includedAt: AT,
    state: "included",
    ...patch,
});

export const banItem = (id: number, pluginId: string, patch: Partial<Ban> = {}): Ban => ({
    id,
    pluginId,
    versions: "*",
    reason: "含恶意代码",
    note: null,
    at: AT,
    createdBy: {kind: "admin", userId: 7},
    revokedAt: null,
    revokedBy: null,
    ...patch,
});

export const auditItem = (id: number, action: AuditItem["action"], object: string, patch: Partial<AuditItem> = {}): AuditItem => ({
    id,
    actor: {kind: "admin", userId: 7},
    action,
    object,
    reason: null,
    at: AT,
    ...patch,
});

export const nameAlert = (publisher: string, similarTo: string, rule: "edit" | "hyphen" = "edit") => ({publisher, similarTo, rule, createdAt: AT});
