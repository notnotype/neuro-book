/**
 * 管理区的门、导航与按 id 查插件，依据 Spec `site/market-web` 的输出 10、16：
 * 非管理员进管理区回控制台；管理员在控制台有入口；九个分区都能到达并标出当前一个；输入插件 id 跳到控制台插件页，查不到显示未找到。
 */

import {adminReady, buttonOf, inputOf, SECTIONS} from "./admin-helpers";
import {consolePluginReady, consoleReady, managedPlugin, managedVersion} from "./console-helpers";
import {expect, test} from "./fixtures";

test.describe("管理区的门（输出 10）", () => {
    test("非管理员进管理区的任何分区都被送回控制台，控制台上没有管理入口", async ({page, fake, admin}) => {
        fake.session = "user";
        for (const section of SECTIONS) {
            await page.goto(section.path);
            await consoleReady(page);
            await expect(page).toHaveURL(/\/console$/u);
            await expect(page.locator('[data-market-page="admin"]')).toHaveCount(0);
        }
        await expect(page.locator("[data-console-admin-link]")).toHaveCount(0);
        // 没有拿到管理员数据：写请求为零（读请求是否发出不作要求，发出了也只会得到 forbidden）。
        expect(admin.writes).toEqual([]);
    });

    test("管理员在控制台有进入管理区的链接，点开到待批准", async ({page, fake, admin}) => {
        fake.session = "admin";
        await page.goto("/console");
        await consoleReady(page);
        await expect(page.locator("[data-console-admin-link]")).toBeVisible();
        await page.locator("[data-console-admin-link]").click();
        await expect(page).toHaveURL(/\/admin$/u);
        await adminReady(page, "queue");
        expect(admin.requests).toContain("GET /admin/queue");
    });
});

test.describe("管理区导航", () => {
    test.beforeEach(({fake, admin}) => {
        void admin;
        fake.session = "admin";
    });

    test("九个分区的导航入口都在，逐个点开到对应路径与分区，并且只高亮当前一个", async ({page}) => {
        await page.goto("/admin");
        await adminReady(page, "queue");
        await expect(page.locator("[data-admin-nav]")).toHaveCount(SECTIONS.length);
        for (const {key} of SECTIONS) await expect(page.locator(`[data-admin-nav="${key}"]`)).toBeVisible();

        // 先走一遍非待批准的分区，最后回到待批准，这样最后一步也是一次真实的导航。
        for (const {key, path} of [...SECTIONS.slice(1), SECTIONS[0]]) {
            await page.locator(`[data-admin-nav="${key}"]`).click();
            await expect(page).toHaveURL(new RegExp(`${path}$`, "u"));
            await adminReady(page, key);
            await expect(page.locator('[data-admin-nav][aria-current="page"]')).toHaveCount(1);
            await expect(page.locator(`[data-admin-nav="${key}"]`)).toHaveAttribute("aria-current", "page");
            await expect(page.locator("[data-admin-section]")).toHaveCount(1);
        }
    });

    test("直接打开每个分区的路径都落在对应分区，当前入口高亮", async ({page}) => {
        for (const {key, path} of SECTIONS) {
            await page.goto(path);
            await adminReady(page, key);
            await expect(page.locator(`[data-admin-nav="${key}"]`)).toHaveAttribute("aria-current", "page");
        }
    });
});

test.describe("按 id 查插件（输出 16）", () => {
    test.beforeEach(({fake, admin}) => {
        void admin;
        fake.session = "admin";
    });

    test("输入插件 id 提交后跳到控制台插件页 /console/plugins/<发布者>/<名字>", async ({page, account}) => {
        account.managed.set("other.tool", managedPlugin("other.tool", {repository: "other/tool", versions: [managedVersion("1.0.0", "included")]}));
        await page.goto("/admin/plugins");
        await adminReady(page, "plugins");
        await inputOf(page, "lookup-id").fill("other.tool");
        await buttonOf(page, "lookup-submit").click();
        await expect(page).toHaveURL(/\/console\/plugins\/other\/tool$/u);
        await consolePluginReady(page, "other.tool");
    });

    test("查不到的插件 id 显示未找到，留在查插件页，没有跳走", async ({page, account}) => {
        expect(account.managed.has("nobody.nothing")).toBe(false);
        await page.goto("/admin/plugins");
        await adminReady(page, "plugins");
        await inputOf(page, "lookup-id").fill("nobody.nothing");
        await buttonOf(page, "lookup-submit").click();
        await expect(page.locator('[data-block="lookup"]').getByText(/没有找到|未找到/u)).toBeVisible();
        await expect(page).toHaveURL(/\/admin\/plugins$/u);
    });
});
