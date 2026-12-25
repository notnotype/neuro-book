/**
 * “Codex”视图在真实 Chrome 与生产构建上的验收（docs/specs/agent/external-sessions.md 验收 1、2、4、5、7、9、10）：服务端照常启动一个假的
 * `codex app-server`，它带着对话凭据真的经 HTTP 调 MCP 入口，改的是盘上真的文件。
 */

import {randomUUID} from "node:crypto";
import {mkdir, readFile, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {expect, test} from "@playwright/test";
import type {Page} from "@playwright/test";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {installFakeCodex} from "nbook/plugins/agent/testing/fake-codex/install";
import type {FakeCodex} from "nbook/plugins/agent/testing/fake-codex/install";

import {enterIdeMode, startProductServer} from "./fixtures";
import type {ProductServer} from "./fixtures";
import {openSettingsAt, settingsWindow} from "./support/settings";
import {railEntryOfView} from "./support/side-rail";

test.describe.configure({mode: "serial"});
test.use({viewport: {width: 1440, height: 900}});

let tmp = "";
let stateRoot = "";
let projectDir = "";
let server: ProductServer;
let codex: FakeCodex;

test.beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-e2e", "external-chats");
    projectDir = join(tmp, "Book");
    stateRoot = join(tmp, "state");
    const id = randomUUID();
    await mkdir(join(projectDir, ".nbook"), {recursive: true});
    await writeFile(join(projectDir, ".nbook/project.json"), JSON.stringify({schema: 1, id}));
    await writeFile(join(projectDir, "chapter.md"), "林小满推开门。\n");
    await mkdir(join(stateRoot, "user"), {recursive: true});
    await writeFile(join(stateRoot, "projects.json"), JSON.stringify({schema: 1, projects: [{id, name: "book", path: projectDir}]}));
    codex = await installFakeCodex(join(tmp, "codex"), "bun");
    await writeFile(join(stateRoot, "settings.json"), JSON.stringify({"nbook.agent/externalApprovalMode": "ask", "nbook.agent/codexPath": codex.executable}));
    server = await startProductServer(stateRoot);
});

