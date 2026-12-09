/**
 * 站点版式在真浏览器里的样子：顶栏常驻、只有内容过渡；匿名与登录两种顶栏与账号菜单；搜索与地址；阅读器与工作台不套站点版式；
 * 390 像素不横向溢出。
 */

import type {Page} from "@playwright/test";

import {expect, test} from "./fixtures";

const TOP_BAR = "[data-nb-site-top-bar]";

/** 过渡进行中页面上有两份内容；先看到目标内容，再等它落定。 */
async function arrived(page: Page, selector: string): Promise<void> {
    await expect(page.locator(selector).first()).toBeVisible();
    await expect(page.locator("[data-nb-site-transitioning]")).toHaveCount(0);
}

/** 页面能不能横着滚。滚动条占位让 `scrollWidth` 可以小于 `clientWidth`，所以只看有没有超出。 */
const overflows = (page: Page): Promise<boolean> => page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);

test("换页时顶栏是同一个节点，落定后只有一页内容，页面回到顶部", async ({page}) => {
    await page.setViewportSize({width: 1280, height: 420});
    await page.goto("/");
    await arrived(page, "[data-library-grid]");
    await page.locator(TOP_BAR).evaluate((element) => element.setAttribute("data-e2e-mark", ""));

    await page.locator("[data-work-card]").last().getByRole("link").first().click();
    await arrived(page, ".nd-main");
    await expect(page.locator(`${TOP_BAR}[data-e2e-mark]`)).toHaveCount(1);
    await expect(page.locator(".novels-site__main > [data-nb-site-transition] > *")).toHaveCount(1);
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);

    await page.locator("[data-novels-write]").click();
    await arrived(page, ".nsh-main");
    await page.locator("[data-novels-brand]").click();
    await arrived(page, "[data-library-grid]");
    await expect(page.locator(`${TOP_BAR}[data-e2e-mark]`)).toHaveCount(1);
    await expect(page.locator(".novels-site__main > [data-nb-site-transition] > *")).toHaveCount(1);
});

test("页面还在下载时顶上有进度条，下载完消失", async ({page}) => {
    let release = (): void => {};
    const held = new Promise<void>((resolve) => {
        release = resolve;
    });
    await page.route(/\/assets\/StudioHomePage-[^/]+\.js$/u, async (route) => {
        await held;
        await route.continue();
    });
    await page.goto("/");
    await arrived(page, "[data-library-grid]");
    await expect(page.locator("[data-novels-progress]")).toHaveCount(0);

    await page.locator("[data-novels-write]").click();
    await expect(page.locator("[data-novels-progress]")).toBeVisible();
    release();
    await arrived(page, ".nsh-main");
    await expect(page.locator("[data-novels-progress]")).toHaveCount(0);
});

test("顶栏搜索回车到 /search?q=，后退、前进时搜索框与结果跟着", async ({page, fake}) => {
    await page.goto("/");
    await arrived(page, "[data-library-grid]");
    const input = page.locator("[data-novels-search] input");

    await input.fill("渡口");
    await input.press("Enter");
    await expect(page).toHaveURL(`/search?q=${encodeURIComponent("渡口")}`);
    await arrived(page, "[data-library-grid]");
    await expect(page.locator("[data-work-card]")).toHaveCount(1);
    expect(fake.requests.some((request) => request.startsWith("GET /api/novels/v1/works?") && request.includes("q=渡口"))).toBe(true);

    await page.goBack();
    await expect(page).toHaveURL("/");
    await expect(page.locator("[data-work-card]")).toHaveCount(8);
    await expect(input).toHaveValue("");

    await page.goForward();
    await expect(input).toHaveValue("渡口");
    await expect(page.locator("[data-work-card]")).toHaveCount(1);
});

test("匿名顶栏：首页、搜索、写作、外观与登录，没有账号菜单；登录带着回来的地址", async ({page}) => {
    await page.goto("/");
    await arrived(page, "[data-library-grid]");
    const bar = page.locator(TOP_BAR);
    await expect(bar.getByRole("link", {name: "首页"})).toBeVisible();
    await expect(bar.locator("[data-novels-search] input")).toBeVisible();
    await expect(bar.locator("[data-novels-write]")).toBeVisible();
    await expect(bar.locator("[data-novels-login]")).toBeVisible();
    await expect(bar.locator("[data-nb-site-avatar-menu]")).toHaveCount(0);

    // 外观按钮按跟随系统、浅色、深色轮换。
    await bar.locator("[data-novels-appearance]").click();
    await bar.locator("[data-novels-appearance]").click();
    await expect(page.locator("html")).toHaveAttribute("data-nb-appearance", "dark");

    await page.locator("[data-work-card] a").first().click();
    await arrived(page, ".nd-main");
    await bar.locator("[data-novels-login]").click();
    await expect(page).toHaveURL(`/auth/login?next=${encodeURIComponent("/novels/w_1")}`);
});

