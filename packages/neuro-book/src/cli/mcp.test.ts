/**
 * `nbook mcp`（docs/specs/runtime/cli.md 输出 27）：构建出的命令行当官方 MCP 客户端的本地命令跑，实例是另一个真实进程，审批由经 RPC
 * 连上的测试窗口应答。入口本身的行为在 `plugins/mcp-server/mcp-server.test.ts`，这里只看转发：两代协议、取消、应用没开、重启与中途断开。
 */

import {afterAll, afterEach, beforeAll, describe, expect, test} from "bun:test";
import {mkdir, readFile, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {Client} from "@modelcontextprotocol/client";
import type {CallToolResult} from "@modelcontextprotocol/client";
import {StdioClientTransport} from "@modelcontextprotocol/client/stdio";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {externalApprovalsContract} from "nbook/plugins/agent/shared/external-approvals";
import {queryNeuroBook} from "nbook/server/instance";
import {createProjectRegistry} from "nbook/server/projects/registry";
import {openTestWindow} from "nbook/server/testing/window-client";
import type {TestWindowClient} from "nbook/server/testing/window-client";

import {buildCli} from "./testing/build-cli";

let tmp = "";
let nbook = "";
let stateRoot = "";
let book = {path: "", name: ""};
let page: TestWindowClient | null = null;
let pages = 0;
let app: Bun.Subprocess | null = null;
const clients: Client[] = [];

/** 去掉会改变行为的外部变量；主目录换成临时目录。 */
const env = (): Record<string, string> => Object.fromEntries(Object.entries({...process.env, HOME: join(tmp, "home")}).filter((entry): entry is [string, string] => entry[1] !== undefined && !entry[0].startsWith("NBOOK_") && !entry[0].startsWith("CLAUDE") && !entry[0].startsWith("CODEX") && entry[0] !== "NEURO_BOOK_SAFE_MODE"));

async function startApp(): Promise<void> {
    app = Bun.spawn(["bun", nbook, "start", "--state-root", stateRoot, "--port", "0", "--no-open", "--json"], {env: env(), stdin: "ignore", stdout: "ignore", stderr: "ignore"});
    const url = await waitUntil("实例就绪", async () => {
        const found = await queryNeuroBook(stateRoot);
        return found.state === "running" && found.instance.status === "ready" ? found.instance.url : null;
    }, {timeoutMs: 60_000, intervalMs: 100});
    pages += 1;
    page = await openTestWindow(`${new URL(url).origin}/`, `mcp-approver-${String(pages)}`);
}
async function stopApp(): Promise<void> {
    page?.close();
    page = null;
    app?.kill("SIGINT");
    await app?.exited;
    app = null;
}

beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-cli", "mcp");
    ({nbook} = await buildCli(tmp));
    stateRoot = join(tmp, "state");
    const directory = join(tmp, "Book");
    await mkdir(join(directory, "manuscripts.binder"), {recursive: true});
    await writeFile(join(directory, "manuscripts.binder", "binder.xml"), `<binder><chapter id="1"/></binder>`);
    await writeFile(join(directory, "chapter.md"), "林小满推开门。\n");
    await mkdir(stateRoot, {recursive: true});
    await writeFile(join(stateRoot, "settings.json"), JSON.stringify({"nbook.network/catalogAutoUpdate": false}));
    const registered = await createProjectRegistry({stateRoot, cwd: tmp, home: join(tmp, "home")}).register(directory);
    if (!registered.ok) throw new Error(registered.detail);
    book = {path: registered.project.path, name: registered.project.name};
}, 120_000);
afterEach(async () => {
    for (const client of clients.splice(0)) await client.close().catch(() => undefined);
});
afterAll(async () => {
    await stopApp();
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
}, 60_000);

async function connect(options: {readonly modern?: boolean; readonly args?: readonly string[]; readonly cwd?: string; readonly client?: string} = {}): Promise<Client> {
    const client = new Client({name: "mcp-test", version: "1"}, options.modern === true ? {versionNegotiation: {mode: "auto"}} : {});
    const args = [nbook, "mcp", "--state-root", stateRoot, "--client", options.client ?? "codex", ...(options.args ?? ["--project", book.name])];
    await client.connect(new StdioClientTransport({command: "bun", args, env: env(), cwd: options.cwd ?? tmp, stderr: "ignore"}));
    clients.push(client);
    return client;
}

const call = async (client: Client, name: string, args: Record<string, unknown>, options: Parameters<Client["callTool"]>[1] = {}): Promise<CallToolResult> => await client.callTool({name, arguments: args}, options) as CallToolResult;
const textOf = (result: CallToolResult): string => result.content.flatMap((part) => part.type === "text" ? [part.text] : []).join("\n");
const codeOf = (result: CallToolResult): string | null => result.isError === true ? textOf(result).split("\n")[0]! : null;

async function cards(count: number): Promise<readonly {readonly id: string}[]> {
    let last: readonly {readonly id: string}[] = [];
    await waitUntil(`等 ${String(count)} 张审批卡`, async () => {
        const listed = await page!.remote.use(externalApprovalsContract).list({});
        if (!listed.ok) throw new Error(listed.code);
        last = listed.value.items;
        return last.length === count;
    });
    return last;
}

