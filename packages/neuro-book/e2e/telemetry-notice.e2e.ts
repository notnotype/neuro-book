/**
 * 遥测告知的工作台通知（docs/specs/telemetry/client.md 输出 2、15，验收 2 的浏览器一侧；通知的显示与关闭见
 * docs/specs/workbench/notifications.md）：生产构建的后端与前端，本机 Chrome，浏览器形态（没有桌面壳）。
 * 非发行构建照常显示告知（输出 15），所以这里不需要发行构建。
 *
 * 告知“记下了”只能从刷新后不再出现看出来，而刷新要等记录写完才不会读到旧状态：用例开着第二个窗口，
 * 它的通知被撤掉（服务端推 `changed`）就是记录已经写下的信号。
 * 每个用例一个新的状态根（告知记录跟着状态根），遥测不关（夹具缺省是 `off`，这里传空串盖掉）。
 *
 * 再次告知（输出 14）：产品里的清单只有第 1 版，告知记录落后于它造不出来，再次告知的显示由服务端与窗口的用例覆盖
 * （plugins/telemetry/notice.test.ts）。这里能造出的是“记录比这份构建认识的新”（装回了旧版本）：照发、不再次告知、记录不往下改。
 * 用例先照常告知一次，停掉服务端后在状态根的用户层库里把记录的使用档版本改成 2，再起服务端。
 */

import {mkdir, rm} from "node:fs/promises";
import {join} from "node:path";
import {DatabaseSync} from "node:sqlite";

import {LATEST_ANONYMOUS_MANIFEST, LATEST_USAGE_MANIFEST} from "@notnotype/nb-site-telemetry-contract";
import {expect, test} from "@playwright/test";
import type {Browser, Page} from "@playwright/test";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {startProductServer} from "./fixtures";
import type {ProductServer} from "./fixtures";
import {TELEMETRY_ON, openPrivacyPage, openWorkbench, privacyPage, telemetryNotice, telemetryRenotice} from "./support/telemetry";

// 设置窗口与通知栈同屏：窗口默认 1280 宽时工作台落到窄版，1440 起版式稳定。
test.use({viewport: {width: 1440, height: 900}});

let tmp = "";
let server: ProductServer | null = null;

async function start(env: Readonly<Record<string, string>>): Promise<ProductServer> {
    const stateRoot = join(tmp, "state");
    await mkdir(join(stateRoot, "user"), {recursive: true});
    server = await startProductServer(stateRoot, {env: {HOME: tmp, ...env}});
    return server;
}

test.beforeEach(async () => {
    tmp = await createTestTmpRoot("neuro-book-e2e", "telemetry-notice");
});

