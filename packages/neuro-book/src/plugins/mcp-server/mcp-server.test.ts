/**
 * MCP 服务端（docs/specs/agent/mcp-server.md 验收 1 到 12）：按产品清单起真实的服务端与作品子进程，官方 MCP 客户端经 HTTP 连入口，另一个
 * 测试窗口经真实的 RPC 端口看到审批卡并应答。新旧两代协议走同一套用例。
 */

import {afterAll, afterEach, beforeAll, describe, expect, test} from "bun:test";
import {EventEmitter} from "node:events";
import {mkdir, readFile, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {Client, StreamableHTTPClientTransport} from "@modelcontextprotocol/client";
import type {CallToolResult} from "@modelcontextprotocol/client";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {externalApprovalsContract} from "nbook/plugins/agent/shared/external-approvals";
import type {ExternalApprovalItem} from "nbook/plugins/agent/shared/external-approvals";
import {PROJECT_LIMIT_DEFAULTS} from "nbook/server/config";
import {manifestServerPlugins} from "nbook/server/plugins";
import {createProjectRegistry} from "nbook/server/projects/registry";
import type {RunningServer} from "nbook/server/start";
import {startClaimedServer} from "nbook/server/testing/claimed-server";
import {openTestWindow} from "nbook/server/testing/window-client";
import type {TestWindowClient} from "nbook/server/testing/window-client";

import {mcpUrl} from "./shared/contracts";

/** 1x1 的 PNG。 */
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const ERAS = ["旧协议", "新协议"] as const;

let tmp = "";
let stateRoot = "";
let server: RunningServer;
let page: TestWindowClient;
let windows = 0;
let book = {path: "", name: "", id: ""};
const clients: Client[] = [];

const start = async (port: number): Promise<RunningServer> => {
    const started = await startClaimedServer({
        config: {host: "127.0.0.1", port, stateRoot, logDirectory: join(stateRoot, "logs"), webRoot: null, stopStdin: false, rpcPort: 0, shiftPorts: false, allowedOrigins: [], restartSupervised: false, restarted: false, projects: PROJECT_LIMIT_DEFAULTS},
        plugins: (context) => manifestServerPlugins(context),
        process: new EventEmitter(),
        writeFatal: () => undefined,
    });
    await started.ready;
    windows += 1;
    page = await openTestWindow(`${new URL(started.url!).origin}/`, `approver-${String(windows)}`);
    return started;
};
const stop = async (): Promise<void> => {
    server.requestStop("test");
    expect(await server.stopped).toMatchObject({exitCode: 0});
    page.close();
};
const origin = (): string => new URL(server.url!).origin;

beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-mcp", "server");
    stateRoot = join(tmp, "state");
    const directory = join(tmp, "Book");
    await mkdir(join(directory, "manuscripts.binder"), {recursive: true});
    await writeFile(join(directory, "manuscripts.binder", "binder.xml"), `<binder><chapter id="1"/></binder>`);
    await writeFile(join(directory, "cover.png"), Buffer.from(PNG, "base64"));
    await mkdir(stateRoot, {recursive: true});
    await writeFile(join(stateRoot, "settings.json"), JSON.stringify({"nbook.network/catalogAutoUpdate": false, "nbook.agent/externalApprovalMode": "ask"}));
    const registered = await createProjectRegistry({stateRoot, cwd: tmp, home: join(tmp, "home")}).register(directory);
    if (!registered.ok) throw new Error(registered.detail);
    book = {path: registered.project.path, name: registered.project.name, id: registered.project.id};
    server = await start(0);
}, 60_000);
afterEach(async () => {
    for (const client of clients.splice(0)) await client.close().catch(() => undefined);
});
afterAll(async () => {
    await stop();
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
}, 60_000);

/** `client: null`：地址里不写客户端名。 */
async function connect(era: typeof ERAS[number], options: {readonly client?: string | null; readonly project?: string | null} = {}): Promise<Client> {
    const client = new Client({name: "mcp-test", version: "1"}, era === "新协议" ? {versionNegotiation: {mode: "auto"}} : {});
    const name = options.client === undefined ? "codex" : options.client;
    await client.connect(new StreamableHTTPClientTransport(new URL(mcpUrl(origin(), {...(name === null ? {} : {client: name}), project: options.project === undefined ? book.name : options.project}))));
    clients.push(client);
    return client;
}

