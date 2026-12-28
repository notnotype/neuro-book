/**
 * 消息视图的侧轨版式在真实 Chrome 里的验收（docs/specs/agent/conversation.md 输出 44、57、82，docs/specs/workbench/views.md 输出 21、22，
 * docs/specs/ui/workbench-layout.md 输出 50）：生产构建的后端与前端，项目与设置是真的（首次启动建出星璃），模型是 Bun 子进程里的本机端点。
 * 只按元素标记约定定位，不读业务代码；等页面上可观察的变化，不按时长等待。
 *
 * 浮动窗里的视图段在 agent-messages-float.e2e.ts；名单的搜索（多于 8 个才有）、加号建 bot 与派出去的活在 bots-dispatch.e2e.ts。
 */

import {spawn} from "node:child_process";
import {randomUUID} from "node:crypto";
import {mkdir, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {expect, test} from "@playwright/test";
import type {Page} from "@playwright/test";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {localModelSettings} from "nbook/plugins/agent/testing/endpoint";

import {choosePickedProfile} from "./agent-chat";
import {enterIdeMode, PACKAGE_ROOT, startProductServer, track} from "./fixtures";
import type {ProcessHandle, ProductServer} from "./fixtures";
import {boxOf, rail, railSegment, savedDoc, sectionOf} from "./support/side-rail";

let tmp = "";
let server: ProductServer;
let endpoint: ProcessHandle & {control: string; child: ReturnType<typeof spawn>};

async function control(path: string, body?: unknown): Promise<unknown> {
    const response = await fetch(`${endpoint.control}${path}`, body === undefined ? {} : {method: "POST", body: JSON.stringify(body)});
    return response.json();
}
const script = (...replies: unknown[]) => control("/script", replies);

/** 建一个状态根：一个作品、指向本机端点的模型设置；没有任何会话。 */
async function prepareState(root: string, baseUrl: string): Promise<string> {
    const projectDir = join(root, "Book");
    const stateRoot = join(root, "state");
    const id = randomUUID();
    await mkdir(join(projectDir, ".nbook"), {recursive: true});
    await writeFile(join(projectDir, ".nbook/project.json"), JSON.stringify({schema: 1, id}));
    await writeFile(join(projectDir, "第一章.md"), "开头。\n");
    await mkdir(join(stateRoot, "user"), {recursive: true});
    await writeFile(join(stateRoot, "projects.json"), JSON.stringify({schema: 1, projects: [{id, name: "book", path: projectDir}]}));
    await writeFile(join(stateRoot, "settings.json"), JSON.stringify({...localModelSettings(baseUrl), "nbook.agent/approvalMode": "ask"}));
    return stateRoot;
}

let endpointUrl = "";

test.beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-e2e", "agent-messages-rail");
    const child = spawn("bun", [join("e2e", "support", "agent-endpoint.ts")], {cwd: PACKAGE_ROOT, stdio: ["pipe", "pipe", "pipe"]});
    const handle = track(child);
    const [, baseUrl, controlUrl] = await handle.waitFor(/READY (\S+) (\S+)/u);
    endpoint = {...handle, control: controlUrl!, child};
    endpointUrl = baseUrl!;
    server = await startProductServer(await prepareState(tmp, endpointUrl));
});

