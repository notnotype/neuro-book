/**
 * 剧情插件在真实的项目子进程里（docs/specs/plot/knowledge.md、foreshadowing.md、goals.md 的“输入与前置条件”）：
 * 声明经 canon 的贡献点登记进世界，写得进带这些 Component 与标注的对象。纯计算的测试在 `core/` 旁边。
 */

import {afterAll, afterEach, beforeAll, describe, expect, it} from "bun:test";
import {mkdir, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {defineEntry} from "@notnotype/nb-runtime/plugins";
import type {ContributionHandle, ContributionReceiver, PluginDefinition} from "@notnotype/nb-runtime/plugins";
import type {RemoteUse} from "@notnotype/nb-runtime/remote";
import type {ToolContext, ToolImplementation, ToolResult, ToolSessionContext} from "@notnotype/nb-harness/kernel/contracts";
import type {AgentToolImplementation} from "@notnotype/nb-plugin-sdk/agent";
import {Type} from "typebox";
import {buildMarkRegistry, buildRegistry} from "@notnotype/nb-canon";
import type {Entry, StoryChangeDraft, WriteRequest} from "@notnotype/nb-canon";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {TOOLS_POINT} from "nbook/plugins/agent/shared/contracts";
import {canonServerPlugin} from "nbook/plugins/canon/backend/agent-tools";
import {ORCHESTRATION_TOOL_IDS} from "nbook/plugins/canon/backend/agent-orchestration";
import {publish, serverPlugins, until, windowOf} from "nbook/plugins/canon/testing/harness";
import {GRACE_MS, killSpawnedProjects, leaseOf, projectHarness, revoked} from "nbook/server/testing/projects";

import {definitionAt} from "nbook/manifest";
import {modelsBackendPlugin} from "nbook/plugins/models/backend/plugin";
import {networkBackendPlugin} from "nbook/plugins/network/backend/plugin";
import {descriptor as networkDescriptor} from "nbook/plugins/network/plugin";
import {descriptor as modelsDescriptor} from "nbook/plugins/models/plugin";
import {modelsSettingsContract} from "nbook/plugins/models/shared/contracts";
import {settingsBackendPlugin} from "nbook/plugins/settings/backend/plugin";
import {descriptor as settingsDescriptor} from "nbook/plugins/settings/plugin";
import {startupEnvKey} from "nbook/shared/host";

import {PLOT_OBJECT_TOOL_IDS} from "./backend/agent-plot";
import {plotServerPlugin} from "./backend/server";
import {plotChecksContract} from "./shared/checks";
import {plotWorldContract} from "./shared/contracts";
import {plotInstructionsContract} from "./shared/instructions";
import {BEAT_DIAGNOSTIC_IDS, CHECK_DIAGNOSTIC_IDS, COMPONENT_IDS, DIAGNOSTIC_IDS, MARK_IDS, PLOT_COMPONENTS, PLOT_MARKS, PLOT_PLUGIN_ID, RECORD_IDS} from "./shared/declarations";
import {drafts} from "./testing/world";

/** 窗口里的测试插件：拿到剧情插件远程合同的调用入口。 */
function plotCaller(): {readonly plugin: PluginDefinition; readonly plot: () => RemoteUse<typeof plotWorldContract>} {
    let use: RemoteUse<typeof plotWorldContract> | null = null;
    return {
        plugin: {id: "test.plot-caller", entries: [defineEntry({id: "browser", location: "browser", activationEvents: ["onStartup"], activate: (context) => {
            use = context.remote.use(plotWorldContract);
            return {};
        }})]},
        plot: () => use!,
    };
}

/**
 * 服务端里的测试插件：替 Agent 插件收下各插件声明的工具，按 id 调用（首次用到时触发它的激活）。`session` 是一个绑了那本书的会话；
 * 调用号缺省各不相同，写同一个就是重发同一次调用。
 */
function toolsHost() {
    const published = new Map<string, AgentToolImplementation>();
    let trigger: ((event: string) => Promise<void>) | null = null;
    const plugin: PluginDefinition = {
        id: "test.tools-host",
        contributionPoints: [
            {id: TOOLS_POINT, implementation: "required", idPrefix: "plugin", schema: Type.Record(Type.String(), Type.Unknown())},
            {id: "agent.evalObjects", implementation: "none", idPrefix: "plugin", schema: Type.Record(Type.String(), Type.Unknown())},
        ],
        activationEventPrefixes: ["onAgentTool"],
        entries: [defineEntry({
            id: "server",
            location: "server",
            activationEvents: ["onStartup"],
            receives: [TOOLS_POINT],
            activate: (context) => {
                trigger = async (event) => {
                    await context.activation.trigger(event, {signal: context.signal});
                };
                const receiver: ContributionReceiver<Record<string, unknown>, AgentToolImplementation> = {
                    published: (handle: ContributionHandle<Record<string, unknown>, AgentToolImplementation>) => {
                        published.set(handle.id, handle.implementation());
                    },
                    revoke: (handle) => {
                        published.delete(handle.id);
                    },
                };
                return {receivers: {[TOOLS_POINT]: receiver}};
            },
        })],
    };
    let seq = 0;
    const session = (project: string) => {
        const bound = {sessionId: "s-tools", profile: "p", project} as ToolSessionContext;
        const instances = new Map<string, ToolImplementation>();
        return async (id: string, args: Readonly<Record<string, unknown>>, options: {readonly invocation?: string; readonly signal?: AbortSignal} = {}): Promise<ToolResult> => {
            seq += 1;
            if (!instances.has(id)) {
                await trigger!(`onAgentTool:${id}`);
                const implementation = published.get(id);
                if (implementation === undefined) throw new Error(`missing tool ${id}`);
                instances.set(id, await implementation.create(bound, {} as never));
            }
            const ctx = {signal: options.signal ?? new AbortController().signal, callId: `c-${String(seq)}`, invocation: options.invocation ?? `inv-${String(seq)}`, sessionId: bound.sessionId, initial: undefined, read: () => undefined} as unknown as ToolContext;
            return (await instances.get(id)!.execute(args, ctx)) as ToolResult;
        };
    };
    return {plugin, session};
}

let tmp = "";
let windows = 0;
beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-plot", "project-child");
});
afterEach(() => {
    killSpawnedProjects();
});
afterAll(async () => {
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

describe("剧情插件的声明", () => {
    it("Component 与标注种类在内核的登记里都合规（前缀是插件 id）", () => {
        expect(buildRegistry(PLOT_COMPONENTS).diagnostics).toEqual([]);
        const marks = buildMarkRegistry(PLOT_MARKS.map((declaration) => ({plugin: PLOT_PLUGIN_ID, declaration})));
        expect(marks.diagnostics).toEqual([]);
        expect(marks.versions.map(([id]) => id)).toEqual([
            MARK_IDS.ending,
            MARK_IDS.fromDraft,
            MARK_IDS.guardAddress,
            MARK_IDS.guardReader,
            MARK_IDS.inScene,
            MARK_IDS.key,
            MARK_IDS.labels,
            MARK_IDS.matched,
            MARK_IDS.node,
            MARK_IDS.opening,
            MARK_IDS.presentLearns,
            MARK_IDS.reveal,
            MARK_IDS.scene,
            MARK_IDS.sceneBreak,
            MARK_IDS.tellingPerspective,
            MARK_IDS.where,
        ]);
    });

    it("项目子进程里剧情插件的类型与标注种类已登记：知识点、知情行与揭示都写得进去，载荷不合 schema 的揭示拒收", async () => {
        const h = await projectHarness(tmp, {plugins: serverPlugins(), prepare: async (paths) => {
            const dir = join(paths.project.path, "manuscripts.binder");
            await mkdir(dir, {recursive: true});
            await writeFile(join(dir, "binder.xml"), '<binder nextId="2"><chapter id="1" title="一"/></binder>');
            await writeFile(join(dir, "00001-一.md"), "国王与贤者说话。\n");
        }});
        const keep = leaseOf(await h.manager.acquire("book", "test"));
        await h.ready(1);
        const window = await windowOf(h, "browser-1", "profile-1");
        // 打开以后按活页夹发布一次章序调整。
        await until(async () => {
            const status = await window.canon.call("status", {});
            return status.ok && status.value.version >= 1;
        });
        const point: Entry = {id: "tmp:k", type: "知识点", parent: null, folder: "", order: 0, init: {name: "勇者左手有星形的疤", aliases: [], summary: "勇者左手有星形的疤", text: [], data: {point: {type: COMPONENT_IDS.point, version: 1, enabled: true, fields: {保密: "secret", 规则: null, 表现: null, 揭穿: null, 读者问题: null}}}}};
        const king: Entry = {id: "tmp:king", type: "人物", parent: null, folder: "", order: 0, init: {name: "国王", aliases: [], summary: "", text: [], data: {know: {type: COMPONENT_IDS.knowing, version: 1, enabled: true, fields: {知情: [], 听过的说法: null}}}}};
        const talk: StoryChangeDraft = {id: "tmp:c", booked: true, text: "国王与贤者谈勇者的特征", told: [], involves: [], patches: [{op: "listAdd", at: {entry: "tmp:king", path: "know.知情"}, value: {id: "tmp:k", 程度: "knows", 怎么知道: "witnessed"}}], status: "active", by: {kind: "author"}, marks: [{kind: MARK_IDS.presentLearns, version: 1, point: "tmp:k"}]};
        const request: WriteRequest = {requestId: "plot-1", by: {kind: "author"}, what: "edit", title: "知识点", baseVersion: 0, puts: [{ref: {kind: "entry", id: "tmp:k"}, after: point}, {ref: {kind: "entry", id: "tmp:king"}, after: king}, {ref: {kind: "change", id: "tmp:c"}, after: talk}]};
        const written = await publish(window.canon, request);
        expect(written.ok).toBe(true);
        const bad = await publish(window.canon, {...request, requestId: "plot-2", puts: [{ref: {kind: "change", id: "tmp:c"}, after: {...talk, marks: [{kind: MARK_IDS.presentLearns, version: 1}]}}]});
        expect(bad).toMatchObject({ok: false, failure: {code: "validation-failed"}});

        // 剧情插件登记的诊断经 canon 的待处理读到：第 1 章给国王加一行误信、没写他以为的，报“知情行不完整”。
        if (!written.ok) throw new Error("not written");
        const kingId = written.value.ids["tmp:king"]!;
        const pointId = written.value.ids["tmp:k"]!;
        const misbelief: StoryChangeDraft = {...talk, id: "tmp:m", marks: [], at: {edge: "end"}, told: [{source: "outline", chapter: "1", anchor: "误信"}], patches: [{op: "listAdd", at: {entry: kingId, path: "know.知情"}, value: {id: pointId, 程度: "misbelieves"}}]};
        const added = await publish(window.canon, {...request, requestId: "plot-3", puts: [{ref: {kind: "change", id: "tmp:m"}, after: misbelief}]});
        if (!added.ok) throw new Error(JSON.stringify(added));
        expect(added.ok).toBe(true);
        const pending = await window.canon.call("pending", {});
        expect(pending.ok && pending.value.items.map((item) => (item.kind === "finding" ? item.diagnostic : item.kind))).toContain(DIAGNOSTIC_IDS.knowingIncomplete);
        expect(pending.ok && pending.value.complete).toBe(true);
        await window.close();
        keep.release();
    }, 30_000);
});

describe("剧情插件的远程合同", () => {
    it("knowledge 输出 3、8、9：有效知情与经历的读取（不是目标的读冲突得到 not-found）；按视角开视图、读到占位，关掉以后句柄失效", async () => {
        const h = await projectHarness(tmp, {plugins: serverPlugins(), prepare: async (paths) => {
            const dir = join(paths.project.path, "manuscripts.binder");
            await mkdir(dir, {recursive: true});
            await writeFile(join(dir, "binder.xml"), '<binder nextId="3"><chapter id="1" title="一"/><chapter id="2" title="二"/></binder>');
            await writeFile(join(dir, "00001-一.md"), "国王与贤者说话。\n");
            await writeFile(join(dir, "00002-二.md"), "卫兵站岗。\n");
        }});
        const keep = leaseOf(await h.manager.acquire("book", "test"));
        await h.ready(1);
        const caller = plotCaller();
        const window = await windowOf(h, "browser-1", "profile-1", [caller.plugin]);
        await until(async () => {
            const status = await window.canon.call("status", {});
            return status.ok && status.value.version >= 1;
        });
        const people = await publish(window.canon, {requestId: "people", by: {kind: "author"}, what: "edit", title: "人", baseVersion: 0, puts: [
            {ref: {kind: "entry", id: "tmp:king"}, after: drafts.person("tmp:king", "国王")},
            {ref: {kind: "entry", id: "tmp:guard"}, after: drafts.person("tmp:guard", "卫兵")},
            {ref: {kind: "entry", id: "tmp:k"}, after: drafts.point("tmp:k", "勇者左手有星形的疤", null)},
            {ref: {kind: "entry", id: "tmp:k2"}, after: drafts.point("tmp:k2", "勇者怕水", null)},
        ]});
        if (!people.ok) throw new Error(JSON.stringify(people.failure));
        const [king, guard, k, k2] = [people.value.ids["tmp:king"]!, people.value.ids["tmp:guard"]!, people.value.ids["tmp:k"]!, people.value.ids["tmp:k2"]!];
        const talk = drafts.change("tmp:c", {kind: "chapter", chapter: "1", key: 0}, {cast: [{who: king, role: "present"}], marks: [{kind: MARK_IDS.presentLearns, version: 1, point: k}, {kind: MARK_IDS.presentLearns, version: 1, point: k2}]});
        expect((await publish(window.canon, {requestId: "talk", by: {kind: "author"}, what: "edit", title: "谈", baseVersion: 0, puts: [{ref: {kind: "change", id: "tmp:c"}, after: talk}]})).ok).toBe(true);

        const plot = caller.plot();
        expect(await plot.knowing({person: king, point: k})).toMatchObject({ok: true, value: {items: [{point: k, 程度: "knows", source: "present"}]}});
        expect(await plot.ledger({})).toMatchObject({ok: true, value: {items: []}});
        expect(await plot.experience({person: king})).toMatchObject({ok: true, value: {items: [{text: "tmp:c"}], uncast: 0}});
        // 列表分页（canon.project 输出 18）：一条一页时给游标，接着读到尽头；游标与查询绑定，换了人就作废。
        const first = await plot.knowing({person: king, limit: 1});
        if (!first.ok) throw new Error(JSON.stringify(first));
        const cursor = (first.value as {cursor?: string}).cursor;
        expect(cursor).toBeString();
        const second = await plot.knowing({person: king, limit: 1, cursor});
        const points = (value: unknown) => (value as {items: {point: string}[]}).items.map((row) => row.point);
        expect(second.ok && [...points(first.value), ...points(second.value)].sort()).toEqual([k, k2].sort());
        expect(second.ok && (second.value as {cursor?: string}).cursor).toBeUndefined();
        expect(await plot.knowing({person: guard, limit: 1, cursor})).toMatchObject({ok: false, code: "plot", detail: {code: "cursor-stale"}});
        expect(await plot.conflicts({goal: k})).toMatchObject({ok: false, code: "plot", detail: {code: "not-found"}});
        // 剧情插件声明的诊断都登记了计算：待处理是完整的。
        const pending = await window.canon.call("pending", {});
        expect(pending.ok && [pending.value.complete, pending.value.unavailable]).toEqual([true, []]);
        // 阶段 E 的读取：目标表、涉及本章的决策、开写前的视图、写手的上下文（经真实的项目子进程与远程合同）。
        expect(await plot.goals({})).toMatchObject({ok: true, value: {items: []}});
        expect(await plot.decisionsFor({chapter: "2"})).toMatchObject({ok: true, value: {items: []}});
        expect(await plot.decisionsFor({chapter: "99"})).toMatchObject({ok: false, code: "plot", detail: {code: "chapter-not-found"}});
        expect(await plot.beforeWriting({chapter: "2"})).toMatchObject({ok: true, value: {chapter: "2", lines: [{line: "main", overdue: []}]}});
        const brief = await plot.brief({chapter: "2", outline: "卫兵站岗，勇者经过", targetWords: 1500});
        if (!brief.ok) throw new Error(JSON.stringify(brief));
        const written = brief.value as {text: string; record: {pluginVersion: string; targetWords: number; previousDigest: string | null}};
        expect(written.text).toContain("## 细纲\n卫兵站岗，勇者经过");
        expect(written.text).toContain("## 目标字数\n1500");
        expect(written.text).toContain("## 上一章末尾\n国王与贤者说话。");
        expect(written.record).toMatchObject({targetWords: 1500, pluginVersion: expect.any(String)});
        expect(await plot.brief({chapter: "99", outline: "", targetWords: 1})).toMatchObject({ok: false, code: "plot", detail: {code: "chapter-not-found"}});
        const opened = await plot.openViewpoint({viewer: guard, until: {kind: "chapter", chapter: "2", edge: "end"}, purpose: "writer"});
        if (!opened.ok) throw new Error(JSON.stringify(opened));
        const handle = (opened.value as {handle: string}).handle;
        expect(await plot.viewpointEntry({handle, id: k})).toMatchObject({ok: true, value: {kind: "placeholder", id: k}});
        expect(await plot.viewpointEntry({handle, id: king})).toMatchObject({ok: true, value: {kind: "entry"}});
        const audit = await window.canon.call("viewAudit", {viewer: guard});
        expect(audit.ok && audit.value.items.map((item) => item.kind)).toEqual(["placeholder"]);
        // 视角挂在线上：线不存在开不了；位置写了不存在的线读知情得 line-not-found。
        expect(await plot.openViewpoint({viewer: guard, until: {kind: "chapter", chapter: "2", edge: "end"}, purpose: "writer", line: "l404"})).toMatchObject({ok: false, code: "plot", detail: {code: "line-not-found"}});
        expect(await plot.knowing({person: king, position: {kind: "chapter", chapter: "2", edge: "end", line: "l404"}})).toMatchObject({ok: false, code: "plot", detail: {code: "line-not-found"}});
        expect((await plot.closeViewpoint({handle})).ok).toBe(true);
        expect(await plot.viewpointEntry({handle, id: k})).toMatchObject({ok: false, code: "plot", detail: {code: "view-denied"}});
        expect(await plot.viewpointExperience({handle: "viewpoint-never"})).toMatchObject({ok: false, code: "plot", detail: {code: "view-denied"}});
        // 拒绝也进同一份审计：关掉的句柄写得出看的人，从没有过的写成不知道。
        const after = await window.canon.call("viewAudit", {});
        expect(after.ok && after.value.items.map((item) => [item.kind, item.method, item.viewer])).toEqual([["placeholder", "viewpoint.entry", guard], ["denied", "viewpoint.entry", guard], ["denied", "viewpoint.experience", null]]);

        await window.close();
        keep.release();
    }, 30_000);

    it("写作指示快照的服务：能推（换内容后数据版本变、旧游标作废，同内容再推游标仍有效；浏览器收到 inputChanged diagnostics）；失败码经真实合同；推了快照以后读待处理仍完整、远程 brief 读到它", async () => {
        let instructions: RemoteUse<typeof plotInstructionsContract> | null = null;
        const instructionsCaller: PluginDefinition = {id: "test.instructions-caller", entries: [defineEntry({id: "browser", location: "browser", activationEvents: ["onStartup"], activate: (context) => {
            instructions = context.remote.use(plotInstructionsContract);
            return {};
        }})]};
        const h = await projectHarness(tmp, {plugins: serverPlugins(), prepare: async (paths) => {
            const dir = join(paths.project.path, "manuscripts.binder");
            await mkdir(dir, {recursive: true});
            await writeFile(join(dir, "binder.xml"), '<binder nextId="2"><chapter id="1" title="一"/></binder>');
            await writeFile(join(dir, "00001-一.md"), "国王与贤者说话。\n");
        }});
        const keep = leaseOf(await h.manager.acquire("book", "test"));
        await h.ready(1);
        const caller = plotCaller();
        const window = await windowOf(h, "browser-2", "profile-2", [caller.plugin, instructionsCaller]);
        await until(async () => {
            const status = await window.canon.call("status", {});
            return status.ok && status.value.version >= 0;
        });
        const use = instructions!;
        const inputs: string[] = [];
        expect((await window.canon.subscribe((event) => {
            if (event.kind === "inputChanged") inputs.push(event.what);
        })).ok).toBe(true);
        const empty = await use.current({});
        if (!empty.ok) throw new Error(JSON.stringify(empty));
        const snapshot = {chapter: "1", version: "v1", tone: "冷"};
        const first = await use.put({chapter: "1", snapshot});
        if (!first.ok) throw new Error(JSON.stringify(first));
        expect(first.value.dataVersion).not.toBe(empty.value.dataVersion);
        // 剧情插件报告了新的数据版本：世界版本没动，经项目子进程与链路到浏览器的是 inputChanged（canon.project 输出 34）。
        await until(() => inputs.includes("diagnostics"));
        // 同内容再推：数据版本不变。
        expect(await use.put({chapter: "1", snapshot})).toMatchObject({ok: true, value: {dataVersion: first.value.dataVersion}});
        // 数据版本报告给 canon：换内容以后读取输入变了，旧游标作废；同内容再推游标仍有效。
        const people = await publish(window.canon, {requestId: "p", by: {kind: "author"}, what: "edit", title: "人", baseVersion: 0, puts: [
            {ref: {kind: "entry", id: "tmp:a"}, after: drafts.person("tmp:a", "甲")},
            {ref: {kind: "entry", id: "tmp:b"}, after: drafts.person("tmp:b", "乙")},
        ]});
        expect(people.ok).toBe(true);
        const page = await window.canon.call("tree", {parent: null, limit: 1});
        if (!page.ok) throw new Error(JSON.stringify(page));
        const cursor = (page.value as {cursor?: string}).cursor;
        expect(cursor).toBeString();
        await use.put({chapter: "1", snapshot});
        expect((await window.canon.call("tree", {parent: null, limit: 1, cursor})).ok).toBe(true);
        await use.put({chapter: "1", snapshot: {...snapshot, tone: "暖"}});
        expect(await window.canon.call("tree", {parent: null, limit: 1, cursor})).toMatchObject({ok: false, failure: {code: "cursor-stale"}});
        // 失败码：base 对不上、章对不上。
        expect(await use.put({chapter: "1", snapshot: null, base: "不是当前版本"})).toMatchObject({ok: false, code: "plot", detail: {code: "instructions-conflict"}});
        expect(await use.put({chapter: "2", snapshot})).toMatchObject({ok: false, code: "plot", detail: {code: "chapter-mismatch"}});
        // 推了快照以后读待处理仍是完整的，远程 brief 读到表里的快照。
        const pending = await window.canon.call("pending", {});
        expect(pending.ok && pending.value.complete).toBe(true);
        const brief = await caller.plot().brief({chapter: "1", outline: "细纲", targetWords: 100});
        expect(brief.ok && (brief.value as {record: {instructionVersion: string | null}}).record.instructionVersion).toBe("v1");
        const before = await use.current({});
        await window.close();
        keep.release();
        // 重启：项目实例换一代，写作指示从项目记录读回，数据版本相同（同内容同版本，canon 的游标不因重启作废）。
        h.clock.advance(GRACE_MS);
        await revoked(keep);
        const again = leaseOf(await h.manager.acquire("book", "test"));
        await h.ready(2);
        const caller2 = plotCaller();
        const reopened = await windowOf(h, "browser-2b", "profile-2", [caller2.plugin, instructionsCaller]);
        await until(async () => {
            const status = await reopened.canon.call("status", {});
            return status.ok && status.value.version >= 0;
        });
        expect(await instructions!.current({})).toEqual(before);
        const afterRestart = await caller2.plot().brief({chapter: "1", outline: "细纲", targetWords: 100});
        expect(afterRestart.ok && (afterRestart.value as {text: string}).text).toContain("语气：暖");
        await reopened.close();
        again.release();
    }, 30_000);
});


/** 本机的假模型端点（同 `models.test.ts`）：按 OpenAI 流式的写法回工具调用，答案由 `answerOf` 按请求给。 */
function fakeEndpoint(answerOf: (user: string, tools: readonly {function: {name: string}}[]) => unknown) {
    const requests: {user: string; model: string; toolChoice: unknown}[] = [];
    let gate: Promise<void> | null = null;
    const server = Bun.serve({
        port: 0,
        hostname: "127.0.0.1",
        idleTimeout: 0,
        async fetch(request) {
            // 模型服务设了密钥后会拉一次模型列表：同真实服务一样列出，不算检查的请求。
            if (request.method === "GET" && new URL(request.url).pathname.endsWith("/models")) return Response.json({object: "list", data: [{id: "m", object: "model"}]});
            if (gate !== null) requests.push({user: "（卡住）", model: "", toolChoice: null});
            if (gate !== null) await gate;
            const body = await request.json() as {model: string; messages: {role: string; content: string | {text: string}[]}[]; tools?: {function: {name: string}}[]; tool_choice?: unknown};
            const message = body.messages.findLast((item) => item.role === "user")!;
            const user = typeof message.content === "string" ? message.content : message.content.map((part) => part.text).join("");
            requests.push({user, model: body.model, toolChoice: body.tool_choice});
            const tool = body.tools?.[0]?.function.name ?? "";
            const chunk = (payload: object) => `data: ${JSON.stringify({id: "c", object: "chat.completion.chunk", created: 0, model: body.model, ...payload})}\n\n`;
            const args = JSON.stringify(answerOf(user, body.tools ?? []));
            return new Response(
                chunk({choices: [{index: 0, delta: {role: "assistant", tool_calls: [{index: 0, id: "call-1", type: "function", function: {name: tool, arguments: args}}]}, finish_reason: null}]})
                + chunk({choices: [{index: 0, delta: {}, finish_reason: "tool_calls"}], usage: {prompt_tokens: 100, completion_tokens: 20, total_tokens: 120}})
                + "data: [DONE]\n\n",
                {headers: {"content-type": "text/event-stream"}},
            );
        },
    });
    return {
        base: `http://127.0.0.1:${String(server.port)}/v1`,
        requests,
        /** 之后的请求卡住，直到调返回的函数。 */
        hold: () => {
            const held = Promise.withResolvers<void>();
            gate = held.promise;
            return () => {
                gate = null;
                held.resolve();
            };
        },
        stop: () => server.stop(true),
    };
}

describe("写完以后的检查：真实的项目子进程、服务端入口与模型服务", () => {
    /** 服务端带上配置、`nbook.models` 与剧情的服务端入口；窗口能配模型、调检查。 */
    async function checkWorld(answerOf: Parameters<typeof fakeEndpoint>[0], text: string) {
        const endpoint = fakeEndpoint(answerOf);
        const tools = toolsHost();
        let models: RemoteUse<typeof modelsSettingsContract> | null = null;
        let checks: RemoteUse<typeof plotChecksContract> | null = null;
        const caller: PluginDefinition = {id: "test.checks-caller", entries: [defineEntry({id: "browser", location: "browser", activationEvents: ["onStartup"], activate: (context) => {
            models = context.remote.use(modelsSettingsContract);
            checks = context.remote.use(plotChecksContract);
            return {};
        }})]};
        const h = await projectHarness(tmp, {
            plugins: [...serverPlugins(), definitionAt("server", settingsDescriptor, settingsBackendPlugin), definitionAt("server", networkDescriptor, networkBackendPlugin), definitionAt("server", modelsDescriptor, modelsBackendPlugin), tools.plugin, plotServerPlugin],
            // 模型服务不取在线目录：测试不出本机。
            capabilities: [{id: "host.startup-env", key: startupEnvKey, create: () => Object.freeze({env: {NBOOK_MODELS_CATALOG_URL: ""}})}],
            prepare: async (paths) => {
                const dir = join(paths.project.path, "manuscripts.binder");
                await mkdir(dir, {recursive: true});
                await writeFile(join(dir, "binder.xml"), '<binder nextId="3"><chapter id="1" title="一"/><chapter id="2" title="二"/></binder>');
                await writeFile(join(dir, "00001-一.md"), "国王与贤者说话。\n");
                await writeFile(join(dir, "00002-二.md"), text);
            },
        });
        const keep = leaseOf(await h.manager.acquire("book", "test"));
        await h.ready(1);
        const window = await windowOf(h, `browser-c${String(++windows)}`, "profile-c", [caller]);
        await until(async () => {
            const status = await window.canon.call("status", {});
            return status.ok && status.value.version >= 1;
        });
        return {h, keep, window, endpoint, models: models!, checks: checks!, callTool: tools.session(h.project.id)};
    }

    async function bindModels(models: RemoteUse<typeof modelsSettingsContract>, base: string) {
        const added = await models.at("server").addProvider({template: "blank-openai", name: "假端点", baseUrl: base, api: "openai-completions"});
        if (!added.ok) throw new Error(JSON.stringify(added));
        const provider = added.value.id;
        expect((await models.at("server").setKey({provider, value: "sk-plot-test-not-real-0001"})).ok).toBe(true);
        expect((await models.at("server").upsertModel({provider, model: {id: "m", enabled: true, contextWindow: 100_000}})).ok).toBe(true);
        for (const role of ["main", "fast"]) expect((await models.at("server").setRole({id: role, model: `${provider}/m`})).ok).toBe(true);
    }

    const SLIP = "卫兵盯着旅人的左手，说：你是勇者吧";

    it("角色没绑：plot-check-unavailable，端点收到 0 个请求；绑了以后经真实的模型通道跑完，记录有效，待处理里有可能穿帮；先读后写后读不走旧缓存；重开以后记录还在", async () => {
        const answerOf = (user: string) => {
            if (user.includes("规则项")) return {items: [], newFacts: []};
            if (user.includes("把这件事当真")) return {answer: "yes", quotes: [SLIP]};
            return {answer: "no", quotes: []};
        };
        const w = await checkWorld(answerOf, `${SLIP}。\n`);
        try {
            const entries = await publish(w.window.canon, {requestId: "p", by: {kind: "author"}, what: "edit", title: "人", baseVersion: 1, puts: [
                {ref: {kind: "entry", id: "tmp:hero"}, after: drafts.person("tmp:hero", "勇者")},
                {ref: {kind: "entry", id: "tmp:guard"}, after: drafts.person("tmp:guard", "卫兵")},
            ]});
            if (!entries.ok) throw new Error(JSON.stringify(entries));
            const [hero, guard] = [entries.value.ids["tmp:hero"]!, entries.value.ids["tmp:guard"]!];
            const placed = await publish(w.window.canon, {requestId: "q", by: {kind: "author"}, what: "edit", title: "事", baseVersion: 2, puts: [
                {ref: {kind: "entry", id: "tmp:k"}, after: drafts.point("tmp:k", "勇者左手有星形的疤", hero, {保密: "secret"})},
                {ref: {kind: "change", id: "tmp:c"}, after: drafts.change("tmp:c", {kind: "chapter", chapter: "2", key: 0}, {cast: [{who: guard, role: "present"}], told: [{source: "chapter", chapter: "2", quote: SLIP}]})},
            ]});
            if (!placed.ok) throw new Error(JSON.stringify(placed));

            expect(await w.checks.run({chapter: "2"})).toMatchObject({ok: false, code: "plot", detail: {code: "plot-check-unavailable", resolution: "role-unbound"}});
            expect(await w.checks.status({chapter: "2"})).toMatchObject({ok: true, value: {running: false, lastFailure: {code: "plot-check-unavailable", resolution: "role-unbound"}}});
            expect(w.endpoint.requests).toEqual([]);

            await bindModels(w.models, w.endpoint.base);
            const pendingBefore = await w.window.canon.call("pending", {});
            expect(pendingBefore.ok).toBe(true);
            const ran = await w.checks.run({chapter: "2"}, {timeout: 60_000});
            if (!ran.ok) throw new Error(JSON.stringify(ran));
            expect(ran.value).toMatchObject({chapter: "2", calls: 3, unasked: 0});
            expect(w.endpoint.requests.length).toBe(3);
            expect(w.endpoint.requests[0]!.model).toBe("m");
            expect(w.endpoint.requests[0]!.toolChoice).toMatchObject({type: "function"});

            const record = await w.checks.record({chapter: "2"});
            expect(record).toMatchObject({ok: true, value: {status: "valid", record: {chapter: "2", usage: {narrow: 2, fixed: 1, total: {input: 300}}}}});
            // 三个账本经真实的远程合同读得到。
            const secrets = await w.checks.secretLedger({});
            expect(secrets).toMatchObject({ok: true, value: {items: [{name: "勇者左手有星形的疤", secrecy: "secret"}]}});
            expect(await w.checks.readerKnown({})).toMatchObject({ok: true, value: {items: []}});
            const point = placed.value.ids["tmp:k"]!;
            expect(await w.checks.revealDependencies({point})).toMatchObject({ok: true, value: {plans: [], foreshadows: [], decisions: [], instructions: []}});
            const pendingAfter = await w.window.canon.call("pending", {});
            if (!pendingAfter.ok) throw new Error(JSON.stringify(pendingAfter));
            const slips = pendingAfter.value.items.filter((item) => item.kind === "finding" && item.diagnostic === CHECK_DIAGNOSTIC_IDS.possibleSlip);
            expect(slips.length).toBe(1);
            expect(pendingAfter.value.complete).toBe(true);

            await w.window.close();
            w.keep.release();
            w.h.clock.advance(GRACE_MS);
            await revoked(w.keep);
            const again = leaseOf(await w.h.manager.acquire("book", "test"));
            await w.h.ready(2);
            let reopened: RemoteUse<typeof plotChecksContract> | null = null;
            const caller2: PluginDefinition = {id: "test.checks-caller-2", entries: [defineEntry({id: "browser", location: "browser", activationEvents: ["onStartup"], activate: (context) => {
                reopened = context.remote.use(plotChecksContract);
                return {};
            }})]};
            const window2 = await windowOf(w.h, `browser-c${String(++windows)}`, "profile-c", [caller2]);
            await until(async () => {
                const status = await window2.canon.call("status", {});
                return status.ok && status.value.version >= 1;
            });
            expect(await reopened!.record({chapter: "2"})).toMatchObject({ok: true, value: {status: "valid"}});
            await window2.close();
            again.release();
        } finally {
            w.endpoint.stop();
        }
    }, 60_000);

    it("并发跑同一章 plot-check-busy；cancel 后 plot-check-cancelled；章不在、没有正文的回各自的码；调用方断开检查照样跑完、结果照存", async () => {
        const answerOf = (user: string) => (user.includes("规则项") ? {items: [], newFacts: []} : {answer: "no", quotes: []});
        const w = await checkWorld(answerOf, "一段正文。\n");
        try {
            await bindModels(w.models, w.endpoint.base);
            expect(await w.checks.run({chapter: "99"})).toMatchObject({ok: false, code: "plot", detail: {code: "chapter-not-found"}});

            // 端点先卡住：第一次跑停在模型调用上。
            const first = w.endpoint.hold();
            const running = w.checks.run({chapter: "2"}, {timeout: 60_000});
            await until(async () => {
                const status = await w.checks.status({chapter: "2"});
                return status.ok && status.value.running && w.endpoint.requests.length > 0;
            });
            expect(await w.checks.run({chapter: "2"})).toMatchObject({ok: false, code: "plot", detail: {code: "plot-check-busy"}});
            expect((await w.checks.cancel({chapter: "2"})).ok).toBe(true);
            first();
            expect(await running).toMatchObject({ok: false, code: "plot", detail: {code: "plot-check-cancelled"}});
            expect(await w.checks.record({chapter: "2"})).toMatchObject({ok: true, value: {status: "none"}});

            // 调用方断开：检查照样跑完，结果照存（模型的钱不白花）。
            const second = w.endpoint.hold();
            const abandoned = w.checks.run({chapter: "2"}, {timeout: 60_000});
            await until(async () => {
                const status = await w.checks.status({chapter: "2"});
                return status.ok && status.value.running;
            });
            w.window.disconnect();
            expect((await abandoned).ok).toBe(false);
            second();
            let reopened: RemoteUse<typeof plotChecksContract> | null = null;
            const caller2: PluginDefinition = {id: "test.checks-caller-3", entries: [defineEntry({id: "browser", location: "browser", activationEvents: ["onStartup"], activate: (context) => {
                reopened = context.remote.use(plotChecksContract);
                return {};
            }})]};
            const window2 = await windowOf(w.h, `browser-c${String(++windows)}`, "profile-c", [caller2]);
            await until(async () => {
                const record = await reopened!.record({chapter: "2"});
                return record.ok && record.value.status === "valid";
            });
            await window2.close();
            await w.window.close();
            w.keep.release();
        } finally {
            w.endpoint.stop();
        }
    }, 60_000);

    /** 第 2 章：卫兵在场，正文是 `SLIP`；勇者的疤是秘密，卫兵不知道，勇者自己知道。 */
    async function slipScene(w: Awaited<ReturnType<typeof checkWorld>>) {
        const entries = await publish(w.window.canon, {requestId: "p", by: {kind: "author"}, what: "edit", title: "人", baseVersion: 1, puts: [
            {ref: {kind: "entry", id: "tmp:hero"}, after: drafts.person("tmp:hero", "勇者")},
            {ref: {kind: "entry", id: "tmp:guard"}, after: drafts.person("tmp:guard", "卫兵")},
        ]});
        if (!entries.ok) throw new Error(JSON.stringify(entries));
        const [hero, guard] = [entries.value.ids["tmp:hero"]!, entries.value.ids["tmp:guard"]!];
        const placed = await publish(w.window.canon, {requestId: "q", by: {kind: "author"}, what: "edit", title: "事", baseVersion: 2, puts: [
            {ref: {kind: "entry", id: "tmp:k"}, after: drafts.point("tmp:k", "勇者左手有星形的疤", hero, {保密: "secret"})},
            {ref: {kind: "change", id: "tmp:c"}, after: drafts.change("tmp:c", {kind: "chapter", chapter: "2", key: 0}, {cast: [{who: guard, role: "present"}], told: [{source: "chapter", chapter: "2", quote: SLIP}]})},
            {ref: {kind: "change", id: "tmp:own"}, after: drafts.change("tmp:own", {kind: "chapter", chapter: "1", key: 0}, {cast: [{who: hero, role: "present"}], patches: [{op: "listAdd", at: {entry: hero, path: "know.知情"}, value: {id: "tmp:k", 程度: "knows", 怎么知道: "witnessed"}}]})},
        ]});
        if (!placed.ok) throw new Error(JSON.stringify(placed));
        return {hero, guard, point: placed.value.ids["tmp:k"]!};
    }
    const slipAnswers = (user: string) => {
        if (user.includes("规则项")) return {items: [], newFacts: []};
        if (user.includes("把这件事当真")) return {answer: "yes", quotes: [SLIP]};
        return {answer: "no", quotes: []};
    };

    it("canon/agent-tools 输出 23h：Agent 取写前简报；按视角读时他不知道的秘密只给占位、按名字也找不到，知道的人读得到；没有看的人时要经历报 no-viewer", async () => {
        const w = await checkWorld(slipAnswers, `${SLIP}。\n`);
        try {
            const {hero, guard, point} = await slipScene(w);
            const brief = await w.callTool(PLOT_OBJECT_TOOL_IDS.brief, {chapter: 2, outline: "卫兵盘问旅人", targetWords: 1500});
            expect(brief.status, brief.text).not.toBe("error");
            const details = brief.details as {chapter: string; version: string; text: string; hints: unknown[]; omitted: unknown[]; inputs: {targetWords: number}};
            expect(details.chapter).toBe("2");
            expect(details.text).toContain("## 细纲\n卫兵盘问旅人");
            expect(details.text).toContain("卫兵");
            expect(details.inputs.targetWords).toBe(1500);
            expect(details.version).toMatch(/^\d+·[0-9a-f]{12}$/u);
            expect(details.omitted).toEqual([]);
            expect(await w.callTool(PLOT_OBJECT_TOOL_IDS.brief, {chapter: 9})).toMatchObject({status: "error", code: "chapter-not-found"});

            const secret = "勇者左手有星形的疤";
            const guardView = await w.callTool(PLOT_OBJECT_TOOL_IDS.viewpoint, {viewer: "卫兵", at: {chapter: 2}, entries: ["勇者", point, secret, "没这个人"], names: [secret, "勇者"], includeExperience: true, knowingWho: ["卫兵"]});
            expect(guardView.status, guardView.text).not.toBe("error");
            const seen = guardView.details as {viewer: string; entries: Record<string, unknown>[]; names: Record<string, string[]>; experience: {items: {text: string}[]; more: boolean}; knowing: {who: string; items: unknown[]}[]};
            expect(seen.viewer).toBe(guard);
            expect(seen.entries.map((item) => item.kind ?? item.error)).toEqual(["entry", "placeholder", "not-found", "not-found"]);
            expect(seen.names).toEqual({[secret]: [], 勇者: [hero]});
            expect(seen.experience.items.map((item) => item.text)).toEqual(["tmp:c"]);
            expect(seen.knowing).toEqual([{ref: "卫兵", who: guard, items: [], more: false}] as never);
            // 除了调用方自己写的名字，整份结果里没有这个秘密的内容。
            expect(JSON.stringify(seen.entries.slice(0, 2))).not.toContain("星形");

            const heroView = await w.callTool(PLOT_OBJECT_TOOL_IDS.viewpoint, {viewer: hero, entries: [secret], knowingWho: [hero]});
            expect(heroView.details).toMatchObject({entries: [{kind: "entry"}], knowing: [{items: [{point, 程度: "knows"}]}]});

            expect(await w.callTool(PLOT_OBJECT_TOOL_IDS.viewpoint, {viewer: null, includeExperience: true})).toMatchObject({status: "error", code: "no-viewer"});
            expect((await w.callTool(PLOT_OBJECT_TOOL_IDS.viewpoint, {viewer: null, entries: [point]})).details).toMatchObject({entries: [{kind: "placeholder"}]});
            expect(await w.callTool(PLOT_OBJECT_TOOL_IDS.viewpoint, {viewer: "卫兵", at: {chapter: 2, line: "main"}, line: "l9"})).toMatchObject({status: "error", code: "bad-position"});
            expect(await w.callTool(PLOT_OBJECT_TOOL_IDS.viewpoint, {viewer: "卫兵", at: {chapter: 2}, line: "l404"})).toMatchObject({status: "error"});
            await w.window.close();
            w.keep.release();
        } finally {
            w.endpoint.stop();
        }
    }, 60_000);

    it("canon/agent-tools 输出 23h：没绑模型时体检回 plot-check-unavailable 与怎么办；绑了以后带原句报出穿帮，同一次调用重发不再花钱；正文改了只说过期、不报旧结论", async () => {
        const w = await checkWorld(slipAnswers, `${SLIP}。\n`);
        try {
            const {guard, point} = await slipScene(w);
            const unbound = await w.callTool(PLOT_OBJECT_TOOL_IDS.runCheck, {chapter: 2});
            expect(unbound).toMatchObject({status: "error", code: "plot-check-unavailable", details: {code: "plot-check-unavailable", resolution: "role-unbound"}});
            expect(unbound.text).toContain("模型");
            expect((await w.callTool(PLOT_OBJECT_TOOL_IDS.checkRecord, {chapter: 2})).details).toMatchObject({status: "none", running: false, lastFailure: {code: "plot-check-unavailable"}});

            await bindModels(w.models, w.endpoint.base);
            const ran = await w.callTool(PLOT_OBJECT_TOOL_IDS.runCheck, {chapter: 2}, {invocation: "once"});
            expect(ran.status, ran.text).not.toBe("error");
            const slip = {diagnostic: CHECK_DIAGNOSTIC_IDS.possibleSlip, level: "pending", quotes: [SLIP]};
            expect(ran.details).toMatchObject({chapter: "2", status: "valid", counts: {pending: 1, handled: 0}, usage: {calls: 3}, unasked: [], findings: [slip]});
            const spent = w.endpoint.requests.length;
            expect(await w.callTool(PLOT_OBJECT_TOOL_IDS.runCheck, {chapter: 2}, {invocation: "once"})).toEqual(ran);
            expect(w.endpoint.requests.length).toBe(spent);

            const read = await w.callTool(PLOT_OBJECT_TOOL_IDS.checkRecord, {chapter: "2"});
            const [finding] = (read.details as {findings: {objects: {id: string; name: string}[]}[]}).findings;
            expect(finding!.objects.map((item) => [item.id, item.name])).toEqual([[point, "勇者左手有星形的疤"], [guard, "卫兵"]]);

            await writeFile(join(w.h.project.path, "manuscripts.binder", "00002-二.md"), "卫兵例行盘问，放勇者进了城。\n");
            await until(async () => ((await w.callTool(PLOT_OBJECT_TOOL_IDS.checkRecord, {chapter: 2})).details as {status: string}).status === "stale");
            expect((await w.callTool(PLOT_OBJECT_TOOL_IDS.checkRecord, {chapter: 2})).details).toMatchObject({status: "stale", findings: [], counts: {pending: 0}});
            await w.window.close();
            w.keep.release();
        } finally {
            w.endpoint.stop();
        }
    }, 60_000);

    it("canon/agent-tools 输出 23h：调用方中止只是不再等，体检照跑；同一章再跑回 plot-check-busy；cancel 取消，没在跑时说没有", async () => {
        const w = await checkWorld(slipAnswers, "一段正文。\n");
        try {
            await bindModels(w.models, w.endpoint.base);
            const release = w.endpoint.hold();
            const caller = new AbortController();
            const waiting = w.callTool(PLOT_OBJECT_TOOL_IDS.runCheck, {chapter: 2}, {signal: caller.signal});
            await until(() => Promise.resolve(w.endpoint.requests.some((request) => request.user === "（卡住）")));
            caller.abort();
            expect(await waiting).toMatchObject({status: "error", code: "cancelled"});
            expect((await w.callTool(PLOT_OBJECT_TOOL_IDS.checkRecord, {chapter: 2})).details).toMatchObject({running: true});
            expect(await w.callTool(PLOT_OBJECT_TOOL_IDS.runCheck, {chapter: 2})).toMatchObject({status: "error", code: "plot-check-busy"});
            expect((await w.callTool(PLOT_OBJECT_TOOL_IDS.runCheck, {chapter: 2, action: "cancel"})).details).toEqual({chapter: "2", cancelled: true});
            release();
            await until(async () => (await w.callTool(PLOT_OBJECT_TOOL_IDS.checkRecord, {chapter: 2})).text.includes("plot-check-cancelled"));
            expect((await w.callTool(PLOT_OBJECT_TOOL_IDS.runCheck, {chapter: 2, action: "cancel"})).details).toEqual({chapter: "2", cancelled: false});
            await w.window.close();
            w.keep.release();
        } finally {
            w.endpoint.stop();
        }
    }, 60_000);
});

describe("剧情插件的存储读不出来", () => {
    it("checks 失败表 storage-unavailable：项目的存储库文件坏了，写作指示、自陈、检查、读记录都回 storage-unavailable，不当作“没跑过”；不依赖存储的读取照常", async () => {
        let instructions: RemoteUse<typeof plotInstructionsContract> | null = null;
        let checks: RemoteUse<typeof plotChecksContract> | null = null;
        const caller: PluginDefinition = {id: "test.broken-store-caller", entries: [defineEntry({id: "browser", location: "browser", activationEvents: ["onStartup"], activate: (context) => {
            instructions = context.remote.use(plotInstructionsContract);
            checks = context.remote.use(plotChecksContract);
            return {};
        }})]};
        const h = await projectHarness(tmp, {plugins: serverPlugins(), prepare: async (paths) => {
            const dir = join(paths.project.path, "manuscripts.binder");
            await mkdir(dir, {recursive: true});
            await writeFile(join(dir, "binder.xml"), '<binder nextId="2"><chapter id="1" title="一"/></binder>');
            await writeFile(join(dir, "00001-一.md"), "国王与贤者说话。\n");
            // 存储库文件不是 SQLite：插件入口读清单时得到存储的读取失败。
            await mkdir(join(paths.project.path, ".nbook"), {recursive: true});
            await writeFile(join(paths.project.path, ".nbook", "storage.sqlite"), "not a database ".repeat(40));
        }});
        const keep = leaseOf(await h.manager.acquire("book", "test"));
        await h.ready(1);
        const plotUse = plotCaller();
        const window = await windowOf(h, "browser-broken", "profile-broken", [plotUse.plugin, caller]);
        await until(async () => {
            const status = await window.canon.call("status", {});
            return status.ok && status.value.version >= 1;
        });
        const unavailable = {ok: false, code: "plot", detail: {code: "storage-unavailable"}};
        expect(await instructions!.put({chapter: "1", snapshot: {chapter: "1", version: "v1"}})).toMatchObject(unavailable);
        expect(await checks!.putSelfReport({chapter: "1", value: null})).toMatchObject(unavailable);
        expect(await checks!.run({chapter: "1"})).toMatchObject(unavailable);
        expect(await checks!.record({chapter: "1"})).toMatchObject(unavailable);
        // 不依赖这几张表的读取照常；依赖存储的诊断没有登记，待处理标“不完整”，不冒充“查过，没有发现”。
        expect(await plotUse.plot().goals({})).toMatchObject({ok: true, value: {items: []}});
        const pending = await window.canon.call("pending", {});
        if (!pending.ok) throw new Error(JSON.stringify(pending));
        expect(pending.value.complete).toBe(false);
        expect(pending.value.unavailable).toContainEqual({diagnostic: CHECK_DIAGNOSTIC_IDS.possibleSlip, reason: "not-registered"});
        await window.close();
        keep.release();
    }, 30_000);
});

describe("剧情插件的目标表与冲突经远程合同", () => {
    it("goals 输出 5、输出 2：有目标与态度时目标表按持有者给目标和态度表，可按持有者筛；冲突按两边读", async () => {
        const h = await projectHarness(tmp, {plugins: serverPlugins(), prepare: async (paths) => {
            const dir = join(paths.project.path, "manuscripts.binder");
            await mkdir(dir, {recursive: true});
            await writeFile(join(dir, "binder.xml"), '<binder nextId="2"><chapter id="1" title="一"/></binder>');
            await writeFile(join(dir, "00001-一.md"), "兄妹说话。\n");
        }});
        const keep = leaseOf(await h.manager.acquire("book", "test"));
        await h.ready(1);
        const caller = plotCaller();
        const window = await windowOf(h, "browser-goals", "profile-goals", [caller.plugin]);
        await until(async () => {
            const status = await window.canon.call("status", {});
            return status.ok && status.value.version >= 1;
        });
        const jinDraft = drafts.person("tmp:jin", "星瑾");
        const jin: Entry = {...jinDraft, init: {...jinDraft.init, data: {...jinDraft.init.data, rel: {type: "nbook.canon.rel", version: 1, enabled: true, fields: {关系: []}}}}};
        const entries = await publish(window.canon, {requestId: "goals-1", by: {kind: "author"}, what: "edit", title: "人与目标", baseVersion: 1, puts: [
            {ref: {kind: "entry", id: "tmp:jin"}, after: jin},
            {ref: {kind: "entry", id: "tmp:brother"}, after: drafts.person("tmp:brother", "哥哥")},
            {ref: {kind: "entry", id: "tmp:cause"}, after: drafts.point("tmp:cause", "哥哥瞒着她", null)},
        ]});
        if (!entries.ok) throw new Error(JSON.stringify(entries.failure));
        const [jinId, brother, cause] = [entries.value.ids["tmp:jin"]!, entries.value.ids["tmp:brother"]!, entries.value.ids["tmp:cause"]!];
        const goals = await publish(window.canon, {requestId: "goals-2", by: {kind: "author"}, what: "edit", title: "目标", baseVersion: 2, puts: [
            {ref: {kind: "entry", id: "tmp:find"}, after: drafts.goal("tmp:find", "查出哥哥在瞒什么", jinId)},
            {ref: {kind: "entry", id: "tmp:keep"}, after: drafts.goal("tmp:keep", "不让妹妹卷进来", brother, {冲突: [{id: "tmp:find"}]})},
            {ref: {kind: "change", id: "tmp:c"}, after: drafts.change("tmp:c", {kind: "chapter", chapter: "1", key: 0}, {patches: [{op: "listAdd", at: {entry: jinId, path: "rel.关系"}, value: {id: brother, 态度: "不接话、不看他", 起因: {ref: cause}}}]})},
        ]});
        if (!goals.ok) throw new Error(JSON.stringify(goals.failure));
        const [find, keepGoal] = [goals.value.ids["tmp:find"]!, goals.value.ids["tmp:keep"]!];

        const plot = caller.plot();
        const table = await plot.goals({});
        if (!table.ok) throw new Error(JSON.stringify(table));
        expect((table.value as {items: unknown[]}).items).toMatchObject([
            {holder: jinId, goals: [{id: find, name: "查出哥哥在瞒什么", 状态: "active", conflicts: [{id: keepGoal, writtenOn: "other"}]}], attitudes: [{object: brother, 态度: "不接话、不看他", 起因: cause}]},
            {holder: brother, goals: [{id: keepGoal, conflicts: [{id: find, writtenOn: "this"}]}], attitudes: []},
        ]);
        expect(await plot.goals({filter: {holder: brother}})).toMatchObject({ok: true, value: {items: [{holder: brother}]}});
        expect(await plot.conflicts({goal: find})).toMatchObject({ok: true, value: {conflicts: [{id: keepGoal, writtenOn: "other"}]}});
        await window.close();
        keep.release();
    }, 30_000);
});

describe("plot.beats 输出 19、20 与 canon.changes({causal})：真实 server + project 双实例装配", () => {
    it("canonServerPlugin + plotServerPlugin 经贡献点联动真实项目子进程：causal 三种筛选精准返回、Agent 打破一场戏跨度报 spanBroken", async () => {
        const host = toolsHost();
        const h = await projectHarness(tmp, {
            plugins: [...serverPlugins(), host.plugin, canonServerPlugin, plotServerPlugin],
            prepare: async (paths) => {
                const dir = join(paths.project.path, "manuscripts.binder");
                await mkdir(dir, {recursive: true});
                await writeFile(join(dir, "binder.xml"), '<binder nextId="3"><chapter id="1" title="一"/><chapter id="2" title="二"/></binder>');
                await writeFile(join(dir, "00001-一.md"), "风吹过长街，灯火未灭。\n");
                await writeFile(join(dir, "00002-二.md"), "夜色沉沉。\n");
            },
        });
        const keep = leaseOf(await h.manager.acquire("book", "test"));
        await h.ready(1);
        const window = await windowOf(h, `browser-causal-${String(++windows)}`, "profile-causal");
        try {
            await until(async () => {
                const status = await window.canon.call("status", {});
                return status.ok && status.value.version >= 1;
            });

            const callTool = host.session(h.project.id);

            const status = await window.canon.call("status", {});
            if (!status.ok) throw new Error(JSON.stringify(status));
            // 用 Agent 的 canon.writeChanges 一次性写：一场戏（两拍）+ 夹进跨度的孤立拍 + 写了没下文的拍（其前因无起因）
            const written = await callTool(ORCHESTRATION_TOOL_IDS.writeChanges, {
                title: "写拍与一场戏",
                version: status.value.version,
                ops: [
                    {op: "createRecord", id: "tmp:sc", kind: RECORD_IDS.beatScene, data: {title: "长街"}},
                    {op: "create", id: "tmp:root", text: "风起", at: {edge: "start"}, marks: [{kind: MARK_IDS.inScene, version: 1, scene: "tmp:sc"}]},
                    {op: "create", id: "tmp:lone", text: "夹进来的孤立拍", at: {after: "tmp:root"}},
                    {op: "create", id: "tmp:dangling", text: "长街灯火", at: {after: "tmp:lone"}, causedBy: [{change: "tmp:root"}], marks: [{kind: MARK_IDS.inScene, version: 1, scene: "tmp:sc"}], told: [{source: "chapter", chapter: "1", quote: "风吹过长街，灯火未灭"}]},
                ],
            });
            expect(written.status, written.text).not.toBe("error");
            const idMap = (written.details as {idMap: Record<string, string>}).idMap;
            const [sc, root, lone, dangling] = [idMap["tmp:sc"]!, idMap["tmp:root"]!, idMap["tmp:lone"]!, idMap["tmp:dangling"]!];

            const askCausal = async (causal: "isolated" | "rootless" | "danglingWritten") => {
                const res = await callTool(ORCHESTRATION_TOOL_IDS.changes, {causal});
                expect(res.status, res.text).not.toBe("error");
                return ((res.details as {items: {id: string}[]}).items).map((item) => item.id);
            };
            expect(await askCausal("isolated")).toEqual([lone]);
            expect(await askCausal("rootless")).toEqual([root]);
            expect(await askCausal("danglingWritten")).toEqual([dangling]);

            // 验收 7：Agent 把一拍挪进一场戏跨度不加进这一场，提示里有 nbook.plot.scene.spanBroken，且 pending 完整。
            const hints = await window.canon.call("pending", {group: "hints"});
            if (!hints.ok) throw new Error(JSON.stringify(hints));
            expect(hints.value.complete).toBe(true);
            expect(hints.value.unavailable).toEqual([]);
            const broken = hints.value.items.filter((item) => item.kind === "finding" && item.diagnostic === BEAT_DIAGNOSTIC_IDS.sceneSpanBroken);
            expect(broken).toHaveLength(1);
            if (broken[0]!.kind !== "finding") throw new Error("expected finding");
            expect(broken[0]!.finding.objects.map((o) => o.id)).toEqual([sc, lone]);
        } finally {
            await window.close();
            keep.release();
        }
    }, 60_000);
});
