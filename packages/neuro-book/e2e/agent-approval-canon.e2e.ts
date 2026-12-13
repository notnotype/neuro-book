/**
 * 写设定的审批卡（docs/specs/agent/conversation.md 输出 65、71，agent/contributions.md 输出 28）在真实 Chrome 与生产构建上的验收：模型是 Bun 子进程里的
 * 本机端点，按脚本回工具调用；世界服务、对话宿主与 `agent.toolCards` 的接收者都是真的。
 * 写设定（`nbook.canon.write`）的显示名是 `write`，与内置的写文件撞名：卡片按工具 id 选标题与一句话，同一批里两者互不带着选“本会话都批准”。
 */

import {spawn} from "node:child_process";
import {randomUUID} from "node:crypto";
import {mkdir, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {expect, test} from "@playwright/test";
import type {Page} from "@playwright/test";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {localModelSettings} from "nbook/plugins/agent/testing/endpoint";

import {chatInput, newAgentSession, openConversationAt, sendMessage} from "./agent-chat";
import {PACKAGE_ROOT, startProductServer, track} from "./fixtures";
import type {ProcessHandle, ProductServer} from "./fixtures";

test.describe.configure({mode: "serial"});
test.use({viewport: {width: 1440, height: 900}});

let tmp = "";
let server: ProductServer;
let endpoint: ProcessHandle & {control: string; child: ReturnType<typeof spawn>};

async function control(path: string, body?: unknown): Promise<unknown> {
    const response = await fetch(`${endpoint.control}${path}`, body === undefined ? {} : {method: "POST", body: JSON.stringify(body)});
    return response.json();
}
const script = (...replies: unknown[]) => control("/script", replies);

test.beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-e2e", "agent-approval-canon");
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
    server = await startProductServer(stateRoot);
});

test.afterAll(async () => {
    expect(await server.stop()).toBe(0);
    endpoint.child.stdin?.end();
    await endpoint.exit;
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

let errors: string[] = [];
test.beforeEach(({page}) => {
    errors = [];
    page.on("pageerror", (error) => errors.push(`${error.name}: ${error.message}`));
    page.on("console", (message) => {
        if (message.type() === "error") errors.push(message.text());
    });
});
test.afterEach(() => {
    expect(errors).toEqual([]);
});

const wizard = (page: Page) => page.locator("[data-agent-wizard]");
const title = (page: Page) => wizard(page).locator(".acv-wizard-frame__title");

async function startConversation(page: Page): Promise<void> {
    await openConversationAt(page, server.url);
    await newAgentSession(page);
}

test("写设定的审批卡：标题“修改设定”，第一行是在哪本书里新建什么，原始参数收在“详情”里，展开才看得到；批准后建出条目", async ({page}) => {
    await startConversation(page);
    await script({tool: "canon_write", args: {title: "建老陈", project: "book", edits: [{op: "create", name: "老陈", kind: "人物", fields: {"人物.性格": "沉稳寡言"}}]}}, "建好了");
    await sendMessage(page, "建一个老陈");
    await expect(wizard(page)).toBeVisible();
    await expect(title(page)).toHaveText("修改设定");
    await expect(wizard(page).locator("[data-approval-summary]")).toHaveText("在《book》里新建 人物“老陈”");
    // 不是内置的写文件：没有“修改文件”，也没有命令框；原始参数在折叠的详情里，展开后在。
    await expect(wizard(page)).not.toContainText("修改文件");
    await expect(wizard(page).locator("[data-approval-command]")).toHaveCount(0);
    await expect(wizard(page).locator("dl")).toHaveCount(0);
    await wizard(page).locator("[data-approval-details] button").click();
    await expect(wizard(page).locator("dl")).toContainText("沉稳寡言");
    await wizard(page).locator("[data-approval-decision='allow']").click();
    await expect(page.getByText("建好了")).toBeVisible();
});

test("内置的写文件仍是“修改文件”；同一批里写设定与写文件，选“本会话都批准”不带着对方一起选", async ({page}) => {
    await startConversation(page);
    await script({tools: [
        {tool: "canon_write", args: {title: "建老陈", project: "book", edits: [{op: "create", name: "陈二", kind: "人物"}]}},
        {tool: "write", args: {path: "project://笔记.md", content: "一条笔记"}},
    ]}, "处理完了");
    await sendMessage(page, "建一个人，再记一条笔记");
    await expect(wizard(page)).toBeVisible();
    await expect(wizard(page).locator("[data-wizard-count]")).toHaveText("第 1 / 2 个");
    await expect(title(page)).toHaveText("修改设定");
    // 同批里选了写设定的“本会话都批准”：写文件那一步没被带着选，批量提交还不能点。
    await wizard(page).locator("[data-approval-decision='allow-session']").click();
    await expect(wizard(page).locator("[data-wizard-count]")).toHaveText("第 2 / 2 个");
    await expect(title(page)).toHaveText("修改文件");
    await expect(wizard(page).locator("[data-approval-submit]")).toBeDisabled();
    await wizard(page).locator("[data-approval-decision='deny']").click();
    await expect(wizard(page).locator("[data-approval-submit]")).toBeEnabled();
    await wizard(page).locator("[data-approval-submit]").click();
    await expect(page.getByText("处理完了")).toBeVisible();
    await expect(chatInput(page)).toBeVisible();
});
