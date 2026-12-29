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

import type {ChatEvent, ChatFailureCode, RuntimePick} from "../../shared/external-chats";
import {installFakeCodex} from "../../testing/fake-codex/install";
import type {FakeCodex} from "../../testing/fake-codex/install";
import {ExternalChats, IDLE_MS, STOP_WAIT_MS} from "./chats";
import {answer, usageOf} from "./codex";
import {locateCodex} from "./process";

let root = "";
let clock: ManualClock;
let codex: FakeCodex;
let chats: ExternalChats;
let endpoint: string | null = null;
let executable = "";
let defaults: RuntimePick = {model: null, effort: null};
let personas: ReadonlyMap<string, string> = new Map();
let codexModelOverrides: Readonly<Record<string, {readonly enabled?: boolean; readonly defaultEffort?: string}>> = {};
let mcp: ReturnType<typeof Bun.serve>;
const reports: string[] = [];

const open = (): Promise<ExternalChats> => ExternalChats.open({
    root: join(root, "chats"),
    clock,
    env: process.env,
    executable: () => executable,
    defaults: () => defaults,
    modelOverrides: () => codexModelOverrides,
    endpoint: () => endpoint,
    toolTimeoutSeconds: 360,
    projectNames: async () => new Map([["p1", "长夜"]]),
    projectPath: async (project) => (project === "p1" ? join(root, "book") : null),
    cancelApprovals: () => undefined,
    persona: async (botId) => personas.get(botId) ?? null,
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
    defaults = {model: null, effort: null};
    codexModelOverrides = {};
    personas = new Map();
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
        const tokens = (await codex.requests("thread/start")).map(({params}) => {
            const servers = (params as {config: {mcp_servers: Record<string, {http_headers: {Authorization: string}}>}}).config.mcp_servers;
            expect(servers["neurobook"]).toBeUndefined();
            return servers["neurobook_chat"]!.http_headers.Authorization.slice("Bearer ".length);
        });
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
            expect(developerInstructions).not.toMatch(/不要提|不提|不写代码|不要写代码|不要运行/u);
            expect(developerInstructions).toContain("不要直接修改作品的 `.nbook/` 目录");
            expect(config).toMatchObject({"memories.use_memories": false, "memories.generate_memories": false});
        }
        // 每条线程都关一次记忆，在第一句话之前。
        expect((await codex.requests("thread/memoryMode/set")).map(({params}) => (params as {mode: string}).mode)).toEqual(["disabled", "disabled", "disabled", "disabled"]);
    }, 30_000);

    test("Bot 的对话每次开与续都带着此刻的人设；人设读不出时这句话不交给引擎；普通对话不带", async () => {
        personas = new Map([["lyra", "<persona>星璃</persona>"]]);
        const [bot, plain] = [await chats.create(null, undefined, "codex", {botId: "lyra"}), await chats.create(null)];
        await say(bot, "你好");
        await say(plain, "你好");
        await chats.stopAll();
        chats = await open();
        personas = new Map([["lyra", "<persona>改过的星璃</persona>"]]);
        await say(bot, "接着说");
        const instructions = [...await codex.requests("thread/start"), ...await codex.requests("thread/resume")].map(({params}) => String(params["developerInstructions"]));
        expect(instructions.map((text) => /<persona>.*<\/persona>/u.exec(text)?.[0] ?? null)).toEqual(["<persona>星璃</persona>", null, "<persona>改过的星璃</persona>"]);
        expect((await codex.requests("thread/memoryMode/set")).every(({params}) => params["mode"] === "disabled")).toBe(true);

        const turns = (await codex.requests("turn/start")).length;
        personas = new Map();
        expect(await say(bot, "还在吗")).toMatchObject({outcome: "failed", failure: {code: "persona-unavailable"}});
        expect(await codex.requests("turn/start")).toHaveLength(turns);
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
        expect(await chats.prepare()).toMatchObject({ok: false, failure: {code: "invalid-path"}});
        expect(await say(chat, "你好")).toMatchObject({outcome: "failed", failure: {code: "invalid-path"}});
        executable = codex.executable;
        await codex.behave({loggedOut: true});
        expect(await chats.prepare()).toMatchObject({ok: false, failure: {code: "not-logged-in"}});
        expect(await say(chat, "你好")).toMatchObject({failure: {code: "not-logged-in"}});
        expect(await codex.requests("thread/start")).toEqual([]);
        await codex.behave({delayMs: 1});
        expect(await chats.prepare()).toMatchObject({ok: true, catalog: {configured: {model: null}}});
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

/** 每一轮交给 Codex 的模型与思考等级，按先后。 */
const handed = async (): Promise<unknown[]> => (await codex.requests("turn/start")).map(({params}) => [params["model"], params["effort"]]);

describe("模型与思考等级", () => {
    test("先看这场选的，再看设置的默认、Codex 自己的配置、清单的缺省项；用不了的跳过，不支持思考等级的不带", async () => {
        const chat = await chats.create(null);
        await say(chat, "清单缺省");
        await codex.behave({delayMs: 1, configuredModel: "fake-quick", configuredEffort: "low"});
        await chats.stopAll();
        chats = await open();
        await say(await chats.create(null), "Codex 的配置");
        defaults = {model: "fake-large", effort: "xhigh"};
        await say(await chats.create(null), "设置的默认");
        await say(await chats.create(null, {model: "fake-quick", effort: null}), "这场选的：默认的等级它没有，落到 Codex 配置的那一档");
        await say(await chats.create(null, {model: "没有这个", effort: "没有这档"}), "清单里没有的");
        await say(await chats.create(null, {model: "fake-small", effort: "high"}), "没有思考等级");
        expect(await handed()).toEqual([["fake-large", "medium"], ["fake-quick", "low"], ["fake-large", "xhigh"], ["fake-quick", "low"], ["fake-large", "xhigh"], ["fake-small", undefined]]);
    }, 40_000);

    test("第一次说话就定下来，改默认只影响新对话；换了从下一轮起用，在跑时也能换，重启后还在", async () => {
        const chat = await chats.create(null);
        await say(chat, "你好");
        expect((await item(chat)).pick).toEqual({model: "fake-large", effort: "medium"});
        defaults = {model: "fake-quick", effort: "low"};
        await speaking(chat);
        expect(await chats.configure(chat, {model: "fake-large", effort: "high"})).toEqual({ok: true});
        await chats.stop(chat);
        await ended(chat, (await events(chat)).length - 1);
        await chats.stopAll();
        chats = await open();
        expect((await item(chat)).pick).toEqual({model: "fake-large", effort: "high"});
        await say(chat, "换好了");
        expect(await handed()).toEqual([["fake-large", "medium"], ["fake-large", "medium"], ["fake-large", "high"]]);
        expect((await events(chat)).filter((event) => event.type === "turn-started").map((event) => event.model)).toEqual(["fake-large", "fake-large", "fake-large"]);
        expect(await chats.configure("chat-没有", {model: null, effort: null})).toEqual({ok: false, code: "not-found"});
    }, 40_000);

    test("加这两项之前建的对话照样读得出、接着聊", async () => {
        const chat = await chats.create(null);
        await say(chat, "你好");
        await chats.stopAll();
        const file = join(root, "chats", chat, "header.json");
        const {model: _model, effort: _effort, ...old} = JSON.parse(await readFile(file, "utf8")) as Record<string, unknown>;
        await writeFile(file, JSON.stringify(old));
        chats = await open();
        expect((await item(chat)).pick).toEqual({model: null, effort: null});
        expect(await say(chat, "还在吗")).toMatchObject({outcome: "completed"});
    }, 30_000);

    test("逐模型开关与单模型默认思考档覆盖在后端真实生效；全部模型被关掉时报 model-unavailable", async () => {
        // 停用默认模型 fake-large，并将 fake-quick 的默认思考档改为 low
        codexModelOverrides = {
            "fake-large": {enabled: false},
            "fake-quick": {defaultEffort: "low"},
        };
        const first = await chats.create(null);
        expect(await say(first, "停用默认模型后自动切到下一可用模型")).toEqual({type: "turn-finished", outcome: "completed"});
        expect((await item(first)).pick).toEqual({model: "fake-quick", effort: "low"});

        // 重新启用 fake-large 并覆盖默认思考档为 xhigh
        codexModelOverrides = {
            "fake-large": {defaultEffort: "xhigh"},
        };
        const second = await chats.create(null);
        expect(await say(second, "应用思考档覆盖")).toEqual({type: "turn-finished", outcome: "completed"});
        expect((await item(second)).pick).toEqual({model: "fake-large", effort: "xhigh"});
        expect(await handed()).toEqual([
            ["fake-quick", "low"],
            ["fake-large", "xhigh"],
        ]);

        // 清单非空但所有模型均被用户停用时，返回 model-unavailable
        codexModelOverrides = {
            "fake-large": {enabled: false},
            "fake-quick": {enabled: false},
            "fake-small": {enabled: false},
        };
        const blocked = await chats.create(null);
        expect(await say(blocked, "全部停用")).toMatchObject({
            outcome: "failed",
            failure: {code: "model-unavailable"},
        });
    }, 30_000);

    test("官方登录并发去重与停机零孤儿：跨 locate 空档并发点击只起 1 个子进程，定位期间或登录途中停机均彻底收口", async () => {
        // 1. 并发触发 login()：跨 await locateCodex 合并为同一次运行，只拉起 1 个 codex login 子进程
        await codex.behave({delayMs: 1, loginHoldMs: 40});
        const [resA, resB] = await Promise.all([chats.login("codex"), chats.login("codex")]);
        expect(resA).toEqual({ok: true});
        expect(resB).toEqual({ok: true});
        expect(await codex.requests("cli:login")).toHaveLength(1);

        // 2. 在途登录进程遇到 stopAll()：立即终止子进程并收口，0 残留
        await codex.behave({delayMs: 1, loginHoldMs: 60_000});
        const inFlightLogin = chats.login("codex");
        await waitUntil("codex login 子进程已拉起", async () => (await codex.requests("cli:login")).length === 2 || null);
        const runningLoginPid = (await codex.requests("cli:login"))[1]!.pid;
        expect(alive(runningLoginPid)).toBe(true);
        await chats.stopAll();
        expect(alive(runningLoginPid)).toBe(false);
        expect(await inFlightLogin).toEqual({ok: false, failure: {code: "not-logged-in"}});

        // 3. login() 刚进入 await locateCodex 异步空档时立刻 stopAll()：locate 返回后重检 #stopping，绝不补起孤儿进程
        await codex.behave({delayMs: 1, loginHoldMs: 60_000});
        chats = await open();
        const racingLogin = chats.login("codex");
        const stopDuringLocate = chats.stopAll();
        const [raceOutcome] = await Promise.all([racingLogin, stopDuringLocate]);
        expect(raceOutcome).toEqual({ok: false, failure: {code: "start-failed"}});
        expect(await codex.requests("cli:login")).toHaveLength(2);
        chats = await open();
    }, 30_000);
});

describe("全貌与额度", () => {
    test("程序、版本、账号、翻完页的清单与额度窗口；窗口多长照 Codex 说的", async () => {
        expect(await chats.overview(false)).toEqual({
            executable: codex.executable,
            version: "0.166.0",
            failure: null,
            account: {kind: "chatgpt", email: "writer@example.com", plan: "plus"},
            catalog: {
                models: [
                    {id: "fake-large", name: "Fake Large", efforts: ["low", "medium", "high", "xhigh"], defaultEffort: "medium", isDefault: true},
                    {id: "fake-quick", name: "Fake Quick", efforts: ["low", "medium"], defaultEffort: "medium", isDefault: false},
                    {id: "fake-small", name: "Fake Small", efforts: [], defaultEffort: null, isDefault: false},
                ],
                configured: {model: null, effort: null},
            },
            usage: {state: "ready", limits: [{name: null, windows: [{minutes: 300, usedPercent: 100, resetsAt: 1_900_000_000_000}, {minutes: 10_080, usedPercent: 30, resetsAt: 1_900_500_000_000}]}]},
            at: clock.now(),
        });
    }, 30_000);

    test("额度取不到、账号没有套餐额度：各照实说，别的照常", async () => {
        await codex.behave({limitsFail: true});
        expect(await chats.overview(false)).toMatchObject({failure: null, account: {plan: "plus"}, usage: {state: "failed", detail: "failed to fetch codex rate limits"}});
        await codex.behave({apiKey: true});
        const asked = (await codex.requests("account/rateLimits/read")).length;
        expect(await chats.overview(false)).toMatchObject({failure: null, account: {kind: "api-key", email: null, plan: null}, usage: {state: "none"}});
        expect(await codex.requests("account/rateLimits/read")).toHaveLength(asked);
    }, 30_000);

    test("没登录时写得出版本；没找到时什么都没有；换了程序的位置，不等空闲就用新的", async () => {
        await codex.behave({loggedOut: true});
        expect(await chats.overview(false)).toMatchObject({executable: codex.executable, version: "0.166.0", failure: {code: "not-logged-in"}, account: null, usage: {state: "none"}});
        await codex.behave({});
        expect(await chats.overview(false)).toMatchObject({failure: null});
        executable = join(root, "没有这个");
        expect(await chats.overview(false)).toMatchObject({executable: null, version: null, failure: {code: "invalid-path"}});
    }, 30_000);

    test("自己填的位置只认能运行的文件；没填、哪儿也找不到才算没装", async () => {
        const plain = join(root, "notes.txt");
        await writeFile(plain, "不是程序");
        for (const path of [plain, root, "codex"]) expect(await locateCodex(path, process.env)).toEqual({executable: null, failure: "invalid-path"});
        expect(await locateCodex("", {PATH: root})).toEqual({executable: null, failure: "not-installed"});
        expect(await locateCodex(`  ${codex.executable} `, {})).toEqual({executable: codex.executable});
    });

    test("重新连接时重启 Codex；有对话在跑时不打断它", async () => {
        const chat = await chats.create(null);
        await chats.overview(false);
        await chats.overview(true);
        expect(await codex.pids()).toHaveLength(2);
        await speaking(chat);
        expect(await chats.overview(true)).toMatchObject({failure: null});
        expect(await codex.pids()).toHaveLength(2);
        expect((await item(chat)).running).toBe(true);
    }, 30_000);
});

test("额度的解析：个别模型另算的跟在主限额后面，缺字段的窗口不列，超界的收进 0 到 100", () => {
    const main = {limitId: "codex", primary: {usedPercent: 7, windowDurationMins: 43_200, resetsAt: 1}, secondary: null};
    const review = {limitId: "review", limitName: "Code Review", primary: {usedPercent: 130, windowDurationMins: null, resetsAt: null}, secondary: {windowDurationMins: 300}};
    expect(usageOf({rateLimits: main, rateLimitsByLimitId: {review, codex: main, empty: {}}})).toEqual({state: "ready", limits: [
        {name: null, windows: [{minutes: 43_200, usedPercent: 7, resetsAt: 1000}]},
        {name: "Code Review", windows: [{minutes: null, usedPercent: 100, resetsAt: null}]},
    ]});
    expect(usageOf({})).toEqual({state: "none"});
});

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

const TINY_PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64");

describe("发图、回图与主线加固回归", () => {
    test("Codex 发图：草稿暂存图提升进对话 media 目录，turn/start 传 localImage + text；自带 webSearch、fileChange 与 imageView 正确收口并快照回图；删除对话清空媒体", async () => {
        const {createHash} = await import("node:crypto");
        const {mkdir, stat} = await import("node:fs/promises");
        const hash = createHash("sha256").update(TINY_PNG).digest("hex");
        const draftScope = `draft-${crypto.randomUUID()}`;
        const stagingDir = join(root, "chats", ".staging", draftScope);
        await mkdir(stagingDir, {recursive: true});
        await writeFile(join(stagingDir, `${hash}.png`), TINY_PNG);

        const bookDir = join(root, "book");
        await mkdir(bookDir, {recursive: true});
        await writeFile(join(bookDir, "map.png"), TINY_PNG);

        const chat = await chats.create("p1");
        const rawText = `请看图并搜网页、改补丁、看本地图 map.png ![image #1](extchat-media://${draftScope}/${hash}.png)`;
        expect(await chats.send(chat, rawText, [{uri: `extchat-media://${draftScope}/${hash}.png`, name: "sketch.png"}])).toEqual({ok: true});
        const finished = await ended(chat);
        expect(finished).toEqual({type: "turn-finished", outcome: "completed"});

        // 草稿暂存目录已清除，对话 media 目录中落盘同一哈希文件。
        expect(await stat(stagingDir).catch(() => null)).toBeNull();
        const committedPath = join(root, "chats", chat, "media", `${hash}.png`);
        expect((await stat(committedPath)).isFile()).toBe(true);

        // turn/start 的 input 同时带有 text 与 localImage（绝不塞 detail: "low"）。
        const lastTurn = (await codex.requests("turn/start")).at(-1)!.params;
        expect(lastTurn["input"]).toEqual([
            {type: "text", text: "请看图并搜网页、改补丁、看本地图 map.png ", text_elements: []},
            {type: "localImage", path: committedPath},
        ]);

        const all = await events(chat);
        const userEvent = all.find((event) => event.type === "user")!;
        expect(userEvent).toMatchObject({
            type: "user",
            text: `请看图并搜网页、改补丁、看本地图 map.png ![image #1](extchat-media://${chat}/${hash}.png)`,
            attachments: [{uri: `extchat-media://${chat}/${hash}.png`, name: "sketch.png", mime: "image/png", width: 1, height: 1}],
        });
        expect((await assistant(chat)).at(-1)).toContain(`[收到本地图片 1 张:${String(TINY_PNG.byteLength)}B]`);

        // webSearch 无 status 字段也按成功收口；fileChange 合成可解析的补丁；原生 imageView 仅展示路径与成功状态，绝不凭未授权路径自动读本机文件。
        type ToolStarted = Extract<ChatEvent, {type: "tool-started"}>;
        const searchTool = all.find((event): event is ToolStarted => event.type === "tool-started" && event.name === "web_search")!;
        expect(all.find((event) => event.type === "tool-finished" && event.item === searchTool.item)).toMatchObject({ok: true});
        const patchTool = all.find((event): event is ToolStarted => event.type === "tool-started" && event.name === "apply_patch")!;
        expect((patchTool.args as {patch?: string}).patch).toContain("*** Update File: chapter.md");
        const viewTool = all.find((event): event is ToolStarted => event.type === "tool-started" && event.name === "view_image")!;
        expect(viewTool.args).toEqual({path: join(bookDir, "map.png")});
        const viewFinished = all.find((event) => event.type === "tool-finished" && event.item === viewTool.item)!;
        expect(viewFinished).toMatchObject({ok: true});
        expect((viewFinished as {images?: unknown}).images).toBeUndefined();

        // 所选模型不支持看图时，发图直接以 image-unsupported 收口。
        await codex.behave({delayMs: 1, textOnlySmall: true});
        await chats.overview(true);
        await chats.configure(chat, {model: "fake-small", effort: null});
        const beforeUnsupported = (await events(chat)).length;
        expect(await chats.send(chat, `再发图 ![image #1](extchat-media://${chat}/${hash}.png)`)).toEqual({ok: true});
        expect(await ended(chat, beforeUnsupported)).toMatchObject({type: "turn-finished", outcome: "failed", failure: {code: "image-unsupported"}});

        // 删除对话连带清空其 media 目录。
        expect(await chats.remove(chat)).toEqual({ok: true});
        expect(await stat(join(root, "chats", chat)).catch(() => null)).toBeNull();
    }, 40_000);

    test("停止超时后立刻续聊：先退订旧线程并换新凭据，旧轮迟到的增量与完成通知绝不串入新轮", async () => {
        await codex.behave({delayMs: 1, ignoreInterrupt: true, lateFinishAfterUnsubscribe: true});
        const chat = await chats.create(null);
        await speaking(chat);
        const firstToken = ((await codex.requests("thread/start"))[0]!.params as {config: {mcp_servers: {neurobook_chat: {http_headers: {Authorization: string}}}}}).config.mcp_servers.neurobook_chat.http_headers.Authorization.slice("Bearer ".length);

        await chats.stop(chat);
        await waitUntil("中断已发出", async () => (await codex.requests("turn/interrupt")).length > 0 || null);
        clock.advance(STOP_WAIT_MS);
        expect(await ended(chat)).toMatchObject({outcome: "stopped"});
        expect(chats.credential(firstToken)).toBeNull();

        await codex.behave({delayMs: 1, lateFinishAfterUnsubscribe: true});
        expect(await say(chat, "新一轮")).toEqual({type: "turn-finished", outcome: "completed"});
        expect((await codex.requests("thread/unsubscribe")).length).toBe(1);
        expect((await codex.requests("thread/resume")).length).toBe(1);
        const allText = (await events(chat)).flatMap((event) => (event.type === "text" ? [event.delta] : event.type === "assistant" ? [event.text] : [])).join("");
        expect(allText).not.toContain("旧轮迟到残影");
    }, 30_000);

    test("stdout EOF 与成帧失控而子进程未退出时均立即按中断收口；turn/start 返回前抢先到达的首个增量不丢失；thread/closed 后下一轮自动重开", async () => {
        const {PassThrough} = await import("node:stream");
        const {CodexRpc} = await import("./rpc");
        const fakeStdin = new PassThrough();
        const fakeStdout = new PassThrough();
        let closedCount = 0;
        const directRpc = new CodexRpc({
            stdin: fakeStdin,
            stdout: fakeStdout,
            clock,
            onNotification: () => undefined,
            onRequest: () => ({}),
            onClose: () => {
                closedCount += 1;
            },
        });
        const pendingCall = directRpc.request("turn/start", {}, null);
        fakeStdout.end();
        await expect(pendingCall).rejects.toMatchObject({reason: "closed"});
        expect(closedCount).toBe(1);

        const chat = await chats.create(null);
        await codex.behave({delayMs: 1, stdoutCloseWithoutExit: true});
        expect(await say(chat, "断流不退")).toEqual({type: "turn-finished", outcome: "interrupted"});

        await codex.behave({delayMs: 1, earlyDeltaBeforeTurnStartResponse: true, emitThreadClosed: true});
        expect(await say(chat, "抢先增量")).toEqual({type: "turn-finished", outcome: "completed"});
        expect((await assistant(chat)).at(-1)).toMatch(/^抢先第 \d+ 句：好的。$/u);

        await codex.behave({delayMs: 1});
        const resumesBefore = (await codex.requests("thread/resume")).length;
        expect(await say(chat, "线程关过也能续")).toEqual({type: "turn-finished", outcome: "completed"});
        expect((await codex.requests("thread/resume")).length).toBe(resumesBefore + 1);
    }, 40_000);

    test("重启恢复幂等：events.jsonl 末尾已是 turn-finished 而 header 残留 running 时不重复补写 interrupted；model/list 分页半途失败不冲掉既有选择；model/rerouted 更新本轮模型", async () => {
        const chat = await chats.create(null, {model: "fake-small", effort: null});
        await codex.behave({delayMs: 1, modelListSecondPageFails: true, rerouteModelTo: "fake-large-rerouted"});
        expect(await say(chat, "分页失败与路由改派")).toEqual({type: "turn-finished", outcome: "completed"});
        // 第 2 页（含 fake-small）拉取失败时，对话显式选的 fake-small 不会被误判为不可用而改掉，且 model/rerouted 会记进 turn-started。
        expect((await codex.requests("turn/start")).at(-1)!.params["model"]).toBe("fake-small");
        expect((await events(chat)).filter((event) => event.type === "turn-started").map((event) => event.model)).toContain("fake-large-rerouted");

        const beforeRestart = await events(chat);
        await chats.stopAll();
        const headerPath = join(root, "chats", chat, "header.json");
        const header = JSON.parse(await readFile(headerPath, "utf8")) as Record<string, unknown>;
        await writeFile(headerPath, JSON.stringify({...header, running: true}));
        await codex.behave({delayMs: 1});
        chats = await open();
        expect(await events(chat)).toEqual(beforeRestart);
        expect(await item(chat)).toMatchObject({running: false, outcome: "completed"});
    }, 40_000);

    test("作品目录搬迁与损坏门禁：搬迁后自动在新目录重开线程，目录身份异常时报 project-unavailable 而不静默退回主目录", async () => {
        let state: {kind: "bound"; path: string} | {kind: "unavailable"; detail: string} = {kind: "bound", path: join(root, "book-v1")};
        await chats.stopAll();
        chats = await ExternalChats.open({
            root: join(root, "chats"),
            clock,
            env: process.env,
            executable: () => executable,
            defaults: () => defaults,
            endpoint: () => endpoint,
            toolTimeoutSeconds: 360,
            projectNames: async () => new Map([["p1", "长夜"]]),
            resolveProject: async (project) => (project === "p1" ? state : {kind: "unregistered"}),
            cancelApprovals: () => undefined,
            waiting: () => false,
            report: (code) => void reports.push(code),
        });
        const chat = await chats.create("p1");
        expect(await say(chat, "第一处目录")).toEqual({type: "turn-finished", outcome: "completed"});
        state = {kind: "bound", path: join(root, "book-v2")};
        expect(await say(chat, "搬家之后")).toEqual({type: "turn-finished", outcome: "completed"});
        expect((await codex.requests("thread/resume")).at(-1)!.params["cwd"]).toBe(join(root, "book-v2"));

        state = {kind: "unavailable", detail: "project root missing"};
        expect(await say(chat, "目录丢了")).toEqual({type: "turn-finished", outcome: "failed", failure: {code: "project-unavailable", detail: "project root missing"}});
    }, 40_000);

    test("S1、S2 与 S3 硬回归：超大像素 PNG 解压炸弹在全量解码前拦截；cleanupStaging 仅删已提交暂存文件而不误删同域未发文件；Codex 退订失败且并入已退役 turnId 时立即报错收口不挂死", async () => {
        const {createHash} = await import("node:crypto");
        const {mkdir, stat} = await import("node:fs/promises");
        const {deflateSync} = await import("node:zlib");
        const {MAX_IMAGE_PIXELS, saveImageBytes} = await import("./media");

        // 1. S1：构造文件头合法且 metadata() 能读出 25000×25000（6.25 亿像素 > MAX_IMAGE_PIXELS）的小体积 PNG 炸弹，验证解码前即被拒。
        const crc32 = (buf: Uint8Array): number => {
            let crc = 0xffffffff;
            for (const byte of buf) {
                crc ^= byte;
                for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
            }
            return (crc ^ 0xffffffff) >>> 0;
        };
        const pngChunk = (type: string, data: Uint8Array): Buffer => {
            const typeBuf = Buffer.from(type, "ascii");
            const lenBuf = Buffer.alloc(4);
            lenBuf.writeUInt32BE(data.byteLength, 0);
            const body = Buffer.concat([typeBuf, data]);
            const crcBuf = Buffer.alloc(4);
            crcBuf.writeUInt32BE(crc32(body), 0);
            return Buffer.concat([lenBuf, body, crcBuf]);
        };
        const makeHeaderPng = (w: number, h: number): Buffer => {
            const ihdr = Buffer.alloc(13);
            ihdr.writeUInt32BE(w, 0);
            ihdr.writeUInt32BE(h, 4);
            ihdr[8] = 8;
            ihdr[9] = 6;
            return Buffer.concat([
                Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
                pngChunk("IHDR", ihdr),
                pngChunk("IDAT", deflateSync(Buffer.alloc(16))),
                pngChunk("IEND", Buffer.alloc(0)),
            ]);
        };
        // 10000×5000 = 5000 万像素：能通过 Bun.Image.metadata()，但超过 MAX_IMAGE_PIXELS（4000 万），在全量像素解码前直接被拒；25000×25000 同样被拒。
        const fiftyMpPng = makeHeaderPng(10_000, 5_000);
        expect(fiftyMpPng.byteLength).toBeLessThan(256);
        const bombMeta = await new Bun.Image(fiftyMpPng).metadata();
        expect(bombMeta.width * bombMeta.height).toBeGreaterThan(MAX_IMAGE_PIXELS);
        expect(await saveImageBytes(join(root, "bomb-check"), fiftyMpPng)).toEqual({ok: false, code: "invalid-image"});
        expect(await saveImageBytes(join(root, "bomb-check"), makeHeaderPng(25_000, 25_000))).toEqual({ok: false, code: "invalid-image"});

        // 2. S2：同一 draftScope 中暂存两张不同图片，仅发送第 1 张时第 2 张未发送暂存文件完好保留。
        const secondIhDr = Buffer.alloc(13);
        secondIhDr.writeUInt32BE(2, 0);
        secondIhDr.writeUInt32BE(1, 4);
        secondIhDr[8] = 8;
        secondIhDr[9] = 6;
        const secondPng = Buffer.concat([
            Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
            pngChunk("IHDR", secondIhDr),
            pngChunk("IDAT", deflateSync(Buffer.from([0, 255, 0, 0, 255, 0, 255, 0, 255]))),
            pngChunk("IEND", Buffer.alloc(0)),
        ]);
        const sharedDraft = `draft-${crypto.randomUUID()}`;
        const sharedDir = join(root, "chats", ".staging", sharedDraft);
        await mkdir(sharedDir, {recursive: true});
        const hash1 = createHash("sha256").update(TINY_PNG).digest("hex");
        const hash2 = createHash("sha256").update(secondPng).digest("hex");
        await writeFile(join(sharedDir, `${hash1}.png`), TINY_PNG);
        await writeFile(join(sharedDir, `${hash2}.png`), secondPng);

        const chat = await chats.create(null);
        expect(await chats.send(chat, `只发第一张 ![image #1](extchat-media://${sharedDraft}/${hash1}.png)`)).toEqual({ok: true});
        expect(await ended(chat)).toEqual({type: "turn-finished", outcome: "completed"});
        expect(await stat(join(sharedDir, `${hash1}.png`)).catch(() => null)).toBeNull();
        expect((await stat(join(sharedDir, `${hash2}.png`))).isFile()).toBe(true);

        // 3. S3：停止超时后若 thread/unsubscribe 失败且 turn/start 返回仍在跑的已退役 turnId，立即报错收口而不永久挂死在 running。
        await codex.behave({delayMs: 1, ignoreInterrupt: true, steerIntoRetiredTurn: true});
        const beforeSlow = (await events(chat)).length;
        await speaking(chat);
        await chats.stop(chat);
        await waitUntil("turn/interrupt 已发出", async () => (await codex.requests("turn/interrupt")).length > 0 || null);
        clock.advance(STOP_WAIT_MS);
        expect(await ended(chat, beforeSlow)).toEqual({type: "turn-finished", outcome: "stopped"});

        expect(await say(chat, "撞上未退旧轮")).toMatchObject({type: "turn-finished", outcome: "failed", failure: {code: "failed"}});
        expect((await item(chat)).running).toBe(false);
    }, 40_000);
});
