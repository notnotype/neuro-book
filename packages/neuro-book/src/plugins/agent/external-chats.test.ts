/**
 * 外部对话经整条产品路径（docs/specs/agent/external-sessions.md 验收 1 到 5、9、11）：按产品清单起真实的服务端，窗口经真实的 RPC 端口发话与
 * 应答审批，假的 `codex app-server` 带着凭据真的经 HTTP 调 MCP 入口，改的是盘上真的文件。
 */

import {afterAll, afterEach, beforeAll, expect, test} from "bun:test";
import {EventEmitter} from "node:events";
import {mkdir, readFile, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {externalApprovalsContract} from "nbook/plugins/agent/shared/external-approvals";
import type {ExternalApprovalItem} from "nbook/plugins/agent/shared/external-approvals";
import {externalChatsContract} from "nbook/plugins/agent/shared/external-chats";
import type {ChatEvent, ChatItem} from "nbook/plugins/agent/shared/external-chats";
import {PROJECT_LIMIT_DEFAULTS} from "nbook/server/config";
import {manifestServerPlugins} from "nbook/server/plugins";
import {createProjectRegistry} from "nbook/server/projects/registry";
import type {RunningServer} from "nbook/server/start";
import {startClaimedServer} from "nbook/server/testing/claimed-server";
import {openTestWindow} from "nbook/server/testing/window-client";
import type {TestWindowClient} from "nbook/server/testing/window-client";
import {RUNNING_WORK_PATH} from "nbook/shared/running-work";

import {installFakeAgy} from "./testing/fake-agy/install";
import type {FakeAgy} from "./testing/fake-agy/install";
import {installFakeCodex} from "./testing/fake-codex/install";
import type {FakeCodex} from "./testing/fake-codex/install";

let tmp = "";
let stateRoot = "";
let server: RunningServer;
let page: TestWindowClient;
let codex: FakeCodex;
let agy: FakeAgy;
let windows = 0;
let book = {path: "", id: "", name: ""};

const start = async (): Promise<void> => {
    server = await startClaimedServer({
        config: {host: "127.0.0.1", port: 0, stateRoot, logDirectory: join(stateRoot, "logs"), webRoot: null, stopStdin: false, rpcPort: 0, shiftPorts: false, allowedOrigins: [], restartSupervised: false, restarted: false, projects: PROJECT_LIMIT_DEFAULTS},
        plugins: (context) => manifestServerPlugins(context),
        process: new EventEmitter(),
        writeFatal: () => undefined,
    });
    await server.ready;
    windows += 1;
    page = await openTestWindow(`${new URL(server.url!).origin}/`, `writer-${String(windows)}`);
};
const stop = async (): Promise<void> => {
    server.requestStop("test");
    expect(await server.stopped).toMatchObject({exitCode: 0});
    page.close();
};

beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-external-chats", "server");
    stateRoot = join(tmp, "state");
    const directory = join(tmp, "Book");
    await mkdir(join(directory, "manuscripts.binder"), {recursive: true});
    await writeFile(join(directory, "manuscripts.binder", "binder.xml"), `<binder><chapter id="1"/></binder>`);
    await mkdir(stateRoot, {recursive: true});
    [codex, agy] = await Promise.all([
        installFakeCodex(join(tmp, "codex"), process.execPath),
        installFakeAgy(join(tmp, "agy"), process.execPath),
    ]);
    await writeFile(join(stateRoot, "settings.json"), JSON.stringify({
        "nbook.network/catalogAutoUpdate": false,
        "nbook.agent/externalApprovalMode": "ask",
        "nbook.agent/codexPath": codex.executable,
        "nbook.agent/antigravityPath": agy.executable,
    }));
    const registered = await createProjectRegistry({stateRoot, cwd: tmp, home: join(tmp, "home")}).register(directory);
    if (!registered.ok) throw new Error(registered.detail);
    book = {path: registered.project.path, id: registered.project.id, name: registered.project.name};
    await start();
}, 60_000);
afterEach(async () => {
    await Promise.all([codex.behave({}), agy.behave({})]);
});
afterAll(async () => {
    await stop();
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
}, 60_000);

