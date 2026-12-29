/**
 * “Codex”视图的数据层（docs/specs/agent/external-sessions.md 验收 1、4、5、7、9、10 的界面一侧）：接在真实服务端与假的 `codex app-server`
 * 上，断言视图拿到的 ctx 与列表。
 */

import {afterAll, afterEach, beforeAll, beforeEach, describe, expect, test} from "bun:test";
import {EventEmitter} from "node:events";
import {mkdir, readFile, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import type {AssistantMessageView} from "@notnotype/nb-agent-ui";
import type {TextRef} from "@notnotype/nb-ui/text";
import {shallowRef} from "vue";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {PROJECT_LIMIT_DEFAULTS} from "nbook/server/config";
import {manifestServerPlugins} from "nbook/server/plugins";
import {createProjectRegistry} from "nbook/server/projects/registry";
import type {RunningServer} from "nbook/server/start";
import {startClaimedServer} from "nbook/server/testing/claimed-server";
import {openTestWindow} from "nbook/server/testing/window-client";
import type {TestWindowClient} from "nbook/server/testing/window-client";

import {externalApprovalsContract} from "./shared/external-approvals";
import {externalChatsContract} from "./shared/external-chats";
import type {RuntimePick} from "./shared/external-chats";
import {agentSessionsContract} from "./shared/remote";
import {installFakeAgy} from "./testing/fake-agy/install";
import type {FakeAgy} from "./testing/fake-agy/install";
import {installFakeCodex} from "./testing/fake-codex/install";
import type {FakeCodex} from "./testing/fake-codex/install";
import {createExternalApprovals} from "./web/external-approvals";
import type {ExternalApprovals} from "./web/external-approvals";
import {createExternalChats} from "./web/external-chats";
import type {ExternalChats, ExternalChatsDeps, ExternalDraftState} from "./web/external-chats";

let tmp = "";
let server: RunningServer;
let codex: FakeCodex;
let agy: FakeAgy;
let book = {id: "", path: ""};
/** 窗口读到的设置默认；响应式，同产品里的设置服务。 */
const defaults = shallowRef<RuntimePick>({model: null, effort: null});
const agyDefaults = shallowRef<RuntimePick>({model: null, effort: null});
const executable = shallowRef("");
const agyExecutable = shallowRef("");
let stateRoot = "";
const writeCodexPath = (path: string): Promise<void> => writeFile(join(stateRoot, "settings.json"), JSON.stringify({
    "nbook.network/catalogAutoUpdate": false,
    "nbook.agent/externalApprovalMode": "ask",
    "nbook.agent/codexPath": path,
    "nbook.agent/antigravityPath": agyExecutable.value,
}));
/** 在设置里换 Codex 程序的位置：设置由服务端推给窗口，所以服务端先看到，窗口后看到。 */
async function setCodexPath(path: string, seen: (executable: string | null) => boolean): Promise<void> {
    await writeCodexPath(path);
    const probe = await openTestWindow(`${new URL(server.url!).origin}/`, "codex-path");
    try {
        await waitUntil("服务端读到新的位置", async () => {
            const overview = await probe.remote.use(externalChatsContract).overview({reconnect: false});
            return overview.ok && seen(overview.value.executable);
        }, {timeoutMs: 20_000});
    } finally {
        probe.close();
    }
    executable.value = path;
}

beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-external-chats", "view");
    stateRoot = join(tmp, "state");
    const directory = join(tmp, "Book");
    await mkdir(join(directory, "manuscripts.binder"), {recursive: true});
    await writeFile(join(directory, "manuscripts.binder", "binder.xml"), `<binder><chapter id="1"/></binder>`);
    await mkdir(stateRoot, {recursive: true});
    [codex, agy] = await Promise.all([
        installFakeCodex(join(tmp, "codex"), process.execPath),
        installFakeAgy(join(tmp, "agy"), process.execPath),
    ]);
    executable.value = codex.executable;
    agyExecutable.value = agy.executable;
    await writeCodexPath(codex.executable);
    const registered = await createProjectRegistry({stateRoot, cwd: tmp, home: join(tmp, "home")}).register(directory);
    if (!registered.ok) throw new Error(registered.detail);
    book = {id: registered.project.id, path: registered.project.path};
    server = await startClaimedServer({
        config: {host: "127.0.0.1", port: 0, stateRoot, logDirectory: join(stateRoot, "logs"), webRoot: null, stopStdin: false, rpcPort: 0, shiftPorts: false, allowedOrigins: [], restartSupervised: false, restarted: false, projects: PROJECT_LIMIT_DEFAULTS},
        plugins: (context) => manifestServerPlugins(context),
        process: new EventEmitter(),
        writeFatal: () => undefined,
    });
    await server.ready;
}, 60_000);
afterAll(async () => {
    server.requestStop("test");
    expect(await server.stopped).toMatchObject({exitCode: 0});
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
}, 60_000);

