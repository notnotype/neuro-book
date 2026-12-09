/**
 * 账号页的浏览器场景（t10 计划 3.12；t09 第 8、11 条；w00037 t14 第 1 条起每节一个子页面）：构建产物加假接口，量真实布局。有邮箱与
 * 没有邮箱（上游注册、待补）两种账号的资料页位置完全相同；1440、390、360 三种宽度、亮暗两种明暗下五节都不能横向滚动；状态行出现与
 * 消失时内容不移动；手机宽时左栏是顶上一排标签，当前的标签露在那一排里。每一节的逻辑（请求、状态行的字、焦点）在
 * `src/pages/account/AccountPage.dom.test.ts`，左栏有哪几项在 `src/pages/SiteShell.dom.test.ts`。
 */

import {readFileSync} from "node:fs";

import {IDENTITY_API_PREFIX, IDENTITY_PATHS} from "@notnotype/nb-site-identity-contract";
import {expect, test} from "@playwright/test";
import type {Page} from "@playwright/test";

import {installFakeIdentity} from "./fake-api";
import type {FakeIdentity} from "./fake-api";
import {userMe, userMeWithoutEmail} from "./fixtures/identity";
import {box, boxes} from "./geometry";
import type {Box} from "./geometry";

const zhCN = JSON.parse(readFileSync(new URL("../src/locales/zh-CN.json", import.meta.url), "utf8")) as {
    readonly account: {readonly saved: string; readonly profile: {readonly emailPending: string}};
    readonly errors: {readonly identity: Readonly<Record<string, string>>};
};

const VIEWPORTS = [
    {name: "1440", width: 1440, height: 900},
    {name: "390", width: 390, height: 844},
    {name: "360", width: 360, height: 800},
] as const;
const SCHEMES = ["light", "dark"] as const;
const SECTIONS = ["profile", "security", "sessions", "invites", "apps"] as const;
type SectionId = (typeof SECTIONS)[number];

let fake: FakeIdentity;

test.afterEach(() => {
    expect(fake.unexpected).toEqual([]);
});

/** 打开账号页的一节，等它画出来、过渡跑完。 */
async function openAccount(page: Page, viewport: {readonly width: number; readonly height: number}, scheme: "light" | "dark", section: SectionId = "profile"): Promise<void> {
    await page.setViewportSize(viewport);
    await page.emulateMedia({colorScheme: scheme});
    await page.goto(`/account/${section}`);
    await shown(page, section);
    await expect(page.locator("html")).toHaveAttribute("data-nb-appearance", scheme);
}

/** 点左栏换到另一节，等它画出来、过渡跑完。 */
async function goToSection(page: Page, section: SectionId): Promise<void> {
    await page.locator(`[data-site-account-nav="${section}"]`).click();
    await expect(page).toHaveURL(new RegExp(`/account/${section}$`, "u"));
    await shown(page, section);
}

async function shown(page: Page, section: SectionId): Promise<void> {
    // 换节的过渡期间两节都在页面上。
    await expect(page.locator("[data-nb-site-transitioning]")).toHaveCount(0);
    await expect(page.locator("[data-site-account-section]")).toHaveCount(1);
    await expect(page.locator(`[data-site-account-section="${section}"]`)).toBeVisible();
    await settled(page);
}

async function settled(page: Page): Promise<void> {
    await expect.poll(() => page.evaluate(() => document.getAnimations().filter((animation) => animation.playState !== "finished").length)).toBe(0);
}

/**
 * 版式上要对齐的东西：这一节的标题、每个输入框、左栏的每一项、这一节的外框。“待补”只在邮箱格里占位、左栏的点每一项都留着位置，
 * 所以换成没有邮箱的账号时，它们一个都不该动。
 */
async function layout(page: Page): Promise<Record<string, Box[]>> {
    return {
        titles: await boxes(page, "[data-site-account-section-title]"),
        sections: await boxes(page, "[data-site-account-section]"),
        fields: await boxes(page, "[data-site-account-section] input[name], [data-site-account-section] textarea[name]"),
        nav: await boxes(page, "[data-site-account-nav]"),
    };
}

