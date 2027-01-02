/**
 * 统计视图在真实 Chrome 里的验收（docs/specs/stats/local.md 输出 8、13、14、18）：e2e 测试外壳与宿主测试入口起的真实后端，项目子进程
 * 跑产品的项目插件（字数在里面算，作品开着时每次写统计记录都交当天），模型是 Bun 子进程里的本机端点。写一天的字、发一次模型请求，
 * 作品不关，从活动栏打开统计，等今天的数与状态栏的“今日”出现；看两个分页；再在第二个标签页（书房）的设置里清除，回到第一个标签页，
 * 窗口拿到焦点重读后为空。第二条在窄窗口里看热力图按宽度少画几周、不横向滚动，并从设置里的“打开统计”进来。等页面上可观察的变化，
 * 不按时长等待。
 */

import {spawn} from "node:child_process";
import {randomUUID} from "node:crypto";
import {mkdir, rm, writeFile} from "node:fs/promises";
import {dirname, join} from "node:path";

import {expect, test} from "@playwright/test";
import type {Page} from "@playwright/test";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {localModelSettings} from "nbook/plugins/agent/testing/endpoint";

import {enterIdeMode, PACKAGE_ROOT, startProbeServer, track} from "./fixtures";
import type {ProbeServer, ProcessHandle} from "./fixtures";
import {openSettingsAt, settingsWindow} from "./support/settings";

const GRACE_MS = 1500;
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
        "manuscripts.binder/binder.xml": "<binder nextId=\"2\"><chapter id=\"1\" title=\"第一章\"/></binder>\n",
        "manuscripts.binder/00001-第一章.md": "第一章\n\n他把灯放低一些。\n",
        "reference/参考资料.md": "字".repeat(50_000),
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

/** 让窗口“拿到焦点”：统计页与状态栏的“今日”都在这时重读。 */
const focus = (page: Page): Promise<void> => page.evaluate(() => void window.dispatchEvent(new Event("focus")));

test("作品开着时打开统计：今天的格子、关键数、状态栏的“今日”；两个分页与换范围；在设置里清除后回到统计，拿到焦点重读为空", async ({page, context}) => {
    await page.setViewportSize({width: 1440, height: 900});

    // 写一天的字：在作品里打字、保存。
    await page.goto(new URL("/?project=book", server.url).href);
    await enterIdeMode(page);
    await expect(root(page)).toHaveAttribute("data-rpc-state", "online");
    const binder = page.locator('[data-explorer-row="project://manuscripts.binder"]');
    if (await binder.getAttribute("aria-expanded") !== "true") await binder.click();
    await page.locator('[data-explorer-row="project://manuscripts.binder/00001-第一章.md"]').dblclick();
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

    // 作品不关，从活动栏底部的统计图标打开统计（输出 18）。
    await page.locator("[data-activity-item='nbook.stats.dashboard']").click();
    await expect(stats(page)).toHaveAttribute("data-stats-state", "ready");
    const day = await today(page);
    const cell = stats(page).locator(`[data-stats-day='${day}']`);
    // 作品至多每 30 秒写一次统计记录、同时交当天（输出 8），送数再攒至多 5 秒：靠窗口拿到焦点时的重读等它到。
    await expect.poll(async () => {
        await focus(page);
        return cell.getAttribute("data-stats-level");
    }, {timeout: 60_000}).toBe("1");
    await expect(figure(page, "today")).toHaveText("+6 字");
    await expect(figure(page, "range")).toHaveText("+6 字");
    await expect(figure(page, "streak")).toHaveText("1 天");
    await expect(stats(page).locator("[data-stats-net] [data-stats-chart-drawn]")).toBeVisible();
    await expect(stats(page).locator("[data-stats-project]")).toContainText("+6 字");
    // 状态栏的“今日”：拿到焦点时重读，点它回到统计。
    const todayItem = page.locator("[data-workbench-item='nbook.stats.today']");
    await expect.poll(async () => {
        await focus(page);
        return (await todayItem.textContent())?.trim() ?? "";
    }, {timeout: 20_000}).toBe("今日 +6 字");

    // 模型用量页：用量行、图例与图。
    await stats(page).locator("[data-stats-tab='models']").click();
    const model = stats(page).locator(`[data-stats-model='${MODEL}']`);
    // 字数一落盘就推过来，用量这类计数攒至多 5 秒、不推：同样靠拿到焦点时的重读等它到。
    await expect.poll(async () => {
        await focus(page);
        return model.count();
    }, {timeout: 20_000}).toBe(1);
    await expect(stats(page).locator("[data-stats-legend-models]")).toContainText(MODEL);
    await expect(stats(page).locator("[data-stats-usage-chart] [data-stats-chart-drawn]")).toBeVisible();
    await stats(page).locator("[data-stats-chart-kind] button[data-value='bar']").click();
    await expect(stats(page).locator("[data-stats-chart-kind] button[aria-checked='true']")).toHaveText("条形");

    // 换到近一年：走势一周一段，回到写作页条形的标题跟着换；热力图不变。
    await stats(page).locator("[data-stats-range]").click();
    await page.getByRole("option", {name: "近一年", exact: true}).click();
    await expect(stats(page)).toContainText("每周用量");
    await stats(page).locator("[data-stats-tab='writing']").click();
    await expect(stats(page)).toContainText("近一年净增");
    await expect(stats(page).locator("[data-stats-net] [role='img']")).toHaveAttribute("aria-label", "每周净增");
    await expect(cell).toHaveAttribute("data-stats-level", "1");

    // 第二个标签页（书房）的设置里清除：确认框、“已清除”。
    const other = await context.newPage();
    await other.setViewportSize({width: 1440, height: 900});
    await other.goto(new URL("/", server.url).href);
    await expect(root(other)).toHaveAttribute("data-rpc-state", "online");
    const settings = settingsWindow(other);
    await openSettingsAt(other, "privacy");
    await settings.locator("[data-stats-clear]").click();
    const dialog = other.getByRole("alertdialog");
    await expect(dialog).toContainText("清除全部统计数据？");
    await dialog.getByRole("button", {name: "清除", exact: true}).click();
    await expect(settings.locator("[data-stats-clear-status]")).toHaveAttribute("data-stats-clear-status", "done");
    await expect(settings.locator("[data-stats-state]")).toHaveText("已清除");

    // 回到第一个标签页：没拿到焦点之前还是旧的读数，拿到焦点重读后为空；“今日”跟着收起。
    await expect(cell).toHaveAttribute("data-stats-level", "1");
    await focus(page);
    await expect(cell).toHaveAttribute("data-stats-level", "none");
    await expect(figure(page, "today")).toHaveText("—");
    await expect(stats(page)).toContainText("这段时间没有记下字数");
    await expect(todayItem).toHaveCount(0);
    await stats(page).locator("[data-stats-tab='models']").click();
    await expect(model).toHaveCount(0);
    await expect(stats(page)).toContainText("这段时间没有用过模型");
});

