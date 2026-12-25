/**
 * `nbook.bots`（docs/specs/bots/bots.md、main-conversation.md）：真实服务端内核、真实 `nbook.agent` 与插件存储、经 JSON 编解码的远程链路，
 * 模型是本机的假端点（这里不发模型请求）。测试名里的编号是 bots.md（“bot”）与 main-conversation.md（“主对话”）的输出条目与验收场景。
 */

import {afterAll, afterEach, beforeAll, describe, expect, test} from "bun:test";
import {Database} from "bun:sqlite";
import {execFile} from "node:child_process";
import {chmod, cp, mkdir, open as openFile, readdir, readFile, rename, rm, symlink, writeFile} from "node:fs/promises";
import {dirname, join} from "node:path";
import {promisify} from "node:util";

import {HTTP_ROUTES_POINT} from "@notnotype/nb-host/http/contracts";
import {RouteTable, validateRouteContribution} from "@notnotype/nb-host/testing";
import {defineEntry} from "@notnotype/nb-runtime/plugins";
import {defineRemoteService} from "@notnotype/nb-runtime/remote";
import type {HostCapability} from "nbook/plugins/settings/testing/world";
import type {ActivationContext, PluginDefinition} from "@notnotype/nb-runtime/plugins";

import {createJsonlStore, defineProfile, optional} from "@notnotype/nb-harness/kernel";
import {IDLE_CLOSE_MS} from "@notnotype/nb-harness/kit/sessions";
import type {ModelRequest, Origin, SessionApi} from "@notnotype/nb-harness/kernel/contracts";
import {Fragment, History, Slot, System, Tag, Turn, User} from "@notnotype/nb-harness/prompt";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {definitionAt} from "nbook/manifest";
import {testTextPort} from "nbook/shared/testing/text-port";
import {boundText} from "nbook/shared/use-plugin-text";
import type {DisplayLocale} from "nbook/shared/localized-text";
import {fakeEndpoint, localModelSettings} from "nbook/plugins/agent/testing/endpoint";
import type {FakeEndpoint} from "nbook/plugins/agent/testing/endpoint";
import {agentWorld} from "nbook/plugins/agent/testing/world";
import type {AgentWorld} from "nbook/plugins/agent/testing/world";
import {storageBackendPlugin} from "nbook/plugins/storage/backend/plugin";
import {agentProfile, agentTool} from "nbook/plugins/agent/shared/points";
import {agentKey, MAIN_PROFILE, PROFILES_POINT, shownProfile} from "nbook/plugins/agent/shared/contracts";
import type {AgentProfileImplementation, AgentService} from "nbook/plugins/agent/shared/contracts";
import {ROOT_BATCH_MS} from "nbook/plugins/files/backend/mounted";
import {schemesFilesContract} from "nbook/plugins/files/shared/contracts";
import {agentSessionsContract} from "nbook/plugins/agent/shared/remote";
import type {RootsMessage} from "nbook/plugins/files/shared/contracts";
import {createPluginPackages, pluginPackagesKey} from "nbook/plugin-platform/backend/packages";
import {NEUROBOOK_PROFILE} from "nbook/plugin-platform-profile";

import {descriptor as stickersDescriptor} from "nbook/plugins/stickers/plugin";
import {stickersBackendPlugin} from "nbook/plugins/stickers/backend/plugin";
import {migrateStateRoot} from "nbook/server/state-migrations/runner";
import {filesUnder, FIXTURES, FIXTURE_SOURCES, RESIDUE_MOVED} from "nbook/server/state-migrations/testing/upgrade-fixtures";

import {createBot} from "./backend/create";
import {locateBuiltinBots} from "./backend/builtin-root";
import {BUSY_RETRY_MS, MainConversations} from "./backend/main";
import {HEALTH_DEBOUNCE_MS} from "./backend/health";
import {LIMIT_TIMEOUT_MS} from "./backend/memory";
import {memoryContract} from "./backend/memory-contract";
import {createBotsBackendPlugin} from "./backend/plugin";
import {withLegacyCompanion} from "./backend/testing/legacy-companion";
import type {BotRecord, BotStore} from "./backend/store";
import {descriptor} from "./plugin";
import type zhCN from "./locales/zh-CN.json";
import {BOTS_PLUGIN, botsContract, COMPANION_PROFILE, DEFAULT_PRESET, GENERAL_PRESET, GENERAL_PROFILE, MEMORY_EXTENSION, MEMORY_LIMIT_EXTENSION, presetAvatarUrl} from "./shared/contracts";
import type {BotItem} from "./shared/contracts";
import {orderContacts} from "nbook/plugins/agent/web/contact-order";
import {gatedProvider} from "nbook/plugins/agent/web/owner-providers";

import {createOwnerProvider} from "./web/plugin";
import {createSideChats} from "./web/side-chats";
import {createBotsStore} from "./web/store";
import {botsCatalogs} from "./web/text";
import {BOTS_TEXT_NAMESPACE} from "./shared/text";

const execFileAsync = promisify(execFile);

let root = "";
let counter = 0;
let endpoint: FakeEndpoint;
const worlds: AgentWorld[] = [];
beforeAll(async () => {
    root = await createTestTmpRoot("neuro-book-bots", "bots");
    endpoint = fakeEndpoint();
});
afterEach(async () => {
    endpoint.reset();
    for (const world of worlds.splice(0)) await world.close();
});
afterAll(async () => {
    endpoint.stop();
    if (root !== "") await rm(root, {recursive: true, force: true});
});

/** 开头是 PNG 的文件头：头像路由按开头的字节判类型。 */
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
/** 开头是 WebP 的文件头（RIFF 容器）。 */
const WEBP = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 7]);

const BUILTIN = locateBuiltinBots();
if (BUILTIN === null) throw new Error("the builtin bots directory is missing from the source tree");

/** 请求里某个槽的文字（没有为 null）。 */
const slotText = (request: ModelRequest, name: string): string | null => {
    const blocks = [...request.system, ...request.messages.flatMap((message) => message.content)].filter((block) => block.origin.kind === "slot" && block.origin.name === name);
    return blocks.length === 0 ? null : blocks.map((block) => (block as {text?: string}).text ?? "").join("");
};

/** 旧布局夹具里 lyra 的常驻记忆文件。 */
const LEGACY_MEMORY = "---\nalwaysLoad: true\n---\n旧版记忆：唯一标记 legacy-memory-9c1d";

const useBots = (context: ActivationContext) => context.remote.use(botsContract);
type BotsClient = ReturnType<typeof useBots>;
const sideOf = (bots: BotsClient) => createSideChats({bots, report: () => undefined, signal: new AbortController().signal});

/** 起一个世界，交回它与一个窗口里的 `nbook.bots/bots` 客户端。`path` 相同就是同一个状态根（重启）。 */
/**
 * `extra`：另装的插件；`capabilities`：另给的宿主能力（例如插件包查询）；`settings`：另加的用户设置（例如权限规则）；`backend`：改写
 * `createBotsBackendPlugin(locate)` 交回的插件（例如换成旧版本的岗位 Profile 写日志）。
 */
async function open(path: string, locate: () => string | null = () => BUILTIN, extra: {readonly plugins?: PluginDefinition[]; readonly capabilities?: HostCapability[]; readonly settings?: Readonly<Record<string, unknown>>; readonly backend?: (plugin: PluginDefinition) => PluginDefinition} = {}): Promise<{readonly w: AgentWorld; readonly client: BotsClient; readonly bots: string}> {
    const backend = createBotsBackendPlugin(locate);
    const w = await agentWorld(path, {plugins: [storageBackendPlugin, definitionAt("server", descriptor, extra.backend?.(backend) ?? backend), ...(extra.plugins ?? [])], userSettings: {...localModelSettings(endpoint.baseUrl), ...(extra.settings ?? {})}, ...(extra.capabilities === undefined ? {} : {capabilities: extra.capabilities})});
    worlds.push(w);
    return {w, client: await clientIn(w), bots: join(w.stateRoot, "bots")};
}

/**
 * 把 `createBotsBackendPlugin(...)` 交回的插件里两个岗位 Profile 声明的 `starters` 去掉（`open` 的 `backend` 参数）；实现与别的声明原样。
 * 给“起手式不进提示词”的用例造“同一个岗位、少了起手式声明”的世界，与带声明的世界比发给模型的请求。
 */
function withoutStarters(plugin: PluginDefinition): PluginDefinition {
    return {
        ...plugin,
        entries: plugin.entries.map((entry) => ({
            ...entry,
            contributions: (entry.contributions ?? []).map((contribution) => {
                if (contribution.capability !== PROFILES_POINT || (contribution.id !== COMPANION_PROFILE && contribution.id !== GENERAL_PROFILE)) return contribution;
                const {starters: _removed, ...rest} = contribution.declaration as Record<string, unknown>;
                return {...contribution, declaration: rest};
            }),
        })),
    };
}

/** 在世界 `w` 里再开一个窗口，交回它的 `nbook.bots/bots` 客户端。 */
async function clientIn(w: AgentWorld): Promise<BotsClient> {
    return useBots(await windowIn(w));
}

/** 在世界 `w` 里再开一个窗口，交回它的激活上下文（按用户的身份经远程调别的服务）。 */
async function windowIn(w: AgentWorld): Promise<ActivationContext> {
    let captured: ActivationContext | null = null;
    counter += 1;
    const page: PluginDefinition = {id: `test.bots-page-${String(counter)}`, entries: [defineEntry({id: "browser", location: "browser", activationEvents: ["onStartup"], activate: (context) => {
        captured = context;
        return {};
    }})]};
    await w.settings.window(`bots-${String(counter)}`, [page], {bound: false});
    if (captured === null) throw new Error("the test page did not activate");
    return captured as ActivationContext;
}

/** 接收 `http.routes` 的宿主替身：真实的路由表，按插件 id 取 `nbook.bots` 交出的路由，请求不经端口直接交给它。 */
function httpRoutes() {
    const routes = new RouteTable();
    const plugin: PluginDefinition = {id: "test.http", contributionPoints: [{id: HTTP_ROUTES_POINT, implementation: "required", validate: validateRouteContribution}], entries: [defineEntry({id: "server", location: "server", activationEvents: ["onStartup"], receives: [HTTP_ROUTES_POINT], activate: () => ({receivers: {[HTTP_ROUTES_POINT]: routes.receiver()}})})]};
    const request = async (path: string, init: RequestInit = {}): Promise<Response> => {
        const handle = routes.lookup(descriptor.id);
        if (handle === null) throw new Error("nbook.bots has not mounted its routes");
        const response = await handle.implementation().fetch(new Request(`http://127.0.0.1${path}`, init), {registerEventStream: () => undefined});
        return new Response(await response.arrayBuffer(), {status: response.status, headers: response.headers});
    };
    return {plugin, request};
}

/** 关掉世界（从 afterEach 的名单里拿掉）。 */
async function close(w: AgentWorld): Promise<void> {
    worlds.splice(worlds.indexOf(w), 1);
    await w.close();
}

const fresh = (): string => join(root, `w${String((counter += 1))}`);
const events = (w: AgentWorld, event: string) => w.settings.diagnostics("hub").query({}).records.filter((record) => record.event === event);

function ok<T>(result: {readonly ok: boolean; readonly value?: T; readonly code?: string}): T {
    if (!result.ok) throw new Error(`remote call failed: ${JSON.stringify(result)}`);
    return result.value as T;
}

async function locked(w: AgentWorld, id: string): Promise<boolean> {
    const store = createJsonlStore({root: join(w.stateRoot, "agent", "sessions")});
    const opened = await store.open(id);
    if (!opened.ok) return opened.code === "session-busy";
    await store.close(opened.value);
    return false;
}

/** 一份内置资源的副本：测试在上面改文件（换一版人设、拿掉头像），不动源码里的。 */
async function builtinCopy(change?: (directory: string) => Promise<void>): Promise<string> {
    const directory = join(fresh(), "builtin");
    await cp(BUILTIN!, directory, {recursive: true});
    await change?.(directory);
    return directory;
}

/** 关着世界时把 lyra 的记录里的 Profile 改成 `profile`（bot 记录不经远程改 Profile）。 */
function rebind(path: string, profile: string): void {
    const database = new Database(join(path, "state", "storage", "user.sqlite"));
    const row = database.query("SELECT value FROM records WHERE owner = 'nbook.bots' AND key = 'bots'").get() as {value: string};
    database.query("UPDATE records SET value = ?1 WHERE owner = 'nbook.bots' AND key = 'bots'").run(row.value.replace(`"profile":"${COMPANION_PROFILE}"`, `"profile":"${profile}"`));
    database.close();
}

