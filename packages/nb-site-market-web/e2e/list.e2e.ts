/**
 * 插件列表的黑盒场景，依据 Spec `site/market-web` 的输出 4、9：
 * 提交式搜索、分类与标签与排序写进查询串、翻页与越界、清除筛选与空态、`rate_limited` 倒计时、失败重试、快速连续提交只显示最后一次。
 * 假接口的 `pageSize` 缺省 24，翻页用例预置 30 个插件。
 */

import type {Page} from "@playwright/test";

import {SEED_PLUGINS, type FakePlugin} from "./fake-api";
import {arrived, expect, listRequests, test} from "./fixtures";

/** 30 个插件，更新时刻逐个递减（缺省排序下按序号排），第二页剩 6 个。 */
const BULK: readonly FakePlugin[] = Array.from({length: 30}, (_, index) => ({
    ...SEED_PLUGINS[index % SEED_PLUGINS.length]!,
    id: `bulk.p${String(index).padStart(2, "0")}`,
    publisher: "bulk",
    updatedAt: `2026-11-${String(30 - index).padStart(2, "0")}T12:00:00.000Z`,
}));

const cards = (page: Page) => page.locator('[data-block="plugins"] [data-plugin-card]');
const cardIds = (page: Page): Promise<string[]> => cards(page).evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-plugin-card") ?? ""));
const searchOf = (page: Page): string => new URL(page.url()).search;

async function openList(page: Page, query = ""): Promise<void> {
    await page.goto(`/plugins${query}`);
    await arrived(page, "plugins");
    await expect(page.locator('[data-block="plugins"]')).toHaveAttribute("data-state", "ready");
}

/** 选下拉的一项：先点开 combobox，再按显示文字点选项。 */
async function choose(page: Page, filter: "category" | "sort", label: string): Promise<void> {
    await page.locator(`[data-filter="${filter}"]`).click();
    await page.getByRole("option", {name: label, exact: true}).click();
}

const qInput = (page: Page) => page.locator('[data-filter="q"] input');

test.describe("提交式搜索（输出 4）", () => {
    test("输入不发请求，点搜索才发，查询串随之更新，结果只剩匹配的", async ({page, fake}) => {
        await openList(page);
        const before = listRequests(fake).length;
        await qInput(page).pressSequentially("大纲", {delay: 40});
        // 给边输边搜留出它可能的防抖窗口（页面侧计时，不是测试的固定等待）：窗口过后仍没有请求，也没有改地址。
        await page.evaluate(() => new Promise<void>((resolve) => setTimeout(resolve, 700)));
        expect(listRequests(fake)).toHaveLength(before);
        expect(searchOf(page)).toBe("");
        await expect(cards(page)).toHaveCount(13);

        await page.locator("[data-filter-submit]").click();
        await expect.poll(() => listRequests(fake).length).toBe(before + 1);
        expect(new URL(`http://x${listRequests(fake).at(-1)!.slice("GET ".length)}`).searchParams.get("q")).toBe("大纲");
        await expect(page).toHaveURL(/\/plugins\?q=%E5%A4%A7%E7%BA%B2/u);
        await expect(page.locator("[data-discover-total]")).toContainText("3");
        expect((await cardIds(page)).sort()).toEqual(["acme.clip", "acme.outline", "qingyou.scratch"]);
    });

    test("在搜索框里按回车同样提交", async ({page, fake}) => {
        await openList(page);
        const before = listRequests(fake).length;
        await qInput(page).fill("epub");
        expect(listRequests(fake)).toHaveLength(before);
        await qInput(page).press("Enter");
        await expect(page).toHaveURL(/\/plugins\?q=epub$/u);
        await expect(page.locator("[data-discover-total]")).toContainText("1");
        expect(await cardIds(page)).toEqual(["qingyou.epub"]);
    });

    test("带查询串的地址直接打开或刷新，筛选控件与结果都对得上", async ({page}) => {
        await openList(page, "?q=%E5%A4%A7%E7%BA%B2&category=writing&sort=name");
        expect(await cardIds(page)).toEqual(["acme.outline", "qingyou.scratch"]);
        await expect(qInput(page)).toHaveValue("大纲");
        await expect(page.locator('[data-filter="category"]')).toContainText("写作");
        await expect(page.locator('[data-filter="sort"]')).toContainText("名称");

        await page.reload();
        await arrived(page, "plugins");
        await expect(page.locator('[data-block="plugins"]')).toHaveAttribute("data-state", "ready");
        expect(await cardIds(page)).toEqual(["acme.outline", "qingyou.scratch"]);
        await expect(qInput(page)).toHaveValue("大纲");
    });
});