test("登录后的顶栏：账号菜单里有创作中心、外观、退出登录，管理只给管理员", async ({page, fake}) => {
    fake.session = "user";
    await page.goto("/");
    await arrived(page, "[data-library-grid]");
    const menu = page.locator("[data-nb-site-avatar-menu]");
    await expect(menu).toBeVisible();
    await expect(page.locator("[data-novels-login], [data-novels-appearance]")).toHaveCount(0);

    await menu.click();
    await expect(page.getByRole("menuitem", {name: "创作中心"})).toBeVisible();
    await expect(page.getByRole("menuitem", {name: "退出登录"})).toBeVisible();
    await expect(page.getByRole("menuitem", {name: "管理"})).toHaveCount(0);
    await page.getByRole("menuitem", {name: "外观"}).click();
    await page.getByRole("menuitemradio", {name: "深色"}).click();
    await expect(page.locator("html")).toHaveAttribute("data-nb-appearance", "dark");

    fake.session = "admin";
    await page.reload();
    await arrived(page, "[data-library-grid]");
    await menu.click();
    await expect(page.getByRole("menuitem", {name: "管理", exact: true})).toBeVisible();
    await page.getByRole("menuitem", {name: "创作中心"}).click();
    await arrived(page, ".nsh-main");
});

test("阅读器与写作工作台没有站点顶栏；从阅读器后退，顶栏回来", async ({page, fake}) => {
    await page.goto("/novels/w_1");
    await arrived(page, ".nd-main");
    await page.getByRole("link", {name: /第二章 渡口/u}).first().click();
    await arrived(page, ".nr-root");
    await expect(page.locator(`${TOP_BAR}, [data-novels-session-rail]`)).toHaveCount(0);

    await page.goBack();
    await arrived(page, ".nd-main");
    await expect(page.locator(TOP_BAR)).toHaveCount(1);

    fake.session = "user";
    await page.goto("/studio/works/w_1");
    await arrived(page, "[data-studio-work-page]");
    await expect(page.locator(TOP_BAR)).toHaveCount(0);
    const header = page.locator(".ns-topbar");
    await expect(header.locator("[data-nb-site-avatar-menu]")).toBeVisible();
    await header.getByRole("link", {name: "创作中心"}).click();
    await arrived(page, ".nsh-main");
});

test("工作台里退出登录：先带着会话把草稿存下，再退出并回首页", async ({page, fake}) => {
    fake.session = "user";
    await page.goto("/studio/works/w_1");
    await arrived(page, "[data-studio-work-page]");
    const body = page.getByRole("textbox", {name: "章节正文"});
    await expect(body).toBeEnabled();
    await body.fill("改过的一段。");

    await page.locator("[data-nb-site-avatar-menu]").click();
    await page.getByRole("menuitem", {name: "退出登录"}).click();
    await arrived(page, "[data-library-grid]");

    await expect(page.locator("[data-novels-login]")).toBeVisible();
    const saved = fake.requests.indexOf("PUT /api/novels/v1/chapters/c_1/draft");
    const loggedOut = fake.requests.indexOf("POST /auth/logout");
    expect(saved).toBeGreaterThanOrEqual(0);
    expect(loggedOut).toBeGreaterThan(saved);
});

test.describe("390 像素", () => {
    test.use({viewport: {width: 390, height: 780}});

    const PAGES: readonly (readonly [string, string])[] = [
        ["/", "[data-library-grid]"],
        [`/search?q=${encodeURIComponent("渡口")}`, "[data-library-grid]"],
        ["/novels/w_1", ".nd-main"],
        ["/studio", ".nsh-main"],
        ["/no-such-page", ".not-found-page"],
        ["/novels/w_1/chapters/c_1", ".nr-root"],
        ["/studio/works/w_1", "[data-studio-work-page]"],
    ];

    for (const session of ["anonymous", "user", "consent_required"] as const) {
        test(`不横向溢出（${session}）`, async ({page, fake}) => {
            // 匿名与要补条款的会话进不了工作台与创作中心的内容，只看版式在的页。
            fake.session = session;
            for (const [path, ready] of PAGES.filter(([path]) => session === "user" || !path.startsWith("/studio/works"))) {
                await page.goto(path);
                await arrived(page, ready);
                expect({path, overflows: await overflows(page)}).toEqual({path, overflows: false});
                // 顶栏里看得见的控件都在屏内：页面级的溢出量不出被裁掉的部分。
                const outside = await page.locator(`${TOP_BAR} :is(a, button):visible, .ns-topbar :is(a, button):visible`).evaluateAll((elements) =>
                    elements.filter((element) => {
                        const box = element.getBoundingClientRect();
                        return getComputedStyle(element).visibility !== "hidden" && (box.left < -0.5 || box.right > window.innerWidth + 0.5);
                    }).map((element) => element.outerHTML.slice(0, 120)));
                expect({path, outside}).toEqual({path, outside: []});
            }
        });
    }

    test("顶栏只留品牌、搜索图标与账号；点图标打开搜索条，回车去结果页并收起", async ({page}) => {
        await page.goto("/");
        await arrived(page, "[data-library-grid]");
        await expect(page.locator("[data-novels-write]")).toBeHidden();
        await expect(page.locator(TOP_BAR).getByRole("link", {name: "首页"})).toBeHidden();
        const input = page.locator("[data-novels-search] input");
        await expect(input).toBeHidden();

        await page.locator("[data-nb-site-search-toggle]").click();
        await expect(input).toBeFocused();
        await input.fill("渡口");
        await input.press("Enter");
        await expect(page).toHaveURL(`/search?q=${encodeURIComponent("渡口")}`);
        await expect(input).toBeHidden();
    });
});