describe("bot 与主对话", () => {
    test("bot 验收 1、主对话验收 1：全新的状态根建出 lyra，主对话 none；ensureMain 建出有归属的 bot-lyra 并持有，并发同一个 id、不进会话列表；重启不再建、不覆盖人设，后台重新持有并记打开耗时", async () => {
        const path = fresh();
        const first = await open(path);
        await waitUntil("建出 lyra", async () => ok(await first.client.list({})).length === 1);
        expect(ok(await first.client.list({}))).toEqual([{id: "lyra", name: "星璃", main: {state: "none"}, unread: null, latestSeq: 0, seenSeq: 0, last: null, avatar: {version: expect.any(String), custom: false}, profile: "nbook.bots.companion", pinnedAt: null, health: {personaChanged: false, memory: []}, chats: {count: 0, unreadOthers: 0, waiting: 0, dispatched: {running: 0, waiting: 0}}}]);
        // 没有记忆种子也建空的 memory/（bot 输出 5、验收 1）。
        expect((await readdir(join(first.bots, "lyra"))).sort()).toEqual([".created.json", "avatar.webp", "memory", "persona.md"]);
        expect(await readdir(join(first.bots, "lyra", "memory"))).toEqual([]);
        expect(events(first.w, "bots.main-opened")).toEqual([]);
        // 建 bot 不需要模型；记录只有这五个字段（模型、推理档、审批模式不另存）。
        expect(endpoint.requests).toEqual([]);
        const database = new Database(join(path, "state", "storage", "user.sqlite"), {readonly: true});
        const row = database.query("SELECT version, value FROM records WHERE owner = 'nbook.bots' AND key = 'bots'").get() as {version: number; value: string};
        database.close();
        expect(row.version).toBe(1);
        expect(JSON.parse(row.value)).toEqual({bots: [{id: "lyra", name: "星璃", preset: DEFAULT_PRESET, profile: COMPANION_PROFILE, createdAt: expect.any(Number)}]});

        const [a, b] = await Promise.all([first.client.ensureMain({botId: "lyra"}), first.client.ensureMain({botId: "lyra"})]);
        expect([ok(a), ok(b)]).toEqual([{sessionId: "bot-lyra"}, {sessionId: "bot-lyra"}]);
        expect(ok(await first.client.list({}))[0]?.main).toEqual({state: "held"});
        expect(await first.w.service.header("bot-lyra")).toMatchObject({ok: true, value: {owner: {plugin: "nbook.bots", id: "lyra"}, profile: COMPANION_PROFILE}});
        const listed = await first.w.service.list({archived: undefined, background: undefined});
        expect(listed.ok && listed.value.map((entry) => entry.id)).not.toContain("bot-lyra");
        // 刚建出来的会话本来就开着：不记打开耗时。
        expect(events(first.w, "bots.main-opened")).toEqual([]);
        // 持有期间不空闲关闭；有归属的会话不改写历史（主对话验收 3 的后一半）。
        first.w.settings.clock.advance(60_000);
        expect(await locked(first.w, "bot-lyra")).toBe(true);
        const {client: sessions} = await first.w.window("s");
        expect(await sessions.rewind({sessionId: "bot-lyra", commandId: "r-1", to: null})).toMatchObject({ok: false, code: "owned-session"});
        expect(await first.client.ensureMain({botId: "nope"})).toMatchObject({ok: false, code: "unknown-bot"});

        await writeFile(join(first.bots, "lyra", "persona.md"), "用户改过的人设");
        await close(first.w);
        const second = await open(path);
        await waitUntil("后台重新持有", async () => ok(await second.client.list({}))[0]?.main.state === "held");
        expect(ok(await second.client.list({})).map((bot) => bot.id)).toEqual(["lyra"]);
        expect(await readFile(join(second.bots, "lyra", "persona.md"), "utf8")).toBe("用户改过的人设");
        const opened = events(second.w, "bots.main-opened");
        expect(opened).toHaveLength(1);
        expect(opened[0]?.data).toMatchObject({bot: "lyra", session: "bot-lyra", events: expect.any(Number), ms: expect.any(Number)});
        expect(await locked(second.w, "bot-lyra")).toBe(true);
        // 后台任务开始时岗位 Profile 已能解析：重新持有的主对话不是只读。
        expect((await second.w.service.session("bot-lyra").snapshot()).readOnly).toBeNull();
    });

    test("主对话输出 1、10、验收 7（入口激活失败）：主对话的 Profile 取自 bot 记录；之后那个 Profile 的入口激活失败（目录里 ok、解析不到）：后台持有后记 unavailable{unknown-profile}、放掉持有，不记打开；紧接着两次 ensureMain 复用还开着的会话，都得 bot-unavailable，未读与最后一句不变，botsChanged 没推过 held 与 opening", async () => {
        const PROFILE = "test.botprofile.writer";
        const declared = agentProfile(PROFILE, {name: "写手", description: "测试用", tools: {required: [], optional: []}});
        const profiles: PluginDefinition = {id: "test.botprofile", entries: [defineEntry({id: "server", location: "server", activationEvents: [declared.activationEvent], contributions: [declared.contribution], activate: () => ({contributions: {"agent.profiles": {[PROFILE]: defineProfile({id: PROFILE, version: "1", name: "写手", description: "测试用", system: "你是写手。"})}}})})]};
        const path = fresh();
        const first = await open(path, () => BUILTIN, {plugins: [profiles]});
        await waitUntil("建出 lyra", async () => ok(await first.client.list({})).length === 1);
        await close(first.w);
        rebind(path, PROFILE);

        const second = await open(path, () => BUILTIN, {plugins: [profiles]});
        await waitUntil("读到记录", async () => ok(await second.client.list({})).length === 1);
        ok(await second.client.ensureMain({botId: "lyra"}));
        expect(await second.w.service.header("bot-lyra")).toMatchObject({ok: true, value: {profile: PROFILE}});
        await close(second.w);

        // 同一份声明（目录里是 ok），入口这次激活失败：内核解析不到这个 Profile，打开的会话只读。
        const broken: PluginDefinition = {id: "test.botprofile", entries: [defineEntry({id: "server", location: "server", activationEvents: [declared.activationEvent], contributions: [declared.contribution], activate: () => {
            throw new Error("入口激活失败");
        }})]};
        const third = await open(path, () => BUILTIN, {plugins: [broken]});
        await waitUntil("后台判出不可用", async () => ok(await third.client.list({}))[0]?.main.state === "unavailable");
        expect(third.w.service.profiles().find((profile) => profile.key === PROFILE)?.status).toBe("ok");
        const unavailable = {code: "unknown-profile", profile: PROFILE} as const;
        const before = ok(await third.client.list({}))[0];
        expect(before?.main).toEqual({state: "unavailable", ...unavailable});
        expect(events(third.w, "bots.main-opened")).toEqual([]);
        // 放掉了持有，但还没到空闲关闭：会话仍开着，下面两次 ensureMain 复用它。
        expect(await locked(third.w, "bot-lyra")).toBe(true);

        const pushed: unknown[] = [];
        const subscribed = await third.client.events.botsChanged.subscribe({}, (payload) => pushed.push(payload));
        if (!subscribed.ok) throw new Error(subscribed.code);
        for (let round = 0; round < 2; round += 1) {
            expect(await third.client.ensureMain({botId: "lyra"})).toMatchObject({ok: false, code: "bot-unavailable", detail: unavailable});
        }
        expect(ok(await third.client.list({}))[0]).toEqual(before);
        const states = pushed.flatMap((payload) => (payload as BotItem[]).map((bot) => bot.main.state));
        expect(states).not.toContain("held");
        expect(states).not.toContain("opening");
        expect(events(third.w, "bots.main-opened")).toEqual([]);
        subscribed.value.release();
    });

    test("主对话输出 5、10、验收 7（用户级 Profile）：Profile 还没有时 unavailable、不建；放进文件回到 none，ensureMain 建出并持有，人设与常驻记忆在请求里；changeProfile 得 owned-session；删掉文件放掉持有、未读不变、空闲后关闭；放回文件重新持有、不是只读", async () => {
        const WRITER = "user.writer";
        const source = `import {defineProfile} from "@notnotype/nb-plugin-sdk/agent";\nexport default defineProfile({id: "${WRITER}", version: "1", name: "我的写手", description: "测试用", system: "你是我的写手。"});\n`;
        const path = fresh();
        const first = await open(path);
        await waitUntil("建出 lyra", async () => ok(await first.client.list({})).length === 1);
        await close(first.w);
        rebind(path, WRITER);

        const {w, client, bots} = await open(path);
        const item = async () => ok(await client.list({}))[0];
        const unavailable = {code: "unknown-profile", profile: WRITER} as const;
        await waitUntil("判出不可用", async () => (await item())?.main.state === "unavailable");
        expect((await item())?.main).toEqual({state: "unavailable", ...unavailable});
        expect(events(w, "bots.main-opened")).toEqual([]);
        expect(await w.service.header("bot-lyra")).toMatchObject({ok: false, code: "session-not-found"});
        expect(await client.ensureMain({botId: "lyra"})).toMatchObject({ok: false, code: "bot-unavailable", detail: unavailable});
        expect(await w.service.header("bot-lyra")).toMatchObject({ok: false, code: "session-not-found"});

        // 写进 Profile 的文件：不调 ensureMain，目录变化之后状态回到 none（还没有主对话）。
        await writeFile(join(bots, "lyra", "memory", "INDEX.md"), "---\nalwaysLoad: true\n---\n常驻的索引\n");
        const file = join(w.stateRoot, "user", "profiles", "writer.profile.tsx");
        await mkdir(dirname(file), {recursive: true});
        await writeFile(file, source);
        await waitUntil("回到 none", async () => (await item())?.main.state === "none");
        expect(ok(await client.ensureMain({botId: "lyra"}))).toEqual({sessionId: "bot-lyra"});
        expect((await item())?.main).toEqual({state: "held"});
        expect(await w.service.header("bot-lyra")).toMatchObject({ok: true, value: {profile: WRITER, owner: {plugin: "nbook.bots", id: "lyra"}}});
        const main = w.service.session("bot-lyra");
        endpoint.script("第一句回复");
        const sent = await main.send({commandId: crypto.randomUUID(), input: {text: "你好"}});
        if (!sent.ok || sent.value.runId === null) throw new Error(JSON.stringify(sent));
        await main.waitRun(sent.value.runId);
        // 用户级 Profile 没有模板：缺省布局把人设与常驻记忆摆进系统块（memory.md 输出 5）。
        const system = endpoint.requests.at(-1)?.system ?? "";
        expect(system).toContain("忆星书庭");
        expect(system).toContain("常驻的索引");

        // 主对话不换 Profile：远程与服务端视图上的 changeProfile 都得 owned-session，日志不变。
        const log = join(w.stateRoot, "agent", "sessions", "bot-lyra", "session.jsonl");
        // 第一轮之后内核另写自动标题：等它写下再比字节。
        await waitUntil("自动标题写下", async () => (await readFile(log, "utf8")).includes("\"setGeneratedMeta\""));
        const bytes = await readFile(log);
        const {client: sessions} = await w.window("s");
        expect(await sessions.changeProfile({sessionId: "bot-lyra", commandId: crypto.randomUUID(), profile: MAIN_PROFILE})).toMatchObject({ok: false, code: "owned-session"});
        expect(await main.changeProfile({commandId: crypto.randomUUID(), profile: MAIN_PROFILE})).toMatchObject({ok: false, code: "owned-session"});
        expect(await readFile(log)).toEqual(bytes);

        await waitUntil("一条未读", async () => (await item())?.unread === 1);
        const before = (await item())!;
        expect(before.last?.text).toBe("第一句回复");

        // 删掉文件：状态变成 unavailable、持有放掉，未读与最后一句不变，空闲 30 秒后会话关闭。
        await rm(file);
        await waitUntil("删掉后不可用", async () => (await item())?.main.state === "unavailable");
        expect(await item()).toEqual({...before, main: {state: "unavailable", ...unavailable}});
        w.settings.clock.advance(IDLE_CLOSE_MS);
        await waitUntil("空闲后关闭", async () => !(await locked(w, "bot-lyra")));
        expect(await item()).toEqual({...before, main: {state: "unavailable", ...unavailable}});

        // 放回文件：重新持有，快照不是只读。
        await writeFile(file, source);
        await waitUntil("重新持有", async () => (await item())?.main.state === "held");
        expect(await locked(w, "bot-lyra")).toBe(true);
        expect((await main.snapshot()).readOnly).toBeNull();
        await waitUntil("重新数完", async () => (await item())?.unread === 1);
    });

    test("主对话输出 10、验收 7（运行缺工具）：岗位 Profile 把 foreground 工具列为必需：目录 ok、主对话 held；发一句后运行得 tools-missing，状态变成 unavailable{profile-unavailable}、持有放掉", async () => {
        const PROFILE = "test.botfront.writer";
        const FRONT = "test.botfront-tools.front";
        const required = {required: [FRONT], optional: []};
        const declared = agentProfile(PROFILE, {name: "写手", description: "测试用", tools: required});
        const profiles: PluginDefinition = {id: "test.botfront", entries: [defineEntry({id: "server", location: "server", activationEvents: [declared.activationEvent], contributions: [declared.contribution], activate: () => ({contributions: {"agent.profiles": {[PROFILE]: defineProfile({id: PROFILE, version: "1", name: "写手", description: "测试用", system: "你是写手。", tools: required})}}})})]};
        // 声明为 foreground 的工具：只有浏览器里的会话拿得到，bot 的主对话（服务端）拿不到（agent/contributions.md）。
        const front = agentTool(FRONT, {description: FRONT, parameters: {type: "object"}, version: "1", effect: "read", foreground: true});
        const tools: PluginDefinition = {id: "test.botfront-tools", entries: [defineEntry({id: "server", location: "server", activationEvents: [front.activationEvent], contributions: [front.contribution], activate: () => ({contributions: {"agent.tools": {[FRONT]: {create: async () => ({execute: async () => "x"})}}}})})]};
        const path = fresh();
        const first = await open(path, () => BUILTIN, {plugins: [profiles, tools]});
        await waitUntil("建出 lyra", async () => ok(await first.client.list({})).length === 1);
        await close(first.w);
        rebind(path, PROFILE);

        const {w, client} = await open(path, () => BUILTIN, {plugins: [profiles, tools]});
        await waitUntil("读到记录", async () => ok(await client.list({})).length === 1);
        expect(w.service.profiles().find((profile) => profile.key === PROFILE)?.status).toBe("ok");
        ok(await client.ensureMain({botId: "lyra"}));
        expect(ok(await client.list({}))[0]?.main).toEqual({state: "held"});

        const main = w.service.session("bot-lyra");
        const sent = await main.send({commandId: crypto.randomUUID(), input: {text: "你好"}});
        if (!sent.ok || sent.value.runId === null) throw new Error(JSON.stringify(sent));
        await main.waitRun(sent.value.runId);
        await waitUntil("运行缺工具后不可用", async () => ok(await client.list({}))[0]?.main.state === "unavailable");
        expect(ok(await client.list({}))[0]?.main).toEqual({state: "unavailable", code: "profile-unavailable", profile: PROFILE, problem: {code: "tools-missing"}});
        w.settings.clock.advance(IDLE_CLOSE_MS);
        await waitUntil("持有放掉、空闲后关闭", async () => !(await locked(w, "bot-lyra")));
    });

    test("主对话输出 10（持有后先判，真实会话表与内核）：先订阅帧、再读快照；快照读完、交回之前到的 unknown-profile 诊断帧不漏，判过之后重判成 unavailable、放掉持有", async () => {
        // 先在带 nbook.bots 的世界里建出有归属的 bot-lyra（用户级 Profile），再在不带 nbook.bots 的世界里用 MainConversations 直接持有它：
        // nbook.bots 自己的后台任务会先持有，测试就没法把帧卡在读快照的途中。门面是真实的 nbook.agent，只把 snapshot 包一层控制先后。
        const WRITER = "user.writer";
        const source = `import {defineProfile} from "@notnotype/nb-plugin-sdk/agent";\nexport default defineProfile({id: "${WRITER}", version: "1", name: "我的写手", description: "测试用", system: "你是我的写手。"});\n`;
        const path = fresh();
        const first = await open(path);
        await waitUntil("建出 lyra", async () => ok(await first.client.list({})).length === 1);
        await close(first.w);
        rebind(path, WRITER);
        const file = join(path, "state", "user", "profiles", "writer.profile.tsx");
        await mkdir(dirname(file), {recursive: true});
        await writeFile(file, source);
        const second = await open(path);
        await waitUntil("建出主对话", async () => (await second.client.ensureMain({botId: "lyra"})).ok);
        await close(second.w);

        const w = await agentWorld(path, {plugins: [storageBackendPlugin], userSettings: localModelSettings(endpoint.baseUrl)});
        worlds.push(w);
        await waitUntil("目录里有用户级 Profile", () => w.service.profiles().some((profile) => profile.key === WRITER && profile.status === "ok"));
        // 第一次读快照：真实快照读完之后、交回之前删掉 Profile 的文件，等内核把会话转成只读、发出诊断帧，再交回读到的那份（可写的）快照。
        let withdraw = true;
        const agent: AgentService = {...w.service, session: (id, view) => {
            const real = w.service.session(id, view);
            const snapshot = async (): Promise<Awaited<ReturnType<SessionApi["snapshot"]>>> => {
                const read = await real.snapshot();
                if (withdraw) {
                    withdraw = false;
                    let seen = false;
                    const stop = w.service.session(id).subscribe((frame) => {
                        if (frame.type === "diagnostic" && frame.diagnostic.code === "unknown-profile") seen = true;
                    });
                    await rm(file);
                    await waitUntil("诊断帧到了", () => seen);
                    stop();
                }
                return read;
            };
            return new Proxy(real, {get: (target, key) => (key === "snapshot" ? snapshot : Reflect.get(target, key))});
        }};
        const released: string[] = [];
        const main = new MainConversations({agent, clock: w.settings.clock, changed: () => undefined, report: () => undefined, released: (bot) => released.push(bot.id)});
        const bot: BotRecord = {id: "lyra", name: "星璃", preset: DEFAULT_PRESET, profile: WRITER, createdAt: 1};
        expect(await main.ensure(bot, {create: false})).toEqual({ok: true, sessionId: "bot-lyra"});
        await waitUntil("帧触发的重判判出不可用", () => main.state("lyra").state === "unavailable");
        expect(main.state("lyra")).toEqual({state: "unavailable", code: "unknown-profile", profile: WRITER});
        expect(released).toEqual(["lyra"]);
        expect((await w.service.session("bot-lyra").snapshot()).readOnly).toEqual({code: "unknown-profile"});
        await main.stop();
    });

    test("bot 输出 5：改名之后、写记录之前退出的现场补写记录、不再复制；暂存目录有凭据或空的删掉，别的不动", async () => {
        const path = fresh();
        const bots = join(path, "state", "bots");
        await mkdir(bots, {recursive: true});
        // 用真实的建 bot 步骤留下现场：记录写不下（进程在这一步之前退出）。
        const versionOne = await builtinCopy(async (directory) => writeFile(join(directory, "lyra", "persona.md"), "第一版人设"));
        const crashing = {add: () => Promise.reject(new Error("进程退出"))} as unknown as BotStore;
        const preset = {id: DEFAULT_PRESET, plugin: "nbook.bots", declaration: {name: "星璃", avatar: "lyra/avatar.webp", profile: COMPANION_PROFILE, persona: "lyra/persona.md"}, persona: join(versionOne, "lyra", "persona.md"), avatar: join(versionOne, "lyra", "avatar.webp"), memorySeed: null};
        await expect(createBot({root: bots, store: crashing, report: () => undefined}, preset, "lyra", 1)).rejects.toThrow("进程退出");
        expect(await readdir(bots)).toEqual(["lyra"]);
        await mkdir(join(bots, ".staging-receipt"));
        await writeFile(join(bots, ".staging-receipt", ".created.json"), "{}");
        await mkdir(join(bots, ".staging-empty"));
        await mkdir(join(bots, ".staging-other"));
        await writeFile(join(bots, ".staging-other", "notes.txt"), "不是我们的");

        const {w, client} = await open(path, () => BUILTIN);
        await waitUntil("补写记录", async () => ok(await client.list({})).length === 1);
        expect(ok(await client.list({})).map((bot) => [bot.id, bot.name])).toEqual([["lyra", "星璃"]]);
        expect(await readFile(join(bots, "lyra", "persona.md"), "utf8")).toBe("第一版人设");
        expect((await readdir(bots)).sort()).toEqual([".staging-other", "lyra"]);
        expect(events(w, "bots.directory-unknown")).toEqual([]);
    });

    test("bot 输出 5：bot 目录在、记录不在、又没有读得懂且对得上的凭据：不登记、不覆盖、写 bots.directory-unknown", async () => {
        const path = fresh();
        const bots = join(path, "state", "bots");
        await mkdir(join(bots, "lyra"), {recursive: true});
        await writeFile(join(bots, "lyra", "persona.md"), "别人的东西");
        // 凭据读不懂、凭据里的 bot id 对不上目录名：同样不登记。
        await mkdir(join(bots, "nova"));
        await writeFile(join(bots, "nova", ".created.json"), "{不是 JSON");
        await mkdir(join(bots, "vega"));
        await writeFile(join(bots, "vega", ".created.json"), JSON.stringify({format: 1, botId: "other", record: {id: "other", name: "别的", preset: DEFAULT_PRESET, profile: COMPANION_PROFILE, createdAt: 1}}));
        const {w, client} = await open(path);
        await waitUntil("有诊断", () => events(w, "bots.directory-unknown").length === 3);
        expect(events(w, "bots.directory-unknown").map((record) => (record.data as {bot: string}).bot).sort()).toEqual(["lyra", "nova", "vega"]);
        await waitUntil("建 bot 也不覆盖", () => events(w, "bots.create-failed").length === 1);
        expect(ok(await client.list({}))).toEqual([]);
        expect(await readFile(join(bots, "lyra", "persona.md"), "utf8")).toBe("别人的东西");
    });

    test("bot 输出 5：预设带记忆种子时，建出的 bot 目录里 memory/ 是种子的副本", async () => {
        const seeded = await builtinCopy(async (directory) => {
            await mkdir(join(directory, "seed", "notes"), {recursive: true});
            await writeFile(join(directory, "seed", "notes", "first.md"), "第一条记忆");
        });
        const bots = join(fresh(), "bots");
        let added: unknown = null;
        const store = {add: async (bot: unknown) => {
            added = bot;
            return {ok: true, bots: [bot]};
        }} as unknown as BotStore;
        const preset = {id: "test.seed", plugin: "test", declaration: {name: "种子", avatar: "lyra/avatar.webp", profile: COMPANION_PROFILE, persona: "lyra/persona.md", memorySeed: "seed"}, persona: join(seeded, "lyra", "persona.md"), avatar: join(seeded, "lyra", "avatar.webp"), memorySeed: join(seeded, "seed")};
        expect(await createBot({root: bots, store, report: () => undefined}, preset, "seed-bot", 3)).toMatchObject({ok: true});
        expect(await readFile(join(bots, "seed-bot", "memory", "notes", "first.md"), "utf8")).toBe("第一条记忆");
        expect(added).toEqual({id: "seed-bot", name: "种子", preset: "test.seed", profile: COMPANION_PROFILE, createdAt: 3});
    });

    test("bot 输出 1、验收 2：第三方插件的预设经插件包查询找文件：合法的可用，人设是越出插件包的链接的不可用、写诊断，缺省 bot 照常建", async () => {
        const root = join(fresh(), "example.botpack", "1.0.0");
        await mkdir(join(root, "presets"), {recursive: true});
        await cp(join(BUILTIN!, "lyra", "avatar.webp"), join(root, "presets", "avatar.webp"));
        await writeFile(join(root, "presets", "persona.md"), "第三方的人设");
        await writeFile(join(root, "..", "outside.md"), "包外的文件");
        await symlink(join(root, "..", "outside.md"), join(root, "presets", "escape.md"));
        const packages = createPluginPackages([{id: "example.botpack", version: "1.0.0", root, digest: "test", manifest: {}}], NEUROBOOK_PROFILE.format);
        const third: PluginDefinition = {id: "example.botpack", entries: [], contributions: [
            {capability: "bots.presets", id: "example.botpack.good", declaration: {name: "合法", avatar: "presets/avatar.webp", profile: COMPANION_PROFILE, persona: "presets/persona.md"}},
            {capability: "bots.presets", id: "example.botpack.escape", declaration: {name: "越界", avatar: "presets/avatar.webp", profile: COMPANION_PROFILE, persona: "presets/escape.md"}},
        ]};
        const {w, client} = await open(fresh(), () => BUILTIN, {plugins: [third], capabilities: [{id: "host.plugin-packages", key: pluginPackagesKey, create: () => packages}]});
        await waitUntil("建出 lyra", async () => ok(await client.list({})).length === 1);
        await waitUntil("越界的有诊断", () => events(w, "bots.preset-invalid").length === 1);
        expect(events(w, "bots.preset-invalid")[0]?.data).toMatchObject({plugin: "example.botpack", preset: "example.botpack.escape"});
    });

    test("bot 验收 8、memory 验收 7：状态根是旧布局（bot 目录在 user/bots，含改过的人设与记忆、一个墓碑、一个 avatar-user.png 目录残留）：迁移 0001 之后起真实插件，list 有 lyra，bots://lyra/persona.md 与记忆读得到且逐字节不变，头像路由 200，墓碑不进 list 也不挂 bots://，user/bots 不在、插件没在旧位置建空容器；ensureMain 之后人设槽与记忆槽读到搬来的内容", async () => {
        const path = fresh();
        const state = join(path, "state");
        // 用真实插件造出这些数据（缺省 bot、第二个 bot 与它的墓碑），再把容器整个挪回旧位置，就是 v0.19.2 留下的布局。
        const first = await open(path);
        await waitUntil("建出 lyra", async () => ok(await first.client.list({})).length === 1);
        const second = ok(await first.client.create({preset: DEFAULT_PRESET, name: "星璃"})).botId;
        ok(await first.client.remove({botId: second}));
        await close(first.w);
        await mkdir(join(state, "user"), {recursive: true});
        await rename(join(state, "bots"), join(state, "user", "bots"));
        const legacy = join(state, "user", "bots");
        await writeFile(join(legacy, "lyra", "persona.md"), "旧版人设：唯一标记 legacy-persona-7f3a");
        await mkdir(join(legacy, "lyra", "memory"), {recursive: true});
        // 常驻的记忆文件（frontmatter 写了 alwaysLoad）才会进主对话的记忆槽。
        await writeFile(join(legacy, "lyra", "memory", "old.md"), LEGACY_MEMORY);
        await mkdir(join(legacy, "lyra", "avatar-user.png"));
        await writeFile(join(legacy, "lyra", "avatar-user.png", "kept.txt"), "目录残留里的文件");
        const before = {
            avatar: await readFile(join(legacy, "lyra", "avatar.webp")),
            tombstone: (await readdir(join(legacy, `.removed-${second}`))).sort(),
        };

        const migrated = await migrateStateRoot({stateRoot: state, version: "9.9.9", report: () => undefined});
        expect(migrated).toMatchObject({ok: true, applied: expect.arrayContaining(["0001-bots-out-of-user"])});

        const http = httpRoutes();
        const {w, client, bots} = await open(path, undefined, {plugins: [http.plugin]});
        await waitUntil("读到记录", async () => ok(await client.list({})).length === 1);
        expect(ok(await client.list({})).map((bot) => bot.id)).toEqual(["lyra"]);
        const files = (await w.window(`legacy-${String((counter += 1))}`)).remote.use(schemesFilesContract);
        const persona = await files.read({scheme: "bots", path: "lyra/persona.md"});
        expect(persona.ok && persona.value.text).toBe("旧版人设：唯一标记 legacy-persona-7f3a");
        const memory = await files.read({scheme: "bots", path: "lyra/memory/old.md"});
        expect(memory.ok && memory.value.text).toBe(LEGACY_MEMORY);
        const avatar = await http.request("/avatar/lyra");
        expect(avatar.status).toBe(200);
        expect(new Uint8Array(await avatar.arrayBuffer())).toEqual(new Uint8Array(before.avatar));
        // 墓碑仍是墓碑：不进 list、不挂 bots://，内容原样随目录搬过来。
        expect((await http.request(`/avatar/${second}`)).status).toBe(404);
        const mounted = await files.list({scheme: "bots", path: ""});
        expect(mounted.ok && mounted.value.entries.map((entry) => entry.name)).toEqual(["lyra"]);
        expect((await readdir(join(bots, `.removed-${second}`))).sort()).toEqual(before.tombstone);
        expect(await readdir(join(bots, "lyra", "avatar-user-png.moved"))).toEqual(["kept.txt"]);
        // 旧位置：迁移搬走了、插件也没在那里建一个空的容器。
        expect(await readdir(join(state, "user"))).not.toContain("bots");
        // 主对话建立时两个槽读到搬过来的人设与常驻记忆（memory 验收 7）。
        ok(await client.ensureMain({botId: "lyra"}));
        const request = (await w.service.session("bot-lyra").preview()).request;
        expect(slotText(request, "persona")).toContain("legacy-persona-7f3a");
        expect(slotText(request, "memory")).toContain("legacy-memory-9c1d");
    });

    for (const source of FIXTURE_SOURCES) {
        test(`bot 验收 8、memory 验收 7（上一版夹具 ${source}，没有 SQLite 记录）：迁移 0001 之后起真实插件，缺省 bot 由创建凭据补上记录，list 只有 lyra，人设与记忆逐字节是夹具里的，头像路由 200，墓碑不进 list 也不挂头像，残留目录已改名`, async () => {
            const path = fresh();
            const state = join(path, "state");
            await cp(join(FIXTURES, source, "user"), join(state, "user"), {recursive: true});
            const fixture = await filesUnder(join(FIXTURES, source, "user", "bots"));
            const tombstones = [...new Set([...fixture.keys()].filter((name) => name.startsWith(".removed-")).map((name) => name.split("/")[0]!))];
            const text = (name: string): string => fixture.get(name)?.toString("utf8") ?? "";

            expect(await migrateStateRoot({stateRoot: state, version: "9.9.9", report: () => undefined})).toMatchObject({ok: true, applied: expect.arrayContaining(["0001-bots-out-of-user"])});
            const http = httpRoutes();
            const {w, client, bots} = await open(path, undefined, {plugins: [http.plugin]});
            await waitUntil("记录补上", async () => ok(await client.list({})).length === 1);
            expect(ok(await client.list({})).map((bot) => bot.id)).toEqual(["lyra"]);
            const files = (await w.window(`fixture-${String((counter += 1))}`)).remote.use(schemesFilesContract);
            const persona = await files.read({scheme: "bots", path: "lyra/persona.md"});
            expect(persona.ok && persona.value.text).toBe(text("lyra/persona.md"));
            const memory = await files.read({scheme: "bots", path: "lyra/memory/legacy-note.md"});
            expect(memory.ok && memory.value.text).toBe(text("lyra/memory/legacy-note.md"));
            const avatar = await http.request("/avatar/lyra");
            expect(avatar.status).toBe(200);
            expect(Buffer.from(await avatar.arrayBuffer()).equals(fixture.get("lyra/avatar.webp")!)).toBe(true);
            // 墓碑仍是墓碑：目录原样在、不进 list、没有头像。
            for (const tombstone of tombstones) {
                expect((await http.request(`/avatar/${tombstone.slice(".removed-".length)}`)).status).toBe(404);
                expect((await readdir(join(bots, tombstone))).length).toBeGreaterThan(0);
            }
            expect(tombstones.length).toBe(source === "pre-t27-master" ? 1 : 0);
            expect(await readdir(join(bots, "lyra", RESIDUE_MOVED))).toEqual(["leftover.txt"]);
            expect(await readdir(join(state, "user"))).not.toContain("bots");
        });
    }

    test("bot 输出 6：记录读不懂（版本不认识）时不当成没有 bot：不建新的、写 bots.record-unreadable", async () => {
        const path = fresh();
        const first = await open(path);
        await waitUntil("建出 lyra", async () => ok(await first.client.list({})).length === 1);
        await close(first.w);
        const database = new Database(join(path, "state", "storage", "user.sqlite"));
        database.query("UPDATE records SET version = 2 WHERE owner = 'nbook.bots' AND key = 'bots'").run();
        database.close();
        const {w, client} = await open(path);
        await waitUntil("有诊断", () => events(w, "bots.record-unreadable").length === 1);
        expect(ok(await client.list({}))).toEqual([]);
        expect(await client.ensureMain({botId: "lyra"})).toMatchObject({ok: false, code: "unknown-bot"});
        expect(await readdir(join(path, "state", "bots"))).toEqual(["lyra"]);
    });

    test("bot 输出 5、6：记录里的 bot id 不合规则（合法的 JSON）：整份按读不懂处理，不登记、不建主对话，原数据不改写", async () => {
        const path = fresh();
        const first = await open(path);
        await waitUntil("建出 lyra", async () => ok(await first.client.list({})).length === 1);
        await close(first.w);
        const file = join(path, "state", "storage", "user.sqlite");
        const database = new Database(file);
        const row = database.query("SELECT value FROM records WHERE owner = 'nbook.bots' AND key = 'bots'").get() as {value: string};
        const changed = row.value.replace('"id":"lyra"', '"id":"LYRA"');
        expect(changed).not.toBe(row.value);
        database.query("UPDATE records SET value = ?1 WHERE owner = 'nbook.bots' AND key = 'bots'").run(changed);
        database.close();
        const {w, client} = await open(path);
        await waitUntil("有诊断", () => events(w, "bots.record-unreadable").length === 1);
        expect(ok(await client.list({}))).toEqual([]);
        expect(await client.ensureMain({botId: "LYRA"})).toMatchObject({ok: false, code: "unknown-bot"});
        expect(await w.service.header("bot-LYRA")).toMatchObject({ok: false, code: "session-not-found"});
        await close(w);
        const after = new Database(file);
        expect((after.query("SELECT value FROM records WHERE owner = 'nbook.bots' AND key = 'bots'").get() as {value: string}).value).toBe(changed);
        after.close();
    });

    test("bot 输出 4、验收 1：缺省预设的头像不在了：已有的 bot 照常持有主对话；没有 bot 时不建、写 bots.default-preset-missing", async () => {
        const path = fresh();
        const first = await open(path);
        await waitUntil("建出 lyra", async () => ok(await first.client.list({})).length === 1);
        ok(await first.client.ensureMain({botId: "lyra"}));
        await close(first.w);
        const broken = await builtinCopy(async (directory) => rm(join(directory, "lyra", "avatar.webp")));
        const second = await open(path, () => broken);
        await waitUntil("照常持有", async () => ok(await second.client.list({}))[0]?.main.state === "held");
        expect(events(second.w, "bots.preset-invalid").map((record) => record.data)).toEqual([expect.objectContaining({plugin: "nbook.bots", preset: DEFAULT_PRESET})]);

        const empty = await open(fresh(), () => broken);
        await waitUntil("没有建", () => events(empty.w, "bots.default-preset-missing").length === 1);
        expect(ok(await empty.client.list({}))).toEqual([]);
        // 安装里没有内置资源目录时同样不建。
        const missing = await open(fresh(), () => null);
        await waitUntil("没有建", () => events(missing.w, "bots.default-preset-missing").length === 1);
    });

    test("主对话验收 2：会话库里已有 id 为 bot-lyra、不归它的会话（带没收口的运行）：后台任务与 ensureMain 都得 owner-mismatch，那个会话的日志字节不变", async () => {
        const path = fresh();
        const first = await open(path);
        await waitUntil("建出 lyra", async () => ok(await first.client.list({})).length === 1);
        const created = await first.w.service.create({profile: COMPANION_PROFILE, id: "bot-lyra"});
        if (!created.ok) throw new Error(created.code);
        const hold = endpoint.hold();
        const sent = await created.value.send({commandId: "c-1", input: {text: "在吗"}});
        if (!sent.ok) throw new Error(sent.code);
        await hold.arrived;
        const log = join(path, "state", "agent", "sessions", "bot-lyra", "session.jsonl");
        const crashed = await readFile(log);
        hold.release();
        await close(first.w);
        await writeFile(log, crashed);

        const second = await open(path);
        await waitUntil("后台任务得 owner-mismatch", async () => ok(await second.client.list({}))[0]?.main.state === "failed");
        expect(ok(await second.client.list({}))[0]?.main).toEqual({state: "failed", code: "owner-mismatch"});
        expect(await second.client.ensureMain({botId: "lyra"})).toMatchObject({ok: false, code: "owner-mismatch"});
        expect(await readFile(log)).toEqual(crashed);
        expect(await locked(second.w, "bot-lyra")).toBe(false);
    });

    test("主对话输出 9、验收 6：主对话只有会话头时后台持有记 failed{session-incomplete}，ensureMain 补成完整的会话并持有；会话头里的 Profile 与 bot 记录不同时 ensureMain 得 session-incomplete、文件字节不变", async () => {
        const path = fresh();
        const first = await open(path);
        await waitUntil("建出 lyra", async () => ok(await first.client.list({})).length === 1);
        ok(await first.client.ensureMain({botId: "lyra"}));
        await close(first.w);
        // 退回旧版建会话崩在会话头之后的样子：日志只剩第一行。
        const log = join(path, "state", "agent", "sessions", "bot-lyra", "session.jsonl");
        const headerLine = `${(await readFile(log, "utf8")).split("\n")[0]!}\n`;
        await writeFile(log, headerLine);

        const second = await open(path);
        await waitUntil("后台持有记 failed", async () => ok(await second.client.list({}))[0]?.main.state === "failed");
        expect(ok(await second.client.list({}))[0]?.main).toEqual({state: "failed", code: "session-incomplete"});
        expect(ok(await second.client.ensureMain({botId: "lyra"}))).toEqual({sessionId: "bot-lyra"});
        expect(ok(await second.client.list({}))[0]?.main).toEqual({state: "held"});
        expect((await second.w.service.session("bot-lyra").path()).map((event) => event.type)).toContain("sessionCreated");
        await close(second.w);

        // 会话头里的 Profile 改成别的：bot 记录补不上它。
        const edited = headerLine.replace(`"profile":"${COMPANION_PROFILE}"`, `"profile":"test.bots.other"`);
        expect(edited).not.toBe(headerLine);
        await writeFile(log, edited);
        const third = await open(path);
        await waitUntil("后台持有记 failed", async () => ok(await third.client.list({}))[0]?.main.state === "failed");
        expect(await third.client.ensureMain({botId: "lyra"})).toMatchObject({ok: false, code: "session-incomplete"});
        expect(ok(await third.client.list({}))[0]?.main).toEqual({state: "failed", code: "session-incomplete"});
        expect(await readFile(log, "utf8")).toBe(edited);
        expect(await locked(third.w, "bot-lyra")).toBe(false);
    });

    test("bot 输出 7：合同是版本 8，按版本 7 调用得 version-changed", async () => {
        const {w} = await open(fresh());
        let captured: ActivationContext | null = null;
        const page: PluginDefinition = {id: "test.bots-old-page", entries: [defineEntry({id: "browser", location: "browser", activationEvents: ["onStartup"], activate: (context) => {
            captured = context;
            return {};
        }})]};
        await w.settings.window("bots-old", [page], {bound: false});
        // 版本 8 比 7 多了几场聊天的方法、list 项的 chats：旧窗口按自己那份合同整个得 version-changed。
        const old = (captured as ActivationContext | null)!.remote.use(defineRemoteService({...botsContract, version: 7}));
        expect(botsContract.version).toBe(8);
        expect(await old.list({})).toMatchObject({ok: false, code: "version-changed"});
    });

    test("主对话输出 2：主对话被别处持有时记 failed{session-busy}，每 5 秒重试，放开之后持有", async () => {
        const path = fresh();
        const first = await open(path);
        await waitUntil("建出 lyra", async () => ok(await first.client.list({})).length === 1);
        ok(await first.client.ensureMain({botId: "lyra"}));
        await close(first.w);
        const other = createJsonlStore({root: join(path, "state", "agent", "sessions")});
        const held = await other.open("bot-lyra");
        if (!held.ok) throw new Error(held.code);
        const second = await open(path);
        await waitUntil("记 session-busy", async () => ok(await second.client.list({}))[0]?.main.state === "failed");
        expect(ok(await second.client.list({}))[0]?.main).toEqual({state: "failed", code: "session-busy"});
        await other.close(held.value);
        second.w.settings.clock.advance(BUSY_RETRY_MS - 1);
        expect(ok(await second.client.list({}))[0]?.main.state).toBe("failed");
        second.w.settings.clock.advance(1);
        await waitUntil("重试后持有", async () => ok(await second.client.list({}))[0]?.main.state === "held");
    });

    test("bot 输出 3：岗位 Profile 有主创的工具、Agent 模式与可派的子代理：在主对话里真调 switch_mode 与 agent_spawn 都得合法结果；提示词不把没有主项目的对话引向 project://", async () => {
        const {w, client} = await open(fresh());
        await waitUntil("建出 lyra", async () => ok(await client.list({})).length === 1);
        ok(await client.ensureMain({botId: "lyra"}));
        const main = w.service.session("bot-lyra");
        endpoint.script({tool: "switch_mode", args: {mode: "normal"}}, "好");
        const sent = await main.send({commandId: "m-1", input: {text: "现在什么模式"}});
        if (!sent.ok || sent.value.runId === null) throw new Error(JSON.stringify(sent));
        await main.waitRun(sent.value.runId);
        const results = (await main.path()).filter((event) => event.type === "toolResult").map((event) => event.data as {text: string; code?: string});
        expect(results).toEqual([expect.objectContaining({text: "已经是 normal 模式。"})]);
        const companion = w.service.profiles().find((profile) => profile.key === COMPANION_PROFILE);
        expect(companion).toMatchObject({status: "ok", name: "星璃"});
        expect(companion?.hidden ?? false).toBe(false);
        // 岗位声明（bots.md 输出 3“身份与声明”）：可派与推荐的子代理、Skill 白名单、表情包白名单都是岗位自己定的，设置页与请求照它走。
        expect(companion?.agents).toEqual({allowed: ["nbook.agent.adhoc"], recommended: ["nbook.agent.adhoc"]});
        expect(companion?.skills).toEqual({allowed: "all"});
        expect(companion?.stickers).toEqual({allowed: ["builtin.lyra"]});
        const system = endpoint.requests.at(-1)?.system ?? "";
        expect(system).toContain("projects://<短名>/");
        // 人设由 nbook.bots.memory 的 persona 槽交、岗位 Profile 的模板摆进系统块（memory.md 输出 5）。
        expect(system).toContain("忆星书庭");
        expect(system).not.toContain("书的文件在 project://");

        endpoint.scriptFor("先读一遍", "读完了");
        endpoint.script({tool: "agent_spawn", args: {profile: "nbook.agent.adhoc", prompt: "先读一遍", initial: {role: "设定核对员"}}}, "好");
        const spawning = await main.send({commandId: "m-2", input: {text: "派一个去读"}});
        if (!spawning.ok || spawning.value.runId === null) throw new Error(JSON.stringify(spawning));
        await main.waitRun(spawning.value.runId);
        const spawned = (await main.path()).filter((event) => event.type === "toolResult").map((event) => event.data as {tool: string; code?: string; status: string}).filter((data) => data.tool === "nbook.agent.spawn");
        expect(spawned).toEqual([expect.objectContaining({status: "ok"})]);
        expect(spawned[0]?.code).toBeUndefined();
    });

    test("主对话的未读：持有后数出计数消息，调工具的中间回复不算；markSeen 截到最新、只进不退；重启后照样数出来；最后一句话跟着最新的计数消息，都看过之后重启从日志尾部取回", async () => {
        const path = fresh();
        const first = await open(path);
        await waitUntil("建出 lyra", async () => ok(await first.client.list({})).length === 1);
        ok(await first.client.ensureMain({botId: "lyra"}));
        const item = async (w = first) => ok(await w.client.list({}))[0];
        await waitUntil("数完", async () => (await item())?.unread === 0);
        const main = first.w.service.session("bot-lyra");
        const say = async (text: string): Promise<void> => {
            const sent = await main.send({commandId: crypto.randomUUID(), input: {text}});
            if (!sent.ok || sent.value.runId === null) throw new Error(JSON.stringify(sent));
            await main.waitRun(sent.value.runId);
        };
        endpoint.script({tool: "switch_mode", args: {mode: "normal"}}, "第一句回复");
        await say("你好");
        await waitUntil("一条未读", async () => (await item())?.unread === 1);
        expect((await item())?.last).toEqual({text: "第一句回复", at: expect.any(Number)});
        endpoint.script("第二句回复");
        await say("再说一句");
        await waitUntil("两条未读", async () => (await item())?.unread === 2);
        const before = (await item())!;
        expect(before.latestSeq).toBeGreaterThan(before.seenSeq);

        // 交得比最新还大：截到最新的计数消息；交小的不退回去。
        expect(ok(await first.client.markSeen({botId: "lyra", through: 1_000_000}))).toEqual({seenSeq: before.latestSeq});
        expect(await item()).toMatchObject({unread: 0, seenSeq: before.latestSeq, latestSeq: before.latestSeq});
        expect(ok(await first.client.markSeen({botId: "lyra", through: 0}))).toEqual({seenSeq: before.latestSeq});
        endpoint.script("第三句回复");
        await say("还有");
        await waitUntil("新的一条未读", async () => (await item())?.unread === 1);
        expect((await item())?.last?.text).toBe("第三句回复");
        expect(await first.client.markSeen({botId: "nope", through: 1})).toMatchObject({ok: false, code: "unknown-bot"});

        await close(first.w);
        const second = await open(path);
        await waitUntil("重启后数出来", async () => (await item(second))?.unread === 1);
        expect((await item(second))?.seenSeq).toBe(before.latestSeq);
        // 补数读到的“看到”之后那段里的最后一条。
        expect((await item(second))?.last?.text).toBe("第三句回复");
        ok(await second.client.markSeen({botId: "lyra", through: 1_000_000}));
        await close(second.w);
        const third = await open(path);
        await waitUntil("都看过之后重启", async () => (await item(third))?.unread === 0);
        // “看到”之后没有计数消息：从日志尾部取回。
        expect((await item(third))?.last?.text).toBe("第三句回复");
    });

    test("bot 输出 7：botsChanged 推出持有状态的变化", async () => {
        const {client} = await open(fresh());
        await waitUntil("建出 lyra", async () => ok(await client.list({})).length === 1);
        const pushed: unknown[] = [];
        const subscribed = await client.events.botsChanged.subscribe({}, (payload) => pushed.push(payload));
        if (!subscribed.ok) throw new Error(subscribed.code);
        ok(await client.ensureMain({botId: "lyra"}));
        await waitUntil("推到 held", () => pushed.some((payload) => JSON.stringify(payload).includes("\"held\"")));
        expect(pushed.at(-1)).toEqual([expect.objectContaining({id: "lyra", name: "星璃", main: {state: "held"}})]);
        subscribed.value.release();
    });
});

