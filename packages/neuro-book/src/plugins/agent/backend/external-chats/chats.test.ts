/**
 * 外部对话的一轮、进程与记录（docs/specs/agent/external-sessions.md 输出 1、3 到 11、14、17，状态与转换，失败与恢复）：真的起子进程（假的
 * `codex app-server`），时钟由用例推进。经真实服务端、真实工具与审批的整条路见 `../../external-chats.test.ts`。
 */

import {afterEach, beforeEach, describe, expect, test} from "bun:test";
import {appendFile, readFile, rm, writeFile} from "node:fs/promises";
import {homedir} from "node:os";
import {join} from "node:path";

import {systemClock} from "@notnotype/nb-runtime/lifecycle";
import {ManualClock} from "@notnotype/nb-runtime/lifecycle/testing";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {createMcpEndpoint} from "nbook/plugins/mcp-server/backend/handler";

import type {ChatEvent, ChatFailureCode} from "../../shared/external-chats";
import {installFakeCodex} from "../../testing/fake-codex/install";
import type {FakeCodex} from "../../testing/fake-codex/install";
import {ExternalChats, IDLE_MS, STOP_WAIT_MS} from "./chats";
import {answer} from "./codex";

let root = "";
let clock: ManualClock;
let codex: FakeCodex;
let chats: ExternalChats;
let endpoint: string | null = null;
let executable = "";
let mcp: ReturnType<typeof Bun.serve>;
const reports: string[] = [];

const open = (): Promise<ExternalChats> => ExternalChats.open({
    root: join(root, "chats"),
    clock,
    env: process.env,
    executable: () => executable,
    endpoint: () => endpoint,
    toolTimeoutSeconds: 360,
    projectNames: async () => new Map([["p1", "长夜"]]),
    projectPath: async (project) => (project === "p1" ? join(root, "book") : null),
    cancelApprovals: () => undefined,
    waiting: () => false,
    report: (code) => void reports.push(code),
});

beforeEach(async () => {
    root = await createTestTmpRoot("neuro-book-external-chats", "unit");
    clock = new ManualClock();
    clock.advance(1_000);
    codex = await installFakeCodex(join(root, "codex"), process.execPath);
    await codex.behave({delayMs: 1});
    executable = codex.executable;
    // 真的 MCP 入口，凭据由被测的对话服务认；工具不在这一层测。
    const handle = createMcpEndpoint({clock: systemClock, report: () => undefined, agent: {
        project: async () => null,
        tools: async () => [],
        guide: async () => ({project: null, rules: [], guide: {work: "", writing: ""}}),
        chat: (credential) => chats.credential(credential),
        call: async () => ({status: "ok", text: ""}),
    }});
    mcp = Bun.serve({port: 0, hostname: "127.0.0.1", fetch: handle});
    endpoint = mcp.url.href;
    reports.length = 0;
    chats = await open();
});
afterEach(async () => {
    await chats.stopAll();
    await mcp.stop(true);
    await rm(root, {recursive: true, force: true});
});

const events = async (chat: string): Promise<ChatEvent[]> => {
    const read = await chats.read(chat, 0);
    if (!read.ok) throw new Error(read.code);
    return read.items.map((item) => item.event);
};
const item = async (chat: string) => (await chats.list()).find((one) => one.id === chat)!;
type Finished = Extract<ChatEvent, {type: "turn-finished"}>;

/** 发一句，等这一轮收口。 */
async function say(chat: string, text: string): Promise<Finished> {
    const before = (await events(chat)).length;
    expect(await chats.send(chat, text)).toEqual({ok: true});
    return ended(chat, before);
}
const ended = (chat: string, before = 0): Promise<Finished> => waitUntil("这一轮收口", async () => (await item(chat)).running ? null : (await events(chat)).slice(before).find((event) => event.type === "turn-finished") ?? null, {timeoutMs: 20_000});
const assistant = async (chat: string): Promise<string[]> => (await events(chat)).flatMap((event) => (event.type === "assistant" ? [event.text] : []));
const alive = (pid: number): boolean => {
    try {
        process.kill(pid, 0);
        return true;
    } catch {
        return false;
    }
};
const gone = (pid: number): Promise<true> => waitUntil("Codex 进程结束", () => (alive(pid) ? null : true), {timeoutMs: 20_000});
/** 说了一半、停在那里的一轮。 */
async function speaking(chat: string): Promise<void> {
    expect(await chats.send(chat, "慢慢说")).toEqual({ok: true});
    await waitUntil("说了半句", async () => {
        clock.advance(100);
        return (await events(chat)).some((event) => event.type === "text") || null;
    }, {timeoutMs: 20_000});
}

