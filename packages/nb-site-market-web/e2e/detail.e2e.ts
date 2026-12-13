/**
 * 插件详情与作者主页的黑盒场景，依据 Spec `site/market-web` 的输出 5、6、7、9 与验收 3：
 * 安装入口与来源写法、复制、被封或没有可装版本时的停用与原因、版本折叠、未找到、含点的 id 直达与刷新、发布者链接与作者主页。
 */

import {SEED_PLUGINS, seedVersions, type FakePlugin} from "./fake-api";
import {arrived, expect, test} from "./fixtures";

/** 缺省的 13 个插件，加上详情用例要的几种：版本多的、被封的、没有可装版本的、名字里带点的。 */
const PLUGINS: readonly FakePlugin[] = [
    ...SEED_PLUGINS.map((entry): FakePlugin => {
        if (entry.id === "acme.outline") return {...entry, versions: seedVersions("1.4.0")};
        if (entry.id === "acme.wordgoal") return {...entry, versions: seedVersions("3.0.1").slice(0, 3)};
        if (entry.id === "linyu.ink") {
            const [latest, ...older] = seedVersions("1.2.0").slice(0, 3);
            return {...entry, installable: false, versions: [{...latest!, bans: [{versions: "*", reason: "含恶意代码", at: "2026-12-01T00:00:00.000Z"}]}, ...older]};
        }
        if (entry.id === "muer.sync") return {...entry, installable: false, versions: []};
        return entry;
    }),
    {...SEED_PLUGINS[0]!, id: "acme.writer.helper", displayName: "写作助手", categories: ["writing"], keywords: ["助手"], version: "0.1.0"},
];

test.use({fakeOptions: {plugins: PLUGINS}});

const installSource = (id: string): string => `nbook://install?source=${encodeURIComponent(`official:${id}`)}`;

async function openDetail(page: import("@playwright/test").Page, path: string): Promise<void> {
    await page.goto(path);
    await arrived(page, "plugin-detail");
    await expect(page.locator('[data-block="plugin"]')).toHaveAttribute("data-state", "ready");
}

test.describe("安装入口（输出 5、6）", () => {
    test("可安装的插件：主按钮是指向 nbook 协议的链接，来源写法、规格条、发布者与标签都写着", async ({page}) => {
        await openDetail(page, "/plugins/acme/outline");
        await expect(page.locator("[data-install-button]")).toBeVisible();
        await expect(page.locator("[data-install-button]")).toHaveAttribute("href", installSource("acme.outline"));
        await expect(page.locator("[data-install-source]")).toHaveText("official:acme.outline");
        await expect(page.locator("[data-install-blocked]")).toHaveCount(0);
        await expect(page.locator("[data-market-specs]")).toBeVisible();
        await expect(page.locator("[data-market-publisher-link]")).toHaveText("acme");
        await expect(page.locator('[data-market-tag="大纲"]')).toBeVisible();
    });

    test("复制按钮把来源写法写进剪贴板", async ({page, context}) => {
        await context.grantPermissions(["clipboard-read", "clipboard-write"]);
        await openDetail(page, "/plugins/acme/outline");
        await page.locator("[data-copy-install] button").click();
        await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe("official:acme.outline");
        await expect(page.locator("[data-copy-install]")).not.toHaveAttribute("data-copy-state", "idle");
    });

    test("被封禁的插件仍可打开：安装按钮停用、没有可点的链接，原因写在旁边，被封的版本照样列出并带公开理由", async ({page}) => {
        await openDetail(page, "/plugins/linyu/ink");
        const button = page.locator("[data-install-button]");
        await expect(button).toBeVisible();
        await expect(button).toBeDisabled();
        await expect(button).not.toHaveAttribute("href", /.+/u);
        await expect(page.locator("[data-install-blocked]")).toBeVisible();
        await expect(page.locator("[data-install-blocked]")).toContainText("封禁");
        await expect(page.locator('[data-version-row="1.2.0"]')).toContainText("含恶意代码");
    });

    test("没有可装版本的插件：按钮停用并写原因，版本表不画行", async ({page}) => {
        await openDetail(page, "/plugins/muer/sync");
        await expect(page.locator("[data-install-button]")).toBeDisabled();
        await expect(page.locator("[data-install-blocked]")).toBeVisible();
        await expect(page.locator("[data-version-row]")).toHaveCount(0);
    });
});

