/**
 * 管理区发布者，依据 Spec `site/market-web` 的输出 18：列表（搜索、状态筛选）、冻结、解冻、转让。
 */

import type {Page} from "@playwright/test";

import {adminReady, buttonOf, dialogOf, inputOf, publisherItem} from "./admin-helpers";
import {expect, test} from "./fixtures";

test.beforeEach(({fake}) => {
    fake.session = "admin";
});

const row = (page: Page, name: string) => page.locator(`[data-publisher-row="${name}"]`);

async function openPublishers(page: Page): Promise<void> {
    await page.goto("/admin/publishers");
    await adminReady(page, "publishers");
}

/** 状态筛选是下拉：展开，选名字以 `label` 开头的一项（选项文字带个数，如“已冻结 1”）。 */
async function chooseState(page: Page, label: string): Promise<void> {
    await page.locator("[data-publisher-state]").click();
    await page.getByRole("option", {name: new RegExp(`^${label}`, "u")}).click();
}

const seedMany = (admin: {publishers: ReturnType<typeof publisherItem>[]}): void => {
    admin.publishers.push(publisherItem("acme"), publisherItem("acme-studio", {state: "frozen", frozenReason: "投诉待查"}), publisherItem("muer"), publisherItem("linyu"));
};

test.describe("发布者：搜索与状态筛选（输出 18）", () => {
    test("列表按状态标出每一行，总数是全部发布者", async ({page, admin}) => {
        seedMany(admin);
        await openPublishers(page);
        await expect(page.locator("[data-publisher-row]")).toHaveCount(4);
        await expect(row(page, "acme")).toHaveAttribute("data-state", "active");
        await expect(row(page, "acme-studio")).toHaveAttribute("data-state", "frozen");
        await expect(page.locator("[data-admin-total]")).toContainText("4");
        await expect(page.locator("[data-admin-pager]")).toHaveCount(0);
    });

    test("搜索只留名字含关键词的发布者，总数与状态个数按搜索后的结果算；再按状态筛选，总数与行数都对", async ({page, admin}) => {
        seedMany(admin);
        await openPublishers(page);
        await inputOf(page, "publisher-search").fill("acme");
        await buttonOf(page, "publisher-search-submit").click();
        await expect(page.locator("[data-publisher-row]")).toHaveCount(2);
        await expect(page.locator("[data-admin-total]")).toContainText("2");
        expect(admin.requests.at(-1)).toContain("q=acme");

        // 状态个数是搜索之后的：acme 与 acme-studio，一个正常一个已冻结。
        await page.locator("[data-publisher-state]").click();
        await expect(page.getByRole("option", {name: /^正常/u})).toContainText("1");
        await expect(page.getByRole("option", {name: /^已冻结/u})).toContainText("1");
        await page.getByRole("option", {name: /^已冻结/u}).click();

        await expect(page.locator("[data-publisher-row]")).toHaveCount(1);
        await expect(row(page, "acme-studio")).toHaveAttribute("data-state", "frozen");
        await expect(page.locator("[data-admin-total]")).toContainText("1");
        expect(admin.requests.at(-1)).toContain("state=frozen");
        expect(admin.requests.at(-1)).toContain("q=acme");
    });

    test("没有符合的发布者时显示空列表", async ({page, admin}) => {
        seedMany(admin);
        await openPublishers(page);
        await inputOf(page, "publisher-search").fill("不存在的名字");
        await buttonOf(page, "publisher-search-submit").click();
        await expect(page.locator("[data-publisher-row]")).toHaveCount(0);
        await expect(page.locator("[data-admin-empty]")).toBeVisible();
    });
});

test.describe("发布者：冻结、解冻、转让（输出 18）", () => {
    test("冻结的理由必填：空理由提示“请写理由”且没有写请求，写了之后这一行变已冻结、请求带理由", async ({page, admin}) => {
        seedMany(admin);
        await openPublishers(page);
        await buttonOf(row(page, "acme"), "publisher-freeze").click();
        const dialog = dialogOf(page, "freeze");
        await expect(dialog).toBeVisible();

        await dialog.getByRole("button", {name: "冻结"}).click();
        await expect(dialog.getByText("请写理由")).toBeVisible();
        await expect(row(page, "acme")).toHaveAttribute("data-state", "active");
        expect(admin.writes).toEqual([]);

        await inputOf(dialog, "reason-input").fill("多人投诉");
        await dialog.getByRole("button", {name: "冻结"}).click();
        await expect(row(page, "acme")).toHaveAttribute("data-state", "frozen");
        await expect(dialog).toHaveCount(0);
        expect(admin.writes.map((write) => `${write.method} ${write.path}`)).toEqual(["POST /admin/publishers/acme/freeze"]);
        expect(admin.writes[0]!.body).toEqual({reason: "多人投诉"});
        // 冻结之后这一行换成“解冻”入口。
        await expect(buttonOf(row(page, "acme"), "publisher-unfreeze")).toBeVisible();
        await expect(row(page, "acme").locator("[data-publisher-freeze]")).toHaveCount(0);
    });

    test("解冻的理由必填，写了之后这一行变正常、请求带理由", async ({page, admin}) => {
        seedMany(admin);
        await openPublishers(page);
        await expect(row(page, "acme").locator("[data-publisher-unfreeze]")).toHaveCount(0);
        await buttonOf(row(page, "acme-studio"), "publisher-unfreeze").click();
        const dialog = dialogOf(page, "unfreeze");
        await expect(dialog).toBeVisible();

        await dialog.getByRole("button", {name: "解冻"}).click();
        await expect(dialog.getByText("请写理由")).toBeVisible();
        expect(admin.writes).toEqual([]);

        await inputOf(dialog, "reason-input").fill("核实无误");
        await dialog.getByRole("button", {name: "解冻"}).click();
        await expect(row(page, "acme-studio")).toHaveAttribute("data-state", "active");
        expect(admin.writes.map((write) => `${write.method} ${write.path}`)).toEqual(["POST /admin/publishers/acme-studio/unfreeze"]);
        expect(admin.writes[0]!.body).toEqual({reason: "核实无误"});
    });

    test("转让要写新属主的用户名：空用户名不发请求、对话框留着，写了之后提交并关闭", async ({page, admin}) => {
        seedMany(admin);
        await openPublishers(page);
        await buttonOf(row(page, "muer"), "publisher-transfer").click();
        // 转让框里是一张带输入的表单，不是只有确认钮的确认框，所以角色是 dialog。
        const dialog = page.locator('[data-dialog="transfer"]');
        await expect(dialog).toBeVisible();

        await buttonOf(dialog, "transfer-submit").click();
        await inputOf(dialog, "transfer-username").fill("   ");
        await buttonOf(dialog, "transfer-submit").click();
        await expect(dialog).toBeVisible();
        expect(admin.writes).toEqual([]);

        await inputOf(dialog, "transfer-username").fill("lin2");
        await buttonOf(dialog, "transfer-submit").click();
        await expect(dialog).toHaveCount(0);
        expect(admin.writes.map((write) => `${write.method} ${write.path}`)).toEqual(["POST /admin/publishers/muer/transfer"]);
        expect(admin.writes[0]!.body).toEqual({username: "lin2"});
    });
});
