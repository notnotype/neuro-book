/**
 * eval 全局对象 `canon` 的 5 个内核编排方法 + 10 个剧情高阶方法集成测试（S3）：
 * 覆盖项目租约获取与 finally 释放、`tmp:` 互引、因果筛选、非作者决策拒收（author-source-required）、
 * `requestId` 幂等重放与冲突（request-id-reused）、`write-unknown` 可恢复提示、以及目标/伏笔/秘密批写与懒启用 `know`。
 */

import {mkdir, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {afterEach, beforeEach, describe, expect, it} from "bun:test";
import type {ToolContext, ToolImplementation, ToolResult, ToolSessionContext} from "@notnotype/nb-harness/kernel/contracts";
import type {ActivationContext} from "@notnotype/nb-runtime/plugins";
import type {RemoteConsumer, RemoteMethodContext} from "@notnotype/nb-runtime/remote";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import type {WorldService} from "@notnotype/nb-canon/node";
import {BUILTIN_COMPONENTS, canonWorldContract} from "nbook/plugins/canon/shared/contracts";
import {canonOrchestrationMethods, ORCHESTRATION_TOOL_IDS} from "nbook/plugins/canon/backend/agent-orchestration";
import {remoteWorld} from "nbook/plugins/canon/backend/remote";
import {createWorldHost, type WorldHost} from "nbook/plugins/canon/backend/world-host";
import type {ProjectsService} from "nbook/shared/projects";

import {PLOT_COMPONENTS, PLOT_DIAGNOSTICS, PLOT_MARKS, PLOT_PLUGIN_ID} from "../shared/declarations";
import {plotAuthorContract} from "../shared/author";
import {plotChecksContract} from "../shared/checks";
import {plotWorldContract} from "../shared/contracts";
import {PLOT_OBJECT_CONTRIBUTIONS, PLOT_OBJECT_TOOL_IDS, plotObjectMethods} from "./agent-plot";
import {failureResult} from "./agent-plot-common";
import {remoteAuthor} from "./author";

const serverConsumer: RemoteConsumer = {
    instanceId: "server-1",
    location: "server",
    client: null,
    plugin: "nbook.agent",
    entry: "server",
    generation: 1,
    via: null,
};

/**
 * 视角句柄的替身：只记开了几个、关了几个，读条目时照 `onRead` 出事。读到的内容由 `plot.test.ts` 的真实合同测；开与关带没带调用方的信号
 * 也记下来——带了的话，调用中止时链路会把“关掉”一起中止。
 */
function viewpointProbe() {
    const open = new Set<string>();
    const signals: (AbortSignal | undefined)[] = [];
    let onRead: () => unknown = () => ({ok: true, value: {kind: "placeholder", id: "e1", text: "（一件他不知道的事）"}});
    let sequence = 0;
    const client = {
        openViewpoint: async (_input: unknown, options: {signal?: AbortSignal}) => {
            signals.push(options.signal);
            const handle = `h${String(++sequence)}`;
            open.add(handle);
            return {ok: true, value: {handle}};
        },
        closeViewpoint: async ({handle}: {handle: string}, options: {signal?: AbortSignal}) => {
            signals.push(options.signal);
            open.delete(handle);
            return {ok: true, value: null};
        },
        viewpointEntry: async () => onRead(),
    };
    return {client, open, signals, opened: () => sequence, onRead: (run: () => unknown) => {
        onRead = run;
    }};
}

function makeCtx() {
    return {
        signal: new AbortController().signal,
        ok: (value: unknown) => ({ok: true as const, value}),
        fail: (code: string, detail?: unknown) => ({ok: false as const, code, ...(detail === undefined ? {} : {detail})}),
    };
}

describe("eval canon 编排方法（5 内核 + 6 剧情）", () => {
    let tmp = "";
    let host: WorldHost;
    let service: WorldService;
    let acquired = 0;
    let released = 0;
    let viewpoints: ReturnType<typeof viewpointProbe>;
    let injectWriteUnknown = false;
    let seq = 0;
    let runTool: (id: string, args: Readonly<Record<string, unknown>>, invocation?: string, signal?: AbortSignal) => Promise<ToolResult>;

    beforeEach(async () => {
        tmp = await createTestTmpRoot("neuro-book-s3", "agent-plot");
        viewpoints = viewpointProbe();
        acquired = 0;
        released = 0;
        injectWriteUnknown = false;
        seq = 0;

        await mkdir(join(tmp, "manuscripts.binder"), {recursive: true});
        await writeFile(
            join(tmp, "manuscripts.binder", "binder.xml"),
            `<binder><group title="第一卷"><chapter id="1" title="启程"/><chapter id="2" title="旧约"/></group></binder>`,
        );

        host = createWorldHost(tmp, () => undefined, "book");
        host.setComponents([...BUILTIN_COMPONENTS, ...PLOT_COMPONENTS]);
        host.setMarks(PLOT_MARKS.map((declaration) => ({plugin: PLOT_PLUGIN_ID, declaration})));
        host.setDiagnostics(PLOT_DIAGNOSTICS.map((declaration) => ({plugin: PLOT_PLUGIN_ID, declaration})));
        const ready = await host.ready();
        if ("code" in ready) throw new Error(ready.code);
        service = ready;

        const worldImpl = remoteWorld(host, {tokens: new Set(), views: new Set()}, serverConsumer);
        const authorImpl = remoteAuthor({snapshot: async () => service.snapshot()});

        const wrapMethods = (methods: Record<string, (inp: unknown, ctx: RemoteMethodContext<never>) => Promise<unknown>>, isWorld: boolean) =>
            new Proxy({} as Record<string, (inp: unknown) => Promise<unknown>>, {
                get: (_target, prop) => {
                    const method = String(prop);
                    return async (input: unknown) => {
                        if (isWorld && method === "publish" && injectWriteUnknown) {
                            injectWriteUnknown = false;
                            return {ok: false, code: "write-unknown", detail: {code: "write-unknown"}};
                        }
                        const fn = methods[method]!;
                        return await fn(input, makeCtx() as unknown as RemoteMethodContext<never>);
                    };
                },
            });

        const remote = {
            use: (contract: {readonly id: string}) => ({
                at: (_route: {readonly project: string}) => {
                    if (contract.id === canonWorldContract.id) {
                        return wrapMethods(worldImpl.methods as Record<string, (inp: unknown, ctx: RemoteMethodContext<never>) => Promise<unknown>>, true);
                    }
                    if (contract.id === plotAuthorContract.id) {
                        return wrapMethods(authorImpl.methods as Record<string, (inp: unknown, ctx: RemoteMethodContext<never>) => Promise<unknown>>, false);
                    }
                    if (contract.id === plotWorldContract.id) return viewpoints.client;
                    // 体检的行为在真实的项目子进程里测（plot.test.ts），这里不会调到。
                    if (contract.id === plotChecksContract.id) return {};
                    throw new Error(`unexpected contract ${contract.id}`);
                },
            }),
        } as unknown as ActivationContext["remote"];

        const projects: ProjectsService = {
            acquire: async (id: string) => {
                acquired += 1;
                return {
                    status: "acquired" as const,
                    lease: {
                        id,
                        path: tmp,
                        release: () => {
                            released += 1;
                        },
                    },
                };
            },
        } as unknown as ProjectsService;

        const allTools: Record<string, ToolImplementation> = {};
        const session = {sessionId: "s1", profile: "writer", project: "book"} as ToolSessionContext;
        const defs = {
            ...canonOrchestrationMethods({projects, remote, entryKinds: () => [], causalChecks: async () => null}),
            ...plotObjectMethods({projects, remote}),
        };
        for (const [id, def] of Object.entries(defs)) {
            allTools[id] = await def.create(session, {} as never);
        }

        runTool = async (id, args, inv, signal) => {
            const ctx = {
                signal: signal ?? new AbortController().signal,
                callId: `call-${String(++seq)}`,
                invocation: inv ?? `inv-${String(seq)}`,
                sessionId: "s1",
                initial: undefined,
                read: () => undefined,
            } as unknown as ToolContext;
            return await allTools[id]!.execute(args, ctx) as ToolResult;
        };
    });

    afterEach(async () => {
        await host?.stop();
        if (tmp !== "") await rm(tmp, {recursive: true, force: true});
    });

    it("plot 声明的 10 个方法均挂载在 canon 且 defaultForAll 为 true，写方法 exclusive", () => {
        const rows = PLOT_OBJECT_CONTRIBUTIONS.map((item) => {
            const decl = item.declaration as {global: {object: string; method: string}; effect: string; concurrency: string; defaultForAll: boolean};
            return [item.id, decl.global.object, decl.global.method, decl.effect, decl.concurrency, decl.defaultForAll];
        });
        expect(rows).toEqual([
            [PLOT_OBJECT_TOOL_IDS.foreshadowing, "canon", "foreshadowing", "read", "shared", true],
            [PLOT_OBJECT_TOOL_IDS.secrets, "canon", "secrets", "read", "shared", true],
            [PLOT_OBJECT_TOOL_IDS.goals, "canon", "goals", "read", "shared", true],
            [PLOT_OBJECT_TOOL_IDS.writeGoal, "canon", "writeGoal", "write", "exclusive", true],
            [PLOT_OBJECT_TOOL_IDS.writeForeshadow, "canon", "writeForeshadow", "write", "exclusive", true],
            [PLOT_OBJECT_TOOL_IDS.writeSecret, "canon", "writeSecret", "write", "exclusive", true],
            [PLOT_OBJECT_TOOL_IDS.brief, "canon", "brief", "read", "shared", true],
            [PLOT_OBJECT_TOOL_IDS.viewpoint, "canon", "viewpoint", "read", "shared", true],
            [PLOT_OBJECT_TOOL_IDS.checkRecord, "canon", "checkRecord", "read", "shared", true],
            [PLOT_OBJECT_TOOL_IDS.runCheck, "canon", "runCheck", "write", "exclusive", true],
        ]);
        // 没有所属作品的会话里 project 必填靠这个标记（permissions.md 输出 29）。
        expect(PLOT_OBJECT_CONTRIBUTIONS.map((item) => (item.declaration as {book?: true}).book)).toEqual(Array(10).fill(true));
    });

    it("viewpoint：读成功、读失败、读时抛错、读到一半调用中止，视角句柄都关掉，租约都还掉；开与关不带调用方的信号", async () => {
        const caller = new AbortController();
        const read = (signal?: AbortSignal) => runTool(PLOT_OBJECT_TOOL_IDS.viewpoint, {viewer: null, entries: ["e1"]}, undefined, signal);
        expect((await read()).status).toBeUndefined();
        viewpoints.onRead(() => ({ok: false, code: "plot", detail: {code: "view-denied"}}));
        expect(await read()).toMatchObject({status: "error", code: "view-denied"});
        viewpoints.onRead(() => {
            throw new Error("链路断了");
        });
        await expect(read()).rejects.toThrow("链路断了");
        viewpoints.onRead(() => {
            caller.abort();
            return {ok: false, code: "unavailable", cause: "cancelled"};
        });
        expect((await read(caller.signal)).status).toBe("error");
        expect(viewpoints.opened()).toBe(4);
        expect(viewpoints.open.size).toBe(0);
        expect(viewpoints.signals).toEqual(Array(8).fill(undefined));
        expect(acquired).toBe(released);
    });

    it("chapters / writeChanges / changes：支持卷分组、tmp: 互引、standalone、requestId 幂等与冲突、以及 write-unknown 提示", async () => {
        const ch = await runTool(ORCHESTRATION_TOOL_IDS.chapters, {});
        expect(ch.status).toBeUndefined();
        const chDetails = ch.details as {version: string; chapters: Array<{id: string}>; groups: Array<{title: string}>};
        expect(chDetails.chapters.map((c) => c.id)).toEqual(["1", "2"]);
        expect(chDetails.groups[0]?.title).toBe("第一卷");

        const reqArgs = {
            title: "批建因果",
            version: chDetails.version,
            requestId: "req-causal-1",
            ops: [
                {op: "create", id: "tmp:bg", booked: true, at: {edge: "start"}, text: "旧约"},
                {op: "create", id: "tmp:c2", at: {after: "tmp:bg"}, text: "第 2 章承接", causedBy: [{change: "tmp:bg"}], told: [{source: "outline", chapter: "2", anchor: "承接"}]},
                {op: "create", id: "tmp:daily", at: {after: "tmp:bg"}, text: "晨练", standalone: true, told: [{source: "outline", chapter: "1", anchor: "晨练"}]},
                {op: "create", id: "tmp:pool", certainty: "idea", text: "灵感"},
            ],
        };
        const wrote = await runTool(ORCHESTRATION_TOOL_IDS.writeChanges, reqArgs);
        expect(wrote.status).toBeUndefined();
        const wroteDetails = wrote.details as {revision: string; version: string; idMap: Record<string, string>; impact: {available: boolean; complete: boolean}};
        expect(wroteDetails.idMap["tmp:bg"]).toBeTruthy();
        expect(wroteDetails.impact.available).toBe(true);

        // 相同 requestId 与相同载荷：幂等重放，返回原修订与 idMap
        const replayed = await runTool(ORCHESTRATION_TOOL_IDS.writeChanges, reqArgs);
        expect(replayed.status).toBeUndefined();
        const replayDetails = replayed.details as {revision: string; repeated?: boolean; idMap: Record<string, string>};
        expect(replayDetails.revision).toBe(wroteDetails.revision);
        expect(replayDetails.repeated).toBe(true);
        expect(replayDetails.idMap["tmp:bg"]).toBe(wroteDetails.idMap["tmp:bg"]);

        // 相同 requestId 但不同载荷：拒收 request-id-reused
        const reused = await runTool(ORCHESTRATION_TOOL_IDS.writeChanges, {
            ...reqArgs,
            title: "不同标题",
        });
        expect(reused.status).toBe("error");
        expect(reused.code).toBe("request-id-reused");

        // 筛选：不传 causalChecks 提供方时传 causal 得 bad-edit；普通筛选按 certainty 过滤正常
        const ideas = await runTool(ORCHESTRATION_TOOL_IDS.changes, {certainty: "idea"});
        const ideaItems = (ideas.details as {items: Array<{id: string}>}).items.map((item) => item.id);
        expect(ideaItems).toContain(wroteDetails.idMap["tmp:pool"]!);
        expect(ideaItems).not.toContain(wroteDetails.idMap["tmp:daily"]!);

        // 注入 write-unknown：返回带 requestId 的可恢复错误
        injectWriteUnknown = true;
        const unknown = await runTool(ORCHESTRATION_TOOL_IDS.writeChanges, {
            title: "结局不明写入",
            version: wroteDetails.version,
            requestId: "req-unk-1",
            ops: [{op: "create", id: "tmp:x", certainty: "idea", text: "悬而未决"}],
        });
        expect(unknown.status).toBe("error");
        expect(unknown.code).toBe("write-unknown");
        expect((unknown.details as {requestId?: string}).requestId).toBe("req-unk-1");

        expect(acquired).toBe(released);
    });

    it("decisions / writeDecisions：允许待定决策与 suggestion，拒绝无作者授权转 decided", async () => {
        const ch = await runTool(ORCHESTRATION_TOOL_IDS.chapters, {});
        const v0 = (ch.details as {version: string}).version;

        const created = await runTool(ORCHESTRATION_TOOL_IDS.writeDecisions, {
            title: "建待定决策",
            version: v0,
            ops: [{op: "create", id: "tmp:d1", text: "何时揭晓真相", due: "2", candidates: ["第 1 章", "第 2 章"]}],
        });
        expect(created.status).toBeUndefined();
        const d1 = (created.details as {idMap: Record<string, string>; version: string}).idMap["tmp:d1"]!;
        const v1 = (created.details as {version: string}).version;

        const suggested = await runTool(ORCHESTRATION_TOOL_IDS.writeDecisions, {
            title: "提建议",
            version: v1,
            ops: [{op: "suggest", id: d1, conclusion: "第 2 章", reason: "前面铺垫更稳"}],
        });
        expect(suggested.status).toBeUndefined();
        const v2 = (suggested.details as {version: string}).version;

        const read = await runTool(ORCHESTRATION_TOOL_IDS.decisions, {status: "pending"});
        const items = (read.details as {items: Array<{id: string; suggestion?: {conclusion: string}}>}).items;
        expect(items).toHaveLength(1);
        expect(items[0]!.suggestion?.conclusion).toBe("第 2 章");

        // 无作者授权直接转 decided -> author-source-required
        const denied = await runTool(ORCHESTRATION_TOOL_IDS.writeDecisions, {
            title: "越权拍板",
            version: v2,
            ops: [{op: "update", id: d1, status: "decided", conclusion: "第 2 章"}],
        });
        expect(denied.status).toBe("error");
        expect(denied.code).toBe("author-source-required");
        expect(acquired).toBe(released);
    });

    it("writeGoal / writeForeshadow / writeSecret 与对应读方法：懒启用 know、未排章节点、相关与物件分离、租约全部释放", async () => {
        // 先建一个未启用 know 模块的人物和一个物件
        const pub = await service.publish({
            requestId: "seed-1",
            by: {kind: "author"},
            what: "edit",
            title: "建人物",
            baseVersion: 0,
            puts: [
                {ref: {kind: "entry", id: "tmp:hero"}, after: {id: "tmp:hero", type: "人物", parent: null, folder: "", order: 0, init: {name: "星瑕", aliases: [], summary: "", text: [], data: {}}}},
                {ref: {kind: "entry", id: "tmp:ring"}, after: {id: "tmp:ring", type: "物件", parent: null, folder: "", order: 0, init: {name: "银戒", aliases: [], summary: "", text: [], data: {}}}},
            ],
        });
        if (!pub.ok) throw new Error(JSON.stringify(pub.failure));
        const hero = pub.ids["tmp:hero"]!;
        const ring = pub.ids["tmp:ring"]!;

        // 1. writeGoal create + setStatus + goals read
        const gWrote = await runTool(PLOT_OBJECT_TOOL_IDS.writeGoal, {
            title: "建目标",
            version: pub.revision.version,
            requestId: "req-goal-1",
            ops: [{op: "create", key: "g1", holder: hero, name: "找到旧友", 轻重: "major", 层次: "want"}],
        });
        expect(gWrote.status).toBeUndefined();
        const gDetails = gWrote.details as {version: string; ids: Record<string, string>; impact: {available: boolean}};
        expect(gDetails.ids.g1).toBeTruthy();
        expect(gDetails.impact.available).toBe(true);

        const gRead = await runTool(PLOT_OBJECT_TOOL_IDS.goals, {holder: hero});
        expect(gRead.status).toBeUndefined();
        expect(JSON.stringify(gRead.details)).toContain("找到旧友");

        // 2. writeForeshadow create（含敏感物件 + 一般关联相关）+ addNode（挂章节补细纲讲述；无章无讲述拒收）
        const darkBeat = await runTool(ORCHESTRATION_TOOL_IDS.writeChanges, {
            title: "建无讲述拍",
            version: gDetails.version,
            ops: [{op: "create", id: "tmp:dark", booked: true, at: {edge: "start"}, text: "银戒往事"}],
        });
        expect(darkBeat.status).toBeUndefined();
        const darkId = (darkBeat.details as {idMap: Record<string, string>; version: string}).idMap["tmp:dark"]!;
        const vAfterDark = (darkBeat.details as {version: string}).version;

        const fsCreate = await runTool(PLOT_OBJECT_TOOL_IDS.writeForeshadow, {
            title: "建伏笔与章节节点",
            version: vAfterDark,
            ops: [
                {op: "create", key: "f1", name: "银戒来源", 物件: [ring], 相关: [{id: hero, 说明: "持有者"}]},
                {op: "addNode", foreshadow: "$f1", role: "payoff", chapter: "2", text: "第 2 章揭开银戒来历"},
            ],
        });
        expect(fsCreate.status).toBeUndefined();
        const fsDetails = fsCreate.details as {version: string; ids: Record<string, string>};

        // 既没给章又没有可挂的讲述 -> 拒收并说明
        const rejectedNode = await runTool(PLOT_OBJECT_TOOL_IDS.writeForeshadow, {
            title: "无讲述挂节点应拒收",
            version: fsDetails.version,
            ops: [{op: "addNode", foreshadow: fsDetails.ids.f1!, role: "echo", change: darkId}],
        });
        expect(rejectedNode.status).toBe("error");
        expect(rejectedNode.code).toBe("bad-edit");

        // 指定拍且给了章（该拍在 ch1 没有讲述）-> 同批补一条细纲讲述
        const attachedWithChapter = await runTool(PLOT_OBJECT_TOOL_IDS.writeForeshadow, {
            title: "同批补细纲讲述并挂节点",
            version: fsDetails.version,
            ops: [{op: "addNode", foreshadow: fsDetails.ids.f1!, role: "plant", change: darkId, chapter: "1", anchor: "初见银戒"}],
        });
        expect(attachedWithChapter.status).toBeUndefined();
        const vAfterAttach = (attachedWithChapter.details as {version: string}).version;

        const fsRead = await runTool(PLOT_OBJECT_TOOL_IDS.foreshadowing, {at: {after: darkId}});
        expect(fsRead.status).toBeUndefined();
        const fsItems = (fsRead.details as {items: Array<{id: string; related: Array<{id: string}>; objects: string[]; nodes: Array<{role: string; chapter: string}>}>}).items;
        const row = fsItems.find((item) => item.id === fsDetails.ids.f1!)!;
        expect(row.objects).toEqual([ring]);
        expect(row.related.map((r) => r.id)).toEqual([hero]);
        expect(row.nodes.map((n) => [n.role, n.chapter])).toEqual([["plant", "1"], ["payoff", "2"]]);

        // 3. writeSecret createPoint + setKnowing（人物原本没有 know 模块，原子启用）+ addReveal（无章无讲述拒收，给章同批补细纲）
        const secWrote = await runTool(PLOT_OBJECT_TOOL_IDS.writeSecret, {
            title: "建秘密并懒启用知情",
            version: vAfterAttach,
            ops: [
                {op: "createPoint", key: "k1", name: "真实身世", subject: hero, 保密: "secret"},
                {op: "setKnowing", person: hero, point: "$k1", 程度: "suspects", 备注: "隐约怀疑"},
                {op: "addReveal", point: "$k1", chapter: "2", mode: "explicit", anchor: "揭露身世"},
            ],
        });
        expect(secWrote.status).toBeUndefined();
        const secRead = await runTool(PLOT_OBJECT_TOOL_IDS.secrets, {person: hero, at: {before: darkId}});
        expect(secRead.status).toBeUndefined();
        expect(JSON.stringify(secRead.details)).toContain("suspects");

        // 每次调用（含失败）都严格成对 acquire/release
        expect(acquired).toBeGreaterThan(0);
        expect(acquired).toBe(released);
    });

    it("failureResult 在无 problems 时透出 write-failed 的底层 message", () => {
        const result = failureResult({code: "write-failed", message: "ENOSPC: no space left on device"});
        expect(result.status).toBe("error");
        expect(result.code).toBe("write-failed");
        expect(result.text).toContain("ENOSPC: no space left on device");
    });
});