const textOf = (result: CallToolResult): string => result.content.flatMap((part) => part.type === "text" ? [part.text] : []).join("\n");
/** 失败的第一行是码。 */
const codeOf = (result: CallToolResult): string | null => result.isError === true ? textOf(result).split("\n")[0]! : null;
const call = async (client: Client, name: string, args: Record<string, unknown> = {}, options: Parameters<Client["callTool"]>[1] = {}): Promise<CallToolResult> => await client.callTool({name, arguments: args}, options) as CallToolResult;

const approvals = () => page.remote.use(externalApprovalsContract);
async function cards(count: number): Promise<readonly ExternalApprovalItem[]> {
    let last: readonly ExternalApprovalItem[] = [];
    await waitUntil(`等 ${String(count)} 张审批卡`, async () => {
        const listed = await approvals().list({});
        if (!listed.ok) throw new Error(listed.code);
        last = listed.value.items;
        return last.length === count;
    });
    return last;
}
async function answer(decision: "allow" | "allow-session" | "deny", note?: string): Promise<ExternalApprovalItem> {
    const [item] = await cards(1);
    expect(await approvals().resolve({id: item!.id, decision, ...(note === undefined ? {} : {note})})).toMatchObject({ok: true});
    return item!;
}

describe.each([...ERAS])("%s", (era) => {
    test("列工具：读写文件、设定、作品与 guide 都在，命令不在；名字里没有点，只读的有标记", async () => {
        const client = await connect(era);
        expect(client.getNegotiatedProtocolVersion()?.startsWith(era === "新协议" ? "2026" : "2025")).toBe(true);
        // 连接说明：绑了哪本书、地址写法、写入可能要等批准、先调 guide。
        const instructions = client.getInstructions() ?? "";
        for (const part of [book.name, "project://", "批准", "guide", "写代码、运行命令"]) expect(instructions, part).toContain(part);
        expect(instructions).not.toContain("不要绕过");
        const {tools} = await client.listTools();
        const names = tools.map((tool) => tool.name);
        for (const name of ["guide", "read", "grep", "glob", "write", "edit", "canon_read", "canon_write", "canon_edit", "project_list"]) expect(names, name).toContain(name);
        for (const name of ["shell", "eval", "ask", "switch_mode"]) expect(names, name).not.toContain(name);
        expect(new Set(names).size).toBe(names.length);
        expect(names.filter((name) => !/^[A-Za-z0-9_-]{1,64}$/u.test(name))).toEqual([]);
        expect(tools.find((tool) => tool.name === "read")?.annotations?.readOnlyHint).toBe(true);
        expect(tools.find((tool) => tool.name === "write")?.annotations?.readOnlyHint).toBeUndefined();
    });

    test("读正文、改正文：等用户批准时文件不变，批准后改变；拒绝带附言时不变", async () => {
        const file = join(book.path, "chapter.md");
        await writeFile(file, "林小满推开门。\n");
        const client = await connect(era);
        expect(textOf(await call(client, "read", {path: "project://chapter.md"}))).toContain("林小满推开门。");

        const editing = call(client, "edit", {path: "project://chapter.md", old_string: "推开门", new_string: "推开了窗"});
        const card = (await cards(1))[0]!;
        expect(card).toMatchObject({client: "codex", tool: "nbook.agent.edit-replace", project: {id: book.id}});
        expect(await readFile(file, "utf8")).toBe("林小满推开门。\n");
        await answer("allow");
        expect((await editing).isError ?? false).toBe(false);
        expect(await readFile(file, "utf8")).toBe("林小满推开了窗。\n");

        const refused = call(client, "write", {path: "project://chapter.md", content: "全部重写\n"});
        await answer("deny", "别动这一章");
        const result = await refused;
        expect(codeOf(result)).toBe("user-denied");
        expect(textOf(result)).toContain("别动这一章");
        expect(await readFile(file, "utf8")).toBe("林小满推开了窗。\n");
    }, 30_000);

    test("地址没写客户端名：客户端名是 mcp，不看协议里自报的名字", async () => {
        const client = await connect(era, {client: null});
        const writing = call(client, "write", {path: "project://unnamed.md", content: "x\n"});
        expect((await answer("deny")).client).toBe("mcp");
        expect(codeOf(await writing)).toBe("user-denied");
    }, 30_000);

    test("等批准时取消：卡片撤下，文件不变；别的客户端同一个请求号的调用不受影响", async () => {
        const file = join(book.path, "cancel.md");
        await writeFile(file, "原样\n");
        const [first, second] = [await connect(era, {client: "codex"}), await connect(era, {client: "claude-code"})];
        const controller = new AbortController();
        const cancelled = call(first!, "write", {path: "project://cancel.md", content: "甲\n"}, {signal: controller.signal}).then(() => "done", () => "aborted");
        await cards(1);
        const kept = call(second!, "write", {path: "project://cancel.md", content: "乙\n"});
        await cards(2);
        controller.abort();
        expect(await cancelled).toBe("aborted");
        const [left] = await cards(1);
        expect(left!.client).toBe("claude-code");
        await answer("allow");
        expect((await kept).isError ?? false).toBe(false);
        expect(await readFile(file, "utf8")).toBe("乙\n");
    }, 30_000);

    test("等批准时断开：卡片撤下", async () => {
        const client = await connect(era);
        const writing = call(client, "write", {path: "project://gone.md", content: "x\n"}).catch(() => undefined);
        await cards(1);
        await client.close();
        await cards(0);
        await writing;
        expect(await Bun.file(join(book.path, "gone.md")).exists()).toBe(false);
    }, 30_000);

    test("带进度的请求在等批准时收到进度", async () => {
        const client = await connect(era);
        const messages: string[] = [];
        const writing = call(client, "write", {path: "project://progress.md", content: "x\n"}, {onprogress: (progress) => void messages.push(progress.message ?? "")});
        await waitUntil("收到进度", () => messages.length > 0);
        expect(messages[0]).toContain("批准");
        await answer("deny");
        expect(codeOf(await writing)).toBe("user-denied");
    }, 30_000);

    test("读图片得到图片内容；guide 交回作品与写作约定", async () => {
        const client = await connect(era);
        const image = (await call(client, "read", {path: "project://cover.png"})).content.find((part) => part.type === "image");
        expect(image?.type === "image" && image.mimeType.startsWith("image/") && image.data.length > 0).toBe(true);
        const guide = textOf(await call(client, "guide"));
        expect(guide).toContain(book.path);
        expect(guide).toContain("# 写作");
    });

    test("工具的结构化值以 JSON 跟在文字后面：canon_history 的文字只有条数，修订列表在第二段", async () => {
        const client = await connect(era);
        const parts = (await call(client, "canon_history", {limit: 5})).content;
        expect(parts[0]?.type === "text" && parts[0].text).toContain("条修订");
        const second = parts[1];
        expect(second?.type).toBe("text");
        expect(Array.isArray((JSON.parse(second?.type === "text" ? second.text : "null") as {revisions?: unknown}).revisions)).toBe(true);
    });

    test("没绑作品：清单里 canon_read 的 project 必填，不写得 invalid-arguments；按短名能读；project:// 不行", async () => {
        const client = await connect(era, {project: null});
        expect(client.getInstructions()).toContain("projects://<短名>");
        const tool = (await client.listTools()).tools.find((item) => item.name === "canon_read")!;
        expect(tool.inputSchema.required).toContain("project");
        expect(codeOf(await call(client, "canon_read", {entry: "没有"}))).toBe("invalid-arguments");
        await writeFile(join(book.path, "bare.md"), "按短名读\n");
        expect(textOf(await call(client, "read", {path: `projects://${book.name}/bare.md`}))).toContain("按短名读");
        expect((await call(client, "read", {path: "project://bare.md"})).isError).toBe(true);
    });

    test("地址里的作品找不到：能列工具，每次调用得 project-not-found", async () => {
        const client = await connect(era, {project: "没有这本"});
        expect((await client.listTools()).tools.length).toBeGreaterThan(5);
        expect(codeOf(await call(client, "read", {path: "user://AGENTS.md"}))).toBe("project-not-found");
        expect(codeOf(await call(client, "guide"))).toBe("project-not-found");
    });
});

