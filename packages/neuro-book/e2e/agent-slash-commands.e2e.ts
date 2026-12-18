/**
 * 插件的斜杠命令端到端（docs/specs/agent/conversation.md 输出 68、69）：测试插件 `test.slash-command` 的 `/note` 在真实浏览器里
 * 从输入框菜单选中、执行，写下的事件进了模型的上下文，交回的 `submit` 效果作为一条新消息发出，模型照常回复。命令写下的两条事件（`conv` 与带显示声明的
 * `ext`）在消息流里作为“插进来的消息”显示（conversation.md 输出 70）。
 */

import {spawn} from "node:child_process";
import {randomUUID} from "node:crypto";
import {mkdir, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";
import {expect, test} from "@playwright/test";
import type {Page} from "@playwright/test";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {localModelSettings} from "nbook/plugins/agent/testing/endpoint";
import {newAgentSession} from "./agent-chat";
import {enterIdeMode, PACKAGE_ROOT, startProbeServer, track} from "./fixtures";
import type {ProbeServer, ProcessHandle} from "./fixtures";

let tmp = "";
let stateRoot = "";
let server: ProbeServer;
let endpoint: ProcessHandle & {control: string; child: ReturnType<typeof spawn>};

async function control(path: string, body?: unknown): Promise<unknown> {
    const response = await fetch(`${endpoint.control}${path}`, body === undefined ? {} : {method: "POST", body: JSON.stringify(body)});
    return response.json();
}
const script = (...replies: unknown[]) => control("/script", replies);
const requests = async () => await control("/requests") as {messages: unknown[]}[];

test.beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-e2e", "agent-slash-commands");
    const projectDir = join(tmp, "Book");
    stateRoot = join(tmp, "state");
    const id = randomUUID();
    await mkdir(join(projectDir, ".nbook"), {recursive: true});
    await writeFile(join(projectDir, ".nbook/project.json"), JSON.stringify({schema: 1, id}));
    await mkdir(join(stateRoot, "user"), {recursive: true});
    await writeFile(join(stateRoot, "projects.json"), JSON.stringify({schema: 1, projects: [{id, name: "book", path: projectDir}]}));
    const child = spawn("bun", [join("e2e", "support", "agent-endpoint.ts")], {cwd: PACKAGE_ROOT, stdio: ["pipe", "pipe", "pipe"]});
    const handle = track(child);
    const [, baseUrl, controlUrl] = await handle.waitFor(/READY (\S+) (\S+)/u);
    endpoint = {...handle, control: controlUrl!, child};
    await writeFile(join(stateRoot, "settings.json"), JSON.stringify(localModelSettings(baseUrl!)));
    server = await startProbeServer(stateRoot, {env: {NBOOK_TEST_PLUGINS: "test.remote-probe,test.slash-command"}});
});

