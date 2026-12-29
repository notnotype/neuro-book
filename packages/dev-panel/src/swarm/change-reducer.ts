import {
    parseOwnershipPattern,
    patternContains,
    patternsOverlap,
    type ParsedOwnershipPattern,
} from "./paths.js";
import {
    SWARM_SCHEMA_VERSIONS,
    type AgentScopeRfcChangeRequest,
    type BudgetPoolName,
    type ChangeValidationReport,
    type MergeTicket,
    type OwnerCoreChangeRequest,
    type OwnerFeatureChangeRequest,
    type SwarmBudgetPolicy,
    type SwarmChangeRequest,
    type SwarmTopology,
    type Tier,
    type TopologyPatch,
} from "./types.js";
import {
    ancestorClosure,
    findFirstCycle,
    stableSha256,
    validateChangeRequestInvariants,
    validateSwarmBundle,
} from "./validator.js";

/**
 * M2 + 裁定 4 动态拓扑变更纯状态机：
 * 严格推进 `submitted -> validating -> approved -> applied`（以及 `rejected` / `deferred_to_backlog` / RFC `approved_promoted`），
 * 强制所有决策绑定 `requestId + baseTopologyRevision + payloadDigest`，支持 `owner_core` 使旧 Merge Train 候选票失效。
 */

export type ReducerError = {
    code:
        | "invalid_transition"
        | "unauthorized_actor"
        | "validation_failed"
        | "stale_revision"
        | "digest_mismatch"
        | "rfc_cannot_apply"
        | "insufficient_budget"
        | "invalid_payload";
    httpStatus: 400 | 403 | 409;
    message: string;
    details?: Record<string, unknown>;
};

export type ReducerResult<T> = {ok: true; value: T} | {ok: false; error: ReducerError};

/** 对变更请求的实质载荷计算稳定摘要（排除审批结论、状态与审计日志）。 */
export function computeChangePayloadDigest(input: {
    kind: SwarmChangeRequest["kind"];
    swarmId: string;
    title: string;
    description: string;
    topologyPatch: TopologyPatch | null;
    detail?: unknown;
}): string {
    return stableSha256({
        kind: input.kind,
        swarmId: input.swarmId,
        title: input.title,
        description: input.description,
        topologyPatch: input.topologyPatch,
        detail: input.detail ?? null,
    });
}

export type SubmitChangeInput = {
    requestId: string;
    kind: SwarmChangeRequest["kind"];
    actor: SwarmChangeRequest["submittedBy"];
    title: string;
    description: string;
    rationale?: string;
    topologyPatch: TopologyPatch | null;
    ownerCoreDetail?: OwnerCoreChangeRequest["ownerCoreDetail"];
    primitiveRequestDetail?: Extract<SwarmChangeRequest, {kind: "agent_primitive_request"}>["primitiveRequestDetail"];
    scopeRfcDetail?: AgentScopeRfcChangeRequest["scopeRfcDetail"];
    promotedFromRfcId?: string | null;
    nowIso: string;
};