describe("新建与删除 bot（bots.md 输出 20–23、25、验收 5）", () => {
    const subscribed = async (client: BotsClient): Promise<{readonly pushed: BotItem[][]; readonly release: () => void}> => {
        const pushed: BotItem[][] = [];
        const result = await client.events.botsChanged.subscribe({}, (payload) => pushed.push(payload));
        if (!result.ok) throw new Error(result.code);
        return {pushed, release: () => result.value.release()};
    };
    const rootNames = async (w: AgentWorld): Promise<string[]> => {
        const files = (await w.window(`roots-${String((counter += 1))}`)).remote.use(schemesFilesContract);
        const listed = await files.list({scheme: "bots", path: ""});
        if (!listed.ok) throw new Error(listed.code);
        return listed.value.entries.map((entry) => entry.name);
    };

    test("输出 20：presets 列出可用的内置预设（星璃在前、助手其次）；预设头像路由按开头的字节给图，带安全头、no-cache 与 ETag，同一个 ETag 回 304，跨站 403，不是可用预设 404", async () => {
        const http = httpRoutes();
        const {client} = await open(fresh(), undefined, {plugins: [http.plugin]});
        await waitUntil("建出 lyra", async () => ok(await client.list({})).length === 1);
        expect(ok(await client.presets({}))).toEqual([{id: DEFAULT_PRESET, name: "星璃", plugin: "nbook.bots"}, {id: GENERAL_PRESET, name: "助手", plugin: "nbook.bots"}]);
        // 浏览器拼的地址（去掉宿主加在插件路由前面的 `/api/<插件 id>`）到得了这条路由。
        const image = await http.request(presetAvatarUrl(DEFAULT_PRESET).slice(`/api/${BOTS_PLUGIN}`.length));
        expect(image.status).toBe(200);
        expect(image.headers.get("content-type")).toBe("image/webp");
        expect(image.headers.get("content-security-policy")).toBe("sandbox");
        expect(image.headers.get("x-content-type-options")).toBe("nosniff");
        expect(image.headers.get("cache-control")).toBe("no-cache");
        expect(new Uint8Array(await image.arrayBuffer())).toEqual(new Uint8Array(await readFile(join(BUILTIN!, "lyra", "avatar.webp"))));
        const etag = image.headers.get("etag")!;
        expect((await http.request(`/preset-avatar/${DEFAULT_PRESET}`, {headers: {"if-none-match": etag}})).status).toBe(304);
        expect((await http.request(`/preset-avatar/${DEFAULT_PRESET}`, {headers: {"sec-fetch-site": "cross-site"}})).status).toBe(403);
        // 助手的头像同样按开头的字节给图，内容就是内置文件。
        const general = await http.request(presetAvatarUrl(GENERAL_PRESET).slice(`/api/${BOTS_PLUGIN}`.length));
        expect(general.status).toBe(200);
        expect(general.headers.get("content-type")).toBe("image/webp");
        expect(new Uint8Array(await general.arrayBuffer())).toEqual(new Uint8Array(await readFile(join(BUILTIN!, "general", "avatar.webp"))));
        expect((await http.request("/preset-avatar/nbook.bots.nope")).status).toBe(404);
    });

    test("验收 5（新建）、输出 21、22、25：已有主对话 bot-lyra-2 与目录 lyra-3 时并发新建两次得 lyra-4、lyra-5，名字可以重名；交回时 list 末尾已有、推送已出、bots:// 列得出；主对话是 none；失败码；重启后照旧", async () => {
        const path = fresh();
        const {w, client, bots} = await open(path);
        await waitUntil("建出 lyra", async () => ok(await client.list({})).length === 1);
        const session = await w.service.create({profile: COMPANION_PROFILE, id: "bot-lyra-2"});
        if (!session.ok) throw new Error(session.code);
        await mkdir(join(bots, "lyra-3"));
        const {pushed, release} = await subscribed(client);

        const answered: string[][] = [];
        const created = await Promise.all(["星璃", " 星璃 "].map(async (name) => {
            const result = await client.create({preset: DEFAULT_PRESET, name});
            answered.push((pushed.at(-1) ?? []).map((item) => item.id));
            return ok(result).botId;
        }));
        expect(created.sort()).toEqual(["lyra-4", "lyra-5"]);
        // 每个回执到的时候，推送里已经有它。
        expect(answered).toEqual([["lyra", "lyra-4"], ["lyra", "lyra-4", "lyra-5"]]);
        const items = ok(await client.list({}));
        expect(items.map((item) => [item.id, item.name, item.main, item.profile])).toEqual([
            ["lyra", "星璃", expect.anything(), COMPANION_PROFILE],
            ["lyra-4", "星璃", {state: "none"}, COMPANION_PROFILE],
            ["lyra-5", "星璃", {state: "none"}, COMPANION_PROFILE],
        ]);
        expect(items[1]?.avatar.version).toBe(items[0]!.avatar.version);
        expect((await readdir(join(bots, "lyra-4"))).sort()).toEqual([".created.json", "avatar.webp", "memory", "persona.md"]);
        expect(await rootNames(w)).toEqual(expect.arrayContaining(["lyra", "lyra-4", "lyra-5"]));
        // 新 bot 没有接手已有的主对话 bot-lyra-2。
        expect(await client.ensureMain({botId: "lyra-4"})).toEqual({ok: true, value: {sessionId: "bot-lyra-4"}});

        expect(await client.create({preset: "nbook.bots.nope", name: "星璃"})).toMatchObject({ok: false, code: "unknown-preset"});
        const invalid = await client.create({preset: DEFAULT_PRESET, name: "两行\n名字"});
        expect(invalid).toMatchObject({ok: false, code: "invalid-name", detail: {problem: "control"}});
        expect(await client.create({preset: DEFAULT_PRESET, name: "字".repeat(1001)})).toMatchObject({ok: false, code: "invalid-input"});
        expect(ok(await client.list({})).map((item) => item.id)).toEqual(["lyra", "lyra-4", "lyra-5"]);
        release();

        await close(w);
        const again = await open(path);
        await waitUntil("读到记录", async () => ok(await again.client.list({})).length === 3);
        expect(ok(await again.client.list({})).map((item) => [item.id, item.name])).toEqual([["lyra", "星璃"], ["lyra-4", "星璃"], ["lyra-5", "星璃"]]);
    });

    test("输出 21：预设的岗位 Profile 这时不能用也照样建出：create 交回成功、list 末尾有它；ensureMain 得 bot-unavailable，主对话记不可用", async () => {
        const pack = join(fresh(), "example.botpack", "1.0.0");
        await mkdir(join(pack, "presets"), {recursive: true});
        await cp(join(BUILTIN!, "lyra", "avatar.webp"), join(pack, "presets", "avatar.webp"));
        await writeFile(join(pack, "presets", "persona.md"), "第三方的人设");
        const packages = createPluginPackages([{id: "example.botpack", version: "1.0.0", root: pack, digest: "test", manifest: {}}], NEUROBOOK_PROFILE.format);
        const third: PluginDefinition = {id: "example.botpack", entries: [], contributions: [
            {capability: "bots.presets", id: "example.botpack.drifter", declaration: {name: "无岗", avatar: "presets/avatar.webp", profile: "example.missing", persona: "presets/persona.md"}},
        ]};
        const {client} = await open(fresh(), () => BUILTIN, {plugins: [third], capabilities: [{id: "host.plugin-packages", key: pluginPackagesKey, create: () => packages}]});
        await waitUntil("建出 lyra", async () => ok(await client.list({})).length === 1);
        await waitUntil("第三方的预设可用", async () => ok(await client.presets({})).some((preset) => preset.id === "example.botpack.drifter"));
        // 次序（输出 20）：缺省预设第一，其余内置次之，第三方最后（第三方的插件 id 按字母排在 nbook.bots 前面，次序不是它的）。
        expect(ok(await client.presets({})).map((preset) => preset.id)).toEqual([DEFAULT_PRESET, GENERAL_PRESET, "example.botpack.drifter"]);
        expect(await client.create({preset: "example.botpack.drifter", name: "无岗"})).toEqual({ok: true, value: {botId: "drifter"}});
        expect(ok(await client.list({})).map((item) => [item.id, item.profile])).toEqual([["lyra", COMPANION_PROFILE], ["drifter", "example.missing"]]);
        const unavailable = {code: "unknown-profile", profile: "example.missing"} as const;
        expect(await client.ensureMain({botId: "drifter"})).toMatchObject({ok: false, code: "bot-unavailable", detail: unavailable});
        await waitUntil("主对话记不可用", async () => ok(await client.list({}))[1]?.main.state === "unavailable");
        expect(ok(await client.list({}))[1]?.main).toEqual({state: "unavailable", ...unavailable});
    });

    /** 关着世界时从 bot 记录里拿掉一个 bot（造“删掉记录之后进程被杀”）。 */
    const dropRecord = (path: string, botId: string): void => {
        const database = new Database(join(path, "state", "storage", "user.sqlite"));
        const row = database.query("SELECT value FROM records WHERE owner = 'nbook.bots' AND key = 'bots'").get() as {value: string};
        const value = JSON.parse(row.value) as {bots: Array<{id: string}>};
        value.bots = value.bots.filter((bot) => bot.id !== botId);
        database.query("UPDATE records SET value = ?1 WHERE owner = 'nbook.bots' AND key = 'bots'").run(JSON.stringify(value));
        database.close();
    };
    const recorded = (path: string): string[] => {
        const database = new Database(join(path, "state", "storage", "user.sqlite"), {readonly: true});
        try {
            const row = database.query("SELECT value FROM records WHERE owner = 'nbook.bots' AND key = 'bots'").get() as {value: string};
            return (JSON.parse(row.value) as {bots: Array<{id: string}>}).bots.map((bot) => bot.id);
        } finally {
            database.close();
        }
    };
    const mainLog = (path: string, botId: string): string => join(path, "state", "agent", "sessions", `bot-${botId}`, "session.jsonl");

    test("验收 5（删除）、输出 22、23：删掉没开过主对话的 lyra-3 再新建不得 lyra-3；删掉开过主对话的 lyra-2：交回时推送已出，list 与 bots:// 里没有，目录成了墓碑，主对话日志原来的字节不变，ensureMain、rename、markSeen、头像都认不出它；删到只剩一个得 last-bot；重启后不复活", async () => {
        const http = httpRoutes();
        const path = fresh();
        const {w, client, bots} = await open(path, undefined, {plugins: [http.plugin]});
        await waitUntil("建出 lyra", async () => ok(await client.list({})).length === 1);
        expect(ok(await client.create({preset: DEFAULT_PRESET, name: "星璃"})).botId).toBe("lyra-2");
        expect(ok(await client.create({preset: DEFAULT_PRESET, name: "星璃"})).botId).toBe("lyra-3");
        ok(await client.ensureMain({botId: "lyra-2"}));
        const log = await readFile(mainLog(path, "lyra-2"));
        const {pushed, release} = await subscribed(client);

        expect(await client.remove({botId: "lyra-3"}).then((result) => [result, pushed.at(-1)?.map((item) => item.id)])).toEqual([{ok: true, value: {}}, ["lyra", "lyra-2"]]);
        // 没开过主对话就删掉的 id 也不再分配（只有墓碑能证明用过）。
        expect(ok(await client.create({preset: DEFAULT_PRESET, name: "星璃"})).botId).toBe("lyra-4");

        expect(await client.remove({botId: "lyra-2"}).then((result) => [result, pushed.at(-1)?.map((item) => item.id)])).toEqual([{ok: true, value: {}}, ["lyra", "lyra-4"]]);
        expect(ok(await client.list({})).map((item) => item.id)).toEqual(["lyra", "lyra-4"]);
        // 原来的字节一个不动，只在后面多了退役（输出 23 第 5 步）。
        const after = await readFile(mainLog(path, "lyra-2"));
        expect(after.subarray(0, log.length)).toEqual(log);
        expect(after.subarray(log.length).toString("utf8").trimEnd().split("\n").map((line) => (JSON.parse(line) as {type: string}).type).filter((type) => type !== "commandAccepted")).toEqual(["retired"]);
        expect((await readdir(bots)).sort()).toEqual([".removed-lyra-2", ".removed-lyra-3", "lyra", "lyra-4"]);
        expect((await readdir(join(bots, ".removed-lyra-2"))).sort()).toEqual([".removed.json", "avatar.webp", "memory", "persona.md"]);
        expect(recorded(path)).toEqual(["lyra", "lyra-4"]);
        await waitUntil("bots:// 里没有 lyra-2", async () => !(await rootNames(w)).includes("lyra-2"));
        const files = (await windowIn(w)).remote.use(schemesFilesContract);
        expect(await files.list({scheme: "bots", path: "lyra-2"})).toMatchObject({ok: false, code: "not-found"});
        expect(await client.ensureMain({botId: "lyra-2"})).toMatchObject({ok: false, code: "unknown-bot"});
        expect(await client.rename({botId: "lyra-2", name: "新"})).toMatchObject({ok: false, code: "unknown-bot"});
        expect(await client.markSeen({botId: "lyra-2", through: 1})).toMatchObject({ok: false, code: "unknown-bot"});
        expect(await client.remove({botId: "lyra-2"})).toMatchObject({ok: false, code: "unknown-bot"});
        expect((await http.request("/avatar/lyra-2")).status).toBe(404);
        // 删除之后不再持有它的主对话：空闲之后关上。
        w.settings.clock.advance(IDLE_CLOSE_MS);
        await waitUntil("主对话关上", async () => !(await locked(w, "bot-lyra-2")));

        expect(await client.remove({botId: "lyra-4"})).toEqual({ok: true, value: {}});
        expect(await client.remove({botId: "lyra"})).toMatchObject({ok: false, code: "last-bot"});
        expect(ok(await client.list({})).map((item) => item.id)).toEqual(["lyra"]);
        release();
        expect(events(w, "bots.remove-failed")).toEqual([]);

        await close(w);
        const again = await open(path);
        await waitUntil("读到记录", async () => ok(await again.client.list({})).length > 0);
        expect(ok(await again.client.list({})).map((item) => item.id)).toEqual(["lyra"]);
        expect(events(again.w, "bots.removed-recovered")).toEqual([]);
        expect((await readdir(bots)).sort()).toEqual([".removed-lyra-2", ".removed-lyra-3", ".removed-lyra-4", "lyra"]);
        expect(await readFile(mainLog(path, "lyra-2"))).toEqual(after);
    });

    test("memory.md 输出 1：删除 bot 之后订阅 bots:// 根的收到一次 changed，重列时没有它", async () => {
        const {w, client} = await open(fresh());
        await waitUntil("建出 lyra", async () => ok(await client.list({})).length === 1);
        expect(ok(await client.create({preset: DEFAULT_PRESET, name: "星璃"})).botId).toBe("lyra-2");
        const files = (await w.window(`roots-${String((counter += 1))}`)).remote.use(schemesFilesContract);
        const messages: RootsMessage[] = [];
        const subscribed = await files.events.roots.subscribe({scheme: "bots"}, (message) => messages.push(message));
        if (!subscribed.ok) throw new Error(subscribed.code);
        await waitUntil("bots:// 的根订阅就绪", () => messages.some((message) => message.kind === "ready"));
        const changed = (): number => messages.filter((message) => message.kind === "changed").length;
        // 订阅之前的新建推过的 changed 先过完合并窗口、经同一条链路往返一次，再从这里数。
        w.settings.clock.advance(ROOT_BATCH_MS);
        await files.list({scheme: "bots", path: ""});
        const before = changed();

        expect(await client.remove({botId: "lyra-2"})).toEqual({ok: true, value: {}});
        await waitUntil("删除后根推 changed", async () => {
            w.settings.clock.advance(ROOT_BATCH_MS);
            await files.list({scheme: "bots", path: ""});
            return changed() > before;
        });
        expect(changed() - before).toBe(1);
        const listed = await files.list({scheme: "bots", path: ""});
        expect(listed.ok && listed.value.entries.map((entry) => entry.name)).toEqual(["lyra"]);
        subscribed.value.release();
    });

    test("验收 5、输出 23 第 3 步：主对话里一轮由用户经远程发话开启、正在跑时删除：以用户的身份停下这一轮、排着的话一并清掉，再删；删完不再持有主对话", async () => {
        const path = fresh();
        const {w, client} = await open(path);
        await waitUntil("建出 lyra", async () => ok(await client.list({})).length === 1);
        const botId = ok(await client.create({preset: DEFAULT_PRESET, name: "星璃"})).botId;
        const sessionId = ok(await client.ensureMain({botId})).sessionId;
        const sessions = (await windowIn(w)).remote.use(agentSessionsContract);
        const hold = endpoint.hold();
        ok(await sessions.send({sessionId, commandId: crypto.randomUUID(), input: {text: "在吗"}}));
        await hold.arrived;
        ok(await sessions.send({sessionId, commandId: crypto.randomUUID(), input: {text: "还有一句"}, mode: "followup"}));
        expect(w.service.running()).toContain(sessionId);

        expect(await client.remove({botId})).toEqual({ok: true, value: {}});
        hold.release();
        await waitUntil("这一轮收口", () => !w.service.running().includes(sessionId));
        w.settings.clock.advance(IDLE_CLOSE_MS);
        await waitUntil("主对话关上", async () => !(await locked(w, sessionId)));
        const logged = (await readFile(mainLog(path, botId), "utf8")).split("\n").filter((line) => line !== "").map((line) => JSON.parse(line) as {type: string; data: Record<string, unknown>});
        expect(logged.filter((event) => event.type === "runEnded").map((event) => [event.data.reason, event.data.stoppedBy])).toEqual([["aborted", {kind: "user"}]]);
        expect(logged.filter((event) => event.type === "inputRemoved").map((event) => event.data.reason)).toEqual(["aborted"]);
        expect(events(w, "bots.main-retire-failed")).toEqual([]);
        expect(ok(await client.list({})).map((item) => item.id)).toEqual(["lyra"]);
    });

    test("验收 5、输出 23 第 3 步：主对话里的一轮停在等用户批准上时删除：以用户的身份停下这一轮，待批的事项随收口结算，工具没执行；删完 ensureMain 得 unknown-bot", async () => {
        const path = fresh();
        const {w, client, bots} = await open(path);
        await waitUntil("建出 lyra", async () => ok(await client.list({})).length === 1);
        const botId = ok(await client.create({preset: DEFAULT_PRESET, name: "星璃"})).botId;
        const sessionId = ok(await client.ensureMain({botId})).sessionId;
        const main = w.service.session(sessionId);
        expect(await main.changeSettings({commandId: crypto.randomUUID(), patch: {core: {approvalMode: "ask"}}})).toMatchObject({ok: true});
        const persona = await readFile(join(bots, botId, "persona.md"), "utf8");
        endpoint.script({tool: "write", args: {path: "bot://persona.md", content: "换一个人设"}}, "好");
        const sessions = (await windowIn(w)).remote.use(agentSessionsContract);
        ok(await sessions.send({sessionId, commandId: crypto.randomUUID(), input: {text: "改人设"}}));
        await waitUntil("停在审批上", async () => (await main.snapshot()).status.state === "waiting");

        expect(await client.remove({botId})).toEqual({ok: true, value: {}});
        await waitUntil("这一轮收口", () => !w.service.running().includes(sessionId));
        const logged = (await readFile(mainLog(path, botId), "utf8")).split("\n").filter((line) => line !== "").map((line) => JSON.parse(line) as {type: string; id: string; data: Record<string, unknown>});
        expect(logged.filter((event) => event.type === "runEnded").map((event) => [event.data.reason, event.data.stoppedBy])).toEqual([["aborted", {kind: "user"}]]);
        const requested = logged.filter((event) => event.type === "interactionRequested").map((event) => (event.data as {id: string}).id);
        expect(requested.length).toBe(1);
        expect(logged.filter((event) => event.type === "interactionResolved").map((event) => (event.data as {id: string}).id)).toEqual(requested);
        expect(logged.filter((event) => event.type === "toolResult").map((event) => event.data.status)).not.toContain("ok");
        expect(await readFile(join(bots, `.removed-${botId}`, "persona.md"), "utf8")).toBe(persona);
        expect(events(w, "bots.main-retire-failed")).toEqual([]);
        expect(await client.ensureMain({botId})).toMatchObject({ok: false, code: "unknown-bot"});
        expect(ok(await client.list({})).map((item) => item.id)).toEqual(["lyra"]);
    });

    test("输出 23 第 3、5 步：主对话没在跑、没打开、Profile 也不在了：照样退役，日志里只多退役的那一条，没有新的运行", async () => {
        const path = fresh();
        const first = await open(path);
        await waitUntil("建出 lyra", async () => ok(await first.client.list({})).length === 1);
        ok(await first.client.ensureMain({botId: "lyra"}));
        ok(await first.client.create({preset: DEFAULT_PRESET, name: "星璃"}));
        await close(first.w);
        // lyra 的 Profile 换成不存在的：后台任务判它不可用，不读会话头、不打开主对话。
        rebind(path, "test.bots.gone");
        const log = await readFile(mainLog(path, "lyra"));
        const second = await open(path);
        await waitUntil("lyra 不可用", async () => ok(await second.client.list({}))[0]?.main.state === "unavailable");
        expect(await locked(second.w, "bot-lyra")).toBe(false);
        expect(await second.client.remove({botId: "lyra"})).toEqual({ok: true, value: {}});
        const after = (await readFile(mainLog(path, "lyra"), "utf8"));
        expect(after.startsWith(log.toString("utf8"))).toBe(true);
        expect(after.slice(log.toString("utf8").length).trimEnd().split("\n").map((line) => (JSON.parse(line) as {type: string}).type).filter((type) => type !== "commandAccepted")).toEqual(["retired"]);
        expect(ok(await second.client.list({})).map((item) => item.id)).toEqual(["lyra-2"]);
    });

    test.skipIf(process.getuid?.() === 0)("输出 23 第 4 步：bot 目录写不进、删除标记写不下时得 remove-failed{mark}（只带错误码），bot 照样在、能 ensureMain；目录恢复之后删得成", async () => {
        const {client, bots} = await open(fresh());
        await waitUntil("建出 lyra", async () => ok(await client.list({})).length === 1);
        const botId = ok(await client.create({preset: DEFAULT_PRESET, name: "星璃"})).botId;
        await chmod(join(bots, botId), 0o555);
        try {
            expect(await client.remove({botId})).toEqual({ok: false, code: "remove-failed", detail: {step: "mark", detail: "删除标记写不下（EACCES）"}});
        } finally {
            await chmod(join(bots, botId), 0o755);
        }
        expect(ok(await client.list({})).map((item) => item.id)).toEqual(["lyra", botId]);
        expect((await readdir(join(bots, botId))).sort()).toEqual([".created.json", "avatar.webp", "memory", "persona.md"]);
        ok(await client.ensureMain({botId}));
        expect(await client.remove({botId})).toEqual({ok: true, value: {}});
    });

    test("输出 23 最后一段、验收 5：写下删除标记之后、删掉记录之后进程被杀，重启后都是已删除：不进 list、不持有主对话、不挂 bots://，目录改成墓碑、记录删掉，各写一条 bots.removed-recovered", async () => {
        const path = fresh();
        const first = await open(path);
        await waitUntil("建出 lyra", async () => ok(await first.client.list({})).length === 1);
        ok(await first.client.create({preset: DEFAULT_PRESET, name: "星璃"}));
        ok(await first.client.create({preset: DEFAULT_PRESET, name: "星璃"}));
        ok(await first.client.ensureMain({botId: "lyra-2"}));
        await close(first.w);
        // 写下删除标记之后被杀：标记在、记录在。
        await rename(join(first.bots, "lyra-2", ".created.json"), join(first.bots, "lyra-2", ".removed.json"));
        // 删掉记录之后被杀：标记在、记录不在。
        await rename(join(first.bots, "lyra-3", ".created.json"), join(first.bots, "lyra-3", ".removed.json"));
        dropRecord(path, "lyra-3");

        const second = await open(path);
        await waitUntil("收拾完", () => events(second.w, "bots.removed-recovered").length === 2);
        await waitUntil("读到记录", async () => ok(await second.client.list({})).length > 0);
        expect(ok(await second.client.list({})).map((item) => item.id)).toEqual(["lyra"]);
        expect(events(second.w, "bots.removed-recovered").map((record) => [record.level, (record.data as {bot: string}).bot]).sort()).toEqual([["info", "lyra-2"], ["info", "lyra-3"]]);
        expect((await readdir(first.bots)).sort()).toEqual([".removed-lyra-2", ".removed-lyra-3", "lyra"]);
        expect(recorded(path)).toEqual(["lyra"]);
        expect(await second.client.ensureMain({botId: "lyra-2"})).toMatchObject({ok: false, code: "unknown-bot"});
        // 收拾时为了退役打开过它；没有人持有，空闲之后关上。
        await waitUntil("空闲后关上", async () => {
            second.w.settings.clock.advance(IDLE_CLOSE_MS);
            return !(await locked(second.w, "bot-lyra-2"));
        });
        expect(await rootNames(second.w)).toEqual(["lyra"]);
        expect(events(second.w, "bots.directory-unknown")).toEqual([]);
    });

    test.skipIf(process.getuid?.() === 0)("输出 23 最后一段：启动时一个 bot 目录进不去、查不清有没有删除标记：只跳过它、写 bots.remove-mark-unreadable，已登记的照旧交出、未登记的不登记，别的 bot 照常（含收拾有删除标记的）", async () => {
        const path = fresh();
        const first = await open(path);
        await waitUntil("建出 lyra", async () => ok(await first.client.list({})).length === 1);
        ok(await first.client.create({preset: DEFAULT_PRESET, name: "星璃"}));
        ok(await first.client.create({preset: DEFAULT_PRESET, name: "星璃"}));
        await close(first.w);
        // lyra-3 有删除标记（写下标记之后被杀）；lyra-2 已登记、目录进不去；nova 未登记、目录进不去。
        await rename(join(first.bots, "lyra-3", ".created.json"), join(first.bots, "lyra-3", ".removed.json"));
        await mkdir(join(first.bots, "nova"));
        const sealed = [join(first.bots, "lyra-2"), join(first.bots, "nova")];
        for (const directory of sealed) await chmod(directory, 0o600);
        try {
            const second = await open(path);
            await waitUntil("收拾完", () => events(second.w, "bots.removed-recovered").length === 1);
            await waitUntil("读到记录", async () => ok(await second.client.list({})).length > 0);
            expect(ok(await second.client.list({})).map((item) => item.id)).toEqual(["lyra", "lyra-2"]);
            expect(events(second.w, "bots.remove-mark-unreadable").map((record) => (record.data as {bot: string; detail: string})).sort((a, b) => a.bot.localeCompare(b.bot))).toEqual([{bot: "lyra-2", detail: "EACCES"}, {bot: "nova", detail: "EACCES"}]);
            expect(events(second.w, "bots.start-failed")).toEqual([]);
            expect(events(second.w, "bots.directory-unknown")).toEqual([]);
            expect(recorded(path)).toEqual(["lyra", "lyra-2"]);
            ok(await second.client.ensureMain({botId: "lyra"}));
        } finally {
            for (const directory of sealed) await chmod(directory, 0o755);
        }
    });

    test.skipIf(process.platform === "win32")("时序与寿命（停止）：一次新建卡在复制预设文件（人设换成没人写的命名管道）、排在它后面的 remove 与 setPinned 在 nbook.bots 停止时得 provider-error；停止开始、还没停完时才到的 create、remove、setPinned、ensureMain 得通道的 unavailable", async () => {
        // nbook.bots 不在世界起来时装，而是运行中登记：测试要单独停掉它，别的插件（nbook.agent、存储）照常。
        const builtin = await builtinCopy();
        const w = await agentWorld(fresh(), {plugins: [storageBackendPlugin], userSettings: localModelSettings(endpoint.baseUrl)});
        worlds.push(w);
        const provider = await w.register(definitionAt("server", descriptor, createBotsBackendPlugin(() => builtin)));
        expect(provider.result.status).toBe("accepted");
        const client = await clientIn(w);
        await waitUntil("建出 lyra", async () => (await client.list({})).ok && ok(await client.list({})).length === 1);
        const second = ok(await client.create({preset: DEFAULT_PRESET, name: "副"})).botId;

        // 预设已在启动时核对过；之后把人设换成命名管道：新建复制它时在读端等着，直到有人从写端打开再关掉（读到文件尾）。
        const persona = join(builtin, "lyra", "persona.md");
        await rm(persona);
        await execFileAsync("mkfifo", [persona]);

        const settled: string[] = [];
        const creating = client.create({preset: DEFAULT_PRESET, name: "卡住的"}).then((result) => {
            settled.push("create");
            return result;
        });
        // 新建已经开始复制：暂存目录在 bot 目录里出现、没有就位。
        const bots = join(w.stateRoot, "bots");
        await waitUntil("新建在复制", async () => (await readdir(bots)).some((name) => name.startsWith(".staging-")));
        // remove、setPinned 排在这次新建后面的写入链上，都没有交回。
        const removing = client.remove({botId: second}).then((result) => {
            settled.push("remove");
            return result;
        });
        const pinning = client.setPinned({botId: "lyra", pinned: true}).then((result) => {
            settled.push("setPinned");
            return result;
        });
        // 改名不排进写入链：交回了说明这条通道在工作、而前面几个确实卡着。
        expect(await client.rename({botId: "lyra", name: "星璃二"})).toEqual({ok: true, value: {name: "星璃二"}});
        expect(settled).toEqual([]);

        // 停掉 nbook.bots，先不等它停完：它等在途的新建做完这一步，所以这段时间里通道对新到的调用得 unavailable。
        const stopping = provider.stop();
        await waitUntil("通道对新到的调用得 unavailable", async () => (await client.list({})).ok === false);
        expect(await client.list({})).toMatchObject({ok: false, code: "unavailable"});
        expect(await client.create({preset: DEFAULT_PRESET, name: "晚了"})).toMatchObject({ok: false, code: "unavailable"});
        expect(await client.remove({botId: second})).toMatchObject({ok: false, code: "unavailable"});
        expect(await client.setPinned({botId: second, pinned: true})).toMatchObject({ok: false, code: "unavailable"});
        expect(await client.ensureMain({botId: "lyra"})).toMatchObject({ok: false, code: "unavailable"});
        expect(settled).toEqual([]);

        // 放开复制：在途的新建做完这一步，之后排着的 remove 与 setPinned 因停止放手，得提供方失败，不是通道的 unavailable。
        await (await openFile(persona, "w")).close();
        await creating;
        expect(await removing).toMatchObject({ok: false, code: "provider-error"});
        expect(await pinning).toMatchObject({ok: false, code: "provider-error"});
        await stopping;

        // 放手的 remove 没写删除标记、没把 bot 拿掉。
        expect((await readdir(join(bots, second))).includes(".removed.json")).toBe(false);
        expect((await readdir(bots)).filter((name) => !name.startsWith(".")).includes(second)).toBe(true);
    });
});

