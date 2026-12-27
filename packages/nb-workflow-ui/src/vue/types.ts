import type {WorkflowGraphNode, WorkflowGraphNodeKind, WorkflowGraphNodeStatus} from "@notnotype/nb-workflow/protocol";

import type {WorkflowTextKey} from "./text";

/** 一次运行整体的状态；宿主把自己的状态归到这五种。 */
export type WorkflowRunTone = "running" | "waiting" | "completed" | "failed" | "stopped";
export type WorkflowRunView = "graph" | "timeline";
/** 节点详情读到哪一步：`ready` 时读 `detail`。 */
export type WorkflowDetailState = "loading" | "ready" | "failed";

/** 节点显示的状态：比协议多一种“等人裁定”（人工门在协议里仍是 `running`）。 */
export type NodeTone = WorkflowGraphNodeStatus | "waiting";

export const nodeTone = (node: Pick<WorkflowGraphNode, "kind">, status: WorkflowGraphNodeStatus): NodeTone => (node.kind === "human_gate" && status === "running" ? "waiting" : status);

export const TONE_TEXT: Readonly<Record<NodeTone, WorkflowTextKey>> = {
    pending: "node.pending",
    running: "node.running",
    waiting: "node.waiting",
    completed: "node.completed",
    failed: "node.failed",
    cancelled: "node.cancelled",
    rolled_back: "node.rolledBack",
    skipped: "node.skipped",
};

export const KIND_TEXT: Readonly<Record<WorkflowGraphNodeKind, WorkflowTextKey>> = {
    stage: "kind.stage",
    action: "kind.action",
    model: "kind.model",
    tool: "kind.tool",
    subagent: "kind.subagent",
    human_gate: "kind.gate",
    batch: "kind.batch",
    terminal: "kind.terminal",
};

/** 自绘的闪电：命中缓存的标记，视口 16×16。不用系统表情，它的颜色与字形不归主题管。 */
export const BOLT_PATH = "M9.4 1.5 3.5 9.1h4.1l-1 5.4 5.9-7.6H8.4l1-5.4z";

/** 已经跑了多久：结束了取记录，还在跑的算到 `now`；没开始为 null。 */
export function elapsedOf(node: WorkflowGraphNode, now: number): number | null {
    if (node.status === "pending" || node.status === "skipped") return null;
    if (node.durationMs !== undefined) return node.durationMs;
    if (node.startedAt === undefined) return null;
    return Math.max(0, (node.endedAt ?? now) - node.startedAt);
}
