/**
 * 插件的斜杠命令端到端（docs/specs/agent/conversation.md 输出 68、69）：测试插件 `test.slash-command` 的 `/note` 在真实浏览器里
 * 从输入框菜单选中、执行，写下的事件进了模型的上下文，交回的 `submit` 效果作为一条新消息发出，模型照常回复。
 */

import {spawn} from "node:child_process";
import {randomUUID} from "node:crypto";
import {mkdir, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";
import {expect, test} from "@playwright/test";
import type {Page} from "@playwright/test";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {localModelSettings} from "nbook/plugins/agent/testing/endpoint";
import {PACKAGE_ROOT, startProbeServer, track} from "./fixtures";
import type {ProbeServer, ProcessHandle} from "./fixtures";

let tmp = "";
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
    const stateRoot = join(tmp, "state");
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
