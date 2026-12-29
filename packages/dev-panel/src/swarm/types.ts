/**
 * 通用分层蜂群编排核心类型定义。
 * 与 `.agents/schemas/swarm/swarm-{topology,budget-policy,change-request,state}.schema.json` 一一对应，
 * 供校验器、变更状态机、双闸调频引擎、SQLite 账本、CLI 与阶段 3B 的 4400 HTTP 路由/前端共用。
 */

export const SWARM_SCHEMA_VERSIONS = {
    topology: "swarm.topology/v1",
    budgetPolicy: "swarm.budget-policy/v1",
    changeRequest: "swarm.change-request/v1",
    state: "swarm.state/v1",
} as const;

export type ExtensionBag = Record<`x-${string}`, unknown>;

export type Tier = 0 | 1 | 2;
export type HeavyClass = "light" | "browser" | "build";
export type PermitClass = "none" | "browser" | "build";
export type BudgetPoolName = "mainline" | "rework" | "dynamicReserve";

export type TeamSubBudget = {
    allocatedCalls: number;
    softCapCalls: number;
    maxParallelAgents: number;
};

export type SquadTemplate = {
    kind: "design" | "implement" | "review" | "verify";
    normalSeats: number;
    burstSeats: number;
    modelRole: string;
    notes?: string;
};

export type DomainTeam = {
    teamId: string;
    name: string;
    description?: string;
    tier: Tier;
    leadRole: string;
    leadModelRole: string;
    subBudget: TeamSubBudget;
    ownedPaths: string[];
    readOnlyPaths?: string[];
    integrationLine: string;
    squadTemplates: SquadTemplate[];
};

export type GateStep = {
    stepId: string;
    label: string;
    commandKind?: "audit" | "typecheck" | "unit-test" | "build" | "e2e" | "docs-check" | "governance-check" | "diff-boundary" | "custom";
    permitClass: PermitClass;
};

export type GateContract = {
    name: string;
    trigger: "per-candidate-merge" | "all-product-deliverables-merged" | "manual";
    requiresAuditApproval: boolean;
    steps: GateStep[];
    forbiddenChecks?: string[];
    allowRerunOnCandidateChange?: boolean;
};

export type ReadOnlyRef = {
    kind: "prototype-html" | "gallery-image" | "spec" | "task" | "doc" | "contract";
    label: string;
    path: string;
    refGroup?: string | null;
};

export type HandoffSliceState = "observing" | "running" | "delivered" | "integrated" | "released" | "unknown";

export type HandoffDisposition =
    | "ready_for_audit"
    | "freeze_overlap"
    | "split_required"
    | "awaiting_owner_decision"
    | "merged_consumed"
    | "in_progress";

export type HandoffSlice = {
    sliceId: string;
    nodeId: string;
    teamId: string;
    project: string;
    sourceCoordinator: string;
    sourceWorkId?: string | null;
    sourceTaskId?: string | null;
    branch: string;
    worktreeName: string | null;
    runId?: string | null;
    taskId?: string | null;
    dispatchId?: string | null;
    attempt?: number | null;
    knownHeadSha: string | null;
    touchedPaths: string[];
    lastEvidenceAt: string | null;
    state: HandoffSliceState;
    doNotRespawn: boolean;
    disposition: HandoffDisposition;
    note: string;
};

export type AppendSerializedRule = {
    path: string;
    mergeStrategy: "locale-key-merge" | "changelog-entry-id" | "registry-unique-key";
    note?: string;
};

export type FrozenOverlapGrant = {
    sliceId: string;
    holderNodeId: string;
    deductedFromNodeIds: string[];
    paths: string[];
    reason: string;
};

export type OwnershipPolicy = {
    pathSyntax: "exact-or-dir-glob";
    appendSerializedPaths: AppendSerializedRule[];
    tier0OnlyPaths: string[];
    frozenOverlapGrants?: FrozenOverlapGrant[];
};

export type NodeKind = "core" | "domain" | "squad" | "gate" | "board" | "dynamic";
export type DeliverableKind = "product" | "tooling" | "gate";

