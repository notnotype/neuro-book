/**
 * 聊到一半换模型（docs/specs/agent/external-sessions.md“换模型接着聊”）的服务端：真实服务端与会话日志、本机的模型端点、假的
 * `codex app-server` 与 `agy`，窗口经真实远程调用。断言日志、盘上的记录与引擎真的收到的东西。
 */

import {afterAll, afterEach, beforeAll, beforeEach, describe, expect, test} from "bun:test";
import {EventEmitter} from "node:events";
import {mkdir, readdir, readFile, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import type {LogEvent} from "@notnotype/nb-harness/kernel/contracts";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {PROJECT_LIMIT_DEFAULTS} from "nbook/server/config";
import {manifestServerPlugins} from "nbook/server/plugins";
import {createProjectRegistry} from "nbook/server/projects/registry";
import type {RunningServer} from "nbook/server/start";
import {startClaimedServer} from "nbook/server/testing/claimed-server";
import {openTestWindow} from "nbook/server/testing/window-client";
import type {TestWindowClient} from "nbook/server/testing/window-client";

import {botsContract} from "../bots/shared/contracts";
import {userSettingsContract} from "../settings/shared/contracts";
import {MAIN_PROFILE} from "./shared/contracts";
import {activeChain, externalChatsContract} from "./shared/external-chats";
import type {ChatItem} from "./shared/external-chats";
import {modelSwitchContract} from "./shared/model-switch";
import type {SwitchModel, SwitchStage} from "./shared/model-switch";
import {agentSessionsContract} from "./shared/remote";
import {fakeEndpoint, localModelSettings} from "./testing/endpoint";
import type {FakeEndpoint} from "./testing/endpoint";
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
let endpoint: FakeEndpoint;
let project = "";
let windows = 0;

const start = async (): Promise<void> => {
    server = await startClaimedServer({
        config: {host: "127.0.0.1", port: 0, stateRoot, logDirectory: join(stateRoot, "logs"), webRoot: null, stopStdin: false, rpcPort: 0, shiftPorts: false, allowedOrigins: [], restartSupervised: false, restarted: false, projects: PROJECT_LIMIT_DEFAULTS},
        plugins: (context) => manifestServerPlugins(context),
        process: new EventEmitter(),
        writeFatal: () => undefined,
    });
    await server.ready;
    windows += 1;
    page = await openTestWindow(`${new URL(server.url!).origin}/`, `switch-${String(windows)}`);
};
const stop = async (): Promise<void> => {
    server.requestStop("test");
    expect(await server.stopped).toMatchObject({exitCode: 0});
    page.close();
};

beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-model-switch", "server");
    stateRoot = join(tmp, "state");
    const directory = join(tmp, "Book");
    await mkdir(join(directory, "manuscripts.binder"), {recursive: true});
    await writeFile(join(directory, "manuscripts.binder", "binder.xml"), `<binder><chapter id="1"/></binder>`);
    await writeFile(join(directory, "chapter.md"), "林小满推开门。\n");
    await mkdir(stateRoot, {recursive: true});
    endpoint = fakeEndpoint();
    [codex, agy] = await Promise.all([installFakeCodex(join(tmp, "codex"), process.execPath), installFakeAgy(join(tmp, "agy"), process.execPath)]);
    await writeFile(join(stateRoot, "settings.json"), JSON.stringify({
        "nbook.network/catalogAutoUpdate": false,
        "nbook.agent/externalApprovalMode": "ask",
        "nbook.agent/codexPath": codex.executable,
        "nbook.agent/antigravityPath": agy.executable,
        ...localModelSettings(endpoint.baseUrl),
    }));
    const registered = await createProjectRegistry({stateRoot, cwd: tmp, home: join(tmp, "home")}).register(directory);
    if (!registered.ok) throw new Error(registered.detail);
    project = registered.project.id;
    await start();
}, 60_000);
beforeEach(async () => {
    await Promise.all([codex.behave({delayMs: 1}), agy.behave({delayMs: 1})]);
});
afterEach(() => {
    endpoint.reset();
});
afterAll(async () => {
    await stop();
    endpoint.stop();
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
}, 60_000);

