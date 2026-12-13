/**
 * 首页与分类目录页的黑盒场景，依据 Spec `site/market-web` 的输出 2、3、9：
 * 精选的领衔项与编号项、进详情、分类入口进列表、精选失败按空处理、最近更新的失败与重试、分类目录页。
 */

import type {Page} from "@playwright/test";

import {arrived, expect, test} from "./fixtures";

const FOUR = [
    {id: "acme.outline", note: "写长篇先理大纲"},
    {id: "muer.persona", note: null},
    {id: "linyu.ink", note: "夜里写作不刺眼"},
    {id: "qingyou.epub", note: null},
];

async function homeSettled(page: Page): Promise<void> {
    await arrived(page, "home");
    await expect(page.locator('[data-block="hero"]')).toHaveAttribute("data-state", "ready");
    await expect(page.locator('[data-block="recent"]')).toHaveAttribute("data-state", "ready");
}

test.describe("首页的精选（输出 2）", () => {
    test("有 4 个精选时一张领衔项加三条编号项，领衔项写着编辑语，没有编辑语的用插件自己的说明", async ({page, fake}) => {
        fake.featured = FOUR;
        await page.goto("/");
        await homeSettled(page);

        const items = page.locator("[data-featured-item]");
        await expect(items).toHaveCount(4);
        for (const [index, slot] of FOUR.entries()) {
            await expect(items.nth(index)).toHaveAttribute("data-featured-id", slot.id);
            await expect(items.nth(index)).toHaveAttribute("data-featured-item", String(index));
        }
        await expect(items.nth(0)).toContainText("写长篇先理大纲");
        await expect(items.nth(2)).toContainText("夜里写作不刺眼");
        // 没有编辑语的条目用插件自己的一行说明。
        await expect(items.nth(1)).toContainText("让 Agent 按人物卡回答");
        await expect(items.nth(3)).toContainText("把作品导出成带目录、封面与脚注的 EPUB");
    });

    test("精选不足 4 个时领衔项占满整宽，比有 4 个时更宽", async ({page, fake}) => {
        fake.featured = FOUR.slice(0, 1);
        await page.goto("/");
        await homeSettled(page);
        await expect(page.locator("[data-featured-item]")).toHaveCount(1);
        const solo = await page.locator("[data-featured-item]").boundingBox();

        fake.featured = FOUR;
        await page.reload();
        await homeSettled(page);
        await expect(page.locator("[data-featured-item]")).toHaveCount(4);
        const spread = await page.locator('[data-featured-item="0"]').boundingBox();
        expect(solo!.width).toBeGreaterThan(spread!.width + 100);
    });

    test("点精选项进入该插件的详情页", async ({page, fake}) => {
        fake.featured = FOUR;
        await page.goto("/");
        await homeSettled(page);
        await page.locator('[data-featured-id="muer.persona"]').getByRole("link").first().click();
        await arrived(page, "plugin-detail");
        await expect(page).toHaveURL(/\/plugins\/muer\/persona$/u);
        await expect(page.locator("[data-install-button]")).toBeVisible();
    });

    test("精选接口失败按空处理：首页没有精选也没有错误行，分类与最近更新照常", async ({page, fake}) => {
        fake.failures.set("/catalog/featured", {error: "unavailable"});
        await page.goto("/");
        await homeSettled(page);
        await expect.poll(() => fake.requests.includes("GET /catalog/featured")).toBe(true);
        await expect(page.locator('[data-block="featured"]')).toHaveAttribute("data-state", "empty");
        await expect(page.locator("[data-featured-item]")).toHaveCount(0);
        await expect(page.locator('[data-block-error="featured"]')).toHaveCount(0);
        await expect(page.locator('[data-block-error="hero"]')).toHaveCount(0);
        await expect(page.locator("[data-category-tile]").first()).toBeVisible();
        await expect(page.locator('[data-block="recent"] [data-plugin-card]').first()).toBeVisible();
    });
});

test.describe("首页的分类入口与最近更新（输出 2）", () => {
    test("分类入口列出全部分类与个数，点一个进入按它筛选的列表", async ({page}) => {
        await page.goto("/");
        await homeSettled(page);
        await expect(page.locator("[data-category-tile]")).toHaveCount(14);
        await expect(page.locator('[data-category-tile="writing"]')).toContainText("4");

        await page.locator('[data-category-tile="writing"]').click();
        await expect(page).toHaveURL(/\/plugins\?category=writing$/u);
        await arrived(page, "plugins");
        await expect(page.locator('[data-block="plugins"]')).toHaveAttribute("data-state", "ready");
        const ids = await page.locator("[data-plugin-card]").evaluateAll((cards) => cards.map((card) => card.getAttribute("data-plugin-card")));
        expect(ids.sort()).toEqual(["acme.outline", "linyu.polish", "linyu.typewriter", "qingyou.scratch"]);
    });

    test("“全部插件”入口进入没有筛选的列表", async ({page}) => {
        await page.goto("/");
        await homeSettled(page);
        await page.locator("[data-market-all]").click();
        await expect(page).toHaveURL(/\/plugins$/u);
        await arrived(page, "plugins");
        await expect(page.locator("[data-plugin-card]").first()).toBeVisible();
    });

    test("最近更新失败时只在该块画一行错误并给重试，其余块照常，重试后恢复", async ({page, fake}) => {
        fake.failures.set("/catalog/plugins?", {error: "unavailable", times: 1});
        await page.goto("/");
        await arrived(page, "home");
        await expect(page.locator('[data-block="recent"]')).toHaveAttribute("data-state", "error");
        await expect(page.locator('[data-block-error="recent"]')).toBeVisible();
        await expect(page.locator('[data-block="hero"]')).toHaveAttribute("data-state", "ready");
        await expect(page.locator("[data-category-tile]").first()).toBeVisible();

        await page.locator('[data-retry="recent"]').click();
        await expect(page.locator('[data-block="recent"]')).toHaveAttribute("data-state", "ready");
        await expect(page.locator('[data-block="recent"] [data-plugin-card]').first()).toBeVisible();
        await expect(page.locator('[data-block-error="recent"]')).toHaveCount(0);
    });
});

test.describe("分类目录页（输出 3）", () => {
    test("按分类表的顺序列出每个分类，点一个进入按它筛选的列表", async ({page}) => {
        await page.goto("/categories");
        await arrived(page, "categories");
        const rows = page.locator("[data-category-row]");
        await expect(rows).toHaveCount(14);
        await expect(rows.first()).toHaveAttribute("data-category-row", "writing");
        await expect(rows.last()).toHaveAttribute("data-category-row", "other");
        await expect(page.locator('[data-category-row="research"]')).toContainText("资料");

        await page.locator('[data-category-row="research"]').click();
        await expect(page).toHaveURL(/\/plugins\?category=research$/u);
        await expect(page.locator('[data-plugin-card="acme.clip"]')).toBeVisible();
        await expect(page.locator("[data-plugin-card]")).toHaveCount(1);
    });
});
