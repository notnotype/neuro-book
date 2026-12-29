import type {
    BudgetPoolCounter,
    BudgetPoolName,
    HostTelemetrySnapshot,
    PermitLease,
    QuotaSnapshot,
    SwarmBudgetPolicy,
} from "./types.js";

/**
 * M4 双闸动态调频与 256 有成本工作尝试账务纯引擎：
 * 1. 基点 + 最大余数法精确整数分池；
 * 2. `(runId, nodeId, sliceId, attempt)` 幂等预留、转 spent 与释放；
 * 3. 闸门 A：宿主机 RAM/Load/Swap（60s 单次 0.5× 非累乘）+ 滞回防抖 + 多桶 Token + 5h/7d 保护；
 * 4. 闸门 B：重算通行证租约（首日 1+1，heartbeat / 60s suspect 冻结容量 / 旧 epoch 丢弃）。
 */

export type AllocatedBudgetPools = Record<BudgetPoolName, number>;

/** 基点（合计必须 10000）+ 最大余数法分配三池整数额度，固定 tie-break 顺序。 */
export function allocateBudgetPools(policy: SwarmBudgetPolicy): AllocatedBudgetPools {
    const total = policy.callBudget.totalCallBudget;
    const bps: Record<BudgetPoolName, number> = {
        mainline: policy.callBudget.poolsBps.mainlineBps,
        rework: policy.callBudget.poolsBps.reworkBps,
        dynamicReserve: policy.callBudget.poolsBps.dynamicReserveBps,
    };
    const bpsSum = bps.mainline + bps.rework + bps.dynamicReserve;
    if (bpsSum !== 10_000) {
        throw new Error(`poolsBps 基点合计必须等于 10000，当前为 ${bpsSum}`);
    }

    const order = policy.callBudget.remainderTieBreakOrder;
    const raw = order.map((pool, orderIndex) => {
        const numerator = total * bps[pool];
        return {
            pool,
            orderIndex,
            floor: Math.floor(numerator / 10_000),
            remainder: numerator % 10_000,
        };
    });

    let remaining = total - raw.reduce((acc, item) => acc + item.floor, 0);
    const byRemainder = [...raw].sort((a, b) => (b.remainder - a.remainder) || (a.orderIndex - b.orderIndex));
    const allocated: AllocatedBudgetPools = {mainline: 0, rework: 0, dynamicReserve: 0};
    for (const item of raw) allocated[item.pool] = item.floor;
    for (const item of byRemainder) {
        if (remaining <= 0) break;
        allocated[item.pool] += 1;
        remaining -= 1;
    }
    return allocated;
}

export type AttemptKind =
    | "initial_dispatch"
    | "same_attempt_message"
    | "followup_task"
    | "audit_initial"
    | "rework_retry"
    | "rework_reaudit";

export type AttemptStatus = "reserved" | "spent" | "released";

export type BudgetAttemptRecord = {
    attemptKey: string;
    runId: string;
    nodeId: string;
    sliceId: string;
    attempt: number;
    teamId: string | null;
    pool: BudgetPoolName;
    isAudit: boolean;
    cost: 0 | 1;
    status: AttemptStatus;
    kind: AttemptKind;
    createdAt: string;
    updatedAt: string;
    reason?: string;
};

export function makeAttemptKey(runId: string, nodeId: string, sliceId: string, attempt: number): string {
    return `${runId}::${nodeId}::${sliceId}::${attempt}`;
}

/** 按事件类别判定本次尝试的计费成本（0 或 1）与默认归属池。 */
export function attemptCostAndPool(kind: AttemptKind, overridePool?: BudgetPoolName): {cost: 0 | 1; pool: BudgetPoolName; isAudit: boolean} {
    if (kind === "same_attempt_message") {
        return {cost: 0, pool: overridePool ?? "mainline", isAudit: false};
    }
    if (kind === "audit_initial") {
        return {cost: 1, pool: "mainline", isAudit: true};
    }
    if (kind === "rework_retry") {
        return {cost: 1, pool: "rework", isAudit: false};
    }
    if (kind === "rework_reaudit") {
        return {cost: 1, pool: "rework", isAudit: true};
    }
    return {cost: 1, pool: overridePool ?? "mainline", isAudit: false};
}