test.afterAll(async () => {
    expect(await server.stop()).toBe(0);
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

let errors: string[] = [];
test.beforeEach(async ({page}) => {
    await codex.behave({});
    errors = [];
    page.on("pageerror", (error) => errors.push(`${error.name}: ${error.message}`));
    page.on("console", (message) => {
        if (message.type() === "error") errors.push(message.text());
    });
});
test.afterEach(() => {
    expect(errors).toEqual([]);
});

const view = (page: Page) => page.locator("[data-external-chats]");
const composer = (page: Page) => view(page).locator("[data-agent-composer] [contenteditable='true']");
const entry = (page: Page) => railEntryOfView(page, "nbook.agent.external-chats");
const chapter = (): Promise<string> => readFile(join(projectDir, "chapter.md"), "utf8");

/** 用户的路：从右轨的入口打开 Codex。 */
async function openCodex(page: Page): Promise<void> {
    await page.goto(new URL("/?project=book", server.url).href);
    await enterIdeMode(page);
    if (!await view(page).isVisible()) await entry(page).click();
    await expect(view(page)).toBeVisible();
}
async function say(page: Page, text: string): Promise<void> {
    // 上一轮还在跑时不收新的话：等它答完。
    await expect(view(page).getByRole("button", {name: "停止", exact: true})).toHaveCount(0);
    await composer(page).click();
    await page.keyboard.insertText(text);
    await page.keyboard.press("Enter");
    await expect(view(page).locator("[data-agent-stream]")).toContainText(text);
}

// 排在最前：开着的 Codex 进程会一直用到空闲才关，那之前不会重新找程序。收在“还没有登录”，也就不留下进程。
test("位置填错：写着没找到，“填写程序位置”落到设置的“外部 Agent”页；填对再重试就找到了", async ({page}) => {
    await codex.behave({loggedOut: true});
    const location = settingsWindow(page).locator("[data-settings-row='nbook.agent/codexPath']").getByRole("textbox");
    const fill = async (path: string): Promise<void> => {
        await location.fill(path);
        await location.press("Enter");
        await expect.poll(async () => JSON.parse(await readFile(join(stateRoot, "settings.json"), "utf8"))["nbook.agent/codexPath"]).toBe(path);
        await page.keyboard.press("Escape");
        await expect(settingsWindow(page)).toBeHidden();
    };
    await page.goto(new URL("/?project=book", server.url).href);
    await enterIdeMode(page);
    await openSettingsAt(page, "external");
    await fill(join(tmp, "nowhere", "codex"));

    await openCodex(page);
    const card = view(page).locator("[data-notice-card]");
    await expect(card).toContainText("没找到 Codex");
    await card.getByRole("button", {name: "填写程序位置"}).click();
    await expect(page.locator("[data-settings-nav-current]")).toHaveText("外部 Agent");
    await fill(codex.executable);
    await card.getByRole("button", {name: "重试"}).click();
    await expect(card).toContainText("Codex 还没有登录");
});

test("没登录：写清楚怎么办；登录后点重试，提示收起、能说话", async ({page}) => {
    await codex.behave({loggedOut: true});
    await openCodex(page);
    const card = view(page).locator("[data-notice-card]");
    await expect(card).toContainText("Codex 还没有登录");
    await expect(card).toContainText("codex login");
    await codex.behave({});
    await card.getByRole("button", {name: "重试"}).click();
    await expect(card).toHaveCount(0);
    await say(page, "你好");
    await expect(view(page)).toContainText("第 1 句");
});

test("改正文：卡在对话里、写着改前改后；拒绝时文件不变，批准后改变；底部没有第二张卡", async ({page}) => {
    await openCodex(page);
    await say(page, "改 chapter.md：推开门→推开了窗");
    const wizard = view(page).locator("[data-approval-decision='deny']");
    await expect(wizard).toBeVisible();
    await expect(view(page)).toContainText("林小满推开了窗");
    await expect(page.locator("[data-external-approvals]")).toHaveCount(0);
    expect(await chapter()).toBe("林小满推开门。\n");
    await wizard.click();
    await expect(composer(page)).toBeVisible();
    expect(await chapter()).toBe("林小满推开门。\n");

    await say(page, "再改 chapter.md：推开门→推开了窗");
    await view(page).locator("[data-approval-decision='allow']").click();
    await expect.poll(chapter).toBe("林小满推开了窗。\n");
    await expect(composer(page)).toBeVisible();
});

test("说到一半停止：半截话留着；重新打开页面还是这一场，接着说", async ({page}) => {
    await codex.behave({delayMs: 300});
    await openCodex(page);
    await say(page, "慢慢说");
    const stop = view(page).getByRole("button", {name: "停止", exact: true});
    await expect(stop).toBeVisible();
    await stop.click();
    await expect(view(page)).toContainText("已停止");
    await codex.behave({});
    await page.reload();
    await enterIdeMode(page);
    await expect(view(page).locator("[data-agent-stream]")).toContainText("慢慢说");
    await say(page, "还在吗");
    await expect(view(page).locator("[data-agent-stream]")).toContainText("好的。");
});

test("场景模式里经命令面板打开；没看着时答完的有角标，回来就没了", async ({page}) => {
    // 每段隔久一点：发完再切走，回复是在没看着的时候说完的。
    await codex.behave({delayMs: 800});
    await page.goto(new URL("/?project=book", server.url).href);
    await expect(page.locator("[data-workbench-shell]")).toHaveAttribute("data-workbench-mode-ready", "true");
    await page.keyboard.press("Control+Shift+P");
    await page.keyboard.type("和 Codex 说话");
    await page.keyboard.press("Enter");
    await expect(view(page)).toBeVisible();
    // 角标的数字写在入口的名字里。前面的用例可能留下关页面之后才答完的对话，所以比的是多出来的这一场。
    const named = (count: number): string => count === 0 ? "Codex" : `Codex ${String(count)}`;
    const before = Number(/\d+/u.exec(await entry(page).getAttribute("aria-label") ?? "")?.[0] ?? "0");
    await say(page, "你好呀");
    await railEntryOfView(page, "nbook.agent.session-groups").click();
    await expect(view(page)).toBeHidden();
    await expect(entry(page)).toHaveAccessibleName(named(before + 1));
    await entry(page).click();
    await expect(view(page)).toContainText("好的。");
    await expect(entry(page)).toHaveAccessibleName(named(before));
});

test("列表：点标题打开；改名、归档、按需显示、删除要确认", async ({page}) => {
    await openCodex(page);
    await say(page, "钟声的伏笔");
    await expect(view(page)).toContainText("好的。");
    const list = page.locator("[data-external-chats-list]");
    const row = (title: string) => list.locator(".acv-panel__row").filter({hasText: title});
    const menu = async (title: string, item: string): Promise<void> => {
        await row(title).hover();
        await row(title).locator("[data-panel-more]").click();
        await page.getByRole("menuitem", {name: item, exact: true}).click();
    };
    await page.getByRole("button", {name: /钟声的伏笔/u}).first().click();
    await expect(row("钟声的伏笔")).toBeVisible();

    await menu("钟声的伏笔", "改名");
    await page.locator("[data-session-rename-input] input, input[data-session-rename-input]").fill("第三章的钟声");
    await page.locator("[data-session-rename-confirm]").click();
    await expect(row("第三章的钟声")).toBeVisible();

    await menu("第三章的钟声", "归档");
    await expect(row("第三章的钟声")).toHaveCount(0);
    await list.locator("[data-panel-filter]").click();
    await page.getByRole("menuitemcheckbox", {name: "显示已归档的"}).click();
    await expect(row("第三章的钟声")).toContainText("已归档");

    await menu("第三章的钟声", "删除…");
    const dialog = page.getByRole("alertdialog");
    await expect(dialog).toContainText("Codex 自己的历史里还留着");
    await dialog.getByRole("button", {name: "删除", exact: true}).click();
    await expect(row("第三章的钟声")).toHaveCount(0);
});