describe("入口的核对", () => {
    const initialize = {jsonrpc: "2.0", id: 1, method: "initialize", params: {protocolVersion: "2025-11-25", capabilities: {}, clientInfo: {name: "raw", version: "1"}}};
    const post = (headers: Record<string, string>) => fetch(mcpUrl(origin(), {client: "codex", project: book.name}), {method: "POST", headers: {"content-type": "application/json", accept: "application/json, text/event-stream", ...headers}, body: JSON.stringify(initialize)});
    /** 旧协议的原始请求，不先 initialize；`session` 是 `Mcp-Session-Id`，不给就不带这个头。 */
    const legacy = (client: string, message: Record<string, unknown>, options: {readonly session?: string; readonly signal?: AbortSignal} = {}) => fetch(mcpUrl(origin(), {client, project: book.name}), {
        method: "POST",
        ...(options.signal === undefined ? {} : {signal: options.signal}),
        headers: {"content-type": "application/json", accept: "application/json, text/event-stream", "mcp-protocol-version": "2025-11-25", ...(options.session === undefined ? {} : {"mcp-session-id": options.session})},
        body: JSON.stringify({jsonrpc: "2.0", ...message}),
    });
    const writeCall = (id: number, path: string, content: string) => ({id, method: "tools/call", params: {name: "write", arguments: {path, content}}});
    /** 读完事件流，交回应答里的工具结果。 */
    async function resultOf(response: Response): Promise<CallToolResult> {
        const messages = (await response.text()).split("\n").flatMap((line) => line.startsWith("data: ") ? [JSON.parse(line.slice(6)) as {result?: CallToolResult}] : []);
        const found = messages.find((message) => message.result !== undefined);
        if (found?.result === undefined) throw new Error(`没有结果：${JSON.stringify(messages)}`);
        return found.result;
    }

    test("网页发不进来：带 Origin 的一律 403，应用自己的页面与 null 也是；不带的照常", async () => {
        for (const value of [origin(), "https://evil.example", "null"]) expect((await post({origin: value})).status, value).toBe(403);
        expect((await post({})).status).toBe(200);
    });

    test("带着认不出的凭据得 401，不当成普通连接", async () => {
        const response = await post({authorization: "Bearer x"});
        expect(response.status).toBe(401);
        expect(await response.json()).toMatchObject({code: "credential-invalid"});
    });

    test("正文不是 JSON：类型不对得 415，写坏了得 JSON-RPC 的解析错误；过大得 413", async () => {
        const send = (contentType: string, body: string) => fetch(mcpUrl(origin(), {client: "codex"}), {method: "POST", headers: {"content-type": contentType, accept: "application/json, text/event-stream"}, body});
        expect((await send("text/plain", "hi")).status).toBe(415);
        expect(await (await send("application/json", "{不是 JSON")).json()).toMatchObject({jsonrpc: "2.0", error: {code: -32700}});
        expect((await send("application/json", " ".repeat(17 * 1024 * 1024))).status).toBe(413);
    });

    test("同一个请求原样发两次是两次调用：两次都等批准、都写入，不当成重发", async () => {
        for (const round of ["第一次", "第二次"]) {
            const pending = legacy("raw-twice", writeCall(11, "project://twice.md", "同样\n"), {session: "s-twice"});
            await answer("allow");
            const result = await resultOf(await pending);
            expect(result.isError ?? false, `${round}：${JSON.stringify(result)}`).toBe(false);
        }
    }, 30_000);

    test("旧协议的取消没带 Mcp-Session-Id：不取消任何调用；带了的只取消同一个头下的那次", async () => {
        const controller = new AbortController();
        const bare = legacy("raw-bare", writeCall(9, "project://bare.md", "无头\n"), {signal: controller.signal});
        await cards(1);
        const headed = legacy("raw-headed", writeCall(9, "project://headed.md", "有头\n"), {session: "s-cancel", signal: controller.signal});
        await cards(2);
        const cancel = {method: "notifications/cancelled", params: {requestId: 9}};
        expect((await legacy("raw-bare", cancel)).ok).toBe(true);
        expect((await legacy("raw-headed", cancel, {session: "s-cancel"})).ok).toBe(true);
        // 没带头的那次若被取消，会先于带头的那次撤下，剩下的就不是它。
        const [left] = await cards(1);
        expect(left!.client).toBe("raw-bare");
        await answer("deny");
        expect(codeOf(await resultOf(await bare))).toBe("user-denied");
        controller.abort();
        await headed.catch(() => undefined);
        expect(await Bun.file(join(book.path, "headed.md")).exists()).toBe(false);
    }, 30_000);

    test("GET 得 405；别的路径得 404", async () => {
        expect((await fetch(mcpUrl(origin()))).status).toBe(405);
        expect((await fetch(`${origin()}/api/nbook.mcp-server/other`)).status).toBe(404);
    });

    test("等批准时响应头与保活照发，不带进度标识也一样：Node 的客户端等不到响应头，满 5 分钟就断开", async () => {
        const controller = new AbortController();
        // 两代一起等：响应头跟着第一条保活（15 秒）出去。
        await Promise.all(["2025-11-25", "2026-07-28"].map(async (version) => {
            // 新协议的请求自带版本与客户端信息，不先 initialize。
            const meta = version === "2026-07-28" ? {_meta: {"io.modelcontextprotocol/protocolVersion": version, "io.modelcontextprotocol/clientInfo": {name: "raw", version: "1"}, "io.modelcontextprotocol/clientCapabilities": {}}} : {};
            const response = await fetch(mcpUrl(origin(), {client: "raw", project: book.name}), {method: "POST", signal: controller.signal, headers: {"content-type": "application/json", accept: "application/json, text/event-stream", "mcp-protocol-version": version, "mcp-method": "tools/call", "mcp-name": "write"}, body: JSON.stringify({jsonrpc: "2.0", id: 7, method: "tools/call", params: {name: "write", arguments: {path: "project://header.md", content: "x\n"}, ...meta}})});
            expect(response.status, version).toBe(200);
            expect(response.headers.get("content-type"), version).toContain("text/event-stream");
            const first = await response.body!.getReader().read();
            expect(first.done, version).toBe(false);
        }));
        await cards(2);
        controller.abort();
        await cards(0);
    }, 60_000);
});