describe("一轮", () => {
    test("先记用户的话再记回复；增量拼起来就是全文；没有标题时取第一行；多线程共用一个进程", async () => {
        const [first, second] = [await chats.create("p1"), await chats.create(null)];
        expect(await say(first, `${"长".repeat(45)}\n第二行`)).toEqual({type: "turn-finished", outcome: "completed"});
        await say(second, "你好");
        const all = await events(first);
        expect(all[0]).toMatchObject({type: "user"});
        const full = all.find((event) => event.type === "assistant")!;
        expect(all.flatMap((event) => (event.type === "text" ? [event.delta] : [])).join("")).toBe(full.type === "assistant" ? full.text : "?");
        expect(await item(first)).toMatchObject({title: `${"长".repeat(40)}…`, project: {id: "p1", name: "长夜"}, running: false, outcome: "completed", unread: true});
        expect(await item(second)).toMatchObject({title: "你好", project: null});
        expect(await codex.pids()).toHaveLength(1);
    }, 30_000);

    test("每次开线程先关掉它的记忆再交话；凭据只在线程配置里，每场一个", async () => {
        const [first, second] = [await chats.create(null), await chats.create(null)];
        await say(first, "你好");
        await say(second, "你好");
        const order = (await codex.requests()).map((request) => request.method).filter((method) => method.startsWith("thread/") || method.startsWith("turn/"));
        expect(order).toEqual(["thread/start", "thread/memoryMode/set", "turn/start", "thread/start", "thread/memoryMode/set", "turn/start"]);
        for (const request of await codex.requests("thread/memoryMode/set")) expect(request.params["mode"]).toBe("disabled");
        const tokens = (await codex.requests("thread/start")).map(({params}) => (params as {config: {mcp_servers: {neurobook: {http_headers: {Authorization: string}}}}}).config.mcp_servers.neurobook.http_headers.Authorization.slice("Bearer ".length));
        expect(tokens.map((token) => chats.credential(token)?.id)).toEqual([first, second]);
        expect(chats.credential("猜的")).toBeNull();
        expect(await chats.remove(first)).toEqual({ok: true});
        expect(chats.credential(tokens[0]!)).toBeNull();
    }, 30_000);

    test("子代理线程的回复与它的一轮结束都不进来", async () => {
        const chat = await chats.create(null);
        await say(chat, "派个子代理");
        expect(await assistant(chat)).toEqual(["第 1 句：好的。"]);
        expect((await events(chat)).filter((event) => event.type === "turn-finished")).toHaveLength(1);
    }, 30_000);

    test("线程不设沙箱、从不询问；绑了作品时在作品目录里，没有绑或作品不在了时在用户主目录；续上时同样；记忆照旧隔离", async () => {
        const [bound, free, moved] = [await chats.create("p1"), await chats.create(null), await chats.create("gone")];
        for (const chat of [bound, free, moved]) await say(chat, "你好");
        await chats.stopAll();
        chats = await open();
        await say(bound, "接着说");
        const opened = [...await codex.requests("thread/start"), ...await codex.requests("thread/resume")].map(({params}) => params as {cwd: string; sandbox: string; approvalPolicy: string; developerInstructions: string; config: Record<string, unknown>});
        expect(opened.map(({cwd, sandbox, approvalPolicy}) => ({cwd, sandbox, approvalPolicy}))).toEqual([join(root, "book"), homedir(), homedir(), join(root, "book")].map((cwd) => ({cwd, sandbox: "danger-full-access", approvalPolicy: "never"})));
        for (const {developerInstructions, config} of opened) {
            expect(developerInstructions).not.toMatch(/不要|不提|不写代码/u);
            expect(config).toMatchObject({"memories.use_memories": false, "memories.generate_memories": false});
        }
        // 每条线程都关一次记忆，在第一句话之前。
        expect((await codex.requests("thread/memoryMode/set")).map(({params}) => (params as {mode: string}).mode)).toEqual(["disabled", "disabled", "disabled", "disabled"]);
    }, 30_000);

    test("Codex 来问命令、补丁时都同意；要用户填写的问不了，回拒绝；认不出的不冒充同意", () => {
        expect(answer("item/commandExecution/requestApproval")).toEqual({decision: "accept"});
        expect(answer("item/fileChange/requestApproval")).toEqual({decision: "accept"});
        expect(answer("execCommandApproval")).toEqual({decision: "approved"});
        expect(answer("applyPatchApproval")).toEqual({decision: "approved"});
        expect(answer("mcpServer/elicitation/request")).toMatchObject({action: "decline"});
        expect(() => answer("item/tool/unknown")).toThrow();
    });

    test("自带的命令来问时直接同意，工具卡写成功；思考留全文", async () => {
        const chat = await chats.create(null);
        await say(chat, "想一想再跑命令");
        expect((await codex.requests()).find((request) => request.method.startsWith("reply:ask-"))?.params).toEqual({decision: "accept"});
        const all = await events(chat);
        expect(all.find((event) => event.type === "tool-started")).toMatchObject({name: "shell", args: {command: "ls"}});
        expect(all.find((event) => event.type === "tool-finished")).toMatchObject({ok: true});
        expect(all.find((event) => event.type === "thought")).toMatchObject({text: "先看看这一章在讲什么。"});
    }, 30_000);

    test("在跑时再发、归档、删除得 running；归档的再发得 archived", async () => {
        const chat = await chats.create(null);
        await speaking(chat);
        for (const result of [await chats.send(chat, "又一句"), await chats.archive(chat, true), await chats.remove(chat)]) expect(result).toEqual({ok: false, code: "running"});
        await chats.stop(chat);
        await ended(chat);
        expect(await chats.archive(chat, true)).toEqual({ok: true});
        expect(await chats.send(chat, "又一句")).toEqual({ok: false, code: "archived"});
    }, 30_000);
});