export type LedgerSummary = {
    totalCalls: number;
    spentCalls: number;
    reservedCalls: number;
    availableCalls: number;
    pools: Record<BudgetPoolName, BudgetPoolCounter>;
    auditBudget: BudgetPoolCounter;
};

export function computeLedgerSummary(
    policy: SwarmBudgetPolicy,
    auditAllocated: number,
    historicalSpentMainline: number,
    attempts: readonly BudgetAttemptRecord[],
): LedgerSummary {
    const allocated = allocateBudgetPools(policy);
    const spent: Record<BudgetPoolName, number> = {
        mainline: historicalSpentMainline,
        rework: 0,
        dynamicReserve: 0,
    };
    const reserved: Record<BudgetPoolName, number> = {
        mainline: 0,
        rework: 0,
        dynamicReserve: 0,
    };
    let auditSpent = 0;
    let auditReserved = 0;

    for (const item of attempts) {
        if (item.cost === 0 || item.status === "released") continue;
        if (item.status === "spent") {
            spent[item.pool] += item.cost;
            if (item.isAudit && item.pool === "mainline") auditSpent += item.cost;
        } else if (item.status === "reserved") {
            reserved[item.pool] += item.cost;
            if (item.isAudit && item.pool === "mainline") auditReserved += item.cost;
        }
    }

    const pools: Record<BudgetPoolName, BudgetPoolCounter> = {
        mainline: {
            allocated: allocated.mainline,
            spent: spent.mainline,
            reserved: reserved.mainline,
            available: Math.max(0, allocated.mainline - spent.mainline - reserved.mainline),
        },
        rework: {
            allocated: allocated.rework,
            spent: spent.rework,
            reserved: reserved.rework,
            available: Math.max(0, allocated.rework - spent.rework - reserved.rework),
        },
        dynamicReserve: {
            allocated: allocated.dynamicReserve,
            spent: spent.dynamicReserve,
            reserved: reserved.dynamicReserve,
            available: Math.max(0, allocated.dynamicReserve - spent.dynamicReserve - reserved.dynamicReserve),
        },
    };

    const spentCalls = spent.mainline + spent.rework + spent.dynamicReserve;
    const reservedCalls = reserved.mainline + reserved.rework + reserved.dynamicReserve;
    return {
        totalCalls: policy.callBudget.totalCallBudget,
        spentCalls,
        reservedCalls,
        availableCalls: Math.max(0, policy.callBudget.totalCallBudget - spentCalls - reservedCalls),
        pools,
        auditBudget: {
            allocated: auditAllocated,
            spent: auditSpent,
            reserved: auditReserved,
            available: Math.max(0, auditAllocated - auditSpent - auditReserved),
        },
    };
}

// ============================================================================
// 闸门 A：宿主机动态并发计算 + 滞回防抖 + 多桶配额窗口保护
// ============================================================================

export type GateAHysteresisState = {
    currentCap: number;
    recoverySinceMs: number | null;
};

export type GateAOccupancy = {
    active: number;
    starting: number;
    externalObserved: number;
    systemReservedUnused: number;
};

export type BucketGateDecision = {
    bucket: string;
    allowedSlots: number;
    status: QuotaSnapshot["status"];
    reason: string;
    canDispatch: boolean;
};

export type GateAEvaluation = {
    rawHostCap: number;
    effectiveCap: number;
    availableForNewDispatch: number;
    limitingGate: HostTelemetrySnapshot["limitingGate"];
    nextHysteresis: GateAHysteresisState;
    activeRoutingMode: string;
    routingModeFallbackReason: string | null;
    bucketDecisions: Record<string, BucketGateDecision>;
    /** 回写评估状态后的实时配额快照（供状态快照直接展示，避免陈旧/休眠桶在 UI 里仍显绿色健康）。 */
    evaluatedQuotas: QuotaSnapshot[];
};