for (const viewport of [VIEWPORTS[0], VIEWPORTS[1]]) {
    test(`${viewport.name} 宽：有邮箱与没有邮箱的账号，资料页的标题、输入框、左栏与外框的位置相同；没有邮箱时邮箱格里看得见“待补”`, async ({page}) => {
        fake = await installFakeIdentity(page, {session: "user", me: userMe});
        await openAccount(page, viewport, "light");
        const withEmail = await layout(page);
        await expect(page.locator("[data-site-account-email-pending]")).toBeHidden();

        fake.me = userMeWithoutEmail;
        await page.reload();
        await shown(page, "profile");
        await expect(page.locator("[data-site-account-email-pending]")).toBeVisible();
        await expect(page.locator("[data-site-account-email-pending]")).toHaveText(zhCN.account.profile.emailPending);
        await expect(page.locator('[data-site-account-nav="profile"] [data-site-account-nav-dot]')).toHaveAttribute("data-site-account-nav-dot", "on");

        expect(await layout(page)).toEqual(withEmail);
        expect(withEmail.fields.length).toBeGreaterThan(0);
    });
}

for (const viewport of VIEWPORTS) {
    for (const scheme of SCHEMES) {
        test(`${viewport.name} 宽、${scheme === "light" ? "亮色" : "暗色"}：五节都不能横向滚动，内容不超出视口`, async ({page}) => {
            fake = await installFakeIdentity(page, {session: "user"});
            await openAccount(page, viewport, scheme);
            for (const section of SECTIONS) {
                if (section !== "profile") await goToSection(page, section);
                // 宽屏时外壳占满窗口、滚的是内容区，窗口本身横不过去：两处都量。
                const scrolled = await page.evaluate(() => {
                    window.scrollTo(100, window.scrollY);
                    const main = document.querySelector<HTMLElement>("[data-nb-site-section-main]")!;
                    return {page: window.scrollX, main: Math.max(0, main.scrollWidth - main.clientWidth)};
                });
                expect.soft(scrolled, section).toEqual({page: 0, main: 0});
                for (const box of await boxes(page, "[data-site-account-section]")) {
                    expect.soft(box.x, section).toBeGreaterThanOrEqual(0);
                    expect.soft(box.x + box.width, section).toBeLessThanOrEqual(viewport.width + 0.5);
                }
            }
        });
    }
}

for (const viewport of [VIEWPORTS[0], VIEWPORTS[1]]) {
    test(`${viewport.name} 宽：关联没成、带着 social_error 回到“登录与安全”，原因写在它的状态行，参数从地址里去掉`, async ({page}) => {
        fake = await installFakeIdentity(page, {session: "user"});
        await page.setViewportSize({width: viewport.width, height: 600});
        await page.goto("/account/security?social_error=identity_taken");
        await expect(page).toHaveURL(/\/account\/security$/u);
        const security = page.locator('[data-site-account-section="security"]');
        await expect(security.locator("[data-site-form-status]")).toContainText(zhCN.errors.identity.identity_taken);
        await expect(page.locator('[data-site-account-nav="security"]')).toHaveAttribute("aria-current", "page");
    });
}

for (const viewport of [VIEWPORTS[0], VIEWPORTS[2]]) {
    test(`${viewport.name} 宽：“已保存”出现与 3 秒后消失时，内容都不移动`, async ({page}) => {
        fake = await installFakeIdentity(page, {session: "user"});
        await openAccount(page, viewport, "light");
        const displayName = page.locator('[data-site-account-section="profile"] input[name="displayName"]');
        await displayName.fill("老猫");
        // 输入后“保存”可用，这时量的版式里已含输入框的新值；之后只有状态行在变。
        await expect(page.locator("[data-site-account-save]")).toBeEnabled();
        // 窄屏上“保存”在首屏之外：先滚到它，点击时页面就不会再滚（滚动会带着吸顶的左栏一起动，不算内容移位）。
        await page.locator("[data-site-account-save]").scrollIntoViewIfNeeded();
        await settled(page);
        const before = await layout(page);
        const saveBefore = await boxes(page, "[data-site-account-save]");

        await page.locator("[data-site-account-save]").click();
        const status = page.locator('[data-site-account-section="profile"] [data-site-form-status]');
        await expect(status).toContainText(zhCN.account.saved);
        await settled(page);
        expect(await layout(page)).toEqual(before);
        expect(await boxes(page, "[data-site-account-save]")).toEqual(saveBefore);
        expect(fake.accountChanges).toEqual([{request: `PATCH ${IDENTITY_API_PREFIX}${IDENTITY_PATHS.me}`, body: {displayName: "老猫"}}]);

        // 3 秒后清掉：等可观察的状态，不按固定时长等。
        await expect(status).not.toContainText(zhCN.account.saved, {timeout: 6_000});
        await settled(page);
        expect(await layout(page)).toEqual(before);
    });
}

