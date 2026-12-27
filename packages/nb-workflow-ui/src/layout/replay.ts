/** 单步回放：按列一步步看这次运行。只改显示的状态，不动真实的运行。 */

import type {WorkflowGraphNode, WorkflowGraphNodeStatus} from "@notnotype/nb-workflow/protocol";

/** 回放到第 `step` 列（从 0 起）时某一列的节点显示成什么；`step` 为 null 时不回放，显示真实状态。 */
export function replayStatus(node: WorkflowGraphNode, column: number, step: number | null): WorkflowGraphNodeStatus {
    if (step === null || column < step) return node.status;
    if (column > step) return "pending";
    return node.status === "pending" || node.status === "skipped" ? node.status : "running";
}

/** 从实时进入回放时落在第一列；走过最后一列就回到实时。 */
export function nextReplayStep(step: number | null, columns: number): number | null {
    if (columns === 0) return null;
    const next = step === null ? 0 : step + 1;
    return next >= columns ? null : next;
}
