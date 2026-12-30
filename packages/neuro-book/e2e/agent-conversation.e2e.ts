/**
 * 对话界面在真实 Chrome 里的验收（docs/specs/agent/conversation.md 验收 1–6）：生产构建的后端与前端，项目与设置都是真的，模型是 Bun 子进程里的本机端点。
 * 等页面上可观察的变化，不按时长等待。
 */

import {spawn} from "node:child_process";
import {randomUUID} from "node:crypto";
import {mkdir, readdir, readFile, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {expect, test} from "@playwright/test";
import type {Page} from "@playwright/test";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {productPlugins} from "nbook/manifest";
import {localModelSettings} from "nbook/plugins/agent/testing/endpoint";
import {createPluginInventory} from "nbook/plugin-platform/backend/inventory";
import {NO_INSTALLED_PLUGINS} from "nbook/plugin-platform/backend/startup";
import {NEUROBOOK_PROFILE} from "nbook/plugin-platform-profile";

import {approvedByOf, choosePickedProfile, newAgentSession, openSessionsView, sessionsHead} from "./agent-chat";
import {enterIdeMode, PACKAGE_ROOT, startProductServer, track} from "./fixtures";
import type {ProcessHandle, ProductServer} from "./fixtures";
import {openSettingsAt, openSettingsWindow, settingsWindow} from "./support/settings";

let tmp = "";
let projectDir = "";
let stateRoot = "";
let server: ProductServer;
let endpoint: ProcessHandle & {control: string; child: ReturnType<typeof spawn>};

async function control(path: string, body?: unknown): Promise<unknown> {
    const response = await fetch(`${endpoint.control}${path}`, body === undefined ? {} : {method: "POST", body: JSON.stringify(body)});
    return response.json();
}
const script = (...replies: unknown[]) => control("/script", replies);
const requests = async () => await control("/requests") as {messages: unknown[]; tools: string[]}[];

test.beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-e2e", "agent-conversation");
    projectDir = join(tmp, "Book");
    stateRoot = join(tmp, "state");
    const id = randomUUID();
    await mkdir(join(projectDir, ".nbook"), {recursive: true});
    await mkdir(join(projectDir, "正文"), {recursive: true});
    await writeFile(join(projectDir, ".nbook/project.json"), JSON.stringify({schema: 1, id}));
    await writeFile(join(projectDir, "正文/第三章.md"), "雨越下越大。\n他没有回头。\n巷口的灯灭了。\n");
    await mkdir(join(stateRoot, "user"), {recursive: true});
    await writeFile(join(stateRoot, "projects.json"), JSON.stringify({schema: 1, projects: [{id, name: "book", path: projectDir}]}));

    const child = spawn("bun", [join("e2e", "support", "agent-endpoint.ts")], {cwd: PACKAGE_ROOT, stdio: ["pipe", "pipe", "pipe"]});
    const handle = track(child);
    const [, baseUrl, controlUrl] = await handle.waitFor(/READY (\S+) (\S+)/u);
    endpoint = {...handle, control: controlUrl!, child};
    await writeFile(join(stateRoot, "settings.json"), JSON.stringify({...localModelSettings(baseUrl!, {compactionRole: true}), "nbook.agent/approvalMode": "ask", "nbook.agent/modelRetries": 1}));
    server = await startProductServer(stateRoot);
});

