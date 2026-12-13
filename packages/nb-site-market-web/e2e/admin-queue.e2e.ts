/**
 * 管理区待批准队列，依据 Spec `site/market-web` 的输出 15 与验收 5：
 * 首发批准不带理由、请求体只有版本号清单；待批理由含“来源”的版本先批来源、在此之前置灰；拒绝逐版本且理由必填；
 * 发布者名与仓库所有者不一致时有并排对照框；来源变更旧路径划线、批准与拒绝（理由必填）在行尾。
 */

import type {Page} from "@playwright/test";

import {adminReady, buttonOf, dialogOf, inputOf, isStruck} from "./admin-helpers";
import {queuedSource, queuedVersion} from "./fake-admin";
import {expect, test} from "./fixtures";
import {writesTo} from "./console-helpers";

test.beforeEach(({fake}) => {
    fake.session = "admin";
});

const group = (page: Page, id: string) => page.locator(`[data-queue-group="${id}"]`);
const item = (page: Page, id: string, version: string) => group(page, id).locator(`[data-queue-item="${version}"]`);
const checkbox = (page: Page, id: string, version: string) => item(page, id, version).locator('input[type="checkbox"]');
/** 复选框本身是视觉隐藏的，点它外面的标签（`data-queue-select`）；状态仍读复选框。 */
const toggle = (page: Page, id: string, version: string) => item(page, id, version).locator("[data-queue-select]").click();

async function openQueue(page: Page): Promise<void> {
    await page.goto("/admin");
    await adminReady(page, "queue");
}

test.describe("待批准：首发版本批准（输出 15）", () => {
    test("勾选的版本一起批准，请求体只有版本号清单、没有理由，成功后这些版本从队列消失、没勾的留着", async ({page, admin}) => {
        admin.versions.push(queuedVersion("acme.outline", "1.1.0"), queuedVersion("acme.outline", "1.0.0"), queuedVersion("muer.persona", "0.9.3"));
        await openQueue(page);
        const approve = buttonOf(group(page, "acme.outline"), "approve");
        await expect(approve).toContainText("2");

        await toggle(page, "acme.outline", "1.1.0");
        await expect(checkbox(page, "acme.outline", "1.1.0")).not.toBeChecked();
        await expect(approve).toContainText("1");
        await approve.click();

        await expect(item(page, "acme.outline", "1.0.0")).toHaveCount(0);
        await expect(item(page, "acme.outline", "1.1.0")).toBeVisible();
        await expect(item(page, "muer.persona", "0.9.3")).toBeVisible();
        const writes = writesTo(admin.writes, "POST", "/admin/plugins/acme.outline/approve");
        expect(writes).toHaveLength(1);
        expect(writes[0]!.body).toEqual({versions: ["1.0.0"]});
        expect(admin.writes).toHaveLength(1);
    });

    test("组头的插件链接指向控制台里这个插件的页面", async ({page, admin}) => {
        admin.versions.push(queuedVersion("acme.outline", "1.0.0"));
        await openQueue(page);
        await expect(group(page, "acme.outline").locator("[data-queue-open]")).toHaveAttribute("href", "/console/plugins/acme/outline");
    });

    test("没有等待批准的内容时显示空队列", async ({page, admin}) => {
        expect(admin.versions).toEqual([]);
        await openQueue(page);
        await expect(page.locator('[data-block="queue"] [data-admin-empty]')).toBeVisible();
        await expect(page.locator("[data-queue-group]")).toHaveCount(0);
    });
});