/** 1. 提交变更请求：强制初始状态为 `submitted`，由服务端绑定身份、当前拓扑版本与载荷摘要，绝不接受调用方自填 approved/applied。 */
export function submitChangeRequest(
    topology: SwarmTopology,
    input: SubmitChangeInput,
): ReducerResult<SwarmChangeRequest> {
    if (input.kind === "owner_feature" || input.kind === "owner_core") {
        if (input.actor.actorType !== "owner" || (input.actor.authenticatedChannel !== "nbdev-swarm-inbox" && input.actor.authenticatedChannel !== "cli-owner")) {
            return {ok: false, error: {code: "unauthorized_actor", httpStatus: 403, message: `${input.kind} 必须经已认证 Owner 渠道提交`}};
        }
    } else {
        if (input.actor.actorType === "owner") {
            return {ok: false, error: {code: "unauthorized_actor", httpStatus: 403, message: `${input.kind} 仅允许 Agent/审计渠道提交`}};
        }
    }

    if (input.kind === "agent_scope_rfc") {
        if (input.topologyPatch !== null) {
            return {ok: false, error: {code: "invalid_payload", httpStatus: 400, message: "agent_scope_rfc 必须提交 topologyPatch=null"}};
        }
        if (!input.scopeRfcDetail) {
            return {ok: false, error: {code: "invalid_payload", httpStatus: 400, message: "agent_scope_rfc 缺少 scopeRfcDetail"}};
        }
    }
    if (input.kind === "owner_core") {
        if (!input.ownerCoreDetail) {
            return {ok: false, error: {code: "invalid_payload", httpStatus: 400, message: "owner_core 缺少 ownerCoreDetail"}};
        }
        if (!input.ownerCoreDetail.backwardCompatible && !input.ownerCoreDetail.breakingMigrationPlan?.trim()) {
            return {ok: false, error: {code: "invalid_payload", httpStatus: 400, message: "破坏性 owner_core 必须提供非空 breakingMigrationPlan"}};
        }
    }
    if (input.kind === "agent_primitive_request" && !input.primitiveRequestDetail) {
        return {ok: false, error: {code: "invalid_payload", httpStatus: 400, message: "agent_primitive_request 缺少 primitiveRequestDetail"}};
    }

    const detail = input.kind === "owner_core"
        ? input.ownerCoreDetail
        : input.kind === "agent_primitive_request"
            ? input.primitiveRequestDetail
            : input.kind === "agent_scope_rfc"
                ? input.scopeRfcDetail
                : null;

    const payloadDigest = computeChangePayloadDigest({
        kind: input.kind,
        swarmId: topology.swarmId,
        title: input.title,
        description: input.description,
        topologyPatch: input.kind === "agent_scope_rfc" ? null : input.topologyPatch,
        detail,
    });

    const base = {
        schemaVersion: SWARM_SCHEMA_VERSIONS.changeRequest,
        requestId: input.requestId,
        swarmId: topology.swarmId,
        baseTopologyRevision: topology.topologyRevision,
        payloadDigest,
        submittedAt: input.nowIso,
        submittedBy: input.actor,
        title: input.title,
        description: input.description,
        ...(input.rationale ? {rationale: input.rationale} : {}),
        approval: {
            requiredApprover: (input.kind === "owner_feature" || input.kind === "owner_core")
                ? "owner-channel" as const
                : input.kind === "agent_primitive_request"
                    ? "audit-and-l0" as const
                    : "owner" as const,
            decision: "pending" as const,
            decidedBy: null,
            decidedAt: null,
            boundTopologyRevision: null,
            boundPayloadDigest: null,
            note: null,
        },
        validationReport: null,
        auditLog: [
            {
                at: input.nowIso,
                actor: input.actor.actorId,
                action: "submit",
                fromStatus: null,
                toStatus: "submitted",
                detail: `经 ${input.actor.authenticatedChannel} 提交 ${input.kind}`,
            },
        ],
    };

    let created: SwarmChangeRequest;
    if (input.kind === "owner_feature") {
        created = {...base, kind: "owner_feature", status: "submitted", promotedFromRfcId: input.promotedFromRfcId ?? null, topologyPatch: input.topologyPatch};
    } else if (input.kind === "owner_core") {
        created = {...base, kind: "owner_core", status: "submitted", promotedFromRfcId: input.promotedFromRfcId ?? null, ownerCoreDetail: input.ownerCoreDetail!, topologyPatch: input.topologyPatch};
    } else if (input.kind === "agent_primitive_request") {
        created = {...base, kind: "agent_primitive_request", status: "submitted", primitiveRequestDetail: input.primitiveRequestDetail!, topologyPatch: input.topologyPatch};
    } else {
        created = {...base, kind: "agent_scope_rfc", status: "submitted", topologyPatch: null, scopeRfcDetail: input.scopeRfcDetail!};
    }

    const invariantErrors = validateChangeRequestInvariants(created);
    if (invariantErrors.length > 0) {
        return {ok: false, error: {code: "invalid_payload", httpStatus: 400, message: invariantErrors.map((e) => e.message).join("；")}};
    }
    return {ok: true, value: created};
}