const CODEX: SwitchModel = {key: "external:codex/fake-large", name: "Fake Large"};
const AGY: SwitchModel = {key: "external:antigravity/", name: "Antigravity"};
const LOCAL: SwitchModel = {key: "local/m", name: "M"};

function ok<T>(result: {readonly ok: boolean; readonly value?: T; readonly code?: string}): T {
    if (!result.ok) throw new Error(`remote call failed: ${JSON.stringify(result)}`);
    return result.value as T;
}
const sessions = () => page.remote.use(agentSessionsContract);
const chats = () => page.remote.use(externalChatsContract);
const switches = () => page.remote.use(modelSwitchContract);
const cid = (): string => crypto.randomUUID();

async function newSession(): Promise<string> {
    return ok(await sessions().create({profile: MAIN_PROFILE, project})).sessionId;
}
const ids = async (sessionId: string): Promise<string[]> => (await path(sessionId)).map(({id}) => id);
const path = async (sessionId: string): Promise<LogEvent[]> => ok(await sessions().path({sessionId})).items.flatMap((item) => (item.kind === "event" ? [item.event as LogEvent] : []));
const resting = (sessionId: string) => waitUntil("会话空闲", async () => ok(await sessions().snapshot({sessionId})).status.state === "idle" || null, {timeoutMs: 20_000});
const runs = async (sessionId: string): Promise<number> => (await path(sessionId)).filter(({type}) => type === "runEnded").length;
/** 说一句、等它答完。回复按会话的第一句取：同一个会话里先后几句排在同一条队列上。 */
async function tell(sessionId: string, text: string, reply: string): Promise<void> {
    const before = await runs(sessionId);
    const events = await path(sessionId);
    const first = events.find(({type}) => type === "input");
    endpoint.scriptFor(first === undefined ? text : (first.data as {text: string}).text.slice(0, 20), reply);
    ok(await sessions().send({sessionId, commandId: cid(), input: {text}}));
    await waitUntil("内置答完", async () => await runs(sessionId) > before || null, {timeoutMs: 20_000});
    await resting(sessionId);
}
/** 写要点的那次请求的开头。 */
const SUMMARY = "下面是要写成摘要的对话";
const items = async (): Promise<readonly ChatItem[]> => ok(await chats().list({})).items;
const chain = async (sessionId: string): Promise<ChatItem[]> => activeChain(await items(), sessionId);
async function say(chat: string, text: string): Promise<void> {
    ok(await chats().send({chat, text}));
    await waitUntil("外部说完", async () => (await items()).find(({id}) => id === chat)?.running === false || null, {timeoutMs: 20_000});
}
const change = async (caller: string, from: SwitchModel, to: SwitchModel, signal?: AbortSignal) => {
    const result = await switches().run({caller, from, to}, signal === undefined ? {} : {signal});
    if (!result.ok) return {ok: false as const, code: result.code};
    return result.value;
};
/** 换到外部，交回新的那一场。 */
async function moved(caller: string, from: SwitchModel, to: SwitchModel): Promise<string> {
    const result = await change(caller, from, to);
    if (!result.ok || !("chat" in result) || result.chat === null) throw new Error(`the switch did not go through: ${JSON.stringify(result)}`);
    return result.chat;
}
/** 像用户在设置里改一项。 */
async function setting(key: string, value: unknown): Promise<void> {
    windows += 1;
    const editor = await openTestWindow(`${new URL(server.url!).origin}/`, `settings-${String(windows)}`, "nbook.settings");
    ok(await editor.remote.use(userSettingsContract).edit({key: `nbook.agent/${key}`, value}));
    editor.close();
}
const waitingInputs = async (sessionId: string) => ok(await sessions().snapshot({sessionId})).buffer.map(({state, input}) => [state, input.text]);
const threadInstructions = async (): Promise<string> => String((await codex.requests("thread/start")).at(-1)?.params["developerInstructions"]);
const said = (events: readonly LogEvent[]): string[] => events.flatMap((event) => {
    const data = event.data as {text?: string; content?: {kind: string; text?: string}[]};
    if (event.type === "input") return [`用户：${data.text ?? ""}`];
    return event.type === "assistant" ? [`模型：${(data.content ?? []).flatMap((block) => (block.kind === "text" ? [block.text] : [])).join("")}`] : [];
});

