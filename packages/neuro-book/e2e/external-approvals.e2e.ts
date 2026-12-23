/**
 * 外部 Agent 的审批卡与设置页在真实 Chrome 与生产构建上的验收（docs/specs/agent/external.md 输出 20，agent/mcp-server.md 输出 12）：
 * 外部 Agent 是测试进程里的官方 MCP 客户端，连的是真的服务端；卡在页面底部居中、不抢焦点，拒绝带附言、批准，文件跟着变。
 * 设置页写出现状，“更改”打开那两项设置所在的分区。
 */

import {randomUUID} from "node:crypto";
import {mkdir, readFile, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {Client, StreamableHTTPClientTransport} from "@modelcontextprotocol/client";
import type {CallToolResult} from "@modelcontextprotocol/client";
import {expect, test} from "@playwright/test";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {mcpUrl} from "nbook/plugins/mcp-server/shared/contracts";

import {startProductServer} from "./fixtures";
import type {ProductServer} from "./fixtures";

test.describe.configure({mode: "serial"});
test.use({viewport: {width: 1440, height: 900}});

let tmp = "";
let projectDir = "";
let server: ProductServer;
const clients: Client[] = [];

test.beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-e2e", "external-approvals");
    projectDir = join(tmp, "Book");
    const stateRoot = join(tmp, "state");
    const id = randomUUID();
    await mkdir(join(projectDir, ".nbook"), {recursive: true});
    await writeFile(join(projectDir, ".nbook/project.json"), JSON.stringify({schema: 1, id}));
    await writeFile(join(projectDir, "chapter.md"), "林小满推开门。\n");
    await mkdir(join(stateRoot, "user"), {recursive: true});
    await writeFile(join(stateRoot, "projects.json"), JSON.stringify({schema: 1, projects: [{id, name: "book", path: projectDir}]}));
    server = await startProductServer(stateRoot);
});

test.afterAll(async () => {
    await Promise.all(clients.splice(0).map(async (client) => await client.close()));
    expect(await server.stop()).toBe(0);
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

async function connect(): Promise<Client> {
    const client = new Client({name: "e2e", version: "1"});
    await client.connect(new StreamableHTTPClientTransport(new URL(mcpUrl(server.url, {client: "codex", project: "book"}))));
    clients.push(client);
    return client;
}
const write = async (client: Client, content: string): Promise<CallToolResult> => await client.callTool({name: "write", arguments: {path: "project://chapter.md", content}}, {timeout: 120_000}) as CallToolResult;
const textOf = (result: CallToolResult): string => result.content.flatMap((part) => part.type === "text" ? [part.text] : []).join("\n");

test("外部写入在页面底部居中等批准：不抢焦点，拒绝带附言时文件不变，批准后改变", async ({page}) => {
    await page.goto(new URL("/?project=book", server.url).href);
    await expect(page.locator("[data-workbench-shell]")).toHaveAttribute("data-workbench-mode-ready", "true");
    const client = await connect();
    const focused = await page.evaluate(() => document.activeElement?.outerHTML.slice(0, 120) ?? null);

    const card = page.locator("[data-external-approvals]");
    const refused = write(client, "全部重写\n");
    await expect(card).toContainText("「codex」");
    await expect(card).toContainText("全部重写");
    await expect(page.locator("[data-external-approvals-status]")).toContainText("codex");
    expect(await page.evaluate(() => document.activeElement?.outerHTML.slice(0, 120) ?? null)).toBe(focused);
    const box = (await card.boundingBox())!;
    expect(Math.abs(box.x + box.width / 2 - 720)).toBeLessThanOrEqual(1);
    expect(900 - (box.y + box.height)).toBeGreaterThanOrEqual(28);

    await card.locator("textarea").fill("这一段先别改");
    await card.locator("[data-approval-decision='deny']").click();
    const denied = await refused;
    expect(denied.isError).toBe(true);
    expect(textOf(denied)).toContain("这一段先别改");
    await expect(card).toHaveCount(0);
    expect(await readFile(join(projectDir, "chapter.md"), "utf8")).toBe("林小满推开门。\n");

    const accepted = write(client, "林小满推开门，屋里没人。\n");
    await card.locator("[data-approval-decision='allow']").click();
    expect((await accepted).isError ?? false).toBe(false);
    await expect(card).toHaveCount(0);
    expect(await readFile(join(projectDir, "chapter.md"), "utf8")).toBe("林小满推开门，屋里没人。\n");
});

test("设置页写出外部写入的现状，“更改”打开运行可靠性分区；配置里是这个应用的地址", async ({page}) => {
    await page.goto(new URL("/?project=book", server.url).href);
    await expect(page.locator("[data-workbench-shell]")).toHaveAttribute("data-workbench-mode-ready", "true");
    await expect(async () => {
        await page.keyboard.press("Control+,");
        await expect(page.locator("[data-settings-nav-current]")).toBeFocused({timeout: 500});
    }).toPass();
    await page.locator("[data-settings-window]").getByRole("button", {name: "外部 Agent", exact: true}).click();
    await expect(page.locator("[data-mcp-access]")).toContainText("每次询问");
    await expect(page.locator("[data-mcp-config='codex'] code")).toContainText(new URL(server.url).origin);
    await page.locator("[data-mcp-change-access]").click();
    await expect(page.locator("[data-settings-nav-current]")).toHaveText("运行可靠性");
});