describe("应用在运行", () => {
    beforeAll(startApp, 90_000);

    test.each([false, true])("列工具、读、写：批准后文件写入（新协议：%p）", async (modern) => {
        const client = await connect({modern});
        expect(client.getNegotiatedProtocolVersion()?.startsWith(modern ? "2026" : "2025")).toBe(true);
        expect((await client.listTools()).tools.map((tool) => tool.name)).toContain("edit");
        expect(textOf(await call(client, "read", {path: "project://chapter.md"}))).toContain("林小满");
        const messages: string[] = [];
        const writing = call(client, "write", {path: "project://via-stdio.md", content: `${String(modern)}\n`}, {onprogress: (progress) => void messages.push(progress.message ?? "")});
        const [card] = await cards(1);
        await waitUntil("进度转过来了", () => messages.length > 0);
        expect(await page!.remote.use(externalApprovalsContract).resolve({id: card!.id, decision: "allow"})).toMatchObject({ok: true});
        expect((await writing).isError ?? false).toBe(false);
        expect(await readFile(join(book.path, "via-stdio.md"), "utf8")).toBe(`${String(modern)}\n`);
    }, 60_000);

    test("等批准时取消，或客户端整个退出：卡片撤下，没有写入", async () => {
        const client = await connect();
        const controller = new AbortController();
        const writing = call(client, "write", {path: "project://never.md", content: "x\n"}, {signal: controller.signal}).catch(() => undefined);
        await cards(1);
        controller.abort();
        await writing;
        await cards(0);

        const abandoned = call(client, "write", {path: "project://never.md", content: "x\n"}).catch(() => undefined);
        await cards(1);
        await client.close();
        await abandoned;
        await cards(0);
        expect(await Bun.file(join(book.path, "never.md")).exists()).toBe(false);
    }, 60_000);

    test("没写 --project：从当前目录认出作品；认出的没登记时照常能用，只是没绑作品", async () => {
        expect((await connect({args: [], cwd: book.path})).getInstructions()).toContain(book.name);
        const stranger = join(tmp, "Stranger");
        await mkdir(join(stranger, ".nbook"), {recursive: true});
        await writeFile(join(stranger, ".nbook", "project.json"), JSON.stringify({schema: 1, id: "not-registered-id", title: "陌生"}));
        const client = await connect({args: [], cwd: stranger});
        expect(client.getInstructions()).toContain("没有绑定作品");
        expect(codeOf(await call(client, "project_list", {}))).toBeNull();
    }, 60_000);

    test("只有调用工具才建外部会话；与同名客户端经命令行绑同一本书是同一个外部会话", async () => {
        /** `nbook session` 取（客户端名、作品）的外部会话，交回是不是这次新建的。 */
        const session = async (client: string): Promise<{readonly session: string; readonly created: boolean}> => {
            const child = Bun.spawn(["bun", nbook, "session", "--json", "--state-root", stateRoot, "--client", client, "--project", book.name], {env: env(), stdin: "ignore", stdout: "pipe", stderr: "ignore"});
            expect(await child.exited).toBe(0);
            return JSON.parse(await new Response(child.stdout).text()) as {session: string; created: boolean};
        };
        const idle = await connect({client: "only-listed"});
        await idle.listTools();
        expect(codeOf(await call(idle, "guide", {}))).toBeNull();
        expect((await session("only-listed")).created).toBe(true);

        const used = await connect({client: "shared"});
        expect(codeOf(await call(used, "read", {path: "project://chapter.md"}))).toBeNull();
        expect((await session("shared")).created).toBe(false);
    }, 60_000);

    test("--json 用不了：以 2 退出、码 usage", async () => {
        const child = Bun.spawn(["bun", nbook, "mcp", "--json", "--state-root", stateRoot], {env: env(), stdin: "ignore", stdout: "pipe", stderr: "ignore"});
        expect(await child.exited).toBe(2);
        expect(JSON.parse(await new Response(child.stdout).text())).toMatchObject({ok: false, code: "usage"});
    }, 30_000);
});

describe("应用关掉与重开", () => {
    test("关掉时工具调用得 no-instance，客户端不掉线；重开（换了端口）之后同一个客户端接着调", async () => {
        if (app === null) await startApp();
        const client = await connect();
        await stopApp();
        const closed = await call(client, "read", {path: "project://chapter.md"});
        expect(codeOf(closed)).toBe("no-instance");
        expect(textOf(closed)).toContain("打开 NeuroBook");
        await expect(client.listTools()).rejects.toThrow("NeuroBook");
        await startApp();
        expect(textOf(await call(client, "read", {path: "project://chapter.md"}))).toContain("林小满");
    }, 90_000);

    test("应答到达之前实例没了：unknown-outcome，提示先读回", async () => {
        if (app === null) await startApp();
        const client = await connect();
        const writing = call(client, "write", {path: "project://lost.md", content: "x\n"});
        await cards(1);
        // 直接杀实例进程：`nbook start` 是它外面的监管进程，杀监管进程实例会有序停止。
        const found = await queryNeuroBook(stateRoot);
        if (found.state !== "running") throw new Error("实例不在运行");
        process.kill(found.instance.pid, "SIGKILL");
        const lost = await writing;
        expect(codeOf(lost)).toBe("unknown-outcome");
        expect(textOf(lost)).toContain("先读回");
    }, 90_000);
});