function matchDescendingTier(value: number, tiers: ReadonlyArray<{threshold: number; maxSlots: number}>): number {
    for (const tier of tiers) {
        if (value >= tier.threshold) return tier.maxSlots;
    }
    return tiers.at(-1)?.maxSlots ?? 0;
}

function matchAscendingTier(value: number, tiers: ReadonlyArray<{threshold: number; maxSlots: number}>): number {
    for (const tier of tiers) {
        if (value <= tier.threshold) return tier.maxSlots;
    }
    return tiers.at(-1)?.maxSlots ?? 0;
}

/** 根据当前时间与配额余量评估是否需要把动态模式（如 Antigravity 7d 消耗期）自动回退到常态模式。 */
export function resolveActiveRoutingMode(
    policy: SwarmBudgetPolicy,
    quotas: readonly QuotaSnapshot[],
    nowMs: number,
): {mode: string; fallbackReason: string | null} {
    const configured = policy.modelRouting.activeMode;
    const modeSpec = policy.modelRouting.modes[configured];
    if (!modeSpec) return {mode: configured, fallbackReason: null};

    if (modeSpec.expiresAt !== null) {
        const expMs = Date.parse(modeSpec.expiresAt);
        if (!Number.isNaN(expMs) && nowMs >= expMs) {
            return {mode: modeSpec.fallbackMode, fallbackReason: `动态模式 ${configured} 已到达截止时刻 ${modeSpec.expiresAt}，自动回退 ${modeSpec.fallbackMode}`};
        }
    }
    if (modeSpec.exitOnBucketRemainingPctBelow !== null && modeSpec.exitOnBucketRemainingPctBelow !== undefined) {
        const primaryProvider = modeSpec.preferredProviders[0];
        // SF-5：按当前模式或主角色显式引用的 quotaBucket 定位主力桶，避免 antigravity 下 gemini-weekly 与 3p 双桶混淆
        const preferredBuckets: string[] = [];
        for (const binding of Object.values(policy.modelRouting.roleBindings)) {
            const overrideTarget = binding.modeOverrides?.[configured];
            if (overrideTarget && overrideTarget.quotaBucket.startsWith(`${primaryProvider}:`) && !preferredBuckets.includes(overrideTarget.quotaBucket)) {
                preferredBuckets.push(overrideTarget.quotaBucket);
            }
        }
        for (const binding of Object.values(policy.modelRouting.roleBindings)) {
            if (binding.primary.quotaBucket.startsWith(`${primaryProvider}:`) && !preferredBuckets.includes(binding.primary.quotaBucket)) {
                preferredBuckets.push(binding.primary.quotaBucket);
            }
        }
        let matched: QuotaSnapshot | undefined;
        for (const bucketName of preferredBuckets) {
            const found = quotas.find((q) => q.bucket === bucketName && q.sevenDayUsedPct !== null);
            if (found) {
                matched = found;
                break;
            }
        }
        if (!matched) {
            matched = quotas.find((q) => q.provider === primaryProvider && q.sevenDayUsedPct !== null);
        }
        if (matched && matched.sevenDayUsedPct !== null) {
            const remaining = 100 - matched.sevenDayUsedPct;
            if (remaining < modeSpec.exitOnBucketRemainingPctBelow) {
                return {
                    mode: modeSpec.fallbackMode,
                    fallbackReason: `主力桶 ${matched.bucket} 7d 剩余 ${remaining.toFixed(1)}% 低于阈值 ${modeSpec.exitOnBucketRemainingPctBelow}%，自动回退 ${modeSpec.fallbackMode}`,
                };
            }
        }
    }
    return {mode: configured, fallbackReason: null};
}

