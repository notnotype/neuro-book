/**
 * “Codex”视图在真实 Chrome 与生产构建上的验收（docs/specs/agent/external-sessions.md 验收 1、2、4、5、7、9、10、12 到 14）：服务端照常启动一个假的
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

test("位置填错：设置页与对话里都写着路径无效，模型选择器停用、不留着上次的模型名；“填写程序位置”落到设置的“外部 Agent”页；填对再重试就找到了", async ({page}) => {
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
    await expect(card).toContainText("自定义 Codex 路径无效");
    await expect(picker(page)).toBeDisabled();
    await expect(picker(page)).not.toContainText("Fake");
    await card.getByRole("button", {name: "填写程序位置"}).click();
    await expect(page.locator("[data-settings-nav-current]")).toHaveText("外部 Agent");
    await expect(settingsWindow(page).locator("[data-codex-page='codex'] [data-codex-state]")).toHaveText("自定义 Codex 路径无效");
    await fill(codex.executable);
    await card.getByRole("button", {name: "重试"}).click();
    await expect(card).toContainText("Codex 还没有登录");
});

test("还没说过话就选好的模型与思考等级，刷新后还在；从模型菜单进设置，Esc 关得上", async ({page}) => {
    await openCodex(page);
    await pickModel(page, "Fake Quick");
    await pickEffort(page, "低");
    await page.reload();
    await enterIdeMode(page);
    await expect(picker(page)).toContainText("Fake Quick");
    await expect(picker(page)).toContainText("低");

    // 用鼠标点菜单里的一项打开设置：菜单收起时交还焦点，不能把焦点抢回设置窗口外面。
    await picker(page).click();
    await page.getByRole("menuitem", {name: "管理模型…"}).click();
    await expect(page.locator("[data-settings-nav-current]")).toBeFocused();
    await expect(page.getByRole("menu")).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(settingsWindow(page)).toBeHidden();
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
    const named = (count: number): string => count === 0 ? "外部 Agent" : `外部 Agent ${String(count)}`;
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

const picker = (page: Page) => view(page).locator("[data-model-picker]");
async function pickModel(page: Page, name: string): Promise<void> {
    await picker(page).click();
    await page.getByRole("menuitemradio", {name}).click();
    await expect(picker(page)).toContainText(name);
}
async function pickEffort(page: Page, name: string): Promise<void> {
    await picker(page).click();
    await page.getByRole("menuitem", {name: /思考/u}).press("ArrowRight");
    await page.getByRole("menuitemradio", {name, exact: true}).click();
    await expect(picker(page)).toContainText(name);
}
/** 最近一轮交给 Codex 的模型与思考等级。 */
const handed = async (): Promise<unknown[]> => {
    const {params} = (await codex.requests("turn/start")).at(-1)!;
    return [params["model"], params["effort"]];
};

test("选模型与思考等级：新对话先选好就用它，中途换了下一句起用；没有思考等级的不列；重新打开还在", async ({page}) => {
    // 每条用例是一个新浏览器，没有上次开着的那一场：这里就是新对话。
    await openCodex(page);
    await pickModel(page, "Fake Quick");
    await pickEffort(page, "低");
    await say(page, "先选好的");
    await expect(view(page)).toContainText("第 1 句");
    expect(await handed()).toEqual(["fake-quick", "low"]);

    await pickModel(page, "Fake Small");
    await picker(page).click();
    await expect(page.getByRole("menuitemradio", {name: "Fake Small"})).toBeVisible();
    await expect(page.getByRole("menuitem", {name: /思考/u})).toHaveCount(0);
    await page.keyboard.press("Escape");
    await say(page, "换了模型");
    await expect(view(page)).toContainText("第 2 句");
    expect(await handed()).toEqual(["fake-small", undefined]);

    await pickModel(page, "Fake Large");
    await pickEffort(page, "极高");
    await page.reload();
    await enterIdeMode(page);
    await expect(picker(page)).toContainText("Fake Large");
    await expect(picker(page)).toContainText("极高");
});