const chats = () => page.remote.use(externalChatsContract);
const approvals = () => page.remote.use(externalApprovalsContract);
async function create(runtime?: "codex" | "antigravity"): Promise<string> {
    const created = await chats().create({project: book.name, ...(runtime === undefined ? {} : {runtime})});
    if (!created.ok) throw new Error(created.code);
    return created.value.chat;
}
async function events(chat: string): Promise<ChatEvent[]> {
    const read = await chats().read({chat, after: 0});
    if (!read.ok) throw new Error(read.code);
    return read.value.items.map((item) => item.event);
}
async function item(chat: string): Promise<ChatItem> {
    const listed = await chats().list({});
    if (!listed.ok) throw new Error(listed.code);
    return listed.value.items.find((one) => one.id === chat)!;
}
const send = async (chat: string, text: string): Promise<void> => {
    expect(await chats().send({chat, text})).toMatchObject({ok: true});
};
const idle = (chat: string): Promise<ChatItem> => waitUntil("这一轮收口", async () => {
    const one = await item(chat);
    return one.running ? null : one;
}, {timeoutMs: 20_000});
const card = (): Promise<ExternalApprovalItem> => waitUntil("一张审批卡", async () => {
    const listed = await approvals().list({});
    return listed.ok && listed.value.items.length === 1 ? listed.value.items[0]! : null;
}, {timeoutMs: 20_000});
const answer = async (id: string, decision: "allow" | "allow-session" | "deny", note?: string): Promise<void> => {
    expect(await approvals().resolve({id, decision, ...(note === undefined ? {} : {note})})).toMatchObject({ok: true});
};
async function chapter(name: string): Promise<string> {
    const file = join(book.path, name);
    await writeFile(file, "林小满推开门。\n");
    return file;
}

test("读正文、改正文：审批卡认得是哪场对话的哪个条目，批准前文件不变；工具调用与结果都是同一个条目", async () => {
    const file = await chapter("one.md");
    const chat = await create();
    await send(chat, "读 one.md 再改 one.md：推开门→推开了窗");
    const pending = await card();
    expect(pending).toMatchObject({client: "Codex", tool: "nbook.agent.edit-replace", project: {id: book.id}, chat: {id: chat}});
    expect(await item(chat)).toMatchObject({running: true, waiting: true});
    const work = await (await fetch(new URL(RUNNING_WORK_PATH, server.url!))).json() as {items: unknown[]};
    expect(JSON.stringify(work.items)).toContain("读 one.md");
    const preview = await approvals().preview({id: pending.id});
    expect(JSON.stringify(preview)).toContain("推开了窗");
    expect(await readFile(file, "utf8")).toBe("林小满推开门。\n");
    await answer(pending.id, "allow");
    expect(await idle(chat)).toMatchObject({waiting: false, outcome: "completed"});
    expect(await readFile(file, "utf8")).toBe("林小满推开了窗。\n");

    const all = await events(chat);
    const entry = pending.chat!.item!;
    expect(all.find((event) => event.type === "tool-started" && event.item === entry)).toMatchObject({name: "edit"});
    expect(all.find((event) => event.type === "tool-called" && event.item === entry)).toMatchObject({tool: "nbook.agent.edit-replace"});
    expect(all.find((event) => event.type === "approval")).toMatchObject({item: entry, outcome: "allowed"});
    expect(all.find((event) => event.type === "tool-result" && event.item === entry)).toMatchObject({ok: true});
    expect(all.some((event) => event.type === "tool-result" && event.text.includes("林小满推开门"))).toBe(true);
}, 60_000);

test("拒绝并写附言：文件不变，Codex 收到附言，记录里有这次拒绝", async () => {
    const file = await chapter("deny.md");
    const chat = await create();
    await send(chat, "改 deny.md：推开门→推开了窗");
    await answer((await card()).id, "deny", "别动这一句");
    await idle(chat);
    expect(await readFile(file, "utf8")).toBe("林小满推开门。\n");
    const all = await events(chat);
    expect(all.find((event) => event.type === "approval")).toMatchObject({outcome: "denied", note: "别动这一句"});
    expect(all.find((event) => event.type === "tool-result")).toMatchObject({ok: false, code: "user-denied"});
    expect(all.find((event) => event.type === "assistant")).toMatchObject({text: expect.stringContaining("别动这一句")});
}, 60_000);

