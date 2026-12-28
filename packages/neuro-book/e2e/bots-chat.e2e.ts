/**
 * 消息视图与书房里 bot 的验收（docs/specs/bots/view.md 验收 1–4）：生产构建的后端与前端，状态根是全新的（首次启动建出星璃），
 * 模型是 Bun 子进程里的本机端点。等页面上可观察的变化，不按时长等待。
 */

import {spawn} from "node:child_process";
import {randomUUID} from "node:crypto";
import {mkdir, readFile, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {expect, test} from "@playwright/test";
import type {Page} from "@playwright/test";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {localModelSettings} from "nbook/plugins/agent/testing/endpoint";

import {newAgentSession} from "./agent-chat";
import {enterIdeMode, PACKAGE_ROOT, startProductServer, track} from "./fixtures";
import type {ProcessHandle, ProductServer} from "./fixtures";
import {sessionsEmpty, sessionsView, setSessionScope, shownSessions} from "./support/sessions-view";
import {expandSection} from "./support/explorer";
import {openSettingsAt} from "./support/settings";

let tmp = "";
let server: ProductServer;
let endpoint: ProcessHandle & {control: string; child: ReturnType<typeof spawn>};

async function control(path: string, body?: unknown): Promise<unknown> {
    const response = await fetch(`${endpoint.control}${path}`, body === undefined ? {} : {method: "POST", body: JSON.stringify(body)});
    return response.json();
}
const script = (...replies: unknown[]) => control("/script", replies);
const requests = async () => await control("/requests") as {messages: unknown[]}[];

test.beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-e2e", "bots-chat");
    const projectDir = join(tmp, "Book");
    const stateRoot = join(tmp, "state");
    const id = randomUUID();
    await mkdir(join(projectDir, ".nbook"), {recursive: true});
    await writeFile(join(projectDir, ".nbook/project.json"), JSON.stringify({schema: 1, id}));
    await writeFile(join(projectDir, "第一章.md"), "开头。\n");
    await mkdir(join(stateRoot, "user"), {recursive: true});
    await writeFile(join(stateRoot, "projects.json"), JSON.stringify({schema: 1, projects: [{id, name: "book", path: projectDir}]}));
    const child = spawn("bun", [join("e2e", "support", "agent-endpoint.ts")], {cwd: PACKAGE_ROOT, stdio: ["pipe", "pipe", "pipe"]});
    const handle = track(child);
    const [, baseUrl, controlUrl] = await handle.waitFor(/READY (\S+) (\S+)/u);
    endpoint = {...handle, control: controlUrl!, child};
    await writeFile(join(stateRoot, "settings.json"), JSON.stringify({...localModelSettings(baseUrl!), "nbook.agent/approvalMode": "ask", "nbook.agent/modelRetries": 1}));
    server = await startProductServer(stateRoot);
});

