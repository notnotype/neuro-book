/**
 * 外部对话在主对话里的验收（docs/specs/agent/external-sessions.md 验收 1、2、4、5、7、9、10、12 到 14、27 到 31），真实 Chrome 与生产构建：服务端照常启动一个假的
 * `codex app-server`，它带着对话凭据真的经 HTTP 调 MCP 入口，改的是盘上真的文件。
 */

import {randomUUID} from "node:crypto";
import {mkdir, readFile, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {expect, test} from "@playwright/test";
import type {Page} from "@playwright/test";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {installFakeAgy} from "nbook/plugins/agent/testing/fake-agy/install";
import type {FakeAgy} from "nbook/plugins/agent/testing/fake-agy/install";
import {installFakeCodex} from "nbook/plugins/agent/testing/fake-codex/install";
import type {FakeCodex} from "nbook/plugins/agent/testing/fake-codex/install";

import {enterIdeMode, startProductServer} from "./fixtures";
import type {ProductServer} from "./fixtures";
import {sessionsHead} from "./agent-chat";
import {externalChatsContract} from "nbook/plugins/agent/shared/external-chats";
import type {ExternalRuntime} from "nbook/plugins/agent/shared/external-chats";
import {openTestWindow} from "nbook/server/testing/window-client";

import {openSettingsAt, settingsWindow} from "./support/settings";
import {railEntryOfView} from "./support/side-rail";

test.describe.configure({mode: "serial"});
test.use({viewport: {width: 1440, height: 900}});

let tmp = "";
let stateRoot = "";
let projectDir = "";
let server: ProductServer;
let codex: FakeCodex;
let agy: FakeAgy;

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
    [codex, agy] = await Promise.all([
        installFakeCodex(join(tmp, "codex"), "bun"),
        installFakeAgy(join(tmp, "agy"), "bun"),
    ]);
    await writeFile(join(stateRoot, "settings.json"), JSON.stringify({
        "nbook.agent/externalApprovalMode": "ask",
        "nbook.agent/codexPath": codex.executable,
        "nbook.agent/antigravityPath": agy.executable,
    }));
    server = await startProductServer(stateRoot);
});

