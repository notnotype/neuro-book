/**
 * 管理区的其余列表，依据 Spec `site/market-web` 的输出 18：已下架（恢复）、副本问题（清除）、名字提醒（只读）、审计（只读）；
 * 列表多于一页时翻页，翻页请求把上一页响应里的 `anchor` 原样带回。
 */

import type {Page} from "@playwright/test";

import {adminReady, auditItem, buttonOf, delistedItem, dialogOf, nameAlert, problemItem, publisherItem, type SectionKey} from "./admin-helpers";
import type {FakeAdmin} from "./fake-admin";
import {expect, test} from "./fixtures";

test.beforeEach(({fake}) => {
    fake.session = "admin";
});

async function open(page: Page, path: string, section: SectionKey): Promise<void> {
    await page.goto(path);
    await adminReady(page, section);
}

test.describe("已下架（输出 18）", () => {
    test("列出已下架的插件，只有一页时没有分页；恢复要确认，确认后这一行消失并发出恢复请求", async ({page, admin}) => {
        admin.delisted.push(delistedItem("acme.outline"), delistedItem("muer.persona"), delistedItem("linyu.ink"));
        await open(page, "/admin/delisted", "delisted");
        await expect(page.locator("[data-delisted-row]")).toHaveCount(3);
        await expect(page.locator("[data-admin-total]")).toContainText("3");
        await expect(page.locator("[data-admin-pager]")).toHaveCount(0);

        await buttonOf(page.locator('[data-delisted-row="muer.persona"]'), "delisted-restore").click();
        const dialog = dialogOf(page, "restore");
        await expect(dialog).toBeVisible();
        await dialog.getByRole("button", {name: "取消"}).click();
        await expect(dialog).toHaveCount(0);
        expect(admin.writes).toEqual([]);

        await buttonOf(page.locator('[data-delisted-row="muer.persona"]'), "delisted-restore").click();
        await dialogOf(page, "restore").getByRole("button", {name: "恢复"}).click();
        await expect(page.locator('[data-delisted-row="muer.persona"]')).toHaveCount(0);
        await expect(page.locator("[data-delisted-row]")).toHaveCount(2);
        expect(admin.writes.map((write) => `${write.method} ${write.path}`)).toEqual(["POST /admin/plugins/muer.persona/restore"]);
    });

    test("没有已下架的插件时显示空列表", async ({page, admin}) => {
        await open(page, "/admin/delisted", "delisted");
        await expect(page.locator("[data-admin-empty]")).toBeVisible();
        await expect(page.locator("[data-delisted-row]")).toHaveCount(0);
        expect(admin.writes).toEqual([]);
    });
});

test.describe("副本问题（输出 18）", () => {
    test("行按“插件 id@版本”标识；点“清除”一下就清除，没有确认框，这一行消失", async ({page, admin}) => {
        admin.problems.push(problemItem("acme.outline", "1.4.0"), problemItem("acme.outline", "1.3.0"), problemItem("muer.persona", "0.9.2"));
        await open(page, "/admin/problems", "problems");
        await expect(page.locator("[data-problem-row]")).toHaveCount(3);
        await expect(page.locator("[data-admin-total]")).toContainText("3");

        await buttonOf(page.locator('[data-problem-row="acme.outline@1.3.0"]'), "problem-clear").click();
        await expect(page.locator('[data-problem-row="acme.outline@1.3.0"]')).toHaveCount(0);
        await expect(page.locator("[data-problem-row]")).toHaveCount(2);
        await expect(page.locator('[role="alertdialog"], [role="dialog"]')).toHaveCount(0);
        expect(admin.writes.map((write) => `${write.method} ${write.path}`)).toEqual(["POST /admin/plugins/acme.outline/versions/1.3.0/hosted-problem/clear"]);
    });
});