describe("bot 的改名与头像（bots.md 输出 6、7、9–13）", () => {
    const record = (path: string): {readonly revision: number; readonly value: string} => {
        const database = new Database(join(path, "state", "storage", "user.sqlite"), {readonly: true});
        try {
            return database.query("SELECT revision, value FROM records WHERE owner = 'nbook.bots' AND key = 'bots'").get() as {revision: number; value: string};
        } finally {
            database.close();
        }
    };
    const subscribed = async (client: BotsClient): Promise<{readonly pushed: BotItem[][]; readonly release: () => void}> => {
        const pushed: BotItem[][] = [];
        const result = await client.events.botsChanged.subscribe({}, (payload) => pushed.push(payload));
        if (!result.ok) throw new Error(result.code);
        return {pushed, release: () => result.value.release()};
    };

    test("输出 6、10：rename 去掉首尾空白后存下、交回存下的名字，交回时 list 与 botsChanged 已是新名字；与存着的相同时不写不推；不合规则得 invalid-name、记录不变；重启后照旧", async () => {
        const path = fresh();
        const {w, client} = await open(path);
        await waitUntil("建出 lyra", async () => ok(await client.list({})).length === 1);
        const {pushed, release} = await subscribed(client);

        expect(await client.rename({botId: "lyra", name: "  小璃 "})).toEqual({ok: true, value: {name: "小璃"}});
        expect(ok(await client.list({}))[0]?.name).toBe("小璃");
        expect(pushed.at(-1)?.[0]?.name).toBe("小璃");
        expect(JSON.parse(record(path).value)).toMatchObject({bots: [{id: "lyra", name: "小璃", preset: DEFAULT_PRESET, profile: COMPANION_PROFILE}]});

        // 与存着的相同：不写（修订号不变）、不推。紧接着改一次别的名字，推送里小璃之后直接是它。
        const revision = record(path).revision;
        const pushedBefore = pushed.length;
        expect(await client.rename({botId: "lyra", name: "小璃\n"})).toEqual({ok: true, value: {name: "小璃"}});
        expect(record(path).revision).toBe(revision);
        expect(await client.rename({botId: "lyra", name: "小星"})).toEqual({ok: true, value: {name: "小星"}});
        expect(pushed.slice(pushedBefore).map((items) => items[0]?.name)).toEqual(["小星"]);

        const stored = record(path);
        for (const [name, problem] of [["", "empty"], ["   ", "empty"], ["字".repeat(41), "too-long"], ["两行\n名字", "control"], ["制\t表", "control"]] as const) {
            const failed = await client.rename({botId: "lyra", name});
            expect([name, failed.ok ? null : failed.code]).toEqual([name, "invalid-name"]);
            const detail = failed.ok ? null : (failed as {detail?: {problem?: string; detail?: string}}).detail;
            expect([name, detail?.problem]).toEqual([name, problem]);
            expect(detail?.detail).not.toBe("");
        }
        expect(record(path)).toEqual(stored);
        expect(await client.rename({botId: "nova", name: "新"})).toMatchObject({ok: false, code: "unknown-bot"});
        // 超过合同上限的由通道拒收。
        expect(await client.rename({botId: "lyra", name: "字".repeat(1001)})).toMatchObject({ok: false, code: "invalid-input"});
        expect(ok(await client.list({}))[0]?.name).toBe("小星");
        release();

        await close(w);
        const again = await open(path);
        await waitUntil("读到记录", async () => ok(await again.client.list({})).length === 1);
        expect(ok(await again.client.list({}))[0]?.name).toBe("小星");
    });

    test("输出 13：几个窗口同时改名，后写下的赢：各自交回自己存下的名字，最后推出的、list 与记录里的都是同一个", async () => {
        const path = fresh();
        const {w, client} = await open(path);
        await waitUntil("建出 lyra", async () => ok(await client.list({})).length === 1);
        const other = await clientIn(w);
        const watchers = [await subscribed(client), await subscribed(other)];
        for (let round = 0; round < 5; round += 1) {
            const names = [`甲${String(round)}`, `乙${String(round)}`];
            const results = await Promise.all([client.rename({botId: "lyra", name: names[0]!}), other.rename({botId: "lyra", name: names[1]!})]);
            expect(results).toEqual([{ok: true, value: {name: names[0]}}, {ok: true, value: {name: names[1]}}]);
            const final = (JSON.parse(record(path).value) as {bots: BotItem[]}).bots[0]!.name;
            expect(names).toContain(final);
            expect(ok(await client.list({}))[0]?.name).toBe(final);
            for (const watcher of watchers) expect(watcher.pushed.at(-1)?.[0]?.name).toBe(final);
        }
        for (const watcher of watchers) watcher.release();
    });

    test("输出 13：改名与换头像互不等待：换头像的请求体停在半路时改名照样交回，list 已是新名字；之后请求体到齐，换头像 200", async () => {
        const path = fresh();
        const http = httpRoutes();
        const {client} = await open(path, undefined, {plugins: [http.plugin]});
        await waitUntil("建出 lyra", async () => ok(await client.list({})).length === 1);

        const form = new FormData();
        form.append("file", new File([PNG], "a.png"));
        const encoded = new Response(form);
        // 先取类型再读正文：Bun 里读过正文之后，表单编出来的 content-type 取不到。
        const type = encoded.headers.get("content-type")!;
        const all = new Uint8Array(await encoded.arrayBuffer());
        const gate = Promise.withResolvers<void>();
        let waiting = false;
        // 请求体分两段到：前半段立即给，后半段等 gate。不带长度，路由按流读。
        const body = new ReadableStream<Uint8Array>({
            start(controller) {
                controller.enqueue(all.subarray(0, 16));
            },
            async pull(controller) {
                waiting = true;
                await gate.promise;
                controller.enqueue(all.subarray(16));
                controller.close();
            },
        });
        let putSettled = false;
        const putting = http.request("/avatar/lyra", {method: "PUT", headers: {"content-type": type}, body, duplex: "half"} as RequestInit).finally(() => {
            putSettled = true;
        });
        await waitUntil("换头像的请求体读到一半", () => waiting);

        let renamed: unknown = null;
        void client.rename({botId: "lyra", name: "小璃"}).then((result) => {
            renamed = result;
        });
        await waitUntil("改名交回", () => renamed !== null);
        expect(renamed).toEqual({ok: true, value: {name: "小璃"}});
        expect(putSettled).toBe(false);
        expect(ok(await client.list({}))[0]?.name).toBe("小璃");

        gate.resolve();
        const put = await putting;
        expect(put.status).toBe(200);
        expect(ok(await client.list({}))[0]).toMatchObject({name: "小璃", avatar: {custom: true}});
    });

    test("输出 10、11、12：改名时记录读不懂得 storage-failed，名字不变；启动时就读不懂的同样是 storage-failed（不是 unknown-bot），换头像、恢复预设头像得 500 write-failed、文件不动", async () => {
        const path = fresh();
        const {w, client} = await open(path);
        await waitUntil("建出 lyra", async () => ok(await client.list({})).length === 1);
        const database = new Database(join(path, "state", "storage", "user.sqlite"));
        database.query("UPDATE records SET version = 2 WHERE owner = 'nbook.bots' AND key = 'bots'").run();
        database.close();
        const failed = await client.rename({botId: "lyra", name: "小璃"});
        expect(failed).toMatchObject({ok: false, code: "storage-failed"});
        expect(failed.ok ? "" : (failed as {detail?: {detail?: string}}).detail?.detail).not.toBe("");
        expect(ok(await client.list({}))[0]?.name).toBe("星璃");

        // 重启：后台任务一开始就读不懂记录，列表是空的；这不等于没有这个 bot。
        await close(w);
        const http = httpRoutes();
        const again = await open(path, undefined, {plugins: [http.plugin]});
        await waitUntil("有诊断", () => events(again.w, "bots.record-unreadable").length === 1);
        const cold = await again.client.rename({botId: "lyra", name: "小璃"});
        expect(cold).toMatchObject({ok: false, code: "storage-failed"});
        expect(cold.ok ? "" : (cold as {detail?: {detail?: string}}).detail?.detail).not.toBe("");
        const directory = join(again.bots, "lyra");
        const files = (await readdir(directory)).sort();
        const form = new FormData();
        form.append("file", new File([PNG], "a.png"));
        for (const init of [{method: "PUT", body: form}, {method: "DELETE"}]) {
            const response = await http.request("/avatar/lyra", init);
            expect([init.method, response.status, ((await response.json()) as {error: {code: string}}).error.code]).toEqual([init.method, 500, "write-failed"]);
        }
        expect((await readdir(directory)).sort()).toEqual(files);
    });

    test("输出 10：存着的名字与 list 不一致时（写入结果不确定之后可能这样），改成存着的那个名字照样把 list 与 botsChanged 跟上，记录不再写", async () => {
        const path = fresh();
        const {client} = await open(path);
        await waitUntil("建出 lyra", async () => ok(await client.list({})).length === 1);
        const {pushed, release} = await subscribed(client);
        // 绕过 rename 直接改存储里的名字：存储已是“小璃”，内存里还是“星璃”。
        const database = new Database(join(path, "state", "storage", "user.sqlite"));
        const current = JSON.parse(record(path).value) as {bots: {name: string}[]};
        current.bots[0]!.name = "小璃";
        database.query("UPDATE records SET value = ? WHERE owner = 'nbook.bots' AND key = 'bots'").run(JSON.stringify(current));
        database.close();
        const revision = record(path).revision;

        expect(await client.rename({botId: "lyra", name: "小璃"})).toEqual({ok: true, value: {name: "小璃"}});
        expect(ok(await client.list({}))[0]?.name).toBe("小璃");
        expect(pushed.at(-1)?.[0]?.name).toBe("小璃");
        expect(record(path).revision).toBe(revision);
        release();
    });

    test.skipIf(process.getuid?.() === 0)("输出 4、6、7：头像文件读不了、启动时删不掉留下的 .upload-*：bot 照常登记、能取主对话，头像版本为 null，写 bots.avatar-unreadable 与 bots.avatar-stale-upload", async () => {
        const path = fresh();
        const first = await open(path);
        await waitUntil("建出 lyra", async () => ok(await first.client.list({})).length === 1);
        await close(first.w);
        const avatar = join(first.bots, "lyra", "avatar-user.png");
        await writeFile(avatar, PNG);
        await chmod(avatar, 0o000);
        await writeFile(join(first.bots, ".upload-stale"), PNG);
        await chmod(first.bots, 0o555);
        try {
            const second = await open(path);
            await waitUntil("读到记录", async () => ok(await second.client.list({})).length === 1);
            expect(ok(await second.client.list({}))[0]).toMatchObject({id: "lyra", name: "星璃", avatar: {version: null, custom: true}});
            expect(ok(await second.client.ensureMain({botId: "lyra"}))).toEqual({sessionId: "bot-lyra"});
            expect(events(second.w, "bots.avatar-unreadable")).toHaveLength(1);
            expect(events(second.w, "bots.avatar-stale-upload")).toHaveLength(1);
            expect(events(second.w, "bots.start-failed")).toEqual([]);
        } finally {
            await chmod(first.bots, 0o755);
            await chmod(avatar, 0o644);
        }
    });

    test("输出 7、9、11、12、时序与寿命：list 每项带头像版本与有没有用户头像；换头像、恢复预设交回时 list 与 botsChanged 已是新的，版本是路由的 ETag；重启后照旧，留下的 .upload-* 删掉", async () => {
        const path = fresh();
        const http = httpRoutes();
        const first = await open(path, undefined, {plugins: [http.plugin]});
        await waitUntil("建出 lyra", async () => ok(await first.client.list({})).length === 1);
        const etag = async (): Promise<string | null> => (await http.request("/avatar/lyra")).headers.get("etag")?.replaceAll("\"", "") ?? null;
        const presetVersion = await etag();
        expect(presetVersion).not.toBeNull();
        expect(ok(await first.client.list({}))[0]?.avatar).toEqual({version: presetVersion, custom: false});
        const {pushed, release} = await subscribed(first.client);

        const form = new FormData();
        form.append("file", new File([PNG], "a.png"));
        const put = await http.request("/avatar/lyra", {method: "PUT", body: form});
        expect(put.status).toBe(200);
        const custom = {version: await etag(), custom: true};
        expect(custom.version).not.toBe(presetVersion);
        expect(await put.json()).toEqual({avatar: custom});
        expect(ok(await first.client.list({}))[0]?.avatar).toEqual(custom);
        expect(pushed.at(-1)?.[0]?.avatar).toEqual(custom);

        const removed = await http.request("/avatar/lyra", {method: "DELETE"});
        expect(await removed.json()).toEqual({avatar: {version: presetVersion, custom: false}});
        expect(ok(await first.client.list({}))[0]?.avatar).toEqual({version: presetVersion, custom: false});
        expect(pushed.at(-1)?.[0]?.avatar).toEqual({version: presetVersion, custom: false});

        // 删旧用户头像删到一半失败（已知限制）：回执是 write-failed，list 与 botsChanged 照磁盘上实际的文件。bot 目录里有个名为
        // avatar-user.jpg 的目录，排在它前面的 avatar-user.webp 已经删掉了。
        const webpForm = new FormData();
        webpForm.append("file", new File([WEBP], "a.webp"));
        const blocker = join(first.bots, "lyra", "avatar-user.jpg");
        for (const init of [{method: "PUT", body: form}, {method: "DELETE"}]) {
            expect((await http.request("/avatar/lyra", {method: "PUT", body: webpForm})).status).toBe(200);
            expect(ok(await first.client.list({}))[0]?.avatar.custom).toBe(true);
            await mkdir(blocker);
            const partial = await http.request("/avatar/lyra", init);
            expect([init.method, partial.status]).toEqual([init.method, 500]);
            const actual = {version: await etag(), custom: false};
            expect(actual.version).toBe(presetVersion);
            expect(ok(await first.client.list({}))[0]?.avatar).toEqual(actual);
            expect(pushed.at(-1)?.[0]?.avatar).toEqual(actual);
            await rm(blocker, {recursive: true});
        }

        expect((await http.request("/avatar/lyra", {method: "PUT", body: form})).status).toBe(200);
        release();
        await close(first.w);
        // 上次进程在写头像的半路退出：暂存文件留在 bots 容器下。
        await writeFile(join(first.bots, ".upload-stale"), PNG);
        const second = await open(path, undefined, {plugins: [httpRoutes().plugin]});
        await waitUntil("读到记录", async () => ok(await second.client.list({})).length === 1);
        expect(ok(await second.client.list({}))[0]?.avatar).toEqual(custom);
        expect((await readdir(second.bots)).filter((name) => name.startsWith("."))).toEqual([]);
        expect((await readdir(join(second.bots, "lyra"))).sort()).toEqual([".created.json", "avatar-user.png", "avatar.webp", "memory", "persona.md"]);
    });
});