describe("内置换到外部", () => {
    test("前情的原话、原记录位置与新模型一起交给引擎；内置会话一个字没动；阶段按真的在做的报；重启后还接着它", async () => {
        const session = await newSession();
        await tell(session, "主角叫林小满", "记住了，林小满。");
        const before = await ids(session);
        const stages: SwitchStage[] = [];
        const subscription = ok(await switches().events.stage.subscribe({caller: session}, ({stage}) => stages.push(stage)));
        const switched = await change(session, LOCAL, CODEX);
        subscription.release();
        expect(switched).toMatchObject({ok: true, chat: expect.any(String)});
        expect(stages).toEqual(["checking", "digest", "creating"]);
        expect(await ids(session)).toEqual(before);
        const [leg] = await chain(session);
        expect(leg).toMatchObject({caller: session, runtime: "codex", project: {id: project}, answered: false, pick: {model: "fake-large", effort: null}, switched: {from: LOCAL, to: CODEX}});

        await say(leg!.id, "她住在哪？");
        const instructions = await threadInstructions();
        expect(instructions).toContain("用户：主角叫林小满");
        expect(instructions).toContain("你：记住了，林小满。");
        expect(instructions).toContain(join(stateRoot, "agent", "sessions", session, "session.jsonl"));
        // 用户的原话里没有混进前情。
        expect(JSON.stringify((await codex.requests("turn/start")).at(-1)!.params["input"])).not.toContain("林小满");

        await stop();
        await start();
        expect((await chain(session)).map(({id}) => id)).toEqual([leg!.id]);
        await say(leg!.id, "接着说");
        expect(String((await codex.requests("thread/resume")).at(-1)!.params["developerInstructions"])).toContain("用户：主角叫林小满");
    }, 30_000);

    test("长对话：早些时候的请内置模型写成要点，最近的留原话；模型出错时改用摘录，照样换得成", async () => {
        const session = await newSession();
        await tell(session, `开头的设定${"长".repeat(9_000)}`, "收到。");
        await tell(session, `最近的一句要求${"新".repeat(6_000)}`, "好。");
        endpoint.scriptFor(SUMMARY, "## 用户的要求\n写成了要点。");
        await change(session, LOCAL, CODEX);
        await say((await chain(session)).at(-1)!.id, "继续");
        const summarized = await threadInstructions();
        expect(summarized).toContain("写成了要点。");
        expect(summarized).toContain("用户：最近的一句要求");
        expect(summarized).not.toContain("长".repeat(200));

        const other = await newSession();
        await tell(other, `另一个开头${"长".repeat(9_000)}`, "收到。");
        await tell(other, `另一句最近的要求${"新".repeat(6_000)}`, "好。");
        endpoint.scriptFor(SUMMARY, {status: 400});
        expect(await change(other, LOCAL, CODEX)).toMatchObject({ok: true});
        await say((await chain(other)).at(-1)!.id, "继续");
        const excerpted = await threadInstructions();
        expect(excerpted).toContain("- 用户：另一个开头");
        expect(excerpted).toContain("用户：另一句最近的要求");
        expect(excerpted).not.toContain("长".repeat(200));
    }, 30_000);

    test("引擎没有收系统说明的地方：前情随第一句话带过去，只带一次，记录里仍是用户的原话", async () => {
        const session = await newSession();
        await tell(session, "主角叫沈砚", "好。");
        await agy.behave({delayMs: 1, systemPrompt: false});
        ok(await chats().overview({reconnect: true, runtime: "antigravity"}));
        const switched = await change(session, LOCAL, AGY);
        const chat = (switched as {chat: string}).chat;
        await say(chat, "第一句");
        await say(chat, "第二句");
        const prompts = (await agy.requests("session/prompt")).slice(-2).map(({params}) => JSON.stringify(params["prompt"]));
        expect(prompts[0]).toContain("用户：主角叫沈砚");
        expect(prompts[1]).not.toContain("主角叫沈砚");
        // 前情圈在自己的标签里，用户的话从哪里起写明了。
        expect(prompts[0]).toMatch(/<earlier-conversation>.*用户：主角叫沈砚.*<\/earlier-conversation>.*下面是用户现在说的话：.*第一句/u);
        const read = ok(await chats().read({chat, after: 0})).items.flatMap(({event}) => (event.type === "user" ? [event.text] : []));
        expect(read).toEqual(["第一句", "第二句"]);
        await agy.behave({delayMs: 1});
        ok(await chats().overview({reconnect: true, runtime: "antigravity"}));
    }, 60_000);

    test("Bot 的对话：人设、常驻记忆与前情一起进系统说明，不开 Codex 自己的记忆；换回来还是它那场", async () => {
        const home = join(stateRoot, "bots", "lyra");
        await waitUntil("缺省 Bot 建好", async () => await readFile(join(home, "persona.md"), "utf8").catch(() => null), {timeoutMs: 20_000});
        await writeFile(join(home, "persona.md"), "你叫星璃，说话像海风。\n");
        await mkdir(join(home, "memory"), {recursive: true});
        await writeFile(join(home, "memory", "habit.md"), "---\nalwaysLoad: true\n---\n作者每晚九点动笔。\n");
        const {sessionId: session} = ok(await page.remote.use(botsContract).ensureMain({botId: "lyra"}));
        await tell(session, "今天想写灯塔", "那就写灯塔。");
        const chat = await moved(session, LOCAL, CODEX);
        await say(chat, "接着聊");
        const instructions = await threadInstructions();
        for (const part of ["你叫星璃，说话像海风。", "作者每晚九点动笔。", "用户：今天想写灯塔", "你：那就写灯塔。"]) expect(instructions).toContain(part);
        expect((await codex.requests("thread/memoryMode/set")).at(-1)!.params).toMatchObject({mode: "disabled"});
        expect(await change(session, CODEX, LOCAL)).toEqual({ok: true, chat: null});
        expect(said(await path(session))).toEqual(["用户：今天想写灯塔", "模型：那就写灯塔。", "用户：接着聊", expect.stringContaining("模型：")]);
    }, 60_000);
});