export type DagNode = {
    id: string;
    title: string;
    description?: string;
    kind: NodeKind;
    deliverableKind: DeliverableKind;
    wave: string;
    parentTeamId: string;
    tier: Tier;
    ownedPaths: string[];
    readOnlyRefs: ReadOnlyRef[];
    dependsOn: string[];
    maxReflectionRounds: number;
    stallTimeoutMinutes: number;
    heavyClass: HeavyClass;
    subBudget: {
        maxCalls: number;
        maxParallelSeats: number;
    };
    modelAssignment?: {
        leadRole: string;
        workerRoles: string[];
        reviewerRole?: string | null;
    };
    acceptance: {
        criteria: string[];
        visualCompareRequired: boolean;
        labFixtures?: string[];
        gate: "gate1" | "gate2" | "none";
    };
    initialStatus?: "standby" | "external_running" | "completed";
    extensions?: ExtensionBag;
};

export type NotificationEdge = {
    from: string;
    to: string;
    kind: "sync-broadcast" | "audit";
    rationale?: string;
};

export type SwarmTopology = {
    $schema?: string;
    schemaVersion: "swarm.topology/v1";
    topologyRevision: number;
    swarmId: string;
    title: string;
    description?: string;
    profile?: "generic" | "neurobook-local";
    project: {
        name: string;
        repoKind: "monorepo" | "single-repo";
        defaultBaseBranch: string;
        worktreeStrategy: "orca-child-worktree" | "git-worktree" | "branch-clone" | "none";
    };
    workRef: {
        system: "nbdev" | "github" | "linear" | "jira" | "custom" | "none";
        workId: string;
        taskId?: string | null;
        boardRoute?: string | null;
        legacyBoardAlias?: string | null;
    };
    integrationBranch: string;
    integrationWorktreeName?: string | null;
    modelsSource?: string | null;
    budgetPolicyRef: string;
    organization: {
        owner: {
            label: string;
            decisionChannel: "nbdev-swarm-inbox" | "nbdev-answers" | "orca-chat" | "cli" | "pr" | "custom";
            canHotInject: true;
            finalMergeApprovalRequired: true;
        };
        l0Chief: {
            roleId: string;
            name: string;
            maxDirectReports: number;
            writesProductCode: false;
            dispatchMode: "l0-broker-only";
            stateSingleWriter: true;
            modelRole: string;
            responsibilities: string[];
        };
        l1DomainTeams: DomainTeam[];
        auditGroup: {
            teamId: string;
            name: string;
            readOnly: true;
            vetoPower: true;
            distinctFromAuthorRequired: true;
            maxConcurrentAuditors: number;
            subBudget: TeamSubBudget;
            modelRoles: string[];
            checkDimensions: string[];
        };
        mergeTrain: {
            branch: string;
            serialOnly: true;
            protectMainWorktree: true;
            requireOwnerApprovalForBaseMerge: true;
            rebasePolicy: "ff-or-merge-commit" | "rebase-onto-integration" | "squash-per-node";
            conflictResolution: "bounce-to-l1-lead" | "pause-node" | "escalate-owner";
            gate1: GateContract;
            gate2: GateContract;
        };
    };
    ownershipPolicy: OwnershipPolicy;
    dagRules: {
        requireAcyclic: true;
        tierEdgeDirection: "non-decreasing";
        forbidExclusiveOverlap: true;
        requireProductDeliverablesInFinalGate: true;
        dynamicNodeIdPrefix: "dyn-";
        defaultMaxReflectionRounds: number;
        defaultStallTimeoutMinutes: number;
    };
    nodes: DagNode[];
    notifications?: NotificationEdge[];
    handoffSlices: HandoffSlice[];
    extensions?: ExtensionBag;
};

export type PermitPoolConfig = {
    defaultPermits: number;
    maxPermits: number;
    lowMemPermits: number;
    lowMemThresholdGiB: number;
    stepPeakMemoryGiB: number;
    acquireTimeoutSeconds: number;
    coveredCommands: string[];
};

export type ModelTarget = {
    agent: string;
    model: string;
    quotaBucket: string;
    effort?: string | null;
};

