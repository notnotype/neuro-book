import type {
    DagNode,
    DomainTeam,
    HandoffSlice,
    MergeTicket,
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

export type ChangeDecisionReceipt = {
    /** 收件成功时记下指令号；收件箱里这条指令有了结果，回执就过期。 */
    commandId?: string;
    status: "ok" | "conflict" | "error";
    httpStatus: number;
    message: string;
};

/** S9：供总控台各零件复用的 nb-ui Button（cn 合并）纸面与状态描边令牌类，消除各处手写 .nb-btn。 */
export const SWARM_BTN_PAPER_SM =
    "h-[calc(var(--control-h-sm)-1px)] gap-1.5 rounded-[var(--radius-button-sm)] border-[var(--border-color)] bg-[var(--bg-panel)] px-2.5 text-[length:12px] text-[color:var(--text-main)] shadow-[0_1px_2px_color-mix(in_srgb,var(--shadow-color)_6%,transparent)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)]";

export const SWARM_BTN_APPROVE_SM =
    "h-[calc(var(--control-h-sm)-1px)] gap-1.5 rounded-[var(--radius-button-sm)] border-[var(--status-success-border)] bg-[var(--status-success-bg)] px-2.5 text-[length:12px] text-[color:var(--status-success)] hover:bg-[color-mix(in_srgb,var(--status-success)_19%,transparent)]";

export const SWARM_BTN_QUIET_SM =
    "h-[calc(var(--control-h-sm)-1px)] gap-1.5 rounded-[var(--radius-button-sm)] px-2 text-[length:12px]";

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
            return {canApprove: false, reason: "待独立审计验重与系统试算"};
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

/** M2：跨浮层与检视抽屉共用的变更提案在途/已收件防重复锁判定。 */
export function findPendingChangeDecision(
    requestId: string,
    ownerCommands: readonly OwnerCommandRecord[],
    receipts: Readonly<Record<string, ChangeDecisionReceipt>> = {},
): string | null {
    const receipt = receipts[requestId];
    if (receipt?.status === "ok") return receipt.message;
    for (const cmd of ownerCommands) {
        if (cmd.targetEntityId !== requestId) continue;
        if (cmd.status !== "accepted" && cmd.status !== "routed") continue;
        if (cmd.intent === "approve_change" || cmd.intent === "reject_change" || cmd.intent === "defer_change") {
            const label = cmd.intent === "approve_change" ? "批准" : cmd.intent === "reject_change" ? "拒绝" : "暂缓";
            return `已收件（${label}），等待总管处理`;
        }
    }
    return null;
}

/** M2：跨总装站台与检视抽屉共用的终审合入在途/已收件防重复锁判定。 */
export function findPendingFinalMerge(
    ownerCommands: readonly OwnerCommandRecord[],
    receipt?: ChangeDecisionReceipt | null,
): string | null {
    if (receipt?.status === "ok") return receipt.message;
    for (const cmd of ownerCommands) {
        if (cmd.intent !== "approve_final_merge") continue;
        if (cmd.status === "accepted" || cmd.status === "routed") {
            return "已收件（批准终审合入），等待总装执行";
        }
    }
    return null;
}

/** S3：判定检视抽屉内某节点是否应展示终审合入快捷放行条（仅限终验门禁或队尾总装目标，不对无关节点滥显）。 */
export function isNodeEligibleForFinalMerge(node: NodeLiveState, snap: SwarmStateSnapshot): boolean {
    if (snap.lifecyclePhase !== "awaiting_owner_merge") return false;
    const hasGateNodes = snap.nodes.some((n) => n.deliverableKind === "gate");
    if (hasGateNodes) {
        return node.deliverableKind === "gate";
    }
    if (snap.integrationBranch.mergeQueue.length > 0) {
        return snap.integrationBranch.mergeQueue.some((t) => t.nodeId === node.nodeId);
    }
    const merged = snap.integrationBranch.mergedNodeIds;
    return merged.length > 0 && merged[merged.length - 1] === node.nodeId;
}

/**
 * R2-3：为检视抽屉挑选当前节点关联的原语申购或范围变更提案：
 * 1) 第一遍优先返回尚未拍板（无 `ok` 回执且无在途 `accepted/routed` 审批指令）且已过查重可立即批准的提案，避免拍完第 1 条挡住同节点第 2 条；
 * 2) 第二遍回退返回带近期回执或在途指令的提案，确保刚拍完时原地回执依然可见。
 */
export function pickRelatedNodeChangeRequest(
    nodeId: string,
    changeRequests: SwarmStateSnapshot["changeRequests"],
    changeRequestDetails: readonly SwarmChangeRequest[],
    ownerCommands: readonly OwnerCommandRecord[],
    receipts: Readonly<Record<string, ChangeDecisionReceipt>> = {},
): SwarmStateSnapshot["changeRequests"][number] | null {
    const detailMap = new Map(changeRequestDetails.map((d) => [d.requestId, d]));
    const belongsToNode = (cr: SwarmStateSnapshot["changeRequests"][number]): boolean => {
        const detail = detailMap.get(cr.requestId);
        const fromNode = detail?.kind === "agent_primitive_request"
            ? detail.primitiveRequestDetail.requestingNodeId
            : cr.submittedBy;
        return fromNode === nodeId;
    };

    for (const cr of changeRequests) {
        if (!belongsToNode(cr)) continue;
        if (isTerminalChangeStatus(cr.status)) continue;
        const detail = detailMap.get(cr.requestId);
        if (!getChangeApprovalGate(cr, detail).canApprove) continue;
        if (findPendingChangeDecision(cr.requestId, ownerCommands, receipts)) continue;
        return cr;
    }

    for (const cr of changeRequests) {
        if (!belongsToNode(cr)) continue;
        if (receipts[cr.requestId]) return cr;
        if (!isTerminalChangeStatus(cr.status) && findPendingChangeDecision(cr.requestId, ownerCommands, receipts)) {
            return cr;
        }
    }

    return null;
}

/**
 * R2-2：每接受一份快照就清理已失效的本机决策回执。`ok` 回执会锁住按钮，下面任一情况要放开：
 * - 回执对应的指令已是 `applied`、`rejected` 或 `stale`（指令有结果时 `stateRevision` 不一定推进）；
 * - 提案已进入终态或不再存在于快照中（`crReceipts`）；
 * - 生命周期已离开 `awaiting_owner_merge`（`finalMergeReceipt`）。
 */
export function pruneStaleDecisionReceipts(
    snap: SwarmStateSnapshot,
    crReceipts: Readonly<Record<string, ChangeDecisionReceipt>>,
    finalMergeReceipt: ChangeDecisionReceipt | null,
): {
    crReceipts: Record<string, ChangeDecisionReceipt>;
    finalMergeReceipt: ChangeDecisionReceipt | null;
} {
    const settled = new Set(snap.ownerCommands
        .filter((cmd) => cmd.status === "applied" || cmd.status === "rejected" || cmd.status === "stale")
        .map((cmd) => cmd.commandId));
    const isSettled = (receipt: ChangeDecisionReceipt) => receipt.commandId !== undefined && settled.has(receipt.commandId);
    const crMap = new Map(snap.changeRequests.map((cr) => [cr.requestId, cr]));
    const nextCrReceipts: Record<string, ChangeDecisionReceipt> = {};
    for (const [reqId, receipt] of Object.entries(crReceipts)) {
        const cr = crMap.get(reqId);
        if (!cr || isTerminalChangeStatus(cr.status) || isSettled(receipt)) continue;
        nextCrReceipts[reqId] = receipt;
    }

    let nextFinalMerge = finalMergeReceipt;
    if (nextFinalMerge && (snap.lifecyclePhase !== "awaiting_owner_merge" || isSettled(nextFinalMerge))) {
        nextFinalMerge = null;
    }
    return {
        crReceipts: nextCrReceipts,
        finalMergeReceipt: nextFinalMerge,
    };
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
        const themeWord = cap.theme === "dark" ? "暗色" : "亮色";
        const metaParts: string[] = [];
        if (!cap.label.includes(themeWord)) metaParts.push(themeWord);
        if (!/2[x×]/iu.test(cap.label)) metaParts.push(`${cap.dpr}×`);
        if (cap.width > 1 && cap.height > 1) metaParts.push(`${cap.width}×${cap.height}`);
        if (cap.commitSha && cap.commitSha !== "unknown") metaParts.push(cap.commitSha.slice(0, 8));
        const item: VisualEvidenceItem = {
            id: `cap:${cap.captureId}`,
            label: cap.label,
            sourceKind: "capture",
            category,
            theme: cap.theme,
            url,
            openableInIframe: false,
            isImage: true,
            metaText: metaParts.join(" · "),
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

/**
 * 为 16:10 横屏审片舞台、视觉展板与泳道微缩帧挑选最佳代表实拍图索引：
 * 优先「横屏桌面且匹配当前亮暗主题」→「任意横屏桌面」→「匹配当前主题」→ 首张（0），避免窄竖屏手机图在 16:10 画幅两侧留黑。
 */
export function pickLeadRealCaptureIndex(
    items: readonly VisualEvidenceItem[],
    preferredTheme: "light" | "dark" = "light",
): number {
    if (items.length <= 1) return 0;
    const isLandscape = (item: VisualEvidenceItem): boolean => {
        if (!item.capture) return true;
        if (item.capture.viewport === "mobile") return false;
        return item.capture.width >= item.capture.height;
    };
    const themedLandscape = items.findIndex((item) => isLandscape(item) && item.theme === preferredTheme);
    if (themedLandscape >= 0) return themedLandscape;
    const anyLandscape = items.findIndex((item) => isLandscape(item));
    if (anyLandscape >= 0) return anyLandscape;
    const themedAny = items.findIndex((item) => item.theme === preferredTheme);
    if (themedAny >= 0) return themedAny;
    return 0;
}

const SCENE_KEYWORD_ALIASES: Readonly<Record<string, readonly string[]>> = {
    agents: ["agents", "agent"],
    agent: ["agent", "agents"],
    writing: ["writing", "写作"],
    world: ["world", "世界"],
    timeline: ["timeline", "时间线"],
    scene: ["scene", "写作景", "场景"],
    story: ["story", "剧情"],
    foreshadow: ["foreshadow", "伏笔"],
    people: ["people", "人物", "角色"],
    toc: ["toc", "目录"],
    lore: ["lore", "设定"],
    now: ["now", "此刻"],
};

/** M4：去掉 `^(real|design|base)-` 与 `-(light|dark)$` 归一化截图场景键。 */
export function normalizeCaptureSceneKey(rawScene: string): string {
    const noExt = rawScene.replace(/\.[a-z0-9]+$/iu, "").trim().toLowerCase();
    return noExt
        .replace(/^(?:real|design|base)[-_]+/u, "")
        .replace(/[-_]+(?:light|dark)$/u, "")
        .replace(/^[-_]+|[-_]+$/gu, "");
}

function extractItemSceneKey(item: VisualEvidenceItem): string {
    if (item.capture?.scene) {
        return normalizeCaptureSceneKey(item.capture.scene);
    }
    if (item.ref?.path) {
        const seg = item.ref.path.split("/").pop() ?? "";
        const base = seg.replace(/\.[a-z0-9]+$/iu, "");
        if (base && !/^(?:index|readme|[a-z]+-[a-z]-\d+)$/iu.test(base)) {
            return normalizeCaptureSceneKey(base);
        }
    }
    return "";
}

function extractSemanticTokensFromLabel(label: string): string[] {
    const lower = label.toLowerCase();
    const out: string[] = [];
    for (const [canonical, aliases] of Object.entries(SCENE_KEYWORD_ALIASES)) {
        if (canonical === "agent") continue;
        if (aliases.some((kw) => lower.includes(kw))) {
            out.push(canonical);
        }
    }
    return out;
}

/**
 * M4：为 0ms 瞬切与并排对照在目标候选列表中寻找同场景配对项：
 * 1) 归一化场景键精确相等（同主题优先 → 跨主题回退）；
 * 2) 复合文件名词元或图集语义词元完整命中（同主题优先 → 跨主题回退）；
 * 3) 无同场景项时返回 `{index: -1, exactScene: false}`，供界面显式提示「无同场景定案原稿」。
 */
export function findPairedEvidenceIndex(
    source: VisualEvidenceItem | null,
    candidates: readonly VisualEvidenceItem[],
): {index: number; exactScene: boolean} {
    if (!source || candidates.length === 0) return {index: -1, exactScene: false};
    const srcKey = extractItemSceneKey(source);
    const candKeys = candidates.map((c) => extractItemSceneKey(c));

    if (srcKey) {
        const exactThemed = candidates.findIndex((c, idx) => candKeys[idx] === srcKey && c.theme === source.theme);
        if (exactThemed >= 0) return {index: exactThemed, exactScene: true};
        const exactAny = candidates.findIndex((_, idx) => candKeys[idx] === srcKey);
        if (exactAny >= 0) return {index: exactAny, exactScene: true};
    }

    const srcTokens = srcKey
        ? srcKey.split(/[-_]+/u).filter(Boolean)
        : extractSemanticTokensFromLabel(source.label);

    if (srcTokens.length > 0) {
        const matchesAllTokens = (cand: VisualEvidenceItem, candKey: string): boolean => {
            const candTokens = candKey ? candKey.split(/[-_]+/u).filter(Boolean) : [];
            const candLabelLower = cand.label.toLowerCase();
            return srcTokens.every((tok) => {
                const aliases = SCENE_KEYWORD_ALIASES[tok] ?? [tok];
                return candTokens.some((ct) => aliases.includes(ct))
                    || aliases.some((kw) => candLabelLower.includes(kw));
            });
        };
        const tokenThemed = candidates.findIndex((c, idx) => c.theme === source.theme && matchesAllTokens(c, candKeys[idx]!));
        if (tokenThemed >= 0) return {index: tokenThemed, exactScene: true};
        const tokenAny = candidates.findIndex((c, idx) => matchesAllTokens(c, candKeys[idx]!));
        if (tokenAny >= 0) return {index: tokenAny, exactScene: true};
    }

    return {index: -1, exactScene: false};
}

/**
 * R2-1：当前选中的真机图与定案原稿是否同场景。两个方向任一配上就算：配对优先同主题，
 * 只查一个方向时，一边只有单一主题、另一边亮暗两张，点选另一主题那张会被误判为不同场景。
 */
export function isCurrentEvidencePairExact(
    realCandidates: readonly VisualEvidenceItem[],
    selectedRealIndex: number,
    designCandidates: readonly VisualEvidenceItem[],
    selectedDesignIndex: number,
): {hasBothSides: boolean; exactScene: boolean} {
    if (realCandidates.length === 0 || designCandidates.length === 0) {
        return {hasBothSides: false, exactScene: true};
    }
    const pairsWith = (source: VisualEvidenceItem | undefined, candidates: readonly VisualEvidenceItem[], index: number) => {
        const match = findPairedEvidenceIndex(source ?? null, candidates);
        return match.exactScene && match.index === index;
    };
    return {
        hasBothSides: true,
        exactScene: pairsWith(realCandidates[selectedRealIndex], designCandidates, selectedDesignIndex)
            || pairsWith(designCandidates[selectedDesignIndex], realCandidates, selectedRealIndex),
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

export type SwarmMainViewMode = "swimlane" | "gallery" | "org";
export type SwarmVisualTone = "running" | "review" | "decision" | "merged" | "paused" | "standby" | "external";

export type SwimlaneBarLayout = {
    left: number;
    width: number;
    fillPct: number;
    pctLabel: string;
    actionText: string;
    tone: SwarmVisualTone;
    badgeLabel: string;
};

export type CausalChainSet = {
    focusId: string;
    ancestors: Set<string>;
    descendants: Set<string>;
    activeEdges: Set<string>;
};

export type SwimlaneTeamRow = {
    teamId: string;
    shortCode: string;
    displayName: string;
    allocatedCalls: number;
    spentCalls: number;
    maxParallelAgents: number;
    roleSummary: string;
    nodes: NodeLiveState[];
};

export function cleanTeamShortCode(teamId: string): string {
    const idx = teamId.indexOf("-");
    return idx > 0 ? teamId.slice(0, idx) : teamId;
}

export function cleanTeamDisplayName(name: string): string {
    return name.replace(/战队$/u, "").trim() || name;
}

/** 将拓扑节点按领域战队分组为并行泳道行；若存在未落入已知战队的动态节点则自动补兜底行，确保零遗漏。 */
export function groupNodesIntoSwimlanes(data: SwarmApiStateData): SwimlaneTeamRow[] {
    const snap = data.snapshot;
    const teams = data.topology.organization.l1DomainTeams;
    const liveById = new Map(snap.teams.map((t) => [t.teamId, t]));
    const assigned = new Set<string>();
    const rows: SwimlaneTeamRow[] = [];

    for (const team of teams) {
        const teamNodes = snap.nodes.filter((n) => n.parentTeamId === team.teamId);
        for (const n of teamNodes) assigned.add(n.nodeId);
        const live = liveById.get(team.teamId);
        rows.push({
            teamId: team.teamId,
            shortCode: cleanTeamShortCode(team.teamId),
            displayName: cleanTeamDisplayName(team.name),
            allocatedCalls: team.subBudget.allocatedCalls,
            spentCalls: live?.spentCalls ?? 0,
            maxParallelAgents: team.subBudget.maxParallelAgents,
            roleSummary: team.description ?? (team.ownedPaths.slice(0, 2).join("、") || "正交隔离工作区"),
            nodes: teamNodes,
        });
    }

    const unassigned = snap.nodes.filter((n) => !assigned.has(n.nodeId));
    if (unassigned.length > 0) {
        rows.push({
            teamId: "dyn-pool",
            shortCode: "DYN",
            displayName: "动态热插席位",
            allocatedCalls: snap.cockpit.budget.pools.dynamicReserve.allocated,
            spentCalls: snap.cockpit.budget.pools.dynamicReserve.spent,
            maxParallelAgents: Math.max(1, unassigned.length),
            roleSummary: "运行期动态注入任务",
            nodes: unassigned,
        });
    }
    return rows;
}

export function resolveNodeVisualTone(
    node: NodeLiveState,
    slices: readonly HandoffSlice[] = [],
    hasRealCaptures = false,
): SwarmVisualTone {
    if (node.executionStatus === "paused") return "paused";
    if (node.integrationStatus === "merged" || node.executionStatus === "completed") return "merged";
    if (
        node.executionStatus === "needs_owner"
        || node.integrationStatus === "conflict_bounced"
        || node.blockedReasons.some((b) => b.kind === "owner_decision")
    ) {
        return "decision";
    }
    const activeSlices = slices.filter((s) => s.nodeId === node.nodeId && s.state !== "released" && s.disposition !== "merged_consumed");
    const sliceDelivered = activeSlices.some((s) => s.disposition === "ready_for_audit" || s.disposition === "freeze_overlap" || s.state === "delivered");
    if (
        node.integrationStatus === "ready_for_audit"
        || node.integrationStatus === "queued_merge"
        || node.executionStatus === "auditing"
        || sliceDelivered
        || (node.executionStatus === "external_running" && hasRealCaptures)
    ) {
        return "review";
    }
    if (node.executionStatus === "running" || node.executionStatus === "reflecting") {
        return "running";
    }
    if (node.executionStatus === "external_running") {
        return "external";
    }
    return "standby";
}

export function resolveNodeBadgeLabel(
    node: NodeLiveState,
    slices: readonly HandoffSlice[] = [],
    hasRealCaptures = false,
): string {
    if (node.executionStatus === "paused") return "已暂停";
    if (node.integrationStatus === "merged") return "已合入";
    if (node.executionStatus === "completed") return "已完成";
    if (node.integrationStatus === "conflict_bounced") return "冲突退回";
    if (node.executionStatus === "needs_owner" || node.blockedReasons.some((b) => b.kind === "owner_decision")) {
        return "待拍板";
    }
    if (node.integrationStatus === "queued_merge") return "排队总装";
    if (node.integrationStatus === "ready_for_audit" || node.executionStatus === "auditing") {
        return "已交稿·待审";
    }
    const activeSlices = slices.filter((s) => s.nodeId === node.nodeId && s.state !== "released" && s.disposition !== "merged_consumed");
    if (activeSlices.some((s) => s.disposition === "freeze_overlap")) return "已交稿·冻结锁";
    if (activeSlices.some((s) => s.disposition === "ready_for_audit" || s.state === "delivered")) return "已交稿·待复核";
    if (node.executionStatus === "reflecting") return "反思返工";
    if (node.executionStatus === "running") return "进行中";
    if (node.executionStatus === "external_running") {
        return hasRealCaptures ? "已交稿·待复核" : "外部观测";
    }
    if (node.deliverableKind === "gate") return "终验守候";
    if (node.integrationStatus === "blocked_by_deps" || node.canonicalDependsOn.length > 0) return "等待前置";
    return "就绪待命";
}

/**
 * 100% 通用计算单个节点在三阶段泳道轨道（底座就绪 0..26.8% / 并行实装 26.8..69.0% / 独立审计 69.0..100%）上的几何跨度与人话现状摘要。
 * 零硬编码任何节点名、战队名或 Work ID。
 */
export function computeSwimlaneBarLayout(node: NodeLiveState, data: SwarmApiStateData): SwimlaneBarLayout {
    const snap = data.snapshot;
    const nodeById = new Map(snap.nodes.map((n) => [n.nodeId, n]));
    const topoMeta = data.topology.nodes.find((n) => n.id === node.nodeId);
    const realShotCount = (node.visualEvidence?.latestCaptures ?? []).filter(
        (c) => (data.evidenceUrls.captureCategories[c.captureId] ?? "real") === "real",
    ).length;
    const tone = resolveNodeVisualTone(node, snap.handoffSlices, realShotCount > 0);
    const badgeLabel = resolveNodeBadgeLabel(node, snap.handoffSlices, realShotCount > 0);

    // 计算同层依赖深度以在同阶段内自然错位（例如 Tier 2 中终验节点依赖壳层节点）
    let sameTierDepth = 0;
    const seen = new Set<string>();
    const walkSameTier = (cur: NodeLiveState): number => {
        if (seen.has(cur.nodeId)) return 0;
        seen.add(cur.nodeId);
        let maxD = 0;
        for (const depId of cur.canonicalDependsOn) {
            const dep = nodeById.get(depId);
            if (dep && dep.tier === cur.tier) {
                maxD = Math.max(maxD, 1 + walkSameTier(dep));
            }
        }
        return maxD;
    };
    sameTierDepth = walkSameTier(node);

    let fillPct = 0;
    let pctLabel = "";
    const maxCalls = topoMeta?.subBudget.maxCalls ?? 0;
    if (node.integrationStatus === "merged" || node.executionStatus === "completed") {
        fillPct = 100;
        pctLabel = "100%";
    } else if (tone === "review") {
        fillPct = 100;
        pctLabel = "";
    } else if (node.executionStatus === "running" || node.executionStatus === "reflecting" || node.executionStatus === "auditing") {
        if (maxCalls > 0 && node.callsSpent > 0) {
            fillPct = Math.min(94, Math.max(18, Math.round((node.callsSpent / maxCalls) * 100)));
        } else {
            fillPct = node.executionStatus === "auditing" ? 85 : node.executionStatus === "reflecting" ? 60 : 45;
        }
        pctLabel = `${fillPct}%`;
    } else if (tone === "decision") {
        fillPct = 56;
        pctLabel = "";
    } else if (tone === "external") {
        fillPct = 24;
        pctLabel = "";
    }

    let left = 28.2;
    let width = 34.8;
    if (node.tier === 0) {
        const shift = Math.min(3.2, sameTierDepth * 1.8);
        left = 1.2 + shift;
        width = 24.4 - shift;
    } else if (node.tier === 1) {
        left = 28.2;
        if (tone === "review" || tone === "merged") {
            width = 70.2;
        } else if (fillPct > 0) {
            width = Number((31.5 + (fillPct / 100) * 7.5).toFixed(1));
        } else if (node.canonicalDependsOn.length === 0) {
            width = 36.2;
        } else {
            width = 34.5;
        }
    } else {
        const shift = Math.min(8.8, sameTierDepth * 4.4);
        left = 70.0 + shift;
        width = 28.4 - shift;
    }

    // 生成紧凑直白的单行工序/状态摘要
    const activeSlices = snap.handoffSlices.filter(
        (s) => s.nodeId === node.nodeId && s.state !== "released" && s.disposition !== "merged_consumed",
    );
    const primCount = data.changeRequestDetails.filter(
        (d) => d.kind === "agent_primitive_request"
            && d.status !== "rejected"
            && d.status !== "applied"
            && d.primitiveRequestDetail.requestingNodeId === node.nodeId,
    ).length;

    const parts: string[] = [];
    if (realShotCount > 0) {
        parts.push(`${realShotCount} 张 2× 实拍已就绪`);
    }
    if (primCount > 0) {
        parts.push(`${primCount} 项原语申购`);
    }
    if (activeSlices.length > 0) {
        const primary = activeSlices[0]!;
        const sha = primary.knownHeadSha ? `@ ${primary.knownHeadSha.slice(0, 8)}` : "";
        const disp = DISPOSITION_LABELS[primary.disposition]?.label ?? primary.disposition;
        parts.push(`${disp} ${sha}`.trim());
    } else if (node.blockedReasons.length > 0) {
        parts.push(node.blockedReasons[0]!.detail);
    } else if (node.executionRef.branch) {
        parts.push(`分支 ${node.executionRef.branch}`);
    } else if (topoMeta?.description) {
        parts.push(topoMeta.description);
    } else if (node.deliverableKind === "tooling") {
        parts.push("总控底座与隔离账本通道");
    } else if (node.deliverableKind === "gate") {
        parts.push("全站交付物终验回归门禁");
    } else {
        parts.push("隔离工作区已登记，按拓扑顺序推进");
    }

    return {
        left,
        width,
        fillPct,
        pctLabel,
        actionText: parts.join(" · "),
        tone,
        badgeLabel,
    };
}

/** 双向递归计算聚焦节点的全部上游祖先、下游后代与关联总装输送边。 */
export function computeCausalChain(
    focusId: string,
    nodes: readonly NodeLiveState[],
    mergedNodeIds: readonly string[],
    mergeQueue: readonly MergeTicket[],
): CausalChainSet {
    const byId = new Map(nodes.map((n) => [n.nodeId, n]));
    const ancestors = new Set<string>();
    const descendants = new Set<string>();
    const activeEdges = new Set<string>();

    const walkUp = (id: string) => {
        const cur = byId.get(id);
        if (!cur) return;
        for (const depId of cur.canonicalDependsOn) {
            if (!byId.has(depId)) continue;
            activeEdges.add(`${depId}->${id}`);
            if (!ancestors.has(depId)) {
                ancestors.add(depId);
                walkUp(depId);
            }
        }
    };

    const walkDown = (id: string) => {
        for (const n of nodes) {
            if (n.canonicalDependsOn.includes(id)) {
                activeEdges.add(`${id}->${n.nodeId}`);
                if (!descendants.has(n.nodeId)) {
                    descendants.add(n.nodeId);
                    walkDown(n.nodeId);
                }
            }
        }
    };

    walkUp(focusId);
    walkDown(focusId);

    if (mergedNodeIds.includes(focusId) || mergeQueue.some((t) => t.nodeId === focusId)) {
        activeEdges.add(`${focusId}=>train:${focusId}`);
    }

    return {focusId, ancestors, descendants, activeEdges};
}

/** S02 走廊感知平滑 SVG 三次贝塞尔路径生成：控制点严格落在净空走廊内，确保零穿卡、零打结。 */
export function buildSmoothCorridorCurve(
    p1: {x: number; y: number},
    p2: {x: number; y: number},
    mode: "corridor" | "drop" | "elbow" = "corridor",
): string {
    const dx = p2.x - p1.x;
    const dy = p2.y - p1.y;
    if (mode === "elbow") {
        return `M ${p1.x.toFixed(1)} ${p1.y.toFixed(1)} C ${p1.x.toFixed(1)} ${p2.y.toFixed(1)}, ${(p1.x + dx * 0.35).toFixed(1)} ${p2.y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
    }
    if (mode === "drop") {
        return `M ${p1.x.toFixed(1)} ${p1.y.toFixed(1)} C ${p1.x.toFixed(1)} ${(p1.y + dy * 0.65).toFixed(1)}, ${p1.x.toFixed(1)} ${p2.y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
    }
    if (Math.abs(dy) < 3) {
        return `M ${p1.x.toFixed(1)} ${p1.y.toFixed(1)} L ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
    }
    if (dx >= 8) {
        const c1x = p1.x + dx * 0.52;
        const c2x = p2.x - dx * 0.48;
        return `M ${p1.x.toFixed(1)} ${p1.y.toFixed(1)} C ${c1x.toFixed(1)} ${p1.y.toFixed(1)}, ${c2x.toFixed(1)} ${p2.y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
    }
    const bend = Math.max(12, Math.min(26, Math.abs(dy) * 0.3));
    return `M ${p1.x.toFixed(1)} ${p1.y.toFixed(1)} C ${(p1.x - bend).toFixed(1)} ${p1.y.toFixed(1)}, ${(p2.x - bend).toFixed(1)} ${p2.y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
}

/** 通用提取模型配额桶的可读短名，不硬编码固定供应商表。 */
export function formatQuotaShortLabel(bucket: string, provider?: string): string {
    const lower = bucket.toLowerCase();
    if (lower.includes("gemini")) return "Gemini";
    if (lower.includes("3p")) return "AGY 3p";
    if (lower.includes("claude")) return lower.includes("max") ? "Claude Max" : "Claude";
    if (lower.includes("codex")) return "Codex";
    const colon = bucket.indexOf(":");
    if (colon > 0) {
        const p = provider || bucket.slice(0, colon);
        const sub = bucket.slice(colon + 1);
        return `${p} · ${sub}`;
    }
    return bucket;
}

/** 生成顶栏下方单行直白人话态势摘要与悬停/选中节点的上下游因果解读（S07 + S02）。 */
export function buildPlainPostureText(options: {
    data: SwarmApiStateData;
    focusNodeId: string | null;
    connectionHealth: "live" | "paused_hidden" | "stale" | "error";
    pollError: string | null;
    writeDisabledReason: string | null;
}): string {
    const {data, focusNodeId, pollError} = options;
    const snap = data.snapshot;

    if (focusNodeId) {
        const node = snap.nodes.find((n) => n.nodeId === focusNodeId);
        if (node) {
            const conciseTitle = node.title.replace(/[（(][^）)]*[）)]/gu, "").trim();
            const shortTitle = conciseTitle.length > 14 ? `${conciseTitle.slice(0, 13)}…` : conciseTitle;
            const directUp = node.canonicalDependsOn;
            const directDown = snap.nodes.filter((x) => x.canonicalDependsOn.includes(node.nodeId)).map((x) => x.nodeId);
            const mergedIdx = snap.integrationBranch.mergedNodeIds.indexOf(node.nodeId);
            const queueIdx = snap.integrationBranch.mergeQueue.findIndex((t) => t.nodeId === node.nodeId);
            const realShotCount = (node.visualEvidence?.latestCaptures ?? []).filter(
                (c) => (data.evidenceUrls.captureCategories[c.captureId] ?? "real") === "real",
            ).length;
            const badge = resolveNodeBadgeLabel(node, snap.handoffSlices, realShotCount > 0);

            const upPart = directUp.length > 0
                ? `前置 ${directUp.slice(0, 2).join("、")}${directUp.length > 2 ? ` 等 ${directUp.length} 项` : ""}`
                : node.tier === 0
                    ? "位于上游公共底座（无前置依赖）"
                    : "无前置依赖";
            const midPart = mergedIdx >= 0
                ? `总装站台 #${mergedIdx + 1}（已合入）`
                : queueIdx >= 0
                    ? `总装候选 #${snap.integrationBranch.mergedNodeIds.length + queueIdx + 1}`
                    : `${badge}${realShotCount > 0 ? `（${realShotCount} 张 2× 实拍）` : ""}`;
            const downPart = directDown.length > 0
                ? `下游牵动 ${directDown.slice(0, 2).join("、")}${directDown.length > 2 ? ` 等 ${directDown.length} 项` : ""}`
                : "蜂群终验出口";
            return `因果解读 · ${node.nodeId}${shortTitle ? `（${shortTitle}）` : ""}：${upPart} → ${midPart} → ${downPart}。`;
        }
    }

    if (pollError) {
        return `轮询连接异常（已锁定控制并保留最后画面）：${pollError}`;
    }

    if (snap.lifecyclePhase === "paused") {
        return "全局调度已暂停：当前保留各席位状态与视觉交稿，点击底部指挥条「恢复调度」可继续派发席位。";
    }
    if (snap.lifecyclePhase === "awaiting_owner_merge") {
        return "全部前置校验已就绪：总装站台终审合入闸门已开放，请复核视觉实拍后批准终审合入。";
    }

    const detailById = new Map(data.changeRequestDetails.map((d) => [d.requestId, d]));
    const readyCrs = snap.changeRequests.filter(
        (cr) => !isTerminalChangeStatus(cr.status) && getChangeApprovalGate(cr, detailById.get(cr.requestId)).canApprove,
    ).length;
    const visualNodeCount = snap.nodes.filter((n) =>
        (n.visualEvidence?.latestCaptures ?? []).some((c) => (data.evidenceUrls.captureCategories[c.captureId] ?? "real") === "real"),
    ).length;

    if (snap.lifecyclePhase === "standby" && snap.cockpit.agents.active === 0) {
        const ext = snap.cockpit.agents.externalObserved;
        const wait = snap.cockpit.agents.standby;
        const parts = [
            `就绪待命：共 ${snap.nodes.length} 个节点已登记（${wait} 项待命${ext > 0 ? `、${ext} 项外部交接` : ""}）`,
        ];
        if (visualNodeCount > 0) parts.push(`${visualNodeCount} 项已有 2× 实拍可审阅`);
        if (readyCrs > 0) parts.push(`${readyCrs} 项提案待拍板`);
        if (!data.isolatedWritable) parts.push("当前未接入隔离工作区（只读浏览）");
        return `${parts.join("，")}。`;
    }

    const active = snap.cockpit.agents.active;
    const auditReady = snap.nodes.filter((n) => n.integrationStatus === "ready_for_audit").length;
    const needsOwner = snap.cockpit.agents.needsOwner;
    const summaryParts = [
        `${active} 个代理正在推进`,
        `${Math.max(auditReady, visualNodeCount)} 项交稿可审阅`,
    ];
    if (readyCrs > 0 || needsOwner > 0) {
        const pending: string[] = [];
        if (readyCrs > 0) pending.push(`${readyCrs} 项变更申购`);
        if (needsOwner > 0) pending.push(`${needsOwner} 项节点决策`);
        summaryParts.push(`${pending.join("与")}待你拍板`);
    }
    return `${summaryParts.join("，")}。`;
}