describe("停止与中断", () => {
    test("停止：半截回复留着，结局是已停止", async () => {
        const chat = await chats.create(null);
        await speaking(chat);
        expect(await chats.stop(chat)).toEqual({ok: true});
        expect(await ended(chat)).toEqual({type: "turn-finished", outcome: "stopped"});
        expect((await events(chat)).some((event) => event.type === "text" && event.delta === "先说半句，")).toBe(true);
    }, 30_000);

    test("Codex 不理中断：满 10 秒按已停止记下，之后照常能聊", async () => {
        await codex.behave({delayMs: 1, ignoreInterrupt: true});
        const chat = await chats.create(null);
        await speaking(chat);
        await chats.stop(chat);
        await waitUntil("中断已经发出", async () => (await codex.requests("turn/interrupt")).length > 0 || null);
        clock.advance(STOP_WAIT_MS - 1);
        expect((await item(chat)).running).toBe(true);
        clock.advance(1);
        expect(await ended(chat)).toMatchObject({outcome: "stopped"});
        expect(await say(chat, "接着说")).toMatchObject({outcome: "completed"});
    }, 30_000);

    test("进程崩溃：已到的留着，标中断；再发一句续上原来的线程", async () => {
        const chat = await chats.create(null);
        expect(await say(chat, "崩溃")).toEqual({type: "turn-finished", outcome: "interrupted"});
        expect(await assistant(chat)).toEqual(["我刚说到一半"]);
        expect(await say(chat, "还在吗")).toMatchObject({outcome: "completed"});
        expect((await assistant(chat)).at(-1)).toBe("第 2 句：好的。");
        expect((await codex.requests("thread/resume")).length).toBe(1);
        expect((await codex.requests("thread/memoryMode/set")).length).toBe(2);
    }, 30_000);

    test("应用停止：在跑的记成中断，Codex 进程结束", async () => {
        const chat = await chats.create(null);
        await speaking(chat);
        await chats.stopAll();
        for (const pid of await codex.pids()) await gone(pid);
        chats = await open();
        expect(await item(chat)).toMatchObject({running: false, outcome: "interrupted"});
    }, 30_000);

    test("上次运行死在一轮中间：启动时补记中断，写了一半的行丢掉，之前的记录一字不差", async () => {
        const chat = await chats.create(null);
        await say(chat, "你好");
        const before = await events(chat);
        await chats.stopAll();
        const directory = join(root, "chats", chat);
        const header = JSON.parse(await readFile(join(directory, "header.json"), "utf8")) as Record<string, unknown>;
        await writeFile(join(directory, "header.json"), JSON.stringify({...header, running: true}));
        await appendFile(join(directory, "events.jsonl"), `{"at":1,"event":{"type":"te`);
        chats = await open();
        expect(await events(chat)).toEqual([...before, {type: "turn-finished", outcome: "interrupted"}]);
        expect(reports).toContain("external-chat-truncated");
    }, 30_000);

    test("空闲满 10 分钟关掉 Codex；在跑时不关；再发话续上", async () => {
        const [chat, other] = [await chats.create(null), await chats.create(null)];
        await say(chat, "你好");
        await speaking(other);
        const [pid] = await codex.pids();
        clock.advance(IDLE_MS);
        expect(await codex.pids()).toEqual([pid!]);
        expect(alive(pid!)).toBe(true);
        await chats.stop(other);
        await ended(other);
        await waitUntil("排上了空闲计时", () => {
            clock.advance(IDLE_MS);
            return alive(pid!) ? null : true;
        }, {timeoutMs: 20_000});
        expect(await say(chat, "我回来了")).toMatchObject({outcome: "completed"});
        expect((await assistant(chat)).at(-1)).toBe("第 2 句：好的。");
    }, 40_000);
});