/** 一个窗口：真实的远程端口，草稿与“上次开着的”存在 `memory` 里，换窗口时传同一份就是重新打开页面。 */
interface Memory {
    readonly drafts: Map<string, string>;
    recent: string | null;
    pick?: RuntimePick | null;
    draftState?: Partial<ExternalDraftState> | null;
}
interface TestWindow {
    readonly chats: ExternalChats;
    readonly approvals: ExternalApprovals;
    readonly notices: string[];
    readonly opened: string[];
    close(): void;
}
/** 读列表的应答一直扣到窗口又读了一次才交出：慢机器上 `changed` 连着来就是这个次序。`release` 之后照常。 */
function overtakenLists() {
    let held: (() => void)[] = [];
    let released = false;
    return {
        waiting: () => held.length > 0,
        release: () => {
            released = true;
            for (const pass of held.splice(0)) pass();
        },
        wrap: (remote: ExternalChatsDeps["remote"]): ExternalChatsDeps["remote"] => ({...remote, list: async (...args) => {
            const earlier = held;
            held = [];
            for (const pass of earlier) pass();
            const overtaken = released ? Promise.resolve() : new Promise<void>((resolve) => void held.push(resolve));
            const result = await remote.list(...args);
            await overtaken;
            return result;
        }}),
    };
}
let windows = 0;
const live: TestWindow[] = [];
async function openWindow(memory: Memory = {drafts: new Map(), recent: null}, wrap: (remote: ExternalChatsDeps["remote"]) => ExternalChatsDeps["remote"] = (remote) => remote): Promise<TestWindow> {
    windows += 1;
    const page: TestWindowClient = await openTestWindow(`${new URL(server.url!).origin}/`, `view-${String(windows)}`);
    const notices: string[] = [];
    const opened: string[] = [];
    const stop = new AbortController();
    const fail = (message: string): never => {
        throw new Error(message);
    };
    const approvals = createExternalApprovals({
        remote: page.remote.use(externalApprovalsContract),
        sessions: page.remote.use(agentSessionsContract),
        card: () => undefined,
        translate: (ref) => ref.key,
        rememberRules: async () => ({ok: true}) as never,
        notify: (message) => void notices.push(message.key),
        report: fail,
        isShown: (chat) => chats.shown.value === chat,
    });
    const chats = createExternalChats({
        remote: wrap(page.remote.use(externalChatsContract)),
        approvals,
        project: book.id,
        now: () => Date.now(),
        // 用时的走动与草稿的延迟写入不归这里管：草稿在换对话、停止时写下。
        schedule: () => () => undefined,
        text: {t: (value: TextRef) => value.key, variants: () => []} as never,
        formatTime: (at) => String(at),
        drafts: {read: async (chat) => memory.drafts.get(chat) ?? null, write: (chat, value) => void memory.drafts.set(chat, value)},
        recent: {read: async () => memory.recent, write: (chat) => {
            memory.recent = chat;
        }},
        pick: {read: async () => memory.pick ?? null, write: (pick) => {
            memory.pick = pick;
        }},
        draftState: {read: async () => memory.draftState ?? null, write: (state) => {
            memory.draftState = state;
        }},
        attachments: {
            upload: async (scope, file) => {
                const response = await fetch(`${new URL(server.url!).origin}/api/nbook.agent/external-chats/attachments/${encodeURIComponent(scope)}`, {
                    method: "POST",
                    body: file,
                    headers: {"Content-Type": file.type || "application/octet-stream", "X-Attachment-Name": encodeURIComponent(file.name)},
                });
                if (response.ok) return {ok: true, value: await response.json() as never};
                const body = await response.json().catch(() => null) as {error?: {code?: string}} | null;
                return {ok: false, code: body?.error?.code ?? `http-${String(response.status)}`};
            },
            removeDraft: async (scope, file) => {
                await fetch(`${new URL(server.url!).origin}/api/nbook.agent/external-chats/attachments/${encodeURIComponent(scope)}/${encodeURIComponent(file)}`, {method: "DELETE"}).catch(() => undefined);
            },
        },
        copy: () => undefined,
        openLink: (href) => void opened.push(href),
        openAddress: (address) => void opened.push(address),
        openManager: () => void opened.push("manager"),
        openManagerFor: (engine) => void opened.push(engine === "codex" ? "manager" : `manager:${engine}`),
        defaults: () => defaults.value,
        defaultsFor: (engine) => (engine === "antigravity" ? agyDefaults.value : defaults.value),
        executable: () => executable.value,
        executableFor: (engine) => (engine === "antigravity" ? agyExecutable.value : executable.value),
        notify: (message) => void notices.push(message.key),
        report: (code, message) => fail(`${code}: ${message}`),
    });
    await Promise.all([approvals.start(stop.signal), chats.start(stop.signal)]);
    const window: TestWindow = {chats, approvals, notices, opened, close: () => {
        stop.abort();
        page.close();
    }};
    live.push(window);
    return window;
}