test("额度弹层：每个窗口用了多少、什么时候重置；刷新拿到新的数；取不到时照实说；Esc 关上、焦点回输入框", async ({page}) => {
    const limits = (usedPercent: number) => ({limitId: "codex", primary: {usedPercent, windowDurationMins: 300, resetsAt: Math.floor(Date.now() / 1000) + 7_260}, secondary: {usedPercent: 12, windowDurationMins: 43_200, resetsAt: Math.floor(Date.now() / 1000) + 900_000}});
    await codex.behave({limits: limits(42)});
    await openCodex(page);
    await view(page).locator("[data-composer-toolbar='codex-usage']").click();
    const popover = page.locator("[data-codex-usage-popover]");
    const meters = popover.locator("[data-codex-usage-window]");
    await expect(meters).toHaveCount(2);
    await expect(meters.first()).toContainText("5 小时");
    await expect(meters.first()).toContainText("已用 42%");
    await expect(meters.first()).toContainText(/2 小时 \d+ 分后重置/u);
    await expect(meters.last()).toContainText("30 天");
    await codex.behave({limits: limits(91)});
    await popover.locator("[data-codex-usage-refresh]").click();
    await expect(meters.first()).toContainText("已用 91%");
    await codex.behave({limitsFail: true});
    await popover.locator("[data-codex-usage-refresh]").click();
    await expect(popover).toContainText("这次没有取到额度");
    await page.keyboard.press("Escape");
    await expect(popover).toHaveCount(0);
    await expect(composer(page)).toBeFocused();
});

test("设置里的 Codex 一段：账号、版本与额度；默认模型写进设置、新对话用它；退出登录后写怎么办，登录后重新检查就好", async ({page}) => {
    await openCodex(page);
    await picker(page).click();
    await page.getByRole("menuitem", {name: "管理模型…"}).click();
    const section = settingsWindow(page).locator("[data-codex-page='codex']");
    await expect(section.locator("[data-codex-state]")).toHaveText("可以使用");
    await expect(section.locator("[data-codex-program]")).toContainText("0.166.0");
    await expect(section.locator("[data-codex-account]")).toContainText("ChatGPT Plus");
    await expect(section.locator("[data-codex-usage-window]")).toHaveCount(2);

    const stored = async (): Promise<unknown> => JSON.parse(await readFile(join(stateRoot, "settings.json"), "utf8"));
    await section.locator("[data-codex-model]").click();
    await page.getByRole("option", {name: "Fake Quick", exact: true}).click();
    await expect.poll(stored).toMatchObject({"nbook.agent/codexModel": "fake-quick"});
    await expect(page.getByRole("listbox")).toHaveCount(0);
    await section.locator("[data-codex-effort]").click();
    await expect(page.getByRole("option")).toHaveCount(3);
    await page.getByRole("option", {name: "低", exact: true}).click();
    await expect.poll(stored).toMatchObject({"nbook.agent/codexEffort": "low"});

    await codex.behave({loggedOut: true});
    await section.locator("[data-codex-recheck]").click();
    await expect(section.locator("[data-codex-state]")).toHaveText("Codex 还没有登录");
    await expect(section).toContainText("codex login");
    await expect(section.locator("[data-codex-usage]")).toHaveCount(0);
    await codex.behave({});
    await section.locator("[data-codex-recheck]").click();
    await expect(section.locator("[data-codex-state]")).toHaveText("可以使用");
    await expect(page.getByRole("listbox")).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(settingsWindow(page)).toBeHidden();

    await expect(view(page).locator("[data-notice-card]")).toHaveCount(0);
    await say(page, "用默认的");
    await expect.poll(handed).toEqual(["fake-quick", "low"]);
});