test.afterAll(async () => {
    expect(await server.stop()).toBe(0);
    endpoint.child.stdin?.end();
    await endpoint.exit;
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

// 作者界面的宽版：右栏展开到 300 之后编辑区与聊天区都放得下。
test.use({viewport: {width: 1440, height: 900}});

const CONVERSATION_VIEW = "nbook.agent.conversation";
const SESSIONS_VIEW = "nbook.agent.session-groups";
const EXTERNAL_CHATS_VIEW = "nbook.agent.external-chats";
/** “扮演”的设定与存档视图：缺省也在右栏，排在最后。 */
const ROLEPLAY_RADAR_VIEW = "nbook.roleplay.radar";
/** 工作流插件的“工作流运行”视图。 */
const WORKFLOW_RUNS_VIEW = "nbook.workflow.runs";
const EXPLORER = "nbook.explorer";
const CHAPTER_CHEAT = "nbook.plot.chapter-cheat";
const LYRA = "nbook.bots/lyra";

const chat = (page: Page) => page.locator("[data-messages-chat]");
const input = (page: Page) => chat(page).getByRole("textbox", {name: "消息输入框"});
const handle = (page: Page) => page.locator(`[data-panel-tab="view:${CONVERSATION_VIEW}"]`);
const segment = (page: Page) => rail(page).locator('[data-rail-segment="main"] [data-messages-segment]');
const contact = (page: Page, key = LYRA) => rail(page).locator(`[data-strip-contact="${key}"]`);
/** 展开收起按钮：视图画的，收着与展开是同一个元素，都在底段（输出 50、57）。 */
const expandButton = (page: Page) => rail(page).locator("[data-rail-toggle]");
const listPanel = (page: Page) => page.locator("[data-messages-list-panel]");
const regionToggle = (page: Page) => page.locator('[data-titlebar-layout="auxiliarybar"]');
const band = (page: Page) => rail(page).locator("[data-tool-band]");
const entryOf = (page: Page, view: string) => band(page).locator(`[data-tool-entry="view:${view}"]`);
/** “会话”视图（输出 82）：会话面板的搜索、过滤、新对话与“自己开的”列表在它里面。 */
const groupsView = (page: Page) => page.locator("[data-session-groups]");
/** `data-panel-search` 是搜索框的外框（里面有过滤按钮），输入框在里面。 */
const panelSearchBox = (page: Page) => groupsView(page).locator("[data-panel-search]");
const panelSearch = (page: Page) => panelSearchBox(page).locator("input");
const createButton = (page: Page) => groupsView(page).locator("[data-panel-create]");
const ownRow = (page: Page, title: string) => groupsView(page).locator("[data-panel-row]", {hasText: title});

async function openWorkbench(page: Page): Promise<void> {
    await page.goto(new URL("/?project=book", server.url).href);
    await enterIdeMode(page);
    await expect(page.locator("[data-explorer-row]").first()).toBeVisible();
    await expect(segment(page)).toHaveAttribute("data-messages-segment-state", "collapsed");
}

/** 经命令面板执行一条命令：不依赖右轨里的按钮在不在。 */
async function palette(page: Page, text: string): Promise<void> {
    await page.keyboard.press("Control+Shift+P");
    await page.keyboard.type(text);
    await page.keyboard.press("Enter");
}

/** 点入口带上“会话”的入口，等视图出来（已是当前时不点：点当前的入口是收起区域）。 */
async function showSessionsView(page: Page): Promise<void> {
    if (!(await groupsView(page).isVisible())) await entryOf(page, SESSIONS_VIEW).click();
    await expect(groupsView(page)).toBeVisible();
}

/** 在“会话”视图里新建一段会话（回到消息视图出第一屏），改成唯一的名字。 */
async function createSession(page: Page, title: string): Promise<void> {
    await showSessionsView(page);
    await createButton(page).click();
    await choosePickedProfile(page);
    await expect(page.locator("[data-agent-welcome]")).toBeVisible();
    await input(page).click();
    await page.keyboard.type(`/rename ${title}`);
    await page.keyboard.press("Enter");
    await expect(handle(page).locator("[data-header-title]")).toHaveText(title);
}

/** 点右轨里的星璃，等聊天区换成她的主对话。 */
async function openLyra(page: Page): Promise<void> {
    await contact(page).click();
    await expect(handle(page).locator("[data-header-title]")).toHaveText("星璃");
    await expect(input(page)).toBeVisible();
}

/** 把右栏藏起来：标题栏的右栏开关，等视图段退成弱描边（视图此刻不可见）。 */
async function hideRegion(page: Page): Promise<void> {
    await regionToggle(page).click();
    await expect(regionToggle(page)).toHaveAttribute("aria-pressed", "false");
    await expect(segment(page)).toHaveAttribute("data-rail-weak", /.*/u);
}

// 覆盖 conversation.md 输出 44、57、82：停靠时对话的头在面板头里，左列没有“新建”；侧轨上没有新对话，新对话在“会话”视图的头上。
test("停靠时头在面板头里、左列没有“新建”：按标题不开列表、不展开右轨；新对话在“会话”视图里（输出 44、57、82）", async ({page}) => {
    await openWorkbench(page);
    await openLyra(page);
    await expect(page.locator("[data-agent-head]")).toBeHidden();
    await expect(page.locator("[data-header-new]")).toHaveCount(0);
    await expect(rail(page).locator("[data-messages-new-session]")).toHaveCount(0);
    await handle(page).click();
    await expect(listPanel(page)).toHaveCount(0);
    await expect(rail(page)).toHaveAttribute("data-rail-state", "collapsed");
    // 切到普通会话之后头照旧在面板头里，仍没有“新建”。
    await createSession(page, "头在面板头里");
    await expect(page.locator("[data-agent-head]")).toBeHidden();
    await expect(page.locator("[data-header-new]")).toHaveCount(0);
});

// 覆盖 conversation.md 输出 57“收着，一组头像”：入口带、bot 一组、底段只有展开按钮；当前 bot aria-current，开着普通会话时没有头像是当前；每一项带 data-rail-item。
test("收着：入口带、bot 一组、底段只有展开按钮；当前是 bot 时她 aria-current，开了普通会话后没有头像是当前", async ({page}) => {
    await openWorkbench(page);
    await openLyra(page);
    await expect(contact(page)).toHaveAttribute("aria-current", "true");
    // 没有新对话、最近会话、“全部 bot”与“会话历史”。
    await expect(rail(page).locator("[data-messages-new-session], [data-strip-session], [data-messages-open]")).toHaveCount(0);
    const foot = railSegment(page, "foot");
    await expect(foot.locator("[data-rail-toggle]")).toHaveCount(1);
    await expect(foot.locator("[data-rail-item]")).toHaveCount(1);
    await expect(expandButton(page)).toHaveAttribute("aria-expanded", "false");
    // 底段在 bot 一组下面。
    expect((await boxOf(expandButton(page))).y).toBeGreaterThan((await boxOf(contact(page))).y);
    await expect(rail(page).locator("[data-strip-contact]:not([data-rail-item]), [data-rail-toggle]:not([data-rail-item])")).toHaveCount(0);

    await createSession(page, "雨夜整理");
    await expect(contact(page)).not.toHaveAttribute("aria-current");
    await openLyra(page);
    await expect(contact(page)).toHaveAttribute("aria-current", "true");
});

// 覆盖 conversation.md 输出 57“收着”（未读是数字徽标）：失焦时到的回复记为未读，头像写 1，拿回焦点清零。
test("未读：窗口失焦时到的回复让星璃的头像写 1，拿回焦点后清零", async ({page}) => {
    await openWorkbench(page);
    await openLyra(page);
    await page.evaluate(() => window.dispatchEvent(new Event("blur")));
    await script("失焦时到的回复。");
    await input(page).click();
    await page.keyboard.type("在吗");
    await page.keyboard.press("Enter");
    await expect(chat(page).getByText("失焦时到的回复。")).toBeVisible();
    await expect(contact(page)).toHaveAttribute("aria-label", "星璃，1 条未读");
    await expect(contact(page)).toContainText("1");
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(contact(page)).toHaveAttribute("aria-label", "星璃");
});

// 覆盖 conversation.md 输出 57“收着”（等你处理是 warning 色、形状与未读不同）：星璃等批准时她的头像带 data-strip-waiting，批完后消失。
test("等你处理：星璃等批准时，她的头像带 data-strip-waiting；批完后消失", async ({page}) => {
    await openWorkbench(page);
    await openLyra(page);
    await script({tool: "write", args: {path: "user://草稿.md", content: "内容"}}, "好的。");
    await input(page).click();
    await page.keyboard.type("写个草稿");
    await page.keyboard.press("Enter");
    await expect(chat(page).locator("[data-agent-dock]")).toBeVisible();
    try {
        // 切到一个普通会话：等你处理的是星璃的主对话，不是当前这一个。
        await createSession(page, "另一段会话");
        await expect(contact(page)).toHaveAttribute("data-strip-waiting", /.*/u);
    } finally {
        await openLyra(page);
        const expand = chat(page).locator("[data-dock-expand]");
        if (await expand.isVisible()) await expand.click();
        await chat(page).locator("[data-approval-decision='deny']").click();
    }
    await expect(contact(page)).not.toHaveAttribute("data-strip-waiting");
});

// 覆盖 conversation.md 输出 57“展开，一个 bot 一行”：名单一行一个 bot，没有页签与底部导航；顶行右端是视图段的加号（一个 bot 时没有搜索按钮）；
// 收起按钮还在底段、在名单下面。
test("展开：名单一个 bot 一行，没有页签与底部导航；顶行右端有加号、没有搜索按钮，收起按钮在名单下面", async ({page}) => {
    await openWorkbench(page);
    await openLyra(page);
    await expandButton(page).click();
    await expect(rail(page)).toHaveAttribute("data-rail-state", "expanded");
    await expect(segment(page)).toHaveAttribute("data-messages-segment-state", "expanded");
    await expect(listPanel(page)).toBeVisible();
    const row = listPanel(page).locator(`[data-messages-contact="${LYRA}"]`);
    await expect(row).toBeVisible();
    await expect(row).toContainText("星璃");
    await expect(listPanel(page).getByRole("tab")).toHaveCount(0);
    await expect(page.locator("[data-messages-nav]")).toHaveCount(0);

    await expect(listPanel(page).locator("[data-messages-add-bot]")).toBeVisible();
    await expect(listPanel(page).locator("[data-messages-search] input")).toBeVisible();
    // 顶部搜索与 Bots 标题在名单行上面。
    expect((await boxOf(listPanel(page).locator("[data-messages-head]"))).y + (await boxOf(listPanel(page).locator("[data-messages-head]"))).height).toBeLessThanOrEqual((await boxOf(row)).y + 4);
    // 收起按钮：同一个元素，在底段、名单下面。
    await expect(railSegment(page, "foot").locator("[data-rail-toggle]")).toBeVisible();
    await expect(expandButton(page)).toHaveAttribute("aria-expanded", "true");
    expect((await boxOf(expandButton(page))).y).toBeGreaterThanOrEqual((await boxOf(row)).y + (await boxOf(row)).height);

    // 加号开出预设（bots/view.md 输出 10）；Esc 关上、焦点回加号。建 bot 在 bots-dispatch.e2e.ts，这里不改共用的状态根。
    await listPanel(page).locator("[data-messages-add-bot]").click();
    await expect(page.locator("[data-add-bot-preset]").first()).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.locator("[data-add-bot]")).toHaveCount(0);
    await expect(listPanel(page).locator("[data-messages-add-bot]")).toBeFocused();
});

// 覆盖 conversation.md 输出 57“打开”：右栏隐藏时点右轨里的 bot，显示右栏、打开她的主对话，打开之后焦点交给聊天输入框。
test("揭示：右栏隐藏后点右轨里的 bot，右栏回来、聊天区换成她的主对话，焦点在输入框", async ({page}) => {
    await openWorkbench(page);
    await createSession(page, "先开着别的");
    await hideRegion(page);
    await contact(page).click();
    await expect(regionToggle(page)).toHaveAttribute("aria-pressed", "true");
    await expect(handle(page).locator("[data-header-title]")).toHaveText("星璃");
    await expect(input(page)).toBeFocused();
});

// 覆盖 conversation.md 输出 57“打开”、82（“自己开的”点一行同会话面板，在消息视图里打开）：右栏隐藏时点入口带上的“会话”先显示右栏；
// 点一行回到消息视图、聊天区换成那个会话，焦点在输入框。
test("“会话”视图：右栏隐藏时点它的入口先显示右栏；点“自己开的”一行回到消息视图、换成那个会话，焦点在输入框", async ({page}) => {
    await openWorkbench(page);
    await createSession(page, "揭示用的会话");
    await openLyra(page);
    await hideRegion(page);
    await entryOf(page, SESSIONS_VIEW).click();
    await expect(regionToggle(page)).toHaveAttribute("aria-pressed", "true");
    await expect(groupsView(page)).toBeVisible();
    // 消息视图被盖住时 bot 头像照样在侧轨上（常驻的视图段），不画当前那一圈。
    await expect(contact(page)).toBeVisible();
    await expect(contact(page)).not.toHaveAttribute("aria-current");
    await ownRow(page, "揭示用的会话").click();
    await expect(groupsView(page)).toBeHidden();
    await expect(handle(page).locator("[data-header-title]")).toHaveText("揭示用的会话");
    await expect(input(page)).toBeFocused();
});

// 覆盖 conversation.md 输出 57“收着，一组头像”：“会话”视图是当前时点 bot 头像，切回消息视图并打开那个 bot。
test("“会话”视图是当前时点星璃的头像：切回消息视图、打开她的主对话，焦点在输入框", async ({page}) => {
    await openWorkbench(page);
    await createSession(page, "点头像之前");
    await showSessionsView(page);
    await contact(page).click();
    await expect(groupsView(page)).toBeHidden();
    await expect(handle(page).locator("[data-header-title]")).toHaveText("星璃");
    await expect(contact(page)).toHaveAttribute("aria-current", "true");
    await expect(input(page)).toBeFocused();
});

// 覆盖 conversation.md 输出 57“打开”、82：右栏隐藏时在“会话”视图里新建，回到消息视图出现新会话的第一屏，焦点在聊天输入框。
test("新对话：在“会话”视图里新建，回到消息视图出现第一屏，焦点在输入框", async ({page}) => {
    await openWorkbench(page);
    await openLyra(page);
    await hideRegion(page);
    await entryOf(page, SESSIONS_VIEW).click();
    await expect(groupsView(page)).toBeVisible();
    await createButton(page).click();
    await choosePickedProfile(page);
    await expect(page.locator("[data-agent-welcome]")).toBeVisible();
    await expect(groupsView(page)).toBeHidden();
    await expect(input(page)).toBeFocused();
});

// 覆盖 views.md 输出 21“借用”（区域冷开就隐藏时当前那一节照样加载、借出视图段）与 conversation.md 输出 55、57：右栏收着刷新，不打开右栏，
// 右轨上一启动就有星璃；视图挂上了但不可见，不算看到，未读留着，打开右栏才清。
test("冷开就隐藏：右栏收着时刷新，不打开右栏，右轨上就有星璃；挂上视图不算看到，未读留着，打开右栏后才清零", async ({page}) => {
    await openWorkbench(page);
    await openLyra(page);
    await page.evaluate(() => window.dispatchEvent(new Event("blur")));
    await script("收起之前到的回复。");
    await input(page).click();
    await page.keyboard.type("在吗");
    await page.keyboard.press("Enter");
    await expect(chat(page).getByText("收起之前到的回复。")).toBeVisible();
    await expect(contact(page)).toHaveAttribute("aria-label", "星璃，1 条未读");
    await hideRegion(page);
    // 隐藏落进布局记录（开着作品时在项目分区里）：刷新后按它冷开。
    await expect.poll(async () => (await savedDoc(page, join(tmp, "Book", ".nbook", "storage.sqlite")))?.panels.auxiliarybar?.hidden).toBe(true);

    await page.reload();
    await enterIdeMode(page);
    await expect(page.locator("[data-explorer-row]").first()).toBeVisible();
    // 先确认右栏是隐藏着冷开的：右栏开着时下面几条在旧实现上也成立。
    await expect(regionToggle(page)).toHaveAttribute("aria-pressed", "false");
    await expect(contact(page)).toBeVisible();
    await expect(segment(page)).toHaveAttribute("data-messages-segment-state", "collapsed");
    // 视图挂上了、没显示：段是弱描边，聊天区看不见。
    await expect(segment(page)).toHaveAttribute("data-rail-weak", /.*/u);
    await expect(input(page)).toBeHidden();
    await expect(regionToggle(page)).toHaveAttribute("aria-pressed", "false");
    // 挂上不算看到：未读数原样留着（服务端的 seenSeq 没被推进）。
    await expect(contact(page)).toHaveAttribute("aria-label", "星璃，1 条未读");
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(contact(page)).toHaveAttribute("aria-label", "星璃，1 条未读");

    // 对照：打开右栏、聊天区看得见星璃的主对话之后，未读才清零。
    await regionToggle(page).click();
    await expect(regionToggle(page)).toHaveAttribute("aria-pressed", "true");
    await expect(chat(page).getByText("收起之前到的回复。")).toBeVisible();
    await expect(contact(page)).toHaveAttribute("aria-label", "星璃");
});

// 覆盖 conversation.md 输出 57“打开”：别的面板最大化时点右轨里的 bot，先退出最大化，再在消息视图里打开，焦点在输入框。
test("揭示：别的面板最大化时点右轨里的 bot，退出最大化、聊天区换成她的主对话、焦点在输入框", async ({page}) => {
    await openWorkbench(page);
    await createSession(page, "最大化之前的会话");
    const maximize = page.locator(`[data-panel-head="${await sectionOf(page, EXPLORER)}"] [data-panel-action="nbook.view.toggle-panel-maximized"]`);
    await maximize.click();
    await expect(maximize).toHaveAttribute("aria-pressed", "true");
    // 右轨不被最大化盖住，头像点得到。
    await contact(page).click();
    await expect(maximize).toHaveAttribute("aria-pressed", "false");
    await expect(handle(page).locator("[data-header-title]")).toHaveText("星璃");
    await expect(input(page)).toBeVisible();
    await expect(input(page)).toBeFocused();
});

// 覆盖 conversation.md 输出 57“打开”、82：命令“搜索会话”揭示“会话”视图并聚焦它的搜索框，不展开侧轨；右栏隐藏时先把它显示出来。
test("命令“搜索会话”：揭示“会话”视图并聚焦搜索；右栏隐藏时先显示出来", async ({page}) => {
    await openWorkbench(page);
    await openLyra(page);
    await palette(page, "搜索会话");
    await expect(groupsView(page)).toBeVisible();
    await expect(panelSearch(page)).toBeFocused();
    await expect(rail(page)).toHaveAttribute("data-rail-state", "collapsed");

    await entryOf(page, CONVERSATION_VIEW).click();
    await expect(input(page)).toBeVisible();
    await hideRegion(page);
    await palette(page, "搜索会话");
    await expect(regionToggle(page)).toHaveAttribute("aria-pressed", "true");
    await expect(groupsView(page)).toBeVisible();
    await expect(panelSearch(page)).toBeFocused();
});

// 覆盖 conversation.md 输出 57 末句：一进来还没有打开过会话时聊天区不盖“选一个 bot”，照旧能直接写（盖层只在开着的 bot 被撤下之后出，见 bots-chat.e2e.ts）。
// 要“没有打开过的会话”，共用的状态根里别的用例已经建过会话，所以用一个全新的。
test("一进来没有会话：聊天区不盖“选一个 bot”，输入框点得到", async ({page}) => {
    const root = await createTestTmpRoot("neuro-book-e2e", "agent-messages-rail-fresh");
    const fresh = await startProductServer(await prepareState(root, endpointUrl));
    try {
        await page.goto(new URL("/?project=book", fresh.url).href);
        await enterIdeMode(page);
        await expect(page.locator("[data-explorer-row]").first()).toBeVisible();
        await expect(input(page)).toBeVisible();
        await expect(page.locator("[data-messages-cover]")).toHaveCount(0);
        await input(page).click();
        await expect(input(page)).toBeFocused();
    } finally {
        expect(await fresh.stop()).toBe(0);
        await rm(root, {recursive: true, force: true});
    }
});

// 覆盖 ui/workbench-layout.md 输出 50“预算”与验收 36（缺省栏宽下窗口 1000 宽放不下展开）：窗口太窄时点展开按钮不展开，用户意图不改，
// 按钮带 data-rail-too-narrow 并写“窗口太窄”；窗口变宽后可以展开。
test("窗口太窄：点展开按钮不展开（预算拒绝），按钮写“窗口太窄”、布局记录里没有展开意图，窗口变宽后可以展开", async ({page}) => {
    await page.setViewportSize({width: 1000, height: 900});
    await openWorkbench(page);
    await expandButton(page).click();
    await expect(expandButton(page)).toHaveAttribute("aria-expanded", "false");
    await expect(expandButton(page)).toHaveAttribute("data-rail-too-narrow", /.*/u);
    await expect(expandButton(page)).toHaveAttribute("aria-description", "窗口太窄");
    await expect(rail(page)).toHaveAttribute("data-rail-state", "collapsed");
    await expect(segment(page)).toHaveAttribute("data-messages-segment-state", "collapsed");
    await expect(listPanel(page)).toHaveCount(0);
    // 开着作品时布局记录在项目分区（Book/.nbook/storage.sqlite），不在 user.sqlite；读错库时“没有展开意图”恒成立。
    const layoutDatabase = join(tmp, "Book", ".nbook", "storage.sqlite");
    expect(JSON.stringify((await savedDoc(page, layoutDatabase))?.panels.auxiliarybar?.rail ?? {})).not.toContain("expanded");
    // 窗口变宽之后可以展开，意图这时才落进同一个库：证明上面读的是记录布局的那个库。
    await page.setViewportSize({width: 1440, height: 900});
    await expandButton(page).click();
    await expect(rail(page)).toHaveAttribute("data-rail-state", "expanded");
    await expect.poll(async () => JSON.stringify((await savedDoc(page, layoutDatabase))?.panels.auxiliarybar?.rail ?? {})).toContain("expanded");
});

// 覆盖 ui/workbench-layout.md 输出 50“展开时的版式”、conversation.md 输出 57“展开”：右栏有几个容器时展开后顶行左边是横排的入口带、右边是视图段的按钮，
// 名单在下面；只剩消息时入口带不画、顶行只有视图段的按钮，没有窄列，底段还在；收起后入口带回来。
test("展开时的版式：顶行左边入口带、右边加号；只剩消息时入口带不画、底段还在，没有窄列；收起后入口带回来", async ({page}) => {
    await openWorkbench(page);
    const entries = band(page).locator("[data-tool-entry]");
    const head = railSegment(page, "head");
    await expect(band(page)).toBeVisible();
    await expect(band(page)).toHaveAttribute("data-tool-band-axis", "y");
    // 消息、本章剧情、“会话”、“Codex”、“扮演”与“工作流运行”的视图，六个容器。
    await expect(entries).toHaveCount(6);
    await expandButton(page).click();
    await expect(rail(page)).toHaveAttribute("data-rail-state", "expanded");
    await expect(band(page)).toHaveAttribute("data-tool-band-axis", "x");
    await expect(band(page)).toBeVisible();
    const [bandBox, headBox, listBox] = [await boxOf(band(page)), await boxOf(head), await boxOf(listPanel(page))];
    // 同一行：入口带在左、视图段的按钮在右，名单在这一行下面。
    expect(Math.abs(bandBox.y + bandBox.height / 2 - (headBox.y + headBox.height / 2))).toBeLessThanOrEqual(4);
    expect(bandBox.x).toBeLessThan(headBox.x);
    expect(Math.max(bandBox.y + bandBox.height, headBox.y + headBox.height)).toBeLessThanOrEqual(listBox.y + 1);
    await expandButton(page).click();
    await expect(rail(page)).toHaveAttribute("data-rail-state", "collapsed");

    // 布局按客户端存，每个用例是新的客户端：移走它们不影响别的用例。
    for (const view of [CHAPTER_CHEAT, SESSIONS_VIEW, EXTERNAL_CHATS_VIEW, ROLEPLAY_RADAR_VIEW, WORKFLOW_RUNS_VIEW]) {
        await entryOf(page, view).click({button: "right"});
        await page.getByRole("menuitem", {name: "移到侧栏", exact: true}).click();
    }
    await expect(entries).toHaveCount(1);
    await expect(band(page)).toBeVisible();
    await expect(railSegment(page, "foot")).toBeVisible();
    const collapsedWidth = (await boxOf(rail(page))).width;

    await expandButton(page).click();
    await expect(rail(page)).toHaveAttribute("data-rail-state", "expanded");
    await expect(band(page)).toBeHidden();
    await expect(listPanel(page).locator("[data-messages-add-bot]")).toBeVisible();
    // 底段在展开时不藏：收起按钮就在里面。
    await expect(railSegment(page, "foot")).toBeVisible();
    await expect(expandButton(page)).toBeVisible();
    // 没有 48 宽的窄列：名单从轨的左缘起，一整块都是它。
    const [railBox, wideList] = [await boxOf(rail(page)), await boxOf(listPanel(page))];
    expect(railBox.width).toBeGreaterThan(collapsedWidth + 200);
    expect(railBox.x + railBox.width - (wideList.x + wideList.width)).toBeLessThanOrEqual(2);
    expect(wideList.x - railBox.x).toBeLessThanOrEqual(2);

    await expandButton(page).click();
    await expect(rail(page)).toHaveAttribute("data-rail-state", "collapsed");
    await expect(band(page)).toBeVisible();
    await expect(band(page)).toHaveAttribute("data-tool-band-axis", "y");
    await expect(railSegment(page, "foot")).toBeVisible();
});

// 覆盖 ui/workbench-layout.md 输出 50“三段”、conversation.md 输出 57“展开，一个 bot 一行”：展开收起按钮收着与展开是同一个元素，都在底段、带 data-rail-item；
// 点了焦点留在它上面。
test("展开收起按钮：收着与展开都是底段里同一个元素，焦点留着", async ({page}) => {
    await openWorkbench(page);
    const toggle = expandButton(page);
    await expect(toggle).toHaveCount(1);
    await expect(toggle).toHaveAttribute("data-messages-segment-toggle", /.*/u);
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(railSegment(page, "foot").locator("[data-rail-toggle]")).toHaveCount(1);
    await expect(toggle).toHaveAttribute("data-rail-item", /.*/u);
    const node = await toggle.elementHandle();

    await toggle.click();
    await expect(rail(page)).toHaveAttribute("data-rail-state", "expanded");
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(await toggle.evaluate((element, other) => element === other, node)).toBe(true);
    await expect(toggle).toBeFocused();
    await expect(railSegment(page, "foot").locator("[data-rail-toggle]")).toHaveCount(1);
    await expect(toggle).not.toHaveAttribute("tabindex", "-1");

    await toggle.click();
    await expect(rail(page)).toHaveAttribute("data-rail-state", "collapsed");
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(await toggle.evaluate((element, other) => element === other, node)).toBe(true);
    await expect(toggle).toBeFocused();
    await expect(toggle).toHaveAttribute("data-rail-item", /.*/u);
});

// 覆盖 agent/conversation.md 输出 3、82：“会话”视图里会话面板的搜索行只有搜索框（提示“搜索”）与新建，过滤按钮在搜索框里的右端，没有作品范围按钮；
// 范围是过滤菜单最上面一组单选，“全部作品”计入过滤按钮上的条数，“清除过滤条件”回到当前作品。
test("“会话”视图的搜索行：只有搜索与新建，过滤按钮在搜索框里；范围在过滤菜单里，选“全部作品”条数加一，清除后回到当前作品", async ({page}) => {
    await openWorkbench(page);
    await showSessionsView(page);
    const filter = groupsView(page).locator("[data-panel-filter]");
    const count = groupsView(page).locator("[data-panel-filter-count]");
    await expect(panelSearch(page)).toHaveAttribute("placeholder", "搜索");
    await expect(createButton(page)).toBeVisible();
    await expect(groupsView(page).locator("[data-panel-scope]")).toHaveCount(0);
    // 过滤按钮在搜索框里的右端：垂直上在搜索框的范围内，水平上在搜索框中线的右边、新建按钮的左边。
    const [search, filterBox, create] = [await boxOf(panelSearchBox(page)), await boxOf(filter), await boxOf(createButton(page))];
    expect(filterBox.y + filterBox.height / 2).toBeGreaterThanOrEqual(search.y);
    expect(filterBox.y + filterBox.height / 2).toBeLessThanOrEqual(search.y + search.height);
    expect(filterBox.x + filterBox.width / 2).toBeGreaterThan(search.x + search.width / 2);
    expect(filterBox.x + filterBox.width).toBeLessThanOrEqual(create.x + 1);
    await expect(count).toHaveCount(0);

    const scope = (name: "当前作品" | "全部作品") => page.getByRole("menuitemradio", {name});
    /** 点完一项菜单就收起：等它淡出、拿掉了再开，不把正在收起的那一份当成开着的。 */
    const menu = async (): Promise<void> => {
        await expect(page.getByRole("menu")).toHaveCount(0);
        await filter.click();
        await expect(scope("全部作品")).toBeVisible();
    };
    await menu();
    await expect(scope("当前作品")).toHaveAttribute("aria-checked", "true");
    await expect(scope("全部作品")).toHaveAttribute("aria-checked", "false");
    // 范围在菜单最上面：两个单选都在“显示已归档”的上面。
    const archived = page.getByRole("menuitemcheckbox", {name: "显示已归档"});
    expect((await boxOf(scope("全部作品"))).y).toBeLessThan((await boxOf(archived)).y);

    await scope("全部作品").click();
    await expect(count).toHaveText("1");
    await menu();
    await expect(scope("全部作品")).toHaveAttribute("aria-checked", "true");
    await expect(scope("当前作品")).toHaveAttribute("aria-checked", "false");
    await archived.click();
    await expect(count).toHaveText("2");

    await menu();
    await page.getByRole("menuitem", {name: "清除过滤条件"}).click();
    await expect(count).toHaveCount(0);
    await menu();
    await expect(scope("当前作品")).toHaveAttribute("aria-checked", "true");
    await expect(archived).toHaveAttribute("aria-checked", "false");
});

/** 从现在起视图段根上 `data-messages-moving` 被加上的次数（MutationObserver 不漏同一个任务里加了又去掉的）。 */
async function watchMoving(page: Page): Promise<() => Promise<number>> {
    await page.evaluate(() => {
        const store = globalThis as unknown as {__movingAdded: number};
        store.__movingAdded = 0;
        new MutationObserver((records) => {
            for (const record of records) if (record.oldValue === null && (record.target as Element).hasAttribute("data-messages-segment")) store.__movingAdded += 1;
        }).observe(document.body, {attributes: true, subtree: true, attributeFilter: ["data-messages-moving"], attributeOldValue: true});
    });
    return () => page.evaluate(() => (globalThis as unknown as {__movingAdded: number}).__movingAdded);
}

// 覆盖 conversation.md 输出 57“展开”的过渡与 ui-development 的“状态变化有动效”：点按钮展开、收起时视图段在动（`data-messages-moving`），动完清掉；
// 减少动态效果时从不出现、直接到位。同一个监听先在减少动效下走一遍，再开回动效走一遍：后一半证明监听抓得到，前一半的“零次”才不是空过。
test("展开收起的过渡：动效开着时视图段在动、动完清掉，连点也收得住；减少动态效果时从不出现", async ({page}) => {
    await openWorkbench(page);
    const moved = await watchMoving(page);
    await expandButton(page).click();
    await expect(rail(page)).toHaveAttribute("data-rail-state", "expanded");
    await expect(listPanel(page)).toBeVisible();
    await expandButton(page).click();
    await expect(rail(page)).toHaveAttribute("data-rail-state", "collapsed");
    await expect(listPanel(page)).toHaveCount(0);
    expect(await moved(), "减少动态效果时不动").toBe(0);

    await page.emulateMedia({reducedMotion: "no-preference"});
    await expandButton(page).click();
    await expect(rail(page)).toHaveAttribute("data-rail-state", "expanded");
    await expect.poll(moved, {message: "展开时在动"}).toBeGreaterThan(0);
    await expect(segment(page)).not.toHaveAttribute("data-messages-moving");
    const afterExpand = await moved();
    await expandButton(page).click();
    await expect(rail(page)).toHaveAttribute("data-rail-state", "collapsed");
    await expect.poll(moved, {message: "收起时在动"}).toBeGreaterThan(afterExpand);
    await expect(segment(page)).not.toHaveAttribute("data-messages-moving");
    await expect(listPanel(page)).toHaveCount(0);

    // 连点：展开刚开始就收起，取消上一次、从当前位置回去；最后收着，标记清掉，离场的列表也拿掉。
    await expandButton(page).click();
    await expect(rail(page)).toHaveAttribute("data-rail-state", "expanded");
    await expandButton(page).click();
    await expect(rail(page)).toHaveAttribute("data-rail-state", "collapsed");
    await expect(segment(page)).not.toHaveAttribute("data-messages-moving");
    await expect(listPanel(page)).toHaveCount(0);
    await expect(expandButton(page)).toHaveAttribute("aria-expanded", "false");
    await expect(expandButton(page)).toBeFocused();
});
