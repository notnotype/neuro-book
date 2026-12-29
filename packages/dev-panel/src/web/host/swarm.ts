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

export type SnapshotAcceptInput = {
    runId: string;
    stateRevision: number;
    updatedAt: string;
    source?: "live-ledger" | "standby-config";
};

/**
 * 判定入站轮询快照是否比当前已渲染快照更新（S4）：
 * - 禁止从已切入的 `live-ledger` 退回旧 `standby-config`；
 * - 跨 `runId` 时允许 `standby-config -> live-ledger` 升级，同源跨 Run 需 `updatedAt` 不早于当前；
 * - 同 `runId` 按 `stateRevision`（相等时按 `updatedAt`）拒收乱序旧包。
 */
export function shouldAcceptSnapshot(
    current: SnapshotAcceptInput | null,
    incoming: SnapshotAcceptInput,
): boolean {
    if (!current) return true;
    if (current.source === "live-ledger" && incoming.source === "standby-config") {
        return false;
    }
    if (incoming.runId !== current.runId) {
        if (current.source === "standby-config" && incoming.source === "live-ledger") {
            return true;
        }
        return incoming.updatedAt >= current.updatedAt;
    }
    if (incoming.stateRevision > current.stateRevision) return true;
    if (incoming.stateRevision === current.stateRevision && incoming.updatedAt >= current.updatedAt) return true;
    return false;
}

/**
 * 通用默认预选节点启发式（M6，零业务节点硬编码）：
 * 优先「有 2x 真机图且待首审」→「有 2x 真机图」→「待首审」→「有任意截图」→ 首个节点。
 */
export function pickDefaultNodeId(data: SwarmApiStateData): string | null {
    const nodes = data.snapshot.nodes;
    if (nodes.length === 0) return null;
    const hasRealShot = (n: NodeLiveState): boolean =>
        (n.visualEvidence?.latestCaptures ?? []).some(
            (c) => (data.evidenceUrls.captureCategories[c.captureId] ?? "real") === "real",
        );

    const realAndReady = nodes.find((n) => hasRealShot(n) && n.integrationStatus === "ready_for_audit");
    if (realAndReady) return realAndReady.nodeId;
    const withRealShot = nodes.find((n) => hasRealShot(n));
    if (withRealShot) return withRealShot.nodeId;
    const readyAudit = nodes.find((n) => n.integrationStatus === "ready_for_audit");
    if (readyAudit) return readyAudit.nodeId;
    const withAnyShot = nodes.find((n) => (n.visualEvidence?.latestCaptures.length ?? 0) > 0);
    if (withAnyShot) return withAnyShot.nodeId;
    return nodes[0]!.nodeId;
}

export function generateCommandId(prefix: string): string {
    const stamp = Date.now().toString(36);
    const rand = typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID().slice(0, 8)
        : Math.random().toString(36).slice(2, 10);
    return `cmd-${prefix}-${stamp}-${rand}`.slice(0, 64);
}

/** M4 / M2：判断变更请求是否已进入终态。 */
export function isTerminalChangeStatus(status: string): boolean {
    return status === "applied"
        || status === "rejected"
        || status === "approved_promoted"
        || status === "approved"
        || status === "deferred_to_backlog";
}

/** M4：按变更状态机精确判定提案是否允许点「批准」，未就绪时给出人话原因。 */
export function getChangeApprovalGate(
    cr: SwarmStateSnapshot["changeRequests"][number],
    detail: SwarmChangeRequest | undefined,
): {canApprove: boolean; reason: string | null} {
    if (isTerminalChangeStatus(cr.status)) {
        return {canApprove: false, reason: "该提案已完成决策"};
    }
    if (cr.kind === "agent_scope_rfc") {
        if (cr.status !== "pending_owner") {
            return {canApprove: false, reason: "待系统完成校验后进入定夺"};
        }
        return {canApprove: true, reason: null};
    }
    if (cr.kind === "agent_primitive_request") {
        if (detail?.kind === "agent_primitive_request" && detail.primitiveRequestDetail.deduplication.auditDecision === "pending") {
            return {canApprove: false, reason: "待 C-Audit 验重与系统试算"};
        }
        if (cr.status !== "validating") {
            return {canApprove: false, reason: "待系统完成拓扑与预算试算"};
        }
        return {canApprove: true, reason: null};
    }
    if (cr.status !== "validating") {
        return {canApprove: false, reason: "待系统完成拓扑与预算试算"};
    }
    return {canApprove: true, reason: null};
}

/** S5：将 HTTP 状态码与接口报错转换为说人话的下一步指引，不裸露 HTTP 0/202/409。 */
export function formatCommandError(httpStatus: number, rawMessage: string): string {
    if (httpStatus === 0) {
        return "连接已中断，指令状态待确认，恢复连接后会自动同步";
    }
    if (httpStatus === 409) {
        if (rawMessage.includes("验重") || rawMessage.includes("试算") || rawMessage.includes("not_ready_for_approval")) {
            return "该提案尚未完成审计验重与试算，暂不可批准";
        }
        if (rawMessage.includes("不同内容") || rawMessage.includes("command_conflict")) {
            return "指令内容与已提交记录冲突，请核对后重新提交";
        }
        return "提案内容或拓扑已更新，页面已同步最新状态，请重新核对后再操作";
    }
    if (httpStatus === 404) {
        return "目标节点或提案已不存在，请刷新后重试";
    }
    if (httpStatus === 413) {
        return "输入内容过长，请精简后再试";
    }
    return rawMessage || "操作未能提交，请稍后重试";
}

export const LIFECYCLE_LABELS: Record<SwarmStateSnapshot["lifecyclePhase"], {label: string; tone: "neutral" | "info" | "warning" | "success" | "danger"}> = {
    standby: {label: "就绪待命", tone: "info"},
    running: {label: "运行中", tone: "success"},
    draining: {label: "收口排空", tone: "warning"},
    paused: {label: "已暂停", tone: "warning"},
    awaiting_owner_merge: {label: "待主人终审合入", tone: "warning"},
    completed: {label: "已完成", tone: "success"},
    aborted: {label: "已中止", tone: "danger"},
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
    accepted: {label: "已收件", tone: "info"},
    routed: {label: "处理中", tone: "info"},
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

/** S3：将 `base-*` 改造前基线图独立拆出 `baseCaptures`，不再混入「原定案稿」。 */
export function buildNodeEvidenceItems(node: NodeLiveState, data: SwarmApiStateData): {
    references: VisualEvidenceItem[];
    realCaptures: VisualEvidenceItem[];
    designCaptures: VisualEvidenceItem[];
    baseCaptures: VisualEvidenceItem[];
    allItems: VisualEvidenceItem[];
} {
    const references: VisualEvidenceItem[] = [];
    const realCaptures: VisualEvidenceItem[] = [];
    const designCaptures: VisualEvidenceItem[] = [];
    const baseCaptures: VisualEvidenceItem[] = [];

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
            metaText: ref.kind === "prototype-html" ? "活原型" : ref.kind === "gallery-image" ? "定案图集" : ref.kind,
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
        else if (category === "base") baseCaptures.push(item);
        else designCaptures.push(item);
    }

    return {
        references,
        realCaptures,
        designCaptures,
        baseCaptures,
        allItems: [...realCaptures, ...references, ...designCaptures, ...baseCaptures],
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
