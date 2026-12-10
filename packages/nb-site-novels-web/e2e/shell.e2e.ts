/**
 * 站点版式在真浏览器里的样子：顶栏常驻、只有内容过渡；匿名与登录两种顶栏与账号菜单；搜索与地址；阅读器与工作台不套站点版式；
 * 390 像素不横向溢出；顶栏控件在各宽度下排得开。
 */

import type {Locator, Page} from "@playwright/test";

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
    await arrived(page, "[data-work-root]");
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

test("改筛选、清除筛选时停在原处，不滚回顶部", async ({page, fake}) => {
    await page.setViewportSize({width: 1280, height: 420});
    await page.goto(`/search?q=${encodeURIComponent("的")}`);
    await arrived(page, "[data-library-grid]");
    // 滚得很浅：筛选与“清除筛选”离吸顶的顶栏还有余量，点击与焦点归还都不会带动滚动。
    await page.evaluate(() => window.scrollTo({top: 10}));
    const scrolled = (): Promise<number> => page.evaluate(() => window.scrollY);
    await expect.poll(scrolled).toBe(10);

    await page.locator("[data-discover-filter-trigger]").click();
    await page.getByRole("radio", {name: "连载中", exact: true}).click();
    await expect.poll(() => fake.requests.at(-1)).toContain("serialStatus=ongoing");
    await expect(page.locator("[data-library-grid]")).toBeVisible();
    expect(await scrolled()).toBe(10);

    // 浮层不挡着摘要行上的“清除筛选”：先收起它，等它真的消失再点。收起的过渡里它还盖着按钮，
    // Playwright 的点击会为“被盖住”把页面滚动一下，量到的就不是产品的滚动。
    await page.keyboard.press("Escape");
    await expect(page.getByRole("radio", {name: "连载中", exact: true})).toBeHidden();
    await page.locator("[data-discover-clear]").click();
    await expect(page).toHaveURL("/search");
    await expect(page.locator("[data-work-card]")).toHaveCount(8);
    expect(await scrolled()).toBe(10);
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
    await arrived(page, "[data-work-root]");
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
    await arrived(page, "[data-work-root]");
    await page.getByRole("link", {name: /第二章 渡口/u}).first().click();
    await arrived(page, "[data-reader-root]");
    await expect(page.locator(`${TOP_BAR}, [data-novels-session-rail]`)).toHaveCount(0);
    // 没有站点版式的页自己给出主内容地标。
    await expect(page.getByRole("main")).toHaveCount(1);
    await expect(page.getByRole("main")).toContainText("城里没有钟");

    await page.goBack();
    await arrived(page, "[data-work-root]");
    await expect(page.locator(TOP_BAR)).toHaveCount(1);

    fake.session = "user";
    await page.goto("/studio/works/w_1");
    await arrived(page, "[data-studio-work-page]");
    await expect(page.locator(TOP_BAR)).toHaveCount(0);
    await expect(page.getByRole("main")).toHaveCount(1);
    await expect(page.getByRole("main").getByRole("textbox", {name: "章节正文"})).toBeVisible();
    for (const view of ["目录总表", "作品设置"]) {
        await page.getByRole("tab", {name: new RegExp(view, "u")}).click();
        await expect(page.getByRole("main")).toHaveCount(1);
    }
    const header = page.locator("[data-studio-header]");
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

/** 在工作台里改一段正文，留着没保存。 */
async function dirtyDraft(page: Page): Promise<Locator> {
    await page.goto("/studio/works/w_1");
    await arrived(page, "[data-studio-work-page]");
    const body = page.getByRole("textbox", {name: "章节正文"});
    await expect(body).toBeEnabled();
    await body.fill("改过的一段。");
    return body;
}

async function chooseLogout(page: Page): Promise<void> {
    await page.locator("[data-nb-site-avatar-menu]").click();
    await page.getByRole("menuitem", {name: "退出登录"}).click();
}

test("工作台里退出登录：草稿存不下、在确认框里选留下，就不退出", async ({page, fake}) => {
    fake.session = "user";
    const body = await dirtyDraft(page);
    fake.draftSaveFails = true;
    // 不监听时 Playwright 也会替用户取消对话框；记下来，确认框根本没弹时这条要失败。
    const asked: string[] = [];
    page.on("dialog", (dialog) => {
        asked.push(dialog.message());
        void dialog.dismiss();
    });

    await chooseLogout(page);

    await expect.poll(() => asked).toEqual([expect.stringContaining("未保存")]);
    await expect(page.locator("[data-nb-site-avatar-menu]")).toBeEnabled();
    await expect(page).toHaveURL("/studio/works/w_1");
    await expect(body).toHaveText("改过的一段。");
    expect(fake.requests).not.toContain("POST /auth/logout");
});

/** 按需加载的块下载不到：部署换了散列，或者断网。 */
const failChunk = async (page: Page, name: string): Promise<void> => {
    await page.route(new RegExp(`/assets/${name}-[^/]+\\.js$`, "u"), (route) => route.fulfill({status: 404}));
};

test("要去的首页下载不到时，退出登录照样先存草稿再退出", async ({page, fake}) => {
    fake.session = "user";
    await failChunk(page, "LibraryPage");
    await dirtyDraft(page);

    await chooseLogout(page);

    await expect.poll(() => fake.requests).toContain("POST /auth/logout");
    await expect(page.locator("[data-nb-site-avatar-menu]")).toHaveCount(0);
    const saved = fake.requests.indexOf("PUT /api/novels/v1/chapters/c_1/draft");
    expect(saved).toBeGreaterThanOrEqual(0);
    expect(fake.requests.indexOf("POST /auth/logout")).toBeGreaterThan(saved);
});

test("账号菜单下载不到时，顶栏上仍能退出登录", async ({page, fake}) => {
    fake.session = "user";
    await failChunk(page, "UserMenu");
    await page.goto("/");
    await arrived(page, "[data-library-grid]");

    await page.locator(TOP_BAR).getByRole("button", {name: "退出登录"}).click();

    await expect(page.locator("[data-novels-login]")).toBeVisible();
    expect(fake.requests).toContain("POST /auth/logout");
});

/** 假接口里作品的书名：工作台顶栏里的书名只是一段文字，没有专属的选择器，按它找。 */
const WORK_TITLE = "青灯录";

/** 顶栏里两两压在一起或伸出屏外的控件，以及被挤到看不见的书名。页面级的溢出量不出这几样。 */
const crowded = (page: Page, bar: string): Promise<string[]> => page.locator(bar).evaluate((root, workTitle) => {
    // 工作台顶栏的书名：桌面是一段文字，手机是书名下拉按钮（已在 button 里）；站点顶栏里没有。
    const name = [...root.querySelectorAll<HTMLElement>("*")].find((element) => element.children.length === 0 && element.textContent?.trim() === workTitle) ?? null;
    const shown = [...root.querySelectorAll<HTMLElement>("a, button, input"), ...(name === null ? [] : [name])]
        .filter((element) => element.checkVisibility({visibilityProperty: true}) && element.getBoundingClientRect().width > 1);
    const label = (element: HTMLElement): string => element.getAttribute("aria-label") ?? element.textContent?.trim() ?? element.tagName;
    const problems: string[] = [];
    for (const [index, first] of shown.entries()) {
        const box = first.getBoundingClientRect();
        if (box.left < -0.5 || box.right > window.innerWidth + 0.5) problems.push(`${label(first)} 伸出屏外`);
        for (const second of shown.slice(index + 1)) {
            if (first.contains(second) || second.contains(first)) continue;
            const a = first.getBoundingClientRect();
            const b = second.getBoundingClientRect();
            if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5) problems.push(`${label(first)} 压住 ${label(second)}`);
        }
    }
    if (name !== null && name.getBoundingClientRect().width < Math.min(40, name.scrollWidth)) problems.push(`书名只剩 ${Math.round(name.getBoundingClientRect().width)} 像素`);
    return problems;
}, WORK_TITLE);

/** 桌面顶栏里，与标签组（`data-studio-tabs`）的盒子相交的其它可见控件；空数组是没有压到标签的。 */
const tabsClearOfSides = (page: Page): Promise<string[]> => page.locator("[data-studio-header]").evaluate((header) => {
    const tabs = header.querySelector<HTMLElement>("[data-studio-tabs]")!.getBoundingClientRect();
    const overlaps: string[] = [];
    for (const element of header.querySelectorAll<HTMLElement>("a, button, input, .ssh__title")) {
        if (element.closest("[data-studio-tabs]") !== null || !element.checkVisibility({visibilityProperty: true})) continue;
        const box = element.getBoundingClientRect();
        if (box.width <= 1) continue;
        if (Math.min(box.right, tabs.right) - Math.max(box.left, tabs.left) > 0.5) overlaps.push(`${element.getAttribute("aria-label") ?? element.textContent?.trim() ?? element.tagName} 压住标签`);
    }
    return overlaps;
});

test("顶栏在各宽度下控件不重叠、不出屏，长昵称也一样；工作台的书名看得见、桌面的标签不随视图挪位", async ({page, fake}) => {
    fake.session = "admin";
    fake.displayName = "一个很长很长的昵称占满菜单";
    await page.goto("/");
    await arrived(page, "[data-library-grid]");
    await expect(page.locator("[data-nb-site-avatar-menu]")).toBeVisible();
    for (const width of [360, 390, 720, 721, 900, 1280]) {
        await page.setViewportSize({width, height: 800});
        // 从宽改窄时手机搜索条要过一个过渡才收起，等到落定。
        await expect.poll(() => crowded(page, TOP_BAR), {message: `首页 ${width}`}).toEqual([]);
    }

    await page.goto("/studio/works/w_1");
    await arrived(page, "[data-studio-work-page]");
    const header = "[data-studio-header]";
    await expect(page.locator(`${header} [data-nb-site-avatar-menu]`)).toBeVisible();
    // 工作台的账号菜单只剩头像：动作按钮多，名字放不下。
    await expect(page.locator(`${header} [data-nb-site-avatar-menu]`).getByText(fake.displayName)).toBeHidden();
    // 容器不超过 720 像素是手机形态：视图在书名下拉里切，账号收进“更多”；更宽时视图是顶栏中间的标签。
    const VIEWS = [["写作", "write"], ["目录总表", "toc"], ["作品设置", "settings"]] as const;
    for (const width of [360, 390, 600, 601, 720, 721, 740, 760, 781, 800, 900, 960, 1000, 1100, 1101, 1280]) {
        await page.setViewportSize({width, height: 800});
        // 手机形态按容器宽（工作台根节点）判而不是视口宽，721 的视口仍是手机形态；先等对应形态的切换器画出来，免得读到改宽前的那一套。
        const phone = (await page.locator("[data-studio-work-page]").boundingBox())!.width <= 720;
        await expect(page.locator(phone ? "[data-studio-view-menu]" : "[data-studio-tabs]"), `${width} 形态`).toBeVisible();
        const switcherAt = new Set<number>();
        for (const [view] of VIEWS) {
            if (phone) {
                await page.locator("[data-studio-view-menu]").click();
                await page.getByRole("menuitemradio", {name: new RegExp(view, "u")}).click();
            } else await page.getByRole("tab", {name: new RegExp(view, "u")}).click();
            await expect.poll(() => crowded(page, header), {message: `${view} ${width}`}).toEqual([]);
            // 桌面形态里标签组的两侧：左边的返回、书名、目录开关，右边的动作与头像，都不压到标签上（左右都按盒子求交，不写死像素）。
            if (!phone) await expect.poll(() => tabsClearOfSides(page), {message: `${view} ${width} 标签两侧`}).toEqual([]);
            const switcher = phone ? "[data-studio-view-menu]" : "[data-studio-tabs]";
            switcherAt.add(Math.round((await page.locator(switcher).boundingBox())!.x));
        }
        // 换视图时右边的动作组变宽变窄，桌面的标签组不跟着挪。手机的书名下拉左边是抽屉按钮，它只在“写作”里有，
        // 下拉会随之左移一格，合同没有要求它不动，所以只查桌面。
        if (!phone) expect({width, switcherAt: [...switcherAt]}).toEqual({width, switcherAt: [expect.any(Number)]});
    }
});

test("匿名、账号服务不可达与待确认条款的顶栏：320 像素起不重叠、不出屏，宽版式的搜索框够打字", async ({page, fake}) => {
    // 每种会话各有一个只在它下面出现的东西，等到它说明会话状态已经落定。
    const sessions = [
        ["anonymous", "[data-novels-login]"],
        ["unavailable", "[data-novels-session-rail]"],
        ["consent_required", "[data-novels-logout]"],
        ["admin", `${TOP_BAR} [data-nb-site-avatar-menu]`],
    ] as const;
    fake.displayName = "一个很长很长很长很长很长的昵称";
    for (const [session, settled] of sessions) {
        fake.session = session;
        await page.setViewportSize({width: 1280, height: 800});
        await page.goto("/");
        await arrived(page, "[data-library-grid]");
        await expect(page.locator(settled)).toBeVisible();
        for (const width of [320, 350, 351, 360, 375, 380, 381, 390, 720, 721, 760, 900, 960, 961, 1280]) {
            await page.setViewportSize({width, height: 800});
            await expect.poll(() => crowded(page, TOP_BAR), {message: `${session} ${width}`}).toEqual([]);
            // 常见手机宽度保留“小说”后缀；只有待确认条款的顶栏放不下。
            if (session !== "consent_required" && width >= 360) {
                await expect(page.locator(`${TOP_BAR} [data-novels-brand]`).getByText("小说"), `${session} ${width}`).toBeVisible();
            }
            if (width <= 720) continue;
            const input = await page.locator("[data-novels-search] input").boundingBox();
            expect(input!.width, `${session} ${width} 搜索框宽度`).toBeGreaterThanOrEqual(140);
        }
    }
});

/** 一个元素左右两缘（去掉它自己的内边距）。 */
const edges = (page: Page, selector: string): Promise<{left: number; right: number}> => page.locator(selector).evaluate((element) => {
    const box = element.getBoundingClientRect();
    const style = getComputedStyle(element);
    return {left: Math.round(box.left + Number.parseFloat(style.paddingLeft)), right: Math.round(box.right - Number.parseFloat(style.paddingRight))};
});

test("首页、创作中心、管理与页脚的内容和顶栏左右对齐", async ({page, fake}) => {
    fake.session = "admin";
    const pages = [["/", "[data-library-grid]", "[data-discover-toolbar]"], ["/studio", ".nsh-main", ".nsh-head"], ["/admin", ".admin-page", ".admin-head"]] as const;
    for (const width of [1440, 900, 390]) {
        await page.setViewportSize({width, height: 900});
        for (const [path, ready, block] of pages) {
            await page.goto(path);
            await arrived(page, ready);
            await expect(page.locator("[data-nb-site-avatar-menu]")).toBeVisible();
            const bar = await edges(page, ".nb-site-top-bar__inner");
            expect({width, path, ...await edges(page, block)}).toEqual({width, path, ...bar});
            expect({width, path, ...await edges(page, ".novels-footer__inner")}).toEqual({width, path, ...bar});
        }
    }
});

test.describe("390 像素", () => {
    test.use({viewport: {width: 390, height: 780}});

    const PAGES: readonly (readonly [string, string])[] = [
        ["/", "[data-library-grid]"],
        [`/search?q=${encodeURIComponent("渡口")}`, "[data-library-grid]"],
        ["/novels/w_1", "[data-work-root]"],
        ["/studio", ".nsh-main"],
        ["/no-such-page", ".not-found-page"],
        ["/novels/w_1/chapters/c_1", "[data-reader-root]"],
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
                const outside = await page.locator(`${TOP_BAR} :is(a, button):visible, [data-studio-header] :is(a, button):visible`).evaluateAll((elements) =>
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
        // 搜索条收起后，从页面标题看得出搜的是什么。
        await arrived(page, "[data-library-grid]");
        await expect(page.locator("[data-discover-heading]")).toContainText("“渡口”");
    });
});