/** 评估单个配额桶的并发上限与 5h/7d 窗口保护状态（单桶耗尽不连坐其它健康渠道）。 */
export function evaluateQuotaBucket(
    policy: SwarmBudgetPolicy,
    quota: QuotaSnapshot,
    nowMs: number,
): BucketGateDecision {
    const maxAgeMs = (policy.modelRouting.quotaMaxAgeSeconds ?? 300) * 1000;
    const sampledMs = quota.sampledAt ? Date.parse(quota.sampledAt) : Number.NaN;
    if (quota.stale || Number.isNaN(sampledMs) || (nowMs - sampledMs) > maxAgeMs) {
        return {
            bucket: quota.bucket,
            allowedSlots: 0,
            status: "unknown",
            reason: "配额样本缺失或陈旧，安全归 0 禁止新派",
            canDispatch: false,
        };
    }

    const fiveHourRem = quota.fiveHourUsedPct === null ? null : Math.max(0, 100 - quota.fiveHourUsedPct);
    const sevenDayRem = quota.sevenDayUsedPct === null ? null : Math.max(0, 100 - quota.sevenDayUsedPct);

    // 7d 周桶耗尽具有最高优先级
    if (sevenDayRem !== null && sevenDayRem <= 0) {
        return {
            bucket: quota.bucket,
            allowedSlots: 0,
            status: "exhausted",
            reason: "7d 周额度已耗尽",
            canDispatch: false,
        };
    }
    if (fiveHourRem !== null && fiveHourRem <= 0) {
        return {
            bucket: quota.bucket,
            allowedSlots: 0,
            status: "exhausted",
            reason: "5h 窗口额度已耗尽",
            canDispatch: false,
        };
    }

    const wp = policy.modelRouting.windowProtection;
    if (fiveHourRem !== null && fiveHourRem < wp.fiveHourLowRemainingPct) {
        const resetMs = quota.fiveHourResetAt ? Date.parse(quota.fiveHourResetAt) : Number.NaN;
        if (Number.isNaN(resetMs)) {
            return {
                bucket: quota.bucket,
                allowedSlots: 0,
                status: "sleep_protect",
                reason: "5h 剩余低于保护线且重置时刻未知，禁止冲刺",
                canDispatch: false,
            };
        }
        const minutesToReset = (resetMs - nowMs) / 60_000;
        if (minutesToReset > wp.resetBufferMinutes) {
            return {
                bucket: quota.bucket,
                allowedSlots: 0,
                status: "sleep_protect",
                reason: `5h 剩余 ${fiveHourRem.toFixed(1)}% < ${wp.fiveHourLowRemainingPct}% 且距重置 ${Math.ceil(minutesToReset)}m > ${wp.resetBufferMinutes}m，休眠保护暂停新派`,
                canDispatch: false,
            };
        }
        // <= 30 分钟且仍有余额：限额冲刺放行
        const sprintSlots = matchDescendingTier(
            fiveHourRem,
            policy.gateAEffectiveSlots.tokenTiers.map((t) => ({threshold: t.minRemainingPct, maxSlots: t.maxSlots})),
        );
        const boundedSprint = Math.max(1, Math.min(sprintSlots, 4));
        return {
            bucket: quota.bucket,
            allowedSlots: boundedSprint,
            status: "sprint_window",
            reason: `5h 剩余 ${fiveHourRem.toFixed(1)}% 且距重置 ${Math.max(0, Math.ceil(minutesToReset))}m <= ${wp.resetBufferMinutes}m，限额冲刺放行`,
            canDispatch: true,
        };
    }

    const explicitRemaining = [fiveHourRem, sevenDayRem].filter((v): v is number => v !== null);
    if (explicitRemaining.length === 0) {
        return {
            bucket: quota.bucket,
            allowedSlots: 0,
            status: "unknown",
            reason: "未返回任何可用窗口余量",
            canDispatch: false,
        };
    }
    const lowestRemaining = Math.min(...explicitRemaining);
    const tierSlots = matchDescendingTier(
        lowestRemaining,
        policy.gateAEffectiveSlots.tokenTiers.map((t) => ({threshold: t.minRemainingPct, maxSlots: t.maxSlots})),
    );
    return {
        bucket: quota.bucket,
        allowedSlots: tierSlots,
        status: tierSlots <= 0 ? "exhausted" : (quota.status === "drain_priority" ? "drain_priority" : "healthy"),
        reason: `最低窗口余量 ${lowestRemaining.toFixed(1)}%`,
        canDispatch: tierSlots > 0,
    };
}

