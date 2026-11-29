/**
 * 统计视图在真实 Chrome 里的验收（docs/specs/stats/local.md 输出 13、14）：e2e 测试外壳与宿主测试入口起的真实后端，项目子进程跑
 * 产品的项目插件（字数在里面算、停止时交当天），模型是 Bun 子进程里的本机端点。写一天的字、发一次模型请求，等作品停止后在另一个
 * 作品窗口里打开统计；再在第二个标签页（书房）的设置里清除，回到第一个标签页，窗口拿到焦点重读后为空。等页面上可观察的变化，不按时长等待。
 */

import {spawn} from "node:child_process";
import {randomUUID} from "node:crypto";
import {mkdir, rm, writeFile} from "node:fs/promises";
import {dirname, join} from "node:path";

import {expect, test} from "@playwright/test";
import type {Page} from "@playwright/test";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {localModelSettings} from "nbook/plugins/agent/testing/endpoint";

import {PACKAGE_ROOT, startProbeServer, track} from "./fixtures";
import type {ProbeServer, ProcessHandle} from "./fixtures";

const GRACE_MS = 1500;
/** 项目探针的项目入口关闭时打印的一行（`src/project/testing/probe-plugin.ts`）。 */
const PROJECT_PROBE_CLOSED_LINE = "remote-probe project entry closed";
/** 本机端点在模型设置里的全名（服务商实例/模型）。 */
const MODEL = "local/m";

let tmp = "";
let server: ProbeServer;
let endpoint: ProcessHandle & {control: string; child: ReturnType<typeof spawn>};

const script = async (...replies: unknown[]) => (await fetch(`${endpoint.control}/script`, {method: "POST", body: JSON.stringify(replies)})).json();

test.beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-e2e", "stats-view");
    const bookDir = join(tmp, "Book");
    const stateRoot = join(tmp, "state");
    const id = randomUUID();
    const files: Record<string, string> = {
        ".nbook/project.json": JSON.stringify({schema: 1, id, title: "长夜行"}),
        "notes/a.md": "第一章\n\n他把灯放低一些。\n",
    };
    for (const [path, text] of Object.entries(files)) {
        await mkdir(dirname(join(bookDir, path)), {recursive: true});
        await writeFile(join(bookDir, path), text);
    }
    await mkdir(join(stateRoot, "user"), {recursive: true});
    await writeFile(join(stateRoot, "projects.json"), JSON.stringify({schema: 1, projects: [{id, name: "book", path: bookDir}]}));

    const child = spawn("bun", [join("e2e", "support", "agent-endpoint.ts")], {cwd: PACKAGE_ROOT, stdio: ["pipe", "pipe", "pipe"]});
    const handle = track(child);
    const [, baseUrl, controlUrl] = await handle.waitFor(/READY (\S+) (\S+)/u);
    endpoint = {...handle, control: controlUrl!, child};
    await writeFile(join(stateRoot, "settings.json"), JSON.stringify(localModelSettings(baseUrl!)));
    server = await startProbeServer(stateRoot, {env: {NBOOK_PROJECT_GRACE_MS: String(GRACE_MS)}});
});

