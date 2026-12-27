/** 测试用的快照：节点与边的 id 写法照后端投影（循环每一轮各有一套节点，`loop_back` 跨到下一轮）。 */

import type {WorkflowGraphEdge, WorkflowGraphNode, WorkflowGraphSnapshot} from "@notnotype/nb-workflow/protocol";

export const T0 = 1_700_000_000_000;

export function node(nodeId: string, patch: Partial<WorkflowGraphNode> = {}): WorkflowGraphNode {
    return {nodeId, label: nodeId, kind: "action", status: "completed", round: 0, ...patch};
}

export function edge(from: string, to: string, kind: WorkflowGraphEdge["kind"] = "normal", label?: string): WorkflowGraphEdge {
    return {id: `${from}->${to}:${kind}`, from, to, kind, ...(label === undefined ? {} : {label})};
}

export function snapshot(nodes: readonly WorkflowGraphNode[], edges: readonly WorkflowGraphEdge[], patch: Partial<WorkflowGraphSnapshot> = {}): WorkflowGraphSnapshot {
    return {runId: "run-1", flow: "demo.flow", status: "running", activeNodeIds: nodes.filter((item) => item.status === "running").map((item) => item.nodeId), nodes, edges, updatedAt: T0, ...patch};
}

/** 准备 → 循环（两路检查 → 修订，走了两轮）→ 收尾。 */
export function twoRoundLoop(): WorkflowGraphSnapshot {
    const inRound = (round: number, step: string) => `run-1/loop[polish]:r${round}/${step}`;
    const round = (n: number) => [
        node(inRound(n, "0:check:b0"), {label: "检查甲", round: n, stageId: "checks", actorTag: "甲尺", kind: "model"}),
        node(inRound(n, "0:check:b1"), {label: "检查乙", round: n, stageId: "checks", actorTag: "乙尺", kind: "model"}),
        node(inRound(n, "1:fix"), {label: "修订", round: n, stageId: "fix"}),
    ];
    return snapshot(
        [node("prepare"), ...round(1), ...round(2), node("finish")],
        [
            edge("prepare", inRound(1, "0:check:b0"), "fork"),
            edge("prepare", inRound(1, "0:check:b1"), "fork"),
            edge(inRound(1, "0:check:b0"), inRound(1, "1:fix"), "join"),
            edge(inRound(1, "0:check:b1"), inRound(1, "1:fix"), "join"),
            edge(inRound(1, "1:fix"), inRound(2, "0:check:b0"), "loop_back", "仍有问题"),
            edge(inRound(1, "1:fix"), inRound(2, "0:check:b1"), "loop_back", "仍有问题"),
            edge(inRound(2, "0:check:b0"), inRound(2, "1:fix"), "join"),
            edge(inRound(2, "0:check:b1"), inRound(2, "1:fix"), "join"),
            edge(inRound(2, "1:fix"), "finish", "normal", "收敛通过"),
        ],
        {status: "completed", loopStates: [{stageId: "polish", label: "审修循环", loopKind: "reflect", currentRound: 2, maxRounds: 2, exitReason: "converged"}]},
    );
}
