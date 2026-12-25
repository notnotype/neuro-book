/**
 * 书架右上角的账号头像（docs/specs/workbench/bookshelf.md、docs/specs/runtime/account-login.md“界面”）：对着假官方站走真实的登录与退出。
 * 夹具缺省关掉首次引导的自动弹出，所以书架直接可见。登录在新标签页里完成（授权地址由假站点自动批准，被带回产品服务端的回调地址）。
 */

import {randomUUID} from "node:crypto";
import {mkdir, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {expect, test} from "@playwright/test";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {startProductServer} from "./fixtures";
import type {ProductServer} from "./fixtures";
import {startAccountSite, writeIssuerSettings} from "./support/account-site";
import type {AccountSite} from "./support/account-site";

let tmp = "";
let server: ProductServer | null = null;
let site: AccountSite | null = null;

test.use({viewport: {width: 1440, height: 900}, locale: "zh-CN"});

test.beforeEach(async () => {
    tmp = await createTestTmpRoot("neuro-book-e2e", "account-shelf");
    const stateRoot = join(tmp, "state");
    const projectDir = join(tmp, "Book");
    const id = randomUUID();
    await mkdir(join(projectDir, ".nbook"), {recursive: true});
    await writeFile(join(projectDir, ".nbook/project.json"), JSON.stringify({schema: 1, id}));
    await mkdir(join(stateRoot, "user"), {recursive: true});
    await writeFile(join(stateRoot, "projects.json"), JSON.stringify({schema: 1, projects: [{id, name: "长夜行", path: projectDir}]}));
    site = await startAccountSite();
    await writeIssuerSettings(stateRoot, site.origin);
    server = await startProductServer(stateRoot, {env: {HOME: tmp}});
});

test.afterEach(async () => {
    if (server !== null) expect(await server.stop()).toBe(0);
    server = null;
    await site?.stop();
    site = null;
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

test("头像：未登录点开是登录面板；登录在新标签页完成后头像显示名字首字，浮层里是名字与用户名；退出回到未登录", async ({page}) => {
    // 完成页平时会自己关掉；这里关掉这一步，才看得到页面内容。
    await page.context().addInitScript(() => {
        window.close = () => undefined;
    });
    await page.goto(server!.url);
    const avatar = page.locator("[data-account-avatar]");
    await expect(avatar).toBeVisible();
    await expect(avatar).toHaveAttribute("aria-label", "登录 NeuroBook");

    await avatar.click();
    await expect(page.locator("[data-account-phase='signed-out']")).toBeVisible();
    const popup = page.context().waitForEvent("page");
    await page.locator("[data-account-login]").click();
    const callback = await popup;
    await callback.waitForLoadState("domcontentloaded");
    await expect(callback.locator("[data-callback-outcome='completed']")).toBeVisible();
    await expect(callback.locator("body")).toContainText(/登录已完成\s*可关闭此页面返回 NeuroBook/u);
    // 不是把标签页带进应用：地址仍是回调路径，页面里没有书架。
    expect(callback.url()).toContain("/api/nbook.account/callback");
    await expect(callback.locator("[data-bookshelf-page]")).toHaveCount(0);
    await callback.close();

    // 回到书架页：状态自己更新（等待授权时在轮询）。
    await expect(avatar).toContainText("小");
    await expect(avatar).toHaveAttribute("aria-label", /小夏/u);
    await expect(page.locator("[data-account-name]")).toContainText("小夏");
    await expect(page.locator("[data-account-phase='signed-in']")).toContainText("@xiaoxia");

    await page.locator("[data-account-logout]").click();
    await expect(page.locator("[data-account-phase='signed-out']")).toBeVisible();
    await expect(avatar).toHaveAttribute("aria-label", "登录 NeuroBook");
    await expect(avatar).not.toContainText("小");
});

test("等待授权时可以取消；取消后回到未登录，授权地址作废", async ({page}) => {
    // 授权页不批准：关掉自动批准的假站点没有这个开关，所以把弹出窗口拦下来、不让它走完。
    await page.context().route("**/api/identity/auth/oauth2/authorize**", (route) => route.abort());
    await page.goto(server!.url);
    await page.locator("[data-account-avatar]").click();
    const popup = page.context().waitForEvent("page");
    await page.locator("[data-account-login]").click();
    await (await popup).close();
    await expect(page.locator("[data-account-phase='pending']")).toBeVisible();
    // 登录页被关了或没弹出来：等待时一直留着能点的地址。
    await expect(page.locator("[data-account-login-link]")).toHaveAttribute("href", /oauth2\/authorize/u);
    await page.locator("[data-account-cancel]").click();
    await expect(page.locator("[data-account-phase='signed-out']")).toBeVisible();
});