/**
 * 闸门 A 完整评估：支持坏/陈旧样本安全归零、Swap 单次 0.5× 非累乘惩罚、升档滞回 60s 冷却且每次最多 +4。
 */
export function evaluateGateA(options: {
    policy: SwarmBudgetPolicy;
    telemetry: HostTelemetrySnapshot;
    quotas: readonly QuotaSnapshot[];
    occupancy: GateAOccupancy;
    previous: GateAHysteresisState;
    nowMs: number;
}): GateAEvaluation {
    const {policy, telemetry, quotas, occupancy, previous, nowMs} = options;
    const gateA = policy.gateAEffectiveSlots;
    const hardCap = policy.concurrency.maxParallelAgents;
    const {mode: activeRoutingMode, fallbackReason: routingModeFallbackReason} = resolveActiveRoutingMode(policy, quotas, nowMs);

    const bucketDecisions: Record<string, BucketGateDecision> = {};
    const evaluatedQuotas: QuotaSnapshot[] = quotas.map((q) => {
        const decision = evaluateQuotaBucket(policy, q, nowMs);
        bucketDecisions[q.bucket] = decision;
        const status: QuotaSnapshot["status"] = decision.status === "healthy" && activeRoutingMode !== "normal" && q.provider === policy.modelRouting.modes[activeRoutingMode]?.preferredProviders[0] && q.bucket.endsWith("weekly")
            ? "drain_priority"
            : decision.status;
        return {
            ...q,
            stale: q.stale || decision.status === "unknown",
            status,
        };
    });

    const sampledMs = Date.parse(telemetry.sampledAt);
    const isStale = telemetry.stale
        || Number.isNaN(sampledMs)
        || (nowMs - sampledMs) > gateA.staleTelemetryMaxAgeSeconds * 1000
        || !Number.isFinite(telemetry.availableMemoryGiB)
        || !Number.isFinite(telemetry.load1m)
        || telemetry.cpuCores <= 0;

    if (isStale) {
        return {
            rawHostCap: 0,
            effectiveCap: 0,
            availableForNewDispatch: 0,
            limitingGate: "staleTelemetry",
            nextHysteresis: {currentCap: 0, recoverySinceMs: null},
            activeRoutingMode,
            routingModeFallbackReason,
            bucketDecisions,
            evaluatedQuotas,
        };
    }

    // 1. RAM 阶梯（降序首个含等号）
    const ramCap = matchDescendingTier(
        telemetry.availableMemoryGiB,
        gateA.ramTiers.map((t) => ({threshold: t.minAvailableGiB, maxSlots: t.maxSlots})),
    );
    // 2. Load/Core 阶梯（升序首个含等号）
    const loadPerCore = telemetry.load1m / telemetry.cpuCores;
    const loadCap = matchAscendingTier(
        loadPerCore,
        gateA.loadTiers.map((t) => ({threshold: t.maxLoadPerCore, maxSlots: t.maxSlots})),
    );

    // 3. Token 阶梯（MF-2）：取当前健康可派发渠道桶中的最高允许并发上限（单桶耗尽只降级该角色 fallback，不封死其它健康渠道）
    const decisionList = Object.values(bucketDecisions);
    const healthyDecisions = decisionList.filter((b) => b.canDispatch);
    const hasAnyHealthyBucket = quotas.length === 0 || healthyDecisions.length > 0;
    const tokenCap = quotas.length === 0
        ? hardCap
        : (healthyDecisions.length > 0 ? Math.max(...healthyDecisions.map((b) => b.allowedSlots)) : 0);

    let rawHostCap = Math.min(hardCap, ramCap, loadCap, tokenCap);
    let limitingGate: HostTelemetrySnapshot["limitingGate"] = "hardCap";
    if (tokenCap < hardCap && tokenCap <= ramCap && tokenCap <= loadCap) limitingGate = "tokenTier";
    else if (ramCap < hardCap && ramCap <= loadCap) limitingGate = "ramTier";
    else if (loadCap < hardCap && loadCap < ramCap) limitingGate = "loadTier";

    // 4. Swap 防护：无 Swap 跳过比例；> 80% 冻新派；60s 净增 > 256 MiB/min 仅单次 0.5x 向下取整
    const swapUsedRatio = telemetry.swapTotalGiB > 0 ? telemetry.swapUsedGiB / telemetry.swapTotalGiB : 0;
    const swapFrozen = telemetry.swapTotalGiB > 0 && swapUsedRatio > gateA.swapGuard.freezeDispatchAboveSwapUsedRatio;
    if (swapFrozen) {
        rawHostCap = 0;
        limitingGate = "swapGuard";
    } else if (telemetry.swapGrowthMiBPerMin > gateA.swapGuard.maxGrowthMiBPerMin) {
        // 对当轮原始上限执行单次乘法，绝不在 previous.currentCap 上累乘
        rawHostCap = Math.floor(rawHostCap * gateA.swapGuard.penaltyMultiplier);
        limitingGate = "swapGuard";
    }

    // 5. 滞回防抖：降档立即生效并清零冷却；升档须同时满足回升裕量 + 连续 60s + 每次最多 +4
    let effectiveCap = previous.currentCap;
    let recoverySinceMs = previous.recoverySinceMs;

    if (rawHostCap <= previous.currentCap) {
        effectiveCap = rawHostCap;
        recoverySinceMs = null;
    } else {
        // 核对回升裕量（RAM 多留 +0.5 GiB、Load/Core 低于边界 -0.2、Swap < 75% 且增速 < 128）
        const nextCandidateCap = Math.min(rawHostCap, previous.currentCap + gateA.hysteresis.scaleUpStepMax);
        const ramWithMargin = matchDescendingTier(
            Math.max(0, telemetry.availableMemoryGiB - gateA.hysteresis.ramRecoveryMarginGiB),
            gateA.ramTiers.map((t) => ({threshold: t.minAvailableGiB, maxSlots: t.maxSlots})),
        );
        const loadWithMargin = matchAscendingTier(
            loadPerCore + gateA.hysteresis.loadRecoveryMarginPerCore,
            gateA.loadTiers.map((t) => ({threshold: t.maxLoadPerCore, maxSlots: t.maxSlots})),
        );
        const swapRecovered = (telemetry.swapTotalGiB === 0 || swapUsedRatio <= gateA.hysteresis.swapRecoveryMaxUsedRatio)
            && telemetry.swapGrowthMiBPerMin <= gateA.hysteresis.swapRecoveryMaxGrowthMiBPerMin;
        const marginSupportsScaleUp = swapRecovered && Math.min(hardCap, ramWithMargin, loadWithMargin, tokenCap) > previous.currentCap;

        if (!marginSupportsScaleUp) {
            recoverySinceMs = null;
        } else if (recoverySinceMs === null) {
            recoverySinceMs = nowMs;
        } else if ((nowMs - recoverySinceMs) >= gateA.hysteresis.scaleUpCooldownSeconds * 1000) {
            effectiveCap = Math.min(nextCandidateCap, ramWithMargin, loadWithMargin, tokenCap, hardCap);
            recoverySinceMs = null;
        }
    }

    if (!hasAnyHealthyBucket && effectiveCap > 0) {
        limitingGate = "tokenTier";
    }

    const availableForNewDispatch = !hasAnyHealthyBucket
        ? 0
        : Math.max(
            0,
            effectiveCap
                - occupancy.active
                - occupancy.starting
                - occupancy.externalObserved
                - occupancy.systemReservedUnused,
        );

    return {
        rawHostCap,
        effectiveCap,
        availableForNewDispatch,
        limitingGate,
        nextHysteresis: {currentCap: effectiveCap, recoverySinceMs},
        activeRoutingMode,
        routingModeFallbackReason,
        bucketDecisions,
        evaluatedQuotas,
    };
}

