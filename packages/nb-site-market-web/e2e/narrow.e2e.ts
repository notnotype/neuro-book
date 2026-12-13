/**
 * 窄屏（390×844）的黑盒场景，依据 Spec `site/market-web` 的输出 20：首页、列表、详情不横向溢出，详情的安装按钮看得见。
 */

import {SEED_PLUGINS, seedVersions} from "./fake-api";
import {arrived, expect, overflows, test} from "./fixtures";

test.use({
    viewport: {width: 390, height: 844},
    fakeOptions: {
        plugins: SEED_PLUGINS.map((entry) => (entry.id === "acme.outline" ? {...entry, versions: seedVersions("1.4.0")} : entry)),
        featured: [
            {id: "acme.outline", note: "写长篇先理大纲"},
            {id: "muer.persona", note: null},
            {id: "linyu.ink", note: "夜里写作不刺眼"},
            {id: "qingyou.epub", note: null},
        ],
    },
});

test.describe("窄屏 390×844（输出 20）", () => {
    test("首页（有 4 个精选）不横向溢出", async ({page}) => {
        await page.goto("/");
        await arrived(page, "home");
        await expect(page.locator('[data-block="hero"]')).toHaveAttribute("data-state", "ready");
        await expect(page.locator('[data-block="recent"]')).toHaveAttribute("data-state", "ready");
        await expect(page.locator("[data-featured-item]")).toHaveCount(4);
        expect(await overflows(page)).toBe(false);
    });

    test("首页（精选为空）不横向溢出", async ({page, fake}) => {
        fake.featured = [];
        await page.goto("/");
        await arrived(page, "home");
        await expect(page.locator('[data-block="hero"]')).toHaveAttribute("data-state", "ready");
        await expect(page.locator('[data-block="recent"]')).toHaveAttribute("data-state", "ready");
        await expect(page.locator("[data-category-tile]").first()).toBeVisible();
        expect(await overflows(page)).toBe(false);
    });

    test("列表不横向溢出", async ({page}) => {
        await page.goto("/plugins");
        await arrived(page, "plugins");
        await expect(page.locator('[data-block="plugins"]')).toHaveAttribute("data-state", "ready");
        await expect(page.locator("[data-plugin-card]").first()).toBeVisible();
        expect(await overflows(page)).toBe(false);
    });

    test("详情不横向溢出，安装按钮看得见且完整落在视口宽度内", async ({page}) => {
        await page.goto("/plugins/acme/outline");
        await arrived(page, "plugin-detail");
        await expect(page.locator('[data-block="plugin"]')).toHaveAttribute("data-state", "ready");
        const install = page.locator("[data-install-button]");
        await expect(install).toBeVisible();
        const box = await install.boundingBox();
        expect(box!.x).toBeGreaterThanOrEqual(0);
        expect(box!.x + box!.width).toBeLessThanOrEqual(390);
        expect(await overflows(page)).toBe(false);
        // 展开全部版本后表格也不撑出页面。
        await page.locator("[data-versions-toggle]").click();
        await expect(page.locator("[data-version-row]")).toHaveCount(7);
        expect(await overflows(page)).toBe(false);
    });

    test("分类目录页与作者主页不横向溢出", async ({page}) => {
        await page.goto("/categories");
        await arrived(page, "categories");
        await expect(page.locator("[data-category-row]").first()).toBeVisible();
        expect(await overflows(page)).toBe(false);

        await page.goto("/publishers/acme");
        await arrived(page, "publisher");
        await expect(page.locator("[data-plugin-card]").first()).toBeVisible();
        expect(await overflows(page)).toBe(false);
    });
});