/** 2. 系统试算校验：基于当前拓扑与三池余额计算系统验证报告，推进至 `validating`（RFC 推进至 `pending_owner`）。 */
export function validateChangeRequest(options: {
    request: SwarmChangeRequest;
    topology: SwarmTopology;
    policy: SwarmBudgetPolicy;
    poolAvailable: Record<BudgetPoolName, number>;
    runningOrCompletedNodeIds: ReadonlySet<string>;
    nowIso: string;
}): ReducerResult<SwarmChangeRequest> {
    const {request, topology, poolAvailable, runningOrCompletedNodeIds, nowIso} = options;
    if (request.status !== "submitted" && request.status !== "validating") {
        return {ok: false, error: {code: "invalid_transition", httpStatus: 409, message: `当前状态 ${request.status} 不可重新进入校验`}};
    }

    // RFC 不试算拓扑补丁、不占预算，直接进入 pending_owner
    if (request.kind === "agent_scope_rfc") {
        const report: ChangeValidationReport = {
            computedBySystem: true,
            checkedAt: nowIso,
            checkedTopologyRevision: topology.topologyRevision,
            acyclic: true,
            cyclePath: [],
            tierMonotonicityOk: true,
            tierViolations: [],
            pathConflicts: [],
            budgetAvailable: true,
            estimatedCalls: 0,
            fundingPool: "none",
        };
        const updated: AgentScopeRfcChangeRequest = {
            ...request,
            baseTopologyRevision: topology.topologyRevision,
            status: "pending_owner",
            validationReport: report,
            auditLog: [
                ...request.auditLog,
                {at: nowIso, actor: "system", action: "validate", fromStatus: request.status, toStatus: "pending_owner", detail: "RFC 经硬闸校验（零补丁、零预算），进入 Owner 待决池"},
            ],
        };
        return {ok: true, value: updated};
    }

    const patch = request.topologyPatch;
    if (!patch) {
        return {ok: false, error: {code: "validation_failed", httpStatus: 400, message: `${request.kind} 缺少 topologyPatch`}};
    }

    // 合并已有节点与拟新增节点（检查重号、dynamic 前缀、owner_core Tier 0）
    const existingIds = new Set(topology.nodes.map((n) => n.id));
    const pathConflicts: ChangeValidationReport["pathConflicts"] = [];
    const tierViolations: ChangeValidationReport["tierViolations"] = [];

    for (const addNode of patch.addNodes) {
        if (existingIds.has(addNode.id)) {
            return {ok: false, error: {code: "validation_failed", httpStatus: 409, message: `热插节点 ID 与现有节点冲突：${addNode.id}`}};
        }
        if (addNode.kind !== "dynamic" || !/^dyn-[a-z0-9][a-z0-9-]{1,44}$/u.test(addNode.id)) {
            return {ok: false, error: {code: "validation_failed", httpStatus: 400, message: `热插节点必须为 kind=dynamic 且以 dyn- 开头：${addNode.id}`}};
        }
        if ((request.kind === "owner_core" || request.kind === "agent_primitive_request") && addNode.tier !== 0) {
            return {ok: false, error: {code: "validation_failed", httpStatus: 400, message: `${request.kind} 仅允许在 Tier 0 新增补件节点，实际为 Tier ${addNode.tier}`}};
        }
    }

    // 禁止给正在运行或已完成的节点静默加前置依赖
    for (const depAdd of patch.addDependsOn) {
        if (runningOrCompletedNodeIds.has(depAdd.nodeId)) {
            return {
                ok: false,
                error: {
                    code: "validation_failed",
                    httpStatus: 409,
                    message: `禁止给正在运行或已完成的节点 ${depAdd.nodeId} 静默追加前置依赖`,
                },
            };
        }
    }

    // 构造试算拓扑
    const mergedNodes = [
        ...topology.nodes.map((n) => {
            const extra = patch.addDependsOn.find((d) => d.nodeId === n.id);
            return extra ? {...n, dependsOn: [...new Set([...n.dependsOn, ...extra.dependsOnIds])]} : n;
        }),
        ...patch.addNodes,
    ];
    const mergedById = new Map(mergedNodes.map((n) => [n.id, n]));

    // 检环与层级单调
    const cycle = findFirstCycle(mergedNodes);
    for (const n of mergedNodes) {
        for (const dep of n.dependsOn) {
            const depNode = mergedById.get(dep);
            if (!depNode) {
                return {ok: false, error: {code: "validation_failed", httpStatus: 400, message: `试算拓扑含未知依赖：${n.id} -> ${dep}`}};
            }
            if (depNode.tier > n.tier) {
                tierViolations.push({from: dep, to: n.id, fromTier: depNode.tier, toTier: n.tier});
            }
        }
    }

    // 路径冲突检查（SF-4：既有节点 + 同批新增节点两两重叠 + 父战队 ownedPaths 边界 + tier0OnlyPaths）
    const existingParsed: Array<{nodeId: string; pattern: ParsedOwnershipPattern}> = [];
    for (const n of topology.nodes) {
        for (const p of n.ownedPaths) {
            const parsed = parseOwnershipPattern(p);
            if (parsed.ok) existingParsed.push({nodeId: n.id, pattern: parsed.pattern});
        }
    }
    const teamsById = new Map(topology.organization.l1DomainTeams.map((t) => [t.teamId, t]));
    const tier0Parsed = topology.ownershipPolicy.tier0OnlyPaths
        .map((raw) => parseOwnershipPattern(raw))
        .filter((r): r is {ok: true; pattern: ParsedOwnershipPattern} => r.ok)
        .map((r) => r.pattern);
    const addedParsed: Array<{nodeId: string; pattern: ParsedOwnershipPattern}> = [];

    for (const addNode of patch.addNodes) {
        const team = teamsById.get(addNode.parentTeamId);
        if (!team) {
            return {ok: false, error: {code: "validation_failed", httpStatus: 400, message: `新增节点 ${addNode.id} 指向未知战队：${addNode.parentTeamId}`}};
        }
        if (team.tier !== addNode.tier) {
            return {ok: false, error: {code: "validation_failed", httpStatus: 400, message: `新增节点 ${addNode.id} (Tier ${addNode.tier}) 与父战队 ${team.teamId} (Tier ${team.tier}) 层级不符`}};
        }
        const teamOwnedParsed = team.ownedPaths
            .map((raw) => parseOwnershipPattern(raw))
            .filter((r): r is {ok: true; pattern: ParsedOwnershipPattern} => r.ok)
            .map((r) => r.pattern);

        for (const reqPath of addNode.ownedPaths) {
            const parsedReq = parseOwnershipPattern(reqPath);
            if (!parsedReq.ok) {
                return {ok: false, error: {code: "validation_failed", httpStatus: 400, message: parsedReq.reason}};
            }
            for (const ex of existingParsed) {
                if (patternsOverlap(ex.pattern, parsedReq.pattern)) {
                    pathConflicts.push({existingNodeId: ex.nodeId, existingPath: ex.pattern.raw, requestedPath: reqPath});
                }
            }
            // 同批新增节点两两重叠检查
            for (const sibling of addedParsed) {
                if (sibling.nodeId !== addNode.id && patternsOverlap(sibling.pattern, parsedReq.pattern)) {
                    pathConflicts.push({existingNodeId: sibling.nodeId, existingPath: sibling.pattern.raw, requestedPath: reqPath});
                }
            }
            // 父战队 ownedPaths 边界检查
            if (!teamOwnedParsed.some((tp) => patternContains(tp, parsedReq.pattern))) {
                pathConflicts.push({
                    existingNodeId: `team:${team.teamId}`,
                    existingPath: team.ownedPaths.join(", ") || "(empty)",
                    requestedPath: reqPath,
                });
            }
            // 非 Tier 0 触碰 tier0OnlyPaths 检查
            if (addNode.tier !== 0) {
                const hitTier0 = tier0Parsed.find((t0) => patternsOverlap(t0, parsedReq.pattern));
                if (hitTier0) {
                    pathConflicts.push({
                        existingNodeId: "tier0OnlyPaths",
                        existingPath: hitTier0.raw,
                        requestedPath: reqPath,
                    });
                }
            }
            addedParsed.push({nodeId: addNode.id, pattern: parsedReq.pattern});
        }
    }

    // 资金池归属与余额核验（合并进已有缺件单时费用必须为 0）
    const isMergedPrimitive = request.kind === "agent_primitive_request"
        && Boolean(request.primitiveRequestDetail.deduplication.mergedIntoRequestId);
    const estimatedCalls = isMergedPrimitive
        ? 0
        : patch.addNodes.reduce((acc, n) => acc + n.subBudget.maxCalls, 0);
    const fundingPool: BudgetPoolName = (request.kind === "owner_feature" || request.kind === "owner_core")
        ? "dynamicReserve"
        : "mainline";
    const budgetAvailable = estimatedCalls <= poolAvailable[fundingPool];

    const report: ChangeValidationReport = {
        computedBySystem: true,
        checkedAt: nowIso,
        checkedTopologyRevision: topology.topologyRevision,
        acyclic: cycle === null,
        cyclePath: cycle ?? [],
        tierMonotonicityOk: tierViolations.length === 0,
        tierViolations,
        pathConflicts,
        budgetAvailable,
        estimatedCalls,
        fundingPool,
    };

    const updated: SwarmChangeRequest = {
        ...request,
        baseTopologyRevision: topology.topologyRevision,
        status: "validating",
        validationReport: report,
        auditLog: [
            ...request.auditLog,
            {
                at: nowIso,
                actor: "system",
                action: "validate",
                fromStatus: request.status,
                toStatus: "validating",
                detail: `试算完成：acyclic=${report.acyclic}, tierOk=${report.tierMonotonicityOk}, conflicts=${pathConflicts.length}, budgetOk=${budgetAvailable}`,
            },
        ],
    };

    return {ok: true, value: updated};
}

