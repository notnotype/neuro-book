/**
 * 一位 bot 的几场聊天与委托单在真实 Chrome 里的验收（docs/specs/bots/delegates.md、docs/specs/bots/chats.md）：生产构建的后端与前端，模型是
 * Bun 子进程里的本机端点，按会话的第一条用户消息分派脚本。每个用例一个全新的状态根与服务。只按元素标记约定定位，等页面上可观察的变化。
 */

import {spawn} from "node:child_process";
import {randomUUID} from "node:crypto";
import {mkdir, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {expect, test} from "@playwright/test";
import type {Locator, Page} from "@playwright/test";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {localModelSettings} from "nbook/plugins/agent/testing/endpoint";

import {PACKAGE_ROOT, startProductServer, track} from "./fixtures";
import type {ProcessHandle, ProductServer} from "./fixtures";

let endpoint: ProcessHandle & {control: string; child: ReturnType<typeof spawn>};
let endpointUrl = "";

async function control(path: string, body?: unknown): Promise<unknown> {
    const response = await fetch(`${endpoint.control}${path}`, body === undefined ? {} : {method: "POST", body: JSON.stringify(body)});
    return response.json();
}
const scriptFor = (text: string, ...replies: unknown[]) => control("/scriptFor", {text, replies});
const holdFor = (text: string) => control("/holdFor", {text});
const heldArrived = (text: string) => control("/holdFor/arrived", {text});
const releaseHeld = (text: string) => control("/holdFor/release", {text});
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

test.beforeEach(async () => {
    await control("/reset");
    tmp = await createTestTmpRoot("neuro-book-e2e", "bots-delegates");
    const projectDir = join(tmp, "Book");
    const stateRoot = join(tmp, "state");
    const id = randomUUID();
    await mkdir(join(projectDir, ".nbook"), {recursive: true});
    await writeFile(join(projectDir, ".nbook/project.json"), JSON.stringify({schema: 1, id}));
    await writeFile(join(projectDir, "第一章.md"), "开头。\n");
    await mkdir(join(stateRoot, "user"), {recursive: true});
    await writeFile(join(stateRoot, "projects.json"), JSON.stringify({schema: 1, projects: [{id, name: "book", path: projectDir}]}));
    await writeFile(join(stateRoot, "settings.json"), JSON.stringify({...localModelSettings(endpointUrl), "nbook.agent/approvalMode": "ask", "nbook.agent/modelRetries": 0}));
    server = await startProductServer(stateRoot);
});

test.afterEach(async () => {
    expect(await server.stop()).toBe(0);
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

test.use({viewport: {width: 1440, height: 900}});

const LYRA = "nbook.bots/lyra";
const MAIN = "bot-lyra";

const chat = (page: Page): Locator => page.locator("[data-messages-chat]");
const input = (page: Page): Locator => chat(page).getByRole("textbox", {name: "消息输入框"});
const contact = (page: Page): Locator => page.locator(`[data-messages-contact="${LYRA}"]`);
const treeToggle = (page: Page): Locator => page.locator(`[data-messages-tree-toggle="${LYRA}"]`);
const rows = (page: Page): Locator => page.locator("[data-chat]");
const row = (page: Page, session: string): Locator => page.locator(`[data-chat="${session}"]`);
const face = (page: Page, value: "chat" | "delegates"): Locator => page.locator(`[data-delegates-switch] [data-value="${value}"]`);
const delegates = (page: Page): Locator => page.locator("[data-agent-delegates]");
const delegate = (page: Page, name: string): Locator => delegates(page).locator("[data-delegate]", {hasText: name});

/** 联系人一列缺省收着；展开着的不动它。 */
async function expandList(page: Page): Promise<void> {
    const toggle = page.locator("[data-rail-toggle]");
    await expect(toggle).toBeVisible();
    if ((await toggle.getAttribute("aria-expanded")) !== "true") await toggle.click();
    await expect(treeToggle(page)).toBeVisible();
}

/** Agent 景：名单展开在左边，星璃的主聊天开着。 */
async function openAgentScene(page: Page): Promise<void> {
    await page.goto(new URL("/?project=book", server.url).href);
    const shell = page.locator("[data-workbench-shell]");
    await expect(shell).toHaveAttribute("data-workbench-mode-ready", "true");
    await page.locator('[data-titlebar-scene-switch] [data-value="nbook.scene.agent"]').click();
    await expect(shell).toHaveAttribute("data-workbench-scene", "nbook.scene.agent");
    await expandList(page);
    await contact(page).click();
    await expect(input(page)).toBeVisible();
}

async function send(page: Page, text: string): Promise<void> {
    await input(page).click();
    await page.keyboard.type(text);
    await page.keyboard.press("Enter");
}

/** 新开一场，等它开着；交回会话 id。 */
async function newChat(page: Page): Promise<string> {
    const before = await rows(page).count();
    await contact(page).hover();
    await page.locator(`[data-messages-contact-new-chat="${LYRA}"]`).click();
    await expect(rows(page)).toHaveCount(before + 1);
    const current = page.locator('[data-chat][aria-current="true"]:not([data-chat-main])');
    await expect(current).toHaveCount(1);
    await expect(input(page)).toBeFocused();
    return (await current.getAttribute("data-chat"))!;
}

async function pickMenu(page: Page, session: string, item: string): Promise<void> {
    await row(page, session).hover();
    await page.locator(`[data-chat-more="${session}"]`).click();
    await page.getByRole("menuitem", {name: item}).click();
}

// 覆盖 delegates.md 输出 1、2、3、4，验收 1、2 与 chats.md 输出 2、3、7、11：缺省收着；新开、各自的历史、副聊天的未读只画一点；改名；删除先确认，
// 删掉正开着的那一场换回主聊天，它派出去还在跑的活一起停下。
test("几场聊天：缺省收着；新开、切换各有各的历史；副聊天有新话画一点；改名；删除先确认、删后换回主聊天", async ({page}) => {
    await openAgentScene(page);
    await expect(treeToggle(page)).toHaveAttribute("aria-expanded", "false");
    await expect(rows(page)).toHaveCount(0);
    await treeToggle(page).click();
    await expect(rows(page)).toHaveCount(1);
    await expect(row(page, MAIN)).toHaveAttribute("aria-current", "true");
    // 主聊天不出现副聊天子栏
    await expect(chat(page).locator("[data-subchat-bar]")).toHaveCount(0);

    await scriptFor("主聊天的话", "主聊天收到。");
    await send(page, "主聊天的话");
    await expect(chat(page).getByText("主聊天收到。")).toBeVisible();

    const headSnapshot = async () => page.evaluate(() => {
        const keys = ["[data-header-title]", '[data-delegates-switch] [data-value="chat"]', '[data-delegates-switch] [data-value="delegates"]', '[data-delegates-switch] [data-value="files"]'];
        return keys.map((selector) => {
            const box = document.querySelector(selector)?.getBoundingClientRect();
            return box ? {x: Math.round(box.x), y: Math.round(box.y), w: Math.round(box.width), h: Math.round(box.height)} : null;
        });
    });
    const headBefore = await headSnapshot();

    const side = await newChat(page);
    // 副聊天在消息区顶部出现极轻子栏（来自哪位 Bot、标题与就地改名），且面板头按钮零像素位移（C2）。
    await expect(chat(page).locator("[data-subchat-bar]")).toBeVisible();
    await expect(chat(page).locator("[data-subchat-main]")).toHaveText("星璃");
    expect(await headSnapshot()).toEqual(headBefore);
    await expect(chat(page).getByText("主聊天收到。")).toHaveCount(0);
    await holdFor("副聊天的话");
    await scriptFor("副聊天的话", "副聊天收到。");
    await send(page, "副聊天的话");
    await heldArrived("副聊天的话");
    await expect(row(page, side)).toHaveAttribute("data-chat-activity", "running");

    // 回主聊天，历史是它自己的；副聊天这时才说完：它那一行与头像上各一点，主聊天的未读不动。
    await row(page, MAIN).click();
    await expect(chat(page).locator("[data-subchat-bar]")).toHaveCount(0);
    expect(await headSnapshot()).toEqual(headBefore);
    await expect(chat(page).getByText("主聊天收到。")).toBeVisible();
    await expect(chat(page).getByText("副聊天的话")).toHaveCount(0);
    await releaseHeld("副聊天的话");
    await expect(row(page, side)).toHaveAttribute("data-chat-unread", "");
    await expect(contact(page).locator("[data-messages-others-unread]")).toBeVisible();
    await expect(contact(page).locator("[data-messages-unread]")).toHaveCount(0);
    await row(page, side).click();
    await expect(chat(page).locator("[data-subchat-bar]")).toBeVisible();
    await expect(chat(page).getByText("副聊天收到。")).toBeVisible();
    await expect(contact(page).locator("[data-messages-others-unread]")).toHaveCount(0);

    // 副聊天顶部轻子栏支持就地改名，改完同步到左侧名单行（C2）。
    await chat(page).locator("[data-subchat-rename]").click();
    await page.keyboard.type("卷一提纲");
    await page.keyboard.press("Enter");
    await expect(chat(page).locator("[data-subchat-title]")).toHaveText("卷一提纲");
    await expect(row(page, side)).toContainText("卷一提纲");

    await pickMenu(page, side, "改名");
    await page.keyboard.type("第二卷大纲");
    await page.keyboard.press("Enter");
    await expect(row(page, side)).toContainText("第二卷大纲");
    await expect(row(page, side)).toBeFocused();

    await pickMenu(page, side, "删除聊天");
    const dialog = page.getByRole("alertdialog");
    await expect(dialog).toContainText("第二卷大纲");
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(row(page, side)).toBeVisible();
    await pickMenu(page, side, "删除聊天");
    await dialog.getByRole("button", {name: "删除聊天"}).click();
    await expect(dialog).toHaveCount(0);
    await expect(rows(page)).toHaveCount(1);
    await expect(row(page, MAIN)).toHaveAttribute("aria-current", "true");
    await expect(chat(page).getByText("主聊天收到。")).toBeVisible();
    // 重新打开页面：删掉的不回来，展开状态被记住（delegates.md 输出 2）。
    await page.reload();
    await expandList(page);
    await expect(treeToggle(page)).toHaveAttribute("aria-expanded", "true");
    await expect(rows(page)).toHaveCount(1);
});

// 覆盖 delegates.md 输出 6–10，验收 3：副聊天派的活在主聊天的委托单里看得到、写明哪一场派的；在确认卡里批准后接着做完；追问；从那件活回到派它的聊天；
// 聊天切回来输入框里的字还在。
test("委托单：主聊天里处理副聊天派的活，确认卡批准后做完；追问；回到派它的那场聊天", async ({page}) => {
    await openAgentScene(page);
    await treeToggle(page).click();
    const side = await newChat(page);
    await scriptFor("改人物卡", {tool: "write", args: {path: "user://人物卡.md", content: "苏晴：二十岁。"}}, "人物卡改好了。", "按你说的补了年龄。");
    await scriptFor("去改一下", {tools: [dispatch("改人物卡")]}, "派出去了。");
    await send(page, "去改一下");
    await expect(row(page, side)).toHaveAttribute("data-chat-activity", "waiting");

    await row(page, MAIN).click();
    await expect(row(page, MAIN)).toHaveAttribute("aria-current", "true");
    await expect(face(page, "delegates")).toContainText("1");
    await input(page).click();
    await page.keyboard.type("写到一半");
    await face(page, "delegates").click();
    await expect(delegates(page)).toBeVisible();
    await expect(input(page)).not.toBeFocused();
    await expect(delegates(page).locator('[data-delegates-group="wait"] [data-delegate]')).toHaveCount(1);
    // 没起名的聊天，标题取自第一句话。
    await expect(delegate(page, "改人物卡")).toContainText("去改一下");

    await delegate(page, "改人物卡").click();
    await expect(delegates(page).locator("[data-delegate-breadcrumb]")).toContainText("委托单");
    await expect(delegates(page).locator("[data-delegate-breadcrumb]")).toContainText("改人物卡");
    await expect(delegates(page).locator("[data-delegate-back]")).toBeFocused();
    const card = delegates(page).locator("[data-delegate-asks]");
    await expect(card).toContainText("人物卡.md");
    await card.locator("[data-approval-decision='allow']").click();
    await expect(card).toHaveCount(0);
    await expect(delegates(page).locator("[data-delegate-result]")).toContainText("人物卡改好了");
    await expect(face(page, "delegates")).not.toContainText("1");

    const reply = delegates(page).locator("textarea");
    await reply.fill("补上年龄");
    await reply.press("Enter");
    await expect(delegates(page).locator("[data-delegate-steps]")).toContainText("补上年龄");
    await expect(reply).toHaveValue("");

    // 切回聊天：写到一半的话还在；再去那件活、回到派它的那场聊天。
    await face(page, "chat").click();
    await expect(delegates(page)).toHaveCount(0);
    await expect(input(page)).toContainText("写到一半");
    await page.locator(`[data-chat-toggle="${side}"]`).click();
    await page.locator("[data-tree-work]", {hasText: "改人物卡"}).click();
    await expect(delegates(page).locator("[data-delegate-detail]")).toContainText("改人物卡");
    await delegates(page).locator("[data-delegate-chat]").click();
    await expect(delegates(page)).toHaveCount(0);
    await expect(row(page, side)).toHaveAttribute("aria-current", "true");
    await expect(chat(page).getByText("派出去了。")).toBeVisible();
});

// 覆盖 delegates.md 输出 2、7，验收 4 与 chats.md 输出 11：在跑的活从名单行尾停掉；删掉一场聊天，它派出去还在跑的活一起停、从委托单里消失。
test("停掉：名单行尾停一件；删掉一场聊天，它在跑的活从委托单里消失", async ({page}) => {
    await openAgentScene(page);
    await treeToggle(page).click();
    const side = await newChat(page);
    for (const name of ["慢慢查", "接着查"]) {
        await holdFor(name);
        await scriptFor(name, "停不下来就会看到这句。");
    }
    await scriptFor("分头去查", {tools: [dispatch("慢慢查"), dispatch("接着查")]}, "派出去了。");
    await send(page, "分头去查");
    await heldArrived("慢慢查");
    await heldArrived("接着查");
    await page.locator(`[data-chat-toggle="${side}"]`).click();
    const work = page.locator("[data-tree-work]", {hasText: "慢慢查"});
    await expect(work).toHaveAttribute("data-work-state", "run");
    await work.hover();
    await page.locator(`[data-tree-stop="${await work.getAttribute("data-tree-work")}"]`).click();
    await expect(work).toHaveAttribute("data-work-state", "stop");
    await expect(page.locator("[data-tree-work]", {hasText: "接着查"})).toHaveAttribute("data-work-state", "run");

    await pickMenu(page, side, "删除聊天");
    await page.getByRole("alertdialog").getByRole("button", {name: "删除聊天"}).click();
    await expect(rows(page)).toHaveCount(1);
    await expect(row(page, MAIN)).toHaveAttribute("aria-current", "true");
    await face(page, "delegates").click();
    await expect(delegates(page).locator("[data-delegates-empty]")).toBeVisible();
    for (const name of ["慢慢查", "接着查"]) await releaseHeld(name);
    await expect(delegates(page).locator("[data-delegate]")).toHaveCount(0);
});

// 覆盖 delegates.md 输出 6、11：390 宽时头上的两格都在面板里，不靠点击把它滚进来；页面没有横向滚动。
test("390 宽：头上的“聊天 / 委托单”两格完整可见，bot 的名字也在；委托单没有横向滚动", async ({page}) => {
    await openAgentScene(page);
    await page.locator("[data-rail-toggle]").click();
    await page.setViewportSize({width: 390, height: 844});
    const overshoot = (locator: Locator): Promise<number> => locator.evaluate((element) => {
        const head = element.closest("[data-panel-head]")!.getBoundingClientRect();
        const box = element.getBoundingClientRect();
        return Math.max(box.right - head.right, head.left - box.left);
    });
    for (const value of ["chat", "delegates"] as const) await expect.poll(() => overshoot(face(page, value)), {message: value}).toBeLessThanOrEqual(0);
    await expect(page.locator("[data-panel-head]").getByText("星璃", {exact: true}).filter({visible: true})).toBeVisible();
    await face(page, "delegates").click();
    await expect(delegates(page).locator("[data-delegates-empty]")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});
