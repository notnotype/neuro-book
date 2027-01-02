/**
 * 对话宿主接真实的服务端（docs/specs/agent/conversation.md 输出 1、5–14）：配置场地里起 `nbook.agent`，窗口经真实的远程合同调用，模型是本机端点。
 */

import {afterAll, afterEach, beforeAll, describe, expect, test} from "bun:test";
import {mkdir, readFile, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import type {SessionApi} from "@notnotype/nb-harness/kernel/contracts";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {defineExtension, defineProfile} from "@notnotype/nb-harness/kernel";
import type {SessionOwner} from "@notnotype/nb-harness/kernel/contracts";
import {defineEntry} from "@notnotype/nb-runtime/plugins";
import type {ContributionDeclarations, PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {computed, shallowRef, watch} from "vue";
import {RELOAD_DELAY_MS} from "nbook/plugins/settings/backend/layer-owner";
import {PROVIDERS_SECTION, ROLES_SECTION} from "nbook/plugins/models/shared/contracts";
import {testTextPort} from "nbook/shared/testing/text-port";
import {definitionAt, productPlugins} from "nbook/manifest";
import {commandsPlugin} from "nbook/plugins/commands/shared/plugin";
import {editorBrowserPlugin} from "nbook/plugins/editor/web/plugin";
import {filesBrowserPlugin} from "nbook/plugins/files/web/plugin";
import {markdownBrowserPlugin} from "nbook/plugins/markdown/web/plugin";
import {projectsBrowserPlugin} from "nbook/plugins/projects/web/plugin";
import {statePlugin} from "nbook/plugins/state/shared/plugin";
import {storageBackendPlugin} from "nbook/plugins/storage/backend/plugin";
import {storageBrowserPlugin} from "nbook/plugins/storage/web/plugin";
import {workbenchBrowserPlugin} from "nbook/plugins/workbench/web/plugin";
import type {AgentConversationContext, AssistantMessageView, ComposerModelView, MessageView, PendingApprovalView, PendingInputView, PendingQuestionsView} from "@notnotype/nb-agent-ui";

import {EVENT_INLINE_BYTES} from "./backend/frames";
import {noticeSummary} from "./shared/remote";
import type {RemoteFrame} from "./shared/remote";
import {MAIN_PROFILE} from "./shared/contracts";
import type {ProfileEntry} from "./shared/contracts";
import {AGENT_MODES_EXTENSION} from "./shared/permissions";
import type {Rule} from "./shared/permissions";
import {agentExtension, agentProfile, agentTool} from "./shared/points";
import {validOwnerRoots} from "./shared/owner-roots";
import {AGENT_TEXT_NAMESPACE} from "./shared/text";
import {pack, receiptTitle, shortReceipt} from "./backend/jobs/receipt";
import type {Job} from "./backend/jobs/center";
import {resultOf} from "./backend/subagents/result";
import {boxPlugin} from "./testing/box-plugin";
import {fakeEndpoint, localModelSettings} from "./testing/endpoint";
import type {FakeEndpoint} from "./testing/endpoint";
import {agentWorld} from "./testing/world";
import type {AgentWorld, SessionsClient} from "./testing/world";
import {createAgentActivity} from "./web/activity";
import {createContactOpener} from "./web/contact-opener";
import type {ContactOpener} from "./web/contact-opener";
import type {OwnerContact, OwnerContactsState, OwnerReminder, SessionOwnerProvider} from "./shared/contracts";
import {gatedProvider} from "./web/owner-providers";
import {agentBrowserPlugin} from "./web/plugin";
import {createRecentSessions, createSessionList} from "./web/session-list";
import {agentCatalogs} from "./web/text";
import {displayToolName} from "./web/approval-view";
import {pendingWithin} from "./web/pending-view";
import {activeCallsOf, createSessionHost, RELEASE_DELAY_MS} from "./web/session-host";
import type {PaintStart, SessionHost, SessionHostDeps, SessionOwners} from "./web/session-host";
import type {JobItem, TreeItem} from "./shared/subagents";
import {OPEN_REQUEST_ACTION, OPEN_REQUESTS_ACTION} from "./web/request-entries";
import {blockedText, createApprovalModeModel} from "./web/approval-mode-control";
import type {ApprovalModeModel} from "./web/approval-mode-control";

let root = "";
let counter = 0;
let endpoint: FakeEndpoint;
const worlds: AgentWorld[] = [];
const hosts: SessionHost[] = [];
/** 别处嵌的审批模式控件的模型（输出 67）：在关场地之前取消订阅。 */
const controls: ApprovalModeModel[] = [];

beforeAll(async () => {
    root = await createTestTmpRoot("neuro-book-agent", "session-host");
    endpoint = fakeEndpoint();
});
afterEach(async () => {
    for (const control of controls.splice(0)) control.dispose();
    for (const host of hosts.splice(0)) host.dispose();
    // 没放行的闸门放掉：工具挂着时场地关不干净。
    toolGate?.release();
    toolGate = null;
    endpoint.reset();
    for (const world of worlds.splice(0)) await world.close();
});
afterAll(async () => {
    endpoint.stop();
    if (root !== "") await rm(root, {recursive: true, force: true});
});

const PROFILE = "test.sh.main";
/** 第三方插件的 Profile：声明里按 id 引用模式扩展，工具里没有 `switch_mode`（Agent 不能主动切，用户能切）。 */
const MODAL_PROFILE = "test.sh.modal";
/** 带“等闸门”工具的 Profile：运行停在工具执行中，停止要等闸门放行才收口（“停止进行中”的窗口由此造出）。 */
const GATED_PROFILE = "test.sh.gated";
const GATE_TOOL = "test.sh.gate";
/** 当前用例的闸门：工具开始执行时 `reached` 完成，`release` 放行；工具不听取消信号，所以停止收口要等放行。没有造闸门时工具直接返回。 */
let toolGate: {readonly reached: Promise<void>; readonly release: () => void; readonly enter: () => Promise<void>} | null = null;
function newToolGate(): NonNullable<typeof toolGate> {
    let arrived!: () => void;
    let release!: () => void;
    const reached = new Promise<void>((resolve) => { arrived = resolve; });
    const opened = new Promise<void>((resolve) => { release = resolve; });
    toolGate = {reached, release, enter: async () => { arrived(); await opened; }};
    return toolGate;
}
const TOOLS = ["read", "write", "edit", "shell", "ask-form"].map((name) => `nbook.agent.${name}`);

function testPlugin(): PluginDefinition {
    const profile = agentProfile(PROFILE, {name: "测试", description: "测试用", icon: "i-lucide-feather", tools: {required: TOOLS, optional: []}});
    const gated = agentProfile(GATED_PROFILE, {name: "闸门", description: "测试用", tools: {required: [...TOOLS, GATE_TOOL], optional: []}});
    const gate = agentTool(GATE_TOOL, {description: "停在闸门上，放行后才返回", parameters: {type: "object", properties: {}}, version: "1", effect: "read", providerName: "gate"});
    const modal = agentProfile(MODAL_PROFILE, {name: "有模式", description: "测试用", tools: {required: TOOLS, optional: []}, referencedExtensions: [AGENT_MODES_EXTENSION]});
    return {id: "test.sh", entries: [defineEntry({
        id: "server",
        location: "server",
        activationEvents: ["onStartup", profile.activationEvent, modal.activationEvent, gated.activationEvent, gate.activationEvent],
        contributions: [profile.contribution, modal.contribution, gated.contribution, gate.contribution],
        activate: () => ({contributions: {"agent.tools": {[GATE_TOOL]: {create: () => ({execute: async () => { await toolGate?.enter(); return "放行了"; }})}}, "agent.profiles": {
            [GATED_PROFILE]: defineProfile({id: GATED_PROFILE, version: "1", name: GATED_PROFILE, description: "测试用", system: "测试。", tools: {required: [...TOOLS, GATE_TOOL]}}),
            [PROFILE]: defineProfile({id: PROFILE, version: "1", name: PROFILE, description: "测试用", system: "测试。", tools: {required: TOOLS}}),
            [MODAL_PROFILE]: defineProfile({id: MODAL_PROFILE, version: "1", name: MODAL_PROFILE, description: "测试用", system: "测试。", tools: {required: TOOLS}}),
        }}}),
    })]};
}

/** `extra` 盖在本机端点的设置上（例如多加一家服务商）。`dir` 给了时在这个目录起（重启：同一个状态根再起一次）。 */
/** 多数用例要看得到审批，所以新会话缺省设成先问；产品的缺省是都放手。 */
async function world(extra: Readonly<Record<string, unknown>> = {}, dir?: string, plugins: readonly PluginDefinition[] = []): Promise<AgentWorld> {
    counter += 1;
    const created = await agentWorld(dir ?? join(root, `w${String(counter)}`), {plugins: [testPlugin(), ...plugins], userSettings: {...localModelSettings(endpoint.baseUrl, {compactionRole: true}), "nbook.agent/approvalMode": "ask", ...extra}});
    worlds.push(created);
    return created;
}

interface Harness {
    readonly host: SessionHost;
    readonly client: SessionsClient;
    readonly recent: {value: string | null};
    readonly copied: string[];
    /** 每次打开设置给的去处；不带去处时是 null。 */
    readonly settingsOpened: ({readonly section: string; readonly focus?: string; readonly layer?: string} | null)[];
    readonly requestsOpened: {readonly sessionId: string; readonly request?: number}[];
    ctx(): AgentConversationContext;
}

let windows = 0;
async function harness(w: AgentWorld, overrides: Partial<SessionHostDeps> = {}): Promise<Harness> {
    windows += 1;
    const {client} = await w.window(`sh-${String(windows)}`);
    const recent = {value: null as string | null};
    const copied: string[] = [];
    const settingsOpened: ({readonly section: string; readonly focus?: string; readonly layer?: string} | null)[] = [];
    const requestsOpened: {readonly sessionId: string; readonly request?: number}[] = [];
    const host = createSessionHost({
        remote: client,
        project: null,
        projectName: null,
        now: () => w.settings.clock.now(),
        schedule: (run, delay) => w.settings.clock.schedule(run, delay),
        // 键原样交回；语言映射取中文（模式的显示名是两端共用的语言映射）。
        text: {t: (value: unknown) => (typeof value === "string" ? value : "key" in (value as object) ? (value as {key: string}).key : (value as Record<string, string>)["zh-CN"]), variants: () => []} as never,
        newId: () => crypto.randomUUID(),
        recent: {read: async () => recent.value, write: (id) => {
            recent.value = id;
        }},
        warnCost: () => 0,
        resumeMode: () => "merge",
        rememberRules: async () => ({ok: true}),
        models: () => [{key: "local/m", label: "M", supportsImages: false}],
        roles: () => null,
        groups: () => [],
        providers: () => null,
        drafts: {read: async () => null, write: () => undefined},
        attachments: {upload: async () => ({ok: false, code: "not-used"})},
        profiles: () => [{key: PROFILE, name: "测试", description: "", source: "test", status: "ok", icon: "i-lucide-feather"}],
        copy: (value) => void copied.push(value),
        openSettings: (target) => void settingsOpened.push(target ?? null),
        openRequests: (target) => void requestsOpened.push(target),
        openAddress: () => undefined,
        openLink: () => undefined,
        skills: {selected: () => undefined, address: () => null},
        ownerRoots: new Map(),
        report: (code, message) => {
            throw new Error(`host reported ${code}: ${message}`);
        },
        ...overrides,
    });
    hosts.push(host);
    return {host, client, recent, copied, settingsOpened, requestsOpened, ctx: () => host.ctx.value};
}

const assistants = (messages: readonly MessageView[]) => messages.filter((message): message is AssistantMessageView => message.kind === "assistant");
const until = <T>(what: string, check: () => T | Promise<T>) => waitUntil(what, check, {timeoutMs: 15_000});
const idle = (h: Harness) => until("运行结束", () => h.ctx().run.status === "idle");
const approvals = (ctx: AgentConversationContext) => ctx.pendingInputs.filter((item): item is PendingApprovalView => item.kind === "approval");

async function started(w: AgentWorld, overrides: Partial<SessionHostDeps> = {}): Promise<Harness> {
    const h = await harness(w, overrides);
    expect(await h.host.create(PROFILE)).not.toBeNull();
    return h;
}

/** 用户在服务端说一句并等这一轮跑完（回复由 `endpoint.script` 先排好）。 */
async function say(w: AgentWorld, id: string, text: string): Promise<void> {
    const view = w.service.session(id);
    const sent = await view.send({commandId: crypto.randomUUID(), input: {text}});
    if (!sent.ok || sent.value.runId === null) throw new Error(`could not say: ${JSON.stringify(sent)}`);
    await view.waitRun(sent.value.runId);
}

/** 聊 `rounds` 轮：“第 N 问”、“第 N 答”。25 轮以上时路径超过一页，打开要分几次取。 */
async function chat(w: AgentWorld, id: string, rounds: number): Promise<void> {
    for (let round = 0; round < rounds; round += 1) {
        endpoint.script(`第 ${String(round)} 答`);
        await say(w, id, `第 ${String(round)} 问`);
    }
}

const userTexts = (h: Harness): string[] => h.ctx().messages.flatMap((message) => (message.kind === "user" ? [message.blocks.flatMap((block) => (block.kind === "text" ? [block.text] : [])).join("")] : []));

/** 路径的第一页照常交回，第二页起等 `release`：停在“最近几轮已显示、其余还在取”。 */
function gatedPages(client: SessionsClient): {readonly remote: SessionsClient; readonly release: () => void} {
    const gate = Promise.withResolvers<void>();
    let reads = 0;
    const pathPage: SessionsClient["pathPage"] = async (input) => {
        reads += 1;
        if (reads > 1) await gate.promise;
        return client.pathPage(input);
    };
    return {remote: Object.create(client, {pathPage: {value: pathPage}}) as SessionsClient, release: () => gate.resolve()};
}

/** 可以断线的帧订阅：`drop` 之后的帧丢掉，`restore` 接上并照真实通道那样通知一次重连。 */
function flakyFrames(client: SessionsClient): {readonly remote: SessionsClient; readonly drop: () => void; readonly restore: () => void} {
    let dropped = false;
    const resync = new Set<() => void>();
    const subscribe: SessionsClient["events"]["frames"]["subscribe"] = (input, listener, options) => {
        const onResync = options?.onResync;
        if (onResync !== undefined) resync.add(() => void onResync());
        return client.events.frames.subscribe(input, (frame) => {
            if (!dropped) listener(frame);
        }, options);
    };
    const events = Object.create(client.events, {frames: {value: Object.create(client.events.frames, {subscribe: {value: subscribe}})}});
    return {remote: Object.create(client, {events: {value: events}}) as SessionsClient, drop: () => {
        dropped = true;
    }, restore: () => {
        dropped = false;
        for (const notify of resync) notify();
    }};
}

describe("打开会话（输出 5）", () => {
    test("没有当前会话时第一次发送自动新建主创的会话", async () => {
        const w = await world();
        const h = await harness(w);
        endpoint.script("你好，作者。");
        expect(h.ctx().session).toBeNull();
        expect(h.ctx().availability.status).toBe("ready");
        h.host.act({type: "composer.submit", text: "你好", delivery: "prompt"});
        await until("回复", () => assistants(h.ctx().messages).at(-1)?.text === "你好，作者。");
        await idle(h);
        expect(h.ctx().session).not.toBeNull();
        expect((await w.service.session(h.host.sessionId.value!).snapshot()).profile.id).toBe(MAIN_PROFILE);
    });

    test("路径上有认不出的事件：其余内容照常显示，记一条诊断，重取路径不重复记（输出 78）", async () => {
        const w = await world();
        const first = await started(w);
        endpoint.script("你好，作者。");
        first.host.act({type: "composer.submit", text: "你好", delivery: "prompt"});
        await until("回复", () => assistants(first.ctx().messages).at(-1)?.text === "你好，作者。");
        await idle(first);
        const id = first.host.sessionId.value!;

        // 更新的版本写下的事件：接在路径的末尾，也就是从叶子往回取的第一页后面。
        const {client} = first;
        let pathReads = 0;
        const pathPage: SessionsClient["pathPage"] = async (input) => {
            pathReads += 1;
            const page = await client.pathPage(input);
            if (!page.ok) return page;
            const last = page.value.items.at(-1);
            if (last?.kind !== "event") throw new Error("the last path item is not an inline event");
            return {...page, value: {...page.value, items: [...page.value.items, {...last, event: {...last.event, id: "future-1", type: "somethingNew"}}]}};
        };
        const reported: string[] = [];
        const h = await harness(w, {remote: Object.create(client, {pathPage: {value: pathPage}}), report: (code, message) => void reported.push(`${code}: ${message}`)});
        await h.host.open(id);
        await until("会话载入完", () => h.ctx().availability.status === "ready" || undefined);
        expect(assistants(h.ctx().messages).at(-1)?.text).toBe("你好，作者。");
        const once = [`conversation-event-unrecognized: session ${id}: somethingNew future-1: Unknown event: somethingNew`];
        expect(reported).toEqual(once);
        // 重试换了分支，宿主重取路径：同一条又读到一遍。
        const before = pathReads;
        endpoint.script("第二版。");
        h.host.act({type: "message.retry", messageId: assistants(h.ctx().messages).at(-1)!.id});
        await until("第二版回复", () => assistants(h.ctx().messages).at(-1)?.text === "第二版。");
        await idle(h);
        expect(pathReads).toBeGreaterThan(before);
        expect(reported).toEqual(once);
    });

    test("发一条：乐观消息换成内核确认的；回复与用量到位；重开回到同一个", async () => {
        const w = await world();
        const h = await started(w);
        endpoint.script("这是回复。");
        h.host.act({type: "composer.submit", text: "你好", delivery: "prompt"});
        // 受理之前已经显示，输入框清空。
        expect(h.ctx().composer.draft.text).toBe("");
        await until("回复", () => assistants(h.ctx().messages).at(-1)?.text === "这是回复.".replace(".", "。"));
        await idle(h);
        expect(h.ctx().messages.map((message) => message.kind)).toEqual(["user", "assistant"]);
        expect(h.ctx().messages[0]).not.toHaveProperty("delivery");
        expect(h.ctx().session).toMatchObject({profileName: "测试", profileIcon: "i-lucide-feather"});
        expect(h.ctx().usage.contextLimit).toBeGreaterThan(0);
        expect(h.recent.value).toBe(h.host.sessionId.value);

        const again = await harness(w);
        again.recent.value = h.recent.value;
        await again.host.restore();
        await until("重开", () => again.ctx().messages.length === 2);
        expect(again.host.sessionId.value).toBe(h.host.sessionId.value);
    });

    test("会话的 Profile 显示名：目录没读到时为空串（不露出原始 key），读到后换成显示名", async () => {
        const w = await world();
        const catalog = shallowRef<readonly ProfileEntry[]>([]);
        const h = await harness(w, {profiles: () => catalog.value});
        expect(await h.host.create(PROFILE)).not.toBeNull();
        await until("会话打开", () => h.ctx().session !== null && h.ctx().availability.status !== "loading");
        expect(h.ctx().session?.profileName).toBe("");
        catalog.value = [{key: PROFILE, name: "测试", description: "", source: "test", status: "ok", icon: "i-lucide-feather"}];
        await until("目录到了", () => h.ctx().session?.profileName === "测试");
    });

    test("打开过程中：视图显示加载中；快照之后、路径之前的状态变化不丢", async () => {
        const w = await world();
        const first = await started(w);
        const id = first.host.sessionId.value!;
        let openPath = () => undefined as void;
        const pathGate = new Promise<void>((resolve) => {
            openPath = resolve;
        });
        const gated = new Proxy(first.client, {get(target, key, receiver) {
            if (key !== "pathPage") return Reflect.get(target, key, receiver);
            return async (input: never) => {
                await pathGate;
                return target.pathPage(input);
            };
        }}) as SessionsClient;
        const h = await harness(w, {remote: gated});
        const opening = h.host.open(id);
        await until("开始加载", () => h.ctx().availability.status === "loading");
        endpoint.script({tool: "write", args: {path: "profile://一.md", content: "内容"}}, "好了");
        // 路径还没取回来时，别的窗口发了一条，运行进了等批准。
        first.host.act({type: "composer.submit", text: "写", delivery: "prompt"});
        await until("服务端在等批准", async () => (await w.service.session(id).snapshot()).status.state === "waiting");
        openPath();
        await opening;
        await until("这个窗口也知道在等批准", () => h.ctx().run.status === "waiting" && approvals(h.ctx()).length === 1);
        expect(h.ctx().availability.status).toBe("ready");
        first.host.act({type: "input.submit", batchKey: approvals(first.ctx())[0]!.id, resolutions: {kind: "approval", decision: "allow"}});
        await idle(first);
    });

    test("长会话先显示最近几轮；补齐期间的帧不漏不重；往上翻补出更早的，之后的新回复不挤走读到的开头", async () => {
        const w = await world();
        const first = await started(w);
        const id = first.host.sessionId.value!;
        await chat(w, id, 25);
        const pages = gatedPages(first.client);
        const h = await harness(w, {remote: pages.remote});
        const opening = h.host.open(id);
        await until("最近几轮先可读", () => assistants(h.ctx().messages).at(-1)?.text === "第 24 答");
        expect(h.ctx().availability.status).toBe("loading");
        expect(h.ctx().history).toEqual({hasMore: true, loading: true, error: null});
        expect(userTexts(h)).not.toContain("第 0 问");
        // 先给的也是完整的一轮：从用户的话开始。
        expect(h.ctx().messages[0]!.kind).toBe("user");

        // 别的窗口在补齐期间又聊了一轮。
        endpoint.script({chunks: ["补齐期间", "到达的", "回复"]});
        await say(w, id, "别的窗口发来");
        pages.release();
        await opening;
        await until("补齐期间的回复到位", () => assistants(h.ctx().messages).at(-1)?.text === "补齐期间到达的回复");
        expect(h.ctx().availability.status).toBe("ready");
        expect(h.ctx().history).toEqual({hasMore: true, loading: false, error: null});
        expect(h.ctx().messages.length).toBeLessThan(52);
        expect(h.ctx().messages[0]!.kind).toBe("user");

        h.host.act({type: "history.loadPrevious"});
        expect(h.ctx().history.loading).toBe(true);
        await until("更早的补出来", () => !h.ctx().history.loading);
        expect(h.ctx().history.hasMore).toBe(false);
        expect(userTexts(h)).toEqual([...Array.from({length: 25}, (_, round) => `第 ${String(round)} 问`), "别的窗口发来"]);
        expect(new Set(h.ctx().messages.map((message) => message.id)).size).toBe(52);

        const start = h.ctx().messages[0]!.id;
        endpoint.script("新一条");
        h.host.act({type: "composer.submit", text: "继续", delivery: "prompt"});
        await until("新回复到位", () => assistants(h.ctx().messages).at(-1)?.text === "新一条");
        expect(h.ctx().messages[0]!.id).toBe(start);
        await idle(h);
    });

    test("补齐之前：看得到在等批准的那一轮，但不给待答事项，不能编辑和重试；补齐之后都有", async () => {
        const w = await world();
        const first = await started(w);
        const id = first.host.sessionId.value!;
        await chat(w, id, 25);
        endpoint.script({tool: "write", args: {path: "profile://一.md", content: "内容"}}, "好了");
        first.host.act({type: "composer.submit", text: "写", delivery: "prompt"});
        await until("在等批准", () => approvals(first.ctx()).length === 1);

        const pages = gatedPages(first.client);
        const h = await harness(w, {remote: pages.remote});
        const opening = h.host.open(id);
        await until("最近几轮先可读", () => userTexts(h).at(-1) === "写");
        expect(h.ctx().pendingInputs).toEqual([]);
        expect(h.ctx().interaction.canMutateHistory).toBe(false);
        expect(h.ctx().composer.resume).toBeNull();
        const earlier = h.ctx().messages.find((message) => message.kind === "user")!.id;
        h.host.act({type: "message.editStart", messageId: earlier});
        h.host.act({type: "message.retry", messageId: earlier});
        expect(h.ctx().editing).toBeNull();

        pages.release();
        await opening;
        expect(approvals(h.ctx())).toHaveLength(1);
        expect(h.ctx().interaction.canMutateHistory).toBe(true);
        // 补齐之前点的重试没有排着等到现在才做：日志里没有多出分支。
        expect(await w.service.session(id).branchPoints()).toEqual([]);
        h.host.act({type: "message.editStart", messageId: earlier});
        expect(h.ctx().editing).toMatchObject({messageId: earlier});
        h.host.act({type: "input.submit", batchKey: approvals(h.ctx())[0]!.id, resolutions: {kind: "approval", decision: "allow"}});
        await idle(h);
    });

    test("补齐途中断线又重连：断线期间丢的那一轮也补上，不误报打不开", async () => {
        const w = await world();
        const first = await started(w);
        const id = first.host.sessionId.value!;
        await chat(w, id, 25);
        const pages = gatedPages(first.client);
        const line = flakyFrames(pages.remote);
        const h = await harness(w, {remote: line.remote});
        const opening = h.host.open(id);
        await until("最近几轮先可读", () => assistants(h.ctx().messages).at(-1)?.text === "第 24 答");
        line.drop();
        endpoint.script("断线时的回复");
        await say(w, id, "断线时的话");
        line.restore();
        pages.release();
        await opening;
        await until("断线期间的那一轮补上", () => assistants(h.ctx().messages).at(-1)?.text === "断线时的回复");
        expect(h.ctx().availability.status).toBe("ready");
        expect(new Set(h.ctx().messages.map((message) => message.id)).size).toBe(h.ctx().messages.length);
    });

    test("打开之后重连：翻出来的更早内容还在，不缩回最近一段", async () => {
        const w = await world();
        const first = await started(w);
        const id = first.host.sessionId.value!;
        await chat(w, id, 45);
        const line = flakyFrames(first.client);
        const h = await harness(w, {remote: line.remote});
        await h.host.open(id);
        const recent = h.ctx().messages.length;
        h.host.act({type: "history.loadPrevious"});
        await until("补出一段", () => !h.ctx().history.loading);
        const start = h.ctx().messages[0]!.id;
        expect(h.ctx().messages.length).toBeGreaterThan(recent);
        expect(h.ctx().history.hasMore).toBe(true);
        line.drop();
        endpoint.script("断线时的回复");
        await say(w, id, "断线时的话");
        line.restore();
        await until("重连后补上", () => assistants(h.ctx().messages).at(-1)?.text === "断线时的回复");
        expect(h.ctx().messages[0]!.id).toBe(start);
    });

    test("补齐途中切到别的会话：迟到的旧页不进新会话", async () => {
        const w = await world();
        const first = await started(w);
        const id = first.host.sessionId.value!;
        await chat(w, id, 25);
        const other = await started(w);
        const otherId = other.host.sessionId.value!;
        endpoint.script("另一段的回复");
        await say(w, otherId, "另一段的话");
        const pages = gatedPages(first.client);
        const h = await harness(w, {remote: pages.remote});
        const opening = h.host.open(id);
        await until("最近几轮先可读", () => assistants(h.ctx().messages).at(-1)?.text === "第 24 答");
        const switching = h.host.open(otherId);
        pages.release();
        await Promise.all([opening, switching]);
        expect(h.host.sessionId.value).toBe(otherId);
        expect(h.ctx().availability.status).toBe("ready");
        expect(userTexts(h)).toEqual(["另一段的话"]);
    });

    test("最近用过的会话不在了：显示未选择，记录清掉", async () => {
        const w = await world();
        const h = await harness(w);
        h.recent.value = "不存在的会话";
        await h.host.restore();
        expect(h.host.sessionId.value).toBeNull();
        expect(h.ctx().session).toBeNull();
        expect(h.recent.value).toBeNull();
    });

    test("回退：打开时只有当前路径；订阅期间回退按新叶子重建，不把分支接在一起", async () => {
        const w = await world();
        const h = await started(w);
        const id = h.host.sessionId.value!;
        endpoint.script("一", "二");
        h.host.act({type: "composer.submit", text: "第一问", delivery: "prompt"});
        await until("第一条回复", () => assistants(h.ctx().messages).at(-1)?.text === "一");
        await idle(h);
        h.host.act({type: "composer.submit", text: "第二问", delivery: "prompt"});
        await until("第二条回复", () => assistants(h.ctx().messages).at(-1)?.text === "二");
        await idle(h);

        const view = w.service.session(id);
        const target = (await view.rewindTargets()).find((item) => item.kind === "before-turn" && item.inputText === "第二问")!;
        expect((await view.rewind({commandId: crypto.randomUUID(), to: target.id})).ok).toBe(true);
        await until("重建路径", () => assistants(h.ctx().messages).map((message) => message.text).join() === "一");

        const fresh = await harness(w);
        await fresh.host.open(id);
        await until("打开回退后的会话", () => fresh.ctx().messages.length === 2);
        expect(assistants(fresh.ctx().messages).map((message) => message.text)).toEqual(["一"]);
    });

    test("内联放不下的大事件：经 eventChunk 拼回，后面的帧不插队", async () => {
        const w = await world();
        const h = await started(w);
        // 每段不同：一直重复的文字会被内核当成思考卡住（thinking-loop）。
        const huge = Array.from({length: Math.ceil(EVENT_INLINE_BYTES / 20)}, (_, index) => `第 ${String(index)} 段正文。`).join("\n");
        endpoint.script(huge, "后面这条");
        h.host.act({type: "composer.submit", text: "写长的", delivery: "prompt"});
        await until("大回复", () => assistants(h.ctx().messages).at(-1)?.text === huge);
        await idle(h);
        h.host.act({type: "composer.submit", text: "再来", delivery: "prompt"});
        await until("后面的回复", () => assistants(h.ctx().messages).at(-1)?.text === "后面这条");
        await idle(h);
        expect(h.ctx().messages.map((message) => message.kind)).toEqual(["user", "assistant", "user", "assistant"]);

        const fresh = await harness(w);
        await fresh.host.open(h.host.sessionId.value!);
        await until("重开也拼得回来", () => assistants(fresh.ctx().messages).some((message) => message.text === huge));
    }, 40_000);
});

describe("输入框的草稿跨实例（workbench-shell 输出 47：搭子与消息视图轮流画同一会话）", () => {
    test("打进去的字留在交给新输入框的草稿里，版本不变（已挂着的不重载）", async () => {
        const w = await world();
        const h = await started(w);
        const before = h.ctx().composer.draft.version;
        h.host.act({type: "composer.draftChanged", text: "写了一半"});
        expect(h.ctx().composer.draft).toEqual({text: "写了一半", version: before});
    });
});

describe("发送、稍后发送与停止（输出 6）", () => {
    test("明确被拒：撤掉，文字放回输入框，说明原因", async () => {
        const w = await world();
        const base = await harness(w);
        const rejecting = new Proxy(base.client, {get(target, key, receiver) {
            return key === "send" ? async () => ({ok: false, code: "input-rejected", detail: {code: "lab", by: "lab"}}) : Reflect.get(target, key, receiver);
        }}) as SessionsClient;
        const h = await harness(w, {remote: rejecting});
        await h.host.create(PROFILE);
        h.host.act({type: "composer.submit", text: "不让发的", delivery: "prompt"});
        await until("被拒", () => h.ctx().composer.notice !== undefined);
        expect(h.ctx().messages).toEqual([]);
        expect(h.ctx().composer.draft.text).toBe("不让发的");
        expect(h.ctx().composer.notice).toMatchObject({key: "conversation.reject.inputRejected"});
    });

    test("结果未知：消息标出来；重发用同一个指令 id；服务端其实受理了也不会有两条；能移除", async () => {
        const w = await world();
        const base = await harness(w);
        /** 第一次 `send` 没到服务端就断了；`delivered` 时到了服务端、回应丢了。 */
        let mode: "lost" | "delivered" | "normal" = "lost";
        const seen: string[] = [];
        const flaky = new Proxy(base.client, {get(target, key, receiver) {
            if (key !== "send") return Reflect.get(target, key, receiver);
            return async (input: {sessionId: string; commandId: string; input: {text: string}}) => {
                seen.push(input.commandId);
                const current = mode;
                mode = "normal";
                if (current === "lost") return {ok: false, code: "unknown-outcome"};
                const real = await target.send(input as never);
                return current === "delivered" && real.ok ? {ok: false, code: "unknown-outcome"} : real;
            };
        }}) as SessionsClient;
        const h = await harness(w, {remote: flaky});
        await h.host.create(PROFILE);
        const before = endpoint.requests.length;

        h.host.act({type: "composer.submit", text: "丢了的", delivery: "prompt"});
        await until("标未确认", () => h.ctx().messages[0]?.kind === "user" && (h.ctx().messages[0] as {delivery?: string}).delivery === "unknown");
        const lost = h.ctx().messages[0]!.id;
        endpoint.script("回了");
        h.host.act({type: "message.resend", messageId: lost});
        await until("回复", () => assistants(h.ctx().messages).at(-1)?.text === "回了");
        await idle(h);
        expect(seen[1]).toBe(seen[0]!);
        expect(h.ctx().messages.filter((message) => message.kind === "user")).toHaveLength(1);
        expect(endpoint.requests.length - before).toBe(1);

        mode = "lost";
        h.host.act({type: "composer.submit", text: "不要了", delivery: "prompt"});
        await until("又一条未确认", () => (h.ctx().messages.at(-1) as {delivery?: string}).delivery === "unknown");
        h.host.act({type: "message.dismiss", messageId: h.ctx().messages.at(-1)!.id});
        await until("移除", () => h.ctx().messages.filter((message) => message.kind === "user").length === 1);

        mode = "delivered";
        endpoint.script("这条其实到了");
        h.host.act({type: "composer.submit", text: "到了的", delivery: "prompt"});
        await until("回复", () => assistants(h.ctx().messages).at(-1)?.text === "这条其实到了");
        await idle(h);
        // 内核的 input 事件换掉了乐观消息：只有两条用户消息，没有未确认的残留。
        expect(h.ctx().messages.filter((message) => message.kind === "user").map((message) => (message as {delivery?: string}).delivery)).toEqual([undefined, undefined]);
    });

    test("运行中回车插话、Ctrl 回车稍后发送；待发消息能删、能取出来改；停止时待发消息暂停", async () => {
        const w = await world();
        const h = await started(w);
        const hold = endpoint.hold();
        endpoint.script("第一条回复", "接着的回复");
        h.host.act({type: "composer.submit", text: "开始", delivery: "prompt"});
        await hold.arrived;
        await until("运行中", () => h.ctx().run.status === "running");
        h.host.act({type: "composer.submit", text: "排一条", delivery: "followup"});
        await until("进了待发消息列表", () => h.ctx().composer.queued.length === 1);
        expect(h.ctx().composer.queued[0]).toMatchObject({text: "排一条", delivery: "followup"});
        // 输入框里有没发的字：取出来接在后面，不丢。
        h.host.act({type: "composer.draftChanged", text: "正在写的"});
        h.host.act({type: "queued.edit", id: h.ctx().composer.queued[0]!.id});
        await until("取出到输入框", () => h.ctx().composer.draft.text === "正在写的\n排一条");
        await until("从队列拿掉了", () => h.ctx().composer.queued.length === 0);
        h.host.act({type: "composer.submit", text: "改过的", delivery: "followup"});
        await until("改过的重新排上", () => h.ctx().composer.queued[0]?.text === "改过的");
        h.host.act({type: "composer.submit", text: "要删的", delivery: "followup"});
        await until("两条", () => h.ctx().composer.queued.length === 2);
        h.host.act({type: "queued.remove", id: h.ctx().composer.queued[1]!.id});
        await until("删了", () => h.ctx().composer.queued.length === 1);

        h.host.act({type: "composer.stop"});
        expect(h.ctx().stopRequestedAt).toBeDefined();
        hold.release();
        await idle(h);
        // 服务端的缓冲区：运行收口时不带 keepQueue 会清空，事件和状态帧的先后这里不依赖。
        const view = w.service.session(h.host.sessionId.value!);
        await until("停止受理了", async () => (await view.log({afterSeq: 0})).events.some((event) => event.type === "commandAccepted" && (event.data as {name: string}).name === "abort"));
        expect((await view.snapshot()).buffer.map((item) => item.input.text)).toEqual(["改过的"]);
        await until("待发消息还在", () => h.ctx().composer.queued.length === 1);
        expect(h.ctx().stopRequestedAt).toBeUndefined();
    });
});

describe("暂停的待发消息与继续（conversation.md 输出 47–50）", () => {
    const textOf = (message: MessageView): string => (message as {blocks: {text?: string}[]}).blocks.map((block) => block.text ?? "").join("");
    const userTexts = (h: Harness): string[] => h.ctx().messages.filter((message) => message.kind === "user").map(textOf);

    /** 开一轮挂着，排 `queued` 几条，再停下：排的话都留着。 */
    async function stoppedWithHeld(h: Harness, queued: readonly string[]): Promise<void> {
        const hold = endpoint.hold();
        endpoint.script("第一条回复");
        h.host.act({type: "composer.submit", text: "开始", delivery: "prompt"});
        await hold.arrived;
        await until("运行中", () => h.ctx().run.status === "running");
        for (const text of queued) h.host.act({type: "composer.submit", text, delivery: "followup"});
        await until("都排上", () => h.ctx().composer.queued.length === queued.length);
        expect(h.ctx().interaction.stopClearing).toEqual({count: queued.length});
        h.host.act({type: "composer.stop"});
        hold.release();
        await idle(h);
        await until("留着", () => h.ctx().composer.queued.every((item) => item.held !== undefined) && h.ctx().composer.queued.length === queued.length);
    }

    test("输出 48、49：停止后排的话留着、写明原因，只有空闲时没有停止的第二个选项；空着继续、只留一条时放行它接着跑", async () => {
        const w = await world();
        const h = await started(w);
        await stoppedWithHeld(h, ["排一条"]);
        expect(h.ctx().composer.queued[0]).toMatchObject({text: "排一条", held: {reason: "conversation.held.stoppedByYou"}});
        expect(h.ctx().composer.queued[0]!.author).toBeUndefined();
        expect(h.ctx().interaction.stopClearing).toBeNull();
        endpoint.script("处理了排的那条");
        h.host.act({type: "run.continue"});
        await until("接着跑完", () => assistants(h.ctx().messages).at(-1)?.text === "处理了排的那条");
        await idle(h);
        expect(h.ctx().composer.queued).toEqual([]);
        expect(userTexts(h).at(-1)).toBe("排一条");
    });

    test("输出 49：停止并清空待发消息，缓冲区不留", async () => {
        const w = await world();
        const h = await started(w);
        const hold = endpoint.hold();
        endpoint.script("第一条回复");
        h.host.act({type: "composer.submit", text: "开始", delivery: "prompt"});
        await hold.arrived;
        await until("运行中", () => h.ctx().run.status === "running");
        h.host.act({type: "composer.submit", text: "排一条", delivery: "followup"});
        await until("排上", () => h.ctx().composer.queued.length === 1);
        h.host.act({type: "composer.stop", clearQueue: true});
        hold.release();
        await idle(h);
        await until("清空", () => h.ctx().composer.queued.length === 0);
        expect((await w.service.session(h.host.sessionId.value!).snapshot()).buffer).toEqual([]);
    });

    test("输出 47、50：合并时用户留着的话与写的字合成一条（入队顺序、空一行），合成的一条换掉留着的", async () => {
        const w = await world();
        const h = await started(w);
        await stoppedWithHeld(h, ["排一", "排二"]);
        endpoint.script("三句一起处理了");
        h.host.act({type: "composer.submit", text: "新的话", delivery: "prompt"});
        await until("跑完", () => assistants(h.ctx().messages).at(-1)?.text === "三句一起处理了");
        await idle(h);
        expect(userTexts(h).at(-1)).toBe("排一\n\n排二\n\n新的话");
        expect(h.ctx().composer.queued).toEqual([]);
        expect(h.ctx().messages.some((message) => (message as {delivery?: string}).delivery !== undefined)).toBe(false);
    });

    test("输出 47、50：保留原补充说明与稍后发送时空着继续放行，各自一条按先后顺序跑；恢复方式在点继续时现读", async () => {
        const w = await world();
        let mode: "merge" | "keep" = "keep";
        const h = await started(w, {resumeMode: () => mode});
        await stoppedWithHeld(h, ["排一", "排二"]);
        endpoint.script("处理了一", "处理了二");
        h.host.act({type: "run.continue"});
        await until("都跑完", () => assistants(h.ctx().messages).at(-1)?.text === "处理了二");
        await idle(h);
        expect(userTexts(h).slice(-2)).toEqual(["排一", "排二"]);

        // 同一个宿主里改成合并：下一次继续按新的方式走。
        mode = "merge";
        await stoppedWithHeld(h, ["再一", "再二"]);
        endpoint.script("合成的处理了");
        h.host.act({type: "run.continue"});
        await until("合成的跑完", () => assistants(h.ctx().messages).at(-1)?.text === "合成的处理了");
        await idle(h);
        expect(userTexts(h).at(-1)).toBe("再一\n\n再二");
    });

    test("输出 48–50：宿主排的话混在里面——标出发出者、只能取消，停止清空的条数算它，合并时不并进去、先跑并让合成的一条显示前面还有几条", async () => {
        const w = await world();
        const h = await started(w);
        const id = h.host.sessionId.value!;
        const hosted = w.service.session(id, {asUser: false, source: {label: "日程"}});
        const hold = endpoint.hold();
        endpoint.script("第一条回复");
        h.host.act({type: "composer.submit", text: "开始", delivery: "prompt"});
        await hold.arrived;
        await until("运行中", () => h.ctx().run.status === "running");
        h.host.act({type: "composer.submit", text: "排一", delivery: "followup"});
        h.host.act({type: "composer.submit", text: "排二", delivery: "followup"});
        await until("用户的排上", () => h.ctx().composer.queued.length === 2);
        for (const text of ["日程一", "日程二"]) expect((await hosted.enqueue({commandId: crypto.randomUUID(), input: {text}, mode: "followup"})).ok).toBe(true);
        await until("宿主的排上", () => h.ctx().composer.queued.length === 4);
        expect(h.ctx().composer.queued[2]).toMatchObject({text: "日程一", author: {label: "日程", icon: "i-lucide-puzzle"}, editable: false});
        expect(h.ctx().composer.queued[0]!.author).toBeUndefined();
        // 用户的停止清空全部：条数含宿主排的两条。
        expect(h.ctx().interaction.stopClearing).toEqual({count: 4});
        h.host.act({type: "composer.stop"});
        hold.release();
        await idle(h);
        await until("都留着", () => h.ctx().composer.queued.length === 4 && h.ctx().composer.queued.every((item) => item.held !== undefined));

        const second = endpoint.hold();
        endpoint.script("日程一的回复", "日程二的回复", "合成的处理了");
        h.host.act({type: "composer.submit", text: "新的话", delivery: "prompt"});
        await second.arrived;
        // 宿主的两条先跑，第一条已被取走，合成的一条前面还有 1 条。
        await until("合成的一条在等", () => h.ctx().messages.some((message) => message.kind === "user" && message.ahead === 1));
        second.release();
        await until("跑完", () => assistants(h.ctx().messages).at(-1)?.text === "合成的处理了");
        await idle(h);
        expect(userTexts(h).slice(-3)).toEqual(["日程一", "日程二", "排一\n\n排二\n\n新的话"]);
        const fromHost = h.ctx().messages.find((message) => message.kind === "user" && textOf(message) === "日程一");
        expect(fromHost).toMatchObject({author: {label: "日程", icon: "i-lucide-puzzle"}});
        expect(h.ctx().composer.queued).toEqual([]);

        // 空闲时宿主排的话留着；没有用户留着的话时写字回车照常发送，宿主那条先跑、不并进来。
        expect((await hosted.enqueue({commandId: crypto.randomUUID(), input: {text: "日程又排的"}, mode: "followup"})).ok).toBe(true);
        await until("宿主的留着", () => h.ctx().composer.queued[0]?.held?.reason === "conversation.held.idle");
        endpoint.script("又一条日程的回复", "单独的处理了");
        h.host.act({type: "composer.submit", text: "单独的话", delivery: "prompt"});
        await until("跑完", () => assistants(h.ctx().messages).at(-1)?.text === "单独的处理了");
        await idle(h);
        expect(userTexts(h).slice(-2)).toEqual(["日程又排的", "单独的话"]);
    }, 30_000);

    test("输出 50：运行中写字插话不合并，用户留着的话各自放行、保持原来的排队", async () => {
        const w = await world();
        const h = await started(w);
        await stoppedWithHeld(h, ["排一", "排二"]);
        const hold = endpoint.hold();
        endpoint.script("日程的回复", "回二", "回三", "回四");
        const hosted = w.service.session(h.host.sessionId.value!, {asUser: false, source: {label: "日程"}});
        expect((await hosted.send({commandId: crypto.randomUUID(), input: {text: "日程提醒"}})).ok).toBe(true);
        await hold.arrived;
        await until("运行中", () => h.ctx().run.status === "running");
        // 宿主开的运行里留着用户的话：停止的第二个选项照样在。
        expect(h.ctx().interaction.stopClearing).toEqual({count: 2});
        h.host.act({type: "composer.submit", text: "插一句", delivery: "steer"});
        await until("放行了", () => h.ctx().composer.queued.every((item) => item.held === undefined) && h.ctx().composer.queued.length === 3);
        hold.release();
        await until("都跑完", () => assistants(h.ctx().messages).at(-1)?.text === "回四");
        await idle(h);
        const texts = userTexts(h);
        expect(texts).toEqual(expect.arrayContaining(["插一句", "排一", "排二"]));
        expect(texts.some((text) => text.includes("\n\n"))).toBe(false);
    });

    test("输出 9、50：出错收口且留着不少于两条话时，合并的继续直接 send{replaces} 合成一条：不先 start（出错的那一轮不重发），请求里每句话只出现一次", async () => {
        const w = await world({"nbook.agent/modelRetries": 0});
        const base = await started(w);
        const calls: string[] = [];
        const sends: {replaces?: unknown[]; input: {text: string}}[] = [];
        const watched = new Proxy(base.client, {get(target, key, receiver) {
            if (key === "start" || key === "resume") calls.push(String(key));
            if (key === "send") {
                return async (input: {replaces?: unknown[]; input: {text: string}}) => {
                    sends.push(input);
                    return target.send(input as never);
                };
            }
            return Reflect.get(target, key, receiver);
        }}) as SessionsClient;
        const h = await harness(w, {remote: watched});
        await h.host.open(base.host.sessionId.value!);
        const hold = endpoint.hold();
        endpoint.script({status: 503});
        h.host.act({type: "composer.submit", text: "开始", delivery: "prompt"});
        await hold.arrived;
        await until("运行中", () => h.ctx().run.status === "running");
        for (const text of ["排一", "排二"]) h.host.act({type: "composer.submit", text, delivery: "followup"});
        await until("都排上", () => h.ctx().composer.queued.length === 2);
        hold.release();
        await until("出错并留着", () => h.ctx().composer.resume === "error" && h.ctx().composer.queued.length === 2 && h.ctx().composer.queued.every((item) => item.held !== undefined));
        const before = endpoint.requests.length;

        endpoint.script("合成的处理了");
        h.host.act({type: "run.continue"});
        await until("跑完", () => assistants(h.ctx().messages).at(-1)?.text === "合成的处理了");
        await idle(h);
        expect(calls).toEqual([]);
        expect(sends.at(-1)).toMatchObject({input: {text: "排一\n\n排二"}});
        expect(sends.at(-1)!.replaces).toHaveLength(2);
        // 只多一次请求，里面“开始”只一次、两句排队的话各一次（没有先重发失败的那一轮）。
        expect(endpoint.requests.length - before).toBe(1);
        const body = JSON.stringify(endpoint.requests.at(-1)!.messages);
        for (const text of ["开始", "排一", "排二"]) expect(body.split(text)).toHaveLength(2);
        expect(h.ctx().composer.resume).toBeNull();
    }, 30_000);

    test("输出 50：合并时空着继续被拒不放回合成的文字；结果未知时重发沿用指令 id 与 replaces", async () => {
        const w = await world();
        const base = await started(w);
        await stoppedWithHeld(base, ["排一", "排二"]);
        const sends: {commandId: string; replaces?: unknown}[] = [];
        const replies: ("reject" | "timeout")[] = ["reject", "timeout"];
        const flaky = new Proxy(base.client, {get(target, key, receiver) {
            if (key !== "send") return Reflect.get(target, key, receiver);
            return async (input: {commandId: string; replaces?: unknown}) => {
                sends.push(input);
                const reply = replies.shift();
                if (reply === "reject") return {ok: false, code: "input-rejected"};
                if (reply === "timeout") return {ok: false, code: "timeout"};
                return target.send(input as never);
            };
        }}) as SessionsClient;
        const h = await harness(w, {remote: flaky});
        await h.host.open(base.host.sessionId.value!);
        await until("读到留着的", () => h.ctx().composer.queued.length === 2);
        h.host.act({type: "run.continue"});
        await until("被拒", () => h.ctx().composer.notice !== undefined);
        expect(h.ctx().composer.draft.text).toBe("");
        expect(h.ctx().composer.queued).toHaveLength(2);

        h.host.act({type: "run.continue"});
        await until("结果未知", () => h.ctx().messages.some((message) => (message as {delivery?: string}).delivery === "unknown"));
        endpoint.script("合成的处理了");
        h.host.act({type: "message.resend", messageId: h.ctx().messages.find((message) => (message as {delivery?: string}).delivery === "unknown")!.id});
        await until("跑完", () => assistants(h.ctx().messages).at(-1)?.text === "合成的处理了");
        await idle(h);
        expect(sends).toHaveLength(3);
        expect(sends[2]!.commandId).toBe(sends[1]!.commandId);
        expect(sends[2]!.replaces).toEqual(sends[1]!.replaces);
        expect((sends[1]!.replaces as unknown[]).length).toBe(2);
        expect(userTexts(h).at(-1)).toBe("排一\n\n排二");
    });

    /**
     * 运行中排 `queued` 几条，服务端在请求挂着时停掉、在同一个状态根再起：这次运行按中断收口，排的话转成留着（会话关闭的恢复）。
     * 交回新起的服务端与会话 id。
     */
    async function interruptedWithHeld(queued: readonly string[]): Promise<{readonly w: AgentWorld; readonly id: string}> {
        counter += 1;
        const dir = join(root, `restart-${String(counter)}`);
        const first = await world({}, dir);
        const h = await started(first);
        const hold = endpoint.hold();
        endpoint.script("不会交回的回复");
        h.host.act({type: "composer.submit", text: "开始", delivery: "prompt"});
        await hold.arrived;
        for (const text of queued) h.host.act({type: "composer.submit", text, delivery: "followup"});
        await until("都排上", () => h.ctx().composer.queued.length === queued.length);
        const id = h.host.sessionId.value!;
        worlds.splice(worlds.indexOf(first), 1);
        await first.close();
        hold.release();
        endpoint.reset();
        return {w: await world({}, dir), id};
    }

    /** 记下一个宿主发给内核的 start、resume、send（入参原样），再照常交给真远程。 */
    function recordCalls(client: SessionsClient): {readonly client: SessionsClient; readonly calls: {readonly name: string; readonly input: Record<string, unknown>}[]} {
        const calls: {readonly name: string; readonly input: Record<string, unknown>}[] = [];
        const watched = new Proxy(client, {get(target, key, receiver) {
            if (key !== "start" && key !== "resume" && key !== "send") return Reflect.get(target, key, receiver);
            return async (input: Record<string, unknown>) => {
                calls.push({name: String(key), input});
                return (target[key] as (value: Record<string, unknown>) => Promise<unknown>).call(target, input);
            };
        }}) as SessionsClient;
        return {client: watched, calls};
    }

    /** 开一轮、模型服务答 503 且不重发（出错收口），运行中排 `queued` 几条：出错后话留着。起手的 send 不记进 `calls`。 */
    async function erroredWithHeld(w: AgentWorld, queued: readonly string[], overrides: Partial<SessionHostDeps>): Promise<{readonly h: Harness; readonly calls: ReturnType<typeof recordCalls>["calls"]}> {
        const base = await started(w);
        const recorded = recordCalls(base.client);
        const h = await harness(w, {remote: recorded.client, ...overrides});
        await h.host.open(base.host.sessionId.value!);
        const hold = endpoint.hold();
        endpoint.script({status: 503});
        h.host.act({type: "composer.submit", text: "开始", delivery: "prompt"});
        await hold.arrived;
        await until("运行中", () => h.ctx().run.status === "running");
        for (const text of queued) h.host.act({type: "composer.submit", text, delivery: "followup"});
        await until("都排上", () => h.ctx().composer.queued.length === queued.length);
        hold.release();
        await until("出错并留着", () => h.ctx().composer.resume === "error" && h.ctx().composer.queued.length === queued.length && h.ctx().composer.queued.every((item) => item.held !== undefined));
        recorded.calls.length = 0;
        return {h, calls: recorded.calls};
    }

    test("输出 9、50：出错收口且留着一条话时，合并模式写字回车直接 send{replaces} 合成一条：不先 start，出错的那一轮只在合成的这次请求里带着", async () => {
        const w = await world({"nbook.agent/modelRetries": 0});
        const {h, calls} = await erroredWithHeld(w, ["排一"], {});
        const before = endpoint.requests.length;
        endpoint.script("合成的处理了");
        h.host.act({type: "composer.submit", text: "新的话", delivery: "prompt"});
        await until("跑完", () => assistants(h.ctx().messages).at(-1)?.text === "合成的处理了");
        await idle(h);
        expect(calls.map((call) => call.name)).toEqual(["send"]);
        expect(calls[0]!.input).toMatchObject({input: {text: "排一\n\n新的话"}});
        expect(calls[0]!.input.replaces).toHaveLength(1);
        expect(endpoint.requests.length - before).toBe(1);
        expect(userTexts(h).at(-1)).toBe("排一\n\n新的话");
        expect(h.ctx().composer.resume).toBeNull();
    }, 30_000);

    test("输出 9、50：出错收口且只留着一条话时，合并模式空着继续走 resume{keep}：不先 start，不合成", async () => {
        const w = await world({"nbook.agent/modelRetries": 0});
        const {h, calls} = await erroredWithHeld(w, ["排一"], {});
        endpoint.script("接着处理了", "处理了排一");
        h.host.act({type: "run.continue"});
        await until("跑完", () => assistants(h.ctx().messages).at(-1)?.text === "处理了排一");
        await idle(h);
        expect(calls.map((call) => call.name)).toEqual(["resume"]);
        expect(calls[0]!.input).toMatchObject({mode: "keep"});
        expect(userTexts(h).at(-1)).toBe("排一");
    }, 30_000);

    test("输出 9、50：出错收口时保留模式空着继续走 resume{mode: keep}，写字回车走 send{release: keep}；都不先 start", async () => {
        const w = await world({"nbook.agent/modelRetries": 0});
        const {h, calls} = await erroredWithHeld(w, ["排一", "排二"], {resumeMode: () => "keep"});
        endpoint.script("接着处理了", "处理了一", "处理了二");
        h.host.act({type: "run.continue"});
        await until("都跑完", () => assistants(h.ctx().messages).at(-1)?.text === "处理了二");
        await idle(h);
        expect(calls.map((call) => call.name)).toEqual(["resume"]);
        expect(calls[0]!.input).toMatchObject({mode: "keep"});
        expect(userTexts(h).slice(-2)).toEqual(["排一", "排二"]);

        const second = await erroredWithHeld(w, ["再一"], {resumeMode: () => "keep"});
        endpoint.script("接着处理了", "处理了再一");
        second.h.host.act({type: "composer.submit", text: "新的话", delivery: "prompt"});
        await until("都跑完", () => assistants(second.h.ctx().messages).at(-1)?.text === "处理了再一" && second.h.ctx().run.status === "idle");
        expect(second.calls.map((call) => call.name)).toEqual(["send"]);
        expect(second.calls[0]!.input).toMatchObject({input: {text: "新的话"}, release: "keep"});
        expect(userTexts(second.h).slice(-2)).toEqual(["再一", "新的话"]);
    }, 60_000);

    test("输出 9：出错收口、没有留着的话时写了字回车是新的一轮：只发 send，不先 start，也不 resume；那句话在请求里只出现一次", async () => {
        const w = await world({"nbook.agent/modelRetries": 0});
        const {h, calls} = await erroredWithHeld(w, [], {});
        const before = endpoint.requests.length;
        endpoint.script("新一轮处理了");
        h.host.act({type: "composer.submit", text: "换个说法", delivery: "prompt"});
        await until("跑完", () => assistants(h.ctx().messages).at(-1)?.text === "新一轮处理了");
        await idle(h);
        expect(calls.map((call) => call.name)).toEqual(["send"]);
        expect(calls[0]!.input).toMatchObject({input: {text: "换个说法"}});
        expect(endpoint.requests.length - before).toBe(1);
        expect(userTexts(h).at(-1)).toBe("换个说法");
        expect(h.ctx().composer.resume).toBeNull();
    }, 30_000);

    test("输出 9：出错收口、没有留着的话时空着继续走 start，被拒（这里是只读）时给原因与失败码，输入框仍是继续态", async () => {
        const w = await world({"nbook.agent/modelRetries": 0});
        const base = await started(w);
        const starts: unknown[] = [];
        const watched = new Proxy(base.client, {get(target, key, receiver) {
            if (key !== "start") return Reflect.get(target, key, receiver);
            return async (input: unknown) => {
                starts.push(input);
                return {ok: false, code: "read-only"};
            };
        }}) as SessionsClient;
        const h = await harness(w, {remote: watched});
        await h.host.open(base.host.sessionId.value!);
        endpoint.script({status: 503});
        h.host.act({type: "composer.submit", text: "开始", delivery: "prompt"});
        await until("出错", () => h.ctx().composer.resume === "error");

        h.host.act({type: "run.continue"});
        await until("说明原因", () => (h.ctx().composer.notice as {key?: string} | undefined)?.key === "conversation.continue.failed");
        expect(h.ctx().composer.notice).toMatchObject({params: {code: "read-only"}});
        expect(starts).toHaveLength(1);
        expect(h.ctx().composer.resume).toBe("error");
    }, 30_000);

    test("输出 9、50：没有留着的话时空着继续，回应没回来前连点只发一次 start，之后没有“继续失败”的提示", async () => {
        const w = await world({"nbook.agent/modelRetries": 0});
        const base = await started(w);
        const starts: unknown[] = [];
        let open = () => undefined as void;
        const gate = new Promise<void>((resolve) => {
            open = resolve;
        });
        const watched = new Proxy(base.client, {get(target, key, receiver) {
            if (key !== "start") return Reflect.get(target, key, receiver);
            return async (input: Parameters<SessionsClient["start"]>[0]) => {
                starts.push(input);
                await gate;
                return target.start(input);
            };
        }}) as SessionsClient;
        const h = await harness(w, {remote: watched});
        await h.host.open(base.host.sessionId.value!);
        endpoint.script({status: 503});
        h.host.act({type: "composer.submit", text: "开始", delivery: "prompt"});
        await until("出错", () => h.ctx().composer.resume === "error");

        endpoint.script("接着写完了");
        h.host.act({type: "run.continue"});
        await until("在继续", () => h.ctx().interaction.continuing === true);
        h.host.act({type: "run.continue"});
        open();
        await until("跑完", () => assistants(h.ctx().messages).at(-1)?.text === "接着写完了");
        await idle(h);
        expect(starts).toHaveLength(1);
        expect(h.ctx().composer.notice).toBeUndefined();
        expect(h.ctx().interaction.continuing).toBe(false);
    }, 30_000);

    test("输出 9：只有中断的运行、空着继续被拒（这里是只读）时输入框给出原因与失败码，输入框仍是继续态", async () => {
        const {w, id} = await interruptedWithHeld([]);
        const base = await harness(w);
        const starts: unknown[] = [];
        const watched = new Proxy(base.client, {get(target, key, receiver) {
            if (key !== "start") return Reflect.get(target, key, receiver);
            return async (input: unknown) => {
                starts.push(input);
                return {ok: false, code: "read-only"};
            };
        }}) as SessionsClient;
        const h = await harness(w, {remote: watched});
        await h.host.open(id);
        await until("读到中断", () => h.ctx().composer.resume === "interrupted");

        h.host.act({type: "run.continue"});
        await until("说明原因", () => (h.ctx().composer.notice as {key?: string} | undefined)?.key === "conversation.continue.failed");
        expect(h.ctx().composer.notice).toMatchObject({params: {code: "read-only"}});
        expect(starts).toHaveLength(1);
        expect(h.ctx().composer.resume).toBe("interrupted");
    }, 30_000);

    test("输出 50：留着的话加中断的运行，合并时先接着跑中断的那一轮，再合成发出；得 input-stale 时只重发合成的一条、不重做 start；进行中宿主标出在继续", async () => {
        const {w, id} = await interruptedWithHeld(["排一", "排二"]);
        const base = await harness(w);
        const calls: string[] = [];
        let openStart = () => undefined as void;
        const startGate = new Promise<void>((resolve) => {
            openStart = resolve;
        });
        let editFirst = true;
        const watched = new Proxy(base.client, {get(target, key, receiver) {
            if (key === "start") {
                return async (input: never) => {
                    calls.push("start");
                    await startGate;
                    return target.start(input);
                };
            }
            if (key !== "send") return Reflect.get(target, key, receiver);
            return async (input: {sessionId: string; replaces?: {id: string}[]}) => {
                calls.push("send");
                // 合成之后、发出之前，排一被改了：内核判出 input-stale。
                if (editFirst) {
                    editFirst = false;
                    const edited = await target.edit({sessionId: input.sessionId, commandId: crypto.randomUUID(), inputId: input.replaces![0]!.id, input: {text: "排一（改过）"}});
                    if (!edited.ok) throw new Error(edited.code);
                }
                return target.send(input as never);
            };
        }}) as SessionsClient;
        const h = await harness(w, {remote: watched});
        await h.host.open(id);
        await until("读到留着的", () => h.ctx().composer.queued.length === 2 && h.ctx().composer.queued.every((item) => item.held !== undefined));
        expect(h.ctx().composer.resume).toBe("interrupted");

        h.host.act({type: "run.continue"});
        await until("在继续", () => h.ctx().interaction.continuing === true);
        expect(calls).toEqual(["start"]);
        // 接着跑的那次请求挂着，合成的一条在它跑着时发进去。
        const hold = endpoint.hold();
        endpoint.script("接着写完了", "合成的处理了");
        openStart();
        await hold.arrived;
        await until("合成的发出", () => calls.length === 3);
        hold.release();
        await until("跑完", () => assistants(h.ctx().messages).at(-1)?.text === "合成的处理了");
        await idle(h);
        expect(calls).toEqual(["start", "send", "send"]);
        expect(userTexts(h).at(-1)).toBe("排一（改过）\n\n排二");
        expect(h.ctx().interaction.continuing).toBe(false);
        expect(h.ctx().composer.queued).toEqual([]);
    }, 30_000);

    test("输出 50：中断后合并继续时 start 失败就停下、说明原因；第二步之前这次运行已收口就不再发合成的一条；空着继续都不往输入框放字", async () => {
        const {w, id} = await interruptedWithHeld(["排一", "排二"]);
        const base = await harness(w);
        let start: "fail" | "until-ended" = "fail";
        const sends: unknown[] = [];
        const watched = new Proxy(base.client, {get(target, key, receiver) {
            if (key === "start") {
                return async (input: {sessionId: string}) => {
                    if (start === "fail") return {ok: false, code: "not-allowed"};
                    // 回应晚到：等这次运行真的收口了才交回（运行很快结束时的先后）。
                    const started_ = await target.start(input as never);
                    if (started_.ok) await until("接着跑的运行收口", async () => {
                        const result = await target.runResult({sessionId: input.sessionId, runId: started_.value.value.runId});
                        return result.ok && result.value !== null;
                    });
                    return started_;
                };
            }
            if (key !== "send") return Reflect.get(target, key, receiver);
            return async (input: never) => {
                sends.push(input);
                return target.send(input);
            };
        }}) as SessionsClient;
        const h = await harness(w, {remote: watched});
        await h.host.open(id);
        await until("读到留着的", () => h.ctx().composer.queued.length === 2);

        h.host.act({type: "run.continue"});
        await until("开不起来", () => (h.ctx().composer.notice as {key?: string} | undefined)?.key === "conversation.continue.failed");
        expect(sends).toEqual([]);
        expect(h.ctx().composer.draft.text).toBe("");
        expect(h.ctx().composer.queued.map((item) => item.held !== undefined)).toEqual([true, true]);

        start = "until-ended";
        endpoint.script("接着写完了");
        h.host.act({type: "run.continue"});
        await until("已经结束", () => (h.ctx().composer.notice as {key?: string} | undefined)?.key === "conversation.continue.stopped");
        await idle(h);
        expect(sends).toEqual([]);
        expect(h.ctx().composer.draft.text).toBe("");
        expect(assistants(h.ctx().messages).at(-1)?.text).toBe("接着写完了");
        expect(h.ctx().composer.queued.map((item) => item.held !== undefined)).toEqual([true, true]);
    }, 30_000);

    test("输出 48：只有用户能放行的留着的话算等你处理，会话列表的行也标出来；放行之后就没有", async () => {
        const w = await world();
        const h = await started(w);
        const controller = new AbortController();
        const activity = createAgentActivity(h.client, (message) => {
            throw new Error(message);
        });
        await activity.start(controller.signal);
        await stoppedWithHeld(h, ["排一"]);
        await until("等你处理", () => activity.waiting.value === 1);
        expect(activity.target.value).toBe(h.host.sessionId.value);
        const list = createSessionList({remote: h.client, project: null, profileEntries: () => [], activity: () => activity.items.value, failed: (code) => code, now: () => 0});
        await list.refresh();
        expect(list.items.value.find((item) => item.id === h.host.sessionId.value)).toMatchObject({status: "waiting"});
        endpoint.script("处理了");
        h.host.act({type: "run.continue"});
        await until("跑完", () => assistants(h.ctx().messages).at(-1)?.text === "处理了");
        await idle(h);
        await until("没有了", () => !activity.active.value);
        controller.abort();
    });

    test("输出 50：合成的一条得 input-stale 时按新的快照重新合成、再发一次；被拒时只把写的字放回输入框", async () => {
        const w = await world();
        const base = await started(w);
        await stoppedWithHeld(base, ["排一", "排二"]);
        const sends: {replaces?: unknown; input: {text: string}}[] = [];
        let reply: "edit-first" | "reject" | "real" = "edit-first";
        const flaky = new Proxy(base.client, {get(target, key, receiver) {
            if (key !== "send") return Reflect.get(target, key, receiver);
            return async (input: {sessionId: string; commandId: string; input: {text: string}; replaces?: {id: string}[]}) => {
                sends.push(input);
                const current = reply;
                // 合成之后、发出之前，排一被改了：内核按 `replaces` 里的修改次数判出 input-stale。
                if (current === "edit-first") {
                    reply = "real";
                    const edited = await target.edit({sessionId: input.sessionId, commandId: crypto.randomUUID(), inputId: input.replaces![0]!.id, input: {text: "排一（改过）"}});
                    if (!edited.ok) throw new Error(edited.code);
                }
                if (current === "reject") return {ok: false, code: "input-rejected"};
                return target.send(input as never);
            };
        }}) as SessionsClient;
        const h = await harness(w, {remote: flaky});
        await h.host.open(base.host.sessionId.value!);
        await until("读到留着的", () => h.ctx().composer.queued.length === 2);
        endpoint.script("合成的处理了");
        h.host.act({type: "run.continue"});
        await until("跑完", () => assistants(h.ctx().messages).at(-1)?.text === "合成的处理了");
        await idle(h);
        expect(sends.map((item) => item.input.text)).toEqual(["排一\n\n排二", "排一（改过）\n\n排二"]);
        expect(userTexts(h).at(-1)).toBe("排一（改过）\n\n排二");

        await stoppedWithHeld(h, ["再排一", "再排二"]);
        reply = "reject";
        h.host.act({type: "composer.submit", text: "写的字", delivery: "prompt"});
        await until("被拒", () => h.ctx().composer.notice !== undefined);
        expect(h.ctx().composer.draft.text).toBe("写的字");
        expect(h.ctx().composer.queued).toHaveLength(2);
    });

    test("输出 50：继续进行中再点继续不再发；保留方式写了字时结果未知可重发，重发带上放行方式与同一个指令 id", async () => {
        const w = await world();
        const base = await started(w, {resumeMode: () => "keep"});
        await stoppedWithHeld(base, ["排一", "排二"]);
        const calls: {name: string; commandId: string; release?: string}[] = [];
        let lose = true;
        const counting = new Proxy(base.client, {get(target, key, receiver) {
            if (key !== "send" && key !== "resume") return Reflect.get(target, key, receiver);
            return async (input: {commandId: string; release?: string}) => {
                calls.push({name: String(key), commandId: input.commandId, ...(input.release === undefined ? {} : {release: input.release})});
                if (key === "send" && lose) {
                    lose = false;
                    return {ok: false, code: "timeout"};
                }
                return (target[key] as (value: unknown) => Promise<unknown>)(input);
            };
        }}) as SessionsClient;
        const h = await harness(w, {remote: counting, resumeMode: () => "keep"});
        await h.host.open(base.host.sessionId.value!);
        await until("读到留着的", () => h.ctx().composer.queued.length === 2);
        h.host.act({type: "composer.submit", text: "写的字", delivery: "prompt"});
        h.host.act({type: "run.continue"});
        await until("结果未知", () => h.ctx().messages.some((message) => (message as {delivery?: string}).delivery === "unknown"));
        expect(calls.map((call) => call.name)).toEqual(["send"]);
        expect(h.ctx().composer.draft.text).toBe("");
        endpoint.script("处理了一", "处理了二", "处理了写的字");
        h.host.act({type: "message.resend", messageId: h.ctx().messages.find((message) => (message as {delivery?: string}).delivery === "unknown")!.id});
        await until("都跑完", () => assistants(h.ctx().messages).at(-1)?.text === "处理了写的字");
        await idle(h);
        expect(calls).toEqual([calls[0]!, {name: "send", commandId: calls[0]!.commandId, release: "keep"}]);
    });

    test("验收 9：宿主开的运行里，用户停止时留下的话一直显示已暂停；点头行的继续后它们进在跑的这次运行", async () => {
        const w = await world();
        const h = await started(w);
        await stoppedWithHeld(h, ["排一", "排二"]);
        const hold = endpoint.hold();
        endpoint.script("日程的回复");
        const hosted = w.service.session(h.host.sessionId.value!, {asUser: false, source: {label: "日程"}});
        const sent = await hosted.send({commandId: crypto.randomUUID(), input: {text: "日程提醒"}});
        if (!sent.ok || sent.value.runId === null) throw new Error(JSON.stringify(sent));
        await hold.arrived;
        await until("运行中", () => h.ctx().run.status === "running");
        expect(h.ctx().composer.queued.map((item) => item.held?.reason)).toEqual(["conversation.held.stoppedByYou", "conversation.held.stoppedByYou"]);
        endpoint.script("合成的处理了");
        h.host.act({type: "run.continue"});
        await until("合成的进了排队", () => h.ctx().composer.queued.length === 1 && h.ctx().composer.queued[0]!.held === undefined);
        hold.release();
        await until("跑完", () => assistants(h.ctx().messages).at(-1)?.text === "合成的处理了");
        await idle(h);
        expect(userTexts(h).at(-1)).toBe("排一\n\n排二");
        expect((await w.service.session(h.host.sessionId.value!).path()).filter((event) => event.type === "runStarted").at(-1)!.data).toMatchObject({runId: sent.value.runId});
    });
});

describe("停止并清空把用户自己的话还回输入框（conversation.md 输出 49、验收 25）", () => {
    /** 开一轮挂在模型请求上，再按 `delivery` 各排一条话：运行中、话都在待发消息里。 */
    async function runningWith(h: Harness, queued: readonly {readonly text: string; readonly delivery: "steer" | "followup"}[]): Promise<ReturnType<typeof endpoint.hold>> {
        const hold = endpoint.hold();
        endpoint.script("第一条回复");
        h.host.act({type: "composer.submit", text: "开始", delivery: "prompt"});
        await hold.arrived;
        await until("运行中", () => h.ctx().run.status === "running");
        for (const item of queued) h.host.act({type: "composer.submit", text: item.text, delivery: item.delivery});
        await until("都排上", () => h.ctx().composer.queued.length === queued.length);
        return hold;
    }
    const WORDS = [{text: "补充一句", delivery: "steer"}, {text: "稍后再发", delivery: "followup"}] as const;

    test("输出 49、验收 25：补充说明与稍后发送各一条，停止并清空后两条文字依次回到输入框（单个换行），列表与缓冲区都空", async () => {
        const w = await world();
        const h = await started(w);
        const hold = await runningWith(h, WORDS);
        h.host.act({type: "composer.stop", clearQueue: true});
        hold.release();
        await idle(h);
        await until("文字回到输入框", () => h.ctx().composer.draft.text === "补充一句\n稍后再发");
        expect(h.ctx().composer.queued).toEqual([]);
        expect((await w.service.session(h.host.sessionId.value!).snapshot()).buffer).toEqual([]);
    }, 30_000);

    test("验收 25：输入框里已有字时接在后面，与“取出来改”用同一个换行规则", async () => {
        const w = await world();
        const h = await started(w);
        const hold = await runningWith(h, WORDS);
        h.host.act({type: "composer.draftChanged", text: "正在写的"});
        h.host.act({type: "composer.stop", clearQueue: true});
        hold.release();
        await idle(h);
        await until("接在后面", () => h.ctx().composer.draft.text === "正在写的\n补充一句\n稍后再发");
    }, 30_000);

    /** 开一轮带闸门工具的运行，停在工具执行中；再按 `delivery` 排好话。交回闸门。 */
    async function stuckInTool(h: Harness, queued: readonly {readonly text: string; readonly delivery: "steer" | "followup"}[]): Promise<NonNullable<typeof toolGate>> {
        expect(await h.host.create(GATED_PROFILE)).not.toBeNull();
        const gate = newToolGate();
        endpoint.script({tools: [{tool: "gate"}]}, "不该有的回复");
        h.host.act({type: "composer.submit", text: "开始", delivery: "prompt"});
        await gate.reached;
        for (const item of queued) h.host.act({type: "composer.submit", text: item.text, delivery: item.delivery});
        await until("都排上", () => h.ctx().composer.queued.length === queued.length);
        return gate;
    }

    test("验收 25：先点停止（保留）、运行真停在“停止进行中”（工具没返回）时再点停止并清空，同样清空并回到输入框，暂停列表里没有它们", async () => {
        const w = await world();
        const h = await harness(w);
        const gate = await stuckInTool(h, WORDS);
        h.host.act({type: "composer.stop"});
        // 工具不听取消信号：运行停在“停止进行中”，直到放行才收口。
        await until("停止进行中", () => h.ctx().run.status === "stopping");
        h.host.act({type: "composer.stop", clearQueue: true});
        // 窗口同一条连接上，这次 `abort` 之后发出的请求按先后处理：它回来时 `abort` 已在服务端受理，再放行闸门；清空要等收口，话此刻还在。
        await h.client.snapshot({sessionId: h.host.sessionId.value!});
        expect(h.ctx().composer.queued).toHaveLength(2);
        gate.release();
        await idle(h);
        await until("文字回到输入框", () => h.ctx().composer.draft.text === "补充一句\n稍后再发");
        expect(h.ctx().composer.queued).toEqual([]);
        expect((await w.service.session(h.host.sessionId.value!).snapshot()).buffer).toEqual([]);
    }, 30_000);

    test("验收 25：别的发出者的话（宿主排的）直接清掉、不回输入框；用户自己的照还", async () => {
        const w = await world();
        const h = await started(w);
        const hosted = w.service.session(h.host.sessionId.value!, {asUser: false, source: {label: "日程"}});
        const hold = await runningWith(h, [{text: "我的话", delivery: "followup"}]);
        expect((await hosted.enqueue({commandId: crypto.randomUUID(), input: {text: "日程的话"}, mode: "followup"})).ok).toBe(true);
        await until("宿主的排上", () => h.ctx().composer.queued.length === 2);
        h.host.act({type: "composer.stop", clearQueue: true});
        hold.release();
        await idle(h);
        await until("清空", () => h.ctx().composer.queued.length === 0);
        await until("用户自己的话回来", () => h.ctx().composer.draft.text === "我的话");
        expect((await w.service.session(h.host.sessionId.value!).snapshot()).buffer).toEqual([]);
    }, 30_000);

    test("验收 25：不带清空的停止不动输入框，话留着", async () => {
        const w = await world();
        const h = await started(w);
        const hold = await runningWith(h, WORDS);
        h.host.act({type: "composer.stop"});
        hold.release();
        await idle(h);
        await until("留着", () => h.ctx().composer.queued.length === 2 && h.ctx().composer.queued.every((item) => item.held !== undefined));
        expect(h.ctx().composer.draft.text).toBe("");
    }, 30_000);

    test("验收 25：清空进行中在列表里取消的一条（原因是取消，不是停止）不还，其余照还", async () => {
        const w = await world();
        const h = await started(w);
        const hold = await runningWith(h, WORDS);
        h.host.act({type: "composer.stop", clearQueue: true});
        // 运行还挂在模型请求上：清空要等收口才发生，这时用户在列表里取消了第二条。
        // 直接在内核上取消：窗口的 `abort` 调用要等收口才返回，同一条连接上的 `remove` 会排在它后面。
        expect(await w.service.session(h.host.sessionId.value!).remove({commandId: crypto.randomUUID(), inputId: h.ctx().composer.queued[1]!.id})).toMatchObject({ok: true});
        await until("取消了一条", () => h.ctx().composer.queued.length === 1);
        hold.release();
        await idle(h);
        await until("其余的还回来", () => h.ctx().composer.draft.text === "补充一句");
        expect(h.ctx().composer.queued).toEqual([]);
    }, 30_000);

    test("验收 25：别的窗口发起的清空，本窗口的草稿不动", async () => {
        const w = await world();
        const h = await started(w);
        const hold = await runningWith(h, WORDS);
        // 直接在内核上以用户身份清空，本窗口没有点过“停止并清空”。
        const stopping = w.service.session(h.host.sessionId.value!).abort({commandId: crypto.randomUUID()});
        hold.release();
        expect(await stopping).toMatchObject({ok: true, value: {aborted: true}});
        await idle(h);
        await until("列表清空", () => h.ctx().composer.queued.length === 0);
        expect(h.ctx().composer.draft.text).toBe("");
    }, 30_000);

    /** 窗口的 `abort` 经这里：记下每次的结果（等得到“这次点击已处理完”），`fail` 为真时不发给服务端、直接得失败。 */
    async function watchingAborts(w: AgentWorld): Promise<{h: Harness; aborts: Promise<unknown>[]; fail: {value: boolean}}> {
        const base = await harness(w);
        const aborts: Promise<unknown>[] = [];
        const fail = {value: false};
        const watched = new Proxy(base.client, {get(target, key, receiver) {
            if (key === "abort") {
                return (input: Parameters<SessionsClient["abort"]>[0]) => {
                    const result = fail.value ? Promise.resolve({ok: false, code: "log-broken"}) : target.abort(input);
                    aborts.push(result);
                    return result;
                };
            }
            return Reflect.get(target, key, receiver);
        }}) as SessionsClient;
        const h = await harness(w, {remote: watched});
        expect(await h.host.create(PROFILE)).not.toBeNull();
        return {h, aborts, fail};
    }

    test("验收 25：没停下任何运行（空闲时点）草稿不动，标记不留到之后：之后别的窗口发起的清空仍不还", async () => {
        const w = await world();
        const {h, aborts} = await watchingAborts(w);
        // 空闲：`abort` 没停下运行，清空不会发生。
        h.host.act({type: "composer.stop", clearQueue: true});
        expect(await aborts[0]).toMatchObject({ok: true, value: {value: {aborted: false}}});
        expect(h.ctx().composer.draft.text).toBe("");
        const hold = await runningWith(h, WORDS);
        const stopping = w.service.session(h.host.sessionId.value!).abort({commandId: crypto.randomUUID()});
        hold.release();
        await stopping;
        await idle(h);
        await until("列表清空", () => h.ctx().composer.queued.length === 0);
        expect(h.ctx().composer.draft.text).toBe("");
    }, 30_000);

    test("验收 25：清空受理失败时草稿不动，标记不留到之后", async () => {
        const w = await world();
        const {h, aborts, fail} = await watchingAborts(w);
        const hold = await runningWith(h, WORDS);
        fail.value = true;
        h.host.act({type: "composer.stop", clearQueue: true});
        expect(await aborts[0]).toMatchObject({ok: false});
        expect(h.ctx().composer.draft.text).toBe("");
        expect(h.ctx().composer.queued).toHaveLength(2);
        // 标记已清：之后别的窗口发起的清空不会被当成这个窗口的。
        const stopping = w.service.session(h.host.sessionId.value!).abort({commandId: crypto.randomUUID()});
        hold.release();
        await stopping;
        await idle(h);
        await until("列表清空", () => h.ctx().composer.queued.length === 0);
        expect(h.ctx().composer.draft.text).toBe("");
    }, 30_000);

    test("验收 25：一次清空还完之后标记收掉：同一个窗口之后的另一次运行里别的窗口发起的清空不还", async () => {
        const w = await world();
        const h = await started(w);
        const first = await runningWith(h, WORDS);
        h.host.act({type: "composer.stop", clearQueue: true});
        first.release();
        await idle(h);
        await until("第一次还话", () => h.ctx().composer.draft.text === "补充一句\n稍后再发");
        h.host.act({type: "composer.draftChanged", text: ""});
        const second = await runningWith(h, [{text: "第二轮的话", delivery: "followup"}]);
        const stopping = w.service.session(h.host.sessionId.value!).abort({commandId: crypto.randomUUID()});
        second.release();
        await stopping;
        await idle(h);
        await until("列表清空", () => h.ctx().composer.queued.length === 0);
        expect(h.ctx().composer.draft.text).toBe("");
    }, 30_000);

    type AbortCall = (input: Parameters<SessionsClient["abort"]>[0], forward: () => ReturnType<SessionsClient["abort"]>) => ReturnType<SessionsClient["abort"]>;
    /** 窗口的 `abort` 经 `steer`：每次调用拿到序号 `n`（从 0 起）与“照常发给服务端”的函数，可以延后或替换这次结果。 */
    async function steeredAborts(w: AgentWorld): Promise<{h: Harness; steer: {abort: AbortCall | null}}> {
        const base = await harness(w);
        const steer: {abort: AbortCall | null} = {abort: null};
        const watched = new Proxy(base.client, {get(target, key, receiver) {
            if (key !== "abort") return Reflect.get(target, key, receiver);
            return (input: Parameters<SessionsClient["abort"]>[0]) => steer.abort === null ? target.abort(input) : steer.abort(input, () => target.abort(input));
        }}) as SessionsClient;
        return {h: await harness(w, {remote: watched}), steer};
    }

    test("验收 25：收口批紧接着开下一次运行、abort 的结果在新运行开始之后才到：清空照常还话、标记在受理帧上收掉，新运行里别的窗口发起的清空不还", async () => {
        const w = await world();
        const {h, steer} = await steeredAborts(w);
        const gate = await stuckInTool(h, WORDS);
        // 结果晚于收口批里的状态帧（idle、running）到达：帧走订阅、结果走响应，没有先后合同。
        let deliver!: () => void;
        const late = new Promise<void>((resolve) => { deliver = resolve; });
        steer.abort = async (_input, forward) => {
            const result = await forward();
            await late;
            return result;
        };
        h.host.act({type: "composer.stop", clearQueue: true});
        await until("停止进行中", () => h.ctx().run.status === "stopping");
        // 停止进行中又发了新话：它不在清空的范围里，收口批把它放行并开下一次运行；第二次的模型请求挂住，让这次运行一直在跑。
        const second = endpoint.hold();
        endpoint.script("第二次的回复");
        h.host.act({type: "composer.submit", text: "新的话", delivery: "followup"});
        await until("新话排上", () => h.ctx().composer.queued.some((item) => item.text === "新的话"));
        gate.release();
        await second.arrived;
        await until("第二次运行开始", () => h.ctx().run.status === "running");
        await until("话回到输入框", () => h.ctx().composer.draft.text === "补充一句\n稍后再发");
        deliver();
        // 新运行里别的窗口排一条话再清空：本窗口没点过，草稿不动。
        const other = w.service.session(h.host.sessionId.value!);
        expect((await other.enqueue({commandId: crypto.randomUUID(), input: {text: "别的窗口的话"}, mode: "followup"})).ok).toBe(true);
        const stopping = other.abort({commandId: crypto.randomUUID()});
        second.release();
        expect(await stopping).toMatchObject({ok: true, value: {aborted: true}});
        await idle(h);
        await until("列表清空", () => h.ctx().composer.queued.length === 0);
        expect(h.ctx().composer.draft.text).toBe("补充一句\n稍后再发");
    }, 30_000);

    test("验收 25：连点两次停止并清空、后一次没停下：只收掉自己的标记，前一次的清空照常还话", async () => {
        const w = await world();
        const {h, steer} = await steeredAborts(w);
        const gate = await stuckInTool(h, WORDS);
        // 第二次得 `aborted: false`（服务端已开始组收口批、没停下任何运行）：这个窗口在服务端造不出，用替换的结果代替，不发给服务端。
        let calls = 0;
        const notStopped = new Promise<void>((resolve) => {
            steer.abort = (_input, forward) => {
                calls += 1;
                if (calls === 1) return forward();
                resolve();
                return Promise.resolve({ok: true, value: {value: {aborted: false}}} as Awaited<ReturnType<SessionsClient["abort"]>>);
            };
        });
        h.host.act({type: "composer.stop", clearQueue: true});
        h.host.act({type: "composer.stop", clearQueue: true});
        await notStopped;
        gate.release();
        await idle(h);
        await until("文字回到输入框", () => h.ctx().composer.draft.text === "补充一句\n稍后再发");
        expect(h.ctx().composer.queued).toEqual([]);
    }, 30_000);
});

describe("提醒（conversation.md 输出 51）", () => {
    /** 文案带上参数：断言标签里的来源名。 */
    const withParams = {text: {t: (value: unknown) => (typeof value === "string" ? value : [(value as {key: string}).key, ...Object.values((value as {params?: Record<string, unknown>}).params ?? {})].join(" · ")), variants: () => []} as never};
    const textOf = (message: MessageView): string => (message as {blocks: {text?: string}[]}).blocks.map((block) => block.text ?? "").join("");

    test("门开着时是普通的就绪行、排在话的后面：标签是提醒加来源名、只能取消；取消提醒走 removeNotice、取消话照旧；停止清空的条数不算提醒", async () => {
        const w = await world();
        const h = await started(w, withParams);
        const id = h.host.sessionId.value!;
        const hosted = w.service.session(id, {asUser: false, source: {label: "日程"}});
        // 新会话门开着、空闲：不带唤起的提醒不开运行，也不算留着。
        const idleNotice = await hosted.notice({commandId: crypto.randomUUID(), text: "空闲时的提醒"});
        if (!idleNotice.ok) throw new Error(`notice failed: ${JSON.stringify(idleNotice)}`);
        await until("提醒排上", () => h.ctx().composer.queued.length === 1);
        expect(h.ctx().composer.queued[0]).toEqual({id: idleNotice.value.noticeId, text: "空闲时的提醒", delivery: "steer", author: {label: "conversation.author.notice · 日程", icon: "i-lucide-bell"}, editable: false});
        expect(h.ctx().run.status).toBe("idle");
        // 只有发送方能撤回的（后台任务的回执）：排队区没有取消。
        const receipt = await hosted.notice({commandId: crypto.randomUUID(), text: "后台任务的回执", senderOnly: true});
        if (!receipt.ok) throw new Error(`notice failed: ${JSON.stringify(receipt)}`);
        await until("回执排上", () => h.ctx().composer.queued.length === 2);
        expect(h.ctx().composer.queued[1]).toMatchObject({id: receipt.value.noticeId, editable: false, removable: false});
        expect(h.ctx().composer.queued[0]!.removable).toBeUndefined();

        // 发话开一轮：空闲时的提醒随第一次请求带上。
        const hold = endpoint.hold();
        endpoint.script("第一条回复", "排的那条处理了");
        h.host.act({type: "composer.submit", text: "开始", delivery: "prompt"});
        await hold.arrived;
        await until("运行中、提醒取走", () => h.ctx().run.status === "running" && h.ctx().composer.queued.length === 0);
        expect(JSON.stringify(endpoint.requests.at(-1)!.messages)).toContain("空闲时的提醒");
        expect(JSON.stringify(endpoint.requests.at(-1)!.messages)).toContain("后台任务的回执");
        for (const text of ["排一", "排二"]) h.host.act({type: "composer.submit", text, delivery: "followup"});
        await until("话排上", () => h.ctx().composer.queued.length === 2);
        const queued = await hosted.notice({commandId: crypto.randomUUID(), text: "内核重置了"});
        if (!queued.ok) throw new Error(`notice failed: ${JSON.stringify(queued)}`);
        await until("提醒排上", () => h.ctx().composer.queued.length === 3);
        expect(h.ctx().composer.queued.map((item) => [item.text, item.author?.label ?? null, item.held ?? null])).toEqual([
            ["排一", null, null],
            ["排二", null, null],
            ["内核重置了", "conversation.author.notice · 日程", null],
        ]);
        expect(h.ctx().interaction.stopClearing).toEqual({count: 2});

        h.host.act({type: "queued.remove", id: h.ctx().composer.queued[1]!.id});
        await until("话取消了", () => h.ctx().composer.queued.length === 2);
        const afterWords = await w.service.session(id).snapshot();
        expect([afterWords.buffer.map((item) => item.input.text), afterWords.notices.map((item) => item.text)]).toEqual([["排一"], ["内核重置了"]]);
        h.host.act({type: "queued.remove", id: queued.value.noticeId});
        await until("提醒取消了", () => h.ctx().composer.queued.length === 1);
        expect((await w.service.session(id).snapshot()).notices).toEqual([]);
        hold.release();
        await until("跑完", () => assistants(h.ctx().messages).at(-1)?.text === "排的那条处理了");
        await idle(h);
        expect(JSON.stringify(endpoint.requests.map((request) => request.messages))).not.toContain("内核重置了");
        // 取走的提醒是插进来的消息（agent/conversation.md 输出 70），模型看得到。
        const reminder = h.ctx().messages.find((message) => message.kind === "system" && message.source === "custom");
        expect(reminder).toMatchObject({label: {key: "kernel.hostNotice", params: {name: "日程"}}, text: "空闲时的提醒", modelVisible: true});
    });

    test("门关着又没有运行时按留着画、宿主开的运行里不算留着；重开的窗口显示同样的开头；空着继续开一次运行把提醒送出去，消息流里是全文", async () => {
        const w = await world();
        const h = await started(w);
        const id = h.host.sessionId.value!;
        const hosted = w.service.session(id, {asUser: false, source: {label: "日程"}});
        const hold = endpoint.hold();
        endpoint.script("第一条回复");
        h.host.act({type: "composer.submit", text: "开始", delivery: "prompt"});
        await hold.arrived;
        await until("运行中", () => h.ctx().run.status === "running");
        h.host.act({type: "composer.stop"});
        hold.release();
        await idle(h);

        // 用户的停止关了门；宿主开的运行不开门，但运行里排的提醒下一次请求就会带上，不算留着。
        const second = endpoint.hold();
        endpoint.script("日程的回复");
        expect((await hosted.send({commandId: crypto.randomUUID(), input: {text: "日程的话"}})).ok).toBe(true);
        await second.arrived;
        await until("宿主的运行在跑", () => h.ctx().run.status === "running");
        const first = await hosted.notice({commandId: crypto.randomUUID(), text: "第一条提醒"});
        if (!first.ok) throw new Error(`notice failed: ${JSON.stringify(first)}`);
        await until("提醒排上", () => h.ctx().composer.queued.length === 1);
        expect(h.ctx().composer.queued[0]!.held).toBeUndefined();
        second.release();
        await idle(h);
        await until("运行收口后按留着", () => h.ctx().composer.queued[0]?.held?.reason === "conversation.held.notice");

        // 带唤起的也不开运行；排队区只显示开头，从快照重开的窗口一样。
        const text = `内核重置了${"。".repeat(300)}`;
        const woken = await hosted.notice({commandId: crypto.randomUUID(), text, wake: true});
        if (!woken.ok) throw new Error(`notice failed: ${JSON.stringify(woken)}`);
        await until("两条都留着", () => h.ctx().composer.queued.length === 2 && h.ctx().composer.queued.every((item) => item.held !== undefined));
        expect(h.ctx().composer.queued[1]!.text).toBe(noticeSummary(text));
        expect((await w.service.session(id).snapshot()).status.state).toBe("idle");
        const reopened = await harness(w);
        await reopened.host.open(id);
        await until("重开的窗口有两条", () => reopened.ctx().composer.queued.length === 2);
        expect(reopened.ctx().composer.queued).toEqual(h.ctx().composer.queued);

        endpoint.script("知道了");
        h.host.act({type: "run.continue"});
        await until("跑完", () => assistants(h.ctx().messages).at(-1)?.text === "知道了");
        await idle(h);
        expect(h.ctx().composer.queued).toEqual([]);
        const sent = JSON.stringify(endpoint.requests.at(-1)!.messages);
        expect([sent.includes("第一条提醒"), sent.includes("内核重置了")]).toEqual([true, true]);
        const reminders = h.ctx().messages.filter((message) => message.kind === "system" && message.source === "custom");
        expect(reminders.map((message) => (message as {text: string}).text)).toEqual(expect.arrayContaining(["第一条提醒", text]));
    });

    test("只有提醒时的继续是一个操作：进行中标出在继续；被拒时说明原因，提醒留着", async () => {
        const w = await world();
        const base = await started(w);
        const id = base.host.sessionId.value!;
        const hold = endpoint.hold();
        endpoint.script("第一条回复");
        base.host.act({type: "composer.submit", text: "开始", delivery: "prompt"});
        await hold.arrived;
        base.host.act({type: "composer.stop"});
        hold.release();
        await idle(base);
        expect((await w.service.session(id, {asUser: false, source: {label: "日程"}}).notice({commandId: crypto.randomUUID(), text: "提醒"})).ok).toBe(true);

        // 远程的 resume 先挂着、再交回被拒（开不起运行的码由内核给，这里只看宿主怎样接）。
        let answer = () => undefined as void;
        const answered = new Promise<void>((resolve) => {
            answer = resolve;
        });
        const resumes: unknown[] = [];
        const watched = new Proxy(base.client, {get(target, key, receiver) {
            if (key !== "resume") return Reflect.get(target, key, receiver);
            return async (input: unknown) => {
                resumes.push(input);
                await answered;
                return {ok: false, code: "not-allowed"};
            };
        }}) as SessionsClient;
        const h = await harness(w, {remote: watched});
        await h.host.open(id);
        await until("留着", () => h.ctx().composer.queued[0]?.held !== undefined);
        h.host.act({type: "run.continue"});
        await until("在继续", () => h.ctx().interaction.continuing);
        h.host.act({type: "run.continue"});
        answer();
        await until("说明原因", () => (h.ctx().composer.notice as {key?: string} | undefined)?.key === "conversation.continue.failed");
        expect(resumes).toEqual([expect.objectContaining({sessionId: id, mode: "keep"})]);
        expect(h.ctx().interaction.continuing).toBe(false);
        expect(h.ctx().composer.queued).toHaveLength(1);
    });

    test("留着的话与提醒一起：合并时用户留着的两条合成一条发出，提醒随这次运行的第一次请求带上", async () => {
        const w = await world();
        const h = await started(w);
        const id = h.host.sessionId.value!;
        const hold = endpoint.hold();
        endpoint.script("第一条回复");
        h.host.act({type: "composer.submit", text: "开始", delivery: "prompt"});
        await hold.arrived;
        await until("运行中", () => h.ctx().run.status === "running");
        for (const text of ["排一", "排二"]) h.host.act({type: "composer.submit", text, delivery: "followup"});
        await until("都排上", () => h.ctx().composer.queued.length === 2);
        h.host.act({type: "composer.stop"});
        hold.release();
        await idle(h);
        expect((await w.service.session(id, {asUser: false, source: {label: "日程"}}).notice({commandId: crypto.randomUUID(), text: "合并时的提醒"})).ok).toBe(true);
        await until("三条都留着", () => h.ctx().composer.queued.length === 3 && h.ctx().composer.queued.every((item) => item.held !== undefined));
        endpoint.script("合成的处理了");
        h.host.act({type: "run.continue"});
        await until("跑完", () => assistants(h.ctx().messages).at(-1)?.text === "合成的处理了");
        await idle(h);
        expect(h.ctx().messages.filter((message) => message.kind === "user").map(textOf).at(-1)).toBe("排一\n\n排二");
        expect(JSON.stringify(endpoint.requests.at(-1)!.messages)).toContain("合并时的提醒");
        expect(h.ctx().composer.queued).toEqual([]);
    });

    test("中断的运行加提醒：继续接着跑那一轮，提醒随它的第一次请求带上，不另开一轮", async () => {
        counter += 1;
        const dir = join(root, `notice-restart-${String(counter)}`);
        const first = await world({}, dir);
        const a = await started(first);
        const hold = endpoint.hold();
        endpoint.script("不会交回的回复");
        a.host.act({type: "composer.submit", text: "中断前", delivery: "prompt"});
        await hold.arrived;
        const id = a.host.sessionId.value!;
        worlds.splice(worlds.indexOf(first), 1);
        await first.close();
        hold.release();
        endpoint.reset();

        const w = await world({}, dir);
        expect((await w.service.session(id, {asUser: false, source: {label: "日程"}}).notice({commandId: crypto.randomUUID(), text: "重启后的提醒"})).ok).toBe(true);
        const h = await harness(w);
        await h.host.open(id);
        await until("中断、提醒留着", () => h.ctx().composer.resume === "interrupted" && h.ctx().composer.queued[0]?.held !== undefined);
        const users = h.ctx().messages.filter((message) => message.kind === "user").length;
        endpoint.script("接着写完了");
        h.host.act({type: "run.continue"});
        await until("跑完", () => assistants(h.ctx().messages).at(-1)?.text === "接着写完了");
        await idle(h);
        expect(JSON.stringify(endpoint.requests.at(-1)!.messages)).toContain("重启后的提醒");
        expect(h.ctx().messages.filter((message) => message.kind === "user")).toHaveLength(users);
        expect(h.ctx().composer.queued).toEqual([]);
        expect(h.ctx().composer.resume).toBeNull();
    });
});

describe("审批与提问（输出 10–14）", () => {
    test("一条回复的一批：都进向导；预览取到；批准与拒绝（附言）各走各的；模型收到附言", async () => {
        const w = await world();
        const h = await started(w);
        endpoint.script({tools: [{tool: "write", args: {path: "profile://一.md", content: "一的内容"}}, {tool: "write", args: {path: "profile://二.md", content: "二的内容"}}, {tool: "shell", args: {command: "touch 三"}}]}, "处理完了");
        h.host.act({type: "composer.submit", text: "写两个文件", delivery: "prompt"});
        await until("三个审批", () => approvals(h.ctx()).length === 3);
        await until("预览", () => approvals(h.ctx()).every((item) => item.preview.state === "ready"));
        expect(h.ctx().run.status).toBe("waiting");
        const [first, second, third] = approvals(h.ctx());
        // 显示名之外带完整的工具 id：视图按它选画法（插件的工具可以叫 write、shell）；没有卡片实现时不带标题与一句话。
        expect(first).toMatchObject({tool: "write", toolId: "nbook.agent.write", preview: {files: [{kind: "diff", before: "", after: "一的内容"}]}});
        expect(third).toMatchObject({tool: "shell", toolId: "nbook.agent.shell", args: {command: "touch 三"}, preview: {files: []}});
        expect(first).not.toHaveProperty("title");
        expect(first).not.toHaveProperty("summary");

        h.host.act({type: "input.submit", batchKey: first!.id, resolutions: {kind: "approval", decision: "allow"}});
        h.host.act({type: "input.submit", batchKey: second!.id, resolutions: {kind: "approval", decision: "deny", note: "这个不要"}});
        h.host.act({type: "input.submit", batchKey: third!.id, resolutions: {kind: "approval", decision: "deny"}});
        await until("答完", () => h.ctx().pendingInputs.length === 0);
        await idle(h);
        const calls = assistants(h.ctx().messages)[0]!.toolCalls;
        expect(calls.map((call) => call.status)).toEqual(["success", "denied", "denied"]);
        expect(JSON.stringify(endpoint.requests.at(-1)!.messages)).toContain("这个不要");
    });

    test("卡片实现给了审批文字：待批准事项带标题与一句话，用工具 id 和参数问，只问给了的那个工具", async () => {
        const w = await world();
        const asked: Array<{toolId: string; args: unknown}> = [];
        const h = await started(w, {approvalCard: (toolId, args) => {
            asked.push({toolId, args});
            return toolId === "nbook.agent.write" ? {title: "写文件卡", summary: "写了一个文件"} : undefined;
        }});
        endpoint.script({tools: [{tool: "write", args: {path: "profile://一.md", content: "一的内容"}}, {tool: "shell", args: {command: "touch 三"}}]}, "处理完了");
        h.host.act({type: "composer.submit", text: "写一个文件", delivery: "prompt"});
        await until("两个审批", () => approvals(h.ctx()).length === 2);
        const [write, shell] = approvals(h.ctx());
        expect(write).toMatchObject({toolId: "nbook.agent.write", title: "写文件卡", summary: "写了一个文件"});
        expect(shell).toMatchObject({toolId: "nbook.agent.shell"});
        expect(shell).not.toHaveProperty("title");
        expect(asked).toContainEqual({toolId: "nbook.agent.write", args: {path: "profile://一.md", content: "一的内容"}});
        h.host.act({type: "input.submit", batchKey: write!.id, resolutions: {kind: "approval", decision: "deny"}});
        h.host.act({type: "input.submit", batchKey: shell!.id, resolutions: {kind: "approval", decision: "deny"}});
        await idle(h);
    });

    test("别的窗口先答了：向导跟着消失；答复撞上 already-answered 不报错", async () => {
        const w = await world();
        const a = await started(w);
        const id = a.host.sessionId.value!;
        const b = await harness(w);
        await b.host.open(id);
        endpoint.script({tool: "write", args: {path: "profile://一.md", content: "内容"}}, "好");
        a.host.act({type: "composer.submit", text: "写", delivery: "prompt"});
        await until("两个窗口都看到", () => approvals(a.ctx()).length === 1 && approvals(b.ctx()).length === 1);
        const pending = approvals(b.ctx())[0]!;
        a.host.act({type: "input.submit", batchKey: pending.id, resolutions: {kind: "approval", decision: "allow"}});
        await until("另一个窗口的向导消失", () => b.ctx().pendingInputs.length === 0);
        b.host.act({type: "input.submit", batchKey: pending.id, resolutions: {kind: "approval", decision: "deny"}});
        await idle(a);
        await until("b 跟上", () => b.ctx().run.status === "idle");
        expect(b.ctx().composer.notice).toBeUndefined();
    });

    test("提问：进向导；回答回到模型", async () => {
        const w = await world();
        const h = await started(w);
        endpoint.script({tool: "ask", args: {questions: [{question: "视角？", options: [{label: "第一人称"}, {label: "第三人称"}]}]}}, "知道了");
        h.host.act({type: "composer.submit", text: "问我", delivery: "prompt"});
        const question = await until("提问", () => h.ctx().pendingInputs.find((item): item is PendingQuestionsView => item.kind === "question"));
        expect(question.questions[0]!.question).toBe("视角？");
        h.host.act({type: "input.submit", batchKey: question.id, resolutions: {kind: "question", answer: {text: "第三人称", data: {answers: [{selected: ["第三人称"]}]}}}});
        await idle(h);
        expect(JSON.stringify(endpoint.requests.at(-1)!.messages)).toContain("第三人称");
    });

    test("向导的界面状态交给宿主：归还超过 30 秒再借回还在；这一批答完就清，下一批从头来", async () => {
        const w = await world();
        const h = await started(w);
        endpoint.script({tool: "write", args: {path: "profile://一.md", content: "内容"}}, {tool: "write", args: {path: "profile://二.md", content: "内容"}}, "好了");
        h.host.act({type: "composer.submit", text: "写", delivery: "prompt"});
        await until("审批", () => approvals(h.ctx()).length === 1);
        h.host.act({type: "wizard.state", state: {collapsed: true, step: 1}});
        const give = h.host.borrow();
        give();
        w.settings.clock.advance(RELEASE_DELAY_MS + 1);
        const back = h.host.borrow();
        await until("重新打开", () => approvals(h.ctx()).length === 1);
        expect(h.ctx().wizardState).toEqual({collapsed: true, step: 1});
        back();
        // 按会话存：切到别的会话再切回来还在；别的会话不带过去。
        const here = h.ctx().session!.id;
        const other = await h.host.create(MAIN_PROFILE);
        expect(h.ctx().wizardState).toBeUndefined();
        await h.host.open(here);
        await until("切回来", () => approvals(h.ctx()).length === 1);
        expect(h.ctx().wizardState).toEqual({collapsed: true, step: 1});
        expect(other).not.toBeNull();

        h.host.act({type: "input.submit", batchKey: approvals(h.ctx())[0]!.id, resolutions: {kind: "approval", decision: "allow"}});
        await until("这一批答完", () => h.ctx().wizardState === undefined);
        await until("下一批", () => approvals(h.ctx()).length === 1);
        expect(h.ctx().wizardState).toBeUndefined();
        h.host.act({type: "input.submit", batchKey: approvals(h.ctx())[0]!.id, resolutions: {kind: "approval", decision: "allow"}});
        await idle(h);
    });
});

describe("代码里调的工具的事项（agent-conversation-view.md 向导带 within）", () => {
    test("本会话的取适配器给的来源；后代会话的只有审批原文里带着；提问的原文没有，取不到", () => {
        expect(pendingWithin({within: {tool: "nbook.agent.eval"}, request: {tool: "nbook.agent.write"}})).toBe("nbook.agent.eval");
        expect(pendingWithin({request: {tool: "nbook.agent.write", within: {tool: "nbook.agent.eval", invocation: "i1"}}})).toBe("nbook.agent.eval");
        expect(pendingWithin({request: {question: "选哪个？", data: {}}})).toBeUndefined();
        expect(displayToolName("nbook.agent.eval")).toBe("eval");
    });
});

describe("进行中的调用（conversation.md 输出 33、36：含它们的那一轮不自动收起）", () => {
    test("后代在跑、任务在跑或在问的算；任务结束了而回执还没交进会话的也算，交进之后不算；子代理在两边都有时只算一次", () => {
        const child = (id: string, state: TreeItem["state"], runInvocation?: string): TreeItem => ({id, parent: "p", callId: null, invocation: null, forked: false, profile: null, name: null, state, runs: [], ...(runInvocation === undefined ? {} : {runInvocation})});
        const job = (invocation: string, state: JobItem["state"], awaitingReceipt?: true): JobItem => ({id: `job-${invocation}`, kind: "agent", state, summary: "", invocation, foreground: false, startedAt: 0, ...(awaitingReceipt === undefined ? {} : {awaitingReceipt})});
        // 子代理跑完、子树已是空闲，它的任务结束了但回执还在路上：仍算进行中。
        expect(activeCallsOf([child("c1", "idle")], [job("i-1", "completed", true)])).toEqual(["i-1"]);
        // 回执交进会话之后（不再带 awaitingReceipt）：不算，这一轮可以收起。
        expect(activeCallsOf([child("c1", "idle")], [job("i-1", "completed")])).toEqual([]);
        // 在跑的子代理在子树与任务两边都有：只算一次；在问的任务、等用户的后代都算。
        expect(activeCallsOf([child("c1", "running", "i-1"), child("c2", "waiting", "i-2")], [job("i-1", "running"), job("i-3", "question")])).toEqual(["i-1", "i-2", "i-3"]);
    });
});

describe("失败的工具调用（conversation.md 输出 77）", () => {
    test("读不存在的文件：调用带失败码与给用户的一句，工具的原文还在", async () => {
        const h = await started(await world());
        endpoint.script({tools: [{tool: "read", args: {path: "session://没有.md"}}]}, "没读到");
        h.host.act({type: "composer.submit", text: "读", delivery: "prompt"});
        await until("回复", () => assistants(h.ctx().messages).at(-1)?.text === "没读到");
        const [call] = assistants(h.ctx().messages).flatMap((message) => message.toolCalls);
        expect(call).toMatchObject({status: "error", code: "not-found", failure: {key: "toolFailures.not-found"}, error: expect.any(String)});
    });
});

describe("为什么问与放行来源（conversation.md 输出 63、64）", () => {
    /** 用真的中文目录：断言写出来的字。 */
    const zh = () => testTextPort("zh-CN", {[AGENT_TEXT_NAMESPACE]: agentCatalogs});
    const shellCall = (command: string) => ({tools: [{tool: "shell", args: {command}}]});
    const toolCalls = (h: Harness) => assistants(h.ctx().messages).flatMap((message) => message.toolCalls);

    test("审批模式要问：第一行写审批模式、两个记住按钮都在；批准后详情写你批准的；写会话自己的目录不问，详情写会话自己的目录", async () => {
        const w = await world();
        const text = zh();
        const h = await harness(w, {text});
        await h.host.create(PROFILE);
        endpoint.script(shellCall("touch 一"), {tools: [{tool: "write", args: {path: "session://笔记.md", content: "笔记"}}]}, "好了");
        h.host.act({type: "composer.submit", text: "建文件", delivery: "prompt"});
        const pending = await until("审批", () => approvals(h.ctx())[0]);
        expect(pending.reason).toBe("审批模式是“执行前先问”");
        expect(pending.always).toBeUndefined();
        expect(pending.remember).toMatchObject({label: expect.any(String)});
        h.host.act({type: "input.submit", batchKey: pending.id, resolutions: {kind: "approval", decision: "allow"}});
        await until("回复", () => assistants(h.ctx().messages).at(-1)?.text === "好了");
        const shown = toolCalls(h).map((call) => [call.name, call.approvedBy === undefined ? undefined : text.t(call.approvedBy)]);
        expect(shown).toEqual([["shell", "放行：你批准的"], ["write", "放行：会话自己的目录"]]);
    });

    test("规则要求询问：第一行写规则与说明，没有“以后都允许”", async () => {
        const w = await world({"nbook.agent/permissionRules": [{tool: "shell", when: {type: "command", pattern: "git push *"}, action: "ask", reason: "推送前先看一眼"}]});
        const h = await harness(w, {text: zh()});
        await h.host.create(PROFILE);
        endpoint.script(shellCall("git push"), "好了");
        h.host.act({type: "composer.submit", text: "推上去", delivery: "prompt"});
        const pending = await until("审批", () => approvals(h.ctx())[0]);
        expect(pending.reason).toBe("你的规则要求询问：推送前先看一眼");
        expect(pending.always).toBe(false);
        h.host.act({type: "input.submit", batchKey: pending.id, resolutions: {kind: "approval", decision: "deny"}});
        await idle(h);
    });

    test("计划模式的门：第一行写问的那个会话的模式，两个记住按钮都没有", async () => {
        const w = await world({"nbook.agent/modeWriteAction": "ask"});
        const h = await harness(w, {text: zh()});
        expect(await h.host.create(MAIN_PROFILE)).not.toBeNull();
        h.host.act({type: "mode.set", mode: "plan"});
        await until("切到计划", () => h.ctx().composer.mode === "plan");
        endpoint.script({tools: [{tool: "write", args: {path: "user://a.md", content: "一"}}]}, "好了");
        h.host.act({type: "composer.submit", text: "写", delivery: "prompt"});
        const pending = await until("审批", () => approvals(h.ctx())[0]);
        expect(pending.reason).toBe("计划模式下只改会话自己的目录，这次调用要你批准");
        expect(pending.remember).toBe(false);
        h.host.act({type: "input.submit", batchKey: pending.id, resolutions: {kind: "approval", decision: "deny"}});
        await idle(h);
    });
});

describe("自动判断（permissions.md 输出 19、21）", () => {
    test("停在旧档 auto 的会话：控件显示成先问，照旧由模型判；模型转人工时向导显示它的理由", async () => {
        const w = await world();
        const h = await started(w, {text: testTextPort("zh-CN", {[AGENT_TEXT_NAMESPACE]: agentCatalogs})});
        expect((await w.service.session(h.host.sessionId.value!).changeSettings({commandId: crypto.randomUUID(), patch: {core: {approvalMode: "auto"}}})).ok).toBe(true);
        expect(h.ctx().composer.approval?.value).toBe("ask");
        endpoint.script({tools: [{tool: "shell", args: {command: "git push"}}]}, {tool: "submit_verdict", args: {decision: "escalate", reason: "用户没说要推送"}});
        h.host.act({type: "composer.submit", text: "看看状态", delivery: "prompt"});
        const pending = await until("审批", () => approvals(h.ctx())[0]);
        // 理由原样交来，第一行按来源 `reviewer` 写（conversation.md 输出 63）。
        expect(pending.reason).toBe("审批模型转给你：用户没说要推送");
        h.host.act({type: "input.submit", batchKey: pending.id, resolutions: {kind: "approval", decision: "deny"}});
        await idle(h);
    });
});

describe("还没有会话时选的模式", () => {
    test("打开别的会话就作废，不带到之后新建的会话", async () => {
        const w = await world();
        const first = await started(w);
        const existing = first.host.sessionId.value!;
        const h = await harness(w);
        h.host.act({type: "mode.set", mode: "plan"});
        await until("草稿模式", () => h.ctx().composer.mode === "plan");
        h.host.act({type: "session.select", sessionId: existing});
        await until("打开", () => h.host.sessionId.value === existing);
        const created = await h.host.create(MAIN_PROFILE);
        const snapshot = await w.service.session(created!).snapshot();
        expect(snapshot.extensionSettings[AGENT_MODES_EXTENSION]?.mode ?? "normal").toBe("normal");
    });
});

describe("以后都允许（permissions.md 输出 23）", () => {
    const shellCall = (command: string) => ({tools: [{tool: "shell", args: {command}}]});

    test("把请求里的规则写进用户规则，这次与本会话都批准", async () => {
        const w = await world();
        const remembered: Rule[] = [];
        const h = await harness(w, {rememberRules: async (rules) => {
            remembered.push(...rules);
            return {ok: true};
        }});
        await h.host.create(PROFILE);
        endpoint.script(shellCall("touch 一"), shellCall("touch 二"), "写好了");
        h.host.act({type: "composer.submit", text: "建两个文件", delivery: "prompt"});
        const pending = await until("审批", () => approvals(h.ctx())[0]);
        h.host.act({type: "input.submit", batchKey: pending.id, resolutions: {kind: "approval", decision: "allow-always"}});
        await idle(h);
        // 第二次 `touch` 没有再问：本会话的规则当场生效。
        expect(assistants(h.ctx().messages).at(-1)?.text).toBe("写好了");
        expect(remembered).toEqual([{tool: "nbook.agent.shell", when: {type: "command", pattern: "touch *"}, action: "allow"}]);
    });

    test("存不下也批准，界面提示下次还会问", async () => {
        const w = await world();
        const h = await harness(w, {rememberRules: async () => ({ok: false, code: "write-failed", detail: "磁盘满了"})});
        await h.host.create(PROFILE);
        endpoint.script(shellCall("touch 三"), "写好了");
        h.host.act({type: "composer.submit", text: "建文件", delivery: "prompt"});
        const pending = await until("审批", () => approvals(h.ctx())[0]);
        h.host.act({type: "input.submit", batchKey: pending.id, resolutions: {kind: "approval", decision: "allow-always"}});
        await until("回复", () => assistants(h.ctx().messages).at(-1)?.text === "写好了");
        expect(JSON.stringify(h.ctx())).toContain("conversation.reject.ruleNotSaved");
    });
});

describe("命令、草稿与输入历史（输出 28–30）", () => {
    test("/new 开新会话；/rename 改标题，空的说明；/fork 复制路径打开新会话", async () => {
        const w = await world();
        const h = await started(w);
        endpoint.script("回复");
        h.host.act({type: "composer.submit", text: "问", delivery: "prompt"});
        await until("回复", () => assistants(h.ctx().messages).at(-1)?.text === "回复");
        await idle(h);
        const first = h.host.sessionId.value!;
        expect(h.ctx().interaction.commands).toEqual(expect.arrayContaining(["new", "fork", "rename", "model", "compact"]));
        expect(h.ctx().interaction.triggers).toEqual(["@", "/", "$"]);

        h.host.act({type: "command.run", name: "rename", argsText: ""});
        await until("说明要写标题", () => h.ctx().composer.notice !== undefined);
        h.host.act({type: "command.run", name: "rename", argsText: "第三章"});
        await until("标题", () => h.ctx().session?.title === "第三章");

        h.host.act({type: "command.run", name: "fork", argsText: ""});
        await until("打开了新会话", () => h.host.sessionId.value !== first && h.ctx().messages.length > 0);
        expect(assistants(h.ctx().messages).at(-1)?.text).toBe("回复");

        const forked = h.host.sessionId.value!;
        h.host.act({type: "command.run", name: "new", argsText: ""});
        await until("又一个新会话", () => h.host.sessionId.value !== forked);
        expect(h.ctx().messages).toEqual([]);
    });

    test("/fork 结果未知：说明，再来一次用同一个指令 id，只有一个新会话", async () => {
        const w = await world();
        const first = await w.window("sh-fork-gate");
        let lose = true;
        const seen: string[] = [];
        // 内置命令经 `runSlashCommand` 执行（conversation.md 输出 68）：在这一层丢掉 `/fork` 的回执。
        const gated = new Proxy(first.client, {get(target, key, receiver) {
            if (key !== "runSlashCommand") return Reflect.get(target, key, receiver);
            return async (input: {commandId: string; name: string}) => {
                if (input.name !== "fork") return target.runSlashCommand(input as never);
                seen.push(input.commandId);
                const result = await target.runSlashCommand(input as never);
                if (lose) {
                    lose = false;
                    return {ok: false, code: "unknown-outcome"};
                }
                return result;
            };
        }}) as SessionsClient;
        const h = await harness(w, {remote: gated});
        expect(await h.host.create(PROFILE)).not.toBeNull();
        endpoint.script("回复");
        h.host.act({type: "composer.submit", text: "问", delivery: "prompt"});
        await until("回复", () => assistants(h.ctx().messages).at(-1)?.text === "回复");
        await idle(h);
        const origin = h.host.sessionId.value!;
        const count = async (): Promise<number> => {
            const listed = await w.service.list({});
            if (!listed.ok) throw new Error(listed.code);
            return listed.value.length;
        };
        const before = await count();
        h.host.act({type: "command.run", name: "fork", argsText: ""});
        await until("说明", () => h.ctx().composer.notice !== undefined);
        expect(h.host.sessionId.value).toBe(origin);
        h.host.act({type: "command.run", name: "fork", argsText: ""});
        await until("打开了", () => h.host.sessionId.value !== origin);
        expect(new Set(seen).size).toBe(1);
        expect(await count()).toBe(before + 1);
    });

    test("草稿按会话：切走再切回还在；不带到别的会话；发送后清；晚到的读取不盖新打的字", async () => {
        const w = await world();
        const stored = new Map<string, string>();
        let gate: (() => void) | null = null;
        const h = await harness(w, {drafts: {
            read: async (session) => {
                if (gate !== null) await new Promise<void>((resolve) => { const release = gate!; gate = () => { release(); resolve(); }; });
                return stored.get(session) ?? null;
            },
            write: (session, text) => void (text === "" ? stored.delete(session) : stored.set(session, text)),
        }});
        expect(await h.host.create(PROFILE)).not.toBeNull();
        const a = h.host.sessionId.value!;
        h.host.act({type: "composer.draftChanged", text: "没写完的"});
        expect(await h.host.create(PROFILE)).not.toBeNull();
        const b = h.host.sessionId.value!;
        expect(stored.get(a)).toBe("没写完的");
        expect(h.ctx().composer.draft.text).toBe("");

        await h.host.open(a);
        await until("读回来", () => h.ctx().composer.draft.text === "没写完的");

        // 读得慢：用户先打了字。
        gate = () => undefined;
        await h.host.open(b);
        h.host.act({type: "composer.draftChanged", text: "新打的"});
        stored.set(b, "旧的");
        const release = gate;
        gate = null;
        release();
        await new Promise<void>((resolve) => setImmediate(resolve));
        expect(h.ctx().composer.draft.text).not.toBe("旧的");

        endpoint.script("回复");
        await h.host.open(a);
        await until("读回来", () => h.ctx().composer.draft.text === "没写完的");
        h.host.act({type: "composer.submit", text: "没写完的", delivery: "prompt"});
        await until("回复", () => assistants(h.ctx().messages).at(-1)?.text === "回复");
        await idle(h);
        await h.host.open(b);
        expect(stored.has(a)).toBe(false);
    });

    test("开场指令（composer.fill）：没选会话时也换掉输入框的文字、换版本；有会话时存成这个会话的草稿", async () => {
        const w = await world();
        const stored = new Map<string, string>();
        const h = await harness(w, {drafts: {read: async (session) => stored.get(session) ?? null, write: (session, text) => void stored.set(session, text)}});
        const before = h.ctx().composer.draft.version;
        h.host.act({type: "composer.fill", text: "帮我润色一段环境描写"});
        await until("填进去", () => h.ctx().composer.draft.text === "帮我润色一段环境描写");
        expect(h.ctx().composer.draft.version).toBeGreaterThan(before);

        expect(await h.host.create(PROFILE)).not.toBeNull();
        const session = h.host.sessionId.value!;
        h.host.act({type: "composer.fill", text: "规划第三幕的细纲"});
        expect(h.ctx().composer.draft.text).toBe("规划第三幕的细纲");
        // 切走时草稿落盘（与打的字同一条路），切回来还在。
        expect(await h.host.create(PROFILE)).not.toBeNull();
        expect(stored.get(session)).toBe("规划第三幕的细纲");
        await h.host.open(session);
        await until("读回来", () => h.ctx().composer.draft.text === "规划第三幕的细纲");
    });

    test("transient 的填入（教学替你写的一句）：换输入框里的字，编辑器报回来也不存，存着的草稿不动；用户改了才存", async () => {
        const w = await world();
        const stored = new Map<string, string>();
        const h = await harness(w, {drafts: {read: async (session) => stored.get(session) ?? null, write: (session, text) => void stored.set(session, text)}});
        expect(await h.host.create(PROFILE)).not.toBeNull();
        const session = h.host.sessionId.value!;
        h.host.act({type: "composer.fill", text: "原来的草稿"});
        h.host.act({type: "composer.fill", text: "读读这章开头", transient: true});
        expect(h.ctx().composer.draft.text).toBe("读读这章开头");
        h.host.act({type: "composer.draftChanged", text: "读读这章开头"});
        // 切走时落盘的是原来的草稿；切回来读到的也是它。
        expect(await h.host.create(PROFILE)).not.toBeNull();
        expect(stored.get(session)).toBe("原来的草稿");
        await h.host.open(session);
        await until("读回原来的草稿", () => h.ctx().composer.draft.text === "原来的草稿");
        h.host.act({type: "composer.fill", text: "读读这章开头", transient: true});
        h.host.act({type: "composer.draftChanged", text: "读读这章开头，改一句"});
        expect(await h.host.create(PROFILE)).not.toBeNull();
        expect(stored.get(session)).toBe("读读这章开头，改一句");
    });

    test("输入历史：当前路径上用户的话，最新在前，去重，不含补充说明", async () => {
        const w = await world();
        const h = await started(w);
        endpoint.script("一", "二", "三");
        for (const [text, reply] of [["同一句", "一"], ["另一句", "二"], ["同一句", "三"]] as const) {
            h.host.act({type: "composer.submit", text, delivery: "prompt"});
            await until("回复", () => assistants(h.ctx().messages).at(-1)?.text === reply);
            await idle(h);
        }
        expect(h.ctx().composer.recall).toEqual(["同一句", "另一句"]);
    });
});

describe("附件（输出 31）", () => {
    const FILE = new File(["x"], "图.png", {type: "image/png"});
    const uploaded = (name: string) => ({uri: `sessions://s/home/attachments/${name}.png`, kind: "image" as const, name: `${name}.png`, mime: "image/png", width: 800, height: 600});

    test("新建还没建好就加附件：等这次新建、传到它建出的会话里，不另建一个", async () => {
        const w = await world();
        const base = await harness(w);
        let release!: () => void;
        const gate = new Promise<void>((resolve) => {
            release = resolve;
        });
        let creates = 0;
        const slow = new Proxy(base.client, {get(target, key, receiver) {
            if (key !== "create") return Reflect.get(target, key, receiver);
            return async (input: unknown) => {
                creates += 1;
                await gate;
                return target.create(input as never);
            };
        }}) as SessionsClient;
        const sessions: string[] = [];
        const h = await harness(w, {remote: slow, attachments: {upload: async (session, file) => {
            sessions.push(session);
            return {ok: true, value: uploaded(file.name)};
        }}});
        const created = h.host.create(PROFILE);
        h.host.act({type: "composer.attachmentAdded", localId: "l1", kind: "image", file: FILE});
        await until("新建已发出", () => creates === 1);
        release();
        const id = await created;
        if (id === null) throw new Error("新建失败");
        await until("附件就绪", () => h.ctx().composer.attachments.find((item) => item.localId === "l1")?.state === "ready");
        expect(creates).toBe(1);
        expect(sessions).toEqual([id]);
        expect(h.host.sessionId.value).toBe(id);
    });

    test("第一次加附件就建会话，几个一起加只建一个；就绪后发送带上范围；迟到的结果不算；移除的不带", async () => {
        const w = await world();
        const gates: (() => void)[] = [];
        const h = await harness(w, {attachments: {upload: async (_session, file) => {
            await new Promise<void>((resolve) => gates.push(resolve));
            return {ok: true, value: uploaded(file.name)};
        }}});
        expect(h.ctx().interaction.canRegisterAttachments).toBe(true);
        h.host.act({type: "composer.attachmentAdded", localId: "l1", kind: "image", file: new File(["1"], "a", {type: "image/png"})});
        h.host.act({type: "composer.attachmentAdded", localId: "l2", kind: "image", file: new File(["2"], "b", {type: "image/png"})});
        await until("两个都在上传", () => gates.length === 2);
        expect(h.ctx().session).not.toBeNull();
        const listed = await w.service.list({});
        expect(listed.ok && listed.value).toHaveLength(1);
        gates[0]!();
        await until("第一个就绪", () => h.ctx().composer.attachments.find((item) => item.localId === "l1")?.state === "ready");
        h.host.act({type: "composer.attachmentRemoved", localId: "l2"});
        gates[1]!();
        await new Promise<void>((resolve) => setImmediate(resolve));
        expect(h.ctx().composer.attachments.map((item) => item.localId)).toEqual(["l1"]);

        const label = `![image #1](${uploaded("a").uri})`;
        endpoint.script("看到了");
        h.host.act({type: "composer.submit", text: `看${label}这张`, delivery: "prompt"});
        await until("回复", () => assistants(h.ctx().messages).at(-1)?.text === "看到了");
        await idle(h);
        expect(h.ctx().composer.attachments).toEqual([]);
        const view = w.service.session(h.host.sessionId.value!);
        const input = (await view.path()).find((event) => event.type === "input")!;
        expect((input.data as {attachments: unknown}).attachments).toEqual([{...uploaded("a"), from: 1, to: 1 + label.length}]);
        // 兜底标题不带附件的标签（tiny 角色没绑定时用第一句话）。
        await until("标题", () => h.ctx().session?.title === "看这张");
    });

    test("超限与失败写原因，能重试；切会话时草稿的附件清掉，迟到的结果不算；没用上的不带", async () => {
        const w = await world();
        let results: ({ok: true; value: ReturnType<typeof uploaded>} | {ok: false; code: string})[] = [{ok: false, code: "too-large"}, {ok: true, value: uploaded("a")}];
        const h = await harness(w, {attachments: {upload: async () => results.shift()!}});
        expect(await h.host.create(PROFILE)).not.toBeNull();
        h.host.act({type: "composer.attachmentAdded", localId: "l1", kind: "image", file: FILE});
        await until("失败", () => h.ctx().composer.attachments[0]?.state === "failed");
        h.host.act({type: "composer.attachmentRetry", localId: "l1"});
        await until("就绪", () => h.ctx().composer.attachments[0]?.state === "ready");

        endpoint.script("好");
        h.host.act({type: "composer.submit", text: "标签删掉了", delivery: "prompt"});
        await until("回复", () => assistants(h.ctx().messages).at(-1)?.text === "好");
        await idle(h);
        const view = w.service.session(h.host.sessionId.value!);
        const input = (await view.path()).find((event) => event.type === "input")!;
        expect((input.data as {attachments?: unknown}).attachments).toBeUndefined();

        const first = h.host.sessionId.value!;
        results = [{ok: true, value: uploaded("b")}];
        h.host.act({type: "composer.attachmentAdded", localId: "l2", kind: "image", file: FILE});
        expect(await h.host.create(PROFILE)).not.toBeNull();
        expect(h.host.sessionId.value).not.toBe(first);
        await new Promise<void>((resolve) => setImmediate(resolve));
        expect(h.ctx().composer.attachments).toEqual([]);
    });

    test("建会话时用户去了别的会话：不抢界面", async () => {
        const w = await world();
        const first = await w.window("sh-create-gate");
        let release = () => undefined as void;
        let gating = false;
        const gated = new Proxy(first.client, {get(target, key, receiver) {
            if (key !== "create") return Reflect.get(target, key, receiver);
            return async (input: never) => {
                const result = await target.create(input);
                if (gating) await new Promise<void>((resolve) => { release = resolve; });
                return result;
            };
        }}) as SessionsClient;
        const h = await harness(w, {remote: gated});
        expect(await h.host.create(PROFILE)).not.toBeNull();
        const existing = h.host.sessionId.value!;
        const fresh = await harness(w, {remote: gated});
        gating = true;
        fresh.host.act({type: "composer.attachmentAdded", localId: "l1", kind: "image", file: FILE});
        await until("create 在等", () => release !== undefined && fresh.ctx().composer.attachments.length === 1);
        await new Promise<void>((resolve) => setImmediate(resolve));
        await fresh.host.open(existing);
        // 还没有会话时加的附件不带进打开的已有会话；迟到的建会话结果也不把它标成失败。
        expect(fresh.ctx().composer.attachments).toEqual([]);
        release();
        await new Promise<void>((resolve) => setImmediate(resolve));
        expect(fresh.host.sessionId.value).toBe(existing);
        expect(fresh.ctx().composer.attachments).toEqual([]);
    });

    test("发送明确被拒：文字和附件都回到输入框，再发还带着；结果未知：重发带上附件", async () => {
        const w = await world();
        const base = await w.window("sh-attach-reject");
        let mode: "reject" | "lost" | "normal" = "reject";
        const flaky = new Proxy(base.client, {get(target, key, receiver) {
            if (key !== "send") return Reflect.get(target, key, receiver);
            return async (input: never) => {
                const now = mode;
                mode = "normal";
                if (now === "reject") return {ok: false, code: "empty-input"};
                if (now === "lost") return {ok: false, code: "unknown-outcome"};
                return target.send(input);
            };
        }}) as SessionsClient;
        const h = await harness(w, {remote: flaky, attachments: {upload: async () => ({ok: true, value: uploaded("a")})}});
        expect(await h.host.create(PROFILE)).not.toBeNull();
        h.host.act({type: "composer.attachmentAdded", localId: "l1", kind: "image", file: FILE});
        await until("就绪", () => h.ctx().composer.attachments[0]?.state === "ready");
        const label = `![image #1](${uploaded("a").uri})`;
        const text = `看${label}`;

        h.host.act({type: "composer.submit", text, delivery: "prompt"});
        await until("放回", () => h.ctx().composer.draft.text === text);
        expect(h.ctx().composer.attachments.map((item) => item.state)).toEqual(["ready"]);

        mode = "lost";
        h.host.act({type: "composer.submit", text, delivery: "prompt"});
        await until("标未确认", () => (h.ctx().messages.at(-1) as {delivery?: string} | undefined)?.delivery === "unknown");
        endpoint.script("看到了");
        h.host.act({type: "message.resend", messageId: h.ctx().messages.at(-1)!.id});
        await until("回复", () => assistants(h.ctx().messages).at(-1)?.text === "看到了");
        await idle(h);
        const view = w.service.session(h.host.sessionId.value!);
        const input = (await view.path()).find((event) => event.type === "input")!;
        expect((input.data as {attachments: unknown}).attachments).toEqual([{...uploaded("a"), from: 1, to: 1 + label.length}]);
    });

    test("附件的范围按标签算：代码片段与转义里的地址不算，同一张的两个标签各算一处", async () => {
        const w = await world();
        const h = await harness(w, {attachments: {upload: async () => ({ok: true, value: uploaded("a")})}});
        expect(await h.host.create(PROFILE)).not.toBeNull();
        h.host.act({type: "composer.attachmentAdded", localId: "l1", kind: "image", file: FILE});
        await until("就绪", () => h.ctx().composer.attachments[0]?.state === "ready");
        const label = `![image #1](${uploaded("a").uri})`;
        const code = `\`${label}\``;
        const text = `${code}甲${label}乙${label}`;
        endpoint.script("好");
        h.host.act({type: "composer.submit", text, delivery: "prompt"});
        await until("回复", () => assistants(h.ctx().messages).at(-1)?.text === "好");
        await idle(h);
        const view = w.service.session(h.host.sessionId.value!);
        const input = (await view.path()).find((event) => event.type === "input")!;
        const first = code.length + 1;
        const second = first + label.length + 1;
        expect((input.data as {attachments: {from: number; to: number}[]}).attachments.map(({from, to}) => [from, to])).toEqual([[first, first + label.length], [second, second + label.length]]);
    });

    test("编辑重发带上原来的附件", async () => {
        const w = await world();
        const h = await harness(w, {attachments: {upload: async () => ({ok: true, value: uploaded("a")})}});
        expect(await h.host.create(PROFILE)).not.toBeNull();
        h.host.act({type: "composer.attachmentAdded", localId: "l1", kind: "image", file: FILE});
        await until("就绪", () => h.ctx().composer.attachments[0]?.state === "ready");
        const label = `![image #1](${uploaded("a").uri})`;
        endpoint.script("一");
        h.host.act({type: "composer.submit", text: `看${label}`, delivery: "prompt"});
        await until("回复", () => assistants(h.ctx().messages).at(-1)?.text === "一");
        await idle(h);
        const user = h.ctx().messages.find((item) => item.kind === "user")!;
        endpoint.script("二");
        h.host.act({type: "message.editSubmit", messageId: user.id, text: `再看看${label}`});
        await until("新回复", () => assistants(h.ctx().messages).at(-1)?.text === "二");
        await idle(h);
        const view = w.service.session(h.host.sessionId.value!);
        const input = (await view.path()).find((event) => event.type === "input")!;
        expect((input.data as {attachments: {from: number}[]}).attachments[0]!.from).toBe(3);
    });
});

describe("Agent 模式（agent/modes.md）", () => {
    const modeSwitch = (ctx: AgentConversationContext) => ctx.pendingInputs.find((item) => item.kind === "mode-switch") as Extract<PendingInputView, {kind: "mode-switch"}> | undefined;

    test("主创有三种模式；点切换走设置，别的窗口切了跟着变；状态栏与审批不变", async () => {
        const w = await world();
        const h = await harness(w, {});
        expect(await h.host.create(MAIN_PROFILE)).not.toBeNull();
        await until("有模式", () => h.ctx().composer.modes.length === 3);
        expect(h.ctx().composer.mode).toBe("normal");
        h.host.act({type: "mode.set", mode: "plan"});
        await until("切到计划", () => h.ctx().composer.mode === "plan");
        await w.service.session(h.host.sessionId.value!).changeSettings({commandId: crypto.randomUUID(), patch: {[AGENT_MODES_EXTENSION]: {mode: "discuss"}}});
        await until("别处切了", () => h.ctx().composer.mode === "discuss");
    });

    test("第三方插件的 Profile 声明里引用模式扩展、工具里没有 switch_mode：显示、用户能切；草稿里选的模式新建时提交", async () => {
        const w = await world();
        const h = await harness(w, {});
        h.host.act({type: "mode.set", mode: "plan"});
        await until("记下", () => h.ctx().composer.mode === "plan");
        expect(await h.host.create(MODAL_PROFILE)).not.toBeNull();
        await until("有模式、草稿的计划模式提交了", () => h.ctx().composer.modes.length === 3 && h.ctx().composer.mode === "plan");
        expect((await w.service.session(h.host.sessionId.value!).snapshot()).extensionSettings[AGENT_MODES_EXTENSION]?.mode).toBe("plan");
        h.host.act({type: "mode.set", mode: "discuss"});
        await until("切到讨论", () => h.ctx().composer.mode === "discuss");
        expect(h.ctx().composer.notice).toBeUndefined();
    });

    test("没有模式扩展的 Profile：不显示", async () => {
        const w = await world();
        const h = await started(w);
        await until("打开", () => h.ctx().session !== null);
        expect(h.ctx().composer.modes).toEqual([]);
    });

    test("还没有会话时选了模式：第一次发送前提交", async () => {
        const w = await world();
        const h = await harness(w, {});
        expect(h.ctx().interaction.canChangeMode).toBe(true);
        h.host.act({type: "mode.set", mode: "plan"});
        await until("记下", () => h.ctx().composer.mode === "plan");
        expect(h.host.sessionId.value).toBeNull();
        const before = endpoint.requests.length;
        endpoint.script({tool: "shell", args: {command: "touch a"}}, "好");
        h.host.act({type: "composer.submit", text: "第一条", delivery: "prompt"});
        await until("回复", () => assistants(h.ctx().messages).at(-1)?.text === "好");
        expect(h.ctx().composer.mode).toBe("plan");
        // 第一条就在计划模式下跑：提示写了，写被闸门拦了。
        expect(JSON.stringify(endpoint.requests.slice(before).map((request) => request.messages))).toContain("现在是计划模式");
        const results = (await w.service.session(h.host.sessionId.value!).path()).filter((event) => event.type === "toolResult");
        expect((results[0]!.data as {code?: string}).code).toBe("mode-blocked");
    });

    test("/plan 与 /mode：已在不动，接显示名，名字不对提示且字留着", async () => {
        const w = await world();
        const h = await harness(w, {});
        expect(await h.host.create(MAIN_PROFILE)).not.toBeNull();
        await until("有模式", () => h.ctx().composer.modes.length === 3);
        h.host.act({type: "command.run", name: "plan", argsText: ""});
        await until("计划", () => h.ctx().composer.mode === "plan");
        // 显示名也认（服务端按两种语言的显示名匹配）。
        h.host.act({type: "command.run", name: "mode", argsText: h.ctx().composer.modes[1]!.label});
        await until("讨论", () => h.ctx().composer.mode === "discuss");
        h.host.act({type: "command.run", name: "mode", argsText: "normal"});
        await until("按 key", () => h.ctx().composer.mode === "normal");
        h.host.act({type: "command.run", name: "mode", argsText: ""});
        await until("下一种", () => h.ctx().composer.mode === "discuss");
        h.host.act({type: "command.run", name: "mode", argsText: "没有这种"});
        await until("提示", () => h.ctx().composer.draft.text === "/mode 没有这种");
        expect(h.ctx().composer.mode).toBe("discuss");
    });

    /** 数切模式的请求（`changeSettings` 与 `/plan`、`/mode` 的 `runSlashCommand`）：判据要做到“没有模式就不发请求”，只看结果分不出（服务端也会拒）。 */
    async function counting(w: AgentWorld, overrides: Partial<SessionHostDeps> = {}): Promise<{readonly h: Harness; readonly calls: () => number}> {
        let count = 0;
        const {client} = await w.window(`sh-count-${String((windows += 1))}`);
        const remote = new Proxy(client, {get: (target, key, receiver) => {
            const value = Reflect.get(target, key, receiver) as unknown;
            if (key === "runSlashCommand" && typeof value === "function") return (...args: unknown[]) => {
                if (["plan", "mode"].includes((args[0] as {name: string}).name)) count += 1;
                return (value as (...a: unknown[]) => unknown).apply(target, args);
            };
            if (key !== "changeSettings" || typeof value !== "function") return value;
            return (...args: unknown[]) => {
                count += 1;
                return (value as (...a: unknown[]) => unknown).apply(target, args);
            };
        }});
        return {h: await harness(w, {remote, ...overrides}), calls: () => count};
    }

    test("没有模式的会话：清单里没有 /plan、/mode（输入框把它们当普通文字发出）；别处发来的这两条命令与模式控件都不发请求，控件提示没有 Agent 模式", async () => {
        const w = await world();
        const {h, calls} = await counting(w);
        expect(await h.host.create(PROFILE)).not.toBeNull();
        await until("打开、清单取自快照", () => h.ctx().session !== null && h.ctx().availability.status === "ready" && (h.ctx().interaction.commands ?? []).includes("compact"));
        expect(h.ctx().interaction.commands).not.toContain("plan");
        expect(h.ctx().interaction.commands).not.toContain("mode");
        const before = endpoint.requests.length;
        h.host.act({type: "command.run", name: "plan", argsText: "先想清楚再写"});
        h.host.act({type: "command.run", name: "mode", argsText: "没有这种"});
        h.host.act({type: "mode.set", mode: "discuss"});
        await until("提示", () => (h.ctx().composer.notice as {readonly key?: string} | undefined)?.key === "conversation.mode.unavailable");
        expect(calls()).toBe(0);
        expect(endpoint.requests.length).toBe(before);
        expect(assistants(h.ctx().messages)).toEqual([]);
    });

    test("草稿里选了模式、新建的 Profile 没有模式：建好后不提交，也不提示", async () => {
        const w = await world();
        const {h, calls} = await counting(w);
        h.host.act({type: "mode.set", mode: "plan"});
        await until("记下", () => h.ctx().composer.mode === "plan");
        expect(await h.host.create(PROFILE)).not.toBeNull();
        await until("打开", () => h.ctx().session !== null && h.ctx().availability.status === "ready");
        expect(calls()).toBe(0);
        expect(h.ctx().composer.modes).toEqual([]);
    });

    test("目录说有模式、会话的装配里没有：切换发出去被拒，提示没有 Agent 模式", async () => {
        const w = await world();
        const entry = {key: PROFILE, name: "测试", description: "", source: "test", status: "ok" as const, referencedExtensions: [AGENT_MODES_EXTENSION]};
        const {h, calls} = await counting(w, {profiles: () => [entry]});
        expect(await h.host.create(PROFILE)).not.toBeNull();
        await until("有模式控件", () => h.ctx().session !== null && h.ctx().composer.modes.length === 3);
        h.host.act({type: "mode.set", mode: "plan"});
        await until("提示", () => h.ctx().composer.notice !== undefined);
        expect(h.ctx().composer.notice).toMatchObject({key: "conversation.mode.unavailable"});
        expect(calls()).toBe(1);
    });

    test("还没有会话时按主创判：目录里的主创引用了模式才有控件", async () => {
        const w = await world();
        const main = {key: MAIN_PROFILE, name: "主创", description: "", source: "nbook.agent", status: "ok" as const};
        const without = await harness(w, {profiles: () => [main]});
        expect(without.ctx().composer.modes).toEqual([]);
        const withModes = await harness(w, {profiles: () => [{...main, referencedExtensions: [AGENT_MODES_EXTENSION]}]});
        expect(withModes.ctx().composer.modes).toHaveLength(3);
    });

    test("退出计划：向导带计划与当前审批模式；批准同时改审批模式，模式跟着变", async () => {
        const w = await world();
        const h = await harness(w, {});
        expect(await h.host.create(MAIN_PROFILE)).not.toBeNull();
        await until("有模式", () => h.ctx().composer.modes.length === 3);
        h.host.act({type: "mode.set", mode: "plan"});
        await until("计划", () => h.ctx().composer.mode === "plan");
        endpoint.script({tool: "write", args: {path: "session://plan.md", content: "第一步"}}, {tool: "switch_mode", args: {mode: "normal"}}, "开始");
        h.host.act({type: "composer.submit", text: "规划", delivery: "prompt"});
        await until("向导", () => modeSwitch(h.ctx()) !== undefined);
        const item = modeSwitch(h.ctx())!;
        expect(item).toMatchObject({fromLabel: expect.any(String), plan: "第一步", approval: {value: "ask"}});
        h.host.act({type: "input.submit", batchKey: item.id, resolutions: {kind: "mode-switch", answer: {approved: true, approvalMode: "yolo"}}});
        await until("切回", () => h.ctx().composer.mode === "normal");
        await until("审批模式", () => h.ctx().composer.approval?.value === "yolo");
        await until("回复", () => assistants(h.ctx().messages).at(-1)?.text === "开始");
    });

    test("继续改：附言交给模型，模式不变", async () => {
        const w = await world();
        const h = await harness(w, {});
        expect(await h.host.create(MAIN_PROFILE)).not.toBeNull();
        await until("有模式", () => h.ctx().composer.modes.length === 3);
        h.host.act({type: "mode.set", mode: "plan"});
        await until("计划", () => h.ctx().composer.mode === "plan");
        endpoint.script({tool: "write", args: {path: "session://plan.md", content: "第一步"}}, {tool: "switch_mode", args: {mode: "normal"}}, "再改");
        h.host.act({type: "composer.submit", text: "规划", delivery: "prompt"});
        await until("向导", () => modeSwitch(h.ctx()) !== undefined);
        h.host.act({type: "input.submit", batchKey: modeSwitch(h.ctx())!.id, resolutions: {kind: "mode-switch", answer: {approved: false, note: "第二步也要写"}}});
        await until("回复", () => assistants(h.ctx().messages).at(-1)?.text === "再改");
        expect(h.ctx().composer.mode).toBe("plan");
        expect(JSON.stringify(endpoint.requests.at(-1)?.messages)).toContain("第二步也要写");
    });

    test("闸门拒绝单独说明，不算规则拒绝", async () => {
        const w = await world();
        const h = await harness(w, {});
        expect(await h.host.create(MAIN_PROFILE)).not.toBeNull();
        await until("有模式", () => h.ctx().composer.modes.length === 3);
        h.host.act({type: "mode.set", mode: "plan"});
        await until("计划", () => h.ctx().composer.mode === "plan");
        endpoint.script({tool: "shell", args: {command: "touch a"}}, "好");
        h.host.act({type: "composer.submit", text: "改", delivery: "prompt"});
        await until("回复", () => assistants(h.ctx().messages).at(-1)?.text === "好");
        expect(JSON.stringify(h.ctx().messages)).toContain("kernel.tool.modeBlocked");
    });
});

describe("改写历史（输出 25、26）", () => {
    /** 一轮：回复带工具调用，工具结果之后再回复。 */
    async function twoStepTurn(h: Harness): Promise<void> {
        endpoint.script({tool: "read", args: {path: "session://没有.md"}}, "读完了");
        h.host.act({type: "approval.set", mode: "yolo"});
        await until("全部放行", () => h.ctx().composer.approval?.value === "yolo");
        h.host.act({type: "composer.submit", text: "读一下", delivery: "prompt"});
        await until("回复", () => assistants(h.ctx().messages).at(-1)?.text === "读完了");
        await idle(h);
    }

    test("重试最后一条回复：新回复是兄弟，切换器 2/2；切回 1/2 看到旧回复", async () => {
        const w = await world();
        const h = await started(w);
        await twoStepTurn(h);
        expect(h.ctx().interaction.canMutateHistory).toBe(true);
        const last = assistants(h.ctx().messages).at(-1)!;
        expect(h.ctx().branches[last.id]).toBeUndefined();

        endpoint.script("重试的回复");
        h.host.act({type: "message.retry", messageId: last.id});
        await until("新回复", () => assistants(h.ctx().messages).at(-1)?.text === "重试的回复");
        await idle(h);
        const fresh = assistants(h.ctx().messages).at(-1)!;
        await until("分支切换", () => h.ctx().branches[fresh.id]?.total === 2);
        expect(h.ctx().branches[fresh.id]!.index).toBe(2);
        // 前面那一步不受影响：第一条回复（带工具调用）还在。
        expect(assistants(h.ctx().messages)).toHaveLength(2);

        h.host.act({type: "branch.switch", messageId: fresh.id, direction: "previous"});
        await until("切回旧回复", () => assistants(h.ctx().messages).at(-1)?.text === "读完了");
        const old = assistants(h.ctx().messages).at(-1)!;
        await until("位置是 1/2", () => h.ctx().branches[old.id]?.index === 1);
    });

    test("重试中间那条回复：退到它之前，后面的那步不在当前路径上", async () => {
        const w = await world();
        const h = await started(w);
        await twoStepTurn(h);
        const first = assistants(h.ctx().messages)[0]!;
        endpoint.script("这次不调工具");
        h.host.act({type: "message.retry", messageId: first.id});
        await until("新回复", () => assistants(h.ctx().messages).at(-1)?.text === "这次不调工具");
        await idle(h);
        expect(assistants(h.ctx().messages).map((item) => item.text)).toEqual(["这次不调工具"]);
    });

    test("编辑重发：两条文字相同的用户消息，改的是点的那条；原来的还在分支里", async () => {
        const w = await world();
        const h = await started(w);
        endpoint.script("一", "二");
        for (const expected of ["一", "二"]) {
            h.host.act({type: "composer.submit", text: "同一句话", delivery: "prompt"});
            await until("回复", () => assistants(h.ctx().messages).at(-1)?.text === expected);
            await idle(h);
        }
        const users = h.ctx().messages.filter((item) => item.kind === "user");
        expect(users).toHaveLength(2);
        const firstUser = users[0]!;
        h.host.act({type: "message.editStart", messageId: firstUser.id});
        await until("编辑态", () => h.ctx().editing?.messageId === firstUser.id);
        expect(h.ctx().editing).toMatchObject({text: "同一句话", loading: false});
        h.host.act({type: "message.editCancel"});
        await until("取消", () => h.ctx().editing === null);

        h.host.act({type: "message.editStart", messageId: firstUser.id});
        endpoint.script("改过的回复");
        h.host.act({type: "message.editSubmit", messageId: firstUser.id, text: "改过的话"});
        await until("新回复", () => assistants(h.ctx().messages).at(-1)?.text === "改过的回复");
        await idle(h);
        const now = h.ctx().messages.filter((item) => item.kind === "user");
        // 第一条被改，第二条在旧分支上，不在当前路径。
        expect(now).toHaveLength(1);
        expect(now[0]!.blocks).toMatchObject([{kind: "text", text: "改过的话"}]);
        await until("分支切换在新消息上", () => h.ctx().branches[now[0]!.id]?.total === 2);
    });

    test("从此处分支：不发送，留下这条回复；用户消息留下这句话；运行中不能改", async () => {
        const w = await world();
        const h = await started(w);
        endpoint.script("第一轮", "第二轮");
        for (const expected of ["第一轮", "第二轮"]) {
            h.host.act({type: "composer.submit", text: expected, delivery: "prompt"});
            await until("回复", () => assistants(h.ctx().messages).at(-1)?.text === expected);
            await idle(h);
        }
        const before = endpoint.requests.length;
        h.host.act({type: "message.branchFrom", messageId: assistants(h.ctx().messages)[0]!.id});
        await until("退回第一轮之后", () => assistants(h.ctx().messages).length === 1);
        expect(assistants(h.ctx().messages)[0]!.text).toBe("第一轮");
        expect(h.ctx().run.status).toBe("idle");
        expect(endpoint.requests.length).toBe(before);

        endpoint.script("接在第一轮后面");
        h.host.act({type: "composer.submit", text: "换个方向", delivery: "prompt"});
        await until("新分支的回复", () => assistants(h.ctx().messages).at(-1)?.text === "接在第一轮后面");
        await idle(h);
        expect(h.ctx().messages.filter((item) => item.kind === "user")).toHaveLength(2);
    });

    test("从此处分支退到用户消息后：重新生成直接接着跑", async () => {
        const w = await world();
        const h = await started(w);
        endpoint.script("第一次");
        h.host.act({type: "composer.submit", text: "问", delivery: "prompt"});
        await until("回复", () => assistants(h.ctx().messages).at(-1)?.text === "第一次");
        await idle(h);
        const user = h.ctx().messages.find((item) => item.kind === "user")!;
        h.host.act({type: "message.branchFrom", messageId: user.id});
        await until("退到用户消息后", () => assistants(h.ctx().messages).length === 0);
        endpoint.script("接着跑的");
        h.host.act({type: "message.retry", messageId: user.id});
        await until("接着跑了", () => assistants(h.ctx().messages).at(-1)?.text === "接着跑的");
        await idle(h);
        expect(h.ctx().composer.notice).toBeUndefined();

    });

    test("结果未知再点一次用同一个指令 id；明确被拒时编辑器不关", async () => {
        const w = await world();
        const first = await w.window("sh-rewrite-gate");
        let lose = false;
        let refuse = false;
        const seen: string[] = [];
        const gated = new Proxy(first.client, {get(target, key, receiver) {
            if (key !== "rewind") return Reflect.get(target, key, receiver);
            return async (input: {commandId: string}) => {
                seen.push(input.commandId);
                if (refuse) return {ok: false, code: "input-rejected"};
                const result = await target.rewind(input as never);
                if (lose) {
                    lose = false;
                    return {ok: false, code: "unknown-outcome"};
                }
                return result;
            };
        }}) as SessionsClient;
        const h = await harness(w, {remote: gated});
        expect(await h.host.create(PROFILE)).not.toBeNull();
        endpoint.script("一");
        h.host.act({type: "composer.submit", text: "问", delivery: "prompt"});
        await until("回复", () => assistants(h.ctx().messages).at(-1)?.text === "一");
        await idle(h);
        const user = h.ctx().messages.find((item) => item.kind === "user")!;

        refuse = true;
        h.host.act({type: "message.editStart", messageId: user.id});
        h.host.act({type: "message.editSubmit", messageId: user.id, text: "改过的"});
        await until("说明", () => h.ctx().composer.notice !== undefined);
        expect(h.ctx().editing?.messageId).toBe(user.id);
        refuse = false;
        h.host.act({type: "message.editCancel"});

        lose = true;
        const before = seen.length;
        const reply = assistants(h.ctx().messages)[0]!;
        h.host.act({type: "message.branchFrom", messageId: reply.id});
        // 等“结果未知”这条说明本身：上一步被拒的说明还留着，只等“有说明”会在第一次回退还在途时就放行，第二次点击被宿主拦下。
        await until("说明不确定", () => seen.length === before + 1 && (h.ctx().composer.notice as {key?: string} | undefined)?.key === "conversation.history.unknown");
        h.host.act({type: "message.branchFrom", messageId: reply.id});
        await until("再来一次", () => seen.length === before + 2);
        expect(seen[before + 1]).toBe(seen[before]);
    });

    test("分支树：读到全部节点与当前路径；切换到别的分支；关了放掉", async () => {
        const w = await world();
        const h = await started(w);
        endpoint.script("旧回复");
        h.host.act({type: "composer.submit", text: "问", delivery: "prompt"});
        await until("回复", () => assistants(h.ctx().messages).at(-1)?.text === "旧回复");
        await idle(h);
        const oldId = assistants(h.ctx().messages).at(-1)!.id;
        endpoint.script("新回复");
        h.host.act({type: "message.retry", messageId: oldId});
        await until("新回复", () => assistants(h.ctx().messages).at(-1)?.text === "新回复");
        await idle(h);

        expect(h.ctx().interaction.canOpenTree).toBe(true);
        h.host.act({type: "tree.refresh"});
        await until("读完", () => h.ctx().panels.sessionTree?.state === "ready");
        const tree = h.ctx().panels.sessionTree;
        if (tree?.state !== "ready") throw new Error("not ready");
        const labels = tree.nodes.filter((node) => node.type === "assistant").map((node) => node.label);
        expect(labels).toEqual(["旧回复", "新回复"]);
        expect(tree.activePath).toContain(assistants(h.ctx().messages).at(-1)!.id);
        expect(tree.activePath).not.toContain(oldId);

        h.host.act({type: "tree.activate", entryId: oldId});
        await until("切过去", () => assistants(h.ctx().messages).at(-1)?.text === "旧回复");
        h.host.act({type: "tree.copyId", entryId: oldId});
        expect(h.copied).toContain(oldId);
        h.host.act({type: "tree.closed"});
        await until("放掉了", () => h.ctx().panels.sessionTree === undefined);
    });

    test("重开会话也看得到分叉；已归档的不能改写", async () => {
        const w = await world();
        const h = await started(w);
        endpoint.script("旧");
        h.host.act({type: "composer.submit", text: "问", delivery: "prompt"});
        await until("回复", () => assistants(h.ctx().messages).at(-1)?.text === "旧");
        await idle(h);
        endpoint.script("新");
        h.host.act({type: "message.retry", messageId: assistants(h.ctx().messages).at(-1)!.id});
        await until("新回复", () => assistants(h.ctx().messages).at(-1)?.text === "新");
        await idle(h);
        const fresh = await harness(w);
        await fresh.host.open(h.host.sessionId.value!);
        const reply = await until("打开", () => assistants(fresh.ctx().messages).at(-1));
        await until("分叉", () => fresh.ctx().branches[reply.id]?.total === 2);
        fresh.host.act({type: "session.archive", sessionId: fresh.host.sessionId.value!});
        await until("归档", () => fresh.ctx().availability.status === "archived");
        expect(fresh.ctx().interaction.canMutateHistory).toBe(false);
    });
});

describe("中断、设置与模型（输出 7–9）", () => {
    test("改审批模式、模型、推理档写到核心设置；模型选项第一项是跟随默认", async () => {
        const w = await world({"nbook.agent/approvalMode": "yolo"});
        const h = await started(w);
        // 菜单的两档、顺序与文字（输出 8）；别处嵌的控件用同一份列表（输出 67）。
        expect(h.ctx().composer.approval?.options.map((option) => [option.key, (option.label as {key: string}).key, (option.description as {key: string}).key, option.danger === true])).toEqual([
            ["yolo", "conversation.approval.yolo.label", "conversation.approval.yolo.description", false],
            ["ask", "conversation.approval.ask.label", "conversation.approval.ask.description", false],
        ]);
        expect(h.ctx().composer.approval?.value).toBe("yolo");
        h.host.act({type: "approval.set", mode: "ask"});
        await until("审批模式", () => h.ctx().composer.approval?.value === "ask");
        // 旧会话可能停在去掉的档位上：显示成“执行前先问”，照样换得走。
        const session = w.service.session(h.host.sessionId.value!);
        expect((await session.changeSettings({commandId: crypto.randomUUID(), patch: {core: {approvalMode: "yolo"}}})).ok).toBe(true);
        await until("换成都放手", () => h.ctx().composer.approval?.value === "yolo");
        expect((await session.changeSettings({commandId: crypto.randomUUID(), patch: {core: {approvalMode: "auto"}}})).ok).toBe(true);
        await until("旧档显示成先问", () => h.ctx().composer.approval?.value === "ask");
        h.host.act({type: "approval.set", mode: "yolo"});
        await until("从旧档换走", () => h.ctx().composer.approval?.value === "yolo");
        h.host.act({type: "thinking.set", level: "high"});
        await until("推理档", () => h.ctx().composer.thinking === "high");
        expect(h.ctx().composer.models[0]).toMatchObject({key: ""});
        expect(h.ctx().composer.modelKey).toBe("");
    });

    test("选模型记进“最近用过”，选角色与跟随默认不算；标星交给记录；动效样式照设置给；跟随到的角色标“默认”", async () => {
        const w = await world({});
        const seen: string[] = [];
        const picks = {current: () => ({starred: ["local/m"], recent: []}), star: (key: string, on: boolean) => void seen.push(`star ${key} ${String(on)}`), used: (key: string) => void seen.push(`used ${key}`)};
        const role = (id: string) => ({key: `role:${id}`, id, name: id, axis: "gradient" as const, modelLabel: "M", status: "ok" as const, effort: null, description: `${id} 的用途`});
        const h = await started(w, {picks, thinkingStyle: () => "eclipse", thinkingLush: () => true, roles: () => [role("main"), role("deep")]});
        expect(h.ctx().composer.handy).toEqual({starred: ["local/m"], recent: []});
        expect(h.ctx().composer.thinkingStyle).toBe("eclipse");
        expect(h.ctx().composer.thinkingLush).toBe(true);
        const marked = () => h.ctx().composer.roles?.map((item) => [item.key, item.isDefault === true, item.description]);
        expect(marked()).toEqual([["role:main", true, "main 的用途"], ["role:deep", false, "deep 的用途"]]);
        h.host.act({type: "model.set", modelKey: "role:deep"});
        await until("选了角色", () => h.ctx().composer.modelKey === "role:deep");
        expect(marked()?.map((item) => item[1])).toEqual([true, false]);
        h.host.act({type: "model.set", modelKey: "local/m"});
        await until("选了模型", () => h.ctx().composer.modelKey === "local/m");
        h.host.act({type: "model.set", modelKey: ""});
        await until("回到跟随", () => h.ctx().composer.modelKey === "");
        h.host.act({type: "model.star", modelKey: "local/m", starred: false});
        await until("标星", () => seen.length === 2);
        expect(seen).toEqual(["used local/m", "star local/m false"]);
    });

    test("推理档：选择器的档位状态来自内核的解析（角色的默认档、会话明确选的），选“跟随”回到角色的", async () => {
        const local = localModelSettings(endpoint.baseUrl, {compactionRole: true});
        const providers = (local["nbook.models/providers"] as {models: unknown[]}[]).map((provider) => ({...provider, models: [{id: "m", enabled: true, contextWindow: 32_000, reasoning: true}]}));
        const roles = {items: (local["nbook.models/roles"] as {items: {id: string}[]}).items.map((item) => (item.id === "main" ? {...item, effort: "medium"} : item.id === "deep" ? {...item, model: "local/m", effort: "low"} : item))};
        const w = await world({"nbook.models/providers": providers, "nbook.models/roles": roles});
        const h = await started(w);
        await until("跟随角色的默认档", () => h.ctx().composer.effort?.source === "role");
        expect(h.ctx().composer.effort).toMatchObject({kind: "levels", value: "medium", source: "role", follow: {source: "role"}});
        h.host.act({type: "thinking.set", level: "high"});
        await until("明确选了高", () => h.ctx().composer.effort?.source === "session");
        expect(h.ctx().composer.effort).toMatchObject({value: "high", source: "session"});
        h.host.act({type: "thinking.reset"});
        await until("回到跟随", () => h.ctx().composer.effort?.source === "role");
        expect(h.ctx().composer.effort).toMatchObject({value: "medium"});
        expect(h.ctx().composer.thinking).toBeNull();

        // “用默认”回到哪个角色看内核这次解析走的角色，不是 Profile 声明的：会话选了深度，跟随的就是深度的默认档。
        h.host.act({type: "model.set", modelKey: "role:deep"});
        await until("跟随深度的默认档", () => h.ctx().composer.effort?.value === "low");
        // 这个场地没有角色清单可查名字，名字落到角色 id。
        expect(h.ctx().composer.effort?.follow).toEqual({source: "role", name: "deep"});

        // 直接选模型没有角色的默认档；模型不知道默认是哪一档时，钉了档之后照样能回到“由模型决定”。
        h.host.act({type: "model.set", modelKey: "local/m"});
        await until("直接选模型", () => h.ctx().composer.effort?.source !== "role");
        h.host.act({type: "thinking.set", level: "high"});
        await until("钉了高", () => h.ctx().composer.effort?.source === "session");
        expect(h.ctx().composer.effort?.follow).toEqual({source: "model"});
    });

    test("模型能力提示（输出 32）：模型缺 Profile 要的能力时输入框上方写明，发送照常可用；满足时不说，查不到时不说", async () => {
        const w = await world();
        const models = shallowRef<readonly ComposerModelView[]>([{key: "local/m", label: "M", supportsImages: false, contextWindow: 1000}]);
        const entry = {key: PROFILE, name: "测试", description: "", source: "test", status: "ok" as const, modelNeeds: {vision: true, minContext: 2000}};
        const h = await harness(w, {models: () => models.value, profiles: () => [entry]});
        expect(await h.host.create(PROFILE)).not.toBeNull();
        // 这个场地的翻译端口交回键。
        await until("写明缺什么", () => h.ctx().availability.message.includes("profiles.needs.vision"));
        expect(h.ctx().availability.status).toBe("ready");
        expect(h.ctx().availability.message).toContain("profiles.needs.context");

        models.value = [{key: "local/m", label: "M", supportsImages: true, contextWindow: null}];
        await until("满足、窗口未知时不说", () => h.ctx().availability.message === "");
        models.value = [{key: "local/m", label: "M", supportsImages: false}];
        await until("又缺了", () => h.ctx().availability.message.includes("profiles.needs.vision"));
        models.value = [];
        await until("查不到时不说", () => h.ctx().availability.message === "");

        models.value = [{key: "local/m", label: "M", supportsImages: false}];
        await until("缺口又出现", () => h.ctx().availability.message !== "");
        endpoint.script("照常回复");
        h.host.act({type: "composer.submit", text: "有缺口也能发", delivery: "prompt"});
        await until("回复", () => assistants(h.ctx().messages).at(-1)?.text === "照常回复");
    });

    test("选了没绑定的角色：不用重开就说明原因、还能改；绑定之后不刷新页面就能发送", async () => {
        // 按 docs/specs/models/service.md 输出 8，非主力未绑定跟随主力；主力未绑定时才报 role-unbound。
        const local = localModelSettings(endpoint.baseUrl, {compactionRole: true});
        const unboundRoles = {items: (local["nbook.models/roles"] as {items: {id: string; model: string | null}[]}).items.map((role) => (role.id === "main" ? {...role, model: null} : role))};
        const w = await world({"nbook.models/roles": unboundRoles});
        const models = shallowRef<readonly ComposerModelView[]>([{key: "local/m", label: "M", supportsImages: false}]);
        const h = await harness(w, {models: () => models.value});
        expect(await h.host.create(PROFILE)).not.toBeNull();
        h.host.act({type: "model.set", modelKey: "local/m"});
        await until("直接选模型可用", () => h.ctx().availability.status === "ready" && h.ctx().composer.effectiveModel === "M");

        h.host.act({type: "model.set", modelKey: "role:deep"});
        await until("说明没绑定", () => h.ctx().availability.status === "profile-unavailable");
        expect(h.ctx().composer.modelKey).toBe("role:deep");
        expect(h.ctx().composer.effectiveModel).toBeNull();

        const file = JSON.parse(await readFile(w.settings.userFile, "utf8")) as Record<string, {items: {id: string; model: string | null}[]}>;
        file["nbook.models/roles"]!.items.find((role) => role.id === "deep")!.model = "local/m";
        await writeFile(w.settings.userFile, JSON.stringify(file));
        // 模型库的 `changed` 由插件转成新的 `models`，这里按设置生效的时机换。
        await until("绑定生效", () => {
            w.settings.clock.advance(RELOAD_DELAY_MS);
            models.value = [...models.value];
            return h.ctx().availability.status === "ready";
        });
        expect(h.ctx().composer.effectiveModel).toBe("M");
        endpoint.script("绑好了");
        h.host.act({type: "composer.submit", text: "现在能发了吗", delivery: "prompt"});
        await until("回复", () => assistants(h.ctx().messages).at(-1)?.text === "绑好了");
        await idle(h);
        // 本机端点不报缓存：不写 0%。
        expect(h.ctx().usage.cacheHitRate).toBeNull();
    });

    test("运行中模型库变了：对话不重建，运行状态与消息都还在；读得晚的结果不盖读得早的", async () => {
        const w = await world();
        const first = await w.window("sh-model-gate");
        const gates: (() => void)[] = [];
        let gating = false;
        const gated = new Proxy(first.client, {get(target, key, receiver) {
            if (key !== "snapshot") return Reflect.get(target, key, receiver);
            return async (input: never) => {
                const result = await target.snapshot(input);
                // 取到之后才等：这次读到的是旧的，交回得比后一次晚。
                if (gating) await new Promise<void>((resolve) => gates.push(resolve));
                return result;
            };
        }}) as SessionsClient;
        const models = shallowRef<readonly ComposerModelView[]>([{key: "local/m", label: "M", supportsImages: false}]);
        const h = await harness(w, {remote: gated, models: () => models.value});
        expect(await h.host.create(PROFILE)).not.toBeNull();
        const hold = endpoint.hold();
        endpoint.script("写完了");
        h.host.act({type: "composer.submit", text: "开始", delivery: "prompt"});
        await hold.arrived;
        await until("运行中", () => h.ctx().run.status === "running");
        const before = h.ctx().messages.length;

        gating = true;
        models.value = [...models.value];
        await until("第一次读取在等", () => gates.length === 1);
        gating = false;
        const view = w.service.session(h.host.sessionId.value!);
        await view.changeSettings({commandId: crypto.randomUUID(), patch: {core: {model: "没有/这个模型"}}});
        await until("第二次读取已生效", () => h.ctx().availability.status === "profile-unavailable");
        gates[0]!();
        // 第一次读取交回了旧的结果（模型还能用），不算数。等一轮事件循环，让它走完。
        await new Promise<void>((resolve) => setImmediate(resolve));
        expect(h.ctx().availability.status).toBe("profile-unavailable");
        await view.changeSettings({commandId: crypto.randomUUID(), patch: {core: {model: null}}});
        await until("改回来", () => h.ctx().availability.status === "ready");
        expect(h.ctx().run.status).toBe("running");
        expect(h.ctx().messages.length).toBe(before);
        hold.release();
        await until("回复", () => assistants(h.ctx().messages).at(-1)?.text === "写完了");
        await idle(h);
    });

    test("上下文详情：打开时算下一次请求的组成，系统提示词要时才给，关了放掉；模型用不了时说明原因", async () => {
        const w = await world();
        const h = await started(w);
        expect(h.ctx().interaction.canInspectContext).toBe(true);
        expect(h.ctx().panels.contextInspection).toBeUndefined();
        h.host.act({type: "context.refresh"});
        await until("算好了", () => h.ctx().panels.contextInspection?.state === "ready");
        const ready = h.ctx().panels.contextInspection;
        if (ready?.state !== "ready") throw new Error("not ready");
        expect(ready.estimated).toBeGreaterThan(0);
        expect(ready.window).toBeGreaterThan(0);
        expect(ready.areas.map((area) => area.key)).toEqual(["system", "tools", "opening", "history", "turn"]);
        expect(h.ctx().panels.systemPrompt).toBeUndefined();
        h.host.act({type: "systemPrompt.load", refresh: false});
        await until("系统提示词", () => h.ctx().panels.systemPrompt !== undefined);

        h.host.act({type: "context.closed"});
        await until("放掉了", () => h.ctx().panels.contextInspection === undefined && h.ctx().panels.systemPrompt === undefined);

        h.host.act({type: "model.set", modelKey: "没有/这个模型"});
        await until("模型用不了", () => h.ctx().availability.status === "profile-unavailable");
        h.host.act({type: "context.refresh"});
        await until("说明原因", () => h.ctx().panels.contextInspection?.state === "unavailable");
    });

    test("没有模型：发送不可用，说明原因，能打开设置", async () => {
        const w = await world();
        const h = await started(w);
        const view = w.service.session(h.host.sessionId.value!);
        await view.changeSettings({commandId: crypto.randomUUID(), patch: {core: {model: "没有/这个模型"}}});
        const fresh = await harness(w);
        await fresh.host.open(h.host.sessionId.value!);
        await until("不可用", () => fresh.ctx().availability.status === "profile-unavailable");
        expect(fresh.ctx().composer.modelKey).toBe("没有/这个模型");
        expect(fresh.ctx().composer.models.at(-1)).toMatchObject({key: "没有/这个模型", unavailable: expect.any(String)});
        // 没有更具体的卡：标题写原因，按钮打开模型服务（输出 42 的最后一种）。
        expect(fresh.ctx().availability).toMatchObject({title: "conversation.model.unknown", actions: [{id: "open-settings"}]});
        fresh.host.act({type: "availability.act", action: "open-settings"});
        expect(fresh.settingsOpened).toEqual([{section: PROVIDERS_SECTION, layer: "user"}]);
    });

    /** 提示卡用真的目录（严格模式：缺键、缺插值参数会抛），断言写出来的字。 */
    const zh = () => testTextPort("zh-CN", {[AGENT_TEXT_NAMESPACE]: agentCatalogs});
    const DEEP_UNBOUND = {key: "role:deep", name: "深度", axis: "gradient", modelLabel: null, id: "deep", effort: null, status: "unbound"} as const;

    test("profileKey 是响应式的：打开一个会话时先是主创，快照到了换成它的 Profile（第一屏按它取开场指令，conversation.md 输出 41）", async () => {
        const w = await world();
        const h = await started(w);
        const fresh = await harness(w);
        const key = computed(() => fresh.host.profileKey());
        expect(key.value).toBe(MAIN_PROFILE);
        await fresh.host.open(h.host.sessionId.value!);
        await until("换成会话的 Profile", () => key.value === PROFILE);
    });

    test("提示卡：没选会话时只判一家服务商都没有，按钮“接上模型”在原处开面板（宿主没给这条路时去服务商页的添加窗口）；还没读到、有服务商时不出", async () => {
        const w = await world();
        const providers = shallowRef<readonly {id: string; name: string}[] | null>(null);
        const h = await harness(w, {text: zh(), providers: () => providers.value});
        expect(h.ctx().session).toBeNull();
        expect(h.ctx().availability.status).toBe("ready");
        providers.value = [];
        await until("出卡", () => h.ctx().availability.status === "profile-unavailable");
        expect(h.ctx().availability).toMatchObject({title: "还没有可用的模型", actions: [{id: "connect-model", label: "接上模型"}]});
        h.host.act({type: "availability.act", action: "connect-model"});
        expect(h.settingsOpened).toEqual([{section: PROVIDERS_SECTION, focus: "add", layer: "user"}]);
        let connects = 0;
        const panel = await harness(w, {text: zh(), providers: () => [], connectModel: () => void (connects += 1)});
        await until("出卡", () => panel.ctx().availability.status === "profile-unavailable");
        panel.host.act({type: "availability.act", action: "connect-model"});
        expect(connects).toBe(1);
        expect(panel.settingsOpened).toEqual([]);
        providers.value = [{id: "local", name: "本机"}];
        await until("卡消失", () => h.ctx().availability.status === "ready");
    });

    test("提示卡：角色没绑定写出角色与 Profile，去绑定打开角色页、定位到这个角色；服务商一家都没有时先说接上模型", async () => {
        // 按 docs/specs/models/service.md 输出 8，非主力未绑定跟随主力，主力未绑定时才报 role-unbound（role: "main"）。
        const local = localModelSettings(endpoint.baseUrl, {compactionRole: true});
        const unboundRoles = {items: (local["nbook.models/roles"] as {items: {id: string; model: string | null}[]}).items.map((role) => (role.id === "main" ? {...role, model: null} : role))};
        const MAIN_UNBOUND = {key: "role:main", name: "主力", axis: "gradient", modelLabel: null, id: "main", effort: null, status: "unbound"} as const;
        const w = await world({"nbook.models/roles": unboundRoles});
        const providers = shallowRef<readonly {id: string; name: string}[] | null>([{id: "local", name: "本机"}]);
        const h = await harness(w, {text: zh(), providers: () => providers.value, roles: () => [MAIN_UNBOUND, DEEP_UNBOUND]});
        expect(await h.host.create(PROFILE)).not.toBeNull();
        await until("出卡", () => h.ctx().availability.status === "profile-unavailable");
        expect(h.ctx().availability).toMatchObject({title: "“主力”还没选模型", message: "测试默认用“主力”的模型对话。", actions: [{id: "bind-role", label: "去选模型"}]});
        h.host.act({type: "availability.act", action: "bind-role"});
        expect(h.settingsOpened.at(-1)).toEqual({section: ROLES_SECTION, focus: "main", layer: "user"});

        providers.value = [];
        await until("换成接上模型", () => h.ctx().availability.actions[0]?.id === "connect-model");
        // 卡换了，旧卡的按钮不再有去处。
        h.host.act({type: "availability.act", action: "bind-role"});
        expect(h.settingsOpened).toHaveLength(1);
    });

    test("提示卡：没有密钥写出服务商；绑在角色上时说明写角色，直接选的写模型；设置密钥打开服务商页、定位到这家", async () => {
        const local = localModelSettings(endpoint.baseUrl, {compactionRole: true});
        const roles = local["nbook.models/roles"] as {items: {id: string; model: string | null}[]};
        const w = await world({
            "nbook.models/providers": [...(local["nbook.models/providers"] as unknown[]), {id: "keyed", kind: "custom", name: "KeyCo", baseUrl: endpoint.baseUrl, api: "openai-completions", auth: "bearer", models: [{id: "k", enabled: true, contextWindow: 32_000}]}],
            "nbook.models/roles": {items: roles.items.map((role) => (role.id === "deep" ? {...role, model: "keyed/k"} : role))},
        });
        const h = await harness(w, {text: zh(), providers: () => [{id: "local", name: "本机"}, {id: "keyed", name: "KeyCo"}], roles: () => [{...DEEP_UNBOUND, status: "no-credentials"}]});
        expect(await h.host.create(PROFILE)).not.toBeNull();

        h.host.act({type: "model.set", modelKey: "role:deep"});
        await until("出卡", () => h.ctx().availability.status === "profile-unavailable");
        expect(h.ctx().availability).toMatchObject({title: "KeyCo 还没有设置密钥", message: "“深度”选的模型要用 KeyCo 的密钥。", actions: [{id: "set-key", label: "设置密钥"}]});
        h.host.act({type: "availability.act", action: "set-key"});
        expect(h.settingsOpened.at(-1)).toEqual({section: PROVIDERS_SECTION, focus: "keyed", layer: "user"});

        h.host.act({type: "model.set", modelKey: "keyed/k"});
        await until("写模型", () => h.ctx().availability.message === "keyed/k 要用 KeyCo 的密钥。");
    });

    test("故障眉区动态推荐与一步重启用：按标星 → 最近 → 角色绑定推荐至多 2 个可用模型；停用模型点“重新启用”就地恢复；发话后 401/402 出现眉区，换模型或换密钥即消", async () => {
        const local = localModelSettings(endpoint.baseUrl, {compactionRole: true});
        const w = await world({
            "nbook.models/providers": [
                ...(local["nbook.models/providers"] as unknown[]),
                {id: "backup", kind: "custom", name: "BackupAI", baseUrl: endpoint.baseUrl, api: "openai-completions", auth: "none", models: [
                    {id: "star-m", name: "Star Model", enabled: true, contextWindow: 64_000},
                    {id: "recent-m", name: "Recent Model", enabled: true, contextWindow: 64_000},
                ]},
            ],
        });
        const connection = shallowRef("conn-v1");
        const modelEnabled = shallowRef(false);
        const enabledCalls: string[] = [];
        const catalogModels = (): readonly ComposerModelView[] => [
            {key: "local/m", label: "Local Main", supportsImages: false, groupId: "local"},
            {key: "backup/star-m", label: "Star Model", supportsImages: true, groupId: "backup"},
            {key: "backup/recent-m", label: "Recent Model", supportsImages: false, groupId: "backup"},
            {key: "local/ broken", label: "Broken", supportsImages: false, groupId: "local", unavailable: "还没设置密钥"},
        ];
        const h = await harness(w, {
            text: zh(),
            models: catalogModels,
            groups: () => [
                {id: "local", name: "本机", icon: {kind: "initial", text: "L"}},
                {id: "backup", name: "BackupAI", icon: {kind: "key", set: "provider", key: "openai", fallback: "B"}},
            ],
            providers: () => [
                {id: "local", name: "本机", connection: connection.value},
                {id: "backup", name: "BackupAI", connection: "conn-b"},
            ],
            picks: {
                current: () => ({starred: ["backup/star-m"], recent: ["backup/recent-m"]}),
                star: () => undefined,
                used: () => undefined,
            },
            roleModel: (roleId) => (roleId === "main" ? "local/m" : null),
            lookupModel: (ref) => (ref === "local/off-m" ? {name: "Off Model", enabled: modelEnabled.value, status: "ok"} : undefined),
            enableModel: async (ref) => {
                enabledCalls.push(ref);
                modelEnabled.value = true;
                // 切回可用模型模拟重启用生效后模型解析恢复。
                h.host.act({type: "model.set", modelKey: "local/m"});
                return true;
            },
        });
        expect(await h.host.create(PROFILE)).not.toBeNull();

        // 1. 已停用模型：给出“重新启用”与按标星 → 最近排序的 2 个可用推荐模型。
        h.host.act({type: "composer.draftChanged", text: "打到一半的第三章提纲"});
        h.host.act({type: "model.set", modelKey: "local/off-m"});
        await until("停用眉区出现", () => h.ctx().availability.status === "profile-unavailable");
        expect(h.ctx().composer.draft.text).toBe("打到一半的第三章提纲");
        expect(h.ctx().availability).toMatchObject({
            title: "当前模型 Off Model 已停用",
            actions: [{id: "enable-model", label: "重新启用"}],
            alternatives: [
                {modelKey: "backup/star-m", label: "Star Model"},
                {modelKey: "backup/recent-m", label: "Recent Model"},
            ],
        });
        h.host.act({type: "availability.act", action: "enable-model"});
        await until("一步重新启用后恢复可发", () => h.ctx().availability.status === "ready");
        expect(enabledCalls).toEqual(["local/off-m"]);
        expect(h.ctx().composer.draft.text).toBe("打到一半的第三章提纲");

        // 2. 发话后遇到 401（密钥被拒）：composer.fault 出现、排除故障服务商 local 的模型，推荐 backup 的 2 个模型；更新凭据连接版本或切换模型即消。
        endpoint.script({status: 401});
        h.host.act({type: "composer.submit", text: "试试这句", delivery: "prompt"});
        await idle(h);
        await until("401 运行时眉区出现", () => h.ctx().composer.fault != null);
        expect(h.ctx().composer.fault).toMatchObject({
            tone: "danger",
            title: "本机 密钥被拒（401）",
            actions: [{id: "set-key", label: "去换密钥"}, {id: "dismiss-fault", label: "已恢复，继续"}],
            alternatives: [
                {modelKey: "backup/star-m", label: "Star Model"},
                {modelKey: "backup/recent-m", label: "Recent Model"},
            ],
        });
        h.host.act({type: "availability.act", action: "set-key"});
        expect(h.settingsOpened.at(-1)).toEqual({section: PROVIDERS_SECTION, focus: "local", layer: "user"});

        // 用户一键换用推荐模型：composer.fault 立刻收起，并可马上继续刚才那一轮！
        h.host.act({type: "model.set", modelKey: "backup/star-m"});
        await until("换用可用模型后眉区即刻收起", () => (h.ctx().composer.fault ?? null) === null && h.ctx().composer.modelKey === "backup/star-m");

        // 再试一次 402（额度用完）：这次模拟用户在设置里更新了该服务商凭据/连接版本，眉区同样自动收起。
        endpoint.script({status: 402});
        h.host.act({type: "composer.submit", text: "再试一句", delivery: "prompt"});
        await idle(h);
        await until("402 额度眉区出现", () => h.ctx().composer.fault?.title === "BackupAI 额度或余额已用完");
        // 额度用完时优先把另一家可用服务商（local/m）排在同服务商（backup/recent-m）前面。
        expect(h.ctx().composer.fault?.alternatives?.map((item) => item.modelKey)).toEqual(["local/m", "backup/recent-m"]);
        h.host.act({type: "model.set", modelKey: "local/m"});
        await until("切到另一家后额度眉区收起", () => (h.ctx().composer.fault ?? null) === null);
        endpoint.script("换模型后顺利回复");
        h.host.act({type: "run.continue"});
        await until("继续成功拿到回复", () => assistants(h.ctx().messages).some((item) => item.text.includes("换模型后顺利回复")));
    });

    test("单服务商与有归属的 Bot 主对话遇到 402 额度用完：外部充值后点“已恢复，继续”立即收起眉区并解锁发话（重开同一会话也不再锁死，新一轮再失败仍照报）", async () => {
        const w = await world();
        const created = await w.service.create({profile: PROFILE, owner: {id: "lyra"}});
        if (!created.ok) throw new Error(created.code);
        const ownedId = created.value.id;
        const owner: SessionOwner = {plugin: "nbook.bots", id: "lyra"};
        const owners: SessionOwners = {
            known: () => owner,
            ownerOf: async () => owner,
            identity: () => ({name: "星璃"}),
            seenOf: () => 0,
        };
        const h = await harness(w, {
            text: zh(),
            owners,
            providers: () => [{id: "local", name: "DeepSeek", connection: "conn-only"}],
        });
        await h.host.open(ownedId);
        await until("Bot 主对话就绪", () => h.ctx().session?.id === ownedId && h.ctx().availability.status === "ready");

        endpoint.script({status: 402});
        h.host.act({type: "composer.submit", text: "帮我看第四章结尾", delivery: "prompt"});
        await idle(h);
        await until("单服务商 402 眉区出现", () => h.ctx().composer.fault != null);
        expect(h.ctx().composer.fault).toMatchObject({
            title: "DeepSeek 额度或余额已用完",
            actions: [
                {id: "check-provider", label: "去查看服务商"},
                {id: "dismiss-fault", label: "已恢复，继续"},
            ],
        });
        expect(h.ctx().composer.fault?.alternatives).toBeUndefined();

        // 用户在外部充值期间顺手打了补充草稿，然后点“已恢复，继续”：草稿保留、眉区即刻收起、重开同一 Bot 会话也保持解除。
        h.host.act({type: "composer.draftChanged", text: "已充值好，顺便看第五章衔接"});
        h.host.act({type: "availability.act", action: "dismiss-fault"});
        expect(h.ctx().composer.fault).toBeUndefined();
        expect(h.ctx().composer.draft.text).toBe("已充值好，顺便看第五章衔接");

        await h.host.open(ownedId);
        await until("重开 Bot 主对话后仍保持解除", () => h.ctx().session?.id === ownedId && h.ctx().availability.status === "ready");
        expect(h.ctx().composer.fault).toBeUndefined();

        // 新一轮若再次触发 402（新的 runId），眉区照常重新出现；再次解除后直接发话成功。
        endpoint.script({status: 402});
        h.host.act({type: "composer.submit", text: "已充值好，顺便看第五章衔接", delivery: "prompt"});
        await idle(h);
        await until("新一轮 402 再次提示", () => h.ctx().composer.fault?.title === "DeepSeek 额度或余额已用完");
        h.host.act({type: "availability.act", action: "dismiss-fault"});
        expect(h.ctx().composer.fault).toBeUndefined();

        endpoint.script("第五章衔接已看完。");
        h.host.act({type: "run.continue"});
        await until("解除后继续顺利拿到回复", () => assistants(h.ctx().messages).some((item) => item.text.includes("第五章衔接已看完")));
    });

    test("岗位在 profileSettings 覆盖 model 或 role 时：对齐后端解析顺序（model 不走 role:*、role 走角色绑定），且 profileSettings 变化即时刷新会话模型并清理旧直接引用监听", async () => {
        const baseModels = localModelSettings(endpoint.baseUrl, {compactionRole: true});
        const w = await world({
            "nbook.models/providers": [{
                id: "local",
                kind: "custom",
                name: "本机",
                baseUrl: endpoint.baseUrl,
                api: "openai-completions",
                auth: "none",
                models: [
                    {id: "m", enabled: true, contextWindow: 32_000},
                    {id: "profile-off", enabled: false, contextWindow: 32_000},
                    {id: "deep-off", enabled: false, contextWindow: 32_000},
                ],
            }],
            "nbook.models/roles": {
                items: ((baseModels["nbook.models/roles"] as {items: {id: string; model: string | null}[]}).items).map((item) => (
                    item.id === "deep" ? {...item, model: "local/deep-off"} : item
                )),
            },
            "nbook.agent/profileSettings": {[PROFILE]: {model: "local/profile-off"}},
        });
        const profileOverrides = shallowRef<Readonly<Record<string, {readonly model?: string; readonly role?: string}>>>({
            [PROFILE]: {model: "local/profile-off"},
        });
        const wantedRefs: Array<string | null> = [];
        const enabledCalls: string[] = [];
        const h = await harness(w, {
            text: zh(),
            models: () => [
                {key: "local/m", label: "Main Usable", supportsImages: false, groupId: "local"},
            ],
            providers: () => [{id: "local", name: "本机", connection: "conn-1"}],
            // role:main 绑着可用的 local/m；role:deep 绑着已停用的 local/deep-off。
            roleModel: (roleId) => (roleId === "main" ? "local/m" : roleId === "deep" ? "local/deep-off" : null),
            profileModel: (profile) => {
                const all = profileOverrides.value;
                return profile === "" ? null : all[profile] ?? null;
            },
            wantModelReference: (ref) => void wantedRefs.push(ref),
            lookupModel: (ref) => (
                ref === "local/profile-off"
                    ? {name: "Profile Direct Off", enabled: false, status: "ok"}
                    : ref === "local/deep-off"
                        ? {name: "Deep Role Off", enabled: false, status: "ok"}
                        : undefined
            ),
            enableModel: async (ref) => {
                enabledCalls.push(ref);
                return true;
            },
        });
        const createdId = await h.host.create(PROFILE);
        expect(createdId).not.toBeNull();
        await until("岗位直指停用模型的眉区出现", () => h.ctx().availability.status === "profile-unavailable");

        // 1. setting.model 直指模型：登记直接引用监听，不误排除 role:main 绑着的可用模型 local/m，点“重新启用”开启 local/profile-off。
        expect(wantedRefs.at(-1)).toBe("local/profile-off");
        expect(h.ctx().availability).toMatchObject({
            status: "profile-unavailable",
            title: "当前模型 Profile Direct Off 已停用",
            actions: [{id: "enable-model", label: "重新启用"}],
            alternatives: [{modelKey: "local/m", label: "Main Usable"}],
        });
        h.host.act({type: "availability.act", action: "enable-model"});
        await until("重新启用的是岗位直指模型", () => enabledCalls.length === 1);
        expect(enabledCalls).toEqual(["local/profile-off"]);

        // 2. 若 setting.model 被手写成 "role:main"，与后端 resolveReference 一致按字面引用处理，绝不误认成 role:main 绑着的 local/m。
        profileOverrides.value = {[PROFILE]: {model: "role:main"}};
        expect(wantedRefs.at(-1)).toBe("role:main");
        expect(h.ctx().availability).toMatchObject({
            status: "profile-unavailable",
            alternatives: [{modelKey: "local/m", label: "Main Usable"}],
        });

        // 3. 在 Profile 设置页把岗位改为角色覆盖（{role: "deep"}，models 列表本身不变）：
        // 先让服务端重载设置文件，再推送给窗口的 profileModel，验证宿主清理直接引用监听（wantModelReference(null)）并自动 refreshModel 切到 Deep Role Off。
        const file1 = JSON.parse(await readFile(w.settings.userFile, "utf8")) as Record<string, unknown>;
        file1["nbook.agent/profileSettings"] = {[PROFILE]: {role: "deep"}};
        await writeFile(w.settings.userFile, JSON.stringify(file1));
        await until("服务端重载 role:deep", async () => {
            w.settings.clock.advance(RELOAD_DELAY_MS);
            const snap = await h.client.snapshot({sessionId: createdId!});
            return snap.ok && !snap.value.model.ok && (snap.value.model as {role?: string}).role === "deep";
        });
        profileOverrides.value = {[PROFILE]: {role: "deep"}};
        expect(wantedRefs.at(-1)).toBeNull();
        await until("宿主随 profileSettings 变化自动刷新为 Deep Role Off", () => h.ctx().availability.title === "当前模型 Deep Role Off 已停用");
        expect(h.ctx().availability.alternatives).toEqual([{modelKey: "local/m", label: "Main Usable"}]);

        // 4. 再清空岗位覆盖（回到默认主力角色 main）：不改 models 也能自动刷新会话快照，availability 立即恢复 ready。
        const file2 = JSON.parse(await readFile(w.settings.userFile, "utf8")) as Record<string, unknown>;
        file2["nbook.agent/profileSettings"] = {};
        await writeFile(w.settings.userFile, JSON.stringify(file2));
        await until("服务端重载空 profileSettings", async () => {
            w.settings.clock.advance(RELOAD_DELAY_MS);
            const snap = await h.client.snapshot({sessionId: createdId!});
            return snap.ok && snap.value.model.ok;
        });
        profileOverrides.value = {};
        await until("清空岗位覆盖后会话模型自动刷新恢复就绪", () => h.ctx().availability.status === "ready" && h.ctx().composer.effectiveModel === "Main Usable");
    });

    test("无 Profile 的会话（meta.profile === null）：不把 null 传给 profileModel，且编辑草稿或改 profileSettings 不会循环触发 refreshModel", async () => {
        const w = await world();
        const created = await w.service.create({profile: PROFILE});
        if (!created.ok) throw new Error(created.code);
        const {client} = await w.window("sh-null-profile");
        let snapshotCalls = 0;
        const nullProfileRemote = new Proxy(client, {
            get(target, key, receiver) {
                if (key !== "snapshot") return Reflect.get(target, key, receiver);
                return async (input: {sessionId: string}) => {
                    snapshotCalls += 1;
                    const res = await target.snapshot(input);
                    return res.ok ? {...res, value: {...res.value, profile: null}} : res;
                };
            },
        }) as SessionsClient;
        const profileOverrides = shallowRef<Readonly<Record<string, {readonly model?: string; readonly role?: string}>>>({});
        const seenArgs: unknown[] = [];
        const h = await harness(w, {
            remote: nullProfileRemote,
            profileModel: (profile) => {
                seenArgs.push(profile);
                const all = profileOverrides.value;
                return profile === "" ? null : all[profile] ?? null;
            },
        });
        await h.host.open(created.value.id);
        await until("无 Profile 会话加载完成", () => h.ctx().availability.status === "ready");
        expect(snapshotCalls).toBe(1);

        // 连续触发 bump()（改草稿）与改全局 profileSettings：绝不产生 refreshModel 循环重取，且传给 profileModel 的参数恒为 string。
        h.host.act({type: "composer.draftChanged", text: "第一句草稿"});
        h.host.act({type: "composer.draftChanged", text: "第二句草稿"});
        profileOverrides.value = {[PROFILE]: {role: "deep"}};
        await Promise.resolve();
        await Promise.resolve();
        expect(snapshotCalls).toBe(1);
        expect(seenArgs.every((item) => typeof item === "string")).toBe(true);
    });

    test("归档：显示原因，能恢复", async () => {
        const w = await world();
        const h = await started(w);
        h.host.act({type: "session.archive", sessionId: h.host.sessionId.value!});
        await until("归档", () => h.ctx().availability.status === "archived");
        h.host.act({type: "availability.act", action: "restore"});
        await until("恢复", () => h.ctx().availability.status === "ready");
    });

    test("复制：消息与工具调用", async () => {
        const w = await world();
        const h = await started(w);
        endpoint.script("这段要复制");
        h.host.act({type: "composer.submit", text: "你好", delivery: "prompt"});
        await until("回复", () => assistants(h.ctx().messages).length === 1);
        await idle(h);
        h.host.act({type: "message.copy", messageId: assistants(h.ctx().messages)[0]!.id});
        expect(h.copied).toEqual(["这段要复制"]);
    });
});

describe("寿命", () => {
    test("组件都还回去之后等 30 秒才取消订阅；期间借回来不重新打开；之后借回来重新打开同一个，这不算一次打开（不加 opened、不写最近的会话）", async () => {
        const w = await world();
        const h = await started(w);
        const id = h.host.sessionId.value!;
        endpoint.script("回复");
        h.host.act({type: "composer.submit", text: "你好", delivery: "prompt"});
        await until("回复", () => assistants(h.ctx().messages).length === 1);
        await idle(h);
        const give = h.host.borrow();
        give();
        w.settings.clock.advance(RELEASE_DELAY_MS - 1);
        const again = h.host.borrow();
        again();
        w.settings.clock.advance(RELEASE_DELAY_MS + 1);
        // 只放开了订阅：记号还在，借回来重新打开。
        expect(h.host.sessionId.value).toBe(id);
        const openedBefore = h.host.opened.value;
        h.recent.value = null;
        const back = h.host.borrow();
        await until("重新打开", () => assistants(h.ctx().messages).length === 1);
        expect(h.host.opened.value).toBe(openedBefore);
        expect(h.recent.value).toBeNull();
        back();
    });
});

describe("模型请求的入口（request-trace.md 的入口表）", () => {
    test("顶栏的“查看模型请求”与回复上的“查看这次请求”补上当前会话交给宿主；回复带着它出自的请求序号", async () => {
        const w = await world();
        const h = await started(w);
        endpoint.script("你好，作者。");
        h.host.act({type: "composer.submit", text: "你好", delivery: "prompt"});
        await until("回复到了", () => h.ctx().messages.some((message) => message.kind === "assistant" && message.request !== undefined));
        const reply = h.ctx().messages.find((message) => message.kind === "assistant");
        const sessionId = h.host.sessionId.value!;
        h.host.act({type: OPEN_REQUESTS_ACTION});
        h.host.act({type: OPEN_REQUEST_ACTION, payload: {request: reply?.kind === "assistant" ? reply.request ?? null : null}});
        await until("两个入口都交给了宿主", () => h.requestsOpened.length === 2);
        expect(h.requestsOpened).toEqual([{sessionId}, {sessionId, request: 1}]);
    });
});

describe("活动条目（输出 19）", () => {
    test("先订阅后快照；运行中、等用户分开数；优先切到等用户的；结束就没有", async () => {
        const w = await world();
        const h = await started(w);
        const controller = new AbortController();
        const activity = createAgentActivity(h.client, (message) => {
            throw new Error(message);
        });
        await activity.start(controller.signal);
        expect(activity.active.value).toBe(false);
        endpoint.script({tool: "write", args: {path: "profile://一.md", content: "内容"}}, "好");
        h.host.act({type: "composer.submit", text: "写", delivery: "prompt"});
        await until("等用户", () => activity.waiting.value === 1);
        expect(activity.target.value).toBe(h.host.sessionId.value);
        expect(activity.active.value).toBe(true);
        h.host.act({type: "input.submit", batchKey: approvals(h.ctx())[0]!.id, resolutions: {kind: "approval", decision: "allow"}});
        await idle(h);
        await until("没有了", () => !activity.active.value);
        controller.abort();
    });

    test("后台会话不算", async () => {
        const w = await world();
        const h = await harness(w);
        const hold = endpoint.hold();
        endpoint.script("好");
        const started_ = await w.service.startTask({taskId: crypto.randomUUID(), profile: PROFILE, input: {text: "后台"}, background: true});
        if (!started_.ok) throw new Error(started_.code);
        await hold.arrived;
        const listed = await h.client.activity({});
        expect(listed).toEqual({ok: true, value: []});
        hold.release();
        await w.service.session(started_.sessionId).waitRun(started_.runId);
    });
});

test("工具名：给模型的名字相同的画法也相同", () => {
    expect(displayToolName("nbook.agent.edit-replace")).toBe("edit");
    expect(displayToolName("nbook.agent.ask-form")).toBe("ask");
    expect(displayToolName("nbook.agent.shell")).toBe("shell");
    expect(displayToolName("lab.publish_chapter")).toBe("publish_chapter");
});

describe("手动压缩（输出 20）", () => {
    const compact = (h: Harness, argsText = "") => h.host.act({type: "command.run", name: "compact", argsText});
    const dividers = (ctx: AgentConversationContext) => ctx.messages.filter((message) => message.kind === "system" && message.source === "compaction");

    test("视图只列宿主做了的命令", async () => {
        const w = await world();
        const h = await harness(w);
        // 会话档不列 `clear`：输入 `/clear` 按普通文字发出（conversation.md 输出 66）。
        expect(h.ctx().interaction.commands).toEqual(["compact", "new", "fork", "rename", "model", "plan", "mode", "reload"]);
    });

    test("没有会话时不新建，说明还没有对话；有对话时压缩：要求进提示词，分隔线带详情，运行结束后输入框干净", async () => {
        const w = await world();
        const h = await harness(w);
        compact(h, "保留人名");
        await until("说明", () => h.ctx().composer.notice !== undefined);
        expect(h.ctx().composer.notice).toMatchObject({key: "conversation.compact.noSession"});
        expect(h.ctx().session).toBeNull();

        endpoint.script("答一");
        h.host.act({type: "composer.submit", text: "第一问", delivery: "prompt"});
        await until("回复", () => assistants(h.ctx().messages).at(-1)?.text === "答一");
        await idle(h);
        endpoint.script("压缩后的摘要");
        const before = endpoint.requests.length;
        const hold = endpoint.hold();
        compact(h, "保留人名");
        await hold.arrived;
        // 压缩在跑：视图拿到 kind，上一轮不被画成运行中。
        expect(h.ctx().run).toMatchObject({status: "running", kind: "compact"});
        hold.release();
        await until("分隔线", () => dividers(h.ctx()).length === 1);
        await idle(h);
        expect(h.ctx().run.kind).toBeUndefined();
        const divider = dividers(h.ctx())[0] as Extract<MessageView, {kind: "system"}>;
        expect(divider.text).toBe("压缩后的摘要");
        expect(divider.compaction).toMatchObject({method: "nbook.agent.inplace", require: ["保留人名"], keptTurns: null});
        expect(JSON.stringify(endpoint.requests.slice(before).at(-1)!.messages)).toContain("保留人名");
        expect(h.ctx().composer.draft.text).toBe("");
        // 压缩的运行不属于任何一轮：上一轮的回复没被改。
        expect(assistants(h.ctx().messages).map((message) => message.status)).toEqual(["done"]);
    }, 40_000);

    test("没有可压缩的内容：文字放回输入框，说明原因，不留运行", async () => {
        const w = await world();
        const h = await started(w);
        compact(h, "保留人名");
        await until("被拒", () => h.ctx().composer.notice !== undefined);
        expect(h.ctx().composer.notice).toMatchObject({key: "conversation.compact.nothingToCompact"});
        expect(h.ctx().composer.draft.text).toBe("/compact 保留人名");
        expect(h.ctx().run.status).toBe("idle");
    });

    test("运行中受理：说明“将在这一步结束后压缩”，运行结束后收掉", async () => {
        const w = await world();
        const h = await started(w);
        endpoint.script("答一");
        h.host.act({type: "composer.submit", text: "第一问", delivery: "prompt"});
        await until("回复", () => assistants(h.ctx().messages).at(-1)?.text === "答一");
        await idle(h);
        const hold = endpoint.hold();
        endpoint.script("答二");
        h.host.act({type: "composer.submit", text: "第二问", delivery: "prompt"});
        await hold.arrived;
        compact(h);
        await until("说明", () => h.ctx().composer.notice !== undefined);
        expect(h.ctx().composer.notice).toMatchObject({key: "conversation.compact.queued"});
        endpoint.script("这次压缩的摘要");
        hold.release();
        await idle(h);
        await until("说明收掉", () => h.ctx().composer.notice === undefined);
    }, 40_000);
});

describe("重取开场（conversation.md 输出 65）", () => {
    const reload = (h: Harness) => h.host.act({type: "command.run", name: "reload", argsText: ""});
    const reloadedLines = (ctx: AgentConversationContext) => ctx.messages.filter((message) => message.kind === "system" && message.source === "reloaded");

    test("会话档的空对话（有会话、还没说过话）里受理：消息流只有一条线，标签只说规则文件", async () => {
        const w = await world();
        const h = await started(w);
        expect(h.ctx().messages).toEqual([]);
        reload(h);
        await until("线", () => reloadedLines(h.ctx()).length === 1);
        expect(h.ctx().messages).toHaveLength(1);
        expect(reloadedLines(h.ctx())[0]).toMatchObject({label: {key: "harness.reloaded"}});
        expect(h.ctx().composer.notice).toBeUndefined();
    });

    test("没有会话时不新建，说明还没有对话；有对话时受理：消息流多一条线，旧消息还在，输入框干净、没有说明", async () => {
        const w = await world();
        const h = await harness(w);
        reload(h);
        await until("说明", () => h.ctx().composer.notice !== undefined);
        expect(h.ctx().composer.notice).toMatchObject({key: "conversation.reload.noSession"});
        expect(h.ctx().session).toBeNull();

        endpoint.script("答一");
        h.host.act({type: "composer.submit", text: "第一问", delivery: "prompt"});
        await until("回复", () => assistants(h.ctx().messages).at(-1)?.text === "答一");
        await idle(h);
        reload(h);
        await until("线", () => reloadedLines(h.ctx()).length === 1);
        expect(h.ctx().composer.notice).toBeUndefined();
        expect(h.ctx().composer.draft.text).toBe("");
        expect(assistants(h.ctx().messages).map((message) => message.text)).toEqual(["答一"]);
    });

    test("运行中被拒：/reload 放回输入框，说明运行中不能重新读取；没有线", async () => {
        const w = await world();
        const h = await started(w);
        const hold = endpoint.hold();
        endpoint.script("答一");
        h.host.act({type: "composer.submit", text: "第一问", delivery: "prompt"});
        await hold.arrived;
        reload(h);
        await until("被拒", () => h.ctx().composer.notice !== undefined);
        expect(h.ctx().composer.notice).toMatchObject({key: "conversation.reload.running"});
        expect(h.ctx().composer.draft.text).toBe("/reload");
        hold.release();
        await idle(h);
        expect(reloadedLines(h.ctx())).toHaveLength(0);
    }, 40_000);

    test("结果未知只说明、文字不放回，再执行一次用同一个指令 id；read-only 与别的码各按自己的文案说明并放回", async () => {
        const w = await world();
        const window = await w.window("sh-reload-gate");
        /** 每次调用的结果：null 交给真实服务端，其余是假的失败码。 */
        // 第一次是命令超时：与链路的结果未知一样处理（`/clear`、`/fork` 的用例覆盖链路的结果未知）。
        const outcomes: (string | null)[] = ["slash-command-timeout", null, "read-only", "log-broken"];
        const seen: string[] = [];
        // 内置命令经 `runSlashCommand` 执行：内核的拒绝由宿主命令转交成 `slash-command-rejected`，命令超时是它自己的码。
        const gated = new Proxy(window.client, {get(target, key, receiver) {
            if (key !== "runSlashCommand") return Reflect.get(target, key, receiver);
            return async (input: {commandId: string; name: string}) => {
                if (input.name !== "reload") return target.runSlashCommand(input as never);
                seen.push(input.commandId);
                const code = outcomes.shift();
                return code === null ? target.runSlashCommand(input as never) : code === "slash-command-timeout" ? {ok: false, code} : {ok: false, code: "slash-command-rejected", detail: {code}};
            };
        }}) as SessionsClient;
        const h = await harness(w, {remote: gated});
        expect(await h.host.create(PROFILE)).not.toBeNull();

        reload(h);
        await until("结果未知", () => h.ctx().composer.notice !== undefined);
        expect(h.ctx().composer.notice).toMatchObject({key: "conversation.reload.unknown"});
        expect(h.ctx().composer.draft.text).toBe("");

        reload(h);
        await until("线", () => reloadedLines(h.ctx()).length === 1);
        expect(seen[1]).toBe(seen[0]);

        reload(h);
        await until("只读", () => (h.ctx().composer.notice as {key?: string} | undefined)?.key === "conversation.reject.readOnly" || undefined);
        expect(h.ctx().composer.draft.text).toBe("/reload");
        expect(seen[2]).not.toBe(seen[1]);

        // 没有发送任何话，不说“发送失败”。
        reload(h);
        await until("别的码", () => (h.ctx().composer.notice as {key?: string} | undefined)?.key === "conversation.history.failed" || undefined);
        expect(h.ctx().composer.notice).toMatchObject({params: {code: "log-broken"}});
        expect(h.ctx().composer.draft.text).toBe("/reload");
        expect(seen[3]).not.toBe(seen[2]);
    });
});

describe("子代理（w00032 t14）", () => {
    test("工具名：nbook.agent 的子代理与任务工具显式映射，别的插件的同名工具不认", () => {
        expect(["nbook.agent.spawn", "nbook.agent.send", "nbook.agent.answer", "nbook.agent.wait", "nbook.agent.kill", "nbook.agent.jobs"].map(displayToolName)).toEqual(["agent_spawn", "agent_send", "agent_answer", "agent.wait", "agent.kill", "agent.jobs"]);
        expect(displayToolName("other.plugin.wait")).toBe("wait");
    });

    test("后代的审批进停靠区、标来源、取预览，按事项所在的会话应答；进行中的调用在 activeCalls；子会话的顶栏有路径、父 Agent 的话标作者", async () => {
        const w = await world();
        const h = await harness(w);
        const parent = await h.host.create(MAIN_PROFILE);
        expect(parent).not.toBeNull();
        endpoint.scriptFor("改人物卡", {tool: "write", args: {path: "user://a.md", content: "新的人物卡"}}, "改好了");
        endpoint.script({tool: "agent_spawn", args: {profile: "nbook.agent.adhoc", prompt: "改人物卡", initial: {role: "设定核对员"}, async: true}}, "派出去了");
        h.host.act({type: "composer.submit", text: "派一个", delivery: "prompt"});
        const docked = () => {
            w.settings.clock.advance(250);
            return approvals(h.ctx()).find((item) => item.source !== undefined);
        };
        await until("子会话的审批进停靠区", () => docked() !== undefined);
        expect(docked()!.source).toMatchObject({name: "改人物卡", icon: "i-lucide-bot"});
        await until("取到预览", () => docked()?.preview.state === "ready");
        expect(h.ctx().activeCalls).toHaveLength(1);
        // 停靠区的界面状态同向导：归还超过 30 秒再借回还在。
        const dockState = {collapsed: true, index: 0, wizard: {collapsed: false, step: 0, approvals: {}, notes: {}, answers: {}}};
        h.host.act({type: "dock.state", state: dockState});
        const give = h.host.borrow();
        give();
        w.settings.clock.advance(RELEASE_DELAY_MS + 1);
        const back = h.host.borrow();
        await until("重新打开", () => docked() !== undefined);
        expect(h.ctx().dockState).toEqual(dockState);
        back();
        // 停靠的事项不替换输入框：阻塞的只有这个会话自己的同步事项。
        expect(h.ctx().pendingInputs.filter((item) => item.source === undefined && item.async !== true)).toEqual([]);
        const item = docked()!;
        const child = item.source!.sessionId;
        h.host.act({type: "input.submit", batchKey: item.id, resolutions: {kind: "approval", decision: "allow"}, sessionId: child});
        await until("子会话跑完", () => {
            w.settings.clock.advance(250);
            return h.ctx().pendingInputs.length === 0 && (h.ctx().activeCalls ?? []).length === 0;
        });
        expect(await readFile(join(w.stateRoot, "user", "a.md"), "utf8")).toBe("新的人物卡");

        await h.host.open(child);
        await until("顶栏路径", () => h.ctx().session?.path?.[0]?.id === parent);
        const first = h.ctx().messages.find((message) => message.kind === "user");
        expect(first?.kind === "user" && first.author).toMatchObject({icon: "i-lucide-feather"});
        // 父 Agent 发来的话不是用户说的：上方向键翻不到。
        expect(h.ctx().composer.recall).not.toContain("改人物卡");
    });

    test("会话面板：子会话带父会话、父会话带个数；搜索命中子会话时上级弱化列出；状态栏按会话树数运行中", async () => {
        const w = await world();
        const h = await harness(w);
        const parent = await h.host.create(MAIN_PROFILE);
        if (parent === null) throw new Error("Parent session creation failed");
        endpoint.scriptFor("慢慢查一遍", "查完了");
        const held = endpoint.holdFor("慢慢查一遍");
        endpoint.script({tool: "agent_spawn", args: {profile: "nbook.agent.adhoc", prompt: "慢慢查一遍", initial: {role: "核对员"}, async: true}}, "派了");
        h.host.act({type: "composer.submit", text: "派", delivery: "prompt"});
        await held.arrived;
        await idle(h);
        const controller = new AbortController();
        const activity = createAgentActivity(h.client, (message) => {
            throw new Error(message);
        });
        await activity.start(controller.signal);
        await until("子会话在跑", () => activity.running.value === 1);
        expect(activity.items.value).toEqual([expect.objectContaining({state: "running", root: parent})]);

        const list = createSessionList({remote: h.client, project: null, profileEntries: () => [], activity: () => activity.items.value, failed: (code) => code, now: () => 0});
        await list.refresh();
        const child = list.items.value.find((item) => item.parentId === parent);
        expect(child).toMatchObject({title: "慢慢查一遍", status: "running"});
        expect(list.items.value.find((item) => item.id === parent)).toMatchObject({childCount: 1});
        list.query.value = "慢慢查";
        expect(Object.fromEntries(list.items.value.map((item) => [item.id, item.dimmed === true]))).toEqual({[child!.id]: false, [parent]: true});
        held.release();
        await until("子会话跑完", () => activity.running.value === 0);
        controller.abort();

        const recent = createRecentSessions({remote: h.client, project: null});
        list.query.value = "";
        await recent.refresh();
        expect(recent.sessions.value.map((session) => session.id)).toEqual([parent]);

        expect(await h.client.archive({sessionId: parent, commandId: crypto.randomUUID(), archived: true})).toMatchObject({ok: true});
        await Promise.all([list.refresh(), recent.refresh()]);
        expect({
            panel: list.items.value.map((item) => item.id),
            rail: list.roots.value.map((session) => session.id),
            recent: recent.sessions.value.map((session) => session.id),
        }).toEqual({panel: [], rail: [], recent: []});
        list.query.value = "慢慢查";
        expect(list.items.value).toEqual([]);

        expect(await h.client.archive({sessionId: parent, commandId: crypto.randomUUID(), archived: false})).toMatchObject({ok: true});
        list.query.value = "";
        await list.refresh();
        expect(list.items.value.find((item) => item.id === child!.id)?.parentId).toBe(parent);
    });
});

describe("Skill（skills.md 输出 26–28）", () => {
    test("`$` 菜单选中交给宿主，带上当前会话的 Profile；点开标签打开宿主给的地址，认不到时输入框上提示；别的菜单选中不管", async () => {
        const w = await world();
        const selected: Array<[string, string]> = [];
        const opened: string[] = [];
        const h = await harness(w, {
            skills: {selected: (id, profile) => void selected.push([id, profile]), address: (name, profile) => (name === "style-guide" ? `user://skills/${name}/SKILL.md#${profile}` : null)},
            openAddress: (address) => void opened.push(address),
        });
        h.host.act({type: "menu.selected", trigger: "$", id: "user.style-guide"});
        expect(selected).toEqual([["user.style-guide", MAIN_PROFILE]]);

        await h.host.create(PROFILE);
        h.host.act({type: "menu.selected", trigger: "$", id: "user.epub-export"});
        h.host.act({type: "menu.selected", trigger: "@", id: "设定/林雪.md"});
        expect(selected).toEqual([["user.style-guide", MAIN_PROFILE], ["user.epub-export", PROFILE]]);

        h.host.act({type: "skill.open", name: "style-guide"});
        await until("打开", () => opened.length === 1 || undefined);
        expect(opened).toEqual([`user://skills/style-guide/SKILL.md#${PROFILE}`]);
        h.host.act({type: "skill.open", name: "gone"});
        await until("提示", () => h.ctx().composer.notice !== undefined);
        expect(h.ctx().composer.notice).toMatchObject({key: "skills.open.missing", params: {name: "gone"}});
    });
});

describe("打开消息里的文件（resources.md 输出 1：单数地址按会话改写）", () => {
    test("引用与改动文件里的 session://、tmp://、profile:// 按这个会话与它的 Profile 改写成全局地址；全局地址与别的方案原样", async () => {
        const w = await world();
        const opened: string[] = [];
        const h = await harness(w, {openAddress: (address) => void opened.push(address)});
        await h.host.create(PROFILE);
        const id = h.host.sessionId.value!;
        await until("会话头的快照到了", () => h.host.profileKey() === PROFILE || undefined);
        h.host.act({type: "reference.open", target: "session://plan.md"});
        h.host.act({type: "file.openDiff", path: "tmp://scratch/a.txt", toolCallId: "c1"});
        h.host.act({type: "reference.open", target: "profile://笔记.md"});
        h.host.act({type: "file.openDiff", path: `sessions://${id}/home/b.md`, toolCallId: "c2"});
        h.host.act({type: "reference.open", target: "project://设定/林雪.md"});
        await until("全部打开", () => opened.length === 5 || undefined);
        expect(opened).toEqual([`sessions://${id}/home/plan.md`, `temps://${id}/scratch/a.txt`, `profiles://${PROFILE}/笔记.md`, `sessions://${id}/home/b.md`, "project://设定/林雪.md"]);
    });

    test("project:// 指消息所属会话的作品：在同一部作品的窗口里照常打开；在别的作品的窗口里不打开、提示属于另一部作品", async () => {
        const w = await world();
        const mine: string[] = [];
        const own = await harness(w, {project: "作品甲", openAddress: (address) => void mine.push(address)});
        await own.host.create(PROFILE);
        const id = own.host.sessionId.value!;
        own.host.act({type: "reference.open", target: "project://设定/林雪.md"});
        await until("同一部作品里打开", () => mine.length === 1 || undefined);
        expect(mine).toEqual(["project://设定/林雪.md"]);

        const theirs: string[] = [];
        const other = await harness(w, {project: "作品乙", openAddress: (address) => void theirs.push(address)});
        await other.host.open(id);
        other.host.act({type: "file.openDiff", path: "project://设定/林雪.md", toolCallId: "c1"});
        await until("提示属于另一部作品", () => (other.ctx().composer.notice as {key?: string} | null)?.key === "reference.otherProject" || undefined);
        // 同一个会话里的会话文件不受影响。
        other.host.act({type: "reference.open", target: "session://plan.md"});
        await until("会话文件照常打开", () => theirs.length === 1 || undefined);
        expect(theirs).toEqual([`sessions://${id}/home/plan.md`]);

        // 没有作品的会话（在没打开作品的窗口里建的）：它的 project:// 在哪部作品里都打不开。
        const loose = await harness(w);
        await loose.host.create(PROFILE);
        const looseId = loose.host.sessionId.value!;
        const elsewhere: string[] = [];
        const third = await harness(w, {project: "作品甲", openAddress: (address) => void elsewhere.push(address)});
        await third.host.open(looseId);
        third.host.act({type: "reference.open", target: "project://设定/林雪.md"});
        await until("提示会话不属于任何作品", () => (third.ctx().composer.notice as {key?: string} | null)?.key === "reference.noProject" || undefined);
        expect(elsewhere).toEqual([]);
    });

    /** 窗口绑定的作品：id 取真实的形状（UUID），短名是汉字，消息里的链接两种写法都可能出现（conversation.md 输出 58）。 */
    const BOOK_ID = "c7a8e412-5d3b-4c61-9f0e-2b7d8a1c4e90";
    const BOOK_NAME = "雾港";
    const notice = (h: Harness) => (h.ctx().composer.notice as {key?: string} | null | undefined)?.key;

    /** 数 `header` 的调用：判据是“`projects://<本窗口作品>` 不读会话头”，只看打开了什么分不出。 */
    async function countingHeaders(w: AgentWorld, overrides: Partial<SessionHostDeps>): Promise<{readonly h: Harness; readonly headers: () => number}> {
        let count = 0;
        const {client} = await w.window(`sh-header-${String((windows += 1))}`);
        const remote = new Proxy(client, {get: (target, key, receiver) => {
            const value = Reflect.get(target, key, receiver) as unknown;
            if (key !== "header" || typeof value !== "function") return value;
            return (...args: unknown[]) => {
                count += 1;
                return (value as (...a: unknown[]) => unknown).apply(target, args);
            };
        }});
        return {h: await harness(w, {remote, ...overrides}), headers: () => count};
    }

    test("验收 13：`projects://<本窗口作品的 id 或短名>/…` 按 `project://` 打开（短名原文与百分号编码、带 #L3），余下原样；会话属于别的作品或没有作品时也打开，不读会话头；旧会话的改动标签同样打得开", async () => {
        const w = await world();
        // 属于别的作品的会话（fork 来的、bot 会话一类），与没有作品的会话。
        const theirs = await harness(w, {project: "另一部作品的 id"});
        await theirs.host.create(PROFILE);
        const theirId = theirs.host.sessionId.value!;
        const loose = await harness(w);
        await loose.host.create(PROFILE);
        const looseId = loose.host.sessionId.value!;

        const opened: string[] = [];
        const {h, headers} = await countingHeaders(w, {project: BOOK_ID, projectName: BOOK_NAME, openAddress: (address) => void opened.push(address)});
        // 还没打开会话时也一样：链接写明了哪部作品，不靠会话。
        h.host.act({type: "reference.open", target: `projects://${BOOK_ID}/正文/a.md`});
        await until("没有会话时打开", () => opened.length === 1 || undefined);
        expect(opened).toEqual(["project://正文/a.md"]);

        await h.host.open(theirId);
        h.host.act({type: "reference.open", target: `projects://${BOOK_NAME}/正文/a.md`});
        h.host.act({type: "reference.open", target: `projects://${encodeURI(BOOK_NAME)}/正文/a.md`});
        h.host.act({type: "reference.open", target: `projects://${encodeURI(BOOK_NAME)}/${encodeURI("正文")}/a%2525.md#L3`});
        // 旧会话的改动标签记的是全局地址 `projects://<作品 id>/…`。
        h.host.act({type: "file.openDiff", path: `projects://${BOOK_ID}/正文/新.md`, toolCallId: "c1"});
        await h.host.open(looseId);
        h.host.act({type: "reference.open", target: `projects://${BOOK_ID}/设定/林雪.md?x=1`});
        // 同一个会话里的 `project://` 照旧读会话头核对：它在这里属于没有作品的会话，提示之后才算排在前面的都走完了。
        h.host.act({type: "reference.open", target: "project://设定/林雪.md"});
        await until("project:// 照旧核对会话的作品", () => notice(h) === "reference.noProject" || undefined);
        expect(opened).toEqual([
            "project://正文/a.md",
            "project://正文/a.md",
            "project://正文/a.md",
            `project://${encodeURI("正文")}/a%2525.md#L3`,
            "project://正文/新.md",
            "project://设定/林雪.md?x=1",
        ]);
        expect(headers()).toBe(1);
    });

    test("验收 13：引用对不上本窗口的作品时不打开、提示不在当前作品里；窗口没有绑定作品时提示先打开作品；引用后面没有路径时原样交给编辑器", async () => {
        const w = await world();
        // 别的书、大小写不同的 id、带空格的短名（不转小写、不去空白，与服务端按引用解析的精确相等一致）：每条用一个新窗口，提示是它自己给的。
        for (const target of ["projects://别的书/正文/a.md", `projects://${BOOK_ID.toUpperCase()}/正文/a.md`, `projects://${encodeURI(`${BOOK_NAME} `)}/正文/a.md`]) {
            const opened: string[] = [];
            const h = await harness(w, {project: BOOK_ID, projectName: BOOK_NAME, openAddress: (address) => void opened.push(address)});
            h.host.act({type: "reference.open", target});
            await until("提示不在当前作品里", () => notice(h) === "reference.notThisProject" || undefined);
            // 排一个会打开的动作在后面：它到了，前面那条就确实没打开。
            h.host.act({type: "reference.open", target: `projects://${BOOK_ID}/正文/a.md`});
            await until("后一条打开", () => opened.length > 0 || undefined);
            expect(opened).toEqual(["project://正文/a.md"]);
        }

        const opened: string[] = [];
        const h = await harness(w, {project: BOOK_ID, projectName: BOOK_NAME, openAddress: (address) => void opened.push(address)});
        h.host.act({type: "reference.open", target: `projects://${BOOK_NAME}`});
        h.host.act({type: "reference.open", target: `projects://${BOOK_NAME}/`});
        // 引用后面只有片段或查询（没有文件名）的，与没有路径同样处理，不开一个名叫 `#L3`、`?x` 的文件标签。
        h.host.act({type: "reference.open", target: `projects://${BOOK_NAME}/#L3`});
        h.host.act({type: "reference.open", target: `projects://${BOOK_NAME}/?x`});
        await until("交给编辑器", () => opened.length === 4 || undefined);
        expect(opened).toEqual([`projects://${BOOK_NAME}`, `projects://${BOOK_NAME}/`, `projects://${BOOK_NAME}/#L3`, `projects://${BOOK_NAME}/?x`]);

        const unboundOpened: string[] = [];
        const unbound = await harness(w, {openAddress: (address) => void unboundOpened.push(address)});
        await unbound.host.create(PROFILE);
        unbound.host.act({type: "file.openDiff", path: `projects://${BOOK_ID}/正文/a.md`, toolCallId: "c1"});
        expect(notice(unbound)).toBe("reference.projectLinkNeedsProject");
        // 排一个同步打开的动作在后面：它到了，前面那条就确实没打开。
        unbound.host.act({type: "reference.open", target: "session://plan.md"});
        await until("会话文件打开", () => unboundOpened.length === 1 || undefined);
        expect(unboundOpened).toEqual([`sessions://${unbound.host.sessionId.value!}/home/plan.md`]);
    });

    test("验收 13、输出 58：引用遇到 # 或 ? 就截止，截止处后面不算路径，原样交给编辑器（不按别的作品提示、也不拆成 project://）；窗口没有绑定作品时先判这一条，没有路径的 projects://<短名> 也提示先打开作品", async () => {
        const w = await world();
        const opened: string[] = [];
        const h = await harness(w, {project: BOOK_ID, projectName: BOOK_NAME, openAddress: (address) => void opened.push(address)});
        // 引用在 # 或 ? 处止：`雾港?x/a.md` 的引用是 `雾港`、没有路径；引用不在 # 前截止时它会是 `雾港?x`，对不上本作品而被提示。
        // 别的作品写了 # 的同样没有路径，不先比引用。
        const targets = [`projects://${BOOK_NAME}#L3`, `projects://${BOOK_NAME}?x`, `projects://${BOOK_NAME}#x/a.md`, `projects://${BOOK_NAME}?x/a.md`, "projects://别的书#x/a.md"];
        for (const target of targets) h.host.act({type: "reference.open", target});
        await until("交给编辑器", () => opened.length === targets.length || undefined);
        expect(opened).toEqual(targets);
        expect(notice(h)).toBeUndefined();

        const unboundOpened: string[] = [];
        const unbound = await harness(w, {openAddress: (address) => void unboundOpened.push(address)});
        await unbound.host.create(PROFILE);
        unbound.host.act({type: "reference.open", target: `projects://${BOOK_NAME}`});
        expect(notice(unbound)).toBe("reference.projectLinkNeedsProject");
        // 排一个同步打开的动作在后面：它到了，前面那条就确实没交给编辑器。
        unbound.host.act({type: "reference.open", target: "session://plan.md"});
        await until("会话文件打开", () => unboundOpened.length === 1 || undefined);
        expect(unboundOpened).toEqual([`sessions://${unbound.host.sessionId.value!}/home/plan.md`]);
    });
});

describe("有归属的会话（conversation.md 输出 53：档位按归属）", () => {
    /** 像插件那样的归属表：读会话头、记住；`identities` 是归属插件给的身份，`failing` 里的会话读不到会话头。 */
    async function ownersFor(w: AgentWorld, identities: Readonly<Record<string, {name: string; avatar?: string}>> = {}, failing: ReadonlySet<string> = new Set(), seen: {readonly value: number | null} = {value: null}, headerMarksChild = true): Promise<SessionOwners> {
        windows += 1;
        const {client} = await w.window(`owners-${String(windows)}`);
        const table = new Map<string, SessionOwner | null>();
        const children = new Set<string>();
        return {
            known: (id) => table.get(id),
            child: (id) => children.has(id),
            noteChildren: (ids) => ids.forEach((id) => children.add(id)),
            ownerOf: async (id) => {
                if (failing.has(id)) return "unreadable";
                const known = table.get(id);
                if (known !== undefined) return known;
                const read = await client.header({sessionId: id});
                if (!read.ok) return read.code === "session-not-found" ? "missing" : "unreadable";
                const owner = read.value.owner ?? null;
                table.set(id, owner);
                if (headerMarksChild && read.value.caller !== undefined) children.add(id);
                return owner;
            },
            identity: (owner) => identities[owner.id] ?? null,
            seenOf: () => seen.value,
        };
    }
    async function ownedSession(w: AgentWorld, id = "lyra"): Promise<string> {
        const created = await w.service.create({profile: PROFILE, owner: {id}});
        if (!created.ok) throw new Error(created.code);
        return created.value.id;
    }

    test("归属插件登记的单数地址（resources.md 输出 22）：归属插件的会话里按 owner.id 改写；普通会话与读不到归属的会话原样交出", async () => {
        counter += 1;
        const dir = join(root, `w${String(counter)}`);
        await mkdir(join(dir, "boxes"), {recursive: true});
        const box = boxPlugin({container: join(dir, "boxes")});
        const descriptors = new Map(productPlugins.map((plugin) => [plugin.id, plugin]));
        const at = (location: "server" | "browser", plugin: PluginDefinition): PluginDefinition => definitionAt(location, descriptors.get(plugin.id)!, plugin);
        const w = await agentWorld(dir, {plugins: [testPlugin(), box.definition, at("server", storageBackendPlugin)], userSettings: localModelSettings(endpoint.baseUrl)});
        worlds.push(w);
        const created = await box.service().create({profile: PROFILE, owner: {id: "b1"}}, {asUser: true});
        if (!created.ok) throw new Error(created.code);
        const ownedId = created.value.id;
        // 登记表从浏览器那端的运行时挑，不用服务端的声明表：窗口里装真实的 Agent 浏览器入口（贡献点 agent.ownerRoots 由它定义）与
        // 测试插件的描述，浏览器入口激活时读的就是这份声明（resources.md 输出 22 的“两端看到同一批”）。
        let browserDeclarations: ContributionDeclarations | null = null;
        const reader: PluginDefinition = {id: "test.owner-roots-reader", entries: [defineEntry({id: "browser", location: "browser", activationEvents: ["onStartup"], activate: (context) => {
            browserDeclarations = context.declarations;
            return {};
        }})]};
        const browserPlugins = [statePlugin, storageBrowserPlugin, filesBrowserPlugin, commandsPlugin, workbenchBrowserPlugin, editorBrowserPlugin, projectsBrowserPlugin, markdownBrowserPlugin, agentBrowserPlugin].map((plugin) => at("browser", plugin));
        await w.settings.window("owner-roots", [...browserPlugins, box.browserDefinition, reader], {bound: false});
        if (browserDeclarations === null) throw new Error("the reader did not activate");
        const ownerRoots = validOwnerRoots(browserDeclarations);
        expect([...ownerRoots.keys()]).toEqual(["box"]);
        const open = async (id: string | null, failing: ReadonlySet<string> = new Set()) => {
            const opened: string[] = [];
            const h = await harness(w, {ownerRoots, owners: await ownersFor(w, {}, failing), openAddress: (address) => void opened.push(address)});
            if (id === null) await h.host.create(PROFILE);
            else await h.host.open(id);
            return {h, opened};
        };

        const owned = await open(ownedId);
        await until("读到归属", () => owned.h.host.owner.value?.id === "b1" || undefined);
        owned.h.host.act({type: "reference.open", target: "box://a.md"});
        owned.h.host.act({type: "file.openDiff", path: "box://memory/notes.md", toolCallId: "c1"});
        owned.h.host.act({type: "reference.open", target: "box://"});
        await until("全部打开", () => owned.opened.length === 3 || undefined);
        expect(owned.opened).toEqual(["boxes://b1/a.md", "boxes://b1/memory/notes.md", "boxes://b1"]);

        const plain = await open(null);
        await until("读到没有归属", () => plain.h.host.owner.value === null || undefined);
        plain.h.host.act({type: "reference.open", target: "box://a.md"});
        await until("打开", () => plain.opened.length === 1 || undefined);
        expect(plain.opened).toEqual(["box://a.md"]);

        // 读不到会话头时不知道归属：不当成没有归属去猜，也不按归属插件改写。
        const unknown = await open(ownedId, new Set([ownedId]));
        await until("打开失败", () => unknown.h.ctx().availability.status !== "loading" || undefined);
        expect(unknown.h.host.owner.value).toBeUndefined();
        unknown.h.host.act({type: "reference.open", target: "box://a.md"});
        await until("打开", () => unknown.opened.length === 1 || undefined);
        expect(unknown.opened).toEqual(["box://a.md"]);
    });

    test("ownedTree（conversation.md 输出 72：有归属的会话树不进资源管理器的“开着的”）：自己有归属、祖先链的根有归属为真；读到了都没有为假；归属读不到、祖先里也没有归属时为 undefined，不当成终值", async () => {
        const w = await world({"nbook.agent/approvalMode": "yolo"});
        const plain = await w.service.create({profile: MAIN_PROFILE});
        if (!plain.ok) throw new Error(plain.code);
        const plainId = plain.value.id;
        const created = await w.service.create({profile: MAIN_PROFILE, owner: {id: "lyra"}});
        if (!created.ok) throw new Error(created.code);
        const ownedId = created.value.id;
        const {client} = await w.window("owned-tree");
        // 子会话由真实的派发工具建出：树根有归属的，与树根没有归属的各一个。
        // 每次派发给父会话互不包含的触发语并用 scriptFor 隔离队列：前一个 async 子会话收口唤醒父会话时不会抢走后一次的 agent_spawn 脚本。
        const spawnChild = async (parent: SessionApi, trigger: string, prompt: string): Promise<string> => {
            endpoint.scriptFor(prompt, "好的");
            endpoint.scriptFor(trigger, {tool: "agent_spawn", args: {profile: "nbook.agent.adhoc", prompt, initial: {role: "设定核对员"}, async: true}}, "派出去了");
            const sent = await parent.send({commandId: crypto.randomUUID(), input: {text: trigger}});
            if (!sent.ok || sent.value.runId === null) throw new Error(JSON.stringify(sent));
            await parent.waitRun(sent.value.runId);
            const tree = await client.tree({sessionId: parent.id});
            if (!tree.ok || tree.value.length !== 1) throw new Error(JSON.stringify(tree));
            return tree.value[0]!.id;
        };
        const ownedChild = await spawnChild(created.value, "派甲", "核对一下甲");
        const plainChild = await spawnChild(plain.value, "派乙", "核对一下乙");
        const owners = await ownersFor(w, {lyra: {name: "星璃"}});
        const h = await harness(w, {owners});
        expect(h.host.ownedTree.value).toBe(false);

        await h.host.open(ownedId);
        await until("主对话为真", () => h.host.ownedTree.value === true || undefined);
        expect(h.host.rootOwner.value).toEqual({plugin: "test.agent-probe", id: "lyra"});

        // 子会话自己没有归属，树根有：为真，且 rootOwner 指向树根归属的 Bot（F9）。
        await h.host.open(ownedChild);
        await until("读到子会话没有归属", () => h.host.owner.value === null || undefined);
        await until("子会话按树根算为真", () => h.host.ownedTree.value === true || undefined);
        expect(h.host.rootOwner.value).toEqual({plugin: "test.agent-probe", id: "lyra"});

        await h.host.open(plainId);
        await until("普通会话读到没有归属", () => h.host.owner.value === null || undefined);
        await until("普通会话为假", () => h.host.ownedTree.value === false || undefined);
        expect(h.host.rootOwner.value).toBeNull();
        await h.host.open(plainChild);
        await until("普通子会话读到没有归属", () => h.host.owner.value === null && h.ctx().session?.id === plainChild || undefined);
        await until("普通子会话为假", () => h.host.ownedTree.value === false || undefined);
        expect(h.host.rootOwner.value).toBeNull();

        // 已知是子会话（它的父会话载入时读到了后代）：祖先链还在路上时是 "pending"，资源管理器先不列；读到后按树根定。
        let release!: () => void;
        let gate: Promise<void> | null = null;
        // 不让会话头标子会话：判断只能来自父会话载入时读到的后代（`noteChildren`），否则会话头一读完就知道了，看不出后代那条路。
        const gated = await harness(w, {owners: await ownersFor(w, {lyra: {name: "星璃"}}, new Set(), {value: null}, false), remote: Object.create(client, {ancestors: {value: async (input: Parameters<typeof client.ancestors>[0]) => {
            await gate;
            return client.ancestors(input);
        }}})});
        for (const [parent, child, expected] of [[ownedId, ownedChild, true], [plainId, plainChild, false]] as const) {
            await gated.host.open(parent);
            await until("读到后代", () => gated.host.subagents.data.value.tree.has(child) || undefined);
            gate = new Promise<void>((resolve) => (release = resolve));
            const opening = gated.host.open(child);
            await until("子会话载入中、祖先还没读到", () => gated.host.ownedTree.value === "pending" || undefined);
            release();
            await opening;
            await until("读到祖先后按树根定", () => gated.host.ownedTree.value === expected || undefined);
            gate = null;
        }
        // 不知道是子会话的（树根、或父会话还没载入过）祖先没读到时仍是 undefined：先列，不先藏。
        gate = new Promise<void>((resolve) => (release = resolve));
        const rootOpening = gated.host.open(plainId);
        await until("树根载入中", () => gated.ctx().availability.status === "loading" || undefined);
        expect(gated.host.ownedTree.value).toBeUndefined();
        release();
        await rootOpening;
        await until("树根读到后为假", () => gated.host.ownedTree.value === false || undefined);
        gate = null;

        // 会话头读不到：归属没读到，祖先链是另一次读取。这个会话是树根没有祖先，所以仍然只能是 undefined。
        const unreadable = await harness(w, {owners: await ownersFor(w, {}, new Set([ownedId]))});
        await unreadable.host.open(ownedId);
        await until("打开失败", () => unreadable.ctx().availability.status !== "loading" || undefined);
        expect(unreadable.host.owner.value).toBeUndefined();
        expect(unreadable.host.ownedTree.value).toBeUndefined();

        // 归属读到了是没有，但祖先链读失败：不知道树根有没有归属，不能报“没有”（子会话的树根可能有归属）。
        const reported: string[] = [];
        const noAncestors = await harness(w, {owners: await ownersFor(w), remote: Object.create(client, {ancestors: {value: async () => ({ok: false, code: "unavailable"})}}), report: (code) => void reported.push(code)});
        await noAncestors.host.open(plainChild);
        await until("读到没有归属", () => noAncestors.host.owner.value === null || undefined);
        await until("会话载入完", () => noAncestors.ctx().availability.status === "ready" || undefined);
        expect(reported).toContain("conversation-ancestors-failed");
        expect(noAncestors.host.ownedTree.value).toBeUndefined();

        // 子会话的会话头读不到，祖先链仍然读得到树根的归属：为真，不必等自己的归属。
        const blind = await harness(w, {owners: await ownersFor(w, {}, new Set([ownedChild]))});
        await blind.host.open(ownedChild);
        await until("按祖先算为真", () => blind.host.ownedTree.value === true || undefined);
        expect(blind.host.owner.value).toBeUndefined();
    });

    test("同一个宿主在 bot 主对话与普通会话之间切换：档位、命令白名单、新建跟着变；顶栏写归属插件给的身份；有归属的也写最近的会话，恢复照常打开", async () => {
        const w = await world();
        const ownedId = await ownedSession(w);
        const plainId = (await started(w)).host.sessionId.value!;
        const owners = await ownersFor(w, {lyra: {name: "星璃", avatar: "/api/nbook.bots/avatar/lyra"}});
        const h = await harness(w, {owners});
        await h.host.open(ownedId);
        await until("bot 档", () => h.ctx().availability.status === "ready" && h.ctx().interaction.placement === "dock");
        // 这个 Profile 没有 Agent 模式：快照里没有 `/plan`、`/mode`（modes.md 输出 12）。
        await until("清单取自快照", () => !(h.ctx().interaction.commands ?? []).includes("plan") || undefined);
        expect(h.ctx().interaction).toMatchObject({canMutateHistory: false, canOpenTree: false, canArchive: false, canCreate: false, commands: ["compact", "reload", "clear"]});
        expect(h.ctx().session).toMatchObject({title: "星璃", avatar: "/api/nbook.bots/avatar/lyra", identity: {name: "星璃", avatar: "/api/nbook.bots/avatar/lyra"}});
        expect(h.host.owner.value).toMatchObject({id: "lyra"});
        expect(h.recent.value).toBe(ownedId);

        await h.host.open(plainId);
        await until("会话档", () => h.ctx().session?.id === plainId && h.ctx().availability.status === "ready");
        expect(h.ctx().interaction).toMatchObject({placement: "wizard", canCreate: true, canArchive: true});
        expect(h.host.owner.value).toBeNull();
        // 没有归属的会话不带身份；有归属但联系人读不到时也不带（第一屏据此不画，title 会回落成会话自己的标题）。
        expect(h.ctx().session?.identity).toBeUndefined();
        const nameless = await harness(w, {owners: await ownersFor(w, {})});
        await nameless.host.open(ownedId);
        await until("读不到身份的 bot 档", () => nameless.ctx().session?.id === ownedId && nameless.ctx().interaction.placement === "dock");
        expect(nameless.ctx().session?.identity).toBeUndefined();

        const fresh = await harness(w, {owners});
        fresh.recent.value = ownedId;
        await fresh.host.restore();
        await until("恢复成 bot 档", () => fresh.ctx().session?.id === ownedId && fresh.ctx().interaction.placement === "dock");
    });

    /**
     * 归属插件的提供者：联系人与读取状态由测试改，`open` 交回“取到主对话”，联系人带原因时交回带同一句原因的失败（同 `nbook.bots`）。
     * 真实的 bots 提供者在 bots.test.ts 与 e2e bots-chat。
     */
    function ownerProvider(sessionId: string, state: OwnerContactsState = {kind: "ready"}, gate: Promise<void> = Promise.resolve()) {
        const contacts = shallowRef<readonly OwnerContact[]>([{id: "lyra", name: "星璃", unread: 0, seenSeq: 0, last: null, sessionId, unavailable: null}]);
        const listState = shallowRef<OwnerContactsState>(state);
        const opens: string[] = [];
        const provider: SessionOwnerProvider = {
            contacts,
            state: listState,
            reload: () => undefined,
            open: async (id) => {
                opens.push(id);
                // `gate` 不是缺省值时，取主对话停在这里，直到测试放行。
                await gate;
                const reason = contacts.value[0]!.unavailable;
                return reason === null ? {ok: true, sessionId} : {ok: false, code: "bot-unavailable", unavailable: reason};
            },
            seen: () => undefined,
        };
        const unavailable = (reason: string | null) => {
            contacts.value = contacts.value.map((contact) => ({...contact, unavailable: reason}));
        };
        return {provider, opens, state: listState, contacts, unavailable};
    }
    const REASON = "找不到岗位 Profile user.writer";

    test("按会话 id 进主对话的入口（输出 53）：联系人不能用时盖原因、宿主不打开；联系人列表在读时等它读完；变回能用自己打开；不是联系人主对话的会话（子会话）照常打开", async () => {
        const w = await world();
        const ownedId = await ownedSession(w);
        const childId = (await started(w)).host.sessionId.value!;
        const owners = await ownersFor(w, {lyra: {name: "星璃"}});
        const h = await harness(w, {owners});
        const bots = ownerProvider(ownedId, {kind: "loading"});
        const opener = createContactOpener({host: h.host, providers: () => [{plugin: "nbook.bots", provider: bots.provider}], activity: () => [], hasModel: () => true});

        bots.unavailable(REASON);
        const going = opener.openSession(ownedId);
        // 还在读联系人：不打开、也不取主对话。
        await new Promise((resolve) => setImmediate(resolve));
        expect(h.host.sessionId.value).toBeNull();
        expect(bots.opens).toEqual([]);
        bots.state.value = {kind: "ready"};
        await going;
        expect(opener.pending.value).toMatchObject({step: "unavailable", reason: REASON});
        expect(h.host.sessionId.value).toBeNull();
        expect(bots.opens).toEqual([]);

        bots.unavailable(null);
        await until("自己回到主对话", () => h.host.sessionId.value === ownedId || undefined);
        await until("bot 档", () => h.ctx().availability.status === "ready" && h.ctx().interaction.placement === "dock");
        expect(opener.pending.value).toBeNull();
        expect(bots.opens).toEqual(["lyra"]);

        await opener.openSession(childId);
        await until("子会话打开", () => h.ctx().session?.id === childId && h.ctx().availability.status === "ready");
        expect(bots.opens).toEqual(["lyra"]);

        // 联系人读失败：照常打开。
        const failing = ownerProvider(ownedId, {kind: "loading"});
        failing.unavailable(REASON);
        const other = await harness(w, {owners: await ownersFor(w, {lyra: {name: "星璃"}})});
        const second = createContactOpener({host: other.host, providers: () => [{plugin: "nbook.bots", provider: failing.provider}], activity: () => [], hasModel: () => true});
        const waiting = second.openSession(childId);
        failing.state.value = {kind: "failed", code: "disconnected"};
        await waiting;
        await until("照常打开", () => other.ctx().session?.id === childId || undefined);
    });

    test("消息视图宿主的恢复经联系人打开流程（route）：主对话的联系人不能用时盖原因、不订阅；没注入 route 的宿主照旧打开", async () => {
        const w = await world();
        const ownedId = await ownedSession(w);
        const bots = ownerProvider(ownedId);
        bots.unavailable(REASON);
        let opener: ContactOpener | null = null;
        const h = await harness(w, {owners: await ownersFor(w, {lyra: {name: "星璃"}}), route: (id) => opener!.openSession(id)});
        opener = createContactOpener({host: h.host, providers: () => [{plugin: "nbook.bots", provider: bots.provider}], activity: () => [], hasModel: () => true});
        h.recent.value = ownedId;
        await h.host.restore();
        expect(opener.pending.value).toMatchObject({step: "unavailable", reason: REASON});
        expect(h.host.sessionId.value).toBeNull();
        expect(bots.opens).toEqual([]);

        const plain = await harness(w, {owners: await ownersFor(w, {lyra: {name: "星璃"}})});
        plain.recent.value = ownedId;
        await plain.host.restore();
        await until("照旧打开", () => plain.ctx().session?.id === ownedId || undefined);
    });

    test("消息视图宿主的恢复在等联系人列表时用户新建了会话：列表读完不再打开主对话，不顶掉新建的会话", async () => {
        const w = await world();
        const ownedId = await ownedSession(w);
        const bots = ownerProvider(ownedId, {kind: "loading"});
        let opener: ContactOpener | null = null;
        const h = await harness(w, {owners: await ownersFor(w, {lyra: {name: "星璃"}}), route: (id, wanted) => opener!.openSession(id, wanted)});
        opener = createContactOpener({host: h.host, providers: () => [{plugin: "nbook.bots", provider: bots.provider}], activity: () => [], hasModel: () => true});
        h.recent.value = ownedId;
        const restoring = h.host.restore();
        // 恢复读完记录，停在等联系人列表。
        await new Promise((resolve) => setImmediate(resolve));
        expect(h.host.sessionId.value).toBeNull();
        const creating = h.host.create(PROFILE);
        bots.state.value = {kind: "ready"};
        await restoring;
        const created = await creating;
        expect(created).not.toBeNull();
        expect(h.host.sessionId.value).toBe(created);
        expect(bots.opens).toEqual([]);
    });

    test("按会话 id 进主对话的入口：联系人列表读失败时，主对话的会话 id 也照常打开（不盖原因、不经归属插件的 open）", async () => {
        const w = await world();
        const ownedId = await ownedSession(w);
        const bots = ownerProvider(ownedId, {kind: "loading"});
        // 读失败时联系人表是空的（第一次读就失败）：主对话的 id 不属于任何联系人，按普通会话打开，用的是主对话自己的 id，不是子会话的。
        bots.contacts.value = [];
        const h = await harness(w, {owners: await ownersFor(w, {lyra: {name: "星璃"}})});
        const opener = createContactOpener({host: h.host, providers: () => [{plugin: "nbook.bots", provider: bots.provider}], activity: () => [], hasModel: () => true});
        const going = opener.openSession(ownedId);
        await new Promise((resolve) => setImmediate(resolve));
        expect(h.host.sessionId.value).toBeNull();
        bots.state.value = {kind: "failed", code: "disconnected"};
        await going;
        await until("照常打开主对话", () => h.host.sessionId.value === ownedId && h.ctx().availability.status === "ready" || undefined);
        expect(opener.pending.value).toBeNull();
        expect(bots.opens).toEqual([]);
    });

    test("按会话 id 进被删 bot 的主对话（输出 53）：归属插件的联系人读完、其中没有她时盖“找不到这个 bot”，不打开、不取主对话；归属插件没登记或读失败时照常打开；她的子会话照常打开", async () => {
        const w = await world();
        const ownedId = await ownedSession(w);
        // 没有归属的会话：被删 bot 的子会话也是这样（会话头不带 owner），只认主对话。
        const childId = (await started(w)).host.sessionId.value!;
        const owners = await ownersFor(w, {lyra: {name: "星璃"}});
        // 归属插件按会话头里的 `owner.plugin` 登记（测试世界里建会话的是探针插件）。
        const {plugin} = await owners.ownerOf(ownedId) as SessionOwner;
        const bots = ownerProvider(ownedId, {kind: "loading"});
        // 星璃已删除：列表里只剩别的 bot。
        bots.contacts.value = [{id: "vega", name: "织女", unread: 0, seenSeq: 0, last: null, sessionId: null, unavailable: null}];
        const h = await harness(w, {owners});
        const providers = shallowRef([{plugin, provider: bots.provider}]);
        const opener = createContactOpener({host: h.host, providers: () => providers.value, activity: () => [], hasModel: () => true, ownerOf: owners.ownerOf});
        const going = opener.openSession(ownedId);
        await new Promise((resolve) => setImmediate(resolve));
        bots.state.value = {kind: "ready"};
        await going;
        expect(opener.pending.value).toMatchObject({key: `${plugin}/lyra`, step: "missing"});
        expect(h.host.sessionId.value).toBeNull();
        expect(bots.opens).toEqual([]);

        // 别的归属插件登记了（提供者表变了）：“找不到这个 bot”本来就找不到，盖层留着。
        providers.value = [...providers.value, {plugin: "test.other-owner", provider: ownerProvider(childId).provider}];
        await new Promise((resolve) => setImmediate(resolve));
        expect(opener.pending.value).toMatchObject({key: `${plugin}/lyra`, step: "missing"});

        await opener.openSession(childId);
        await until("子会话打开", () => h.ctx().session?.id === childId && h.ctx().availability.status === "ready" || undefined);
        expect(opener.pending.value).toBeNull();

        // 归属插件没登记（bots 停用）：不知道她在不在，照常打开。
        const bare = await harness(w, {owners});
        const unregistered = createContactOpener({host: bare.host, providers: () => [], activity: () => [], hasModel: () => true, ownerOf: owners.ownerOf});
        await unregistered.openSession(ownedId);
        await until("照常打开", () => bare.ctx().session?.id === ownedId || undefined);
        expect(unregistered.pending.value).toBeNull();

        // 联系人读失败：同上。
        const failing = ownerProvider(ownedId, {kind: "failed", code: "disconnected"});
        failing.contacts.value = [];
        const other = await harness(w, {owners});
        const failed = createContactOpener({host: other.host, providers: () => [{plugin, provider: failing.provider}], activity: () => [], hasModel: () => true, ownerOf: owners.ownerOf});
        await failed.openSession(ownedId);
        await until("照常打开", () => other.ctx().session?.id === ownedId || undefined);
        expect(failed.pending.value).toBeNull();
    });

    test("消息视图宿主恢复上次停在的被删 bot 的主对话：盖“找不到这个 bot”、不打开，最近的会话记录留着；之后点别的联系人照常打开", async () => {
        const w = await world();
        const ownedId = await ownedSession(w, "lyra");
        const vegaId = await ownedSession(w, "vega");
        const owners = await ownersFor(w, {lyra: {name: "星璃"}, vega: {name: "织女"}});
        const {plugin} = await owners.ownerOf(ownedId) as SessionOwner;
        const bots = ownerProvider(vegaId);
        bots.contacts.value = [{id: "vega", name: "织女", unread: 0, seenSeq: 0, last: null, sessionId: vegaId, unavailable: null}];
        let opener: ContactOpener | null = null;
        const h = await harness(w, {owners, route: (id, wanted) => opener!.openSession(id, wanted)});
        opener = createContactOpener({host: h.host, providers: () => [{plugin, provider: bots.provider}], activity: () => [], hasModel: () => true, ownerOf: owners.ownerOf});
        h.recent.value = ownedId;
        await h.host.restore();
        expect(opener.pending.value).toMatchObject({key: `${plugin}/lyra`, step: "missing"});
        expect(h.host.sessionId.value).toBeNull();
        expect(h.recent.value).toBe(ownedId);

        await opener.openContact(`${plugin}/vega`);
        await until("织女的主对话", () => h.ctx().session?.id === vegaId && h.ctx().availability.status === "ready" || undefined);
        expect(opener.pending.value).toBeNull();
    });

    test("按会话 id 进被删 bot 的主对话、读会话头期间用户点了别的联系人：这一次作废，不盖“找不到这个 bot”、不顶掉用户点的", async () => {
        const w = await world();
        const ownedId = await ownedSession(w, "lyra");
        const vegaId = await ownedSession(w, "vega");
        const owners = await ownersFor(w, {lyra: {name: "星璃"}, vega: {name: "织女"}});
        const {plugin} = await owners.ownerOf(ownedId) as SessionOwner;
        const bots = ownerProvider(vegaId);
        bots.contacts.value = [{id: "vega", name: "织女", unread: 0, seenSeq: 0, last: null, sessionId: vegaId, unavailable: null}];
        // 读会话头停住，直到测试放行。
        let reading = false;
        let release = (): void => undefined;
        const gate = new Promise<void>((resolve) => {
            release = resolve;
        });
        const heldOwnerOf = async (id: string) => {
            reading = true;
            await gate;
            return owners.ownerOf(id);
        };
        const h = await harness(w, {owners});
        const opener = createContactOpener({host: h.host, providers: () => [{plugin, provider: bots.provider}], activity: () => [], hasModel: () => true, ownerOf: heldOwnerOf});
        const going = opener.openSession(ownedId);
        await until("在读会话头", () => reading || undefined);
        await opener.openContact(`${plugin}/vega`);
        await until("织女的主对话", () => h.ctx().session?.id === vegaId && h.ctx().availability.status === "ready" || undefined);
        release();
        await going;
        expect(opener.pending.value).toBeNull();
        expect(h.host.sessionId.value).toBe(vegaId);
    });

    test("按会话 id 进主对话的入口（没有模型）：同点联系人，盖“没有模型”、不取主对话；配好模型后自己打开", async () => {
        const w = await world();
        const ownedId = await ownedSession(w);
        const bots = ownerProvider(ownedId);
        const model = shallowRef<boolean | null>(false);
        const h = await harness(w, {owners: await ownersFor(w, {lyra: {name: "星璃"}})});
        const opener = createContactOpener({host: h.host, providers: () => [{plugin: "nbook.bots", provider: bots.provider}], activity: () => [], hasModel: () => model.value});
        await opener.openSession(ownedId);
        expect(opener.pending.value).toMatchObject({key: "nbook.bots/lyra", step: "no-model"});
        expect(h.host.sessionId.value).toBeNull();
        expect(bots.opens).toEqual([]);

        model.value = true;
        await until("配好模型后打开主对话", () => h.host.sessionId.value === ownedId && h.ctx().availability.status === "ready" || undefined);
        expect(opener.pending.value).toBeNull();
        expect(bots.opens).toEqual(["lyra"]);
    });

    test("按会话 id 进主对话的入口（等模型期间）：用户换了会话，或新建了会话，这一次作废：模型到了也不打开主对话，不顶掉用户的", async () => {
        const w = await world();
        const ownedId = await ownedSession(w);
        const childId = (await started(w)).host.sessionId.value!;

        // 换会话：模型还没读到（null），盖层是“正在打开”；用户在别处打开了另一个会话。
        const swapped = ownerProvider(ownedId);
        const swappedModel = shallowRef<boolean | null>(null);
        const first = await harness(w, {owners: await ownersFor(w, {lyra: {name: "星璃"}})});
        const swappedOpener = createContactOpener({host: first.host, providers: () => [{plugin: "nbook.bots", provider: swapped.provider}], activity: () => [], hasModel: () => swappedModel.value});
        await swappedOpener.openSession(ownedId);
        expect(swappedOpener.pending.value).toMatchObject({step: "opening"});
        await first.host.open(childId);
        await until("子会话打开", () => first.ctx().session?.id === childId && first.ctx().availability.status === "ready");
        expect(swappedOpener.pending.value).toBeNull();
        swappedModel.value = true;
        // 模型到了之后走同一条队列的一步：先排一个看得见结果的动作再断言没打开。
        await first.host.open(childId);
        await until("仍是子会话", () => first.ctx().session?.id === childId && first.ctx().availability.status === "ready");
        expect(first.host.sessionId.value).toBe(childId);
        expect(swapped.opens).toEqual([]);

        // 新建会话：恢复经联系人的打开流程，没有模型停在盖层上；用户新建了会话，模型到了不再打开主对话。
        const created = ownerProvider(ownedId);
        const createdModel = shallowRef<boolean | null>(false);
        let opener: ContactOpener | null = null;
        const second = await harness(w, {owners: await ownersFor(w, {lyra: {name: "星璃"}}), route: (id, wanted) => opener!.openSession(id, wanted)});
        opener = createContactOpener({host: second.host, providers: () => [{plugin: "nbook.bots", provider: created.provider}], activity: () => [], hasModel: () => createdModel.value});
        second.recent.value = ownedId;
        await second.host.restore();
        expect(opener.pending.value).toMatchObject({step: "no-model"});
        const fresh = await second.host.create(PROFILE);
        expect(fresh).not.toBeNull();
        createdModel.value = true;
        await until("盖层撤掉", () => opener!.pending.value === null || undefined);
        expect(second.host.sessionId.value).toBe(fresh);
        expect(created.opens).toEqual([]);
    });

    test("按会话 id 进主对话的入口（取主对话期间）：恢复时用户新建了会话，取回来之后不顶掉新建的会话、不打开主对话", async () => {
        const w = await world();
        const ownedId = await ownedSession(w);
        let release!: () => void;
        const gate = new Promise<void>((resolve) => {
            release = resolve;
        });
        const bots = ownerProvider(ownedId, {kind: "ready"}, gate);
        let opener: ContactOpener | null = null;
        const h = await harness(w, {owners: await ownersFor(w, {lyra: {name: "星璃"}}), route: (id, wanted) => opener!.openSession(id, wanted)});
        opener = createContactOpener({host: h.host, providers: () => [{plugin: "nbook.bots", provider: bots.provider}], activity: () => [], hasModel: () => true});
        h.recent.value = ownedId;
        const restoring = h.host.restore();
        await until("取主对话在途", () => bots.opens.length === 1 || undefined);
        const creating = h.host.create(PROFILE);
        const fresh = await creating;
        expect(fresh).not.toBeNull();
        release();
        await restoring;
        expect(bots.opens).toEqual(["lyra"]);
        expect(h.host.sessionId.value).toBe(fresh);
        expect(opener.pending.value).toBeNull();
    });

    test("按会话 id 进主对话的入口：调用方的“还要不要”在列表读完、模型读到、取主对话回来三个等待点之后各问一次，不要了就作废、撤盖层、不打开主对话", async () => {
        const w = await world();
        const ownedId = await ownedSession(w);
        const owners = await ownersFor(w, {lyra: {name: "星璃"}});

        // 等列表：读完时不要了。
        const listing = ownerProvider(ownedId, {kind: "loading"});
        const listWant = {value: true};
        const a = await harness(w, {owners});
        const listOpener = createContactOpener({host: a.host, providers: () => [{plugin: "nbook.bots", provider: listing.provider}], activity: () => [], hasModel: () => true});
        const listGoing = listOpener.openSession(ownedId, () => listWant.value);
        await new Promise((resolve) => setImmediate(resolve));
        listWant.value = false;
        listing.state.value = {kind: "ready"};
        await listGoing;
        expect(a.host.sessionId.value).toBeNull();
        expect(listing.opens).toEqual([]);
        expect(listOpener.pending.value).toBeNull();

        // 等模型：模型读到时不要了，不取主对话。
        const waiting = ownerProvider(ownedId);
        const modelWant = {value: true};
        const model = shallowRef<boolean | null>(null);
        const b = await harness(w, {owners});
        const modelOpener = createContactOpener({host: b.host, providers: () => [{plugin: "nbook.bots", provider: waiting.provider}], activity: () => [], hasModel: () => model.value});
        await modelOpener.openSession(ownedId, () => modelWant.value);
        expect(modelOpener.pending.value).toMatchObject({step: "opening"});
        modelWant.value = false;
        model.value = true;
        await until("盖层撤掉", () => modelOpener.pending.value === null || undefined);
        expect(waiting.opens).toEqual([]);
        expect(b.host.sessionId.value).toBeNull();

        // 取主对话期间：回来时不要了，不打开宿主。
        let release!: () => void;
        const gate = new Promise<void>((resolve) => {
            release = resolve;
        });
        const fetching = ownerProvider(ownedId, {kind: "ready"}, gate);
        const fetchWant = {value: true};
        const c = await harness(w, {owners});
        const fetchOpener = createContactOpener({host: c.host, providers: () => [{plugin: "nbook.bots", provider: fetching.provider}], activity: () => [], hasModel: () => true});
        const fetchGoing = fetchOpener.openSession(ownedId, () => fetchWant.value);
        await until("取主对话在途", () => fetching.opens.length === 1 || undefined);
        fetchWant.value = false;
        release();
        await fetchGoing;
        expect(c.host.sessionId.value).toBeNull();
        expect(fetchOpener.pending.value).toBeNull();
    });

    test("主对话开着时联系人变不能用：宿主退订（detach），不再显示它，最近的会话记录不动；变回能用重新打开、能发话", async () => {
        const w = await world();
        const ownedId = await ownedSession(w);
        const bots = ownerProvider(ownedId);
        const h = await harness(w, {owners: await ownersFor(w, {lyra: {name: "星璃"}})});
        const opener = createContactOpener({host: h.host, providers: () => [{plugin: "nbook.bots", provider: bots.provider}], activity: () => [], hasModel: () => true});
        await opener.openContact("nbook.bots/lyra");
        await until("bot 档", () => h.ctx().availability.status === "ready" && h.ctx().interaction.placement === "dock");
        expect(h.recent.value).toBe(ownedId);

        bots.unavailable(REASON);
        expect(h.host.sessionId.value).toBeNull();
        expect(opener.pending.value).toMatchObject({step: "unavailable", reason: REASON});
        expect(h.recent.value).toBe(ownedId);

        bots.unavailable(null);
        await until("重新打开", () => h.host.sessionId.value === ownedId && h.ctx().availability.status === "ready" || undefined);
        endpoint.script("回来了");
        h.host.act({type: "composer.submit", text: "在吗", delivery: "prompt"});
        await until("回复", () => assistants(h.ctx().messages).at(-1)?.text === "回来了");
        await idle(h);
    });

    test("bot 的 /clear（conversation.md 输出 66）：还是这个会话，旧消息还在、后面一条清空的线，下一次请求不含旧话；运行中被拒时放回并说明", async () => {
        const w = await world();
        const ownedId = await ownedSession(w);
        const h = await harness(w, {owners: await ownersFor(w, {lyra: {name: "星璃"}})});
        await h.host.open(ownedId);
        await until("bot 档", () => h.ctx().availability.status === "ready" && h.ctx().interaction.placement === "dock");
        const clear = () => h.host.act({type: "command.run", name: "clear", argsText: ""});
        const clearedLines = () => h.ctx().messages.filter((message) => message.kind === "system" && message.source === "context_cleared");

        endpoint.script("答一");
        h.host.act({type: "composer.submit", text: "第一问", delivery: "prompt"});
        await until("回复", () => assistants(h.ctx().messages).at(-1)?.text === "答一");
        await idle(h);
        clear();
        await until("线", () => clearedLines().length === 1);
        expect(h.host.sessionId.value).toBe(ownedId);
        expect(assistants(h.ctx().messages).map((message) => message.text)).toEqual(["答一"]);
        expect(h.ctx().composer.notice).toBeUndefined();
        expect(h.ctx().composer.draft.text).toBe("");

        endpoint.script("答二");
        const before = endpoint.requests.length;
        h.host.act({type: "composer.submit", text: "第二问", delivery: "prompt"});
        await until("回复", () => assistants(h.ctx().messages).at(-1)?.text === "答二");
        await idle(h);
        const sent = JSON.stringify(endpoint.requests.slice(before).at(-1)!.messages);
        expect(sent).toContain("第二问");
        expect(sent).not.toContain("第一问");
        expect(sent).not.toContain("答一");

        const hold = endpoint.hold();
        endpoint.script("答三");
        h.host.act({type: "composer.submit", text: "第三问", delivery: "prompt"});
        await hold.arrived;
        clear();
        await until("被拒", () => h.ctx().composer.notice !== undefined);
        expect(h.ctx().composer.notice).toMatchObject({key: "conversation.clear.running"});
        expect(h.ctx().composer.draft.text).toBe("/clear");
        hold.release();
        await idle(h);
        expect(clearedLines()).toHaveLength(1);
    }, 40_000);

    test("bot 的空对话里先 /clear、再 /reload：两条线，都受理、没有说明；重取的线写人设与记忆", async () => {
        const w = await world();
        const ownedId = await ownedSession(w);
        const h = await harness(w, {owners: await ownersFor(w, {lyra: {name: "星璃"}})});
        await h.host.open(ownedId);
        await until("bot 档", () => h.ctx().availability.status === "ready" && h.ctx().interaction.placement === "dock");
        expect(h.ctx().messages).toEqual([]);

        h.host.act({type: "command.run", name: "clear", argsText: ""});
        await until("清空的线", () => h.ctx().messages.length === 1);
        h.host.act({type: "command.run", name: "reload", argsText: ""});
        await until("重取的线", () => h.ctx().messages.length === 2);
        expect(h.ctx().messages).toMatchObject([
            {kind: "system", source: "context_cleared", label: {key: "harness.contextCleared"}},
            {kind: "system", source: "reloaded", label: {key: "harness.reloadedPinned"}},
        ]);
        expect(h.ctx().composer.notice).toBeUndefined();
        expect(h.host.sessionId.value).toBe(ownedId);
    });

    describe("归属插件给的提醒（conversation.md 输出 74）", () => {
        const persona = {id: "persona", text: "人设改过了", action: {kind: "reload" as const, label: "应用"}};

        /** 归属表加上测试改得动的提醒；`reminders` 在计算里读 `ref`，同真实提供者。 */
        async function withReminders(w: AgentWorld, list: {readonly value: readonly OwnerReminder[]}): Promise<SessionOwners> {
            return {...await ownersFor(w, {lyra: {name: "星璃"}}), reminders: () => list.value};
        }
        const reminderLines = (h: Harness) => (h.ctx().reminders ?? []).map((item) => [item.id, item.text, item.action?.label ?? null]);

        test("bot 的会话上显示提醒，普通会话上没有；去掉之后 ctx 里也没有", async () => {
            const w = await world();
            const ownedId = await ownedSession(w);
            const plainId = (await started(w)).host.sessionId.value!;
            const list = shallowRef<readonly OwnerReminder[]>([persona]);
            const h = await harness(w, {owners: await withReminders(w, list)});
            await h.host.open(ownedId);
            await until("提醒", () => reminderLines(h).length === 1 || undefined);
            expect(reminderLines(h)).toEqual([["persona", "人设改过了", "应用"]]);
            expect(h.ctx().reminders![0]!.action).toEqual({label: "应用"});

            list.value = [];
            await until("没有了", () => h.ctx().reminders === undefined || undefined);

            list.value = [persona];
            await h.host.open(plainId);
            await until("普通会话", () => h.ctx().session?.id === plainId && h.ctx().availability.status === "ready");
            expect(h.ctx().reminders).toBeUndefined();
        });

        test("点动作走重新载入：消息流多一条重取的线，输入框里正写着的话不动、没有说明；提醒去掉之前它进行中显示忙碌、不重复触发", async () => {
            const w = await world();
            const ownedId = await ownedSession(w);
            const window = await w.window("sh-reminder-gate");
            const runs: string[] = [];
            const release = Promise.withResolvers<void>();
            const gated = new Proxy(window.client, {get(target, key, receiver) {
                if (key !== "runSlashCommand") return Reflect.get(target, key, receiver);
                return async (input: {commandId: string; name: string}) => {
                    runs.push(input.name);
                    await release.promise;
                    return target.runSlashCommand(input as never);
                };
            }}) as SessionsClient;
            const list = shallowRef<readonly OwnerReminder[]>([persona]);
            const h = await harness(w, {owners: await withReminders(w, list), remote: gated});
            await h.host.open(ownedId);
            await until("提醒", () => reminderLines(h).length === 1 || undefined);
            h.host.act({type: "composer.fill", text: "写到一半的话"});

            h.host.act({type: "reminder.act", id: "persona"});
            await until("忙碌", () => h.ctx().reminders?.[0]?.action?.busy === true || undefined);
            h.host.act({type: "reminder.act", id: "persona"});
            release.resolve();
            await until("线", () => h.ctx().messages.some((message) => message.kind === "system" && message.source === "reloaded") || undefined);
            expect(runs).toEqual(["reload"]);
            expect(h.ctx().composer.draft.text).toBe("写到一半的话");
            expect(h.ctx().composer.notice).toBeUndefined();
            // 服务端受理了、提醒还在（检查结果没回来）：忙碌不放开，再点不会写第二条线。
            await idle(h);
            expect(h.ctx().reminders?.[0]?.action?.busy).toBe(true);
            h.host.act({type: "reminder.act", id: "persona"});
            await idle(h);
            expect(runs).toEqual(["reload"]);
            expect(h.ctx().messages.filter((message) => message.kind === "system" && message.source === "reloaded")).toHaveLength(1);
            // 提醒消失（人设对上了）：忙碌到此为止；再出现是新的一次，按钮可点。
            list.value = [];
            await until("没有了", () => h.ctx().reminders === undefined || undefined);
            list.value = [persona];
            await until("再出现", () => h.ctx().reminders?.[0]?.action?.busy === undefined && h.ctx().reminders?.length === 1 || undefined);

            // 没有这个 id 的提醒：什么也不做。
            h.host.act({type: "reminder.act", id: "nothing"});
            h.host.act({type: "reminder.act", id: "persona-gone"});
            expect(runs).toEqual(["reload"]);
        });

        test("忙碌按会话记：两个 bot 的提醒 id 相同，一个在飞着不让另一个显示忙碌、不吞它的点击；切回去仍在忙", async () => {
            const w = await world();
            const lyraId = await ownedSession(w, "lyra");
            const vegaId = await ownedSession(w, "vega");
            const window = await w.window("sh-reminder-two");
            const runs: string[] = [];
            const release = Promise.withResolvers<void>();
            const gated = new Proxy(window.client, {get(target, key, receiver) {
                if (key !== "runSlashCommand") return Reflect.get(target, key, receiver);
                return async (input: {commandId: string; name: string; sessionId?: string}) => {
                    runs.push(`${input.name}`);
                    if (runs.length === 1) await release.promise;
                    return target.runSlashCommand(input as never);
                };
            }}) as SessionsClient;
            const lists = new Map<string, ReturnType<typeof shallowRef<readonly OwnerReminder[]>>>([["lyra", shallowRef([persona])], ["vega", shallowRef([persona])]]);
            const owners: SessionOwners = {...await ownersFor(w, {lyra: {name: "星璃"}, vega: {name: "织女"}}), reminders: (owner) => lists.get(owner.id)?.value ?? []};
            const h = await harness(w, {owners, remote: gated});
            await h.host.open(lyraId);
            await until("星璃的提醒", () => h.ctx().session?.id === lyraId && reminderLines(h).length === 1 || undefined);
            h.host.act({type: "reminder.act", id: "persona"});
            await until("忙碌", () => h.ctx().reminders?.[0]?.action?.busy === true || undefined);

            await h.host.open(vegaId);
            await until("织女的提醒", () => h.ctx().session?.id === vegaId && reminderLines(h).length === 1 || undefined);
            expect(h.ctx().reminders![0]!.action?.busy).toBeUndefined();
            h.host.act({type: "reminder.act", id: "persona"});
            await until("织女也在忙", () => h.ctx().reminders?.[0]?.action?.busy === true || undefined);
            expect(runs).toEqual(["reload", "reload"]);

            await h.host.open(lyraId);
            await until("切回星璃", () => h.ctx().session?.id === lyraId && reminderLines(h).length === 1 || undefined);
            expect(h.ctx().reminders![0]!.action?.busy).toBe(true);
            release.resolve();
            lists.get("lyra")!.value = [];
            await until("星璃没有了", () => h.ctx().reminders === undefined || undefined);
        });

        test("受理了而提醒一直不消失：到时限放开忙碌并说明没有生效，可以再点", async () => {
            const w = await world();
            const ownedId = await ownedSession(w);
            const list = shallowRef<readonly OwnerReminder[]>([persona]);
            const h = await harness(w, {owners: await withReminders(w, list)});
            await h.host.open(ownedId);
            await until("提醒", () => reminderLines(h).length === 1 || undefined);
            h.host.act({type: "reminder.act", id: "persona"});
            await until("线", () => h.ctx().messages.some((message) => message.kind === "system" && message.source === "reloaded") || undefined);
            expect(h.ctx().reminders![0]!.action?.busy).toBe(true);
            expect(h.ctx().composer.notice).toBeUndefined();

            w.settings.clock.advance(14_000);
            expect(h.ctx().reminders![0]!.action?.busy).toBe(true);
            w.settings.clock.advance(1_001);
            await until("放开", () => h.ctx().reminders?.[0]?.action?.busy === undefined || undefined);
            expect(h.ctx().composer.notice).toMatchObject({key: "conversation.reload.noEffect"});
        });

        test("点动作结果未知：说明让人再点一次（不让人去输 /reload）、输入框不动，再点用同一个指令 id、只写一条线；read-only 按只读说明、输入框不放回 /reload", async () => {
            const w = await world();
            const ownedId = await ownedSession(w);
            const window = await w.window("sh-reminder-outcomes");
            const outcomes: (string | null)[] = ["unknown-outcome", null, "read-only"];
            const seen: string[] = [];
            const gated = new Proxy(window.client, {get(target, key, receiver) {
                if (key !== "runSlashCommand") return Reflect.get(target, key, receiver);
                return async (input: {commandId: string; name: string}) => {
                    seen.push(input.commandId);
                    const code = outcomes.shift();
                    return code === null || code === undefined ? target.runSlashCommand(input as never) : code === "unknown-outcome" ? {ok: false, code} : {ok: false, code: "slash-command-rejected", detail: {code}};
                };
            }}) as SessionsClient;
            const list = shallowRef<readonly OwnerReminder[]>([persona]);
            const h = await harness(w, {owners: await withReminders(w, list), remote: gated});
            await h.host.open(ownedId);
            await until("提醒", () => reminderLines(h).length === 1 || undefined);
            h.host.act({type: "composer.fill", text: "写到一半的话"});
            const noticeKey = () => (h.ctx().composer.notice as {key?: string} | undefined)?.key;

            h.host.act({type: "reminder.act", id: "persona"});
            await until("结果未知", () => noticeKey() === "conversation.reload.unknownAction" || undefined);
            expect(h.ctx().composer.draft.text).toBe("写到一半的话");
            // 不受理：马上放开，能再点。
            expect(h.ctx().reminders![0]!.action?.busy).toBeUndefined();

            h.host.act({type: "reminder.act", id: "persona"});
            await until("线", () => h.ctx().messages.some((message) => message.kind === "system" && message.source === "reloaded") || undefined);
            expect(seen).toHaveLength(2);
            expect(seen[1]).toBe(seen[0]);
            list.value = [];
            await until("没有了", () => h.ctx().reminders === undefined || undefined);

            list.value = [persona];
            await until("再出现", () => reminderLines(h).length === 1 || undefined);
            h.host.act({type: "reminder.act", id: "persona"});
            await until("只读", () => noticeKey() === "conversation.reject.readOnly" || undefined);
            expect(h.ctx().composer.draft.text).toBe("写到一半的话");
            expect(seen[2]).not.toBe(seen[1]);
            expect(h.ctx().reminders![0]!.action?.busy).toBeUndefined();
        });

        test("提供者抛错：当作没有提醒，同一个错只记一次诊断；提供者恢复后提醒回来，再出错再记", async () => {
            const w = await world();
            const ownedId = await ownedSession(w);
            const reported: string[] = [];
            // 提供者读响应式状态，同真实提供者：状态变了 ctx 才重算。
            const failure = shallowRef<string | null>("检查服务没起来");
            const owners: SessionOwners = {...await ownersFor(w, {lyra: {name: "星璃"}}), reminders: () => {
                if (failure.value !== null) throw new Error(failure.value);
                return [persona];
            }};
            const h = await harness(w, {owners, report: (code, message) => void reported.push(`${code}: ${message}`)});
            await h.host.open(ownedId);
            await until("就绪", () => h.ctx().session?.id === ownedId && h.ctx().availability.status === "ready" || undefined);
            // 多次重算（输入框的话、通知都会让 ctx 重算）也只记一次。
            for (const text of ["一", "一二", "一二三"]) h.host.act({type: "composer.fill", text});
            await idle(h);
            expect(h.ctx().reminders).toBeUndefined();
            expect(reported).toEqual(["conversation-reminders-failed: reminders of test.agent-probe/lyra: 检查服务没起来"]);

            failure.value = null;
            await until("恢复", () => reminderLines(h).length === 1 || undefined);
            failure.value = "又坏了";
            await until("再记", () => h.ctx().reminders === undefined && reported.length === 2 || undefined);
            expect(reported[1]).toBe("conversation-reminders-failed: reminders of test.agent-probe/lyra: 又坏了");
        });

        test("运行中：提醒照常显示、动作禁用；点了被拒时给 /reload 的说明，输入框的话不动、没有线；运行结束后动作可用", async () => {
            const w = await world();
            const ownedId = await ownedSession(w);
            const list = shallowRef<readonly OwnerReminder[]>([persona]);
            const h = await harness(w, {owners: await withReminders(w, list)});
            await h.host.open(ownedId);
            await until("提醒", () => reminderLines(h).length === 1 || undefined);
            const hold = endpoint.hold();
            endpoint.script("答一");
            h.host.act({type: "composer.submit", text: "第一问", delivery: "prompt"});
            await hold.arrived;
            await until("禁用", () => h.ctx().reminders?.[0]?.action?.disabled === true || undefined);
            expect(reminderLines(h)).toEqual([["persona", "人设改过了", "应用"]]);

            h.host.act({type: "composer.fill", text: "运行中写的"});
            h.host.act({type: "reminder.act", id: "persona"});
            await until("被拒", () => h.ctx().composer.notice !== undefined);
            expect(h.ctx().composer.notice).toMatchObject({key: "conversation.reload.running"});
            expect(h.ctx().composer.draft.text).toBe("运行中写的");
            hold.release();
            await idle(h);
            expect(h.ctx().messages.filter((message) => message.kind === "system" && message.source === "reloaded")).toHaveLength(0);
            await until("可用", () => h.ctx().reminders?.[0]?.action?.disabled === undefined || undefined);
        }, 40_000);
    });

    test("bot 的 /clear 没有会话时不新建、说明还没有对话；结果未知只说明、文字不放回，再执行一次用同一个指令 id；read-only 与别的码各按自己的文案说明并放回", async () => {
        const w = await world();
        const owners = await ownersFor(w, {lyra: {name: "星璃"}});
        const empty = await harness(w, {owners});
        empty.host.act({type: "command.run", name: "clear", argsText: ""});
        await until("说明", () => empty.ctx().composer.notice !== undefined);
        expect(empty.ctx().composer.notice).toMatchObject({key: "conversation.clear.noSession"});
        expect(empty.ctx().session).toBeNull();

        const ownedId = await ownedSession(w);
        const window = await w.window("sh-clear-gate");
        /** 每次调用的结果：null 交给真实服务端，其余是假的失败码。 */
        const outcomes: (string | null)[] = ["unknown-outcome", null, "read-only", "log-broken"];
        const seen: string[] = [];
        const gated = new Proxy(window.client, {get(target, key, receiver) {
            if (key !== "runSlashCommand") return Reflect.get(target, key, receiver);
            return async (input: {commandId: string; name: string}) => {
                if (input.name !== "clear") return target.runSlashCommand(input as never);
                seen.push(input.commandId);
                const code = outcomes.shift();
                return code === null ? target.runSlashCommand(input as never) : code === "unknown-outcome" ? {ok: false, code} : {ok: false, code: "slash-command-rejected", detail: {code}};
            };
        }}) as SessionsClient;
        const h = await harness(w, {owners, remote: gated});
        await h.host.open(ownedId);
        await until("bot 档", () => h.ctx().availability.status === "ready" && h.ctx().interaction.placement === "dock");
        const clear = () => h.host.act({type: "command.run", name: "clear", argsText: ""});
        const noticeKey = () => (h.ctx().composer.notice as {key?: string} | undefined)?.key;

        clear();
        await until("结果未知", () => h.ctx().composer.notice !== undefined);
        expect(h.ctx().composer.notice).toMatchObject({key: "conversation.clear.unknown"});
        expect(h.ctx().composer.draft.text).toBe("");

        clear();
        await until("线", () => h.ctx().messages.some((message) => message.kind === "system" && message.source === "context_cleared"));
        expect(seen[1]).toBe(seen[0]);

        clear();
        await until("只读", () => noticeKey() === "conversation.reject.readOnly" || undefined);
        expect(h.ctx().composer.draft.text).toBe("/clear");
        expect(seen[2]).not.toBe(seen[1]);

        // 没有发送任何话，不说“发送失败”。
        clear();
        await until("别的码", () => noticeKey() === "conversation.history.failed" || undefined);
        expect(h.ctx().composer.notice).toMatchObject({params: {code: "log-broken"}});
        expect(h.ctx().composer.draft.text).toBe("/clear");
        expect(seen[3]).not.toBe(seen[2]);
    });

    test("会话档没有 /clear（conversation.md 输出 66）：别处发来的 command.run clear 不做；输入 /clear 按普通文字发给模型", async () => {
        const w = await world();
        const h = await started(w);
        expect(h.ctx().interaction.commands).not.toContain("clear");
        h.host.act({type: "command.run", name: "clear", argsText: ""});

        endpoint.script("收到");
        const before = endpoint.requests.length;
        h.host.act({type: "composer.submit", text: "/clear", delivery: "prompt"});
        await until("回复", () => assistants(h.ctx().messages).at(-1)?.text === "收到");
        await idle(h);
        expect(JSON.stringify(endpoint.requests.slice(before).at(-1)!.messages)).toContain("/clear");
        expect(h.ctx().messages.filter((message) => message.kind === "system" && message.source === "context_cleared")).toEqual([]);
        expect(h.ctx().composer.notice).toBeUndefined();
    });

    /** 在会话里说一句、等回复；交回日志里计数消息（不带工具调用的回复）的 id 与 seq，按先后。 */
    async function replies(w: AgentWorld, id: string, texts: readonly string[]): Promise<{id: string; seq: number}[]> {
        const session = w.service.session(id);
        for (const text of texts) {
            endpoint.script(text);
            const sent = await session.send({commandId: crypto.randomUUID(), input: {text: "说"}});
            if (!sent.ok || sent.value.runId === null) throw new Error(JSON.stringify(sent));
            await session.waitRun(sent.value.runId);
        }
        return (await session.path()).filter((event) => event.type === "assistant" && (event.data as {toolCalls: unknown[]}).toolCalls.length === 0).map((event) => ({id: event.id, seq: event.seq}));
    }

    test("积了很多没看的回复：打开时未读线那条已经在视图里，不用往上翻（conversation.md 输出 55）", async () => {
        const w = await world();
        const ownedId = await ownedSession(w);
        const all = await replies(w, ownedId, Array.from({length: 40}, (_, index) => `第 ${String(index)} 句`));
        const h = await harness(w, {owners: await ownersFor(w, {}, new Set(), shallowRef<number | null>(all[4]!.seq))});
        await h.host.open(ownedId);
        await until("线定了", () => h.ctx().dividers?.unreadFrom === all[5]!.id);
        expect(h.ctx().messages.some((message) => message.id === all[5]!.id)).toBe(true);
        expect(h.ctx().history.hasMore).toBe(true);
    });

    test("未读线（conversation.md 输出 55）：只标打开时就未读的回复；“看到”前进、看着时又来的回复都不挪它；markOpened 按此刻重算；普通会话不给", async () => {
        const w = await world();
        const ownedId = await ownedSession(w);
        const [first, second] = await replies(w, ownedId, ["第一句", "第二句"]);
        const seen = shallowRef<number | null>(first!.seq);
        const h = await harness(w, {owners: await ownersFor(w, {}, new Set(), seen)});
        await h.host.open(ownedId);
        await until("线定了", () => h.ctx().dividers?.unreadFrom !== undefined && h.ctx().availability.status === "ready");
        expect(h.ctx().dividers).toEqual({day: true, unreadFrom: second!.id});

        // 自己交的“看到”回来了，看着时又到一句：线不动。
        seen.value = second!.seq;
        endpoint.script("第三句");
        h.host.act({type: "composer.submit", text: "再说", delivery: "prompt"});
        await until("第三句", () => assistants(h.ctx().messages).length === 3);
        expect(h.ctx().dividers).toEqual({day: true, unreadFrom: second!.id});

        // 书房面板重开：按此刻的“看到”重算，都看过了就没有线。
        const third = assistants(h.ctx().messages)[2]!;
        seen.value = (await replies(w, ownedId, [])).find((item) => item.id === third.id)!.seq;
        h.host.markOpened();
        expect(h.ctx().dividers).toEqual({day: true, unreadFrom: null});

        const plainId = (await started(w)).host.sessionId.value!;
        await h.host.open(plainId);
        await until("普通会话", () => h.ctx().session?.id === plainId && h.ctx().availability.status === "ready");
        expect(h.ctx().dividers).toBeUndefined();
    });

    test("未读线：联系人晚到时读到的那一刻拍下基线，之后“看到”前进不改；重试与借用后的重新订阅沿用这次的线；换回来重新定", async () => {
        const w = await world();
        const ownedId = await ownedSession(w);
        const [first, second] = await replies(w, ownedId, ["第一句", "第二句"]);
        const seen = shallowRef<number | null>(null);
        const h = await harness(w, {owners: await ownersFor(w, {}, new Set(), seen)});
        await h.host.open(ownedId);
        await until("读完", () => h.ctx().availability.status === "ready");
        expect(h.ctx().dividers).toEqual({day: true, unreadFrom: null});
        // 联系人读到了；紧接着（同一拍里）自己交的“看到”也回来了：基线是第一次读到的。
        seen.value = first!.seq;
        seen.value = second!.seq;
        expect(h.ctx().dividers).toEqual({day: true, unreadFrom: second!.id});

        // 重试打开的是同一个会话；借用放开满 30 秒再借回来也是：线都还在。
        await h.host.open(ownedId);
        await until("重开", () => h.ctx().availability.status === "ready");
        expect(h.ctx().dividers).toEqual({day: true, unreadFrom: second!.id});
        const give = h.host.borrow();
        give();
        w.settings.clock.advance(RELEASE_DELAY_MS + 1);
        const back = h.host.borrow();
        await until("重新订阅", () => assistants(h.ctx().messages).length === 2 && h.ctx().availability.status === "ready");
        expect(h.ctx().dividers).toEqual({day: true, unreadFrom: second!.id});
        back();
        // 书房面板放开满 30 秒后再打开：借用就地重新订阅，紧接着 markOpened，线按此刻的“看到”重算（都看过了）。
        const giveAgain = h.host.borrow();
        giveAgain();
        w.settings.clock.advance(RELEASE_DELAY_MS + 1);
        const reopened = h.host.borrow();
        h.host.markOpened();
        await until("重开后重算", () => h.ctx().availability.status === "ready" && h.ctx().dividers?.unreadFrom === null);
        reopened();

        const plainId = (await started(w)).host.sessionId.value!;
        await h.host.open(plainId);
        await h.host.open(ownedId);
        await until("换回来", () => h.ctx().session?.id === ownedId && h.ctx().availability.status === "ready" && h.ctx().dividers?.unreadFrom !== undefined);
        expect(h.ctx().dividers).toEqual({day: true, unreadFrom: null});
    });

    test("压缩失败的说法按归属：有归属的会话不提开新会话，普通会话照旧（宿主给适配器的 pinned）", async () => {
        const w = await world();
        const ownedId = await ownedSession(w);
        await replies(w, ownedId, ["第一句", "第二句"]);
        const plainId = (await started(w)).host.sessionId.value!;
        await replies(w, plainId, ["第一句", "第二句"]);
        const h = await harness(w, {owners: await ownersFor(w)});
        const failedKey = async (id: string): Promise<unknown> => {
            await h.host.open(id);
            await until("打开", () => h.ctx().session?.id === id && h.ctx().availability.status === "ready");
            // 压缩模型请求失败一次后重试一次：两次都失败，压缩的运行以 compaction-failed 收口。脚本不多留，免得漏给后面的用例。
            const before = endpoint.requests.length;
            endpoint.script({status: 400}, {status: 400});
            h.host.act({type: "command.run", name: "compact", argsText: ""});
            await until("压缩跑完", () => h.ctx().run.status === "idle" && h.ctx().messages.length > 4);
            expect(endpoint.requests.length - before).toBe(2);
            const failed = h.ctx().messages.filter((message) => message.kind === "system" && message.source === "reminder").at(-1);
            return failed?.kind === "system" ? failed.label : null;
        };
        expect(await failedKey(ownedId)).toMatchObject({key: "kernel.error.compactionFailedPinned"});
        expect(await failedKey(plainId)).toMatchObject({key: "kernel.error.compactionFailed"});
    }, 40_000);

    test("首屏计时（conversation.md 输出 56）：开始时换一个起点，快照与路径应用完再换一个带事件数的；重试换新的，借用后的重新订阅标 reattach", async () => {
        const w = await world();
        const ownedId = await ownedSession(w);
        await replies(w, ownedId, ["第一句"]);
        const h = await harness(w, {owners: await ownersFor(w)});
        const seen: Array<PaintStart | null> = [];
        const stop = watch(h.host.painting, (value) => void seen.push(value), {flush: "sync"});
        const opening = h.host.open(ownedId);
        expect(seen.at(-1)).toMatchObject({sessionId: ownedId, reattach: false, loaded: null});
        const first = seen.at(-1)!;
        await opening;
        const head = (await w.service.session(ownedId).snapshot()).head;
        expect(h.host.painting.value).toEqual({...first, loaded: {events: head}});
        expect(h.ctx().availability.status).toBe("ready");

        // 重试（打开同一个会话）是又一次计时：先换一个新起点，再换成读完的。
        const firstLoaded = h.host.painting.value;
        const before = seen.length;
        await h.host.open(ownedId);
        expect(seen.slice(before).map((value) => value?.loaded ?? null)).toEqual([null, {events: head}]);
        expect(h.host.painting.value).not.toBe(firstLoaded);

        const give = h.host.borrow();
        give();
        w.settings.clock.advance(RELEASE_DELAY_MS + 1);
        const back = h.host.borrow();
        expect(h.host.painting.value).toMatchObject({reattach: true, loaded: null});
        await until("重新订阅读完", () => h.host.painting.value?.loaded !== null);
        back();
        stop();
    });

    test("同一个归属有两场会话（conversation.md 输出 53）：看第二场只推进它自己的“看到”，未读线按它自己的画；它的子会话头点根回到第二场", async () => {
        const w = await world();
        const mainId = await ownedSession(w);
        const created = await w.service.create({profile: MAIN_PROFILE, owner: {id: "lyra"}});
        if (!created.ok) throw new Error(created.code);
        const sideId = created.value.id;
        const [mainReply] = await replies(w, mainId, ["主聊天的一句"]);
        const [first, second] = await replies(w, sideId, ["副聊天第一句", "副聊天第二句"]);
        endpoint.scriptFor("先读一遍", "读完了");
        endpoint.script({tool: "agent_spawn", args: {profile: "nbook.agent.adhoc", prompt: "先读一遍", initial: {role: "设定核对员"}}}, "派完了");
        const sent = await created.value.send({commandId: crypto.randomUUID(), input: {text: "派"}});
        if (!sent.ok || sent.value.runId === null) throw new Error(JSON.stringify(sent));
        await created.value.waitRun(sent.value.runId);

        // 归属插件按会话记“看到”：主聊天还有一条没看，副聊天看过第一句。
        const seen = shallowRef<ReadonlyMap<string, number>>(new Map([[mainId, 0], [sideId, first!.seq]]));
        const raw: SessionOwnerProvider = {
            contacts: shallowRef<readonly OwnerContact[]>([{id: "lyra", name: "星璃", unread: 1, seenSeq: 0, last: null, sessionId: mainId, unavailable: null}]),
            state: shallowRef<OwnerContactsState>({kind: "ready"}),
            reload: () => undefined,
            open: async (_id, sessionId = mainId) => ({ok: true, sessionId}),
            seenOf: (chat) => seen.value.get(chat.sessionId) ?? null,
            seen: ({sessionId}, seq) => {
                seen.value = new Map([...seen.value, [sessionId, Math.max(seq, seen.value.get(sessionId) ?? 0)]]);
            },
        };
        const provider = gatedProvider({published: true, implementation: () => raw});
        const base = await ownersFor(w, {lyra: {name: "星璃"}});
        const {plugin} = await base.ownerOf(mainId) as SessionOwner;
        const owners: SessionOwners = {...base, seenOf: (owner, sessionId) => provider.seenOf({ownerId: owner.id, sessionId})};
        const h = await harness(w, {owners});
        const opener = createContactOpener({host: h.host, providers: () => [{plugin, provider}], activity: () => [], hasModel: () => true, ownerOf: owners.ownerOf});
        const stop = opener.watchSeen(() => true);
        await opener.openSession(sideId);
        await until("副聊天读完、看到交上去了", () => h.ctx().availability.status === "ready" && (seen.value.get(sideId)! > second!.seq || seen.value.get(mainId)! > 0) || undefined);
        expect(h.host.sessionId.value).toBe(sideId);
        expect(seen.value.get(mainId)).toBe(0);
        expect(h.ctx().dividers).toEqual({day: true, unreadFrom: second!.id});

        const tree = await h.client.tree({sessionId: sideId});
        if (!tree.ok) throw new Error(tree.code);
        await opener.openSession(tree.value[0]!.id);
        await until("子会话", () => h.ctx().session?.id === tree.value[0]!.id && (h.ctx().session?.path?.length ?? 0) > 0 || undefined);
        const rootId = h.ctx().session!.path![0]!.id;
        expect(rootId).toBe(sideId);
        h.host.act({type: "session.select", sessionId: rootId});
        await until("回到第二场", () => h.ctx().session?.id === sideId && h.ctx().availability.status === "ready" || undefined);

        // 回主聊天：它自己的未读还在。
        await opener.openContact(`${plugin}/lyra`);
        await until("主聊天", () => h.ctx().session?.id === mainId && h.ctx().availability.status === "ready" || undefined);
        expect(h.ctx().dividers).toEqual({day: true, unreadFrom: mainReply!.id});
        stop();
    }, 40_000);

    test("归属插件读“看到”出错：记诊断，聊天照常打开、不画未读线（归属已知与晚到两条路）", async () => {
        const w = await world();
        const ownedId = await ownedSession(w);
        await replies(w, ownedId, ["第一句"]);
        const owners = await ownersFor(w);
        const reports: string[] = [];
        const broken: SessionOwners = {...owners, seenOf: () => {
            throw new Error("联系人读不了");
        }};
        const h = await harness(w, {owners: broken, report: (code) => void reports.push(code)});
        await h.host.open(ownedId);
        await until("打开了", () => h.ctx().availability.status === "ready");
        expect(h.ctx().dividers).toEqual({day: true, unreadFrom: null});
        expect(reports).toContain("conversation-owner-failed");
        // 归属表里已有（`known`）时在打开的同步段里读：同样不抛出去。
        const again = await harness(w, {owners: broken, report: () => undefined});
        await again.host.open(ownedId);
        await until("又打开了", () => again.ctx().availability.status === "ready");
    });

    test("读不到会话头：记打开失败（可重试）、档位不放宽；恢复时不清最近的会话", async () => {
        const w = await world();
        const ownedId = await ownedSession(w);
        const owners = await ownersFor(w, {}, new Set([ownedId]));
        const h = await harness(w, {owners});
        h.recent.value = ownedId;
        await h.host.restore();
        await until("打开失败", () => h.ctx().availability.status === "load-error");
        expect(h.ctx().interaction).toMatchObject({placement: "dock", canCreate: false, canMutateHistory: false});
        expect(h.recent.value).toBe(ownedId);
    });

    test("编辑区页面的宿主：有归属的会话交给消息视图，不在这里开；没有归属的照常开", async () => {
        const w = await world();
        const ownedId = await ownedSession(w);
        const plainId = (await started(w)).host.sessionId.value!;
        const elsewhere: string[] = [];
        const owners = await ownersFor(w);
        const h = await harness(w, {owners: {...owners, elsewhere: async (id) => void elsewhere.push(id)}});
        await h.host.open(ownedId);
        expect(elsewhere).toEqual([ownedId]);
        expect(h.host.sessionId.value).toBeNull();
        await h.host.open(plainId);
        expect(h.host.sessionId.value).toBe(plainId);
    });

    test("编辑区页面读会话头期间又打开了别的：较早的那次作废，不交出去、不抢界面", async () => {
        const w = await world();
        const ownedId = await ownedSession(w);
        const plainId = (await started(w)).host.sessionId.value!;
        const owners = await ownersFor(w);
        let release!: () => void;
        const gate = new Promise<void>((resolve) => {
            release = resolve;
        });
        const elsewhere: string[] = [];
        const h = await harness(w, {owners: {...owners, ownerOf: async (id) => {
            if (id === ownedId) await gate;
            return owners.ownerOf(id);
        }, elsewhere: async (id) => void elsewhere.push(id)}});
        const late = h.host.open(ownedId);
        await h.host.open(plainId);
        release();
        await late;
        expect(elsewhere).toEqual([]);
        expect(h.host.sessionId.value).toBe(plainId);
    });

    test("在 bot 的主对话里派出的子会话：会话档；头上祖先路径的根写归属插件给的身份名，不写会话标题", async () => {
        const w = await world();
        const created = await w.service.create({profile: MAIN_PROFILE, owner: {id: "lyra"}});
        if (!created.ok) throw new Error(created.code);
        endpoint.scriptFor("先读一遍", "读完了");
        endpoint.script({tool: "agent_spawn", args: {profile: "nbook.agent.adhoc", prompt: "先读一遍", initial: {role: "设定核对员"}}}, "好");
        const sent = await created.value.send({commandId: crypto.randomUUID(), input: {text: "派"}});
        if (!sent.ok || sent.value.runId === null) throw new Error(JSON.stringify(sent));
        await created.value.waitRun(sent.value.runId);
        const spawned = (await created.value.path()).find((event) => event.type === "toolResult")?.data as {details?: {sessionId?: string}} | undefined;
        const child = spawned?.details?.sessionId;
        if (child === undefined) throw new Error("no child session");
        const h = await harness(w, {owners: await ownersFor(w, {lyra: {name: "星璃"}})});
        await h.host.open(child);
        await until("子会话打开", () => h.ctx().availability.status === "ready" && (h.ctx().session?.path?.length ?? 0) > 0);
        expect(h.ctx().interaction.placement).toBe("wizard");
        expect(h.ctx().session?.path?.[0]).toMatchObject({id: created.value.id, title: "星璃"});
    });

    test("读不到会话头、快照也失败：不论谁后到，恢复都不清最近的会话；会话确实不在了照样清", async () => {
        const w = await world();
        const owners = await ownersFor(w);
        const unreadable: SessionOwners = {...owners, ownerOf: async () => "unreadable"};
        const h = await harness(w, {owners: unreadable});
        h.recent.value = "no-such-session";
        await h.host.restore();
        await until("打开失败", () => h.ctx().availability.status === "load-error");
        expect(h.recent.value).toBe("no-such-session");

        const gone = await harness(w, {owners});
        gone.recent.value = "no-such-session";
        await gone.host.restore();
        expect(gone.recent.value).toBeNull();
        expect(gone.host.sessionId.value).toBeNull();
    });

    test("等审批时不提示会拒绝；这时发话进排队（稍后发送）不拒绝挂着的审批，批准后排队的话自动送到", async () => {
        const w = await world();
        const ownedId = await ownedSession(w);
        const h = await harness(w, {owners: await ownersFor(w)});
        await h.host.open(ownedId);
        await until("打开", () => h.ctx().session?.id === ownedId && h.ctx().availability.status === "ready" && h.ctx().interaction.placement === "dock");
        endpoint.script({tool: "write", args: {path: "profile://一.md", content: "内容"}}, "文件已写好", "第三章也看好了");
        h.host.act({type: "composer.submit", text: "写个文件", delivery: "prompt"});
        await until("等审批", () => approvals(h.ctx()).length === 1);
        expect(h.ctx().composer.notice).toBeUndefined();
        expect(h.ctx().interaction.canSteer).toBe(false);
        expect(h.ctx().interaction.canQueue).toBe(true);

        // 审批挂着时发话（即使传 steer 或 prompt）统一按 followup 排进待发消息，不拒绝挂着的审批。
        h.host.act({type: "composer.submit", text: "等会儿再帮我看第三章", delivery: "steer"});
        await until("进排队", () => h.ctx().composer.queued.some((item) => item.text === "等会儿再帮我看第三章" && item.delivery === "followup"));
        expect(approvals(h.ctx())).toHaveLength(1);
        const beforePage = await h.client.log({sessionId: ownedId, afterSeq: 0});
        if (!beforePage.ok) throw new Error(beforePage.code);
        const beforeResolved = beforePage.value.items.filter((item) => item.kind === "event" && item.event.type === "interactionResolved");
        expect(beforeResolved).toHaveLength(0);

        // 批准后，原轮次完成且排队的话自动作为下一轮送到。
        const pendingId = approvals(h.ctx())[0]!.id;
        h.host.act({type: "input.submit", batchKey: pendingId, resolutions: {kind: "approval", decision: "allow"}});
        await until("排队的话送到并回复", () => h.ctx().pendingInputs.length === 0 && h.ctx().composer.queued.length === 0 && assistants(h.ctx().messages).some((item) => item.text === "第三章也看好了"));
        await idle(h);
        const afterPage = await h.client.log({sessionId: ownedId, afterSeq: 0});
        if (!afterPage.ok) throw new Error(afterPage.code);
        const resolved = afterPage.value.items.flatMap((item) => (item.kind === "event" && item.event.type === "interactionResolved" ? [item.event.data] : []));
        expect(resolved).toEqual([expect.objectContaining({decision: "allow"})]);
        expect(h.ctx().interaction.canSteer).toBe(true);
    });

    test("等审批挂着时发话排队，拒绝审批后排队的话同样送到；空闲重发保持 commandId；/rename、/fork 不受理", async () => {
        const w = await world();
        const ownedId = await ownedSession(w);
        const base = await harness(w);
        const sends: {commandId: string; mode?: unknown; settlePending?: unknown}[] = [];
        const enqueues: {commandId: string; mode: unknown}[] = [];
        const rewrites: string[] = [];
        let lose = false;
        const flaky = new Proxy(base.client, {get(target, key, receiver) {
            if (key === "setTitle" || key === "fork") return async () => {
                rewrites.push(key);
                return {ok: false, code: "not-used"};
            };
            if (key === "runSlashCommand") return async (input: {name: string}) => {
                if (input.name === "rename" || input.name === "fork") rewrites.push(input.name);
                return target.runSlashCommand(input as never);
            };
            if (key === "enqueue") return async (input: {commandId: string; mode: unknown}) => {
                enqueues.push(input);
                if (lose) {
                    lose = false;
                    return {ok: false, code: "unknown-outcome"};
                }
                return target.enqueue(input as never);
            };
            if (key !== "send") return Reflect.get(target, key, receiver);
            return async (input: {commandId: string; mode?: unknown; settlePending?: unknown}) => {
                sends.push(input);
                if (lose) {
                    lose = false;
                    return {ok: false, code: "unknown-outcome"};
                }
                return target.send(input as never);
            };
        }}) as SessionsClient;
        const h = await harness(w, {remote: flaky, owners: await ownersFor(w)});
        await h.host.open(ownedId);
        await until("打开", () => h.ctx().session?.id === ownedId && h.ctx().availability.status === "ready" && h.ctx().interaction.placement === "dock");
        h.host.act({type: "command.run", name: "rename", argsText: "改名"});
        h.host.act({type: "command.run", name: "fork", argsText: ""});

        // 空闲发话遇结果未知，重发沿用同一 commandId 且不带 settlePending。
        endpoint.script({tool: "write", args: {path: "profile://二.md", content: "内容"}}, "好的，不写了", "那就聊聊大纲");
        lose = true;
        h.host.act({type: "composer.submit", text: "写个文件", delivery: "prompt"});
        await until("结果未知", () => h.ctx().messages.some((message) => (message as {delivery?: string}).delivery === "unknown"));
        h.host.act({type: "message.resend", messageId: h.ctx().messages.find((message) => (message as {delivery?: string}).delivery === "unknown")!.id});
        await until("等审批", () => approvals(h.ctx()).length === 1);
        expect(sends.slice(-2).map((input) => input.settlePending)).toEqual([undefined, undefined]);
        expect(sends.at(-1)!.commandId).toBe(sends.at(-2)!.commandId);

        // 等审批时发话结果未知（F1）：不能静默丢掉，应标出未确认消息，重发沿用同一 commandId 且不带 settlePending。
        lose = true;
        h.host.act({type: "composer.submit", text: "先聊聊大纲", delivery: "prompt"});
        await until("排队发话结果未知", () => h.ctx().messages.some((message) => (message as {delivery?: string}).delivery === "unknown"));
        const unknownQueued = h.ctx().messages.find((message) => (message as {delivery?: string}).delivery === "unknown")!;
        h.host.act({type: "message.resend", messageId: unknownQueued.id});
        await until("重发后进排队", () => h.ctx().composer.queued.some((item) => item.text === "先聊聊大纲"));
        expect(sends.slice(-2).map((input) => [input.mode, input.settlePending])).toEqual([["followup", undefined], ["followup", undefined]]);
        expect(sends.at(-1)!.commandId).toBe(sends.at(-2)!.commandId);
        expect(approvals(h.ctx())).toHaveLength(1);

        // 显式拒绝后，排队的话接着送到。
        const pendingId = approvals(h.ctx())[0]!.id;
        h.host.act({type: "input.submit", batchKey: pendingId, resolutions: {kind: "approval", decision: "deny"}});
        await until("拒绝后排队的话送到", () => h.ctx().pendingInputs.length === 0 && assistants(h.ctx().messages).at(-1)?.text === "那就聊聊大纲");
        await idle(h);

        // 挂着同步提问时发话同样进排队不拒绝（F12），答完提问后送到。
        endpoint.script({tool: "ask", args: {questions: [{question: "选哪种节奏？", options: [{label: "快"}, {label: "慢"}]}]}}, "按快节奏写", "顺手把结尾也改了");
        h.host.act({type: "composer.submit", text: "帮我定节奏", delivery: "prompt"});
        await until("等提问", () => h.ctx().pendingInputs.some((item) => item.kind === "question"));
        h.host.act({type: "composer.submit", text: "顺便改下结尾", delivery: "prompt"});
        await until("提问期间排队", () => h.ctx().composer.queued.some((item) => item.text === "顺便改下结尾"));
        expect(h.ctx().pendingInputs.filter((item) => item.kind === "question")).toHaveLength(1);
        const qItem = h.ctx().pendingInputs.find((item) => item.kind === "question")!;
        h.host.act({type: "input.submit", batchKey: qItem.id, resolutions: {kind: "question", answer: {text: "快", data: {answers: [{selected: ["快"]}]}}}});
        await until("答完后排队的话送到", () => h.ctx().pendingInputs.length === 0 && assistants(h.ctx().messages).at(-1)?.text === "顺手把结尾也改了");
        await idle(h);

        // 运行中插话遇结果未知（F1）：同样保留未确认消息并按同一 commandId + steer 重发，不静默丢话。
        const held = endpoint.hold();
        endpoint.script("前一句好了", "收到插话了");
        h.host.act({type: "composer.submit", text: "开始长任务", delivery: "prompt"});
        await held.arrived;
        await until("运行中", () => h.ctx().run.status === "running");
        lose = true;
        h.host.act({type: "composer.submit", text: "运行中补一句", delivery: "steer"});
        await until("运行中插话结果未知", () => h.ctx().messages.some((message) => (message as {delivery?: string}).delivery === "unknown"));
        const unknownSteer = h.ctx().messages.find((message) => (message as {delivery?: string}).delivery === "unknown")!;
        h.host.act({type: "message.resend", messageId: unknownSteer.id});
        await until("运行中重发进队", () => h.ctx().composer.queued.some((item) => item.text === "运行中补一句"));
        expect(sends.slice(-2).map((input) => [input.mode, input.settlePending])).toEqual([["steer", undefined], ["steer", undefined]]);
        expect(sends.at(-1)!.commandId).toBe(sends.at(-2)!.commandId);
        held.release();
        await until("插话回复", () => assistants(h.ctx().messages).at(-1)?.text === "收到插话了");
        await idle(h);
        expect(rewrites).toEqual([]);
    });

    test("F1 真实边界：服务端已受理排队话但丢回包与帧时，重发在途回到 pending、命中幂等 replay 后不再卡 unknown 且排队区可见；在途重连后超时也不卡死", async () => {
        const w = await world();
        const ownedId = await ownedSession(w);
        const base = await harness(w);
        let dropFrames = false;
        const resyncRef: {fn: (() => void) | null} = {fn: null};
        let sendIntercept: ((input: unknown, forward: () => Promise<unknown>) => Promise<unknown>) | null = null;
        const flaky = new Proxy(base.client, {get(target, key, receiver) {
            if (key === "events") {
                return {
                    ...target.events,
                    frames: {
                        subscribe: (input: unknown, onFrame: (frame: unknown) => void, options?: {onResync?: () => void; onEnd?: (reason: unknown) => void}) => {
                            resyncRef.fn = options?.onResync ?? null;
                            return target.events.frames.subscribe(input as never, (frame) => {
                                if (!dropFrames) onFrame(frame);
                            }, options as never);
                        },
                    },
                };
            }
            if (key !== "send") return Reflect.get(target, key, receiver);
            return async (input: unknown) => {
                if (sendIntercept !== null) return sendIntercept(input, () => target.send(input as never));
                return target.send(input as never);
            };
        }}) as SessionsClient;

        const h = await harness(w, {remote: flaky, owners: await ownersFor(w)});
        await h.host.open(ownedId);
        await until("打开", () => h.ctx().session?.id === ownedId && h.ctx().availability.status === "ready");

        // 挂一条审批，让后续发话进入排队（服务端返回 placement: "taken", runId: null）。
        endpoint.script({tool: "write", args: {path: "profile://f1-boundary.md", content: "内容"}}, "写好了", "收到重发的话", "收到重连后的话");
        h.host.act({type: "composer.submit", text: "写个测试文件", delivery: "prompt"});
        await until("等审批", () => approvals(h.ctx()).length === 1);

        // 场景 A：真实服务端已受理，但客户端丢了实时帧与 RPC 回包 -> 点重发命中真实 replay()（不重推帧）。
        sendIntercept = async (_input, forward) => {
            dropFrames = true;
            const real = await forward();
            expect(real).toMatchObject({ok: true, value: {value: {placement: "taken", runId: null}}});
            dropFrames = false;
            sendIntercept = null;
            return {ok: false, code: "unknown-outcome"};
        };
        h.host.act({type: "composer.submit", text: "真实受理但丢回包的话", delivery: "prompt"});
        await until("标成 unknown", () => h.ctx().messages.some((message) => (message as {delivery?: string}).delivery === "unknown"));
        const unknownId = h.ctx().messages.find((message) => (message as {delivery?: string}).delivery === "unknown")!.id;

        // 重发期间先挂住 RPC，验证界面立即从 unknown 回到 pending，放行后命中 replay() 撤掉乐观消息且排队区显现该条。
        let releaseReplay!: () => void;
        const replayHeld = new Promise<void>((resolve) => { releaseReplay = resolve; });
        let replaySeen: unknown = null;
        sendIntercept = async (_input, forward) => {
            const real = await forward();
            replaySeen = real;
            await replayHeld;
            sendIntercept = null;
            return real;
        };
        h.host.act({type: "message.resend", messageId: unknownId});
        await until("重发在途回到 pending", () => h.ctx().messages.some((message) => message.id === unknownId && (message as {delivery?: string}).delivery === "pending"));
        releaseReplay();
        await until("replay 后撤掉乐观消息且排队区可见", () => !h.ctx().messages.some((message) => message.id === unknownId) && h.ctx().composer.queued.some((item) => item.text === "真实受理但丢回包的话"));
        expect(replaySeen).toMatchObject({ok: true, value: {replayed: true, value: {placement: "taken", runId: null}}});

        // 场景 B：在途 pending 期间服务端已入队、触发 WS 重连（onResync -> applySnapshot），随后旧 RPC 返回 timeout。
        let finishOldRpc!: () => void;
        const oldRpcHeld = new Promise<void>((resolve) => { finishOldRpc = resolve; });
        let serverQueued!: () => void;
        const serverQueuedDone = new Promise<void>((resolve) => { serverQueued = resolve; });
        sendIntercept = async (_input, forward) => {
            dropFrames = true;
            await forward();
            dropFrames = false;
            serverQueued();
            await oldRpcHeld;
            sendIntercept = null;
            return {ok: false, code: "timeout"};
        };
        h.host.act({type: "composer.submit", text: "在途重连后超时的话", delivery: "prompt"});
        await serverQueuedDone;
        resyncRef.fn?.();
        await until("重连快照把在途已入队的话显现到排队区", () => h.ctx().composer.queued.some((item) => item.text === "在途重连后超时的话"));
        finishOldRpc();
        await until("旧 RPC 超时后仍不卡成 unknown 且排队区留着", () => sendIntercept === null && h.ctx().composer.queued.some((item) => item.text === "在途重连后超时的话"));
        expect(h.ctx().messages.some((message) => (message as {delivery?: string}).delivery === "unknown")).toBe(false);

        // 拒绝审批后两条排队的话按顺序只送出一次。
        h.host.act({type: "input.submit", batchKey: approvals(h.ctx())[0]!.id, resolutions: {kind: "approval", decision: "deny"}});
        await until("两条排队话都跑完", () => h.ctx().composer.queued.length === 0 && assistants(h.ctx().messages).at(-1)?.text === "收到重连后的话");
        expect(h.ctx().messages.filter((message) => message.kind === "user" && message.blocks.some((b) => b.kind === "text" && b.text === "真实受理但丢回包的话"))).toHaveLength(1);
        await idle(h);
    });

    test("F3：有归属会话里只折叠对应本会话子代理批活的回执；后台命令、插件任务、混装回执与短回执照旧显示", async () => {
        const w = await world();
        const ownedId = await ownedSession(w);
        const base = await harness(w);
        const syntheticPath = new Proxy(base.client, {get(target, key, receiver) {
            if (key === "snapshot") return async (input: {sessionId: string}) => {
                const real = await target.snapshot(input as never);
                if (!real.ok) return real;
                return {ok: true as const, value: {...real.value, leaf: "e-rc-short"}};
            };
            if (key !== "pathPage") return Reflect.get(target, key, receiver);
            return async () => {
                const by = {kind: "host", source: {plugin: "nbook.agent", label: "后台任务"}};
                const extra = [
                    {id: "e-u1", seq: 1, at: 1_000, type: "input", data: {id: "i1", input: {text: "开工"}}},
                    {id: "e-a1", seq: 2, at: 2_000, type: "assistant", data: {content: [], toolCalls: [
                        {id: "c-sub", tool: "nbook.agent.spawn", args: {name: "查旧俗"}},
                        {id: "c-sh", tool: "nbook.agent.shell", args: {command: "echo hi"}},
                    ], model: "m"}},
                    {id: "e-r1", seq: 3, at: 2_100, type: "toolResult", data: {callId: "c-sub", status: "ok", text: "ok", details: {sessionId: "sub-1", jobId: "job-sub-1", status: "running"}}},
                    {id: "e-r2", seq: 4, at: 2_200, type: "toolResult", data: {callId: "c-sh", status: "ok", text: "ok", details: {jobId: "job-sh-1", status: "running"}}},
                    {id: "e-rc-sub", seq: 5, at: 3_000, type: "hostNotice", data: {by, text: "以下是你启动的后台任务的回执，不是用户说的话；已经交给你了，不用再 wait 它们。\n\n【子代理 job-sub-1：查旧俗｜完成】\n查完了。"}},
                    {id: "e-rc-sh", seq: 6, at: 3_100, type: "hostNotice", data: {by, text: "以下是你启动的后台任务的回执，不是用户说的话；已经交给你了，不用再 wait 它们。\n\n【后台命令 job-sh-1：echo hi｜完成】\nhi"}},
                    {id: "e-rc-plug", seq: 7, at: 3_200, type: "hostNotice", data: {by, text: "以下是你启动的后台任务的回执，不是用户说的话；已经交给你了，不用再 wait 它们。\n\n【采集 job-plug-1：扫榜｜失败】\n超时"}},
                    {id: "e-rc-mix", seq: 8, at: 3_300, type: "hostNotice", data: {by, text: "以下是你启动的后台任务的回执，不是用户说的话；已经交给你了，不用再 wait 它们。\n\n【子代理 job-sub-1：查旧俗｜完成】\n查完了。\n\n【后台命令 job-sh-1：echo hi｜完成】\nhi"}},
                    {id: "e-rc-short", seq: 9, at: 3_400, type: "hostNotice", data: {by, text: "还有 2 件后台任务的回执没放下：job-sub-1、job-sh-1。用 wait 取（给 jobs 参数只取这几件）。"}},
                ];
                return {ok: true as const, value: {items: extra.map((event) => ({kind: "event", event})), next: null}};
            };
        }}) as SessionsClient;
        const h = await harness(w, {remote: syntheticPath, owners: await ownersFor(w)});
        await h.host.open(ownedId);
        await until("载入回执", () => h.ctx().messages.some((message) => message.id === "e-rc-short"));
        const hiddenOf = (id: string) => (h.ctx().messages.find((message) => message.id === id) as {hiddenInTurns?: boolean} | undefined)?.hiddenInTurns;
        expect(hiddenOf("e-rc-sub")).toBe(true);
        expect(hiddenOf("e-rc-sh")).toBeUndefined();
        expect(hiddenOf("e-rc-plug")).toBeUndefined();
        expect(hiddenOf("e-rc-mix")).toBeUndefined();
        expect(hiddenOf("e-rc-short")).toBeUndefined();
    });

    test("F3 真实回执格式：真实 resultOf + receiptTitle + pack 下，标题含方括号或正文含分段方括号仍准确折叠；短回执、后台命令与混装不误藏", async () => {
        const w = await world();
        const ownedId = await ownedSession(w);
        const base = await harness(w);
        const makeJob = (overrides: Partial<Job>): Job => ({
            id: "job-sub-1",
            kind: "subagent",
            owner: ownedId,
            invocation: "c-sub",
            label: "子代理",
            summary: "【第42章】伏笔核查",
            state: "completed",
            startedAt: 1_000,
            endedAt: 2_000,
            waiters: 0,
            ...overrides,
        });
        const subResult = resultOf({
            sessionId: "sub-1",
            jobId: "job-sub-1",
            status: "completed",
            run: {
                runId: "r1",
                reason: "completed",
                stopReason: "stop",
                text: "共核查出 2 处伏笔缺口。\n\n【注 1：说明】\n此处引用原文标题。",
                result: null,
                error: null,
                usage: {input: 100, output: 50, cacheRead: 0, cacheWrite: 0, cost: null, complete: true},
                entries: {first: 1, last: 2},
            },
        });
        const subReceipt = pack([`${receiptTitle(makeJob({}))}\n${subResult.text}`])[0]!.text;
        const shellJob = makeJob({id: "job-sh-1", kind: "shell", label: "后台命令", summary: "bun test"});
        const mixedReceipt = pack([`${receiptTitle(makeJob({}))}\n${subResult.text}`, `${receiptTitle(shellJob)}\nok`])[0]!.text;
        const shortText = shortReceipt([makeJob({}), shellJob]);

        const syntheticPath = new Proxy(base.client, {get(target, key, receiver) {
            if (key === "snapshot") return async (input: {sessionId: string}) => {
                const real = await target.snapshot(input as never);
                if (!real.ok) return real;
                return {ok: true as const, value: {...real.value, leaf: "e-rc-short"}};
            };
            if (key !== "pathPage") return Reflect.get(target, key, receiver);
            return async () => {
                const by = {kind: "host", source: {plugin: "nbook.agent", label: "后台任务"}};
                const extra = [
                    {id: "e-u1", seq: 1, at: 1_000, type: "input", data: {id: "i1", input: {text: "开工"}}},
                    {id: "e-a1", seq: 2, at: 2_000, type: "assistant", data: {content: [], toolCalls: [{id: "c-sub", tool: "nbook.agent.spawn", args: {name: "【第42章】伏笔核查"}}], model: "m"}},
                    {id: "e-r1", seq: 3, at: 2_100, type: "toolResult", data: {callId: "c-sub", status: "ok", text: "ok", details: {sessionId: "sub-1", jobId: "job-sub-1", status: "running"}}},
                    {id: "e-rc-sub", seq: 4, at: 3_000, type: "hostNotice", data: {by, text: subReceipt}},
                    {id: "e-rc-mix", seq: 5, at: 3_100, type: "hostNotice", data: {by, text: mixedReceipt}},
                    {id: "e-rc-short", seq: 6, at: 3_200, type: "hostNotice", data: {by, text: shortText}},
                ];
                return {ok: true as const, value: {items: extra.map((event) => ({kind: "event", event})), next: null}};
            };
        }}) as SessionsClient;
        const h = await harness(w, {remote: syntheticPath, owners: await ownersFor(w)});
        await h.host.open(ownedId);
        await until("载入真实回执", () => h.ctx().messages.some((message) => message.id === "e-rc-short"));
        const hiddenOf = (id: string) => (h.ctx().messages.find((message) => message.id === id) as {hiddenInTurns?: boolean} | undefined)?.hiddenInTurns;
        expect(hiddenOf("e-rc-sub")).toBe(true);
        expect(hiddenOf("e-rc-mix")).toBeUndefined();
        expect(hiddenOf("e-rc-short")).toBeUndefined();
    });

    test("恢复在读“最近的会话”时用户点开了别的：让给用户点的，恢复不把它盖掉", async () => {
        const w = await world();
        const recentId = (await started(w)).host.sessionId.value!;
        const otherId = (await started(w)).host.sessionId.value!;
        let release!: () => void;
        const gate = new Promise<void>((resolve) => {
            release = resolve;
        });
        const h = await harness(w, {recent: {read: async () => {
            await gate;
            return recentId;
        }, write: () => undefined}});
        const restoring = h.host.restore();
        const clicked = h.host.open(otherId);
        release();
        await Promise.all([restoring, clicked]);
        expect(h.host.sessionId.value).toBe(otherId);
    });

    test("模式选择器看目录里的 Profile 引用了模式扩展没有：只列了 switch_mode 不显示，引用了就显示", async () => {
        const w = await world();
        const entry = {key: PROFILE, name: "测试", description: "", source: "test", status: "ok" as const, icon: "i-lucide-feather"};
        const without = await started(w, {profiles: () => [{...entry, tools: {required: [...TOOLS, "nbook.agent.switch-mode"], optional: []}}]});
        await until("打开", () => without.ctx().session !== null && without.ctx().availability.status === "ready");
        expect(without.ctx().composer.modes).toEqual([]);
        const withModes = await started(w, {profiles: () => [{...entry, tools: {required: TOOLS, optional: []}, referencedExtensions: [AGENT_MODES_EXTENSION]}]});
        await until("打开", () => withModes.ctx().session !== null && withModes.ctx().availability.status === "ready");
        expect(withModes.ctx().composer.modes.length).toBeGreaterThan(0);
    });
});

describe("别处嵌的审批模式控件（conversation.md 输出 67）", () => {
    const zh = testTextPort("zh-CN", {[AGENT_TEXT_NAMESPACE]: agentCatalogs});
    type Reported = {readonly subject: string; readonly reason: string; readonly uncertain?: boolean};
    function control(client: SessionsClient, sessionId: string, options: {readonly reports?: Reported[]; readonly commandIds?: string[]; readonly diagnosed?: string[]} = {}): ApprovalModeModel {
        const model = createApprovalModeModel({
            remote: client,
            sessionId,
            text: zh,
            newId: () => {
                const id = crypto.randomUUID();
                options.commandIds?.push(id);
                return id;
            },
            report: (subject, failure) => void options.reports?.push({subject, ...failure}),
            diagnose: (code) => void options.diagnosed?.push(code),
        });
        controls.push(model);
        return model;
    }

    type SubscribeOptions = {readonly onResync?: () => void; readonly onEnd?: (reason: string) => void};
    interface Followed {
        readonly next: (frame: RemoteFrame) => void;
        readonly options: SubscribeOptions | undefined;
        released: boolean;
        ended: boolean;
        real: {release(): void} | null;
    }

    /**
     * 包住真实客户端，让测试排定打开与重取的先后。快照、写入与订阅都经真实服务端，这里只推迟交回、或改交回的东西：
     * - `holdSnapshot(n, when)`：挡住第 n 次快照，`before` 挡在发给服务端之前（服务端读得晚），`after` 挡在服务端读完之后（读得早、交回晚）；交回放行函数；
     * - `failSnapshot(n, code)`：第 n 次快照交回这个失败码（传输层的超时这类）；
     * - `holdWrites()`：写入照常发给服务端，回执等 `releaseWrites()` 再交回；
     * - `holdFrames()`：之后到的帧先攒着，`flushFrames()` 交出、`dropFrames()` 丢掉（帧晚于回包到，或者被出站过滤滤掉）；
     * - `inject(frame)`：给当前订阅交一条合同里有、这个场地里服务端不发的帧（`progress`、`reset`、运行中变成 `broken` 的 `status`）；
     * - `end(reason)`：当前订阅被结束（取消真实订阅，再调 `onEnd`）；`failSubscribe(code)` 让下一次订阅失败。
     */
    function steered(client: SessionsClient) {
        let snapshots = 0;
        const reached = new Set<number>();
        const answered = new Set<number>();
        const holds = new Map<number, {readonly when: "before" | "after"; readonly gate: Promise<void>}>();
        const failures = new Map<number, string>();
        let writeGate: PromiseWithResolvers<void> | null = null;
        let writesAnswered = 0;
        const followed: Followed[] = [];
        let held: {readonly to: Followed; readonly frame: RemoteFrame}[] | null = null;
        const delivered: RemoteFrame[] = [];
        let refuse: string | null = null;
        /** 订阅的结局：`refused:<码>` 是订不上，`ended:<原因>` 是服务端或运行时结束了它（不含 `end()` 造的）。 */
        const outcomes: string[] = [];
        const deliver = (to: Followed, frame: RemoteFrame): void => {
            if (to.released || to.ended) return;
            delivered.push(frame);
            to.next(frame);
        };

        const snapshot = async (input: {readonly sessionId: string}) => {
            const n = (snapshots += 1);
            const hold = holds.get(n);
            if (hold?.when === "before") {
                reached.add(n);
                await hold.gate;
            }
            const result = await client.snapshot(input);
            if (hold?.when === "after") {
                reached.add(n);
                await hold.gate;
            }
            answered.add(n);
            const code = failures.get(n);
            return code === undefined ? result : {ok: false, code};
        };
        const changeSettings = async (input: Parameters<SessionsClient["changeSettings"]>[0]) => {
            const gate = writeGate;
            const result = await client.changeSettings(input);
            if (gate !== null) await gate.promise;
            writesAnswered += 1;
            return result;
        };
        const subscribe = async (filter: {readonly sessionId: string}, next: (frame: RemoteFrame) => void, options?: SubscribeOptions) => {
            if (refuse !== null) {
                const code = refuse;
                refuse = null;
                outcomes.push(`refused:${code}`);
                return {ok: false, code};
            }
            const entry: Followed = {next, options, released: false, ended: false, real: null};
            const result = await client.events.frames.subscribe(filter, (frame) => {
                if (held !== null) held.push({to: entry, frame});
                else deliver(entry, frame);
            }, {
                ...(options?.onResync === undefined ? {} : {onResync: options.onResync}),
                onEnd: (reason) => {
                    outcomes.push(`ended:${reason}`);
                    options?.onEnd?.(reason);
                },
            });
            if (!result.ok) {
                outcomes.push(`refused:${result.code}`);
                return result;
            }
            entry.real = result.value;
            followed.push(entry);
            return {ok: true, value: {release: () => {
                entry.released = true;
                result.value.release();
            }}};
        };
        const steeredClient = new Proxy(client, {get(target, key, receiver) {
            if (key === "snapshot") return snapshot;
            if (key === "changeSettings") return changeSettings;
            if (key === "events") {
                return new Proxy(target.events, {get(events, name, eventsReceiver) {
                    return name === "frames" ? {subscribe} : Reflect.get(events, name, eventsReceiver);
                }});
            }
            return Reflect.get(target, key, receiver);
        }}) as SessionsClient;
        return {
            client: steeredClient,
            holdSnapshot(n: number, when: "before" | "after"): () => void {
                const gate = Promise.withResolvers<void>();
                holds.set(n, {when, gate: gate.promise});
                return () => gate.resolve();
            },
            failSnapshot: (n: number, code: string) => void failures.set(n, code),
            snapshotCount: () => snapshots,
            reached: (n: number) => reached.has(n),
            answered: (n: number) => answered.has(n),
            holdWrites() {
                writeGate = Promise.withResolvers<void>();
            },
            releaseWrites() {
                writeGate?.resolve();
                writeGate = null;
            },
            writesAnswered: () => writesAnswered,
            holdFrames() {
                held = [];
            },
            held: () => (held ?? []).map((item) => item.frame),
            flushFrames() {
                const queued = held ?? [];
                held = null;
                for (const item of queued) deliver(item.to, item.frame);
            },
            dropFrames() {
                held = null;
            },
            delivered: () => delivered,
            inject: (frame: RemoteFrame) => deliver(followed.at(-1)!, frame),
            end(reason: string) {
                const entry = followed.at(-1)!;
                entry.ended = true;
                entry.real?.release();
                entry.options?.onEnd?.(reason);
            },
            failSubscribe(code: string) {
                refuse = code;
            },
            followed: () => followed,
            outcomes: () => outcomes,
        };
    }

    /** 帧里改审批模式的那条日志事件的 seq；不是时为 null。 */
    function modeChangeSeq(frame: RemoteFrame, mode: string): number | null {
        if (frame.type !== "log" || frame.item.kind !== "event" || frame.item.event.type !== "settingsChanged") return null;
        const data = frame.item.event.data as {readonly extension?: unknown; readonly patch?: {readonly approvalMode?: unknown}};
        return data.extension === "core" && data.patch?.approvalMode === mode ? frame.item.event.seq : null;
    }
    const hasModeChange = (frames: readonly RemoteFrame[], mode: string): boolean => frames.some((frame) => modeChangeSeq(frame, mode) !== null);

    /** 用一个能停掉的插件的 Profile 建会话：停掉插件，会话变成只读（`unknown-profile`），开着的订阅收到一条诊断帧。 */
    async function stoppableSession(w: AgentWorld): Promise<{readonly id: string; readonly stop: () => Promise<void>}> {
        const key = "test.ro.main";
        const profile = agentProfile(key, {name: "只读", description: "测试用", tools: {required: TOOLS, optional: []}});
        const plugin: PluginDefinition = {id: "test.ro", entries: [defineEntry({
            id: "server",
            location: "server",
            activationEvents: ["onStartup", profile.activationEvent],
            contributions: [profile.contribution],
            activate: () => ({contributions: {"agent.profiles": {[key]: defineProfile({id: key, version: "1", name: key, description: "测试用", system: "测试。", tools: {required: TOOLS}})}}}),
        })]};
        const registered = await w.register(plugin);
        const created = await w.service.create({profile: key});
        if (!created.ok) throw new Error(created.code);
        return {id: created.value.id, stop: () => registered.stop()};
    }

    test("对话里改了控件跟着变，控件改了对话里跟着变；回执之前显示这次选的；每次一个新的指令 id", async () => {
        const w = await world();
        const h = await started(w);
        const id = h.host.sessionId.value!;
        const {client} = await w.window("approval-control");
        const commandIds: string[] = [];
        const c = control(client, id, {commandIds});
        await until("读到会话里的值", () => c.state.value.value === "ask");
        expect(c.state.value).toEqual({loading: false, value: "ask", writing: false, blocked: null});

        c.choose("yolo");
        expect(c.state.value).toMatchObject({value: "yolo", writing: true});
        await until("对话跟着变", () => h.ctx().composer.approval?.value === "yolo");
        await until("写完", () => !c.state.value.writing);
        expect(c.state.value.value).toBe("yolo");

        h.host.act({type: "approval.set", mode: "ask"});
        await until("控件跟着变", () => c.state.value.value === "ask");

        // 与会话里的值相同不写。
        c.choose("ask");
        expect(commandIds).toHaveLength(1);
        c.choose("yolo");
        await until("对话跟着变", () => h.ctx().composer.approval?.value === "yolo");
        expect(commandIds).toHaveLength(2);
        expect(new Set(commandIds).size).toBe(2);
        expect((await w.service.session(id).snapshot()).settings.approvalMode).toBe("yolo");
    });

    test("写失败回到会话里的实际值并调 report，原因是人话；结果未知时 uncertain，正文只说没有回复", async () => {
        const w = await world();
        const h = await started(w);
        const id = h.host.sessionId.value!;
        const {client} = await w.window("approval-control-fails");
        let answer = () => undefined as void;
        const held = new Promise<void>((resolve) => {
            answer = resolve;
        });
        /** 每次写入的结果：都是 `changeSettings` 合同里的码。第一次等 `answer` 再回。 */
        const outcomes = ["invalid-value", "unknown-outcome", "session-closed", "command-id-conflict"];
        const gated = new Proxy(client, {get(target, key, receiver) {
            if (key !== "changeSettings") return Reflect.get(target, key, receiver);
            return async () => {
                const code = outcomes.shift()!;
                if (code === "invalid-value") await held;
                return {ok: false, code};
            };
        }}) as SessionsClient;
        const reports: Reported[] = [];
        const c = control(gated, id, {reports});
        await until("读到会话里的值", () => c.state.value.value === "ask");

        c.choose("yolo");
        await Promise.resolve();
        expect(c.state.value).toMatchObject({value: "yolo", writing: true});
        answer();
        await until("回到实际值", () => !c.state.value.writing);
        expect(c.state.value.value).toBe("ask");
        expect(reports).toEqual([{subject: "审批模式", reason: "这个会话不支持这一档"}]);

        c.choose("yolo");
        await until("又一次失败", () => reports.length === 2);
        expect(c.state.value).toMatchObject({value: "ask", writing: false});
        expect(reports[1]).toEqual({subject: "审批模式", reason: "没有收到会话的回复", uncertain: true});
        // 常见的码说人话，其余带上码。
        c.choose("yolo");
        await until("第三次失败", () => reports.length === 3);
        c.choose("yolo");
        await until("第四次失败", () => reports.length === 4);
        expect(reports.slice(2).map((report) => report.reason)).toEqual(["会话已经关闭，重新打开这一页再试", "会话没有接受（command-id-conflict）"]);
        expect((await w.service.session(id).snapshot()).settings.approvalMode).toBe("ask");
        expect(h.ctx().composer.approval?.value).toBe("ask");
    });

    test("会话只读时停用，原因写会话交来的；开着时变成只读也停用；停用时不写", async () => {
        const w = await world();
        const session = await stoppableSession(w);
        const {client} = await w.window("approval-control-ro");
        let writes = 0;
        const counted = new Proxy(client, {get(target, name, receiver) {
            if (name !== "changeSettings") return Reflect.get(target, name, receiver);
            return (input: never) => {
                writes += 1;
                return target.changeSettings(input);
            };
        }}) as SessionsClient;
        const c = control(counted, session.id);
        await until("读到会话里的值", () => c.state.value.value === "ask");

        await session.stop();
        await until("停用", () => c.state.value.blocked === "unknown-profile");
        expect(c.state.value).toMatchObject({value: "ask", writing: false});
        expect(blockedText("unknown-profile", zh)).toBe("会话用的 Profile 不在了，会话只读");
        c.choose("yolo");
        expect(writes).toBe(0);
        expect(c.state.value.value).toBe("ask");

        // 打开时已经只读：从快照读到原因。
        const later = control(counted, session.id);
        await until("一打开就停用", () => later.state.value.blocked === "unknown-profile");
        expect(later.state.value.value).toBe("ask");
    });

    test("会话打不开（日志损坏）或日志写不进去时停用，原因是会话交来的码", async () => {
        const w = await world();
        const h = await started(w);
        const id = h.host.sessionId.value!;
        const {client} = await w.window("approval-control-corrupt");
        const corrupt = new Proxy(client, {get(target, key, receiver) {
            if (key !== "snapshot") return Reflect.get(target, key, receiver);
            return async () => ({ok: false, code: "log-corrupt"});
        }}) as SessionsClient;
        const c = control(corrupt, id);
        await until("停用", () => c.state.value.blocked === "log-corrupt");
        expect(c.state.value).toEqual({loading: false, value: null, writing: false, blocked: "log-corrupt"});
        expect(blockedText("log-corrupt", zh)).toBe("会话日志损坏");
        expect(blockedText("session-not-found", zh)).toBe("会话不在了");
        expect(blockedText("timeout", zh)).toBe("连不上会话，稍后重新打开这一页再试");
        expect(blockedText("session-incomplete", zh)).toBe("打不开这个会话（session-incomplete）");

        // 日志写不进去：快照照常交回，状态是 broken（写坏日志要伪造文件系统，这里只换掉快照里的状态）。
        const broken = new Proxy(client, {get(target, key, receiver) {
            if (key !== "snapshot") return Reflect.get(target, key, receiver);
            return async (input: {readonly sessionId: string}) => {
                const snapshot = await target.snapshot(input);
                return snapshot.ok ? {ok: true, value: {...snapshot.value, status: {...snapshot.value.status, state: "broken"}}} : snapshot;
            };
        }}) as SessionsClient;
        const b = control(broken, id);
        await until("停用", () => b.state.value.blocked === "log-broken");
        expect(b.state.value).toEqual({loading: false, value: "ask", writing: false, blocked: "log-broken"});
        expect(blockedText("log-broken", zh)).toBe("会话日志写不进去");
    });

    test("会话打不开时停用的原因是会话交来的码，不是订阅通道的 provider-error", async () => {
        const w = await world();
        const s = steered((await w.window("approval-control-incomplete")).client);
        // 只有会话头的会话：快照得 session-incomplete，订阅失败或以 provider-error 结束（sessions.test.ts 的输出 32）。
        const sessionId = "header-only-control";
        const directory = join(w.stateRoot, "agent", "sessions", sessionId);
        await mkdir(directory, {recursive: true});
        await writeFile(join(directory, "session.jsonl"), `${JSON.stringify({format: 1, id: sessionId, createdAt: 1, profile: PROFILE, questions: "user"})}\n`);
        const c = control(s.client, sessionId);
        await until("停用", () => c.state.value.blocked === "session-incomplete");
        // 订阅那边的失败也到了，停用的原因仍是会话的码。
        await until("订阅订不上或被结束", () => s.outcomes().length > 0);
        expect(c.state.value).toEqual({loading: false, value: null, writing: false, blocked: "session-incomplete"});
    });

    test("打开时：快照之后的变化在快照交回之前到，快照回来以后照样生效", async () => {
        const w = await world();
        const h = await started(w);
        const id = h.host.sessionId.value!;
        const s = steered((await w.window("ac-early-new")).client);
        const release = s.holdSnapshot(1, "after");
        const c = control(s.client, id);
        await until("服务端读完了快照", () => s.reached(1));
        h.host.act({type: "approval.set", mode: "yolo"});
        await until("帧先到了", () => hasModeChange(s.delivered(), "yolo"));
        expect(c.state.value.loading).toBe(true);
        release();
        await until("读完", () => !c.state.value.loading);
        expect(c.state.value).toEqual({loading: false, value: "yolo", writing: false, blocked: null});
    });

    test("打开时：快照之前的变化晚于快照到，不盖快照的值", async () => {
        const w = await world();
        const h = await started(w);
        const id = h.host.sessionId.value!;
        const s = steered((await w.window("ac-early-old")).client);
        const release = s.holdSnapshot(1, "before");
        const c = control(s.client, id);
        await until("快照还没发出", () => s.reached(1));
        h.host.act({type: "approval.set", mode: "yolo"});
        await until("第一条帧在快照之前到", () => hasModeChange(s.delivered(), "yolo"));
        s.holdFrames();
        h.host.act({type: "approval.set", mode: "ask"});
        await until("第二条帧攒着", () => hasModeChange(s.held(), "ask"));
        // 服务端这时才读快照：两次改动都在里面。先到的那条（seq 不大于快照的 head）不能把值改回 yolo。
        release();
        await until("读完", () => !c.state.value.loading);
        expect(c.state.value.value).toBe("ask");
        s.flushFrames();
        expect(c.state.value).toEqual({loading: false, value: "ask", writing: false, blocked: null});
    });

    test("回执与帧谁先到都对：帧先到时等回执，回执先到时等帧", async () => {
        const w = await world();
        const h = await started(w);
        const id = h.host.sessionId.value!;
        const s = steered((await w.window("ac-receipt")).client);
        const c = control(s.client, id);
        await until("读到", () => c.state.value.value === "ask");

        s.holdWrites();
        c.choose("yolo");
        await until("帧先到", () => hasModeChange(s.delivered(), "yolo"));
        expect(c.state.value).toMatchObject({value: "yolo", writing: true});
        s.releaseWrites();
        await until("回执到了就定", () => !c.state.value.writing);
        expect(c.state.value.value).toBe("yolo");

        s.holdFrames();
        c.choose("ask");
        await until("回执先到", () => s.writesAnswered() === 2);
        expect(c.state.value).toMatchObject({value: "ask", writing: true});
        s.flushFrames();
        await until("帧追上回执就定", () => !c.state.value.writing);
        expect(c.state.value.value).toBe("ask");
        expect(h.ctx().composer.approval?.value).toBe("ask");
    });

    test("自己那条事件被出站过滤滤掉：progress 追上回执的 seq 就定", async () => {
        const w = await world();
        const h = await started(w);
        const id = h.host.sessionId.value!;
        const s = steered((await w.window("ac-progress")).client);
        const c = control(s.client, id);
        await until("读到", () => c.state.value.value === "ask");
        s.holdFrames();
        c.choose("yolo");
        await until("回执到了", () => s.writesAnswered() === 1);
        await until("事件的帧到了", () => hasModeChange(s.held(), "yolo"));
        // 这一笔写下的事件都滤掉了：每条换成一个 progress，最后一个扫到这一笔的末尾。
        const through = Math.max(...s.held().flatMap((frame) => (frame.type === "log" ? [frame.item.kind === "event" ? frame.item.event.seq : frame.item.seq] : [])));
        s.dropFrames();
        expect(c.state.value).toMatchObject({value: "yolo", writing: true});
        s.inject({type: "progress", through});
        expect(c.state.value).toEqual({loading: false, value: "yolo", writing: false, blocked: null});
    });

    test("重连（onResync）后重取：断线期间的变化跟上", async () => {
        const w = await world();
        const h = await started(w);
        const id = h.host.sessionId.value!;
        const {client, window} = await w.window("ac-resync");
        const c = control(client, id);
        await until("读到", () => c.state.value.value === "ask");
        window.disconnect();
        h.host.act({type: "approval.set", mode: "yolo"});
        await until("会话里改了", async () => (await w.service.session(id).snapshot()).settings.approvalMode === "yolo");
        expect(c.state.value.value).toBe("ask");
        expect(await window.reconnect()).toMatchObject({ok: true});
        await until("重取后跟上", () => c.state.value.value === "yolo");
    });

    test("重连兜底（conversation.md 输出 49）：断线期间丢了清空的受理帧，重取读到空闲就清掉“停止并清空”的标记；之后别的窗口发起的清空不还话。运行中重连不清", async () => {
        const w = await world();
        const {client} = await w.window("ac-clearing-resync");
        const s = steered(client);
        // 订阅合同里的 onResync 回调，直接触发：真断线会让还没回包的 abort 失败，那条路的标记本来就收掉了，测不到兜底。
        const resync = (): void => s.followed().at(-1)!.options!.onResync!();
        const h = await harness(w, {remote: s.client});
        expect(await h.host.create(GATED_PROFILE)).not.toBeNull();
        const id = h.host.sessionId.value!;
        const words = [{text: "补充一句", delivery: "steer"}, {text: "稍后再发", delivery: "followup"}] as const;
        // 运行停在不听取消信号的工具里：清空要等放行才收口，重连时服务端一定还在“停止进行中”。
        const startRun = async (): Promise<NonNullable<typeof toolGate>> => {
            const hold = newToolGate();
            // 只写一条脚本：工具放行后运行是被停掉的，不会有第二次请求；多写的一条会留给下一次运行。
            endpoint.script({tools: [{tool: "gate"}]});
            h.host.act({type: "composer.submit", text: "开始", delivery: "prompt"});
            await hold.reached;
            for (const item of words) h.host.act({type: "composer.submit", text: item.text, delivery: item.delivery});
            await until("都排上", () => h.ctx().composer.queued.length === words.length);
            return hold;
        };

        // 点了清空、运行停在工具里时重连：服务端还在停止中，重取读到的不是空闲，标记留着，收口后话照常还回输入框。
        const first = await startRun();
        h.host.act({type: "composer.stop", clearQueue: true});
        // 同一条连接上按先后处理：这次快照回来时 `abort` 已在服务端受理。
        await client.snapshot({sessionId: id});
        const before = s.snapshotCount();
        resync();
        await until("重取读完（运行还在）", () => s.answered(before + 1) || undefined);
        expect(h.ctx().run.status).not.toBe("idle");
        first.release();
        await idle(h);
        await until("话回到输入框", () => h.ctx().composer.draft.text === "补充一句\n稍后再发");

        h.host.act({type: "composer.draftChanged", text: ""});
        // 再点一次清空，但收口批的帧全丢了，直到重连：标记没被受理帧收掉，重取读到空闲后清掉。
        const second = await startRun();
        s.holdFrames();
        h.host.act({type: "composer.stop", clearQueue: true});
        second.release();
        await until("服务端已收口", async () => (await w.service.session(id).snapshot()).status.state === "idle");
        s.dropFrames();
        const again = s.snapshotCount();
        resync();
        await until("重取读完（已空闲）", () => s.answered(again + 1) || undefined);
        await idle(h);

        // 标记已清：别的窗口发起的清空（直接在内核上）不再被当成本窗口点的，草稿不动。
        h.host.act({type: "composer.draftChanged", text: ""});
        const third = await startRun();
        const stopping = w.service.session(id).abort({commandId: crypto.randomUUID()});
        third.release();
        expect(await stopping).toMatchObject({ok: true, value: {aborted: true}});
        await idle(h);
        await until("列表清空", () => h.ctx().composer.queued.length === 0);
        expect(h.ctx().composer.draft.text).toBe("");
    }, 30_000);

    test("重取晚到的旧快照不盖帧带来的新值", async () => {
        const w = await world();
        const h = await started(w);
        const id = h.host.sessionId.value!;
        const {client, window} = await w.window("ac-stale-refresh");
        const s = steered(client);
        const c = control(s.client, id);
        await until("读到", () => c.state.value.value === "ask");
        const release = s.holdSnapshot(2, "after");
        window.disconnect();
        expect(await window.reconnect()).toMatchObject({ok: true});
        await until("重取的快照读完了", () => s.reached(2));
        h.host.act({type: "approval.set", mode: "yolo"});
        await until("帧带来新值", () => c.state.value.value === "yolo");
        release();
        await until("旧快照交回了", () => s.answered(2));
        expect(c.state.value).toEqual({loading: false, value: "yolo", writing: false, blocked: null});
    });

    test("接连两次重取只认后一次：先发的晚到，不把停用解除", async () => {
        const w = await world();
        const session = await stoppableSession(w);
        const {client, window} = await w.window("ac-last-refresh");
        const s = steered(client);
        const c = control(s.client, session.id);
        await until("读到", () => c.state.value.value === "ask");
        const release = s.holdSnapshot(2, "after");
        window.disconnect();
        expect(await window.reconnect()).toMatchObject({ok: true});
        await until("第一次重取读完了（还不是只读）", () => s.reached(2));
        await session.stop();
        await until("诊断帧带来的重取：停用", () => c.state.value.blocked === "unknown-profile");
        release();
        await until("先发的那次交回了", () => s.answered(2));
        expect(c.state.value.blocked).toBe("unknown-profile");
    });

    test("打开时的快照晚于重连后的重取交回：不盖重取的结果", async () => {
        const w = await world();
        const session = await stoppableSession(w);
        const {client, window} = await w.window("ac-startup-late");
        const s = steered(client);
        const release = s.holdSnapshot(1, "after");
        const c = control(s.client, session.id);
        await until("打开时的快照读完了（还不是只读）", () => s.reached(1));
        // 断线期间变成只读：诊断帧丢了，重连后的重取读到。
        window.disconnect();
        await session.stop();
        expect(await window.reconnect()).toMatchObject({ok: true});
        await until("重取：停用", () => c.state.value.blocked === "unknown-profile");
        release();
        await until("打开时的快照交回了", () => s.answered(1));
        expect(c.state.value).toEqual({loading: false, value: "ask", writing: false, blocked: "unknown-profile"});
    });

    test("打开时：快照在途时到了诊断帧，快照回来以后再取一次", async () => {
        const w = await world();
        const session = await stoppableSession(w);
        const s = steered((await w.window("ac-early-diagnostic")).client);
        const release = s.holdSnapshot(1, "after");
        const c = control(s.client, session.id);
        await until("打开时的快照读完了（还不是只读）", () => s.reached(1));
        await session.stop();
        await until("诊断帧先到了", () => s.delivered().some((frame) => frame.type === "diagnostic"));
        release();
        await until("再取一次：停用", () => c.state.value.blocked === "unknown-profile");
    });

    test("Profile 换回来（profileChanged）时重取，解除停用", async () => {
        const w = await world();
        const session = await stoppableSession(w);
        const {client} = await w.window("ac-profile-back");
        const c = control(client, session.id);
        await until("读到", () => c.state.value.value === "ask");
        await session.stop();
        await until("停用", () => c.state.value.blocked === "unknown-profile");
        const changed = await client.changeProfile({sessionId: session.id, commandId: crypto.randomUUID(), profile: PROFILE});
        expect(changed).toMatchObject({ok: true, value: {value: {changed: true}}});
        await until("解除停用", () => c.state.value.blocked === null);
        expect(c.state.value).toEqual({loading: false, value: "ask", writing: false, blocked: null});
    });

    test("运行中变成 broken 时停用；reset 帧让它重取，跟上丢掉的变化", async () => {
        const w = await world();
        const h = await started(w);
        const id = h.host.sessionId.value!;
        const s = steered((await w.window("ac-status-reset")).client);
        const c = control(s.client, id);
        await until("读到", () => c.state.value.value === "ask");

        s.holdFrames();
        h.host.act({type: "approval.set", mode: "yolo"});
        await until("帧攒着", () => hasModeChange(s.held(), "yolo"));
        s.dropFrames();
        expect(c.state.value.value).toBe("ask");
        const snapshot = await w.service.session(id).snapshot();
        s.inject({type: "reset", head: snapshot.head});
        await until("重取后跟上", () => c.state.value.value === "yolo");

        s.inject({type: "status", status: {state: "broken", code: "log-broken"}, afterSeq: snapshot.head});
        expect(c.state.value).toEqual({loading: false, value: "yolo", writing: false, blocked: "log-broken"});
    });

    test("已经读到值后重取失败：留着上一份、写诊断，下一次重取接上", async () => {
        const w = await world();
        const session = await stoppableSession(w);
        const {client, window} = await w.window("ac-refresh-fails");
        const s = steered(client);
        const diagnosed: string[] = [];
        const c = control(s.client, session.id, {diagnosed});
        await until("读到", () => c.state.value.value === "ask");
        s.failSnapshot(2, "timeout");
        await session.stop();
        await until("诊断帧带来的重取失败了", () => s.answered(2));
        expect(c.state.value).toEqual({loading: false, value: "ask", writing: false, blocked: null});
        expect(diagnosed).toEqual(["approval-control-refresh-failed"]);
        window.disconnect();
        expect(await window.reconnect()).toMatchObject({ok: true});
        await until("重连后的重取：停用", () => c.state.value.blocked === "unknown-profile");
    });

    test("订阅被结束：再订一次接着跟；又结束而且订不上时停用", async () => {
        const w = await world();
        const h = await started(w);
        const id = h.host.sessionId.value!;
        const s = steered((await w.window("ac-ended")).client);
        const c = control(s.client, id);
        await until("读到", () => c.state.value.value === "ask");
        s.end("provider-error");
        await until("再订了一次", () => s.followed().length === 2);
        expect(c.state.value).toEqual({loading: false, value: "ask", writing: false, blocked: null});
        h.host.act({type: "approval.set", mode: "yolo"});
        await until("经新的订阅跟上", () => c.state.value.value === "yolo");

        s.failSubscribe("unavailable");
        s.end("provider-error");
        await until("停用", () => c.state.value.blocked !== null);
        expect(c.state.value).toEqual({loading: false, value: "yolo", writing: false, blocked: "unavailable"});
    });

    test("订阅接连被结束、其间没有收到帧：不一直重订，停用", async () => {
        const w = await world();
        const h = await started(w);
        const id = h.host.sessionId.value!;
        const s = steered((await w.window("ac-ended-twice")).client);
        const c = control(s.client, id);
        await until("读到", () => c.state.value.value === "ask");
        s.end("provider-error");
        await until("再订了一次、快照也取了", () => s.followed().length === 2 && s.answered(2));
        s.end("provider-error");
        expect(c.state.value).toEqual({loading: false, value: "ask", writing: false, blocked: "provider-error"});
        expect(s.followed()).toHaveLength(2);
    });

    test("会话打不开时，订阅订不上或被结束，停用的原因仍是会话交来的码", async () => {
        const w = await world();
        const h = await started(w);
        const id = h.host.sessionId.value!;
        const {client} = await w.window("ac-corrupt-channel");
        // 快照换成日志损坏（同上面“会话打不开”那条），订阅照常是真的。
        const corrupt = new Proxy(client, {get(target, key, receiver) {
            if (key !== "snapshot") return Reflect.get(target, key, receiver);
            return async () => ({ok: false, code: "log-corrupt"});
        }}) as SessionsClient;
        const refused = steered(corrupt);
        refused.failSubscribe("provider-error");
        const c = control(refused.client, id);
        await until("订不上：停用", () => c.state.value.blocked !== null);
        expect(c.state.value.blocked).toBe("log-corrupt");

        const ended = steered(corrupt);
        const d = control(ended.client, id);
        await until("快照失败：停用", () => d.state.value.blocked === "log-corrupt");
        ended.end("provider-error");
        // 同一条链路上来回两次：控件若要再订，订阅与它之后的快照都已经交回了。
        expect((await client.snapshot({sessionId: id})).ok).toBe(true);
        expect((await client.snapshot({sessionId: id})).ok).toBe(true);
        expect(ended.followed()).toHaveLength(1);
        expect(d.state.value.blocked).toBe("log-corrupt");
    });

    test("dispose 取消订阅，之后的变化不再更新", async () => {
        const w = await world();
        const h = await started(w);
        const id = h.host.sessionId.value!;
        const s = steered((await w.window("ac-dispose")).client);
        const c = control(s.client, id);
        await until("读到", () => c.state.value.value === "ask");
        c.dispose();
        expect(s.followed().map((entry) => entry.released)).toEqual([true]);
        h.host.act({type: "approval.set", mode: "yolo"});
        await until("会话里改了", async () => (await w.service.session(id).snapshot()).settings.approvalMode === "yolo");
        expect(c.state.value.value).toBe("ask");
    });
});

describe("插件的斜杠命令（conversation.md 输出 69）", () => {
    /** 一个带几条命令的插件：交回说明、交回一句要发的话、拒绝、交回读不懂的效果。 */
    const slashPlugin: PluginDefinition = (() => {
        const contribution = agentExtension("test.slash.cmds");
        const extension = defineExtension({id: "test.slash.cmds", slashCommands: [
            {name: "done", description: {"zh-CN": "完成", "en-US": "Done"}, run: () => ({value: {kind: "notice", text: {kind: "text", key: "slash.done"}}})},
            {name: "ask", description: "问", run: () => ({value: {kind: "submit", text: "插件发的话"}})},
            {name: "nope", description: "拒绝", run: () => ({reject: {code: "no", text: "这次不行"}})},
            {name: "weird", description: "读不懂", run: () => ({value: {kind: "explode"}})},
        ]});
        return {id: "test.slash", entries: [defineEntry({id: "server", location: "server", activationEvents: [contribution.activationEvent], contributions: [contribution.contribution], activate: () => ({contributions: {"agent.extensions": {"test.slash.cmds": extension}}})})]};
    })();
    const noticeOf = (h: Harness) => h.ctx().composer.notice as {readonly key?: string; readonly ns?: string; readonly params?: Readonly<Record<string, unknown>>} | string | undefined;

    test("清单带插件命令；执行时清空输入框、说明正在执行，结果的说明换掉它：交回的说明补上插件的命名空间，拒绝显示命令给的文字，读不懂的效果按出错", async () => {
        const w = await world({}, undefined, [slashPlugin]);
        const h = await harness(w);
        expect(await h.host.create(PROFILE)).not.toBeNull();
        await until("清单", () => (h.ctx().interaction.slashCommands ?? []).length === 4 || undefined);
        // 按名字排（harness/runtime.md 输出 135）。
        expect(h.ctx().interaction.slashCommands!.map((item) => item.name)).toEqual(["ask", "done", "nope", "weird"]);
        expect(h.ctx().interaction.slashCommands![1]).toEqual({name: "done", description: {"zh-CN": "完成", "en-US": "Done"}});
        h.host.act({type: "composer.draftChanged", text: "/done"});
        h.host.act({type: "command.run", name: "done", argsText: ""});
        expect(noticeOf(h)).toMatchObject({key: "conversation.slash.running", params: {name: "done"}});
        expect(h.ctx().composer.draft.text).toBe("");
        await until("完成", () => (noticeOf(h) as {key?: string} | undefined)?.key === "slash.done" || undefined);
        expect(noticeOf(h)).toMatchObject({ns: "test.slash"});
        h.host.act({type: "command.run", name: "nope", argsText: ""});
        await until("拒绝", () => noticeOf(h) === "这次不行" || undefined);
        h.host.act({type: "command.run", name: "weird", argsText: ""});
        // 服务端核对出读不懂（或内核拦下）：说明结果没有显示，带命令名；不是“出错了”，也不说“已执行”（内核拦下时写入没有生效）。
        await until("读不懂", () => (noticeOf(h) as {key?: string} | undefined)?.key === "conversation.slash.invalidOutput" || undefined);
        expect(noticeOf(h)).toMatchObject({params: {name: "weird"}});
    });

    test("服务端放过的读不懂的效果（旧服务端、版本错开）浏览器兜底拦住：同一句说明，不记浏览器诊断，不发出文字也不打开会话；命令的写入要等运行结束时仍以读不懂为先；null 与合法效果不受影响", async () => {
        const w = await world({}, undefined, [slashPlugin]);
        const {client} = await w.window("sh-slash-fallback");
        const returned: Record<string, {value: unknown; written: "now" | "later" | "none"}> = {
            done: {value: {kind: "notice", text: 42}, written: "none"},
            ask: {value: {kind: "submit", text: ""}, written: "none"},
            nope: {value: {kind: "explode"}, written: "later"},
            weird: {value: null, written: "later"},
        };
        const calls: string[] = [];
        const lenient = new Proxy(client, {get(target, key, receiver) {
            if (key !== "runSlashCommand") return Reflect.get(target, key, receiver);
            return async (input: {name: string}) => {
                calls.push(input.name);
                return {ok: true, value: {value: returned[input.name], seq: 1, replayed: false}};
            };
        }}) as SessionsClient;
        const reported: string[] = [];
        const h = await harness(w, {remote: lenient, report: (code) => void reported.push(code)});
        expect(await h.host.create(PROFILE)).not.toBeNull();
        await until("清单", () => (h.ctx().interaction.slashCommands ?? []).length === 4 || undefined);
        const sessionBefore = h.host.sessionId.value;
        const keyOf = () => (noticeOf(h) as {key?: string} | undefined)?.key;
        for (const name of ["done", "ask", "nope"]) {
            h.host.act({type: "command.run", name, argsText: ""});
            await until(`${name} 读不懂`, () => keyOf() === "conversation.slash.invalidOutput" && calls.at(-1) === name || undefined);
            expect(noticeOf(h)).toMatchObject({params: {name}});
        }
        expect(h.host.sessionId.value).toBe(sessionBefore);
        expect(h.ctx().messages.filter((message) => message.kind === "user")).toEqual([]);
        expect(reported).toEqual([]);
        // 命令没有交回效果，写入要等运行结束才写：只说那句。
        h.host.act({type: "command.run", name: "weird", argsText: ""});
        await until("later", () => keyOf() === "conversation.slash.later" || undefined);
    });

    test("交回 submit 效果：那句话作为一条新消息发出，模型照常回复", async () => {
        const w = await world({}, undefined, [slashPlugin]);
        const h = await harness(w);
        expect(await h.host.create(PROFILE)).not.toBeNull();
        await until("清单", () => (h.ctx().interaction.slashCommands ?? []).length === 4 || undefined);
        endpoint.script("收到插件的话");
        h.host.act({type: "command.run", name: "ask", argsText: ""});
        await until("回复", () => assistants(h.ctx().messages).at(-1)?.text === "收到插件的话");
        const users = h.ctx().messages.filter((message) => message.kind === "user").map((message) => (message as {blocks: readonly {kind: string; text?: string}[]}).blocks.map((block) => block.text ?? "").join(""));
        expect(users).toContain("插件发的话");
    });

    test("运行中执行插件命令：说明运行中不能执行，不发出", async () => {
        const w = await world({}, undefined, [slashPlugin]);
        const h = await harness(w);
        expect(await h.host.create(PROFILE)).not.toBeNull();
        await until("清单", () => (h.ctx().interaction.slashCommands ?? []).length === 4 || undefined);
        endpoint.script({tool: "write", args: {path: "profile://一.md", content: "内容"}}, "好了");
        h.host.act({type: "composer.submit", text: "写", delivery: "prompt"});
        await until("等批准", () => h.ctx().run.status === "waiting" || undefined);
        h.host.act({type: "command.run", name: "done", argsText: ""});
        await until("运行中", () => (noticeOf(h) as {key?: string} | undefined)?.key === "conversation.slash.runBusy" || undefined);
    });

    test("结果未知：说明可以再执行，再执行同一条用同一个指令 id；表外的码：只读照通用的说明", async () => {
        const w = await world({}, undefined, [slashPlugin]);
        const outcomes: ({ok: false; code: string} | null)[] = [{ok: false, code: "unknown-outcome"}, null, {ok: false, code: "read-only"}];
        const seen: string[] = [];
        const {client} = await w.window("sh-slash-unknown");
        const gated = new Proxy(client, {get(target, key, receiver) {
            if (key !== "runSlashCommand") return Reflect.get(target, key, receiver);
            return async (input: {commandId: string; name: string}) => {
                if (input.name !== "done") return target.runSlashCommand(input as never);
                seen.push(input.commandId);
                return outcomes.shift() ?? target.runSlashCommand(input as never);
            };
        }}) as SessionsClient;
        const h = await harness(w, {remote: gated});
        expect(await h.host.create(PROFILE)).not.toBeNull();
        await until("清单", () => (h.ctx().interaction.slashCommands ?? []).length === 4 || undefined);
        h.host.act({type: "command.run", name: "done", argsText: ""});
        await until("结果未知", () => (noticeOf(h) as {key?: string} | undefined)?.key === "conversation.slash.outcomeUnknown" || undefined);
        h.host.act({type: "command.run", name: "done", argsText: ""});
        await until("完成", () => (noticeOf(h) as {key?: string} | undefined)?.key === "slash.done" || undefined);
        expect(seen[1]).toBe(seen[0]);
        h.host.act({type: "command.run", name: "done", argsText: ""});
        await until("只读", () => (noticeOf(h) as {key?: string} | undefined)?.key === "conversation.reject.readOnly" || undefined);
        expect(seen[2]).not.toBe(seen[1]);
    });

    test("清单重取期间改了草稿：这次回车作废，不发旧文字", async () => {
        const w = await world({}, undefined, [slashPlugin]);
        let hold: Promise<void> | null = null;
        let release = () => undefined as void;
        let fetched = 0;
        const {client} = await w.window("sh-slash-edit");
        const slow = new Proxy(client, {get(target, key, receiver) {
            if (key !== "snapshot") return Reflect.get(target, key, receiver);
            return async (input: {sessionId: string}) => {
                if (hold !== null) await hold;
                const result = await target.snapshot(input);
                fetched += 1;
                return result;
            };
        }}) as SessionsClient;
        const h = await harness(w, {remote: slow});
        expect(await h.host.create(PROFILE)).not.toBeNull();
        await until("清单", () => (h.ctx().interaction.slashCommands ?? []).length === 4 || undefined);
        hold = new Promise<void>((resolve) => {
            release = resolve;
        });
        const before = fetched;
        h.host.act({type: "composer.draftChanged", text: "/nosuch 旧的"});
        h.host.act({type: "composer.submit", text: "/nosuch 旧的", delivery: "prompt"});
        h.host.act({type: "composer.draftChanged", text: "新写的"});
        hold = null;
        release();
        await until("重取回来", () => fetched > before || undefined);
        // 之后照常发：只有这一句到了模型，旧文字没有发出。
        endpoint.script("收到新写的");
        h.host.act({type: "composer.submit", text: "新写的", delivery: "prompt"});
        await until("回复", () => assistants(h.ctx().messages).at(-1)?.text === "收到新写的");
        const users = h.ctx().messages.filter((message) => message.kind === "user").map((message) => (message as {blocks: readonly {text?: string}[]}).blocks.map((block) => block.text ?? "").join(""));
        expect(users).toEqual(["新写的"]);
    });

    test("清单可能旧：/名字 不在清单里先重取，重取后有就执行；还是没有就按普通文字发出", async () => {
        const w = await world({}, undefined, [slashPlugin]);
        let hide = true;
        const {client} = await w.window("sh-slash-stale");
        // 快照里的插件命令先藏起来，模拟窗口拿到的清单旧了。
        const stale = new Proxy(client, {get(target, key, receiver) {
            if (key !== "snapshot") return Reflect.get(target, key, receiver);
            return async (input: {sessionId: string}) => {
                const result = await target.snapshot(input);
                return result.ok && hide ? {...result, value: {...result.value, slashCommands: result.value.slashCommands.filter((item) => item.extension === null)}} : result;
            };
        }}) as SessionsClient;
        const h = await harness(w, {remote: stale});
        expect(await h.host.create(PROFILE)).not.toBeNull();
        await until("打开", () => h.ctx().availability.status === "ready" && h.ctx().interaction.commands?.includes("compact") === true || undefined);
        expect(h.ctx().interaction.slashCommands).toEqual([]);
        hide = false;
        h.host.act({type: "composer.submit", text: "/done", delivery: "prompt"});
        await until("重取后执行", () => (noticeOf(h) as {key?: string} | undefined)?.key === "slash.done" || undefined);
        endpoint.script("当成普通的话");
        h.host.act({type: "composer.submit", text: "/nosuch 你好", delivery: "prompt"});
        await until("按文字发出", () => assistants(h.ctx().messages).at(-1)?.text === "当成普通的话");
    });
});
