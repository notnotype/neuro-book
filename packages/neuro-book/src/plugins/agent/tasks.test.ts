/**
 * 发起任务与停止、撤回的余下场景（docs/specs/agent/sessions.md 输出 10–14，contributions.md 输出 2、3）：真实服务端内核、真实远程
 * 链路，模型是本机的 OpenAI 兼容端点。测试名里的编号是 sessions.md（“会话”）与 contributions.md（“贡献”）的输出条目与场景。
 */

import {afterAll, afterEach, beforeAll, describe, expect, test} from "bun:test";
import {randomUUID} from "node:crypto";
import {readFile, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {defineEntry} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";
import type {RemoteLink} from "@notnotype/nb-runtime/remote";
import {Type} from "typebox";

import {defineExtension, defineProfile} from "@notnotype/nb-harness/kernel";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {agentKey, taskSessionId} from "./shared/contracts";
import {agentExtension, agentProfile} from "./shared/points";
import {fakeEndpoint, localModelSettings} from "./testing/endpoint";
import type {FakeEndpoint} from "./testing/endpoint";
import {agentWorld} from "./testing/world";
import type {AgentWorld} from "./testing/world";

let root = "";
let counter = 0;
let endpoint: FakeEndpoint;
const worlds: AgentWorld[] = [];
beforeAll(async () => {
    root = await createTestTmpRoot("neuro-book-agent", "tasks");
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

const SOLVER = "test.tasks.solver";
const OTHER = "test.tasks.other";

/** 两个要交回答案的 Profile（会话头带结果的 schema，内核生成 `yield` 收尾工具）。 */
const tasksPlugin: PluginDefinition = (() => {
    const profiles = [SOLVER, OTHER].map((key) => agentProfile(key, {name: key, description: "测试用", tools: {required: [], optional: []}}));
    const result = {mode: "required" as const, schema: Type.Object({answer: Type.String()})};
    return {id: "test.tasks", entries: [defineEntry({id: "server", location: "server", activationEvents: profiles.map((item) => item.activationEvent), contributions: profiles.map((item) => item.contribution), activate: () => ({contributions: {"agent.profiles": Object.fromEntries([SOLVER, OTHER].map((key) => [key, defineProfile({id: key, version: "1", name: key, description: "测试用", system: "算出答案后交回。", result})]))}})})]};
})();

async function world(options: {readonly plugins?: PluginDefinition[]; readonly withoutModels?: boolean} = {}): Promise<AgentWorld> {
    counter += 1;
    const created = await agentWorld(join(root, `w${String(counter)}`), {plugins: [tasksPlugin, ...(options.plugins ?? [])], userSettings: localModelSettings(endpoint.baseUrl), ...(options.withoutModels === true ? {withoutModels: true} : {})});
    worlds.push(created);
    return created;
}

describe("发起任务", () => {
    test("会话输出 10、场景 3：startTask 在运行结束前就返回；runResult 给出收尾工具交回的答案；agentKey 的 result 等到运行结束", async () => {
        const w = await world();
        const {client} = await w.window("a");
        const hold = endpoint.hold();
        endpoint.script({tool: "yield", args: {answer: "四十二"}});
        const taskId = randomUUID();
        const started = await client.startTask({taskId, profile: SOLVER, input: {text: "六乘七"}});
        expect(started).toMatchObject({ok: true, value: {sessionId: taskSessionId(taskId)}});
        if (!started.ok) throw new Error("start failed");
        expect(await client.runResult({sessionId: started.value.sessionId, runId: started.value.runId})).toEqual({ok: true, value: null});
        hold.release();
        const result = await waitUntil("运行结束", async () => {
            const read = await client.runResult({sessionId: started.value.sessionId, runId: started.value.runId});
            return read.ok ? read.value : null;
        });
        expect(result).toMatchObject({reason: "finished", result: {via: "tool", value: {answer: "四十二"}, valid: true}});

        endpoint.script({tool: "yield", args: {answer: "九"}});
        const local = await w.service.startTask({taskId: randomUUID(), profile: SOLVER, input: {text: "三乘三"}});
        if (!local.ok) throw new Error(local.code);
        expect(await local.result).toMatchObject({reason: "finished", result: {value: {answer: "九"}}});
    });

    test("会话输出 11：同一个 taskId 重发得到同一个结果；会话已建、没来得及发的重发补上；参数或输入不同得 task-conflict", async () => {
        const w = await world();
        const {client} = await w.window("a");
        const taskId = randomUUID();
        endpoint.script({tool: "yield", args: {answer: "一"}});
        const first = await client.startTask({taskId, profile: SOLVER, input: {text: "算"}});
        const again = await client.startTask({taskId, profile: SOLVER, input: {text: "算"}});
        expect(again).toEqual(first);
        expect(await client.startTask({taskId, profile: OTHER, input: {text: "算"}})).toMatchObject({ok: false, code: "task-conflict"});
        // 会话头比的三项各自不同都算参数不同（会话输出 32）：项目、background。
        expect(await client.startTask({taskId, profile: SOLVER, project: "另一个项目", input: {text: "算"}})).toMatchObject({ok: false, code: "task-conflict"});
        expect(await client.startTask({taskId, profile: SOLVER, background: true, input: {text: "算"}})).toMatchObject({ok: false, code: "task-conflict"});
        expect(await client.startTask({taskId, profile: SOLVER, input: {text: "换个问题"}})).toMatchObject({ok: false, code: "task-conflict"});
        expect(await client.startTask({taskId: "not-a-uuid", profile: SOLVER, input: {text: "算"}})).toMatchObject({ok: false, code: "invalid-input"});

        // 上次只建了会话：这次补上 send。
        const half = randomUUID();
        const created = await w.service.create({profile: SOLVER, id: taskSessionId(half)});
        expect(created.ok).toBe(true);
        endpoint.script({tool: "yield", args: {answer: "二"}});
        expect(await client.startTask({taskId: half, profile: SOLVER, input: {text: "算"}})).toMatchObject({ok: true, value: {sessionId: taskSessionId(half)}});
    });

    test("会话输出 32、验收 8：只有会话头的 task 会话同参数 startTask 补成完整的并开始运行、重发得同一个结果；Profile 不同得 task-conflict，文件不变、没有打开；撞到完整的会话也先比会话头、不打开", async () => {
        const path = join(root, `w${String((counter += 1))}`);
        const options = {plugins: [tasksPlugin], userSettings: localModelSettings(endpoint.baseUrl)};
        const [repaired, conflicting, complete] = [randomUUID(), randomUUID(), randomUUID()];
        const first = await agentWorld(path, options);
        try {
            for (const taskId of [repaired, conflicting, complete]) {
                const created = await first.service.create({profile: SOLVER, id: taskSessionId(taskId)});
                if (!created.ok) throw new Error(created.code);
            }
        } finally {
            await first.close();
        }
        // 退回旧版建会话崩在会话头之后的样子：日志只剩第一行。
        const logOf = (taskId: string) => join(path, "state", "agent", "sessions", taskSessionId(taskId), "session.jsonl");
        for (const taskId of [repaired, conflicting]) await writeFile(logOf(taskId), `${(await readFile(logOf(taskId), "utf8")).split("\n")[0]!}\n`);
        const w = await agentWorld(path, options);
        worlds.push(w);
        const {client} = await w.window("a");

        const before = await readFile(logOf(conflicting));
        expect(await client.startTask({taskId: conflicting, profile: OTHER, input: {text: "算"}})).toMatchObject({ok: false, code: "task-conflict"});
        expect(await client.startTask({taskId: complete, profile: OTHER, input: {text: "算"}})).toMatchObject({ok: false, code: "task-conflict"});
        expect(await readFile(logOf(conflicting))).toEqual(before);
        // 这时持有完整的那个要自己去打开（opened 是这次打开的耗时）：startTask 没有打开过它。
        const held = await w.service.hold(taskSessionId(complete));
        if (!held.ok) throw new Error(held.code);
        expect(held.value.opened).not.toBeNull();
        held.value.release();

        endpoint.script({tool: "yield", args: {answer: "补上了"}});
        const started = await client.startTask({taskId: repaired, profile: SOLVER, input: {text: "算"}});
        expect(started).toMatchObject({ok: true, value: {sessionId: taskSessionId(repaired)}});
        expect(await client.startTask({taskId: repaired, profile: SOLVER, input: {text: "算"}})).toEqual(started);
        const events = await w.service.session(taskSessionId(repaired)).path();
        expect(events.filter((event) => event.type === "sessionCreated" || event.type === "input").map((event) => event.type)).toEqual(["sessionCreated", "input"]);
    });

    test("会话输出 11、场景 3：写请求发出后断线得 unknown-outcome，重连后同一个 taskId 重发得到同一个结果", async () => {
        const w = await world();
        let armed = false;
        const wrapLink = (link: RemoteLink): RemoteLink => ({
            send: (frame) => link.send(frame),
            // 武装后丢掉下一次结果、再断线：请求已经到了服务端、做完了，窗口却不知道结果。
            onFrame: (listener) => link.onFrame((value) => {
                if (armed && (value as {type?: string}).type === "result") {
                    armed = false;
                    link.close();
                    return;
                }
                listener(value);
            }),
            onClose: (listener) => link.onClose(listener),
            close: () => link.close(),
        });
        const {client, window} = await w.window("a", {wrapLink});
        const taskId = randomUUID();
        endpoint.script({tool: "yield", args: {answer: "三"}});
        armed = true;
        expect(await client.startTask({taskId, profile: SOLVER, input: {text: "算"}})).toMatchObject({ok: false, code: "unknown-outcome"});
        expect(await window.reconnect()).toMatchObject({ok: true});
        const retried = await client.startTask({taskId, profile: SOLVER, input: {text: "算"}});
        expect(retried).toMatchObject({ok: true, value: {sessionId: taskSessionId(taskId)}});
        const listed = await w.service.list({background: false});
        expect(listed.ok && listed.value.filter((entry) => entry.id === taskSessionId(taskId))).toHaveLength(1);
    });

    test("会话输出 12：background 写进会话头，列表缺省不列", async () => {
        const w = await world();
        const taskId = randomUUID();
        endpoint.script({tool: "yield", args: {answer: "四"}});
        const started = await w.service.startTask({taskId, profile: SOLVER, input: {text: "算"}, background: true});
        if (!started.ok) throw new Error(started.code);
        await started.result;
        const shown = await w.service.list();
        const hidden = await w.service.list({background: true});
        expect(shown.ok && shown.value.some((entry) => entry.id === started.sessionId)).toBe(false);
        expect(hidden.ok && hidden.value.map((entry) => entry.id)).toEqual([started.sessionId]);
    });
});

describe("停止与撤回", () => {
    test("会话输出 13：模型服务不在时会话照常建、能读，发请求以 no-model 失败", async () => {
        const w = await world({withoutModels: true});
        const created = await w.service.create({profile: SOLVER});
        if (!created.ok) throw new Error(created.code);
        expect((await created.value.snapshot()).readOnly).toBeNull();
        const sent = await created.value.send({commandId: "c1", input: {text: "在吗"}});
        const failed = sent.ok ? (sent.value.runId === null ? null : await created.value.waitRun(sent.value.runId)) : sent;
        expect(JSON.stringify(failed)).toContain("no-model");
    });

    test("贡献输出 2：新建会话时 Profile 依赖的扩展激活失败，建会话失败、详情带缺的依赖；别的会话不受影响", async () => {
        const needed = defineExtension({id: "test.broken.needed"});
        const note = agentExtension(needed.id);
        const broken: PluginDefinition = {id: "test.broken", entries: [defineEntry({id: "server", location: "server", activationEvents: [note.activationEvent], contributions: [note.contribution], activate: () => {
            throw new Error("provider failed");
        }})]};
        const dependent = agentProfile("test.broken-profiles.profile", {name: "依赖扩展", description: "测试用", tools: {required: [], optional: []}});
        const profiles: PluginDefinition = {id: "test.broken-profiles", entries: [defineEntry({id: "server", location: "server", activationEvents: [dependent.activationEvent], contributions: [dependent.contribution], activate: () => ({contributions: {"agent.profiles": {"test.broken-profiles.profile": defineProfile({id: "test.broken-profiles.profile", version: "1", name: "依赖扩展", description: "测试用", dependsOn: [needed]})}}})})]};
        const w = await world({plugins: [broken, profiles]});
        const failed = await w.service.create({profile: "test.broken-profiles.profile"});
        expect(failed).toMatchObject({ok: false, code: "profile-invalid"});
        expect(JSON.stringify((failed as {detail?: unknown}).detail)).toContain("test.broken.needed");
        expect(w.settings.diagnostics("hub").query({}).records.some((record) => record.event === "agent.extension-activation-failed")).toBe(true);
        expect((await w.service.create({profile: SOLVER})).ok).toBe(true);
    });

    test("贡献输出 3：扩展的提供方可以依赖 agentKey：建会话前 nbook.agent 已经激活，不成环，扩展照常装上", async () => {
        const looped = agentExtension("test.loop.ext");
        const loop: PluginDefinition = {id: "test.loop", entries: [defineEntry({id: "server", location: "server", activationEvents: [looped.activationEvent], dependencies: [{key: agentKey}], contributions: [looped.contribution], activate: () => ({contributions: {"agent.extensions": {"test.loop.ext": defineExtension({id: "test.loop.ext"})}}})})]};
        const w = await world({plugins: [loop]});
        const created = await w.service.create({profile: SOLVER});
        if (!created.ok) throw new Error(created.code);
        expect((await created.value.snapshot()).extensions.map((item) => item.id)).toContain("test.loop.ext");
    });
});

describe("按调用方盖章（sessions.md 输出 21）", () => {
    test("别的插件经 agentKey 取的视图是它的宿主身份，冒充不了别的插件；asUser 时代替用户", async () => {
        let facade: import("./shared/contracts").AgentService | null = null;
        const scheduler: PluginDefinition = {id: "test.scheduler", entries: [defineEntry({id: "server", location: "server", activationEvents: ["onStartup"], dependencies: [{key: agentKey}], activate: (context) => {
            facade = context.services.require(agentKey);
            return {};
        }})]};
        await world({plugins: [scheduler]});
        if (facade === null) throw new Error("the scheduler did not get the agent service");
        const service: import("./shared/contracts").AgentService = facade;
        const created = await service.create({profile: SOLVER}, {source: {label: "每周简报", ref: "weekly"}});
        if (!created.ok) throw new Error(created.code);
        const view = created.value;
        expect(view.issuer).toEqual({kind: "host", source: {plugin: "test.scheduler", label: "每周简报", ref: "weekly"}});
        expect(service.session(view.id).issuer).toEqual({kind: "host", source: {plugin: "test.scheduler", label: "test.scheduler"}});
        expect(service.session(view.id, {asUser: true}).issuer).toEqual({kind: "user"});
        // `at`（来源里的时刻）由调用方给，原样记下。
        expect(service.session(view.id, {source: {label: "提醒", ref: "r", at: 1_700_000_000_000}}).issuer).toEqual({kind: "host", source: {plugin: "test.scheduler", label: "提醒", ref: "r", at: 1_700_000_000_000}});
        // 空闲时宿主排的话留着，日志里记的是盖章的插件（harness/runtime.md 输出 3、85）。
        const queued = await view.enqueue({commandId: randomUUID(), input: {text: "整理这周的简报"}, mode: "followup"});
        expect(queued).toMatchObject({ok: true, value: {placement: "held"}});
        expect((await view.snapshot()).buffer.map((item) => [item.state, item.by])).toEqual([["held", {kind: "host", source: {plugin: "test.scheduler", label: "每周简报", ref: "weekly"}}]]);

        // 视图上的 `as` 同样盖章：换成别的插件时 `plugin` 仍是调用方，换成会话身份抛错；换成用户照准。按日志里记下的发出者断言。
        const forged = view.as({kind: "host", source: {plugin: "nbook.other", label: "冒充"}});
        expect(forged.issuer).toEqual({kind: "host", source: {plugin: "test.scheduler", label: "冒充"}});
        await forged.enqueue({commandId: randomUUID(), input: {text: "冒充别的插件"}, mode: "followup"});
        expect(() => view.as({kind: "session", id: "some-parent"})).toThrow(TypeError);
        expect(() => forged.as({kind: "session", id: "some-parent"})).toThrow(TypeError);
        await view.as({kind: "user"}).enqueue({commandId: randomUUID(), input: {text: "代替用户"}, mode: "followup"});
        const issuers = (await view.log({afterSeq: 0})).events.filter((event) => event.type === "inputQueued").map((event) => (event.data as {by?: unknown}).by ?? {kind: "user"});
        expect(issuers.slice(1)).toEqual([{kind: "host", source: {plugin: "test.scheduler", label: "冒充"}}, {kind: "user"}]);

        // 建会话不能指定会话的 caller（子代理关系只由 nbook.agent 自己建）。
        expect(await service.create({profile: SOLVER, caller: {kind: "session", id: view.id, callId: "forged"}, questions: "caller"})).toMatchObject({ok: false, code: "not-allowed"});

        // startTask 的运行按调用方盖章：开运行的是宿主。
        endpoint.script({tool: "yield", args: {answer: "一"}});
        const task = await service.startTask({taskId: randomUUID(), profile: SOLVER, input: {text: "算"}}, {source: {label: "定时任务"}});
        if (!task.ok) throw new Error(task.code);
        await task.result;
        const started = (await service.session(task.sessionId).log({afterSeq: 0})).events.find((event) => event.type === "runStarted");
        expect((started?.data as {by?: unknown}).by).toEqual({kind: "host", source: {plugin: "test.scheduler", label: "定时任务"}});
    });

    test("输出 23：owner 只给 id，plugin 由门面盖成调用方；不合得 invalid-owner、不建会话；盖章的发出者与会话头都改不动", async () => {
        let facade: import("./shared/contracts").AgentService | null = null;
        const keeper: PluginDefinition = {id: "test.keeper", entries: [defineEntry({id: "server", location: "server", activationEvents: ["onStartup"], dependencies: [{key: agentKey}], activate: (context) => {
            facade = context.services.require(agentKey);
            return {};
        }})]};
        await world({plugins: [keeper]});
        if (facade === null) throw new Error("the keeper did not get the agent service");
        const service: import("./shared/contracts").AgentService = facade;
        // 调用方自填的 plugin 不算数（类型上也没有这个字段）。
        const created = await service.create({profile: SOLVER, id: "bot-lyra", owner: {id: "lyra", plugin: "nbook.other"} as {id: string}});
        if (!created.ok) throw new Error(created.code);
        const header = await service.header("bot-lyra");
        if (!header.ok) throw new Error(header.code);
        expect(header.value.owner).toEqual({plugin: "test.keeper", id: "lyra"});
        expect(Object.isFrozen(header.value) && Object.isFrozen(header.value.owner)).toBe(true);

        for (const id of ["", "坏 id", "x".repeat(129)]) {
            expect(await service.create({profile: SOLVER, id: `bad-${String(id.length)}`, owner: {id}})).toMatchObject({ok: false, code: "invalid-owner"});
            expect(await service.header(`bad-${String(id.length)}`)).toMatchObject({ok: false, code: "session-not-found"});
        }

        const view = created.value;
        const issuer = view.issuer as {kind: string; source: {plugin: string}};
        expect(() => {
            issuer.kind = "user";
        }).toThrow(TypeError);
        expect(() => {
            issuer.source.plugin = "nbook.other";
        }).toThrow(TypeError);
        await view.enqueue({commandId: randomUUID(), input: {text: "排一句"}, mode: "followup"});
        expect((await view.snapshot()).buffer.map((item) => item.by)).toEqual([{kind: "host", source: {plugin: "test.keeper", label: "test.keeper"}}]);
    });
});
