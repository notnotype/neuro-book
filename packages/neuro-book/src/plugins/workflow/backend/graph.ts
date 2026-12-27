/**
 * 活态工作流拓扑图记录器与作用域传播（docs/specs/workflow/host.md）：
 * - 通过 `AsyncLocalStorage` 在 `flow.step` / `flow.all` / `flow.map` / `flow.loop` / `flow.subagent` / `flow.ask` 之间传播真实 `round`、
 *   `stageId`、`branchKey`、`actorTag` 与前驱边前沿（`frontier`），零手工埋点生成完整 `WorkflowGraphSnapshot` 与 `WorkflowGraphNodeDetail`；
 * - 节点 ID 按作用域路径确定性生成，保证 `durable` 运行在暂停、崩溃重启与缓存重放后不产生重复节点/重复边并无缝续接；
 * - 所有主图 `ioPreview` 与详情预览严格做有界脱敏，确保 `kind: "graph"` 帧经 `compactGraphSnapshotForFrame` 远低于 `1 MiB` RPC 红线。
 */

import {AsyncLocalStorage} from "node:async_hooks";

import {
    compactGraphSnapshotForFrame,
    summarizeGraphPreview,
    WORKFLOW_GRAPH_DETAIL_PREVIEW_MAX_CHARS,
    WORKFLOW_GRAPH_IO_PREVIEW_MAX_CHARS,
} from "@notnotype/nb-workflow/protocol";
import type {
    WorkflowCandidateSnapshotRef,
    WorkflowGraphBatchItem,
    WorkflowGraphBatchSummary,
    WorkflowGraphEdge,
    WorkflowGraphEdgeKind,
    WorkflowGraphLoopState,
    WorkflowGraphNode,
    WorkflowGraphNodeDetail,
    WorkflowGraphNodeFinding,
    WorkflowGraphNodeKind,
    WorkflowGraphNodeStatus,
    WorkflowGraphNodeUsage,
    WorkflowGraphSnapshot,
    WorkflowLoopKind,
} from "@notnotype/nb-workflow/protocol";

import type {FlowLoopStopReason} from "../shared/contracts";

/** 超过该阈值时 `flow.map` 自动折叠为单张 `batch` 叠卡节点；小于等于该阈值时自然展开并行支线与 `fork`/`join` 边。 */
export const MAP_BATCH_FOLD_THRESHOLD = 4;

const MAX_STREAM_PREVIEW_CHARS = 2_000;

export interface GraphFrontier {
    prevNodeIds: string[];
    nextEdgeKind: WorkflowGraphEdgeKind;
    nextEdgeLabel?: string;
    nextEdgeRound?: number;
}

export interface BatchScopeContext {
    readonly batchNodeId: string;
    readonly itemIndex: number;
}

export interface FlowGraphScope {
    readonly runId: string;
    readonly path: string;
    readonly round: number;
    readonly stageId?: string;
    readonly branchKey?: string;
    readonly actorTag?: string;
    readonly batch?: BatchScopeContext;
    readonly frontier: GraphFrontier;
    seq: number;
    /** 当前正在执行的步骤 `nodeId`（供 `Execution.step` 与 `putSnapshot` / `emitFinding` / 流增量关联）。 */
    currentStepNodeId?: string;
    currentStepMeta?: {
        readonly nodeId: string;
        readonly label?: string;
        readonly actorTag?: string;
        readonly stageId?: string;
        readonly branchKey?: string;
        readonly round: number;
        /** 仅当 `Execution.step` 真实执行（而非命中 `nb-workflow` 账本缓存重放）时置为 `true`。 */
        executed: boolean;
    };
}

export const flowGraphStorage = new AsyncLocalStorage<FlowGraphScope>();

export interface StoredRunGraph {
    readonly snapshot: WorkflowGraphSnapshot;
    readonly details: Readonly<Record<string, WorkflowGraphNodeDetail>>;
}

interface MutableNodeRecord {
    node: WorkflowGraphNode;
    inputPreview?: string;
    outputPreview?: string;
    streamPreview?: string;
    error?: string;
    usage?: WorkflowGraphNodeUsage;
    snapshotRef?: WorkflowCandidateSnapshotRef;
    findings: WorkflowGraphNodeFinding[];
    batchItems?: WorkflowGraphBatchItem[];
}

export function createRootGraphScope(runId: string): FlowGraphScope {
    return {
        runId,
        path: "root",
        round: 0,
        frontier: {prevNodeIds: [], nextEdgeKind: "normal"},
        seq: 0,
    };
}

