/**
 * 作者公开主页 `/authors/:username` 的黑盒场景，依据 Spec `site/novels` 的输出 23、25：
 * 页头（对外名、简介、三项统计）、作品列表与“加载更多”、排序切换且列表区不跳动、没有公开作品与不存在的用户名画法完全一样、
 * 本人与访客的页头占位等高、390 宽不横向溢出。假接口里只有 `linqing` 有 8 部公开作品（`fake-api.ts`）。
 */

import type {Page} from "@playwright/test";

import {expect, test} from "./fixtures";

const API = "/api/novels/v1";

/** 过渡进行中页面上有两份内容；先看到目标内容，再等它落定。 */
async function arrived(page: Page, selector: string): Promise<void> {
    await expect(page.locator(selector).first()).toBeVisible();
    await expect(page.locator("[data-nb-site-transitioning]")).toHaveCount(0);
}

const overflows = (page: Page): Promise<boolean> => page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);

/** 作品列表出齐：骨架过去、网格里是真实卡片。 */
async function openAuthor(page: Page, username = "linqing"): Promise<void> {
    await page.goto(`/authors/${username}`);
    await arrived(page, "[data-author-works-grid]");
    await expect(page.locator("[data-author-works-loading]")).toHaveCount(0);
}

const titlesOf = (page: Page) => page.locator('[data-author-works-grid] [data-discover-field="title"]');
const topOf = (page: Page, selector: string): Promise<number> => page.locator(selector).first().evaluate((element) => element.getBoundingClientRect().top);

async function selectAuthorSort(page: Page, label: string): Promise<void> {
    await page.locator("[data-author-sort]").click();
    await page.getByRole("option", {name: label, exact: true}).click();
}

const WORKS_REQUEST = `GET ${API}/works?`;