beforeEach(async () => {
    await Promise.all([codex.behave({}), agy.behave({})]);
    defaults.value = {model: null, effort: null};
    agyDefaults.value = {model: null, effort: null};
});
afterEach(() => {
    for (const window of live.splice(0)) window.close();
});

const SEEN = {drawn: true, watched: true};
const until = (what: string, check: () => boolean): Promise<unknown> => waitUntil(what, check, {timeoutMs: 20_000});
const say = (chats: ExternalChats, text: string): void => chats.act({type: "composer.submit", text, delivery: "prompt"});
const replies = (chats: ExternalChats): AssistantMessageView[] => chats.ctx.value.messages.filter((message) => message.kind === "assistant");
const answered = (chats: ExternalChats, count: number): Promise<unknown> => until(`答完 ${String(count)} 句`, () => chats.ctx.value.messages.filter((message) => message.kind === "user").length === count && replies(chats).length >= count && chats.ctx.value.run.status === "idle");
const row = (chats: ExternalChats) => chats.list.items.value.find((item) => item.id === chats.selected.value);

describe("对话", () => {
    test("没有建空对话：第一句发出去才建；受理之后输入框清空，标题取第一句，回复画成消息", async () => {
        const {chats} = await openWindow();
        chats.setVisible(SEEN);
        const before = chats.list.items.value.length;
        expect(chats.ctx.value).toMatchObject({session: null, interaction: {canSend: true}});
        expect(chats.welcome.value.starters.length).toBeGreaterThan(0);
        chats.act({type: "composer.draftChanged", text: "你好呀"});
        say(chats, "你好呀");
        await answered(chats, 1);
        expect(chats.ctx.value.composer.draft.text).toBe("");
        expect(chats.ctx.value.session).toMatchObject({title: "你好呀", profileName: "Codex"});
        expect(replies(chats)[0]).toMatchObject({status: "done", text: expect.stringContaining("第 1 句")});
        expect(chats.list.items.value).toHaveLength(before + 1);
        say(chats, "再来");
        await answered(chats, 2);
        expect(replies(chats)[1]!.text).toContain("第 2 句");
    }, 60_000);

    test("审批画在对话里、不在页面底部；没画着时反过来；批准后文件改变，卡写成功", async () => {
        const file = join(book.path, "one.md");
        await writeFile(file, "林小满推开门。\n");
        const {chats, approvals} = await openWindow();
        chats.setVisible(SEEN);
        say(chats, "改 one.md：推开门→推开了窗");
        await until("对话里有一张审批卡", () => chats.ctx.value.pendingInputs.length === 1);
        expect(chats.ctx.value.run.status).toBe("waiting");
        expect(approvals.items.value).toHaveLength(0);
        const pending = chats.ctx.value.pendingInputs[0]!;
        expect(pending.source).toBeUndefined();
        await until("改前改后取到了", () => {
            const now = chats.ctx.value.pendingInputs[0];
            return now?.kind === "approval" && now.preview.state === "ready" && JSON.stringify(now.preview).includes("推开了窗");
        });
        chats.setVisible({drawn: false, watched: false});
        expect(approvals.items.value).toMatchObject([{source: {name: "Codex", kind: "external"}}]);
        chats.setVisible(SEEN);
        expect(await readFile(file, "utf8")).toBe("林小满推开门。\n");
        chats.act({type: "input.submit", batchKey: pending.id, resolutions: {kind: "approval", decision: "allow"}});
        await answered(chats, 1);
        expect(await readFile(file, "utf8")).toBe("林小满推开了窗。\n");
        expect(replies(chats).flatMap((message) => message.toolCalls).at(-1)).toMatchObject({name: "edit", toolId: "nbook.agent.edit-replace", status: "success"});
    }, 60_000);

    test("停止留着半截话；在跑时又发一句没有发出去，字还在", async () => {
        await codex.behave({delayMs: 200});
        const {chats} = await openWindow();
        chats.setVisible(SEEN);
        say(chats, "慢慢说");
        await until("回复开始了", () => (replies(chats)[0]?.text ?? "") !== "");
        chats.act({type: "composer.draftChanged", text: "等等"});
        say(chats, "等等");
        await until("写了没发出去", () => chats.ctx.value.composer.notice !== undefined);
        expect(chats.ctx.value.composer.draft.text).toBe("等等");
        chats.act({type: "composer.stop"});
        expect(chats.ctx.value.run.status).toBe("stopping");
        await until("停下了", () => chats.ctx.value.run.status === "idle");
        expect(replies(chats)[0]).toMatchObject({status: "stopped"});
        expect(replies(chats)[0]!.text).not.toBe("");
        expect(chats.ctx.value.stopRequestedAt).toBeUndefined();
    }, 60_000);

    test("重新打开页面回到上次那一场，消息一样，存着的草稿还在；打开时别的窗口一直在改列表也一样", async () => {
        const memory: Memory = {drafts: new Map(), recent: null};
        const first = await openWindow(memory);
        first.chats.setVisible(SEEN);
        say(first.chats, "记住这句");
        await answered(first.chats, 1);
        first.chats.act({type: "composer.draftChanged", text: "写了一半"});
        const before = first.chats.ctx.value.messages;
        first.close();

        const other = await openWindow();
        const rename = (title: string): void => other.chats.act({type: "session.rename", sessionId: memory.recent!, title});
        const lists = overtakenLists();
        const opening = openWindow(memory, lists.wrap);
        await until("启动时在读列表", lists.waiting);
        rename("改一次");
        const second = await opening;
        second.chats.setVisible(SEEN);
        rename("再改一次");
        await until("消息读回来了", () => second.chats.ctx.value.messages.length === before.length);
        expect(second.chats.ctx.value.messages).toEqual(before);
        await until("草稿读回来了", () => second.chats.ctx.value.composer.draft.text === "写了一半");
        lists.release();
        await until("列表是最新的", () => row(second.chats)?.title === "再改一次");
        say(second.chats, "接着说");
        await answered(second.chats, 2);
        expect(replies(second.chats)[1]!.text).toContain("第 2 句");
    }, 60_000);
});

