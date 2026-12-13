/**
 * 匿名浏览与首页不位移的黑盒场景，依据 Spec `site/market-web` 的输出 1、2 与验收 1、2：
 * `/me` 回 401 时公开页照常；首页骨架到内容；精选为空整块不画且精选以下第一个块的位置不再变化。
 */

import type {Page} from "@playwright/test";

import {arrived, expect, test} from "./fixtures";

/** 首页在精选与分类落定之后，三个块（分类、最近更新）都就绪。 */
async function homeSettled(page: Page): Promise<void> {
    await arrived(page, "home");
    await expect(page.locator('[data-block="categories"]')).toHaveAttribute("data-state", "ready");
    await expect(page.locator('[data-block="recent"]')).toHaveAttribute("data-state", "ready");
}

/** 取块的顶边（文档坐标）；块在才量，量之前先等它在，不用 `boundingBox` 去等不存在的元素。 */
async function blockTop(page: Page, block: string): Promise<number> {
    const target = page.locator(`[data-block="${block}"]`);
    await expect(target).toBeVisible();
    const box = await target.boundingBox();
    if (box === null) throw new Error(`块 ${block} 没有外框`);
    return box.y + (await page.evaluate(() => window.scrollY));
}

test.describe("匿名浏览（输出 1、验收 1）", () => {
    test("/me 回 401 时首页、列表、详情照常显示，顶栏会话格最终是匿名并有登录按钮，全程没有写请求", async ({page, fake}) => {
        expect(fake.session).toBe("anonymous");
        await page.goto("/");
        await homeSettled(page);
        await expect(page.locator("[data-session]").first()).toHaveAttribute("data-session", "anonymous");
        await expect(page.locator("[data-market-session]")).toHaveAttribute("data-state", "anonymous");
        await expect(page.locator("[data-market-login]")).toBeVisible();
        expect(fake.requests).toContain("GET /me");

        // 首页进分类入口，再进列表与详情。
        await page.locator("[data-category-tile]").first().click();
        await arrived(page, "plugins");
        await expect(page.locator('[data-block="plugins"]')).toHaveAttribute("data-state", "ready");
        await expect(page.locator("[data-plugin-card]").first()).toBeVisible();
        await page.locator("[data-plugin-card]").first().click();
        await arrived(page, "plugin-detail");
        await expect(page.locator("[data-install-button]")).toBeVisible();
        await expect(page.locator("[data-market-session]")).toHaveAttribute("data-state", "anonymous");

        expect(fake.requests.filter((request) => !request.startsWith("GET "))).toEqual([]);
    });

    test("直接打开列表页与详情页，/me 回 401 时内容照常，登录按钮在顶栏", async ({page}) => {
        await page.goto("/plugins");
        await expect(page.locator("[data-plugin-card]").first()).toBeVisible();
        await expect(page.locator("[data-market-session]")).toHaveAttribute("data-state", "anonymous");
        await expect(page.locator("[data-market-login]")).toBeVisible();

        await page.goto("/plugins/acme/outline");
        await arrived(page, "plugin-detail");
        await expect(page.locator("[data-install-button]")).toBeVisible();
        await expect(page.locator("[data-market-session]")).toHaveAttribute("data-state", "anonymous");
    });
});

test.describe("首页的骨架与不位移（输出 2、验收 2）", () => {
    test("精选与分类没落定时首屏是骨架，两个响应都落定后一起变成内容", async ({page, fake}) => {
        fake.featured = [{id: "acme.outline", note: "写长篇先理大纲"}];
        const releaseCategories = fake.hold("/catalog/categories");
        await page.goto("/");
        await arrived(page, "home");
        await expect(page.locator('[data-block="hero"]')).toHaveAttribute("data-state", "loading");
        // 精选已经回来也不先画：两个响应都落定才一起淡入。
        await expect.poll(() => fake.requests.includes("GET /catalog/featured")).toBe(true);
        await expect(page.locator('[data-block="hero"]')).toHaveAttribute("data-state", "loading");
        await expect(page.locator("[data-featured-item]")).toHaveCount(0);
        await expect(page.locator("[data-category-tile]")).toHaveCount(0);

        releaseCategories();
        await expect(page.locator('[data-block="hero"]')).toHaveAttribute("data-state", "ready");
        await homeSettled(page);
        await expect(page.locator("[data-featured-item]").first()).toBeVisible();
        await expect(page.locator("[data-category-tile]").first()).toBeVisible();
    });

    test("精选为空时整块不画，也不画错误行，精选以下第一个块（分类）在加载完成后不再位移", async ({page, fake}) => {
        expect(fake.featured).toEqual([]);
        const releaseRecent = fake.hold("/catalog/plugins?pageSize=8");
        await page.goto("/");
        await arrived(page, "home");
        await expect(page.locator('[data-block="hero"]')).toHaveAttribute("data-state", "ready");
        await expect(page.locator('[data-block="categories"]')).toHaveAttribute("data-state", "ready");
        // 最近更新还没落定：它之上的分类块已经在最终位置。
        await expect(page.locator('[data-block="recent"]')).toHaveAttribute("data-state", "loading");
        const early = await blockTop(page, "categories");

        releaseRecent();
        await homeSettled(page);
        // 精选块只留一个不占位的 empty 标记：没有标题、没有条目，也没有错误行。
        await expect(page.locator('[data-block="featured"]')).toHaveAttribute("data-state", "empty");
        await expect(page.locator('[data-block="featured"]')).toBeHidden();
        await expect(page.locator("[data-featured-item]")).toHaveCount(0);
        await expect(page.locator('[data-block-error="featured"]')).toHaveCount(0);
        await expect(page.getByRole("heading", {name: "精选"})).toHaveCount(0);
        const settledFirst = await blockTop(page, "categories");
        // 再等两帧，确认没有迟到的重排。
        await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
        const settledSecond = await blockTop(page, "categories");
        expect(settledSecond).toBe(settledFirst);
        expect(settledFirst).toBe(early);
    });

    test("精选有 4 个时画领衔卡加编号条目，分类块仍然只在精选之下", async ({page, fake}) => {
        fake.featured = [
            {id: "acme.outline", note: "写长篇先理大纲"},
            {id: "muer.persona", note: null},
            {id: "linyu.ink", note: null},
            {id: "qingyou.epub", note: null},
        ];
        await page.goto("/");
        await homeSettled(page);
        await expect(page.locator("[data-featured-item]")).toHaveCount(4);
        const featuredBottom = await page.locator('[data-block="featured"]').evaluate((element) => element.getBoundingClientRect().bottom + window.scrollY);
        expect(await blockTop(page, "categories")).toBeGreaterThanOrEqual(featuredBottom);
    });
});
