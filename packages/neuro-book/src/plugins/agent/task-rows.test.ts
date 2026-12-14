/**
 * `nbook.agent` 作为后台任务清单的提供方（docs/specs/agent/jobs.md 输出 20、sessions.md 输出 30）：真实内核、会话存储、任务中心与
 * `nbook.tasks`，本机假端点；行从窗口的 `nbook.tasks/tasks` 远程读，和视图看到的是同一份。
 */

import {afterAll, afterEach, beforeAll, describe, expect, test} from "bun:test";
import {chmod, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {createAgentHost, createMemoryStore, defineProfile} from "@notnotype/nb-harness/kernel";
import {createTestClock, createTestModel, defaultTestProfile} from "@notnotype/nb-harness/kernel/testing";
import type {RunResult, SessionApi, ToolContext} from "@notnotype/nb-harness/kernel/contracts";
import {defineEntry} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {SessionTable, titleSessionId} from "@notnotype/nb-harness/kit/sessions";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {definitionAt} from "nbook/manifest";
import {tasksBackendPlugin} from "nbook/plugins/tasks/backend/plugin";
import {descriptor as tasksDescriptor} from "nbook/plugins/tasks/plugin";
import {tasksContract} from "nbook/plugins/tasks/shared/contracts";
import type {ListedRow, RowGroup, RowsPayload} from "nbook/plugins/tasks/shared/contracts";

import {JobCenter} from "./backend/jobs/center";
import type {Job, NoticeExit} from "./backend/jobs/center";
import {jobItem} from "./backend/remote";
import {toolJobs} from "./backend/jobs/tool-jobs";
import {SessionTitles} from "./backend/running-work";
import {ChildRuns} from "./backend/subagents/children";
import {SessionRelations} from "./backend/subagents/relations";
import {agentTaskRows} from "./backend/task-rows";
import {ADHOC_PROFILE, MAIN_PROFILE, SESSION_TITLE_PROFILE} from "./shared/contracts";
import {agentProfile, agentTool} from "./shared/points";
import {agentText} from "./shared/text";
import {fakeEndpoint, localModelSettings} from "./testing/endpoint";
import type {FakeEndpoint, Scripted} from "./testing/endpoint";
import {agentWorld} from "./testing/world";
import type {AgentWorld} from "./testing/world";

let root = "";
let endpoint: FakeEndpoint;
let counter = 0;
const worlds: AgentWorld[] = [];

beforeAll(async () => {
    root = await createTestTmpRoot("neuro-book-agent", "task-rows");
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

const cid = () => crypto.randomUUID();
const ALL = {project: null, all: true} as const;
const FOCUS = "nbook.agent.focus-session";

function ok<T>(result: {readonly ok: boolean; readonly value?: T; readonly code?: string}): T {
    if (!result.ok) throw new Error(`remote call failed: ${JSON.stringify(result)}`);
    return result.value as T;
}

/** 起一个装了 `nbook.tasks` 的场地、主创会话与一个窗口的清单客户端。 */
async function open(settings: Readonly<Record<string, unknown>> = {}) {
    counter += 1;
    const w = await agentWorld(join(root, `w${String(counter)}`), {plugins: [definitionAt("server", tasksDescriptor, tasksBackendPlugin)], userSettings: {...localModelSettings(endpoint.baseUrl), "nbook.agent/modelRetries": 0, ...settings}});
    worlds.push(w);
    const created = await w.service.create({profile: MAIN_PROFILE});
    if (!created.ok) throw new Error(created.code);
    const {client, remote} = await w.window("tasks");
    return {w, parent: created.value, client, tasks: remote.use(tasksContract)};
}

type Tasks = Awaited<ReturnType<typeof open>>["tasks"];
type SessionGroup = Extract<RowGroup, {kind: "session"}>;

const groupOf = (payload: RowsPayload, session: string): SessionGroup | undefined => payload.groups.find((group): group is SessionGroup => group.kind === "session" && group.session === session);

/** 等清单里这个会话的块满足条件，交回它（推送有节流，这里直接读）。 */
async function waitGroup(tasks: Tasks, session: string, description: string, check: (group: SessionGroup) => boolean): Promise<SessionGroup> {
    let found: SessionGroup | undefined;
    await waitUntil(description, async () => {
        found = groupOf(ok(await tasks.rows(ALL)), session);
        return found !== undefined && check(found);
    });
    return found!;
}

/** 父会话这一轮：先排好回复，发话、等运行收口。 */
async function turn(session: SessionApi, text: string, replies: readonly Scripted[]): Promise<RunResult> {
    endpoint.script(...replies);
    const sent = await session.send({commandId: cid(), input: {text}});
    if (!sent.ok || sent.value.runId === null) throw new Error(JSON.stringify(sent));
    return session.waitRun(sent.value.runId);
}

/** 一条等测试放行的命令：测试建出 `go` 文件它才结束，不靠固定时长。 */
const gated = (w: AgentWorld, text: string) => {
    const go = join(w.stateRoot, `go-${String((counter += 1))}`);
    return {command: `while [ ! -f ${go} ]; do sleep 0.05; done; echo ${text}`, release: () => writeFile(go, "")};
};

const adhoc = (prompt: string, extra: Readonly<Record<string, unknown>> = {}) => ({tool: "agent_spawn", args: {profile: ADHOC_PROFILE, prompt, initial: {role: "设定核对员"}, ...extra}});
const keyOf = (row: ListedRow | null): string => row!.key;

describe("后台任务的行（jobs.md 输出 20）", () => {
    test("后台命令一行：种类“命令”、在跑、不是前台、算进后台件数；从清单停下交回已受理，回执进了会话之后不再列", async () => {
        const {parent, tasks} = await open({"nbook.agent/profileSettings": {[MAIN_PROFILE]: {approvalMode: "yolo"}}});
        await turn(parent, "跑", [{tool: "shell", args: {command: "echo 开始; sleep 30", async: true}}, "好"]);
        const group = await waitGroup(tasks, parent.id, "命令那一行", (next) => next.rows.length === 1);
        // 父会话这一轮已经收口：没有组头，块的“打开”来自行的归属。
        expect(group).toMatchObject({head: null, open: {plugin: "nbook.agent", target: {command: FOCUS, args: {sessionId: parent.id}}}});
        expect(group.rows[0]).toMatchObject({kind: "nbook.agent.shell", kindLabel: agentText("tasks.kind.shell"), state: "running", foreground: false, stoppable: true, open: null});
        expect(group.rows[0]!.title).toContain("sleep 30");
        expect(ok(await tasks.own({})).background.count).toBe(1);
        expect(ok(await tasks.stop({key: keyOf(group.rows[0]!)}))).toEqual({outcome: "accepted"});
        // 用户停的不唤起父会话：回执进了缓冲区（提醒已受理），这一行就不列了。
        await waitUntil("这一块消失", async () => groupOf(ok(await tasks.rows(ALL)), parent.id) === undefined);
        expect(ok(await tasks.own({})).background.count).toBe(0);
    });

    test("前台子代理等你批准：任务那一行等你处理、前台、不算后台件数，可打开子会话；父会话的组头写“正在回复”；子会话不另出行", async () => {
        const {w, parent, client, tasks} = await open();
        endpoint.scriptFor("改人物卡", {tool: "write", args: {path: "user://a.md", content: "x"}}, "改好了");
        endpoint.script(adhoc("改人物卡"), "好");
        const sent = await parent.send({commandId: cid(), input: {text: "派"}});
        if (!sent.ok || sent.value.runId === null) throw new Error(JSON.stringify(sent));
        const group = await waitGroup(tasks, parent.id, "任务那一行等你处理", (next) => next.rows.some((row) => row.state === "waiting"));
        const child = ok(await client.tree({sessionId: parent.id}))[0]!;
        expect(group.waiting).toBe(true);
        expect(group.head).toMatchObject({kind: "nbook.agent.session", state: "running", message: agentText("tasks.replying"), foreground: true, stoppable: true});
        expect(group.head!.key).toContain(`session:${parent.id}:${sent.value.runId}`);
        expect(group.rows).toHaveLength(1);
        expect(group.rows[0]).toMatchObject({kind: "nbook.agent.agent", kindLabel: agentText("tasks.kind.agent"), state: "waiting", message: agentText("tasks.approval"), foreground: true, open: {command: FOCUS, args: {sessionId: child.id}}});
        expect(ok(await tasks.own({})).background.count).toBe(0);
        ok(await client.resolve({sessionId: child.id, commandId: cid(), id: child.pending![0]!.id, decision: "allow"}));
        await parent.waitRun(sent.value.runId);
        await waitUntil("都收口后整块消失", async () => groupOf(ok(await tasks.rows(ALL)), parent.id) === undefined);
        expect(w.work.collect().items).toEqual([]);
    });

    test("后台子代理向父 Agent 提问：任务那一行仍是在跑，进展写“在问：…”，算进后台件数", async () => {
        const {parent, tasks} = await open({"nbook.agent/profileSettings": {[MAIN_PROFILE]: {agents: {added: [MAIN_PROFILE], removed: []}}}});
        endpoint.scriptFor("按大纲起草", {tool: "ask", args: {questions: [{question: "要几章？", options: [{label: "三章"}, {label: "五章"}]}]}}, "按三章写完了。");
        await turn(parent, "派", [{tool: "agent_spawn", args: {profile: MAIN_PROFILE, prompt: "按大纲起草", async: true}}, "好"]);
        const group = await waitGroup(tasks, parent.id, "任务停在提问上", (next) => next.rows.some((row) => row.kind === "nbook.agent.agent" && JSON.stringify(row.message).includes("tasks.asking")));
        const row = group.rows.find((item) => item.kind === "nbook.agent.agent")!;
        expect(row).toMatchObject({state: "running", foreground: false, message: {key: "tasks.asking", ns: "nbook.agent"}});
        expect(JSON.stringify(row.message)).toContain("要几章？");
        expect(ok(await tasks.own({})).background.count).toBeGreaterThanOrEqual(1);
    });
});

describe("后台任务的行：结束、归属与大小（jobs.md 输出 20）", () => {
    test("子会话里起的后台命令归到根会话：行落在根会话的块里，清单里没有以子会话为根的块", async () => {
        const {parent, client, tasks} = await open({"nbook.agent/profileSettings": {[MAIN_PROFILE]: {approvalMode: "yolo"}, [ADHOC_PROFILE]: {approvalMode: "yolo"}}});
        endpoint.scriptFor("在子会话里起命令", {tool: "shell", args: {command: "sleep 30", async: true}}, "起好了");
        await turn(parent, "派", [adhoc("在子会话里起命令"), "好"]);
        const child = ok(await client.tree({sessionId: parent.id}))[0]!.id;
        const group = await waitGroup(tasks, parent.id, "命令那一行", (next) => next.rows.some((row) => row.kind === "nbook.agent.shell"));
        expect(group.rows.find((row) => row.kind === "nbook.agent.shell")!.open).toBeNull();
        expect(groupOf(ok(await tasks.rows(ALL)), child)).toBeUndefined();
    });

    test("进展按编码后的大小裁短，不靠去控制字符：最后一行是 750 个双引号（JSON 里各占 2 字节），进展写出来不超过 900 字节、末尾加省略号", async () => {
        const {parent, tasks} = await open({"nbook.agent/profileSettings": {[MAIN_PROFILE]: {approvalMode: "yolo"}}});
        await turn(parent, "跑", [{tool: "shell", args: {command: "printf '\"%.0s' $(seq 1 750); echo; sleep 30", async: true}}, "好"]);
        const group = await waitGroup(tasks, parent.id, "带着最后一行", (next) => next.rows.some((row) => typeof row.message === "string" && row.message.startsWith("\"")));
        const message = group.rows[0]!.message as string;
        expect(message.endsWith("…")).toBe(true);
        expect(message.startsWith("\"\"\"")).toBe(true);
        expect(Buffer.byteLength(JSON.stringify(message), "utf8")).toBeLessThanOrEqual(900);
        expect(ok(await tasks.stop({key: group.rows[0]!.key}))).toEqual({outcome: "accepted"});
    });
});

describe("后台任务的行：提问与等你处理（jobs.md 输出 20）", () => {
    test("提问是文字引用的参数，很长时同样按编码后的大小裁短：这一行照样列出，提问末尾加省略号", async () => {
        const {parent, tasks} = await open({"nbook.agent/profileSettings": {[MAIN_PROFILE]: {agents: {added: [MAIN_PROFILE], removed: []}}}});
        const question = `要几章？${"长".repeat(1000)}`;
        endpoint.scriptFor("按大纲起草", {tool: "ask", args: {questions: [{question, options: [{label: "三章"}, {label: "五章"}]}]}}, "按三章写完了。");
        await turn(parent, "派", [{tool: "agent_spawn", args: {profile: MAIN_PROFILE, prompt: "按大纲起草", async: true}}, "好"]);
        const group = await waitGroup(tasks, parent.id, "任务停在提问上", (next) => next.rows.some((row) => typeof row.message === "object" && row.message !== null && (row.message as {key?: string}).key === "tasks.asking"));
        const message = group.rows.find((row) => row.kind === "nbook.agent.agent")!.message as unknown as {params: {question: string}};
        expect(message.params.question.startsWith("要几章？长")).toBe(true);
        expect(message.params.question.endsWith("…")).toBe(true);
        expect(Buffer.byteLength(JSON.stringify(message.params.question), "utf8")).toBeLessThanOrEqual(900);
    });

    test("后台子代理在等你回答（questions 是 user）时，任务那一行是等你处理，进展写“等你回答”", async () => {
        const {parent, client, tasks} = await open({"nbook.agent/profileSettings": {[MAIN_PROFILE]: {agents: {added: [MAIN_PROFILE], removed: []}}}});
        endpoint.scriptFor("问用户几章", {tool: "ask", args: {questions: [{question: "要几章？", options: [{label: "三章"}, {label: "五章"}]}]}}, "好");
        await turn(parent, "派", [{tool: "agent_spawn", args: {profile: MAIN_PROFILE, prompt: "问用户几章", async: true, questions: "user"}}, "好"]);
        const group = await waitGroup(tasks, parent.id, "任务那一行等你回答", (next) => next.rows.some((row) => row.kind === "nbook.agent.agent" && row.state === "waiting"));
        const child = ok(await client.tree({sessionId: parent.id}))[0]!;
        expect(group.waiting).toBe(true);
        expect(group.rows.find((row) => row.kind === "nbook.agent.agent")).toMatchObject({state: "waiting", message: agentText("tasks.question"), foreground: false, open: {command: FOCUS, args: {sessionId: child.id}}});
    });

    test("根会话自己调要批准的工具：组头是等你处理，进展写“等你批准”", async () => {
        const {parent, tasks} = await open();
        endpoint.script({tool: "write", args: {path: "user://a.md", content: "x"}});
        const sent = await parent.send({commandId: cid(), input: {text: "写文件"}});
        if (!sent.ok) throw new Error(JSON.stringify(sent));
        const group = await waitGroup(tasks, parent.id, "组头等你批准", (next) => next.head?.state === "waiting");
        expect(group.head).toMatchObject({message: agentText("tasks.approval"), stoppable: true});
        expect(group.waiting).toBe(true);
        expect((await parent.abort({commandId: cid()})).ok).toBe(true);
    });

    test("有归属的会话树里派出的子会话在跑时不出“子会话”行（没有任务跟着它的这次运行；对照没有归属时出行，见子会话那一条）", async () => {
        const {w, client, tasks} = await open();
        const created = await w.service.create({profile: MAIN_PROFILE, owner: {id: "bot-1"}});
        if (!created.ok) throw new Error(created.code);
        const bot = created.value;
        endpoint.scriptFor("查清末邮政", "查到了。");
        await turn(bot, "派", [adhoc("查清末邮政"), "好"]);
        const child = ok(await client.tree({sessionId: bot.id}))[0]!.id;
        const request = endpoint.holdFor("查清末邮政");
        const sent = await w.service.session(child).send({commandId: cid(), input: {text: "再查一下邮票"}});
        if (!sent.ok || sent.value.runId === null) throw new Error(JSON.stringify(sent));
        await request.arrived;
        expect((await w.service.session(child).snapshot()).status.state).toBe("running");
        expect(ok(await tasks.rows(ALL)).groups).toEqual([]);
        request.release();
    });
});

describe("行的大小（background-tasks.md 输出 19）", () => {
    test("命令的最后一行很长、满是控制字符：这一行照样列出、可停、算进后台件数，进展去掉控制字符", async () => {
        const {parent, tasks} = await open({"nbook.agent/profileSettings": {[MAIN_PROFILE]: {approvalMode: "yolo"}}});
        // 420 个 U+0001 再接“ OK”，一次写出（进展按时间节流，分两次写只报得到第一块）：编码成 JSON 一个控制字符占 6 字节，不裁的话
        // 整行超过 2 KiB 被清单丢掉。
        await turn(parent, "跑", [{tool: "shell", args: {command: "printf '%s OK\\n' \"$(head -c 420 /dev/zero | tr '\\0' '\\1')\"; sleep 30", async: true}}, "好"]);
        const group = await waitGroup(tasks, parent.id, "带着最后一行", (next) => next.rows.some((row) => typeof row.message === "string" && row.message.includes("OK")));
        const row = group.rows[0]!;
        expect(row.message).toBe(" OK");
        expect(row.stoppable).toBe(true);
        expect(ok(await tasks.own({})).background.count).toBe(1);
        expect(ok(await tasks.stop({key: row.key}))).toEqual({outcome: "accepted"});
    });

    test("命令本身很长（400 个汉字，没有控制字符）：标题按编码后的大小裁短、末尾加省略号，这一行照样列出", async () => {
        const {parent, tasks} = await open({"nbook.agent/profileSettings": {[MAIN_PROFILE]: {approvalMode: "yolo"}}});
        await turn(parent, "跑", [{tool: "shell", args: {command: `sleep 30 # ${"长".repeat(400)}`, async: true}}, "好"]);
        const group = await waitGroup(tasks, parent.id, "命令那一行", (next) => next.rows.length === 1);
        const title = group.rows[0]!.title as string;
        expect(title.startsWith("sleep 30 # 长")).toBe(true);
        expect(title.endsWith("…")).toBe(true);
        expect(Buffer.byteLength(JSON.stringify(title), "utf8")).toBeLessThanOrEqual(600);
        expect(ok(await tasks.stop({key: group.rows[0]!.key}))).toEqual({outcome: "accepted"});
    });
});

describe("会话的行（sessions.md 输出 30）", () => {
    test("根会话自己等你回答：组头是等你处理，进展写“等你回答”", async () => {
        const {parent, tasks} = await open();
        endpoint.script({tool: "ask", args: {questions: [{question: "要几章？", options: [{label: "三章"}, {label: "五章"}]}]}});
        const sent = await parent.send({commandId: cid(), input: {text: "写大纲"}});
        if (!sent.ok) throw new Error(JSON.stringify(sent));
        const group = await waitGroup(tasks, parent.id, "组头等你回答", (next) => next.head?.state === "waiting");
        expect(group.head).toMatchObject({message: agentText("tasks.question"), stoppable: true});
        expect(group.waiting).toBe(true);
    });

    test("根会话在跑时一行组头，按运行定址；从清单停下后变成“有暂停的待发消息等你放行”、不可停，旧行的键得 row-gone；在跑的工作不报留着的话", async () => {
        const {w, parent, tasks} = await open();
        const request = endpoint.hold();
        const sent = await parent.send({commandId: cid(), input: {text: "写一段"}});
        if (!sent.ok || sent.value.runId === null) throw new Error(JSON.stringify(sent));
        await request.arrived;
        expect((await parent.enqueue({commandId: cid(), input: {text: "再写一段"}, mode: "followup"})).ok).toBe(true);
        const running = await waitGroup(tasks, parent.id, "组头", (next) => next.head !== null);
        expect(running.head).toMatchObject({kind: "nbook.agent.session", kindLabel: agentText("tasks.kind.session"), state: "running", message: agentText("tasks.replying"), foreground: true, stoppable: true, open: {command: FOCUS, args: {sessionId: parent.id}}});
        expect(running.head!.key).toContain(`session:${parent.id}:${sent.value.runId}`);
        expect(ok(await tasks.own({})).background.count).toBe(0);
        expect(ok(await tasks.stop({key: keyOf(running.head)}))).toEqual({outcome: "accepted"});
        request.release();
        const held = await waitGroup(tasks, parent.id, "留着的话", (next) => next.head?.message !== undefined && JSON.stringify(next.head.message) === JSON.stringify(agentText("tasks.held")));
        expect(held.head).toMatchObject({state: "waiting", stoppable: false});
        expect(held.head!.key).toContain(`session:${parent.id}:held-`);
        expect(held.waiting).toBe(true);
        expect(await tasks.stop({key: keyOf(running.head)})).toMatchObject({ok: false, code: "row-gone"});
        expect(w.work.collect().items).toEqual([]);

        // 放行、再停一次：又是留着的话，但是另一行（输出 19：同一代里不复用已经消失的行 id）。
        const again = endpoint.hold();
        expect((await parent.resume({commandId: cid()})).ok).toBe(true);
        await again.arrived;
        expect((await parent.enqueue({commandId: cid(), input: {text: "第三段"}, mode: "followup"})).ok).toBe(true);
        const second = await waitGroup(tasks, parent.id, "第二次运行的组头", (next) => next.head?.state === "running");
        expect(ok(await tasks.stop({key: keyOf(second.head)}))).toEqual({outcome: "accepted"});
        again.release();
        const heldAgain = await waitGroup(tasks, parent.id, "又留着话", (next) => next.head !== null && next.head.key.includes(":held-"));
        expect(heldAgain.head!.key).not.toBe(held.head!.key);
    });

    test("有归属的会话（调用方是 Workflow 的也算根）不出会话的行；它起的后台命令照常出行、可停，子代理任务出行但不可停；块没有组头、标题与打开取它的根", async () => {
        const {w, tasks} = await open({"nbook.agent/profileSettings": {[MAIN_PROFILE]: {approvalMode: "yolo"}}});
        const created = await w.service.create({profile: MAIN_PROFILE, owner: {id: "bot-1"}, caller: {kind: "workflow", id: "wf-1", callId: "step-1"}});
        if (!created.ok) throw new Error(created.code);
        const bot = created.value;
        const request = endpoint.hold();
        const sent = await bot.send({commandId: cid(), input: {text: "在吗"}});
        if (!sent.ok || sent.value.runId === null) throw new Error(JSON.stringify(sent));
        await request.arrived;
        // 在跑也不出组头：读两遍，第二遍时运行早已被会话表看到。
        await waitUntil("会话表看到它在跑", () => w.work.collect().items.length === 1);
        expect(groupOf(ok(await tasks.rows(ALL)), bot.id)).toBeUndefined();
        request.release();
        await bot.waitRun(sent.value.runId);
        await turn(bot, "跑", [{tool: "shell", args: {command: "sleep 30", async: true}}, "好"]);
        const group = await waitGroup(tasks, bot.id, "命令那一行", (next) => next.rows.length === 1);
        // 有调用方的会话不生成标题（builtin-profiles.md）：块的标题是“未命名”。
        expect(group).toMatchObject({head: null, title: agentText("tasks.untitled"), open: {plugin: "nbook.agent", target: {command: FOCUS, args: {sessionId: bot.id}}}});
        expect(ok(await tasks.stop({key: keyOf(group.rows[0]!)}))).toEqual({outcome: "accepted"});

        // 它派的子代理：以用户身份停会把子会话排着的话变成用户留着的，而这棵树不出会话行，所以不可停（同决定 7）。
        const child = endpoint.holdFor("翻查人物卡");
        await turn(bot, "派", [adhoc("翻查人物卡", {async: true}), "好"]);
        await child.arrived;
        const withAgent = await waitGroup(tasks, bot.id, "子代理那一行", (next) => next.rows.some((row) => row.kind === "nbook.agent.agent"));
        expect(withAgent.rows.find((row) => row.kind === "nbook.agent.agent")).toMatchObject({state: "running", stoppable: false});
        child.release();
    });

    test("子会话在跑、没有子代理任务跟着它这次运行时出一行“子会话”，归属根会话（有任务跟着时不另出，见前台子代理等你批准那条）", async () => {
        const {w, parent, client, tasks} = await open();
        endpoint.scriptFor("查清末邮政", "查到了。");
        // 前台派发：结果由这次调用交回，没有回执，父会话不会被唤起再开一次运行。
        await turn(parent, "派", [adhoc("查清末邮政"), "好"]);
        const child = ok(await client.tree({sessionId: parent.id}))[0]!.id;
        expect(groupOf(ok(await tasks.rows(ALL)), parent.id)).toBeUndefined();
        // 用户直接在子会话里发话：没有任务跟着这次运行。
        const request = endpoint.holdFor("查清末邮政");
        const sent = await w.service.session(child).send({commandId: cid(), input: {text: "再查一下邮票"}});
        if (!sent.ok || sent.value.runId === null) throw new Error(JSON.stringify(sent));
        await request.arrived;
        const group = await waitGroup(tasks, parent.id, "子会话那一行", (next) => next.rows.length === 1);
        expect(group.head).toBeNull();
        expect(group.rows[0]).toMatchObject({kind: "nbook.agent.subsession", kindLabel: agentText("tasks.kind.subsession"), state: "running", foreground: true, stoppable: true, open: {command: FOCUS, args: {sessionId: child}}});
        expect(group.rows[0]!.key).toContain(`session:${child}:${sent.value.runId}`);
        // 停下之前排一句：停下后它成了暂停的待发消息，子会话这一行随之变成“有暂停的待发消息等你放行”、不可停。
        expect((await w.service.session(child).enqueue({commandId: cid(), input: {text: "顺便查邮戳"}, mode: "followup"})).ok).toBe(true);
        expect(ok(await tasks.stop({key: keyOf(group.rows[0]!)}))).toEqual({outcome: "accepted"});
        request.release();
        const held = await waitGroup(tasks, parent.id, "子会话留着话", (next) => next.rows.some((row) => row.key.includes(`session:${child}:held-`)));
        expect(held.rows[0]).toMatchObject({kind: "nbook.agent.subsession", state: "waiting", message: agentText("tasks.held"), stoppable: false});
    });
});

describe("会话的行：时刻与程序自己开的会话（sessions.md 输出 30）", () => {
    test("组头的开始时刻是这次运行开始的时刻、不随读取而变；留着的话那一行取停下的时刻，不是运行开始的时刻", async () => {
        const {w, parent, tasks} = await open();
        const clock = w.settings.clock;
        await clock.advance(7_000);
        const startedAt = clock.now();
        const request = endpoint.hold();
        const sent = await parent.send({commandId: cid(), input: {text: "写一段"}});
        if (!sent.ok || sent.value.runId === null) throw new Error(JSON.stringify(sent));
        await request.arrived;
        expect((await parent.enqueue({commandId: cid(), input: {text: "再写一段"}, mode: "followup"})).ok).toBe(true);
        const running = await waitGroup(tasks, parent.id, "组头", (next) => next.head !== null);
        expect(running.head!.startedAt).toBe(new Date(startedAt).toISOString());
        await clock.advance(5_000);
        const stoppedAt = clock.now();
        expect(ok(await tasks.stop({key: keyOf(running.head)}))).toEqual({outcome: "accepted"});
        request.release();
        const held = await waitGroup(tasks, parent.id, "留着的话", (next) => next.head?.state === "waiting");
        expect(held.head!.startedAt).toBe(new Date(stoppedAt).toISOString());
        await clock.advance(3_000);
        expect((await waitGroup(tasks, parent.id, "仍是留着的话", (next) => next.head?.state === "waiting")).head!.startedAt).toBe(new Date(stoppedAt).toISOString());
    });

    test("重启之后打开会话时已有留着的话：留着的话那一行的开始时刻是打开句柄的时刻，不是停下时、也不是 0", async () => {
        counter += 1;
        const dir = join(root, `reopen-${String(counter)}`);
        const plugins = [definitionAt("server", tasksDescriptor, tasksBackendPlugin)];
        const userSettings = {...localModelSettings(endpoint.baseUrl), "nbook.agent/modelRetries": 0};
        const first = await agentWorld(dir, {plugins, userSettings});
        const created = await first.service.create({profile: MAIN_PROFILE});
        if (!created.ok) throw new Error(created.code);
        const id = created.value.id;
        const request = endpoint.hold();
        const sent = await created.value.send({commandId: cid(), input: {text: "写一段"}});
        if (!sent.ok || sent.value.runId === null) throw new Error(JSON.stringify(sent));
        await request.arrived;
        expect((await created.value.enqueue({commandId: cid(), input: {text: "再写一段"}, mode: "followup"})).ok).toBe(true);
        await first.settings.clock.advance(2_000);
        expect((await created.value.abort({commandId: cid(), keepQueue: true})).ok).toBe(true);
        request.release();
        await created.value.waitRun(sent.value.runId);
        await first.close();

        const second = await agentWorld(dir, {plugins, userSettings});
        worlds.push(second);
        await second.settings.clock.advance(9_000);
        const openedAt = second.settings.clock.now();
        expect((await second.service.session(id).snapshot()).status.state).toBe("idle");
        const {remote} = await second.window("tasks");
        const held = await waitGroup(remote.use(tasksContract), id, "打开时就有的留着的话", (next) => next.head?.state === "waiting");
        expect(held.head).toMatchObject({message: agentText("tasks.held"), stoppable: false});
        expect(held.head!.startedAt).toBe(new Date(openedAt).toISOString());
    });

    test("程序自己开的标题会话在跑时不出行、不出块：清单里没有以它为根的会话块", async () => {
        const tiny = fakeEndpoint();
        try {
            const {w, parent, tasks} = await open({
                "nbook.models/providers": [
                    {id: "local", kind: "custom", name: "本机", baseUrl: endpoint.baseUrl, api: "openai-completions", auth: "none", models: [{id: "m", enabled: true, contextWindow: 32_000}]},
                    {id: "small", kind: "custom", name: "小模型", baseUrl: tiny.baseUrl, api: "openai-completions", auth: "none", models: [{id: "t", enabled: true, contextWindow: 32_000}]},
                ],
                "nbook.models/roles": {items: ["tiny", "fast", "main", "deep", "compaction"].map((id) => ({id, axis: id === "compaction" ? "specialist" : "gradient", name: "", description: "", model: id === "tiny" ? "small/t" : id === "fast" || id === "deep" ? null : "local/m"}))},
            });
            const hold = tiny.hold();
            tiny.script({tool: "yield", args: {title: "雨夜", description: "说明"}});
            await turn(parent, "第一轮", ["好"]);
            await hold.arrived;
            const titleId = titleSessionId(parent.id);
            // 标题会话此刻确实在跑：清单没有它不是因为它还没开始。
            expect((await w.service.session(titleId).snapshot()).status.state).toBe("running");
            expect((await w.service.session(titleId).snapshot()).header.profile).toBe(SESSION_TITLE_PROFILE);
            expect(ok(await tasks.rows(ALL)).groups).toEqual([]);
            hold.release();
        } finally {
            tiny.stop();
        }
    });
});

// 靠只读目录造写入失败：root 照样写得进去，Windows 不认这些权限位。
describe.skipIf(process.platform === "win32" || process.getuid?.() === 0)("子代理停不下来（jobs.md 输出 4、20，失败码 stop-failed）", () => {
    const TOOL = "test.stuck.hold";
    const PROFILE = "test.stuck.worker";

    /**
     * 起一个真实的后台子代理，它的工具一直等到收到中止才返回一段超过 16 KiB 的结果；测试在中止之前把这个子会话日志的 `blobs/`
     * 目录改成只读，于是收口时写大结果的那一批真的写不进去（内核交回 `log-broken`），不替换任何内核模块。
     */
    async function stuck() {
        const handles: {sessionId?: string; started: Promise<void>; markStarted: () => void} = {started: Promise.resolve(), markStarted: () => undefined};
        handles.started = new Promise<void>((resolve) => {
            handles.markStarted = resolve;
        });
        const declared = agentTool(TOOL, {description: "等到被中止", parameters: {type: "object"}, version: "1", effect: "read"});
        const profile = agentProfile(PROFILE, {name: "卡住", description: "测试用", tools: {required: [TOOL], optional: []}});
        const plugin: PluginDefinition = {id: "test.stuck", entries: [defineEntry({id: "server", location: "server", activationEvents: [declared.activationEvent, profile.activationEvent], contributions: [declared.contribution, profile.contribution], activate: () => ({contributions: {
            "agent.profiles": {[PROFILE]: defineProfile({id: PROFILE, version: "1", name: "卡住", description: "测试用", system: "你等着。", tools: {required: [TOOL]}})},
            "agent.tools": {[TOOL]: {create: () => ({execute: async (_args: unknown, call: ToolContext) => {
                handles.sessionId = call.sessionId;
                handles.markStarted();
                await new Promise<void>((resolve) => call.signal.addEventListener("abort", () => resolve(), {once: true}));
                return "长".repeat(20_000);
            }})}},
        }})})]};
        const opened = await open({"nbook.agent/profileSettings": {[MAIN_PROFILE]: {approvalMode: "yolo", agents: {added: [PROFILE], removed: []}}}});
        const registration = await opened.w.register(plugin);
        expect(registration.result).toMatchObject({status: "accepted"});
        endpoint.scriptFor("卡住不动", {tool: "test__stuck__hold"}, "不会到这里");
        await turn(opened.parent, "派", [{tool: "agent_spawn", args: {profile: PROFILE, prompt: "卡住不动", async: true}}, "好"]);
        await handles.started;
        const blobs = join(opened.w.stateRoot, "agent", "sessions", handles.sessionId!, "blobs");
        await chmod(blobs, 0o500);
        const spawned = (await opened.parent.path()).filter((event) => event.type === "toolResult").map((event) => event.data as {details?: {jobId?: string}}).find((data) => data.details?.jobId !== undefined);
        return {...opened, child: handles.sessionId!, jobId: spawned!.details!.jobId!, restore: () => chmod(blobs, 0o700)};
    }

    test("输出 4：模型的 kill 工具在子代理的收口批写不下时交回 stop-failed 的文案与码，不说已停止", async () => {
        const {parent, jobId, restore} = await stuck();
        try {
            await turn(parent, "停", [{tool: "kill", args: {job: jobId}}, "好"]);
        } finally {
            await restore();
        }
        const killed = (await parent.path()).filter((event) => event.type === "toolResult").map((event) => event.data as unknown as {tool: string; text: string; status: string; code?: string}).find((data) => data.tool === "nbook.agent.kill")!;
        expect(killed).toMatchObject({status: "error", code: "stop-failed"});
        expect(killed.text).toContain(`没能停下 ${jobId}（log-broken）`);
        expect(killed.text).not.toContain("已停止");
    });

    test("输出 4、11：远程 killJob 在同样的故障下交回 stop-failed 与原因码；任务没有按“用户停的”收口，回执不写“被用户停止”", async () => {
        const {w, parent, jobId, restore} = await stuck();
        const {client} = await w.window("u");
        endpoint.script("收到");
        let result: Awaited<ReturnType<typeof client.killJob>>;
        try {
            result = await client.killJob({sessionId: parent.id, jobId});
        } finally {
            await restore();
        }
        expect(result).toEqual({ok: false, code: "stop-failed", detail: {code: "log-broken"}});
        // 它之后是因为日志写坏了才收口：失败，不是“已停止”，回执照常唤起父会话、不写“被用户停止”。
        await waitUntil("回执进了父会话", async () => (await parent.path()).some((event) => event.type === "hostNotice" && (event.data as {text: string}).text.includes(jobId)));
        const receipt = (await parent.path()).filter((event) => event.type === "hostNotice").map((event) => (event.data as {text: string}).text).find((text) => text.includes(jobId))!;
        expect(receipt).not.toContain("被用户停止");
        expect(ok(await client.jobs({sessionId: parent.id})).find((job) => job.id === jobId)).toMatchObject({state: "failed"});
    });

    test("输出 20：从清单停这个停不下来的子代理任务交回“未知”，不说已受理", async () => {
        const {parent, tasks, jobId, restore} = await stuck();
        const group = await waitGroup(tasks, parent.id, "子代理那一行", (next) => next.rows.some((row) => row.key.includes(jobId)));
        const row = group.rows.find((item) => item.key.includes(jobId))!;
        expect(row.stoppable).toBe(true);
        try {
            expect(ok(await tasks.stop({key: row.key}))).toEqual({outcome: "unknown"});
        } finally {
            await restore();
        }
    });
});

describe("提供方的停止与列出（直接调用，真实会话表与任务中心；sessions.md 输出 30、jobs.md 输出 18、20）", () => {
    /** 内存存储上的真实内核与会话表、真实任务中心；清单提供方按产品的接法接上。 */
    async function direct() {
        const model = createTestModel();
        const host = createAgentHost({
            store: createMemoryStore(),
            profiles: {resolve: (key) => (key === defaultTestProfile.id ? defaultTestProfile : undefined)},
            models: model.port,
            tools: {declarations: () => [], create: (id) => Promise.reject(new Error(`no tool ${id}`))},
            resources: () => ({read: async () => undefined, resolve: (uri) => uri}),
            sessions: {get: (id) => Promise.reject(new Error(`no session ${id}`))},
            clock: createTestClock(),
            approve: async () => ({verdict: "allow", by: "test-policy"}),
        });
        const reports: string[] = [];
        const report = (code: string, message: string) => void reports.push(`${code}: ${message}`);
        const table = new SessionTable({host, clock: {schedule: () => () => undefined, now: () => 0}, beforeOpen: async () => undefined, report});
        for (const id of ["p", "c"]) {
            const created = await table.create({profile: defaultTestProfile.id, id});
            if (!created.ok) throw new Error(created.code);
        }
        const jobs = new JobCenter({clock: createTestClock(), limits: () => ({perSession: 8, global: 16}), newId: () => crypto.randomUUID().replaceAll("-", "")});
        const relations = new SessionRelations();
        const provider = agentTaskRows({table, jobs, relations, titles: new SessionTitles(), internal: new Set(), owned: new Set(), report});
        const live = (owner: string): Job => {
            const reserved = jobs.reserve(owner, "shell", "inv", "后台命令");
            if (!reserved.ok) throw new Error(reserved.code);
            jobs.start(reserved.job, {kill: async () => jobs.end(reserved.job, "aborted", {reason: "aborted"}), result: async () => "结果"});
            return reserved.job;
        };
        return {model, table, jobs, relations, provider, reports, report, live};
    }

    const sessionRows = (provider: ReturnType<typeof agentTaskRows>) => provider.rows().filter((row) => row.id.startsWith("session:"));

    test("sessions 输出 30：那次运行已经收口、用户又开了下一轮之后，用旧行的键停得被拒（已经结束），下一轮的运行不受影响", async () => {
        const {model, table, provider} = await direct();
        const view = table.view("p");
        model.script({text: "一", hold: true}, {text: "二", hold: true});
        const first = await view.send({commandId: "c-1", input: {text: "第一句"}});
        if (!first.ok) throw new Error(first.code);
        await waitUntil("第一次运行", () => sessionRows(provider).length === 1);
        const stale = sessionRows(provider)[0]!.id;
        expect(stale).toBe(`session:p:${first.value.runId!}`);
        expect((await view.abort({commandId: "c-2"})).ok).toBe(true);
        await waitUntil("回到空闲", () => sessionRows(provider).length === 0);
        const second = await view.send({commandId: "c-3", input: {text: "第二句"}});
        if (!second.ok) throw new Error(second.code);
        await waitUntil("第二次运行", () => sessionRows(provider)[0]?.id === `session:p:${second.value.runId!}`);
        expect(await provider.stop(stale, new AbortController().signal)).toEqual({kind: "rejected", reason: agentText("tasks.stop.ended")});
        // 第二次运行没被停：仍在跑，行还在、还可停。
        expect((await view.snapshot()).status.state).toBe("running");
        expect(sessionRows(provider)[0]).toMatchObject({id: `session:p:${second.value.runId!}`, state: "running", stoppable: true});
        expect(await provider.stop(`session:p:${second.value.runId!}`, new AbortController().signal)).toEqual({kind: "accepted"});
        await table.stop();
    });

    test("jobs 输出 18：子代理任务跟着的那次运行已经收口、用户又开了下一轮时，停它交回“已经结束”，不停下一轮", async () => {
        const {model, table, jobs, report} = await direct();
        const view = table.view("c");
        model.script({text: "一"}, {text: "二", hold: true});
        const first = await view.send({commandId: "c-1", input: {text: "第一句"}});
        if (!first.ok) throw new Error(first.code);
        await view.waitRun(first.value.runId!);
        const second = await view.send({commandId: "c-2", input: {text: "第二句"}});
        if (!second.ok) throw new Error(second.code);
        await waitUntil("第二次运行在跑", async () => (await view.snapshot()).status.state === "running");
        const reserved = jobs.reserve("p", "agent", "inv", "跟着第一次运行的任务");
        if (!reserved.ok) throw new Error(reserved.code);
        // 任务跟的是第一次运行，它此刻已经收口；停它的请求在跟随结算之前发出。
        new ChildRuns({table, jobs, report}).start(reserved.job, "c", first.value.runId!, true, async () => ({problem: "不存全文"}));
        expect(await jobs.kill(null, reserved.job.id)).toBe("already-ended");
        expect((await view.snapshot()).status.state).toBe("running");
        await table.view("c").abort({commandId: "c-3"});
        await table.stop();
    });

    test("jobs 输出 20：已经结束、已不在的任务从清单停得被拒；驱动停不下来交回未知", async () => {
        const {jobs, provider, live} = await direct();
        const ended = live("p");
        jobs.end(ended, "completed", {reason: "completed"});
        expect(await provider.stop(`job:${ended.id}`, new AbortController().signal)).toEqual({kind: "rejected", reason: agentText("tasks.stop.ended")});
        expect(await provider.stop("job:没有这件", new AbortController().signal)).toEqual({kind: "rejected", reason: agentText("tasks.stop.gone")});
        const reserved = jobs.reserve("p", "agent", "inv", "停不下的");
        if (!reserved.ok) throw new Error(reserved.code);
        jobs.start(reserved.job, {kill: async () => ({kind: "stop-failed", code: "log-broken"}), result: async () => "结果"});
        expect(await provider.stop(`job:${reserved.job.id}`, new AbortController().signal)).toEqual({kind: "unknown"});
    });

    test("jobs 输出 20：只送了短回执的、提醒已受理的、已被取走的不列；回执正在送、写入结果未知的照列；终态照实写；远程 jobs 的 awaitingReceipt 同判（输出 9）", async () => {
        const {jobs, provider, live} = await direct();
        const ended = (reason: "completed" | "failed") => {
            const job = live("p");
            jobs.end(job, reason, {reason});
            return job;
        };
        const unclaimed = ended("completed");
        const announced = ended("failed");
        const accepted = ended("completed");
        const unknown = ended("completed");
        const sending = ended("completed");
        const states = () => Object.fromEntries(provider.rows().map((row) => [row.id, row.state]));
        // 远程 `jobs` 的项：回执还没交进会话的带 `awaitingReceipt`，与清单列不列同一条判据。
        const awaiting = (...all: Job[]) => all.filter((job) => jobItem(job).awaitingReceipt === true).map((job) => job.id).sort();
        const everyone = () => [unclaimed, announced, accepted, unknown, sending];
        // 结束了、回执还没有出口：列，状态是终态。
        expect(states()).toEqual({[`job:${unclaimed.id}`]: "succeeded", [`job:${announced.id}`]: "failed", [`job:${accepted.id}`]: "succeeded", [`job:${unknown.id}`]: "succeeded", [`job:${sending.id}`]: "succeeded"});
        expect(awaiting(...everyone())).toEqual(everyone().map((job) => job.id).sort());
        // 终态的行不可停、不是前台，也没有“在跑”的进展。
        expect(provider.rows().every((row) => !row.stoppable && row.foreground === false)).toBe(true);
        const claimed = jobs.claim("p").results;
        expect(claimed).toHaveLength(5);
        const exit = (job: Job) => job.exit as NoticeExit;
        // 正在送出：仍列。
        expect(Object.keys(states())).toHaveLength(5);
        jobs.announce(announced, exit(announced));
        exit(accepted).state = "pending";
        jobs.receiptSettled("p");
        exit(unknown).state = "unconfirmed";
        jobs.receiptTaken(unclaimed, exit(unclaimed));
        expect(states()).toEqual({[`job:${unknown.id}`]: "succeeded", [`job:${sending.id}`]: "succeeded"});
        expect(awaiting(...everyone())).toEqual([unknown.id, sending.id].sort());
        // 在跑的不带：它本来就算进行中。
        expect(jobItem(live("p")).awaitingReceipt).toBeUndefined();
    });

    test("jobs 输出 20：插件登记的任务统一是一种“plugin”，种类名写登记时的标签", async () => {
        const {jobs, provider, report} = await direct();
        const tool = toolJobs(jobs, {plugin: "test.p", sessionId: "p", live: new Set(["inv-1"]), revoked: () => false, onRevoke: () => undefined}, {report});
        const begun = tool.begin({invocation: "inv-1", sessionId: "p"} as never, {kind: "work", label: "长任务", summary: "整理大纲", stop: () => undefined});
        if (!begun.ok) throw new Error(begun.code);
        expect(provider.rows()).toEqual([expect.objectContaining({kind: "plugin", kindLabel: "长任务", title: "整理大纲", state: "running", stoppable: true})]);
    });

    test("jobs 输出 20：插件登记的任务标题很长时按编码后的大小裁短（200 个表情，每个 4 字节），末尾加省略号，不靠去控制字符", async () => {
        const {jobs, provider, report} = await direct();
        const tool = toolJobs(jobs, {plugin: "test.p", sessionId: "p", live: new Set(["inv-1"]), revoked: () => false, onRevoke: () => undefined}, {report});
        const begun = tool.begin({invocation: "inv-1", sessionId: "p"} as never, {kind: "work", label: "长任务", summary: "😀".repeat(200), stop: () => undefined});
        if (!begun.ok) throw new Error(begun.code);
        const title = provider.rows()[0]!.title as string;
        expect(title.endsWith("…")).toBe(true);
        expect(title.startsWith("😀😀")).toBe(true);
        expect(Buffer.byteLength(JSON.stringify(title), "utf8")).toBeLessThanOrEqual(600);
    });
});
