import type {
    DagNode,
    DomainTeam,
    HandoffSlice,
    NodeExecutionStatus,
    NodeIntegrationStatus,
    NodeLiveState,
    OwnerCommandIntent,
    OwnerCommandRecord,
    OwnershipPolicy,
    ReadOnlyRef,
    SwarmBudgetPolicy,
    SwarmChangeRequest,
    SwarmStateSnapshot,
    SwarmTopology,
    VisualCapture,
} from "../../swarm/types.js";

/**
 * 4400 蜂群实时视觉总控面板前端视图模型与纯函数辅助。
 * 与 `src/server/swarm-api.ts` 返回形状一一对应，零 Node/Bun 依赖。
 */

export type SwarmEvidenceRefLink = {
    url: string | null;
    kind: ReadOnlyRef["kind"];
    openableInIframe: boolean;
    isImage: boolean;
};

export type SwarmTopologyNodeMeta = {
    id: string;
    title: string;
    description: string | null;
    kind: DagNode["kind"];
    deliverableKind: DagNode["deliverableKind"];
    wave: string;
    parentTeamId: string;
    tier: DagNode["tier"];
    ownedPaths: string[];
    dependsOn: string[];
    heavyClass: DagNode["heavyClass"];
    subBudget: DagNode["subBudget"];
    modelAssignment: DagNode["modelAssignment"] | null;
    acceptance: DagNode["acceptance"];
};

export type SwarmApiStateData = {
    workId: string;
    source: "live-ledger" | "standby-config";
    isolatedWritable: boolean;
    isolatedCheckoutKey: string | null;
    artifactBase: string;
    snapshot: SwarmStateSnapshot;
    topology: {
        swarmId: string;
        topologyRevision: number;
        title: string;
        description: string | null;
        integrationBranch: string;
        integrationWorktreeName: string | null;
        workRef: SwarmTopology["workRef"];
        organization: SwarmTopology["organization"];
        ownershipPolicy: OwnershipPolicy;
        nodes: SwarmTopologyNodeMeta[];
    };
    policy: {
        policyId: string;
        policyVersion: number;
        concurrency: SwarmBudgetPolicy["concurrency"];
        callBudget: SwarmBudgetPolicy["callBudget"];
        hostProfile: SwarmBudgetPolicy["hostProfile"];
        gateBHeavyPermits: SwarmBudgetPolicy["gateBHeavyPermits"];
        activeMode: string;
        modes: SwarmBudgetPolicy["modelRouting"]["modes"];
    };
    evidenceUrls: {
        references: Record<string, SwarmEvidenceRefLink>;
        captures: Record<string, string>;
        captureCategories: Record<string, "real" | "design" | "base">;
    };
    changeRequestDetails: SwarmChangeRequest[];
};

export type SwarmCommandPayload = {
    commandId: string;
    intent: OwnerCommandIntent;
    targetNodeId?: string | null;
    message?: string;
    changeRequestId?: string | null;
    baseTopologyRevision?: number | null;
    requestRevision?: number | null;
    payloadDigest?: string | null;
    ownerProposal?: {
        title: string;
        description: string;
        targetTeamId?: string;
        estimatedCalls?: number;
        backwardCompatible?: boolean;
        breakingMigrationPlan?: string | null;
    };
};

export type SwarmCommandResponse = {
    workId: string;
    runId: string;
    idempotentReplay: boolean;
    command: OwnerCommandRecord;
};

export type VisualEvidenceItem = {
    id: string;
    label: string;
    sourceKind: "capture" | "prototype-html" | "gallery-image" | "doc";
    category: "real" | "design" | "base" | "reference";
    theme: "light" | "dark" | "any";
    url: string | null;
    openableInIframe: boolean;
    isImage: boolean;
    metaText: string;
    capture?: VisualCapture;
    ref?: ReadOnlyRef;
};

/** 判定入站轮询快照是否比当前已渲染快照更新（按 `runId + stateRevision` 拒收乱序回包）。 */
export function shouldAcceptSnapshot(
    current: {runId: string; stateRevision: number; updatedAt: string} | null,
    incoming: {runId: string; stateRevision: number; updatedAt: string},
): boolean {
    if (!current) return true;
    if (incoming.runId !== current.runId) return true;
    if (incoming.stateRevision > current.stateRevision) return true;
    if (incoming.stateRevision === current.stateRevision && incoming.updatedAt >= current.updatedAt) return true;
    return false;
}