test.afterAll(async () => {
    expect(await server.stop()).toBe(0);
    endpoint.child.stdin?.end();
    await endpoint.exit;
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

const input = (page: Page) => page.getByRole("textbox", {name: "消息输入框"});

/** 打开作品，经命令面板把对话带到前面。 */
async function openConversation(page: Page): Promise<void> {
    await page.goto(new URL("/?project=book", server.url).href);
    await enterIdeMode(page);
    await expect(page.locator("[data-explorer-row]").first()).toBeVisible();
    await page.keyboard.press("Control+Shift+P");
    await page.keyboard.type("打开对话");
    await page.keyboard.press("Enter");
    await expect(input(page)).toBeVisible();
}

async function send(page: Page, text: string): Promise<void> {
    await input(page).click();
    await page.keyboard.type(text);
    await page.keyboard.press("Enter");
}

/** 输入一条斜杠命令并执行：第一次回车选中菜单里的命令，第二次发出去（同“输入框”用例里的 /new）。 */
async function runCommand(page: Page, text: string): Promise<void> {
    await input(page).click();
    await page.keyboard.type(text);
    await page.keyboard.press("Enter");
    await page.keyboard.press("Enter");
}

/** 右栏对话视图所在面板头的标题按钮：视图接管标题区后，头的中间一列在它里面（conversation.md 输出 44）。 */
const CONVERSATION_VIEW = "nbook.agent.conversation";
/** “会话”容器：里面有两个视图，入口的 id 是容器自己的。 */
const SESSIONS_CONTAINER = "nbook.agent.sessions-hub";
const conversationHandle = (page: Page) => page.locator(`[data-panel-tab="view:${CONVERSATION_VIEW}"]`);
const panelHeadOf = (page: Page, viewId: string) => page.locator(`[data-panel-head]:has([data-panel-tab="view:${viewId}"])`);

// 覆盖 conversation.md 输出 2、3、44、57“展开”：旧的宽版（右栏拖到 600 像素以上两栏、列表栏常驻、可拖线收成头像列）已经没有，完整列表在右轨展开之后。
test("“会话”容器（conversation.md 输出 2、3、44、82）：点入口带上的“会话”切过去、右轨不展开；点一行回到消息视图、同一份聊天区，对话的头仍在面板头里", async ({page}) => {
    await page.setViewportSize({width: 1600, height: 900});
    await openConversation(page);
    await newAgentSession(page);
    const rail = page.locator('[data-rail="auxiliarybar"]');
    await expect(rail).toHaveAttribute("data-rail-state", "collapsed");
    const node = await page.locator(`[data-content="view:${CONVERSATION_VIEW}"]`).elementHandle();

    // 默认不占席位：先经命令落位，回到对话，再点它的入口。
    const view = await openSessionsView(page);
    await rail.locator(`[data-tool-band] [data-tool-view="${CONVERSATION_VIEW}"]`).click();
    await expect(view).toBeHidden();
    await rail.locator(`[data-tool-band] [data-tool-entry="${SESSIONS_CONTAINER}"]`).click();
    await expect(view).toBeVisible();
    await expect(rail).toHaveAttribute("data-rail-state", "collapsed");
    await expect(page.locator("[data-messages-list-panel]")).toHaveCount(0);
    // 点一行：回到消息视图，聊天区换成那个会话，还是这一个视图、同一份聊天区；头不换位置，停靠时一直在面板头里（输出 44）。
    const rows = view.locator("[data-panel-row]");
    await expect(rows.first()).toBeVisible();
    await rows.first().click();
    await expect(view).toBeHidden();
    await expect(conversationHandle(page).locator("[data-header-title]")).toBeVisible();
    await expect(page.locator("[data-agent-head]")).toBeHidden();
    await expect(input(page)).toBeVisible();
    expect(await page.locator(`[data-content="view:${CONVERSATION_VIEW}"]`).evaluate((element, other) => element === other, node)).toBe(true);
});

test("会话改名（conversation.md 输出 3）：行菜单的“改名”打开贴着那一行的浮层，输入框拿到焦点；Esc 不改、焦点回到那一行；回车改名", async ({page}) => {
    await page.setViewportSize({width: 1600, height: 900});
    await openConversation(page);
    await newAgentSession(page);
    const list = await openSessionsView(page);
    const row = list.locator("[data-panel-row]").first();
    await expect(row).toBeVisible();
    const sessionId = await row.getAttribute("data-session");
    expect(sessionId).not.toBeNull();
    const popover = page.locator("[data-session-rename]");
    const field = popover.locator("input").first();
    const openRename = async (): Promise<void> => {
        await row.hover();
        await row.locator("xpath=..").locator("[data-panel-more]").click();
        await page.getByRole("menuitem", {name: "改名"}).click();
        await expect(field).toBeFocused();
    };

    await openRename();
    // 贴着被改名的那一行（不是整个列表）：浮层的上边在这一行下边的不远处。
    const rowBox = await row.boundingBox();
    const popoverBox = await popover.boundingBox();
    if (rowBox === null || popoverBox === null) throw new Error("量不到行或浮层");
    expect(popoverBox.y - (rowBox.y + rowBox.height)).toBeGreaterThanOrEqual(0);
    expect(popoverBox.y - (rowBox.y + rowBox.height)).toBeLessThan(40);
    await field.fill("改名用例甲");
    await page.keyboard.press("Escape");
    await expect(popover).toHaveCount(0);
    await expect(row).toBeFocused();
    await expect(row).not.toContainText("改名用例甲");

    await openRename();
    await field.fill("改名用例乙");
    await page.keyboard.press("Enter");
    const renamed = list.locator(`[data-panel-row][data-session="${sessionId ?? ""}"]`);
    await expect(renamed).toContainText("改名用例乙");
    await expect(renamed).toBeFocused();
});

// 覆盖 conversation.md 输出 44（停靠时照旧接管标题区，左列只留返回）、57：头的标题在面板头里；左列没有“新建”，按标题不开列表、不展开右轨。
test("对话写在面板头上（conversation.md 输出 44、57）：停靠时头在面板头里，左列没有“新建”（挪进了“会话”视图）；按标题不开列表、不展开右轨", async ({page}) => {
    await openConversation(page);
    await newAgentSession(page);
    const handle = conversationHandle(page);
    const rail = page.locator('[data-rail="auxiliarybar"]');
    await expect(handle.locator("[data-header-title]")).toBeVisible();
    await expect(page.locator("[data-agent-head]")).toBeHidden();
    await expect(page.locator("[data-header-new]")).toHaveCount(0);
    await expect(rail.locator("[data-messages-new-session]")).toHaveCount(0);

    // 按标题不再开列表：右轨照旧收着，没有列表，标题按钮也不带“展开着”。
    await handle.click();
    await expect(page.locator("[data-messages-list-panel]")).toHaveCount(0);
    await expect(rail).toHaveAttribute("data-rail-state", "collapsed");
    await expect(handle).not.toHaveAttribute("aria-expanded", "true");
});

/** 指针拖一段：按下、过起拖门槛、再走到终点松开。 */
async function dragBy(page: Page, from: {x: number; y: number}, dx: number, dy: number): Promise<void> {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + dx / 4, from.y + dy / 4, {steps: 2});
    await page.mouse.move(from.x + dx, from.y + dy, {steps: 6});
    await page.mouse.up();
}

const centerOf = async (page: Page, selector: string): Promise<{x: number; y: number}> => {
    const box = (await page.locator(selector).first().boundingBox())!;
    return {x: box.x + box.width / 2, y: box.y + box.height / 2};
};

/** 这一点上最上面的元素在不在 `selector` 里：判断“看得见、点得到、没被盖住”，不靠 click（Playwright 会先把目标滚进裁切它的容器再点）。 */
const hitIn = (page: Page, at: {x: number; y: number}, selector: string): Promise<boolean> =>
    page.evaluate(({at, selector}) => document.elementFromPoint(at.x, at.y)?.closest(selector) != null, {at, selector});

// 覆盖 workbench/views.md 输出 19“自绘头”、ui/workbench-layout.md 输出 51“顶格”、conversation.md 输出 57“浮动”：单标签浮动窗里没有面板头那一行，聊天头顶到窗口顶；视图段在窗的右边缘、“回到停靠”在它顶格；按空白、标题拖窗口，按钮上不起拖；空白处右键是“移动到”；标题按钮聚焦才显示。窗里成不了多标签（workbench/views.md 输出 22 的位置限制），所以“成了标签条时面板头回来”不再有这个场景。
test("浮动窗里自绘头（workbench/views.md 输出 19 的“自绘头”，ui/workbench-layout.md 输出 51，conversation.md 输出 57）：没有面板头那一行，聊天头同高顶到窗口顶；视图段在窗的右边缘，“回到停靠”在它的顶格；按空白、标题拖窗口，视图段的按钮上不起拖；空白处右键是“移动到”；标题按钮聚焦才显示", async ({page}) => {
    await openConversation(page);
    await newAgentSession(page);
    await input(page).click();
    await page.keyboard.type("头搬家前写的字");
    const node = await page.locator(`[data-content="view:${CONVERSATION_VIEW}"]`).elementHandle();

    // 浮出窗口收在“⋯”里，面板头上不再另有一颗随鼠标出现的按钮（它与“⋯”里的是同一件事）。
    const head = panelHeadOf(page, CONVERSATION_VIEW);
    await expect(head.locator("[data-panel-action=\"nbook.view.float\"]")).toBeHidden();
    await head.locator("[data-header-more]").click();
    await page.getByRole("menuitem", {name: "在独立窗口打开"}).click();
    const chrome = page.locator("[data-float-chrome]");
    await expect(chrome).toHaveCount(1);
    const target = (await chrome.getAttribute("data-float-chrome"))!;
    const ownHead = page.locator(`[data-panel-head="${target}"][data-own-head]`);
    const agentHead = page.locator("[data-agent-head]");
    await expect(ownHead).toHaveCount(1);
    await expect(agentHead).toBeVisible();
    await expect(agentHead).toHaveAttribute("data-window-drag", "");
    await expect(page.locator(`[data-leaf="${target}"] [data-panel-head]`)).toHaveCount(0);
    // 鼠标操作之后程序把焦点放到标题按钮上（外壳还焦点、关“移动到”菜单都这样做）：它不冒出来压住视图的头，只有键盘聚焦才显示。
    const title = ownHead.locator("[data-panel-tab]");
    await title.evaluate((element) => element.focus());
    await expect(title).toBeFocused();
    await expect(title).toHaveCSS("opacity", "0");
    // 可访问名称：标题按钮是以声明标题命名的按钮（在 h2 里），内容 region 仍以同一个标题命名，自绘不改它（输出 19 的“自绘头”、ui/workbench-layout.md 输出 20）。
    const titleText = ((await title.textContent()) ?? "").trim();
    expect(titleText).not.toBe("");
    await expect(ownHead.getByRole("button", {name: titleText})).toHaveCount(1);
    await expect(ownHead.getByRole("heading", {level: 2, name: titleText})).toHaveCount(1);
    await expect(page.locator("[role=\"region\"][data-own-head]")).toHaveAccessibleName(titleText);
    await expect(page.getByRole("region", {name: titleText}).filter({has: agentHead})).toHaveCount(1);

    /** 窗口卡片、内容与第一行的几何。 */
    const rows = () => page.evaluate(({target, key}) => {
        const rect = (selector: string) => {
            const box = document.querySelector(selector)?.getBoundingClientRect();
            return box === undefined ? null : {top: box.top, bottom: box.bottom, left: box.left, right: box.right, height: box.height};
        };
        return {card: rect(`[data-shell-card="${target}"]`)!, content: rect(`[data-content="${key}"] [data-messages-host]`)!, head: rect("[data-agent-head]"), edge: rect("[data-float-rail]")};
    }, {target, key: `view:${CONVERSATION_VIEW}`});

    // 对话头同高 40、顶到窗口顶，内容的上边就是卡片的上边；视图段在窗的右边缘、贯通窗高（收着时宽 48，聊天头在它左边）。
    let geo = await rows();
    expect(Math.abs(geo.content.top - geo.card.top)).toBeLessThan(1);
    expect(Math.abs(geo.head!.top - geo.card.top)).toBeLessThan(1);
    expect(Math.round(geo.head!.height)).toBe(40);
    expect(Math.abs(geo.edge!.right - geo.card.right)).toBeLessThan(1);
    expect(Math.abs(geo.edge!.top - geo.card.top)).toBeLessThan(1);
    expect(geo.head!.right).toBeLessThanOrEqual(geo.edge!.left + 1);
    // 上面两个角是窗口的圆角：角上那一点的各层里没有消息视图（最上面是窗口的缩放手柄，所以看全部各层，不只看最上面的）。
    const inCorner = (x: number, y: number) => page.evaluate(({x, y}) => document.elementsFromPoint(x, y).some((element) => element.closest("[data-messages-host]") !== null), {x, y});
    expect(await inCorner(geo.card.left + 1, geo.card.top + 1)).toBe(false);
    expect(await inCorner(geo.card.right - 1, geo.card.top + 1)).toBe(false);
    expect(await inCorner(geo.card.left + 20, geo.card.top + 20)).toBe(true);

    // “回到停靠”在窗右上角那一格（视图段的顶格）：悬停这块窗时看得见、点得到，它不在视图段之内，聊天头整个在它左边。
    await page.mouse.move(geo.card.left + 100, geo.card.top + 150);
    const dock = ownHead.locator("[data-panel-action=\"nbook.view.dock\"]");
    const frameActions = ownHead.locator("[data-hover-actions=\"frame\"]");
    await expect(frameActions).toHaveCSS("opacity", "1");
    expect(await hitIn(page, await centerOf(page, `[data-panel-head="${target}"] [data-panel-action="nbook.view.dock"]`), "[data-panel-action=\"nbook.view.dock\"]")).toBe(true);
    const dockBox = (await dock.boundingBox())!;
    const headEnd = await agentHead.locator(".acv-head__end").boundingBox();
    expect(headEnd!.x + headEnd!.width).toBeLessThanOrEqual(dockBox.x);
    expect(await dock.evaluate((element) => element.closest("[data-float-rail]") !== null)).toBe(false);
    // 指针离开窗口、焦点也不在窗里：按钮淡出（焦点在窗里时照旧显示）。
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.mouse.move(geo.card.left - 40 > 0 ? geo.card.left - 40 : 5, 5);
    await expect(frameActions).toHaveCSS("opacity", "0");

    // 按住对话头的标题文字拖：整个窗跟着走。按住视图段的按钮拖：窗不动。
    // 后面把资源管理器拖出这个窗时松在空处，它自己成了一个窗：只量消息视图这一个。
    const windowAt = async () => (await page.locator(`[data-float-chrome="${target}"]`).boundingBox())!;
    const before = await windowAt();
    await dragBy(page, await centerOf(page, "[data-agent-head] [data-header-title]"), -60, 30);
    await expect.poll(async () => Math.round((await windowAt()).x - before.x)).toBe(-60);
    expect(Math.round((await windowAt()).y - before.y)).toBe(30);
    const moved = await windowAt();
    await dragBy(page, await centerOf(page, "[data-float-rail] [data-rail-toggle]"), 50, 40);
    await expect(page.locator("[data-workbench-dragging]")).toHaveCount(0);
    expect(await windowAt()).toEqual(moved);
    await page.keyboard.press("Escape");
    // 聊天头自己的按钮在拖动区里面：中间隔着可交互元素，按住它拖窗不动（`windowDragRegion`，输出 19）。对照上面按标题文字拖是整窗移动。
    await dragBy(page, await centerOf(page, "[data-agent-head] button"), 50, 40);
    await expect(page.locator("[data-workbench-dragging]")).toHaveCount(0);
    expect(await windowAt()).toEqual(moved);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menu")).toHaveCount(0);

    // 空白处右键是这个视图的“移动到”；标题文字上右键不开（留给浏览器）。
    geo = await rows();
    // 头最左边几个像素是窗的左缩放手柄，空白处取它右边一点。
    await page.mouse.click(geo.head!.left + 24, geo.head!.top + 20, {button: "right"});
    await expect(page.getByRole("menu")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menu")).toHaveCount(0);
    await page.locator("[data-agent-head] [data-header-title]").click({button: "right"});
    await expect(page.getByRole("menu")).toHaveCount(0);
    // 图片上右键也留给浏览器（存图）。这个会话没有头像，往拖动区里放一张同样的图：按在图片上的判定与头像一样。
    await page.evaluate(() => {
        const image = document.createElement("img");
        image.alt = "";
        image.setAttribute("data-probe-image", "");
        image.style.cssText = "width:16px;height:16px;flex:none";
        image.src = "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='16' height='16'><rect width='16' height='16' fill='gray'/></svg>";
        document.querySelector("[data-agent-head]")!.prepend(image);
    });
    await expect(page.locator("[data-probe-image]")).toBeVisible();
    await page.locator("[data-probe-image]").click({button: "right"});
    await expect(page.getByRole("menu")).toHaveCount(0);
    await page.evaluate(() => document.querySelector("[data-probe-image]")?.remove());

    // 键盘：从视图里往回 Tab，先到“回到停靠”（焦点进了这一条，按钮显示），再到标题按钮：标题按钮平时不接指针，键盘聚焦时显示在左上角、点得到；
    // 它仍是拿起这个窗的入口，Enter 只激活、不开列表。
    const titleCenter = await centerOf(page, `[data-panel-head="${target}"] [data-panel-tab]`);
    expect(await hitIn(page, titleCenter, `[data-panel-head="${target}"] [data-panel-tab]`)).toBe(false);
    const focusedIs = (locator: typeof title) => locator.evaluate((element) => element === document.activeElement);
    // 从聊天头的“更多操作”起往回：输入框里 Shift+Tab 是切模式，不从那里走。
    await page.locator("[data-agent-head] button").first().focus();
    for (let step = 0; step < 8 && !(await focusedIs(dock)); step += 1) await page.keyboard.press("Shift+Tab");
    await expect(dock).toBeFocused();
    await expect(frameActions).toHaveCSS("opacity", "1");
    for (let step = 0; step < 8 && !(await focusedIs(title)); step += 1) await page.keyboard.press("Shift+Tab");
    await expect(title).toBeFocused();
    await expect(title).toHaveCSS("opacity", "1");
    expect(await hitIn(page, titleCenter, `[data-panel-head="${target}"] [data-panel-tab]`)).toBe(true);
    await page.keyboard.press("Enter");
    await expect(page.locator("[data-messages-list-panel]")).toHaveCount(0);
    await expect(title).toBeFocused();
    // 空格拿起（出拖影），Esc 放下；菜单键开“移动到”。
    await page.keyboard.press("Space");
    await expect(page.locator("[data-workbench-drag-ghost]")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.locator("[data-workbench-drag-ghost]")).toHaveCount(0);
    await title.focus();
    await title.press("ContextMenu");
    await expect(page.getByRole("menu")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menu")).toHaveCount(0);
    await input(page).click();
    await expect(title).toHaveCSS("opacity", "0");
    // F6 在面板之间走：标题按钮在这块窗的停靠点里（输出 19：F6、焦点落到标题、空格拿起、菜单键开“移动到”都落在它上）。
    // 回到一块面板时去它上次聚焦的元素，所以先把焦点放在标题上，F6 走开再走回来，落回标题才说明它是这块窗的一个停靠元素（落到输入框说明它不在里面）。
    const inWindow = () => page.evaluate((id) => {
        const active = document.activeElement;
        return active !== null && (active.closest(`[data-panel-head="${id}"]`) !== null || active.closest(`[data-content-leaf="${id}"]`) !== null);
    }, target);
    await title.focus();
    for (let step = 0; step < 12 && (await inWindow()); step += 1) await page.keyboard.press("F6");
    expect(await inWindow(), "F6 走出了这块窗").toBe(false);
    for (let step = 0; step < 12 && !(await inWindow()); step += 1) await page.keyboard.press("F6");
    expect(await inWindow(), "F6 走回了这块窗").toBe(true);
    await expect(title).toBeFocused();
    await expect(title).toHaveCSS("opacity", "1");
    await input(page).click();

    // 点“回到停靠”：窗没了，视图回到停靠位，面板头照常画、对话头不再是拖动区。
    geo = await rows();
    await page.mouse.move(geo.card.left + 200, geo.card.top + 200);
    const dockAt = await centerOf(page, `[data-panel-head="${target}"] [data-panel-action="nbook.view.dock"]`);
    expect(await hitIn(page, dockAt, "[data-panel-action=\"nbook.view.dock\"]")).toBe(true);
    await page.mouse.click(dockAt.x, dockAt.y);
    await expect(page.locator(`[data-float-chrome="${target}"]`)).toHaveCount(0);
    await expect(page.locator("[data-own-head]")).toHaveCount(0);
    await expect(agentHead).not.toHaveAttribute("data-window-drag", "");
    await expect(input(page)).toContainText("头搬家前写的字");
});

test("验收 1：发一条，看到回复与状态栏；刷新后回到同一会话", async ({page}) => {
    await script("这是回复。");
    await openConversation(page);
    await send(page, "你好");
    await expect(page.getByText("这是回复。")).toBeVisible();
    await expect(page.locator("[data-agent-status]")).toBeVisible();
    if (process.env.T17_SHOTS !== undefined) await page.screenshot({path: join(process.env.T17_SHOTS, "reply.png")});
    await expect(page.locator("[data-status-usage]")).toBeVisible();
    await page.reload();
    await enterIdeMode(page);
    await expect(page.locator("[data-explorer-row]").first()).toBeVisible();
    await expect(page.getByText("这是回复。")).toBeVisible();
    await expect(page.getByRole("article").getByText("你好", {exact: true})).toBeVisible();
});

test("第一屏：没有消息时是欢迎、最近对话与主创的开场指令；点一条指令，输入框里是它（conversation.md 输出 41）", async ({page}) => {
    await script("回复。");
    await openConversation(page);
    await newAgentSession(page);
    await send(page, "先聊一句");
    await expect(page.getByText("回复。")).toBeVisible();
    await newAgentSession(page);
    const welcome = page.locator("[data-agent-welcome]");
    await expect(welcome.getByRole("heading", {name: "NeuroBook 创作工作区"})).toBeVisible();
    // 刚才那段会话出现在最近对话里（标题可能还没生成，按条数看）。
    await expect(welcome.locator("[data-welcome-session]").first()).toBeVisible();
    const starters = welcome.locator("[data-welcome-starter]");
    await expect(starters).toHaveCount(3);
    const text = (await starters.nth(1).innerText()).trim();
    await starters.nth(1).click();
    await expect(input(page)).toContainText(text);
    await expect(input(page)).toBeFocused();
});

test("验收 2：Agent 改文件：向导显示 diff，收起再展开，批准后文件变了；拒绝并附言，模型收到这段话", async ({page}) => {
    await openConversation(page);
    await newAgentSession(page);
    await script({tool: "edit", args: {path: "project://正文/第三章.md", old_string: "他没有回头。", new_string: "他回头看了一眼。"}}, "改好了");
    await send(page, "改第三章");
    const wizard = page.locator("[data-agent-wizard]");
    await expect(wizard.locator("del")).toContainText("没有");
    if (process.env.T17_SHOTS !== undefined) await page.screenshot({path: join(process.env.T17_SHOTS, "approval.png")});
    await expect(wizard.locator("ins").first()).toBeVisible();
    await expect(page.locator("[data-agent-composer]")).toBeHidden();
    await expect(page.locator("[data-status-phase]")).toHaveText("等你批准");

    await page.keyboard.press("Escape");
    await expect(page.locator("[data-wizard-collapsed]")).toBeVisible();
    await page.locator("[data-wizard-expand]").click();
    await wizard.locator("[data-approval-decision='allow']").click();
    await expect(page.getByText("改好了")).toBeVisible();
    await expect(wizard).toHaveCount(0);
    await expect(input(page)).toBeFocused();
    expect(await readFile(join(projectDir, "正文/第三章.md"), "utf8")).toContain("他回头看了一眼。");

    await script({tool: "edit", args: {path: "project://正文/第三章.md", old_string: "巷口的灯灭了。", new_string: "灯还亮着。"}}, "那就不改");
    await send(page, "再改一处");
    await wizard.locator("[data-approval-note-toggle]").click();
    await wizard.locator("[data-approval-note] textarea, textarea[data-approval-note]").fill("这句不要动");
    await expect(wizard.locator("[data-approval-decision='allow']")).toBeDisabled();
    await wizard.locator("[data-approval-decision='deny']").click();
    await expect(page.getByText("那就不改")).toBeVisible();
    expect(JSON.stringify((await requests()).at(-1)!.messages)).toContain("这句不要动");
    expect(await readFile(join(projectDir, "正文/第三章.md"), "utf8")).toContain("巷口的灯灭了。");
});

test("一条回复多个调用：一起问，全部选完才提交，都批了才执行", async ({page}) => {
    await openConversation(page);
    await newAgentSession(page);
    await script({tools: [{tool: "write", args: {path: "user://一.md", content: "一"}}, {tool: "write", args: {path: "user://二.md", content: "二"}}]}, "两个都处理了");
    await send(page, "写两个文件");
    const wizard = page.locator("[data-agent-wizard]");
    await expect(wizard.locator("[data-wizard-count]")).toHaveText("第 1 / 2 个");
    await expect(wizard.locator("[data-approval-submit]")).toBeDisabled();
    await wizard.locator("[data-approval-decision='allow']").click();
    await expect(wizard.locator("[data-wizard-count]")).toHaveText("第 2 / 2 个");
    await wizard.locator("[data-approval-decision='deny']").click();
    await wizard.locator("[data-approval-submit]").click();
    await expect(page.getByText("两个都处理了")).toBeVisible();
});

test("验收 3：提问：单选加其它、多选、表单各答一次，结果回到模型", async ({page}) => {
    await openConversation(page);
    await newAgentSession(page);
    await script({tool: "ask", args: {questions: [
        {question: "视角？", options: [{label: "第一人称"}, {label: "第三人称"}]},
        {question: "哪些伏笔？", multiSelect: true, options: [{label: "钟声"}, {label: "父亲的表"}]},
        {question: "人物卡", options: [{label: "先不写"}, {label: "按我填的"}], form: {type: "object", required: ["name"], properties: {name: {type: "string", title: "名字"}}}},
    ]}}, "知道了");
    await send(page, "问我");
    const wizard = page.locator("[data-agent-wizard]");
    await wizard.locator("[data-question-other] input, input[data-question-other]").fill("第二人称");
    await wizard.locator("[data-question-step='next']").click();
    await wizard.getByText("钟声").click();
    await wizard.getByText("父亲的表").click();
    await wizard.locator("[data-question-step='next']").click();
    await wizard.getByRole("textbox", {name: "名字"}).fill("苏晴");
    await wizard.getByRole("textbox", {name: "名字"}).blur();
    await wizard.locator("[data-question-submit]").click();
    await expect(page.getByText("知道了")).toBeVisible();
    const sent = JSON.stringify((await requests()).at(-1)!.messages);
    expect(sent).toContain("第二人称");
    expect(sent).toContain("钟声");
    expect(sent).toContain("父亲的表");
    expect(sent).toContain("苏晴");
});

test("验收 4：两个窗口开同一会话，一个批准，另一个的向导消失", async ({page, context}) => {
    await openConversation(page);
    await newAgentSession(page);
    await script("先说一句");
    await send(page, "开始");
    await expect(page.getByText("先说一句")).toBeVisible();
    const other = await context.newPage();
    await openConversation(other);
    await expect(other.getByText("先说一句")).toBeVisible();

    await script({tool: "write", args: {path: "user://同一个.md", content: "内容"}}, "好了");
    await send(page, "写");
    await expect(page.locator("[data-agent-wizard]")).toBeVisible();
    await expect(other.locator("[data-agent-wizard]")).toBeVisible();
    await other.locator("[data-approval-decision='allow']").click();
    await expect(page.locator("[data-agent-wizard]")).toHaveCount(0);
    await expect(page.getByText("好了")).toBeVisible();
    await other.close();
});

/** 运行中 Ctrl 加回车排一条（排到这一轮之后）。 */
async function queue(page: Page, text: string): Promise<void> {
    await input(page).click();
    await page.keyboard.type(text);
    await page.keyboard.press("Control+Enter");
}

const queuedHead = (page: Page) => page.locator("[data-queued-head]");

test("验收 5：服务端在运行中重启：重新加载后回到这个会话，显示中断的样子，待发消息显示已暂停；回车先接着跑中断的那一轮，再发出待发消息", async ({page}) => {
    await openConversation(page);
    await newAgentSession(page);
    await control("/hold");
    await script("不会看到这条");
    await send(page, "写一章");
    await control("/hold/arrived");
    await expect(page.locator("[data-status-phase]")).toBeVisible();
    await queue(page, "再加一段");
    await expect(page.locator("li[data-queued]")).toHaveCount(1);
    const port = Number(new URL(server.url).port);
    expect(await server.stop()).toBe(0);
    server = await startProductServer(stateRoot, port);
    await control("/hold/release");
    await page.reload();
    await enterIdeMode(page);
    await expect(page.getByText("写一章", {exact: true})).toBeVisible();
    const resume = page.locator("[data-composer-action='resume']");
    await expect(resume).toBeVisible();
    await expect(queuedHead(page)).toContainText("已暂停 1 条待发消息");
    await expect(input(page).locator("[data-placeholder]").first()).toHaveAttribute("data-placeholder", /上次运行已中断，待发消息已暂停/u);
    // 接着跑的那次挂住：放行排着的话（第二步）时运行还在跑，排着的话进这次运行。
    await control("/hold");
    await script("接着写完了", "这一段也加好了");
    await input(page).click();
    await page.keyboard.press("Enter");
    await control("/hold/arrived");
    // 放行之后排着的话是就绪的，等这一轮结束被取走。
    await expect(queuedHead(page)).toHaveCount(0);
    await expect(page.locator("li[data-queued][data-held='true']")).toHaveCount(0);
    await control("/hold/release");
    await expect(page.getByText("接着写完了")).toBeVisible();
    await expect(page.getByText("这一段也加好了")).toBeVisible();
    await expect(page.locator("li[data-queued]")).toHaveCount(0);
    await expect(resume).toHaveCount(0);
});

test("验收 8：运行中排两条、点停止，两条显示已暂停；写一句回车，合成的一条先跑；停止键旁的箭头“停止并清空待发消息”清掉待发消息", async ({page}) => {
    await openConversation(page);
    await newAgentSession(page);
    await control("/hold");
    await script("不会看到这条");
    await send(page, "开始");
    await control("/hold/arrived");
    await queue(page, "排一");
    await queue(page, "排二");
    await expect(page.locator("li[data-queued]")).toHaveCount(2);
    await page.locator("[data-composer-action='stop']").click();
    await control("/hold/release");
    await expect(queuedHead(page)).toContainText("已暂停 2 条待发消息");
    await expect(queuedHead(page)).toContainText("你停止了这一轮");
    await expect(page.locator("li[data-queued][data-held='true']")).toHaveCount(2);
    // 被停止的一轮只在末尾写一处“已停止”，角色行不重复（ui/agent-conversation-view 验收 54）。
    await expect(page.getByText("已停止", {exact: true})).toHaveCount(1);

    await script("三句一起处理了");
    await send(page, "新的一句");
    await expect(page.getByText("三句一起处理了")).toBeVisible();
    // 继续的几步之间只挡发送，输入框不失焦（interaction.continuing）。
    await expect(input(page)).toBeFocused();
    await expect(page.locator("li[data-queued]")).toHaveCount(0);
    const merged = await requests();
    expect(JSON.stringify(merged.at(-1)?.messages)).toContain("排一\\n\\n排二\\n\\n新的一句");

    await control("/hold");
    await script("不会看到这条");
    await send(page, "再来");
    await control("/hold/arrived");
    await queue(page, "要清掉的");
    await expect(page.locator("li[data-queued]")).toHaveCount(1);
    await page.locator("[data-composer-action='stop-more']").click();
    await page.getByRole("menuitem", {name: "停止并清空待发消息（1 条）"}).click();
    await expect(input(page)).toBeFocused();
    await control("/hold/release");
    await expect(page.locator("[data-composer-action='stop']")).toHaveCount(0);
    await expect(page.locator("li[data-queued]")).toHaveCount(0);
    // 清掉的话回到输入框（agent/conversation.md 输出 49、验收 25）：话在内核收口时才被清，输入框随那一帧得到文字。
    await expect(input(page)).toContainText("要清掉的");
});

/**
 * 按状态换场景的一遍：用 `theme` 起一个服务，会话运行时场景变量换成 `working`，结束后换回 `idle`。`install` 是要装进来的
 * 主题插件（内置主题不用装）；模型端点与项目照旧。
 */
async function checkWorkingScene(page: Page, options: {readonly theme: string; readonly install?: string; readonly idle: RegExp; readonly working: RegExp}): Promise<void> {
    const root = join(tmp, `with-theme-${options.theme}`);
    await mkdir(join(root, "user"), {recursive: true});
    await writeFile(join(root, "projects.json"), await readFile(join(stateRoot, "projects.json")));
    if (options.install !== undefined) {
        const plugins = createPluginInventory({root: join(root, "plugins"), profile: NEUROBOOK_PROFILE, builtin: productPlugins, startup: NO_INSTALLED_PLUGINS, record: () => undefined});
        const installed = await plugins.install(join(PACKAGE_ROOT, options.install));
        if (!installed.ok) throw new Error(`安装失败：${JSON.stringify(installed)}`);
    }
    const base = JSON.parse(await readFile(join(stateRoot, "settings.json"), "utf8")) as Record<string, unknown>;
    await writeFile(join(root, "settings.json"), JSON.stringify({...base, "nbook.workbench/theme": options.theme, "nbook.workbench/appearance": "light"}));
    const themed = await startProductServer(root);
    const sceneVar = (): Promise<string> => page.evaluate(() => document.documentElement.style.getPropertyValue("--skin-scene"));
    try {
        await page.goto(new URL("/?project=book", themed.url).href);
        await enterIdeMode(page);
        await expect(page.locator("[data-explorer-row]").first()).toBeVisible();
        await expect.poll(sceneVar).toMatch(options.idle);
        await page.keyboard.press("Control+Shift+P");
        await page.keyboard.type("打开对话");
        await page.keyboard.press("Enter");
        await expect(input(page)).toBeVisible();
        await newAgentSession(page);
        await control("/hold");
        await script("好了");
        await send(page, "写一章");
        await control("/hold/arrived");
        await expect.poll(sceneVar).toMatch(options.working);
        await control("/hold/release");
        await expect(page.getByText("好了")).toBeVisible();
        await expect.poll(sceneVar).toMatch(options.idle);
        expect(await sceneVar()).not.toMatch(/working/u);
    } finally {
        await page.goto("about:blank");
        expect(await themed.stop()).toBe(0);
    }
}

test("按状态换场景（theme.skins 输出 17）：会话在运行时换成主题的工作态场景，结束后换回", async ({page}) => {
    // 暮色是装进来的示例主题插件，写了工作态场景。
    await checkWorkingScene(page, {theme: "example.theme-dusk.dusk", install: "plugin-sdk/examples/external/theme-dusk", idle: /dusk-day\.webp/u, working: /dusk-day-working\.webp/u});
});

test("按状态换场景（theme.skins 输出 11、17）：内置的书房也有工作态场景", async ({page}) => {
    // 内置素材经构建加了哈希（`study-day-<哈希>.webp`），空闲图的匹配要把 `-working` 排除。
    await checkWorkingScene(page, {theme: "nbook.theme-study.study", idle: /study-day-(?!working)[\w-]+\.webp/u, working: /study-day-working-[\w-]+\.webp/u});
});

test("验收 6：把对话打开到编辑区页面：能发消息", async ({page}) => {
    await openConversation(page);
    await page.keyboard.press("Control+Shift+P");
    await page.keyboard.type("在编辑区打开对话");
    await page.keyboard.press("Enter");
    await script("页面上的回复");
    const composers = page.getByRole("textbox", {name: "消息输入框"});
    await expect(composers.last()).toBeVisible();
    await composers.last().click();
    await page.keyboard.type("从页面发");
    await page.keyboard.press("Enter");
    await expect(page.getByText("页面上的回复")).toBeVisible();
});

test("状态栏的活动条目：等用户时显示，点一下切到那个会话", async ({page}) => {
    await openConversation(page);
    await newAgentSession(page);
    await script({tool: "write", args: {path: "user://活动.md", content: "内容"}}, "好了");
    await send(page, "写");
    const item = page.locator("[data-workbench-item='nbook.agent.activity']");
    await expect(item).toContainText("1 等你处理");
    await newAgentSession(page);
    await item.click();
    await expect(page.locator("[data-agent-wizard]")).toBeVisible();
    await page.locator("[data-approval-decision='deny']").click();
    await expect(page.getByText("好了")).toBeVisible();
    await expect(item).toHaveCount(0);
});

test("状态栏可自定义（conversation.md 输出 45、46）：右键勾选模型、“状态栏设置…”打开设置页，把模型上移到最前后顺序变，刷新还在", async ({page}) => {
    await script("好的。");
    await openConversation(page);
    await send(page, "先说一句");
    // 设置页的预览里也有一条状态栏：这里只取对话自己的那条。
    const status = page.locator("[data-agent-status]:not([data-status-line-preview] *)");
    const rightOrder = () => status.locator("[data-status-right] [data-status-item]").evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-status-item")));
    // 本机端点没有单价，费用项不画（有数据才画）：右边只有用量。
    await expect.poll(rightOrder).toEqual(["usage"]);
    await expect(status.locator("[data-status-model]")).toHaveCount(0);

    // 右键勾选：模型出现在右边最后。
    await status.click({button: "right", position: {x: 20, y: 10}});
    await page.getByRole("menuitemcheckbox", {name: "模型与推理档"}).click();
    await expect.poll(rightOrder).toEqual(["usage", "model"]);

    // 菜单最后一项打开设置，落在“状态栏”页；把“模型”上移两次到最前（设置页列全部项，含这里没有数据的费用）。
    await status.click({button: "right", position: {x: 20, y: 10}});
    await page.getByRole("menuitem", {name: "状态栏设置…"}).click();
    const settingsPage = page.locator("[data-status-line-page]");
    await expect(settingsPage).toBeVisible();
    const rows = () => settingsPage.locator("[data-sortable-section='right'] [data-status-row]").evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-status-row")));
    await expect.poll(rows).toEqual(["usage", "cost", "model"]);
    await settingsPage.locator("[data-status-row='model'] [data-status-move-up]").click();
    await expect.poll(rows).toEqual(["usage", "model", "cost"]);
    await settingsPage.locator("[data-status-row='model'] [data-status-move-up]").click();
    await expect.poll(rows).toEqual(["model", "usage", "cost"]);
    await expect.poll(rightOrder).toEqual(["model", "usage"]);
    await page.keyboard.press("Escape");
    await expect(page.locator("[data-settings-window]")).toHaveCount(0);

    // 设置存在用户层：刷新后还是这样。
    await page.reload();
    await expect(page.locator("[data-agent-status] [data-status-right]")).toBeVisible();
    await expect.poll(rightOrder).toEqual(["model", "usage"]);
});

test("模型选择器：面板与输入框右缘对齐、切页和搜索时外框不动；选没绑定的角色出提示卡，“去绑定”打开角色页、焦点在这个角色上；绑定之后不刷新页面就恢复；状态栏窄时用量照样可见", async ({page}, testInfo) => {
    await openConversation(page);
    await send(page, "先说一句");
    await expect(page.locator("[data-agent-status]")).toBeVisible();
    const picker = page.locator("[data-model-picker]");
    await picker.click();
    const panel = page.locator("[data-model-picker-panel]");
    await expect(panel).toBeVisible();
    const frame = await page.locator(".acv-composer__frame").boundingBox();
    const box = await panel.boundingBox();
    expect(Math.abs(box!.x + box!.width - (frame!.x + frame!.width))).toBeLessThan(3);
    await page.screenshot({path: testInfo.outputPath("picker-roles.png")});
    await panel.locator("[data-model-picker-pages] button").last().click();
    await expect(panel.locator("[data-model-picker-model]").first()).toBeVisible();
    expect(await panel.boundingBox()).toEqual(box);
    await panel.locator("[data-model-picker-search-open]").click();
    await expect(panel.locator("[data-model-picker-search]")).toBeVisible();
    expect(await panel.boundingBox()).toEqual(box);
    await panel.locator("[data-model-picker-search-close]").click();
    await page.screenshot({path: testInfo.outputPath("picker-models.png")});
    await panel.locator("[data-model-picker-pages] button").first().click();

    await panel.locator("[data-model-picker-role='role:deep']").click();
    await expect(panel).toBeVisible();
    // 提示卡写出角色（conversation.md 输出 42），占位也是它。
    const card = page.locator("[data-notice-card]");
    await expect(card).toContainText("“深度”还没选模型");
    await page.keyboard.press("Escape");
    await expect(panel).toHaveCount(0);
    await expect(picker).toBeEnabled();
    await page.screenshot({path: testInfo.outputPath("notice-card.png")});

    // “去绑定”：设置窗口开在角色页，焦点落在“深度”这一行的模型下拉上（settings-pages.md 输出 18）。
    await card.locator("[data-availability-action='bind-role']").click();
    const settingsWindow = page.locator("[data-settings-window]");
    await expect(settingsWindow).toBeVisible();
    await expect.poll(() => page.evaluate(() => document.activeElement?.closest("[data-role-row]")?.getAttribute("data-role-row") ?? null)).toBe("deep");
    await page.keyboard.press("Escape");
    await expect(settingsWindow).toHaveCount(0);

    const file = join(stateRoot, "settings.json");
    const settings = JSON.parse(await readFile(file, "utf8")) as Record<string, {items: {id: string; model: string | null}[]}>;
    settings["nbook.models/roles"]!.items.find((role) => role.id === "deep")!.model = "local/m";
    await writeFile(file, JSON.stringify(settings));
    await expect(page.locator("[data-composer-availability]")).toHaveCount(0, {timeout: 30_000});
    await expect(picker).toContainText("深度");

    await script("绑好了");
    await send(page, "现在能发了");
    await expect(page.getByText("绑好了")).toBeVisible();
    await page.setViewportSize({width: 900, height: 800});
    await expect(page.locator("[data-status-usage]")).toBeVisible();
    await page.screenshot({path: testInfo.outputPath("status-narrow.png")});
});

test("上下文详情：点圆环打开，看到组成；展开系统提示词；也能从顶栏菜单打开", async ({page}, testInfo) => {
    await script("回复一句");
    await openConversation(page);
    await send(page, "问一句");
    await expect(page.getByText("回复一句")).toBeVisible();
    await page.locator("[data-agent-status] button[data-context-meter]").click();
    const inspector = page.locator("[data-context-inspector]");
    await expect(inspector.locator("[data-context-estimated]")).toBeVisible();
    await expect(inspector.locator("[data-context-area='history']")).toBeVisible();
    await inspector.locator("[data-context-system] summary").click();
    await expect(inspector.locator("[data-context-system] pre")).not.toBeEmpty();
    await page.screenshot({path: testInfo.outputPath("inspector.png")});
    await page.keyboard.press("Escape");
    await expect(inspector).toHaveCount(0);

    await page.locator("[data-header-more]").click();
    await page.getByRole("menuitem", {name: "上下文详情"}).click();
    await expect(page.locator("[data-context-inspector] [data-context-estimated]")).toBeVisible();
    await page.locator("[data-context-refresh]").click();
    await expect(page.locator("[data-context-inspector] [data-context-estimated]")).toBeVisible();
});

test("改写历史：编辑重发开新分支，切换器切回原来的；重试", async ({page}) => {
    await script("第一版回复");
    await openConversation(page);
    await newAgentSession(page);
    await send(page, "原来的话");
    await expect(page.getByText("第一版回复")).toBeVisible();

    const user = page.locator(".acv-message[data-role='user']");
    await user.hover();
    await user.getByRole("button", {name: "编辑"}).click();
    const editor = page.locator("[data-message-editor]").getByRole("textbox");
    await expect(editor).toContainText("原来的话");
    await script("第二版回复");
    await editor.click();
    await page.keyboard.press("Control+A");
    await page.keyboard.type("改过的话");
    await page.keyboard.press("Enter");
    await expect(page.getByText("第二版回复")).toBeVisible();
    await expect(page.getByText("第一版回复")).toHaveCount(0);

    await user.hover();
    await expect(user.locator(".agent-message-actions__branch-label")).toContainText("2/2");
    await user.getByRole("button", {name: "上一个分支"}).click();
    await expect(page.getByText("第一版回复")).toBeVisible();
    await expect(page.getByText("第二版回复")).toHaveCount(0);

    await script("重试的回复");
    const assistant = page.locator(".acv-message[data-role='assistant']");
    await assistant.hover();
    await assistant.getByRole("button", {name: "重新生成"}).click();
    await expect(page.getByText("重试的回复")).toBeVisible();
    await assistant.hover();
    await expect(assistant.locator(".agent-message-actions__branch-label")).toContainText("2/2");
});

test("t35：503 用完重发后出错：重发行在、错误块按原因写；空着回车继续，那句话只发一次；“重新生成”仍在", async ({page}) => {
    const before = (await requests()).length;
    // 重试只设了 1 次：503、503 之后出错；每次带 retry-after: 3，让“等重发”的行停得住。
    await script({status: 503, headers: {"retry-after": "3"}}, {status: 503, headers: {"retry-after": "3"}});
    await openConversation(page);
    await newAgentSession(page);
    await send(page, "继续测试这一句");
    await expect(page.locator("[data-retry-notice]")).toBeVisible();
    await expect(page.locator("[data-retry-notice]")).toContainText("模型服务繁忙（503）");
    const assistant = page.locator(".acv-message[data-role='assistant']");
    await expect(assistant.getByText("模型服务繁忙（503）。")).toBeVisible();
    await expect(page.locator("[data-retry-notice]")).toHaveCount(0);
    await expect(page.locator("[data-agent-composer]")).toHaveAttribute("data-resume", "error");
    expect((await requests()).length - before).toBe(2);

    await script("接着答了");
    await input(page).click();
    await page.keyboard.press("Enter");
    await expect(page.getByText("接着答了")).toBeVisible();
    await expect(page.locator("[data-agent-composer]")).not.toHaveAttribute("data-resume", /.+/u);
    const sent = (await requests()).slice(before);
    expect(sent).toHaveLength(3);
    // 模型收到的最后一次请求里，用户那句话只出现一次（没有被重打一遍拼在后面）。
    expect(JSON.stringify(sent.at(-1)!.messages).split("继续测试这一句")).toHaveLength(2);
    await assistant.last().hover();
    await expect(assistant.last().getByRole("button", {name: "重新生成"})).toBeVisible();
});

test("分支树：列表与图，图默认从上往下、能换方向；选别的分支切过去", async ({page}, testInfo) => {
    await script("第一版回复");
    await openConversation(page);
    await newAgentSession(page);
    await send(page, "问一句");
    await expect(page.getByText("第一版回复")).toBeVisible();
    const assistant = page.locator(".acv-message[data-role='assistant']");
    await script("第二版回复");
    await assistant.hover();
    await assistant.getByRole("button", {name: "重新生成"}).click();
    await expect(page.getByText("第二版回复")).toBeVisible();

    await page.locator("[data-header-more]").click();
    await page.getByRole("menuitem", {name: "分支树"}).click();
    const tree = page.locator("[data-session-tree]");
    await expect(tree.locator("[data-tree-count]")).toContainText("1 处分叉");
    await expect(tree.locator("[data-tree-current]")).toContainText("第二版回复");
    await page.screenshot({path: testInfo.outputPath("tree-list.png")});

    await tree.locator("[data-tree-modes] button").last().click();
    await expect(tree.locator("[data-tree-canvas]")).toHaveAttribute("data-direction", "down");
    await page.screenshot({path: testInfo.outputPath("tree-graph-down.png")});
    await tree.locator("[data-tree-direction='right']").click();
    await expect(tree.locator("[data-tree-canvas]")).toHaveAttribute("data-direction", "right");
    await page.screenshot({path: testInfo.outputPath("tree-graph-right.png")});

    await tree.getByText("第一版回复").click();
    await tree.locator("[data-tree-activate]").click();
    await expect(tree).toHaveCount(0);
    await expect(page.getByText("第一版回复")).toBeVisible();
    await expect(page.getByText("第二版回复")).toHaveCount(0);
});

test("输入框：@ 引用项目文件；/rename、/model、/new；草稿切会话、刷新后还在；上方向键调历史", async ({page}) => {
    await script("回复");
    await openConversation(page);
    await newAgentSession(page);
    await input(page).click();
    await page.keyboard.type("看看 @第三");
    const item = page.getByRole("option", {name: /第三章/u}).or(page.getByRole("menuitem", {name: /第三章/u})).first();
    await expect(item).toBeVisible();
    await page.keyboard.press("Enter");
    await page.keyboard.press("Enter");
    await expect(page.getByText("回复", {exact: true})).toBeVisible();
    const sent = await requests();
    expect(JSON.stringify(sent.at(-1)!.messages)).toContain("project://正文/第三章.md");

    await input(page).click();
    await page.keyboard.type("/rename 雨夜");
    await page.keyboard.press("Enter");
    await expect(page.locator("[data-header-title]")).toHaveText("雨夜");

    await input(page).click();
    await page.keyboard.type("/model 本机");
    await page.keyboard.press("Enter");
    await expect(page.locator("[data-model-picker-panel]")).toBeVisible();
    await expect(page.locator("[data-model-picker-search] input, input[data-model-picker-search]")).toHaveValue("本机");
    // 第一下收起搜索，第二下关浮层。
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await expect(page.locator("[data-model-picker-panel]")).toHaveCount(0);

    await input(page).click();
    await page.keyboard.press("ArrowUp");
    await expect(input(page)).toContainText("看看");
    await page.keyboard.press("Control+A");
    await page.keyboard.press("Delete");

    await page.keyboard.type("没写完的字");
    // 头上不再有“新建”（输出 44、57）：新对话在“会话”视图里（输出 82）。
    await openSessionsView(page);
    await sessionsHead(page).locator("[data-panel-create]").click();
    await choosePickedProfile(page);
    await expect(page.locator("[data-agent-welcome]")).toBeVisible();
    await expect(input(page)).not.toContainText("没写完的字");
    // 完整列表在“会话”视图里选。
    await (await openSessionsView(page)).locator("[data-panel-row]", {hasText: "雨夜"}).click();
    await expect(input(page)).toContainText("没写完的字");
    await page.reload();
    await expect(input(page)).toContainText("没写完的字");

    await input(page).click();
    await page.keyboard.press("Control+A");
    await page.keyboard.press("Delete");
    await page.keyboard.type("/new");
    // 第一次回车选中菜单里的命令，第二次发出去。
    await page.keyboard.press("Enter");
    await page.keyboard.press("Enter");
    await expect(page.locator("[data-agent-welcome]")).toBeVisible();
    await expect(input(page)).not.toContainText("/new");
});

/** 1×1 的 PNG。 */
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

test("附件：选图片上传，消息里显示；模型不能看图时请求里换成一行字；读取路由给图，带脚本的 SVG 进沙箱、超限被拒", async ({page}, testInfo) => {
    await script("收到图了");
    await openConversation(page);
    await newAgentSession(page);
    await page.locator("[data-composer-action='plus']").waitFor();
    // 场景模式首屏加载的资源比纯 IDE 多，先清空 ResourceTiming 缓冲避免 250 条上限丢掉本次附件请求记录。
    await page.evaluate(() => performance.clearResourceTimings());
    await page.locator(".acv-composer__file-input").setInputFiles({name: "封面.png", mimeType: "image/png", buffer: PNG});
    await expect(page.getByRole("list", {name: "附件"}).getByRole("listitem")).toHaveCount(1);
    await input(page).click();
    await page.keyboard.type("看这张");
    await page.keyboard.press("Enter");
    await expect(page.getByText("收到图了")).toBeVisible();
    await page.screenshot({path: testInfo.outputPath("attachment.png")});

    const sent = JSON.stringify((await requests()).at(-1)!.messages);
    // 本机端点的模型不支持图片：换成一行字，不报错；标签本身不进请求。
    expect(sent).toContain("当前模型不能看图");
    expect(sent).not.toContain("![image");

    const session = await page.evaluate(async () => {
        const names = performance.getEntriesByType("resource").map((entry) => entry.name).filter((name) => name.includes("/attachments"));
        return names.at(-1) ?? "";
    });
    expect(session).toContain("/api/nbook.agent/sessions/");
    const base = session.slice(0, session.indexOf("/attachments") + "/attachments".length);

    const image = await page.request.get(session);
    expect(image.status()).toBe(200);
    expect(image.headers()["content-type"]).toBe("image/png");
    expect(image.headers()["content-security-policy"]).toBe("sandbox");
    expect(image.headers()["x-content-type-options"]).toBe("nosniff");

    const svg = await page.request.post(base, {headers: {"Content-Type": "image/svg+xml", "X-Attachment-Name": encodeURIComponent("脚本.svg")}, data: "<svg xmlns='http://www.w3.org/2000/svg'><script>alert(1)</script></svg>"});
    expect(svg.status()).toBe(200);
    const uploaded = await svg.json() as {kind: string; uri: string; name: string};
    // 文件头不是图片：按普通文件存，读的时候只能下载。
    expect(uploaded).toMatchObject({kind: "file", name: "脚本.svg"});
    const read = await page.request.get(`${base}/${uploaded.uri.slice(uploaded.uri.lastIndexOf("/") + 1)}`);
    expect(read.headers()["content-type"]).toBe("application/octet-stream");
    expect(read.headers()["content-disposition"]).toContain("attachment");
    expect(read.headers()["content-security-policy"]).toBe("sandbox");

    // 分块上传没有 Content-Length：边读边数，超了就拒。
    const stream = new ReadableStream({
        start(controller) {
            for (let index = 0; index < 26; index += 1) controller.enqueue(new Uint8Array(1024 * 1024));
            controller.close();
        },
    });
    // 服务端读到超限就回 413 并断开：对方还在发的时候，客户端可能先看到连接断了。两种都算拒了。
    const tooLarge = await fetch(new URL(base, server.url), {method: "POST", body: stream, duplex: "half"} as RequestInit).then((response) => response.status, () => 413);
    expect(tooLarge).toBe(413);
    expect((await page.request.post(base.replace("/sessions/", "/sessions/no-such-"), {data: "x"})).status()).toBe(404);
    expect((await page.request.get(`${base}/..%2F..%2Fsession.jsonl`)).status()).toBeGreaterThanOrEqual(400);
});

test("Agent 模式：还没有会话时选计划；写作品被拦；写计划、批准并开始后切回；Shift+Tab 切换", async ({page}) => {
    await openConversation(page);
    await newAgentSession(page);
    const mode = page.locator('[data-composer-action="mode"]');
    await expect(mode).toContainText("普通");
    await mode.click();
    await mode.click();
    await expect(mode).toContainText("计划");
    // 模式只看工具栏的控件，状态栏不另标（modes.md 输出 13）。
    await expect(page.locator("[data-agent-status]")).not.toContainText("计划");
    await expect(page.locator('[data-composer-action="approval"]')).toHaveClass(/is-muted/u);

    await script(
        {tool: "write", args: {path: "project://正文/第三章.md", content: "不该写进去"}},
        {tool: "write", args: {path: "session://plan.md", content: "# 改第三章\n\n第一步：压缩回忆"}},
        {tool: "switch_mode", args: {mode: "normal"}},
        "开始实现",
    );
    await send(page, "规划一下第三章");
    await expect(page.locator("[data-mode-switch-plan]")).toContainText("第一步：压缩回忆");
    await page.locator("[data-mode-switch-approve]").click();
    await expect(page.getByText("开始实现")).toBeVisible();
    await expect(mode).toContainText("普通");
    const seen = JSON.stringify((await requests()).map((request) => request.messages));
    expect(seen).toContain("现在是计划模式");
    expect(seen).toContain("mode-blocked");

    await page.getByRole("textbox", {name: "消息输入框"}).click();
    await page.keyboard.press("Shift+Tab");
    await expect(mode).toContainText("讨论");
});

/** 状态根下现有的会话 id：写文件前后各取一次，差出来的就是这一例新建的会话（页面上没有现成的会话 id）。 */
const sessionIds = async (): Promise<string[]> => (await readdir(join(stateRoot, "agent/sessions")).catch(() => [] as string[])).sort();

/** 对话里“文件改动”一行的标签，按文件名找；整轮收起时先展开（见“eval”用例的做法）。 */
const changeChip = (page: Page, name: string) => page.locator(".agent-file-changes__chip").filter({hasText: name});
const openTabs = (page: Page) => page.locator("[data-editor-tab]");
const activeTab = (page: Page) => page.locator("[data-editor-tab][aria-selected='true']");
const activeProse = (page: Page) => page.locator("[data-editor-group-active] [data-editor-kind='nbook.editor.markdown']:visible [data-editor-prose]");

test("会话文件在工作台里（resources 切片 3）：改动标签按全局地址打开、外部改动重读、刷新后恢复；Markdown 里同目录的图片经字节路由显示；打不开的地址弹说明、标签不变", async ({page}) => {
    const svg = "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\"><rect width=\"24\" height=\"24\" fill=\"#c33\"/></svg>";
    await openConversation(page);
    const before = await sessionIds();
    await newAgentSession(page);
    await script(
        {tools: [
            {tool: "write", args: {path: "session://plan.md", content: "# 第一版计划\n\n先写第一步。"}},
            {tool: "write", args: {path: "session://img.svg", content: svg}},
            {tool: "write", args: {path: "session://note.md", content: "# 笔记\n\n![](img.svg)\n"}},
        ]},
        "三个文件都写好了",
    );
    await send(page, "写三个会话文件");
    // 只写会话自己的目录不问（permissions.md 输出 26）：不弹向导，三个调用的详情都写“会话自己的目录”（conversation.md 输出 64）。
    await expect(page.getByText("三个文件都写好了")).toBeVisible();
    await expect(page.locator("[data-agent-wizard]")).toHaveCount(0);
    for (const [display, raw] of [["plan.md", "session://plan.md"], ["img.svg", "session://img.svg"], ["note.md", "session://note.md"]] as const) {
        await expect(await approvedByOf(page, display)).toHaveText("放行：会话自己的目录");
        await expect(page.locator(".nb-collapsible-row__detail").filter({hasText: display}).last()).toHaveAttribute("title", raw);
    }
    await expect.poll(async () => (await sessionIds()).filter((id) => !before.includes(id)).length).toBe(1);
    const sessionId = (await sessionIds()).find((id) => !before.includes(id)) as string;
    const home = join(stateRoot, "agent/sessions", sessionId, "home");
    expect(await readFile(join(home, "plan.md"), "utf8")).toContain("先写第一步。");

    // 点改动标签：编辑区开一个标签，标题是全局地址，正文是写进去的内容。
    const address = `sessions://${sessionId}/home/plan.md`;
    await expect(changeChip(page, "plan.md")).toHaveAttribute("title", address);
    await changeChip(page, "plan.md").click();
    await expect(activeTab(page)).toHaveAttribute("title", address);
    await expect(activeProse(page)).toContainText("先写第一步。");

    // 直接写磁盘：打开着的文档换成新内容。
    await writeFile(join(home, "plan.md"), "# 第二版计划\n\n外部改成了第二步。");
    await expect(activeProse(page)).toContainText("外部改成了第二步。");
    await expect(activeProse(page)).not.toContainText("先写第一步。");

    // 刷新：标签恢复出来，正文照常，没有“打不开”的提示。
    await page.reload();
    await expect(page.locator("[data-explorer-row]").first()).toBeVisible();
    await expect(activeTab(page)).toHaveAttribute("title", address);
    await expect(activeProse(page)).toContainText("外部改成了第二步。");
    await expect(page.getByText("打不开")).toHaveCount(0);

    // note.md 里同目录的图片：<img> 经字节路由加载成功。
    await expect(changeChip(page, "note.md")).toBeVisible();
    await changeChip(page, "note.md").click();
    await expect(activeTab(page)).toHaveAttribute("title", `sessions://${sessionId}/home/note.md`);
    // ProseMirror 在段尾放一个占位的 img.ProseMirror-separator，不算文档里的图片。
    const image = activeProse(page).locator("img:not(.ProseMirror-separator)");
    await expect(image).toHaveCount(1);
    expect(await image.getAttribute("src")).toMatch(new RegExp(`^/api/nbook\\.files/raw/scheme/sessions/${sessionId}/home/img\\.svg`, "u"));
    await expect.poll(() => image.evaluate((element) => (element as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);

    // 编辑区认不出的地址：对话里点这条引用，弹说明，标签不变。
    await script("这里有个坏引用：[认不出的文件](mystery://a/b.md)");
    await send(page, "给个坏链接");
    const bad = page.getByText("认不出的文件");
    await expect(bad).toBeVisible();
    const tabsBefore = await openTabs(page).evaluateAll((tabs) => tabs.map((tab) => tab.getAttribute("title")));
    expect(tabsBefore).toContain(address);
    await bad.click();
    await expect(page.locator("[data-notification-stack] [role='status']")).toBeVisible();
    expect(await openTabs(page).evaluateAll((tabs) => tabs.map((tab) => tab.getAttribute("title")))).toEqual(tabsBefore);
    await expect(activeTab(page)).toHaveAttribute("title", `sessions://${sessionId}/home/note.md`);
});

/** 输入框里的引用小块（`[名字](全局地址)` 在编辑器里画成一个小块，地址在它的 title 里：“引用：名字 · 地址”）。 */
const composerReferences = (page: Page) => input(page).locator("[data-inline-chip='reference']");

test("@ 引用会话里的文件（conversation.md 输出 28）：菜单里出现当前会话 home/ 下的文件、说明是“会话 · 相对路径”，插入全局地址；别的会话的文件不出现；发送后点消息里的链接在编辑区打开它", async ({page}) => {
    await openConversation(page);
    const before = await sessionIds();
    // 第一个会话写 elder-plan.md，第二个会话（当前）写 plan.md：@ 只找当前会话的。
    await newAgentSession(page);
    await script({tool: "write", args: {path: "session://elder-plan.md", content: "# 旧会话的计划\n"}}, "旧的写好了");
    await send(page, "写旧的");
    await expect(page.getByText("旧的写好了")).toBeVisible();
    await newAgentSession(page);
    await script({tool: "write", args: {path: "session://plan.md", content: "# 新会话的计划\n\n先写第一步。"}}, "新的写好了");
    await send(page, "写新的");
    await expect(page.getByText("新的写好了")).toBeVisible();
    await expect.poll(async () => (await sessionIds()).filter((id) => !before.includes(id)).length).toBe(2);
    const [elder, current] = await Promise.all(["旧的写好了", "新的写好了"].map(async (reply) => {
        for (const id of (await sessionIds()).filter((entry) => !before.includes(entry))) {
            if ((await readFile(join(stateRoot, "agent/sessions", id, "session.jsonl"), "utf8")).includes(reply)) return id;
        }
        throw new Error(`没有会话的日志里有“${reply}”`);
    }));
    expect(elder).not.toBe(current);

    const menu = page.locator("[data-suggestion-menu]");
    await input(page).click();
    await page.keyboard.type("@plan");
    // 当前会话的 plan.md 在，说明是“会话 · plan.md”；别的会话的 elder-plan.md 不在。
    const option = menu.getByRole("option").filter({hasText: "会话 · plan.md"});
    await expect(option).toHaveCount(1);
    await expect(menu.getByRole("option").filter({hasText: "elder-plan"})).toHaveCount(0);
    await option.click();
    await expect(menu).toBeHidden();
    await expect(composerReferences(page)).toHaveCount(1);
    await expect(composerReferences(page)).toHaveAttribute("title", `引用：plan.md · sessions://${current}/home/plan.md`);

    // 发送后，消息里的链接点了在编辑区打开那个文件。
    await script("收到引用");
    await page.keyboard.press("Enter");
    await expect(page.getByText("收到引用")).toBeVisible();
    // 模型收到的是 `[名字](地址)` 的文字。
    expect(JSON.stringify((await requests()).at(-1)?.messages)).toContain(`[plan.md](sessions://${current}/home/plan.md)`);
    const address = `sessions://${current}/home/plan.md`;
    expect(await openTabs(page).evaluateAll((tabs) => tabs.map((tab) => tab.getAttribute("title")))).not.toContain(address);
    await expect(composerReferences(page)).toHaveCount(0);
    await page.locator("[data-inline-chip='reference']").filter({visible: true}).and(page.locator(`[title$="${address}"]`)).click();
    await expect(activeTab(page)).toHaveAttribute("title", `sessions://${current}/home/plan.md`);
    await expect(activeProse(page)).toContainText("先写第一步。");
});

test("Profile 的笔记（resources 切片 3）：Agent 写 profile:// 的文件，改动标签的标题是 profiles://<当前 Profile>/ 开头的全局地址，点开是写进去的内容", async ({page}) => {
    await openConversation(page);
    await newAgentSession(page);
    await script({tool: "write", args: {path: "profile://notes/x.md", content: "# Profile 笔记\n\n跨会话的记事。"}}, "笔记写好了");
    await send(page, "记一条 Profile 笔记");
    const wizard = page.locator("[data-agent-wizard]");
    await expect(wizard).toBeVisible();
    await wizard.locator("[data-approval-decision='allow']").click();
    await expect(page.getByText("笔记写好了")).toBeVisible();
    const chip = changeChip(page, "x.md");
    await expect(chip).toBeVisible();
    await expect(chip).toHaveAttribute("title", /^profiles:\/\/[^/]+\/notes\/x\.md$/u);
    const address = (await chip.getAttribute("title")) as string;
    await chip.click();
    await expect(activeTab(page)).toHaveAttribute("title", address);
    await expect(activeProse(page)).toContainText("跨会话的记事。");
});

test("方案认得、挂载点不存在的地址（resources 切片 3）：点对话里的引用，编辑区开一个标签并写“不存在”，不抛错，编辑区还能用", async ({page}) => {
    await openConversation(page);
    await newAgentSession(page);
    await script("引用一个不存在的 Profile：[没有的笔记](profiles://不存在的/x.md)");
    await send(page, "给个不存在的 Profile 链接");
    const link = page.getByText("没有的笔记");
    await expect(link).toBeVisible();
    // 前面的用例留在同一个状态根里的标签还在：按数量对照，不假设从零开始。
    const opened = await openTabs(page).count();
    await link.click();
    await expect(openTabs(page)).toHaveCount(opened + 1);
    await expect(activeTab(page)).toHaveAttribute("title", "profiles://不存在的/x.md");
    // EditorGroup 另带常驻无障碍提醒 live region（role="alert"），定位故障提示页用 data-editor-failure 避免撞上空容器。
    const failure = page.locator("[data-editor-group-active] [data-editor-failure]");
    await expect(failure).toHaveAttribute("role", "alert");
    await expect(failure).toContainText("不存在");
    // 编辑区没有卡死：这个标签能关掉。
    await page.locator("[data-editor-tab][title='profiles://不存在的/x.md']").locator("xpath=..").locator("[data-editor-tab-close]").click();
    await expect(openTabs(page)).toHaveCount(opened);
});

test("权限规则：以后都允许写进用户规则，同一批两条都存下，之后同类命令不再问；设置窗口没有“动手前先问”页", async ({page}) => {
    const file = join(stateRoot, "settings.json");
    const original = await readFile(file, "utf8");
    try {
        await openConversation(page);
        await newAgentSession(page);
        // 同一批里两条：同一拍追加，两条都要存下。
        await script({tools: [{tool: "shell", args: {command: "mkdir 新目录"}}, {tool: "shell", args: {command: "touch 新目录/一"}}]}, "建好了");
        await send(page, "建个目录");
        await page.locator('[data-approval-decision="allow-always"]').click();
        await page.locator('[data-approval-decision="allow-always"]').click();
        await page.locator("[data-approval-submit]").click();
        await expect(page.getByText("建好了")).toBeVisible();
        const remembered = ["mkdir *", "touch *"].map((pattern) => ({tool: "nbook.agent.shell", when: {type: "command", pattern}, action: "allow"}));
        await expect.poll(async () => (JSON.parse(await readFile(file, "utf8")) as Record<string, unknown>)["nbook.agent/permissionRules"]).toEqual(remembered);

        await script({tool: "shell", args: {command: "touch 新目录/二"}}, "又建好了");
        await send(page, "再建一个");
        await expect(page.getByText("又建好了")).toBeVisible();
        await expect(page.locator("[data-agent-wizard]")).toHaveCount(0);

        await openSettingsWindow(page);
        await expect(settingsWindow(page).locator("[data-settings-nav]")).not.toHaveCount(0);
        await expect(settingsWindow(page).getByText("动手前先问")).toHaveCount(0);
    } finally {
        await writeFile(file, original);
    }
});

test("压缩：/compact 带要求，出现带详情的分隔线，点开看到方法与要求；菜单里没有还没做的命令", async ({page}) => {
    await script("答一", "摘要正文");
    await openConversation(page);
    await newAgentSession(page);
    await send(page, "第一问");
    await expect(page.getByText("答一")).toBeVisible();
    await input(page).click();
    await page.keyboard.type("/");
    await expect(page.getByRole("option", {name: /compact/u})).toBeVisible();
    await expect(page.getByRole("option", {name: /clear/u})).toHaveCount(0);
    await page.keyboard.press("Escape");
    await page.keyboard.press("Control+a");
    await page.keyboard.press("Backspace");
    await send(page, "/compact 保留人名");
    const divider = page.locator("[data-divider]");
    await expect(divider).toBeVisible();
    await divider.getByRole("button").click();
    await expect(page.locator("[data-compaction-detail]")).toContainText("沿用对话模型摘要");
    await expect(page.locator("[data-compaction-detail]")).toContainText("保留人名");
    await expect(page.getByText("摘要正文")).toBeVisible();
    // 压缩的运行不属于任何一轮：上一轮的回复还在，没有被改成“已停止”。
    await expect(page.getByText("答一")).toBeVisible();
    await expect(page.getByText("已停止")).toHaveCount(0);
});

// 覆盖 conversation.md 输出 65：改了项目规则文件之后 `/reload`，消息流里多一条线，下一次请求带新内容；运行中被拒，文字放回输入框并说明。
test("重新读取：改了项目的 AGENTS.md 后 /reload，出现“已重新读取规则文件”的线（不能展开），下一次请求带新内容；运行中 /reload 被拒，文字放回输入框并说明（conversation.md 输出 65）", async ({page}) => {
    const rules = join(projectDir, "AGENTS.md");
    await writeFile(rules, "称呼作者为甲老师。\n");
    try {
        await script("答一", "答二", "答三");
        await openConversation(page);
        await newAgentSession(page);
        await send(page, "第一问");
        await expect(page.getByText("答一", {exact: true})).toBeVisible();
        // 前提：会话开场读到了建会话时的规则；这时还没有线。
        expect(JSON.stringify((await requests()).at(-1)!.messages)).toContain("称呼作者为甲老师");
        await expect(page.locator("[data-divider]")).toHaveCount(0);

        // 改文件不会自己进会话：先发一句，请求里还是旧规则。
        await writeFile(rules, "称呼作者为乙同学。\n");
        await send(page, "第二问");
        await expect(page.getByText("答二", {exact: true})).toBeVisible();
        const stale = JSON.stringify((await requests()).at(-1)!.messages);
        expect(stale).toContain("称呼作者为甲老师");
        expect(stale).not.toContain("称呼作者为乙同学");

        await runCommand(page, "/reload");
        const line = page.locator("[data-divider]");
        await expect(line).toHaveText("已重新读取规则文件");
        await expect(line.locator("button, [aria-expanded]")).toHaveCount(0);
        await expect(input(page)).toHaveText("");
        // 旧消息还在。
        await expect(page.getByText("答一", {exact: true})).toBeVisible();

        await send(page, "第三问");
        await expect(page.getByText("答三", {exact: true})).toBeVisible();
        const fresh = JSON.stringify((await requests()).at(-1)!.messages);
        expect(fresh).toContain("称呼作者为乙同学");
        expect(fresh).not.toContain("称呼作者为甲老师");
        // 重取不抹掉历史：前两轮还在请求里。
        expect(fresh).toContain("第一问");
        expect(fresh).toContain("第二问");

        // 运行中：被拒，文字放回，说明原因；线不多出来。
        await control("/hold");
        await script("跑完了");
        await send(page, "写一章");
        await control("/hold/arrived");
        await runCommand(page, "/reload");
        await expect(page.getByText("运行中不能重新读取，先停止。")).toBeVisible();
        // 放回的是命令：编辑器把行首的 /命令 画成一个标记，文字里不带斜杠。
        await expect(input(page)).toHaveText(/reload/u);
        await expect(line).toHaveCount(1);
        await control("/hold/release");
        await expect(page.getByText("跑完了", {exact: true})).toBeVisible();
        await expect(page.locator("[data-composer-action='stop']")).toHaveCount(0);
        await expect(line).toHaveCount(1);
    } finally {
        await rm(rules, {force: true});
    }
});

/** 摘要行（整轮、思维链）还没展开就点开；展开状态会被记住，重复点会收起。 */
async function expand(summary: ReturnType<Page["locator"]>): Promise<void> {
    if ((await summary.getAttribute("aria-expanded")) !== "true") await summary.click();
    await expect(summary).toHaveAttribute("aria-expanded", "true");
}

test("eval（eval.md 验收 2；agent-conversation-view“有子调用的调用”）：代码里调的写工具要批准，向导写明是 eval 里的调用；批准一次、拒绝一次，卡片运行中写已做几次操作，结束后写读改了几个文件，改了的与被拒的两次露在卡片下；点开看得到输出", async ({page}) => {
    await openConversation(page);
    await newAgentSession(page);
    const code = [
        "await tool.read({path: 'project://正文/第三章.md'});",
        "await tool.edit({path: 'project://正文/第三章.md', old_string: '巷口的灯灭了。', new_string: '巷口的灯还亮着。'});",
        "let second = '第二处改了';",
        "try { await tool.edit({path: 'project://正文/第三章.md', old_string: '雨越下越大。', new_string: '雨停了。'}); } catch (error) { second = `第二处没改：${error.code}`; }",
        "second",
    ].join("\n");
    await script({tool: "eval", args: {title: "改第三章的结尾", code}}, "代码跑完了");
    await send(page, "用代码改第三章");
    const wizard = page.locator("[data-agent-wizard]");
    const title = wizard.locator(".acv-wizard-frame__title");
    // eval 自己是执行档：先批准它，再处理代码里调的两次 edit（读是放行的）。
    await expect(title).toHaveText("运行脚本");
    await wizard.locator("[data-approval-decision='allow']").click();
    await expect(title).toHaveText("运行脚本里的调用：修改文件");
    await expect(wizard.locator("ins").first()).toContainText("还亮着");

    await expand(page.locator("[data-chain-summary]").last());
    const card = page.locator(".nb-collapsible-card").filter({hasText: "运行代码"});
    await expect(card).toContainText("已做 2 次操作 · 修改 正文 / 第三章.md");
    await wizard.locator("[data-approval-decision='allow']").click();
    // diff 逐字高亮：“雨越下越大”改成“雨停了”，标成新增的只有“停了”。
    await expect(wizard.locator("ins").first()).toContainText("停了");
    await expect(title).toHaveText("运行脚本里的调用：修改文件");
    await wizard.locator("[data-approval-decision='deny']").click();
    await expect(page.getByText("代码跑完了")).toBeVisible();
    const chapter = await readFile(join(projectDir, "正文/第三章.md"), "utf8");
    expect(chapter).toContain("巷口的灯还亮着。");
    expect(chapter).toContain("雨越下越大。");

    // 一轮结束后整轮收起：点开整轮与思维链再看卡片。
    await expand(page.locator("[data-turn-summary]").last());
    await expand(page.locator("[data-chain-summary]").last());
    await expect(card).toContainText("3 次操作 · 读了 1 个文件，改了 1 个");
    const rows = page.locator("[data-card-child]");
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(1)).toContainText("已被你拒绝");
    await card.locator("button").first().click();
    await expect(card.locator("[data-eval-output]")).toContainText("第二处没改：");
});

/** 向导与停靠区的第一行（conversation.md 输出 63）：`data-approval-reason`。 */
const approvalReason = (page: Page) => page.locator("[data-agent-wizard] [data-approval-reason]");
const rememberButtons = (page: Page, decision: "allow-session" | "allow-always") => page.locator(`[data-agent-wizard] [data-approval-decision='${decision}']`);

// 覆盖 conversation.md 验收 15（permissions.md 输出 26、27）的前两段：写会话自己的目录不问，写作品问并写明为什么问；批准后详情写放行来源。
test("验收 15（审批来源）：审批模式“执行前先问”下写 session:// 不弹向导、详情写会话自己的目录；写作品弹向导，第一行写审批模式、两个记住类按钮都在，批准后详情写你批准的", async ({page}) => {
    await openConversation(page);
    await newAgentSession(page);
    await script({tool: "write", args: {path: "session://plan.md", content: "# 计划\n"}}, "会话里写好了");
    await send(page, "写会话文件");
    await expect(page.getByText("会话里写好了")).toBeVisible();
    await expect(page.locator("[data-agent-wizard]")).toHaveCount(0);
    await expect(await approvedByOf(page, "plan.md")).toHaveText("放行：会话自己的目录");

    await script({tool: "write", args: {path: "project://正文/新稿一.md", content: "新稿。\n"}}, "作品里写好了");
    await send(page, "写进作品");
    await expect(approvalReason(page)).toHaveText("审批模式是“执行前先问”");
    await expect(rememberButtons(page, "allow-session")).toHaveCount(1);
    await expect(rememberButtons(page, "allow-always")).toHaveCount(1);
    await page.locator("[data-agent-wizard] [data-approval-decision='allow']").click();
    await expect(page.getByText("作品里写好了")).toBeVisible();
    expect(await readFile(join(projectDir, "正文/新稿一.md"), "utf8")).toBe("新稿。\n");
    await expect(await approvedByOf(page, "正文 / 新稿一.md")).toHaveText("放行：你批准的");
    await expect(page.locator(".nb-collapsible-row__detail").filter({hasText: "正文 / 新稿一.md"}).last()).toHaveAttribute("title", "project://正文/新稿一.md");
});

test("验收 15（本会话都批准）：写作品时点“本会话都批准”，再写一次作品不问，详情写本会话批准过", async ({page}) => {
    await openConversation(page);
    await newAgentSession(page);
    await script({tool: "write", args: {path: "project://正文/新稿二.md", content: "二。\n"}}, "第一份好了");
    await send(page, "写第一份");
    await expect(approvalReason(page)).toHaveText("审批模式是“执行前先问”");
    await rememberButtons(page, "allow-session").click();
    await expect(page.getByText("第一份好了")).toBeVisible();

    await script({tool: "write", args: {path: "project://正文/新稿三.md", content: "三。\n"}}, "第二份好了");
    await send(page, "再写第二份");
    await expect(page.getByText("第二份好了")).toBeVisible();
    await expect(page.locator("[data-agent-wizard]")).toHaveCount(0);
    expect(await readFile(join(projectDir, "正文/新稿三.md"), "utf8")).toBe("三。\n");
    // 写入工具记整个工具，没有 label：文字里没有“ · ”。
    await expect(await approvedByOf(page, "正文 / 新稿三.md")).toHaveText("放行：本会话批准过");
});

test("审批模式两档（输出 8）：控件只列“都放手”“执行前先问”；换成都放手后写作品与用户文件都不弹向导，详情写放行来源；换回先问又弹", async ({page}) => {
    await openConversation(page);
    await newAgentSession(page);
    const mode = page.getByRole("button", {name: /^审批模式/u});
    await mode.click();
    await expect(page.getByRole("menuitemradio")).toHaveText([/^都放手/u, /^执行前先问/u]);
    await page.getByRole("menuitemradio", {name: "都放手"}).click();
    await expect(mode).toHaveAttribute("aria-label", /^审批模式：都放手/u);
    await script({tool: "write", args: {path: "project://正文/直接写.md", content: "直接写。\n"}}, {tool: "write", args: {path: "user://便条.md", content: "内容"}}, "都写好了");
    await send(page, "写两处");
    await expect(page.getByText("都写好了")).toBeVisible();
    await expect(page.locator("[data-agent-wizard]")).toHaveCount(0);
    expect(await readFile(join(projectDir, "正文/直接写.md"), "utf8")).toBe("直接写。\n");

    await mode.click();
    await page.getByRole("menuitemradio", {name: "执行前先问"}).click();
    await expect(mode).toHaveAttribute("aria-label", /^审批模式：执行前先问/u);
    await script({tool: "write", args: {path: "user://便条.md", content: "改了"}}, "没有写");
    await send(page, "改便条");
    await expect(approvalReason(page)).toHaveText("审批模式是“执行前先问”");
    await page.locator("[data-agent-wizard] [data-approval-decision='deny']").click();
    await expect(page.getByText("没有写")).toBeVisible();
});

// 用户层的规则与计划模式的闸门动作都在 settings.json 里：一次写入、两个询问各验一遍，写完恢复原内容。服务端按文件变化重读设置，
// 先在设置窗口的“高级”页等到规则那一项变成改过的，才算它生效了。
test("验收 15（规则与闸门的第一行）：用户层有 touch * 的询问规则时第一行是“你的规则要求询问”加说明、没有“以后都允许”；计划模式下闸门动作是询问时第一行写计划模式、没有记住类按钮", async ({page}) => {
    const file = join(stateRoot, "settings.json");
    const original = await readFile(file, "utf8");
    const rule = {tool: "nbook.agent.shell", when: {type: "command", pattern: "touch *"}, action: "ask", reason: "先确认再建文件"};
    try {
        await writeFile(file, JSON.stringify({...JSON.parse(original) as Record<string, unknown>, "nbook.agent/permissionRules": [rule], "nbook.agent/modeWriteAction": "ask"}));
        await openConversation(page);
        await newAgentSession(page);
        await openSettingsAt(page, "advanced");
        await expect(page.locator("[data-settings-row='nbook.agent/permissionRules']")).toHaveAttribute("data-settings-row-modified", "", {timeout: 30_000});
        await page.keyboard.press("Escape");
        await expect(page.locator("[data-settings-window]")).toHaveCount(0);

        await script({tool: "shell", args: {command: "touch 新文件.txt"}}, "没有建");
        await send(page, "建个文件");
        await expect(approvalReason(page)).toHaveText("你的规则要求询问：先确认再建文件");
        // 向导已经画全：下面的“没有”不是因为按钮区还没出来。
        await expect(page.locator("[data-agent-wizard] [data-approval-decision='allow']")).toBeVisible();
        await expect(rememberButtons(page, "allow-session")).toHaveCount(1);
        await expect(rememberButtons(page, "allow-always")).toHaveCount(0);
        await page.locator("[data-agent-wizard] [data-approval-decision='deny']").click();
        await expect(page.getByText("没有建")).toBeVisible();

        // 计划模式（普通、讨论、计划依次切）：闸门拦下的调用在动作是询问时交给用户，第一行写问的那一刻的模式。
        const mode = page.locator('[data-composer-action="mode"]');
        await mode.click();
        await mode.click();
        await expect(mode).toContainText("计划");
        await script({tool: "shell", args: {command: "touch a"}}, "计划里没有建");
        await send(page, "计划里建个文件");
        await expect(approvalReason(page)).toHaveText("计划模式下只改会话自己的目录，这次调用要你批准");
        // 向导已经画全：下面的“没有”不是因为按钮区还没出来。
        await expect(page.locator("[data-agent-wizard] [data-approval-decision='allow']")).toBeVisible();
        await expect(rememberButtons(page, "allow-session")).toHaveCount(0);
        await expect(rememberButtons(page, "allow-always")).toHaveCount(0);
        await page.locator("[data-agent-wizard] [data-approval-decision='deny']").click();
        await expect(page.getByText("计划里没有建")).toBeVisible();
    } finally {
        await writeFile(file, original);
    }
});