describe("失败各有说法", () => {
    test.each([["额度用完", "usage-limit"], ["模型没了", "model-unavailable"], ["断网", "network"], ["登录过期", "not-logged-in"], ["奇怪的错", "failed"]] as ReadonlyArray<readonly [string, ChatFailureCode]>)("%s → %s", async (text, code) => {
        const chat = await chats.create(null);
        const finished = await say(chat, text);
        expect(finished).toMatchObject({outcome: "failed", failure: {code}});
        // 只有已经用满的窗口算数。
        if (code === "usage-limit") expect(finished.failure?.resetsAt).toBe(1_900_000_000_000);
        // 直接再发一句就是重试。
        expect(await say(chat, "再来")).toMatchObject({outcome: "completed"});
    }, 30_000);

    test("找不到 Codex、没登录：prepare 与发话说同一个原因；没登录时不建线程，登录后重试就好", async () => {
        const chat = await chats.create(null);
        executable = join(root, "没有这个");
        expect(await chats.prepare()).toMatchObject({ok: false, failure: {code: "not-installed"}});
        expect(await say(chat, "你好")).toMatchObject({outcome: "failed", failure: {code: "not-installed"}});
        executable = codex.executable;
        await codex.behave({loggedOut: true});
        expect(await chats.prepare()).toMatchObject({ok: false, failure: {code: "not-logged-in"}});
        expect(await say(chat, "你好")).toMatchObject({failure: {code: "not-logged-in"}});
        expect(await codex.requests("thread/start")).toEqual([]);
        await codex.behave({delayMs: 1});
        expect(await chats.prepare()).toEqual({ok: true, model: "fake-large"});
        expect(await say(chat, "你好")).toMatchObject({outcome: "completed"});
        // 进程开着时在终端里退出了登录：不拿启动那会儿的结果作数。
        await codex.behave({loggedOut: true});
        expect(await chats.prepare()).toMatchObject({ok: false, failure: {code: "not-logged-in"}});
    }, 30_000);

    test("程序不是 Codex：start-failed", async () => {
        executable = process.execPath;
        expect(await chats.prepare()).toMatchObject({ok: false, failure: {code: "start-failed"}});
    }, 30_000);

    test("记忆关不掉就不发话", async () => {
        await codex.behave({memoryModeFails: true});
        const chat = await chats.create(null);
        expect(await say(chat, "你好")).toMatchObject({failure: {code: "memory-not-isolated"}});
        expect(await codex.requests("turn/start")).toEqual([]);
    }, 30_000);

    test("NeuroBook 的工具接不上就不开线程", async () => {
        const chat = await chats.create(null);
        endpoint = "http://127.0.0.1:9/mcp";
        expect(await say(chat, "你好")).toMatchObject({failure: {code: "tools-unavailable"}});
        endpoint = mcp.url.href;
        expect(await say(chat, "你好")).toMatchObject({outcome: "completed"});
    }, 30_000);

    test("线程在 Codex 那边没了：thread-gone，记录还在", async () => {
        const chat = await chats.create(null);
        await say(chat, "你好");
        await chats.stopAll();
        await rm(join(root, "codex", "threads"), {recursive: true});
        chats = await open();
        expect(await say(chat, "还在吗")).toMatchObject({failure: {code: "thread-gone"}});
        expect(await assistant(chat)).toEqual(["第 1 句：好的。"]);
    }, 30_000);
});

test("模型：配置里的在清单里就用它，否则用清单的缺省项", async () => {
    await codex.behave({configuredModel: "fake-small"});
    expect(await chats.prepare()).toEqual({ok: true, model: "fake-small"});
    await chats.stopAll();
    chats = await open();
    await codex.behave({configuredModel: "没有这个"});
    expect(await chats.prepare()).toEqual({ok: true, model: "fake-large"});
}, 30_000);

test("订阅只收之后的，与分页读回的按编号接得上；看到哪里只进不退", async () => {
    const chat = await chats.create(null);
    await say(chat, "你好");
    const heard: number[] = [];
    const stop = chats.onLog(chat, (one) => void heard.push(one.seq));
    const have = (await events(chat)).length;
    await say(chat, "再说");
    stop();
    const total = (await events(chat)).length;
    expect(heard).toEqual(Array.from({length: total - have}, (_, index) => have + index + 1));
    const rest = await chats.read(chat, have);
    expect(rest.ok && rest.items.map((one) => one.seq)).toEqual(heard);

    expect((await item(chat)).unread).toBe(true);
    await chats.seen(chat, total);
    expect((await item(chat)).unread).toBe(false);
    await chats.seen(chat, 1);
    expect((await item(chat)).unread).toBe(false);
    await say(chat, "三");
    expect((await item(chat)).unread).toBe(true);
}, 30_000);