// 外部图片一律拦在 Playwright 的路由里（只放过本站预览服务的主机）：构建产物的网页不该靠真实网络，也要看得到“真去请求了没有”，
// 包括写到一半的地址会不会发出请求：所以拦的是本站之外的全部主机，不只 `img.example`。
const PIXEL = '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8"/></svg>';

for (const viewport of [VIEWPORTS[0], VIEWPORTS[1]]) {
    test(`${viewport.name} 宽：头像只请求 https 地址，离开地址格才换预览、逐字输入时外站零请求；图片加载失败回到首字；保存后侧栏账号菜单换成新头像`, async ({page}) => {
        const requested: string[] = [];
        await page.route((url) => /^https?:$/u.test(url.protocol) && url.hostname !== "127.0.0.1", async (route) => {
            const url = route.request().url();
            requested.push(url);
            if (url.includes("/broken")) await route.abort();
            else await route.fulfill({status: 200, contentType: "image/svg+xml", body: PIXEL});
        });
        fake = await installFakeIdentity(page, {session: "user", me: {...userMe, avatarUrl: "https://img.example/a.svg"}});
        await openAccount(page, viewport, "light");
        const preview = page.locator("[data-site-account-preview-avatar]");
        const loaded = (image: ReturnType<Page["locator"]>) => image.evaluate((element) => (element as HTMLImageElement).complete && (element as HTMLImageElement).naturalWidth > 0);
        const menuAvatar = page.locator("[data-nb-site-avatar-menu] img");
        await expect.poll(() => loaded(preview.locator("img"))).toBe(true);

        await page.locator("[data-site-account-avatar-toggle]").click();
        const field = page.locator('input[name="avatarUrl"]');
        await expect(field).toBeFocused();

        // 预览在离开地址格（失焦或回车）之后才换：每次写完都离开一次。
        await field.fill("http://img.example/plain.svg");
        await field.blur();
        await expect(preview.locator("img")).toHaveCount(0);
        await expect(preview).toHaveText(userMe.displayName.slice(0, 1));

        await field.fill("https://img.example/broken.svg");
        await field.blur();
        await expect.poll(() => requested.some((url) => url.includes("/broken"))).toBe(true);
        await expect(preview.locator("img")).toHaveCount(0);

        // 逐字输入一个 https 地址：`https://i` 起每一步都合规则，但写到一半的地址不能发出请求；`fill` 一次写入拦不住这个问题。
        await field.fill("");
        await field.focus();
        requested.length = 0;
        await field.pressSequentially("https://img.example/b.svg");
        // 浏览器发图片请求至少要等下一帧：等过两帧再看“零请求”。
        await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
        expect(requested).toEqual([]);
        await expect(preview.locator("img")).toHaveCount(0);
        await field.blur();
        await expect(preview.locator("img")).toHaveAttribute("src", "https://img.example/b.svg");
        await expect.poll(() => loaded(preview.locator("img"))).toBe(true);
        expect(requested).toEqual(["https://img.example/b.svg"]);
        expect(requested.some((url) => url.startsWith("http://"))).toBe(false);

        await page.locator("[data-site-account-save]").click();
        await expect(page.locator('[data-site-account-section="profile"] [data-site-form-status]')).toContainText(zhCN.account.saved);
        expect(fake.accountChanges).toEqual([{request: `PATCH ${IDENTITY_API_PREFIX}${IDENTITY_PATHS.me}`, body: {avatarUrl: "https://img.example/b.svg"}}]);
        await expect(menuAvatar).toHaveAttribute("src", "https://img.example/b.svg");
    });
}

