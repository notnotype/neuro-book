/**
 * `nbook.agent.focus-session` 如实交回失败（docs/specs/agent/conversation.md 输出 53）：真实的 Agent 浏览器入口、命令表、工作台与
 * 远程，文件存储。只走打开之前的判断与揭示，不挂工作台页面（布局没就绪时揭示视图的命令本身就失败，正好用来看失败一路交回）。
 */

import {afterAll, beforeAll, describe, expect, test} from "bun:test";
import {readFile, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import type {Text} from "@notnotype/nb-ui/text";
import {defineEntry} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {definitionAt, productPlugins} from "nbook/manifest";
import {commandServiceKey} from "nbook/plugins/commands/shared/contracts";
import type {CommandResult, CommandService} from "nbook/plugins/commands/shared/contracts";
import {commandsPlugin} from "nbook/plugins/commands/shared/plugin";
import {editorBrowserPlugin} from "nbook/plugins/editor/web/plugin";
import {filesBrowserPlugin} from "nbook/plugins/files/web/plugin";
import {markdownBrowserPlugin} from "nbook/plugins/markdown/web/plugin";
import {projectsBrowserPlugin} from "nbook/plugins/projects/web/plugin";
import {statePlugin} from "nbook/plugins/state/shared/plugin";
import {storageBackendPlugin} from "nbook/plugins/storage/backend/plugin";
import {storageBrowserPlugin} from "nbook/plugins/storage/web/plugin";
import {workbenchBrowserPlugin} from "nbook/plugins/workbench/web/plugin";

import {ADHOC_PROFILE, MAIN_PROFILE} from "./shared/contracts";
import {externalChatsContract} from "./shared/external-chats";
import {fakeEndpoint, localModelSettings} from "./testing/endpoint";
import {agentWorld} from "./testing/world";
import type {AgentWorld} from "./testing/world";
import {agentBrowserPlugin, FOCUS_SESSION_COMMAND, OPEN_ANTIGRAVITY_COMMAND, OPEN_CODEX_COMMAND} from "./web/plugin";

let root = "";
beforeAll(async () => {
    root = await createTestTmpRoot("neuro-book-agent", "focus-session");
});
afterAll(async () => {
    if (root !== "") await rm(root, {recursive: true, force: true});
});

const descriptors = new Map(productPlugins.map((plugin) => [plugin.id, plugin]));
const at = (location: "server" | "browser", plugin: PluginDefinition): PluginDefinition => definitionAt(location, descriptors.get(plugin.id)!, plugin);

async function world(): Promise<AgentWorld> {
    return agentWorld(root, {withoutModels: true, plugins: [at("server", storageBackendPlugin)]});
}

/** 起一个装了 Agent 浏览器入口的窗口，交回它的命令服务。 */
async function windowCommands(w: AgentWorld, id: string): Promise<CommandService> {
    let commands: CommandService | null = null;
    const helper: PluginDefinition = {id: `test.focus-${id}`, entries: [defineEntry({id: "browser", location: "browser", activationEvents: ["onStartup"], dependencies: [{key: commandServiceKey}], activate: (context) => {
        commands = context.services.require(commandServiceKey);
        return {};
    }})]};
    const plugins = [statePlugin, storageBrowserPlugin, filesBrowserPlugin, commandsPlugin, workbenchBrowserPlugin, editorBrowserPlugin, projectsBrowserPlugin, markdownBrowserPlugin, agentBrowserPlugin].map((plugin) => at("browser", plugin));
    await w.settings.window(id, [...plugins, helper], {bound: false});
    if (commands === null) throw new Error("the helper did not activate");
    return commands;
}

/** 打开命令失败时的原因写成字符串或文字引用；只用来分辨失败来自哪条命令。 */
const reasonOf = (result: CommandResult<unknown>): unknown => (result.ok ? null : result.reason);

const reasonCode = (result: CommandResult<unknown>): unknown => (result.ok ? null : ((result.reason as Exclude<Text, string>).params as {code?: unknown} | undefined)?.code);

describe("focus-session 的失败（conversation.md 输出 53）", () => {
    test("会话不存在、会话头损坏、要迁移：打开之前交回失败；先读到过会话头的再坏了也照样失败；视图揭示不了时交回那次失败", async () => {
        // 先建一个会话、停掉服务，下面在磁盘上改它的日志：服务端没有打开它，会话头只能从文件读。
        const first = await world();
        const created = await first.service.create({profile: MAIN_PROFILE});
        if (!created.ok) throw new Error(created.code);
        const id = created.value.id;
        await first.close();
        const log = join(root, "state", "agent", "sessions", id, "session.jsonl");
        const original = await readFile(log, "utf8");
        const [headerLine] = original.split("\n");

        const w = await world();
        try {
            const commands = await windowCommands(w, "a");
            const missing = await commands.execute(FOCUS_SESSION_COMMAND, {sessionId: "no-such-session"});
            expect(missing.ok).toBe(false);
            expect(reasonCode(missing)).toBe("session-not-found");

            // 会话头读得到：接着去揭示视图，工作台的布局还没就绪，揭示的命令失败，这次失败交回来，不交回成功。
            const unrevealed = await commands.execute(FOCUS_SESSION_COMMAND, {sessionId: id});
            expect(unrevealed.ok).toBe(false);
            expect(reasonCode(unrevealed)).not.toBe("log-corrupt");

            // 上一次读到的会话头已经记进归属表；之后会话头坏了，仍按会话头此刻的样子交回失败。
            await writeFile(log, `not-json\n${original.slice(headerLine!.length + 1)}`);
            const corrupt = await commands.execute(FOCUS_SESSION_COMMAND, {sessionId: id});
            expect(reasonCode(corrupt)).toBe("log-corrupt");

            const tooNew = {...(JSON.parse(headerLine!) as Record<string, unknown>), format: 99};
            await writeFile(log, `${JSON.stringify(tooNew)}\n${original.slice(headerLine!.length + 1)}`);
            const migration = await commands.execute(FOCUS_SESSION_COMMAND, {sessionId: id});
            expect(reasonCode(migration)).toBe("needs-migration");
        } finally {
            await writeFile(log, original);
            await w.close();
        }
    });
});

describe("focus-session 按祖先判归属（conversation.md 输出 53）", () => {
    test("子会话自己的会话头没有归属、它的根有归属时，打开到消息视图；根没有归属的子会话仍走上次用的位置（编辑区页面）", async () => {
        const endpoint = fakeEndpoint();
        const dir = join(root, "owned-tree");
        const w = await agentWorld(dir, {plugins: [at("server", storageBackendPlugin)], userSettings: localModelSettings(endpoint.baseUrl)});
        try {
            const spawnChild = async (owner: {readonly id: string} | undefined, prompt: string): Promise<string> => {
                const created = await w.service.create({profile: MAIN_PROFILE, ...(owner === undefined ? {} : {owner})});
                if (!created.ok) throw new Error(created.code);
                endpoint.scriptFor(prompt, "查到了。");
                endpoint.script({tool: "agent_spawn", args: {profile: ADHOC_PROFILE, prompt, initial: {role: "核对员"}}}, "好");
                const sent = await created.value.send({commandId: crypto.randomUUID(), input: {text: "派"}});
                if (!sent.ok || sent.value.runId === null) throw new Error(JSON.stringify(sent));
                await created.value.waitRun(sent.value.runId);
                const {client} = await w.window(`tree-${prompt}`);
                const tree = await client.tree({sessionId: created.value.id});
                if (!tree.ok) throw new Error(tree.code);
                return tree.value[0]!.id;
            };
            const ownedChild = await spawnChild({id: "bot-1"}, "查清末邮政");
            const plainChild = await spawnChild(undefined, "查清末电报");
            const commands = await windowCommands(w, "owned");
            // 上次用的位置是编辑区页面：没有归属的会话去揭示页面（编辑区没就绪），有归属的树去揭示消息视图（工作台的布局没就绪）。
            // 两条命令的失败原因不同，据此看出 `focus-session` 走的是哪一条。
            expect((await commands.execute("nbook.agent.open-in-editor", {})).ok).toBe(true);
            const plain = await commands.execute(FOCUS_SESSION_COMMAND, {sessionId: plainChild});
            expect(reasonOf(plain)).toMatchObject({key: "refusal.notReady", ns: "nbook.editor"});
            const owned = await commands.execute(FOCUS_SESSION_COMMAND, {sessionId: ownedChild});
            expect(owned.ok).toBe(false);
            expect(String(reasonOf(owned))).toContain("layoutReady");
        } finally {
            await w.close();
            endpoint.stop();
        }
    });
});

describe("外部对话的入口都落到消息视图（external-sessions.md“旧的外部对话”）", () => {
    test("“和 Codex / Antigravity 说话”新开一场内置会话再揭示消息视图；引擎关着也一样；旧外部对话按 id 打开到消息视图，找不到的交回失败", async () => {
        const w = await agentWorld(join(root, "talk-with"), {withoutModels: true, plugins: [at("server", storageBackendPlugin)], userSettings: {"nbook.agent/codexPath": "/nowhere/codex", "nbook.agent/antigravityPath": "/nowhere/agy", "nbook.agent/antigravityEnabled": false}});
        try {
            const commands = await windowCommands(w, "talk");
            const sessions = async (): Promise<number> => {
                const listed = await w.service.list({});
                return listed.ok ? listed.value.length : -1;
            };
            expect(await sessions()).toBe(0);
            // 工作台没挂起来，揭示视图的命令自己失败：原因来自工作台的布局，说明走到了 `nbook.view.open`，会话已经建好。
            const codex = await commands.execute(OPEN_CODEX_COMMAND, {});
            expect(String(reasonOf(codex))).toContain("layoutReady");
            expect(await sessions()).toBe(1);
            // 刚才那场还没说过话：换一家就用它，不再多建。
            const antigravity = await commands.execute(OPEN_ANTIGRAVITY_COMMAND, {});
            expect(String(reasonOf(antigravity))).toContain("layoutReady");
            expect(await sessions()).toBe(1);

            const {remote} = await w.window("external");
            const created = await remote.use(externalChatsContract).create({project: null});
            if (!created.ok) throw new Error(created.code);
            expect(String(reasonOf(await commands.execute(FOCUS_SESSION_COMMAND, {sessionId: created.value.chat})))).toContain("layoutReady");
            const missing = await commands.execute(FOCUS_SESSION_COMMAND, {sessionId: "chat-00000000-0000-4000-8000-000000000000"});
            expect(reasonCode(missing)).toBe("not-found");
            expect(await sessions()).toBe(1);
        } finally {
            await w.close();
        }
    });
});
