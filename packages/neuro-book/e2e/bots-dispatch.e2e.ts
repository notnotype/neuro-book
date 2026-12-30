/**
 * Bot 主对话里派出去的活与“会话”视图在真实 Chrome 里的验收（docs/specs/agent/conversation.md 输出 57、82、83、84，docs/specs/bots/view.md 输出 2、10）：
 * 生产构建的后端与前端，项目与设置是真的（首次启动建出星璃），模型是 Bun 子进程里的本机端点，按子会话的第一条用户消息（派它时的 `prompt`）分派脚本。
 * 每个用例一个全新的状态根与服务：派出去的活按主对话累计，共用一个状态根时件数互相影响。
 * 只按元素标记约定定位，等页面上可观察的变化，不按时长等待。
 */

import {spawn} from "node:child_process";
import {randomUUID} from "node:crypto";
import {mkdir, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {expect, test} from "@playwright/test";
import type {Page} from "@playwright/test";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {localModelSettings} from "nbook/plugins/agent/testing/endpoint";

import {openSessionsView} from "./agent-chat";
import {enterIdeMode, PACKAGE_ROOT, startProductServer, track} from "./fixtures";
import type {ProcessHandle, ProductServer} from "./fixtures";
import {rail, railSegment} from "./support/side-rail";

let endpoint: ProcessHandle & {control: string; child: ReturnType<typeof spawn>};
let endpointUrl = "";

async function control(path: string, body?: unknown): Promise<unknown> {
    const response = await fetch(`${endpoint.control}${path}`, body === undefined ? {} : {method: "POST", body: JSON.stringify(body)});
    return response.json();
}
const script = (...replies: unknown[]) => control("/script", replies);
const scriptFor = (text: string, ...replies: unknown[]) => control("/scriptFor", {text, replies});
const holdFor = (text: string) => control("/holdFor", {text});
const heldArrived = (text: string) => control("/holdFor/arrived", {text});
const releaseHeld = (text: string) => control("/holdFor/release", {text});

/** 后台派一件：子会话的第一条用户消息是 `prompt`，端点据此给它单开一条脚本。 */
const dispatch = (prompt: string) => ({tool: "agent_spawn", args: {profile: "nbook.agent.adhoc", prompt, name: prompt, initial: {role: "资料员"}, async: true}});

test.beforeAll(async () => {
    const child = spawn("bun", [join("e2e", "support", "agent-endpoint.ts")], {cwd: PACKAGE_ROOT, stdio: ["pipe", "pipe", "pipe"]});
    const handle = track(child);
    const [, baseUrl, controlUrl] = await handle.waitFor(/READY (\S+) (\S+)/u);
    endpoint = {...handle, control: controlUrl!, child};
    endpointUrl = baseUrl!;
});

test.afterAll(async () => {
    endpoint.child.stdin?.end();
    await endpoint.exit;
});

let tmp = "";
let server: ProductServer;

/**
 * 一个用例一个状态根：一个作品、指向本机端点的模型设置（模型请求失败不重发：出错的活一次就收口）。
 * 每场同时在跑的子代理缺省至多 8 个，调到 16 才能一轮派出 14 件。
 */
test.beforeEach(async () => {
    await control("/reset");
    tmp = await createTestTmpRoot("neuro-book-e2e", "bots-dispatch");
    const projectDir = join(tmp, "Book");
    const stateRoot = join(tmp, "state");
    const id = randomUUID();
    await mkdir(join(projectDir, ".nbook"), {recursive: true});
    await writeFile(join(projectDir, ".nbook/project.json"), JSON.stringify({schema: 1, id}));
    await writeFile(join(projectDir, "第一章.md"), "开头。\n");
    await mkdir(join(stateRoot, "user"), {recursive: true});
    await writeFile(join(stateRoot, "projects.json"), JSON.stringify({schema: 1, projects: [{id, name: "book", path: projectDir}]}));
    await writeFile(join(stateRoot, "settings.json"), JSON.stringify({...localModelSettings(endpointUrl), "nbook.agent/approvalMode": "ask", "nbook.agent/modelRetries": 0, "nbook.agent/subagentsPerSession": 16}));
    server = await startProductServer(stateRoot);
});

test.afterEach(async () => {
    expect(await server.stop()).toBe(0);
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

test.use({viewport: {width: 1600, height: 900}});

const CONVERSATION_VIEW = "nbook.agent.conversation";
const SESSIONS_CONTAINER = "nbook.agent.sessions-hub";
const LYRA = "nbook.bots/lyra";

const chat = (page: Page) => page.locator("[data-messages-chat]");
const input = (page: Page) => chat(page).getByRole("textbox", {name: "消息输入框"});
const title = (page: Page) => page.locator(`[data-panel-tab="view:${CONVERSATION_VIEW}"] [data-header-title]`);
const contact = (page: Page, key = LYRA) => rail(page).locator(`[data-strip-contact="${key}"]`);
const tray = (page: Page) => chat(page).locator("[data-work-tray]");
const summary = (page: Page) => tray(page).locator("[data-work-summary]");
const count = (page: Page, state: "wait" | "run" | "fail") => tray(page).locator(`[data-work-count="${state}"]`);
const delegates = (page: Page) => chat(page).locator("[data-agent-delegates]");
const delegateRow = (page: Page, name: string) => delegates(page).locator("[data-delegate]", {hasText: name});
const face = (page: Page, value: "chat" | "delegates") => page.locator(`[data-delegates-switch] [data-value="${value}"]`);
const botSessions = (page: Page) => page.locator("[data-bot-sessions]");

async function openLyra(page: Page): Promise<void> {
    await page.goto(new URL("/?project=book", server.url).href);
    await enterIdeMode(page);
    await expect(page.locator("[data-explorer-row]").first()).toBeVisible();
    await contact(page).click();
    await expect(title(page)).toHaveText("星璃");
    await expect(input(page)).toBeVisible();
}

async function send(page: Page, text: string): Promise<void> {
    await input(page).click();
    await page.keyboard.type(text);
    await page.keyboard.press("Enter");
}

/**
 * 13 件只回一句就做完的活，加上调用方要的特别那件，凑成一场 14 件。端点按“第一条用户消息含这段字”分派，
 * 所以名字互不包含（“活 1”会把“活 10”的请求也认走）。
 */
const PLAIN = ["甲", "乙", "丙", "丁", "戊", "己", "庚", "辛", "壬", "癸", "子", "丑", "寅"].map((stem) => `查${stem}`);

async function dispatchFourteen(page: Page, special: string): Promise<void> {
    for (const name of PLAIN) await scriptFor(name, `${name}做完了。`);
    await script({tools: [...PLAIN, special].map(dispatch)}, "派出去了 14 件。");
    await send(page, "分头去查");
    await expect(chat(page).getByText("派出去了 14 件。")).toBeVisible();
}

// 覆盖 conversation.md 输出 43、83：bot 主对话里不画子代理入口；连续派出的 14 件活在聊天里合成一条折叠进展条，
// 输入框上面收成一行汇总；派出去的改稿/写入审批点开进委托单详情，批准后切回聊天汇总写“14 件都完了”和“收走”。
test("一场聊天派 14 件：聊天内合成一条批活、输入框上一行汇总；改稿审批点开进委托单详情批准后收走", async ({page}) => {
    await openLyra(page);
    await scriptFor("改人物卡", {tool: "write", args: {path: "user://人物卡.md", content: "苏晴：二十岁。"}}, "改好了。");
    await dispatchFourteen(page, "改人物卡");

    await expect(count(page, "wait")).toHaveText(/1 件等你/u);
    await expect(chat(page).locator("[data-subagents-entry]")).toHaveCount(0);
    // 同一轮派出的 14 路在消息流里合成一条批活折叠条，不刷出 14 张独立子代理卡片。
    await expect(chat(page).locator("[data-subagent-batch]")).toHaveCount(1);
    await expect(chat(page).locator("[data-subagent-card]")).toHaveCount(0);
    await expect(chat(page).locator("[data-subagent-batch-trigger]")).toContainText("派出去的活 · 14 路");

    // 13 件做完后写半句草稿再点一行汇总：派出去的 write 审批直接进委托单详情。
    await expect.poll(async () => (await summary(page).textContent()) ?? "").not.toMatch(/在做/u);
    await input(page).click();
    await page.keyboard.type("写一半的草稿");
    await summary(page).click();
    await expect(delegates(page)).toBeVisible();
    await expect(delegates(page).locator("[data-delegate-detail]")).toContainText("改人物卡");

    // 在委托单详情的确认卡批准，点“返回”直接回聊天原位置（草稿还在），汇总写“14 件都完了”和“收走”。
    await delegates(page).locator("[data-delegate-asks] [data-approval-decision='allow']").click();
    await expect(delegates(page).locator("[data-delegate-result]")).toContainText("改好了");
    await delegates(page).locator("[data-delegate-back]").click();
    await expect(delegates(page)).toHaveCount(0);
    await expect(input(page)).toContainText("写一半的草稿");
    await expect(summary(page)).toContainText("14 件都完了");
    await tray(page).locator("[data-work-dismiss]").click();
    await expect(summary(page)).toHaveCount(0);
});

// 覆盖 conversation.md 输出 83、84 与 bots/delegates.md：从一行汇总进入委托单查看清单、详情、再试、追问与停掉。
test("看一件、追问、停掉；没成的写原因，再试一次后做完", async ({page}) => {
    await openLyra(page);
    await holdFor("慢慢查");
    await scriptFor("慢慢查", {tool: "read", args: {path: "project://第一章.md"}}, "查完了。");
    await holdFor("等着停");
    await scriptFor("等着停", "停不下来就会看到这句。");
    await scriptFor("查宋代的计时", {status: 500});
    await script({tools: [dispatch("慢慢查"), dispatch("等着停"), dispatch("查宋代的计时")]}, "派出去了。");
    await send(page, "分头去查");
    await heldArrived("慢慢查");
    await heldArrived("等着停");
    await expect(count(page, "run")).toHaveText(/2 件在做/u);
    await expect(count(page, "fail")).toHaveText(/1 件没成/u);

    // 点一行汇总进入委托单：清单里没成的写原因，点开再试一次后做完。
    await summary(page).click();
    await expect(delegates(page)).toBeVisible();
    await delegateRow(page, "查宋代的计时").click();
    await expect(delegates(page).locator("[data-delegate-back]")).toBeFocused();
    await expect(delegates(page).locator("[data-delegate-result]")).not.toHaveText("");
    await scriptFor("查宋代的计时", "宋代用漏刻。");
    await delegates(page).locator("[data-delegate-again]").click();
    await expect(delegates(page).locator("[data-delegate-again]")).toHaveCount(0);
    await delegates(page).locator("[data-delegate-back]").click();
    await expect(delegateRow(page, "查宋代的计时")).toHaveAttribute("data-work-state", "done");

    // 在做的那件：在详情里追问，发出去插进它这一轮；放行它手上这次模型请求后，追问写进经过，接着做完。
    await delegateRow(page, "慢慢查").click();
    await expect(delegates(page).locator("[data-delegate-back]")).toBeFocused();
    const reply = delegates(page).locator("[data-delegate-reply]");
    await reply.fill("只看第一章");
    await reply.press("Enter");
    await releaseHeld("慢慢查");
    await expect(delegates(page).locator("[data-delegate-steps]")).toContainText("只看第一章");
    await delegates(page).locator("[data-delegate-back]").click();
    await expect(delegateRow(page, "慢慢查")).toHaveAttribute("data-work-state", "done");

    // 停掉：另一件的运行停下，状态是停掉。
    await delegateRow(page, "等着停").click();
    await delegates(page).locator("[data-delegate-stop]").click();
    await expect(delegates(page).locator("[data-delegate-stop]")).toHaveCount(0);
    await delegates(page).locator("[data-delegate-back]").click();
    await expect(delegateRow(page, "等着停")).toHaveAttribute("data-work-state", "stop");
    await releaseHeld("等着停");
});

// 覆盖 conversation.md 输出 83：两个窗口开着同一个主对话，审批在另一个窗口答掉，这边的“等你”跟着消失。
test("审批在另一个窗口答掉：这边的等你消失、那件接着做完", async ({page, browser}) => {
    await openLyra(page);
    await scriptFor("改大纲", {tool: "write", args: {path: "user://大纲.md", content: "第一卷。"}}, "改好了。");
    await script({tools: [dispatch("改大纲")]}, "派出去了。");
    await send(page, "改一下大纲");
    await expect(count(page, "wait")).toHaveText(/1 件等你/u);

    const other = await browser.newContext({viewport: {width: 1600, height: 900}});
    try {
        const second = await other.newPage();
        await openLyra(second);
        await expect(count(second, "wait")).toHaveText(/1 件等你/u);
        await summary(second).click();
        await delegates(second).locator("[data-delegate-asks] [data-approval-decision='allow']").click();
        await expect(count(page, "wait")).toHaveCount(0);
        await expect(summary(page)).toContainText("1 件都完了");
    } finally {
        await other.close();
    }
});

// 覆盖 conversation.md 输出 82：“Bot 对话”在她那一行下面列派出去的活，做完的收在一行后面；点一件回到聊天并在委托单详情里摊开它；
// 从委托单详情点“在会话里看”揭示“会话”、展开到那一行并标出来；整个容器移到左栏照样用。
test("“Bot 对话”：派出去的活在她那一行下面，做完的展开才列；点一件回到聊天在委托单摊开它；在会话里看标出那一行；移到左栏照样用", async ({page}) => {
    await openLyra(page);
    await scriptFor("查节气", "查完了。");
    await scriptFor("列伏笔", "列好了。");
    await script({tools: [dispatch("查节气"), dispatch("列伏笔")]}, "派出去了。");
    await send(page, "分头去查");
    await expect(summary(page)).toContainText("2 件都完了");

    await openSessionsView(page);
    await expect(botSessions(page)).toBeVisible();
    await botSessions(page).locator(`[data-messages-tree-toggle="${LYRA}"]`).click();
    await botSessions(page).locator("[data-chat-toggle]").first().click();
    await expect(botSessions(page).locator("[data-tree-work]")).toHaveCount(2);
    await botSessions(page).locator("[data-tree-work]", {hasText: "列伏笔"}).click();
    await expect(botSessions(page)).toBeHidden();
    await expect(title(page)).toHaveText("星璃");
    await expect(delegates(page).locator("[data-delegate-detail]")).toContainText("列伏笔");

    // 在会话里看：揭示“会话”，那一行标出来。
    await delegates(page).locator("[data-delegate-view-in-sessions]").click();
    await expect(botSessions(page)).toBeVisible();
    await expect(botSessions(page).locator("[data-work-highlight]")).toContainText("列伏笔");

    // 移到左栏：两个视图一起过去，照样列、照样点回委托单详情。
    await rail(page).locator(`[data-tool-band] [data-tool-entry="${SESSIONS_CONTAINER}"]`).click({button: "right"});
    await page.getByRole("menuitem", {name: "移到侧栏", exact: true}).click();
    await expect(rail(page, "sidebar").locator(`[data-tool-entry="${SESSIONS_CONTAINER}"]`)).toHaveCount(1);
    await expect(botSessions(page)).toBeVisible();
    await botSessions(page).locator("[data-tree-work]", {hasText: "查节气"}).click();
    await expect(delegates(page).locator("[data-delegate-detail]")).toContainText("查节气");
});

// 覆盖 bots/view.md 输出 10 与 conversation.md 输出 57：加号添一位 bot，建好打开它；12 个 bot 时名单顶行有搜索、按名字筛，收着时头像放不下的并成“+N”。
test("加号添 bot：建好打开；到 12 个时顶行有搜索、按名字筛，收着时并成“+N”", async ({page}) => {
    await openLyra(page);
    const toggle = rail(page).locator("[data-rail-toggle]");
    await toggle.click();
    await expect(rail(page)).toHaveAttribute("data-rail-state", "expanded");
    const list = page.locator("[data-messages-list-panel]");
    const rows = list.locator("[data-messages-contact]");
    await expect(rows).toHaveCount(1);
    for (let made = 1; made < 12; made += 1) {
        await list.locator("[data-messages-add-bot]").click();
        // 用“助手”预设：建出来的都叫这个名字，下面按“星璃”搜才只剩她一个。
        await page.locator("[data-add-bot-preset]", {hasText: "助手"}).click();
        await expect(rows).toHaveCount(made + 1);
        // 建好打开它（bots/view.md 输出 10）。
        await expect(title(page)).toHaveText("助手");
    }
    // 名单顶部常驻搜索框，直接按名字与聊天标题筛。
    const search = list.locator("[data-messages-search] input");
    await search.click();
    await expect(search).toBeFocused();
    await page.keyboard.type("星璃");
    await expect(rows).toHaveCount(1);
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await expect(input(page)).toBeFocused();

    await toggle.click();
    await expect(rail(page)).toHaveAttribute("data-rail-state", "collapsed");
    // 矮一点的窗口放不下 12 个头像。
    await page.setViewportSize({width: 1600, height: 560});
    await expect(rail(page).locator("[data-strip-more]")).toBeVisible();
    expect(await rail(page).locator("[data-strip-contact]").count()).toBeLessThan(12);
});
