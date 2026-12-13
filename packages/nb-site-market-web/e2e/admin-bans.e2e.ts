/**
 * 管理区封禁，依据 Spec `site/market-web` 的输出 18：列出、新增、撤销（撤销写理由）。
 */

import type {Page} from "@playwright/test";

import {adminReady, banItem, buttonOf, dialogOf, inputOf} from "./admin-helpers";
import {expect, test} from "./fixtures";

test.beforeEach(({fake}) => {
    fake.session = "admin";
});

const form = (page: Page) => page.locator("[data-ban-form]");
const section = (page: Page) => page.locator('[data-admin-section="bans"]');

async function openBans(page: Page): Promise<void> {
    await page.goto("/admin/bans");
    await adminReady(page, "bans");
}

test.describe("封禁：列出与新增（输出 18）", () => {
    test("列表里生效中与已撤销的封禁各一行，状态写在行上；版本范围缺省是 *", async ({page, admin}) => {
        admin.bans.push(banItem(2, "linyu.ink", {versions: "<1.2.0"}), banItem(1, "acme.cover", {revokedAt: "2026-12-11T12:00:00.000Z", revokedBy: {kind: "admin", userId: 7}}));
        await openBans(page);
        await expect(page.locator('[data-ban-row="2"]')).toHaveAttribute("data-state", "active");
        await expect(page.locator('[data-ban-row="1"]')).toHaveAttribute("data-state", "revoked");
        await expect(page.locator('[data-ban-row="2"]')).toContainText("linyu.ink");
        await expect(page.locator('[data-ban-row="2"]')).toContainText("<1.2.0");
        await expect(inputOf(page, "ban-versions")).toHaveValue("*");
    });

    test("表单不完整时本地提示、没有写请求，表单内容保留；补全后才发出一次写请求", async ({page, admin}) => {
        await openBans(page);
        await buttonOf(page, "ban-submit").click();
        await expect(section(page).getByText("都要填")).toBeVisible();

        await inputOf(page, "ban-id").fill("linyu.ink");
        await inputOf(page, "ban-versions").fill("");
        await inputOf(page, "ban-reason").fill("含恶意代码");
        await buttonOf(page, "ban-submit").click();
        await expect(section(page).getByText("都要填")).toBeVisible();
        await expect(inputOf(page, "ban-id")).toHaveValue("linyu.ink");
        await expect(inputOf(page, "ban-reason")).toHaveValue("含恶意代码");
        expect(admin.writes).toEqual([]);

        await inputOf(page, "ban-versions").fill("*");
        await buttonOf(page, "ban-submit").click();
        await expect(page.locator("[data-ban-row]")).toHaveCount(1);
        expect(admin.writes.map((write) => `${write.method} ${write.path}`)).toEqual(["POST /admin/bans"]);
    });

    test("新增成功：列表出现这一行（生效中），请求带四个字段，表单清空、版本范围回到 *", async ({page, admin}) => {
        await openBans(page);
        await inputOf(page, "ban-id").fill("acme.wordgoal");
        await inputOf(page, "ban-versions").fill("<3.0.0");
        await inputOf(page, "ban-reason").fill("计数有误");
        await inputOf(page, "ban-note").fill("作者已知");
        await buttonOf(page, "ban-submit").click();

        const row = page.locator('[data-ban-row="1"]');
        await expect(row).toBeVisible();
        await expect(row).toHaveAttribute("data-state", "active");
        await expect(row).toContainText("acme.wordgoal");
        await expect(row).toContainText("<3.0.0");
        expect(admin.writes[0]!.body).toEqual({id: "acme.wordgoal", versions: "<3.0.0", reason: "计数有误", note: "作者已知"});
        await expect(inputOf(page, "ban-id")).toHaveValue("");
        await expect(inputOf(page, "ban-reason")).toHaveValue("");
        await expect(inputOf(page, "ban-note")).toHaveValue("");
        await expect(inputOf(page, "ban-versions")).toHaveValue("*");
    });
});

test.describe("封禁：撤销（输出 18）", () => {
    test("撤销的理由必填：空理由提示“请写理由”且没有写请求，写了之后这一行变已撤销、请求带理由", async ({page, admin}) => {
        admin.bans.push(banItem(1, "linyu.ink"));
        await openBans(page);
        await buttonOf(page.locator('[data-ban-row="1"]'), "ban-revoke").click();
        const dialog = dialogOf(page, "revoke-ban");
        await expect(dialog).toBeVisible();

        await dialog.getByRole("button", {name: "撤销"}).click();
        await expect(dialog.getByText("请写理由")).toBeVisible();
        await expect(page.locator('[data-ban-row="1"]')).toHaveAttribute("data-state", "active");
        expect(admin.writes).toEqual([]);

        await inputOf(dialog, "reason-input").fill("误封");
        await dialog.getByRole("button", {name: "撤销"}).click();
        await expect(page.locator('[data-ban-row="1"]')).toHaveAttribute("data-state", "revoked");
        await expect(dialog).toHaveCount(0);
        expect(admin.writes.map((write) => `${write.method} ${write.path}`)).toEqual(["POST /admin/bans/1/revoke"]);
        expect(admin.writes[0]!.body).toEqual({reason: "误封"});
    });
});