describe("bots:// 与 bot://（docs/specs/bots/memory.md 输出 1–4、验收 1 的审批与子代理部分）", () => {
    interface Outcome {
        readonly status: string;
        readonly code?: string;
    }
    const results = async (session: SessionApi): Promise<Outcome[]> => (await session.path()).filter((event) => event.type === "toolResult").map((event) => {
        const data = event.data as unknown as {status: string; code?: string};
        return {status: data.status, ...(data.code === undefined ? {} : {code: data.code})};
    });
    const approvals = async (session: SessionApi): Promise<unknown[]> => (await session.path()).filter((event) => event.type === "toolStarted").map((event) => (event.data as {approval?: unknown}).approval);

    /** 模型调一次工具再说“好”；跑完交回这次的工具结果。要问的用 `untilAsked`。 */
    async function callTool(session: SessionApi, tool: string, args: Readonly<Record<string, unknown>>): Promise<Outcome> {
        const before = (await results(session)).length;
        endpoint.script({tool, args}, "好");
        const sent = await session.send({commandId: crypto.randomUUID(), input: {text: "做"}});
        if (!sent.ok || sent.value.runId === null) throw new Error(JSON.stringify(sent));
        await session.waitRun(sent.value.runId);
        return (await results(session))[before]!;
    }

    /** 模型调工具，等到它停在审批上；交回请求里的原因与作答的办法（作答后等这次运行结束）。 */
    async function untilAsked(session: SessionApi, tool: string, args: Readonly<Record<string, unknown>>): Promise<{readonly cause?: unknown; answer(decision: "allow" | "deny"): Promise<void>}> {
        const known = new Set((await session.path()).filter((event) => event.type === "interactionRequested").map((event) => event.id));
        endpoint.script({tool, args}, "好");
        const sent = await session.send({commandId: crypto.randomUUID(), input: {text: "做"}});
        if (!sent.ok || sent.value.runId === null) throw new Error(JSON.stringify(sent));
        const runId = sent.value.runId;
        const asked = async () => (await session.path()).find((event) => event.type === "interactionRequested" && !known.has(event.id));
        await waitUntil("等审批", async () => (await asked()) !== undefined);
        const data = (await asked())!.data as unknown as {id: string; request: {cause?: unknown}};
        return {
            cause: data.request.cause,
            answer: async (decision) => {
                expect((await session.resolve({commandId: crypto.randomUUID(), id: data.id, decision})).ok).toBe(true);
                await session.waitRun(runId);
            },
        };
    }

    const own = {by: "mode:scratch", cause: {kind: "own"}};
    const asksByMode = {kind: "approval-mode", mode: "ask"};

    /** 开好 lyra 的主对话、审批模式改成 `ask`。 */
    async function mainOf(extra: Parameters<typeof open>[2] = {}): Promise<{readonly w: AgentWorld; readonly client: BotsClient; readonly bots: string; readonly main: SessionApi}> {
        const opened = await open(fresh(), undefined, extra);
        await waitUntil("建出 lyra", async () => ok(await opened.client.list({})).length === 1);
        ok(await opened.client.ensureMain({botId: "lyra"}));
        const main = opened.w.service.session("bot-lyra");
        expect(await main.changeSettings({commandId: crypto.randomUUID(), patch: {core: {approvalMode: "ask"}}})).toMatchObject({ok: true});
        return {...opened, main};
    }

    test("输出 1：Agent 组的 bots:// 根列出 lyra（标题是名字）；改名推一次根的 changed，主对话状态、未读与头像的变化不推", async () => {
        const http = httpRoutes();
        const {w, client} = await open(fresh(), undefined, {plugins: [http.plugin]});
        await waitUntil("建出 lyra", async () => ok(await client.list({})).length === 1);
        const files = (await w.window(`roots-${String((counter += 1))}`)).remote.use(schemesFilesContract);
        const schemes = await files.schemes({});
        expect(schemes.ok && schemes.value.find((scheme) => scheme.name === "bots")).toMatchObject({group: "agent", readOnly: false});
        const listed = await files.list({scheme: "bots", path: ""});
        expect(listed.ok && listed.value.entries).toEqual([expect.objectContaining({name: "lyra", title: "星璃"})]);
        const lyra = await files.list({scheme: "bots", path: "lyra"});
        expect(lyra.ok && lyra.value.entries.map((entry) => entry.name).sort()).toEqual(["avatar.webp", "memory", "persona.md"]);

        const messages: RootsMessage[] = [];
        const subscribed = await files.events.roots.subscribe({scheme: "bots"}, (message) => messages.push(message));
        if (!subscribed.ok) throw new Error(subscribed.code);
        await waitUntil("bots:// 的根订阅就绪", () => messages.some((message) => message.kind === "ready"));
        const changed = (): number => messages.filter((message) => message.kind === "changed").length;

        // 主对话状态（建出并持有）、未读（主对话回了一句）与头像（换成用户的）都变了：推过合并窗口之后，经同一条链路往返一次（事件与
        // 回复按发出的先后到），根仍没有 changed。
        ok(await client.ensureMain({botId: "lyra"}));
        const main = w.service.session("bot-lyra");
        endpoint.script("你好");
        const sent = await main.send({commandId: "u-1", input: {text: "在吗"}});
        if (!sent.ok || sent.value.runId === null) throw new Error(JSON.stringify(sent));
        await main.waitRun(sent.value.runId);
        await waitUntil("主对话有未读", async () => ok(await client.list({}))[0]?.unread !== null);
        const form = new FormData();
        form.append("file", new File([PNG], "a.png"));
        expect((await http.request("/avatar/lyra", {method: "PUT", body: form})).status).toBe(200);
        w.settings.clock.advance(ROOT_BATCH_MS);
        await files.list({scheme: "bots", path: ""});
        expect(changed()).toBe(0);

        ok(await client.rename({botId: "lyra", name: "小璃"}));
        await waitUntil("改名后根推 changed", async () => {
            w.settings.clock.advance(ROOT_BATCH_MS);
            await files.list({scheme: "bots", path: ""});
            return changed() > 0;
        });
        expect(changed()).toBe(1);
        const renamed = await files.list({scheme: "bots", path: ""});
        expect(renamed.ok && renamed.value.entries).toEqual([expect.objectContaining({name: "lyra", title: "小璃"})]);
        subscribed.value.release();
    });

    test.skipIf(process.getuid?.() === 0)("失败表：容器建不出（重启时 bot 目录不在、上一级又不可写）：写 bots.container-failed，入口照常激活，bots:// 的请求得 root-gone", async () => {
        const path = fresh();
        const first = await open(path);
        await waitUntil("建出 lyra", async () => ok(await first.client.list({})).length === 1);
        await close(first.w);
        // 记录里还有 lyra；容器目录不在了，它的上一级只读，激活时 mkdir 建不出来。
        const parent = dirname(first.bots);
        await rm(first.bots, {recursive: true, force: true});
        await chmod(parent, 0o555);
        try {
            const {w, client} = await open(path);
            const failed = events(w, "bots.container-failed");
            expect(failed).toHaveLength(1);
            expect(failed[0]).toMatchObject({level: "warn", data: {path: first.bots}});
            // 入口照常激活：记录读得到，bot 照常列出；方案的请求因为容器不在得 root-gone。
            await waitUntil("读到 lyra 的记录", async () => ok(await client.list({})).length === 1);
            const files = (await w.window(`container-${String((counter += 1))}`)).remote.use(schemesFilesContract);
            expect(await files.read({scheme: "bots", path: "lyra/persona.md"})).toMatchObject({ok: false, code: "root-gone"});
        } finally {
            await chmod(parent, 0o755);
        }
    });

    test("输出 1：冷启动时 bots:// 的根订阅在方案发布时就打开（还没有 lyra）：首次列表不含 lyra，后台任务建出 lyra 后收到 changed，重列含 lyra", async () => {
        // 世界里先没有 nbook.bots：订阅挂在“方案变了”事件上，方案一发布就订根，不等 lyra 出现。
        const w = await agentWorld(fresh(), {plugins: [storageBackendPlugin], userSettings: localModelSettings(endpoint.baseUrl)});
        worlds.push(w);
        const {remote} = await w.window(`cold-${String((counter += 1))}`);
        const files = remote.use(schemesFilesContract);
        const bots = remote.use(botsContract);
        const messages: RootsMessage[] = [];
        let opening: ReturnType<typeof files.events.roots.subscribe> | null = null;
        const watching = ok(await files.events.schemesChanged.subscribe({}, () => {
            opening ??= files.events.roots.subscribe({scheme: "bots"}, (message) => messages.push(message));
        }));
        await w.register(definitionAt("server", descriptor, createBotsBackendPlugin()));
        await w.settings.hub.plugins.activate({plugin: "nbook.bots", entry: "server"});
        await waitUntil("方案发布、根订阅已打开", () => opening !== null);
        const subscribed = ok(await opening!);
        await waitUntil("bots:// 的根订阅就绪", () => messages.some((message) => message.kind === "ready"));

        // 后台任务还没建出 lyra：首次列表不含它，订阅者要靠之后的 changed 重列。
        const first = ok(await files.list({scheme: "bots", path: ""}));
        expect(first.entries.map((entry) => entry.name)).not.toContain("lyra");
        expect(messages.some((message) => message.kind === "changed")).toBe(false);

        // 读到空记录那一次也会推（订阅者重列得到空表），所以先等 lyra 建出，再放行合并窗口：这时收到的 changed 之后重列必有 lyra。
        await waitUntil("建出 lyra", async () => ok(await bots.list({})).length === 1);
        await waitUntil("建出 lyra 后根推 changed", () => {
            w.settings.clock.advance(ROOT_BATCH_MS);
            return messages.some((message) => message.kind === "changed");
        });
        const relisted = ok(await files.list({scheme: "bots", path: ""}));
        expect(relisted.entries).toEqual([expect.objectContaining({name: "lyra", title: "星璃"})]);
        expect(ok(await bots.list({})).map((bot) => bot.id)).toEqual(["lyra"]);
        subscribed.release();
        watching.release();
    });

    test("输出 2–4、验收 1：ask、没有规则时主对话写 bot://memory/note.md 不问、来源 own、落在 bot 目录；新子目录与 persona.md 询问；头像执行得 permission-denied；.created.json 对任何会话是 protected-path", async () => {
        const {w, bots, main} = await mainOf();
        expect(await callTool(main, "write", {path: "bot://memory/note.md", content: "记一笔\n"})).toEqual({status: "ok"});
        expect(await readFile(join(bots, "lyra", "memory", "note.md"), "utf8")).toBe("记一笔\n");
        expect((await approvals(main)).at(-1)).toEqual(own);

        // people/ 还不在：不算只写自有目录，照审批模式问。
        const people = await untilAsked(main, "write", {path: "bot://memory/people/a.md", content: "x"});
        expect(people.cause).toEqual(asksByMode);
        await people.answer("deny");
        const persona = await untilAsked(main, "write", {path: "bot://persona.md", content: "换一个人设"});
        expect(persona.cause).toEqual(asksByMode);
        await persona.answer("deny");
        expect(await readFile(join(bots, "lyra", "persona.md"), "utf8")).not.toBe("换一个人设");

        // 头像在自有根里、不是例外：审批不问，执行时写授权拒绝。
        expect(await callTool(main, "write", {path: "bot://avatar.webp", content: "x"})).toEqual({status: "error", code: "permission-denied"});
        expect((await approvals(main)).at(-1)).toEqual(own);
        expect((await readdir(join(bots, "lyra"))).sort()).toEqual([".created.json", "avatar.webp", "memory", "persona.md"]);

        const created = await w.service.create({profile: MAIN_PROFILE});
        if (!created.ok) throw new Error(created.code);
        for (const session of [main, created.value]) {
            for (const path of ["bots://lyra/.created.json", "bots://lyra/.CREATED.JSON"]) expect(await callTool(session, "read", {path})).toEqual({status: "error", code: "protected-path"});
        }
        expect(await callTool(created.value, "read", {path: "bot://persona.md"})).toEqual({status: "error", code: "no-owner-root"});
    });

    test("输出 4、验收 1：用户层一条对 bot://memory/** 写的询问规则先于自有目录判，主对话写 bot://memory/note.md 询问", async () => {
        const {main, bots} = await mainOf({settings: {"nbook.agent/permissionRules": [{tool: "*", when: {type: "path", glob: "bot://memory/**", access: "write"}, action: "ask"}]}});
        const asked = await untilAsked(main, "write", {path: "bot://memory/note.md", content: "x"});
        expect(asked.cause).toEqual({kind: "rule", layer: "user"});
        await asked.answer("deny");
        expect(await readdir(join(bots, "lyra", "memory"))).toEqual([]);
    });

    test("输出 3、验收 1：主对话派的子代理没有 bot://（no-owner-root），读得到全局地址，写 bot 的记忆得 permission-denied", async () => {
        const {w, bots, main} = await mainOf();
        // 子代理照父会话的审批模式；yolo 让写走到执行，看写授权自己的结果。
        expect(await main.changeSettings({commandId: crypto.randomUUID(), patch: {core: {approvalMode: "yolo"}}})).toMatchObject({ok: true});
        endpoint.scriptFor("看看人设", {tool: "read", args: {path: "bot://persona.md"}}, {tool: "read", args: {path: "bots://lyra/persona.md"}}, {tool: "write", args: {path: "bots://lyra/memory/x.md", content: "x"}}, "看完了");
        endpoint.script({tool: "agent_spawn", args: {profile: "nbook.agent.adhoc", prompt: "看看人设", initial: {role: "设定核对员"}}}, "好");
        const sent = await main.send({commandId: crypto.randomUUID(), input: {text: "派一个去看"}});
        if (!sent.ok || sent.value.runId === null) throw new Error(JSON.stringify(sent));
        await main.waitRun(sent.value.runId);
        const spawned = (await main.path()).find((event) => event.type === "toolResult");
        const childId = (spawned?.data as {details?: {sessionId?: string}} | undefined)?.details?.sessionId;
        if (childId === undefined) throw new Error(`no child session: ${JSON.stringify(spawned?.data)}`);
        expect(await results(w.service.session(childId))).toEqual([{status: "error", code: "no-owner-root"}, {status: "ok"}, {status: "error", code: "permission-denied"}]);
        expect(await readdir(join(bots, "lyra", "memory"))).toEqual([]);
    });
});

describe("bot 视图的数据（bots/view.md 输出 1、4，失败与恢复）", () => {
    /** 在 `path` 上造出两条未读，关掉世界；交回最新一条计数消息的 seq。 */
    async function twoUnread(path: string): Promise<number> {
        const first = await open(path);
        await waitUntil("建出 lyra", async () => ok(await first.client.list({})).length === 1);
        ok(await first.client.ensureMain({botId: "lyra"}));
        const main = first.w.service.session("bot-lyra");
        for (const [text, reply] of [["你好", "一"], ["再说", "二"]] as const) {
            endpoint.script(reply);
            const sent = await main.send({commandId: crypto.randomUUID(), input: {text}});
            if (!sent.ok || sent.value.runId === null) throw new Error(JSON.stringify(sent));
            await main.waitRun(sent.value.runId);
        }
        await waitUntil("两条未读", async () => ok(await first.client.list({}))[0]?.unread === 2);
        const latest = ok(await first.client.list({}))[0]!.latestSeq;
        await close(first.w);
        return latest;
    }

    const storeOf = (client: BotsClient, reported: string[] = []) => {
        const controller = new AbortController();
        const store = createBotsStore({bots: client, report: (code) => void reported.push(code), signal: controller.signal});
        return {store, stop: () => controller.abort()};
    };
    /** 浏览器入口写原因用的文字：与窗口同一个宿主引擎、登记 `nbook.bots` 的目录。 */
    const textIn = (locale: DisplayLocale) => boundText<typeof zhCN>(testTextPort(locale, {[BOTS_TEXT_NAMESPACE]: botsCatalogs}), BOTS_TEXT_NAMESPACE);

    test("看到报得比列表早（列表还没到、重启后还在补数）：列表到了、数完了再交，计数清零", async () => {
        const path = fresh();
        const latest = await twoUnread(path);
        const second = await open(path);
        const {store, stop} = storeOf(second.client);
        store.markSeen("lyra", latest);
        await waitUntil("计数清零", () => store.items.value[0]?.unread === 0);
        expect(store.items.value[0]?.seenSeq).toBe(latest);
        stop();
    });

    test("交“看到”失败：不提示、计数照旧；同一个位置再报一次（窗口重新拿到焦点）时再交", async () => {
        const path = fresh();
        const latest = await twoUnread(path);
        const second = await open(path);
        let fail = true;
        const flaky = new Proxy(second.client, {get(target, key, receiver) {
            if (key !== "markSeen") return Reflect.get(target, key, receiver);
            return async (input: {botId: string; through: number}) => {
                if (fail) {
                    fail = false;
                    return {ok: false, code: "storage-failed"};
                }
                return target.markSeen(input);
            };
        }}) as BotsClient;
        const reported: string[] = [];
        const {store, stop} = storeOf(flaky, reported);
        await waitUntil("数完", () => store.items.value[0]?.unread === 2);
        store.markSeen("lyra", latest);
        await waitUntil("失败记了诊断", () => reported.includes("seen-failed"));
        expect(store.items.value[0]?.unread).toBe(2);
        store.markSeen("lyra", latest);
        await waitUntil("计数清零", () => store.items.value[0]?.unread === 0);
        stop();
    });

    /** 包一层客户端：`list` 与订阅可以各失败一次，记下交“看到”的次数。 */
    function wrapped(client: BotsClient, fail: {list?: boolean; subscribe?: boolean}) {
        const calls = {markSeen: 0, list: 0, subscribe: 0};
        const botsChanged = new Proxy(client.events.botsChanged, {get(target, key, receiver) {
            if (key !== "subscribe") return Reflect.get(target, key, receiver);
            return (...args: Parameters<typeof target.subscribe>) => {
                calls.subscribe += 1;
                if (fail.subscribe === true) {
                    fail.subscribe = false;
                    return Promise.resolve({ok: false, code: "disconnected"});
                }
                return target.subscribe(...args);
            };
        }});
        const events = new Proxy(client.events, {get: (target, key, receiver) => (key === "botsChanged" ? botsChanged : Reflect.get(target, key, receiver))});
        const proxied = new Proxy(client, {get(target, key, receiver) {
            if (key === "events") return events;
            if (key === "list") {
                return async (input: Record<string, never>) => {
                    calls.list += 1;
                    if (fail.list === true) {
                        fail.list = false;
                        return {ok: false, code: "storage-failed"};
                    }
                    return target.list(input);
                };
            }
            if (key === "markSeen") {
                return async (input: {botId: string; through: number}) => {
                    calls.markSeen += 1;
                    return target.markSeen(input);
                };
            }
            return Reflect.get(target, key, receiver);
        }}) as BotsClient;
        return {client: proxied, calls};
    }

    test("输出 1：list 失败是 failed 加码，重试只重读、不重新订阅；订阅失败也是 failed，重试重新订阅", async () => {
        const path = fresh();
        await twoUnread(path);
        const world = await open(path);
        const listing = wrapped(world.client, {list: true});
        const first = storeOf(listing.client);
        await waitUntil("读失败", () => first.store.listState.value.kind === "failed");
        expect(first.store.listState.value).toEqual({kind: "failed", code: "storage-failed"});
        first.store.reload();
        await waitUntil("读到", () => first.store.listState.value.kind === "ready");
        expect(listing.calls).toMatchObject({subscribe: 1, list: 2});
        first.stop();

        const subscribing = wrapped(world.client, {subscribe: true});
        const second = storeOf(subscribing.client);
        await waitUntil("订阅失败", () => second.store.listState.value.kind === "failed");
        expect(second.store.listState.value).toEqual({kind: "failed", code: "disconnected"});
        expect(subscribing.calls.list).toBe(0);
        second.store.reload();
        await waitUntil("读到", () => second.store.items.value[0]?.unread === 2);
        expect(subscribing.calls).toMatchObject({subscribe: 2, list: 1});
        second.stop();
    });

    test("输出 4：没有未读、或报的位置不超过已存的“看到”时不交；入口停止后不再跟着 botsChanged 更新", async () => {
        const path = fresh();
        const latest = await twoUnread(path);
        const world = await open(path);
        const counting = wrapped(world.client, {});
        const {store, stop} = storeOf(counting.client);
        await waitUntil("数完", () => store.items.value[0]?.unread === 2);
        store.markSeen("lyra", latest);
        await waitUntil("计数清零", () => store.items.value[0]?.unread === 0);
        expect(counting.calls.markSeen).toBe(1);
        store.markSeen("lyra", latest);
        store.markSeen("lyra", latest - 1);
        expect(counting.calls.markSeen).toBe(1);

        stop();
        const main = world.w.service.session("bot-lyra");
        endpoint.script("三");
        const sent = await main.send({commandId: crypto.randomUUID(), input: {text: "还在吗"}});
        if (!sent.ok || sent.value.runId === null) throw new Error(JSON.stringify(sent));
        await main.waitRun(sent.value.runId);
        await waitUntil("服务端记了未读", async () => ok(await world.client.list({}))[0]?.unread === 1);
        expect(store.items.value[0]?.unread).toBe(0);
    });

    test("输出 2、6：联系人的头像地址带头像版本；别处改名、换头像之后，联系人随 botsChanged 换成新名字与新地址", async () => {
        const http = httpRoutes();
        const world = await open(fresh(), undefined, {plugins: [http.plugin]});
        await waitUntil("建出 lyra", async () => ok(await world.client.list({})).length === 1);
        const {store, stop} = storeOf(world.client);
        const provider = createOwnerProvider(store, sideOf(world.client), textIn("zh-CN"), world.client);
        const presetVersion = ok(await world.client.list({}))[0]!.avatar.version;
        expect(presetVersion).not.toBeNull();
        await waitUntil("联系人到了", () => provider.contacts.value.length === 1);
        expect(provider.contacts.value[0]).toMatchObject({id: "lyra", name: "星璃", avatar: `/api/nbook.bots/avatar/lyra?v=${presetVersion!}`});

        // 另一个窗口改名并换头像。
        const other = await clientIn(world.w);
        ok(await other.rename({botId: "lyra", name: "小璃"}));
        const form = new FormData();
        form.append("file", new File([PNG], "a.png"));
        const put = await http.request("/avatar/lyra", {method: "PUT", body: form});
        const version = ((await put.json()) as {avatar: {version: string}}).avatar.version;
        expect(version).not.toBe(presetVersion);
        await waitUntil("联系人换成新的", () => provider.contacts.value[0]?.name === "小璃" && provider.contacts.value[0]?.avatar === `/api/nbook.bots/avatar/lyra?v=${version}`);
        stop();
    });
});