test.describe("待批准：先批来源（输出 15、验收 5）", () => {
    const seed = (admin: {versions: unknown[]; sources: unknown[]}): void => {
        admin.versions.push(queuedVersion("muer.persona", "0.9.3", {reasons: ["source"]}), queuedVersion("muer.persona", "0.9.2", {reasons: ["first"]}));
        admin.sources.push(queuedSource("muer.persona"));
    };

    test("待批理由含“来源”的版本复选框置灰并写“先批准来源”，同一插件别的版本不受影响", async ({page, admin}) => {
        seed(admin);
        await openQueue(page);
        await expect(checkbox(page, "muer.persona", "0.9.3")).toBeDisabled();
        await expect(item(page, "muer.persona", "0.9.3").locator("[data-source-first]")).toContainText("先批准来源");
        await expect(checkbox(page, "muer.persona", "0.9.2")).toBeEnabled();
        await expect(item(page, "muer.persona", "0.9.2").locator("[data-source-first]")).toHaveCount(0);
    });

    test("先批准来源之后重读队列，这个版本才能勾选批准", async ({page, admin}) => {
        seed(admin);
        await openQueue(page);
        await expect(checkbox(page, "muer.persona", "0.9.3")).toBeDisabled();

        await buttonOf(group(page, "muer.persona"), "source-approve").click();
        await expect(group(page, "muer.persona").locator('[data-queue-item="source"]')).toHaveCount(0);
        const approved = writesTo(admin.writes, "POST", "/admin/plugins/muer.persona/source/approve");
        expect(approved).toHaveLength(1);
        // 请求体是管理员看到的新来源，库里与它不一致服务端才回 review_stale。
        expect(approved[0]!.body).toEqual({repoId: 2, path: "new/path"});

        await expect(checkbox(page, "muer.persona", "0.9.3")).toBeEnabled();
        await expect(item(page, "muer.persona", "0.9.3").locator("[data-source-first]")).toHaveCount(0);
        await toggle(page, "muer.persona", "0.9.3");
        await expect(checkbox(page, "muer.persona", "0.9.3")).toBeChecked();
        await buttonOf(group(page, "muer.persona"), "approve").click();
        await expect(item(page, "muer.persona", "0.9.3")).toHaveCount(0);
        const versions = writesTo(admin.writes, "POST", "/admin/plugins/muer.persona/approve");
        expect(versions).toHaveLength(1);
        expect((versions[0]!.body as {versions: string[]}).versions).toContain("0.9.3");
    });

    test("来源变更项旧路径划线、新路径不划线，批准与拒绝都在这一行", async ({page, admin}) => {
        seed(admin);
        await openQueue(page);
        const source = group(page, "muer.persona").locator('[data-queue-item="source"]');
        await expect(source.locator("[data-source-old]")).toHaveText("old/path");
        await expect(source.locator("[data-source-new]")).toHaveText("new/path");
        expect(await isStruck(source.locator("[data-source-old]"))).toBe(true);
        expect(await isStruck(source.locator("[data-source-new]"))).toBe(false);
        await expect(buttonOf(source, "source-approve")).toBeVisible();
        await expect(buttonOf(source, "source-reject")).toBeVisible();
    });

    test("拒绝来源的理由必填：空理由与只有空白都提示“请写理由”且没有写请求，写了之后来源项消失、请求带理由", async ({page, admin}) => {
        seed(admin);
        await openQueue(page);
        await buttonOf(group(page, "muer.persona"), "source-reject").click();
        const dialog = dialogOf(page, "reject-source");
        await expect(dialog).toBeVisible();

        await dialog.getByRole("button", {name: "拒绝"}).click();
        await expect(dialog.getByText("请写理由")).toBeVisible();
        await inputOf(dialog, "reason-input").fill("   ");
        await dialog.getByRole("button", {name: "拒绝"}).click();
        await expect(dialog.getByText("请写理由")).toBeVisible();
        await expect(group(page, "muer.persona").locator('[data-queue-item="source"]')).toBeVisible();
        expect(admin.writes).toEqual([]);

        await inputOf(dialog, "reason-input").fill("仓库不是作者的");
        await dialog.getByRole("button", {name: "拒绝"}).click();
        await expect(group(page, "muer.persona").locator('[data-queue-item="source"]')).toHaveCount(0);
        await expect(dialog).toHaveCount(0);
        expect(admin.writes.map((write) => `${write.method} ${write.path}`)).toEqual(["POST /admin/plugins/muer.persona/source/reject"]);
        expect(admin.writes[0]!.body).toEqual({reason: "仓库不是作者的"});
    });
});

test.describe("待批准：拒绝版本（输出 15）", () => {
    test("拒绝的理由必填：空理由提示“请写理由”且没有写请求，写了之后只这一个版本消失、请求带理由", async ({page, admin}) => {
        admin.versions.push(queuedVersion("linyu.ink", "1.3.0"), queuedVersion("linyu.ink", "1.2.0"));
        await openQueue(page);
        await buttonOf(item(page, "linyu.ink", "1.2.0"), "reject").click();
        const dialog = dialogOf(page, "reject");
        await expect(dialog).toBeVisible();

        await dialog.getByRole("button", {name: "拒绝"}).click();
        await expect(dialog.getByText("请写理由")).toBeVisible();
        await expect(item(page, "linyu.ink", "1.2.0")).toBeVisible();
        expect(admin.writes).toEqual([]);

        await inputOf(dialog, "reason-input").fill("含未声明的网络访问");
        await dialog.getByRole("button", {name: "拒绝"}).click();
        await expect(item(page, "linyu.ink", "1.2.0")).toHaveCount(0);
        await expect(dialog).toHaveCount(0);
        await expect(item(page, "linyu.ink", "1.3.0")).toBeVisible();
        expect(admin.writes.map((write) => `${write.method} ${write.path}`)).toEqual(["POST /admin/plugins/linyu.ink/versions/1.2.0/reject"]);
        expect(admin.writes[0]!.body).toEqual({reason: "含未声明的网络访问"});
    });
});

test.describe("待批准：发布者名与仓库所有者（输出 15）", () => {
    test("不一致的组头有并排对照框写着两个名字，一致的组没有", async ({page, admin}) => {
        admin.versions.push(queuedVersion("qingyou.epub", "1.0.0", {ownerMismatch: true}), queuedVersion("acme.outline", "1.0.0"));
        await openQueue(page);
        const compare = group(page, "qingyou.epub").locator("[data-owner-compare]");
        await expect(compare).toBeVisible();
        await expect(compare).toContainText("qingyou");
        await expect(compare).toContainText("someone-else");
        await expect(group(page, "acme.outline").locator("[data-owner-compare]")).toHaveCount(0);
        await expect(page.locator("[data-owner-compare]")).toHaveCount(1);
    });
});