test.describe("分类、标签、排序（输出 4）", () => {
    test("改分类、标签、排序后，查询串按 q、category、tag、sort 的顺序更新，结果与请求一致", async ({page, fake}) => {
        await openList(page);
        await choose(page, "category", "写作");
        await expect(page).toHaveURL(/\/plugins\?category=writing$/u);
        await expect(page.locator("[data-discover-total]")).toContainText("4");
        expect((await cardIds(page)).sort()).toEqual(["acme.outline", "linyu.polish", "linyu.typewriter", "qingyou.scratch"]);

        await page.locator('[data-filter="tag"]').fill("大纲");
        await page.locator("[data-filter-submit]").click();
        await expect(page).toHaveURL(/\/plugins\?category=writing&tag=%E5%A4%A7%E7%BA%B2$/u);
        expect((await cardIds(page)).sort()).toEqual(["acme.outline", "qingyou.scratch"]);

        await choose(page, "sort", "名称");
        await expect(page).toHaveURL(/\/plugins\?category=writing&tag=%E5%A4%A7%E7%BA%B2&sort=name$/u);
        expect(await cardIds(page)).toEqual(["acme.outline", "qingyou.scratch"]);

        const params = new URL(`http://x${listRequests(fake).at(-1)!.slice("GET ".length)}`).searchParams;
        expect({category: params.get("category"), tag: params.get("tag"), sort: params.get("sort")}).toEqual({category: "writing", tag: "大纲", sort: "name"});
    });

    test("排序改成名称或首次收录，请求带上对应的 sort，卡片的先后随服务端的回应变化", async ({page, fake}) => {
        await openList(page);
        const byUpdated = await cardIds(page);
        expect(byUpdated.slice(0, 3)).toEqual(["acme.outline", "qingyou.scratch", "muer.persona"]);

        await choose(page, "sort", "名称");
        await expect(page).toHaveURL(/[?&]sort=name$/u);
        await expect.poll(() => cardIds(page)).not.toEqual(byUpdated);
        const byName = await cardIds(page);
        expect([...byName].sort()).toEqual([...byUpdated].sort());
        expect(listRequests(fake).at(-1)).toContain("sort=name");

        await choose(page, "sort", "首次收录");
        await expect(page).toHaveURL(/[?&]sort=first-included$/u);
        await expect.poll(() => cardIds(page)).not.toEqual(byName);
        expect(listRequests(fake).at(-1)).toContain("sort=first-included");
    });
});

test.describe("分页与空态（输出 4）", () => {
    test.describe("30 个插件", () => {
        test.use({fakeOptions: {plugins: BULK}});

        test("翻页：第一页 24 个，点第二页或下一页后查询串带 page、结果换成剩下的 6 个，回到上一页再换回来", async ({page}) => {
            await openList(page);
            await expect(cards(page)).toHaveCount(24);
            await expect(page.locator("[data-market-pager]")).toBeVisible();
            await expect(page.locator('[data-market-pager] [aria-label="上一页"]')).toBeDisabled();

            await page.locator('[data-market-pager] [aria-label="下一页"]').click();
            await expect(page).toHaveURL(/\/plugins\?page=2$/u);
            await expect(cards(page)).toHaveCount(6);
            await expect(page.locator('[data-market-pager] [aria-current="page"]')).toHaveText("2");
            await expect(page.locator('[data-market-pager] [aria-label="下一页"]')).toBeDisabled();

            await page.locator('[data-market-pager] [aria-label="上一页"]').click();
            await expect(cards(page)).toHaveCount(24);
            expect(searchOf(page)).toBe("");
        });

        test("page 越界显示空结果与回第一页的入口，点它回到第一页", async ({page}) => {
            await page.goto("/plugins?page=9");
            await arrived(page, "plugins");
            await expect(page.locator("[data-market-empty]")).toBeVisible();
            await expect(cards(page)).toHaveCount(0);
            await page.locator("[data-market-first-page]").click();
            await expect(cards(page)).toHaveCount(24);
            await expect(page.locator("[data-market-empty]")).toHaveCount(0);
            expect(searchOf(page)).toBe("");
        });
    });

    test("没有符合条件的插件时显示空态，点清除筛选回到完整列表", async ({page}) => {
        await openList(page);
        await qInput(page).fill("绝对找不到的词");
        await page.locator("[data-filter-submit]").click();
        await expect(page.locator("[data-market-empty]")).toBeVisible();
        await expect(cards(page)).toHaveCount(0);
        await expect(page.locator('[data-block="plugins"]')).toHaveAttribute("data-state", "empty");

        await page.locator("[data-market-clear]").click();
        await expect(page.locator("[data-market-empty]")).toHaveCount(0);
        await expect(cards(page)).toHaveCount(13);
        expect(searchOf(page)).toBe("");
        await expect(qInput(page)).toHaveValue("");
    });
});