/** 3. 决策绑定：强核 `requestId + expectedTopologyRevision + expectedPayloadDigest`，防过期审批与篡改。 */
export function decideChangeRequest(options: {
    request: SwarmChangeRequest;
    currentTopologyRevision: number;
    expectedTopologyRevision: number;
    expectedPayloadDigest: string;
    decision: "approve" | "reject" | "defer";
    actorId: string;
    actorRole: "owner" | "l0" | "audit";
    note?: string;
    nowIso: string;
}): ReducerResult<SwarmChangeRequest> {
    const {request, currentTopologyRevision, expectedTopologyRevision, expectedPayloadDigest, decision, actorId, actorRole, note, nowIso} = options;

    if (expectedTopologyRevision !== currentTopologyRevision || request.baseTopologyRevision !== currentTopologyRevision) {
        return {
            ok: false,
            error: {
                code: "stale_revision",
                httpStatus: 409,
                message: `审批版本过期：请求基于 rev ${request.baseTopologyRevision}，提交 rev ${expectedTopologyRevision}，当前最新为 rev ${currentTopologyRevision}`,
            },
        };
    }
    if (expectedPayloadDigest !== request.payloadDigest) {
        return {
            ok: false,
            error: {
                code: "digest_mismatch",
                httpStatus: 409,
                message: "审批绑定的 payloadDigest 与当前请求实质内容不匹配，必须重新审阅",
            },
        };
    }

    // 权限校验
    if (request.kind === "agent_scope_rfc" && actorRole !== "owner") {
        return {ok: false, error: {code: "unauthorized_actor", httpStatus: 403, message: "agent_scope_rfc 仅 Owner 有权审批"}};
    }
    if ((request.kind === "owner_feature" || request.kind === "owner_core") && actorRole !== "owner") {
        return {ok: false, error: {code: "unauthorized_actor", httpStatus: 403, message: `${request.kind} 仅 Owner 渠道有权决策`}};
    }
    if (request.kind === "agent_primitive_request" && actorRole === "owner") {
        // Owner 也可直接决断，但若未经审计验重则不可批准新补件
    }

    if (decision === "reject") {
        const updated: SwarmChangeRequest = {
            ...request,
            status: "rejected",
            approval: {
                ...request.approval,
                decision: "rejected",
                decidedBy: actorId,
                decidedAt: nowIso,
                boundTopologyRevision: currentTopologyRevision,
                boundPayloadDigest: request.payloadDigest,
                note: note ?? null,
            },
            auditLog: [
                ...request.auditLog,
                {at: nowIso, actor: actorId, action: "reject", fromStatus: request.status, toStatus: "rejected", detail: note ?? "拒绝变更请求"},
            ],
        };
        return {ok: true, value: updated};
    }

    if (decision === "defer") {
        const updated: SwarmChangeRequest = {
            ...request,
            status: "deferred_to_backlog",
            auditLog: [
                ...request.auditLog,
                {at: nowIso, actor: actorId, action: "defer", fromStatus: request.status, toStatus: "deferred_to_backlog", detail: note ?? "暂缓入候选池"},
            ],
        };
        return {ok: true, value: updated};
    }

    // decision === "approve"
    if (request.kind === "agent_scope_rfc") {
        if (request.status !== "pending_owner") {
            return {ok: false, error: {code: "invalid_transition", httpStatus: 409, message: `RFC 必须先通过校验进入 pending_owner，当前为 ${request.status}`}};
        }
        const updated: AgentScopeRfcChangeRequest = {
            ...request,
            status: "approved_promoted",
            approval: {
                ...request.approval,
                decision: "approved",
                decidedBy: actorId,
                decidedAt: nowIso,
                boundTopologyRevision: currentTopologyRevision,
                boundPayloadDigest: request.payloadDigest,
                note: note ?? null,
            },
            auditLog: [
                ...request.auditLog,
                {at: nowIso, actor: actorId, action: "approve_promote", fromStatus: request.status, toStatus: "approved_promoted", detail: note ?? "Owner 批准 RFC，封存原单等待单次衍生 owner 单"},
            ],
        };
        return {ok: true, value: updated};
    }

    if (request.status !== "validating" || !request.validationReport) {
        return {ok: false, error: {code: "invalid_transition", httpStatus: 409, message: "批准前必须完成系统校验（status=validating）"}};
    }
    const vr = request.validationReport;
    if (!vr.acyclic || !vr.tierMonotonicityOk || vr.pathConflicts.length > 0 || !vr.budgetAvailable) {
        return {ok: false, error: {code: "validation_failed", httpStatus: 409, message: "系统校验未通过或余额不足，拒绝批准"}};
    }
    if (request.kind === "agent_primitive_request" && request.primitiveRequestDetail.deduplication.auditDecision === "pending") {
        return {ok: false, error: {code: "validation_failed", httpStatus: 409, message: "缺件申购尚未完成独立审计验重，禁止批准"}};
    }

    const updated: SwarmChangeRequest = {
        ...request,
        status: "approved",
        approval: {
            ...request.approval,
            decision: (request.kind === "owner_feature" || request.kind === "owner_core") ? "auto_approved" : "approved",
            decidedBy: actorId,
            decidedAt: nowIso,
            boundTopologyRevision: currentTopologyRevision,
            boundPayloadDigest: request.payloadDigest,
            note: note ?? null,
        },
        auditLog: [
            ...request.auditLog,
            {at: nowIso, actor: actorId, action: "approve", fromStatus: request.status, toStatus: "approved", detail: note ?? "批准热插变更"},
        ],
    };
    return {ok: true, value: updated};
}