test.describe("页头与作品列表（输出 23）", () => {
    test("页头：对外名、简介与三项统计（公开作品数、总字数、最近更新）；没有简介时不画简介", async ({page, fake}) => {
        await openAuthor(page);
        await expect(page.locator("[data-author-name]")).toHaveText("林青");
        await expect(page.locator("[data-author-bio]")).toHaveCount(0);
        await expect(page.locator('[data-author-stat="works"]')).toHaveText("8 部");
        // 8 部作品的字数和是 77.2 万。
        await expect(page.locator('[data-author-stat="words"]')).toHaveText("77.2 万字");
        await expect(page.locator('[data-author-stat="updated"]')).toHaveText("2026-12-05");
        await expect(page.locator("[data-author-total]")).toHaveText("共 8 部");
        await expect(page).toHaveTitle(/林青/u);
        expect(fake.requests).toContain(`GET ${API}/authors/linqing`);
        expect(fake.requests.some((request) => request.startsWith(`${WORKS_REQUEST}author=linqing`))).toBe(true);

        // 设了笔名与简介：页头是笔名与简介，作品列表里的作者名在书目上也是笔名。
        fake.account.penName = "夜航人";
        fake.account.bio = "写雾与灯。";
        await openAuthor(page);
        await expect(page.locator("[data-author-name]")).toHaveText("夜航人");
        await expect(page.locator("[data-author-bio]")).toHaveText("写雾与灯。");
        await expect(page).toHaveTitle(/夜航人/u);
    });

    test("作品列表按页取：“加载更多”追加下一页并带着游标，取完后换成“已显示全部”", async ({page, fake}) => {
        fake.pageSize = 3;
        await openAuthor(page);
        await expect(titlesOf(page)).toHaveCount(3);
        await expect(page.locator("[data-author-end]")).toHaveCount(0);

        await page.locator("[data-author-more]").click();
        await expect(titlesOf(page)).toHaveCount(6);
        expect(fake.requests.filter((request) => request.startsWith(WORKS_REQUEST)).at(-1)).toContain("cursor=3");
        await page.locator("[data-author-more]").click();
        await expect(titlesOf(page)).toHaveCount(8);
        await expect(page.locator("[data-author-more]")).toHaveCount(0);
        await expect(page.locator("[data-author-end]")).toHaveText("已显示全部 8 部");
        // 每部作品只出现一次。
        const titles = await titlesOf(page).allTextContents();
        expect(new Set(titles).size).toBe(8);
    });

    test("“加载更多”失败时在列表下提示并给重试，已显示的作品不动；重试后接着加载", async ({page, fake}) => {
        fake.pageSize = 3;
        await openAuthor(page);
        let blocked = true;
        await page.route(/\/api\/novels\/v1\/works\?.*cursor=3/u, (route) => {
            if (!blocked) return route.fallback();
            blocked = false;
            return route.fulfill({status: 503, contentType: "application/json", body: JSON.stringify({error: "unavailable", message: ""})});
        });
        await page.locator("[data-author-more]").click();
        await expect(page.locator("[role=alert]").filter({hasText: "没能加载更多"})).toBeVisible();
        await expect(titlesOf(page)).toHaveCount(3);
        await page.locator("[data-author-more]").click();
        await expect(titlesOf(page)).toHaveCount(6);
    });

    test("排序在“最近更新”与“字数”之间切换：请求带 sort、列表按新顺序重排；工具行与列表的位置换排序前后、加载中都不动", async ({page, fake}) => {
        await openAuthor(page);
        expect(fake.requests.filter((request) => request.startsWith(WORKS_REQUEST)).at(-1)).toContain("sort=updated");
        const updatedOrder = await titlesOf(page).allTextContents();
        expect(updatedOrder[0]).toBe("雾港纪事");

        const barTop = await topOf(page, "[data-author-sort-slot]");
        const gridTop = await topOf(page, "[data-author-works-grid]");

        // 扣住换排序后的列表请求，看加载中的位置，放行后看结果。
        let release = (): void => {};
        const held = new Promise<void>((resolve) => {
            release = resolve;
        });
        await page.route(/\/api\/novels\/v1\/works\?.*sort=words/u, async (route) => {
            await held;
            await route.fallback();
        });
        await selectAuthorSort(page, "字数最多");
        await expect(page.locator("[data-author-works-loading]")).toBeVisible();
        expect(await topOf(page, "[data-author-sort-slot]"), "加载中工具行不动").toBe(barTop);
        // 骨架网格与真实网格同一个起点。
        expect(Math.abs((await topOf(page, "[data-author-works-loading]")) - gridTop), "加载中列表起点不动").toBeLessThanOrEqual(1);
        release();

        await expect(page.locator("[data-author-works-loading]")).toHaveCount(0);
        await expect(titlesOf(page).first()).toHaveText("青灯录");
        expect(fake.requests.filter((request) => request.startsWith(WORKS_REQUEST)).at(-1)).toContain("sort=words");
        expect(await topOf(page, "[data-author-sort-slot]"), "换完工具行不动").toBe(barTop);
        expect(Math.abs((await topOf(page, "[data-author-works-grid]")) - gridTop), "换完列表起点不动").toBeLessThanOrEqual(1);
        expect(await titlesOf(page).allTextContents()).not.toEqual(updatedOrder);

        // 切回去：回到第一种顺序。
        await selectAuthorSort(page, "最近更新");
        await expect(titlesOf(page).first()).toHaveText("雾港纪事");
        expect(await titlesOf(page).allTextContents()).toEqual(updatedOrder);
    });

    test("页头取不到时整页是错误与重试，重试后恢复；作品列表取不到时只换列表区、页头留着", async ({page}) => {
        let headerBlocked = true;
        await page.route(/\/api\/novels\/v1\/authors\/linqing$/u, (route) => {
            if (!headerBlocked) return route.fallback();
            headerBlocked = false;
            return route.fulfill({status: 503, contentType: "application/json", body: JSON.stringify({error: "unavailable", message: ""})});
        });
        await page.goto("/authors/linqing");
        await expect(page.locator("[data-author-error]")).toBeVisible();
        await page.locator("[data-author-retry]").click();
        await arrived(page, "[data-author-works-grid]");
        await expect(page.locator("[data-author-name]")).toHaveText("林青");

        let listBlocked = true;
        await page.route(/\/api\/novels\/v1\/works\?.*sort=words/u, (route) => {
            if (!listBlocked) return route.fallback();
            listBlocked = false;
            return route.fulfill({status: 503, contentType: "application/json", body: JSON.stringify({error: "unavailable", message: ""})});
        });
        await selectAuthorSort(page, "字数最多");
        await expect(page.locator("[data-author-works-error]")).toBeVisible();
        await expect(page.locator("[data-author-name]")).toHaveText("林青");
        await page.locator("[data-author-works-retry]").click();
        await expect(titlesOf(page).first()).toHaveText("青灯录");
    });
});