// ============================================================================
// 闸门 B：重算通行证租约状态机（支持 heartbeat、60s suspect 冻结容量与旧 epoch 拒收）
// ============================================================================

export type GateBClass = "build" | "browser";

export type GateBAcquireInput = {
    leaseId: string;
    permitClass: GateBClass;
    holder: string;
    attempt: number;
    pid: number | null;
    startTicks: number | null;
    availableMemoryGiB: number;
    nowIso: string;
};

export type GateBAcquireResult =
    | {ok: true; lease: PermitLease}
    | {ok: false; code: "capacity_exhausted" | "memory_below_floor" | "mutual_exclusion_active"; reason: string};

export class GateBLeaseManager {
    private epochCounter = 0;
    private readonly leases = new Map<string, {permitClass: GateBClass; lease: PermitLease}>();

    constructor(private readonly policy: SwarmBudgetPolicy) {}

    /** 按可用内存计算当前有效并发上限（首日保守使用 defaultPermits）。 */
    effectiveLimit(permitClass: GateBClass, availableMemoryGiB: number): number {
        const pool = permitClass === "build"
            ? this.policy.gateBHeavyPermits.buildTypecheckPermits
            : this.policy.gateBHeavyPermits.browserPreviewPermits;
        if (availableMemoryGiB < this.policy.gateBHeavyPermits.combinedMemoryFloorGiB) {
            return Math.min(1, pool.lowMemPermits);
        }
        if (availableMemoryGiB < pool.lowMemThresholdGiB) {
            return pool.lowMemPermits;
        }
        return pool.defaultPermits;
    }

