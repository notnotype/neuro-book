import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "bun:test";

import {
    MemoryActivityExecutor,
    MemoryDefinitionRegistry,
    MemoryWorkflowBackend,
    WorkflowRunner,
    runBoundedLoop,
    type WorkflowEvent,
} from "../src/index";
import {
    chunkTextByEscapedUtf8Budget,
    compactGraphSnapshotForFrame,
    isWorkflowGraphSnapshot,
    jsonEscapedUtf8ByteLength,
    summarizeGraphPreview,
    utf8ByteLength,
    type WorkflowCandidateSnapshotRef,
    type WorkflowGraphSnapshot,
    type WorkflowStageUnit,
    type WorkflowStreamFrame,
} from "../src/protocol";

describe("@notnotype/nb-workflow/protocol 零 node:* 边界与 UTF-8 帧预算", () => {
    it("protocol.ts 是零 node:*、零 bun:*、零 DOM 与零领域业务耦合的单向叶子模块", () => {
        const source = readFileSync(resolve(import.meta.dir, "../src/protocol.ts"), "utf8");
        expect(source).not.toMatch(/from\s+["'](?:node:|bun:|\.)/u);
        expect(source).not.toMatch(/import\s*\(/u);
        expect(source).not.toMatch(/\b(?:prose|patch_hunk|quoteVerified|keepSpans)\b/u);

        const batchStage: WorkflowStageUnit = {
            type: "batch",
            id: "check-chapters",
            label: "批量巡检",
            totalCount: 208,
        };
        expect(batchStage.type).toBe("batch");
    });

    it("控制字符、非 BMP 代理对与中文混合时，JSON 转义后每帧严格不超过预算且无缝还原原文", () => {
        // \u0000 原始 UTF-8 仅 1 字节，但 JSON.stringify 转义为 "\u0000" 膨胀到 6 字节；"𠀀" 为 4 字节代理对。
        const pathological = "\u0000\u0007\n\"\\雪夜叩门𠀀𠀁".repeat(25);
        expect(jsonEscapedUtf8ByteLength("\u0000")).toBe(6);
        // 与真实 JSON.stringify 去掉外层双引号后的 UTF-8 字节数逐字核对（近似实现必须以真实序列化器为准）。
        const actualJsonEscaped = utf8ByteLength(JSON.stringify(pathological)) - 2;
        expect(jsonEscapedUtf8ByteLength(pathological)).toBe(actualJsonEscaped);

        const budget = 48;
        const chunks = chunkTextByEscapedUtf8Budget(pathological, budget, 128);
        expect(chunks.length).toBeGreaterThan(5);

        let cursor = 128;
        for (const chunk of chunks) {
            expect(chunk.offsetBytes).toBe(cursor);
            expect(chunk.escapedUtf8Bytes).toBeLessThanOrEqual(budget);
            expect(utf8ByteLength(JSON.stringify(chunk.text)) - 2).toBe(chunk.escapedUtf8Bytes);
            // 验证不存在被劈裂的孤立代理项（JSON.stringify 若遇到孤立代理项会产生 \ud800..）。
            expect(JSON.stringify(chunk.text)).not.toMatch(/\\ud[89ab][0-9a-f]{2}/iu);

            const frame: WorkflowStreamFrame = {
                kind: "delta",
                delta: {
                    runId: "run-1",
                    attemptId: "att-1",
                    stepKey: "root#0",
                    round: 0,
                    channel: "main",
                    streamId: "s-1",
                    offsetBytes: chunk.offsetBytes,
                    text: chunk.text,
                },
            };
            expect(utf8ByteLength(JSON.stringify(frame))).toBeLessThan(256);
            cursor += chunk.rawUtf8Bytes;
        }
        expect(chunks.map((chunk) => chunk.text).join("")).toBe(pathological);
        expect(cursor - 128).toBe(utf8ByteLength(pathological));
    });
});

describe("非日志化流式增量 emitDelta 与 runBoundedLoop 组合子", () => {
    it("Activity emitDelta 实时广播增量且不写入重放 journal，缓存重放时不再重发增量", async () => {
        const backend = new MemoryWorkflowBackend();
        const activities = new MemoryActivityExecutor();
        const definitions = new MemoryDefinitionRegistry();

        activities.registerAction("stream.generate@1", async (_input, context) => {
            context.emitDelta?.({ channel: "text", text: "第一句。" });
            context.emitDelta?.({ channel: "text", text: "第二句。" });
            return { fullText: "第一句。第二句。" };
        });

        const def = {
            key: "test.stream",
            version: "1",
            manifestHash: "test.stream@1",
            run: async (wf: Parameters<Parameters<typeof definitions.register>[0]["run"]>[0]) => {
                const generated = await wf.callAction<{ fullText: string }>("stream.generate@1", {});
                const answer = await wf.ask({ kind: "approve", title: "确认", ref: "confirm" });
                return { generated, answer };
            },
        };
        definitions.register(def);

        const liveEvents: WorkflowEvent[] = [];
        const runner = new WorkflowRunner({}, {
            onEvent: (event) => liveEvents.push(event),
        }, { backend, activities, definitions });

        const waiting = await runner.start(def, null);
        expect(waiting.status).toBe("waiting");
        const firstDeltas = liveEvents.filter((event) => event.type === "activity_delta");
        expect(firstDeltas.map((event) => event.type === "activity_delta" ? event.text : "")).toEqual(["第一句。", "第二句。"]);

        const stored = await backend.loadRun(waiting.runId);
        expect(stored?.journal.length).toBe(1);

        liveEvents.length = 0;
        const completed = await runner.resume(waiting.runId, { [waiting.pendingAsks[0]!.key]: { approved: true } });
        expect(completed.status).toBe("completed");
        // 重放命中已存的 stream.generate@1，不再重发瞬态 delta。
        expect(liveEvents.filter((event) => event.type === "activity_delta")).toHaveLength(0);
    });

    it("runBoundedLoop：强制校验硬顶、收敛早停，以及硬门/质量退化时自动回退至上一合规快照", async () => {
        await expect(
            runBoundedLoop({
                initialSnapshot: "v0",
                maxRounds: 3,
                hardCap: 2,
                executeRound: async () => ({ snapshot: "v1", report: null, converged: true }),
            }),
        ).rejects.toThrow(RangeError);

        const early = await runBoundedLoop({
            initialSnapshot: "v0",
            maxRounds: 2,
            hardCap: 2,
            executeRound: async ({ round }) => ({
                snapshot: `v${String(round)}`,
                report: { issues: 0 },
                converged: true,
            }),
        });
        expect(early.activeSnapshot).toBe("v1");
        expect(early.roundsExecuted).toBe(1);
        expect(early.stopReason).toBe("converged");

        const rolledBack = await runBoundedLoop({
            initialSnapshot: "v0-good",
            maxRounds: 2,
            hardCap: 2,
            executeRound: async ({ round }) => (
                round === 1
                    ? { snapshot: "v1-better", report: { blockers: 1 }, converged: false }
                    : { snapshot: "v2-loop-broken", report: { blockers: 2 }, converged: false, regressed: true }
            ),
        });
        expect(rolledBack.activeSnapshot).toBe("v1-better");
        expect(rolledBack.roundsExecuted).toBe(2);
        expect(rolledBack.stopReason).toBe("regressed_rolled_back");
        expect(rolledBack.history[1]?.regressed).toBe(true);
    });

    it("活态图谱 IR、世界推演锚点、敏感键预览裁剪、graph 帧体积护栏与 runBoundedLoop 观测钩子", async () => {
        const tickStage: WorkflowStageUnit = {
            type: "bounded_loop",
            id: "world-sim",
            label: "世界推演",
            maxRounds: 3,
            loopKind: "tick",
            body: [
                {
                    type: "parallel",
                    id: "actor-decisions",
                    branches: [
                        {type: "action", id: "actor-a", label: "角色 A 决策", kind: "subagent", actorTag: "星瑕视角"},
                        {type: "action", id: "actor-b", label: "角色 B 决策", kind: "subagent", actorTag: "林澈视角"},
                    ],
                },
            ],
        };
        expect(tickStage.type === "bounded_loop" && tickStage.loopKind).toBe("tick");

        const branchedSnapshot: WorkflowCandidateSnapshotRef = {
            snapshotId: "run-w:if-a",
            parentSnapshotId: "run-w:root",
            round: 2,
            label: "IF-A",
            contentHash: "hash-a",
            byteSize: 1024,
            gatePassed: true,
            status: "ready",
            branchId: "if-line-a",
            artifactKind: "world_tick_plan",
            createdAt: "2026-12-27T00:00:00.000Z",
        };
        expect(branchedSnapshot.branchId).toBe("if-line-a");
        expect(branchedSnapshot.artifactKind).toBe("world_tick_plan");

        // 预览裁剪自动剥离含 private/secret/token/apiKey/api_key/access_key/authorization/cookie 的键并按码点截断。
        const preview = summarizeGraphPreview({
            chapterId: "ch01",
            privateNotes: "绝密哨兵不可外泄",
            apiKey: "sk-secret",
            api_key: "sk-snake",
            access_key: "ak-secret",
            authorization: "Bearer secret",
            cookie: "sid=secret",
            note: "正常摘要内容".repeat(50),
        }, 80);
        expect(preview).not.toContain("绝密哨兵不可外泄");
        expect(preview).not.toContain("sk-secret");
        expect(preview).not.toContain("sk-snake");
        expect(preview).not.toContain("ak-secret");
        expect(preview).not.toContain("Bearer secret");
        expect(preview).not.toContain("sid=secret");
        expect([...preview].length).toBeLessThanOrEqual(80);

        // MF-04：200 节点 + 300 条边的超大中文图即使剥离 ioPreview 仍超 48 KiB，须折叠早期节点并裁剪悬空边至严格 <= 48 KiB。
        const megaNodes = Array.from({length: 200}, (_, idx) => ({
            nodeId: `root/loop[world-sim]:r${String(Math.floor(idx / 4) + 1)}/branch-${String(idx % 4)}/node-${String(idx)}`,
            stepKey: `key-${String(idx)}-${"x".repeat(32)}`,
            stepName: `worldActorStep_${String(idx)}`,
            label: `世界推演第 ${String(Math.floor(idx / 4) + 1)} 轮角色行动节点编号 ${String(idx)}`,
            kind: idx === 199 ? ("terminal" as const) : ("subagent" as const),
            status: idx === 198 ? ("running" as const) : ("completed" as const),
            round: Math.floor(idx / 4) + 1,
            stageId: "world-sim",
            branchKey: `branch-${String(idx % 4)}`,
            actorTag: `星瑕角色视角-${String(idx % 4)}`,
            startedAt: 1_700_000_000_000 + idx * 100,
            endedAt: 1_700_000_000_050 + idx * 100,
            durationMs: 50,
            resolvedModel: "gemini/fake-model-long-name",
            ioPreview: "超长中文节点摘要内容".repeat(12),
        }));
        const megaEdges = Array.from({length: 300}, (_, idx) => ({
            id: `edge-${String(idx)}`,
            from: megaNodes[idx % 199]!.nodeId,
            to: megaNodes[Math.min(199, (idx % 199) + 1)]!.nodeId,
            kind: idx % 7 === 0 ? ("loop_back" as const) : ("normal" as const),
            round: Math.floor(idx / 4) + 1,
            label: `边说明-${String(idx)}`,
        }));
        const megaGraph: WorkflowGraphSnapshot = {
            runId: "run-mega-200",
            flow: "demo.world-sim",
            status: "running",
            activeNodeIds: [megaNodes[198]!.nodeId],
            nodes: megaNodes,
            edges: megaEdges,
            loopStates: [
                {stageId: "world-sim", label: "多 Tick 世界推演", loopKind: "tick", currentRound: 50, maxRounds: 50},
            ],
            updatedAt: 1_700_000_099_999,
        };
        const megaBudget = 48 * 1024;
        expect(utf8ByteLength(JSON.stringify({kind: "graph", runId: megaGraph.runId, graph: megaGraph}))).toBeGreaterThan(megaBudget);
        const compactedMega = compactGraphSnapshotForFrame(megaGraph, megaBudget);
        expect(utf8ByteLength(JSON.stringify({kind: "graph", runId: megaGraph.runId, graph: compactedMega}))).toBeLessThanOrEqual(megaBudget);
        expect(compactedMega.activeNodeIds).toEqual([megaNodes[198]!.nodeId]);
        expect(compactedMega.nodes.some((n) => n.nodeId === megaNodes[198]!.nodeId)).toBe(true);
        expect(compactedMega.nodes.some((n) => n.kind === "terminal")).toBe(true);
        expect(compactedMega.nodes.some((n) => n.nodeId === "run-mega-200:folded" && n.kind === "batch")).toBe(true);
        expect(compactedMega.loopStates?.[0]?.loopKind).toBe("tick");
        const survivingIds = new Set(compactedMega.nodes.map((n) => n.nodeId));
        for (const edge of compactedMega.edges) {
            expect(survivingIds.has(edge.from)).toBe(true);
            expect(survivingIds.has(edge.to)).toBe(true);
        }

        // graph 帧超预算时自动压缩 ioPreview，确保 JSON 编码体积严格受控且保持拓扑完整。
        const hugeGraph: WorkflowGraphSnapshot = {
            runId: "run-big",
            flow: "demo.world",
            status: "running",
            activeNodeIds: ["n1"],
            nodes: Array.from({length: 20}, (_, idx) => ({
                nodeId: `n${String(idx)}`,
                label: `节点 ${String(idx)}`,
                kind: idx === 0 ? "batch" : "subagent",
                status: idx === 1 ? "running" : "completed",
                round: idx % 3,
                actorTag: `视角-${String(idx)}`,
                ioPreview: "长文本预览内容".repeat(200),
                ...(idx === 0 ? {batchSummary: {total: 12, completed: 10, running: 1, failed: 1, flagged: 2}} : {}),
            })),
            edges: [
                {id: "e1", from: "n0", to: "n1", kind: "fork"},
                {id: "e2", from: "n1", to: "n2", kind: "loop_back", round: 1, label: "Tick 1 → 2"},
            ],
            loopStates: [
                {stageId: "world-sim", label: "世界推演", loopKind: "tick", currentRound: 1, maxRounds: 3},
            ],
            updatedAt: 1000,
        };
        expect(isWorkflowGraphSnapshot(hugeGraph)).toBe(true);
        expect(isWorkflowGraphSnapshot({runId: "bad", nodes: [{nodeId: "x", kind: "bogus"}]})).toBe(false);

        const compacted = compactGraphSnapshotForFrame(hugeGraph, 6 * 1024);
        const graphFrame: WorkflowStreamFrame = {kind: "graph", runId: hugeGraph.runId, graph: compacted};
        expect(utf8ByteLength(JSON.stringify(graphFrame))).toBeLessThanOrEqual(6 * 1024);
        expect(compacted.nodes).toHaveLength(20);
        expect(compacted.edges).toHaveLength(2);
        expect(compacted.loopStates?.[0]?.loopKind).toBe("tick");

        // runBoundedLoop 回调钩子精确汇报每轮起点、回边标签与退出原因。
        const events: string[] = [];
        const hookResult = await runBoundedLoop({
            initialSnapshot: "tick0",
            maxRounds: 2,
            hardCap: 3,
            executeRound: async ({round}) => ({
                snapshot: `tick${String(round)}`,
                report: {round},
                converged: round === 2,
                loopBackLabel: `Tick ${String(round)} → ${String(round + 1)}`,
            }),
            onRoundStart: ({round}) => void events.push(`start:${String(round)}`),
            onRoundEnd: ({round, willLoopBack, loopBackLabel}) =>
                void events.push(`end:${String(round)}:back=${String(willLoopBack)}:${loopBackLabel ?? ""}`),
            onLoopExit: ({stopReason, roundsExecuted}) =>
                void events.push(`exit:${stopReason}:${String(roundsExecuted)}`),
        });
        expect(hookResult.stopReason).toBe("converged");
        expect(events).toEqual([
            "start:1",
            "end:1:back=true:Tick 1 → 2",
            "start:2",
            "end:2:back=false:Tick 2 → 3",
            "exit:converged:2",
        ]);
    });
});
