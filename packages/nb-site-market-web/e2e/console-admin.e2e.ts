/**
 * 管理员在同一插件页，依据 Spec `site/market-web` 的输出 14、16：
 * 是不是属主看插件的发布者名在不在 `/me.publishers` 里；管理员处理别人的插件时撤下与下架理由必填，多出恢复、释放登记、清除副本问题。
 */

import type {Page} from "@playwright/test";
import type {PluginDetail, PluginVersion} from "@notnotype/nb-site-market-contract";

import {buttonOf, consolePluginReady, dialogOf, inputOf, managedPlugin, managedVersion, writesTo} from "./console-helpers";
import {arrived, expect, test} from "./fixtures";

/** 别人的插件：发布者 `other` 不在 `account.publishers`（缺省只有 `acme`）里。 */
const ID = "other.tool";
const PAGE = "/console/plugins/other/tool";
const VERSIONS: PluginVersion[] = [managedVersion("1.4.0", "included"), managedVersion("1.3.0", "included", {hostedProblem: "附件换过"}), managedVersion("1.2.0", "pending", {pendingReasons: ["first"]})];

/** 按 id 查插件页就绪：门开着、页面过渡落定（过渡中输入框会被换掉，这时填的字丢在旧页里）。 */
async function lookupReady(page: Page): Promise<void> {
    await expect(page.locator('[data-market-account="admin"]')).toHaveAttribute("data-gate", "open");
    await expect(page.locator('[data-block="lookup"]')).toBeVisible();
    await expect(page.locator("[data-nb-site-transitioning]")).toHaveCount(0);
}

const plugin = (patch: Partial<PluginDetail> = {}): PluginDetail => managedPlugin(ID, {repository: "other/tool", versions: VERSIONS, ...patch});