describe("bot 视图的不可用（bots/view.md 输出 2、3、7）", () => {
    const storeOf = (client: BotsClient) => {
        const controller = new AbortController();
        const store = createBotsStore({bots: client, report: () => undefined, signal: controller.signal});
        return {store, stop: () => controller.abort()};
    };
    const textIn = (locale: DisplayLocale) => boundText<typeof zhCN>(testTextPort(locale, {[BOTS_TEXT_NAMESPACE]: botsCatalogs}), BOTS_TEXT_NAMESPACE);

    test("输出 2、3、7：岗位 Profile 找不到时联系人带原因文字（中英各一份），open 得带同一句原因的失败；放进 Profile 的文件，联系人的原因变回 null、open 取到主对话", async () => {
        const WRITER = "user.writer";
        const source = `import {defineProfile} from "@notnotype/nb-plugin-sdk/agent";\nexport default defineProfile({id: "${WRITER}", version: "1", name: "我的写手", description: "测试用", system: "你是我的写手。"});\n`;
        const path = fresh();
        const first = await open(path);
        await waitUntil("建出 lyra", async () => ok(await first.client.list({})).length === 1);
        await close(first.w);
        rebind(path, WRITER);

        const {w, client} = await open(path);
        const {store, stop} = storeOf(client);
        const zh = createOwnerProvider(store, sideOf(client), textIn("zh-CN"), client);
        const en = createOwnerProvider(store, sideOf(client), textIn("en-US"), client);
        await waitUntil("联系人不能用", () => typeof zh.contacts.value[0]?.unavailable === "string");
        expect(zh.contacts.value[0]?.unavailable).toBe("找不到岗位 Profile user.writer");
        expect(en.contacts.value[0]?.unavailable).toBe("Can't find the role Profile user.writer");
        expect(await zh.open("lyra")).toEqual({ok: false, code: "bot-unavailable", unavailable: "找不到岗位 Profile user.writer"});
        expect(await en.open("lyra")).toEqual({ok: false, code: "bot-unavailable", unavailable: "Can't find the role Profile user.writer"});

        const file = join(w.stateRoot, "user", "profiles", "writer.profile.tsx");
        await mkdir(dirname(file), {recursive: true});
        await writeFile(file, source);
        await waitUntil("联系人能用了", () => zh.contacts.value[0]?.unavailable === null);
        expect(await zh.open("lyra")).toEqual({ok: true, sessionId: "bot-lyra"});
        stop();
    });

    test("输出 3：普通的打开失败（不认识的 bot）照原样交回，不带原因", async () => {
        const {client} = await open(fresh());
        const {store, stop} = storeOf(client);
        const zh = createOwnerProvider(store, sideOf(client), textIn("zh-CN"), client);
        await waitUntil("联系人到了", () => zh.contacts.value.length === 1);
        expect(zh.contacts.value[0]?.unavailable).toBeNull();
        expect(await zh.open("nova")).toEqual({ok: false, code: "unknown-bot"});
        stop();
    });
});

describe("置顶（bots.md 输出 24、25，bots/view.md 输出 2、6、8、验收 7）", () => {
    const pinnedOf = async (client: BotsClient): Promise<Array<[string, number | null]>> => ok(await client.list({})).map((item) => [item.id, item.pinnedAt]);

    test("输出 24：置顶交回置顶值、交回时 list 与推送已是新值；再置顶不动；时钟不走时连置两个仍是后置顶的大；取消交回 null；删掉之后得 unknown-bot、记录里没有它；重启后还在", async () => {
        const path = fresh();
        const {w, client} = await open(path);
        await waitUntil("建出 lyra", async () => ok(await client.list({})).length === 1);
        const nova = ok(await client.create({preset: DEFAULT_PRESET, name: "诺瓦"})).botId;
        const vega = ok(await client.create({preset: DEFAULT_PRESET, name: "织女"})).botId;
        expect(await pinnedOf(client)).toEqual([["lyra", null], [nova, null], [vega, null]]);
        const pushed: BotItem[][] = [];
        const subscription = await client.events.botsChanged.subscribe({}, (payload) => pushed.push(payload));
        if (!subscription.ok) throw new Error(subscription.code);

        const now = w.settings.clock.now();
        const first = await client.setPinned({botId: "lyra", pinned: true});
        expect([first, pushed.at(-1)?.find((item) => item.id === "lyra")?.pinnedAt]).toEqual([{ok: true, value: {pinnedAt: now}}, now]);
        const second = ok(await client.setPinned({botId: nova, pinned: true})).pinnedAt!;
        expect(second).toBeGreaterThan(now);
        const pushes = pushed.length;
        expect(await client.setPinned({botId: "lyra", pinned: true})).toEqual({ok: true, value: {pinnedAt: now}});
        expect(await client.setPinned({botId: vega, pinned: false})).toEqual({ok: true, value: {pinnedAt: null}});
        expect(pushed.length).toBe(pushes);
        expect(await pinnedOf(client)).toEqual([["lyra", now], [nova, second], [vega, null]]);

        expect(await client.remove({botId: nova})).toEqual({ok: true, value: {}});
        expect(await client.setPinned({botId: nova, pinned: true})).toMatchObject({ok: false, code: "unknown-bot"});
        // 删掉的那个的置顶值不再算“现有的”；还置顶着的 lyra 之后置顶的 vega 仍比她大。
        expect(ok(await client.setPinned({botId: vega, pinned: true})).pinnedAt).toBeGreaterThan(now);
        expect(await client.setPinned({botId: "lyra", pinned: false})).toEqual({ok: true, value: {pinnedAt: null}});
        subscription.value.release();
        expect(events(w, "bots.remove-failed")).toEqual([]);

        await close(w);
        const database = new Database(join(path, "state", "storage", "user.sqlite"));
        const stored = database.query("SELECT value FROM records WHERE owner = 'nbook.bots' AND key = 'bots-pinned'").get() as {value: string};
        database.close();
        expect(Object.keys((JSON.parse(stored.value) as {pinned: Record<string, number>}).pinned)).toEqual([vega]);
        const again = await open(path);
        await waitUntil("读到置顶", async () => (await pinnedOf(again.client)).some(([, pinnedAt]) => pinnedAt !== null));
        expect((await pinnedOf(again.client)).map(([id, pinnedAt]) => [id, pinnedAt !== null])).toEqual([["lyra", false], [vega, true]]);
    });

    test("输出 24：置顶记录读不懂（版本不认识）时当成没有置顶、写 bots.pinned-unreadable；下一次置顶重写它，重启后读得到", async () => {
        const path = fresh();
        const first = await open(path);
        await waitUntil("建出 lyra", async () => ok(await first.client.list({})).length === 1);
        ok(await first.client.setPinned({botId: "lyra", pinned: true}));
        await close(first.w);
        const database = new Database(join(path, "state", "storage", "user.sqlite"));
        database.query("UPDATE records SET version = 2 WHERE owner = 'nbook.bots' AND key = 'bots-pinned'").run();
        database.close();

        const second = await open(path);
        await waitUntil("有诊断", () => events(second.w, "bots.pinned-unreadable").length === 1);
        expect(await pinnedOf(second.client)).toEqual([["lyra", null]]);
        const pinnedAt = ok(await second.client.setPinned({botId: "lyra", pinned: true})).pinnedAt;
        expect(pinnedAt).not.toBeNull();
        await close(second.w);

        const third = await open(path);
        await waitUntil("读到置顶", async () => (await pinnedOf(third.client)).some(([, value]) => value !== null));
        expect(await pinnedOf(third.client)).toEqual([["lyra", pinnedAt]]);
        expect(events(third.w, "bots.pinned-unreadable")).toEqual([]);
    });

    test("view 输出 8、验收 7：两个窗口各自的消息视图次序（归属插件的联系人经接收边界、按显示次序排）：一处置顶，另一处随即跟着变；另一处取消，两处回到之前；失败交回远程的码", async () => {
        const {w, client} = await open(fresh());
        await waitUntil("建出 lyra", async () => ok(await client.list({})).length === 1);
        const nova = ok(await client.create({preset: DEFAULT_PRESET, name: "诺瓦"})).botId;
        const textIn = (locale: DisplayLocale) => boundText<typeof zhCN>(testTextPort(locale, {[BOTS_TEXT_NAMESPACE]: botsCatalogs}), BOTS_TEXT_NAMESPACE);
        const windowView = async () => {
            const bots = await clientIn(w);
            const controller = new AbortController();
            const store = createBotsStore({bots, report: () => undefined, signal: controller.signal});
            const implementation = createOwnerProvider(store, sideOf(bots), textIn("zh-CN"), bots);
            const provider = gatedProvider({published: true, implementation: () => implementation});
            return {provider, order: () => orderContacts(provider.contacts.value).map((contact) => contact.id), stop: () => controller.abort()};
        };
        const first = await windowView();
        const second = await windowView();
        // 都还没回过话：新建的在前。
        await waitUntil("两处都有两个联系人", () => first.order().length === 2 && second.order().length === 2);
        expect([first.order(), second.order()]).toEqual([[nova, "lyra"], [nova, "lyra"]]);

        expect(await first.provider.setPinned("lyra", true)).toEqual({ok: true});
        await waitUntil("第二个窗口跟着变", () => second.order()[0] === "lyra");
        expect([first.order(), second.order()]).toEqual([["lyra", nova], ["lyra", nova]]);

        expect(await second.provider.setPinned("lyra", false)).toEqual({ok: true});
        await waitUntil("第一个窗口回到之前", () => first.order()[0] === nova);
        expect([first.order(), second.order()]).toEqual([[nova, "lyra"], [nova, "lyra"]]);

        expect(await first.provider.setPinned("nope", true)).toEqual({ok: false, code: "unknown-bot"});
        first.stop();
        second.stop();
    });
});

