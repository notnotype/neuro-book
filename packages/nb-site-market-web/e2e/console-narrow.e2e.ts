/**
 * 控制台在窄屏（390×844）的黑盒场景，依据 Spec `site/market-web` 的输出 20：
 * 控制台首页与插件页不横向溢出；登录态的顶栏没有控件互相压住，“我的插件”入口只剩图标但仍可点。
 */

import type {Page} from "@playwright/test";

import {buttonOf, consolePluginReady, consoleReady, managedPlugin, managedVersion} from "./console-helpers";
import {arrived, expect, overflows, test} from "./fixtures";

const ID = "acme.outline";
const PLUGIN = managedPlugin(ID, {
    versions: [
        managedVersion("1.6.0", "pending", {pendingReasons: ["first"]}),
        managedVersion("1.4.0", "included"),
        managedVersion("1.2.0", "check_failed", {failure: {code: "checksum-mismatch", detail: "包里的校验和与发布说明不一致，请重新打包后再发布一个新版本", host: null}}),
        managedVersion("1.0.0", "withdrawn", {withdrawnReason: "有缺陷，请升级到后面的版本再使用，旧版本不再维护"}),
    ],
});

test.use({
    viewport: {width: 390, height: 844},
    fakeOptions: {session: "user"},
    accountOptions: {publishers: ["acme", "muer", "linyu-studio"], plugins: [PLUGIN, managedPlugin("acme.a-rather-long-plugin-name-for-wrapping", {verified: false, source: null})]},
});

/**
 * 顶栏里可见控件的内容外框（图标与文字，不算按钮的内边距），两两不相交（容差 0.5 像素）。
 * 控件取顶栏里的链接与按钮；收起的搜索框是 visibility:hidden，不画出来，不算。
 */
async function headerOverlaps(page: Page): Promise<string[]> {
    return page.evaluate(() => {
        const painted = (element: Element): DOMRect | null => {
            const rect = element.getBoundingClientRect();
            return rect.width > 0 && rect.height > 0 && getComputedStyle(element).visibility === "visible" ? rect : null;
        };
        const boxes = [...document.querySelectorAll("header a, header button")].flatMap((control) => {
            const leaves = control.children.length === 0 ? [control] : [...control.querySelectorAll("*")].filter((element) => element.children.length === 0);
            const rects = leaves.flatMap((leaf) => painted(leaf) ?? []);
            if (rects.length === 0) return [];
            const left = Math.min(...rects.map((rect) => rect.left));
            const right = Math.max(...rects.map((rect) => rect.right));
            const top = Math.min(...rects.map((rect) => rect.top));
            const bottom = Math.max(...rects.map((rect) => rect.bottom));
            return [{name: control.getAttribute("aria-label") ?? control.textContent?.trim().slice(0, 12) ?? "?", left, right, top, bottom}];
        });
        const found: string[] = [];
        for (let i = 0; i < boxes.length; i += 1) {
            for (let j = i + 1; j < boxes.length; j += 1) {
                const a = boxes[i]!;
                const b = boxes[j]!;
                if (a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5) found.push(`${a.name} 与 ${b.name}`);
            }
        }
        return found;
    });
}

test.describe("窄屏 390×844（输出 20）", () => {
    // `account` 夹具用到才安装：这里的用例都要作者接口，先把它装上。
    test.beforeEach(({account}) => {
        expect(account.managed.size).toBeGreaterThan(0);
    });

    test("控制台首页（占满 3 个发布者名、两个插件）不横向溢出", async ({page}) => {
        await page.goto("/console");
        await consoleReady(page);
        await expect(page.locator("[data-publisher-card]")).toHaveCount(3);
        await expect(page.locator("[data-my-plugin]")).toHaveCount(2);
        expect(await overflows(page)).toBe(false);
    });

    test("没有发布者名时的控制台首页（空位、输入、登记提示）不横向溢出", async ({page, account}) => {
        account.publishers.length = 0;
        account.managed.clear();
        await page.goto("/console");
        await consoleReady(page);
        await expect(page.locator("[data-publisher-slot]")).toHaveCount(3);
        await expect(page.locator("[data-register-need-publisher]")).toBeVisible();
        expect(await overflows(page)).toBe(false);
    });

    test("插件页（带五种里的四种版本与长说明）不横向溢出", async ({page}) => {
        await page.goto("/console/plugins/acme/outline");
        await consolePluginReady(page, ID);
        await expect(page.locator("[data-version-row]")).toHaveCount(4);
        await expect(page.locator("[data-plugin-actions]")).toBeVisible();
        expect(await overflows(page)).toBe(false);
    });

    test("长插件名的行（我的插件）与未验证登记的插件页不横向溢出", async ({page}) => {
        await page.goto("/console/plugins/acme/a-rather-long-plugin-name-for-wrapping");
        await consolePluginReady(page, "acme.a-rather-long-plugin-name-for-wrapping");
        expect(await overflows(page)).toBe(false);
    });

    test("撤下确认框在窄屏完整落在视口内", async ({page}) => {
        await page.goto("/console/plugins/acme/outline");
        await consolePluginReady(page, ID);
        await buttonOf(page.locator('[data-version-row="1.4.0"]'), "version-withdraw").click();
        const dialog = page.locator('[role="alertdialog"][data-dialog="withdraw"]');
        await expect(dialog).toBeVisible();
        const box = await dialog.boundingBox();
        expect(box!.x).toBeGreaterThanOrEqual(0);
        expect(box!.x + box!.width).toBeLessThanOrEqual(390);
        expect(box!.y + box!.height).toBeLessThanOrEqual(844);
        expect(await overflows(page)).toBe(false);
    });

    test("登录态的顶栏：“我的插件”入口只剩图标，仍可点进控制台", async ({page}) => {
        await page.goto("/plugins");
        await arrived(page, "plugins");
        const entry = page.locator("[data-market-console]");
        await expect(entry).toBeVisible();
        await expect(page.locator("[data-market-session]")).toHaveAttribute("data-state", "authenticated");
        expect((await entry.innerText()).trim()).toBe("");
        await entry.click();
        await consoleReady(page);
    });

    test("登录态的顶栏：品牌、搜索、外观、我的插件、退出登录的图标与文字互不压住（公开页与控制台）", async ({page}) => {
        await page.goto("/plugins");
        await arrived(page, "plugins");
        await expect(page.locator("[data-market-session]")).toHaveAttribute("data-state", "authenticated");
        await expect(page.locator("[data-market-logout]")).toBeVisible();
        expect(await headerOverlaps(page), "公开页").toEqual([]);

        await page.locator("[data-market-console]").click();
        await consoleReady(page);
        expect(await headerOverlaps(page), "控制台").toEqual([]);
    });
});

test.describe("宽屏对照", () => {
    test.use({viewport: {width: 1440, height: 900}});
    test.beforeEach(({account}) => {
        expect(account.managed.size).toBeGreaterThan(0);
    });

    test("同一个入口在宽屏写着“我的插件”（窄屏断言的“只剩图标”不是入口本来就没有文字）", async ({page}) => {
        await page.goto("/plugins");
        await arrived(page, "plugins");
        await expect(page.locator("[data-market-session]")).toHaveAttribute("data-state", "authenticated");
        await expect(page.locator("[data-market-console]")).toContainText("我的插件");
        expect(await headerOverlaps(page)).toEqual([]);
    });
});
