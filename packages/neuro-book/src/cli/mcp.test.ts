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
import {localServiceContract} from "nbook/plugins/mcp-server/shared/contracts";
import {clientConfig} from "nbook/plugins/mcp-server/web/client-configs";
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
    // 写入要停在审批卡上：外部审批缺省是“都放手”，不出卡。
    await writeFile(join(stateRoot, "settings.json"), JSON.stringify({"nbook.network/catalogAutoUpdate": false, "nbook.agent/externalApprovalMode": "ask"}));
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

describe("转发命令自己", () => {
    test("标准输入结束：进程以 0 退出", async () => {
        const child = Bun.spawn(["bun", nbook, "mcp", "--state-root", stateRoot, "--client", "codex", "--project", book.name], {env: env(), stdin: "pipe", stdout: "ignore", stderr: "ignore"});
        child.stdin.end();
        expect(await child.exited).toBe(0);
    }, 30_000);

    test("实例在运行但没有 MCP 入口（404）：工具调用得 isError，写明 NeuroBook 不可用，客户端不掉线", async () => {
        const root = join(tmp, "without-mcp");
        const fixture = Bun.spawn(["bun", join(import.meta.dir, "..", "server", "testing", "fixture-entry.ts"), "--stop-stdin"], {
            env: {...env(), NBOOK_STATE_ROOT: root, NBOOK_PORT: "0", NBOOK_RPC_PORT: "0", NBOOK_EXCLUDE_PLUGINS: "nbook.mcp-server"},
            stdin: "pipe",
            stdout: "ignore",
            stderr: "ignore",
        });
        try {
            await waitUntil("服务端就绪", async () => {
                const found = await queryNeuroBook(root);
                return found.state === "running" && found.instance.status === "ready";
            }, {timeoutMs: 60_000, intervalMs: 100});
            // 只看工具调用：手动起转发命令，直接发一条旧协议的调用；标准输入结束会中止在途的转发，所以读到应答再关。
            const forward = Bun.spawn(["bun", nbook, "mcp", "--state-root", root, "--client", "codex"], {env: env(), stdin: "pipe", stdout: "pipe", stderr: "ignore"});
            forward.stdin.write(`${JSON.stringify({jsonrpc: "2.0", id: 1, method: "tools/call", params: {name: "read", arguments: {path: "project://chapter.md"}}})}\n`);
            await forward.stdin.flush();
            const reader = forward.stdout.pipeThrough(new TextDecoderStream()).getReader();
            let received = "";
            while (!received.includes("\n")) {
                const chunk = await reader.read();
                if (chunk.done) break;
                received += chunk.value;
            }
            forward.stdin.end();
            expect(await forward.exited).toBe(0);
            const answer = (JSON.parse(received.split("\n")[0]!) as {id?: number; result?: CallToolResult});
            expect(answer.id).toBe(1);
            expect(answer.result?.isError).toBe(true);
            expect(textOf(answer.result!)).toContain("不可用");
        } finally {
            fixture.stdin.end();
            await fixture.exited;
        }
    }, 90_000);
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

    test("阻断 #3 回归：缺省状态根 A 与自定义 --state-root B 同时运行时，从 B 生成的 Codex 与 Claude Code 命令（含指定作品与不指定作品）在外部环境均严格连到 B", async () => {
        const xdgHome = join(tmp, "xdg-multi-root");
        const rootA = join(xdgHome, "neuro-book");
        const rootB = join(tmp, "custom roots", "state b");
        const bookADir = join(tmp, "SeparateBookA");
        const bookBDir = join(tmp, "SeparateBookB");
        for (const [dir, line] of [[bookADir, "这是 A 的书。\n"], [bookBDir, "这是 B 的书。\n"]] as const) {
            await mkdir(join(dir, "manuscripts.binder"), {recursive: true});
            await writeFile(join(dir, "manuscripts.binder", "binder.xml"), `<binder><chapter id="1"/></binder>`);
            await writeFile(join(dir, "chapter.md"), line);
        }
        await mkdir(rootA, {recursive: true});
        await mkdir(rootB, {recursive: true});
        const regA = await createProjectRegistry({stateRoot: rootA, cwd: tmp, home: join(tmp, "home")}).register(bookADir);
        const regB = await createProjectRegistry({stateRoot: rootB, cwd: tmp, home: join(tmp, "home")}).register(bookBDir);
        if (!regA.ok || !regB.ok) throw new Error("作品登记失败");

        const baseEnv = {...env(), XDG_DATA_HOME: xdgHome};
        const srvA = Bun.spawn(["bun", nbook, "start", "--port", "0", "--no-open", "--json"], {
            env: baseEnv,
            stdin: "ignore",
            stdout: "ignore",
            stderr: "ignore",
        });
        const srvB = Bun.spawn(["bun", nbook, "start", "--state-root", rootB, "--port", "0", "--no-open", "--json"], {
            env: baseEnv,
            stdin: "ignore",
            stdout: "ignore",
            stderr: "ignore",
        });
        let winB: TestWindowClient | null = null;
        try {
            await waitUntil("缺省根 A 就绪", async () => {
                const found = await queryNeuroBook(rootA);
                return found.state === "running" && found.instance.status === "ready" ? found.instance.url : null;
            }, {timeoutMs: 60_000, intervalMs: 100});
            const urlB = await waitUntil("自定义根 B 就绪", async () => {
                const found = await queryNeuroBook(rootB);
                return found.state === "running" && found.instance.status === "ready" ? found.instance.url : null;
            }, {timeoutMs: 60_000, intervalMs: 100});

            const originB = new URL(urlB).origin;
            winB = await openTestWindow(`${originB}/`, "mcp-custom-root-b");
            const localService = winB.remote.use(localServiceContract);
            const overviewB = await localService.overview({});
            expect(overviewB.ok).toBe(true);
            if (!overviewB.ok) throw new Error(overviewB.code);
            expect(overviewB.value.current.defaultStateRoot).toBe(false);

            const targetB = await localService.commandTarget({});
            expect(targetB).toEqual({ok: true, value: {defaultStateRoot: false, stateRoot: rootB}});
            if (!targetB.ok) throw new Error(targetB.code);

            // 1) Codex（不绑定作品）：解析 TOML 的 args，在 XDG_DATA_HOME 指向 A 且无 NBOOK_STATE_ROOT 的外部环境执行 project_list，只看到 SeparateBookB
            const codexToml = clientConfig({
                client: "codex",
                connection: "command",
                origin: originB,
                project: null,
                stateRoot: targetB.value.stateRoot,
            });
            const codexArgs = ((Bun.TOML.parse(codexToml) as {mcp_servers: Record<string, {args: string[]}>}).mcp_servers["neurobook"]!).args;
            const codexClient = new Client({name: "codex-test", version: "1"});
            await codexClient.connect(new StdioClientTransport({command: "bun", args: [nbook, ...codexArgs], env: baseEnv, cwd: tmp, stderr: "ignore"}));
            clients.push(codexClient);
            const shelfText = textOf(await call(codexClient, "project_list", {}));
            expect(shelfText).toContain("SeparateBookB");
            expect(shelfText).not.toContain("SeparateBookA");

            // 2) Claude Code（绑定作品 ID）：经真实 shell 拆出 `-- nbook ...` 之后的参数并连接，读取到的章节属于 SeparateBookB
            const claudeCmd = clientConfig({
                client: "claude-code",
                connection: "command",
                origin: originB,
                project: regB.project.id,
                stateRoot: targetB.value.stateRoot,
            });
            const claudeWords = process.platform === "win32"
                ? [...claudeCmd.matchAll(/"([^"]*)"|(\S+)/gu)].map((m) => m[1] ?? m[2]!)
                : Bun.spawnSync(["/bin/sh", "-c", `set -- ${claudeCmd}; printf '%s\\0' "$@"`]).stdout.toString("utf8").split("\0").slice(0, -1);
            const nbookArgs = claudeWords.slice(claudeWords.indexOf("--") + 2);
            const claudeClient = new Client({name: "claude-test", version: "1"});
            await claudeClient.connect(new StdioClientTransport({command: "bun", args: [nbook, ...nbookArgs], env: baseEnv, cwd: tmp, stderr: "ignore"}));
            clients.push(claudeClient);
            const chapterText = textOf(await call(claudeClient, "read", {path: "project://chapter.md"}));
            expect(chapterText).toContain("这是 B 的书。");
            expect(chapterText).not.toContain("这是 A 的书。");
        } finally {
            winB?.close();
            srvA.kill("SIGINT");
            srvB.kill("SIGINT");
            await Promise.all([srvA.exited, srvB.exited]);
        }
    }, 120_000);
});