describe("总开关关着", () => {
    const setSwitch = async (on: boolean): Promise<void> => {
        const file = join(stateRoot, "settings.json");
        const current = JSON.parse(await readFile(file, "utf8")) as Record<string, unknown>;
        await writeFile(file, JSON.stringify({...current, "nbook.agent/externalCalls": on}));
    };
    const probe = async (client: Client): Promise<string | null> => codeOf(await call(client, "read", {path: "project://cover.png"}));

    test("工具照样列出、guide 照常交回；调用得 external-disabled，请用户在设置里打开，不出卡", async () => {
        const client = await connect("新协议");
        await setSwitch(false);
        try {
            await waitUntil("开关生效", async () => await probe(client) === "external-disabled");
            const names = (await client.listTools()).tools.map((tool) => tool.name);
            for (const name of ["guide", "read", "write"]) expect(names, name).toContain(name);
            const guide = await call(client, "guide");
            expect(codeOf(guide)).toBeNull();
            expect(textOf(guide)).toContain("# 写作");
            const refused = await call(client, "write", {path: "project://switched-off.md", content: "x\n"});
            expect(codeOf(refused)).toBe("external-disabled");
            expect(textOf(refused)).toContain("settings");
            expect(await approvals().list({})).toMatchObject({ok: true, value: {items: []}});
        } finally {
            await setSwitch(true);
            await waitUntil("开关恢复", async () => await probe(client) === null);
        }
    }, 30_000);
});