test("本会话都批准只对这一场有效：同一本书的另一场照问", async () => {
    await chapter("scope.md");
    const [first, second] = [await create(), await create()];
    await send(first, "改 scope.md：推开门→推开了窗");
    await answer((await card()).id, "allow-session");
    await idle(first);
    await send(first, "改 scope.md：推开了窗→关上了窗");
    await idle(first);
    await send(second, "改 scope.md：关上了窗→推开门");
    const pending = await card();
    expect(pending.chat?.id).toBe(second);
    await answer(pending.id, "deny");
    await idle(second);
    expect(await readFile(join(book.path, "scope.md"), "utf8")).toBe("林小满关上了窗。\n");
}, 60_000);

test("审批在等时停止：Codex 不理中断，卡也撤下；文件不变，结局是已停止", async () => {
    await codex.behave({ignoreInterrupt: true});
    const file = await chapter("stop.md");
    const chat = await create();
    await send(chat, "改 stop.md：推开门→推开了窗");
    await card();
    expect(await chats().stop({chat})).toMatchObject({ok: true});
    expect(await idle(chat)).toMatchObject({outcome: "stopped", waiting: false});
    expect(await approvals().list({})).toMatchObject({ok: true, value: {items: []}});
    expect(await readFile(file, "utf8")).toBe("林小满推开门。\n");
    expect((await events(chat)).find((event) => event.type === "approval")).toMatchObject({outcome: "cancelled"});
}, 60_000);

test("改名、归档、删除；绑不上没登记的作品", async () => {
    const chat = await create();
    expect(await chats().rename({chat, title: "  "})).toMatchObject({ok: false, code: "invalid-title"});
    expect(await chats().rename({chat, title: " 第一章 "})).toMatchObject({ok: true});
    expect(await chats().archive({chat, archived: true})).toMatchObject({ok: true});
    expect(await item(chat)).toMatchObject({title: "第一章", archived: true});
    expect(await chats().remove({chat})).toMatchObject({ok: true});
    expect(await item(chat)).toBeUndefined();
    expect(await chats().send({chat, text: "在吗"})).toMatchObject({ok: false, code: "not-found"});
    expect(await chats().create({project: "没有这本"})).toMatchObject({ok: false, code: "project-not-found"});
}, 60_000);

test("重启应用：记录一字不差，接着聊的是原来的线程；停止后没有残留的 Codex 进程", async () => {
    const chat = await create();
    await send(chat, "你好");
    await idle(chat);
    const before = await events(chat);
    await stop();
    for (const pid of await codex.pids()) expect(() => process.kill(pid, 0)).toThrow();
    await start();
    expect(await events(chat)).toEqual(before);
    await send(chat, "还记得吗");
    expect(await idle(chat)).toMatchObject({outcome: "completed"});
    expect((await events(chat)).findLast((event) => event.type === "assistant")).toMatchObject({text: "第 2 句：好的。"});
}, 60_000);