test.describe("名字提醒与审计（输出 18）", () => {
    test("名字提醒按行列出发布者名，只读：没有任何按钮与输入", async ({page, admin}) => {
        admin.nameAlerts.push(nameAlert("acrne", "acme"), nameAlert("lin-yu", "linyu", "hyphen"));
        await open(page, "/admin/name-alerts", "name-alerts");
        await expect(page.locator("[data-alert-row]")).toHaveCount(2);
        await expect(page.locator('[data-alert-row="acrne"]')).toContainText("acme");
        await expect(page.locator('[data-alert-row="lin-yu"]')).toContainText("linyu");
        await expect(page.locator('[data-admin-section="name-alerts"] button, [data-admin-section="name-alerts"] input, [data-admin-section="name-alerts"] textarea')).toHaveCount(0);
    });

    test("审计按行列出，每行带操作类型 data-action，只读：没有任何按钮与输入", async ({page, admin}) => {
        admin.audit.push(auditItem(30, "approve_version", "acme.outline@1.0.0"), auditItem(29, "add_ban", "linyu.ink *", {reason: "含恶意代码"}), auditItem(28, "freeze_publisher", "acrne", {reason: "投诉"}));
        await open(page, "/admin/audit", "audit");
        expect(await page.locator("[data-audit-row]").evaluateAll((rows) => rows.map((row) => [row.getAttribute("data-audit-row"), row.getAttribute("data-action")]))).toEqual([
            ["30", "approve_version"],
            ["29", "add_ban"],
            ["28", "freeze_publisher"],
        ]);
        await expect(page.locator('[data-audit-row="29"]')).toContainText("linyu.ink");
        await expect(page.locator('[data-audit-row="29"]')).toContainText("含恶意代码");
        await expect(page.locator("[data-admin-total]")).toContainText("3");
        await expect(page.locator('[data-admin-section="audit"] button, [data-admin-section="audit"] input, [data-admin-section="audit"] textarea')).toHaveCount(0);
    });
});

test.describe("列表翻页（输出 18）", () => {
    const TOTAL = 45;
    const PAGE_SIZE = 20;
    const many = <T>(make: (index: number) => T): T[] => Array.from({length: TOTAL}, (_, index) => make(index));

    const lists = [
        {name: "已下架", section: "delisted", path: "/admin/delisted", api: "/admin/delisted-plugins", row: "data-delisted-row", key: (i: number) => `pub${i}.plug`, seed: (admin: FakeAdmin) => void (admin.delisted = many((i) => delistedItem(`pub${i}.plug`)))},
        {name: "副本问题", section: "problems", path: "/admin/problems", api: "/admin/hosted-problems", row: "data-problem-row", key: (i: number) => `pub${i}.plug@1.0.0`, seed: (admin: FakeAdmin) => void (admin.problems = many((i) => problemItem(`pub${i}.plug`, "1.0.0")))},
        {name: "审计", section: "audit", path: "/admin/audit", api: "/admin/audit", row: "data-audit-row", key: (i: number) => String(i + 1), seed: (admin: FakeAdmin) => void (admin.audit = many((i) => auditItem(i + 1, "approve_version", `pub${i}.plug@1.0.0`)))},
        {name: "发布者", section: "publishers", path: "/admin/publishers", api: "/admin/publishers", row: "data-publisher-row", key: (i: number) => `pub${i}`, seed: (admin: FakeAdmin) => void (admin.publishers = many((i) => publisherItem(`pub${i}`)))},
    ] as const;

    for (const list of lists) {
        test(`${list.name}多于一页：有分页，总数对，翻页请求带页码与上一页响应的 anchor`, async ({page, admin}) => {
            list.seed(admin);
            await open(page, list.path, list.section);
            const rows = page.locator(`[${list.row}]`);
            await expect(page.locator("[data-admin-total]")).toContainText(String(TOTAL));
            await expect(page.locator("[data-admin-pager]")).toBeVisible();
            await expect(rows).toHaveCount(PAGE_SIZE);
            await expect(rows.first()).toHaveAttribute(list.row, list.key(0));

            await page.locator('[data-admin-pager] [aria-label="第 2 页"]').click();
            await expect(rows.first()).toHaveAttribute(list.row, list.key(PAGE_SIZE));
            await expect(rows).toHaveCount(PAGE_SIZE);
            // anchor 是这一次翻页的基准：第一页响应给的，第二页、第三页都原样带回（假接口逐个列表核对，对不上记合同违规，由夹具在用例结束时断言）。
            const second = admin.requests.filter((request) => request.startsWith(`GET ${list.api}?`) && request.includes("page=2"));
            expect(second).toHaveLength(1);
            const anchor = /anchor=(t\d+)/u.exec(second[0]!)?.[1];
            expect(anchor).toBeDefined();

            await page.locator('[data-admin-pager] [aria-label="第 3 页"]').click();
            await expect(rows.first()).toHaveAttribute(list.row, list.key(2 * PAGE_SIZE));
            await expect(rows).toHaveCount(TOTAL - 2 * PAGE_SIZE);
            const third = admin.requests.filter((request) => request.startsWith(`GET ${list.api}?`) && request.includes("page=3"));
            expect(third).toHaveLength(1);
            expect(third[0]).toContain(`anchor=${anchor}`);
            await expect(page.locator("[data-admin-total]")).toContainText(String(TOTAL));
            await expect(page.locator('[data-admin-pager] [aria-current="page"]')).toHaveText("3");
        });
    }
});