/** 默认预选节点：优先 `S4-Workflow`，否则首个拥有真实 2x 截图或待审计的节点，再退回首个节点。 */
export function pickDefaultNodeId(data: SwarmApiStateData): string | null {
    const nodes = data.snapshot.nodes;
    if (nodes.length === 0) return null;
    const s4 = nodes.find((n) => n.nodeId === "S4-Workflow");
    if (s4) return s4.nodeId;
    const withRealShot = nodes.find((n) => (n.visualEvidence?.latestCaptures.length ?? 0) > 0);
    if (withRealShot) return withRealShot.nodeId;
    const readyAudit = nodes.find((n) => n.integrationStatus === "ready_for_audit");
    if (readyAudit) return readyAudit.nodeId;
    return nodes[0]!.nodeId;
}

export function generateCommandId(prefix: string): string {
    const stamp = Date.now().toString(36);
    const rand = typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID().slice(0, 8)
        : Math.random().toString(36).slice(2, 10);
    return `cmd-${prefix}-${stamp}-${rand}`.slice(0, 64);
}

export const LIFECYCLE_LABELS: Record<SwarmStateSnapshot["lifecyclePhase"], {label: string; tone: "neutral" | "info" | "warning" | "success" | "danger"}> = {
    standby: {label: "STANDBY 就绪待命", tone: "info"},
    running: {label: "RUNNING 运行中", tone: "success"},
    draining: {label: "DRAINING 收口排空", tone: "warning"},
    paused: {label: "PAUSED 已暂停", tone: "warning"},
    awaiting_owner_merge: {label: "待主人终审合入", tone: "warning"},
    completed: {label: "COMPLETED 已完成", tone: "success"},
    aborted: {label: "ABORTED 已中止", tone: "danger"},
};

export const NODE_EXEC_LABELS: Record<NodeExecutionStatus, {label: string; tone: "neutral" | "info" | "warning" | "success" | "danger"}> = {
    standby: {label: "待命", tone: "neutral"},
    running: {label: "运行中", tone: "info"},
    reflecting: {label: "反思返工", tone: "warning"},
    auditing: {label: "独立审计", tone: "info"},
    external_running: {label: "交接态", tone: "warning"},
    completed: {label: "已完成", tone: "success"},
    needs_owner: {label: "待主人决断", tone: "danger"},
    paused: {label: "已暂停", tone: "neutral"},
};

export const NODE_INTEGRATION_LABELS: Record<NodeIntegrationStatus, {label: string; tone: "neutral" | "info" | "warning" | "success" | "danger"}> = {
    not_queued: {label: "未入列", tone: "neutral"},
    blocked_by_deps: {label: "等待前置", tone: "neutral"},
    ready_for_audit: {label: "待首审", tone: "success"},
    queued_merge: {label: "排队总装", tone: "info"},
    merged: {label: "已合入", tone: "success"},
    conflict_bounced: {label: "冲突退回", tone: "danger"},
    tooling_only: {label: "工具链", tone: "neutral"},
};

export const DISPOSITION_LABELS: Record<HandoffSlice["disposition"], {label: string; tone: "neutral" | "info" | "warning" | "success" | "danger"}> = {
    ready_for_audit: {label: "已交稿 · 待首审", tone: "success"},
    freeze_overlap: {label: "已交稿 · 含冻结锁", tone: "warning"},
    split_required: {label: "需拆包", tone: "warning"},
    awaiting_owner_decision: {label: "待主人定夺", tone: "danger"},
    merged_consumed: {label: "已合入消项", tone: "neutral"},
    in_progress: {label: "推进中", tone: "info"},
};

export const COMMAND_STATUS_LABELS: Record<OwnerCommandRecord["status"], {label: string; tone: "neutral" | "info" | "warning" | "success" | "danger"}> = {
    accepted: {label: "已收件 202", tone: "info"},
    routed: {label: "已路由 L0", tone: "info"},
    applied: {label: "已执行", tone: "success"},
    rejected: {label: "已拒绝", tone: "danger"},
    stale: {label: "已过期", tone: "warning"},
};

