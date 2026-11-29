/**
 * 遥测设置页“隐私”（docs/specs/telemetry/client.md 输出 5、13、15、16，验收 5；设置窗口见 docs/specs/settings/settings-window.md）：
 * 生产构建的后端与前端，本机 Chrome，浏览器形态。
 *
 * e2e 跑的是非发行构建：任何设置下都不发、不存待发的一份，所以“最近一次发送”与预览状态在这里只会是 `not-release`、`env-off`
 * 这些。日期、“还没有发送过”、有原文的预览与“预览和实际请求体逐字节相同”（验收 4）由集成测试对着测试写入口测，这里看不到。
 * 每个用例一个新的状态根（设置与告知记录跟着状态根），遥测不关（夹具缺省是 `off`，这里传空串盖掉）；环境变量关掉的那条例外。
 */

import {mkdir, rm} from "node:fs/promises";
import {join} from "node:path";

import {expect, test} from "@playwright/test";
import type {Page} from "@playwright/test";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {startProductServer} from "./fixtures";
import type {ProductServer} from "./fixtures";
import {
    TELEMETRY_ON,
    closeSettingsWindow,
    lastSent,
    openPrivacyPage,
    openWorkbench,
    previewBody,
    previewButton,
    previewNext,
    privacyPage,
    privacyRow,
    privacySwitch,
} from "./support/telemetry";

// 设置窗口默认 1280 宽时工作台落到窄版，1440 起版式稳定。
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
    tmp = await createTestTmpRoot("neuro-book-e2e", "telemetry-settings");
});