/** 4. 事务性应用已批准变更到拓扑：递增 topologyRevision，自动将新增产品节点纳入终验 gate 屏障，并重跑完整准入校验。 */
export function applyChangeRequest(options: {
    request: SwarmChangeRequest;
    topology: SwarmTopology;
    policy: SwarmBudgetPolicy;
    nowIso: string;
}): ReducerResult<{topology: SwarmTopology; request: SwarmChangeRequest; broadcastTargets: string[]}> {
    const {request, topology, policy, nowIso} = options;
    if (request.kind === "agent_scope_rfc") {
        return {ok: false, error: {code: "rfc_cannot_apply", httpStatus: 409, message: "agent_scope_rfc 禁止直接应用，必须先转化为 owner_feature 或 owner_core 单"}};
    }
    if (request.status !== "approved" || !request.topologyPatch) {
        return {ok: false, error: {code: "invalid_transition", httpStatus: 409, message: `仅 approved 且具备补丁的变更可应用，当前为 ${request.status}`}};
    }
    if (request.baseTopologyRevision !== topology.topologyRevision || request.approval.boundTopologyRevision !== topology.topologyRevision) {
        return {ok: false, error: {code: "stale_revision", httpStatus: 409, message: "拓扑版本已前进，旧审批失效，请重新校验与审批"}};
    }

    const patch = request.topologyPatch;
    const addedProductIds = patch.addNodes.filter((n) => n.deliverableKind === "product").map((n) => n.id);
    const existingGateIds = new Set(topology.nodes.filter((n) => n.deliverableKind === "gate").map((n) => n.id));

    const updatedNodes = [
        ...topology.nodes.map((node) => {
            const extra = patch.addDependsOn.find((d) => d.nodeId === node.id);
            let deps = extra ? [...new Set([...node.dependsOn, ...extra.dependsOnIds])] : [...node.dependsOn];
            // 所有动态新增的产品交付节点自动并入终验 gate 节点屏障
            if (existingGateIds.has(node.id) && addedProductIds.length > 0) {
                deps = [...new Set([...deps, ...addedProductIds])];
            }
            return {...node, dependsOn: deps};
        }),
        ...patch.addNodes,
    ];

    const nextTopology: SwarmTopology = {
        ...topology,
        topologyRevision: topology.topologyRevision + 1,
        nodes: updatedNodes,
        notifications: [...(topology.notifications ?? []), ...patch.addNotifications],
    };

    // 应用前最后一道全量准入纯函数校验
    const bundleCheck = validateSwarmBundle(nextTopology, policy);
    if (!bundleCheck.ok) {
        return {
            ok: false,
            error: {
                code: "validation_failed",
                httpStatus: 409,
                message: `应用后拓扑准入校验失败：${bundleCheck.errors.map((e) => e.message).join("；")}`,
                details: {errors: bundleCheck.errors},
            },
        };
    }

    // 计算 owner_core 的受影响广播对象（全部非 gate 的 Tier 1/2 节点）
    const nodesById = new Map(nextTopology.nodes.map((n) => [n.id, n]));
    const broadcastTargets = request.kind === "owner_core"
        ? nextTopology.nodes
            .filter((n) => n.tier > 0 && n.deliverableKind !== "gate")
            .map((n) => n.id)
        : nextTopology.nodes
            .filter((n) => patch.addNodes.some((a) => ancestorClosure(n.id, nodesById).has(a.id) && n.id !== a.id))
            .map((n) => n.id);

    const appliedRequest: SwarmChangeRequest = {
        ...request,
        status: "applied",
        auditLog: [
            ...request.auditLog,
            {
                at: nowIso,
                actor: "L0-chief",
                action: "apply",
                fromStatus: "approved",
                toStatus: "applied",
                detail: `已应用到拓扑 rev ${nextTopology.topologyRevision}（新增节点 ${patch.addNodes.map((n) => n.id).join("、") || "无"}）`,
            },
        ],
    };

    return {ok: true, value: {topology: nextTopology, request: appliedRequest, broadcastTargets}};
}