export const COMMAND_INTENT_LABELS: Record<OwnerCommandIntent, string> = {
    feedback: "插嘴指令",
    approve_change: "批准变更",
    reject_change: "拒绝变更",
    defer_change: "暂缓变更",
    pause: "暂停",
    resume: "恢复",
    cancel: "取消",
    inject_feature: "新增业务需求",
    inject_core: "新增核心插单",
    approve_final_merge: "批准总装合入",
};

export function sliceHighlightForNode(nodeId: string, slices: readonly HandoffSlice[]): string | null {
    const active = slices.filter((s) => s.nodeId === nodeId && s.state !== "released" && s.disposition !== "merged_consumed");
    if (active.length === 0) return null;
    const primary = active[0]!;
    const sha = primary.knownHeadSha ? `@ ${primary.knownHeadSha.slice(0, 10)}` : "";
    if (primary.disposition === "ready_for_audit") {
        return `已交稿 ${sha} · 第一优先待首审`.trim();
    }
    if (primary.disposition === "freeze_overlap") {
        return `已交稿 ${sha} · 含跨插件冻结锁`.trim();
    }
    return `${DISPOSITION_LABELS[primary.disposition].label} ${sha}`.trim();
}

export function buildNodeEvidenceItems(node: NodeLiveState, data: SwarmApiStateData): {
    references: VisualEvidenceItem[];
    realCaptures: VisualEvidenceItem[];
    designCaptures: VisualEvidenceItem[];
    allItems: VisualEvidenceItem[];
} {
    const references: VisualEvidenceItem[] = [];
    const realCaptures: VisualEvidenceItem[] = [];
    const designCaptures: VisualEvidenceItem[] = [];

    for (const ref of node.visualEvidence?.references ?? []) {
        const link = data.evidenceUrls.references[ref.path];
        const sourceKind: VisualEvidenceItem["sourceKind"] = ref.kind === "prototype-html"
            ? "prototype-html"
            : ref.kind === "gallery-image"
                ? "gallery-image"
                : "doc";
        references.push({
            id: `ref:${ref.path}`,
            label: ref.label,
            sourceKind,
            category: "reference",
            theme: ref.label.includes("暗色") || ref.path.includes("dark") ? "dark" : "light",
            url: link?.url ?? null,
            openableInIframe: link?.openableInIframe ?? false,
            isImage: link?.isImage ?? false,
            metaText: ref.kind === "prototype-html" ? "4401 活原型" : ref.kind === "gallery-image" ? "定案图集" : ref.kind,
            ref,
        });
    }

    for (const cap of node.visualEvidence?.latestCaptures ?? []) {
        const url = data.evidenceUrls.captures[cap.captureId] ?? null;
        const category = data.evidenceUrls.captureCategories[cap.captureId] ?? "real";
        const item: VisualEvidenceItem = {
            id: `cap:${cap.captureId}`,
            label: cap.label,
            sourceKind: "capture",
            category,
            theme: cap.theme,
            url,
            openableInIframe: false,
            isImage: true,
            metaText: `${cap.theme === "dark" ? "暗色" : "亮色"} · ${cap.dpr}x · ${cap.commitSha.slice(0, 10)}`,
            capture: cap,
        };
        if (category === "real") realCaptures.push(item);
        else designCaptures.push(item);
    }

    return {
        references,
        realCaptures,
        designCaptures,
        allItems: [...realCaptures, ...references, ...designCaptures],
    };
}

export function formatShortTime(iso: string | null | undefined): string {
    if (!iso) return "—";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    const pad = (n: number) => String(n).padStart(2, "0");
    return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export function teamForNode(nodeId: string, teams: readonly DomainTeam[], nodes: readonly SwarmTopologyNodeMeta[]): DomainTeam | null {
    const meta = nodes.find((n) => n.id === nodeId);
    if (!meta) return null;
    return teams.find((t) => t.teamId === meta.parentTeamId) ?? null;
}