test.afterEach(async () => {
    if (server !== null) expect(await server.stop()).toBe(0);
    server = null;
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

/** 开第二个窗口（同一个状态根）：它的通知消失说明告知记录已经写下并推给了所有窗口。 */
async function openWatcher(browser: Browser, url: string): Promise<Page> {
    const watcher = await browser.newPage({viewport: {width: 1440, height: 900}, reducedMotion: "reduce"});
    await openWorkbench(watcher, url);
    await expect(telemetryNotice(watcher)).toBeVisible();
    return watcher;
}

test("全新状态根第一次打开工作台：出现不自动消失的告知通知，说明不带标识，动作是“打开设置”", async ({page}) => {
    const {url} = await start(TELEMETRY_ON);
    // 装假时钟（时间照常流动），之后一次快进越过 info 通知的限时（3.2 秒）：常驻的通知不会被它带走。
    await page.clock.install();
    await openWorkbench(page, url);

    const notice = telemetryNotice(page);
    await expect(notice).toBeVisible();
    await expect(notice).toContainText("标识");
    await expect(notice.getByRole("button", {name: "打开设置"})).toBeVisible();
    await expect(notice.getByRole("button", {name: "关闭"})).toBeVisible();

    await page.clock.fastForward(30_000);
    await expect(notice).toBeVisible();
});

for (const viewport of [{width: 1440, height: 900}, {width: 390, height: 844}]) {
    test(`告知通知给后来打开的窗口让位：书架上的“新建作品”“一起开书”与设置都压在它上面，关掉后它还在（${String(viewport.width)} 宽）`, async ({page}) => {
        await page.setViewportSize(viewport);
        const {url} = await start(TELEMETRY_ON);
        await page.goto(new URL("/", url).href);
        await expect(telemetryNotice(page)).toBeVisible();
        /** 通知占着的那块里，最上面画的是不是它。 */
        const noticeOnTop = (): Promise<boolean> => telemetryNotice(page).evaluate((element) => {
            const rect = element.getBoundingClientRect();
            const points = [[rect.left + 24, rect.top + 12], [rect.right - 60, rect.top + rect.height / 2], [rect.left + 24, rect.bottom - 8]] as const;
            return points.some(([x, y]) => element.contains(document.elementFromPoint(x, y)));
        });
        await expect.poll(noticeOnTop).toBe(true);

        await page.getByRole("button", {name: "新建作品", exact: true}).first().click();
        const next = page.getByRole("dialog").getByRole("button", {name: "下一步"});
        await expect(next).toBeVisible();
        // `trial` 只查能不能点到：被通知盖住时等到超时失败。
        await next.click({trial: true});
        await page.keyboard.press("Escape");
        await expect(next).toHaveCount(0);

        await page.getByRole("button", {name: "一起开书"}).click();
        await expect(page.locator("[data-book-opening]")).toBeVisible();
        await expect.poll(noticeOnTop).toBe(false);
        await page.locator("[data-opening-back]").click();
        await expect(page.locator("[data-book-opening]")).toHaveCount(0);

        await expect(telemetryNotice(page)).toBeVisible();
        await expect.poll(noticeOnTop).toBe(true);
    });
}

test("点“打开设置”：设置窗口打开并到“统计与隐私”页；告知记下了，刷新后不再出现", async ({page, browser}) => {
    const {url} = await start(TELEMETRY_ON);
    await openWorkbench(page, url);
    const watcher = await openWatcher(browser, url);
    try {
        await telemetryNotice(page).getByRole("button", {name: "打开设置"}).click();
        await expect(privacyPage(page)).toBeVisible();
        await expect(telemetryNotice(page)).toHaveCount(0);
        // 另一个窗口的通知随之撤掉：记录已写下。
        await expect(telemetryNotice(watcher)).toHaveCount(0);

        await page.reload();
        await expect(page.locator("[data-workbench-root]")).toHaveAttribute("data-rpc-state", "online");
        // 先在遥测自己的服务上走一个来回（打开“隐私”页读发送状态），再断言没有通知，不在页面还没来得及发通知时空过。
        await openPrivacyPage(page);
        await expect(telemetryNotice(page)).toHaveCount(0);
    } finally {
        await watcher.close();
    }
});

test("不点、直接刷新：用户没有确认就不算告知过，通知照样出现", async ({page}) => {
    const {url} = await start(TELEMETRY_ON);
    await openWorkbench(page, url);
    await expect(telemetryNotice(page)).toBeVisible();

    await page.reload();
    await expect(page.locator("[data-workbench-root]")).toHaveAttribute("data-rpc-state", "online");
    await expect(telemetryNotice(page)).toBeVisible();
});

test("关掉通知也算告知过：刷新后不再出现", async ({page, browser}) => {
    const {url} = await start(TELEMETRY_ON);
    await openWorkbench(page, url);
    const watcher = await openWatcher(browser, url);
    try {
        await telemetryNotice(page).getByRole("button", {name: "关闭"}).click();
        await expect(telemetryNotice(page)).toHaveCount(0);
        await expect(telemetryNotice(watcher)).toHaveCount(0);

        await page.reload();
        await expect(page.locator("[data-workbench-root]")).toHaveAttribute("data-rpc-state", "online");
        await openPrivacyPage(page);
        await expect(telemetryNotice(page)).toHaveCount(0);
    } finally {
        await watcher.close();
    }
});

test("两个窗口都出了通知：在一个里关掉，另一个里的随之撤掉", async ({page, browser}) => {
    const {url} = await start(TELEMETRY_ON);
    await openWorkbench(page, url);
    await expect(telemetryNotice(page)).toBeVisible();
    const other = await openWatcher(browser, url);
    try {
        await telemetryNotice(other).getByRole("button", {name: "关闭"}).click();
        await expect(telemetryNotice(other)).toHaveCount(0);
        await expect(telemetryNotice(page)).toHaveCount(0);
    } finally {
        await other.close();
    }
});

test("NBOOK_TELEMETRY=off（夹具缺省）：不出现告知通知", async ({page}) => {
    const {url} = await start({});
    await openWorkbench(page, url);
    // 页面就绪的证据：遥测的设置页读到了发送状态，写明是环境变量关掉的（输出 13、15）；这一步与告知走同一个服务。
    await openPrivacyPage(page);
    await expect(privacyPage(page).locator("[data-telemetry-last-sent='env-off']")).toBeVisible();
    await expect(telemetryNotice(page)).toHaveCount(0);
});

/** 状态根里告知记录的清单版本（服务端停着时读）。 */
function readNoticeManifests(): unknown {
    const db = new DatabaseSync(join(tmp, "state", "storage", "user.sqlite"));
    try {
        const row = db.prepare("SELECT value FROM records WHERE owner = 'nbook.telemetry' AND key = 'telemetry.notice'").get() as {value: string} | undefined;
        if (row === undefined) throw new Error("the telemetry notice record is missing");
        return (JSON.parse(row.value) as {manifests: unknown}).manifests;
    } finally {
        db.close();
    }
}

/** 把状态根里告知记录的清单版本改掉（服务端停着时）：模拟这份记录是更新的版本写下的。 */
function rewriteNoticeManifests(manifests: {readonly anonymous: number; readonly usage: number}): void {
    const db = new DatabaseSync(join(tmp, "state", "storage", "user.sqlite"));
    try {
        const row = db.prepare("SELECT value FROM records WHERE owner = 'nbook.telemetry' AND key = 'telemetry.notice'").get() as {value: string} | undefined;
        if (row === undefined) throw new Error("the telemetry notice record is missing");
        const value = JSON.parse(row.value) as {manifests: unknown};
        db.prepare("UPDATE records SET value = ?1 WHERE owner = 'nbook.telemetry' AND key = 'telemetry.notice'").run(JSON.stringify({...value, manifests}));
    } finally {
        db.close();
    }
}

test("告知记录比这份构建的清单新（装回了旧版本）：不再次告知，记录的版本原样留着", async ({page, browser}) => {
    const first = await start(TELEMETRY_ON);
    await openWorkbench(page, first.url);
    const watcher = await openWatcher(browser, first.url);
    try {
        await telemetryNotice(page).getByRole("button", {name: "关闭"}).click();
        await expect(telemetryNotice(watcher)).toHaveCount(0);
    } finally {
        await watcher.close();
    }
    expect(await first.stop()).toBe(0);
    server = null;
    // 记录里的版本要比这份构建的最新版本大；清单升版时写死的数会变成“比构建旧”，触发“发送的内容有变化”通知。
    const newer = {anonymous: LATEST_ANONYMOUS_MANIFEST.version + 1, usage: LATEST_USAGE_MANIFEST.version + 1};
    rewriteNoticeManifests(newer);

    const second = await start(TELEMETRY_ON);
    await openWorkbench(page, second.url);
    // 页面就绪的证据：遥测的设置页读到了发送状态（与告知走同一个服务）；之后没有任何告知通知才不是空过。
    await openPrivacyPage(page);
    await expect(privacyPage(page).locator("[data-telemetry-last-sent]")).toBeVisible();
    await expect(telemetryRenotice(page)).toHaveCount(0);
    await expect(telemetryNotice(page)).toHaveCount(0);
    expect(await second.stop()).toBe(0);
    server = null;
    expect(readNoticeManifests()).toEqual(newer);
});