describe("能不能用", () => {
    test("没登录：写清楚怎么办，不摆开场指令；登录后点重试就好了", async () => {
        await codex.behave({loggedOut: true});
        const {chats} = await openWindow();
        chats.setVisible(SEEN);
        await until("提示卡", () => chats.ctx.value.availability.status === "profile-unavailable");
        expect(chats.ctx.value.availability).toMatchObject({title: "externalChats.failure.not-logged-in.title", actions: [{id: "retry"}]});
        expect(chats.welcome.value.starters).toEqual([]);
        await codex.behave({});
        chats.act({type: "availability.act", action: "retry"});
        await until("能用了", () => chats.ctx.value.availability.status === "ready");
    }, 60_000);

    test("额度用完：这一轮标出错，写着原因；再发一句照常", async () => {
        const {chats} = await openWindow();
        chats.setVisible(SEEN);
        say(chats, "额度用完");
        await answered(chats, 1);
        expect(replies(chats).at(-1)).toMatchObject({status: "error", error: expect.stringContaining("externalChats.failure.usage-limit.title")});
        await until("列表也写出错", () => row(chats)?.status === "error");
        say(chats, "你好");
        await answered(chats, 2);
        expect(replies(chats).at(-1)!.status).toBe("done");
    }, 60_000);
});

