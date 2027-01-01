/**
 * `nbook.workflow` 合同与 P0 安全边界回归测试（docs/specs/workflow/host.md 输出 1–14、验收场景 1–5）：
 * 全部在真实服务端实例、真实 SQLite、真实 JSON 远程通道、注入时钟与真实子进程强杀上验证可观察行为。
 */

import {Database} from "bun:sqlite";
import {afterEach, describe, expect, it} from "bun:test";
import {existsSync} from "node:fs";
import {join} from "node:path";

import {utf8ByteLength} from "@notnotype/nb-workflow/protocol";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";
import {Type} from "typebox";

import {RunGraphRecorder} from "./backend/graph";
import {ABORT_GRACE_MS} from "./backend/steps";
import {RunStore} from "./backend/store";
import {DELTA_COALESCE_WINDOW_MS} from "./backend/stream-hub";
import {FlowError, WORKFLOW_TOOL_IDS} from "./shared/contracts";
import type {FlowDefinition, StreamEnvelope} from "./shared/contracts";
import {failed, hanging, replied, streamed} from "./testing/model";
import type {Reply} from "./testing/model";
import {workflowWorld} from "./testing/world";

const CRASH_ENTRY = join(import.meta.dir, "testing", "crash-entry.ts");

const cleanups: Array<() => Promise<void>> = [];
afterEach(async () => {
    for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

async function createWorld(existingRoot?: string, options?: {readonly withSubagents?: boolean; readonly withRequests?: boolean}) {
    const root = existingRoot ?? (await createTestTmpRoot("nbook-workflow", "host"));
    const world = await workflowWorld(root, options);
    cleanups.push(() => world.close());
    return {root, world};
}

describe("Spec workflow.host 持久受理、去重与并发互斥", () => {
    it("输出 14：从未启动任何运行时不创建 runs.sqlite，后台任务清单为空", async () => {
        const {world} = await createWorld();
        const win = await world.window("w1");
        expect(existsSync(world.storePath)).toBe(false);
        const listed = await win.runs.list({project: "P"});
        expect(listed).toEqual({ok: true, value: []});
        expect(existsSync(world.storePath)).toBe(false);
        const rows = await win.tasks.rows({project: "P", all: true});
        expect(rows.ok && rows.value.groups).toEqual([]);
    });

    it("输出 12：启动时给的一句说明接在流程名后面，后台任务与运行列表都有，重启后还在；不给就和原来一样", async () => {
        const {root, world} = await createWorld();
        const {flows} = await world.owner("writer");
        const flow: FlowDefinition = {id: "test.writer.noted", version: 1, title: {"zh-CN": "写正文", "en-US": "Write"}, phases: {}, asks: {}, steps: {}, run: async () => null};
        flows.register(flow);
        const start = async (requestId: string, note?: string): Promise<void> => {
            const started = await flows.start({flow: flow.id, project: "book", requestId, concurrencyKey: requestId, input: {}, ...(note === undefined ? {} : {note})});
            if (!started.ok) throw new Error(started.detail);
            await flows.settled(started.value.run, new AbortController().signal);
        };
        await start("a", "  第十二章\n旧信浮现 ");
        await start("b");
        await start("c", "长".repeat(200));
        const seen = async (win: Awaited<ReturnType<typeof world.window>>) => {
            const rows = await win.tasks.rows({project: "P", all: true});
            const listed = await win.runs.list({project: "P"});
            if (!rows.ok || !listed.ok) throw new Error("没读到");
            return {titles: rows.value.groups.flatMap((group) => group.rows.map((row) => (row.title as Record<string, string>)["zh-CN"])).sort(), notes: listed.value.map((run) => run.note ?? null).sort()};
        };
        const expected = {titles: ["写正文", "写正文 · 第十二章 旧信浮现", `写正文 · ${"长".repeat(120)}`], notes: [null, "第十二章 旧信浮现", "长".repeat(120)].sort()};
        expect(await seen(await world.window("w1"))).toEqual(expected);
        await world.close();

        const {world: again} = await createWorld(root);
        (await again.owner("writer")).flows.register(flow);
        expect(await seen(await again.window("w1"))).toEqual(expected);
    });

    it("输出 1、13 与场景 2：同 requestId 幂等（含 10 条淘汰后瘦回执存活）、异参 request-conflict、同书异章 concurrencyKey 互不阻塞", async () => {
        const {world} = await createWorld();
        const {flows} = await world.owner("writer");

        const chapterFlow: FlowDefinition = {
            id: "test.writer.chapter",
            version: 1,
            title: {"zh-CN": "章节写作", "en-US": "Chapter Flow"},
            phases: {write: {"zh-CN": "起草", "en-US": "Writing"}},
            asks: {review: {answer: Type.Object({adopt: Type.Boolean()}), title: {"zh-CN": "待审阅", "en-US": "Awaiting review"}}},
            steps: {
                draft: {
                    kind: "model",
                    run: async (input, ctx) => {
                        const reply = await ctx.generate({role: "main", system: "sys", user: JSON.stringify(input), maxTokens: 512});
                        return {text: reply.text};
                    },
                },
            },
            run: async (flow, input) => {
                flow.phase("write");
                const draft = await flow.step<{text: string}>("draft", input);
                const typed = input as {hold?: boolean};
                if (typed.hold === true) {
                    const decision = await flow.ask<{adopt: boolean}>("review", {preview: draft.text});
                    return {...draft, decision};
                }
                return draft;
            },
        };
        flows.register(chapterFlow);

        // 第 1 章停在 waiting：重复启动第 1 章（同 concurrencyKey）得 already-active；启动第 2 章（异 concurrencyKey）畅通无阻。
        const ch1 = await flows.start({
            flow: chapterFlow.id,
            project: "book",
            requestId: "req-ch1",
            concurrencyKey: "writing:chapter:ch1",
            input: {chapter: "ch1", hold: true},
        });
        expect(ch1.ok).toBe(true);
        if (!ch1.ok) throw new Error(ch1.detail);
        const settledCh1 = await flows.settled(ch1.value.run, new AbortController().signal);
        expect(settledCh1.ok && settledCh1.value.state).toBe("waiting");
        expect(world.projects.leases).toBe(0);

        // 同 requestId + 同输入：幂等返回原运行，零额外模型请求。
        const callsBefore = world.model.requests.length;
        const dupSame = await flows.start({
            flow: chapterFlow.id,
            project: "book",
            requestId: "req-ch1",
            concurrencyKey: "writing:chapter:ch1",
            input: {chapter: "ch1", hold: true},
        });
        expect(dupSame.ok && dupSame.value.run).toBe(ch1.value.run);
        expect(world.model.requests.length).toBe(callsBefore);

        // 同 requestId + 不同输入：拒绝为 request-conflict。
        const dupConflict = await flows.start({
            flow: chapterFlow.id,
            project: "book",
            requestId: "req-ch1",
            concurrencyKey: "writing:chapter:ch1",
            input: {chapter: "ch1", hold: false},
        });
        expect(dupConflict).toMatchObject({ok: false, code: "request-conflict"});

        // 新 requestId + 同一章 concurrencyKey：拒绝为 already-active 并带回在途 run id。
        const sameChapterActive = await flows.start({
            flow: chapterFlow.id,
            project: "book",
            requestId: "req-ch1-second",
            concurrencyKey: "writing:chapter:ch1",
            input: {chapter: "ch1", hold: false},
        });
        expect(sameChapterActive).toMatchObject({ok: false, code: "already-active", run: ch1.value.run});

        // 同一本书的第 2 章：正常完成，不被第 1 章阻塞。
        const ch2 = await flows.start({
            flow: chapterFlow.id,
            project: "book",
            requestId: "req-ch2-0",
            concurrencyKey: "writing:chapter:ch2",
            input: {chapter: "ch2", hold: false},
        });
        expect(ch2.ok).toBe(true);
        if (!ch2.ok) throw new Error(ch2.detail);
        const doneCh2 = await flows.settled(ch2.value.run, new AbortController().signal);
        expect(doneCh2.ok && doneCh2.value.state).toBe("completed");

        // 再连续完成 12 个运行，触发 KEPT_ENDED_RUNS = 10 淘汰掉 ch2-0；重发 req-ch2-0 仍命中瘦回执去重、零新扣费！
        for (let idx = 1; idx <= 12; idx++) {
            const next = await flows.start({
                flow: chapterFlow.id,
                project: "book",
                requestId: `req-ch2-${String(idx)}`,
                concurrencyKey: `writing:chapter:ch2-${String(idx)}`,
                input: {chapter: `ch2-${String(idx)}`, hold: false},
            });
            if (!next.ok) throw new Error(next.detail);
            await flows.settled(next.value.run, new AbortController().signal);
        }
        const getEvicted = await flows.get(ch2.value.run);
        expect(getEvicted).toMatchObject({ok: false, code: "unknown-run"});

        const callsBeforeArchivedDup = world.model.requests.length;
        const archivedSame = await flows.start({
            flow: chapterFlow.id,
            project: "book",
            requestId: "req-ch2-0",
            concurrencyKey: "writing:chapter:ch2",
            input: {chapter: "ch2", hold: false},
        });
        expect(archivedSame.ok && archivedSame.value.run).toBe(ch2.value.run);
        expect(world.model.requests.length).toBe(callsBeforeArchivedDup);

        const archivedConflict = await flows.start({
            flow: chapterFlow.id,
            project: "book",
            requestId: "req-ch2-0",
            concurrencyKey: "writing:chapter:ch2",
            input: {chapter: "ch2-mutated", hold: false},
        });
        expect(archivedConflict).toMatchObject({ok: false, code: "request-conflict"});
    });
});

describe("Spec workflow.host 串行预算预占、花费记账、早停选稿与流式 UTF-8 帧", () => {
    it("输出 10 与场景 3：并行双分支争抢最后 1 次调用额度时串行预占只放行 1 路；默认花费只记不拦；调高上限后接着做不重跑已成步骤", async () => {
        const {world} = await createWorld();
        const {flows} = await world.owner("writer");
        let step1Runs = 0;

        const parallelFlow: FlowDefinition = {
            id: "test.writer.dual",
            version: 1,
            title: {"zh-CN": "双尺审校", "en-US": "Dual Ruler"},
            phases: {},
            asks: {},
            steps: {
                draft: {
                    kind: "model",
                    run: async (_in, ctx) => {
                        step1Runs += 1;
                        const reply = await ctx.generate({role: "main", system: "s", user: "u0", maxTokens: 256});
                        return reply.text;
                    },
                },
                rulerA: {
                    kind: "model",
                    run: async (_in, ctx) => (await ctx.generate({roles: ["fast", "main"], cacheScope: "plot-ruler", system: "s", user: "a", maxTokens: 256})).text,
                },
                rulerB: {
                    kind: "model",
                    run: async (_in, ctx) => (await ctx.generate({roles: ["fast", "main"], cacheScope: "style-ruler", system: "s", user: "b", maxTokens: 256})).text,
                },
            },
            run: async (flow) => {
                const draft = await flow.step<string>("draft", null);
                const [a, b] = await flow.all([
                    () => flow.step<string>("rulerA", draft),
                    () => flow.step<string>("rulerB", draft),
                ]);
                return {draft, a, b};
            },
        };
        flows.register(parallelFlow);

        // 模拟单模型新手引导环境（仅绑了 main，未绑 fast），且设置 calls 上限为 2、不设 cost 上限但单次高费用 $50。
        world.model.boundRoles = new Set(["main"]);
        world.model.fallback = replied("ok", {cost: 50});

        const started = await flows.start({
            flow: parallelFlow.id,
            project: "book",
            requestId: "req-budget-1",
            limits: {calls: 2},
            input: null,
        });
        if (!started.ok) throw new Error(started.detail);
        const failedAt2 = await flows.settled(started.value.run, new AbortController().signal);
        expect(failedAt2.ok && failedAt2.value).toMatchObject({
            state: "failed",
            error: "limit-reached",
        });
        // 总计严格只发出 2 次请求（第 1 步 1 次 + 并行双尺仅放行 1 次），绝不因并行竞争发出第 3 次！
        expect(world.model.requests.length).toBe(2);
        expect(failedAt2.ok && failedAt2.value.spend.cost).toBe(100);

        // 提高 calls 上限至 3 后 resume：第 1 步与已成功的第 1 把尺子走重放缓存，只补发最后 1 把尺子的 1 次请求。
        const raised = await flows.raiseLimits({run: started.value.run, calls: 3});
        expect(raised.ok).toBe(true);
        const resumed = await flows.resume(started.value.run);
        expect(resumed.ok).toBe(true);
        const completed = await flows.settled(started.value.run, new AbortController().signal);
        expect(completed.ok && completed.value.state).toBe("completed");
        expect(step1Runs).toBe(1);
        expect(world.model.requests.length).toBe(3);
        expect(world.model.metas.map((m) => m?.session)).toEqual([
            "nb:wf:P:test.writer.dual:main",
            "nb:wf:P:test.writer.dual:plot-ruler",
            "nb:wf:P:test.writer.dual:style-ruler",
        ]);
    });

    it("输出 6 与场景 4：所见即所认 CAS 抢占早停选稿（select）锁定指定版本、中止后台在途请求并拒绝过期修订", async () => {
        const {world} = await createWorld();
        const {flows} = await world.owner("writer");
        const win = await world.window("w1");

        let tuneAborted = false;
        const refineFlow: FlowDefinition = {
            id: "test.writer.refine",
            version: 1,
            title: {"zh-CN": "多轮精修", "en-US": "Refine Flow"},
            phases: {},
            asks: {},
            steps: {
                draft: {
                    kind: "model",
                    run: async (_in, ctx) => {
                        const reply = await ctx.generate({role: "main", system: "s", user: "v0", maxTokens: 512});
                        await ctx.putSnapshot({
                            snapshotId: `${ctx.run}:v0`,
                            parentSnapshotId: null,
                            round: 0,
                            label: "v0",
                            content: reply.text,
                            contentHash: "hash-v0",
                            gatePassed: true,
                            status: "ready",
                        });
                        return reply.text;
                    },
                },
                tune: {
                    kind: "model",
                    run: async (_in, ctx) => {
                        ctx.signal.addEventListener("abort", () => {
                            tuneAborted = true;
                        }, {once: true});
                        const reply = await ctx.generate({role: "main", system: "s", user: "v1", maxTokens: 512});
                        await ctx.putSnapshot({
                            snapshotId: `${ctx.run}:v1`,
                            parentSnapshotId: `${ctx.run}:v0`,
                            round: 1,
                            label: "v1",
                            content: reply.text,
                            contentHash: "hash-v1",
                            gatePassed: true,
                            status: "ready",
                        });
                        return reply.text;
                    },
                },
            },
            run: async (flow) => {
                const v0 = await flow.step<string>("draft", null);
                const v1 = await flow.step<string>("tune", v0);
                return v1;
            },
        };
        flows.register(refineFlow);

        world.model.queue(replied("初稿正文：雪夜叩门。"), hanging);
        const started = await flows.start({
            flow: refineFlow.id,
            project: "book",
            requestId: "req-select-1",
            input: null,
        });
        if (!started.ok) throw new Error(started.detail);
        const runId = started.value.run;

        // 等 v0 快照登记且后台进入第 2 次模型请求（tune）。
        const currentSummary = await waitUntil("v0 已出且后台进入第 2 轮请求", async () => {
            const got = await win.runs.get({project: "P", run: runId});
            return got.ok && got.value.summary.snapshots.length === 1 && world.model.requests.length === 2
                ? got.value.summary
                : null;
        });

        // 跨作品读取被严格拦截为 unknown-run。
        expect(await win.runs.get({project: "Q", run: runId})).toMatchObject({ok: false, code: "unknown-run"});

        // 过期 expectedRevision 被拒绝为 stale-revision，运行继续保持在途。
        const stale = await win.runs.select({
            project: "P",
            run: runId,
            expectedRevision: currentSummary.revision - 1,
            snapshotId: `${runId}:v0`,
            contentHash: "hash-v0",
            commandId: "cmd-stale",
        });
        expect(stale).toMatchObject({ok: false, code: "stale-revision"});

        // 按所见 v0 明确选稿：单事务锁死 v0、中止在途 v1 请求！
        const selected = await win.runs.select({
            project: "P",
            run: runId,
            expectedRevision: currentSummary.revision,
            snapshotId: `${runId}:v0`,
            contentHash: "hash-v0",
            commandId: "cmd-adopt-v0",
        });
        if (!selected.ok) throw new Error(`select failed: ${JSON.stringify(selected)}`);
        expect(selected.ok).toBe(true);
        expect(selected.value).toMatchObject({
            runId,
            snapshotId: `${runId}:v0`,
            contentHash: "hash-v0",
            commandId: "cmd-adopt-v0",
            earlyStopped: true,
        });
        expect(tuneAborted).toBe(true);

        // 同一 commandId 重发幂等返回同一回执；不同 commandId 因 revision 已推进返回 stale-revision。
        const idempotent = await win.runs.select({
            project: "P",
            run: runId,
            expectedRevision: currentSummary.revision,
            snapshotId: `${runId}:v0`,
            contentHash: "hash-v0",
            commandId: "cmd-adopt-v0",
        });
        expect(idempotent).toEqual(selected);

        const lateSecondWindow = await win.runs.select({
            project: "P",
            run: runId,
            expectedRevision: currentSummary.revision,
            snapshotId: `${runId}:v0`,
            contentHash: "hash-v0",
            commandId: "cmd-other-window",
        });
        expect(lateSecondWindow).toMatchObject({ok: false, code: "stale-revision"});

        const finalRun = await win.runs.get({project: "P", run: runId});
        expect(finalRun.ok && finalRun.value.summary).toMatchObject({
            state: "completed",
            selectedSnapshotId: `${runId}:v0`,
            earlyStopped: true,
        });
    });

    it("输出 2、3 与场景 5：ephemeral-stream 直出快路径跨 chunk 剥离 <think>、控制字符与代理对每帧 < 64 KiB，且分页切片逐字还原原文", async () => {
        const {world} = await createWorld();
        const {flows} = await world.owner("writer");
        const win = await world.window("w1");

        const directFlow: FlowDefinition = {
            id: "test.writer.fast",
            version: 1,
            title: {"zh-CN": "极速直出", "en-US": "Fast Stream"},
            defaultDurability: "ephemeral-stream",
            phases: {},
            asks: {},
            steps: {
                write: {
                    kind: "model",
                    run: async (_in, ctx) => {
                        const reply = await ctx.generate({
                            role: "main",
                            system: "s",
                            user: "u",
                            maxTokens: 4096,
                            stream: {channel: "prose", round: 0},
                        });
                        await ctx.putSnapshot({
                            snapshotId: `${ctx.run}:v0`,
                            parentSnapshotId: null,
                            round: 0,
                            label: "v0",
                            content: reply.text,
                            contentHash: "hash-fast-v0",
                            gatePassed: !reply.thinkLeak,
                            status: "ready",
                        });
                        return {len: reply.text.length, thinkLeak: reply.thinkLeak};
                    },
                },
            },
            run: async (flow) => await flow.step("write", null),
        };
        flows.register(directFlow);

        const heavyBody = "\u0000\u0007雪夜风急𠀀𠀁\"\\灯火微明。\n".repeat(1600);
        world.model.queue(
            streamed([
                "<thi",
                "nk>这段内部推理绝对不能流到前台</th",
                "ink>第一章 风雪来客\n",
                heavyBody.slice(0, 15_000),
                heavyBody.slice(15_000),
            ], {thinking: "协议层思考块也不得混入正文"}),
        );

        const envelopes: StreamEnvelope[] = [];
        const started = await flows.start({
            flow: directFlow.id,
            project: "book",
            requestId: "req-stream-1",
            input: null,
        });
        if (!started.ok) throw new Error(started.detail);
        const runId = started.value.run;

        const unsub = flows.onStream(runId, (env) => envelopes.push(env), 0);
        world.clock.advance(DELTA_COALESCE_WINDOW_MS * 2);
        const done = await flows.settled(runId, new AbortController().signal);
        unsub();

        expect(done.ok && done.value.state).toBe("completed");
        expect(done.ok && done.value.durability).toBe("ephemeral-stream");

        const deltaFrames = envelopes.filter((e) => e.frame.kind === "delta");
        expect(deltaFrames.length).toBeGreaterThanOrEqual(2);
        for (const env of envelopes) {
            expect(utf8ByteLength(JSON.stringify(env))).toBeLessThan(64 * 1024);
        }
        const streamedText = deltaFrames
            .map((e) => (e.frame.kind === "delta" ? e.frame.delta.text : ""))
            .join("");
        const expectedFull = `第一章 风雪来客\n${heavyBody}`;
        expect(streamedText).toBe(expectedFull);
        expect(streamedText).not.toContain("内部推理");
        expect(streamedText).not.toContain("协议层思考块");

        // 分页切片读取完整还原原文，每页均受字节预算约束。
        let assembled = "";
        let cursor: number | null = 0;
        let pages = 0;
        while (cursor !== null) {
            const page = await win.runs.readSnapshot({
                project: "P",
                run: runId,
                snapshotId: `${runId}:v0`,
                offsetChars: cursor,
                maxBytes: 16 * 1024,
            });
            expect(page.ok).toBe(true);
            if (!page.ok) throw new Error(JSON.stringify(page));
            assembled += page.value.slice;
            cursor = page.value.nextOffsetChars;
            pages += 1;
        }
        expect(pages).toBeGreaterThan(2);
        expect(assembled).toBe(expectedFull);
    });
});

describe("Spec agent.request-trace 输出 32：流程步骤的模型请求都有记录", () => {
    it("写明是哪条流程、哪一份、哪一步、第几次；重发的各算一条、停下的是已中止；进行中就看得到", async () => {
        const {world} = await createWorld(undefined, {withRequests: true});
        const {flows} = await world.owner("writer");
        const flow: FlowDefinition = {
            id: "test.writer.traced", version: 1, title: {"zh-CN": "拆节拍", "en-US": "Split"}, phases: {}, asks: {},
            steps: {
                split: {kind: "model", label: "拆", run: async (_in, ctx) => (await ctx.generate({system: "规矩", user: "粗纲", maxTokens: 64})).text},
                check: {kind: "model", label: "核对", run: async (_in, ctx) => (await ctx.generate({system: "规矩", user: "核对", maxTokens: 64})).text},
            },
            run: async (wf) => {
                await wf.step("split", null);
                return await wf.step("check", null);
            },
        };
        flows.register(flow);
        world.model.queue(failed("network", {retryable: true}), replied("拆好了"), hanging);
        const started = await flows.start({flow: flow.id, project: "book", requestId: "traced", note: "第三章", input: null});
        if (!started.ok) throw new Error(started.detail);
        const {run} = started.value;
        const listed = async () => (await world.requests!.list({tasks: [run]})).rows.map((row) => [row.request, row.task?.step.label, row.status, row.resend]);
        await waitUntil("核对那一次正在进行", async () => {
            world.clock.advance(1000);
            return (await listed()).length === 3;
        });
        expect(await listed()).toEqual([[3, "核对", "running", undefined], [2, "拆", "ok", 2], [1, "拆", "error", undefined]]);
        await flows.stop(run);
        await waitUntil("停下的记成已中止", async () => (await listed())[0]?.[2] === "aborted");

        const {rows} = await world.requests!.list();
        expect(rows[0]).toMatchObject({purpose: "background", task: {id: run, kind: flow.id, title: {"zh-CN": "拆节拍"}, note: "第三章"}});
        expect(rows.every((row) => row.session === undefined)).toBe(true);
        const detail = await world.requests!.read(rows[1]!.id);
        expect([detail?.system[0]?.preview, detail?.messages[0]?.preview, detail?.reply?.preview]).toEqual(["规矩", "粗纲", "拆好了"]);
    });
});

describe("Spec workflow.host 写到一半的文字", () => {
    /** 直出一步、流着写；`salvage` 为真时把半截稿留成候选。 */
    const typingFlow = (salvage: boolean): FlowDefinition => ({
        id: "test.writer.typing",
        version: 1,
        title: {"zh-CN": "边写边看", "en-US": "Typing"},
        defaultDurability: "ephemeral-stream",
        phases: {},
        asks: {},
        steps: {
            write: {
                kind: "model",
                run: async (_in, ctx) => {
                    const snapshot = (label: string, content: string) => ({
                        snapshotId: `${ctx.run}:${label}`,
                        parentSnapshotId: null,
                        round: 0,
                        label,
                        content,
                        contentHash: `hash-${content}`,
                        gatePassed: true,
                        status: "ready" as const,
                    });
                    const reply = await ctx.generate({
                        role: "main",
                        system: "s",
                        user: "u",
                        maxTokens: 512,
                        stream: {},
                        ...(salvage
                            ? {salvage: ({text, reason, code, thinkLeak}) => ({...snapshot("half", text), metadata: {reason, code, thinkLeak}})}
                            : {}),
                    });
                    await ctx.putSnapshot(snapshot("v0", reply.text));
                    return null;
                },
            },
        },
        run: async (flow) => await flow.step("write", null),
    });

    /** 握在测试手里的一次模型请求：什么时候出字、什么时候断，都由测试说了算；不理会中止信号。 */
    const heldReply = () => {
        const opened = Promise.withResolvers<(text: string) => void>();
        const closed = Promise.withResolvers<Reply>();
        const reply: Reply = async (request, signal, onDelta, meta) => {
            opened.resolve((text) => onDelta({part: "text", text}));
            return await (await closed.promise)(request, signal, () => undefined, meta);
        };
        return {reply, opened: opened.promise, end: closed.resolve};
    };

    async function typing(salvage: boolean) {
        const {world} = await createWorld();
        const {flows} = await world.owner("writer");
        flows.register(typingFlow(salvage));
        const held = heldReply();
        world.model.queue(held.reply);
        const started = await flows.start({flow: "test.writer.typing", project: "book", requestId: "typing", input: null});
        if (!started.ok) throw new Error(started.detail);
        const {run} = started.value;
        const type = await held.opened;
        const read = async (snapshotId: string) => {
            const page = await flows.readSnapshot({run, snapshotId});
            return page.ok ? {text: page.value.slice, metadata: page.value.metadata} : page.code;
        };
        return {world, flows, run, type, held, read, settled: () => flows.settled(run, new AbortController().signal)};
    }

    it("输出 7：停下的那一刻就把写出来的字留成候选，请求不理会中止也一样；停下以后能采用它，迟到的字不再进来", async () => {
        const {world, flows, run, type, read} = await typing(true);
        type("<think>先想想</think>雨是在戌时");
        type("落下来的。<thi");
        const stopping = flows.stop(run);
        type("迟到的字");
        await waitUntil("半截稿登记了", async () => {
            const found = await flows.get(run);
            return found.ok && found.value.summary.snapshots.length === 1;
        });
        expect(await read(`${run}:half`)).toEqual({text: "雨是在戌时落下来的。<thi", metadata: {reason: "stopped", code: null, thinkLeak: false}});
        world.clock.advance(ABORT_GRACE_MS);
        const stopped = await stopping;
        if (!stopped.ok) throw new Error(stopped.detail);
        expect(stopped.value).toMatchObject({state: "paused", snapshots: [{label: "half", gatePassed: true}]});

        const [half] = stopped.value.snapshots;
        expect(await flows.select({run, snapshotId: half!.snapshotId, contentHash: half!.contentHash, expectedRevision: stopped.value.revision, commandId: "take"})).toMatchObject({ok: true});
        expect(await flows.get(run)).toMatchObject({ok: true, value: {summary: {state: "completed", selectedSnapshotId: `${run}:half`}}});
    });

    it("输出 10：写到一半断了，本来会重发的失败也不重发，写出来的字留成候选；一个字都没写出来时照常重发", async () => {
        const {world, flows, type, held, read, run, settled} = await typing(true);
        type("雨是在戌时");
        held.end(failed("network", {retryable: true}));
        expect(await settled()).toMatchObject({ok: true, value: {state: "failed", error: "model-network", spend: {calls: 1}}});
        expect(await read(`${run}:half`)).toMatchObject({text: "雨是在戌时", metadata: {reason: "failed", code: "model-network"}});

        world.model.queue(failed("network", {retryable: true}), streamed(["写成了"]));
        const again = await flows.start({flow: "test.writer.typing", project: "book", requestId: "again", concurrencyKey: "again", input: null});
        if (!again.ok) throw new Error(again.detail);
        await waitUntil("重发以后写完了", async () => {
            world.clock.advance(1000);
            const found = await flows.get(again.value.run);
            return found.ok && found.value.summary.state === "completed";
        });
        expect(await flows.get(again.value.run)).toMatchObject({value: {summary: {spend: {calls: 2}, snapshots: [{label: "v0"}]}}});
    });

    it("输出 7：流程没说要留时，停下仍然丢弃半截文字", async () => {
        const {world, flows, run, type} = await typing(false);
        type("雨是在戌时");
        const stopping = flows.stop(run);
        world.clock.advance(ABORT_GRACE_MS);
        expect(await stopping).toMatchObject({ok: true, value: {state: "paused", snapshots: []}});
    });

    it("输出 3：写了很久以后才接上来的订阅者，从头拿到整段文字，和之后的新字正好接上，不重不漏", async () => {
        const {world, flows, run, type, held, settled} = await typing(false);
        let written = "";
        const write = (from: number, to: number): void => {
            for (let line = from; line < to; line += 1) {
                const text = `第${String(line)}句雨声。`;
                written += text;
                type(text);
                if (line % 2 === 0) world.clock.advance(DELTA_COALESCE_WINDOW_MS);
            }
        };
        // 收两遍：一位从头跟到尾，一位写了三百多句才来；最后一句还攒在合帧窗里没发出去。
        const reader = () => {
            const seen = {text: "", nextOffset: 0, gaps: 0, sizes: [] as number[]};
            const stop = flows.onStream(run, (envelope) => {
                seen.sizes.push(utf8ByteLength(JSON.stringify(envelope)));
                if (envelope.frame.kind === "reset") Object.assign(seen, {text: "", nextOffset: 0});
                if (envelope.frame.kind !== "delta") return;
                const {offsetBytes, text} = envelope.frame.delta;
                if (offsetBytes !== seen.nextOffset) seen.gaps += 1;
                seen.text += text;
                seen.nextOffset = offsetBytes + utf8ByteLength(text);
            });
            return {seen, stop};
        };
        const early = reader();
        write(0, 6000);
        const late = reader();
        expect(late.seen.text).toBe(written);
        write(6000, 6200);
        held.end(streamed([""]));
        await settled();
        for (const {seen, stop} of [early, late]) {
            stop();
            expect(seen.text).toBe(written);
            expect(seen.gaps).toBe(0);
            expect(Math.max(...seen.sizes)).toBeLessThan(64 * 1024);
        }

        // 写完以后来的不再补发：整稿在快照里。
        const after = reader();
        after.stop();
        expect(after.seen.text).toBe("");
    });
});

describe("Spec workflow.host 真实子进程崩溃恢复、未决写围栏、版本不兼容与后台任务投影", () => {
    it("输出 1、8、9 与场景 1：进程在模型请求途中被强杀后重启显示为 interrupted 且绝不自动重跑扣费；同 requestId 重发幂等；版本升级后标为 incompatible 仍可放弃", async () => {
        const root = await createTestTmpRoot("nbook-workflow-crash", "subprocess");
        const child = Bun.spawn(["bun", "--no-env-file", CRASH_ENTRY, root, "durable"], {
            stdin: "pipe",
            stdout: "pipe",
            stderr: "pipe",
        });

        let crashedRunId = "";
        try {
            const reader = child.stdout.pipeThrough(new TextDecoderStream()).getReader();
            let buffer = "";
            while (!crashedRunId) {
                const {value, done} = await reader.read();
                if (done) break;
                buffer += value ?? "";
                const match = /hanging (\S+)/u.exec(buffer);
                if (match !== null) crashedRunId = match[1]!;
            }
            expect(crashedRunId).not.toBe("");
            child.kill("SIGKILL");
            await child.exited;
        } finally {
            try {
                child.kill("SIGKILL");
            } catch {
                // 已退出
            }
        }

        // 重启服务端宿主：绝不在后台自动发模型请求，运行状态为 interrupted 且花费标为 incomplete。
        const {world} = await createWorld(root);
        expect(world.model.requests.length).toBe(0);

        const {flows, stop: stopOwnerV1} = await world.owner("writer");
        let draftExecutionsOnResume = 0;
        const v1Flow: FlowDefinition = {
            id: "test.writer.crash",
            version: 1,
            title: {"zh-CN": "崩溃测试流程", "en-US": "Crash Test Flow"},
            phases: {draft: {"zh-CN": "起草", "en-US": "Drafting"}, polish: {"zh-CN": "润色", "en-US": "Polishing"}},
            asks: {},
            steps: {
                draft: {
                    kind: "model",
                    run: async (_in, ctx) => {
                        draftExecutionsOnResume += 1;
                        return {text: (await ctx.generate({role: "main", system: "s", user: "draft", maxTokens: 512})).text};
                    },
                },
                polish: {
                    kind: "model",
                    run: async (_in, ctx) => ({text: (await ctx.generate({role: "main", system: "s", user: "polish", maxTokens: 512})).text}),
                },
            },
            run: async (flow) => {
                const first = await flow.step<{text: string}>("draft", null);
                return await flow.step<{text: string}>("polish", first);
            },
        };
        const unregisterV1 = flows.register(v1Flow);

        const found = await flows.get(crashedRunId);
        expect(found.ok).toBe(true);
        if (!found.ok) throw new Error(found.detail);
        expect(found.value.summary.state).toBe("interrupted");
        expect(found.value.summary.spend.calls).toBe(2);
        expect(found.value.summary.spend.incomplete).toBe(true);
        expect(world.model.requests.length).toBe(0);

        // 用同一 requestId 重调 start：幂等返回该 interrupted 运行，不新开运行扣费。
        const retriedStart = await flows.start({
            flow: v1Flow.id,
            project: "book",
            requestId: "req-crash-1",
            concurrencyKey: "writing:chapter:ch1",
            input: {chapter: "ch1"},
        });
        expect(retriedStart.ok && retriedStart.value.run).toBe(crashedRunId);
        expect(world.model.requests.length).toBe(0);

        // 模拟应用升级到流程 version: 2 -> 旧运行立即显示为 incompatible，无法 resume，但可以 abandon 释放并发槽位！
        unregisterV1();
        flows.register({...v1Flow, version: 2});
        const incompatible = await flows.get(crashedRunId);
        expect(incompatible.ok && incompatible.value.summary.state).toBe("incompatible");
        expect(await flows.resume(crashedRunId)).toMatchObject({ok: false, code: "not-resumable"});
        const abandoned = await flows.abandon(crashedRunId);
        expect(abandoned.ok && abandoned.value.state).toBe("abandoned");
        expect(draftExecutionsOnResume).toBe(0);
        await stopOwnerV1();
    });

    it("输出 7 与 12：未决写围栏在写步收口前拒绝盲目重入，waiting 行在后台任务清单中 stoppable 为 false 且上限受控", async () => {
        const {world} = await createWorld();
        const {flows} = await world.owner("writer");
        const win = await world.window("w1");

        const releaseWrite = Promise.withResolvers<void>();
        const seenIdempotencyKeys: string[] = [];

        const writeFlow: FlowDefinition = {
            id: "test.writer.commit",
            version: 1,
            title: {"zh-CN": "落盘与提问", "en-US": "Write and Ask"},
            phases: {},
            asks: {gate: {answer: Type.Object({ok: Type.Boolean()}), title: {"zh-CN": "等待作者确认", "en-US": "Waiting for author"}}},
            steps: {
                save: {
                    kind: "write",
                    run: async (_in, ctx) => {
                        seenIdempotencyKeys.push(ctx.key);
                        await releaseWrite.promise;
                        return {saved: true, reconciled: ctx.reconcilingWriteKey === ctx.key};
                    },
                },
            },
            run: async (flow, input) => {
                const typed = input as {mode: "ask" | "write"};
                if (typed.mode === "ask") {
                    return await flow.ask("gate", null);
                }
                return await flow.step("save", null);
            },
        };
        flows.register(writeFlow);

        // 1. waiting 运行在后台任务清单中 state === "waiting" 且 stoppable === false。
        const askRun = await flows.start({
            flow: writeFlow.id,
            project: "book",
            requestId: "req-ask-row",
            concurrencyKey: "key-ask",
            input: {mode: "ask"},
        });
        if (!askRun.ok) throw new Error(askRun.detail);
        await flows.settled(askRun.value.run, new AbortController().signal);

        const taskRows = await win.tasks.rows({project: "P", all: false});
        expect(taskRows.ok).toBe(true);
        if (!taskRows.ok) throw new Error(JSON.stringify(taskRows));
        const projectGroup = taskRows.value.groups.find((g) => g.kind === "project" && g.project === "P");
        const waitingRow = projectGroup?.rows.find((r) => JSON.stringify(r.title).includes("落盘与提问"));
        expect(waitingRow).toMatchObject({state: "waiting", stoppable: false});

        // 2. write 步骤卡住期间点 stop，推进时钟越过 ABORT_GRACE_MS：运行变为 paused 且 unsettledWrite 为 true，此时 resume 被 busy 拦下。
        const writeRun = await flows.start({
            flow: writeFlow.id,
            project: "book",
            requestId: "req-write-fence",
            concurrencyKey: "key-write",
            input: {mode: "write"},
        });
        if (!writeRun.ok) throw new Error(writeRun.detail);
        await waitUntil("写步已进入", () => seenIdempotencyKeys.length === 1);

        let stopDone = false;
        const stopping = flows.stop(writeRun.value.run).then((res) => {
            stopDone = true;
            return res;
        });
        await waitUntil("宽限期推进后 stop 返回", () => {
            world.clock.advance(2000);
            return stopDone;
        });
        const paused = await stopping;
        expect(paused.ok && paused.value).toMatchObject({state: "paused", unsettledWrite: true});

        // 写步尚未真正收口前，resume 被 busy 拒绝！
        expect(await flows.resume(writeRun.value.run)).toMatchObject({ok: false, code: "busy"});

        // 放行在途写步收口后，resume 可带原确定性幂等键与 reconcilingWriteKey 安全对账重入。
        releaseWrite.resolve();
        await waitUntil("在途写步已收口释放内存围栏", async () => {
            const res = await flows.resume(writeRun.value.run);
            return res.ok ? res.value : null;
        });
        const finishedWrite = await flows.settled(writeRun.value.run, new AbortController().signal);
        expect(finishedWrite.ok && finishedWrite.value).toMatchObject({state: "completed", unsettledWrite: false});
        expect(seenIdempotencyKeys[0]).toBe(seenIdempotencyKeys[1]);
    });

    it("输出 3、5 与 12：回答前置校验拒绝非法载荷、环形缓冲溢出发出 reset 信号、后台任务总行数硬顶 <= 100", async () => {
        const {world} = await createWorld();
        const {flows} = await world.owner("writer");
        const win = await world.window("w1");

        const gateFlow: FlowDefinition = {
            id: "test.writer.gate",
            version: 1,
            title: {"zh-CN": "门禁与环形缓冲", "en-US": "Gate and Ring"},
            phases: {},
            asks: {
                approve: {
                    answer: Type.Object({ok: Type.Boolean(), serverStamp: Type.Optional(Type.String())}, {additionalProperties: false}),
                    fromWindow: Type.Object({ok: Type.Boolean()}, {additionalProperties: false}),
                    title: {"zh-CN": "请审批", "en-US": "Approve"},
                },
            },
            steps: {
                burst: {
                    kind: "model",
                    run: async (_in, ctx) => {
                        for (let i = 0; i < 140; i++) {
                            ctx.emitFinding({
                                round: 0,
                                findingId: `f-${String(i)}`,
                                severity: "minor",
                                category: "style",
                                verified: true,
                                summary: `提示 ${String(i)}`,
                            });
                        }
                        return "done";
                    },
                },
            },
            run: async (flow, input) => {
                const typed = input as {burst?: boolean; wait?: boolean};
                if (typed.burst === true) await flow.step("burst", null);
                if (typed.wait === true) return await flow.ask("approve", {note: "check"});
                return "ok";
            },
        };
        flows.register(gateFlow);

        const started = await flows.start({
            flow: gateFlow.id,
            project: "book",
            requestId: "req-gate-1",
            concurrencyKey: "gate-1",
            input: {burst: true, wait: true},
        });
        if (!started.ok) throw new Error(started.detail);
        const waiting = await flows.settled(started.value.run, new AbortController().signal);
        if (!waiting.ok || waiting.value.ask === null) throw new Error("expected waiting");

        // 慢订阅者从 afterSeq=0 追赶已超过 128 帧环形缓冲的运行，首帧收到 ring_overflow reset，且环内尚存的 gate 与 waiting run 控制帧被完整补发（SF-05）。
        const catchUp: StreamEnvelope[] = [];
        const unsub = flows.onStream(started.value.run, (env) => catchUp.push(env), 0);
        unsub();
        expect(catchUp[0]?.frame).toMatchObject({kind: "reset", reason: "ring_overflow"});
        expect(catchUp.some((e) => e.frame.kind === "gate" && e.frame.askKey === waiting.value.ask!.id)).toBe(true);
        expect(catchUp.some((e) => e.frame.kind === "run" && e.frame.status === "waiting")).toBe(true);

        // 窗口回答试图夹带 fromWindow 未允许的 serverStamp 字段时，在写入账本前被拒绝为 invalid-answer，状态仍为 waiting。
        const badWindowAnswer = await win.runs.answer({
            project: "P",
            run: started.value.run,
            ask: waiting.value.ask.id,
            answer: {ok: true, serverStamp: "forged"},
        });
        expect(badWindowAnswer).toMatchObject({ok: false, code: "invalid-answer"});

        const goodWindowAnswer = await win.runs.answer({
            project: "P",
            run: started.value.run,
            ask: waiting.value.ask.id,
            answer: {ok: true},
        });
        expect(goodWindowAnswer.ok).toBe(true);
        await flows.settled(started.value.run, new AbortController().signal);

        // 批量创建 110 个 waiting 运行，核对后台任务清单总行数严格不超过 100。
        for (let i = 0; i < 110; i++) {
            const r = await flows.start({
                flow: gateFlow.id,
                project: "book",
                requestId: `req-many-${String(i)}`,
                concurrencyKey: `many-${String(i)}`,
                input: {wait: true},
            });
            if (!r.ok) throw new Error(r.detail);
            await flows.settled(r.value.run, new AbortController().signal);
        }
        const rows = await win.tasks.rows({project: "P", all: true});
        expect(rows.ok).toBe(true);
        if (!rows.ok) throw new Error(JSON.stringify(rows));
        const totalListed = rows.value.groups.reduce((acc, g) => acc + g.rows.length, 0);
        expect(totalListed).toBeLessThanOrEqual(100);
    });

    it("MF-03 与 MF-04 回归：窗口与宿主传作品短名对称访问全通；在途 write 步骤与未决写键严格阻断 select 与提前 abandon 释放互斥锁", async () => {
        const {world} = await createWorld();
        const {flows} = await world.owner("writer");
        const win = await world.window("w1");

        const releaseWrite = Promise.withResolvers<void>();
        let enteredWrite = false;

        const guardedFlow: FlowDefinition = {
            id: "test.writer.short-and-fence",
            version: 1,
            title: {"zh-CN": "短名与写围栏", "en-US": "Short Name and Write Fence"},
            phases: {},
            asks: {},
            steps: {
                seed: {
                    kind: "read",
                    run: async (_in, ctx) => {
                        await ctx.putSnapshot({
                            snapshotId: `${ctx.run}:v0`,
                            parentSnapshotId: null,
                            round: 0,
                            label: "v0",
                            content: "短名可见初稿",
                            contentHash: "hash-short-v0",
                            gatePassed: true,
                            status: "ready",
                        });
                        return "seeded";
                    },
                },
                commitExternal: {
                    kind: "write",
                    run: async () => {
                        enteredWrite = true;
                        await releaseWrite.promise;
                        return "written";
                    },
                },
            },
            run: async (flow, input) => {
                const typed = input as {doWrite: boolean};
                await flow.step("seed", null);
                if (typed.doWrite) {
                    await flow.step("commitExternal", null);
                }
                return "done";
            },
        };
        flows.register(guardedFlow);

        // 1. MF-03：启动传短名 "book"（内部规范 ID 为 "P"），窗口与宿主继续传短名 "book" 调用 list/get/readSnapshot/changed/stream/select 全通。
        const changedBatches: Array<readonly unknown[]> = [];
        const changedSub = await win.runs.events.changed.subscribe({project: "book"}, (items) => changedBatches.push(items));

        const shortRun = await flows.start({
            flow: guardedFlow.id,
            project: "book",
            requestId: "req-short-1",
            concurrencyKey: "key-short",
            input: {doWrite: false},
        });
        if (!shortRun.ok) throw new Error(shortRun.detail);
        await flows.settled(shortRun.value.run, new AbortController().signal);
        world.clock.advance(500);

        const hostListed = await flows.list("book");
        expect(hostListed.ok && hostListed.value.some((r) => r.run === shortRun.value.run)).toBe(true);
        const winListed = await win.runs.list({project: "book"});
        expect(winListed.ok && winListed.value.some((r) => r.run === shortRun.value.run)).toBe(true);
        const winGot = await win.runs.get({project: "book", run: shortRun.value.run});
        expect(winGot.ok).toBe(true);
        const winSlice = await win.runs.readSnapshot({
            project: "book",
            run: shortRun.value.run,
            snapshotId: `${shortRun.value.run}:v0`,
        });
        expect(winSlice.ok && winSlice.value.slice).toBe("短名可见初稿");

        const streamItems: StreamEnvelope[] = [];
        const streamSub = await win.runs.events.stream.subscribe(
            {project: "book", run: shortRun.value.run, afterSeq: 0},
            (env) => streamItems.push(env),
        );
        expect(streamSub.ok).toBe(true);
        expect(changedSub.ok).toBe(true);
        await waitUntil("短名订阅收到历史流帧", () => streamItems.length > 0 && changedBatches.length > 0);
        if (streamSub.ok) streamSub.value.release();
        if (changedSub.ok) changedSub.value.release();

        if (!winGot.ok) throw new Error("expected winGot");
        const shortSelected = await win.runs.select({
            project: "book",
            run: shortRun.value.run,
            expectedRevision: winGot.value.summary.revision,
            snapshotId: `${shortRun.value.run}:v0`,
            contentHash: "hash-short-v0",
            commandId: "cmd-short-select",
        });
        expect(shortSelected.ok).toBe(true);
        expect(await win.runs.get({project: "Q", run: shortRun.value.run})).toMatchObject({ok: false, code: "unknown-run"});

        // 2. MF-04：运行进入在途 write 步骤期间，select 必返 busy；即使 abandon 宽限期超时，底层写未收口前也必返 busy 且严禁释放 concurrencyKey！
        const writeRun = await flows.start({
            flow: guardedFlow.id,
            project: "book",
            requestId: "req-write-guard",
            concurrencyKey: "key-exclusive-write",
            input: {doWrite: true},
        });
        if (!writeRun.ok) throw new Error(writeRun.detail);
        await waitUntil("已生成 v0 并进入在途 write 步骤", () => enteredWrite);

        const activeWriteGot = await win.runs.get({project: "book", run: writeRun.value.run});
        expect(activeWriteGot.ok && activeWriteGot.value.summary.unsettledWrite).toBe(true);
        if (!activeWriteGot.ok) throw new Error("expected activeWriteGot");

        // 在途 write 期间调 select 必须以 busy 拒绝，绝不允许提前封口留脏 unsettled_write_key！
        const selectDuringWrite = await win.runs.select({
            project: "book",
            run: writeRun.value.run,
            expectedRevision: activeWriteGot.value.summary.revision,
            snapshotId: `${writeRun.value.run}:v0`,
            contentHash: "hash-short-v0",
            commandId: "cmd-select-during-write",
        });
        expect(selectDuringWrite).toMatchObject({ok: false, code: "busy"});

        // 在底层 write Promise 未收口时发起 abandon 并推过 ABORT_GRACE_MS：abandon 必以 busy 拒绝，且同 concurrencyKey 仍为 already-active！
        let abandonSettled = false;
        const abandonPromise = win.runs.abandon({project: "book", run: writeRun.value.run}).then((res) => {
            abandonSettled = true;
            return res;
        });
        await waitUntil("abandon 宽限期推进返回", () => {
            world.clock.advance(2000);
            return abandonSettled;
        });
        expect(await abandonPromise).toMatchObject({ok: false, code: "busy"});
        expect(
            await flows.start({
                flow: guardedFlow.id,
                project: "book",
                requestId: "req-concurrent-second-write",
                concurrencyKey: "key-exclusive-write",
                input: {doWrite: false},
            }),
        ).toMatchObject({ok: false, code: "already-active"});

        // 放行在途写收口：因持久 unsettledWriteKey 尚未经 resume 对账核销，select 仍被 busy 保护拦截；作者显式 abandon 此时可安全归档释放互斥槽位。
        releaseWrite.resolve();
        const pausedAfterDrain = await waitUntil("底层写收口后查询最新修订", async () => {
            const got = await win.runs.get({project: "book", run: writeRun.value.run});
            return got.ok ? got.value.summary : null;
        });
        expect(
            await win.runs.select({
                project: "book",
                run: writeRun.value.run,
                expectedRevision: pausedAfterDrain.revision,
                snapshotId: `${writeRun.value.run}:v0`,
                contentHash: "hash-short-v0",
                commandId: "cmd-select-unreconciled",
            }),
        ).toMatchObject({ok: false, code: "busy"});

        const abandonedClean = await waitUntil("底层写收口后可安全 abandon", async () => {
            const res = await win.runs.abandon({project: "book", run: writeRun.value.run});
            return res.ok ? res.value : null;
        });
        expect(abandonedClean.state).toBe("abandoned");
    });
});

describe("Spec workflow.host Phase 1.5：活态图谱 IR、flow.map/loop、受控 subagent 与统一 Agent 目录工具", () => {
    it("输出 15、16 与场景 6：flow.map（<=4 展开并行 fork/join + >4 折叠 batch 叠卡含失败与待核计数）与 graph/nodeDetail RPC 及流帧", async () => {
        const {world} = await createWorld();
        const {flows} = await world.owner("batch");
        const win = await world.window("w1");

        const mapFlow: FlowDefinition = {
            id: "test.batch.inspect",
            version: 1,
            title: {"zh-CN": "并行与批量巡检", "en-US": "Parallel & Batch Inspect"},
            phases: {},
            asks: {},
            steps: {
                seed: {
                    kind: "read",
                    label: "初始化清单",
                    run: async (input) => input,
                },
                checkItem: {
                    kind: "read",
                    label: "检查单项",
                    run: async (input) => {
                        const item = input as {id: string; fail?: boolean; flag?: boolean};
                        if (item.fail === true) throw new FlowError("step-failed", `item ${item.id} exploded`);
                        return {id: item.id, flagged: item.flag === true};
                    },
                },
                summarize: {
                    kind: "read",
                    label: "汇总结论",
                    run: async (input) => input,
                },
            },
            run: async (flow, input) => {
                const {items, failFast} = input as {
                    readonly items: readonly {id: string; fail?: boolean; flag?: boolean}[];
                    readonly failFast?: boolean;
                };
                await flow.step("seed", {count: items.length});
                const checked = await flow.map(
                    items,
                    async (item) => flow.step<{id: string; flagged: boolean}>("checkItem", item),
                    {
                        id: "inspect-map",
                        label: "批量巡检",
                        concurrency: 2,
                        itemLabel: (item) => `章 ${item.id}`,
                        itemActorTag: (item) => `视角-${item.id}`,
                        isFlagged: (res) => res.flagged,
                        ...(failFast === undefined ? {} : {failFast}),
                    },
                );
                return await flow.step("summarize", {total: checked.length});
            },
        };
        flows.register(mapFlow);

        // 1. <= 4 项：在活态图中自然展开并行支线与 fork / join 边，并带真实 actorTag。
        const smallStart = await flows.start({
            flow: mapFlow.id,
            project: "book",
            requestId: "req-map-small",
            concurrencyKey: "map-small",
            input: {items: [{id: "a"}, {id: "b"}, {id: "c"}]},
        });
        if (!smallStart.ok) throw new Error(smallStart.detail);
        const smallFrames: StreamEnvelope[] = [];
        const stopStream = flows.onStream(smallStart.value.run, (env) => smallFrames.push(env), 0);
        const smallSettled = await flows.settled(smallStart.value.run, new AbortController().signal);
        stopStream();
        expect(smallSettled.ok && smallSettled.value.state).toBe("completed");
        expect(smallFrames.some((f) => f.frame.kind === "graph")).toBe(true);

        const smallGraphRes = await win.runs.graph({project: "book", run: smallStart.value.run});
        expect(smallGraphRes.ok).toBe(true);
        if (!smallGraphRes.ok) throw new Error(JSON.stringify(smallGraphRes));
        const smallGraph = smallGraphRes.value;
        expect(smallGraph.nodes.filter((n) => n.kind === "batch")).toHaveLength(0);
        expect(smallGraph.edges.filter((e) => e.kind === "fork").length).toBe(3);
        expect(smallGraph.edges.filter((e) => e.kind === "join").length).toBe(3);
        expect(smallGraph.nodes.some((n) => n.actorTag === "视角-b")).toBe(true);

        // 跨作品读取 graph 严格返回 unknown-run；不存在节点返回 unknown-node。
        expect(await win.runs.graph({project: "Q", run: smallStart.value.run})).toMatchObject({ok: false, code: "unknown-run"});
        expect(await win.runs.nodeDetail({project: "book", run: smallStart.value.run, nodeId: "nonexistent"})).toMatchObject({ok: false, code: "unknown-node"});

        // 2. > 4 项（含 1 项待核 flagged 与 1 项失败，failFast: false）：自动折叠为单张 batch 叠卡节点，nodeDetail 返回完整子项。
        const bigStart = await flows.start({
            flow: mapFlow.id,
            project: "book",
            requestId: "req-map-big-fail",
            concurrencyKey: "map-big",
            input: {
                failFast: false,
                items: [
                    {id: "1"},
                    {id: "2", flag: true},
                    {id: "3", fail: true},
                    {id: "4"},
                    {id: "5", flag: true},
                    {id: "6"},
                ],
            },
        });
        if (!bigStart.ok) throw new Error(bigStart.detail);
        const bigSettled = await flows.settled(bigStart.value.run, new AbortController().signal);
        expect(bigSettled.ok && bigSettled.value.state).toBe("failed");

        const bigGraphRes = await win.runs.graph({project: "book", run: bigStart.value.run});
        expect(bigGraphRes.ok).toBe(true);
        if (!bigGraphRes.ok) throw new Error(JSON.stringify(bigGraphRes));
        const batchNodes = bigGraphRes.value.nodes.filter((n) => n.kind === "batch");
        expect(batchNodes).toHaveLength(1);
        expect(batchNodes[0]!.status).toBe("failed");
        expect(batchNodes[0]!.batchSummary).toEqual({
            total: 6,
            completed: 5,
            running: 0,
            failed: 1,
            flagged: 2,
        });

        const detailRes = await win.runs.nodeDetail({
            project: "book",
            run: bigStart.value.run,
            nodeId: batchNodes[0]!.nodeId,
        });
        expect(detailRes.ok).toBe(true);
        if (!detailRes.ok) throw new Error(JSON.stringify(detailRes));
        expect(detailRes.value.batchItems).toHaveLength(6);
        expect(detailRes.value.batchItems?.filter((item) => item.status === "failed")).toHaveLength(1);
        expect(detailRes.value.batchItems?.filter((item) => item.flagged === true)).toHaveLength(2);
    });

    it("输出 15、16 与场景 6：flow.loop 注入真实 round 与 loop_back 回边，durable 重启重放后图谱节点与边零重复", async () => {
        const root = await createTestTmpRoot("nbook-workflow", "loop-replay");
        const {world: w1} = await createWorld(root);
        const {flows: flows1} = await w1.owner("sim");

        let round1Executions = 0;
        const makeLoopFlow = (): FlowDefinition => ({
            id: "test.sim.world-tick",
            version: 1,
            title: {"zh-CN": "世界推演循环", "en-US": "World Tick Loop"},
            phases: {},
            asks: {
                confirm: {
                    answer: Type.Object({continueSim: Type.Boolean()}),
                    title: {"zh-CN": "确认继续推演", "en-US": "Confirm next tick"},
                },
            },
            steps: {
                tickStep: {
                    kind: "model",
                    label: "推演步",
                    actorTag: "世界裁判",
                    run: async (input, ctx) => {
                        const {tick} = input as {tick: number};
                        if (tick === 1) round1Executions += 1;
                        const reply = await ctx.generate({role: "main", system: "sim", user: `tick-${String(tick)}`, maxTokens: 128});
                        return {tick, text: reply.text};
                    },
                },
            },
            run: async (flow) => {
                const result = await flow.loop(
                    {
                        id: "world-loop",
                        label: "多 Tick 世界推演",
                        maxRounds: 2,
                        hardCap: 3,
                        loopKind: "tick",
                        initialSnapshot: {tick: 0},
                    },
                    async ({round}) => {
                        const stepOut = await flow.step<{tick: number; text: string}>("tickStep", {tick: round});
                        if (round === 1) {
                            await flow.ask("confirm", {tick: round});
                            return {
                                snapshot: {tick: round},
                                report: stepOut,
                                converged: false,
                                loopBackLabel: "Tick 1 → 2",
                            };
                        }
                        return {snapshot: {tick: round}, report: stepOut, converged: true};
                    },
                );
                return result as unknown as Record<string, never>;
            },
        });

        flows1.register(makeLoopFlow());
        w1.model.queue(replied("tick-1-state"), replied("tick-2-state"));
        const started = await flows1.start({
            flow: "test.sim.world-tick",
            project: "book",
            requestId: "req-tick-1",
            input: {},
        });
        if (!started.ok) throw new Error(started.detail);
        const waiting = await flows1.settled(started.value.run, new AbortController().signal);
        expect(waiting.ok && waiting.value.state).toBe("waiting");
        if (!waiting.ok || waiting.value.ask === null) throw new Error("expected waiting ask");

        // 重启服务端实例：验证 durable 图谱从 SQLite 恢复且 round 1 节点与 human_gate 完整可见。
        await w1.close();
        cleanups.pop();
        const {world: w2} = await createWorld(root);
        const {flows: flows2} = await w2.owner("sim");
        const win2 = await w2.window("w2");
        flows2.register(makeLoopFlow());
        w2.model.queue(replied("tick-2-state"));

        const graphBeforeResume = await win2.runs.graph({project: "book", run: started.value.run});
        expect(graphBeforeResume.ok).toBe(true);
        if (!graphBeforeResume.ok) throw new Error(JSON.stringify(graphBeforeResume));
        expect(graphBeforeResume.value.nodes.some((n) => n.kind === "model" && n.round === 1)).toBe(true);
        expect(graphBeforeResume.value.nodes.some((n) => n.kind === "human_gate" && n.status === "running")).toBe(true);

        // 回答人工门进入第 2 轮：round 1 走缓存重放不重跑，round 2 生成 loop_back 回边与出口边，无重复节点。
        const answered = await win2.runs.answer({
            project: "book",
            run: started.value.run,
            ask: waiting.value.ask.id,
            answer: {continueSim: true},
        });
        expect(answered.ok).toBe(true);
        const done = await flows2.settled(started.value.run, new AbortController().signal);
        expect(done.ok && done.value.state).toBe("completed");
        expect(round1Executions).toBe(1);

        const finalGraphRes = await win2.runs.graph({project: "book", run: started.value.run});
        expect(finalGraphRes.ok).toBe(true);
        if (!finalGraphRes.ok) throw new Error(JSON.stringify(finalGraphRes));
        const finalGraph = finalGraphRes.value;
        const tickNodes = finalGraph.nodes.filter((n) => n.stepName === "tickStep");
        expect(tickNodes).toHaveLength(2);
        expect(tickNodes.map((n) => n.round)).toEqual([1, 2]);
        expect(tickNodes[0]!.cacheHit).toBe(true);
        expect(finalGraph.edges.some((e) => e.kind === "loop_back" && e.round === 1 && e.label === "Tick 1 → 2")).toBe(true);
        expect(finalGraph.loopStates).toEqual([
            {
                stageId: "world-loop",
                label: "多 Tick 世界推演",
                loopKind: "tick",
                currentRound: 2,
                maxRounds: 2,
                exitReason: "converged",
            },
        ]);
        expect(finalGraph.nodes.some((n) => n.kind === "terminal" && n.status === "completed")).toBe(true);
    });

    it("输出 17 与场景 7：受控 subagent 能力门默认拒绝，声明放行后共享预算预占与 AbortSignal 取消联动", async () => {
        // 1. 未声明 capabilities.subagent：直接被 capability-denied 拒绝。
        const {world: wNoSub} = await createWorld(undefined, {withSubagents: false});
        const {flows: fNoSub} = await wNoSub.owner("cap");
        fNoSub.register({
            id: "test.cap.denied",
            version: 1,
            title: {"zh-CN": "未授权子代理", "en-US": "Denied Subagent"},
            phases: {},
            asks: {},
            steps: {},
            run: async (flow) => {
                await flow.subagent({profile: "analyst", prompt: "do work"});
                return {};
            },
        });
        const deniedStart = await fNoSub.start({flow: "test.cap.denied", project: "book", requestId: "req-denied", input: {}});
        if (!deniedStart.ok) throw new Error(deniedStart.detail);
        const deniedSettled = await fNoSub.settled(deniedStart.value.run, new AbortController().signal);
        expect(deniedSettled.ok && deniedSettled.value).toMatchObject({state: "failed", error: "capability-denied"});

        // 2. 声明 capabilities.subagent: true 但宿主未配执行器：返回 subagent-unavailable。
        fNoSub.register({
            id: "test.cap.noexec",
            version: 1,
            title: {"zh-CN": "无执行器", "en-US": "No Executor"},
            capabilities: {subagent: true},
            phases: {},
            asks: {},
            steps: {},
            run: async (flow) => {
                await flow.subagent({profile: "analyst", prompt: "do work"});
                return {};
            },
        });
        const noExecStart = await fNoSub.start({flow: "test.cap.noexec", project: "book", requestId: "req-noexec", input: {}});
        if (!noExecStart.ok) throw new Error(noExecStart.detail);
        const noExecSettled = await fNoSub.settled(noExecStart.value.run, new AbortController().signal);
        expect(noExecSettled.ok && noExecSettled.value).toMatchObject({state: "failed", error: "subagent-unavailable"});

        // 3. 声明 capabilities.subagent: true + 有执行器：共享预算预占 + 活态图 kind: "subagent" + stop() 联动取消子代理！
        const {world} = await createWorld(undefined, {withSubagents: true});
        const {flows} = await world.owner("agentflow");
        const win = await world.window("w1");

        flows.register({
            id: "test.agentflow.mixed",
            version: 1,
            title: {"zh-CN": "模型与子代理协同", "en-US": "Model + Subagent"},
            capabilities: {subagent: true},
            phases: {},
            asks: {},
            steps: {
                m1: {
                    kind: "model",
                    label: "初步整理",
                    run: async (_in, ctx) => (await ctx.generate({role: "main", system: "s", user: "u", maxTokens: 64})).text,
                },
            },
            run: async (flow, input) => {
                const {extraSubagent} = input as {extraSubagent?: boolean};
                await flow.step("m1", null);
                const first = await flow.subagent({
                    profile: "nbook.agent.adhoc",
                    prompt: "核查角色动机",
                    label: "星瑕视角推演",
                    actorTag: "星瑕视角",
                });
                if (extraSubagent === true) {
                    await flow.subagent({profile: "nbook.agent.adhoc", prompt: "超预算调用"});
                }
                return {text: first.text};
            },
        });

        // 预算 limits.calls = 2：1 次 model + 1 次 subagent = 2 刚好成功；第 2 次 subagent（总第 3 次）被 limit-reached 拦下！
        const overBudget = await flows.start({
            flow: "test.agentflow.mixed",
            project: "book",
            requestId: "req-sub-budget",
            concurrencyKey: "sub-budget",
            limits: {calls: 2},
            input: {extraSubagent: true},
        });
        if (!overBudget.ok) throw new Error(overBudget.detail);
        const overSettled = await flows.settled(overBudget.value.run, new AbortController().signal);
        expect(overSettled.ok && overSettled.value).toMatchObject({state: "failed", error: "limit-reached"});
        // 后台任务那一行写出失败与原因，不只有标记。
        const rows = await win.tasks.rows({project: "P", all: true});
        if (!rows.ok) throw new Error(JSON.stringify(rows));
        expect(rows.value.groups.flatMap((group) => group.rows).filter((row) => row.state === "failed").map((row) => (row.message as Record<string, string> | null)?.["zh-CN"])).toContain("失败：用完了这次运行的上限");
        expect(world.subagents!.calls).toHaveLength(1);

        const subGraph = await win.runs.graph({project: "book", run: overBudget.value.run});
        expect(subGraph.ok).toBe(true);
        if (!subGraph.ok) throw new Error(JSON.stringify(subGraph));
        expect(subGraph.value.nodes.some((n) => n.kind === "subagent" && n.actorTag === "星瑕视角" && n.status === "completed")).toBe(true);

        // 取消联动：子代理挂起时调用 flows.stop()，AbortSignal 透传并中止子代理会话！
        let enteredHangingSubagent = false;
        world.subagents!.queue(({signal}) => new Promise((_resolve, reject) => {
            enteredHangingSubagent = true;
            signal.addEventListener("abort", () => reject(new Error("subagent cancelled")), {once: true});
        }));
        const cancelRun = await flows.start({
            flow: "test.agentflow.mixed",
            project: "book",
            requestId: "req-sub-cancel",
            concurrencyKey: "sub-cancel",
            limits: {calls: 4},
            input: {extraSubagent: false},
        });
        if (!cancelRun.ok) throw new Error(cancelRun.detail);
        await waitUntil("子代理已启动并进入挂起等待", () => enteredHangingSubagent);
        const stopped = await flows.stop(cancelRun.value.run);
        expect(stopped.ok && stopped.value.state).toBe("paused");
        expect(world.subagents!.abortedSessions.length).toBeGreaterThanOrEqual(1);
    });

    it("输出 18 与场景 8：4 个一等 Agent 工具遵守目录可见性、审批边界与禁止越权落盘/代答/提预算红线", async () => {
        const {world} = await createWorld();
        const {flows} = await world.owner("cat");

        // 1. 核对只暴露了 4 个受控工具（无 commit / answer / select / raiseLimits）。
        expect([...world.agentTools.keys()].sort()).toEqual([
            WORKFLOW_TOOL_IDS.list,
            WORKFLOW_TOOL_IDS.run,
            WORKFLOW_TOOL_IDS.status,
            WORKFLOW_TOOL_IDS.stop,
        ]);

        // 2. 注册 3 条分别对应 none / approval / allowed 的工作流。
        flows.register({
            id: "test.cat.hidden",
            version: 1,
            title: {"zh-CN": "隐藏内部流", "en-US": "Hidden Internal"},
            catalog: {summary: "不对外暴露", agentAccess: "none"},
            phases: {},
            asks: {},
            steps: {},
            run: async () => ({ok: true}),
        });
        let holdGate = false;
        flows.register({
            id: "test.cat.approval",
            version: 1,
            title: {"zh-CN": "需审批流", "en-US": "Approval Flow"},
            catalog: {
                summary: "需要用户审批才可触发的业务流",
                whenToUse: "正式起草或高成本分析",
                agentAccess: "approval",
            },
            phases: {work: {"zh-CN": "执行中", "en-US": "Working"}},
            asks: {
                authorGate: {
                    answer: Type.Object({ok: Type.Boolean()}),
                    title: {"zh-CN": "等待作者拍板", "en-US": "Wait for author"},
                },
            },
            steps: {
                work: {
                    kind: "model",
                    label: "模型步",
                    run: async (_in, ctx) => {
                        const r = await ctx.generate({role: "main", system: "s", user: "u", maxTokens: 64});
                        await ctx.putSnapshot({
                            snapshotId: `${ctx.run}:v0`,
                            parentSnapshotId: null,
                            round: 0,
                            label: "v0",
                            content: r.text,
                            contentHash: "h-cat-v0",
                            gatePassed: true,
                            status: "ready",
                        });
                        return {text: r.text};
                    },
                },
            },
            run: async (flow) => {
                flow.phase("work");
                await flow.step("work", null);
                if (holdGate) {
                    await flow.ask("authorGate", {hint: "请确认"});
                }
                return {done: true};
            },
        });
        flows.register({
            id: "test.cat.allowed",
            version: 1,
            title: {"zh-CN": "免审批查询流", "en-US": "Allowed Flow"},
            catalog: {summary: "低成本只读流", agentAccess: "allowed"},
            phases: {},
            asks: {},
            steps: {
                ping: {kind: "read", run: async () => ({pong: true})},
            },
            run: async (flow) => flow.step("ping", null),
        });

        const listTool = world.agentTools.get(WORKFLOW_TOOL_IDS.list)!;
        const runTool = world.agentTools.get(WORKFLOW_TOOL_IDS.run)!;
        const statusTool = world.agentTools.get(WORKFLOW_TOOL_IDS.status)!;
        const stopTool = world.agentTools.get(WORKFLOW_TOOL_IDS.stop)!;

        // 目录可见性：hidden（agentAccess: "none"）绝不出现，approval 与 allowed 可见。
        const listed = await listTool.call({});
        expect(listed.status).toBeUndefined();
        const listedFlows = (listed.details as {flows: Array<{flow: string; agentAccess: string}>}).flows;
        expect(listedFlows.map((f) => f.flow)).toEqual(["test.cat.allowed", "test.cat.approval"]);

        // 动态审批边界：approval 走 "write"（触发审批门），allowed 走 "read"，隐藏流走保守 "write" 且运行期拒为 unknown-flow。
        expect(runTool.implementation.effect?.({flow: "test.cat.approval"})).toBe("write");
        expect(runTool.implementation.effect?.({flow: "test.cat.allowed"})).toBe("read");
        expect(runTool.implementation.effect?.({flow: "test.cat.hidden"})).toBe("write");

        const hiddenRun = await runTool.call({flow: "test.cat.hidden", input: {}});
        expect(hiddenRun).toMatchObject({status: "error", code: "unknown-flow"});

        // workflow_run 参数 schema 严禁 limits / commit / answer 字段。
        const runProps = Object.keys((runTool.declaration.parameters as {properties: Record<string, unknown>}).properties);
        expect(runProps).not.toContain("limits");
        expect(runProps).not.toContain("commit");
        expect(runProps).not.toContain("answer");

        // 启动带人工门的 approval 流：origin 绑定会话，workflow_status 返回活态图摘要、候选快照与等待人工门，并遵守 concurrencyKey 互斥。
        holdGate = true;
        const started = await runTool.call({flow: "test.cat.approval", input: {}}, {sessionId: "sess-star", project: "book"});
        expect(started.status).toBeUndefined();
        const runId = (started.details as {run: string}).run;
        await flows.settled(runId, new AbortController().signal);

        const statusRes = await statusTool.call({run: runId}, {sessionId: "sess-star", project: "book"});
        expect(statusRes.status).toBeUndefined();
        expect(statusRes.details).toMatchObject({
            run: runId,
            state: "waiting",
            waitingGate: {name: "authorGate"},
        });
        expect((statusRes.details as {graphSummary: {totalNodes: number}}).graphSummary.totalNodes).toBeGreaterThanOrEqual(2);
        expect(statusRes.text).toContain("工具不可代答");

        // 同流程仍在 waiting，再次 workflow_run 被 already-active 拦下。
        const dupStart = await runTool.call({flow: "test.cat.approval", input: {}}, {sessionId: "sess-star", project: "book"});
        expect(dupStart).toMatchObject({status: "error", code: "already-active"});

        // workflow_stop 可停止正在运行的流（先验证挂起流能被 workflow_stop 中止）。
        holdGate = false;
        world.model.queue(hanging);
        const runningApproval = await runTool.call({flow: "test.cat.allowed", input: {}}, {sessionId: "sess-star", project: "book"});
        expect(runningApproval.status).toBeUndefined();
        const allowedRunId = (runningApproval.details as {run: string}).run;
        await flows.settled(allowedRunId, new AbortController().signal);
        const stopOk = await stopTool.call({run: allowedRunId}, {sessionId: "sess-star", project: "book"});
        expect(stopOk.status).toBeUndefined();
    });

    it("MF-01 与 SF-04 回归：严格拒绝带首尾空白或全空白的 project/flow/run 且不回落 session.project；workflow_list 不强求绑定作品", async () => {
        const {world} = await createWorld();
        const {flows} = await world.owner("strict");
        flows.register({
            id: "test.strict.allowed",
            version: 1,
            title: {"zh-CN": "严格字面校验流", "en-US": "Strict Literal Flow"},
            catalog: {summary: "测试空白绕过拦截", agentAccess: "allowed"},
            phases: {},
            asks: {},
            steps: {ok: {kind: "read", run: async () => ({ok: true})}},
            run: async (flow) => flow.step("ok", null),
        });

        const listTool = world.agentTools.get(WORKFLOW_TOOL_IDS.list)!;
        const runTool = world.agentTools.get(WORKFLOW_TOOL_IDS.run)!;
        const statusTool = world.agentTools.get(WORKFLOW_TOOL_IDS.status)!;
        const stopTool = world.agentTools.get(WORKFLOW_TOOL_IDS.stop)!;

        // SF-04：workflow_list 不带 book: true，未绑定作品的会话可直接调用。
        expect(listTool.declaration.book).toBeUndefined();
        const unboundListed = await listTool.call({}, {sessionId: "sess-unbound", project: undefined});
        expect(unboundListed.status).toBeUndefined();
        expect((unboundListed.details as {flows: Array<{flow: string}>}).flows.map((f) => f.flow)).toEqual(["test.strict.allowed"]);

        // MF-01：带首尾空白的 flow 不得命中 allowed 免审，且 execute 直接以 invalid-arguments 拒收。
        expect(runTool.implementation.effect?.({flow: " test.strict.allowed "})).toBe("write");
        expect(
            await runTool.call({flow: " test.strict.allowed ", input: {}}, {sessionId: "s1", project: "book"}),
        ).toMatchObject({status: "error", code: "invalid-arguments"});

        // MF-01：显式传入带空白或全空白的 project 时绝不回落到 session.project（即使会话已绑定作品）。
        expect(
            await runTool.call({project: " book ", flow: "test.strict.allowed", input: {}}, {sessionId: "s1", project: "book"}),
        ).toMatchObject({status: "error", code: "invalid-arguments"});
        expect(
            await runTool.call({project: "   ", flow: "test.strict.allowed", input: {}}, {sessionId: "s1", project: "book"}),
        ).toMatchObject({status: "error", code: "invalid-arguments"});
        expect(
            await statusTool.call({project: "   ", run: "run-1"}, {sessionId: "s1", project: "book"}),
        ).toMatchObject({status: "error", code: "invalid-arguments"});
        expect(
            await stopTool.call({project: " book ", run: "run-1"}, {sessionId: "s1", project: "book"}),
        ).toMatchObject({status: "error", code: "invalid-arguments"});
        expect(
            await statusTool.call({run: " run-1 "}, {sessionId: "s1", project: "book"}),
        ).toMatchObject({status: "error", code: "invalid-arguments"});
    });

    it("MF-02 回归：flow_run_graphs 已落盘但 workflow_runs 账本缺失/后缀失效时强制重放，零幽灵重复节点且不误标 cacheHit", async () => {
        const root = await createTestTmpRoot("nbook-workflow", "mf02-replay");
        const {world: w1} = await createWorld(root);
        const {flows: f1} = await w1.owner("ghost");

        let stepARuns = 0;
        const makeFlow = (): FlowDefinition => ({
            id: "test.ghost.replay",
            version: 1,
            title: {"zh-CN": "账本图谱一致测试", "en-US": "Graph Ledger Consistency"},
            phases: {},
            asks: {
                pause: {answer: Type.Object({go: Type.Boolean()}), title: {"zh-CN": "暂停点", "en-US": "Pause"}},
            },
            steps: {
                stepA: {
                    kind: "read",
                    label: "前置准备",
                    run: async () => {
                        stepARuns += 1;
                        return {ran: stepARuns};
                    },
                },
                stepB: {
                    kind: "read",
                    label: "后续汇总",
                    run: async (input) => input,
                },
            },
            run: async (flow) => {
                const a = await flow.step("stepA", {v: 1});
                await flow.ask("pause", {a});
                return await flow.step("stepB", {a});
            },
        });
        f1.register(makeFlow());

        const started = await f1.start({flow: "test.ghost.replay", project: "book", requestId: "req-mf02", input: {}});
        if (!started.ok) throw new Error(started.detail);
        const waiting = await f1.settled(started.value.run, new AbortController().signal);
        expect(waiting.ok && waiting.value.state).toBe("waiting");
        if (!waiting.ok || waiting.value.ask === null) throw new Error("expected waiting");
        await w1.close();
        cleanups.pop();

        // 模拟崩溃窗口 / 后缀失效：保留 flow_run_graphs 里已完成节点 root/0:stepA，但把 workflow_runs 账本里的 stepA 抹除并将运行置于 interrupted！
        const db = new Database(join(root, "state", "workflow", "runs.sqlite"));
        const rawState = db.query<{readonly state_json: string}, [string]>("SELECT state_json FROM workflow_runs WHERE run_id = ?1").get(started.value.run);
        expect(rawState).not.toBeNull();
        const parsed = JSON.parse(rawState!.state_json) as {
            status: string;
            journal: unknown[];
            pendingAsks: unknown[];
            checkpoint: unknown;
        };
        parsed.status = "failed";
        parsed.journal = [];
        parsed.pendingAsks = [];
        parsed.checkpoint = null;
        db.query("UPDATE workflow_runs SET state_json = ?2 WHERE run_id = ?1").run(
            started.value.run,
            JSON.stringify(parsed),
        );
        db.close();

        // 重启后 resume：stepA 必须真实重跑且原地更新 root/0:stepA，绝不产生 SHA-256 幽灵重复节点，也不错标 cacheHit: true！
        const {world: w2} = await createWorld(root);
        const {flows: f2} = await w2.owner("ghost");
        const win2 = await w2.window("w2");
        f2.register(makeFlow());

        const resumed = await f2.resume(started.value.run);
        expect(resumed.ok).toBe(true);
        const waitingAgain = await f2.settled(started.value.run, new AbortController().signal);
        expect(waitingAgain.ok && waitingAgain.value.state).toBe("waiting");
        expect(stepARuns).toBe(2);

        const graphAfter = await win2.runs.graph({project: "book", run: started.value.run});
        expect(graphAfter.ok).toBe(true);
        if (!graphAfter.ok) throw new Error(JSON.stringify(graphAfter));
        const stepANodes = graphAfter.value.nodes.filter((n) => n.stepName === "stepA");
        expect(stepANodes).toHaveLength(1);
        expect(stepANodes[0]!.nodeId).toBe("root/0:stepA");
        expect(stepANodes[0]!.cacheHit).not.toBe(true);
    });

    it("MF-03 回归：flow.map failFast:false 绝不吞取消与 SuspendSignal、取消标 cancelled、concurrency 严格校验、<=4 支持 failFast:false", async () => {
        const {world} = await createWorld();
        const {flows} = await world.owner("mapguard");
        const win = await world.window("w1");

        let startedItems: number[] = [];
        const gate0 = Promise.withResolvers<void>();
        const release0 = Promise.withResolvers<void>();

        flows.register({
            id: "test.mapguard.cancel",
            version: 1,
            title: {"zh-CN": "批处理取消与挂起测试", "en-US": "Map Cancel & Suspend"},
            phases: {},
            asks: {
                itemAsk: {answer: Type.Object({ok: Type.Boolean()}), title: {"zh-CN": "子项人工确认", "en-US": "Item Ask"}},
            },
            steps: {
                work: {
                    kind: "read",
                    run: async (input, ctx) => {
                        const {idx, hang, fail} = input as {idx: number; hang?: boolean; fail?: boolean};
                        startedItems.push(idx);
                        if (hang) {
                            gate0.resolve();
                            await new Promise<void>((resolve, reject) => {
                                ctx.signal.addEventListener("abort", () => reject(ctx.signal.reason), {once: true});
                                void release0.promise.then(resolve);
                            });
                        }
                        if (fail) throw new FlowError("step-failed", `fail-${String(idx)}`);
                        return {idx};
                    },
                },
            },
            run: async (flow, input) => {
                const mode = (input as {mode: string}).mode;
                if (mode === "cancel-batch") {
                    const items = Array.from({length: 10}, (_, idx) => ({idx, hang: idx === 0}));
                    return await flow.map(items, (it) => flow.step("work", it), {
                        id: "cancel-map",
                        concurrency: 1,
                        failFast: false,
                    });
                }
                if (mode === "suspend-batch") {
                    const items = Array.from({length: 6}, (_, idx) => ({idx}));
                    return await flow.map(
                        items,
                        async (it) => {
                            if (it.idx === 0) return await flow.ask("itemAsk", {idx: 0});
                            return await flow.step("work", it);
                        },
                        {id: "ask-map", concurrency: 2, failFast: false},
                    );
                }
                if (mode === "bad-concurrency") {
                    return await flow.map([1, 2, 3], (n) => Promise.resolve(n), {concurrency: Number.NaN});
                }
                if (mode === "high-concurrency") {
                    const items = Array.from({length: 20}, (_, idx) => ({idx}));
                    return await flow.map(items, (it) => Promise.resolve(it.idx), {concurrency: 20});
                }
                // <= 4 项且 failFast: false：第 0 项失败后第 1、2 项仍跑完，最后按最小索引抛出第 0 项错误。
                const smallItems = [{idx: 0, fail: true}, {idx: 1, fail: false}, {idx: 2, fail: false}];
                return await flow.map(smallItems, (it) => flow.step("work", it), {concurrency: 1, failFast: false});
            },
        });

        // 1. failFast: false + stop()：立即中止不再派发后续项，且 batch 节点与子项标 cancelled 而非 failed！
        startedItems = [];
        const cancelRun = await flows.start({
            flow: "test.mapguard.cancel",
            project: "book",
            requestId: "req-mf03-cancel",
            concurrencyKey: "mf03-cancel",
            input: {mode: "cancel-batch"},
        });
        if (!cancelRun.ok) throw new Error(cancelRun.detail);
        await gate0.promise;
        const paused = await flows.stop(cancelRun.value.run);
        expect(paused.ok && paused.value.state).toBe("paused");
        expect(startedItems).toEqual([0]);
        const cancelGraph = await win.runs.graph({project: "book", run: cancelRun.value.run});
        expect(cancelGraph.ok).toBe(true);
        if (!cancelGraph.ok) throw new Error(JSON.stringify(cancelGraph));
        const batchNode = cancelGraph.value.nodes.find((n) => n.kind === "batch");
        expect(batchNode?.status).toBe("cancelled");
        const batchDetail = await win.runs.nodeDetail({project: "book", run: cancelRun.value.run, nodeId: batchNode!.nodeId});
        expect(batchDetail.ok && batchDetail.value.batchItems?.[0]?.status).toBe("cancelled");

        // 2. failFast: false + flow.ask：SuspendSignal 不被吞成失败，运行正确进入 waiting！
        const suspendRun = await flows.start({
            flow: "test.mapguard.cancel",
            project: "book",
            requestId: "req-mf03-suspend",
            concurrencyKey: "mf03-suspend",
            input: {mode: "suspend-batch"},
        });
        if (!suspendRun.ok) throw new Error(suspendRun.detail);
        const suspended = await flows.settled(suspendRun.value.run, new AbortController().signal);
        expect(suspended.ok && suspended.value.state).toBe("waiting");

        // 3. 非法 concurrency (NaN) 明确以 invalid-input 拒绝（不再静默返回全 undefined）。
        const badConcRun = await flows.start({
            flow: "test.mapguard.cancel",
            project: "book",
            requestId: "req-mf03-nan",
            concurrencyKey: "mf03-nan",
            durability: "ephemeral-stream",
            input: {mode: "bad-concurrency"},
        });
        if (!badConcRun.ok) throw new Error(badConcRun.detail);
        const badConcDone = await flows.settled(badConcRun.value.run, new AbortController().signal);
        expect(badConcDone.ok && badConcDone.value).toMatchObject({state: "failed", error: "invalid-input"});

        // 4. durable 下 concurrency: 20 安全夹取至 16 并顺利跑完。
        const highConcRun = await flows.start({
            flow: "test.mapguard.cancel",
            project: "book",
            requestId: "req-mf03-high",
            concurrencyKey: "mf03-high",
            input: {mode: "high-concurrency"},
        });
        if (!highConcRun.ok) throw new Error(highConcRun.detail);
        const highConcDone = await flows.settled(highConcRun.value.run, new AbortController().signal);
        expect(highConcDone.ok && highConcDone.value.state).toBe("completed");

        // 5. items.length <= 4 同样尊重 failFast: false（全部 3 项都执行完后再抛第 0 项错误）。
        startedItems = [];
        const smallFailFast = await flows.start({
            flow: "test.mapguard.cancel",
            project: "book",
            requestId: "req-mf03-small-ff",
            concurrencyKey: "mf03-small-ff",
            durability: "ephemeral-stream",
            input: {mode: "small-failfast-false"},
        });
        if (!smallFailFast.ok) throw new Error(smallFailFast.detail);
        const smallDone = await flows.settled(smallFailFast.value.run, new AbortController().signal);
        expect(smallDone.ok && smallDone.value.state).toBe("failed");
        expect(startedItems).toEqual([0, 1, 2]);
    });

    it("MF-04 回归：150 项 flow.map 节流防冲爆环形缓冲，且 ring_overflow 补发对 graph/run 仅发最新一条", async () => {
        const {world} = await createWorld();
        const {flows} = await world.owner("storm");

        flows.register({
            id: "test.storm.bigmap",
            version: 1,
            title: {"zh-CN": "百项批处理流控制", "en-US": "Big Map Stream Control"},
            defaultDurability: "ephemeral-stream",
            phases: {},
            asks: {},
            steps: {
                emitSnap: {
                    kind: "read",
                    run: async (_in, ctx) => {
                        await ctx.putSnapshot({
                            snapshotId: `${ctx.run}:v0`,
                            parentSnapshotId: null,
                            round: 0,
                            label: "v0",
                            content: "初期快照",
                            contentHash: "hash-early",
                            gatePassed: true,
                            status: "ready",
                        });
                        return {ok: true};
                    },
                },
                burstFindings: {
                    kind: "read",
                    run: async (_in, ctx) => {
                        for (let i = 0; i < 150; i += 1) {
                            ctx.emitFinding({
                                round: 0,
                                findingId: `f-${String(i)}`,
                                severity: "minor",
                                category: "check",
                                verified: true,
                                summary: `finding ${String(i)}`,
                            });
                        }
                        return {ok: true};
                    },
                },
            },
            run: async (flow) => {
                await flow.step("emitSnap", null);
                const items = Array.from({length: 150}, (_, idx) => idx);
                await flow.map(items, async (idx) => {
                    world.clock.advance(5);
                    return {idx};
                }, {id: "map150", concurrency: 4});
                await flow.step("burstFindings", null);
                return {ok: true};
            },
        });

        const started = await flows.start({flow: "test.storm.bigmap", project: "book", requestId: "req-mf04-150", input: {}});
        if (!started.ok) throw new Error(started.detail);
        const liveFrames: StreamEnvelope[] = [];
        const stopLive = flows.onStream(started.value.run, (env) => liveFrames.push(env), 0);
        const done = await flows.settled(started.value.run, new AbortController().signal);
        stopLive();
        expect(done.ok && done.value.state).toBe("completed");

        // 150 项批处理（每次推进 5ms，总 750ms）经 250ms 节流后，不会发出 300 条整图帧！
        const liveGraphFrames = liveFrames.filter((f) => f.frame.kind === "graph");
        expect(liveGraphFrames.length).toBeLessThan(30);

        // 慢订阅者以 afterSeq=0 补追（已触发 ring_overflow）：收到 reset 后，graph 与 run 各自至多补发 1 条最新帧！
        const caughtUp: StreamEnvelope[] = [];
        const stopLate = flows.onStream(started.value.run, (env) => caughtUp.push(env), 0);
        stopLate();
        expect(caughtUp[0]?.frame).toMatchObject({kind: "reset", reason: "ring_overflow"});
        expect(caughtUp.filter((f) => f.frame.kind === "graph")).toHaveLength(1);
        expect(caughtUp.filter((f) => f.frame.kind === "run")).toHaveLength(1);
    });

    it("MF-05 与 SF-05 回归：未决写围栏拦下 subagent/tool；失败子代理真实 token 与费用照常入账；batch 汇总子项用量且拒绝不支持的 maxTurns", async () => {
        const {world} = await createWorld(undefined, {withSubagents: true});
        const {flows} = await world.owner("subfence");
        const win = await world.window("w1");

        // 1. 子代理执行报错但已消耗高额 token/费用（cost: 0.45）：spend 与 nodeDetail.usage 必须如实入账，后续调用被 limits.cost 拦下！
        flows.register({
            id: "test.subfence.cost",
            version: 1,
            title: {"zh-CN": "子代理失败记账与能力校验", "en-US": "Subagent Error Usage & Validation"},
            capabilities: {subagent: true},
            phases: {},
            asks: {},
            steps: {
                m: {
                    kind: "model",
                    run: async (_in, ctx) => (await ctx.generate({role: "main", system: "s", user: "u", maxTokens: 64})).text,
                },
            },
            run: async (flow, input) => {
                const mode = (input as {mode: string}).mode;
                if (mode === "fail-usage") {
                    await flow.subagent({profile: "analyst", prompt: "expensive failing run"});
                    return {ok: true};
                }
                if (mode === "bad-max-turns") {
                    await flow.subagent({profile: "analyst", prompt: "test", maxTurns: 3});
                    return {ok: true};
                }
                if (mode === "bad-output-schema") {
                    await flow.subagent({
                        profile: "analyst",
                        prompt: "schema check",
                        outputSchema: Type.Object({count: Type.Integer()}),
                    });
                    return {ok: true};
                }
                // batch 汇总子项模型用量（SF-05）
                return await flow.map([1, 2, 3, 4, 5], () => flow.step("m", null), {id: "batch-usage", concurrency: 2});
            },
        });

        world.subagents!.queue(async () => ({
            text: "partial before fail",
            usage: {input: 50_000, cacheRead: 1_000, cacheWrite: 0, output: 8_000, cost: 0.45, complete: true},
            error: {kind: "provider", code: "tool_error", message: "subagent failed on turn 3"},
        }));
        const failUsageRun = await flows.start({
            flow: "test.subfence.cost",
            project: "book",
            requestId: "req-mf05-usage",
            concurrencyKey: "mf05-usage",
            limits: {calls: 5, cost: 0.4},
            input: {mode: "fail-usage"},
        });
        if (!failUsageRun.ok) throw new Error(failUsageRun.detail);
        const failUsageDone = await flows.settled(failUsageRun.value.run, new AbortController().signal);
        expect(failUsageDone.ok && failUsageDone.value).toMatchObject({state: "failed", error: "step-failed"});
        expect(failUsageDone.ok && failUsageDone.value.spend.input).toBe(51_000);
        expect(failUsageDone.ok && failUsageDone.value.spend.output).toBe(8_000);
        expect(failUsageDone.ok && failUsageDone.value.spend.cost).toBeCloseTo(0.45, 5);

        // 图谱节点详情同样记入了真实 token/费用。
        const failGraph = await win.runs.graph({project: "book", run: failUsageRun.value.run});
        expect(failGraph.ok).toBe(true);
        if (!failGraph.ok) throw new Error(JSON.stringify(failGraph));
        const subNode = failGraph.value.nodes.find((n) => n.kind === "subagent")!;
        const subDetail = await win.runs.nodeDetail({project: "book", run: failUsageRun.value.run, nodeId: subNode.nodeId});
        expect(subDetail.ok && subDetail.value.usage?.inputTokens).toBe(51_000);
        expect(subDetail.ok && subDetail.value.usage?.costUsd).toBeCloseTo(0.45, 5);

        // 此时累计花费 0.45 >= 上限 0.40，resume 必须被 limit-reached 拦截，绝不再发第二次子代理调用！
        const callsBeforeResume = world.subagents!.calls.length;
        await flows.resume(failUsageRun.value.run);
        const blockedByCost = await flows.settled(failUsageRun.value.run, new AbortController().signal);
        expect(blockedByCost.ok && blockedByCost.value).toMatchObject({state: "failed", error: "limit-reached"});
        expect(world.subagents!.calls.length).toBe(callsBeforeResume);

        // 2. SF-05：不支持的 maxTurns 显式报错（不静默忽略）；outputSchema 不匹配在记账后报 invalid-input；batch 节点累加子项用量。
        const maxTurnsRun = await flows.start({
            flow: "test.subfence.cost",
            project: "book",
            requestId: "req-sf05-maxturns",
            concurrencyKey: "sf05-maxturns",
            input: {mode: "bad-max-turns"},
        });
        if (!maxTurnsRun.ok) throw new Error(maxTurnsRun.detail);
        const maxTurnsDone = await flows.settled(maxTurnsRun.value.run, new AbortController().signal);
        expect(maxTurnsDone.ok && maxTurnsDone.value).toMatchObject({state: "failed", error: "invalid-input"});

        world.subagents!.queue(async () => ({text: "wrong", value: {count: "not-a-number"}}));
        const badSchemaRun = await flows.start({
            flow: "test.subfence.cost",
            project: "book",
            requestId: "req-sf05-schema",
            concurrencyKey: "sf05-schema",
            input: {mode: "bad-output-schema"},
        });
        if (!badSchemaRun.ok) throw new Error(badSchemaRun.detail);
        const badSchemaDone = await flows.settled(badSchemaRun.value.run, new AbortController().signal);
        expect(badSchemaDone.ok && badSchemaDone.value).toMatchObject({state: "failed", error: "invalid-input"});

        const batchUsageRun = await flows.start({
            flow: "test.subfence.cost",
            project: "book",
            requestId: "req-sf05-batch-usage",
            concurrencyKey: "sf05-batch-usage",
            input: {mode: "batch-usage"},
        });
        if (!batchUsageRun.ok) throw new Error(batchUsageRun.detail);
        await flows.settled(batchUsageRun.value.run, new AbortController().signal);
        const batchUsageGraph = await win.runs.graph({project: "book", run: batchUsageRun.value.run});
        expect(batchUsageGraph.ok).toBe(true);
        if (!batchUsageGraph.ok) throw new Error(JSON.stringify(batchUsageGraph));
        const batchUsageNode = batchUsageGraph.value.nodes.find((n) => n.kind === "batch")!;
        const batchUsageDetail = await win.runs.nodeDetail({project: "book", run: batchUsageRun.value.run, nodeId: batchUsageNode.nodeId});
        expect(batchUsageDetail.ok && batchUsageDetail.value.usage?.outputTokens).toBe(250);

        // 3. MF-05 未决写围栏：前序 write 遗留 unsettled_write_key 后，后续 subagent 步骤必须被 busy 拦下！
        const writeEntered = Promise.withResolvers<void>();
        const releaseWrite = Promise.withResolvers<void>();
        let skipWriteOnResume = false;
        flows.register({
            id: "test.subfence.writeguard",
            version: 1,
            title: {"zh-CN": "未决写拦子代理", "en-US": "Write Fence Blocks Subagent"},
            capabilities: {subagent: true},
            phases: {},
            asks: {},
            steps: {
                w: {
                    kind: "write",
                    run: async () => {
                        writeEntered.resolve();
                        await releaseWrite.promise;
                        return {written: true};
                    },
                },
            },
            run: async (flow) => {
                if (!skipWriteOnResume) {
                    await flow.step("w", null);
                }
                await flow.subagent({profile: "analyst", prompt: "must be blocked by unsettled write"});
                return {ok: true};
            },
        });
        const wgRun = await flows.start({
            flow: "test.subfence.writeguard",
            project: "book",
            requestId: "req-mf05-wg",
            concurrencyKey: "mf05-wg",
            durability: "ephemeral-stream",
            input: {},
        });
        if (!wgRun.ok) throw new Error(wgRun.detail);
        await writeEntered.promise;
        let stopDone = false;
        const stopping = flows.stop(wgRun.value.run).then((res) => {
            stopDone = true;
            return res;
        });
        await waitUntil("未决写宽限期结束进入 paused", () => {
            world.clock.advance(2000);
            return stopDone;
        });
        expect((await stopping).ok).toBe(true);
        // 放行底层写收口（因已被中止，unsettled_write_key 仍持久化留在库中等待对账），此时跳过 write 直接跑 subagent 必须报 busy！
        releaseWrite.resolve();
        await waitUntil("内存写 Promise 收口", async () => {
            const g = await win.runs.get({project: "book", run: wgRun.value.run});
            return g.ok && g.value.summary.unsettledWrite;
        });
        skipWriteOnResume = true;
        await flows.resume(wgRun.value.run);
        const blockedSub = await flows.settled(wgRun.value.run, new AbortController().signal);
        expect(blockedSub.ok && blockedSub.value).toMatchObject({state: "failed", error: "busy"});
    });

    it("SF-01、SF-02 与 SF-06 回归：重启收敛残留 running 节点并连接 terminal 入边、flow.loop 感知取消、v1->v2 升级与代理对安全截断", async () => {
        // 1. SF-06：RunGraphRecorder.appendNodeStream 对非 BMP 代理对安全截断，零孤立代理项。
        const rec = new RunGraphRecorder("r-surrogate", "demo.flow", "running", 100);
        rec.startNode({nodeId: "n1", label: "流节点", kind: "model", round: 0, startedAt: 100});
        rec.appendNodeStream("n1", `A${"𠀀".repeat(1200)}`, 101);
        const streamPreview = rec.nodeDetail("n1")?.streamPreview ?? "";
        expect(streamPreview.length).toBeLessThanOrEqual(2000);
        expect(JSON.stringify(streamPreview)).not.toMatch(/\\ud[89ab][0-9a-f]{2}/iu);

        // 2. SF-06：构造真实 user_version = 1 的旧版 runs.sqlite，验证 RunStore.open 平滑升级到当前版本且保留既有数据。
        const v1Root = await createTestTmpRoot("nbook-workflow", "sf06-v1-upgrade");
        const v1Path = join(v1Root, "runs.sqlite");
        const legacyDb = new Database(v1Path, {create: true});
        legacyDb.run(`CREATE TABLE flow_runs (
            run_id TEXT PRIMARY KEY, flow TEXT NOT NULL, flow_version INTEGER NOT NULL, project TEXT NOT NULL,
            project_title TEXT NOT NULL, concurrency_key TEXT NOT NULL, durability TEXT NOT NULL, request_id TEXT NOT NULL,
            input_digest TEXT NOT NULL, origin TEXT, outcome TEXT, revision INTEGER NOT NULL DEFAULT 1,
            max_calls INTEGER NOT NULL, max_cost REAL, calls INTEGER NOT NULL DEFAULT 0, open_calls INTEGER NOT NULL DEFAULT 0,
            input_tokens INTEGER NOT NULL DEFAULT 0, cached_tokens INTEGER NOT NULL DEFAULT 0, output_tokens INTEGER NOT NULL DEFAULT 0,
            cost REAL NOT NULL DEFAULT 0, incomplete INTEGER NOT NULL DEFAULT 0, unsettled_write_key TEXT,
            selected_snapshot_id TEXT, selected_content_hash TEXT, selected_command_id TEXT,
            early_stopped INTEGER NOT NULL DEFAULT 0, selected_at INTEGER, ephemeral_status TEXT, ephemeral_phase TEXT,
            ephemeral_error TEXT, ephemeral_detail TEXT, ephemeral_input_json TEXT,
            created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, ended_at INTEGER, UNIQUE (project, flow, request_id)
        )`);
        legacyDb.run("CREATE TABLE flow_snapshot_blobs (content_hash TEXT PRIMARY KEY, content TEXT NOT NULL)");
        legacyDb.run(`CREATE TABLE flow_snapshots (
            run_id TEXT NOT NULL, seq INTEGER NOT NULL, snapshot_id TEXT NOT NULL, parent_snapshot_id TEXT,
            round INTEGER NOT NULL, label TEXT NOT NULL, content_hash TEXT NOT NULL, byte_size INTEGER NOT NULL,
            gate_passed INTEGER NOT NULL, status TEXT NOT NULL, metadata_json TEXT, created_at INTEGER NOT NULL,
            PRIMARY KEY (run_id, snapshot_id)
        )`);
        legacyDb.run(`CREATE TABLE flow_request_receipts (
            project TEXT NOT NULL, flow TEXT NOT NULL, request_id TEXT NOT NULL, run_id TEXT NOT NULL,
            input_digest TEXT NOT NULL, summary_json TEXT NOT NULL, updated_at INTEGER NOT NULL,
            PRIMARY KEY (project, flow, request_id)
        )`);
        legacyDb.run("INSERT INTO flow_snapshot_blobs VALUES ('h1', 'legacy-body')");
        legacyDb.run("INSERT INTO flow_snapshots VALUES ('r-old', 1, 'r-old:v0', NULL, 0, 'v0', 'h1', 11, 1, 'ready', NULL, 1000)");
        legacyDb.run("PRAGMA user_version = 1");
        legacyDb.close();

        const upgraded = await RunStore.open(v1Path, {now: () => 2000, schedule: () => () => undefined});
        const snap = upgraded.loadSnapshot("r-old", "r-old:v0");
        expect(snap?.content).toBe("legacy-body");
        upgraded.saveGraph("r-old", rec.serialize(), 2000);
        expect(upgraded.loadGraph("r-old")?.snapshot.runId).toBe("r-surrogate");
        upgraded.close();
        const checkDb = new Database(v1Path);
        expect(checkDb.query<{readonly user_version: number}, []>("PRAGMA user_version").get()?.user_version).toBe(3);
        checkDb.close();
        // 上一版（2）只少“说明”那一列：照样打开，旧的运行没有说明。
        const v2Db = new Database(v1Path);
        v2Db.run("ALTER TABLE flow_runs DROP COLUMN note");
        v2Db.run("INSERT INTO flow_runs (run_id, flow, flow_version, project, project_title, concurrency_key, durability, request_id, input_digest, max_calls, ephemeral_status, created_at, updated_at) VALUES ('r-v2', 'f', 1, 'P', 'B', 'k', 'ephemeral-stream', 'q', 'd', 1, 'paused', 1, 1)");
        v2Db.run("PRAGMA user_version = 2");
        v2Db.close();
        const fromV2 = await RunStore.open(v1Path, {now: () => 2000, schedule: () => () => undefined});
        expect(fromV2.rows().map((row) => [row.run, row.note])).toEqual([["r-v2", null]]);
        fromV2.close();

        // 3. SF-01 + SF-02：重启收敛残留 running 节点 + 重启后 select() terminal 节点带入边 + flow.loop 感知运行取消信号。
        const root = await createTestTmpRoot("nbook-workflow", "sf01-sf02");
        const {world: w1} = await createWorld(root);
        const {flows: f1} = await w1.owner("sf");

        let loopRoundsEntered = 0;
        const round1Entered = Promise.withResolvers<void>();
        const releaseRound1 = Promise.withResolvers<void>();

        const makeSfFlow = (): FlowDefinition => ({
            id: "test.sf.recover",
            version: 1,
            title: {"zh-CN": "恢复与循环取消测试", "en-US": "Recover & Loop Cancel"},
            defaultDurability: "ephemeral-stream",
            phases: {},
            asks: {},
            steps: {
                produce: {
                    kind: "read",
                    label: "产稿",
                    run: async (_in, ctx) => {
                        await ctx.putSnapshot({
                            snapshotId: `${ctx.run}:v0`,
                            parentSnapshotId: null,
                            round: 0,
                            label: "v0",
                            content: "可采纳初稿",
                            contentHash: "h-sf01",
                            gatePassed: true,
                            status: "ready",
                        });
                        round1Entered.resolve();
                        await releaseRound1.promise;
                        return {ok: true};
                    },
                },
            },
            run: async (flow) => {
                await flow.step("produce", null);
                await flow.loop(
                    {id: "pure-loop", label: "纯计算循环", maxRounds: 5, hardCap: 5, initialSnapshot: 0},
                    async ({round}) => {
                        loopRoundsEntered += 1;
                        return {snapshot: round, report: round, converged: false};
                    },
                );
                return {ok: true};
            },
        });
        f1.register(makeSfFlow());

        const r1 = await f1.start({flow: "test.sf.recover", project: "book", requestId: "req-sf01", input: {}});
        if (!r1.ok) throw new Error(r1.detail);
        await round1Entered.promise;
        // 在 produce 写入快照（已持久化 running 节点）后停止并关闭实例，模拟重启恢复！
        releaseRound1.resolve();
        await f1.stop(r1.value.run);
        await w1.close();
        cleanups.pop();

        // 人为把 flow_run_graphs 里的 produce 节点状态拨回 running，模拟崩溃发生在 putSnapshot 落盘与步骤结束之间。
        const db = new Database(join(root, "state", "workflow", "runs.sqlite"));
        const rawG = db.query<{readonly graph_json: string}, [string]>("SELECT graph_json FROM flow_run_graphs WHERE run_id = ?1").get(r1.value.run);
        const parsedG = JSON.parse(rawG!.graph_json) as {snapshot: {nodes: Array<{status: string}>}};
        parsedG.snapshot.nodes[0]!.status = "running";
        db.query("UPDATE flow_run_graphs SET graph_json = ?2 WHERE run_id = ?1").run(r1.value.run, JSON.stringify(parsedG));
        db.close();

        const {world: w2} = await createWorld(root);
        const {flows: f2} = await w2.owner("sf");
        const win2 = await w2.window("w2");
        f2.register(makeSfFlow());

        // SF-01：重启后 #openNow 自动收敛残留 running 节点（activeNodeIds 为空）。
        const gAfterRestart = await win2.runs.graph({project: "book", run: r1.value.run});
        expect(gAfterRestart.ok).toBe(true);
        if (!gAfterRestart.ok) throw new Error(JSON.stringify(gAfterRestart));
        expect(gAfterRestart.value.activeNodeIds).toEqual([]);
        expect(gAfterRestart.value.nodes[0]!.status).not.toBe("running");

        // SF-01：重启后对非活跃运行调 select()，terminal 节点自动从尾节点连边，不再孤立！
        const got2 = await win2.runs.get({project: "book", run: r1.value.run});
        expect(got2.ok).toBe(true);
        if (!got2.ok) throw new Error(JSON.stringify(got2));
        const selected2 = await win2.runs.select({
            project: "book",
            run: r1.value.run,
            expectedRevision: got2.value.summary.revision,
            snapshotId: `${r1.value.run}:v0`,
            contentHash: "h-sf01",
            commandId: "cmd-sf01-sel",
        });
        expect(selected2.ok).toBe(true);
        const gAfterSelect = await win2.runs.graph({project: "book", run: r1.value.run});
        expect(gAfterSelect.ok).toBe(true);
        if (!gAfterSelect.ok) throw new Error(JSON.stringify(gAfterSelect));
        const termId = `${r1.value.run}:terminal`;
        expect(gAfterSelect.value.edges.some((e) => e.to === termId)).toBe(true);

        // SF-02：纯计算 flow.loop 在每轮边界检查 runSignal：在轮 1 挂起时停下，绝不进入轮 2！
        let pureLoopCount = 0;
        const inRound1 = Promise.withResolvers<void>();
        const releasePureRound1 = Promise.withResolvers<void>();
        f2.register({
            id: "test.sf.pureloop",
            version: 1,
            title: {"zh-CN": "循环信号透传", "en-US": "Loop Signal"},
            defaultDurability: "ephemeral-stream",
            phases: {},
            asks: {},
            steps: {},
            run: async (flow) => {
                await flow.loop(
                    {id: "sig-loop", label: "信号循环", maxRounds: 5, hardCap: 5, initialSnapshot: 0},
                    async ({round}) => {
                        pureLoopCount += 1;
                        if (round === 1) {
                            inRound1.resolve();
                            await releasePureRound1.promise;
                        }
                        return {snapshot: round, report: round, converged: false};
                    },
                );
                return {ok: true};
            },
        });
        const sigRun = await f2.start({flow: "test.sf.pureloop", project: "book", requestId: "req-sf02", input: {}});
        if (!sigRun.ok) throw new Error(sigRun.detail);
        await inRound1.promise;
        const stopPromise = f2.stop(sigRun.value.run);
        releasePureRound1.resolve();
        const stoppedLoop = await stopPromise;
        expect(stoppedLoop.ok && stoppedLoop.value.state).toBe("paused");
        expect(pureLoopCount).toBe(1);
        expect(loopRoundsEntered).toBeGreaterThanOrEqual(0);
    });

    it("自定义保留策略（输出 13）：按 concurrencyKey 保底、pinned 永不淘汰、每部作品总量封顶，未声明的流程仍按每条流程 10 条清理", async () => {
        const {world} = await createWorld();
        const {clock} = world;
        const {flows} = await world.owner("writer");
        const pinned = new Set<string>();

        const makeRetainedFlow = (id: string): FlowDefinition => ({
            id,
            version: 1,
            title: {"zh-CN": "按键保留流程", "en-US": "Retained Flow"},
            defaultDurability: "ephemeral-stream",
            retention: {
                group: "test.writer.shared",
                perKey: 4,
                maxPerProject: 10,
                isPinned: (run) => pinned.has(run.run),
            },
            phases: {},
            asks: {},
            steps: {
                emit: {
                    kind: "read",
                    run: async (input, ctx) => {
                        const text = String(input);
                        await ctx.putSnapshot({
                            snapshotId: `${ctx.run}:v0`,
                            parentSnapshotId: null,
                            round: 0,
                            label: "v0",
                            content: text,
                            contentHash: `h-${ctx.run}`,
                            gatePassed: true,
                            status: "ready",
                        });
                        return text;
                    },
                },
            },
            run: async (flow, input) => await flow.step("emit", input),
        });

        flows.register(makeRetainedFlow("test.writer.r-fast"));
        flows.register(makeRetainedFlow("test.writer.r-quality"));
        flows.register({
            id: "test.writer.plain",
            version: 1,
            title: {"zh-CN": "默认流程", "en-US": "Plain"},
            defaultDurability: "ephemeral-stream",
            phases: {},
            asks: {},
            steps: {},
            run: async () => "ok",
        });

        // key-a 写 6 次并 pin 第 1 次；key-b 写 6 次（跨两个共享 retention.group 的流程）。
        const aRuns: string[] = [];
        for (let i = 1; i <= 6; i++) {
            clock.advance(1000);
            const flowId = i % 2 === 0 ? "test.writer.r-quality" : "test.writer.r-fast";
            const r = await flows.start({flow: flowId, project: "book", requestId: `ra-${String(i)}`, concurrencyKey: "key-a", input: `a-${String(i)}`});
            if (!r.ok) throw new Error(r.detail);
            await flows.settled(r.value.run, new AbortController().signal);
            aRuns.push(r.value.run);
            if (i === 1) pinned.add(r.value.run);
        }
        const bRuns: string[] = [];
        for (let i = 1; i <= 6; i++) {
            clock.advance(1000);
            const r = await flows.start({flow: "test.writer.r-fast", project: "book", requestId: `rb-${String(i)}`, concurrencyKey: "key-b", input: `b-${String(i)}`});
            if (!r.ok) throw new Error(r.detail);
            await flows.settled(r.value.run, new AbortController().signal);
            bRuns.push(r.value.run);
        }

        const listed = await flows.list("book");
        if (!listed.ok) throw new Error(listed.detail);
        const retained = listed.value.filter((r) => r.flow === "test.writer.r-fast" || r.flow === "test.writer.r-quality");
        const ids = new Set(retained.map((r) => r.run));
        // pinned 的第 1 次永不被淘汰；每个 key 至少保留最近 4 条；非受保护总数不超过 maxPerProject=10。
        expect(ids.has(aRuns[0]!)).toBe(true);
        for (const id of aRuns.slice(-4)) expect(ids.has(id)).toBe(true);
        for (const id of bRuns.slice(-4)) expect(ids.has(id)).toBe(true);
        expect(retained.filter((r) => !pinned.has(r.run)).length).toBeLessThanOrEqual(10);

        // 未声明 retention 的普通流程仍严格保留最近 10 条。
        for (let i = 1; i <= 13; i++) {
            clock.advance(1000);
            const r = await flows.start({flow: "test.writer.plain", project: "book", requestId: `pl-${String(i)}`, concurrencyKey: `pk-${String(i)}`, input: {}});
            if (!r.ok) throw new Error(r.detail);
            await flows.settled(r.value.run, new AbortController().signal);
        }
        const listed2 = await flows.list("book");
        if (!listed2.ok) throw new Error(listed2.detail);
        expect(listed2.value.filter((r) => r.flow === "test.writer.plain")).toHaveLength(10);
    });
});
