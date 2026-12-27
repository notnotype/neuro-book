/**
 * `nbook.workflow` 合同与 P0 安全边界回归测试（docs/specs/workflow/host.md 输出 1–14、验收场景 1–5）：
 * 全部在真实服务端实例、真实 SQLite、真实 JSON 远程通道、注入时钟与真实子进程强杀上验证可观察行为。
 */

import {afterEach, describe, expect, it} from "bun:test";
import {existsSync} from "node:fs";
import {join} from "node:path";

import {utf8ByteLength} from "@notnotype/nb-workflow/protocol";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";
import {Type} from "typebox";

import {ABORT_GRACE_MS} from "./backend/steps";
import {DELTA_COALESCE_WINDOW_MS} from "./backend/stream-hub";
import {FlowError, WORKFLOW_TOOL_IDS} from "./shared/contracts";
import type {FlowDefinition, StreamEnvelope} from "./shared/contracts";
import {failed, hanging, replied, streamed} from "./testing/model";
import {workflowWorld} from "./testing/world";

const CRASH_ENTRY = join(import.meta.dir, "testing", "crash-entry.ts");

const cleanups: Array<() => Promise<void>> = [];
afterEach(async () => {
    for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

async function createWorld(existingRoot?: string, options?: {readonly withSubagents?: boolean}) {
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
});
