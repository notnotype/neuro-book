/**
 * 场景 11：第三方插件交一个 bot 预设（`proofreader`）。
 *
 * 要说明的事：
 * - 插件在描述里用 `botPreset` 声明预设（人设、头像、岗位 Profile、记忆种子），服务端入口贡献岗位 Profile、两个专用工具与一个
 *   `on-request` 扩展（带斜杠命令 `/proof`）。预设的文件由 `nbooke build` 带进产物：这里先构建、再把构建产物当作插件包的根交给宿主，
 *   与装好之后的样子一致；宿主按预设声明的相对路径在包根里找文件。
 * - 用户新建 bot 时选这个预设：bot 目录里有人设与记忆种子的副本，主对话的提示词里有人设与常驻记忆（`alwaysLoad: true`），没有只按需读的那份。
 * - 专属工具照常调用，`note-correction` 把勘误写进 bot 自己的记忆目录（`bot://memory/…`）。
 * - 斜杠命令只在这个 bot 的主对话里有：别的会话（没有归属）的命令清单里没有 `/proof`。命令的返回值是界面效果，经窗口的远程客户端
 *   执行；服务端会先核对它读不读得懂（读不懂的值得到 `slash-command-invalid-output`，输出 69），`/proof` 交回的是 SDK 构造函数写的
 *   合法效果，所以这里只看到正常的结果。直接调内核 `SessionApi.runSlashCommand` 的测试不经过服务端的核对，要自己用 SDK 的
 *   `isSlashEffect` 断言。
 *
 * 阅读顺序：`plugins/proofreader/shared/contracts.ts` → `plugin.ts` → `backend/plugin.ts` → 这里。
 *
 * 行为合同：docs/specs/bots/bots.md（输出 1、3、20 至 22、27）、docs/specs/bots/memory.md（输出 3、5）、docs/specs/agent/contributions.md（输出 26）、
 * docs/specs/agent/conversation.md（输出 69）。
 */

import {afterAll, afterEach, beforeAll, describe, expect, it} from "bun:test";
import {readdir, readFile, rm} from "node:fs/promises";
import {join} from "node:path";

import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {isSlashEffect} from "@notnotype/nb-plugin-sdk/agent";

import {definitionAt} from "nbook/manifest";
import {MAIN_PROFILE} from "nbook/plugins/agent/shared/contracts";
import {fakeEndpoint, localModelSettings} from "nbook/plugins/agent/testing/endpoint";
import type {FakeEndpoint} from "nbook/plugins/agent/testing/endpoint";
import {agentWorld} from "nbook/plugins/agent/testing/world";
import type {AgentWorld} from "nbook/plugins/agent/testing/world";
import {createBotsBackendPlugin} from "nbook/plugins/bots/backend/plugin";
import {locateBuiltinBots} from "nbook/plugins/bots/backend/builtin-root";
import {descriptor as botsDescriptor} from "nbook/plugins/bots/plugin";
import {botsContract} from "nbook/plugins/bots/shared/contracts";
import {storageBackendPlugin} from "nbook/plugins/storage/backend/plugin";
import {createPluginPackages, pluginPackagesKey} from "nbook/plugin-platform/backend/packages";
import {NEUROBOOK_PROFILE} from "nbook/plugin-platform-profile";

import {buildExample} from "../../build-examples";
import {serverPlugin} from "../plugins/proofreader/backend/plugin";
import {descriptor} from "../plugins/proofreader/plugin";
import {plugin, PRESET_ID, PROFILE_KEY} from "../plugins/proofreader/shared/contracts";

let tmp = "";
let built = "";
let endpoint: FakeEndpoint;
let world: AgentWorld | null = null;
let counter = 0;

beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-examples", "示例场景 11：bot 预设");
    endpoint = fakeEndpoint();
    // 构建产物就是装好之后的插件目录：宿主按预设声明的路径在这里找人设、头像与记忆种子。
    built = join(tmp, "dist");
    await buildExample("proofreader", built);
}, 60_000);
afterEach(async () => {
    endpoint.reset();
    await world?.close();
    world = null;
});
afterAll(async () => {
    endpoint.stop();
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

/** 起场地：真实的 `nbook.agent`、`nbook.bots` 与示例插件；宿主能力里的插件包查询指向构建产物。 */
async function open() {
    const packages = createPluginPackages([{id: plugin.id, version: plugin.version, root: built, digest: "test", manifest: {}}], NEUROBOOK_PROFILE.format);
    world = await agentWorld(join(tmp, `w${String((counter += 1))}`), {
        plugins: [
            storageBackendPlugin,
            definitionAt("server", botsDescriptor, createBotsBackendPlugin(() => locateBuiltinBots())),
            definitionAt("server", descriptor, serverPlugin),
        ],
        capabilities: [{id: "host.plugin-packages", key: pluginPackagesKey, create: () => packages}],
        userSettings: {...localModelSettings(endpoint.baseUrl), "nbook.agent/profileSettings": {[PROFILE_KEY]: {approvalMode: "yolo"}}},
    });
    const window = await world.window("scene11");
    return {w: world, sessions: window.client, bots: window.remote.use(botsContract)};
}

function ok<T>(result: {readonly ok: boolean; readonly value?: T}): T {
    if (!result.ok) throw new Error(JSON.stringify(result));
    return result.value as T;
}

describe("场景 11：bot 预设", () => {
    it("构建带上预设的文件；预设可用，新建 bot 后目录里有人设与记忆种子，主对话的提示词里有人设与常驻记忆、没有按需的那份", async () => {
        expect((await readdir(join(built, "preset"))).sort()).toEqual(["avatar.png", "memory", "persona.md"]);
        expect((await readdir(join(built, "preset", "memory"))).sort()).toEqual(["numbers.md", "style-guide.md"]);

        const {w, bots} = await open();
        await waitUntil("预设可用", async () => ok(await bots.presets({})).some((preset) => preset.id === PRESET_ID));
        const {botId} = ok(await bots.create({preset: PRESET_ID, name: "小禾"}));
        expect(botId).toBe("xiaohe");
        expect((await readdir(join(w.stateRoot, "bots", botId, "memory"))).sort()).toEqual(["numbers.md", "style-guide.md"]);

        ok(await bots.ensureMain({botId}));
        const main = w.service.session(`bot-${botId}`);
        endpoint.script("好的");
        const sent = await main.send({commandId: "s11-1", input: {text: "你好"}});
        if (!sent.ok || sent.value.runId === null) throw new Error(JSON.stringify(sent));
        await main.waitRun(sent.value.runId);
        const prompt = JSON.stringify(endpoint.requests[0]);
        expect(prompt).toContain("细心的校对员");
        expect(prompt).toContain("弯引号");
        expect(prompt).not.toContain("这份没有写 `alwaysLoad`");
    });

    it("两个专属工具：标点检查按线名调用得到结果；记录勘误写进 bot 的记忆目录", async () => {
        const {w, bots} = await open();
        await waitUntil("预设可用", async () => ok(await bots.presets({})).some((preset) => preset.id === PRESET_ID));
        const {botId} = ok(await bots.create({preset: PRESET_ID, name: "小禾"}));
        ok(await bots.ensureMain({botId}));
        const main = w.service.session(`bot-${botId}`);

        endpoint.script({tool: "example__proofreader__check-punct", args: {text: "你好,世界"}}, "查完了");
        const first = await main.send({commandId: "s11-2", input: {text: "帮我查标点"}});
        if (!first.ok || first.value.runId === null) throw new Error(JSON.stringify(first));
        await main.waitRun(first.value.runId);
        const result = (await main.path()).filter((event) => event.type === "toolResult").at(-1)!.data as unknown as {text: string};
        expect(result.text).toContain("半角");

        endpoint.script({tool: "example__proofreader__note-correction", args: {where: "第一章第三段", before: ",", after: "，"}}, "记好了");
        const second = await main.send({commandId: "s11-3", input: {text: "记一下"}});
        if (!second.ok || second.value.runId === null) throw new Error(JSON.stringify(second));
        await main.waitRun(second.value.runId);
        expect(await readFile(join(w.stateRoot, "bots", botId, "memory", "corrections.md"), "utf8")).toContain("第一章第三段");
    });

    it("斜杠命令 /proof 只在这个 bot 的主对话里有；返回值是 SDK 构造函数写的界面效果，经窗口的远程客户端执行得到它", async () => {
        const {bots, sessions} = await open();
        await waitUntil("预设可用", async () => ok(await bots.presets({})).some((preset) => preset.id === PRESET_ID));
        const {botId} = ok(await bots.create({preset: PRESET_ID, name: "小禾"}));
        ok(await bots.ensureMain({botId}));

        const mine = ok(await sessions.snapshot({sessionId: `bot-${botId}`})).slashCommands.map((command) => command.name);
        expect(mine).toContain("proof");
        // 没有归属的普通会话：命令清单里没有 /proof，直接执行得到“没有这个命令”。
        const ordinary = ok(await sessions.create({profile: MAIN_PROFILE})).sessionId;
        expect(ok(await sessions.snapshot({sessionId: ordinary})).slashCommands.map((command) => command.name)).not.toContain("proof");
        expect(await sessions.runSlashCommand({sessionId: ordinary, commandId: "s11-4", name: "proof", argsText: "你好,世界"})).toMatchObject({ok: false, code: "unknown-slash-command"});

        const ran = ok(await sessions.runSlashCommand({sessionId: `bot-${botId}`, commandId: "s11-5", name: "proof", argsText: "你好,世界."}));
        // 命令交回 `{value: 效果}`；`written` 说明命令有没有往会话里写事件（这条没有）。
        expect(ran.value).toEqual({value: {kind: "notice", text: "发现 2 处标点问题"}, written: "none"});
        // 第三方自己的测试要核对返回值：同一个判断。
        expect(isSlashEffect(ran.value.value)).toBe(true);
    });
});