    /** 扫描失联超过 suspectTimeoutSeconds 的租约，转为 suspect 并继续占用（冻结）容量防超配。 */
    sweepSuspects(nowMs: number): PermitLease[] {
        const timeoutMs = this.policy.gateBHeavyPermits.lease.suspectTimeoutSeconds * 1000;
        const newlySuspect: PermitLease[] = [];
        for (const entry of this.leases.values()) {
            if (entry.lease.state === "suspect") continue;
            const hbMs = Date.parse(entry.lease.lastHeartbeatAt);
            if (Number.isNaN(hbMs) || (nowMs - hbMs) >= timeoutMs) {
                entry.lease = {...entry.lease, state: "suspect"};
                newlySuspect.push(entry.lease);
            }
        }
        return newlySuspect;
    }

    acquire(input: GateBAcquireInput): GateBAcquireResult {
        const nowMs = Date.parse(input.nowIso);
        if (!Number.isNaN(nowMs)) this.sweepSuspects(nowMs);

        const pool = input.permitClass === "build"
            ? this.policy.gateBHeavyPermits.buildTypecheckPermits
            : this.policy.gateBHeavyPermits.browserPreviewPermits;

        // 低于组合内存底线时，两类重算互斥
        const belowFloor = input.availableMemoryGiB < this.policy.gateBHeavyPermits.combinedMemoryFloorGiB;
        if (belowFloor && this.policy.gateBHeavyPermits.mutualExclusionBelowFloor && this.leases.size > 0) {
            return {
                ok: false,
                code: "mutual_exclusion_active",
                reason: `可用内存 ${input.availableMemoryGiB.toFixed(2)} GiB 低于组合红线 ${this.policy.gateBHeavyPermits.combinedMemoryFloorGiB} GiB，build/browser 互斥等待释放`,
            };
        }

        // 单次步骤峰值内存检查（SF-1：首张租约亦严守峰值内存 + 0.5 GiB 余量，防宿主机低内存 OOM）
        if (input.availableMemoryGiB < pool.stepPeakMemoryGiB + 0.5) {
            return {
                ok: false,
                code: "memory_below_floor",
                reason: `可用内存 ${input.availableMemoryGiB.toFixed(2)} GiB 不足支撑新步骤峰值 ${pool.stepPeakMemoryGiB} GiB + 0.5 GiB 余量`,
            };
        }

        const limit = this.effectiveLimit(input.permitClass, input.availableMemoryGiB);
        // active 与 suspect 均冻结容量，防止孤儿进程仍在运行却超配发证
        const occupied = [...this.leases.values()].filter((e) => e.permitClass === input.permitClass).length;
        if (occupied >= limit) {
            return {
                ok: false,
                code: "capacity_exhausted",
                reason: `${input.permitClass} 通行证已占满（${occupied}/${limit}，含 suspect 冻结容量）`,
            };
        }

        this.epochCounter += 1;
        const lease: PermitLease = {
            leaseId: input.leaseId,
            epoch: this.epochCounter,
            attempt: input.attempt,
            holder: input.holder,
            pid: input.pid,
            startTicks: input.startTicks,
            lastHeartbeatAt: input.nowIso,
            state: "active",
        };
        this.leases.set(input.leaseId, {permitClass: input.permitClass, lease});
        return {ok: true, lease};
    }

