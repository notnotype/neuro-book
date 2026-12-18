/**
 * 外部链接装插件、加市场在真实 Chrome 与生产构建上的验收（docs/specs/runtime/plugin-sources.md 输出 22 到 24 与场景 12，
 * docs/specs/runtime/plugin-marketplace.md 输出 17 与场景 10）：壳由页面里的假发送函数代替（同 `desktop-update.e2e.ts`），
 * 链接用与壳相同的方式派发 `nbook-desktop` 的 `link` 事件。假 GitHub（`support/fake-github.ts`）经镜像表接入，用它的请求记录证明
 * “点安装之前不联网”。链接内容的逐条拒收在 `src/plugins/plugins/shared/plugin-link.test.ts`，这里每类拒收各取一条走完整的界面。
 */

import {randomUUID} from "node:crypto";
import {mkdir, readFile, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {expect, test} from "@playwright/test";
import type {Page} from "@playwright/test";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {enterIdeMode, startProductServer} from "./fixtures";
import type {ProductServer} from "./fixtures";
import {PLUGIN_SOURCES_TEST_ENV, startFakeGithub, writeDemoPlugin, writeMirrorSettings} from "./support/fake-github";
import type {FakeGithub} from "./support/fake-github";
import {installFakeShell, markFirstRunSeen} from "./support/desktop-shell";

const REPO = "acme/nbook-demo";
const PLUGINS_NAV = "[data-settings-nav='nbook.plugins.installed']";
/** 设置窗口左栏当前分区的标记（`aria-current` 的值是 `page`，另带这个属性）。 */
const NAV_CURRENT = "[data-settings-nav-current]";

let tmp = "";
let stateRoot = "";
let server: ProductServer;
let github: FakeGithub;

test.beforeAll(async ({browser}) => {
    tmp = await createTestTmpRoot("neuro-book-e2e", "plugin-links");
    stateRoot = join(tmp, "state");
    const projectDir = join(tmp, "Book");
    const id = randomUUID();
    await mkdir(join(projectDir, ".nbook"), {recursive: true});
    await writeFile(join(projectDir, ".nbook", "project.json"), JSON.stringify({schema: 1, id}));
    await mkdir(join(stateRoot, "user"), {recursive: true});
    await writeFile(join(stateRoot, "projects.json"), JSON.stringify({schema: 1, projects: [{id, name: "book", path: projectDir}]}));
    github = await startFakeGithub();
    await github.publish(REPO, await writeDemoPlugin(join(tmp, "sources", "1.0.0"), {version: "1.0.0"}));
    await writeMirrorSettings(stateRoot, github);
    server = await startProductServer(stateRoot, {env: {[PLUGIN_SOURCES_TEST_ENV]: "1"}});
    // 首次启动向导会在桌面窗口里弹出、挡住用例：先记下看过（desktop-shell 输出 34）。
    await markFirstRunSeen(browser, server.url, stateRoot);
});

test.afterAll(async () => {
    expect(await server.stop()).toBe(0);
    await github.stop();
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

const toasts = (page: Page) => page.locator("[data-notification-stack] [role='status']");
const settingsWindow = (page: Page) => page.locator("[data-settings-window]");
const installDialog = (page: Page) => page.locator("[data-plugin-install-dialog]");
const marketDialog = (page: Page) => page.locator("[data-plugin-market-add-dialog]");

/** “市场源”一节默认收起：看开合按钮的 `aria-expanded`，没展开才点（读完列表后没有可用市场时页面会自己展开，此时再点会收起）。 */
async function openMarketSources(page: Page): Promise<void> {
    const toggle = page.locator("[data-plugin-market-sources-toggle]");
    await expect(toggle).toBeVisible();
    if ((await toggle.getAttribute("aria-expanded")) !== "true") await toggle.click();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
}

/** 像壳那样把一条链接交给页面。 */
async function deliver(page: Page, link: string): Promise<void> {
    await page.evaluate((value) => window.dispatchEvent(new CustomEvent("nbook-desktop", {detail: {type: "link", link: value}})), link);
}

/** 打开绑定作品的桌面窗口（有假壳）。 */
async function openDesktop(page: Page): Promise<void> {
    await installFakeShell(page, null);
    await page.goto(new URL("/?project=book", server.url).href);
    await enterIdeMode(page);
    await expect(page.locator("[data-workbench-root]")).toHaveAttribute("data-rpc-state", "online");
    await expect(page.locator("[data-workbench-titlebar]")).toBeVisible();
}

/** 对话框里的输入框：`data-*` 落在 Input 的根上，根可能就是 input。 */
const inputOf = (page: Page, selector: string) => page.locator(`${selector} input, input${selector}`).first();

/** 链接发出之后到现在，假 GitHub 收到的请求数；预填阶段这个数不能变。 */
const githubCount = (): number => github.requests.length;

test("场景 12：安装链接打开设置窗口的插件分区，预填规范写法，焦点在“取消”，点“安装”之前不联网；点“安装”之后才取得并出确认框", async ({page}) => {
    await openDesktop(page);
    const before = githubCount();
    await deliver(page, `nbook://install?source=github%3A${REPO.replace("/", "%2F")}%401.0.0`);

    await expect(settingsWindow(page)).toBeVisible();
    await expect(installDialog(page)).toBeVisible();
    await expect(inputOf(page, "[data-plugin-path]")).toHaveValue(`github:${REPO}@1.0.0`);
    await expect(page.locator("[data-plugin-install-link]")).toContainText("来自外部链接");
    await expect(page.locator("[data-plugin-install-close]")).toBeFocused();
    expect(githubCount()).toBe(before);

    // 焦点在“取消”上，回车只是取消、不会直接安装：框关掉，仍没有请求。
    await page.keyboard.press("Enter");
    await expect(installDialog(page)).toHaveCount(0);
    expect(githubCount()).toBe(before);

    // 同一条链接再来一次（设置窗口已开着）：框重新预填；点“安装”之后才联网，取得、预览、出确认框。
    await deliver(page, `nbook://install?source=github%3A${REPO.replace("/", "%2F")}%401.0.0`);
    await expect(installDialog(page)).toBeVisible();
    await page.locator("[data-plugin-install]").click();
    await expect(page.locator("[data-plugin-confirm-dialog]")).toBeVisible();
    expect(githubCount()).toBeGreaterThan(before);
    await page.locator("[data-plugin-confirm-dialog] [data-alert-cancel]").click();
    await expect(page.locator("[data-plugin-confirm-dialog]")).toHaveCount(0);
});

test("来源写 o/r 或 GitHub 地址时预填规范写法 github:o/r；设置窗口已开在别的分区时切到插件分区", async ({page}) => {
    await openDesktop(page);
    await page.locator("[data-activity-item='nbook.settings']").click();
    await expect(settingsWindow(page)).toBeVisible();
    await page.locator("[data-settings-nav]").first().click();
    await expect(page.locator(`${PLUGINS_NAV}${NAV_CURRENT}`)).toHaveCount(0);

    await deliver(page, `nbook://install?source=${REPO}`);
    await expect(installDialog(page)).toBeVisible();
    await expect(page.locator(`${PLUGINS_NAV}${NAV_CURRENT}`)).toHaveCount(1);
    await expect(inputOf(page, "[data-plugin-path]")).toHaveValue(`github:${REPO}`);
    await page.locator("[data-plugin-install-close]").click();
    await expect(installDialog(page)).toHaveCount(0);

    // 取消之后窗口还在：再来一条地址写法的链接，框里换成新的规范写法。
    await deliver(page, `nbook://install?source=${encodeURIComponent(`https://github.com/${REPO}`)}`);
    await expect(installDialog(page)).toBeVisible();
    await expect(inputOf(page, "[data-plugin-path]")).toHaveValue(`github:${REPO}`);
});

// 超长的链接（超过 2048 个字符）到不了这里：壳不转交，桥的消息形状也把它丢掉，所以页面没有“太长”的通知；它的拒收在
// `src/web/host/desktop-links.test.ts`（收件箱不收）与 `plugin-link.test.ts`（解析给原因码）。
const SECRET = "secret-marker-7391";
const REJECTED: ReadonlyArray<readonly [name: string, link: string]> = [
    ["本地路径", `nbook://install?source=%2F${SECRET}%2Fplugin`],
    ["file: 地址", `nbook://install?source=file%3A%2F%2F%2F${SECRET}`],
    ["git+ssh:", `nbook://install?source=git%2Bssh%3A%2F%2Fgit%40example.com%2F${SECRET}.git`],
    ["git@host:p", `nbook://install?source=git%40example.com%3A${SECRET}.git`],
    ["git+http:", `nbook://install?source=git%2Bhttp%3A%2F%2Fexample.com%2F${SECRET}.git`],
    ["http 地址", `nbook://install?source=http%3A%2F%2Fexample.com%2F${SECRET}.git`],
    ["带 # 片段", `nbook://install?source=git%2Bhttps%3A%2F%2Fexample.com%2F${SECRET}.git#v1`],
    ["重复的 source", `nbook://install?source=${SECRET}/a&source=${SECRET}/b`],
    ["多出的参数", `nbook://install?source=${SECRET}/a&x=1`],
    ["解码后的换行", `nbook://install?source=${SECRET}%0Aa`],
    ["双向控制字符", `nbook://install?source=${SECRET}%E2%80%AEa`],
    ["添加市场：http 地址", `nbook://market/add?url=http%3A%2F%2Fexample.com%2F${SECRET}.json`],
    ["添加市场：回环地址", `nbook://market/add?url=https%3A%2F%2F127.0.0.1%2F${SECRET}.json`],
    ["添加市场：o/r", `nbook://market/add?url=${SECRET}%2Fr`],
    ["添加市场：重复的 url", `nbook://market/add?url=https://a.example/${SECRET}&url=https://b.example/x`],
];

test("拒收：不打开设置窗口，发一条“这个链接认不出”的通知，通知里没有链接原文，也不联网", async ({page}) => {
    await openDesktop(page);
    const before = githubCount();
    // 弹出的通知会自己收起、同时只显示几条：数通知中心里留下的条目，每条拒收多一条。
    await page.locator("[data-status-notifications]").click();
    const kept = page.locator("[data-notification-entry]").filter({hasText: "这个链接认不出"});
    let count = 0;
    for (const [name, link] of REJECTED) {
        await deliver(page, link);
        count += 1;
        await expect(kept, name).toHaveCount(count);
        await expect(settingsWindow(page), name).toHaveCount(0);
    }
    expect(await page.locator("[data-notification-entry]").allInnerTexts()).not.toContainEqual(expect.stringContaining(SECRET));
    expect(githubCount()).toBe(before);
});

test("添加市场链接（plugin-marketplace 场景 10）：插件分区的市场页打开，添加框预填地址、写明来自外部链接、焦点在“取消”；点“添加”之前不写市场源", async ({page}) => {
    await openDesktop(page);
    await deliver(page, "nbook://market/add?url=https%3A%2F%2Fexample.com%2Fshufang%2Findex.json");

    await expect(settingsWindow(page)).toBeVisible();
    await expect(marketDialog(page)).toBeVisible();
    await expect(page.locator("[data-plugins-market-entry]")).toHaveAttribute("aria-current", "true");
    await expect(inputOf(page, "[data-plugin-market-add-input]")).toHaveValue("https://example.com/shufang/index.json");
    await expect(page.locator("[data-plugin-market-add-link]")).toContainText("来自外部链接");
    await expect(page.locator("[data-plugin-market-warning]")).toBeVisible();
    await expect(page.locator("[data-plugin-market-add-cancel]")).toBeFocused();

    // 回车落在“取消”上：框关掉，不添加。
    await page.keyboard.press("Enter");
    await expect(marketDialog(page)).toHaveCount(0);
    const sources = await readFile(join(stateRoot, "plugin-sources", "markets.json"), "utf8").catch(() => "");
    expect(sources).not.toContain("example.com");
});

test("页面正忙时丢弃新链接并通知：安装框里已有输入，框里的字不变", async ({page}) => {
    await openDesktop(page);
    await deliver(page, `nbook://install?source=${REPO}`);
    await expect(installDialog(page)).toBeVisible();
    await inputOf(page, "[data-plugin-path]").fill("acme/mine");

    await deliver(page, "nbook://install?source=acme%2Fother");
    await expect(toasts(page).filter({hasText: "正在处理别的插件操作"})).toBeVisible();
    await expect(inputOf(page, "[data-plugin-path]")).toHaveValue("acme/mine");
});

/** 对话框外框与输入框的位置：来链接与改字都不能让它们动（nb-ui 规范 3.4，提示行在预留的位置里）。 */
async function layoutOf(page: Page, dialog: string, input: string): Promise<{dialog: DOMRect; input: DOMRect}> {
    return page.evaluate(([dialogSelector, inputSelector]) => {
        const rect = (selector: string): DOMRect => {
            const element = document.querySelector(selector);
            if (element === null) throw new Error(`没有 ${selector}`);
            return element.getBoundingClientRect();
        };
        return {dialog: rect(dialogSelector!), input: rect(inputSelector!)};
    }, [dialog, input]);
}

test("框已开着（空）时来安装链接：焦点移到“取消”；提示出现与用户改字都不推动对话框与输入框，提示一直留到框关闭，关闭后再打开是空框", async ({page}) => {
    await openDesktop(page);
    await deliver(page, `nbook://install?source=${REPO}`);
    await expect(installDialog(page)).toBeVisible();
    await page.locator("[data-plugin-install-close]").click();
    await expect(installDialog(page)).toHaveCount(0);

    // 手动打开空框，焦点在输入框；再来链接。
    await page.locator("[data-plugins-install-open]").click();
    await expect(installDialog(page)).toBeVisible();
    await expect(inputOf(page, "[data-plugin-path]")).toBeFocused();
    await expect(inputOf(page, "[data-plugin-path]")).toHaveValue("");
    await expect(page.locator("[data-plugin-install-link]")).toHaveCount(0);
    const empty = await layoutOf(page, "[data-plugin-install-dialog]", "[data-plugin-path]");

    await deliver(page, `nbook://install?source=${REPO}`);
    await expect(page.locator("[data-plugin-install-link]")).toBeVisible();
    await expect(page.locator("[data-plugin-install-close]")).toBeFocused();
    expect(await layoutOf(page, "[data-plugin-install-dialog]", "[data-plugin-path]")).toEqual(empty);

    // 用户在预填的来源上改字：提示还在，位置不动。
    await inputOf(page, "[data-plugin-path]").fill("acme/mine");
    await expect(page.locator("[data-plugin-install-link]")).toBeVisible();
    expect(await layoutOf(page, "[data-plugin-install-dialog]", "[data-plugin-path]")).toEqual(empty);

    // 关框之后再手动打开：空框、没有提示，焦点在输入框。
    await page.locator("[data-plugin-install-close]").click();
    await expect(installDialog(page)).toHaveCount(0);
    await page.locator("[data-plugins-install-open]").click();
    await expect(installDialog(page)).toBeVisible();
    await expect(inputOf(page, "[data-plugin-path]")).toHaveValue("");
    await expect(page.locator("[data-plugin-install-link]")).toHaveCount(0);
    await expect(inputOf(page, "[data-plugin-path]")).toBeFocused();
});

test("框已开着（空）时来添加市场链接：焦点移到“取消”；提示出现与改字都不推动对话框与输入框，关闭后再打开没有提示", async ({page}) => {
    await openDesktop(page);
    await deliver(page, "nbook://market/add?url=https%3A%2F%2Fexample.com%2Fshufang%2Findex.json");
    await expect(marketDialog(page)).toBeVisible();
    await page.locator("[data-plugin-market-add-cancel]").click();
    await expect(marketDialog(page)).toHaveCount(0);

    await openMarketSources(page);
    await page.locator("[data-plugin-market-add]").click();
    await expect(marketDialog(page)).toBeVisible();
    await expect(inputOf(page, "[data-plugin-market-add-input]")).toBeFocused();
    await expect(page.locator("[data-plugin-market-add-link]")).toHaveCount(0);
    const empty = await layoutOf(page, "[data-plugin-market-add-dialog]", "[data-plugin-market-add-input]");

    await deliver(page, "nbook://market/add?url=https%3A%2F%2Fexample.com%2Fshufang%2Findex.json");
    await expect(page.locator("[data-plugin-market-add-link]")).toBeVisible();
    await expect(page.locator("[data-plugin-market-add-cancel]")).toBeFocused();
    expect(await layoutOf(page, "[data-plugin-market-add-dialog]", "[data-plugin-market-add-input]")).toEqual(empty);

    await inputOf(page, "[data-plugin-market-add-input]").fill("https://mine.example.org/index.json");
    await expect(page.locator("[data-plugin-market-add-link]")).toBeVisible();
    expect(await layoutOf(page, "[data-plugin-market-add-dialog]", "[data-plugin-market-add-input]")).toEqual(empty);

    await page.locator("[data-plugin-market-add-cancel]").click();
    await expect(marketDialog(page)).toHaveCount(0);
    await openMarketSources(page);
    await page.locator("[data-plugin-market-add]").click();
    await expect(inputOf(page, "[data-plugin-market-add-input]")).toHaveValue("");
    await expect(page.locator("[data-plugin-market-add-link]")).toHaveCount(0);
});

test("浏览器里（没有壳）：页面上派发同名事件不打开设置窗口，也不发通知", async ({page}) => {
    await page.goto(new URL("/?project=book", server.url).href);
    await enterIdeMode(page);
    await expect(page.locator("[data-workbench-root]")).toHaveAttribute("data-rpc-state", "online");
    await deliver(page, `nbook://install?source=${REPO}`);
    await deliver(page, "nbook://install?source=%2Fetc");
    // 事件是同步派发的；等一个来回，看工作台仍处于原样。
    await expect(page.locator("[data-workbench-titlebar]")).toBeVisible();
    await expect(settingsWindow(page)).toHaveCount(0);
    await expect(toasts(page)).toHaveCount(0);
});