describe("模型与思考等级", () => {
    const composer = (chats: ExternalChats) => {
        const {modelKey, thinking, thinkingLevels} = chats.ctx.value.composer;
        return {modelKey, thinking, thinkingLevels};
    };
    const lastTurn = async () => {
        const params = (await codex.requests("turn/start")).at(-1)!.params;
        return [params["model"], params["effort"]];
    };

    test("新对话里先选好，第一句就用它；换了下一句起用；重新打开、另一个窗口看到的都是它", async () => {
        const memory: Memory = {drafts: new Map(), recent: null};
        const {chats, close} = await openWindow(memory);
        chats.setVisible(SEEN);
        await until("有模型可选", () => chats.ctx.value.composer.models.length === 3);
        expect(composer(chats)).toEqual({modelKey: "fake-large", thinking: "medium", thinkingLevels: ["low", "medium", "high", "xhigh"]});
        chats.act({type: "model.set", modelKey: "fake-quick"});
        chats.act({type: "thinking.set", level: "low"});
        expect(composer(chats)).toEqual({modelKey: "fake-quick", thinking: "low", thinkingLevels: ["low", "medium"]});
        say(chats, "你好");
        await answered(chats, 1);
        expect(await lastTurn()).toEqual(["fake-quick", "low"]);

        chats.act({type: "model.set", modelKey: "fake-large"});
        chats.act({type: "thinking.set", level: "xhigh"});
        expect(composer(chats)).toMatchObject({modelKey: "fake-large", thinking: "xhigh"});
        say(chats, "再来");
        await answered(chats, 2);
        expect(await lastTurn()).toEqual(["fake-large", "xhigh"]);

        // 下一场新对话不带着上一场选的。
        chats.act({type: "session.create"});
        expect(composer(chats)).toMatchObject({modelKey: "fake-large", thinking: "medium"});
        close();
        const again = await openWindow(memory);
        again.chats.setVisible(SEEN);
        const id = again.chats.list.items.value[0]!.id;
        again.chats.act({type: "session.select", sessionId: id});
        await until("读回来了", () => again.chats.ctx.value.messages.length > 0 && again.chats.ctx.value.composer.thinking === "xhigh");
        expect(composer(again.chats)).toMatchObject({modelKey: "fake-large"});
    }, 60_000);

    test("还没发出去就重新打开页面：选好的模型与等级还在，先写了字也一样；发出去就用它，之后的新对话不带着", async () => {
        const memory: Memory = {drafts: new Map(), recent: null};
        const first = await openWindow(memory);
        first.chats.setVisible(SEEN);
        await until("有模型可选", () => first.chats.ctx.value.composer.models.length === 3);
        first.chats.act({type: "model.set", modelKey: "fake-quick"});
        first.chats.act({type: "thinking.set", level: "low"});
        first.close();

        const {chats} = await openWindow(memory);
        chats.act({type: "composer.draftChanged", text: "梳理第一章"});
        chats.setVisible(SEEN);
        await until("选的回来了", () => composer(chats).modelKey === "fake-quick");
        expect(composer(chats)).toMatchObject({thinking: "low"});
        say(chats, "梳理第一章");
        await answered(chats, 1);
        expect(await lastTurn()).toEqual(["fake-quick", "low"]);

        const later = await openWindow({...memory, recent: null});
        later.chats.setVisible(SEEN);
        await until("有模型可选", () => later.chats.ctx.value.composer.models.length === 3);
        expect(composer(later.chats)).toMatchObject({modelKey: "fake-large", thinking: "medium"});
    }, 60_000);

    test("自定义程序位置改成无效的：不用重试，对话里就写着路径无效，选择器停用、不留旧模型名；改回来就恢复，选过的还在", async () => {
        const {chats, opened} = await openWindow();
        chats.setVisible(SEEN);
        await until("有模型可选", () => chats.ctx.value.composer.models.length === 3);
        chats.act({type: "model.set", modelKey: "fake-quick"});
        try {
            await setCodexPath(join(tmp, "没有这个"), (found) => found === null);
            await until("提示卡", () => chats.ctx.value.availability.status === "profile-unavailable");
            expect(chats.ctx.value.availability).toMatchObject({title: "externalChats.failure.invalid-path.title", actions: [{id: "retry"}, {id: "locate"}]});
            expect(chats.ctx.value.interaction.canChangeRuntime).toBe(false);
            expect(composer(chats)).toEqual({modelKey: null, thinking: null, thinkingLevels: []});
            expect(chats.ctx.value.composer.models).toEqual([]);
            chats.act({type: "availability.act", action: "locate"});
            expect(opened).toEqual(["manager"]);
        } finally {
            await setCodexPath(codex.executable, (found) => found !== null);
        }
        await until("能用了", () => chats.ctx.value.composer.models.length === 3);
        expect(chats.ctx.value).toMatchObject({availability: {status: "ready"}, interaction: {canChangeRuntime: true}});
        expect(composer(chats)).toMatchObject({modelKey: "fake-quick"});
    }, 60_000);

    test("没有思考等级的模型不给档位；设置里的默认只管新对话", async () => {
        const {chats, opened} = await openWindow();
        chats.setVisible(SEEN);
        await until("有模型可选", () => chats.ctx.value.composer.models.length === 3);
        chats.act({type: "model.set", modelKey: "fake-small"});
        expect(composer(chats)).toEqual({modelKey: "fake-small", thinking: null, thinkingLevels: []});
        say(chats, "你好");
        await answered(chats, 1);
        expect(await lastTurn()).toEqual(["fake-small", undefined]);
        await until("定下来了", () => composer(chats).modelKey === "fake-small");
        defaults.value = {model: "fake-quick", effort: "low"};
        expect(composer(chats)).toMatchObject({modelKey: "fake-small"});
        chats.act({type: "session.create"});
        expect(composer(chats)).toMatchObject({modelKey: "fake-quick", thinking: "low"});
        chats.act({type: "model.manage"});
        expect(opened).toEqual(["manager"]);
    }, 60_000);

    test("设置里查到能用了：对话里的提示收起、有模型可选；额度取不到不影响说话", async () => {
        await codex.behave({loggedOut: true});
        const {chats} = await openWindow();
        chats.setVisible(SEEN);
        await until("提示卡", () => chats.ctx.value.availability.status === "profile-unavailable");
        expect(chats.ctx.value.composer.models).toEqual([]);
        await codex.behave({limitsFail: true});
        await chats.codex.load({reconnect: true});
        expect(chats.codex.overview.value).toMatchObject({failure: null, usage: {state: "failed"}});
        expect(chats.ctx.value.availability.status).toBe("ready");
        expect(chats.ctx.value.composer.models).toHaveLength(3);
    }, 60_000);
});

