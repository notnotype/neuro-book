/**
 * 归属插件的单数地址与自有根接上真实内核（docs/specs/agent/resources.md 输出 22、验收 12；docs/specs/agent/permissions.md 输出 26 的
 * 自有根、验收 19）：测试插件 `testing/box-plugin.ts` 在描述顶层登记 `box://`（方案 `boxes`，自有根，`lock.md` 除外），本机模型端点
 * 指定真实 `write` 的调用，看工具结果、`toolStarted.approval` 的来源、审批向导的预览与盘上的文件。验收 19 写的是 bot 的 `bot://`，
 * 这里用同样形状的 `box://` 走同一条路：`bots` 插件的接线在后面的切片里另测。浏览器那半在 `session-host.test.ts`。
 */

import {afterAll, afterEach, beforeAll, describe, expect, test} from "bun:test";
import {mkdir, readFile, realpath, rm, symlink, writeFile} from "node:fs/promises";
import {join} from "node:path";

import type {SessionApi} from "@notnotype/nb-harness/kernel/contracts";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {ADHOC_PROFILE, MAIN_PROFILE} from "./shared/contracts";
import {ownerRootAddress} from "./shared/owner-roots";
import type {OwnerRoots} from "./shared/owner-roots";
import {AGENT_MODES_EXTENSION} from "./shared/permissions";
import type {AgentMode, Rule} from "./shared/permissions";
import {boxPlugin, BOX_ROOT} from "./testing/box-plugin";
import type {BoxPlugin, BoxPluginOptions} from "./testing/box-plugin";
import {fakeEndpoint, localModelSettings} from "./testing/endpoint";
import type {FakeEndpoint, Scripted} from "./testing/endpoint";
import {agentWorld} from "./testing/world";
import type {AgentWorld} from "./testing/world";

let root = "";
let endpoint: FakeEndpoint;
let counter = 0;
const worlds: AgentWorld[] = [];