export type ModelRoleBinding = {
    description: string;
    primary: ModelTarget;
    modeOverrides?: Record<string, ModelTarget>;
    fallbacks: Array<{
        trigger: "bucket-exhausted" | "five-hour-sleep-protect" | "provider-rate-limited" | "model-unavailable";
        target: ModelTarget;
    }>;
};

export type SwarmBudgetPolicy = {
    $schema?: string;
    schemaVersion: "swarm.budget-policy/v1";
    policyId: string;
    policyVersion: number;
    description?: string;
    modelsSource?: string | null;
    concurrency: {
        maxParallelAgents: number;
        minGuaranteedAgents: number;
        reservedSystemSeats: {
            l0Chief: 1;
            auditMin: number;
        };
        maxLaunchBatchSize: number;
    };
    callBudget: {
        totalCallBudget: number;
        poolsBps: {
            mainlineBps: number;
            reworkBps: number;
            dynamicReserveBps: number;
        };
        remainderTieBreakOrder: [BudgetPoolName, BudgetPoolName, BudgetPoolName];
        perTeamSoftCapRatio: number;
        forbidL0ReserveRaid: true;
        allowOwnerApprovedReallocation: boolean;
        exhaustionAction: "pause-new-dispatches" | "drain-running-only" | "escalate-owner";
    };
    hostProfile: {
        label?: string;
        cpuCores: number;
        totalMemoryGiB: number;
        totalSwapGiB: number;
        notes?: string;
    };
    gateAEffectiveSlots: {
        formula: "min(hardCap, ramTier, loadTier, tokenTier)";
        samplingIntervalSeconds: number;
        staleTelemetryMaxAgeSeconds: number;
        hysteresis: {
            scaleDownImmediate: true;
            scaleUpCooldownSeconds: number;
            scaleUpStepMax: number;
            ramRecoveryMarginGiB: number;
            loadRecoveryMarginPerCore: number;
            swapRecoveryMaxUsedRatio: number;
            swapRecoveryMaxGrowthMiBPerMin: number;
        };
        ramTiers: Array<{minAvailableGiB: number; maxSlots: number}>;
        swapGuard: {
            windowSeconds: 60;
            maxGrowthMiBPerMin: number;
            penaltyMultiplier: number;
            nonCompounding: true;
            freezeDispatchAboveSwapUsedRatio: number;
        };
        loadTiers: Array<{maxLoadPerCore: number; maxSlots: number}>;
        tokenTiers: Array<{minRemainingPct: number; maxSlots: number; note?: string}>;
    };
    gateBHeavyPermits: {
        decoupledFromAgentSlots: true;
        buildTypecheckPermits: PermitPoolConfig;
        browserPreviewPermits: PermitPoolConfig;
        combinedMemoryFloorGiB: number;
        mutualExclusionBelowFloor: boolean;
        lease: {
            heartbeatIntervalSeconds: number;
            suspectTimeoutSeconds: number;
            freezeCapacityOnSuspect: true;
            rejectStaleEpoch: true;
        };
    };
    modelRouting: {
        quotaSource: "orca-account-api" | "static-snapshot" | "none";
        quotaMaxAgeSeconds?: number;
        activeMode: string;
        modes: Record<string, {
            description: string;
            preferredProviders: string[];
            expiresAt: string | null;
            exitOnBucketRemainingPctBelow?: number | null;
            fallbackMode: string;
        }>;
        roleBindings: Record<string, ModelRoleBinding>;
        windowProtection: {
            fiveHourLowRemainingPct: number;
            resetBufferMinutes: number;
            sleepWhenAboveBuffer: true;
            sprintWhenWithinBuffer: true;
            forbidSprintWhenResetUnknown: true;
            neverSwitchModelMidSession: true;
        };
    };
    extensions?: ExtensionBag;
};

export type ChangeRequestKind = "owner_feature" | "owner_core" | "agent_primitive_request" | "agent_scope_rfc";