export function nextScopedNodeId(scope: FlowGraphScope, segment: string): string {
    const idx = scope.seq++;
    return `${scope.path}/${String(idx)}:${segment}`;
}

export function loopExitLabel(reason: FlowLoopStopReason, loopKind: WorkflowLoopKind): string {
    switch (reason) {
        case "converged":
            return loopKind === "tick" ? "推演收敛" : "收敛通过";
        case "regressed_rolled_back":
            return "退化回退";
        case "max_rounds_reached":
            return loopKind === "tick" ? "达到步数上限" : "达到轮次上限";
        case "zero_rounds":
            return "跳过循环";
    }
}

export function defaultLoopBackLabel(round: number, maxRounds: number, loopKind: WorkflowLoopKind): string {
    return loopKind === "tick"
        ? `Tick ${String(round)} → ${String(round + 1)}`
        : `回修第 ${String(round)}/${String(maxRounds)} 轮`;
}

export class RunGraphRecorder {
    readonly #nodes = new Map<string, MutableNodeRecord>();
    readonly #nodeOrder: string[] = [];
    readonly #edges = new Map<string, WorkflowGraphEdge>();
    readonly #edgeOrder: string[] = [];
    readonly #loops = new Map<string, WorkflowGraphLoopState>();
    readonly #loopOrder: string[] = [];
    #status: string;
    #updatedAt: number;

