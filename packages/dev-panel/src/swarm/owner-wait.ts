import type {HandoffSlice, NodeLiveState} from "./types.js";

/**
 * “这个节点是不是在等主人拍板”的唯一判定。蜂群摘要、账本统计、画布徽标、筛选、左轨角标与首页都用它，
 * 各写一份会再次出现“画布 2 张待拍板、别处全报 0”。只依赖类型，前后端共用。
 *
 * 暂停、已合入、已完成的节点不算：画布上它们显示的是“已暂停”“已合入”，不需要主人动手。
 * `blockedReasons` 只有完整快照才有，读账本摘要时不给，靠交接切片判断。
 */
export type OwnerWaitNode = Pick<NodeLiveState, "nodeId" | "executionStatus" | "integrationStatus"> & {
    blockedReasons?: NodeLiveState["blockedReasons"];
};

/** 节点上等主人定夺的交接切片；已释放、已合入的不算。 */
export function ownerDecisionSlices(nodeId: string, slices: readonly HandoffSlice[]): HandoffSlice[] {
    return slices.filter((slice) =>
        slice.nodeId === nodeId
        && slice.disposition === "awaiting_owner_decision"
        && slice.state !== "released"
        && slice.state !== "integrated",
    );
}

export function isSwarmNodeWaitingForOwner(node: OwnerWaitNode, slices: readonly HandoffSlice[] = []): boolean {
    if (node.executionStatus === "paused" || node.executionStatus === "completed" || node.integrationStatus === "merged") return false;
    return node.executionStatus === "needs_owner"
        || (node.blockedReasons ?? []).some((reason) => reason.kind === "owner_decision")
        || ownerDecisionSlices(node.nodeId, slices).length > 0;
}
