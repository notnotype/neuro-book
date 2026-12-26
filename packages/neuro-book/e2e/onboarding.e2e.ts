/**
 * 首次引导（docs/specs/onboarding/first-run.md）：生产构建的后端与前端，本机 Chrome，浏览器里（没有桌面壳）走五步。
 * 每个用例一个新的状态根，书架上放一部作品：像升级前已在用的用户，“看过引导”的记录照样没有。
 * 夹具缺省关掉自动弹出（`NBOOK_ONBOARDING=off`），这里传空串打开。外框尺寸零变化是核心验收：每步、每个子状态都量宽高。
 * 桌面壳里的几行（快捷方式、终端、托盘）在 `onboarding-desktop.e2e.ts`。
 */

import {randomUUID} from "node:crypto";
import {mkdir, readFile, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {expect, test} from "@playwright/test";
import type {Page} from "@playwright/test";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {startProductServer} from "./fixtures";
import type {ProductServer} from "./fixtures";
import {startAccountSite, writeIssuerSettings} from "./support/account-site";
import type {AccountSite} from "./support/account-site";
import {startFakeOpenAi} from "./support/fake-openai";
import type {FakeOpenAi} from "./support/fake-openai";
import {openPrivacyPage, privacySwitch, TELEMETRY_ON, telemetryNotice} from "./support/telemetry";

let tmp = "";
let stateRoot = "";
let server: ProductServer | null = null;
let site: AccountSite | null = null;
let openai: FakeOpenAi | null = null;

// 完成页按浏览器的语言偏好出中文或英文：这里按中文断言。
test.use({viewport: {width: 1440, height: 900}, locale: "zh-CN"});

test.beforeEach(async () => {
    tmp = await createTestTmpRoot("neuro-book-e2e", "onboarding");
    stateRoot = join(tmp, "state");
    const projectDir = join(tmp, "Book");
    const id = randomUUID();
    await mkdir(join(projectDir, ".nbook"), {recursive: true});
    await writeFile(join(projectDir, ".nbook/project.json"), JSON.stringify({schema: 1, id}));
    await mkdir(join(stateRoot, "user"), {recursive: true});
    await writeFile(join(stateRoot, "projects.json"), JSON.stringify({schema: 1, projects: [{id, name: "长夜行", path: projectDir}]}));
});

test.afterEach(async () => {
    if (server !== null) expect(await server.stop()).toBe(0);
    server = null;
    await site?.stop();
    site = null;
    await openai?.stop();
    openai = null;
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

const start = async (env: Record<string, string> = {}): Promise<ProductServer> => {
    server = await startProductServer(stateRoot, {env: {HOME: tmp, NBOOK_ONBOARDING: "", ...env}});
    return server;
};
const wizard = (page: Page) => page.locator("[data-first-run-wizard]");
const primary = (page: Page) => page.locator("[data-first-run-primary]");
const readSettings = async (): Promise<Record<string, unknown>> => JSON.parse(await readFile(join(stateRoot, "settings.json"), "utf8").catch(() => "{}")) as Record<string, unknown>;
const recorded = async (): Promise<boolean> => {
    for (const file of ["user.sqlite", "user.sqlite-wal"]) {
        const bytes = await readFile(join(stateRoot, "storage", file)).catch(() => null);
        if (bytes !== null && bytes.includes("onboarding")) return true;
    }
    return false;
};

/** 引导外框此刻的宽高；子状态切换后各量一次，与第一次比，差必须是 0。 */
async function frameOf(page: Page): Promise<{width: number; height: number}> {
    const box = await wizard(page).boundingBox();
    if (box === null) throw new Error("引导没有画出");
    return {width: box.width, height: box.height};
}

async function nextStep(page: Page, step: number): Promise<void> {
    await primary(page).click();
    await expect(wizard(page)).toHaveAttribute("data-step", String(step));
}

test("五步走完：外观与偏好写进配置，外框宽高每步每个子状态都零变化，结束后记录写好、再开不出现、帮助菜单的命令能重开，选的偏好是新作品的缺省", async ({page}) => {
    const url = (await start()).url;
    await page.goto(url);
    await expect(wizard(page)).toBeVisible();
    await expect(wizard(page)).toHaveAttribute("data-step", "1");
    await expect(primary(page)).toBeFocused();
    const first = await frameOf(page);
    // 这个视口（1440×900）放得下上限：860×616（输出 2）。
    expect(first).toEqual({width: 860, height: 616});
    const sizes: Array<[string, {width: number; height: number}]> = [["第 1 步", first]];
    const measure = async (name: string): Promise<void> => void sizes.push([name, await frameOf(page)]);

    // 第 1 步：主题与明暗经切换命令写，界面当场换；预览图亮、暗两张都载得出。
    await page.locator("[data-theme-card='macos']").click();
    await page.locator("[data-first-run-scheme] [data-value='dark']").click();
    await expect.poll(readSettings).toMatchObject({"nbook.workbench/theme": "macos", "nbook.workbench/appearance": "dark"});
    await expect(page.locator("html")).toHaveAttribute("data-nb-appearance", "dark");
    const loaded = await page.locator("[data-theme-card] img").evaluateAll((images) => images.map((image) => (image as HTMLImageElement).naturalWidth > 0));
    expect(loaded.length).toBe(8);
    expect(loaded.every(Boolean)).toBe(true);
    await expect(page.locator("[data-theme-card='macos'] [data-theme-preview='dark']")).toHaveCSS("opacity", "1");
    // 首屏四张大卡排成一行，内容不用滚就看得全。
    const boxes = () => page.locator("[data-theme-card]").evaluateAll((cards) => cards.map((card) => card.getBoundingClientRect()).map(({top, width}) => ({top: Math.round(top), width: Math.round(width)})));
    const featured = await boxes();
    expect(featured).toHaveLength(4);
    expect(new Set(featured.map((card) => card.top)).size).toBe(1);
    expect(Math.min(...featured.map((card) => card.width))).toBeGreaterThan(170);
    expect(await page.locator("[data-onboarding-main]").evaluate((main) => main.scrollHeight - main.clientHeight)).toBe(0);
    await measure("第 1 步（暗色）");
    // 展开“更多主题”：七个内置主题都在，外框不变。
    await page.locator("[data-more-themes]").click();
    await expect(page.locator("[data-theme-card]")).toHaveCount(7);
    await measure("第 1 步（更多主题）");

    // 第 2 步：登录。没登录时前进按钮是“跳过此步”：不登录也能往下走。
    await nextStep(page, 2);
    await expect(page.locator("[data-onboarding-account] [data-account-phase='signed-out']")).toBeVisible();
    await expect(primary(page)).toContainText("跳过此步");
    await measure("第 2 步");

    // 第 3 步：偏好；选了 IDE 模式与纯手搓，写进用户层。
    await nextStep(page, 3);
    await page.locator("[data-default-mode='ide']").click();
    await page.locator("[data-ai-assist='manual']").click();
    await expect.poll(readSettings).toMatchObject({"nbook.onboarding/defaultMode": "ide", "nbook.onboarding/aiAssist": "manual"});
    await expect(page.locator("[data-ai-assist-note]")).toContainText("纯手搓");
    await measure("第 3 步");

    // 第 4 步：纯手搓时先收起；展开后是三张卡片；进填写区、切六家服务商、测试没有密钥的失败，每个子状态外框都不变。
    await nextStep(page, 4);
    await expect(page.locator("[data-ai-manual]")).toBeVisible();
    await expect(page.locator("[data-ai-card]")).toHaveCount(0);
    await measure("第 4 步（纯手搓收起）");
    await page.locator("[data-ai-reveal]").click();
    await expect(page.locator("[data-ai-card]")).toHaveCount(3);
    await measure("第 4 步（三张卡片）");
    await page.locator("[data-ai-card='key']").click();
    await expect(page.locator("[data-ai-provider]")).toHaveCount(6);
    for (const provider of ["deepseek", "openai", "anthropic", "google", "ollama", "custom"]) {
        await page.locator(`[data-ai-provider='${provider}']`).click();
        await expect(page.locator(`[data-ai-provider='${provider}']`)).toHaveAttribute("aria-checked", "true");
        await measure(`第 4 步（${provider}）`);
    }
    // 本机 Ollama 不要密钥；商家服务商没有密钥就测试：不发请求，状态行说先粘贴密钥，外框仍不变。
    await page.locator("[data-ai-provider='ollama']").click();
    await expect(page.locator("[data-ai-secret]")).toHaveCount(0);
    await page.locator("[data-ai-provider='openai']").click();
    await page.locator("[data-ai-test]").click();
    await expect(page.locator("[data-onboarding-status]")).toContainText("先粘贴密钥");
    await measure("第 4 步（失败）");
    await page.locator("[data-ai-leave]").click();
    await expect(page.locator("[data-ai-card]")).toHaveCount(3);

    // 先跳过：到最后一步；浏览器里只有概况，没有桌面几行。
    await expect(primary(page)).toContainText("先跳过，以后在设置里配");
    await nextStep(page, 5);
    await expect(page.locator("[data-finish-summary]")).toContainText("IDE 模式");
    await expect(page.locator("[data-desktop-option]")).toHaveCount(0);
    await measure("第 5 步");

    // 零变化：每一次量到的宽高与第一次的差都是 0。
    for (const [name, size] of sizes) expect({name, ...size}, name).toEqual({name, width: first.width, height: first.height});

    await primary(page).click();
    await expect(wizard(page)).toHaveCount(0);
    await expect(page.locator("[data-bookshelf-page]")).toBeVisible();
    await expect.poll(recorded).toBe(true);

    // 再开一页不出现；命令面板里的“打开新手引导”能重开，Esc 关掉。
    await page.reload();
    await expect(page.locator("[data-bookshelf-page]")).toBeVisible();
    await expect.poll(async () => (await readSettings())["nbook.onboarding/aiAssist"]).toBe("manual");
    // test-lint-allow fixed-wait: 断言“没有再出现”，没有可等的信号；先等到出现条件之一（用户层可用）成立，再给记录的订阅留出时间。去掉对记录的判断时这条会红（变异核对过）
    await page.waitForTimeout(1_500);
    await expect(wizard(page)).toHaveCount(0);
    await page.keyboard.press("Control+Shift+P");
    const palette = page.getByRole("combobox", {name: "输入命令，或输入 : 跳到某一行"});
    await expect(palette).toBeVisible();
    await palette.fill("打开新手引导");
    await expect(page.locator("[role=option]").filter({hasText: "打开新手引导"})).toHaveCount(1);
    await page.keyboard.press("Enter");
    await expect(wizard(page)).toBeVisible();
    await expect(wizard(page)).toHaveAttribute("data-step", "1");
    await page.keyboard.press("Escape");
    await expect(wizard(page)).toHaveCount(0);

    // 选的偏好是新作品的缺省（输出 6）：没打开过的作品以 IDE 模式开始，纯手搓时没有写作助手。
    const shell = page.locator("[data-workbench-shell]");
    const companionWindow = page.locator("[data-writing-companion]");
    await page.goto(new URL(`/?project=${encodeURIComponent("长夜行")}`, url).href);
    await expect(shell).toHaveAttribute("data-workbench-mode-ready", "true");
    await expect(shell).toHaveAttribute("data-workbench-mode", "ide");
    await expect(companionWindow).toHaveCount(0);
    await expect(page.locator("[data-companion-capsule]")).toHaveCount(0);
    // 作品还没有自己的记录：改设置当场跟随。换成场景模式与深度共创，写作助手的浮窗展开；换成轻量协作，收成胶囊。
    const writePreferences = async (defaultMode: string, aiAssist: string): Promise<void> =>
        writeFile(join(stateRoot, "settings.json"), JSON.stringify({...await readSettings(), "nbook.onboarding/defaultMode": defaultMode, "nbook.onboarding/aiAssist": aiAssist}));
    await writePreferences("scene", "deep");
    await expect(shell).toHaveAttribute("data-workbench-mode", "scene");
    await expect(companionWindow).toHaveAttribute("data-mode", "float");
    await writePreferences("scene", "light");
    await expect(page.locator("[data-companion-capsule]")).toBeVisible();
    await expect(companionWindow).toHaveAttribute("data-mode", "collapsed");
});

test("填写自己的密钥：真的建服务商、设密钥、向本机端点发一次请求测连通，连通后设为默认写作帮手；重测不重复建", async ({page}) => {
    openai = await startFakeOpenAi();
    await page.goto((await start()).url);
    await expect(wizard(page)).toBeVisible();
    for (let step = 2; step <= 4; step += 1) await nextStep(page, step);
    await page.locator("[data-ai-card='key']").click();
    await page.locator("[data-ai-provider='custom']").click();
    await page.locator("[data-ai-name] input, input[data-ai-name]").fill("我的端点");
    await page.locator("[data-ai-address] input, input[data-ai-address]").fill(openai.baseUrl);
    await page.locator("[data-ai-secret] input, input[data-ai-secret]").fill("sk-e2e-not-real-0001");
    await page.locator("[data-ai-test]").click();
    await expect(page.locator("[data-ai-result]")).toContainText("已连通");
    await expect(page.locator("[data-ai-result]")).toContainText(/我的端点\s*已设为默认写作帮手/u);
    expect(openai.seen.some((entry) => entry.path.endsWith("/chat/completions") && entry.authorization === "Bearer sk-e2e-not-real-0001")).toBe(true);
    // 连好了：前进按钮换成“已连好，继续”；最后一步的概况也说已设好。
    await expect(primary(page)).toContainText("已连好，继续");
    await nextStep(page, 5);
    await expect(page.locator("[data-summary='ai']")).toContainText("已设好默认写作帮手");
    // 回到第四步重测：同一家，请求里仍是那把密钥（不必再贴一遍）。
    await page.locator("[data-first-run-secondary]").click();
    await expect(wizard(page)).toHaveAttribute("data-step", "4");
    await page.locator("[data-ai-test]").click();
    await expect(page.locator("[data-ai-result]")).toContainText("已连通");
    // 状态根里服务商只有一家叫“我的端点”的。
    const providers = await readFile(join(stateRoot, "settings.json"), "utf8").catch(() => "");
    expect((providers.match(/我的端点/gu) ?? []).length).toBeLessThanOrEqual(1);
});

test("登录一步：真实浏览器走完 OIDC，授权页被带回的是轻量完成页而不是应用；回到引导显示已登录，概况里也是", async ({page}) => {
    site = await startAccountSite();
    await writeIssuerSettings(stateRoot, site.origin);
    // 完成页平时会自己关掉（`window.close()`，由页面脚本打开的标签页关得掉）；这里关掉这一步，才看得到页面内容。
    await page.context().addInitScript(() => {
        window.close = () => undefined;
    });
    await page.goto((await start()).url);
    await expect(wizard(page)).toBeVisible();
    await nextStep(page, 2);
    await expect(primary(page)).toContainText("跳过此步");
    const popup = page.context().waitForEvent("page");
    await page.locator("[data-account-login]").click();
    const callback = await popup;
    await callback.waitForLoadState("domcontentloaded");
    await expect(callback.locator("[data-callback-outcome='completed']")).toBeVisible();
    await expect(callback.locator("body")).toContainText(/登录已完成\s*可关闭此页面返回 NeuroBook/u);
    expect(callback.url()).toContain("/api/nbook.account/callback");
    await callback.close();
    // 引导页自己的状态轮询发现登录完成；前进按钮换成“下一步”。
    await expect(page.locator("[data-account-phase='signed-in']")).toBeVisible();
    await expect(page.locator("[data-account-name]")).toContainText("小夏");
    await expect(primary(page)).toContainText("下一步");
    for (let step = 3; step <= 5; step += 1) await nextStep(page, step);
    await expect(page.locator("[data-summary='account']")).toContainText(/已登录\s*小夏/u);
});

test("浏览器里最后一步同样有“发送哪些数据”、没有“桌面”块；按“开始写作”才写下，之后不再出告知的通知", async ({page}) => {
    await page.goto((await start(TELEMETRY_ON)).url);
    await expect(wizard(page)).toBeVisible();
    for (let step = 2; step <= 5; step += 1) await nextStep(page, step);
    await expect(wizard(page).locator("[data-finish-telemetry]")).toBeVisible();
    await expect(page.locator("[data-desktop-option]")).toHaveCount(0);
    await expect(page.locator("[data-place]")).toHaveCount(0);
    const usage = wizard(page).locator("[data-telemetry-option='usage'] [role='switch']");
    await usage.click();
    await expect(usage).toHaveAttribute("aria-checked", "true");
    expect(await readSettings()).not.toHaveProperty(["nbook.telemetry/usage"]);

    await primary(page).click();
    await expect(wizard(page)).toHaveCount(0);
    await expect.poll(readSettings).toMatchObject({"nbook.telemetry/usage": true});
    await page.reload();
    await openPrivacyPage(page);
    await expect(privacySwitch(page, "usage")).toHaveAttribute("aria-checked", "true");
    await expect(telemetryNotice(page)).toHaveCount(0);
});

test("窄屏（390 宽）：外框不超出视口，页面不横向溢出，每一步的按钮都点得到", async ({page}) => {
    await page.setViewportSize({width: 390, height: 844});
    // 选中的主题在“更多主题”的最后一张：窄屏上要滚才到，打开时已经在可见区里。
    await writeFile(join(stateRoot, "settings.json"), JSON.stringify({"nbook.workbench/theme": "moon-gray"}));
    await page.goto((await start()).url);
    await expect(wizard(page)).toBeVisible();
    await expect(page.locator("[data-theme-card='moon-gray']")).toHaveAttribute("aria-checked", "true");
    await expect(page.locator("[data-theme-card='moon-gray']")).toBeInViewport({ratio: 0.99});
    for (let step = 1; step <= 5; step += 1) {
        if (step > 1) await nextStep(page, step);
        const box = await wizard(page).boundingBox();
        expect(box!.x).toBeGreaterThanOrEqual(0);
        expect(box!.x + box!.width).toBeLessThanOrEqual(390);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
        expect(await page.locator("[data-onboarding-main]").evaluate((main) => main.scrollWidth - main.clientWidth)).toBe(0);
        await expect(primary(page)).toBeInViewport();
    }
});