test("窄窗口：热力图按宽度少画几周、不横向滚动，今天看得见；从设置里的“打开统计”进来，设置窗口随之关上", async ({page}) => {
    await page.setViewportSize({width: 1024, height: 800});
    await page.goto(new URL("/?project=book", server.url).href);
    await enterIdeMode(page);
    await expect(root(page)).toHaveAttribute("data-rpc-state", "online");
    await expect(page.locator("[data-explorer-row]").first()).toBeVisible();

    const settings = settingsWindow(page);
    await openSettingsAt(page, "privacy");
    await settings.locator("[data-stats-open]").click();
    await expect(settings).toBeHidden();
    await expect(stats(page)).toHaveAttribute("data-stats-state", "ready");

    const day = await today(page);
    const heatmap = stats(page).locator("[data-stats-weeks]");
    // 窄是这条用例的前提：编辑区装不下 53 周。宽度量到之前按画满一年排，等它量完。
    await expect.poll(async () => Number(await heatmap.getAttribute("data-stats-weeks"))).toBeLessThan(53);
    const weeks = Number(await heatmap.getAttribute("data-stats-weeks"));
    await expect(stats(page).locator("[data-stats-heatmap-title]")).toHaveText(`近 ${String(weeks)} 周`);
    await expect(stats(page).locator(`[data-stats-day='${day}']`)).toBeVisible();
    // 统计页里没有任何横向滚动：格子都在页面的可见宽度里。
    const overflow = await stats(page).evaluate((element) => [...element.querySelectorAll<HTMLElement>("*")].filter((node) => node.scrollWidth > node.clientWidth + 1 && ["auto", "scroll"].includes(getComputedStyle(node).overflowX)).map((node) => `${node.className} ${String(node.scrollWidth)}/${String(node.clientWidth)}`));
    expect(overflow).toEqual([]);
    const bounds = await stats(page).evaluate((element) => {
        const frame = element.getBoundingClientRect();
        const cells = [...element.querySelectorAll<HTMLElement>("[data-stats-day]")].map((cell) => cell.getBoundingClientRect());
        return {left: Math.min(...cells.map((rect) => rect.left)) >= frame.left, right: Math.max(...cells.map((rect) => rect.right)) <= frame.right};
    });
    expect(bounds).toEqual({left: true, right: true});
});