for (const runtime of ["codex", "antigravity"] as const) {
    test(`Bot 的外部对话（${runtime}）：人设与常驻记忆进系统说明，bot:// 读写到它自己的目录，免问与审批同内置对话`, async () => {
        const home = join(stateRoot, "bots", "lyra");
        await waitUntil("缺省 Bot 建好", async () => await readFile(join(home, "persona.md"), "utf8").catch(() => null), {timeoutMs: 20_000});
        await writeFile(join(home, "persona.md"), "你叫星璃，说话像海风。\n");
        await mkdir(join(home, "memory"), {recursive: true});
        await writeFile(join(home, "memory", "habit.md"), "---\nalwaysLoad: true\n---\n作者每晚九点动笔。\n");
        await writeFile(join(home, "memory", "cold.md"), "这一份不常驻。\n");

        const created = await chats().create({project: null, runtime, botId: "lyra", caller: "main-lyra"});
        if (!created.ok) throw new Error(created.code);
        const chat = created.value.chat;
        expect(await item(chat)).toMatchObject({botId: "lyra", caller: "main-lyra", project: null});
        // 写自己的记忆不问，改人设要问：与 Bot 的内置对话同一套规则。
        await send(chat, "读 bot://memory/habit.md 再改 bot://memory/habit.md：九点→十点");
        expect(await idle(chat)).toMatchObject({outcome: "completed"});
        expect(await readFile(join(home, "memory", "habit.md"), "utf8")).toContain("每晚十点动笔");
        await send(chat, "读 bot://persona.md 再改 bot://persona.md：海风→晚风");
        const pending = await card();
        expect(pending).toMatchObject({tool: "nbook.agent.edit-replace", chat: {id: chat}});
        expect(JSON.stringify(await approvals().preview({id: pending.id}))).toContain("晚风");
        expect(await readFile(join(home, "persona.md"), "utf8")).toContain("海风");
        await answer(pending.id, "allow");
        expect(await idle(chat)).toMatchObject({outcome: "completed"});
        expect(await readFile(join(home, "persona.md"), "utf8")).toContain("晚风");

        const instructions = runtime === "codex"
            ? String((await codex.requests("thread/start")).at(-1)!.params["developerInstructions"])
            : (await agy.requests("session/new")).at(-1)!.params["_meta"] as {antigravity: {systemPrompt: {append: string}}};
        const text = typeof instructions === "string" ? instructions : instructions.antigravity.systemPrompt.append;
        expect(text).toContain("你叫星璃，说话像海风。");
        expect(text).toContain("作者每晚九点动笔。");
        expect(text).not.toContain("这一份不常驻");
    }, 60_000);
}

test("没有这个 Bot 时建不了；普通对话认不出 bot://", async () => {
    expect(await chats().create({project: null, botId: "nobody"})).toMatchObject({ok: false, code: "bot-not-found"});
    const chat = await create();
    await send(chat, "读 bot://persona.md");
    await idle(chat);
    expect((await events(chat)).find((event) => event.type === "tool-result")).toMatchObject({ok: false});
}, 60_000);

test("Antigravity ACP 经 call_mcp_tool（无 _meta.callId）读正文与改正文：审批卡标 Antigravity 并配对同一条目，重启后续聊且停止后无残留进程", async () => {
    const file = await chapter("agy-one.md");
    const chat = await create("antigravity");
    await send(chat, "读 agy-one.md 再改 agy-one.md：推开门→走出了门");
    const pending = await card();
    expect(pending).toMatchObject({client: "Antigravity", tool: "nbook.agent.edit-replace", project: {id: book.id}, chat: {id: chat}});
    expect(pending.chat?.item).toEqual(expect.any(String));
    expect(await readFile(file, "utf8")).toBe("林小满推开门。\n");
    await answer(pending.id, "allow");
    expect(await idle(chat)).toMatchObject({runtime: "antigravity", waiting: false, outcome: "completed"});
    expect(await readFile(file, "utf8")).toBe("林小满走出了门。\n");

    const all = await events(chat);
    const entry = pending.chat!.item!;
    expect(all.find((event) => event.type === "tool-started" && event.item === entry)).toMatchObject({name: "edit"});
    expect(all.find((event) => event.type === "tool-called" && event.item === entry)).toMatchObject({tool: "nbook.agent.edit-replace"});
    expect(all.find((event) => event.type === "approval" && event.item === entry)).toMatchObject({outcome: "allowed"});
    expect(all.find((event) => event.type === "tool-result" && event.item === entry)).toMatchObject({ok: true});
    // NeuroBook MCP 已经写下 tool-result 的条目不再重复写 tool-finished。
    expect(all.some((event) => event.type === "tool-finished" && event.item === entry)).toBe(false);

    await stop();
    for (const pid of await agy.pids()) expect(() => process.kill(pid, 0)).toThrow();
    await start();
    await send(chat, "接着聊");
    expect(await idle(chat)).toMatchObject({outcome: "completed"});
    expect((await events(chat)).findLast((event) => event.type === "assistant")).toMatchObject({text: "第 2 句：好的。"});
}, 60_000);