test.describe("版本表（输出 5）", () => {
    test("版本超过 5 个时默认只显示 5 行，withdrawn 的版本带自己的状态，展开后显示全部，再点收回", async ({page}) => {
        await openDetail(page, "/plugins/acme/outline");
        const rows = page.locator("[data-version-row]");
        await expect(rows).toHaveCount(5);
        await expect(page.locator('[data-version-row="1.2.0"]')).toHaveAttribute("data-state", "withdrawn");
        await expect(page.locator('[data-version-row="1.4.0"]')).toHaveAttribute("data-state", "included");

        await page.locator("[data-versions-toggle]").click();
        await expect(rows).toHaveCount(7);
        await expect(page.locator('[data-version-row="1.0.0"]')).toHaveAttribute("data-state", "included");

        await page.locator("[data-versions-toggle]").click();
        await expect(rows).toHaveCount(5);
    });

    test("版本不超过 5 个时全部显示，没有折叠开关", async ({page}) => {
        await openDetail(page, "/plugins/acme/wordgoal");
        await expect(page.locator("[data-version-row]")).toHaveCount(3);
        await expect(page.locator("[data-versions-toggle]")).toHaveCount(0);
    });
});

test.describe("直达、未找到与作者主页（输出 5、7、9，验收 3）", () => {
    test("名字里带点的插件（acme.writer.helper）直接打开与刷新都显示详情与对应的安装写法", async ({page}) => {
        await openDetail(page, "/plugins/acme/writer.helper");
        await expect(page.locator("[data-install-source]")).toHaveText("official:acme.writer.helper");
        await expect(page.locator("[data-install-button]")).toHaveAttribute("href", installSource("acme.writer.helper"));

        await page.reload();
        await arrived(page, "plugin-detail");
        await expect(page.locator('[data-block="plugin"]')).toHaveAttribute("data-state", "ready");
        await expect(page.locator("[data-install-source]")).toHaveText("official:acme.writer.helper");
    });

    test("从列表点进带点名字的插件，地址是两段路径，刷新后仍是它", async ({page}) => {
        await page.goto("/plugins?q=%E5%86%99%E4%BD%9C%E5%8A%A9%E6%89%8B");
        await arrived(page, "plugins");
        await page.locator('[data-plugin-card="acme.writer.helper"]').click();
        await arrived(page, "plugin-detail");
        await expect(page).toHaveURL(/\/plugins\/acme\/writer\.helper$/u);
        await page.reload();
        await arrived(page, "plugin-detail");
        await expect(page.locator("[data-install-source]")).toHaveText("official:acme.writer.helper");
    });

    test("不存在的插件显示未找到页，带回首页的入口", async ({page}) => {
        await page.goto("/plugins/ghost/none");
        await arrived(page, "not-found");
        await expect(page.locator("[data-install-button]")).toHaveCount(0);
        await expect(page.locator('[data-market-page="not-found"] a[href="/"]')).toBeVisible();
    });

    test("发布者链接进作者主页：写着 since，列出该发布者名下的全部插件，不含别人的", async ({page}) => {
        await openDetail(page, "/plugins/acme/outline");
        await page.locator("[data-market-publisher-link]").click();
        await arrived(page, "publisher");
        await expect(page).toHaveURL(/\/publishers\/acme$/u);
        await expect(page.locator("[data-market-publisher-since]")).toBeVisible();
        const ids = await page.locator("[data-plugin-card]").evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-plugin-card")));
        expect(ids.sort()).toEqual(["acme.clip", "acme.cover", "acme.outline", "acme.wordgoal", "acme.writer.helper"]);
    });

    test("不存在的发布者显示未找到页", async ({page}) => {
        await page.goto("/publishers/ghost");
        await arrived(page, "not-found");
        await expect(page.locator("[data-plugin-card]")).toHaveCount(0);
    });

    test("点详情里的标签进入按该标签筛选的列表", async ({page}) => {
        await openDetail(page, "/plugins/acme/outline");
        await page.locator('[data-market-tag="大纲"]').click();
        await arrived(page, "plugins");
        await expect(page).toHaveURL(/\/plugins\?tag=%E5%A4%A7%E7%BA%B2$/u);
        await expect(page.locator('[data-block="plugins"]')).toHaveAttribute("data-state", "ready");
        const ids = await page.locator("[data-plugin-card]").evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-plugin-card")));
        expect(ids.sort()).toEqual(["acme.clip", "acme.outline", "qingyou.scratch"]);
    });
});