    constructor(
        readonly runId: string,
        readonly flow: string,
        initialStatus: string,
        updatedAt: number,
        stored?: StoredRunGraph,
    ) {
        this.#status = initialStatus;
        this.#updatedAt = updatedAt;
        if (stored !== undefined) {
            this.#status = stored.snapshot.status;
            this.#updatedAt = stored.snapshot.updatedAt;
            for (const node of stored.snapshot.nodes) {
                const detail = stored.details[node.nodeId];
                this.#nodeOrder.push(node.nodeId);
                this.#nodes.set(node.nodeId, {
                    node: {...node},
                    ...(detail?.inputPreview === undefined ? {} : {inputPreview: detail.inputPreview}),
                    ...(detail?.outputPreview === undefined ? {} : {outputPreview: detail.outputPreview}),
                    ...(detail?.streamPreview === undefined ? {} : {streamPreview: detail.streamPreview}),
                    ...(detail?.error === undefined ? {} : {error: detail.error}),
                    ...(detail?.usage === undefined ? {} : {usage: detail.usage}),
                    ...(detail?.snapshotRef === undefined ? {} : {snapshotRef: detail.snapshotRef}),
                    findings: detail?.findings ? [...detail.findings] : [],
                    ...(detail?.batchItems === undefined ? {} : {batchItems: [...detail.batchItems]}),
                });
            }
            for (const edge of stored.snapshot.edges) {
                this.#edgeOrder.push(edge.id);
                this.#edges.set(edge.id, {...edge});
            }
            for (const loop of stored.snapshot.loopStates ?? []) {
                this.#loopOrder.push(loop.stageId);
                this.#loops.set(loop.stageId, {...loop});
            }
        }
    }

    setStatus(status: string, at: number): void {
        this.#status = status;
        this.#updatedAt = Math.max(this.#updatedAt, at);
    }

    hasCompletedNode(nodeId: string): boolean {
        const record = this.#nodes.get(nodeId);
        return record !== undefined && (record.node.status === "completed" || record.node.status === "rolled_back");
    }

    /**
     * 确认命中 `nb-workflow` 账本缓存重放时调用：
     * - 节点已存在：原地标记 `cacheHit: true` 并推进作用域前沿（零重复节点、零重复边）；
     * - 节点缺失（例如 `flow_run_graphs` 落后于 `workflow_runs`）：补建最小 `completed + cacheHit: true` 节点并接入前沿。
     */
    markReplayedOrEnsure(
        fallback: {
            readonly nodeId: string;
            readonly stepName?: string;
            readonly label: string;
            readonly kind: WorkflowGraphNodeKind;
            readonly round: number;
            readonly stageId?: string;
            readonly branchKey?: string;
            readonly actorTag?: string;
        },
        frontier: GraphFrontier,
        at: number,
    ): void {
        const record = this.#nodes.get(fallback.nodeId);
        if (record !== undefined) {
            record.node = {...record.node, status: record.node.status === "rolled_back" ? "rolled_back" : "completed", cacheHit: true};
            this.#updatedAt = Math.max(this.#updatedAt, at);
            frontier.prevNodeIds = [fallback.nodeId];
            frontier.nextEdgeKind = "normal";
            delete frontier.nextEdgeLabel;
            delete frontier.nextEdgeRound;
            return;
        }
        const node: WorkflowGraphNode = {
            nodeId: fallback.nodeId,
            ...(fallback.stepName === undefined ? {} : {stepName: fallback.stepName}),
            label: fallback.label,
            kind: fallback.kind,
            status: "completed",
            round: fallback.round,
            ...(fallback.stageId === undefined ? {} : {stageId: fallback.stageId}),
            ...(fallback.branchKey === undefined ? {} : {branchKey: fallback.branchKey}),
            ...(fallback.actorTag === undefined ? {} : {actorTag: fallback.actorTag}),
            cacheHit: true,
        };
        this.#nodeOrder.push(fallback.nodeId);
        this.#nodes.set(fallback.nodeId, {node, findings: []});
        this.#connectFromFrontier(frontier, fallback.nodeId);
        frontier.prevNodeIds = [fallback.nodeId];
        frontier.nextEdgeKind = "normal";
        delete frontier.nextEdgeLabel;
        delete frontier.nextEdgeRound;
        this.#updatedAt = Math.max(this.#updatedAt, at);
    }

    startNode(input: {
        readonly nodeId: string;
        readonly stepKey?: string;
        readonly stepName?: string;
        readonly label: string;
        readonly kind: WorkflowGraphNodeKind;
        readonly round: number;
        readonly stageId?: string;
        readonly branchKey?: string;
        readonly actorTag?: string;
        readonly startedAt: number;
        readonly inputPreview?: string;
        readonly batchSummary?: WorkflowGraphBatchSummary;
        readonly batchItems?: WorkflowGraphBatchItem[];
        readonly frontier?: GraphFrontier;
    }): WorkflowGraphNode {
        const existing = this.#nodes.get(input.nodeId);
        const node: WorkflowGraphNode = {
            nodeId: input.nodeId,
            ...(input.stepKey === undefined ? {} : {stepKey: input.stepKey}),
            ...(input.stepName === undefined ? {} : {stepName: input.stepName}),
            label: input.label,
            kind: input.kind,
            status: "running",
            round: input.round,
            ...(input.stageId === undefined ? {} : {stageId: input.stageId}),
            ...(input.branchKey === undefined ? {} : {branchKey: input.branchKey}),
            ...(input.actorTag === undefined ? {} : {actorTag: input.actorTag}),
            startedAt: input.startedAt,
            ...(input.batchSummary === undefined ? {} : {batchSummary: input.batchSummary}),
            ...(input.inputPreview === undefined || input.inputPreview === "" ? {} : {ioPreview: summarizeGraphPreview(input.inputPreview, WORKFLOW_GRAPH_IO_PREVIEW_MAX_CHARS)}),
        };

        if (existing === undefined) {
            this.#nodeOrder.push(input.nodeId);
            this.#nodes.set(input.nodeId, {
                node,
                ...(input.inputPreview === undefined ? {} : {inputPreview: input.inputPreview}),
                findings: [],
                ...(input.batchItems === undefined ? {} : {batchItems: input.batchItems}),
            });
        } else {
            existing.node = node;
            if (input.inputPreview !== undefined) existing.inputPreview = input.inputPreview;
            if (input.batchItems !== undefined) existing.batchItems = input.batchItems;
            delete existing.error;
        }

        if (input.frontier !== undefined) {
            this.#connectFromFrontier(input.frontier, input.nodeId);
            input.frontier.prevNodeIds = [input.nodeId];
            input.frontier.nextEdgeKind = "normal";
            delete input.frontier.nextEdgeLabel;
            delete input.frontier.nextEdgeRound;
        }
        this.#updatedAt = Math.max(this.#updatedAt, input.startedAt);
        return node;
    }

    finishNode(input: {
        readonly nodeId: string;
        readonly status: Exclude<WorkflowGraphNodeStatus, "pending" | "running">;
        readonly endedAt: number;
        readonly durationMs?: number;
        readonly resolvedModel?: string;
        readonly cacheHit?: boolean;
        readonly outputPreview?: string;
        readonly ioPreview?: string;
        readonly error?: string;
        readonly usage?: WorkflowGraphNodeUsage;
    }): void {
        const record = this.#nodes.get(input.nodeId);
        if (record === undefined) return;
        const durationMs =
            input.durationMs
            ?? (record.node.startedAt === undefined ? undefined : Math.max(0, input.endedAt - record.node.startedAt));
        const nextPreview =
            input.ioPreview
            ?? (input.outputPreview !== undefined && input.outputPreview !== ""
                ? summarizeGraphPreview(input.outputPreview, WORKFLOW_GRAPH_IO_PREVIEW_MAX_CHARS)
                : record.node.ioPreview);
        record.node = {
            ...record.node,
            status: input.status,
            endedAt: input.endedAt,
            ...(durationMs === undefined ? {} : {durationMs}),
            ...(input.resolvedModel === undefined ? {} : {resolvedModel: input.resolvedModel}),
            ...(input.cacheHit === undefined ? {} : {cacheHit: input.cacheHit}),
            ...(nextPreview === undefined || nextPreview === "" ? {} : {ioPreview: nextPreview}),
        };
        if (input.outputPreview !== undefined) {
            record.outputPreview = summarizeGraphPreview(input.outputPreview, WORKFLOW_GRAPH_DETAIL_PREVIEW_MAX_CHARS);
        }
        if (input.error !== undefined) record.error = input.error;
        if (input.usage !== undefined) record.usage = input.usage;
        this.#updatedAt = Math.max(this.#updatedAt, input.endedAt);
    }

    updateNodeModel(nodeId: string, resolvedModel: string, at: number): void {
        const record = this.#nodes.get(nodeId);
        if (record === undefined) return;
        record.node = {...record.node, resolvedModel};
        this.#updatedAt = Math.max(this.#updatedAt, at);
    }

    appendNodeStream(nodeId: string, text: string, at: number): void {
        const record = this.#nodes.get(nodeId);
        if (record === undefined || text === "") return;
        const combined = (record.streamPreview ?? "") + text;
        if (combined.length <= MAX_STREAM_PREVIEW_CHARS) {
            record.streamPreview = combined;
        } else {
            // 按 UTF-16 截尾时若落点恰在非 BMP 代理对的低代理项上，前进 1 码元以避免产生孤立代理项。
            let start = combined.length - MAX_STREAM_PREVIEW_CHARS;
            const code = combined.charCodeAt(start);
            if (code >= 0xdc00 && code <= 0xdfff) start += 1;
            record.streamPreview = combined.slice(start);
        }
        this.#updatedAt = Math.max(this.#updatedAt, at);
    }

    addNodeUsage(nodeId: string, delta: WorkflowGraphNodeUsage, at: number): void {
        const record = this.#nodes.get(nodeId);
        if (record === undefined) return;
        const prev = record.usage;
        if (prev === undefined) {
            record.usage = {...delta};
        } else {
            const costComplete = prev.costComplete && delta.costComplete;
            const costUsd =
                prev.costUsd === null && delta.costUsd === null
                    ? null
                    : (prev.costUsd ?? 0) + (delta.costUsd ?? 0);
            record.usage = {
                inputTokens: prev.inputTokens + delta.inputTokens,
                cachedTokens: prev.cachedTokens + delta.cachedTokens,
                outputTokens: prev.outputTokens + delta.outputTokens,
                costUsd,
                costComplete,
            };
        }
        this.#updatedAt = Math.max(this.#updatedAt, at);
    }

    attachSnapshot(nodeId: string, snapshot: WorkflowCandidateSnapshotRef, at: number): void {
        const record = this.#nodes.get(nodeId);
        if (record === undefined) return;
        record.node = {
            ...record.node,
            snapshotId: snapshot.snapshotId,
            ...(snapshot.status === "rolled_back" ? {status: "rolled_back"} : {}),
        };
        record.snapshotRef = snapshot;
        this.#updatedAt = Math.max(this.#updatedAt, at);
    }

    attachFinding(nodeId: string, finding: WorkflowGraphNodeFinding, at: number): void {
        const record = this.#nodes.get(nodeId);
        if (record === undefined) return;
        if (record.findings.length < 64) {
            record.findings.push(finding);
        }
        this.#updatedAt = Math.max(this.#updatedAt, at);
    }

    updateBatchItem(
        batchNodeId: string,
        itemIndex: number,
        patch: Partial<WorkflowGraphBatchItem>,
        at: number,
    ): void {
        const record = this.#nodes.get(batchNodeId);
        if (record === undefined || record.batchItems === undefined) return;
        const prev = record.batchItems[itemIndex];
        if (prev === undefined) return;
        record.batchItems[itemIndex] = {...prev, ...patch};
        const summary = summarizeBatchItems(record.batchItems);
        const ioPreview = `已完成 ${String(summary.completed)}/${String(summary.total)}${summary.failed > 0 ? ` · 失败 ${String(summary.failed)}` : ""}${summary.flagged > 0 ? ` · 待核 ${String(summary.flagged)}` : ""}`;
        record.node = {
            ...record.node,
            batchSummary: summary,
            ioPreview,
        };
        this.#updatedAt = Math.max(this.#updatedAt, at);
    }

    upsertLoopState(state: WorkflowGraphLoopState, at: number): void {
        if (!this.#loops.has(state.stageId)) {
            this.#loopOrder.push(state.stageId);
        }
        this.#loops.set(state.stageId, {...state});
        this.#updatedAt = Math.max(this.#updatedAt, at);
    }

    /** 为终态落点补齐或更新 `terminal` 节点（连接最后活跃前沿，承接循环出口或早停标签）。 */
    finalizeTerminal(input: {
        readonly status: WorkflowGraphNodeStatus;
        readonly label: string;
        readonly round: number;
        readonly at: number;
        readonly frontier?: GraphFrontier;
        readonly edgeLabel?: string;
        readonly snapshotId?: string;
    }): void {
        const nodeId = `${this.runId}:terminal`;
        const existing = this.#nodes.get(nodeId);
        const node: WorkflowGraphNode = {
            nodeId,
            label: input.label,
            kind: "terminal",
            status: input.status,
            round: input.round,
            startedAt: input.at,
            endedAt: input.at,
            durationMs: 0,
            ...(input.snapshotId === undefined ? {} : {snapshotId: input.snapshotId}),
        };
        if (existing === undefined) {
            this.#nodeOrder.push(nodeId);
            this.#nodes.set(nodeId, {node, findings: []});
        } else {
            existing.node = node;
        }
        const frontierPrevs = input.frontier?.prevNodeIds.filter((id) => id !== nodeId) ?? [];
        const fallbackPrevs = frontierPrevs.length > 0 ? frontierPrevs : this.#sinkPredecessors(nodeId);
        if (fallbackPrevs.length > 0) {
            const kind: WorkflowGraphEdgeKind =
                fallbackPrevs.length > 1
                    ? "join"
                    : (input.frontier !== undefined && frontierPrevs.length > 0 ? input.frontier.nextEdgeKind : "normal");
            const label = input.edgeLabel ?? input.frontier?.nextEdgeLabel;
            for (const from of fallbackPrevs) {
                if (from === nodeId) continue;
                this.addEdge({
                    from,
                    to: nodeId,
                    kind,
                    ...(label === undefined ? {} : {label}),
                    ...(input.frontier?.nextEdgeRound === undefined ? {} : {round: input.frontier.nextEdgeRound}),
                });
            }
            if (input.frontier !== undefined) {
                input.frontier.prevNodeIds = [nodeId];
                input.frontier.nextEdgeKind = "normal";
                delete input.frontier.nextEdgeLabel;
                delete input.frontier.nextEdgeRound;
            }
        }
        this.#updatedAt = Math.max(this.#updatedAt, input.at);
    }

    /** 重启后内存前沿丢失时，回退选取图中所有无出边的非终态尾节点（全有出边时取最后一个非终态节点）。 */
    #sinkPredecessors(terminalNodeId: string): string[] {
        const nonTerminalIds = this.#nodeOrder.filter((id) => {
            if (id === terminalNodeId) return false;
            return this.#nodes.get(id)?.node.kind !== "terminal";
        });
        if (nonTerminalIds.length === 0) return [];
        const hasOutgoing = new Set<string>();
        for (const edge of this.#edges.values()) {
            if (edge.to !== terminalNodeId) hasOutgoing.add(edge.from);
        }
        const sinks = nonTerminalIds.filter((id) => !hasOutgoing.has(id));
        return sinks.length > 0 ? sinks : [nonTerminalIds[nonTerminalIds.length - 1]!];
    }

    /** 中止/中断时把残留 `running` 节点收敛为 `cancelled`（或保持 `human_gate` 等待态）。 */
    settleRunningNodes(status: "cancelled" | "failed", at: number, keepHumanGate = false): void {
        for (const record of this.#nodes.values()) {
            if (record.node.status !== "running") continue;
            if (keepHumanGate && record.node.kind === "human_gate") continue;
            record.node = {
                ...record.node,
                status,
                endedAt: at,
                ...(record.node.startedAt === undefined ? {} : {durationMs: Math.max(0, at - record.node.startedAt)}),
            };
        }
        this.#updatedAt = Math.max(this.#updatedAt, at);
    }

    addEdge(input: {
        readonly from: string;
        readonly to: string;
        readonly kind: WorkflowGraphEdgeKind;
        readonly round?: number;
        readonly label?: string;
    }): WorkflowGraphEdge {
        const id = `${input.from}->${input.to}:${input.kind}`;
        const edge: WorkflowGraphEdge = {
            id,
            from: input.from,
            to: input.to,
            kind: input.kind,
            ...(input.round === undefined ? {} : {round: input.round}),
            ...(input.label === undefined || input.label === "" ? {} : {label: input.label}),
        };
        if (!this.#edges.has(id)) {
            this.#edgeOrder.push(id);
        }
        this.#edges.set(id, edge);
        return edge;
    }

    snapshot(overrideStatus?: string): WorkflowGraphSnapshot {
        const nodes = this.#nodeOrder.map((id) => this.#nodes.get(id)!.node);
        const edges = this.#edgeOrder.map((id) => this.#edges.get(id)!);
        const loopStates = this.#loopOrder.map((id) => this.#loops.get(id)!);
        const status = overrideStatus ?? this.#status;
        const activeNodeIds = nodes
            .filter((n) => n.status === "running")
            .map((n) => n.nodeId);
        return {
            runId: this.runId,
            flow: this.flow,
            status,
            activeNodeIds,
            nodes,
            edges,
            ...(loopStates.length === 0 ? {} : {loopStates}),
            updatedAt: this.#updatedAt,
        };
    }

    compactSnapshot(overrideStatus?: string): WorkflowGraphSnapshot {
        return compactGraphSnapshotForFrame(this.snapshot(overrideStatus));
    }

    nodeDetail(nodeId: string): WorkflowGraphNodeDetail | null {
        const record = this.#nodes.get(nodeId);
        if (record === undefined) return null;
        return {
            runId: this.runId,
            node: record.node,
            ...(record.inputPreview === undefined ? {} : {inputPreview: record.inputPreview}),
            ...(record.outputPreview === undefined ? {} : {outputPreview: record.outputPreview}),
            ...(record.streamPreview === undefined ? {} : {streamPreview: record.streamPreview}),
            ...(record.error === undefined ? {} : {error: record.error}),
            ...(record.usage === undefined ? {} : {usage: record.usage}),
            ...(record.snapshotRef === undefined ? {} : {snapshotRef: record.snapshotRef}),
            ...(record.findings.length === 0 ? {} : {findings: [...record.findings]}),
            ...(record.batchItems === undefined ? {} : {batchItems: [...record.batchItems]}),
        };
    }

    serialize(): StoredRunGraph {
        const snapshot = this.snapshot();
        const details: Record<string, WorkflowGraphNodeDetail> = {};
        for (const nodeId of this.#nodeOrder) {
            const detail = this.nodeDetail(nodeId);
            if (detail !== null) details[nodeId] = detail;
        }
        return {snapshot, details};
    }

    #connectFromFrontier(frontier: GraphFrontier, toNodeId: string): void {
        for (const from of frontier.prevNodeIds) {
            if (from === toNodeId) continue;
            this.addEdge({
                from,
                to: toNodeId,
                kind: frontier.nextEdgeKind,
                ...(frontier.nextEdgeRound === undefined ? {} : {round: frontier.nextEdgeRound}),
                ...(frontier.nextEdgeLabel === undefined ? {} : {label: frontier.nextEdgeLabel}),
            });
        }
    }
}

function summarizeBatchItems(items: readonly WorkflowGraphBatchItem[]): WorkflowGraphBatchSummary {
    let completed = 0;
    let running = 0;
    let failed = 0;
    let flagged = 0;
    for (const item of items) {
        if (item.status === "completed") completed += 1;
        else if (item.status === "running") running += 1;
        else if (item.status === "failed") failed += 1;
        if (item.flagged === true) flagged += 1;
    }
    return {
        total: items.length,
        completed,
        running,
        failed,
        flagged,
    };
}