describe("入口不在", () => {
    test("没有 nbook.mcp-server 时得 404", async () => {
        const root = join(tmp, "without-mcp");
        await mkdir(root, {recursive: true});
        await writeFile(join(root, "settings.json"), JSON.stringify({"nbook.network/catalogAutoUpdate": false, "nbook.agent/externalApprovalMode": "ask"}));
        const other = await startClaimedServer({
            config: {host: "127.0.0.1", port: 0, stateRoot: root, logDirectory: join(root, "logs"), webRoot: null, stopStdin: false, rpcPort: 0, shiftPorts: false, allowedOrigins: [], restartSupervised: false, restarted: false, projects: PROJECT_LIMIT_DEFAULTS},
            plugins: (context) => manifestServerPlugins(context).filter((plugin) => plugin.id !== "nbook.mcp-server"),
            process: new EventEmitter(),
            writeFatal: () => undefined,
        });
        try {
            await other.ready;
            const response = await fetch(mcpUrl(new URL(other.url!).origin, {client: "codex"}), {method: "POST", headers: {"content-type": "application/json", accept: "application/json, text/event-stream"}, body: "{}"});
            expect(response.status).toBe(404);
        } finally {
            other.requestStop("test");
            await other.stopped;
        }
    }, 60_000);
});

describe("应用重启", () => {
    test("同一个客户端接着调用，不用重连；还是同一个外部会话，记住的批准已经清掉", async () => {
        const client = await connect("旧协议", {client: "restart"});
        const file = join(book.path, "restart.md");
        const first = call(client, "write", {path: "project://restart.md", content: "一\n"});
        await answer("allow-session");
        expect((await first).isError ?? false).toBe(false);
        expect((await call(client, "write", {path: "project://restart.md", content: "二\n"})).isError ?? false).toBe(false);

        // 停止时在等批准的调用当场以 agent-stopping 结束，不拖到排空的上限。
        const waiting = call(await connect("旧协议", {client: "stopping"}), "write", {path: "project://stopping.md", content: "x\n"});
        await cards(1);
        const port = Number(new URL(origin()).port);
        await stop();
        expect(codeOf(await waiting)).toBe("agent-stopping");
        server = await start(port);
        expect(textOf(await call(client, "read", {path: "project://restart.md"}))).toContain("二");
        const again = call(client, "write", {path: "project://restart.md", content: "三\n"});
        expect((await answer("allow")).client).toBe("restart");
        await again;
        expect(await readFile(file, "utf8")).toBe("三\n");
    }, 60_000);
});