/**
 * 裁定 4：当 `owner_core` 或新的总装快进推进了 `integrationHeadSha` / `coreVersion` / `topologyRevision` 时，
 * 自动使所有绑定旧输入的有效 Merge Train 候选票失效，防止旧证据混入新基线。
 */
export function invalidateStaleMergeTickets(options: {
    queue: readonly MergeTicket[];
    currentIntegrationHeadSha: string;
    currentCoreVersion: number;
    currentTopologyRevision: number;
    reason: string;
}): {queue: MergeTicket[]; invalidatedTicketIds: string[]} {
    const invalidatedTicketIds: string[] = [];
    const nextQueue = options.queue.map((ticket) => {
        if (ticket.ticketState !== "valid") return ticket;
        const stale = ticket.integrationBaseSha !== options.currentIntegrationHeadSha
            || ticket.coreVersion !== options.currentCoreVersion
            || ticket.topologyRevision !== options.currentTopologyRevision;
        if (!stale) return ticket;
        invalidatedTicketIds.push(ticket.ticketId);
        return {
            ...ticket,
            ticketState: "stale" as const,
            invalidatedReason: options.reason,
        };
    });
    return {queue: nextQueue, invalidatedTicketIds};
}

/**
 * MF-6：为处于 `submitted` 态的 `agent_primitive_request` 登记独立审计验重结论与拟应用的 `topologyPatch`，
 * 同步重算 `payloadDigest`，使其可完整走通 `submitted -> validating -> approved -> applied`。
 */