test.describe("没有主页的用户名（输出 25）", () => {
    test("没有公开作品的账号与根本不存在的用户名：同一个 404 画法，页面内容一字不差，也没有站点外的线索", async ({page, fake}) => {
        const shapes: {html: string; title: string; bodyText: string}[] = [];
        for (const username of ["quiet_writer", "nobody_here"]) {
            await page.goto(`/authors/${username}`);
            await arrived(page, "[data-not-found]");
            await expect(page.locator("[data-author-header], [data-author-ready], [data-author-error]")).toHaveCount(0);
            shapes.push(await page.evaluate(() => ({html: document.querySelector("[data-not-found]")!.outerHTML.replace(/\sdata-v-[\da-f]+=""/gu, ""), title: document.title, bodyText: document.body.innerText})));
            // 页头 404 之后页面只用这一个画法，不暴露用户名：页面文字里没有这个用户名。
            expect(shapes.at(-1)!.bodyText).not.toContain(username);
        }
        expect(shapes[0]).toEqual(shapes[1]);
        // 两次发出的请求也是同一种：页头与按作者过滤的列表，响应都是“没有”。
        expect(fake.requests.filter((request) => request.includes("/authors/") || request.includes("author="))).toEqual([
            `GET ${API}/authors/quiet_writer`,
            `GET ${API}/works?author=quiet_writer&sort=updated`,
            `GET ${API}/authors/nobody_here`,
            `GET ${API}/works?author=nobody_here&sort=updated`,
        ]);
    });

    test("作者本人换成没有公开作品的账号也是同样的 404（不因为是自己就显示）", async ({page, fake}) => {
        fake.session = "user";
        fake.userId = 2;
        await page.goto("/authors/reader_jia");
        await arrived(page, "[data-not-found]");
        await expect(page.locator("[data-author-edit]")).toHaveCount(0);
    });
});

test.describe("本人与访客（输出 23）", () => {
    test("本人看到“编辑主页”并能进设置页；访客与别的读者看不到、点不到，页头与列表的位置与本人一致", async ({page, fake}) => {
        const measure = async (): Promise<{header: number; catalog: number; action: {visible: boolean; inert: boolean}}> => {
            await openAuthor(page);
            return {
                header: (await page.locator("[data-author-header]").boundingBox())!.height,
                catalog: await topOf(page, "[data-author-works-grid]"),
                action: await page.locator("[data-author-owner-slot]").evaluate((slot) => ({visible: getComputedStyle(slot).visibility !== "hidden", inert: slot.hasAttribute("inert")})),
            };
        };

        const guest = await measure();
        expect(guest.action).toEqual({visible: false, inert: true});
        await expect(page.locator("[data-author-edit]")).not.toBeVisible();

        fake.session = "user";
        fake.userId = 2;
        fake.displayName = "读者甲";
        const reader = await measure();
        expect(reader.action).toEqual({visible: false, inert: true});

        fake.userId = 1;
        fake.displayName = "林青";
        const owner = await measure();
        expect(owner.action).toEqual({visible: true, inert: false});
        await expect(page.locator("[data-author-edit]")).toBeVisible();

        // 占位不因身份变化：页头高度与列表起点三种身份一样。
        expect({header: guest.header, catalog: guest.catalog}).toEqual({header: owner.header, catalog: owner.catalog});
        expect({header: reader.header, catalog: reader.catalog}).toEqual({header: owner.header, catalog: owner.catalog});

        await page.locator("[data-author-edit]").click();
        await expect(page).toHaveURL("/me/settings");
        await arrived(page, '[data-me-section="settings"]');
    });
});

test.describe("窄屏（390 宽）", () => {
    test.use({viewport: {width: 390, height: 844}});

    test("页头、作品列表、加载更多与 404 都不横向溢出", async ({page, fake}) => {
        fake.account.penName = "一个相当长的作者笔名用来看换行";
        fake.account.bio = "简介也写得长一些，窄屏下要折行而不是撑出横向滚动。".repeat(3);
        fake.pageSize = 4;
        await openAuthor(page);
        await expect(page.locator("[data-author-name]")).toHaveText("一个相当长的作者笔名用来看换行");
        expect({stage: "列表", overflows: await overflows(page)}).toEqual({stage: "列表", overflows: false});
        await page.locator("[data-author-more]").click();
        await expect(titlesOf(page)).toHaveCount(8);
        expect({stage: "加载更多后", overflows: await overflows(page)}).toEqual({stage: "加载更多后", overflows: false});

        await page.goto("/authors/nobody_here");
        await arrived(page, "[data-not-found]");
        expect({stage: "404", overflows: await overflows(page)}).toEqual({stage: "404", overflows: false});
    });
});