export type ChangeValidationReport = {
    computedBySystem: true;
    checkedAt: string;
    checkedTopologyRevision: number;
    acyclic: boolean;
    cyclePath: string[];
    tierMonotonicityOk: boolean;
    tierViolations: Array<{from: string; to: string; fromTier: Tier; toTier: Tier}>;
    pathConflicts: Array<{existingNodeId: string; existingPath: string; requestedPath: string}>;
    budgetAvailable: boolean;
    estimatedCalls: number;
    fundingPool: BudgetPoolName | "none";
};

export type TopologyPatch = {
    addNodes: DagNode[];
    addNotifications: NotificationEdge[];
    addDependsOn: Array<{nodeId: string; dependsOnIds: string[]}>;
};

export type OwnerDecisionCard = {
    problem: string;
    proposedScope: string;
    estimatedCalls: number;
    riskSummary: string;
    recommendedOption: string;
    options: Array<{id: string; label: string}>;
};

export type ChangeAuditEntry = {
    at: string;
    actor: string;
    action: string;
    fromStatus?: string | null;
    toStatus: string;
    detail: string;
};

type ChangeRequestCommon = {
    $schema?: string;
    schemaVersion: "swarm.change-request/v1";
    requestId: string;
    swarmId: string;
    baseTopologyRevision: number;
    payloadDigest: string;
    submittedAt: string;
    submittedBy: {
        actorType: "owner" | "l0" | "l1" | "l2" | "audit";
        actorId: string;
        authenticatedChannel: "nbdev-swarm-inbox" | "orca-run-mailbox" | "cli-owner" | "audit-channel";
        sessionRef?: string | null;
    };
    title: string;
    description: string;
    rationale?: string;
    approval: {
        requiredApprover: "owner-channel" | "audit-and-l0" | "owner";
        decision: "pending" | "auto_approved" | "approved" | "rejected";
        decidedBy?: string | null;
        decidedAt?: string | null;
        boundTopologyRevision?: number | null;
        boundPayloadDigest?: string | null;
        note?: string | null;
    };
    validationReport: ChangeValidationReport | null;
    auditLog: ChangeAuditEntry[];
    extensions?: ExtensionBag;
};

export type OwnerFeatureChangeRequest = ChangeRequestCommon & {
    kind: "owner_feature";
    status: "submitted" | "validating" | "approved" | "applied" | "deferred_to_backlog" | "rejected";
    promotedFromRfcId?: string | null;
    topologyPatch: TopologyPatch | null;
};

export type OwnerCoreChangeRequest = ChangeRequestCommon & {
    kind: "owner_core";
    status: "submitted" | "validating" | "approved" | "applied" | "deferred_to_backlog" | "rejected";
    promotedFromRfcId?: string | null;
    ownerCoreDetail: {
        targetTier: 0;
        assignedCoreVersion?: number | null;
        backwardCompatible: boolean;
        breakingMigrationPlan?: string | null;
        mergeTrainPriority: "urgent";
        broadcastToActiveTeams: true;
    };
    topologyPatch: TopologyPatch | null;
};

export type AgentPrimitiveChangeRequest = ChangeRequestCommon & {
    kind: "agent_primitive_request";
    status: "submitted" | "validating" | "approved" | "applied" | "deferred_to_backlog" | "rejected";
    primitiveRequestDetail: {
        requestingNodeId: string;
        targetPackage: string;
        requestedPrimitive: string;
        localFallbackStrategy: string;
        nonBlockingConfirmed: true;
        deduplication: {
            auditDecision: "pending" | "approved_new" | "merged_existing" | "rejected";
            auditorId?: string | null;
            mergedIntoRequestId?: string | null;
            affectedTeamIds: string[];
        };
    };
    topologyPatch: TopologyPatch | null;
};

export type AgentScopeRfcChangeRequest = ChangeRequestCommon & {
    kind: "agent_scope_rfc";
    status: "submitted" | "validating" | "pending_owner" | "approved_promoted" | "deferred_to_backlog" | "rejected";
    topologyPatch: null;
    scopeRfcDetail: {
        hardGateBlocked: true;
        budgetBurnForbidden: true;
        promotedToRequestId?: string | null;
        ownerDecisionCard: OwnerDecisionCard;
    };
};