describe("列表", () => {
    test("没看着时答完的有标记，回来看到就没了；另一个窗口在看也算看过", async () => {
        const {chats} = await openWindow();
        const other = await openWindow();
        chats.setVisible(SEEN);
        say(chats, "你好");
        await until("发出去了", () => chats.selected.value !== null);
        chats.setVisible({drawn: false, watched: false});
        const id = chats.selected.value!;
        const marked = (window: ExternalChats): boolean => window.list.items.value.find((item) => item.id === id)?.unread === true;
        await until("有没看过的回复", () => marked(chats) && marked(other.chats));
        expect(chats.unread.value).toBeGreaterThan(0);
        chats.setVisible(SEEN);
        await until("都没有标记了", () => !marked(chats) && !marked(other.chats));
    }, 60_000);

    test("归档后不列出、不能接着写，恢复后照旧；改名、搜索；删除眼前这一场回到新对话，另一个窗口也回去", async () => {
        const {chats} = await openWindow();
        const other = await openWindow();
        chats.setVisible(SEEN);
        say(chats, "伏笔的事");
        await answered(chats, 1);
        const id = chats.selected.value!;
        other.chats.act({type: "session.select", sessionId: id});

        chats.act({type: "session.rename", sessionId: id, title: "钟声的伏笔"});
        await until("改了名", () => row(chats)?.title === "钟声的伏笔");
        chats.list.query.value = "钟声";
        expect(chats.list.items.value.map((item) => item.id)).toEqual([id]);
        chats.list.query.value = "";

        chats.act({type: "session.archive", sessionId: id});
        await until("归档了", () => chats.ctx.value.availability.status === "archived");
        expect(row(chats)).toBeUndefined();
        chats.list.showArchived.value = true;
        expect(row(chats)).toMatchObject({archived: true});
        chats.act({type: "availability.act", action: "restore"});
        await until("恢复了", () => chats.ctx.value.availability.status === "ready");

        await chats.remove(id);
        expect(chats.selected.value).toBeNull();
        await until("另一个窗口也回到新对话", () => other.chats.selected.value === null);
        expect(chats.list.items.value.some((item) => item.id === id)).toBe(false);
    }, 60_000);

    test("在跑时删除没有成功：告诉用户，对话还在", async () => {
        await codex.behave({delayMs: 200});
        const {chats, notices} = await openWindow();
        chats.setVisible(SEEN);
        say(chats, "慢慢说");
        await until("在跑", () => row(chats)?.status === "running");
        await chats.remove(chats.selected.value!);
        expect(notices).toEqual(["externalChats.actionFailed"]);
        expect(chats.selected.value).not.toBeNull();
        chats.act({type: "composer.stop"});
        await until("停下了", () => chats.ctx.value.run.status === "idle");
    }, 60_000);
});