test.afterAll(async () => {
    expect(await server.stop()).toBe(0);
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

let errors: string[] = [];
test.beforeEach(async ({page}) => {
    await Promise.all([codex.behave({}), agy.behave({})]);
    errors = [];
    page.on("pageerror", (error) => errors.push(`${error.name}: ${error.message}`));
    page.on("console", (message) => {
        if (message.type() === "error") errors.push(message.text());
    });
});
test.afterEach(() => {
    expect(errors).toEqual([]);
});

const view = (page: Page) => page.locator("[data-messages-chat]");
/** 场景模式的写作景里对话画在写作搭子里，消息视图不画。 */
const companion = (page: Page) => page.locator("[data-writing-companion]");
const composer = (page: Page, inside = view(page)) => inside.locator("[data-agent-composer] [contenteditable='true']");
/** 会话面板默认不在布局里，经命令打开；对话与它同在右栏，打开一个就盖住另一个。 */
async function openSessions(page: Page): Promise<void> {
    await page.keyboard.press("Control+Shift+P");
    await page.keyboard.type("搜索会话");
    await page.getByRole("option", {name: /搜索会话/u}).first().click();
    await expect(page.locator("[data-session-groups]")).toBeVisible();
}
const chapter = (): Promise<string> => readFile(join(projectDir, "chapter.md"), "utf8");
const stream = (page: Page) => view(page).locator("[data-agent-stream]");
const AGENT_NAMES: Readonly<Record<ExternalRuntime, string>> = {codex: "Codex", antigravity: "Antigravity"};

async function talkWith(page: Page, engine: ExternalRuntime, inside = view(page)): Promise<void> {
    await page.keyboard.press("Control+Shift+P");
    await page.keyboard.type(`和 ${AGENT_NAMES[engine]} 说话`);
    await page.getByRole("option", {name: `和 ${AGENT_NAMES[engine]} 说话`}).first().click();
    await expect(inside).toBeVisible();
    await expect(composer(page, inside)).toBeFocused();
}
/** 用户的路：命令面板里“和 Codex 说话”，主对话里开一场选好它的模型的新对话。 */
async function openCodex(page: Page): Promise<void> {
    await page.goto(new URL("/?project=book", server.url).href);
    await enterIdeMode(page);
    await talkWith(page, "codex");
}
let windows = 0;
/** 独立视图还在时、在这本作品里建的那种外部对话：没有承载它的会话。现在的界面建不出来，经远程合同建。 */
async function legacyChat(title: string, runtime: ExternalRuntime): Promise<string> {
    windows += 1;
    const other = await openTestWindow(`${new URL(server.url).origin}/`, `legacy-${String(windows)}`);
    try {
        const chats = other.remote.use(externalChatsContract);
        const created = await chats.create({project: "book", runtime});
        if (!created.ok) throw new Error(created.code);
        const {chat} = created.value;
        for (const result of [await chats.rename({chat, title}), await chats.send({chat, text: `${title}的第一句`})]) if (!result.ok) throw new Error(result.code);
        await expect.poll(async () => {
            const listed = await chats.list({});
            return listed.ok ? listed.value.items.find(({id}) => id === chat)?.running : null;
        }).toBe(false);
        return chat;
    } finally {
        other.close();
    }
}
async function say(page: Page, text: string): Promise<void> {
    // 上一轮还在跑时不收新的话：等它答完。
    await expect(view(page).getByRole("button", {name: "停止", exact: true})).toHaveCount(0);
    await composer(page).click();
    await page.keyboard.insertText(text);
    await page.keyboard.press("Enter");
    await expect(stream(page)).toContainText(text);
}

test("位置填错：设置页与对话里都写着路径无效；“去设置”落到设置的“外部 Agent”页；填对再重新检测就找到了", async ({page}) => {
    await codex.behave({loggedOut: true});
    const section = settingsWindow(page).locator("[data-codex-page='codex']");
    const fill = async (path: string): Promise<void> => {
        await section.locator("[data-codex-toggle-path]").click();
        await section.locator("[data-codex-path-input] input, input[data-codex-path-input]").fill(path);
        await section.locator("[data-codex-save-path]").click();
        await expect.poll(async () => JSON.parse(await readFile(join(stateRoot, "settings.json"), "utf8"))["nbook.agent/codexPath"]).toBe(path);
        await page.keyboard.press("Escape");
        await expect(settingsWindow(page)).toBeHidden();
    };
    await page.goto(new URL("/?project=book", server.url).href);
    await enterIdeMode(page);
    await openSettingsAt(page, "external");
    await settingsWindow(page).locator("[data-external-nav='codex']").click();
    await fill(join(tmp, "nowhere", "codex"));

    await talkWith(page, "codex");
    const card = view(page).locator("[data-notice-card]");
    await expect(card).toContainText("自定义 Codex 路径无效");
    await card.getByRole("button", {name: "去设置"}).click();
    await expect(page.locator("[data-settings-nav-current]")).toHaveText("外部 Agent");
    await expect(section.locator("[data-codex-state]")).toContainText("自定义 Codex 路径无效");
    await fill(codex.executable);
    await card.getByRole("button", {name: "重新检测"}).click();
    await expect(card).toContainText("Codex 还没有登录");
});

test("没登录：写清楚怎么办；登录后点重新检测，提示收起、能说话", async ({page}) => {
    await codex.behave({loggedOut: true});
    await openCodex(page);
    const card = view(page).locator("[data-notice-card]");
    await expect(card).toContainText("Codex 还没有登录");
    await expect(card.getByRole("button", {name: "去登录"})).toBeVisible();
    await codex.behave({});
    await card.getByRole("button", {name: "重新检测"}).click();
    await expect(card).toHaveCount(0);
    await say(page, "你好");
    await expect(view(page)).toContainText("第 1 句");
});

test("引擎在设置里关着：命令照样打开对话并写明已关，发不出去，“去设置开启”落到它的那一段，不起它的进程", async ({page}) => {
    const file = join(stateRoot, "settings.json");
    const enabled = page.locator("[data-codex-page='antigravity'] [data-codex-enable-switch]");
    await page.goto(new URL("/?project=book", server.url).href);
    await enterIdeMode(page);
    await openSettingsAt(page, "external");
    await settingsWindow(page).locator("[data-external-nav='antigravity']").click();
    await enabled.click();
    await expect.poll(async () => JSON.parse(await readFile(file, "utf8"))["nbook.agent/antigravityEnabled"]).toBe(false);
    await page.keyboard.press("Escape");
    await expect(settingsWindow(page)).toBeHidden();

    const started = (await agy.requests("initialize")).length;
    await talkWith(page, "antigravity");
    const card = view(page).locator("[data-notice-card]");
    await expect(card).toContainText("Antigravity 停用着");
    await page.keyboard.insertText("在吗");
    await page.keyboard.press("Enter");
    await expect(composer(page)).toContainText("在吗");
    expect(await agy.requests("initialize")).toHaveLength(started);
    await card.getByRole("button", {name: "去设置开启"}).click();
    await expect(settingsWindow(page).locator("[data-codex-page='antigravity']")).toBeVisible();
    await enabled.click();
    await expect.poll(async () => JSON.parse(await readFile(file, "utf8"))["nbook.agent/antigravityEnabled"] !== false).toBe(true);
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
    await expect(stream(page)).toContainText("慢慢说");
    await say(page, "还在吗");
    await expect(stream(page)).toContainText("好的。");
});

test("场景模式里经命令面板打开；没看着时答完的有角标，回来就没了", async ({page}) => {
    // 每段隔久一点：发完再切走，回复是在没看着的时候说完的。
    await codex.behave({delayMs: 800});
    await page.goto(new URL("/?project=book", server.url).href);
    await expect(page.locator("[data-workbench-shell]")).toHaveAttribute("data-workbench-mode-ready", "true");
    await talkWith(page, "codex", companion(page));
    // 搭子已经展开着再来一次：焦点从命令面板回到输入框。
    await talkWith(page, "codex", companion(page));
    await enterIdeMode(page);
    // 前面的用例可能留下关页面之后才答完的对话，所以比的是多出来的这一场。
    const unread = async (): Promise<number> => Number(/(\d+) 条新消息/u.exec(await page.locator("[data-workbench-status-bar]").textContent() ?? "")?.[1] ?? "0");
    const before = await unread();
    await say(page, "你好呀");
    await openSessions(page);
    await expect(view(page)).toBeHidden();
    await expect.poll(unread).toBe(before + 1);
    await railEntryOfView(page, "nbook.agent.conversation").click();
    await expect(view(page)).toContainText("好的。");
    await expect.poll(unread).toBe(before);
});

test("旧的外部对话和会话排在一起：只有引擎图标，列出来不启动引擎；点开接着聊；改名、归档、按需显示、删除要确认", async ({page}) => {
    await legacyChat("钟声的伏笔", "codex");
    await legacyChat("雾港的航线", "antigravity");
    const started = async (): Promise<number[]> => [(await codex.requests("thread/start")).length, (await codex.requests("thread/resume")).length, (await agy.requests("session/resume")).length];
    const before = await started();
    await page.goto(new URL("/?project=book", server.url).href);
    await enterIdeMode(page);
    await openSessions(page);
    const list = page.locator("[data-session-groups]");
    const row = (title: string) => list.locator(".acv-row").filter({hasText: title});
    const menu = async (title: string, item: string): Promise<void> => {
        await row(title).hover();
        await row(title).locator("[data-panel-more]").click();
        await page.getByRole("menuitem", {name: item, exact: true}).click();
    };
    await expect(row("钟声的伏笔")).toHaveCount(1);
    await expect(row("雾港的航线")).toHaveCount(1);
    // 每一行标出由谁托管，列出它们时两家的进程都没有收到开场或续接。
    await expect(row("钟声的伏笔").getByRole("img", {name: "Codex 托管"})).toBeVisible();
    await expect(row("雾港的航线").getByRole("img", {name: "Antigravity 托管"})).toBeVisible();
    expect(await started()).toEqual(before);
    // 没有旧的独立入口。
    await expect(page.locator("[data-tool-view='nbook.agent.external-chats']")).toHaveCount(0);

    await row("钟声的伏笔").locator("[data-panel-row]").click();
    await expect(stream(page)).toContainText("钟声的伏笔的第一句");
    expect(await started()).toEqual(before);
    await say(page, "接着说");
    await expect(stream(page)).toContainText("第 2 句");

    await openSessions(page);
    await menu("钟声的伏笔", "改名");
    await page.locator("[data-session-rename-input] input, input[data-session-rename-input]").fill("第三章的钟声");
    await page.locator("[data-session-rename-confirm]").click();
    await expect(row("第三章的钟声")).toBeVisible();

    await menu("第三章的钟声", "归档");
    await expect(row("第三章的钟声")).toHaveCount(0);
    await sessionsHead(page).locator("[data-panel-filter]").click();
    await page.getByRole("menuitemcheckbox", {name: "显示已归档的"}).click();
    await expect(row("第三章的钟声")).toContainText("已归档");

    await menu("第三章的钟声", "删除…");
    const dialog = page.getByRole("alertdialog");
    await expect(dialog).toContainText("Codex 自己的历史里还留着");
    await dialog.getByRole("button", {name: "删除", exact: true}).click();
    await expect(row("第三章的钟声")).toHaveCount(0);
});

test("旧的外部对话聊到一半换到另一家：先在输入框上方问，先不换什么都不变；确认后接在同一条时间线上", async ({page}) => {
    await legacyChat("怀表停在几点", "codex");
    await page.goto(new URL("/?project=book", server.url).href);
    await enterIdeMode(page);
    await openSessions(page);
    await page.locator("[data-session-groups] .acv-row").filter({hasText: "怀表停在几点"}).locator("[data-panel-row]").click();
    await expect(stream(page)).toContainText("怀表停在几点的第一句");

    const slip = view(page).locator("[data-model-handoff]");
    const ask = async (): Promise<void> => {
        await openModels(page);
        await pickerPanel(page).locator("[data-model-picker-model='external:antigravity/claude-opus-5-5']").first().click();
        await expect(slip).toBeVisible();
        await expect(pickerPanel(page)).toHaveCount(0);
    };
    await ask();
    await slip.locator("[data-handoff-choice='back']").click();
    await expect(slip).toHaveCount(0);
    await expect(picker(page)).toContainText("Fake");

    await ask();
    await slip.locator("[data-handoff-choice='confirm']").click();
    await expect(slip).toHaveCount(0);
    await expect(picker(page)).toContainText("Claude Opus 5.5");
    await expect(stream(page)).toContainText("怀表停在几点的第一句");
    await openSessions(page);
    await expect(page.locator("[data-session-groups] .acv-row").filter({hasText: "怀表停在几点"})).toHaveCount(1);
});

const picker = (page: Page) => view(page).locator("[data-model-picker]");
const pickerPanel = (page: Page) => page.locator("[data-model-picker-panel]");
/** 打开选模型的浮层，停在“全部模型”那一页。 */
async function openModels(page: Page): Promise<void> {
    await picker(page).click();
    await pickerPanel(page).locator("[data-model-picker-pages] button").last().click();
}
async function closePicker(page: Page): Promise<void> {
    await page.keyboard.press("Escape");
    await expect(pickerPanel(page)).toHaveCount(0);
}
async function pickModel(page: Page, name: string): Promise<void> {
    await openModels(page);
    await pickerPanel(page).locator("[data-model-picker-model]").filter({hasText: name}).first().click();
    await closePicker(page);
    await expect(picker(page)).toContainText(name);
}
async function pickEffort(page: Page, level: string, name: string): Promise<void> {
    await picker(page).click();
    await pickerPanel(page).locator(`[data-thinking-level='${level}']`).click();
    await closePicker(page);
    await expect(picker(page)).toContainText(name);
}
/** 选模型的浮层里“管理”：打开设置里外部 Agent 的那一段。 */
async function manageExternal(page: Page): Promise<void> {
    await picker(page).click();
    await pickerPanel(page).locator("[data-model-picker-manage]").click();
    await page.locator("[data-model-picker-manage-external]").click();
    await expect(settingsWindow(page)).toBeVisible();
}
/** 最近一轮交给 Codex 的模型与思考等级。 */
const handed = async (): Promise<unknown[]> => {
    const {params} = (await codex.requests("turn/start")).at(-1)!;
    return [params["model"], params["effort"]];
};

test("选模型与思考等级：新对话先选好就用它，中途换了下一句起用；没有思考等级的不列；说过话的重新打开还在", async ({page}) => {
    await openCodex(page);
    await pickModel(page, "Fake Quick");
    await pickEffort(page, "low", "低");
    await say(page, "先选好的");
    await expect(view(page)).toContainText("第 1 句");
    expect(await handed()).toEqual(["fake-quick", "low"]);

    await pickModel(page, "Fake Small");
    await picker(page).click();
    await expect(pickerPanel(page)).toBeVisible();
    await expect(pickerPanel(page).locator("[data-model-picker-thinking]")).toHaveCount(0);
    await closePicker(page);
    await say(page, "换了模型");
    await expect(view(page)).toContainText("第 2 句");
    expect(await handed()).toEqual(["fake-small", undefined]);

    await pickModel(page, "Fake Large");
    await pickEffort(page, "xhigh", "极高");
    await page.reload();
    await enterIdeMode(page);
    await expect(picker(page)).toContainText("Fake Large");
    await expect(picker(page)).toContainText("极高");
});

test("额度：状态栏的胶囊与设置的用量页都写每个窗口用了多少；刷新拿到新的数；取不到时照实说；Esc 关上、焦点回胶囊", async ({page}) => {
    const limits = (usedPercent: number) => ({limitId: "codex", primary: {usedPercent, windowDurationMins: 300, resetsAt: Math.floor(Date.now() / 1000) + 7_260}, secondary: {usedPercent: 12, windowDurationMins: 43_200, resetsAt: Math.floor(Date.now() / 1000) + 900_000}});
    await codex.behave({limits: limits(42)});
    await openCodex(page);
    const pill = page.locator("[data-status-external-quota]");
    await pill.click();
    const popover = page.locator("[data-status-external-quota-popover]");
    const codexQuota = popover.locator("[data-status-quota-provider='codex']");
    const meters = codexQuota.locator("[data-status-quota-window]");
    await popover.locator("[data-status-refresh-external-quota]").click();
    await expect(meters).toHaveCount(2);
    await expect(meters.first()).toContainText("5 小时");
    await expect(meters.first()).toContainText("42%");
    await expect(meters.last()).toContainText("30 天");
    // Antigravity 两个模型组、各两个窗口。
    await expect(popover.locator("[data-status-quota-provider='antigravity'] [data-status-quota-window]")).toHaveCount(4);
    await codex.behave({limits: limits(91)});
    await popover.locator("[data-status-refresh-external-quota]").click();
    await expect(meters.first()).toContainText("91%");
    await page.keyboard.press("Escape");
    await expect(popover).toHaveCount(0);
    await expect(pill).toBeFocused();

    await openSettingsAt(page, "external");
    await settingsWindow(page).locator("[data-external-nav='usage']").click();
    const card = settingsWindow(page).locator("[data-external-usage-card='codex']");
    await expect(card.locator("[data-external-usage-window]")).toHaveCount(2);
    await codex.behave({limitsFail: true});
    await settingsWindow(page).locator("[data-external-usage-refresh]").click();
    await expect(card).toContainText("这次没有取到额度");
});

test("设置里的 Codex 一段：账号与版本；一个模型的默认思考等级写进设置；退出登录后写怎么办，登录后重新检查就好", async ({page}) => {
    await openCodex(page);
    await manageExternal(page);
    await settingsWindow(page).locator("[data-external-nav='codex']").click();
    const section = settingsWindow(page).locator("[data-codex-page='codex']");
    await expect(section.locator("[data-codex-state]")).toContainText("可以使用");
    await expect(section.locator("[data-codex-program]")).toContainText("0.166.0");
    await expect(section.locator("[data-codex-account]")).toContainText("ChatGPT Plus");

    const stored = async (): Promise<unknown> => JSON.parse(await readFile(join(stateRoot, "settings.json"), "utf8"));
    await section.locator("[data-codex-model-effort='fake-quick']").click();
    await page.getByRole("option", {name: "低", exact: true}).click();
    await expect.poll(stored).toMatchObject({"nbook.agent/codexModels": {"fake-quick": {defaultEffort: "low"}}});
    await expect(page.getByRole("listbox")).toHaveCount(0);

    await codex.behave({loggedOut: true});
    await section.locator("[data-codex-recheck]").click();
    await expect(section.locator("[data-codex-state]")).toContainText("未登录");
    await expect(section).toContainText("codex login");
    await codex.behave({});
    await section.locator("[data-codex-recheck]").click();
    await expect(section.locator("[data-codex-state]")).toContainText("可以使用");
    await page.keyboard.press("Escape");
    await expect(settingsWindow(page)).toBeHidden();
    await expect(view(page).locator("[data-notice-card]")).toHaveCount(0);
});

test("Antigravity ACP：命令打开它的新对话、Orchestrator 没有思考等级、MCP 改稿审批与设置页 Antigravity 分区", async ({page}) => {
    await writeFile(join(projectDir, "chapter.md"), "林小满推开门。\n");
    await page.goto(new URL("/?project=book", server.url).href);
    await enterIdeMode(page);
    await talkWith(page, "antigravity");
    await expect(picker(page)).toContainText("Gemini Neon");

    await pickModel(page, "Orchestrator (Neon)");
    await picker(page).click();
    await expect(pickerPanel(page)).toBeVisible();
    await expect(pickerPanel(page).locator("[data-model-picker-thinking]")).toHaveCount(0);
    await closePicker(page);
    await pickModel(page, "Claude Opus 5.5");
    await pickEffort(page, "medium", "中");

    // 发话经 ACP call_mcp_tool 触发对话内审批卡，批准后文件更新。
    await say(page, "改 chapter.md：推开门→望向星空");
    await view(page).locator("[data-approval-decision='allow']").click();
    await expect.poll(chapter).toBe("林小满望向星空。\n");
    await expect(composer(page)).toBeVisible();
    const lastAgy = (await agy.requests("turn:effective")).at(-1)!.params;
    expect([lastAgy["model"], lastAgy["effort"]]).toEqual(["claude-opus-5-5", "medium"]);

    await manageExternal(page);
    await settingsWindow(page).locator("[data-external-nav='antigravity']").click();
    const agySection = settingsWindow(page).locator("[data-codex-page='antigravity']");
    await expect(agySection.locator("[data-codex-state]")).toContainText("可以使用");
    await expect(agySection.locator("[data-codex-program]")).toContainText("1.6.4");
    await expect(agySection.locator("[data-codex-account]")).toContainText("Google AI Ultra");
    await settingsWindow(page).locator("[data-external-nav='mcp']").click();
    await expect(settingsWindow(page).locator("[data-mcp-config='antigravity']")).toContainText("agy mcp add");
    await page.keyboard.press("Escape");
    await expect(settingsWindow(page)).toBeHidden();
});

test("双引擎发图与 MCP 读图回显：Codex 与 Antigravity 选择图片发出、用户气泡缩略图、MCP read 工具卡片回图缩略图与点击大图预览，以及不支持看图时的拦截提示", async ({page}) => {
    const tinyPng = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64");
    const localImgPath = join(tmp, "upload-sketch.png");
    await writeFile(localImgPath, tinyPng);
    await writeFile(join(projectDir, "map.png"), tinyPng);

    // 1. Codex 新对话（每个用例都是新浏览器，初始即在新对话）：通过输入框文件选择器添加图片，发出并让 Codex 经 MCP read 读取作品里的 map.png。
    await openCodex(page);
    const fileInput = view(page).locator("[data-agent-composer] input[type='file']");
    await fileInput.setInputFiles(localImgPath);
    await expect(view(page).locator("[data-agent-composer] img.prompt-strip__img")).toBeVisible();

    await composer(page).click();
    await page.keyboard.insertText("读 map.png 并说明构图 ");
    await page.keyboard.press("Enter");

    await expect(stream(page)).toContainText(`[收到本地图片 1 张:${String(tinyPng.byteLength)}B]`);
    await expect(stream(page).locator(".acv-user-content img").first()).toBeVisible();

    // 展开已结束轮次的整轮摘要、过程链与读取文件行，查看 MCP read 工具卡上的图片缩略图并点开大图预览对话框。
    const turnSummary = stream(page).locator("[data-turn-summary]").first();
    if (await turnSummary.count() > 0) await turnSummary.click();
    const chainSummary = stream(page).locator("[data-chain-summary]").first();
    await expect(chainSummary).toBeVisible();
    await chainSummary.click();
    await stream(page).getByRole("button", {name: /map\.png/u}).first().click();
    const toolThumb = stream(page).locator("[data-tool-image]").first();
    await expect(toolThumb).toBeVisible();
    await toolThumb.click();
    const previewImg = page.locator("[role='dialog'] .acv-image-preview__image");
    await expect(previewImg).toBeVisible();
    await expect(previewImg).not.toHaveClass(/is-loading/u);
    await page.keyboard.press("Escape");
    await expect(previewImg).toHaveCount(0);

    // 2. Antigravity ACP 新对话：先验证不支持看图时挡住发送并保留图文草稿，开启看图能力后正常带图发出。
    const recheckAntigravity = async (): Promise<void> => {
        await manageExternal(page);
        await settingsWindow(page).locator("[data-external-nav='antigravity']").click();
        const recheck = settingsWindow(page).locator("[data-codex-page='antigravity'] [data-codex-recheck]");
        await recheck.click();
        await expect(recheck).toBeEnabled();
        await page.keyboard.press("Escape");
        await expect(settingsWindow(page)).toBeHidden();
    };
    await agy.behave({promptImage: false});
    await talkWith(page, "antigravity");
    await recheckAntigravity();

    await fileInput.setInputFiles(localImgPath);
    await expect(view(page).locator("[data-agent-composer] img.prompt-strip__img")).toBeVisible();
    await composer(page).click();
    await page.keyboard.insertText("Antigravity 看图测试 ");
    await expect(view(page).locator(".acv-composer__primary")).toBeDisabled();

    // 升级/开启 ACP 图片能力并在设置里重新检查后，原图文草稿无需重选即可发出。
    await agy.behave({promptImage: true});
    await recheckAntigravity();
    await expect(view(page).locator(".acv-composer__primary")).toBeEnabled();
    await view(page).locator(".acv-composer__primary").click();
    await expect(stream(page)).toContainText(/\[收到 ACP 图片 1 张:image\/(?:png|webp)\/\d+B\]/u);
});