export function enrichPrimitiveRequest(options: {
    request: SwarmChangeRequest;
    topology: SwarmTopology;
    auditDecision: "approved_new" | "merged_existing" | "rejected";
    auditorId: string;
    mergedIntoRequestId?: string | null;
    affectedTeamIds?: string[];
    topologyPatch?: TopologyPatch | null;
    note?: string;
    nowIso: string;
}): ReducerResult<SwarmChangeRequest> {
    const {request, topology, auditDecision, auditorId, mergedIntoRequestId, affectedTeamIds, topologyPatch, note, nowIso} = options;
    if (request.kind !== "agent_primitive_request") {
        return {ok: false, error: {code: "invalid_payload", httpStatus: 400, message: "仅 agent_primitive_request 支持审计验重补全"}};
    }
    if (request.status !== "submitted" && request.status !== "validating") {
        return {ok: false, error: {code: "invalid_transition", httpStatus: 409, message: `当前状态 ${request.status} 不可更新审计验重结论`}};
    }
    if (auditDecision === "merged_existing" && !mergedIntoRequestId?.trim()) {
        return {ok: false, error: {code: "invalid_payload", httpStatus: 400, message: "merged_existing 必须指定 mergedIntoRequestId"}};
    }

    const nextPatch: TopologyPatch | null = auditDecision === "merged_existing"
        ? {addNodes: [], addNotifications: [], addDependsOn: []}
        : (topologyPatch !== undefined ? topologyPatch : request.topologyPatch);
    const nextDetail = {
        ...request.primitiveRequestDetail,
        deduplication: {
            auditDecision,
            auditorId,
            mergedIntoRequestId: mergedIntoRequestId ?? null,
            affectedTeamIds: affectedTeamIds && affectedTeamIds.length > 0
                ? affectedTeamIds
                : request.primitiveRequestDetail.deduplication.affectedTeamIds,
        },
    };
    const nextDigest = computeChangePayloadDigest({
        kind: request.kind,
        swarmId: topology.swarmId,
        title: request.title,
        description: request.description,
        topologyPatch: nextPatch,
        detail: nextDetail,
    });
    const nextStatus = auditDecision === "rejected" ? "rejected" : "submitted";
    const updated: SwarmChangeRequest = {
        ...request,
        baseTopologyRevision: topology.topologyRevision,
        payloadDigest: nextDigest,
        status: nextStatus,
        primitiveRequestDetail: nextDetail,
        topologyPatch: nextPatch,
        approval: auditDecision === "rejected"
            ? {
                ...request.approval,
                decision: "rejected",
                decidedBy: auditorId,
                decidedAt: nowIso,
                boundTopologyRevision: topology.topologyRevision,
                boundPayloadDigest: nextDigest,
                note: note ?? "独立审计验重驳回",
            }
            : request.approval,
        auditLog: [
            ...request.auditLog,
            {
                at: nowIso,
                actor: auditorId,
                action: "audit_deduplicate",
                fromStatus: request.status,
                toStatus: nextStatus,
                detail: note ?? `独立审计验重结论：${auditDecision}`,
            },
        ],
    };
    return {ok: true, value: updated};
}