export type SwarmChangeRequest =
    | OwnerFeatureChangeRequest
    | OwnerCoreChangeRequest
    | AgentPrimitiveChangeRequest
    | AgentScopeRfcChangeRequest;

export type BudgetPoolCounter = {
    allocated: number;
    spent: number;
    reserved: number;
    available: number;
};

export type PermitLease = {
    leaseId: string;
    epoch: number;
    attempt: number;
    holder: string;
    pid: number | null;
    startTicks: number | null;
    lastHeartbeatAt: string;
    state: "active" | "suspect";
};

export type PermitState = {
    inUse: number;
    suspectCount: number;
    limit: number;
    leases: PermitLease[];
};

export type MergeTicket = {
    ticketId: string;
    nodeId: string;
    sliceId: string | null;
    integrationBaseSha: string;
    sourceHeadSha: string;
    candidateSha: string | null;
    coreVersion: number;
    topologyRevision: number;
    queuedAt: string;
    priority: "normal" | "urgent";
    gate1Status: "pending" | "running" | "passed" | "failed";
    ticketState: "valid" | "stale" | "merged" | "rejected";
    attempts: number;
    invalidatedReason?: string | null;
};

export type VisualCapture = {
    captureId: string;
    label: string;
    theme: "light" | "dark";
    viewport: "desktop" | "narrow" | "mobile";
    width: number;
    height: number;
    dpr: number;
    commitSha: string;
    scene: string;
    capturedAt: string;
    round: number;
};

export type VisualEvidence = {
    references: ReadOnlyRef[];
    latestCaptures: VisualCapture[];
    labEmbed: {
        component: string;
        scene?: string | null;
        checkout?: string | null;
        vp?: string | null;
        theme?: string | null;
    } | null;
    auditVerdict: {
        status: "pending" | "pass" | "warn" | "reject" | "revoked" | "disconnected";
        vetoActive: boolean;
        auditorRef?: string | null;
        candidateSha?: string | null;
        reviewedAt?: string | null;
        comment?: string | null;
        defectCount: number;
    };
    gapList: Array<{
        item: string;
        kind: "missing" | "diff" | "blocked-backend" | "deferred";
        severity: "p0" | "p1" | "p2";
        note?: string | null;
    }>;
};

export type NodeExecutionStatus =
    | "standby"
    | "running"
    | "reflecting"
    | "auditing"
    | "external_running"
    | "completed"
    | "needs_owner"
    | "paused";

export type NodeIntegrationStatus =
    | "not_queued"
    | "blocked_by_deps"
    | "ready_for_audit"
    | "queued_merge"
    | "merged"
    | "conflict_bounced"
    | "tooling_only";

export type NodeLiveState = {
    nodeId: string;
    title: string;
    parentTeamId: string;
    tier: Tier;
    wave: string;
    kind: NodeKind;
    deliverableKind: DeliverableKind;
    executionStatus: NodeExecutionStatus;
    integrationStatus: NodeIntegrationStatus;
    canonicalDependsOn: string[];
    blockedReasons: Array<{
        kind: "dependency" | "resource" | "owner_decision" | "overlap_freeze" | "disconnected";
        detail: string;
    }>;
    activeSeats: number;
    callsSpent: number;
    callsReserved: number;
    reflectionRound: number;
    maxReflectionRounds: number;
    executionRef: {
        runtime: "orca" | "local-cli" | "external" | "none";
        branch: string | null;
        workspace: string | null;
        refId: string | null;
        attempt: number | null;
    };
    lastHeartbeatAt?: string | null;
    stalledSince?: string | null;
    visualEvidence?: VisualEvidence | null;
    extensions?: ExtensionBag;
};

export type OwnerCommandIntent =
    | "feedback"
    | "approve_change"
    | "reject_change"
    | "defer_change"
    | "pause"
    | "resume"
    | "cancel"
    | "inject_feature"
    | "inject_core"
    | "approve_final_merge";