test("消息里的 project:// 只在同一部作品的窗口里打开", async () => {
    const {chats, opened} = await openWindow();
    chats.setVisible(SEEN);
    say(chats, "你好");
    await answered(chats, 1);
    chats.act({type: "reference.open", target: "project://one.md"});
    expect(opened).toEqual(["project://one.md"]);
});

describe("双外部引擎（Codex 与 Antigravity）", () => {
    test("Codex 未登录时可一键切到 Antigravity 正常说话；新对话各自记住引擎与未发出的模型选择；列表支持按引擎过滤", async () => {
        await codex.behave({loggedOut: true});
        const memory: Memory = {drafts: new Map(), recent: null};
        const first = await openWindow(memory);
        first.chats.setVisible(SEEN);
        await until("Codex 未登录提示卡", () => first.chats.ctx.value.availability.status === "profile-unavailable");

        // 切到 Antigravity：立刻加载 Antigravity 模型目录并恢复可发送态。
        first.chats.selectRuntime("antigravity");
        await until("Antigravity 模型已就绪", () => first.chats.ctx.value.availability.status === "ready" && first.chats.ctx.value.composer.models.length === 5);
        first.chats.act({type: "model.set", modelKey: "gemini-4-carbon"});
        first.chats.act({type: "thinking.set", level: "low"});
        first.close();

        // 重新打开窗口且尚无选中对话时，恢复上次选中的 Antigravity 及未发出的模型。
        const second = await openWindow(memory);
        second.chats.setVisible(SEEN);
        await until("恢复到 Antigravity 草稿模型", () => second.chats.draftRuntime.value === "antigravity" && second.chats.ctx.value.composer.modelKey === "gemini-4-carbon");
        expect(second.chats.ctx.value.composer.thinking).toBe("low");
        say(second.chats, "用 Antigravity 聊聊");
        await answered(second.chats, 1);
        expect(second.chats.ctx.value.session).toMatchObject({profileName: "Antigravity"});
        const agyChatId = second.chats.selected.value!;

        // 恢复 Codex 登录后，用 openFor("codex") 切去建一场 Codex 对话，验证列表按引擎过滤。
        await codex.behave({});
        second.chats.openFor("codex");
        expect(second.chats.selected.value).toBeNull();
        expect(second.chats.activeRuntime.value).toBe("codex");
        await until("Codex 恢复可用", () => second.chats.ctx.value.availability.status === "ready");
        say(second.chats, "用 Codex 聊聊");
        await answered(second.chats, 1);
        const codexChatId = second.chats.selected.value!;

        second.chats.list.toggleProfile("antigravity");
        expect(second.chats.list.items.value.every((entry) => entry.iconTitle === "Antigravity")).toBe(true);
        expect(second.chats.list.items.value.some((entry) => entry.id === agyChatId)).toBe(true);
        expect(second.chats.list.items.value.some((entry) => entry.id === codexChatId)).toBe(false);
        second.chats.list.toggleProfile("antigravity");
        expect(second.chats.list.items.value.some((entry) => entry.id === codexChatId)).toBe(true);

        second.chats.act({type: "session.select", sessionId: agyChatId});
        await until("切回 Antigravity 对话加载完成", () => second.chats.ctx.value.session?.id === agyChatId && second.chats.ctx.value.messages.length >= 2);
        second.chats.act({type: "model.manage"});
        expect(second.opened).toContain("manager:antigravity");
    }, 60_000);

    test("前端图片附件与不支持看图拦截：上传暂存图、模型或引擎不支持看图时挡住发送并保留草稿、换支持看图的引擎或模型后立即放行并带图发出", async () => {
        const tinyPng = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64");
        await agy.behave({promptImage: false});
        await codex.behave({textOnlySmall: true});
        const {chats} = await openWindow();
        await Promise.all([chats.antigravity.load({reconnect: true}), chats.codex.load({reconnect: true})]);
        chats.setVisible(SEEN);
        chats.selectRuntime("antigravity");
        await until("Antigravity 模型目录（均不支持图片）已加载", () => chats.ctx.value.composer.models.length === 5 && chats.ctx.value.composer.models.every((m) => m.supportsImages === false));
        expect(chats.ctx.value.interaction.canRegisterImages).toBe(true);

        // 添加图片到草稿。
        const file = new File([tinyPng], "draft-map.png", {type: "image/png"});
        chats.act({type: "composer.attachmentAdded", localId: "loc-1", kind: "image", file});
        await until("图片上传就绪", () => chats.ctx.value.composer.attachments.some((item) => item.localId === "loc-1" && item.state === "ready"));
        const ready = chats.ctx.value.composer.attachments.find((item) => item.localId === "loc-1")!;
        const uri = ready.state === "ready" ? ready.target : "";
        const draftWithImg = `帮我看看这张设定图 ![image #1](${uri})`;
        chats.act({type: "composer.draftChanged", text: draftWithImg});

        // Antigravity 当前声明不支持图片：sendBlockedReason 生效，点发送不会清空草稿也不会建空对话。
        expect(chats.ctx.value.composer.sendBlockedReason).toBeDefined();
        say(chats, draftWithImg);
        expect(chats.selected.value).toBeNull();
        expect(chats.ctx.value.composer.draft.text).toBe(draftWithImg);

        // 切到 Codex：选纯文本模型 fake-small 时同样挡住，换到支持图片的 fake-large 后立刻解除拦截并成功发出！
        chats.selectRuntime("codex");
        await until("Codex 模型目录已加载", () => chats.ctx.value.composer.models.some((m) => m.key === "fake-small"));
        chats.act({type: "model.set", modelKey: "fake-small"});
        expect(chats.ctx.value.composer.sendBlockedReason).toBeDefined();

        chats.act({type: "model.set", modelKey: "fake-large"});
        expect(chats.ctx.value.composer.sendBlockedReason).toBeUndefined();
        chats.act({type: "composer.fill", text: draftWithImg});
        say(chats, draftWithImg);
        await answered(chats, 1);
        expect(replies(chats)[0]!.text).toContain(`[收到本地图片 1 张:${String(tinyPng.byteLength)}B]`);

        // S2：已有对话（第 2 轮起）上传未发送草稿图同样走 .staging/draft-*，不提前污染 <chatId>/media/，移除草稿附件后立即从暂存区清掉。
        const existingChatId = chats.selected.value!;
        const secondPng = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
        const secondFile = new File([secondPng], "turn2-draft.png", {type: "image/png"});
        chats.act({type: "composer.attachmentAdded", localId: "loc-2", kind: "image", file: secondFile});
        await until("第 2 轮草稿图片上传就绪", () => chats.ctx.value.composer.attachments.some((item) => item.localId === "loc-2" && item.state === "ready"));
        const turn2Ready = chats.ctx.value.composer.attachments.find((item) => item.localId === "loc-2")!;
        const turn2Uri = turn2Ready.state === "ready" ? turn2Ready.target : "";
        expect(turn2Uri).toMatch(/^extchat-media:\/\/draft-[0-9a-f-]+\/[0-9a-f]{64}\.png$/u);
        const turn2FilePart = turn2Uri.slice(turn2Uri.lastIndexOf("/") + 1);
        const origin = new URL(server.url!).origin;
        // 永久对话 media 路由尚无此未发文件（404），草稿暂存路由可读（200）；移除后草稿暂存路由立即 404。
        expect((await fetch(`${origin}/api/nbook.agent/external-chats/media/${existingChatId}/${turn2FilePart}`)).status).toBe(404);
        const turn2DraftScope = turn2Uri.slice("extchat-media://".length, turn2Uri.lastIndexOf("/"));
        expect((await fetch(`${origin}/api/nbook.agent/external-chats/media/${turn2DraftScope}/${turn2FilePart}`)).status).toBe(200);
        chats.act({type: "composer.attachmentRemoved", localId: "loc-2"});
        await waitUntil("第 2 轮移除草稿图后暂存立即回收", async () => (await fetch(`${origin}/api/nbook.agent/external-chats/media/${turn2DraftScope}/${turn2FilePart}`)).status === 404 || null, {timeoutMs: 20_000});
    }, 60_000);
});