test.afterAll(async () => {
    expect(await server.stop()).toBe(0);
    endpoint.child.stdin?.end();
    await endpoint.exit;
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

/** 右栏的消息视图：聊天区加借给右轨的视图段（收着时是 bot 头像列，对话的头在面板头上）。 */
const MESSAGES = "nbook.agent.conversation";
const contact = (page: Page) => page.locator("[data-rail=\"auxiliarybar\"] [data-strip-contact='nbook.bots/lyra']");
const chat = (page: Page) => page.locator("[data-messages-chat]");
const handle = (page: Page) => page.locator(`[data-panel-tab="view:${MESSAGES}"]`);
const input = (page: Page) => chat(page).getByRole("textbox", {name: "消息输入框"});

async function openBot(page: Page): Promise<void> {
    await page.goto(new URL("/?project=book", server.url).href);
    await enterIdeMode(page);
    await expect(page.locator("[data-explorer-row]").first()).toBeVisible();
    await contact(page).click();
    await expect(handle(page).locator("[data-header-title]")).toHaveText("星璃");
    await expect(input(page)).toBeVisible();
}

async function send(page: Page, text: string): Promise<void> {
    await input(page).click();
    await page.keyboard.type(text);
    await page.keyboard.press("Enter");
}

// 自己建一个没说过话的 bot（默认预设“星璃”）：不依赖别的用例有没有让星璃说过话，失败重试也还是一个没说过话的 bot。
// conversation.md 输出 75、验收 28；helper 的定义在文件后半，用例运行时都已就绪。
test("bot 的第一屏：还没说过话的 bot 是头像、名字与她自己的起手式，没有最近对话；点起手式只填进输入框；发一句话后第一屏消失，助手一侧的角色行写岗位名", async ({browser}) => {
    const context = await newWindowContext(browser);
    const settingsPage = await context.newPage();
    await openWorkbench(settingsPage);
    await openBotSettings(settingsPage);
    const botId = await createBot(settingsPage);
    const page = await context.newPage();
    await openWorkbench(page);
    await stripContact(page, keyOf(botId)).click();
    await expect(input(page)).toBeVisible();
    const welcome = chat(page).locator("[data-agent-welcome]");
    await expect(welcome.locator("h2")).toHaveText("星璃");
    const avatar = welcome.locator("[data-welcome-avatar]");
    await expect(avatar).toBeVisible();
    await expect.poll(() => avatar.evaluate((node) => (node as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
    await expect(welcome.locator("[data-welcome-recent], [data-welcome-session], [data-welcome-all]")).toHaveCount(0);
    // 星璃的岗位声明了三条起手式（Profile 目录晚到时先是空的）：等到三条再点，点了只填进输入框、不发出。
    const starters = welcome.locator("[data-welcome-starter]");
    await expect(starters).toHaveCount(3);
    const text = (await starters.first().locator(".acv-welcome__starter-text").textContent())!;
    await starters.first().click();
    await expect(input(page)).toContainText(text);
    await expect(chat(page).locator("[data-role='user']")).toHaveCount(0);
    await input(page).press("ControlOrMeta+a");
    await page.keyboard.press("Backspace");

    await script("你好呀。");
    await send(page, "你好");
    await expect(chat(page).getByText("你好呀。")).toBeVisible();
    await expect(welcome).toHaveCount(0);
    await expect(chat(page).locator("[data-role='assistant'] .acv-role").first()).toHaveText("星璃");
    await expect(chat(page).locator("[data-role='user'] .acv-role").first()).toHaveText("我");
    await expect(chat(page).locator("[data-role='user'] .acv-role").first()).toHaveClass(/sr-only/);

    await removeBot(settingsPage, botId);
    await context.close();
});

// 验收 28 的助手一侧：从预设“助手”新建的 bot，岗位是通用助手，第一屏是它自己的三条起手式（不是星璃与写作助手的），角色行写岗位名。
test("助手 bot 的第一屏：头像、名字“助手”与通用助手自己的三条起手式，没有最近对话；发一句话后第一屏消失，助手一侧的角色行写“通用助手”", async ({browser}) => {
    const context = await newWindowContext(browser);
    const settingsPage = await context.newPage();
    await openWorkbench(settingsPage);
    await openBotSettings(settingsPage);
    const botId = await createBot(settingsPage, "助手");
    const page = await context.newPage();
    await openWorkbench(page);
    await stripContact(page, keyOf(botId)).click();
    await expect(input(page)).toBeVisible();
    const welcome = chat(page).locator("[data-agent-welcome]");
    await expect(welcome.locator("h2")).toHaveText("助手");
    const avatar = welcome.locator("[data-welcome-avatar]");
    await expect(avatar).toBeVisible();
    await expect.poll(() => avatar.evaluate((node) => (node as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
    await expect(welcome.locator("[data-welcome-recent], [data-welcome-session], [data-welcome-all]")).toHaveCount(0);
    // Profile 目录晚到时起手式先是空的：等到三条，文字是通用助手岗位声明的，不是星璃或写作助手的。
    await expect(welcome.locator("[data-welcome-starter] .acv-welcome__starter-text")).toHaveText([
        "帮我把脑子里零散的想法理成条理清楚的几点。",
        "我想了解一个我不熟悉的领域，先帮我列一份入门路线。",
        "帮我起草一封语气得体的邮件，我告诉你要说什么。",
    ]);

    await script("好的，请说。");
    await send(page, "你好");
    await expect(chat(page).getByText("好的，请说。")).toBeVisible();
    await expect(welcome).toHaveCount(0);
    await expect(chat(page).locator("[data-role='assistant'] .acv-role").first()).toHaveText("通用助手");
    await expect(chat(page).locator("[data-role='user'] .acv-role").first()).toHaveText("我");
    await expect(chat(page).locator("[data-role='user'] .acv-role").first()).toHaveClass(/sr-only/);

    await removeBot(settingsPage, botId);
    await context.close();
});

// 验收 28 的没有模型：状态根里没有任何模型设置，点星璃，聊天区盖着写“星璃要用模型才能回话”的封面。自己起一个服务端，不依赖别的用例。
test("没有配模型的状态根点星璃：聊天区是“还没有模型”的第一屏，写出星璃、有“接上模型”，没有输入框可发话", async ({browser}) => {
    const bare = await createTestTmpRoot("neuro-book-e2e", "bots-chat-no-model");
    const projectDir = join(bare, "Book");
    const id = randomUUID();
    await mkdir(join(projectDir, ".nbook"), {recursive: true});
    await writeFile(join(projectDir, ".nbook/project.json"), JSON.stringify({schema: 1, id}));
    await writeFile(join(projectDir, "第一章.md"), "开头。\n");
    const stateRoot = join(bare, "state");
    await mkdir(join(stateRoot, "user"), {recursive: true});
    await writeFile(join(stateRoot, "projects.json"), JSON.stringify({schema: 1, projects: [{id, name: "book", path: projectDir}]}));
    const bareServer = await startProductServer(stateRoot);
    try {
        const context = await newWindowContext(browser);
        const page = await context.newPage();
        await page.goto(new URL("/?project=book", bareServer.url).href);
        await enterIdeMode(page);
        await expect(page.locator("[data-explorer-row]").first()).toBeVisible();
        await contact(page).click();
        const cover = chat(page).locator("[data-messages-cover]");
        // 还没有模型：第一屏（conversation.md 输出 79），名字是点的这个联系人。
        await expect(cover.locator("[data-model-door]")).toContainText("星璃就能陪你聊剧情");
        await expect(cover.locator("[data-model-door-connect]")).toBeVisible();
        await expect.poll(() => coveredByCover(page)).toBe(true);
        await context.close();
    } finally {
        expect(await bareServer.stop()).toBe(0);
        await rm(bare, {recursive: true, force: true});
    }
});

test("验收 1：消息视图的头像列点星璃，白纸面板头左端是星璃头像、名字与切换；说一句得到回复；等审批时停靠区收成一行、输入框可用，再发一句进排队不拒审批，批完自动送出", async ({page}) => {
    await openBot(page);
    // 产品的默认布局：右栏是消息视图且整张卡片为白纸底；左侧栏的“项目”容器里没有以前的会话面板（conversation.md 输出 2）。
    await expect(page.locator(`[data-content="view:${MESSAGES}"]`)).toBeVisible();
    await expect(page.locator('[data-content="view:nbook.agent.sessions"]')).toHaveCount(0);
    await expect(page.locator(`[data-panel-surface="paper"]`).first()).toBeVisible();
    const avatar = handle(page).locator("[data-header-avatar]");
    await expect(avatar).toBeVisible();
    await expect.poll(() => avatar.evaluate((node) => (node as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
    await expect(page.locator("[data-panel-head-after] [data-delegates-switch]")).toBeVisible();
    // 不能新建、换会话：头上没有新建。
    await expect(page.locator("[data-header-new]")).toHaveCount(0);

    await script("你好呀，Master。");
    await send(page, "你好");
    await expect(chat(page).getByText("你好呀，Master。")).toBeVisible();

    await script({tool: "write", args: {path: "user://草稿.md", content: "内容"}}, "草稿写好了。", "收到，顺便记下了。");
    await send(page, "帮我写个草稿");
    const dock = chat(page).locator("[data-agent-dock]");
    await expect(dock).toBeVisible();
    await expect(dock.locator("[data-dock-collapsed]")).toBeVisible();
    await expect(chat(page).locator("[data-agent-wizard]")).toHaveCount(0);
    await expect(input(page)).toBeVisible();
    // 等批准时说话不算拒绝：没有“发出会拒绝”提示，发送后进入待发队列，审批继续挂着（conversation.md 输出 37、验收 29）。
    await expect(chat(page).getByText(/发出会拒绝/u)).toHaveCount(0);
    await send(page, "写完顺便检查错别字");
    await expect(dock).toBeVisible();
    await expect(chat(page).getByText("写完顺便检查错别字")).toBeVisible();

    // 点开一行停靠区批准，批完后刚才排队的话自动送出。
    await dock.locator("[data-dock-expand]").click();
    await dock.locator("[data-approval-decision='allow']").click();
    await expect(dock).toHaveCount(0);
    await expect(chat(page).getByText("草稿写好了。")).toBeVisible();
    await expect(chat(page).getByText("收到，顺便记下了。")).toBeVisible();
    expect(JSON.stringify((await requests()).at(-1)!.messages)).toContain("写完顺便检查错别字");
});

test("验收 2：她等你批准时切到别的会话，状态栏活动条目点进去在消息视图里打开她的主对话，回到 bot 档", async ({page}) => {
    await openBot(page);
    await script({tool: "write", args: {path: "user://二.md", content: "内容"}}, "好了。");
    await send(page, "写一个");
    await expect(chat(page).locator("[data-agent-dock]")).toBeVisible();
    // 新建一个普通会话：聊天区换成它，会话档。
    await newAgentSession(page);
    await expect(chat(page).locator("[data-agent-dock]")).toHaveCount(0);
    const item = page.locator("[data-workbench-item='nbook.agent.activity']");
    await expect(item).toContainText("1 等你处理");
    await item.click();
    await expect(handle(page).locator("[data-header-title]")).toHaveText("星璃");
    const dock = chat(page).locator("[data-agent-dock]");
    await expect(dock).toBeVisible();
    await dock.locator("[data-dock-expand]").click();
    await dock.locator("[data-approval-decision='deny']").click();
    await expect(chat(page).getByText("好了。")).toBeVisible();
});

test("conversation.md 输出 72：星璃的主对话在右栏开着、是当前对话时，会话视图的“开着的”里没有它；编辑区再开一个普通会话，列表里只有这一个，星璃仍在右栏开着", async ({page}) => {
    await openBot(page);
    // 没有行时视图里是空态、没有树，所以不等树，等视图带上范围标记。
    await expect(sessionsView(page)).toHaveAttribute("data-session-scope", /^(open|all)$/u);
    await setSessionScope(page, "open");
    await expect(sessionsEmpty(page, "open")).toBeVisible();
    expect(await shownSessions(page)).toEqual([]);

    await page.keyboard.press("Control+Shift+P");
    await page.keyboard.type("在编辑区打开对话");
    await page.keyboard.press("Enter");
    const inEditor = page.locator("[data-editor-page=\"nbook.agent.conversation\"]").getByRole("textbox", {name: "消息输入框"});
    await expect(inEditor).toBeVisible();
    await inEditor.click();
    await newAgentSession(page);
    await script("普通会话的回复");
    await inEditor.click();
    await page.keyboard.type("普通会话");
    await page.keyboard.press("Enter");
    await expect(page.getByText("普通会话的回复")).toBeVisible();
    // 两个对话开着，列表里只有普通会话这一个；右栏的主对话照常在。
    await expect.poll(async () => (await shownSessions(page)).length).toBe(1);
    await expect(handle(page).locator("[data-header-title]")).toHaveText("星璃");
});

test("验收 3：窗口没有焦点时到的回复记为未读：头像列写计数，状态栏写新消息；窗口拿回焦点后两处都清零", async ({page}) => {
    await openBot(page);
    await expect(contact(page)).toHaveAttribute("aria-label", "星璃");
    // 窗口失焦：视图仍可见，但不算看到（bots/view.md 输出 4）。
    await page.evaluate(() => window.dispatchEvent(new Event("blur")));
    await script("你还在吗？");
    await send(page, "在吗");
    await expect(chat(page).getByText("你还在吗？")).toBeVisible();
    await expect(contact(page)).toHaveAttribute("aria-label", "星璃，1 条未读");
    await expect(page.locator("[data-workbench-item='nbook.agent.activity']")).toContainText("1 条新消息");
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(contact(page)).toHaveAttribute("aria-label", "星璃");
    // 没有可写的时这一条不画：按“含新消息的条目”数，不按条目在不在。
    await expect(page.locator("[data-workbench-item='nbook.agent.activity']", {hasText: "新消息"})).toHaveCount(0);
});

/** 未读线后面紧跟的那一轮的文字：线画在含第一条未读回复的那一轮之前（agent/conversation.md 输出 55）。 */
const afterUnreadLine = (scope: ReturnType<Page["locator"]>) => scope.locator("[data-unread-divider]").evaluate((line) => line.nextElementSibling?.textContent ?? "");

test("验收 2：未读线只标打开时就未读的回复：失焦时到的这次不画，切走再回来画在那一轮前、第一轮前有“今天”；拿回焦点后角标清零线还在，看着时到的不多画", async ({page}) => {
    await openBot(page);
    await expect(contact(page)).toHaveAttribute("aria-label", "星璃");
    // 看着时说的一句：之后单独跑这一条时会话里也有消息。
    await script("在的。");
    await send(page, "你好");
    await expect(chat(page).getByText("在的。")).toBeVisible();
    await expect(chat(page).locator("[data-day-divider]").first()).toHaveText("今天");
    await expect(chat(page).locator("[data-unread-divider]")).toHaveCount(0);

    await page.evaluate(() => window.dispatchEvent(new Event("blur")));
    await script("你先忙，回来再看。");
    await send(page, "我去改稿");
    await expect(chat(page).getByText("你先忙，回来再看。")).toBeVisible();
    await expect(contact(page)).toHaveAttribute("aria-label", "星璃，1 条未读");
    // 开着时到的不画线：线在这次打开时就定了。
    await expect(chat(page).locator("[data-unread-divider]")).toHaveCount(0);

    // 切到一个普通会话再点回她：这是又一次打开。普通会话里没有线。
    await newAgentSession(page);
    await expect(chat(page).locator("[data-day-divider]")).toHaveCount(0);
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await contact(page).click();
    await expect(chat(page).getByText("你先忙，回来再看。")).toBeVisible();
    await expect(chat(page).locator("[data-unread-divider]")).toHaveText("以下是新消息");
    expect(await afterUnreadLine(chat(page))).toContain("你先忙，回来再看。");
    await expect(contact(page)).toHaveAttribute("aria-label", "星璃");
    await expect(chat(page).locator("[data-unread-divider]")).toHaveCount(1);

    await script("好的，我在。");
    await send(page, "回来了");
    await expect(chat(page).getByText("好的，我在。")).toBeVisible();
    await expect(chat(page).locator("[data-unread-divider]")).toHaveCount(1);
    expect(await afterUnreadLine(chat(page))).toContain("你先忙，回来再看。");
});

/** 输入一条斜杠命令并执行：第一次回车选中菜单里的命令，第二次发出去。 */
async function runCommand(page: Page, text: string): Promise<void> {
    await input(page).click();
    await page.keyboard.type(text);
    await page.keyboard.press("Enter");
    await page.keyboard.press("Enter");
}

/** 当前消息流里重取与清空的线：别的用例在同一条主对话里留下的线也在，所以按数量的变化断言。 */
const contextLines = (page: Page, text: string) => chat(page).locator("[data-divider]", {hasText: text});

test("conversation.md 输出 66：bot 的 /clear 留在同一条主对话：旧消息还在、出现“已清空上下文”的线（不能展开），下一次请求不含旧话；/ 菜单里有 reload 与 clear", async ({page}) => {
    await openBot(page);
    await script("清空前的回复甲", "清空前的回复乙");
    await send(page, "清空前的暗号：蓝鲸");
    await expect(chat(page).getByText("清空前的回复甲")).toBeVisible();
    await send(page, "第二句");
    await expect(chat(page).getByText("清空前的回复乙")).toBeVisible();
    // 前提：清空之前，模型看得到前面的话。
    const before = JSON.stringify((await requests()).at(-1)!.messages);
    expect(before).toContain("清空前的暗号：蓝鲸");
    expect(before).toContain("清空前的回复甲");
    const lines = await contextLines(page, "已清空上下文").count();

    // bot 档的命令菜单有 reload 与 clear，说明是 bot 档的写法。
    await input(page).click();
    await page.keyboard.type("/");
    await expect(page.getByRole("option", {name: /\/reload/u})).toContainText("重新读取人设与记忆");
    await expect(page.getByRole("option", {name: /\/clear/u})).toContainText("清空模型看到的上下文");
    await page.keyboard.press("Escape");
    await page.keyboard.press("Control+A");
    await page.keyboard.press("Backspace");

    await runCommand(page, "/clear");
    await expect(contextLines(page, "已清空上下文")).toHaveCount(lines + 1);
    const line = contextLines(page, "已清空上下文").last();
    await expect(line.locator("button, [aria-expanded]")).toHaveCount(0);
    // 还是同一条主对话：旧消息留在消息流里，没有新建会话（头上仍是星璃）。
    await expect(chat(page).getByText("清空前的回复甲")).toBeVisible();
    await expect(chat(page).getByText("清空前的回复乙")).toBeVisible();
    await expect(handle(page).locator("[data-header-title]")).toHaveText("星璃");
    await expect(input(page)).toHaveText("");
    // 线在旧消息之后。
    expect(await chat(page).evaluate((root) => {
        const text = root.textContent ?? "";
        return text.lastIndexOf("清空前的回复乙") < text.lastIndexOf("已清空上下文");
    })).toBe(true);

    await script("清空后的回复");
    await send(page, "清空后的第一句");
    await expect(chat(page).getByText("清空后的回复")).toBeVisible();
    const after = JSON.stringify((await requests()).at(-1)!.messages);
    expect(after).toContain("清空后的第一句");
    expect(after).not.toContain("清空前的暗号：蓝鲸");
    expect(after).not.toContain("清空前的回复甲");
    expect(after).not.toContain("清空前的回复乙");
    // 刷新后线还在（来自日志，不是页面上的临时状态）。
    await page.reload();
    await enterIdeMode(page);
    await expect(contextLines(page, "已清空上下文")).toHaveCount(lines + 1);
    await expect(chat(page).getByText("清空前的回复甲")).toBeVisible();
});

test("conversation.md 输出 65、66：bot 档的 /reload 画“已重新读取人设与记忆”的线；运行中 /reload 与 /clear 都被拒：文字放回输入框、说明原因，线不多出来", async ({page}) => {
    await openBot(page);
    const reloaded = contextLines(page, "已重新读取人设与记忆");
    const cleared = contextLines(page, "已清空上下文");
    const [reloadedBefore, clearedBefore] = [await reloaded.count(), await cleared.count()];

    await runCommand(page, "/reload");
    await expect(reloaded).toHaveCount(reloadedBefore + 1);
    await expect(reloaded.last().locator("button, [aria-expanded]")).toHaveCount(0);
    // bot 档的线不写“规则文件”（会话档的写法）。
    await expect(chat(page).locator("[data-divider]", {hasText: "已重新读取规则文件"})).toHaveCount(0);
    await expect(input(page)).toHaveText("");

    // 运行中：被拒，文字放回，各自的说明；两种线的数量都不变。
    await control("/hold");
    await script("运行结束了");
    await send(page, "开一轮");
    await control("/hold/arrived");
    await runCommand(page, "/reload");
    await expect(chat(page).getByText("运行中不能重新读取，先停止。")).toBeVisible();
    // 放回的是命令：编辑器把行首的 /命令 画成一个标记，文字里不带斜杠。
    await expect(input(page)).toHaveText(/reload/u);
    await input(page).click();
    await page.keyboard.press("Control+A");
    await page.keyboard.press("Backspace");
    await runCommand(page, "/clear");
    await expect(chat(page).getByText("运行中不能清空，先停止。")).toBeVisible();
    await expect(input(page)).toHaveText(/clear/u);
    await expect(reloaded).toHaveCount(reloadedBefore + 1);
    await expect(cleared).toHaveCount(clearedBefore);
    await control("/hold/release");
    await expect(chat(page).getByText("运行结束了")).toBeVisible();
    await expect(reloaded).toHaveCount(reloadedBefore + 1);
    await expect(cleared).toHaveCount(clearedBefore);
});

const explorerRow = (page: Page, address: string) => page.locator(`[data-explorer-row="${address}"]`);
const editorTab = (page: Page) => page.locator("[data-editor-tab][aria-selected='true']");
const changeChip = (page: Page, name: string) => page.locator(".agent-file-changes__chip").filter({hasText: name});

test("bots.memory 验收 5：绑定作品的窗口里，资源管理器的“Bot”根下改 persona.md 保存，/reload 后下一次请求带这一句；bot 写记忆后，改动标签与回复正文里的 bot:// 链接都在编辑器里打开 bots://lyra/memory/a.md", async ({page}) => {
    const botDir = join(tmp, "state", "bots", "lyra");
    const sentence = "她说话时总带一点慢半拍的笑意。";
    await openBot(page);

    // 资源管理器的“Agent 设定”：Bot 根展开是星璃，下面有 persona.md 与 memory/，没有创建凭据。
    await expandSection(page, "agent");
    for (const address of ["bots://", "bots://lyra"]) {
        await expect(explorerRow(page, address)).toBeVisible();
        if (await explorerRow(page, address).getAttribute("aria-expanded") !== "true") await explorerRow(page, address).click();
        await expect(explorerRow(page, address)).toHaveAttribute("aria-expanded", "true");
    }
    await expect(explorerRow(page, "bots://lyra/persona.md")).toBeVisible();
    await expect(explorerRow(page, "bots://lyra/memory")).toBeVisible();
    await expect(explorerRow(page, "bots://lyra/.created.json")).toHaveCount(0);

    // 在编辑器里改人设并保存。
    await explorerRow(page, "bots://lyra/persona.md").dblclick();
    await expect(editorTab(page)).toHaveAttribute("title", "bots://lyra/persona.md");
    const prose = page.locator("[data-editor-group-active] [data-editor-kind='nbook.editor.markdown']:visible [data-editor-prose]");
    await prose.locator("p").last().click();
    await expect(prose).toBeFocused();
    await page.keyboard.press("Control+End");
    await page.keyboard.type(sentence);
    await page.keyboard.press("Control+s");
    await expect.poll(() => readFile(join(botDir, "persona.md"), "utf8")).toContain(sentence);

    // 快照不即时变：这一次请求还没有新句子；/reload 之后的下一次请求才有。
    await script("改之前的回复");
    await send(page, "先问一句");
    await expect(chat(page).getByText("改之前的回复")).toBeVisible();
    expect(JSON.stringify((await requests()).at(-1)!.messages)).not.toContain(sentence);
    const reloaded = contextLines(page, "已重新读取人设与记忆");
    const reloadedBefore = await reloaded.count();
    await runCommand(page, "/reload");
    await expect(reloaded).toHaveCount(reloadedBefore + 1);
    await script("改之后的回复");
    await send(page, "再问一句");
    await expect(chat(page).getByText("改之后的回复")).toBeVisible();
    expect(JSON.stringify((await requests()).at(-1)!.messages)).toContain(sentence);

    // bot 写记忆：自己的目录不问；点改动标签在编辑器里开 bots://lyra/memory/a.md。
    await script({tool: "write", args: {path: "bot://memory/a.md", content: "# 暗号\n\n蓝鲸。\n"}}, "记下了，在这里：[那份记忆](bot://memory/a.md)");
    await send(page, "把暗号记下来");
    await expect(chat(page).getByText("记下了，在这里：")).toBeVisible();
    await expect.poll(() => readFile(join(botDir, "memory", "a.md"), "utf8").catch(() => "")).toContain("蓝鲸");
    await expect(changeChip(page, "a.md")).toHaveAttribute("title", "bots://lyra/memory/a.md");
    await changeChip(page, "a.md").click();
    await expect(editorTab(page)).toHaveAttribute("title", "bots://lyra/memory/a.md");

    // 关掉这个标签，再点回复正文里的链接：同一个地址在编辑器里打开。
    await editorTab(page).click();
    await page.keyboard.press("Control+w");
    await expect(page.locator("[data-editor-tab][title=\"bots://lyra/memory/a.md\"]")).toHaveCount(0);
    await chat(page).getByText("那份记忆").click();
    await expect(editorTab(page)).toHaveAttribute("title", "bots://lyra/memory/a.md");
});

/** 1×1 的 PNG：书房的面板里发附件用。 */
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

/** 书房（`/`，没有绑定作品）案头的看板娘与从右边滑出的面板（agent/conversation.md 输出 54）。 */
const mascot = (page: Page) => page.locator("[data-desk-companion-button]");
const panel = (page: Page) => page.getByRole("dialog", {name: "星璃"});
const deskInput = (page: Page) => panel(page).getByRole("textbox", {name: "消息输入框"});

async function openShelf(page: Page): Promise<void> {
    // 作者界面的宽版：内容列居中、看板娘在案头右端。
    await page.setViewportSize({width: 1440, height: 900});
    await page.goto(new URL("/", server.url).href);
    await expect(page.locator("[data-shelf-desk]")).toBeVisible();
}

async function deskSend(page: Page, text: string): Promise<void> {
    await deskInput(page).click();
    await page.keyboard.type(text);
    await page.keyboard.press("Enter");
}

test("验收 4：书房里点看板娘，右边滑出她的主对话、书房不压暗；看着时到的回复不算未读，失焦时到的算：关上后看板娘带计数与那句话，拿回焦点再打开清零", async ({page}) => {
    await openShelf(page);
    // 前面的用例都看过了：从没有未读开始。
    await expect(mascot(page)).toHaveAttribute("aria-label", "星璃");
    await expect(page.locator("[data-desk-badge]")).toHaveCount(0);
    await mascot(page).click();
    await expect(panel(page)).toBeVisible();
    await expect(panel(page).locator("[data-header-title]")).toHaveText("星璃");
    await expect(deskInput(page)).toBeFocused();
    // 不压暗：没有遮罩，书架左边点得到的还是书架。
    const shelfPoint = await page.evaluate(() => (document.elementFromPoint(200, 450)?.closest("[data-bookshelf-page]") ?? null) !== null);
    expect(shelfPoint).toBe(true);

    await script("书房里也能聊。");
    await deskSend(page, "你好");
    await expect(panel(page).getByText("书房里也能聊。")).toBeVisible();

    await page.evaluate(() => window.dispatchEvent(new Event("blur")));
    await script("你回书架了吗？");
    await deskSend(page, "回头见");
    await expect(panel(page).getByText("你回书架了吗？")).toBeVisible();
    // 看着时到的那句已交“看到”：只多出失焦时到的这一句。
    await expect(mascot(page)).toHaveAttribute("aria-label", "星璃，1 条未读");

    // 输入框里按 Esc 关面板，焦点回到看板娘；角标与气泡露出来。
    await deskInput(page).click();
    await page.keyboard.press("Escape");
    await expect(panel(page)).toHaveCount(0);
    await expect(mascot(page)).toBeFocused();
    await expect(page.locator("[data-desk-badge]")).toHaveText("1");
    await expect(page.locator("[data-desk-bubble]")).toContainText("你回书架了吗？");
    // 案头窄于 720px（看板娘缩到 96px）：气泡放不下，只留角标。
    await page.setViewportSize({width: 700, height: 900});
    await expect(page.locator("[data-desk-bubble]")).toBeHidden();
    await expect(page.locator("[data-desk-badge]")).toHaveText("1");
    await page.setViewportSize({width: 1440, height: 900});
    await expect(page.locator("[data-desk-bubble]")).toBeVisible();

    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await mascot(page).click();
    await expect(panel(page)).toBeVisible();
    await expect(mascot(page)).toHaveAttribute("aria-label", "星璃");
    // 面板每打开一次重新定未读线：关着时没看到的那句前面有线（agent/conversation.md 输出 55）。
    await expect(panel(page).locator("[data-unread-divider]")).toHaveCount(1);
    expect(await afterUnreadLine(panel(page))).toContain("你回书架了吗？");
    await panel(page).locator("[data-header-close]").click();
    await expect(panel(page)).toHaveCount(0);
    await expect(page.locator("[data-desk-badge]")).toHaveCount(0);
    // 再打开：都看过了，没有线。
    await mascot(page).click();
    await expect(panel(page).getByText("你回书架了吗？")).toBeVisible();
    await expect(panel(page).locator("[data-day-divider]").first()).toBeVisible();
    await expect(panel(page).locator("[data-unread-divider]")).toHaveCount(0);
    await panel(page).locator("[data-header-close]").click();
    await expect(panel(page)).toHaveCount(0);
});

test("验收 4：书房的面板里（没有作品）发附件、@ 菜单压在面板上、文字能拖选", async ({page}) => {
    await openShelf(page);
    await mascot(page).click();
    await expect(deskInput(page)).toBeFocused();

    await script("收到图了");
    await panel(page).locator(".acv-composer__file-input").setInputFiles({name: "封面.png", mimeType: "image/png", buffer: PNG});
    await expect(panel(page).getByRole("list", {name: "附件"}).getByRole("listitem")).toHaveCount(1);
    await deskSend(page, "看这张");
    const reply = panel(page).getByText("收到图了");
    await expect(reply).toBeVisible();

    // 拖选回复里的字：面板没有拖动手势，选区里有字。
    const box = (await reply.boundingBox())!;
    await page.mouse.move(box.x + 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width - 2, box.y + box.height / 2, {steps: 5});
    await page.mouse.up();
    expect(await page.evaluate(() => window.getSelection()?.toString() ?? "")).toContain("收到图");
    await expect(panel(page)).toBeVisible();

    // @ 菜单是页面浮层档，压在面板（侧面板档）上：菜单中心点命中的是菜单。
    await deskInput(page).click();
    await page.keyboard.type("@");
    const menu = page.locator("[data-suggestion-menu]");
    await expect(menu).toBeVisible();
    // 菜单在面板的范围里（不然命中菜单说明不了它压在面板上）。
    const panelLeft = await panel(page).evaluate((node) => node.getBoundingClientRect().left);
    expect((await menu.boundingBox())!.x).toBeGreaterThanOrEqual(panelLeft);
    const hit = await menu.evaluate((node) => {
        const rect = node.getBoundingClientRect();
        return node.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
    });
    expect(hit).toBe(true);
    // 菜单开着时 Esc 只收菜单，面板还在。
    await page.keyboard.press("Escape");
    await expect(menu).toBeHidden();
    await expect(panel(page)).toBeVisible();
});

test("验收 4：桌面窗口外框下，面板让出窗口按钮那一行：头上的“关闭”在 36px 之下", async ({page}) => {
    // 只设外框的属性（不装壳的能力标记，免得首次启动向导挡住）：面板的上沿取 `--nb-side-panel-inset-top`。
    await page.addInitScript(() => {
        const mark = (): boolean => document.documentElement !== null && (document.documentElement.setAttribute("data-desktop-frame", ""), true);
        if (!mark()) {
            const observer = new MutationObserver(() => void (mark() && observer.disconnect()));
            observer.observe(document, {childList: true});
        }
    });
    await openShelf(page);
    await mascot(page).click();
    const close = panel(page).locator("[data-header-close]");
    await expect(close).toBeVisible();
    const top = await panel(page).evaluate((node) => node.getBoundingClientRect().top);
    expect(top).toBe(36);
    expect((await close.boundingBox())!.y).toBeGreaterThanOrEqual(36);
});

// ---- 新建、删除与置顶（docs/specs/bots/bots.md 验收 7、bots/view.md 验收 7、agent/conversation.md 验收 17） ----
// 新建的 bot 默认也叫“星璃”：下面都按联系人的键（`nbook.bots/<bot id>`）与设置里那一排的 `data-value`（bot id）定位，不按名字。

const aux = (page: Page) => page.locator("[data-rail=\"auxiliarybar\"]");
const stripContact = (page: Page, key: string) => aux(page).locator(`[data-strip-contact='${key}']`);
const botList = (page: Page) => page.locator("[data-messages-page=bot]");
const listRow = (page: Page, key: string) => botList(page).locator(`[data-messages-contact='${key}']`);
const LYRA = "nbook.bots/lyra";
const keyOf = (botId: string): string => `nbook.bots/${botId}`;

/** 作者界面的宽版（右栏展开成列表后聊天区与列表都放得下）。减弱动效：换位与展开不用等过渡。 */
async function newWindowContext(browser: import("@playwright/test").Browser) {
    return browser.newContext({reducedMotion: "reduce", viewport: {width: 1440, height: 900}});
}

async function openWorkbench(page: Page): Promise<void> {
    await page.goto(new URL("/?project=book", server.url).href);
    await enterIdeMode(page);
    await expect(page.locator("[data-explorer-row]").first()).toBeVisible();
    await expect(aux(page).locator("[data-strip-contact]").first()).toBeVisible();
}

const settingsBotPage = (page: Page) => page.locator("[data-bot-settings]");

/** 打开作品窗口里的设置，走到“Bot”页（同 bot-settings.e2e.ts）。 */
async function openBotSettings(page: Page): Promise<void> {
    await openSettingsAt(page, "bots");
    await expect(settingsBotPage(page)).toHaveAttribute("data-state", "ready");
}

/** 设置的“Bot”页里点“添一位”、选预设（缺省“星璃”）、不改名字（默认就是预设名）直接新建；等那一排多出一个，返回末尾那个的 bot id。 */
async function createBot(page: Page, preset?: "助手"): Promise<string> {
    const items = settingsBotPage(page).locator("[data-bot-strip] [role=radio]");
    const before = await items.count();
    await settingsBotPage(page).locator("[data-bot-create='strip']").click();
    const dialog = page.locator("[data-new-bot-dialog]");
    if (preset !== undefined) await dialog.locator("[data-new-bot-presets]").getByRole("radio", {name: preset}).click();
    await dialog.locator("[data-new-bot-confirm]").click();
    await expect(dialog).toHaveCount(0);
    await expect(items).toHaveCount(before + 1);
    return (await items.last().getAttribute("data-value"))!;
}

/** 设置的“Bot”页里选中这个 bot，点末尾的删除、确认；等那一排没有她。 */
async function removeBot(page: Page, botId: string): Promise<void> {
    const item = settingsBotPage(page).locator(`[data-bot-strip] [data-value='${botId}']`);
    await item.click();
    await expect(item).toHaveAttribute("aria-checked", "true");
    await settingsBotPage(page).locator("[data-bot-remove]").click();
    await page.getByRole("alertdialog").getByRole("button", {name: "删除"}).click();
    await expect(item).toHaveCount(0);
}

/** 聊天区的输入框被“找不到 bot”或“选一个 bot”的盖层盖着：输入框中心点命中的是盖层，点不到、发不了话（盖层下面的聊天区还在页面里）。 */
const coveredByCover = (page: Page): Promise<boolean> => input(page).evaluate((node) => {
    const rect = node.getBoundingClientRect();
    return document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)?.closest("[data-messages-cover]") != null;
});

type Surface = "strip" | "list";

/** 右栏收着时是头像列（侧轨），展开时是 bot 一页的列表；换到想看的那个。 */
async function showSurface(page: Page, surface: Surface): Promise<void> {
    const wanted = surface === "list" ? "expanded" : "collapsed";
    if (await aux(page).getAttribute("data-rail-state") !== wanted) {
        await aux(page).locator("[data-rail-toggle]").click();
    }
    await expect(aux(page)).toHaveAttribute("data-rail-state", wanted);
    if (surface === "list") await expect(botList(page)).toBeVisible();
}

/** 这几个联系人在头像列或列表里从上到下的次序（只留 `among` 里的键，别的 bot 不参与比较）。 */
async function orderOf(page: Page, surface: Surface, among: readonly string[]): Promise<string[]> {
    await showSurface(page, surface);
    const attribute = surface === "list" ? "data-messages-contact" : "data-strip-contact";
    const all = await (surface === "list" ? botList(page) : aux(page)).locator(`[${attribute}]`).evaluateAll((elements, name) => elements.map((element) => element.getAttribute(name) ?? ""), attribute);
    return all.filter((key) => among.includes(key));
}

/** 在这个联系人上右键，选菜单里的“置顶”或“取消置顶”。 */
async function pinViaMenu(page: Page, surface: Surface, key: string, action: "置顶" | "取消置顶"): Promise<void> {
    await showSurface(page, surface);
    await (surface === "list" ? listRow(page, key) : stripContact(page, key)).click({button: "right"});
    await page.locator("[data-menu-panel] [role=menuitem]", {hasText: new RegExp(`^${action}$`, "u")}).click();
}

test("conversation.md 验收 17：两个 bot（星璃与新建的一个）：置顶新建的那个，bot 一页与头像列里她都在最前、行上有图钉；星璃收到一条回复后排在没置顶的最前；取消置顶后按最近消息排，星璃在前；键盘在行上按 Shift+F10 选“置顶”之后焦点仍在这一行", async ({browser}) => {
    const context = await newWindowContext(browser);
    const settingsPage = await context.newPage();
    await openWorkbench(settingsPage);
    await openBotSettings(settingsPage);
    const botId = await createBot(settingsPage);
    const created = keyOf(botId);
    const both = [LYRA, created];

    const page = await context.newPage();
    await openBot(page);
    await script("我在这儿，Master。");
    await send(page, "在吗");
    await expect(chat(page).getByText("我在这儿，Master。")).toBeVisible();
    // 起点：星璃有最近的一句话，新建的没有：按最近消息排，星璃在前，两个都没置顶。
    await expect.poll(() => orderOf(page, "list", both)).toEqual([LYRA, created]);
    await expect.poll(() => orderOf(page, "strip", both)).toEqual([LYRA, created]);
    await expect(aux(page).locator("[data-contact-pinned]")).toHaveCount(0);

    // 键盘：行上 Shift+F10 出菜单，选“置顶”。新建的排到最前、行上有图钉，焦点仍在这一行（换位之后没丢）。
    await showSurface(page, "list");
    await listRow(page, created).focus();
    await expect(listRow(page, created)).toBeFocused();
    await page.keyboard.press("Shift+F10");
    const pinItem = page.locator("[data-menu-panel] [role=menuitem]", {hasText: /^置顶$/u});
    await expect(pinItem).toBeVisible();
    await expect(pinItem).toBeFocused();
    await page.keyboard.press("Enter");
    await expect.poll(() => orderOf(page, "list", both)).toEqual([created, LYRA]);
    await expect(listRow(page, created)).toHaveAttribute("data-contact-pinned", /.*/u);
    await expect(listRow(page, created).locator("[data-messages-pin]")).toHaveCount(1);
    await expect(listRow(page, LYRA)).not.toHaveAttribute("data-contact-pinned");
    await expect(listRow(page, LYRA).locator("[data-messages-pin]")).toHaveCount(0);
    await expect(listRow(page, created)).toBeFocused();
    // 头像列里也是她在最前、带置顶标记。
    await expect.poll(() => orderOf(page, "strip", both)).toEqual([created, LYRA]);
    await expect(stripContact(page, created)).toHaveAttribute("data-contact-pinned", /.*/u);
    await expect(stripContact(page, LYRA)).not.toHaveAttribute("data-contact-pinned");

    // 星璃又收到一条回复：她排在没置顶的最前，也就是第二位；置顶的仍在最前。
    await script("好的，我记下了。");
    await send(page, "第二句");
    await expect(chat(page).getByText("好的，我记下了。")).toBeVisible();
    await expect.poll(() => orderOf(page, "strip", both)).toEqual([created, LYRA]);
    await expect.poll(() => orderOf(page, "list", both)).toEqual([created, LYRA]);

    // 取消置顶：按最近消息排，星璃在前；图钉与标记都没了。
    await pinViaMenu(page, "strip", created, "取消置顶");
    await expect.poll(() => orderOf(page, "strip", both)).toEqual([LYRA, created]);
    await expect.poll(() => orderOf(page, "list", both)).toEqual([LYRA, created]);
    await expect(aux(page).locator("[data-contact-pinned]")).toHaveCount(0);
    await expect(botList(page).locator("[data-messages-pin]")).toHaveCount(0);

    await removeBot(settingsPage, botId);
    await context.close();
});

test("view.md 验收 7：两个窗口都开着消息视图，两个都没回过话的 bot：第一个窗口里置顶先建的那个，两个窗口的 bot 一页与头像列都随即把她排在最前；第二个窗口里取消置顶，两处随即回到置顶之前的次序（后建的在前）", async ({browser}) => {
    const context = await newWindowContext(browser);
    const settingsPage = await context.newPage();
    await openWorkbench(settingsPage);
    await openBotSettings(settingsPage);
    const first = await createBot(settingsPage);
    const second = await createBot(settingsPage);
    const [earlier, later] = [keyOf(first), keyOf(second)];
    const both = [earlier, later];

    const windowA = await context.newPage();
    const windowB = await context.newPage();
    await openWorkbench(windowA);
    await openWorkbench(windowB);
    /** 两个窗口的两处：A 与 B 各看头像列与 bot 一页。 */
    const expectEverywhere = async (wanted: readonly string[]): Promise<void> => {
        for (const page of [windowA, windowB]) {
            for (const surface of ["strip", "list"] as const) await expect.poll(() => orderOf(page, surface, both), {message: `${surface} 的次序`}).toEqual(wanted);
        }
    };

    // 起点：两个都没回过话，新建的在前。
    await expectEverywhere([later, earlier]);

    await pinViaMenu(windowA, "strip", earlier, "置顶");
    await expectEverywhere([earlier, later]);
    await showSurface(windowB, "strip");
    await expect(stripContact(windowB, earlier)).toHaveAttribute("data-contact-pinned", /.*/u);
    await showSurface(windowB, "list");
    await expect(listRow(windowB, earlier)).toHaveAttribute("data-contact-pinned", /.*/u);

    await pinViaMenu(windowB, "strip", earlier, "取消置顶");
    await expectEverywhere([later, earlier]);
    await expect(aux(windowA).locator("[data-contact-pinned]")).toHaveCount(0);
    await expect(aux(windowB).locator("[data-contact-pinned]")).toHaveCount(0);

    await removeBot(settingsPage, second);
    await removeBot(settingsPage, first);
    await context.close();
});

// 重启服务端：放在最后，后面的用例不受影响。
test("bots.md 验收 7：消息视图开着新建的 bot 的主对话时在设置里删掉她：回到“选一个 bot 开始聊天”；重启服务端、重新加载页面后恢复上次停在的会话，盖“找不到这个 bot。”，不能发话", async ({browser}) => {
    const context = await newWindowContext(browser);
    const settingsPage = await context.newPage();
    await openWorkbench(settingsPage);
    await openBotSettings(settingsPage);
    const botId = await createBot(settingsPage);
    const created = keyOf(botId);

    // 两个窗口：一个开着她的主对话，另一个在设置里删她。
    const viewPage = await context.newPage();
    await openWorkbench(viewPage);
    await stripContact(viewPage, created).click();
    await expect(stripContact(viewPage, created)).toHaveAttribute("aria-current", "true");
    await expect(input(viewPage)).toBeVisible();
    // 打开期间盖层先盖着、打开完淡出：等它撤掉，再看输入框点得到。
    await expect(viewPage.locator("[data-messages-cover]")).toHaveCount(0);
    expect(await coveredByCover(viewPage)).toBe(false);
    await expect(viewPage.locator("[data-messages-pick-bot]")).toHaveCount(0);

    await removeBot(settingsPage, botId);
    await expect(viewPage.locator("[data-messages-pick-bot]")).toBeVisible();
    await expect(viewPage.locator("[data-messages-pick-bot]")).toHaveText("选一个 bot 开始聊天");
    await expect(stripContact(viewPage, created)).toHaveCount(0);
    await expect(stripContact(viewPage, LYRA)).toBeVisible();
    expect(await coveredByCover(viewPage)).toBe(true);

    // 重启服务端（同一个端口，浏览器里记着的最近会话按来源存）、重新加载：恢复到被删 bot 的主对话，盖“找不到”，输入框不在。
    const port = Number(new URL(server.url).port);
    await settingsPage.close();
    expect(await server.stop()).toBe(0);
    server = await startProductServer(join(tmp, "state"), port);
    await viewPage.reload();
    await expect(viewPage.locator("[data-messages-missing]")).toHaveText("找不到这个 bot。");
    expect(await coveredByCover(viewPage)).toBe(true);
    await expect(viewPage.locator("[data-messages-pick-bot]")).toHaveCount(0);
    await context.close();
});

test("t35：503 用完重发后出错：重发行在、错误块按原因写、没有“重新生成”；空着回车继续，那句话只发一次", async ({page}) => {
    const before = (await requests()).length;
    await script({status: 503, headers: {"retry-after": "3"}}, {status: 503, headers: {"retry-after": "3"}});
    await openBot(page);
    await send(page, "你好星璃");
    await expect(chat(page).locator("[data-retry-notice]")).toBeVisible();
    await expect(chat(page).locator("[data-retry-notice]")).toContainText("模型服务繁忙（503）");
    await expect(chat(page).getByText("模型服务繁忙（503）。")).toBeVisible();
    await expect(chat(page).locator("[data-retry-notice]")).toHaveCount(0);
    await expect(chat(page).locator("[data-agent-composer]")).toHaveAttribute("data-resume", "error");
    // bot 档不放开“重试”（回退再跑）：消息上没有“重新生成”。
    const assistant = chat(page).locator(".acv-message[data-role='assistant']").last();
    await assistant.hover();
    await expect(assistant.getByRole("button", {name: "重新生成"})).toHaveCount(0);
    expect((await requests()).length - before).toBe(2);

    await script("我在呢");
    await input(page).click();
    await page.keyboard.press("Enter");
    await expect(chat(page).getByText("我在呢")).toBeVisible();
    const sent = (await requests()).slice(before);
    expect(sent).toHaveLength(3);
    expect(JSON.stringify(sent.at(-1)!.messages).split("你好星璃")).toHaveLength(2);
});