test.describe("管理员处理别人的插件（输出 14）", () => {
    test.beforeEach(({fake}) => {
        fake.session = "admin";
    });

    test("没有“立即检查”“改仓库地址”“版本重新检查”，有管理员提示和下架入口", async ({page, account}) => {
        account.managed.set(ID, plugin({verified: false, source: null, versions: [managedVersion("1.0.0", "check_failed", {failure: {code: "checksum-mismatch", detail: null, host: null}})]}));
        await page.goto(PAGE);
        await consolePluginReady(page, ID);
        await expect(page.locator("[data-admin-note]")).toBeVisible();
        await expect(page.locator("[data-check-now]")).toHaveCount(0);
        await expect(page.locator("[data-change-repo]")).toHaveCount(0);
        await expect(page.locator("[data-version-recheck]")).toHaveCount(0);
        await expect(page.locator("[data-delete-registration]")).toHaveCount(0);
        await expect(buttonOf(page, "delist")).toBeVisible();
    });

    test("自己是属主（发布者名在 /me.publishers 里）的管理员看到的是作者版：有立即检查，没有管理员提示", async ({page, account}) => {
        account.managed.set("acme.outline", managedPlugin("acme.outline", {versions: [managedVersion("1.0.0", "included")]}));
        await page.goto("/console/plugins/acme/outline");
        await consolePluginReady(page, "acme.outline");
        await expect(buttonOf(page, "check-now")).toBeVisible();
        await expect(page.locator("[data-admin-note]")).toHaveCount(0);
        await expect(page.locator("[data-admin-restore]")).toHaveCount(0);
        await expect(page.locator("[data-admin-release]")).toHaveCount(0);
    });

    test("撤下的理由必填：空理由与只有空白都提示“请写理由”且没有写请求，写了之后才成功，走管理员接口", async ({page, account}) => {
        account.managed.set(ID, plugin());
        await page.goto(PAGE);
        await consolePluginReady(page, ID);
        await buttonOf(page.locator('[data-version-row="1.4.0"]'), "version-withdraw").click();
        const dialog = dialogOf(page, "withdraw");
        await expect(dialog).toBeVisible();

        await dialog.getByRole("button", {name: "撤下"}).click();
        await expect(dialog.getByText("请写理由")).toBeVisible();
        await inputOf(dialog, "reason-input").fill("   ");
        await dialog.getByRole("button", {name: "撤下"}).click();
        await expect(dialog.getByText("请写理由")).toBeVisible();
        await expect(page.locator('[data-version-row="1.4.0"]')).toHaveAttribute("data-state", "included");

        await inputOf(dialog, "reason-input").fill("含恶意代码");
        await dialog.getByRole("button", {name: "撤下"}).click();
        await expect(page.locator('[data-version-row="1.4.0"]')).toHaveAttribute("data-state", "withdrawn");
        await expect(dialog).toHaveCount(0);
        // 空理由的两次点击没有到假接口：只有写了理由的这一次。
        expect(account.writes.map((write) => `${write.method} ${write.path}`)).toEqual([`POST /admin/plugins/${ID}/versions/1.4.0/withdraw`]);
        expect(account.writes[0]!.body).toEqual({reason: "含恶意代码"});
    });

    test("下架的理由必填：空理由提示“请写理由”且没有写请求，写了之后状态变已下架", async ({page, account}) => {
        account.managed.set(ID, plugin());
        await page.goto(PAGE);
        await consolePluginReady(page, ID);
        await buttonOf(page, "delist").click();
        const dialog = dialogOf(page, "delist");
        await dialog.getByRole("button", {name: "下架"}).click();
        await expect(dialog.getByText("请写理由")).toBeVisible();
        await expect(page.locator("[data-plugin-status]")).toHaveAttribute("data-status", "verified");

        await inputOf(dialog, "reason-input").fill("违反规则");
        await dialog.getByRole("button", {name: "下架"}).click();
        await expect(page.locator("[data-plugin-status]")).toHaveAttribute("data-status", "delisted");
        expect(account.writes.map((write) => `${write.method} ${write.path}`)).toEqual([`POST /admin/plugins/${ID}/delist`]);
        expect(account.writes[0]!.body).toEqual({reason: "违反规则"});
    });

    test("已下架的插件有“恢复”，确认后状态回到已验证；没下架的没有恢复入口", async ({page, account}) => {
        account.managed.set(ID, plugin({delisted: true}));
        await page.goto(PAGE);
        await consolePluginReady(page, ID);
        await expect(page.locator("[data-plugin-status]")).toHaveAttribute("data-status", "delisted");
        await buttonOf(page, "admin-restore").click();
        const dialog = dialogOf(page, "restore");
        await expect(dialog).toBeVisible();
        await dialog.getByRole("button", {name: "恢复"}).click();
        await expect(page.locator("[data-plugin-status]")).toHaveAttribute("data-status", "verified");
        await expect(page.locator("[data-admin-restore]")).toHaveCount(0);
        expect(writesTo(account.writes, "POST", `/admin/plugins/${ID}/restore`)).toHaveLength(1);
    });

    test("未验证的登记有“释放登记”，已验证的没有；从按 id 查插件进来，释放后回到 /admin/plugins", async ({page, account}) => {
        account.managed.set(ID, plugin({verified: false, source: null, versions: []}));
        account.managed.set("other.live", managedPlugin("other.live", {versions: [managedVersion("1.0.0", "included")]}));

        await page.goto("/admin/plugins");
        await lookupReady(page);
        await inputOf(page, "lookup-id").fill("other.live");
        await buttonOf(page, "lookup-submit").click();
        await consolePluginReady(page, "other.live");
        await expect(page.locator("[data-admin-release]")).toHaveCount(0);

        await page.goBack();
        await expect(page).toHaveURL(/\/admin\/plugins$/u);
        await lookupReady(page);
        await inputOf(page, "lookup-id").fill(ID);
        await buttonOf(page, "lookup-submit").click();
        await consolePluginReady(page, ID);
        await buttonOf(page, "admin-release").click();
        const dialog = dialogOf(page, "release");
        await expect(dialog).toBeVisible();
        await dialog.getByRole("button", {name: "释放"}).click();

        await expect(page).toHaveURL(/\/admin\/plugins$/u);
        await lookupReady(page);
        expect(writesTo(account.writes, "POST", `/admin/plugins/${ID}/release`)).toHaveLength(1);
        expect(account.managed.has(ID)).toBe(false);
    });

    test("有副本问题的版本显示问题并有“清除副本问题”，清除后问题说明消失；没有问题的版本没有这个按钮", async ({page, account}) => {
        account.managed.set(ID, plugin());
        await page.goto(PAGE);
        await consolePluginReady(page, ID);
        const problem = page.locator('[data-version-row="1.3.0"]');
        await expect(problem.locator("[data-version-notes]")).toContainText("附件换过");
        await expect(page.locator("[data-admin-clear-problem]")).toHaveCount(1);
        await expect(buttonOf(page.locator('[data-version-row="1.4.0"]'), "admin-clear-problem")).toHaveCount(0);

        await buttonOf(problem, "admin-clear-problem").click();
        // 清除不需要理由，点一下就成，没有确认框。
        await expect(page.locator("[data-admin-clear-problem]")).toHaveCount(0);
        await expect(page.locator('[role="alertdialog"]')).toHaveCount(0);
        await expect(page.locator('[data-version-row="1.3.0"] [data-version-notes]')).toHaveCount(0);
        expect(writesTo(account.writes, "POST", `/admin/plugins/${ID}/versions/1.3.0/hosted-problem/clear`)).toHaveLength(1);
    });
});

test.describe("非管理员看别人的插件", () => {
    test("得到未找到页，页上没有别人插件的内容", async ({page, fake, account}) => {
        fake.session = "user";
        account.managed.set(ID, plugin());
        await page.goto(PAGE);
        await arrived(page, "not-found");
        await expect(page.locator("[data-market-not-found]")).toBeVisible();
        await expect(page.locator("[data-plugin-id]")).toHaveCount(0);
        await expect(page.locator("[data-version-row]")).toHaveCount(0);
    });
});