test.describe("失败与恢复（输出 9）", () => {
    test("rate_limited 时保留旧结果，重试按钮停用并带倒计时秒数，倒计时结束后可点，点了恢复", async ({page, fake}) => {
        await openList(page);
        await expect(cards(page)).toHaveCount(13);

        fake.failures.set("/catalog/plugins?", {error: "rate_limited", retryAfterSeconds: 2, times: 1});
        await qInput(page).fill("epub");
        await page.locator("[data-filter-submit]").click();

        const retry = page.locator('[data-retry="plugins"]');
        await expect(retry).toBeVisible();
        await expect(retry).toBeDisabled();
        await expect(retry).toHaveAttribute("data-retry-after", /^[12]$/u);
        // 旧结果还在：不清空成空态，也不换成错误页。
        await expect(cards(page)).toHaveCount(13);
        await expect(page.locator("[data-market-empty]")).toHaveCount(0);

        await expect(retry).toBeEnabled();
        await retry.click();
        await expect(page.locator('[data-retry="plugins"]')).toHaveCount(0);
        expect(await cardIds(page)).toEqual(["qingyou.epub"]);
        expect(listRequests(fake).at(-1)).toContain("q=epub");
    });

    test("服务端失败时块内画错误行，点重试后恢复", async ({page, fake}) => {
        fake.failures.set("/catalog/plugins?", {error: "unavailable", times: 1});
        await page.goto("/plugins");
        await arrived(page, "plugins");
        await expect(page.locator('[data-block="plugins"]')).toHaveAttribute("data-state", "error");
        await expect(page.locator('[data-block-error="plugins"]')).toBeVisible();
        await expect(cards(page)).toHaveCount(0);
        // 不是 rate_limited，重试按钮立刻可点。
        const retry = page.locator('[data-retry="plugins"]');
        await expect(retry).toBeEnabled();
        await expect(retry).not.toHaveAttribute("data-retry-after", /.+/u);

        await retry.click();
        await expect(page.locator('[data-block="plugins"]')).toHaveAttribute("data-state", "ready");
        await expect(cards(page)).toHaveCount(13);
    });
});

test.describe("快速连续提交（输出 4）", () => {
    test("先提交的请求后到，页面仍只显示最后一次提交的结果", async ({page, fake}) => {
        await openList(page);
        const releaseFirst = fake.hold("/catalog/plugins?q=epub");

        await qInput(page).fill("epub");
        await page.locator("[data-filter-submit]").click();
        await expect.poll(() => listRequests(fake).some((request) => request.includes("q=epub"))).toBe(true);

        await qInput(page).fill("墨色");
        await page.locator("[data-filter-submit]").click();
        await expect(page).toHaveURL(/\/plugins\?q=%E5%A2%A8%E8%89%B2$/u);
        await expect.poll(() => cardIds(page)).toEqual(["linyu.ink"]);

        // 放行较早的那次，等假接口答完它，再让页面经同一条网络路径走一个来回，保证它的回应已经送到页面；这时旧结果不能覆盖新的。
        releaseFirst();
        await expect.poll(() => fake.answered.some((request) => request.includes("q=epub"))).toBe(true);
        await page.evaluate(() => fetch("/api/market/v1/catalog/categories").then((response) => response.text()));
        expect(await cardIds(page)).toEqual(["linyu.ink"]);
        await expect(page.locator("[data-discover-total]")).toContainText("1");
    });
});