for (const viewport of VIEWPORTS) {
    test(`${viewport.name} 宽：状态行空着时，每一节最后看得见的内容到卡片底边只隔着内边距：状态行不另占一行`, async ({page}) => {
        fake = await installFakeIdentity(page, {session: "user"});
        await openAccount(page, viewport, "light");
        for (const id of SECTIONS) {
            if (id !== "profile") await goToSection(page, id);
            const gap = await page.locator(`[data-site-account-section="${id}"] [data-site-account-card]`).evaluate((card) => {
                // 空着的状态行看不见，不算内容：它要是另起一行，最后看得见的内容在它上面，这一节底下就多出一截空白。
                const parts = [...card.querySelectorAll<HTMLElement>("button, input, textarea, li, p")]
                    .filter((element) => element.closest("[data-site-form-status]") === null)
                    .map((element) => element.getBoundingClientRect())
                    .filter((rect) => rect.height > 0);
                const bottom = Math.max(...parts.map((rect) => rect.bottom));
                const padding = Number.parseFloat(getComputedStyle(card).paddingBottom);
                return card.getBoundingClientRect().bottom - padding - bottom;
            });
            expect.soft(gap, id).toBeGreaterThanOrEqual(-0.5);
            expect.soft(gap, id).toBeLessThanOrEqual(1.5);
        }
    });
}

for (const viewport of [VIEWPORTS[1], VIEWPORTS[2]]) {
    test(`${viewport.name} 宽：用户名很长时退出没成，那一句在顶上一条里看得见，夹在品牌与账号按钮之间`, async ({page}) => {
        fake = await installFakeIdentity(page, {session: "user"});
        const username = "abcdefghijklmnopqrstuvwxyz0123";
        fake.me = {...userMeWithoutEmail, username, displayName: username};
        await page.route(`**${IDENTITY_API_PREFIX}${IDENTITY_PATHS.logout}`, (route) => route.fulfill({status: 503, contentType: "application/json", body: JSON.stringify({error: {code: "unavailable"}})}));
        await openAccount(page, viewport, "light", "sessions");
        await page.locator("[data-site-shell-menu]").click();
        await page.getByRole("menuitem", {name: "退出登录"}).click();

        const text = page.locator("[data-site-shell] nav [data-site-form-status-text]");
        await expect(text).toHaveText(zhCN.errors.identity.unavailable!);
        const brand = await box(page, "[data-site-shell] [data-nb-site-brand]");
        const status = await box(page, "[data-site-shell] nav [data-site-form-status-text]");
        const menu = await box(page, "[data-site-shell-menu]");
        // 两行放得下这一句里的大半：宽度在 80 像素以上。
        expect(status.width).toBeGreaterThanOrEqual(80);
        expect(status.x).toBeGreaterThanOrEqual(brand.x + brand.width);
        expect(status.x + status.width).toBeLessThanOrEqual(menu.x);
        expect(menu.x + menu.width).toBeLessThanOrEqual(viewport.width);
    });
}