describe("外部换回内置", () => {
    test("原话、回复、图片、NeuroBook 工具卡与自带工具的摘要都进会话日志，和新模型一起；模型真的看得到；外部的记录原样留着、不再接着", async () => {
        const session = await newSession();
        await tell(session, "开个头", "开好了。");
        const chat = await moved(session, LOCAL, CODEX);
        const png = await new Bun.Image(new Uint8Array(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64"))).png().bytes();
        const uploaded = await fetch(`${new URL(server.url!).origin}/api/nbook.agent/external-chats/attachments/${chat}`, {method: "POST", body: png as never, headers: {"Content-Type": "image/png"}});
        const {uri} = await uploaded.json() as {uri: string};
        await say(chat, `看图 ![图](${uri}) 再读 chapter.md`);
        await say(chat, "跑命令");
        const record = join(stateRoot, "agent", "external-chats", chat, "events.jsonl");
        // 记录排队写盘，列表先看到说完：等两轮的收尾都落盘。
        const kept = await waitUntil("外部的记录落盘", async () => {
            const text = await readFile(record, "utf8");
            return text.split(`"turn-finished"`).length === 3 ? text : null;
        });

        expect(await change(session, CODEX, LOCAL)).toEqual({ok: true, chat: null});
        const events = await path(session);
        const lines = said(events);
        expect(lines.slice(0, 2)).toEqual(["用户：开个头", "模型：开好了。"]);
        const attachment = /sessions:\/\/[^)]+/u.exec(lines[2]!)![0];
        expect(lines[2]).toBe(`用户：看图 ![图](${attachment}) 再读 chapter.md`);
        expect(attachment).toStartWith(`sessions://${session}/home/attachments/`);
        expect(lines.join("\n")).toContain("> 自带工具 shell（完成）：ls\n> manuscripts");
        const input = events.filter((event) => event.type === "input")[1]!.data as {attachments: {uri: string; from: number; to: number}[]; text: string};
        expect(input.attachments[0]!.uri).toBe(attachment);
        expect(input.text.slice(input.attachments[0]!.from, input.attachments[0]!.to)).toBe(`![图](${attachment})`);
        expect(events.find((event) => event.type === "toolResult")!.data).toMatchObject({tool: "nbook.agent.read", status: "ok", text: expect.stringContaining("林小满推开门")});
        expect(events.filter((event) => event.type === "hostMarked").map((event) => (event.data as {data: object}).data)).toEqual([
            {type: "model-switch", from: LOCAL, to: CODEX, digest: true},
            {type: "model-switch", from: CODEX, to: LOCAL, digest: false, chats: [chat]},
        ]);
        expect(ok(await sessions().snapshot({sessionId: session})).settings.model).toBe("local/m");
        expect(await chain(session)).toEqual([]);
        expect(await readFile(record, "utf8")).toBe(kept);

        await tell(session, "刚才那句是什么", "是门。");
        const request = JSON.stringify(endpoint.requests.at(-1)!.messages);
        for (const part of ["再读 chapter.md", "林小满推开门", "自带工具 shell"]) expect(request).toContain(part);
    }, 30_000);

    test("外部之间互换再回内置：两段都迁回、痕迹按先后；中途试过又换掉的不留痕迹", async () => {
        const session = await newSession();
        await tell(session, "开个头", "开好了。");
        const first = await moved(session, LOCAL, CODEX);
        await say(first, "在 Codex 说的");
        const tried = await moved(session, CODEX, AGY);
        // 还没说话就换回刚离开的那个：接着原来那一场，试过的那场没了。
        expect(await change(session, AGY, CODEX)).toEqual({ok: true, chat: first});
        expect((await items()).some(({id}) => id === tried)).toBe(false);
        const second = await moved(session, CODEX, AGY);
        expect((await chain(session)).map(({id}) => id)).toEqual([first, second]);
        await say(second, "在 Antigravity 说的");
        expect(JSON.stringify((await agy.requests("session/new")).at(-1)!.params)).toContain("用户：在 Codex 说的");
        expect(await change(session, AGY, LOCAL)).toEqual({ok: true, chat: null});
        const events = await path(session);
        expect(said(events).filter((line) => line.startsWith("用户"))).toEqual(["用户：开个头", "用户：在 Codex 说的", "用户：在 Antigravity 说的"]);
        expect(events.flatMap((event) => (event.type === "hostMarked" ? [(event.data as {data: {to: SwitchModel}}).data.to.name] : []))).toEqual(["Fake Large", "Antigravity", "M"]);
    }, 30_000);

    test("换过去一句没说就换回来：会话日志里什么都不多，只有模型变了", async () => {
        const session = await newSession();
        await tell(session, "开个头", "开好了。");
        const before = await ids(session);
        const chat = await moved(session, LOCAL, CODEX);
        expect(await change(session, CODEX, LOCAL)).toEqual({ok: true, chat: null});
        expect(await ids(session)).toEqual(before);
        expect((await items()).some(({id}) => id === chat)).toBe(false);
    }, 60_000);

    test("换过去说了一句、一个字没回就停下，再换回来：那句话跟着回来，不当成没说过", async () => {
        const session = await newSession();
        await tell(session, "开个头", "开好了。");
        const chat = await moved(session, LOCAL, CODEX);
        const turns = (await codex.requests("turn/start")).length;
        ok(await chats().send({chat, text: "先别出声，记住钥匙在井里"}));
        await waitUntil("引擎收到了", async () => (await codex.requests("turn/start")).length > turns || null, {timeoutMs: 20_000});
        ok(await chats().stop({chat}));
        await waitUntil("停下了", async () => (await items()).find(({id}) => id === chat)?.running === false || null, {timeoutMs: 20_000});
        expect(await change(session, CODEX, LOCAL)).toEqual({ok: true, chat: null});
        expect(said(await path(session))).toContain("用户：先别出声，记住钥匙在井里");
    }, 30_000);
});

describe("留着等放行的话", () => {
    test("不拦换过去，也不拦换回来，自己不开口；两趟之后还在原处等着", async () => {
        const session = await newSession();
        await tell(session, "开个头", "开好了。");
        const held = endpoint.holdFor("开个头");
        ok(await sessions().send({sessionId: session, commandId: cid(), input: {text: "说到一半"}}));
        await held.arrived;
        ok(await sessions().enqueue({sessionId: session, commandId: cid(), input: {text: "先放着"}, mode: "followup"}));
        ok(await sessions().abort({sessionId: session, commandId: cid(), keepQueue: true}));
        held.release();
        await resting(session);
        expect(await waitingInputs(session)).toEqual([["held", "先放着"]]);
        const chat = await moved(session, LOCAL, CODEX);
        await say(chat, "在外面说的");
        expect(await change(session, CODEX, LOCAL)).toEqual({ok: true, chat: null});
        expect(said(await path(session)).filter((line) => line.startsWith("用户"))).toEqual(["用户：开个头", "用户：说到一半", "用户：在外面说的"]);
        expect(await waitingInputs(session)).toEqual([["held", "先放着"]]);
    }, 30_000);
});

describe("没换成", () => {
    test("引擎在设置里关着：说明是关着，不启动它的进程，两边都是原样；开回来就能换", async () => {
        const session = await newSession();
        await tell(session, "开个头", "开好了。");
        const {chat: old} = ok(await chats().create({project}));
        const listed = await items();
        // 重启应用：引擎的进程还没起。
        await stop();
        await start();
        await setting("codexEnabled", false);
        const launched = (await codex.requests()).length;
        expect(await change(session, LOCAL, CODEX)).toEqual({ok: false, code: "engine-disabled"});
        // 窗口还没看到设置变了就发来的：新建与接着说都拒绝。
        expect(await chats().create({project})).toMatchObject({ok: false, code: "engine-disabled"});
        expect(await chats().send({chat: old, text: "在吗"})).toMatchObject({ok: false, code: "engine-disabled"});
        expect(await codex.requests()).toHaveLength(launched);
        expect(await items()).toHaveLength(listed.length);
        await setting("codexEnabled", true);
        await moved(session, LOCAL, CODEX);
        expect((await codex.requests()).length).toBeGreaterThan(launched);
    }, 60_000);

    test("引擎开着、它的模型全被关掉：不指定模型也换不过去", async () => {
        const session = await newSession();
        await tell(session, "开个头", "开好了。");
        const overview = ok(await chats().overview({reconnect: false, runtime: "codex"}));
        const models = (overview as {catalog: {models: readonly {id: string}[]}}).catalog.models;
        expect(models.length).toBeGreaterThan(0);
        await setting("codexModels", Object.fromEntries(models.map(({id}) => [id, {enabled: false}])));
        expect(await change(session, LOCAL, {key: "external:codex/", name: "Codex"})).toEqual({ok: false, code: "engine", failure: {code: "model-unavailable"}});
        await setting("codexModels", {});
        await moved(session, LOCAL, {key: "external:codex/", name: "Codex"});
    }, 60_000);

    test("引擎没登录、模型不在、内置模型没有：各说各的原因，两边都是原样，修好再试就成", async () => {
        const session = await newSession();
        await tell(session, "开个头", "开好了。");
        const [before, listed] = [await ids(session), await items()];
        await codex.behave({loggedOut: true});
        await waitUntil("旧进程不再当登录着", async () => {
            await chats().overview({reconnect: true, runtime: "codex"});
            const result = await change(session, LOCAL, CODEX);
            return !result.ok && result.code === "engine" && "failure" in result && result.failure?.code === "not-logged-in" || null;
        }, {timeoutMs: 20_000});
        await codex.behave({delayMs: 1});
        expect(await change(session, LOCAL, {key: "external:codex/gone", name: "Gone"})).toMatchObject({ok: false, code: "engine", failure: {code: "model-unavailable"}});
        expect(await ids(session)).toEqual(before);
        expect(await items()).toEqual([...listed]);
        const chat = await moved(session, LOCAL, CODEX);
        await say(chat, "你好");
        expect(await change(session, CODEX, {key: "local/gone", name: "Gone"})).toMatchObject({ok: false, code: "builtin-model"});
        expect((await chain(session)).map(({id}) => id)).toEqual([chat]);
        expect(await ids(session)).toEqual(before);
    }, 30_000);

    test("在说话时不换；整理前情时取消：马上停，没有半截的新对话；同一场同时只交接一次", async () => {
        const session = await newSession();
        await tell(session, `开头的设定${"长".repeat(9_000)}`, "收到。");
        await tell(session, `最近的一句${"新".repeat(6_000)}`, "好。");
        const held = endpoint.holdFor("慢慢答");
        ok(await sessions().send({sessionId: session, commandId: cid(), input: {text: "慢慢答"}}));
        await waitUntil("内置在说话", async () => ok(await sessions().snapshot({sessionId: session})).status.state !== "idle" || null, {timeoutMs: 20_000});
        expect(await change(session, LOCAL, CODEX)).toMatchObject({ok: false, code: "running"});
        held.release();
        await resting(session);

        const listed = (await items()).map(({id}) => id);
        const summary = endpoint.holdFor(SUMMARY);
        const cancel = new AbortController();
        const first = change(session, LOCAL, CODEX, cancel.signal);
        await summary.arrived;
        expect(await change(session, LOCAL, AGY)).toMatchObject({ok: false, code: "busy"});
        cancel.abort();
        // 窗口一侧在中止的当下就收口，不等服务端的回话。
        expect(await first).toMatchObject({ok: false});
        summary.release();
        // 取消之后马上能再换：上一次已经退干净。
        await waitUntil("能再换", async () => (await change(session, LOCAL, CODEX)).ok || null, {timeoutMs: 20_000});
        expect((await items()).filter(({id}) => !listed.includes(id))).toHaveLength(1);
    }, 30_000);

    test("整理前情时别的窗口又说了一句：不拿旧的前情换过去，那句话在原来的对话里", async () => {
        const session = await newSession();
        await tell(session, `开头的设定${"长".repeat(9_000)}`, "收到。");
        await tell(session, `最近的一句${"新".repeat(6_000)}`, "好。");
        const listed = (await items()).length;
        const summary = endpoint.holdFor(SUMMARY);
        const switching = change(session, LOCAL, CODEX);
        await summary.arrived;
        await tell(session, "刚补的一句", "记下了。");
        summary.release();
        expect(await switching).toMatchObject({ok: false, code: "changed"});
        expect(said(await path(session))).toContain("用户：刚补的一句");
        expect(await items()).toHaveLength(listed);
    }, 30_000);

    test("历史已经写进会话、外部那边还没标上就断电：启动时认出来，不会出现两份；没写进去的仍接着原来那场", async () => {
        const [landed, pending] = [await newSession(), await newSession()];
        const legs: string[] = [];
        for (const session of [landed, pending]) {
            await tell(session, "开个头", "开好了。");
            const chat = await moved(session, LOCAL, CODEX);
            await say(chat, "在外面说的");
            legs.push(chat);
        }
        expect(await change(landed, CODEX, LOCAL)).toMatchObject({ok: true});
        await stop();
        for (const chat of legs) {
            const file = join(stateRoot, "agent", "external-chats", chat, "header.json");
            const {returned: _done, ...header} = JSON.parse(await readFile(file, "utf8")) as Record<string, unknown>;
            await writeFile(file, JSON.stringify({...header, returning: true}));
        }
        await start();
        expect(await chain(landed)).toEqual([]);
        expect((await chain(pending)).map(({id}) => id)).toEqual([legs[1]!]);
        for (const chat of legs) expect(JSON.parse(await readFile(join(stateRoot, "agent", "external-chats", chat, "header.json"), "utf8"))).not.toHaveProperty("returning");
        expect((await readdir(join(stateRoot, "agent", "external-chats"))).filter((name) => name.endsWith(".tmp"))).toEqual([]);
    }, 60_000);
});

describe("旧的外部对话", () => {
    const listedSessions = async (): Promise<number> => ok(await sessions().list({})).length;
    const loose = async (title: string): Promise<string> => {
        const {chat} = ok(await chats().create({project}));
        ok(await chats().rename({chat, title}));
        return chat;
    };

    test("要换到另一边时才建承载它的会话：标题、作品照旧，两个窗口同时来只建一个；接着照常换回内置，历史一句不少", async () => {
        const chat = await loose("旧稿的伏笔");
        await say(chat, "主角的怀表停在几点？");
        const before = await listedSessions();
        const adopted = await Promise.all([switches().adopt({chat}), switches().adopt({chat})]);
        const won = adopted.map((result) => ok(result)).filter((result) => result.ok);
        expect(won.length).toBeGreaterThan(0);
        const again = ok(await switches().adopt({chat}));
        if (!again.ok) throw new Error(again.code);
        expect(new Set([...won.map((result) => (result.ok ? result.session : "")), again.session]).size).toBe(1);
        expect(await listedSessions()).toBe(before + 1);
        expect(ok(await sessions().snapshot({sessionId: again.session}))).toMatchObject({title: "旧稿的伏笔"});
        expect(ok(await sessions().list({project})).map(({id}) => id)).toContain(again.session);
        expect((await chain(again.session)).map(({id}) => id)).toEqual([chat]);

        expect(await change(again.session, CODEX, LOCAL)).toEqual({ok: true, chat: null});
        expect(said(await path(again.session))).toContain("用户：主角的怀表停在几点？");
        expect(await chain(again.session)).toEqual([]);
    }, 30_000);

    test("归着档的不接：没有多出来的会话；恢复之后照常", async () => {
        const chat = await loose("收起来的");
        ok(await chats().archive({chat, archived: true}));
        const before = await listedSessions();
        expect(ok(await switches().adopt({chat}))).toEqual({ok: false, code: "archived"});
        expect(await listedSessions()).toBe(before);
        ok(await chats().archive({chat, archived: false}));
        expect(ok(await switches().adopt({chat}))).toMatchObject({ok: true});
    }, 30_000);

    test("正在答时不建，原来那场接着说；没有这一场时照实回", async () => {
        const chat = await loose("还在说");
        const before = await listedSessions();
        ok(await chats().send({chat, text: "慢慢说"}));
        await waitUntil("开始答", async () => (await items()).find(({id}) => id === chat)?.running === true || null);
        expect(ok(await switches().adopt({chat}))).toEqual({ok: false, code: "running"});
        expect(await listedSessions()).toBe(before);
        expect((await items()).find(({id}) => id === chat)?.caller).toBeUndefined();
        ok(await chats().stop({chat}));
        await waitUntil("停下", async () => (await items()).find(({id}) => id === chat)?.running === false || null, {timeoutMs: 20_000});
        expect(ok(await switches().adopt({chat: `chat-${crypto.randomUUID()}`}))).toEqual({ok: false, code: "session-gone"});
    }, 30_000);
});