/** 将已批准封存的 `agent_scope_rfc` 单次转化为关联的 `owner_feature` / `owner_core` 请求（重新走门禁）。 */
export function promoteApprovedRfc(options: {
    rfc: AgentScopeRfcChangeRequest;
    newRequestId: string;
    targetKind: "owner_feature" | "owner_core";
    topology: SwarmTopology;
    ownerActorId: string;
    topologyPatch: TopologyPatch;
    ownerCoreDetail?: OwnerCoreChangeRequest["ownerCoreDetail"];
    nowIso: string;
}): ReducerResult<{updatedRfc: AgentScopeRfcChangeRequest; spawnedRequest: OwnerFeatureChangeRequest | OwnerCoreChangeRequest}> {
    const {rfc, newRequestId, targetKind, topology, ownerActorId, topologyPatch, ownerCoreDetail, nowIso} = options;
    if (rfc.status !== "approved_promoted") {
        return {ok: false, error: {code: "invalid_transition", httpStatus: 409, message: "仅 approved_promoted 状态的 RFC 可转化"}};
    }
    if (rfc.scopeRfcDetail.promotedToRequestId) {
        return {ok: false, error: {code: "invalid_transition", httpStatus: 409, message: `该 RFC 已转化过：${rfc.scopeRfcDetail.promotedToRequestId}，禁止重复转化`}};
    }

    const spawned = submitChangeRequest(topology, {
        requestId: newRequestId,
        kind: targetKind,
        actor: {actorType: "owner", actorId: ownerActorId, authenticatedChannel: "nbdev-swarm-inbox"},
        title: rfc.title,
        description: rfc.description,
        rationale: `由已批准 RFC ${rfc.requestId} 转化生成`,
        topologyPatch,
        ownerCoreDetail,
        promotedFromRfcId: rfc.requestId,
        nowIso,
    });
    if (!spawned.ok) return spawned;

    const updatedRfc: AgentScopeRfcChangeRequest = {
        ...rfc,
        scopeRfcDetail: {
            ...rfc.scopeRfcDetail,
            promotedToRequestId: newRequestId,
        },
        auditLog: [
            ...rfc.auditLog,
            {at: nowIso, actor: ownerActorId, action: "promote", fromStatus: "approved_promoted", toStatus: "approved_promoted", detail: `单次衍生新单 ${newRequestId}（${targetKind}）`},
        ],
    };
    return {
        ok: true,
        value: {
            updatedRfc,
            spawnedRequest: spawned.value as OwnerFeatureChangeRequest | OwnerCoreChangeRequest,
        },
    };
}