/** 当前标签整个露在那一排里、也不压在渐隐上（渐隐 32 像素，只在那一边还能滑时有）。 */
async function currentTabClear(page: Page, key: string): Promise<void> {
    await expect(page.locator(`[data-site-shell] a[aria-current="page"][data-site-account-nav="${key}"], [data-site-shell] a[aria-current="page"][data-site-admin-nav="${key}"]`)).toHaveCount(1);
    await expect
        .poll(() =>
            page.evaluate(
                () =>
                    new Promise<{start: number; end: number}>((resolve) => {
                        // 渐隐的开关跟着滚动事件走：等两帧再量。
                        requestAnimationFrame(() =>
                            requestAnimationFrame(() => {
                                const row = document.querySelector<HTMLElement>("[data-site-shell] [data-nb-site-section-links]")!;
                                const bar = row.getBoundingClientRect();
                                const item = row.querySelector('[aria-current="page"]')!.getBoundingClientRect();
                                const fade = (side: "start" | "end"): number => (row.hasAttribute(`data-nb-site-fade-${side}`) ? 32 : 0);
                                // 各边被盖住或伸出去多少像素；不到 1 像素的小数不算。
                                resolve({start: Math.max(0, Math.round(bar.left + fade("start") - item.left)), end: Math.max(0, Math.round(item.right - (bar.right - fade("end"))))});
                            }),
                        );
                    }),
            ),
        )
        .toEqual({start: 0, end: 0});
}

const TABS = [
    {key: "profile", path: "/account/profile"},
    {key: "security", path: "/account/security"},
    {key: "sessions", path: "/account/sessions"},
    {key: "invites", path: "/account/invites"},
    {key: "apps", path: "/account/apps"},
    {key: "admin-dashboard", path: "/admin"},
    {key: "admin-surveys", path: "/admin/surveys"},
    {key: "admin-users", path: "/admin/users"},
    {key: "admin-codes", path: "/admin/codes"},
    {key: "admin-clients", path: "/admin/clients"},
    {key: "admin-audit", path: "/admin/audit"},
] as const;

for (const viewport of [VIEWPORTS[1], VIEWPORTS[2]]) {
    test(`${viewport.name} 宽：当前标签整个在渐隐之外，直接打开与点过去都是`, async ({page}) => {
        // 管理员：两组导航连在一排里，“管理”一组还比账号各项晚到。
        fake = await installFakeIdentity(page, {session: "admin"});
        await page.setViewportSize(viewport);
        for (const {key, path} of TABS) {
            await page.goto(path);
            await expect(page.locator('[data-site-shell] [data-site-nav-group="admin"]')).toHaveCount(1);
            await currentTabClear(page, key);
        }
        // 在页面里点，不经 Playwright 的点击：它会先把目标滚进来，看不出是谁滚的。往回走一遍，再往前走一遍。
        for (const {key} of [...[...TABS].reverse().slice(1), ...TABS.slice(1)]) {
            await page.locator(`[data-site-shell] [data-site-account-nav="${key}"], [data-site-shell] [data-site-admin-nav="${key}"]`).evaluate((element) => (element as HTMLElement).click());
            await currentTabClear(page, key);
        }
    });
}

test("360 宽：左栏是顶上一排横向滑动的标签；直接打开最后一节时那一排滚到让它露出来，点回第一节又滚回开头，页面本身不跟着横滚", async ({page}) => {
    fake = await installFakeIdentity(page, {session: "user"});
    await openAccount(page, VIEWPORTS[2], "light", "apps");
    const row = page.locator("[data-site-shell] [data-nb-site-section-links]");
    // 这一档宽度下五个标签放不下一排：这条用例的前提。
    expect(await row.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(true);
    const inside = (id: SectionId): Promise<boolean> =>
        page.evaluate((target) => {
            const bar = document.querySelector("[data-site-shell] [data-nb-site-section-links]")?.getBoundingClientRect();
            const item = document.querySelector(`[data-site-account-nav="${target}"]`)?.getBoundingClientRect();
            return bar !== undefined && item !== undefined && item.left >= bar.left - 0.5 && item.right <= bar.right + 0.5;
        }, id);
    await expect.poll(() => inside("apps")).toBe(true);
    expect(await row.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0);

    // 第一项这时被滚出去了一部分，按键盘去点它：鼠标点与普通的 focus 都会先把它滚进来，看不出是谁滚的。
    await page.locator('[data-site-account-nav="profile"]').evaluate((element) => (element as HTMLElement).focus({preventScroll: true}));
    expect(await row.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0);
    await page.keyboard.press("Enter");
    await shown(page, "profile");
    await expect.poll(() => row.evaluate((element) => element.scrollLeft)).toBe(0);
    expect(await page.evaluate(() => window.scrollX)).toBe(0);
});
