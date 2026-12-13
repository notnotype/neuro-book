/**
 * 管理区在窄屏（390×844）的黑盒场景，依据 Spec `site/market-web` 的输出 20：
 * 待批准、精选、封禁、发布者不横向溢出；分区导航变成顶部一条可横向滚动的带子，每个入口都点得到；精选的上下移按钮可用（拖动的替代）。
 */

import type {Page} from "@playwright/test";

import {adminReady, banItem, buttonOf, featuredItem, publisherItem, SECTIONS, type SectionKey} from "./admin-helpers";
import {queuedSource, queuedVersion} from "./fake-admin";
import {expect, overflows, test} from "./fixtures";

test.use({viewport: {width: 390, height: 844}});

test.beforeEach(({fake, admin}) => {
    fake.session = "admin";
    admin.versions.push(queuedVersion("acme.a-rather-long-plugin-name-for-wrapping", "1.0.0", {ownerMismatch: true}), queuedVersion("muer.persona", "0.9.3", {reasons: ["source"]}));
    admin.sources.push(queuedSource("muer.persona"));
    admin.featured.push(featuredItem("acme.outline", "把章节大纲拆成卡片，笔记与草稿挂在卡片背面", {displayName: "大纲卡片"}), featuredItem("muer.persona", null, {displayName: "人物透镜"}), featuredItem("ghost.gone", null, {visible: false}));
    admin.bans.push(banItem(1, "linyu.ink", {versions: ">=1.0.0 <1.3.0 || >=2.0.0 <2.1.0", reason: "含恶意代码，已通知作者并等待修复后的新版本"}));
    admin.publishers.push(publisherItem("acme"), publisherItem("a-publisher-with-a-fairly-long-name-here", {state: "frozen", frozenReason: "投诉待查"}));
});

async function open(page: Page, path: string, section: SectionKey): Promise<void> {
    await page.goto(path);
    await adminReady(page, section);
}

test.describe("管理区窄屏 390×844（输出 20）", () => {
    for (const {key, path} of [
        {key: "queue", path: "/admin"},
        {key: "featured", path: "/admin/featured"},
        {key: "bans", path: "/admin/bans"},
        {key: "publishers", path: "/admin/publishers"},
    ] as const) {
        test(`${key} 分区不横向溢出`, async ({page}) => {
            await open(page, path, key);
            expect(await overflows(page)).toBe(false);
        });
    }

    test("分区导航在内容上方排成一条可横向滚动的带子，页面不溢出，九个入口都能点到", async ({page}) => {
        await open(page, "/admin", "queue");
        const nav = page.locator('nav[aria-label="管理分区"]');
        const strip = await nav.evaluate((element) => ({scrollable: element.scrollWidth > element.clientWidth, height: element.getBoundingClientRect().height, bottom: element.getBoundingClientRect().bottom, overflowX: getComputedStyle(element).overflowX}));
        expect(strip.scrollable).toBe(true);
        expect(["auto", "scroll"]).toContain(strip.overflowX);
        // 是一条（单行）带子，不是把内容挤到下面去的竖排。
        expect(strip.height).toBeLessThan(120);
        expect(await page.locator("[data-admin-section]").evaluate((element, bottom) => element.getBoundingClientRect().top >= bottom - 1, strip.bottom)).toBe(true);
        expect(await overflows(page)).toBe(false);

        for (const {key, path} of SECTIONS.slice(1)) {
            const entry = page.locator(`[data-admin-nav="${key}"]`);
            await entry.scrollIntoViewIfNeeded();
            await expect(entry).toBeInViewport();
            await entry.click();
            await expect(page).toHaveURL(new RegExp(`${path}$`, "u"));
            await adminReady(page, key);
            await expect(entry).toHaveAttribute("aria-current", "page");
        }
        const first = page.locator('[data-admin-nav="queue"]');
        await first.scrollIntoViewIfNeeded();
        await first.click();
        await expect(page).toHaveURL(/\/admin$/u);
        await adminReady(page, "queue");
    });

    test("精选的上移与下移按钮在窄屏可见可用：点一下换序并提交一次", async ({page, admin}) => {
        await open(page, "/admin/featured", "featured");
        const second = page.locator('[data-featured-id="muer.persona"]');
        const up = buttonOf(second, "featured-up");
        await up.scrollIntoViewIfNeeded();
        await expect(up).toBeInViewport();
        await expect(up).toBeEnabled();
        await up.click();
        await expect(page.locator('[data-block="featured"]')).toHaveAttribute("data-revision", "1");
        expect(await page.locator("[data-featured-id]").evaluateAll((slots) => slots.map((slot) => slot.getAttribute("data-featured-id")))).toEqual(["muer.persona", "acme.outline", "ghost.gone"]);

        const down = buttonOf(page.locator('[data-featured-id="muer.persona"]'), "featured-down");
        await down.scrollIntoViewIfNeeded();
        await expect(down).toBeInViewport();
        await down.click();
        await expect(page.locator('[data-block="featured"]')).toHaveAttribute("data-revision", "2");
        expect(await page.locator("[data-featured-id]").evaluateAll((slots) => slots.map((slot) => slot.getAttribute("data-featured-id")))).toEqual(["acme.outline", "muer.persona", "ghost.gone"]);
        expect(admin.writes.filter((write) => write.method === "PUT")).toHaveLength(2);
        expect(await overflows(page)).toBe(false);
    });
});