test("Antigravity ACP：切换外部引擎、Orchestrator 与思考等级选择、双模型组额度弹层、MCP 改稿审批与设置页 Antigravity 分区", async ({page}) => {
    await writeFile(join(projectDir, "chapter.md"), "林小满推开门。\n");
    await openCodex(page);

    // 新对话输入框上方分段切换到 Antigravity。
    const runtimeSwitch = view(page).locator("[data-external-runtime-switch]");
    await expect(runtimeSwitch).toBeVisible();
    await runtimeSwitch.getByRole("radio", {name: "Antigravity"}).click();
    await expect(view(page)).toContainText("和 Antigravity 说话");
    await expect(picker(page)).toContainText("Gemini Neon");

    // 选无思考等级的 Orchestrator (Neon) 时菜单不列思考等级；再切回 Claude Opus 5.5 选“中”。
    await pickModel(page, "Orchestrator (Neon)");
    await picker(page).click();
    await expect(page.getByRole("menuitem", {name: /思考/u})).toHaveCount(0);
    await page.keyboard.press("Escape");
    await pickModel(page, "Claude Opus 5.5");
    await pickEffort(page, "中");

    // 输入框旁额度弹层展示 Antigravity 双模型组（4 个窗口）。
    await view(page).locator("[data-composer-toolbar='codex-usage']").click();
    const popover = page.locator("[data-codex-usage-popover]");
    await expect(popover).toContainText("Antigravity 额度");
    await expect(popover.locator("[data-codex-usage-window]")).toHaveCount(4);
    await expect(popover).toContainText("Gemini Models · 5 小时");
    await expect(popover).toContainText("Claude and GPT models · 每周");
    await page.keyboard.press("Escape");
    await expect(popover).toHaveCount(0);

    // 发话经 ACP call_mcp_tool 触发对话内审批卡，批准后文件更新，且已有对话中引擎切换器收起。
    await say(page, "改 chapter.md：推开门→望向星空");
    await expect(runtimeSwitch).toHaveCount(0);
    await view(page).locator("[data-approval-decision='allow']").click();
    await expect.poll(chapter).toBe("林小满望向星空。\n");
    await expect(composer(page)).toBeVisible();
    const lastAgy = (await agy.requests("turn:effective")).at(-1)!.params;
    expect([lastAgy["model"], lastAgy["effort"]]).toEqual(["claude-opus-5-5", "medium"]);

    // 从模型菜单打开设置：Antigravity 分区与三段 MCP 接入配置（含 agy mcp add）齐全。
    await picker(page).click();
    await page.getByRole("menuitem", {name: "管理模型…"}).click();
    const agySection = settingsWindow(page).locator("[data-codex-page='antigravity']");
    await expect(agySection.locator("[data-codex-state]")).toHaveText("可以使用");
    await expect(agySection.locator("[data-codex-program]")).toContainText("1.6.4");
    await expect(agySection.locator("[data-codex-account]")).toContainText("Google AI Ultra");
    await expect(agySection.locator("[data-codex-usage-window]")).toHaveCount(4);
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

    const stream = view(page).locator("[data-agent-stream]");
    await expect(stream).toContainText(`[收到本地图片 1 张:${String(tinyPng.byteLength)}B]`);
    await expect(stream.locator(".acv-user-content img").first()).toBeVisible();

    // 展开已结束轮次的整轮摘要、过程链与读取文件行，查看 MCP read 工具卡上的图片缩略图并点开大图预览对话框。
    const turnSummary = stream.locator("[data-turn-summary]").first();
    if (await turnSummary.count() > 0) await turnSummary.click();
    const chainSummary = stream.locator("[data-chain-summary]").first();
    await expect(chainSummary).toBeVisible();
    await chainSummary.click();
    await stream.getByRole("button", {name: /map\.png/u}).first().click();
    const toolThumb = stream.locator("[data-tool-image]").first();
    await expect(toolThumb).toBeVisible();
    await toolThumb.click();
    const previewImg = page.locator("[role='dialog'] .acv-image-preview__image");
    await expect(previewImg).toBeVisible();
    await expect(previewImg).not.toHaveClass(/is-loading/u);
    await page.keyboard.press("Escape");
    await expect(previewImg).toHaveCount(0);

    // 2. Antigravity ACP 新对话：先验证不支持看图时挡住发送并保留图文草稿，开启看图能力后正常带图发出。
    const recheckAntigravity = async (): Promise<void> => {
        await picker(page).click();
        await page.getByRole("menuitem", {name: "管理模型…"}).click();
        await settingsWindow(page).locator("[data-codex-page='antigravity'] [data-codex-recheck]").click();
        await expect(settingsWindow(page).locator("[data-codex-page='antigravity'] [data-codex-recheck]")).toBeEnabled();
        await page.keyboard.press("Escape");
        await expect(settingsWindow(page)).toBeHidden();
    };
    await agy.behave({promptImage: false});
    await page.getByRole("button", {name: "新建会话", exact: true}).click();
    const runtimeSwitch = view(page).locator("[data-external-runtime-switch]");
    await runtimeSwitch.getByRole("radio", {name: "Antigravity"}).click();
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
    await expect(stream).toContainText(/\[收到 ACP 图片 1 张:image\/(?:png|webp)\/\d+B\]/u);
});