test.afterAll(async () => {
    expect(await server.stop()).toBe(0);
    endpoint.child.stdin?.end();
    await endpoint.exit;
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

const input = (page: Page) => page.getByRole("textbox", {name: "消息输入框"});

async function openConversation(page: Page): Promise<void> {
    await page.goto(new URL("/?project=book", server.url).href);
    await enterIdeMode(page);
    await expect(page.locator("[data-explorer-row]").first()).toBeVisible();
    await page.keyboard.press("Control+Shift+P");
    await page.keyboard.type("打开对话");
    await page.keyboard.press("Enter");
    await expect(input(page)).toBeVisible();
}

test("插件的 /note：菜单里在内置命令之后，选中执行；笔记进了模型的上下文，交回的话作为新消息发出、模型回复；没写笔记时显示插件给的话", async ({page}) => {
    await openConversation(page);
    await script("开始了");
    await input(page).click();
    await page.keyboard.type("先开个头");
    await page.keyboard.press("Enter");
    await expect(page.getByText("开始了")).toBeVisible();

    await input(page).click();
    await page.keyboard.type("/no");
    const option = page.getByRole("option").filter({hasText: "/note"});
    await expect(option).toContainText("记一条场景笔记，再请 Agent 接着写 · 笔记");
    await page.keyboard.press("Enter");
    await page.keyboard.type("雨夜的巷口没有灯");
    await script("按笔记写好了");
    await page.keyboard.press("Enter");
    await expect(page.getByText("按笔记写好了")).toBeVisible();
    await expect(input(page)).toHaveText("");
    const last = JSON.stringify((await requests()).at(-1)!.messages);
    expect(last).toContain("场景笔记：雨夜的巷口没有灯");
    expect(last).toContain("按笔记接着写：雨夜的巷口没有灯");

    await input(page).click();
    await page.keyboard.type("/note");
    await page.keyboard.press("Enter");
    await page.keyboard.press("Enter");
    await expect(page.getByText("写上笔记的内容")).toBeVisible();
});

const inserted = (page: Page) => page.locator("[data-inserted]");
/** 消息流里的用户消息与插进来的消息，按界面上的先后。 */
const flow = (page: Page) => page.locator("[data-inserted], .acv-message[data-role='user']");

/** 两条事件的显示：标签与正文首行、“仅你可见”、点开看全文再收起。每次打开对话后（重开、刷新、插件卸载）都要成立。 */
async function expectNoteEntries(page: Page): Promise<void> {
    await expect(inserted(page)).toHaveCount(2);
    const [convEntry, extEntry] = [inserted(page).nth(0), inserted(page).nth(1)];
    // `conv` 没写标题：“扩展 id 的最后一段 · 事件名”，正文是模型看到的那段，模型看得到所以不挂“仅你可见”。
    await expect(convEntry).toContainText("notes · noted");
    await expect(convEntry).toContainText("场景笔记：雨夜的巷口没有灯");
    await expect(convEntry).not.toContainText("仅你可见");
    await expect(convEntry).not.toHaveAttribute("data-model-hidden", /.*/u);
    // `ext` 声明了标题“旁注”，正文取 `data.text`；平时只露首行，模型看不到的挂“仅你可见”。
    await expect(extEntry).toContainText("旁注");
    await expect(extEntry).toContainText("旁注首行：雨夜的巷口没有灯");
    await expect(extEntry).toContainText("仅你可见");
    await expect(extEntry).toHaveAttribute("data-model-hidden", /.*/u);
    const secondLine = extEntry.getByText("旁注第二行：只有你看得到");
    await expect(secondLine).toBeHidden();
    const toggle = extEntry.getByRole("button");
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await expect(secondLine).toBeVisible();
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(secondLine).toBeHidden();
}

test("命令写进会话的事件在对话里显示（输出 70）：在命令的位置是插进来的消息；点开看全文、再点收起；刷新页面后仍在", async ({page}) => {
    await openConversation(page);
    await newAgentSession(page);
    await script("开始了");
    await input(page).click();
    await page.keyboard.type("先开个头");
    await page.keyboard.press("Enter");
    await expect(page.getByText("开始了")).toBeVisible();

    await input(page).click();
    await page.keyboard.type("/note");
    await page.keyboard.press("Enter");
    await page.keyboard.type("雨夜的巷口没有灯");
    await script("按笔记写好了");
    await page.keyboard.press("Enter");
    await expect(page.getByText("按笔记写好了")).toBeVisible();

    // 位置：开头的话之后、命令交回的那条消息之前，`conv` 在前、`ext` 在后（日志顺序）。
    await expect(flow(page)).toHaveText([/先开个头/u, /notes · noted/u, /旁注/u, /按笔记接着写：雨夜的巷口没有灯/u]);
    await expectNoteEntries(page);

    await page.reload();
    await enterIdeMode(page);
    await expect(input(page)).toBeVisible();
    await expect(flow(page)).toHaveText([/先开个头/u, /notes · noted/u, /旁注/u, /按笔记接着写：雨夜的巷口没有灯/u]);
    await expectNoteEntries(page);
});

test("插件卸载之后照样显示（输出 70）：不带 test.slash-command 重启服务，同一会话里两条消息还在，标签与全文不变，仍分得出仅你可见", async ({page}) => {
    // 显示信息随事件存在日志里：重启时不装这个插件，等于它被卸载了。
    expect(await server.stop()).toBe(0);
    server = await startProbeServer(stateRoot, {env: {NBOOK_TEST_PLUGINS: "test.remote-probe"}});
    await openConversation(page);
    // 新开的页面不记得上次的会话：从会话历史里点开。前面两个用例各留下一个会话，都带这两条命令事件，点哪一个都一样。
    await page.locator('[data-messages-open="sessions"]').click();
    const rows = page.locator("[data-messages-list-panel] [data-panel-row]");
    await expect(rows.first()).toBeVisible();
    await rows.first().click();
    await expectNoteEntries(page);
});