    heartbeat(leaseId: string, epoch: number, nowIso: string): {ok: true; lease: PermitLease} | {ok: false; code: "not_found" | "stale_epoch"} {
        const entry = this.leases.get(leaseId);
        if (!entry) return {ok: false, code: "not_found"};
        if (entry.lease.epoch !== epoch) return {ok: false, code: "stale_epoch"};
        entry.lease = {...entry.lease, lastHeartbeatAt: nowIso, state: "active"};
        return {ok: true, lease: entry.lease};
    }

    /** 释放租约：严格校验 epoch，旧 epoch 迟到的释放消息直接丢弃不动新租约。 */
    release(leaseId: string, epoch: number): {ok: true} | {ok: false; code: "not_found" | "stale_epoch"} {
        const entry = this.leases.get(leaseId);
        if (!entry) return {ok: false, code: "not_found"};
        if (entry.lease.epoch !== epoch) return {ok: false, code: "stale_epoch"};
        this.leases.delete(leaseId);
        return {ok: true};
    }

    /** 仅在核实孤儿进程组已彻底退出后，允许管理员/调度器按精确 epoch 强制回收 suspect 租约。 */
    reclaimConfirmedDeadSuspect(leaseId: string, epoch: number): {ok: true} | {ok: false; code: "not_found" | "stale_epoch" | "not_suspect"} {
        const entry = this.leases.get(leaseId);
        if (!entry) return {ok: false, code: "not_found"};
        if (entry.lease.epoch !== epoch) return {ok: false, code: "stale_epoch"};
        if (entry.lease.state !== "suspect") return {ok: false, code: "not_suspect"};
        this.leases.delete(leaseId);
        return {ok: true};
    }

    /** 导出内存租约供持久化至 SQLite `permit_leases`。 */
    exportLeases(): Array<{permitClass: GateBClass; lease: PermitLease}> {
        return [...this.leases.values()].map((e) => ({permitClass: e.permitClass, lease: {...e.lease}}));
    }

    /** 从 SQLite `permit_leases` 恢复既有租约与最大 epoch。 */
    restoreLeases(entries: ReadonlyArray<{permitClass: GateBClass; lease: PermitLease}>): void {
        this.leases.clear();
        let maxEpoch = this.epochCounter;
        for (const item of entries) {
            this.leases.set(item.lease.leaseId, {permitClass: item.permitClass, lease: {...item.lease}});
            if (item.lease.epoch > maxEpoch) maxEpoch = item.lease.epoch;
        }
        this.epochCounter = maxEpoch;
    }

    snapshot(availableMemoryGiB: number): {buildTypecheck: {inUse: number; suspectCount: number; limit: number; leases: PermitLease[]}; browserPreview: {inUse: number; suspectCount: number; limit: number; leases: PermitLease[]}} {
        const buildLeases = [...this.leases.values()].filter((e) => e.permitClass === "build").map((e) => e.lease);
        const browserLeases = [...this.leases.values()].filter((e) => e.permitClass === "browser").map((e) => e.lease);
        return {
            buildTypecheck: {
                inUse: buildLeases.length,
                suspectCount: buildLeases.filter((l) => l.state === "suspect").length,
                limit: this.effectiveLimit("build", availableMemoryGiB),
                leases: buildLeases,
            },
            browserPreview: {
                inUse: browserLeases.length,
                suspectCount: browserLeases.filter((l) => l.state === "suspect").length,
                limit: this.effectiveLimit("browser", availableMemoryGiB),
                leases: browserLeases,
            },
        };
    }
}
