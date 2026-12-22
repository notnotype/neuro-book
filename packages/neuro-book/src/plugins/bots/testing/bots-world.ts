/**
 * 几场聊天的测试场地（`chats.test.ts`、`retire.test.ts`、`memory-reminders.test.ts` 共用）：真实服务端内核、真实 `nbook.agent` 与插件存储、
 * 经 JSON 编解码的远程链路，模型是本机的假端点。只由测试使用。
 */

import {afterAll, afterEach, beforeAll} from "bun:test";
import {Database} from "bun:sqlite";
import {rm} from "node:fs/promises";
import {join} from "node:path";

import {createJsonlStore} from "@notnotype/nb-harness/kernel";
import type {SessionApi} from "@notnotype/nb-harness/kernel/contracts";
import {IDLE_CLOSE_MS} from "@notnotype/nb-harness/kit/sessions";
import {defineEntry} from "@notnotype/nb-runtime/plugins";
import type {ActivationContext, PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {definitionAt} from "nbook/manifest";
import {fakeEndpoint, localModelSettings} from "nbook/plugins/agent/testing/endpoint";
import type {FakeEndpoint} from "nbook/plugins/agent/testing/endpoint";
import {agentWorld} from "nbook/plugins/agent/testing/world";
import type {AgentWorld} from "nbook/plugins/agent/testing/world";
import {storageBackendPlugin} from "nbook/plugins/storage/backend/plugin";

import {locateBuiltinBots} from "../backend/builtin-root";
import {createBotsBackendPlugin} from "../backend/plugin";
import {descriptor} from "../plugin";
import {botsContract} from "../shared/contracts";
import type {BotItem, ChatItem} from "../shared/contracts";

const useBots = (context: ActivationContext) => context.remote.use(botsContract);
export type BotsClient = ReturnType<typeof useBots>;

export interface Opened {
    readonly path: string;
    readonly w: AgentWorld;
    readonly client: BotsClient;
}

export interface BotsWorlds {
    /** 每个测试之后清掉没用完的脚本与挂起。 */
    readonly endpoint: FakeEndpoint;
    /** 一个没用过的状态根。 */
    fresh(): string;
    /** 起一个世界并等 bot 记录读完；`path` 相同就是同一个状态根（重启）。 */
    open(path: string): Promise<Opened>;
    /** 建好 lyra 的主对话的世界。 */
    withMain(path?: string): Promise<Opened>;
    /** 在世界 `w` 里再开一个窗口，交回它的 `nbook.bots/bots` 客户端。 */
    clientIn(w: AgentWorld): Promise<BotsClient>;
    /** 关掉世界；没关的在测试之后关。 */
    close(w: AgentWorld): Promise<void>;
}

/** 在测试文件的顶层调一次：临时根、假端点与没关的世界由它收拾。 */
export function botsWorlds(name: string): BotsWorlds {
    let root = "";
    let counter = 0;
    let endpoint: FakeEndpoint | null = null;
    const worlds: AgentWorld[] = [];
    beforeAll(async () => {
        root = await createTestTmpRoot(`neuro-book-${name}`, "bots");
        endpoint = fakeEndpoint();
    });
    afterEach(async () => {
        endpoint?.reset();
        for (const world of worlds.splice(0)) await world.close();
    });
    afterAll(async () => {
        endpoint?.stop();
        if (root !== "") await rm(root, {recursive: true, force: true});
    });
    const at: BotsWorlds = {
        get endpoint(): FakeEndpoint {
            if (endpoint === null) throw new Error("the endpoint starts in beforeAll");
            return endpoint;
        },
        fresh: () => join(root, `w${String((counter += 1))}`),
        clientIn: async (w: AgentWorld): Promise<BotsClient> => {
            let client: BotsClient | null = null;
            counter += 1;
            const page: PluginDefinition = {id: `test.chats-page-${String(counter)}`, entries: [defineEntry({id: "browser", location: "browser", activationEvents: ["onStartup"], activate: (context) => {
                client = useBots(context);
                return {};
            }})]};
            await w.settings.window(`chats-${String(counter)}`, [page], {bound: false});
            if (client === null) throw new Error("the test page did not activate");
            return client;
        },
        open: async (path: string): Promise<Opened> => {
            const w = await agentWorld(path, {plugins: [storageBackendPlugin, definitionAt("server", descriptor, createBotsBackendPlugin(locateBuiltinBots))], userSettings: localModelSettings(at.endpoint.baseUrl)});
            worlds.push(w);
            const client = await at.clientIn(w);
            await waitUntil("读到 lyra", async () => ok(await client.list({})).some((bot) => bot.id === "lyra"));
            return {path, w, client};
        },
        withMain: async (path = at.fresh()): Promise<Opened> => {
            const opened = await at.open(path);
            ok(await opened.client.ensureMain({botId: "lyra"}));
            return opened;
        },
        close: async (w: AgentWorld) => {
            worlds.splice(worlds.indexOf(w), 1);
            await w.close();
        },
    };
    return at;
}

export function ok<T>(result: {readonly ok: boolean; readonly value?: T}): T {
    if (!result.ok) throw new Error(`call failed: ${JSON.stringify(result)}`);
    return result.value as T;
}

/** 服务端写过的诊断里，事件名是 `event` 的。 */
export const events = (w: AgentWorld, event: string) => w.settings.diagnostics("hub").query({}).records.filter((record) => record.event === event);

export const chats = async (client: BotsClient, botId = "lyra"): Promise<ChatItem[]> => ok(await client.chats({botId}));
export const chat = async (client: BotsClient, chatId: string, botId = "lyra"): Promise<ChatItem> => {
    const found = (await chats(client, botId)).find((item) => item.chatId === chatId);
    if (found === undefined) throw new Error(`no chat ${chatId}`);
    return found;
};
export const bot = async (client: BotsClient, id = "lyra"): Promise<BotItem> => {
    const found = ok(await client.list({})).find((item) => item.id === id);
    if (found === undefined) throw new Error(`no bot ${id}`);
    return found;
};

/** 发一条，等这一轮跑完。 */
export async function say(session: SessionApi, text: string): Promise<void> {
    const sent = ok(await session.send({commandId: crypto.randomUUID(), input: {text}}));
    if (sent.runId === null) throw new Error("no run");
    await session.waitRun(sent.runId);
}

export const logOf = (path: string, sessionId: string): string => join(path, "state", "agent", "sessions", sessionId, "session.jsonl");

/** 会话开着（日志被这个世界持有）。 */
export async function isOpen(path: string, id: string): Promise<boolean> {
    const store = createJsonlStore({root: join(path, "state", "agent", "sessions")});
    const opened = await store.open(id);
    if (!opened.ok) {
        if (opened.code === "session-busy") return true;
        throw new Error(opened.code);
    }
    await store.close(opened.value);
    return false;
}

/** 等空闲的会话关上。计时在运行收口、起标题之后才排上，所以边推时钟边看。 */
export async function untilClosed(at: Opened, id: string): Promise<void> {
    await waitUntil(`${id} 关上`, async () => {
        at.w.settings.clock.advance(IDLE_CLOSE_MS);
        return !(await isOpen(at.path, id));
    });
}

/** 关着世界时读、改 `nbook.bots` 在插件存储里的一条记录。 */
export function record<T>(path: string, key: string, change?: (value: T) => T): T | null {
    const database = new Database(join(path, "state", "storage", "user.sqlite"));
    try {
        const row = database.query("SELECT value FROM records WHERE owner = 'nbook.bots' AND key = ?1").get(key) as {value: string} | null;
        if (row === null) return null;
        const value = JSON.parse(row.value) as T;
        if (change === undefined) return value;
        const changed = change(value);
        database.query("UPDATE records SET value = ?1 WHERE owner = 'nbook.bots' AND key = ?2").run(JSON.stringify(changed), key);
        return changed;
    } finally {
        database.close();
    }
}
export type StoredChat = Readonly<Record<string, unknown>>;
export type StoredChats = {readonly bots: Record<string, {readonly nextSeq: number; readonly chats: readonly StoredChat[]}>};
export const editChats = (path: string, change: (items: readonly StoredChat[]) => readonly StoredChat[], botId = "lyra"): void => {
    const edited = record<StoredChats>(path, "bot-chats", (value) => ({...value, bots: {...value.bots, [botId]: {...value.bots[botId]!, chats: change(value.bots[botId]!.chats)}}}));
    if (edited === null) throw new Error("no bot-chats record");
};
export const storedChat = (seq: number, extra: Readonly<Record<string, unknown>> = {}): StoredChat => ({chatId: `c${String(seq)}`, sessionId: `bot-lyra.c${String(seq)}`, createdAt: seq, folded: false, project: null, phase: "active", ...extra});