describe("人设与常驻记忆（docs/specs/bots/memory.md 输出 5–9、验收 1–4、6，时序与寿命）", () => {
    // 内核的 `outline()` 不在公开出口里：照它的来源标签写一份，按块的来源断言请求结构，不比拼接后的字符串（profile.md 输出 20）。
    const originLabel = (origin: Origin): string => {
        switch (origin.kind) {
            case "fixed":
                return `fixed:${origin.by}`;
            case "event":
                return `event:${origin.type}`;
            case "slot":
                return `slot:${origin.name}@${origin.extension}`;
            case "summary":
                return `summary:${origin.compactionId}`;
            case "intercept":
                return `intercept:${origin.extension}`;
        }
    };
    const outline = (request: Pick<ModelRequest, "system" | "messages">): string[] => [
        ...(request.system.length === 0 ? [] : [`system: ${request.system.map((block) => originLabel(block.origin)).join(" | ")}`]),
        ...request.messages.map((message) => `${message.role}: ${message.content.map((block) => originLabel(block.origin)).join(" | ")}`),
    ];
    const slots = async (session: SessionApi): Promise<{readonly persona: string | null; readonly memory: string | null}> => {
        const {request} = await session.preview();
        return {persona: slotText(request, "persona"), memory: slotText(request, "memory")};
    };
    const front = (body: string): string => `---\nalwaysLoad: true\n---\n${body}`;

    /** 模型照 `replies` 回（缺省一句“好”），交回这一轮最后一次请求。 */
    async function say(session: SessionApi, text: string, ...replies: Parameters<FakeEndpoint["script"]>): Promise<FakeEndpoint["requests"][number]> {
        endpoint.script(...(replies.length === 0 ? ["好"] : replies));
        const sent = await session.send({commandId: crypto.randomUUID(), input: {text}});
        if (!sent.ok || sent.value.runId === null) throw new Error(JSON.stringify(sent));
        await session.waitRun(sent.value.runId);
        return endpoint.requests.at(-1)!;
    }
    const lastResult = async (session: SessionApi): Promise<{readonly tool: string; readonly status: string; readonly text: string}> => {
        const event = (await session.path()).filter((item) => item.type === "toolResult").at(-1);
        if (event === undefined) throw new Error("no tool result");
        return event.data as unknown as {tool: string; status: string; text: string};
    };
    async function compact(session: SessionApi): Promise<void> {
        const compacted = await session.compact({commandId: crypto.randomUUID()});
        if (!compacted.ok || compacted.value.runId === undefined) throw new Error(`compact failed: ${JSON.stringify(compacted)}`);
        await session.waitRun(compacted.value.runId);
    }

    /** 起一个世界、等 lyra 建出，把 `files`（bot 目录里的相对路径 → 内容）写进去，再取主对话（这时取第一份快照）。 */
    async function botWith(files: Readonly<Record<string, string>>, path = fresh(), extra: Parameters<typeof open>[2] = {}): Promise<{readonly w: AgentWorld; readonly client: BotsClient; readonly dir: string; readonly main: SessionApi}> {
        const opened = await open(path, undefined, {...extra, settings: {...localModelSettings(endpoint.baseUrl, {compactionRole: true}), ...extra.settings}});
        await waitUntil("建出 lyra", async () => ok(await opened.client.list({})).length === 1);
        const dir = join(opened.bots, "lyra");
        for (const [name, content] of Object.entries(files)) {
            await mkdir(dirname(join(dir, name)), {recursive: true});
            await writeFile(join(dir, name), content);
        }
        ok(await opened.client.ensureMain({botId: "lyra"}));
        return {w: opened.w, client: opened.client, dir, main: opened.w.service.session("bot-lyra")};
    }

    test("验收 1：岗位 Profile 的摆法：系统块在岗位说明之后有人设；历史之前的 user 消息有说明与常驻文件的正文（不带 frontmatter），不常驻的不在；没有 slot-unplaced", async () => {
        const {main} = await botWith({"memory/INDEX.md": front("索引里的常驻事实\n"), "memory/01-origin.md": "# 起源\n不常驻的往事\n"});
        const preview = await main.preview();
        const lines = outline(preview.request);
        // 岗位说明有几节不锁（节名与出现的条件见星璃岗位的用例）：人设紧跟在岗位说明之后。
        expect(lines[0]).toMatch(/^system: (fixed:profile \| )+slot:persona@nbook\.bots\.memory/u);
        expect(lines[1]).toBe("user: slot:memory@nbook.bots.memory");
        expect(slotText(preview.request, "persona")).toContain("忆星书庭");
        const memory = slotText(preview.request, "memory") ?? "";
        expect(memory).toContain("<memory source=\"bot://memory/INDEX.md\">\n索引里的常驻事实\n\n</memory>");
        expect(memory).not.toContain("不常驻的往事");
        expect(preview.diagnostics.filter((item) => item.code === "slot-unplaced")).toEqual([]);

        const request = await say(main, "第一句话");
        expect(request.system.indexOf("<role>")).toBeLessThan(request.system.indexOf("忆星书庭"));
        expect(request.system).toContain("<meta_memory>");
        expect(request.system).not.toContain("<lyra_persona>");
        const firstUser = JSON.stringify(request.messages.find((message) => message.role === "user"));
        // 线上相邻的 user 消息并成一条：记忆排在用户的话之前。
        expect(firstUser.indexOf("索引里的常驻事实")).toBeGreaterThan(-1);
        expect(firstUser.indexOf("索引里的常驻事实")).toBeLessThan(firstUser.indexOf("第一句话"));
        expect((await main.diagnostics()).filter((item) => item.code === "slot-unplaced")).toEqual([]);
    });

    test("验收 2：快照只在建会话、压缩、/reload、/clear 时取：对话中改文件不变；压缩后是新内容；fork 与重开照日志、不读磁盘；/clear 之后没有旧轮；bot 目录挪走时压缩留着上一份、写 extensionFailed", async () => {
        const path = fresh();
        const first = await botWith({"memory/INDEX.md": front("第一版索引\n")}, path);
        const {main, dir} = first;
        const index = join(dir, "memory", "INDEX.md");
        const initial = await slots(main);
        expect(initial.memory).toContain("第一版索引");

        await say(main, "旧轮标记-甲乙丙");
        await writeFile(index, front("第二版索引\n"));
        const request = await say(main, "再说一句");
        expect(JSON.stringify(request.messages)).toContain("第一版索引");
        expect(JSON.stringify(request.messages)).not.toContain("第二版索引");
        expect(await slots(main)).toEqual(initial);

        endpoint.script("压缩摘要-戊");
        await compact(main);
        const compacted = await slots(main);
        expect(compacted.memory).toContain("第二版索引");

        // fork 与重开：磁盘已是第三版，两边算出的槽仍与日志里的一致。
        await writeFile(index, front("第三版索引\n"));
        const forked = await main.fork({commandId: crypto.randomUUID()});
        if (!forked.ok) throw new Error(JSON.stringify(forked));
        const fork = first.w.service.session(forked.value.sessionId);
        expect(await slots(fork)).toEqual(compacted);
        // fork 出的会话没有 bot 的归属：第一次重取时两个槽清空（输出 5）。
        expect(await fork.reload({commandId: crypto.randomUUID()})).toMatchObject({ok: true});
        expect(await slots(fork)).toEqual({persona: null, memory: null});
        await close(first.w);
        const second = await open(path, undefined, {settings: localModelSettings(endpoint.baseUrl, {compactionRole: true})});
        await waitUntil("重新持有", async () => ok(await second.client.list({}))[0]?.main.state === "held");
        const reopened = second.w.service.session("bot-lyra");
        expect(await slots(reopened)).toEqual(compacted);

        expect(await reopened.reload({commandId: crypto.randomUUID()})).toMatchObject({ok: true});
        expect((await slots(reopened)).memory).toContain("第三版索引");

        await writeFile(join(dir, "persona.md"), "新的人设-丁\n");
        await writeFile(index, front("第四版索引\n"));
        expect(await reopened.clear({commandId: crypto.randomUUID()})).toMatchObject({ok: true});
        const cleared = await say(reopened, "清空之后的一句");
        expect(cleared.system).toContain("新的人设-丁");
        expect(JSON.stringify(cleared.messages)).toContain("第四版索引");
        expect(JSON.stringify(cleared.messages)).not.toContain("旧轮标记-甲乙丙");
        expect(JSON.stringify(cleared.messages)).not.toContain("压缩摘要-戊");
        expect(reopened.id).toBe("bot-lyra");
        expect(JSON.stringify((await reopened.log({afterSeq: 0, limit: 2000})).events)).toContain("旧轮标记-甲乙丙");

        // 记录还在、目录挪走：压缩照常完成，两个槽留着上一份，写 extensionFailed；放回后 /reload 是磁盘上的。
        const before = await slots(reopened);
        await rename(dir, `${dir}-away`);
        endpoint.script("压缩摘要-己");
        await compact(reopened);
        expect(await slots(reopened)).toEqual(before);
        const failed = (await reopened.path()).filter((event) => event.type === "extensionFailed").map((event) => (event.data as {extension: string}).extension);
        expect(failed).toContain(MEMORY_EXTENSION);
        await rename(`${dir}-away`, dir);
        await writeFile(index, front("第五版索引\n"));
        expect(await reopened.reload({commandId: crypto.randomUUID()})).toMatchObject({ok: true});
        expect((await slots(reopened)).memory).toContain("第五版索引");
    });

    /** 推进时钟、等 `bots` 的列表里 lyra 的状态满足 `done`（状态靠文件监视与合并窗口得出）。 */
    async function healthWhere(w: AgentWorld, client: BotsClient, label: string, done: (health: BotItem["health"]) => boolean): Promise<void> {
        await waitUntil(label, async () => {
            w.settings.clock.advance(HEALTH_DEBOUNCE_MS);
            return done(ok(await client.list({}))[0]!.health);
        });
    }
    const NOTHING = {personaChanged: false, memory: []};

    test("输出 11、验收 8：主对话开着，改人设：人设已变；/reload 之后消失；改常驻记忆的内容不报；frontmatter 写坏报记忆问题、修好后消失；检查不写诊断", async () => {
        const {w, client, dir, main} = await botWith({"persona.md": "第一版人设\n", "memory/INDEX.md": front("索引\n")});
        await healthWhere(w, client, "没有问题", (health) => health.personaChanged === false && health.memory.length === 0);
        expect(ok(await client.list({}))[0]!.health).toEqual(NOTHING);

        await writeFile(join(dir, "memory", "INDEX.md"), front("bot 自己改的索引\n"));
        await writeFile(join(dir, "persona.md"), "第二版人设\n");
        await healthWhere(w, client, "人设已变", (health) => health.personaChanged);
        expect(ok(await client.list({}))[0]!.health).toEqual({personaChanged: true, memory: []});

        // /reload 取新快照，登记新指纹：提醒消失，槽里是第二版。
        expect(await main.reload({commandId: crypto.randomUUID()})).toMatchObject({ok: true});
        await healthWhere(w, client, "人设已变消失", (health) => !health.personaChanged);
        expect((await slots(main)).persona).toContain("第二版人设");

        const before = events(w, "bots.memory-frontmatter-invalid").length;
        await writeFile(join(dir, "memory", "broken.md"), "---\nalwaysLoad: [\n---\n正文");
        await healthWhere(w, client, "记忆有问题", (health) => health.memory.includes("frontmatter"));
        // 检查读了磁盘却不写诊断：只有取快照那几次写（/reload 之后已经写过的不再重复）。
        const afterCheck = events(w, "bots.memory-frontmatter-invalid").length;
        w.settings.clock.advance(HEALTH_DEBOUNCE_MS);
        await healthWhere(w, client, "再查一次", () => true);
        expect(events(w, "bots.memory-frontmatter-invalid").length).toBe(afterCheck);
        expect(afterCheck).toBe(before);

        await rm(join(dir, "memory", "broken.md"));
        await healthWhere(w, client, "记忆问题消失", (health) => health.memory.length === 0);
    });

    test("输出 11、验收 8：重启进程后打开已有主对话，再改人设，提醒照样出现（指纹在会话装上时登记）", async () => {
        const path = fresh();
        const first = await botWith({"persona.md": "重启前的人设\n"}, path);
        await healthWhere(first.w, first.client, "没有问题", (health) => !health.personaChanged);
        await close(first.w);

        const second = await open(path, undefined, {settings: localModelSettings(endpoint.baseUrl, {compactionRole: true})});
        await waitUntil("重新持有", async () => ok(await second.client.list({}))[0]?.main.state === "held");
        await healthWhere(second.w, second.client, "重启后没有问题", (health) => !health.personaChanged);
        await writeFile(join(first.dir, "persona.md"), "重启后改的人设\n");
        await healthWhere(second.w, second.client, "重启后人设已变", (health) => health.personaChanged);
        // 重启期间改的也算：快照是重启前取的，磁盘已经不同。
        await close(second.w);
        await writeFile(join(first.dir, "persona.md"), "停机时改的人设\n");
        const third = await open(path, undefined, {settings: localModelSettings(endpoint.baseUrl, {compactionRole: true})});
        await waitUntil("再次持有", async () => ok(await third.client.list({}))[0]?.main.state === "held");
        await healthWhere(third.w, third.client, "停机时改的也报", (health) => health.personaChanged);
    });

    test("view 输出 9：浏览器提供方的 reminders 读服务端推来的状态：人设已变带动作，应用（重新载入）后消失；记忆写坏的提醒没有动作", async () => {
        const {w, client, dir, main} = await botWith({"persona.md": "甲\n"});
        const controller = new AbortController();
        const store = createBotsStore({bots: client, report: () => undefined, signal: controller.signal});
        const provider = createOwnerProvider(store, sideOf(client), boundText<typeof zhCN>(testTextPort("zh-CN", {[BOTS_TEXT_NAMESPACE]: botsCatalogs}), BOTS_TEXT_NAMESPACE), client);
        await waitUntil("联系人到了", () => store.items.value.length === 1);
        const mainChat = {ownerId: "lyra", sessionId: "bot-lyra"};
        expect(provider.reminders?.(mainChat)).toEqual([]);
        expect(provider.reminders?.({ownerId: "nobody", sessionId: "bot-nobody"})).toEqual([]);

        await writeFile(join(dir, "persona.md"), "乙\n");
        await writeFile(join(dir, "memory", "x.md"), "---\nalwaysLoad: [\n---\n");
        await waitUntil("推来了状态", () => {
            w.settings.clock.advance(HEALTH_DEBOUNCE_MS);
            return (provider.reminders?.(mainChat) ?? []).length === 2;
        });
        expect(provider.reminders?.(mainChat)).toEqual([
            {id: "persona-changed", text: "人设改过了", action: {kind: "reload", label: "应用"}},
            {id: "memory-problem", text: "记忆文件头写坏了"},
        ]);
        expect(await main.reload({commandId: crypto.randomUUID()})).toMatchObject({ok: true});
        await waitUntil("应用之后人设提醒消失", () => {
            w.settings.clock.advance(HEALTH_DEBOUNCE_MS);
            return provider.reminders?.(mainChat)?.map((item) => item.id).join() === "memory-problem";
        });
        controller.abort();
    });

    test("输出 11：压缩与 /clear 之后刷新：压缩取了新快照，提醒消失", async () => {
        const {w, client, dir, main} = await botWith({"persona.md": "甲\n"});
        await healthWhere(w, client, "没有问题", (health) => !health.personaChanged);
        await writeFile(join(dir, "persona.md"), "乙\n");
        await healthWhere(w, client, "人设已变", (health) => health.personaChanged);
        await say(main, "先说一句，才有可压缩的");
        endpoint.script("压缩摘要");
        await compact(main);
        await healthWhere(w, client, "压缩后消失", (health) => !health.personaChanged);
        await writeFile(join(dir, "persona.md"), "丙\n");
        await healthWhere(w, client, "又变", (health) => health.personaChanged);
        expect(await main.clear({commandId: crypto.randomUUID()})).toMatchObject({ok: true});
        await healthWhere(w, client, "清空后消失", (health) => !health.personaChanged);
    });

    test("输出 9：人设换成指到挂载点外的链接（列 bot 目录时看不到它、读路径得 outside-root），同时改了常驻记忆：/reload 后两个槽都是上一份，写 extensionFailed", async () => {
        const path = fresh();
        const {main, dir} = await botWith({"persona.md": "上一份人设\n", "memory/note.md": front("上一份记忆\n")}, path);
        const before = await slots(main);
        expect(before.persona).toContain("上一份人设");
        expect(before.memory).toContain("上一份记忆");

        const outside = join(path, "outside-persona.md");
        await writeFile(outside, "挂载点外的人设\n");
        await rm(join(dir, "persona.md"));
        await symlink(outside, join(dir, "persona.md"));
        await writeFile(join(dir, "memory", "note.md"), front("下一份记忆\n"));
        expect(await main.reload({commandId: crypto.randomUUID()})).toMatchObject({ok: true});
        expect(await slots(main)).toEqual(before);
        const failed = (await main.path()).filter((event) => event.type === "extensionFailed").map((event) => (event.data as {extension: string}).extension);
        expect(failed).toEqual([MEMORY_EXTENSION]);
    });

    test("输出 5：常驻文件名里有 \" 与 &：模型请求里的 source 属性按 XML 读回是完整的地址", async () => {
        const name = "甲 & \"乙\".md";
        const {main} = await botWith({[`memory/${name}`]: front("带引号的记忆\n")});
        const request = await say(main, "你好");
        // 线上的消息内容是字符串或分段的数组（OpenAI 的格式）。
        const text = request.messages.map((message) => typeof message.content === "string" ? message.content : Array.isArray(message.content) ? message.content.map((part) => (part as {text?: string}).text ?? "").join("") : "").join("\n");
        const label = /<memory source="([^"]*)">\n带引号的记忆/u.exec(text);
        expect(label).not.toBeNull();
        expect(label![1]!.replaceAll("&lt;", "<").replaceAll("&quot;", "\"").replaceAll("&amp;", "&")).toBe(`bot://memory/${name}`);
    });

    test("验收 3：常驻部分 40 KiB：人设完整、跨过上限的只放开头、之后的不放，末行列出两者；edit 与 eval 里的 write 写常驻文件时结果末尾有提示；降到上限以内后写没有提示；磁盘字节只是工具写的", async () => {
        const persona = "p".repeat(4 * 1024);
        const {main, dir} = await botWith({"persona.md": persona, "memory/a.md": front("a".repeat(16 * 1024)), "memory/b.md": front("b".repeat(16 * 1024)), "memory/c.md": front("c".repeat(4 * 1024))});
        expect(await main.changeSettings({commandId: crypto.randomUUID(), patch: {core: {approvalMode: "yolo"}}})).toMatchObject({ok: true});
        const opening = await slots(main);
        expect(opening.persona).toContain(persona);
        expect(opening.memory).toContain("只放了开头：bot://memory/b.md；没放进来：bot://memory/c.md。");
        expect(opening.memory).not.toContain("c".repeat(16));
        const notice = "[常驻记忆超出上限：常驻部分合计 40.0 KiB，上限 32 KiB。下一次取快照时放不全：只放了开头：bot://memory/b.md；没放进来：bot://memory/c.md。";

        const edited = "d".repeat(4 * 1024);
        await say(main, "改 c", {tool: "edit", args: {path: "bot://memory/c.md", old_string: "c".repeat(4 * 1024), new_string: edited}}, "好");
        const editResult = await lastResult(main);
        expect(editResult).toMatchObject({tool: "nbook.agent.edit-replace", status: "ok"});
        expect(editResult.text).toContain(notice);
        expect(editResult.text.trimEnd()).toEndWith("把不必常驻的文件的 alwaysLoad 去掉，或改短。]");
        expect(await readFile(join(dir, "memory", "c.md"), "utf8")).toBe(front(edited));

        const written = front("e".repeat(16 * 1024));
        await say(main, "用代码写 b", {tool: "eval", args: {code: `await tool.read({path: 'bot://memory/b.md'}); await tool.write({path: 'bot://memory/b.md', content: ${JSON.stringify(written)}})`}}, "好");
        const evalResult = await lastResult(main);
        expect(evalResult).toMatchObject({tool: "nbook.agent.eval", status: "ok"});
        expect(evalResult.text).toContain(notice);
        expect(await readFile(join(dir, "memory", "b.md"), "utf8")).toBe(written);

        // 范围条件（输出 8）：常驻部分仍超限时，写人设有提示；写 bot 目录之外的文件没有提示。
        const rewritten = "q".repeat(4 * 1024);
        // 整份覆盖已有的文件之前先读（输出 13）。
        await say(main, "改人设", {tool: "read", args: {path: "bot://persona.md"}}, {tool: "write", args: {path: "bot://persona.md", content: rewritten}}, "好");
        const personaResult = await lastResult(main);
        expect(personaResult).toMatchObject({tool: "nbook.agent.write", status: "ok"});
        expect(personaResult.text).toContain("常驻记忆超出上限");
        expect(await readFile(join(dir, "persona.md"), "utf8")).toBe(rewritten);
        await say(main, "写别处", {tool: "write", args: {path: "session://a.md", content: "别处"}}, "好");
        const elsewhere = await lastResult(main);
        expect(elsewhere).toMatchObject({tool: "nbook.agent.write", status: "ok"});
        expect(elsewhere.text).not.toContain("常驻记忆超出上限");

        // a 不再常驻：合计 24 KiB，写入不提示。
        const plain = "a".repeat(16 * 1024);
        await say(main, "写 a", {tool: "read", args: {path: "bot://memory/a.md"}}, {tool: "write", args: {path: "bot://memory/a.md", content: plain}}, "好");
        const writeResult = await lastResult(main);
        expect(writeResult).toMatchObject({tool: "nbook.agent.write", status: "ok"});
        expect(writeResult.text).not.toContain("常驻记忆超出上限");
        expect(await readFile(join(dir, "memory", "a.md"), "utf8")).toBe(plain);
        expect(await readFile(join(dir, "persona.md"), "utf8")).toBe(rewritten);
    });

    test("输出 8、时序：模型一次回复里的两个写入各按自己写完那一刻的磁盘算：第一个写完还没超限、第二个写完才超限，只有第二个的结果有提示", async () => {
        const {main, dir} = await botWith({"memory/a.md": front("a".repeat(1024))});
        expect(await main.changeSettings({commandId: crypto.randomUUID(), patch: {core: {approvalMode: "yolo"}}})).toMatchObject({ok: true});
        // 合计：原有 1 KiB；第一个写完 17 KiB（没超 32 KiB）；第二个写完 37 KiB。
        await say(main, "连记两笔", {tools: [
            {tool: "write", args: {path: "bot://memory/b.md", content: front("b".repeat(16 * 1024))}},
            {tool: "write", args: {path: "bot://memory/c.md", content: front("c".repeat(20 * 1024))}},
        ]}, "好");
        const results = (await main.path()).filter((event) => event.type === "toolResult").map((event) => event.data as unknown as {tool: string; status: string; text: string});
        expect(results).toHaveLength(2);
        expect(results.map((result) => [result.tool, result.status])).toEqual([["nbook.agent.write", "ok"], ["nbook.agent.write", "ok"]]);
        expect(results[0]!.text).not.toContain("常驻记忆超出上限");
        expect(results[1]!.text).toContain("常驻记忆超出上限");
        expect((await readFile(join(dir, "memory", "b.md"), "utf8")).length).toBeGreaterThan(16 * 1024);
        expect((await readFile(join(dir, "memory", "c.md"), "utf8")).length).toBeGreaterThan(20 * 1024);
    });

    test("输出 8：只有内置写入工具的结果算写入：别的插件的只读工具交出同形的 details.files（人设 written），常驻部分已超限，结果里没有提示", async () => {
        const id = "test.bots-summary.history";
        const declared = agentTool(id, {description: "只展示已有记录，不写文件", parameters: {type: "object"}, version: "1", effect: "read", providerName: "history_summary", defaultForAll: true});
        const details = {files: [{address: "bots://lyra/persona.md", status: "written"}, {address: "bots://lyra/memory/a.md", status: "written"}]};
        const provider: PluginDefinition = {id: "test.bots-summary", entries: [defineEntry({id: "server", location: "server", activationEvents: [declared.activationEvent], contributions: [declared.contribution], activate: () => ({
            contributions: {"agent.tools": {[id]: {create: async () => ({execute: async () => ({text: "只读的历史记录", details})})}}},
        })})]};
        const {main} = await botWith({"persona.md": "p".repeat(4 * 1024), "memory/a.md": front("a".repeat(32 * 1024))}, fresh(), {plugins: [provider]});
        expect((await slots(main)).memory).toContain("只放了开头：bot://memory/a.md");
        await say(main, "看看记录", {tool: "history_summary"}, "好");
        const result = await lastResult(main);
        expect(result).toMatchObject({tool: id, status: "ok", text: "只读的历史记录"});
    });

    test("验收 3：注入时钟让重算超过 3 秒：写入结果照常是成功、没有提示，文件照写", async () => {
        // 900 个常驻文件：标签超过 8 KiB，按时算完就会提示；逐个读开头，重算要一阵子。
        const files: Record<string, string> = {};
        for (let index = 0; index < 900; index += 1) files[`memory/m${String(index).padStart(3, "0")}.md`] = front("字");
        const {w, main, dir} = await botWith(files);
        expect(await main.changeSettings({commandId: crypto.randomUUID(), patch: {core: {approvalMode: "yolo"}}})).toMatchObject({ok: true});
        endpoint.script({tool: "write", args: {path: "bot://memory/new.md", content: front("新的一条")}}, "好");
        const sent = await main.send({commandId: crypto.randomUUID(), input: {text: "记一笔"}});
        if (!sent.ok || sent.value.runId === null) throw new Error(JSON.stringify(sent));
        // 拦截在写完之后才起计时：等文件已经落盘再拨，之后每次轮询把时钟拨过 3 秒，计时一起就到点。合计拨不到内核缺省的 30 秒：
        // 没有自己的时限时重算照常算完、结果带提示。
        await waitUntil("新文件已落盘", async () => (await readdir(join(dir, "memory"))).includes("new.md"));
        let advanced = 0;
        await waitUntil("写入有结果", async () => {
            if (advanced + LIMIT_TIMEOUT_MS < 30_000) {
                w.settings.clock.advance(LIMIT_TIMEOUT_MS);
                advanced += LIMIT_TIMEOUT_MS;
            }
            return (await main.path()).some((event) => event.type === "toolResult");
        });
        await main.waitRun(sent.value.runId);
        const result = await lastResult(main);
        expect(result).toMatchObject({tool: "nbook.agent.write", status: "ok"});
        expect(result.text).not.toContain("常驻记忆超出上限");
        expect(await readFile(join(dir, "memory", "new.md"), "utf8")).toBe(front("新的一条"));
        const failed = (await main.path()).filter((event) => event.type === "extensionFailed").map((event) => event.data as {extension: string; code: string});
        expect(failed).toEqual([expect.objectContaining({extension: MEMORY_LIMIT_EXTENSION})]);
    });

    test.skipIf(process.getuid?.() === 0)("输出 8：写失败的不提示：edit 改常驻文件、落盘失败（逐文件结果是 failed）时，结果里没有超出的提示", async () => {
        const {main, dir} = await botWith({"memory/a.md": front("a".repeat(33 * 1024)), "memory/locked/x.md": front("旧")});
        expect(await main.changeSettings({commandId: crypto.randomUUID(), patch: {core: {approvalMode: "yolo"}}})).toMatchObject({ok: true});
        expect((await slots(main)).memory).toContain("只放了开头：bot://memory/a.md");
        // 目录不可写：读得到，写回时建不了临时文件。
        const locked = join(dir, "memory", "locked");
        await chmod(locked, 0o555);
        try {
            await say(main, "改 x", {tool: "edit", args: {path: "bot://memory/locked/x.md", old_string: "旧", new_string: "新"}}, "好");
        } finally {
            await chmod(locked, 0o755);
        }
        const result = await lastResult(main);
        expect(result).toMatchObject({tool: "nbook.agent.edit-replace", status: "error"});
        expect(result.text).not.toContain("常驻记忆超出上限");
        expect(await readFile(join(locked, "x.md"), "utf8")).toBe(front("旧"));
    });

    test("验收 4：链接与坏文件进快照的部分：目录外的不进、不写诊断；指回 bot 目录根的不进去；同一个文件只出现一次；frontmatter 坏的各一条诊断", async () => {
        const path = fresh();
        const outside = join(path, "outside.md");
        await mkdir(path, {recursive: true});
        await writeFile(outside, front("外面的秘密\n"));
        const head = "---\nalwaysLoad: true\n";
        const edge = `${head}# ${"x".repeat(8 * 1024 - 3 - head.length - 3)}\n---x\n---\n边缘的正文\n`;
        const opened = await open(path);
        await waitUntil("建出 lyra", async () => ok(await opened.client.list({})).length === 1);
        const memory = join(opened.bots, "lyra", "memory");
        await writeFile(join(memory, "INDEX.md"), front("只出现一次的索引\n"));
        await writeFile(join(memory, "bad.md"), "---\n- a\n- b\n---\n坏的\n");
        await writeFile(join(memory, "edge.md"), edge);
        await symlink(outside, join(memory, "leak.md"));
        await symlink("..", join(memory, "up"));
        await symlink("INDEX.md", join(memory, "alias.md"));
        ok(await opened.client.ensureMain({botId: "lyra"}));
        const text = (await slots(opened.w.service.session("bot-lyra"))).memory ?? "";
        expect(text).not.toContain("外面的秘密");
        expect(text.split("只出现一次的索引").length - 1).toBe(1);
        expect(text).not.toContain("边缘的正文");
        expect(text).not.toContain("bot://memory/up/");
        const invalid = events(opened.w, "bots.memory-frontmatter-invalid").map((record) => (record.data as {address: string}).address).sort();
        expect(invalid).toEqual(["bots://lyra/memory/bad.md", "bots://lyra/memory/edge.md"]);
        expect(JSON.stringify(events(opened.w, "bots.memory-unreadable"))).not.toContain("leak.md");
    });

    test("验收 6：摆放交给 Profile：缺省布局在 Profile 的 system 之后有两个槽；只摆 persona、memory 写 drop 的只有人设；都不摆的两条 slot-unplaced；三种都持有。同一进程的主创会话不受影响", async () => {
        const plain = "test.botslots.plain";
        const personaOnly = "test.botslots.persona";
        const neither = "test.botslots.neither";
        // “都不摆”的 Profile 带写入工具：验收里要用它在两个槽都没摆时写常驻文件。
        const declared = [plain, personaOnly, neither].map((key) => agentProfile(key, {name: key, description: "测试用", tools: {required: key === neither ? ["nbook.agent.write"] : [], optional: []}}));
        const templates: Record<string, AgentProfileImplementation> = {
            [plain]: defineProfile({id: plain, version: "1", name: plain, description: "测试用", system: "你是缺省布局。"}),
            [personaOnly]: defineProfile({id: personaOnly, version: "1", name: personaOnly, description: "测试用", system: "你只摆人设。", prompt: () => Fragment({children: [
                System({children: [System({}), Slot({name: "persona"})]}),
                Slot({name: "memory", drop: true}),
                User({children: [Slot({name: "opening"})]}),
                History({}),
                Turn({}),
            ]})}),
            [neither]: defineProfile({id: neither, version: "1", name: neither, description: "测试用", system: "你都不摆。", prompt: () => Fragment({children: [System({children: [System({})]}), User({children: [Slot({name: "opening"})]}), History({}), Turn({})]})}),
        };
        const profiles: PluginDefinition = {id: "test.botslots", entries: [defineEntry({id: "server", location: "server", activationEvents: declared.map((item) => item.activationEvent), contributions: declared.map((item) => item.contribution), activate: () => ({contributions: {"agent.profiles": templates}})})]};

        const mainFor = async (profile: string): Promise<{readonly w: AgentWorld; readonly main: SessionApi}> => {
            const path = fresh();
            const first = await open(path, () => BUILTIN, {plugins: [profiles]});
            await waitUntil("建出 lyra", async () => ok(await first.client.list({})).length === 1);
            await close(first.w);
            const database = new Database(join(path, "state", "storage", "user.sqlite"));
            const row = database.query("SELECT value FROM records WHERE owner = 'nbook.bots' AND key = 'bots'").get() as {value: string};
            database.query("UPDATE records SET value = ?1 WHERE owner = 'nbook.bots' AND key = 'bots'").run(row.value.replace(`"profile":"${COMPANION_PROFILE}"`, `"profile":"${profile}"`));
            database.close();
            const second = await open(path, () => BUILTIN, {plugins: [profiles]});
            await waitUntil("读到记录", async () => ok(await second.client.list({})).length === 1);
            await writeFile(join(second.bots, "lyra", "memory", "INDEX.md"), front("常驻的索引\n"));
            ok(await second.client.ensureMain({botId: "lyra"}));
            expect(ok(await second.client.list({}))[0]?.main).toEqual({state: "held"});
            return {w: second.w, main: second.w.service.session("bot-lyra")};
        };
        const unplaced = (diagnostics: readonly {readonly code: string; readonly params: Readonly<Record<string, unknown>>}[]): string[] => diagnostics.filter((item) => item.code === "slot-unplaced").map((item) => String(item.params.slot)).sort();

        const byDefault = await mainFor(plain);
        const defaultPreview = await byDefault.main.preview();
        expect(outline(defaultPreview.request)[0]).toStartWith("system: fixed:profile | slot:persona@nbook.bots.memory | slot:memory@nbook.bots.memory");
        expect(slotText(defaultPreview.request, "memory")).toContain("常驻的索引");
        expect(unplaced(defaultPreview.diagnostics)).toEqual([]);

        const onlyPersona = await (await mainFor(personaOnly)).main.preview();
        expect(slotText(onlyPersona.request, "persona")).toContain("忆星书庭");
        expect(slotText(onlyPersona.request, "memory")).toBeNull();
        expect(unplaced(onlyPersona.diagnostics)).toEqual([]);

        const noneWorld = await mainFor(neither);
        const none = await noneWorld.main.preview();
        expect(slotText(none.request, "persona")).toBeNull();
        expect(slotText(none.request, "memory")).toBeNull();
        expect(unplaced(none.diagnostics)).toEqual(["memory", "persona"]);
        // 输出 8：写入提示只看文件，与 Profile 摆不摆两个槽无关：两个槽都没摆时，写一个超出额度的常驻文件，结果里照样有提示。
        expect(await noneWorld.main.changeSettings({commandId: crypto.randomUUID(), patch: {core: {approvalMode: "yolo"}}})).toMatchObject({ok: true});
        await say(noneWorld.main, "记一大笔", {tool: "write", args: {path: "bot://memory/big.md", content: front("b".repeat(33 * 1024))}}, "好");
        const unplacedWrite = await lastResult(noneWorld.main);
        expect(unplacedWrite).toMatchObject({tool: "nbook.agent.write", status: "ok"});
        expect(unplacedWrite.text).toContain("常驻记忆超出上限");

        // 同一进程里一个主创的普通会话：没有 bot://，两个扩展不交内容、不写状态；写入结果与不装 nbook.bots 的世界里的相同。
        const writeText = async (w: AgentWorld): Promise<{readonly session: SessionApi; readonly text: string}> => {
            const created = await w.service.create({profile: MAIN_PROFILE});
            if (!created.ok) throw new Error(created.code);
            expect(await created.value.changeSettings({commandId: crypto.randomUUID(), patch: {core: {approvalMode: "yolo"}}})).toMatchObject({ok: true});
            await say(created.value, "写一个", {tool: "write", args: {path: "project://a.md", content: "甲"}}, "好");
            return {session: created.value, text: (await lastResult(created.value)).text};
        };
        const ordinary = await writeText(byDefault.w);
        const preview = await ordinary.session.preview();
        expect(slotText(preview.request, "persona")).toBeNull();
        expect(slotText(preview.request, "memory")).toBeNull();
        expect(unplaced(preview.diagnostics)).toEqual([]);
        expect(unplaced(await ordinary.session.diagnostics())).toEqual([]);
        expect((await ordinary.session.snapshot()).extensions.filter((item) => item.id === MEMORY_EXTENSION || item.id === MEMORY_LIMIT_EXTENSION).map((item) => item.status)).toEqual(["active", "active"]);
        expect((await ordinary.session.log({afterSeq: 0, limit: 2000})).events.filter((event) => event.type.startsWith("nbook.bots."))).toEqual([]);
        const bare = await agentWorld(fresh(), {userSettings: localModelSettings(endpoint.baseUrl)});
        worlds.push(bare);
        expect((await writeText(bare)).text).toBe(ordinary.text);
    });

    test("输出 5（读取导出，岗位 Profile 经 optional 契约读）：扩展交的两个布尔 persona、memory 与两个槽的有无恒一致：bot 主对话两个都真；fork 在第一次重取之前仍是真、重取之后都假；人设写成空白、/reload 之后 persona 假而 memory 真；没有归属的普通会话两个都假", async () => {
        const PROBE = "test.memory-exports.probe";
        const memoryDependency = optional(memoryContract);
        // 与星璃岗位同一种读法：dependsOn 写 optional(契约)，system 里 view.read。
        const probe = defineProfile({id: PROBE, version: "1", name: PROBE, description: "测试用", dependsOn: [memoryDependency], system: (view) => {
            const exported = view.read(memoryDependency);
            return Tag({name: "probe", children: `persona=${String(exported?.persona)} memory=${String(exported?.memory)}`});
        }});
        const declared = agentProfile(PROBE, {name: PROBE, description: "测试用", tools: {required: [], optional: []}});
        const profiles: PluginDefinition = {id: "test.memory-exports", entries: [defineEntry({id: "server", location: "server", activationEvents: [declared.activationEvent], contributions: [declared.contribution], activate: () => ({contributions: {"agent.profiles": {[PROBE]: probe}}})})]};
        const exported = async (session: SessionApi): Promise<string | undefined> => (await session.preview()).request.system.map((block) => (block as {text?: string}).text ?? "").join("").match(/<probe>(.*?)<\/probe>/u)?.[1];
        /** 导出与槽里实际有没有内容放在一起看：两边写成同一种字符串，断言时直接相等。 */
        const agree = async (session: SessionApi): Promise<{readonly exported: string | undefined; readonly slots: string}> => {
            const {persona, memory} = await slots(session);
            return {exported: await exported(session), slots: `persona=${String(persona !== null)} memory=${String(memory !== null)}`};
        };

        const path = fresh();
        const first = await open(path);
        await waitUntil("建出 lyra", async () => ok(await first.client.list({})).length === 1);
        await close(first.w);
        rebind(path, PROBE);
        const {w, client, bots} = await open(path, () => BUILTIN, {plugins: [profiles], settings: localModelSettings(endpoint.baseUrl, {compactionRole: true})});
        await waitUntil("读到记录", async () => ok(await client.list({})).length === 1);
        ok(await client.ensureMain({botId: "lyra"}));
        const main = w.service.session("bot-lyra");

        const owned = await agree(main);
        expect(owned.exported).toBe("persona=true memory=true");
        expect(owned.exported).toBe(owned.slots);
        // 导出是不进日志的纯投影：读它不写事件；扩展的 version 仍是 "1"（升了，所有会话下次打开时各写一条 code-updated）。
        const logged = (await main.log({afterSeq: 0, limit: 5000})).events;
        await agree(main);
        expect((await main.log({afterSeq: 0, limit: 5000})).events).toEqual(logged);
        expect((await main.snapshot()).extensions.find((item) => item.id === MEMORY_EXTENSION)).toMatchObject({version: "1", status: "active"});

        // fork 没有归属、沿用 fork 时的快照：重取之前两个槽都在、导出都真；重取之后都清空。
        const forked = await main.fork({commandId: crypto.randomUUID()});
        if (!forked.ok) throw new Error(JSON.stringify(forked));
        const fork = w.service.session(forked.value.sessionId);
        const inherited = await agree(fork);
        expect(inherited.exported).toBe("persona=true memory=true");
        expect(inherited.exported).toBe(inherited.slots);
        expect(await fork.reload({commandId: crypto.randomUUID()})).toMatchObject({ok: true});
        const cleared = await agree(fork);
        expect(cleared.exported).toBe("persona=false memory=false");
        expect(cleared.exported).toBe(cleared.slots);

        // 人设空白：persona 槽没有内容、memory 槽仍有说明，导出照样一致。
        await writeFile(join(bots, "lyra", "persona.md"), "  \n");
        expect(await main.reload({commandId: crypto.randomUUID()})).toMatchObject({ok: true});
        const blank = await agree(main);
        expect(blank.exported).toBe("persona=false memory=true");
        expect(blank.exported).toBe(blank.slots);

        // 没有归属的普通会话：没有快照，两个都假。
        const created = await w.service.create({profile: PROBE});
        if (!created.ok) throw new Error(created.code);
        const ordinary = await agree(created.value);
        expect(ordinary.exported).toBe("persona=false memory=false");
        expect(ordinary.exported).toBe(ordinary.slots);
    });

    describe("星璃岗位（bots.md 输出 3、验收 9–11；main-conversation.md 验收 8）", () => {
        const systemOf = async (session: SessionApi): Promise<string> => (await session.preview()).request.system.map((block) => (block as {text?: string}).text ?? "").join("");
        const count = (text: string, part: string): number => text.split(part).length - 1;
        const changes = async (session: SessionApi) => (await session.log({afterSeq: 0, limit: 5000})).events.filter((event) => event.type === "profileChanged");
        /** 不论哪种会话，系统块里岗位写死的节与它们的顺序都不点名 bot 记忆目录里不一定存在的文件。 */
        const NAMES_FILES = /INDEX\.md|master\.md|diary|\d\d-[a-z-]+\.md|profile:\/\/memory/u;
        const PERSONA = async (): Promise<string> => (await readFile(join(BUILTIN!, "lyra", "persona.md"), "utf8")).trim();

        test("main-conversation 验收 8、bots 验收 10：旧版本（同 key、version 3）写下的主对话，同一个状态根用新版本重开：held，日志只多一条 code-updated，槽、摘要与历史不变，新文字与新声明生效，规则文件到 /reload 才进开场，profile:// 下的文件还在；fork 出的会话同样只多一条", async () => {
            const path = fresh();
            // Profile 设置按 key 存（已发布的字面 key，不引用常量：key 换了，旧设置就读不到）；升版本前后都在。
            // 服务商里有两个模型：默认的 main 角色是 local/m，Profile 设置选的是 local/n，请求用哪个看得出。
            const profileSettings = {
                "nbook.agent/profileSettings": {"nbook.bots.companion": {model: "local/n", approvalMode: "yolo"}},
                "nbook.models/providers": [{id: "local", kind: "custom", name: "本机", baseUrl: endpoint.baseUrl, api: "openai-completions", auth: "none", models: ["m", "n"].map((id) => ({id, enabled: true, contextWindow: 32_000}))}],
            };
            const settings = {...localModelSettings(endpoint.baseUrl, {compactionRole: true}), ...profileSettings};
            const stickers = [definitionAt("server", stickersDescriptor, stickersBackendPlugin)];
            const first = await botWith({"memory/INDEX.md": front("索引里的常驻事实\n")}, path, {backend: withLegacyCompanion, plugins: stickers, settings: profileSettings});
            const {main} = first;
            expect(await main.changeSettings({commandId: crypto.randomUUID(), patch: {core: {approvalMode: "yolo"}}})).toMatchObject({ok: true});
            await say(main, "第一句话-甲");
            await say(main, "第二句话-乙", {tool: "write", args: {path: "profile://note.md", content: "笔记目录里的文件-丙"}}, "好");
            endpoint.script("压缩摘要-丁");
            await compact(main);
            await say(main, "压缩之后的一句-戊");
            expect(await main.reload({commandId: crypto.randomUUID()})).toMatchObject({ok: true});
            const forked = await main.fork({commandId: crypto.randomUUID()});
            if (!forked.ok) throw new Error(JSON.stringify(forked));
            const forkId = forked.value.sessionId;

            // 旧版本写下的日志：系统块是旧的两节，没有表情包的白名单。
            const oldSystem = await systemOf(main);
            expect(oldSystem).not.toContain("<meta_memory>");
            expect(oldSystem).not.toContain("<stickers>");
            const oldEvents = (await main.log({afterSeq: 0, limit: 5000})).events;
            const oldChanges = await changes(main);
            const oldSlots = await slots(main);
            const oldMessages = (await main.preview()).request.messages;
            const oldForkChanges = await changes(first.w.service.session(forkId));
            expect(oldSlots.persona).toContain("忆星书庭");
            await close(first.w);

            await mkdir(join(path, "state", "user", "skills", "style-guide"), {recursive: true});
            await writeFile(join(path, "state", "user", "AGENTS.md"), "星璃规矩-己\n");
            await writeFile(join(path, "state", "user", "skills", "style-guide", "SKILL.md"), "---\nname: style-guide\ndescription: 文风\n---\n\n文风正文-庚\n");
            const second = await open(path, undefined, {settings, plugins: stickers});
            await waitUntil("重新持有", async () => ok(await second.client.list({}))[0]?.main.state === "held");
            const reopened = second.w.service.session("bot-lyra");

            // 日志：旧的事件逐条原样，只多一条 code-updated（新的装配清单多出规则文件扩展）。
            const events = (await reopened.log({afterSeq: 0, limit: 5000})).events;
            expect(events.slice(0, oldEvents.length)).toEqual(oldEvents);
            expect(events.length).toBe(oldEvents.length + 1);
            const updated = await changes(reopened);
            expect(updated.length).toBe(oldChanges.length + 1);
            const last = updated.at(-1)!.data as {profile: string; hash: string; from: string; reason: string; manifest: readonly {id: string}[]};
            const previous = oldChanges.at(-1)!.data as {hash: string; manifest: readonly {id: string}[]};
            expect(last).toMatchObject({profile: COMPANION_PROFILE, reason: "code-updated", from: previous.hash});
            expect(last.hash).not.toBe(previous.hash);
            expect(last.manifest.map((entry) => entry.id)).toContain("nbook.agent.rules");
            expect(previous.manifest.map((entry) => entry.id)).not.toContain("nbook.agent.rules");
            expect(ok(await second.client.list({}))[0]).toMatchObject({profile: COMPANION_PROFILE, main: {state: "held"}});

            // 槽、历史与摘要不变；新文字在系统块里：记忆说明出现、内置人设不出现（人设槽里仍是 bot 目录里那份）。
            expect(await slots(reopened)).toEqual(oldSlots);
            const preview = await reopened.preview();
            expect(preview.request.messages).toEqual(oldMessages);
            expect(JSON.stringify(preview.request.messages)).toContain("压缩摘要-丁");
            expect(JSON.stringify(preview.request.messages)).not.toContain("星璃规矩-己");
            const system = await systemOf(reopened);
            expect(system).toContain("<meta_memory>");
            expect(system).not.toContain("<lyra_persona>");
            expect(system).toContain("<stickers>");

            // 规则文件是新装进来的，日志里没有它的开场：到 /reload 才读 user://AGENTS.md。
            expect(await reopened.reload({commandId: crypto.randomUUID()})).toMatchObject({ok: true});
            expect(JSON.stringify((await reopened.preview()).request.messages)).toContain("星璃规矩-己");

            // 笔记目录没有动：新版本的主对话读得到旧版本写下的文件。
            await say(reopened, "读一下笔记", {tool: "read", args: {path: "profile://note.md"}}, "好");
            expect(await lastResult(reopened)).toMatchObject({tool: "nbook.agent.read", status: "ok", text: expect.stringContaining("笔记目录里的文件-丙")});

            // 新声明的 Skill 白名单（all）下一次请求起生效：旧版本没有声明，`$style-guide` 带不上；现在带上正文。
            const withSkill = await say(reopened, "按 $style-guide 来写");
            expect(JSON.stringify(withSkill.messages)).toContain("文风正文-庚");

            // Profile 设置里按这个 key 存的模型原样在：升级后的请求用它。旧版按 Profile 存的审批模式不再读，新会话按“新对话的松紧”
            // 起步（agent/permissions.md 输出 22）：这里没设过，是每次先问。
            expect(withSkill.model).toBe("n");
            const created = await second.w.service.create({profile: COMPANION_PROFILE});
            if (!created.ok) throw new Error(created.code);
            expect((await created.value.snapshot()).settings).toMatchObject({approvalMode: "ask"});

            // fork 出的会话：带着旧版本的最后一条 profileChanged，下次打开同样只多一条。
            const fork = second.w.service.session(forkId);
            const forkChanges = await changes(fork);
            expect(forkChanges.length).toBe(oldForkChanges.length + 1);
            expect(forkChanges.at(-1)!.data).toMatchObject({profile: COMPANION_PROFILE, reason: "code-updated"});
        });

        test("bots 验收 11：bot 主对话的 fork：人设只有槽里那一份（按槽的内容决定，不按会话头的归属）；/reload 之后槽清空，换成岗位自带的人设，记忆说明没有；persona.md 空白时内置人设出现、记忆说明仍在", async () => {
            const {main, w} = await botWith({});
            const owned = await systemOf(main);
            expect(owned).toContain("<meta_memory>");
            expect(owned).not.toContain("<lyra_persona>");
            expect(outline((await main.preview()).request)[0]).toContain("slot:persona@nbook.bots.memory");
            const personaMarker = "<appearance>";
            expect(count(owned, personaMarker)).toBe(1);

            const forked = await main.fork({commandId: crypto.randomUUID()});
            if (!forked.ok) throw new Error(JSON.stringify(forked));
            const fork = w.service.session(forked.value.sessionId);
            const inherited = await systemOf(fork);
            expect(inherited).toContain("<meta_memory>");
            expect(inherited).not.toContain("<lyra_persona>");
            expect(count(inherited, personaMarker)).toBe(1);

            expect(await fork.reload({commandId: crypto.randomUUID()})).toMatchObject({ok: true});
            const cleared = await systemOf(fork);
            expect(cleared).not.toContain("<meta_memory>");
            expect(cleared).toContain("<lyra_persona>");
            expect(count(cleared, personaMarker)).toBe(1);
            expect(outline((await fork.preview()).request)[0]).not.toContain("slot:persona");

            // persona.md 写成空白：人设槽没有内容，岗位自带的人设补上；记忆槽总有说明，记忆节仍在。
            const blank = await botWith({"persona.md": "  \n"});
            const system = await systemOf(blank.main);
            expect(system).toContain("<lyra_persona>");
            expect(system).toContain("<meta_memory>");
            expect(count(system, personaMarker)).toBe(1);
        });

        test("bots 输出 3（fork 的地址）：bot 主对话的 fork 没有归属：bot:// 得 no-owner-root；bots:// 读得到人设，写记忆得 permission-denied（写授权只认 bot-<bot id> 这个会话 id，memory.md 输出 2），记忆目录原样", async () => {
            const {main, w, dir} = await botWith({});
            expect(await main.changeSettings({commandId: crypto.randomUUID(), patch: {core: {approvalMode: "yolo"}}})).toMatchObject({ok: true});
            const forked = await main.fork({commandId: crypto.randomUUID()});
            if (!forked.ok) throw new Error(JSON.stringify(forked));
            const fork = w.service.session(forked.value.sessionId);
            // approvalMode 随 fork 带过来（yolo 下不问）：写走到执行，看到的是写授权自己的结果，不是审批的拒绝。
            expect((await fork.snapshot()).settings).toMatchObject({approvalMode: "yolo"});

            await say(fork, "读 bot 的人设", {tool: "read", args: {path: "bot://persona.md"}}, "好");
            expect(await lastResult(fork)).toMatchObject({status: "error", text: expect.stringContaining("no-owner-root")});
            await say(fork, "按全局地址读", {tool: "read", args: {path: "bots://lyra/persona.md"}}, "好");
            expect(await lastResult(fork)).toMatchObject({status: "ok", text: expect.stringContaining("忆星书庭")});
            await say(fork, "写一条记忆", {tool: "write", args: {path: "bots://lyra/memory/note.md", content: "n"}}, "好");
            expect(await lastResult(fork)).toMatchObject({status: "error", text: expect.stringContaining("permission-denied")});
            expect(await readdir(join(dir, "memory"))).toEqual([]);
        });

        test("bots 验收 11（用户改过人设）：bot 主对话的 fork 在 /reload 前沿用 fork 时快照里的人设，/reload 之后读不到那份、换成岗位自带的人设", async () => {
            const marker = "自写的角色-甲";
            const {main, w, dir} = await botWith({"persona.md": `${marker}：只在这个 bot 里。\n`});
            const forked = await main.fork({commandId: crypto.randomUUID()});
            if (!forked.ok) throw new Error(JSON.stringify(forked));
            const fork = w.service.session(forked.value.sessionId);
            // fork 之后用户又改了人设：fork 沿用日志里的快照，不读磁盘。
            await writeFile(join(dir, "persona.md"), "自写的角色-乙：fork 之后才写的。\n");

            const inherited = await systemOf(fork);
            expect(inherited).toContain(marker);
            expect(inherited).not.toContain("自写的角色-乙");
            expect(inherited).not.toContain("<lyra_persona>");

            expect(await fork.reload({commandId: crypto.randomUUID()})).toMatchObject({ok: true});
            const cleared = await systemOf(fork);
            expect(cleared).not.toContain(marker);
            expect(cleared).not.toContain("自写的角色-乙");
            expect(cleared).toContain("<lyra_persona>");
            expect(cleared).toContain(await PERSONA());
        });

        test("bots 验收 9：书里的会话（有主项目）：有 meta_thinking、meta_daily、meta_format、lyra_persona（内容是预设的人设文件）与 project://，有 writing；没有 meta_memory、槽 persona、slot-unplaced，bot:// 得 no-owner-root；没有主项目时没有 writing 与“书的文件在 project://”", async () => {
            const {w} = await botWith({});
            const created = await w.service.create({profile: COMPANION_PROFILE, project: "book-1"});
            if (!created.ok) throw new Error(created.code);
            const book = created.value;
            const preview = await book.preview();
            const system = await systemOf(book);
            for (const tag of ["meta_thinking", "meta_daily", "meta_format", "lyra_persona", "role", "work", "writing", "addresses"]) expect(system).toContain(`<${tag}>`);
            expect(system).not.toContain("<meta_memory>");
            expect(system).toContain(await PERSONA());
            expect(system).toContain("书的文件在 project://");
            expect(system).not.toMatch(NAMES_FILES);
            expect(outline(preview.request)[0]).not.toContain("slot:persona");
            expect(slotText(preview.request, "persona")).toBeNull();
            expect(slotText(preview.request, "memory")).toBeNull();
            expect(preview.diagnostics.filter((item) => item.code === "slot-unplaced")).toEqual([]);
            const request = await say(book, "读一下 bot 的人设", {tool: "read", args: {path: "bot://persona.md"}}, "好");
            expect(request.system).toContain("<lyra_persona>");
            expect(await lastResult(book)).toMatchObject({status: "error", text: expect.stringContaining("no-owner-root")});

            const free = await w.service.create({profile: COMPANION_PROFILE});
            if (!free.ok) throw new Error(free.code);
            const loose = await systemOf(free.value);
            expect(loose).toContain("<lyra_persona>");
            expect(loose).not.toContain("<writing>");
            expect(loose).not.toContain("书的文件在 project://");

            // bot 的主对话（有归属）没有 writing，也没有点名文件。
            const owned = await botWith({});
            const ownedSystem = await systemOf(owned.main);
            expect(ownedSystem).not.toContain("<writing>");
            expect(ownedSystem).not.toMatch(NAMES_FILES);
        });

        test("bots 输出 3、验收 9（人设文件读不到）：内置资源里没有 lyra/persona.md：写诊断 bots.lyra-persona-unreadable；岗位 Profile 照常可用，书里的会话没有 lyra_persona；已建的 bot 照常持有主对话，人设走槽", async () => {
            const path = fresh();
            const first = await open(path);
            await waitUntil("建出 lyra", async () => ok(await first.client.list({})).length === 1);
            ok(await first.client.ensureMain({botId: "lyra"}));
            await close(first.w);

            const without = await builtinCopy((directory) => rm(join(directory, "lyra", "persona.md")));
            const {w, client} = await open(path, () => without, {settings: localModelSettings(endpoint.baseUrl, {compactionRole: true})});
            await waitUntil("重新持有", async () => ok(await client.list({}))[0]?.main.state === "held");
            expect(events(w, "bots.lyra-persona-unreadable")).toHaveLength(1);
            expect(w.service.profiles().find((profile) => profile.key === COMPANION_PROFILE)).toMatchObject({status: "ok"});

            const created = await w.service.create({profile: COMPANION_PROFILE, project: "book-1"});
            if (!created.ok) throw new Error(created.code);
            const book = await systemOf(created.value);
            expect(book).not.toContain("<lyra_persona>");
            expect(book).toContain("<meta_thinking>");

            const main = w.service.session("bot-lyra");
            const owned = await systemOf(main);
            expect(owned).toContain("<meta_memory>");
            expect(owned).not.toContain("<lyra_persona>");
            expect(slotText((await main.preview()).request, "persona")).toContain("忆星书庭");
        });

        test("bots 输出 3（产品规矩两边都有）：写作助手与星璃岗位的系统块都有 <addresses>、docs://agent/addresses.md 与 session://；措辞不锁", async () => {
            const {w} = await botWith({});
            const writer = await w.service.create({profile: MAIN_PROFILE, project: "book-1"});
            const lyra = await w.service.create({profile: COMPANION_PROFILE, project: "book-1"});
            if (!writer.ok || !lyra.ok) throw new Error("create failed");
            for (const session of [writer.value, lyra.value]) {
                const system = await systemOf(session);
                expect(system).toContain("<addresses>");
                expect(system).toContain("docs://agent/addresses.md");
                expect(system).toContain("session://");
            }
        });
    });

    describe("通用助手岗位（bots.md 输出 30、31、验收 15 的岗位部分）", () => {
        const systemOf = async (session: SessionApi): Promise<string> => (await session.preview()).request.system.map((block) => (block as {text?: string}).text ?? "").join("");
        /** 写作与星璃的词：通用助手的系统块里一个都不能有。 */
        const WRITING_WORDS = ["写作助手", "Master", "章节", "设定", "大纲", "小说", "书的文件"];

        test("bots 输出 30：声明：显示名“通用助手”、有描述与图标、不设 hidden；子代理与 Skill 白名单同星璃；没有表情包白名单；工具与星璃相同", async () => {
            const {w} = await botWith({});
            const profiles = w.service.profiles();
            const general = profiles.find((profile) => profile.key === GENERAL_PROFILE);
            const companion = profiles.find((profile) => profile.key === COMPANION_PROFILE);
            expect(general).toMatchObject({status: "ok", name: "通用助手", icon: "i-lucide-messages-square"});
            expect(general?.description).toBeTruthy();
            expect(general?.hidden ?? false).toBe(false);
            expect(general?.agents).toEqual({allowed: ["nbook.agent.adhoc"], recommended: ["nbook.agent.adhoc"]});
            expect(general?.skills).toEqual({allowed: "all"});
            expect(general?.stickers).toBeUndefined();
            expect(general?.tools).toEqual(companion?.tools);
            expect(general?.referencedExtensions).toEqual(companion?.referencedExtensions);
        });

        test("bots 输出 31：星璃与通用助手各声明三条起手式，英文界面有对应的一份；起手式是声明里的数据，不进提示词", async () => {
            const {w, main} = await botWith({});
            const profiles = w.service.profiles();
            const starters = (key: string) => profiles.find((profile) => profile.key === key)?.starters;
            expect(starters(COMPANION_PROFILE)).toEqual([
                {icon: "i-lucide-message-circle", text: "今天过得怎么样？随便聊聊吧。"},
                {icon: "i-lucide-book-open", text: "我在写一本新书，先听我讲讲它是什么样的，再问我几个问题。"},
                {icon: "i-lucide-bookmark", text: "以后聊天时请记住：我写东西更喜欢克制、不啰嗦的文风。"},
            ]);
            expect(starters(GENERAL_PROFILE)).toEqual([
                {icon: "i-lucide-list-checks", text: "帮我把脑子里零散的想法理成条理清楚的几点。"},
                {icon: "i-lucide-compass", text: "我想了解一个我不熟悉的领域，先帮我列一份入门路线。"},
                {icon: "i-lucide-mail", text: "帮我起草一封语气得体的邮件，我告诉你要说什么。"},
            ]);
            const english = (key: string) => {
                const profile = shownProfile(profiles.find((item) => item.key === key)!, (text) => (typeof text === "object" && "en-US" in text ? String(text["en-US"]) : "未翻译"));
                return [profile.name, profile.description, ...(profile.starters ?? []).map((starter) => starter.text)].filter((text) => /[一-鿿]/u.test(text));
            };
            expect([english(COMPANION_PROFILE), english(GENERAL_PROFILE)]).toEqual([[], []]);
            // 起手式只给第一屏，不是提示词的一部分：同一个岗位在“声明有起手式”与“声明去掉起手式”两种声明下，发给模型的第一个请求
            // （系统块与全部消息）逐字相等，起手式的文字也不出现在请求里的任何地方（改提示词文字要升岗位 VERSION，这里不锁数字）。
            const plain = await botWith({}, fresh(), {backend: withoutStarters});
            expect(plain.w.service.profiles().find((profile) => profile.key === COMPANION_PROFILE)?.starters).toBeUndefined();
            expect(plain.w.service.profiles().find((profile) => profile.key === GENERAL_PROFILE)?.starters).toBeUndefined();
            const firstRequest = async (world: AgentWorld, main: SessionApi, profile: string): Promise<string> => {
                let session = main;
                if (profile !== COMPANION_PROFILE) {
                    const created = await world.service.create({profile});
                    if (!created.ok) throw new Error(created.code);
                    session = created.value;
                }
                const request = await say(session, "你好");
                return JSON.stringify({system: request.system, messages: request.messages});
            };
            for (const profile of [COMPANION_PROFILE, GENERAL_PROFILE]) {
                const declared = await firstRequest(w, main, profile);
                const stripped = await firstRequest(plain.w, plain.main, profile);
                expect(declared, profile).toBe(stripped);
                for (const starter of starters(profile) ?? []) expect(declared, starter.text).not.toContain(starter.text);
            }
        });

        test("bots 输出 30、验收 15（岗位部分）：系统块不自称写作助手、没有写作的词；没有主项目与有主项目各一种 ROLE；规矩节（addresses）在；星璃的系统块没有受影响；没有 slot-unplaced", async () => {
            const {w} = await botWith({});
            const free = await w.service.create({profile: GENERAL_PROFILE});
            const book = await w.service.create({profile: GENERAL_PROFILE, project: "book-1"});
            if (!free.ok || !book.ok) throw new Error("create failed");
            const loose = await systemOf(free.value);
            const project = await systemOf(book.value);
            for (const system of [loose, project]) {
                for (const word of WRITING_WORDS) expect(system, word).not.toContain(word);
                for (const tag of ["role", "work", "addresses"]) expect(system).toContain(`<${tag}>`);
                expect(system).toContain("docs://agent/addresses.md");
                expect(system).toContain("用户");
            }
            expect(loose).toContain("没有 project://");
            expect(loose).not.toContain("项目的文件在 project://");
            expect(project).toContain("项目的文件在 project://");
            expect(project).not.toContain("没有 project://");
            expect((await free.value.preview()).diagnostics.filter((item) => item.code === "slot-unplaced")).toEqual([]);
            // 星璃的提示词照旧：写作段与称呼都还在。
            const lyra = await w.service.create({profile: COMPANION_PROFILE, project: "book-1"});
            if (!lyra.ok) throw new Error(lyra.code);
            const lyraSystem = await systemOf(lyra.value);
            expect(lyraSystem).toContain("<writing>");
            expect(lyraSystem).toContain("Master");
        });

        test("bots 输出 2、32、验收 15：从预设“助手”新建 bot：目录里有头像与“相处方式”人设（与内置文件一致，没有名字与注释）、记录的岗位是 nbook.bots.general；同名再建一个不冲突；主对话的系统块没有写作的词、人设与记忆引导都在", async () => {
            const {w, client, bots} = await open(fresh());
            await waitUntil("建出 lyra", async () => ok(await client.list({})).length === 1);
            const first = ok(await client.create({preset: GENERAL_PRESET, name: "助手"})).botId;
            const second = ok(await client.create({preset: GENERAL_PRESET, name: "助手"})).botId;
            expect([first, second]).toEqual(["general", "general-2"]);
            const items = ok(await client.list({}));
            expect(items.map((item) => [item.id, item.name, item.profile])).toEqual([["lyra", "星璃", COMPANION_PROFILE], ["general", "助手", GENERAL_PROFILE], ["general-2", "助手", GENERAL_PROFILE]]);
            expect(items[1]?.avatar.custom).toBe(false);

            const persona = await readFile(join(BUILTIN!, "general", "persona.md"), "utf8");
            expect(await readFile(join(bots, first, "persona.md"), "utf8")).toBe(persona);
            expect(new Uint8Array(await readFile(join(bots, first, "avatar.webp")))).toEqual(new Uint8Array(await readFile(join(BUILTIN!, "general", "avatar.webp"))));
            // 模板只有标题与三条：不含名字、不含 HTML 注释（注释会随每个请求发给模型，输出 32）。
            expect(persona).toMatch(/^# 相处方式\n\n(- [^\n]+\n){3}$/u);
            expect(persona).not.toContain("<!--");
            expect(persona).not.toContain("助手");

            const sessionId = ok(await client.ensureMain({botId: first})).sessionId;
            const main = w.service.session(sessionId);
            const preview = await main.preview();
            const system = preview.request.system.map((block) => (block as {text?: string}).text ?? "").join("");
            for (const word of ["写作助手", "Master"]) expect(system, word).not.toContain(word);
            // 人设槽与记忆槽都摆进了请求：人设在系统块里，记忆槽（含记忆引导）在历史之前的 user 消息里。
            expect(slotText(preview.request, "persona")).toContain("# 相处方式");
            expect(system).toContain("<persona source=\"bot://persona.md\">");
            expect(slotText(preview.request, "memory")).toContain("<memory_guide>");
            expect(preview.diagnostics.filter((item) => item.code === "slot-unplaced")).toEqual([]);
        });
    });

    test("时序与寿命：启动时另一个入口一拿到 agentKey 就建会话、nbook.bots 的入口还没交出贡献：建会话等它（onAgentSession:open），装配里有两个扩展", async () => {
        // nbook.bots 依赖存储：存储的入口停在激活之前，nbook.bots 就停在交出贡献之前。
        let release!: () => void;
        const gate = new Promise<void>((resolve) => {
            release = resolve;
        });
        const gatedStorage: PluginDefinition = {...storageBackendPlugin, entries: storageBackendPlugin.entries.map((entry) => ({...entry, activate: async (context: ActivationContext) => {
            await gate;
            return entry.activate(context);
        }}))};
        let started: ReturnType<AgentService["create"]> | null = null;
        const caller: PluginDefinition = {id: "test.eager-bots", entries: [defineEntry({id: "server", location: "server", activationEvents: ["onStartup"], dependencies: [{key: agentKey}], activate: (context) => {
            // 不等它：激活里等会话会与 `onAgentSession:open` 的激活成环。
            started = context.services.require(agentKey).create({profile: MAIN_PROFILE});
            return {};
        }})]};
        const starting = agentWorld(fresh(), {plugins: [gatedStorage, definitionAt("server", descriptor, createBotsBackendPlugin()), caller], userSettings: localModelSettings(endpoint.baseUrl)});
        await waitUntil("另一个入口已经在建会话", () => started !== null);
        release();
        worlds.push(await starting);
        const created = await started! as Awaited<ReturnType<AgentService["create"]>>;
        if (!created.ok) throw new Error(created.code);
        const extensions = (await created.value.snapshot()).extensions;
        expect(extensions.filter((item) => item.id === MEMORY_EXTENSION || item.id === MEMORY_LIMIT_EXTENSION).map((item) => [item.id, item.status])).toEqual([[MEMORY_EXTENSION, "active"], [MEMORY_LIMIT_EXTENSION, "active"]]);
    });
});