beforeAll(async () => {
    root = await createTestTmpRoot("neuro-book-agent", "owner-roots");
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
type Approval = "ask" | "allow-writes" | "auto" | "yolo";

interface Scene {
    readonly w: AgentWorld;
    /** 第一个测试插件；`boxes` 方案的容器目录是 `container`，会话 `b1` 的目录是 `join(container, "b1")`。 */
    readonly box: BoxPlugin;
    readonly container: string;
}

/** 起一个场地：`boxes` 给的是额外的测试插件（缺省只有一个 `nbook.test-box`）。容器目录先建好，方案的挂载点由第一次写建出。 */
async function scene(options: {readonly rules?: readonly Rule[]; readonly box?: Partial<BoxPluginOptions>; readonly others?: readonly Partial<BoxPluginOptions>[]} = {}): Promise<Scene> {
    counter += 1;
    const dir = join(root, `w${String(counter)}`);
    const container = join(dir, "boxes");
    await mkdir(container, {recursive: true});
    const box = boxPlugin({container, ...options.box});
    const others = (options.others ?? []).map((other) => boxPlugin({container: null, ...other}));
    const w = await agentWorld(dir, {plugins: [box.definition, ...others.map((other) => other.definition)], userSettings: {...localModelSettings(endpoint.baseUrl), "nbook.agent/permissionRules": options.rules ?? []}});
    worlds.push(w);
    return {w, box, container};
}

/**
 * 建会话并定审批模式与 Agent 模式。`by` 给了时由这个插件建、归属 `b1`；`by: "probe"` 由测试世界的插件 `test.agent-probe` 建、
 * 同样归属 `b1`（归属别的插件）；不给时是没有归属的普通会话。
 */
async function session(s: Scene, options: {readonly by?: BoxPlugin | "probe"; readonly approval?: Approval; readonly mode?: AgentMode} = {}): Promise<SessionApi> {
    const created = options.by === undefined
        ? await s.w.service.create({profile: MAIN_PROFILE})
        : options.by === "probe"
            ? await s.w.service.create({profile: MAIN_PROFILE, owner: {id: "b1"}})
            : await options.by.service().create({profile: MAIN_PROFILE, owner: {id: "b1"}}, {asUser: true});
    if (!created.ok) throw new Error(created.code);
    await created.value.changeSettings({commandId: cid(), patch: {core: {approvalMode: options.approval ?? "ask"}, ...(options.mode === undefined ? {} : {[AGENT_MODES_EXTENSION]: {mode: options.mode}})}});
    return created.value;
}

/** 日志里每次顶层调用的放行记录（`toolStarted.approval`），按调用的先后。 */
const approvals = async (target: SessionApi): Promise<unknown[]> => (await target.path()).filter((event) => event.type === "toolStarted").map((event) => (event.data as {approval?: unknown}).approval);

interface Outcome {
    readonly status: string;
    readonly code?: string;
    readonly text: string;
    readonly files?: readonly {readonly address: string}[];
}
const results = async (target: SessionApi): Promise<Outcome[]> => (await target.path()).filter((event) => event.type === "toolResult").map((event) => {
    const data = event.data as unknown as {status: string; code?: string; text?: string; details?: {files?: {address: string}[]}};
    return {status: data.status, ...(data.code === undefined ? {} : {code: data.code}), text: data.text ?? "", ...(data.details?.files === undefined ? {} : {files: data.details.files})};
});

/** `auto` 下审批模型的答复：放行。 */
const REVIEW_ALLOW: Scripted = {tool: "submit_verdict", args: {decision: "allow", reason: "用户要的"}};

/**
 * 模型调一次工具再说“好”；跑完交回这次的工具结果。不等审批：要问的用 `untilAsked`。`reviewed`：`auto` 下这次调用要问审批模型，
 * 先给它一个放行的答复（端点按顺序答，不该问时多给的答复会被对话请求取走，结果对不上）。
 */
async function callTool(target: SessionApi, tool: string, args: Readonly<Record<string, unknown>>, reviewed = false): Promise<Outcome> {
    const before = (await results(target)).length;
    if (reviewed) endpoint.script({tool, args}, REVIEW_ALLOW, "好");
    else endpoint.script({tool, args}, "好");
    const sent = await target.send({commandId: cid(), input: {text: "做"}});
    if (!sent.ok || sent.value.runId === null) throw new Error(JSON.stringify(sent));
    await target.waitRun(sent.value.runId);
    return (await results(target))[before]!;
}

/** 模型调工具，等到它停在审批上，交回事项 id、询问的原因与回答的办法。 */
async function untilAsked(target: SessionApi, tool: string, args: Readonly<Record<string, unknown>>): Promise<{readonly id: string; readonly cause?: unknown; answer(decision: "allow" | "deny"): Promise<void>}> {
    const known = new Set((await target.path()).filter((event) => event.type === "interactionRequested").map((event) => event.id));
    endpoint.script({tool, args}, "好");
    const sent = await target.send({commandId: cid(), input: {text: "做"}});
    if (!sent.ok || sent.value.runId === null) throw new Error(JSON.stringify(sent));
    const runId = sent.value.runId;
    const asked = async () => (await target.path()).find((event) => event.type === "interactionRequested" && !known.has(event.id));
    await waitUntil("等审批", async () => (await asked()) !== undefined);
    const data = (await asked())!.data as unknown as {id: string; request: {cause?: unknown}};
    return {
        id: data.id,
        cause: data.request.cause,
        answer: async (decision) => {
            const resolved = await target.resolve({commandId: cid(), id: data.id, decision});
            expect(resolved.ok).toBe(true);
            await target.waitRun(runId);
        },
    };
}

const diagnosticEvents = (w: AgentWorld): readonly string[] => w.settings.diagnostics("hub").query({}).records.map((record) => record.event);
const own = {by: "mode:scratch", cause: {kind: "own"}};
const asksByMode = {kind: "approval-mode", mode: "ask"};
const allowedByMode = (mode: "allow-writes" | "yolo") => ({by: `mode:${mode}`, cause: {kind: "approval-mode", mode}});
const allowedByReviewer = {by: "mode:auto", cause: {kind: "reviewer", outcome: "allowed"}};
const unevaluable = (w: AgentWorld): number => diagnosticEvents(w).filter((event) => event === "agent.permission-rule-unevaluable").length;

describe("单数地址按归属改写（resources.md 输出 22、验收 12）", () => {
    test("归属测试插件的会话：box://a.md 写到 boxes://b1/a.md，自有目录免问、来源 own；box://lock.md 是例外，审批向导的预览算得出它的改动", async () => {
        const s = await scene();
        const owned = await session(s, {by: s.box});
        expect(await callTool(owned, "write", {path: "box://a.md", content: "甲\n"})).toMatchObject({status: "ok", files: [{address: "boxes://b1/a.md"}]});
        expect(await readFile(join(s.container, "b1", "a.md"), "utf8")).toBe("甲\n");
        expect(await approvals(owned)).toEqual([own]);

        const asked = await untilAsked(owned, "write", {path: "box://lock.md", content: "锁\n"});
        expect(asked.cause).toEqual(asksByMode);
        const {client} = await s.w.window("preview");
        const preview = await client.approvalPreview({sessionId: owned.id, interactionId: asked.id});
        expect(preview).toMatchObject({ok: true, value: {kind: "inline", preview: {files: [{address: "boxes://b1/lock.md", kind: "diff", before: "", after: "锁\n"}]}}});
        await asked.answer("deny");
        // 原有的自有目录照旧。
        expect((await callTool(owned, "write", {path: "session://a.md", content: "x"})).status).toBe("ok");
        expect((await approvals(owned)).at(-1)).toEqual(own);
    });

    // eval 的布局变量是 NBOOK_SESSION、NBOOK_PROJECT（builtin-tools.md 输出 20），里面没有自有目录：登记只经代码里的嵌套调用看得出来。
    test("eval 用同一份登记：代码里写 box:// 改写到 boxes://b1，嵌套调用的审批按同一份自有目录判（lock.md 是例外）；工作目录与 NBOOK_SESSION 仍是会话目录", async () => {
        const s = await scene();
        await mkdir(join(s.container, "b1", "memory"), {recursive: true});
        const owned = await session(s, {by: s.box, approval: "yolo"});
        const code = "await tool.write({path: 'box://memory/a.md', content: '记\\n'}); await tool.write({path: 'box://lock.md', content: '锁\\n'}); JSON.stringify([process.cwd(), process.env.NBOOK_SESSION])";
        const outcome = await callTool(owned, "eval", {code});
        expect(outcome.status).toBe("ok");
        const home = await realpath(join(s.w.stateRoot, "agent", "sessions", owned.id, "home"));
        expect(JSON.parse(outcome.text)).toEqual([home, home]);
        expect(await readFile(join(s.container, "b1", "memory", "a.md"), "utf8")).toBe("记\n");
        expect(await readFile(join(s.container, "b1", "lock.md"), "utf8")).toBe("锁\n");
        const nested = (await owned.path()).filter((event) => event.type === "nestedToolStarted").map((event) => (event.data as {approval?: unknown}).approval);
        expect(nested).toEqual([own, allowedByMode("yolo")]);
    });

    test("普通会话与归属测试插件的会话派的子代理：box://a.md 得 no-owner-root，自有目录与原来相同", async () => {
        const s = await scene();
        const plain = await session(s);
        expect((await callTool(plain, "write", {path: "session://a.md", content: "x"})).status).toBe("ok");
        expect(await approvals(plain)).toEqual([own]);
        // 写不出全局地址的路径不算自有目录，ask 下照常先问（与 unknown-scheme 一样），批准之后才在展开时失败。
        const asked = await untilAsked(plain, "write", {path: "box://a.md", content: "x"});
        expect(asked.cause).toEqual(asksByMode);
        await asked.answer("allow");
        expect((await results(plain)).at(-1)).toMatchObject({status: "error", code: "no-owner-root"});
        // 归属会话的目录借不到：直接写全局地址照常先问，来源是审批模式、不是 own（permissions.md 输出 26 表末一行）。
        const global = await untilAsked(plain, "write", {path: "boxes://b1/a.md", content: "x"});
        expect(global.cause).toEqual(asksByMode);
        await global.answer("deny");

        const owned = await session(s, {by: s.box, approval: "yolo"});
        endpoint.scriptFor("写盒子", {tool: "write", args: {path: "session://a.md", content: "x"}}, {tool: "write", args: {path: "box://a.md", content: "x"}}, {tool: "write", args: {path: "boxes://b1/a.md", content: "x"}}, "写完了");
        endpoint.script({tool: "agent_spawn", args: {profile: ADHOC_PROFILE, prompt: "写盒子", initial: {role: "记录员"}}}, "好");
        const sent = await owned.send({commandId: cid(), input: {text: "派"}});
        if (!sent.ok || sent.value.runId === null) throw new Error(JSON.stringify(sent));
        await owned.waitRun(sent.value.runId);
        const spawned = (await owned.path()).find((event) => event.type === "toolResult");
        const childId = (spawned?.data as {details?: {sessionId?: string}} | undefined)?.details?.sessionId;
        if (childId === undefined) throw new Error(`no child session: ${JSON.stringify(spawned?.data)}`);
        const child = s.w.service.session(childId);
        expect(await results(child)).toMatchObject([{status: "ok"}, {status: "error", code: "no-owner-root"}, {status: "ok"}]);
        // 子会话在 yolo 下：自己的目录来源 own；父会话归属插件的目录写全局地址也放行，但来源是审批模式，不算它的自有目录。
        const childApprovals = await approvals(child);
        expect(childApprovals[0]).toEqual(own);
        expect(childApprovals[2]).toEqual(allowedByMode("yolo"));
    });

    test("归属别的插件的会话（owner.id 同为 b1）：box:// 得 no-owner-root，原有的自有目录照旧", async () => {
        // 登记 box:// 的不是这个会话的归属插件：自有目录里不能多出它改写不了的根，否则整份自有目录展开失败，写 tmp:// 也不算自有。
        // 用 allow-writes：写入本来就放行，来源是 own 才说明自有目录还在；用 ask 的话自有目录丢了会停在审批上，只能等超时。
        const s = await scene();
        const probe = await session(s, {by: "probe", approval: "allow-writes"});
        expect((await callTool(probe, "write", {path: "tmp://a.md", content: "x"})).status).toBe("ok");
        expect(await approvals(probe)).toEqual([own]);
        expect(await callTool(probe, "write", {path: "box://a.md", content: "x"})).toMatchObject({status: "error", code: "no-owner-root"});
    });

    test("登记的插件没有注册方案 boxes：box://a.md 照样改写，读得 unknown-scheme", async () => {
        // 验收 12 写的是方案的入口激活失败；测试场地（settings/testing/world.ts）有入口激活失败就不起，这里让方案根本不在，
        // 文件服务看到的是同一种情形：改写出来的 boxes:// 没有方案接。
        // 错误码之外还要看正文说的是哪个方案：不改写时同样得 unknown-scheme，正文说的是 box://。
        const s = await scene({box: {container: null}});
        const owned = await session(s, {by: s.box, approval: "yolo"});
        expect(await callTool(owned, "read", {path: "box://a.md"})).toMatchObject({status: "error", code: "unknown-scheme", text: "unknown-scheme: 没有方案 boxes://"});
        expect(await callTool(owned, "write", {path: "box://a.md", content: "x"})).toMatchObject({status: "error", code: "unknown-scheme", text: "unknown-scheme: 没有方案 boxes://"});
    });

    test("另一个内置插件也登记 box：两条都不生效、写 agent.owner-root-conflict，box://a.md 原样交给文件服务", async () => {
        const s = await scene({others: [{id: "nbook.test-box2"}]});
        expect(diagnosticEvents(s.w)).toContain("agent.owner-root-conflict");
        const owned = await session(s, {by: s.box, approval: "yolo"});
        expect(await callTool(owned, "write", {path: "box://a.md", content: "x"})).toMatchObject({status: "error", code: "unknown-scheme"});
    });

    test("登记 name: session 的、第三方插件的、name 或 scheme 不是合法方案名的、except 不合法的登记不生效，写 agent.owner-root-invalid；同名的不合规登记不和合规的那条冲突", async () => {
        const s = await scene({others: [
            {id: "nbook.test-bad", declaration: {...BOX_ROOT, name: "session"}},
            {id: "test.third-party", declaration: {...BOX_ROOT, name: "third"}},
            {id: "test.third-box"},
            {id: "nbook.test-bad-name", declaration: {...BOX_ROOT, name: "Box"}},
            {id: "nbook.test-bad-scheme", declaration: {...BOX_ROOT, scheme: "Boxes"}},
            {id: "nbook.test-bad-except", declaration: {...BOX_ROOT, own: {except: ["../x"]}}},
            {id: "nbook.test-empty-except", declaration: {...BOX_ROOT, own: {except: [""]}}},
        ]});
        const events = diagnosticEvents(s.w);
        expect(events.filter((event) => event === "agent.owner-root-invalid")).toHaveLength(7);
        expect(events).not.toContain("agent.owner-root-conflict");
        const plain = await session(s, {approval: "yolo"});
        // `session://` 照旧指这个会话的目录：保留名的登记没有改掉它。
        expect(await callTool(plain, "write", {path: "session://a.md", content: "x"})).toMatchObject({status: "ok", files: [{address: `sessions://${plain.id}/home/a.md`}]});
        expect(await callTool(plain, "write", {path: "third://a.md", content: "x"})).toMatchObject({status: "error", code: "unknown-scheme"});
        // 不合规的几条 box 都不生效，nbook.test-box 的照常改写；它的自有目录照旧可用（例外不合法的那条没有混进布局）。
        const owned = await session(s, {by: s.box});
        expect(await callTool(owned, "write", {path: "box://a.md", content: "x"})).toMatchObject({status: "ok", files: [{address: "boxes://b1/a.md"}]});
        expect((await callTool(owned, "write", {path: "session://a.md", content: "x"})).status).toBe("ok");
        expect(await approvals(owned)).toEqual([own, own]);
    });

    test("改写先校验路径再拼接：带 .. 的路径得 invalid-address，不拼成别的 owner.id 下的地址", () => {
        const roots: OwnerRoots = new Map([["box", {name: "box", plugin: "nbook.test-box", scheme: "boxes", except: ["lock.md"], shared: false}]]);
        const owner = {plugin: "nbook.test-box", id: "b1"};
        expect(ownerRootAddress("box", "a.md", owner, roots)).toEqual({ok: true, address: "boxes://b1/a.md"});
        expect(ownerRootAddress("box", "../b2/a.md", owner, roots)).toMatchObject({ok: false, code: "invalid-address"});
        expect(ownerRootAddress("box", "../b2/a.md", undefined, roots)).toMatchObject({ok: false, code: "invalid-address"});
        expect(ownerRootAddress("other", "a.md", owner, roots)).toBeNull();
        // owner.id 不是合法的一段时不拼：得 no-owner-root，不交出 boxes://.. 这类地址。
        for (const id of [".", "..", "", "b1/b2"]) expect(ownerRootAddress("box", "a.md", {plugin: "nbook.test-box", id}, roots)).toMatchObject({ok: false, code: "no-owner-root"});
    });

    test("声明带 shared：write 覆盖没读过的已有文件得 stale-write，读过再写成功；没带的、没有归属的会话照旧整份覆盖", async () => {
        for (const shared of [true, false]) {
            const s = await scene({box: {declaration: {...BOX_ROOT, ...(shared ? {shared: true as const} : {})}}});
            await mkdir(join(s.container, "b1"), {recursive: true});
            const file = join(s.container, "b1", "a.md");
            await writeFile(file, "原来");
            const owned = await session(s, {by: s.box});
            expect(await callTool(owned, "write", {path: "box://a.md", content: "新"})).toMatchObject(shared ? {status: "error", code: "stale-write"} : {status: "ok"});
            expect(await readFile(file, "utf8")).toBe(shared ? "原来" : "新");
            await callTool(owned, "read", {path: "box://a.md"});
            expect((await callTool(owned, "write", {path: "box://a.md", content: "再新"})).status).toBe("ok");
            const plain = await session(s, {approval: "yolo"});
            expect((await callTool(plain, "write", {path: "boxes://b1/a.md", content: "别处写的"})).status).toBe("ok");
        }
    });

    test("owner.id 是 .. 的会话：box:// 得 no-owner-root，不读到别处；session:// 仍是自有目录", async () => {
        // 内核对会话头的 owner.id 只限定字符，`..` 收得下：真实运行时里建一个这样的会话。
        const s = await scene();
        const odd = await s.box.service().create({profile: MAIN_PROFILE, owner: {id: ".."}}, {asUser: true});
        if (!odd.ok) throw new Error(odd.code);
        await odd.value.changeSettings({commandId: cid(), patch: {core: {approvalMode: "ask"}}});
        expect(await callTool(odd.value, "read", {path: "box://a.md"})).toMatchObject({status: "error", code: "no-owner-root"});
        expect((await callTool(odd.value, "write", {path: "session://a.md", content: "x"})).status).toBe("ok");
        expect((await approvals(odd.value)).at(-1)).toEqual(own);
    });
});

describe("归属插件的自有根（permissions.md 输出 26、验收 19）", () => {
    test("plan 下写已在的子目录不被闸门拦、不问，来源 own，写到的就是审批时判的那个全局地址", async () => {
        const s = await scene();
        await mkdir(join(s.container, "b1", "memory"), {recursive: true});
        const owned = await session(s, {by: s.box, mode: "plan"});
        expect(await callTool(owned, "write", {path: "box://memory/a.md", content: "记\n"})).toMatchObject({status: "ok", files: [{address: "boxes://b1/memory/a.md"}]});
        expect(await approvals(owned)).toEqual([own]);
        expect(await readFile(join(s.container, "b1", "memory", "a.md"), "utf8")).toBe("记\n");
    });

    test("父目录还不在时询问，建成之后同一目录下再写不问", async () => {
        const s = await scene();
        await mkdir(join(s.container, "b1", "memory"), {recursive: true});
        const owned = await session(s, {by: s.box});
        const asked = await untilAsked(owned, "write", {path: "box://memory/new/a.md", content: "x"});
        expect(asked.cause).toEqual(asksByMode);
        await asked.answer("allow");
        expect((await results(owned)).at(-1)?.status).toBe("ok");
        expect(await callTool(owned, "write", {path: "box://memory/new/b.md", content: "x"})).toMatchObject({status: "ok"});
        expect((await approvals(owned)).at(-1)).toEqual(own);
    });

    test("拒绝规则先于自有根：写 box://memory/** 得 rule-denied", async () => {
        const s = await scene({rules: [{tool: "*", when: {type: "path", glob: "box://memory/**", access: "write"}, action: "deny"}]});
        await mkdir(join(s.container, "b1", "memory"), {recursive: true});
        const owned = await session(s, {by: s.box});
        expect(await callTool(owned, "write", {path: "box://memory/a.md", content: "x"})).toMatchObject({status: "denied", code: "rule-denied"});
    });

    test("allow-writes（输出 26 的表）：已在的子目录来源 own；父目录不在与例外放行写入；普通会话写全局地址同样不是 own", async () => {
        const s = await scene();
        await mkdir(join(s.container, "b1", "memory"), {recursive: true});
        const owned = await session(s, {by: s.box, approval: "allow-writes"});
        for (const path of ["box://memory/a.md", "box://memory/people/a.md", "box://lock.md"]) expect((await callTool(owned, "write", {path, content: "x"})).status).toBe("ok");
        expect(await approvals(owned)).toEqual([own, allowedByMode("allow-writes"), allowedByMode("allow-writes")]);
        const plain = await session(s, {approval: "allow-writes"});
        expect((await callTool(plain, "write", {path: "boxes://b1/memory/b.md", content: "x"})).status).toBe("ok");
        expect(await approvals(plain)).toEqual([allowedByMode("allow-writes")]);
    });

    test("auto（输出 26 的表）：已在的子目录不问审批模型、来源 own；父目录不在的按地址算免问写、来源 auto-writes；例外与普通会话写全局地址问审批模型", async () => {
        const s = await scene();
        await mkdir(join(s.container, "b1", "memory"), {recursive: true});
        const owned = await session(s, {by: s.box, approval: "auto"});
        const reviews = async (): Promise<number> => (await owned.path()).filter((event) => event.type === "modelStarted" && (event.data as {purpose?: string}).purpose === "approval").length;
        expect((await callTool(owned, "write", {path: "box://memory/a.md", content: "x"})).status).toBe("ok");
        // `people/` 还不在：不算只写自有目录，但 auto 的免问写只看地址（输出 19），不问审批模型；落点由方案的授权再判。
        expect((await callTool(owned, "write", {path: "box://memory/people/a.md", content: "x"})).status).toBe("ok");
        expect(await reviews()).toBe(0);
        expect((await callTool(owned, "write", {path: "box://lock.md", content: "x"}, true)).status).toBe("ok");
        expect(await reviews()).toBe(1);
        expect(await approvals(owned)).toEqual([own, {by: "mode:auto", cause: {kind: "auto-writes"}}, allowedByReviewer]);
        const plain = await session(s, {approval: "auto"});
        expect((await callTool(plain, "write", {path: "boxes://b1/memory/b.md", content: "x"}, true)).status).toBe("ok");
        expect(await approvals(plain)).toEqual([allowedByReviewer]);
    });

    test("shell 不算只写自有目录（输出 16）：归属会话里重定向写 box:// 照样先问", async () => {
        const s = await scene();
        const owned = await session(s, {by: s.box});
        expect((await callTool(owned, "write", {path: "box://a.md", content: "x"})).status).toBe("ok");
        const asked = await untilAsked(owned, "shell", {command: "echo x > box://b.md"});
        expect(asked.cause).toEqual(asksByMode);
        await asked.answer("deny");
    });

    test("例外段名不分大小写：box://LOCK.md 询问", async () => {
        const s = await scene();
        const owned = await session(s, {by: s.box});
        // 先写一个自有文件建出 b1 目录，免得询问只是因为父目录不在。
        expect((await callTool(owned, "write", {path: "box://a.md", content: "x"})).status).toBe("ok");
        const asked = await untilAsked(owned, "write", {path: "box://LOCK.md", content: "x"});
        expect(asked.cause).toEqual(asksByMode);
        await asked.answer("deny");
    });

    test("子目录里指向根外文件的链接：经它写询问，拒绝后目标没被动", async () => {
        const s = await scene();
        const outside = join(root, `outside-${String(counter)}`);
        await mkdir(outside, {recursive: true});
        await writeFile(join(outside, "target.md"), "原样\n");
        await mkdir(join(s.container, "b1", "memory"), {recursive: true});
        await symlink(join(outside, "target.md"), join(s.container, "b1", "memory", "link.md"));
        const owned = await session(s, {by: s.box});
        const asked = await untilAsked(owned, "write", {path: "box://memory/link.md", content: "x"});
        expect(asked.cause).toEqual(asksByMode);
        await asked.answer("deny");
        expect(await readFile(join(outside, "target.md"), "utf8")).toBe("原样\n");
    });
});

describe("路径条件在本会话不适用（permissions.md 输出 8、验收 20）", () => {
    /** 验收 20 的两条拒绝规则；写的是 bot://，这里用测试插件的 box://。带作品的会话那一半在 `permissions.test.ts`。 */
    const DENY_RULES: readonly Rule[] = [
        {tool: "*", when: {type: "path", glob: "box://memory/**", access: "write"}, action: "deny"},
        {tool: "*", when: {type: "path", glob: "project://secret/**", access: "write"}, action: "deny"},
    ];

    test("没有归属、没有作品的会话：读写照常，不写 permission-rule-unevaluable；归属测试插件的会话写 box://memory/a.md 仍 rule-denied", async () => {
        const s = await scene({rules: DENY_RULES});
        await mkdir(join(s.container, "b1", "memory"), {recursive: true});
        const plain = await session(s);
        expect(await callTool(plain, "write", {path: "session://a.md", content: "x"})).toMatchObject({status: "ok"});
        expect(await callTool(plain, "read", {path: "session://a.md"})).toMatchObject({status: "ok"});
        expect(await approvals(plain)).toEqual([own, {by: "mode:read", cause: {kind: "read"}}]);
        expect(unevaluable(s.w)).toBe(0);

        const owned = await session(s, {by: s.box});
        expect(await callTool(owned, "write", {path: "box://memory/a.md", content: "x"})).toMatchObject({status: "denied", code: "rule-denied"});
        // 归属会话没有作品：project:// 那条在它这里同样不适用，写自己的别处照常。
        expect(await callTool(owned, "write", {path: "box://a.md", content: "x"})).toMatchObject({status: "ok"});
        expect(unevaluable(s.w)).toBe(0);
    });

    test("not 包住这条路径条件的询问规则在普通会话里命中", async () => {
        const s = await scene({rules: [{tool: "write", when: {not: {type: "path", glob: "box://memory/**", access: "write"}}, action: "ask"}]});
        const plain = await session(s, {approval: "allow-writes"});
        const asked = await untilAsked(plain, "write", {path: "session://a.md", content: "x"});
        expect(asked.cause).toEqual({kind: "rule", layer: "user"});
        await asked.answer("deny");
        expect(unevaluable(s.w)).toBe(0);
    });
});