test.afterEach(async () => {
    if (server !== null) expect(await server.stop()).toBe(0);
    server = null;
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

/** 第二个窗口（同一个状态根）开在“隐私”页：既是“几个窗口同步”的另一端，也是别的窗口里写入已经落下的信号。 */
async function openSecondWindow(page: Page, url: string): Promise<Page> {
    const second = await page.context().newPage();
    await second.setViewportSize({width: 1440, height: 900});
    await openWorkbench(second, url);
    await openPrivacyPage(second);
    return second;
}

test("全新状态根：基础统计开、在线心跳开、使用统计关；改使用统计后刷新页面、重开设置窗口，值都保留", async ({page}) => {
    const {url} = await start(TELEMETRY_ON);
    await openWorkbench(page, url);
    await openPrivacyPage(page);

    await expect(privacySwitch(page, "basic")).toBeChecked();
    await expect(privacySwitch(page, "heartbeat")).toBeChecked();
    await expect(privacySwitch(page, "usage")).not.toBeChecked();

    const other = await openSecondWindow(page, url);
    try {
        await privacySwitch(page, "usage").click();
        await expect(privacySwitch(page, "usage")).toBeChecked();
        // 另一个窗口读到新值：写入已经落下，下面的刷新不会读到旧的。
        await expect(privacySwitch(other, "usage")).toBeChecked();

        await closeSettingsWindow(page);
        await openPrivacyPage(page);
        await expect(privacySwitch(page, "usage")).toBeChecked();

        await page.reload();
        await expect(page.locator("[data-workbench-root]")).toHaveAttribute("data-rpc-state", "online");
        await openPrivacyPage(page);
        await expect(privacySwitch(page, "usage")).toBeChecked();
        // 没动的两个仍是初值。
        await expect(privacySwitch(page, "basic")).toBeChecked();
        await expect(privacySwitch(page, "heartbeat")).toBeChecked();
    } finally {
        await other.close();
    }
});

test("关掉基础统计：另外两个开关不可点、值不被改写、行的位置不动；再打开基础统计，两个开关恢复可用且是关之前的值", async ({page}) => {
    const {url} = await start(TELEMETRY_ON);
    await openWorkbench(page, url);
    await openPrivacyPage(page);

    // 先把两个值调成彼此不同的（在线心跳关、使用统计开），恢复之后才看得出“是关之前的值”而不是缺省值。
    await privacySwitch(page, "heartbeat").click();
    await expect(privacySwitch(page, "heartbeat")).not.toBeChecked();
    await privacySwitch(page, "usage").click();
    await expect(privacySwitch(page, "usage")).toBeChecked();
    await expect(privacySwitch(page, "heartbeat")).toBeEnabled();
    await expect(privacySwitch(page, "usage")).toBeEnabled();

    const rowsBefore = {
        heartbeat: await privacyRow(page, "heartbeat").boundingBox(),
        usage: await privacyRow(page, "usage").boundingBox(),
    };
    const switchesBefore = {
        heartbeat: await privacySwitch(page, "heartbeat").boundingBox(),
        usage: await privacySwitch(page, "usage").boundingBox(),
    };
    expect(rowsBefore.heartbeat).not.toBeNull();
    expect(rowsBefore.usage).not.toBeNull();
    expect(switchesBefore.heartbeat).not.toBeNull();
    expect(switchesBefore.usage).not.toBeNull();

    await privacySwitch(page, "basic").click();
    await expect(privacySwitch(page, "basic")).not.toBeChecked();
    // 不可用：用户点不动。强制点击绕过 Playwright 的可点检查，浏览器不会把点击交给停用的开关。
    await expect(privacySwitch(page, "heartbeat")).toBeDisabled();
    await expect(privacySwitch(page, "usage")).toBeDisabled();
    const stored = {heartbeat: await privacySwitch(page, "heartbeat").isChecked(), usage: await privacySwitch(page, "usage").isChecked()};
    await privacySwitch(page, "heartbeat").click({force: true});
    await privacySwitch(page, "usage").click({force: true});
    expect(await privacySwitch(page, "heartbeat").isChecked()).toBe(stored.heartbeat);
    expect(await privacySwitch(page, "usage").isChecked()).toBe(stored.usage);

    // 位置不动：行说明换成原因，不加行、不挪行。
    for (const key of ["heartbeat", "usage"] as const) {
        const row = rowsBefore[key];
        const control = switchesBefore[key];
        await expect.poll(async () => (await privacyRow(page, key).boundingBox())?.y).toBe(row?.y);
        await expect.poll(async () => (await privacySwitch(page, key).boundingBox())?.y).toBe(control?.y);
    }

    await privacySwitch(page, "basic").click();
    await expect(privacySwitch(page, "basic")).toBeChecked();
    await expect(privacySwitch(page, "heartbeat")).toBeEnabled();
    await expect(privacySwitch(page, "usage")).toBeEnabled();
    await expect(privacySwitch(page, "heartbeat")).not.toBeChecked();
    await expect(privacySwitch(page, "usage")).toBeChecked();
    for (const key of ["heartbeat", "usage"] as const) {
        await expect.poll(async () => (await privacyRow(page, key).boundingBox())?.y).toBe(rowsBefore[key]?.y);
    }
});

test("非发行构建：“最近一次发送”写“此构建不上报”；展开预览没有原文，状态是 not-release", async ({page}) => {
    const {url} = await start(TELEMETRY_ON);
    await openWorkbench(page, url);
    await openPrivacyPage(page);

    await expect(lastSent(page)).toHaveAttribute("data-telemetry-last-sent", "not-release");
    await expect(privacyPage(page)).toContainText("此构建不上报");

    await expect(previewButton(page)).toBeVisible();
    await previewButton(page).click();
    await expect(previewNext(page)).toHaveAttribute("data-telemetry-next", "not-release");
    // 状态已经显示出来了，原文仍然不在：不是还没来得及出现。
    await expect(previewBody(page)).toHaveCount(0);
});

test("基础统计关着：非发行构建仍写“此构建不上报”，状态不变（重新读取之后也是）", async ({page}) => {
    // Spec 输出 13 把“已关闭，不会发送”（基础统计关着）与“此构建不上报”（非发行构建或环境变量关掉）并列、没写先后；
    // 输出 15 对非发行构建无条件写“设置页写明此构建不上报”，验收 6 又说非发行构建“在任何设置下”都不发。按后两处，
    // 非发行构建里基础统计关着也是 not-release，`off` 在 e2e 里看不到（见交付报告里的歧义说明）。
    const {url} = await start(TELEMETRY_ON);
    await openWorkbench(page, url);
    await openPrivacyPage(page);
    const other = await openSecondWindow(page, url);
    try {
        await privacySwitch(page, "basic").click();
        await expect(privacySwitch(page, "basic")).not.toBeChecked();
        await expect(privacySwitch(other, "basic")).not.toBeChecked();

        // 刷新后重新读一遍：基础统计已关，状态是什么由页面现读，不是刷新前的旧值。
        await page.reload();
        await expect(page.locator("[data-workbench-root]")).toHaveAttribute("data-rpc-state", "online");
        await openPrivacyPage(page);
        await expect(privacySwitch(page, "basic")).not.toBeChecked();
        await expect(lastSent(page)).toHaveAttribute("data-telemetry-last-sent", "not-release");

        await expect(previewButton(page)).toBeVisible();
        await previewButton(page).click();
        await expect(previewNext(page)).toHaveAttribute("data-telemetry-next", "not-release");
        await expect(previewBody(page)).toHaveCount(0);
    } finally {
        await other.close();
    }
});

test("环境变量 NBOOK_TELEMETRY=off（夹具缺省）：“最近一次发送”与预览状态都是 env-off，没有原文", async ({page}) => {
    const {url} = await start({});
    await openWorkbench(page, url);
    await openPrivacyPage(page);

    await expect(lastSent(page)).toHaveAttribute("data-telemetry-last-sent", "env-off");
    await expect(previewButton(page)).toBeVisible();
    await previewButton(page).click();
    await expect(previewNext(page)).toHaveAttribute("data-telemetry-next", "env-off");
    await expect(previewBody(page)).toHaveCount(0);
});

test("两个窗口都开着“隐私”页：一个里改使用统计，另一个里不刷新就随之变", async ({page}) => {
    const {url} = await start(TELEMETRY_ON);
    await openWorkbench(page, url);
    await openPrivacyPage(page);
    const other = await openSecondWindow(page, url);
    try {
        await expect(privacySwitch(other, "usage")).not.toBeChecked();

        await privacySwitch(page, "usage").click();
        await expect(privacySwitch(other, "usage")).toBeChecked();

        // 反过来也一样。
        await privacySwitch(other, "usage").click();
        await expect(privacySwitch(page, "usage")).not.toBeChecked();
    } finally {
        await other.close();
    }
});

test("页底有“查看完整说明”的入口，可聚焦", async ({page}) => {
    const {url} = await start(TELEMETRY_ON);
    await openWorkbench(page, url);
    await openPrivacyPage(page);

    const entry = privacyPage(page).getByRole("link", {name: "查看完整说明"}).or(privacyPage(page).getByRole("button", {name: "查看完整说明"}));
    await expect(entry).toBeVisible();
    await entry.focus();
    await expect(entry).toBeFocused();
});

test("窄屏 390 宽：“隐私”页没有水平溢出", async ({page}) => {
    const {url} = await start(TELEMETRY_ON);
    await openWorkbench(page, url);
    await openPrivacyPage(page);
    await page.setViewportSize({width: 390, height: 800});
    await expect(privacyPage(page)).toBeVisible();
    await expect(privacySwitch(page, "usage")).toBeVisible();

    const overflow = await page.evaluate(() => ({page: document.documentElement.scrollWidth, viewport: window.innerWidth}));
    expect(overflow.page).toBeLessThanOrEqual(overflow.viewport);
    // 页根自己不被撑出视口，也没有内容被它裁掉（根的内容宽不超过它的可视宽）。
    const root = await privacyPage(page).evaluate((element) => ({scroll: element.scrollWidth, client: element.clientWidth, right: element.getBoundingClientRect().right, viewport: window.innerWidth}));
    expect(root.scroll).toBeLessThanOrEqual(root.client);
    expect(root.right).toBeLessThanOrEqual(root.viewport);
});