test("全栈图片上传、跨站拦截、双引擎发图与 MCP read 读图回显快照：HTTP 媒体路由只认受控图，删除对话后 404", async () => {
    const tinyPng = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64");
    await writeFile(join(book.path, "scene.png"), tinyPng);
    const origin = new URL(server.url!).origin;
    const draftScope = `draft-${crypto.randomUUID()}`;

    // 跨站上传与非图片格式均被拒绝。
    const crossSiteRes = await fetch(`${origin}/api/nbook.agent/external-chats/attachments/${draftScope}`, {
        method: "POST",
        headers: {"Content-Type": "image/png", "Sec-Fetch-Site": "cross-site"},
        body: tinyPng,
    });
    expect(crossSiteRes.status).toBe(403);

    const badMimeRes = await fetch(`${origin}/api/nbook.agent/external-chats/attachments/${draftScope}`, {
        method: "POST",
        headers: {"Content-Type": "text/plain"},
        body: Buffer.from("not an image"),
    });
    expect(badMimeRes.status).toBe(415);

    // 合规 PNG 上传到草稿暂存域并可在发话前预览。
    const uploadRes = await fetch(`${origin}/api/nbook.agent/external-chats/attachments/${draftScope}`, {
        method: "POST",
        headers: {"Content-Type": "image/png", "X-Attachment-Name": encodeURIComponent("storyboard.png")},
        body: tinyPng,
    });
    expect(uploadRes.status).toBe(200);
    const uploaded = await uploadRes.json() as {uri: string; mime: string; width: number; height: number; name: string};
    expect(uploaded).toMatchObject({mime: "image/png", width: 1, height: 1, name: "storyboard.png"});
    expect(uploaded.uri).toMatch(new RegExp(`^extchat-media://${draftScope}/[0-9a-f]{64}\\.png$`, "u"));

    // 发话给 Codex，同时让 Codex 经真实 MCP read 工具读取作品里的 scene.png！
    const chat = await create("codex");
    const promptText = `读 scene.png 并对照草图 ![image #1](${uploaded.uri})`;
    expect(await chats().send({chat, text: promptText, attachments: [uploaded]})).toMatchObject({ok: true});
    expect(await idle(chat)).toMatchObject({outcome: "completed"});

    // 草稿暂存图已被搬迁清空（草稿路由 404），对话路由 200 返回原图字节。
    const filePart = uploaded.uri.slice(uploaded.uri.lastIndexOf("/") + 1);
    expect((await fetch(`${origin}/api/nbook.agent/external-chats/media/${draftScope}/${filePart}`)).status).toBe(404);
    const chatMediaRes = await fetch(`${origin}/api/nbook.agent/external-chats/media/${chat}/${filePart}`);
    expect(chatMediaRes.status).toBe(200);
    expect(Buffer.from(await chatMediaRes.arrayBuffer()).equals(tinyPng)).toBe(true);

    // MCP read 工具结果带上了受控图片快照（read 工具归一化为 WebP/PNG 快照落盘，events.jsonl 不含裸 base64，前端卡片可直接按 URI 回显）。
    const all = await events(chat);
    const readResult = all.find((event): event is Extract<typeof all[number], {type: "tool-result"}> => event.type === "tool-result" && event.ok)!;
    expect(readResult.images).toHaveLength(1);
    const toolImg = readResult.images![0]!;
    expect(toolImg.mime).toMatch(/^image\/(?:png|webp)$/u);
    expect(toolImg.uri).toMatch(new RegExp(`^extchat-media://${chat}/[0-9a-f]{64}\\.(?:png|webp)$`, "u"));
    const toolImgFile = toolImg.uri.slice(toolImg.uri.lastIndexOf("/") + 1);
    expect((await fetch(`${origin}/api/nbook.agent/external-chats/media/${chat}/${toolImgFile}`)).status).toBe(200);
    expect((await events(chat)).findLast((event) => event.type === "assistant")).toMatchObject({
        text: expect.stringContaining(`[收到本地图片 1 张:${String(tinyPng.byteLength)}B]`),
    });

    // 删除对话后用户图片与工具回图快照路由均立即 404。
    expect(await chats().remove({chat})).toMatchObject({ok: true});
    expect((await fetch(`${origin}/api/nbook.agent/external-chats/media/${chat}/${filePart}`)).status).toBe(404);
    expect((await fetch(`${origin}/api/nbook.agent/external-chats/media/${chat}/${toolImgFile}`)).status).toBe(404);
}, 60_000);