export type OwnerCommandRecord = {
    commandId: string;
    runId: string;
    receivedAt: string;
    source: "nbdev-swarm-inbox" | "cli" | "orca-chat";
    targetNodeId: string | null;
    targetEntityId?: string | null;
    targetRevision?: number | null;
    targetDigest?: string | null;
    intent: OwnerCommandIntent;
    message: string;
    status: "accepted" | "routed" | "applied" | "rejected" | "stale";
    handledAt?: string | null;
    reason?: string | null;
};

export type QuotaSnapshot = {
    provider: string;
    bucket: string;
    sampledAt: string | null;
    stale: boolean;
    fiveHourUsedPct: number | null;
    fiveHourResetAt?: string | null;
    sevenDayUsedPct: number | null;
    sevenDayResetAt?: string | null;
    status: "healthy" | "drain_priority" | "sleep_protect" | "sprint_window" | "exhausted" | "unknown";
    activeModeNote?: string | null;
};

export type HostTelemetrySnapshot = {
    sampledAt: string;
    stale: boolean;
    cpuCores: number;
    totalMemoryGiB: number;
    availableMemoryGiB: number;
    swapTotalGiB: number;
    swapUsedGiB: number;
    swapGrowthMiBPerMin: number;
    load1m: number;
    load5m: number;
    load15m: number;
    limitingGate: "hardCap" | "ramTier" | "loadTier" | "tokenTier" | "swapGuard" | "staleTelemetry";
};

export type SwarmStateSnapshot = {
    $schema?: string;
    schemaVersion: "swarm.state/v1";
    swarmId: string;
    runId: string;
    title: string;
    projectName: string;
    topologyRevision: number;
    policyDigest: string;
    stateRevision: number;
    updatedAt: string;
    lifecyclePhase: "standby" | "running" | "draining" | "paused" | "awaiting_owner_merge" | "completed" | "aborted";
    integrationBranch: {
        name: string;
        worktreeName: string | null;
        headSha: string | null;
        coreVersion: number;
        mergedNodeIds: string[];
        mergeQueue: MergeTicket[];
    };
    cockpit: {
        agents: {
            active: number;
            starting: number;
            externalObserved: number;
            systemReservedUnused: number;
            availableForNewDispatch: number;
            effectiveCap: number;
            hardCap: number;
            standby: number;
            paused: number;
            needsOwner: number;
        };
        budget: {
            totalCalls: number;
            spentCalls: number;
            reservedCalls: number;
            availableCalls: number;
            pools: Record<BudgetPoolName, BudgetPoolCounter>;
            auditBudget: BudgetPoolCounter;
            historicalImport: {
                spentCalls: number;
                sourceNote: string;
                importedAt: string;
            } | null;
        };
        hostTelemetry: HostTelemetrySnapshot;
        permits: {
            buildTypecheck: PermitState;
            browserPreview: PermitState;
        };
        quotas: QuotaSnapshot[];
        auditSummary: {
            greenCount: number;
            yellowCount: number;
            redCount: number;
            activeVetoCount: number;
        };
    };
    teams: Array<{
        teamId: string;
        name: string;
        tier: Tier;
        status: "standby" | "active" | "blocked" | "completed" | "paused";
        allocatedCalls: number;
        spentCalls: number;
        reservedCalls: number;
        activeAgents: number;
        nodeIds: string[];
    }>;
    nodes: NodeLiveState[];
    notifications: NotificationEdge[];
    handoffSlices: HandoffSlice[];
    changeRequests: Array<{
        requestId: string;
        kind: ChangeRequestKind;
        title: string;
        status: string;
        baseTopologyRevision: number;
        payloadDigest: string;
        submittedAt: string;
        submittedBy: string;
        requiresOwnerAction: boolean;
        ownerDecisionCard?: OwnerDecisionCard | null;
    }>;
    ownerCommands: OwnerCommandRecord[];
    recentEvents: Array<{
        eventId: number;
        at: string;
        level: "info" | "warn" | "error";
        category: "lifecycle" | "dispatch" | "reflection" | "audit" | "merge" | "throttle" | "change_request" | "owner_command";
        nodeId?: string | null;
        message: string;
    }>;
    extensions?: ExtensionBag;
};