test.afterAll(async () => {
    expect(await server.stop()).toBe(0);
    endpoint.child.stdin?.end();
    await endpoint.exit;
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

const root = (page: Page) => page.locator("[data-workbench-root]");
const prose = (page: Page) => page.locator("[data-editor-group-active] [data-editor-kind=\"nbook.editor.markdown\"]:visible [data-editor-prose]");
const activeTab = (page: Page) => page.locator("[data-editor-tab][aria-selected=\"true\"]");
const stats = (page: Page) => page.locator("[data-stats-page]");

async function command(page: Page, title: string): Promise<void> {
    await page.keyboard.press("Control+Shift+P");
    await page.keyboard.type(title);
    await page.keyboard.press("Enter");
}

/** 浏览器里的本机日：与后端同一台机器、同一个时区。 */
const today = (page: Page): Promise<string> => page.evaluate(() => {
    const now = new Date();
    return `${String(now.getFullYear())}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
});

const figure = (page: Page, key: string) => stats(page).locator(`[data-stats-figure='${key}']`);

test("写过字、发过一次模型请求后打开统计：今天的格子、汇总与用量行；换范围；在设置里清除后回到统计，窗口拿到焦点重读为空", async ({page, context}) => {
    await page.setViewportSize({width: 1440, height: 900});

    // 写一天的字：在作品里打字、保存。
    await page.goto(new URL("/?project=book", server.url).href);
    await expect(root(page)).toHaveAttribute("data-rpc-state", "online");
    const notes = page.locator('[data-explorer-row="project://notes"]');
    if (await notes.getAttribute("aria-expanded") !== "true") await notes.click();
    await page.locator('[data-explorer-row="project://notes/a.md"]').dblclick();
    await expect(prose(page)).toContainText("他把灯放低一些");
    await prose(page).click();
    await page.keyboard.press("Control+End");
    await page.keyboard.type("雪落在灯罩上");
    await expect(prose(page)).toContainText("雪落在灯罩上");
    await page.keyboard.press("Control+S");
    await expect(activeTab(page)).not.toHaveAttribute("data-editor-tab-dirty", "");

    // 发一次模型请求：经对话，本机端点回一句话。
    await script("好的。");
    await command(page, "打开对话");
    const input = page.getByRole("textbox", {name: "消息输入框"});
    await expect(input).toBeVisible();
    await input.click();
    await page.keyboard.type("你好");
    await page.keyboard.press("Enter");
    await expect(page.getByText("好的。")).toBeVisible();

    // 关掉窗口：宽限期满后作品停止，停止时交当天的字数。
    await page.goto("about:blank");
    await server.waitFor(new RegExp(`\\[project book#1\\] ${PROJECT_PROBE_CLOSED_LINE}`, "u"));

    // 重新打开作品窗口，在编辑区里打开统计（所有作品合在一起；书房没有编辑区）。
    await page.goto(new URL("/?project=book", server.url).href);
    await expect(root(page)).toHaveAttribute("data-rpc-state", "online");
    await expect(page.locator("[data-explorer-row]").first()).toBeVisible();
    await command(page, "打开统计");
    await expect(stats(page)).toHaveAttribute("data-stats-state", "ready");
    const day = await today(page);
    const cell = stats(page).locator(`[data-stats-day='${day}']`);
    const model = stats(page).locator(`[data-stats-model='${MODEL}']`);
    // 正在攒的一批还没写进去时读不到（stats/local.md 输出 16）：靠窗口拿到焦点时的重读等它写进去。
    await expect.poll(async () => {
        await page.evaluate(() => window.dispatchEvent(new Event("focus")));
        return `${String(await cell.getAttribute("data-stats-level"))} ${String(await model.count())}`;
    }, {timeout: 20_000}).toBe("1 1");
    await expect(figure(page, "today")).toHaveText("+6");
    await expect(figure(page, "week")).toHaveText("+6");
    await expect(figure(page, "year")).toHaveText("+6");
    await expect(model).toBeVisible();
    await expect(stats(page).locator("[data-stats-bar-kind='up']")).toHaveCount(1);
    await expect(stats(page)).toContainText("近 30 天净增");

    // 换到近一年：条形一周一根，用量行照旧；汇总与热力图不变。
    await stats(page).locator("[data-stats-range] button[data-value='1y']").click();
    await expect(stats(page)).toContainText("近一年净增");
    await expect(stats(page).locator("[data-stats-bar]")).toHaveCount(53);
    await expect(model).toBeVisible();
    await expect(cell).toHaveAttribute("data-stats-level", "1");

    // 第二个标签页（书房）的设置里清除：确认框、“已清除”。
    const other = await context.newPage();
    await other.setViewportSize({width: 1440, height: 900});
    await other.goto(new URL("/", server.url).href);
    await expect(root(other)).toHaveAttribute("data-rpc-state", "online");
    await other.locator("[data-shelf-settings]").click();
    const settings = other.locator("[data-settings-window]");
    await expect(settings).toBeVisible();
    await settings.locator("[data-settings-nav='nbook.stats']").click();
    await settings.locator("[data-stats-clear]").click();
    const dialog = other.getByRole("alertdialog");
    await expect(dialog).toContainText("清除全部统计数据？");
    await dialog.getByRole("button", {name: "清除", exact: true}).click();
    await expect(settings.locator("[data-stats-clear-status]")).toHaveAttribute("data-stats-clear-status", "done");
    await expect(settings.locator("[data-settings-action-status]")).toHaveText("已清除");

    // 回到第一个标签页：没拿到焦点之前还是旧的读数，拿到焦点重读后为空。
    await expect(cell).toHaveAttribute("data-stats-level", "1");
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(cell).toHaveAttribute("data-stats-level", "none");
    await expect(figure(page, "today")).toHaveText("—");
    await expect(model).toHaveCount(0);
    await expect(stats(page)).toContainText("这段时间没有用过模型");
    await expect(stats(page)).toContainText("这段时间没有记下字数");
});

/** 热力图的滚动框（从格子往上找第一个横向可滚动的祖先）的位置与今天、最早一格的可见情况。 */
const heatmapScroll = (page: Page, day: string) => page.evaluate((today) => {
    const cells = [...document.querySelectorAll<HTMLElement>("[data-stats-day]")];
    const cell = document.querySelector<HTMLElement>(`[data-stats-day='${today}']`);
    if (cell === null || cells.length === 0) throw new Error("没有热力图的格子");
    let scroller: HTMLElement | null = cell.parentElement;
    while (scroller !== null && !["auto", "scroll"].includes(getComputedStyle(scroller).overflowX)) scroller = scroller.parentElement;
    if (scroller === null) throw new Error("格子没有横向滚动的祖先");
    const frame = scroller.getBoundingClientRect();
    const inside = (target: HTMLElement): boolean => {
        const rect = target.getBoundingClientRect();
        return rect.left >= frame.left && rect.right <= frame.right;
    };
    return {overflows: scroller.scrollWidth > scroller.clientWidth, atEnd: Math.abs(scroller.scrollLeft + scroller.clientWidth - scroller.scrollWidth) <= 1, todayShown: inside(cell), earliestShown: inside(cells[0]!)};
}, day);

test("热力图放不下时横向滚动，打开统计时停在最近一周：滚动到最右、今天的格子看得见、最早一周在左边被滚出去", async ({page}) => {
    await page.setViewportSize({width: 1280, height: 900});
    await page.goto(new URL("/?project=book", server.url).href);
    await expect(root(page)).toHaveAttribute("data-rpc-state", "online");
    await expect(page.locator("[data-explorer-row]").first()).toBeVisible();
    await command(page, "打开统计");
    await expect(stats(page)).toHaveAttribute("data-stats-state", "ready");
    const day = await today(page);
    await expect(stats(page).locator(`[data-stats-day='${day}']`)).toBeVisible();
    // 放不下是这条用例的前提：窗口窄到编辑区装不下 53 周。
    expect((await heatmapScroll(page, day)).overflows).toBe(true);
    await expect.poll(() => heatmapScroll(page, day)).toMatchObject({atEnd: true, todayShown: true, earliestShown: false});
});
