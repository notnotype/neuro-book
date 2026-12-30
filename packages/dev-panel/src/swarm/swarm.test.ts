import {describe, expect, test} from "bun:test";
import {existsSync, mkdirSync, readFileSync, rmSync} from "node:fs";
import {resolve} from "node:path";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {runCli} from "../cli/main.js";
import {
    allocateBudgetPools,
    applyChangeRequest,
    checkDiffAgainstOwnership,
    computeChangePayloadDigest,
    computePolicyDigest,
    decideChangeRequest,
    evaluateGateA,
    evaluateQuotaBucket,
    findFirstCycle,
    GateBLeaseManager,
    invalidateStaleMergeTickets,
    normalizeTimestampIso,
    parseOrcaAccountList,
    parseOwnershipPattern,
    promoteApprovedRfc,
    resolveActiveRoutingMode,
    resolveIsolatedSwarmPaths,
    submitChangeRequest,
    SwapRateWindow,
    SwarmStore,
    validateChangeRequest,
    validateChangeRequestInvariants,
    validateSwarmBundle,
    type AgentScopeRfcChangeRequest,
    type DagNode,
    type HostTelemetrySnapshot,
    type MergeTicket,
    type QuotaSnapshot,
    type SwarmBudgetPolicy,
    type SwarmStateSnapshot,
    type SwarmTopology,
} from "./index.js";

const REPO_ROOT = resolve(import.meta.dir, "../../../..");
const W76_DIR = resolve(REPO_ROOT, ".agents/works/w00076-ui-fidelity-and-ux-overhaul/swarm");
const MINIMAL_DIR = resolve(REPO_ROOT, ".agents/schemas/swarm/examples/minimal-backend");

function loadBundle(dir: string): {topology: SwarmTopology; policy: SwarmBudgetPolicy; state: SwarmStateSnapshot} {
    return {
        topology: JSON.parse(readFileSync(resolve(dir, "topology.json"), "utf8")) as SwarmTopology,
        policy: JSON.parse(readFileSync(resolve(dir, "budget-policy.json"), "utf8")) as SwarmBudgetPolicy,
        state: JSON.parse(readFileSync(resolve(dir, "state.json"), "utf8")) as SwarmStateSnapshot,
    };
}

function makeHealthyTelemetry(overrides: Partial<HostTelemetrySnapshot> = {}): HostTelemetrySnapshot {
    return {
        sampledAt: "2026-12-29T06:00:00Z",
        stale: false,
        cpuCores: 8,
        totalMemoryGiB: 15,
        availableMemoryGiB: 7.0,
        swapTotalGiB: 23,
        swapUsedGiB: 4.0,
        swapGrowthMiBPerMin: 0,
        load1m: 4.0,
        load5m: 4.0,
        load15m: 4.0,
        limitingGate: "hardCap",
        ...overrides,
    };
}

function makeDynamicNode(id: string, tier: 0 | 1 | 2, teamId: string, ownedPaths: string[], dependsOn: string[] = []): DagNode {
    return {
        id,
        title: `动态节点 ${id}`,
        kind: "dynamic",
        deliverableKind: "product",
        wave: "Dynamic",
        parentTeamId: teamId,
        tier,
        ownedPaths,
        readOnlyRefs: [],
        dependsOn,
        maxReflectionRounds: 3,
        stallTimeoutMinutes: 15,
        heavyClass: "light",
        subBudget: {maxCalls: 4, maxParallelSeats: 1},
        acceptance: {criteria: ["通过单测"], visualCompareRequired: false, gate: "gate1"},
        initialStatus: "standby",
    };
}

describe("Swarm 准入校验器与通用复用（M1 + 裁定 3 + Should-Fix #1）", () => {
    test("w00076 真实待命实例与 15 原型 + 21 图集全量通过准入校验", () => {
        const {topology, policy, state} = loadBundle(W76_DIR);
        const result = validateSwarmBundle(topology, policy, state, {repoRoot: REPO_ROOT, checkRefExistence: true});
        expect(result.ok).toBe(true);
        expect(result.errors).toEqual([]);
        expect(result.summary.allocatedPools).toEqual({mainline: 179, rework: 51, dynamicReserve: 26});
        expect(result.summary.nodeCount).toBe(12);

        // 核对 state.json 投影保留了全部 15 份 HTML 原型与 21 张图集（不漏 11 张）
        const refPaths = new Set<string>();
        for (const node of state.nodes) {
            for (const ref of node.visualEvidence?.references ?? []) refPaths.add(ref.path);
        }
        const protos = [...refPaths].filter((p) => p.includes("/comparison-board/prototypes/") && p.endsWith("/index.html"));
        const galleries = [...refPaths].filter((p) => p.includes("/comparison-board/galleries/") && p.endsWith(".webp"));
        expect(protos.length).toBe(15);
        expect(galleries.length).toBe(21);
    });

    test("最小非 UI / 非 Orca 通用样例零适配通过准入校验", () => {
        const {topology, policy, state} = loadBundle(MINIMAL_DIR);
        const result = validateSwarmBundle(topology, policy, state);
        expect(result.ok).toBe(true);
        expect(result.errors).toEqual([]);
        expect(state.nodes.every((n) => n.visualEvidence === null)).toBe(true);
    });

    test("拦截自环、多节点环路（给出精确首条环路）、逆层、未知父队、重号、孤儿产品节点与坏预算", () => {
        const {topology, policy, state} = loadBundle(MINIMAL_DIR);

        // 1. 多节点环路：N1 -> N2 -> N1
        const cyclic = structuredClone(topology);
        cyclic.nodes.find((n) => n.id === "N1-invoices")!.dependsOn.push("N2-ledger");
        cyclic.nodes.find((n) => n.id === "N2-ledger")!.dependsOn.push("N1-invoices");
        const cycle = findFirstCycle(cyclic.nodes);
        expect(cycle).not.toBeNull();
        expect(cycle![0]).toBe(cycle![cycle!.length - 1]!);
        const resCycle = validateSwarmBundle(cyclic, policy);
        expect(resCycle.ok).toBe(false);
        expect(resCycle.errors.some((e) => e.code === "dag_cycle")).toBe(true);

        // 2. 逆层、自环、未知父队、重号、裸 ** 与预算总和不守恒
        const invalid = structuredClone(topology);
        invalid.nodes[0]!.dependsOn = [invalid.nodes[0]!.id, "N3-final-gate"];
        invalid.nodes[1]!.parentTeamId = "XX-unknown";
        invalid.nodes[1]!.ownedPaths = ["**"];
        invalid.nodes.push(structuredClone(invalid.nodes[2]!)); // 重号
        // 从终验 gate 拿掉 N2-ledger 制造孤儿产品节点
        const gate = invalid.nodes.find((n) => n.id === "N3-final-gate")!;
        gate.dependsOn = gate.dependsOn.filter((d) => d !== "N2-ledger");

        const badPolicy = structuredClone(policy);
        badPolicy.callBudget.poolsBps = {mainlineBps: 9000, reworkBps: 2000, dynamicReserveBps: 1000};

        const badState = structuredClone(state);
        badState.lifecyclePhase = "completed";
        badState.nodes[0]!.executionStatus = "running";
        badState.cockpit.budget.spentCalls = 999;

        const resBad = validateSwarmBundle(invalid, badPolicy, badState);
        const codes = new Set(resBad.errors.map((e) => e.code));
        expect(codes.has("self_dependency")).toBe(true);
        expect(codes.has("tier_inversion")).toBe(true);
        expect(codes.has("unknown_parent_team")).toBe(true);
        expect(codes.has("duplicate_id")).toBe(true);
        expect(codes.has("invalid_ownership_path")).toBe(true);
        expect(codes.has("invalid_budget_bps")).toBe(true);
        expect(codes.has("completed_with_running_node")).toBe(true);
        expect(codes.has("budget_overspent")).toBe(true);
    });

    test("三档文件所有权校验拒绝任意通配、跨界写 tier0_only、直写 append_serialized 与踩踏冻结文件", () => {
        expect(parseOwnershipPattern("**").ok).toBe(false);
        expect(parseOwnershipPattern("packages/*/src/**").ok).toBe(false);
        expect(parseOwnershipPattern("../escape.ts").ok).toBe(false);
        expect(parseOwnershipPattern("/abs/path.ts").ok).toBe(false);
        expect(parseOwnershipPattern("packages\\nb-ui\\index.ts").ok).toBe(false);
        expect(parseOwnershipPattern("packages/nb-ui/**").ok).toBe(true);
        expect(parseOwnershipPattern("packages/neuro-book/CHANGELOG.md").ok).toBe(true);

        const {topology} = loadBundle(W76_DIR);
        const s2Node = topology.nodes.find((n) => n.id === "S2-Canon")!;
        const violations = checkDiffAgainstOwnership({
            nodeId: "S2-Canon",
            nodeTier: 1,
            ownedPaths: s2Node.ownedPaths,
            touchedFiles: [
                "packages/nb-ui/src/components/controls/Tabs.vue", // tier0_only 违规
                "packages/neuro-book/CHANGELOG.md", // append_serialized 禁直写
                "packages/neuro-book/src/plugins/canon/web/components/chapters/ChaptersView.vue", // 被 S1 临时冻结扣除
                "packages/neuro-book/src/plugins/canon/web/components/calendar/CalendarEditor.vue", // 合法独占
                "packages/neuro-book/src/plugins/plot/foo.ts", // 越界
            ],
            policy: topology.ownershipPolicy,
        });
        const byPath = new Map(violations.map((v) => [v.path, v.code]));
        expect(byPath.get("packages/nb-ui/src/components/controls/Tabs.vue")).toBe("tier0_only_violation");
        expect(byPath.get("packages/neuro-book/CHANGELOG.md")).toBe("append_serialized_direct_write");
        expect(byPath.get("packages/neuro-book/src/plugins/canon/web/components/chapters/ChaptersView.vue")).toBe("frozen_overlap_violation");
        expect(byPath.has("packages/neuro-book/src/plugins/canon/web/components/calendar/CalendarEditor.vue")).toBe(false);
        expect(byPath.get("packages/neuro-book/src/plugins/plot/foo.ts")).toBe("outside_owned_paths");
    });
});

describe("动态变更状态机与防伪门禁（M2 + 裁定 4）", () => {
    test("严拒伪造 approved、非空 RFC 补丁、过期审批 409 与篡改摘要 409", () => {
        const {topology, policy} = loadBundle(MINIMAL_DIR);
        const now = "2026-12-29T06:00:00Z";

        // 1. 尝试提交带非空补丁的 RFC -> 直接拒绝
        const badRfcSubmit = submitChangeRequest(topology, {
            requestId: "cr-0001-bad-rfc",
            kind: "agent_scope_rfc",
            actor: {actorType: "l1", actorId: "T1-services", authenticatedChannel: "orca-run-mailbox"},
            title: "计划外重写",
            description: "想顺手重构认证",
            topologyPatch: {addNodes: [], addNotifications: [], addDependsOn: []},
            scopeRfcDetail: {
                hardGateBlocked: true,
                budgetBurnForbidden: true,
                ownerDecisionCard: {
                    problem: "p",
                    proposedScope: "s",
                    estimatedCalls: 5,
                    riskSummary: "mid",
                    recommendedOption: "defer",
                    options: [{id: "approve", label: "批准"}, {id: "defer", label: "暂缓"}],
                },
            },
            nowIso: now,
        });
        expect(badRfcSubmit.ok).toBe(false);

        // 2. 合法 RFC 提交 -> 校验进 pending_owner -> 禁止直接 apply -> Owner 批准封存为 approved_promoted -> 单次衍生 owner_feature
        const rfcSub = submitChangeRequest(topology, {
            requestId: "cr-0002-good-rfc",
            kind: "agent_scope_rfc",
            actor: {actorType: "l1", actorId: "T1-services", authenticatedChannel: "orca-run-mailbox"},
            title: "导出报表扩展",
            description: "新增 CSV 导出",
            topologyPatch: null,
            scopeRfcDetail: {
                hardGateBlocked: true,
                budgetBurnForbidden: true,
                ownerDecisionCard: {
                    problem: "缺少 CSV",
                    proposedScope: "src/reports/**",
                    estimatedCalls: 4,
                    riskSummary: "low",
                    recommendedOption: "approve",
                    options: [{id: "approve", label: "批准"}, {id: "defer", label: "暂缓"}],
                },
            },
            nowIso: now,
        });
        expect(rfcSub.ok).toBe(true);
        const rfcVal = validateChangeRequest({
            request: rfcSub.ok ? rfcSub.value : (() => { throw new Error("unreachable"); })(),
            topology,
            policy,
            poolAvailable: {mainline: 40, rework: 12, dynamicReserve: 6},
            runningOrCompletedNodeIds: new Set(),
            nowIso: now,
        });
        expect(rfcVal.ok && rfcVal.value.status === "pending_owner").toBe(true);

        // 直接应用 RFC 必须被拒
        const directApply = applyChangeRequest({request: rfcVal.ok ? rfcVal.value : (() => { throw new Error(); })(), topology, policy, nowIso: now});
        expect(directApply.ok).toBe(false);
        expect(!directApply.ok && directApply.error.code === "rfc_cannot_apply").toBe(true);

        // 过期版本或篡改摘要审批必须回 409
        const staleDecide = decideChangeRequest({
            request: rfcVal.ok ? rfcVal.value : (() => { throw new Error(); })(),
            currentTopologyRevision: topology.topologyRevision + 1,
            expectedTopologyRevision: topology.topologyRevision,
            expectedPayloadDigest: rfcVal.ok ? rfcVal.value.payloadDigest : "",
            decision: "approve",
            actorId: "owner",
            actorRole: "owner",
            nowIso: now,
        });
        expect(!staleDecide.ok && staleDecide.error.httpStatus === 409).toBe(true);

        // 合法批准 -> 封存为 approved_promoted -> 单次转化，二次转化被拒
        const approvedRfc = decideChangeRequest({
            request: rfcVal.ok ? rfcVal.value : (() => { throw new Error(); })(),
            currentTopologyRevision: topology.topologyRevision,
            expectedTopologyRevision: topology.topologyRevision,
            expectedPayloadDigest: rfcVal.ok ? rfcVal.value.payloadDigest : "",
            decision: "approve",
            actorId: "owner",
            actorRole: "owner",
            nowIso: now,
        });
        expect(approvedRfc.ok && approvedRfc.value.status === "approved_promoted").toBe(true);

        const promoted = promoteApprovedRfc({
            rfc: (approvedRfc.ok ? approvedRfc.value : (() => { throw new Error(); })()) as AgentScopeRfcChangeRequest,
            newRequestId: "cr-0003-owner-csv",
            targetKind: "owner_feature",
            topology,
            ownerActorId: "owner",
            topologyPatch: {
                addNodes: [makeDynamicNode("dyn-csv-export", 1, "T1-services", ["src/invoices/csv/**"], ["N0-types"])],
                addNotifications: [],
                addDependsOn: [],
            },
            nowIso: now,
        });
        expect(promoted.ok).toBe(true);
        if (promoted.ok) {
            // 禁止对同一 RFC 二次衍生
            const secondPromote = promoteApprovedRfc({
                rfc: promoted.value.updatedRfc,
                newRequestId: "cr-0004-dup",
                targetKind: "owner_feature",
                topology,
                ownerActorId: "owner",
                topologyPatch: {addNodes: [], addNotifications: [], addDependsOn: []},
                nowIso: now,
            });
            expect(secondPromote.ok).toBe(false);
        }

        // 3. 直接伪造 status=approved 且 decision=pending 的变更单被不变量检验拦截
        const forged = {
            schemaVersion: "swarm.change-request/v1",
            requestId: "cr-9999-forged",
            swarmId: topology.swarmId,
            kind: "owner_feature",
            baseTopologyRevision: 1,
            payloadDigest: computeChangePayloadDigest({kind: "owner_feature", swarmId: topology.swarmId, title: "f", description: "d", topologyPatch: null}),
            submittedAt: now,
            submittedBy: {actorType: "owner", actorId: "owner", authenticatedChannel: "nbdev-swarm-inbox"},
            title: "f",
            description: "d",
            status: "approved",
            approval: {requiredApprover: "owner-channel", decision: "pending"},
            validationReport: null,
            topologyPatch: null,
            auditLog: [{at: now, actor: "x", action: "forge", toStatus: "approved", detail: "fake"}],
        };
        const invErrs = validateChangeRequestInvariants(forged as never);
        expect(invErrs.some((e) => e.code === "forged_approval_status")).toBe(true);
        expect(invErrs.some((e) => e.code === "missing_system_validation")).toBe(true);
    });

    test("owner_core 紧急插入 Tier 0 自动推进 topologyRevision、覆盖终验屏障并使旧 Merge Train 候选票失效", () => {
        const {topology, policy} = loadBundle(MINIMAL_DIR);
        const now = "2026-12-29T06:00:00Z";
        const topoWithRoom = structuredClone(topology);
        topoWithRoom.organization.l1DomainTeams[0]!.ownedPaths.push("src/core-v2/**");

        const sub = submitChangeRequest(topoWithRoom, {
            requestId: "cr-0010-core-urgent",
            kind: "owner_core",
            actor: {actorType: "owner", actorId: "owner", authenticatedChannel: "nbdev-swarm-inbox"},
            title: "核心货币精度修复",
            description: "补齐四舍五入策略",
            ownerCoreDetail: {
                targetTier: 0,
                backwardCompatible: false,
                breakingMigrationPlan: "所有业务服务升级至 formatMoneyV2",
                mergeTrainPriority: "urgent",
                broadcastToActiveTeams: true,
            },
            topologyPatch: {
                addNodes: [makeDynamicNode("dyn-core-rounding", 0, "T0-core", ["src/core-v2/**"], [])],
                addNotifications: [],
                addDependsOn: [],
            },
            nowIso: now,
        });
        expect(sub.ok).toBe(true);
        const val = validateChangeRequest({
            request: sub.ok ? sub.value : (() => { throw new Error(); })(),
            topology: topoWithRoom,
            policy,
            poolAvailable: {mainline: 40, rework: 12, dynamicReserve: 6},
            runningOrCompletedNodeIds: new Set(["N1-invoices"]),
            nowIso: now,
        });
        expect(val.ok && val.value.validationReport?.acyclic).toBe(true);

        const dec = decideChangeRequest({
            request: val.ok ? val.value : (() => { throw new Error(); })(),
            currentTopologyRevision: topoWithRoom.topologyRevision,
            expectedTopologyRevision: topoWithRoom.topologyRevision,
            expectedPayloadDigest: val.ok ? val.value.payloadDigest : "",
            decision: "approve",
            actorId: "owner",
            actorRole: "owner",
            nowIso: now,
        });
        expect(dec.ok).toBe(true);

        const applied = applyChangeRequest({
            request: dec.ok ? dec.value : (() => { throw new Error(); })(),
            topology: topoWithRoom,
            policy,
            nowIso: now,
        });
        expect(applied.ok).toBe(true);
        if (applied.ok) {
            expect(applied.value.topology.topologyRevision).toBe(topoWithRoom.topologyRevision + 1);
            // 新增产品节点自动被终验 gate 纳入依赖
            const gate = applied.value.topology.nodes.find((n) => n.id === "N3-final-gate")!;
            expect(gate.dependsOn.includes("dyn-core-rounding")).toBe(true);

            // 旧 Merge Train 候选票因 coreVersion / topologyRevision 前进而自动失效
            const oldTickets: MergeTicket[] = [
                {
                    ticketId: "mt-1",
                    nodeId: "N1-invoices",
                    sliceId: null,
                    integrationBaseSha: "aaaaaaa",
                    sourceHeadSha: "bbbbbbb",
                    candidateSha: "ccccccc",
                    coreVersion: 0,
                    topologyRevision: topoWithRoom.topologyRevision,
                    queuedAt: now,
                    priority: "normal",
                    gate1Status: "passed",
                    ticketState: "valid",
                    attempts: 1,
                },
            ];
            const inv = invalidateStaleMergeTickets({
                queue: oldTickets,
                currentIntegrationHeadSha: "aaaaaaa",
                currentCoreVersion: 1,
                currentTopologyRevision: applied.value.topology.topologyRevision,
                reason: "owner_core urgent 推进",
            });
            expect(inv.invalidatedTicketIds).toEqual(["mt-1"]);
            expect(inv.queue[0]!.ticketState).toBe("stale");
        }
    });
});

describe("双闸动态调频与 Gate B 租约引擎（M4）", () => {
    test("基点 + 最大余数法精确闭合 256 -> 179/51/26", () => {
        const {policy} = loadBundle(W76_DIR);
        expect(allocateBudgetPools(policy)).toEqual({mainline: 179, rework: 51, dynamicReserve: 26});
    });

    test("闸门 A：内存来回跨线滞回防抖、Swap 尖峰单次 0.5x 非累乘、陈旧样本安全归 0", () => {
        const {policy} = loadBundle(W76_DIR);
        const t0 = Date.parse("2026-12-29T06:00:00Z");

        // 1. 内存跌到 3.0 GiB -> 立即降档至 12
        const down = evaluateGateA({
            policy,
            telemetry: makeHealthyTelemetry({sampledAt: new Date(t0).toISOString(), availableMemoryGiB: 3.0}),
            quotas: [],
            occupancy: {active: 0, starting: 0, externalObserved: 0, systemReservedUnused: 2},
            previous: {currentCap: 20, recoverySinceMs: null},
            nowMs: t0,
        });
        expect(down.effectiveCap).toBe(12);

        // 2. 内存回升至 4.2 GiB（未达到 4.0 + 0.5 裕量）-> 不启动升档冷却
        const flutter = evaluateGateA({
            policy,
            telemetry: makeHealthyTelemetry({sampledAt: new Date(t0 + 15_000).toISOString(), availableMemoryGiB: 4.2}),
            quotas: [],
            occupancy: {active: 0, starting: 0, externalObserved: 0, systemReservedUnused: 2},
            previous: down.nextHysteresis,
            nowMs: t0 + 15_000,
        });
        expect(flutter.effectiveCap).toBe(12);
        expect(flutter.nextHysteresis.recoverySinceMs).toBeNull();

        // 3. 内存稳定到 5.0 GiB（>= 4.5 裕量）：t+20s 开始计时，t+50s 未满 60s 不升，t+80s 满 60s 仅升最多 +4（12 -> 16）
        const startRec = evaluateGateA({
            policy,
            telemetry: makeHealthyTelemetry({sampledAt: new Date(t0 + 20_000).toISOString(), availableMemoryGiB: 5.0}),
            quotas: [],
            occupancy: {active: 0, starting: 0, externalObserved: 0, systemReservedUnused: 2},
            previous: flutter.nextHysteresis,
            nowMs: t0 + 20_000,
        });
        expect(startRec.effectiveCap).toBe(12);
        expect(startRec.nextHysteresis.recoverySinceMs).toBe(t0 + 20_000);

        const midRec = evaluateGateA({
            policy,
            telemetry: makeHealthyTelemetry({sampledAt: new Date(t0 + 50_000).toISOString(), availableMemoryGiB: 5.0}),
            quotas: [],
            occupancy: {active: 0, starting: 0, externalObserved: 0, systemReservedUnused: 2},
            previous: startRec.nextHysteresis,
            nowMs: t0 + 50_000,
        });
        expect(midRec.effectiveCap).toBe(12);

        const fullRec = evaluateGateA({
            policy,
            telemetry: makeHealthyTelemetry({sampledAt: new Date(t0 + 80_000).toISOString(), availableMemoryGiB: 5.0}),
            quotas: [],
            occupancy: {active: 0, starting: 0, externalObserved: 0, systemReservedUnused: 2},
            previous: midRec.nextHysteresis,
            nowMs: t0 + 80_000,
        });
        expect(fullRec.effectiveCap).toBe(16);

        // 4. Swap 尖峰连续两轮超过 256 MiB/min：始终对原始 32 做单次 0.5x = 16，绝不累乘成 8
        const swap1 = evaluateGateA({
            policy,
            telemetry: makeHealthyTelemetry({sampledAt: new Date(t0 + 95_000).toISOString(), availableMemoryGiB: 8.0, swapGrowthMiBPerMin: 400}),
            quotas: [],
            occupancy: {active: 0, starting: 0, externalObserved: 0, systemReservedUnused: 2},
            previous: {currentCap: 32, recoverySinceMs: null},
            nowMs: t0 + 95_000,
        });
        const swap2 = evaluateGateA({
            policy,
            telemetry: makeHealthyTelemetry({sampledAt: new Date(t0 + 110_000).toISOString(), availableMemoryGiB: 8.0, swapGrowthMiBPerMin: 400}),
            quotas: [],
            occupancy: {active: 0, starting: 0, externalObserved: 0, systemReservedUnused: 2},
            previous: swap1.nextHysteresis,
            nowMs: t0 + 110_000,
        });
        expect(swap1.effectiveCap).toBe(16);
        expect(swap2.effectiveCap).toBe(16);

        // 5. 陈旧样本（超过 60s）安全归 0
        const stale = evaluateGateA({
            policy,
            telemetry: makeHealthyTelemetry({sampledAt: new Date(t0).toISOString()}),
            quotas: [],
            occupancy: {active: 0, starting: 0, externalObserved: 0, systemReservedUnused: 2},
            previous: {currentCap: 16, recoverySinceMs: null},
            nowMs: t0 + 120_000,
        });
        expect(stale.effectiveCap).toBe(0);
        expect(stale.availableForNewDispatch).toBe(0);
        expect(stale.limitingGate).toBe("staleTelemetry");
    });

    test("多桶 Token 5h <15% 临界保护、<=30m 冲刺、未知 reset 禁冲刺、7d 耗尽回退常态与陈旧配额归 0", () => {
        const {policy} = loadBundle(W76_DIR);
        const nowIso = "2026-12-29T08:00:00Z";
        const nowMs = Date.parse(nowIso);

        // 5h 剩余 10% 且距重置 45m (> 30m) -> 休眠保护
        const sleepQ: QuotaSnapshot = {
            provider: "claude",
            bucket: "claude:max-5x",
            sampledAt: nowIso,
            stale: false,
            fiveHourUsedPct: 90,
            fiveHourResetAt: "2026-12-29T08:45:00Z",
            sevenDayUsedPct: 10,
            sevenDayResetAt: "2027-01-04T23:00:00Z",
            status: "healthy",
        };
        const dSleep = evaluateQuotaBucket(policy, sleepQ, nowMs);
        expect(dSleep.status).toBe("sleep_protect");
        expect(dSleep.canDispatch).toBe(false);

        // 5h 剩余 10% 且距重置 20m (<= 30m) -> 限额冲刺放行
        const dSprint = evaluateQuotaBucket(policy, {...sleepQ, fiveHourResetAt: "2026-12-29T08:20:00Z"}, nowMs);
        expect(dSprint.status).toBe("sprint_window");
        expect(dSprint.canDispatch).toBe(true);

        // 5h 剩余 10% 但 reset 未知 -> 禁止冲刺
        const dUnknownReset = evaluateQuotaBucket(policy, {...sleepQ, fiveHourResetAt: null}, nowMs);
        expect(dUnknownReset.canDispatch).toBe(false);

        // 陈旧配额 -> 安全归 0
        const dStale = evaluateQuotaBucket(policy, {...sleepQ, sampledAt: "2026-12-29T07:00:00Z"}, nowMs);
        expect(dStale.canDispatch).toBe(false);
        expect(dStale.allowedSlots).toBe(0);

        // Antigravity 7d 剩余 2% (< 5%) -> 动态消耗期自动回退 normal
        const agyLow: QuotaSnapshot = {
            provider: "antigravity",
            bucket: "antigravity:gemini-weekly",
            sampledAt: nowIso,
            stale: false,
            fiveHourUsedPct: 20,
            fiveHourResetAt: "2026-12-29T09:26:00Z",
            sevenDayUsedPct: 98,
            sevenDayResetAt: "2026-12-29T09:00:00Z",
            status: "drain_priority",
        };
        const modeRes = resolveActiveRoutingMode(policy, [agyLow], nowMs);
        expect(modeRes.mode).toBe("normal");
        expect(modeRes.fallbackReason).not.toBeNull();
    });

    test("Gate B 租约：60s 失联转 suspect 冻结容量防超配，旧 epoch 迟到释放被拒", () => {
        const {policy} = loadBundle(W76_DIR);
        const mgr = new GateBLeaseManager(policy);
        const t0 = Date.parse("2026-12-29T06:00:00Z");

        const first = mgr.acquire({
            leaseId: "lease-build-1",
            permitClass: "build",
            holder: "S4-Workflow",
            attempt: 1,
            pid: 12345,
            startTicks: 99999,
            availableMemoryGiB: 6.0,
            nowIso: new Date(t0).toISOString(),
        });
        expect(first.ok).toBe(true);
        const firstEpoch = first.ok ? first.lease.epoch : 0;

        // 65 秒无心跳 -> 转为 suspect，仍冻结容量，新申请被拒
        const suspects = mgr.sweepSuspects(t0 + 65_000);
        expect(suspects.length).toBe(1);
        expect(suspects[0]!.state).toBe("suspect");

        const blocked = mgr.acquire({
            leaseId: "lease-build-2",
            permitClass: "build",
            holder: "S1-Writing",
            attempt: 1,
            pid: 12346,
            startTicks: 100001,
            availableMemoryGiB: 6.0,
            nowIso: new Date(t0 + 65_000).toISOString(),
        });
        expect(blocked.ok).toBe(false);
        expect(!blocked.ok && blocked.code === "capacity_exhausted").toBe(true);

        // 确认孤儿死亡后回收，再发新租约（新 epoch），旧 epoch 迟到释放不得动新租约
        expect(mgr.reclaimConfirmedDeadSuspect("lease-build-1", firstEpoch).ok).toBe(true);
        const second = mgr.acquire({
            leaseId: "lease-build-1",
            permitClass: "build",
            holder: "S1-Writing",
            attempt: 2,
            pid: 22222,
            startTicks: 200000,
            availableMemoryGiB: 6.0,
            nowIso: new Date(t0 + 70_000).toISOString(),
        });
        expect(second.ok).toBe(true);
        expect(mgr.release("lease-build-1", firstEpoch)).toEqual({ok: false, code: "stale_epoch"});
        expect(mgr.snapshot(6.0).buildTypecheck.inUse).toBe(1);
    });
});

describe("SQLite 账本、幂等启动、命令收件箱与隔离路径守卫（裁定 2 & 5 + 6.2）", () => {
    test("拒绝写入主工作区；重复启动同一句只得到一个活动 Run 与单次扣款", async () => {
        const tmpRoot = await createTestTmpRoot("swarm-store", "dev-panel swarm store");
        const mainDir = resolve(tmpRoot, "main-repo");
        const isoDir = resolve(tmpRoot, "isolated-wt");
        mkdirSync(mainDir, {recursive: true});
        mkdirSync(isoDir, {recursive: true});

        expect(() => resolveIsolatedSwarmPaths({checkoutRoot: mainDir, workId: "w00076-ui-fidelity-and-ux-overhaul", mainRoot: mainDir})).toThrow();

        const paths = resolveIsolatedSwarmPaths({checkoutRoot: isoDir, workId: "w00076-ui-fidelity-and-ux-overhaul", mainRoot: mainDir});
        const store = new SwarmStore(paths);
        try {
            const {topology, policy} = loadBundle(W76_DIR);
            const first = store.initOrResumeRun({
                topology,
                policy,
                historicalImport: {spentCalls: 14, sourceNote: "legacy", importedAt: "2026-12-29T05:35:00Z"},
                nowIso: "2026-12-29T06:00:00Z",
            });
            const second = store.initOrResumeRun({
                topology,
                policy,
                historicalImport: {spentCalls: 14, sourceNote: "legacy", importedAt: "2026-12-29T05:35:00Z"},
                nowIso: "2026-12-29T06:00:05Z",
            });
            expect(first.created).toBe(true);
            expect(second.created).toBe(false);
            expect(second.runId).toBe(first.runId);
            expect(existsSync(paths.statePath)).toBe(true);

            // 同一 (runId, nodeId, sliceId, attempt) 重复预留只扣一次
            const r1 = store.reserveAttempt({runId: first.runId, nodeId: "S4-Workflow", sliceId: "slice-s4", attempt: 1, teamId: "T2-agent-workflow", kind: "audit_initial"});
            const r2 = store.reserveAttempt({runId: first.runId, nodeId: "S4-Workflow", sliceId: "slice-s4", attempt: 1, teamId: "T2-agent-workflow", kind: "audit_initial"});
            expect(r1.ok && !r1.idempotentReplay).toBe(true);
            expect(r2.ok && r2.idempotentReplay).toBe(true);
            expect(store.commitAttempt(first.runId, "S4-Workflow", "slice-s4", 1)).toBe(true);
            const snap = store.projectStateSnapshot(first.runId);
            // 14 (历史导入) + 1 (首次审计) = 15，绝不双扣
            expect(snap.cockpit.budget.spentCalls).toBe(15);
            expect(snap.cockpit.budget.auditBudget.spent).toBe(1);
            expect(snap.policyDigest).toBe(computePolicyDigest(policy));
        } finally {
            store.close();
            rmSync(tmpRoot, {recursive: true, force: true});
        }
    });

    test("命令收件箱：同键同内容幂等 202、同键异内容 409、pause 排在最前且拦截较早 resume", async () => {
        const tmpRoot = await createTestTmpRoot("swarm-cmd", "dev-panel swarm commands");
        const isoDir = resolve(tmpRoot, "isolated-wt");
        mkdirSync(isoDir, {recursive: true});
        const paths = resolveIsolatedSwarmPaths({checkoutRoot: isoDir, workId: "w00076-ui-fidelity-and-ux-overhaul"});
        const store = new SwarmStore(paths);
        try {
            const {topology, policy} = loadBundle(MINIMAL_DIR);
            const init = store.initOrResumeRun({topology, policy, nowIso: "2026-12-29T06:00:00Z"});

            // 连续两条反馈（同键重放幂等 202，异内容 409）
            const c1 = store.enqueueCommand({runId: init.runId, commandId: "cmd-fb-1", source: "nbdev-swarm-inbox", targetNodeId: "N1-invoices", intent: "feedback", message: "补边界测试"});
            const c1Replay = store.enqueueCommand({runId: init.runId, commandId: "cmd-fb-1", source: "nbdev-swarm-inbox", targetNodeId: "N1-invoices", intent: "feedback", message: "补边界测试"});
            const c1Conflict = store.enqueueCommand({runId: init.runId, commandId: "cmd-fb-1", source: "nbdev-swarm-inbox", targetNodeId: "N1-invoices", intent: "feedback", message: "不同内容"});
            expect(c1.ok && c1.httpStatus === 202 && !c1.idempotentReplay).toBe(true);
            expect(c1Replay.ok && c1Replay.httpStatus === 202 && c1Replay.idempotentReplay).toBe(true);
            expect(!c1Conflict.ok && c1Conflict.httpStatus === 409 && c1Conflict.code === "command_conflict").toBe(true);

            // 先入队 resume，后入队全局 pause -> 消费时 pause 优先且先入队的 resume 被标 stale 禁止越过暂停
            store.enqueueCommand({runId: init.runId, commandId: "cmd-resume-old", source: "nbdev-swarm-inbox", targetNodeId: null, intent: "resume", message: "继续"});
            store.enqueueCommand({runId: init.runId, commandId: "cmd-pause-new", source: "nbdev-swarm-inbox", targetNodeId: null, intent: "pause", message: "立刻全局暂停"});

            const handled = store.consumePendingCommands(init.runId);
            expect(handled[0]!.commandId).toBe("cmd-pause-new");
            expect(handled[0]!.status).toBe("applied");
            const resumeHandled = handled.find((h) => h.commandId === "cmd-resume-old")!;
            expect(resumeHandled.status).toBe("stale");

            const snap = store.projectStateSnapshot(init.runId);
            expect(snap.lifecyclePhase).toBe("paused");
        } finally {
            store.close();
            rmSync(tmpRoot, {recursive: true, force: true});
        }
    });

    test("nbdev swarm CLI 端到端：validate / 幂等 init / status 全链路", async () => {
        const tmpRoot = await createTestTmpRoot("swarm-cli", "dev-panel swarm cli");
        const isoDir = resolve(tmpRoot, "isolated-wt");
        mkdirSync(isoDir, {recursive: true});
        const run = async (argv: string[]) => {
            let out = "";
            let err = "";
            const code = await runCli(argv, {
                cwd: REPO_ROOT,
                env: process.env,
                stdout: {write(chunk: string) { out += chunk; return true; }},
                stderr: {write(chunk: string) { err += chunk; return true; }},
            });
            return {code, out, err};
        };
        try {
            const val = await run(["swarm", "validate", "--dir", W76_DIR, "--root", REPO_ROOT, "--json"]);
            expect(val.code).toBe(0);
            const valJson = JSON.parse(val.out) as {ok: boolean; data: {readyForAuditSlices: string[]; lockedSlices?: string[]; summary?: {nodeCount: number}}};
            expect(valJson.ok).toBe(true);
            // w00076 切片均已合入消项，不再残留待审计或待拍板切片
            expect(valJson.data.readyForAuditSlices).toEqual([]);

            const init1 = await run(["swarm", "init", "--work", "w00076-ui-fidelity-and-ux-overhaul", "--config-dir", W76_DIR, "--checkout", isoDir, "--no-quota-probe", "--json"]);
            const init2 = await run(["swarm", "init", "--work", "w00076-ui-fidelity-and-ux-overhaul", "--config-dir", W76_DIR, "--checkout", isoDir, "--no-quota-probe", "--json"]);
            expect(init1.code).toBe(0);
            expect(init2.code).toBe(0);
            const j1 = JSON.parse(init1.out) as {data: {created: boolean; runId: string}};
            const j2 = JSON.parse(init2.out) as {data: {created: boolean; runId: string}};
            expect(j1.data.created).toBe(true);
            expect(j2.data.created).toBe(false);
            expect(j2.data.runId).toBe(j1.data.runId);

            const st = await run(["swarm", "status", "--work", "w00076-ui-fidelity-and-ux-overhaul", "--checkout", isoDir, "--no-quota-probe", "--json"]);
            expect(st.code).toBe(0);
            const stJson = JSON.parse(st.out) as {ok: boolean; data: SwarmStateSnapshot};
            expect(stJson.ok).toBe(true);
            expect(stJson.data.runId).toBe(j1.data.runId);
            expect(stJson.data.cockpit.budget.spentCalls).toBe(14);
            // MF-6：nbdev swarm init 必须同步传入 seedState，保留 4 条预置原语申购
            expect(stJson.data.changeRequests.length).toBe(4);
        } finally {
            rmSync(tmpRoot, {recursive: true, force: true});
        }
    });
});

describe("审查收口回归（MF-1..MF-6 + SF-1..SF-6）", () => {
    test("MF-1：SwapRateWindow 60s 滑窗消除短间隔放大与瞬时 26 MiB 抖动误降档", () => {
        const win = new SwapRateWindow();
        const t0 = 1_700_000_000_000;
        const baseKiB = 18 * 1024 * 1024; // 18 GiB

        // 首帧冷启动 -> 0
        expect(win.record(baseKiB, t0)).toBe(0);
        // 5s 后下降 705 MiB（原实现会算出 -7050.1M/m）：窗口未满 30s 应安全归 0
        expect(win.record(baseKiB - 705 * 1024, t0 + 5_000)).toBe(0);
        // 10s 后正向瞬时抖动 +26 MiB（原实现误触发 > 256 降档）：窗口未满 30s 且累计净增未超 256 MiB -> 0
        expect(win.record(baseKiB + 26 * 1024, t0 + 10_000)).toBe(0);
        // 15s 后真实突发暴涨 +300 MiB（累计净增 > 256 MiB）：立刻上报净增触发保护
        expect(win.record(baseKiB + 300 * 1024, t0 + 15_000)).toBe(300);

        // 匀速增长场景：每 5s 涨 20 MiB，60s 后准确算出 240 MiB/min；高频 1s 请求不破坏基线
        const steady = new SwapRateWindow();
        for (let sec = 0; sec <= 60; sec += 1) {
            const rate = steady.record(baseKiB + sec * 4 * 1024, t0 + sec * 1000);
            if (sec === 60) {
                expect(rate).toBeGreaterThanOrEqual(235);
                expect(rate).toBeLessThanOrEqual(245);
            }
        }
    });

    test("MF-2 + SF-5：解析真实扁平 antigravity.buckets 与 Unix 毫秒 resetsAt，并正确接入 Gate A 与主桶路由", () => {
        const {policy} = loadBundle(W76_DIR);
        const nowIso = "2026-12-29T08:00:00.000Z";
        const nowMs = Date.parse(nowIso);
        const in15MinMs = nowMs + 15 * 60_000;
        const in5DaysMs = nowMs + 5 * 86_400_000;

        // 模拟本机真实 `orca account list --json` 扁平 4 桶 + 毫秒数字时间戳结构（含 10 分钟前的上游缓存 updatedAt）
        const tenMinAgoMs = nowMs - 10 * 60_000;
        const rawOrcaJson = JSON.stringify({
            result: {
                rateLimits: {
                    claude: {
                        planType: "max_5x",
                        updatedAt: tenMinAgoMs,
                        session: {usedPercent: 88, resetsAt: in15MinMs}, // 5h 剩 12% 且距重置 15m -> sprint_window
                        weekly: {usedPercent: 10, resetsAt: in5DaysMs},
                    },
                    codex: {
                        updatedAt: tenMinAgoMs,
                        session: {usedPercent: 5, resetsAt: in15MinMs},
                        weekly: {usedPercent: 12, resetsAt: in5DaysMs},
                    },
                    antigravity: {
                        updatedAt: tenMinAgoMs,
                        buckets: [
                            {id: "gemini-weekly", usedPercent: 15, windowMinutes: 10080, resetsAt: in5DaysMs},
                            {id: "gemini-5h", usedPercent: 20, windowMinutes: 300, resetsAt: in15MinMs},
                            {id: "3p-weekly", usedPercent: 99, windowMinutes: 10080, resetsAt: in5DaysMs}, // 3p 7d 耗尽
                            {id: "3p-5h", usedPercent: 20, windowMinutes: 300, resetsAt: in15MinMs}, // 3p 5h 充裕但 7d 耗尽 -> exhausted
                        ],
                    },
                },
            },
        });

        expect(normalizeTimestampIso(in15MinMs)).toBe(new Date(in15MinMs).toISOString());
        const quotas = parseOrcaAccountList(rawOrcaJson, nowIso);
        const byBucket = new Map(quotas.map((q) => [q.bucket, q]));

        // Antigravity 正确组装出 gemini-weekly 与 3p-claude-gpt 两个完整双窗桶，所有时间戳都是合法 ISO 字符串
        expect(byBucket.get("antigravity:gemini-weekly")?.fiveHourUsedPct).toBe(20);
        expect(byBucket.get("antigravity:gemini-weekly")?.sevenDayUsedPct).toBe(15);
        expect(byBucket.get("antigravity:3p-claude-gpt")?.fiveHourUsedPct).toBe(20);
        expect(byBucket.get("antigravity:3p-claude-gpt")?.sevenDayUsedPct).toBe(99);
        expect(byBucket.get("claude:max-5x")?.fiveHourResetAt).toBe(new Date(in15MinMs).toISOString());

        // Claude 毫秒 resetsAt 经规范化后正确触发 sprint_window（不再因 Date.parse(number) NaN 误判 sleep_protect）
        const claudeDecision = evaluateQuotaBucket(policy, byBucket.get("claude:max-5x")!, nowMs);
        expect(claudeDecision.status).toBe("sprint_window");
        expect(claudeDecision.canDispatch).toBe(true);

        // SF-5：antigravity:3p-claude-gpt 耗尽时，主桶仍是 antigravity:gemini-weekly（85% 余量），不应混淆导致误回退
        const routing = resolveActiveRoutingMode(policy, [byBucket.get("antigravity:3p-claude-gpt")!, byBucket.get("antigravity:gemini-weekly")!], nowMs);
        expect(routing.mode).toBe("antigravity-7d-drain");

        // Gate A：单桶（3p）耗尽不把其它健康渠道锁死到 4 席，且 evaluatedQuotas 回写各桶真实状态
        const gate = evaluateGateA({
            policy,
            telemetry: makeHealthyTelemetry({sampledAt: nowIso, availableMemoryGiB: 8.0, load1m: 2.0}),
            quotas,
            occupancy: {active: 0, starting: 0, externalObserved: 0, systemReservedUnused: 2},
            previous: {currentCap: 32, recoverySinceMs: null},
            nowMs,
        });
        expect(gate.effectiveCap).toBe(32);
        expect(gate.limitingGate).toBe("hardCap");
        const eval3p = gate.evaluatedQuotas.find((q) => q.bucket === "antigravity:3p-claude-gpt")!;
        expect(eval3p.status).toBe("exhausted");
        const evalClaude = gate.evaluatedQuotas.find((q) => q.bucket === "claude:max-5x")!;
        expect(evalClaude.status).toBe("sprint_window");
    });

    test("MF-3 + MF-4：只读模式不增 stateRevision/不写 state.json；滞回与 Gate B 租约跨实例持久化", async () => {
        const tmpRoot = await createTestTmpRoot("swarm-mf3", "dev-panel swarm mf3");
        const isoDir = resolve(tmpRoot, "isolated-wt");
        mkdirSync(isoDir, {recursive: true});
        const paths = resolveIsolatedSwarmPaths({checkoutRoot: isoDir, workId: "w00076-ui-fidelity-and-ux-overhaul"});
        const {topology, policy, state: seedState} = loadBundle(W76_DIR);
        const t0 = Date.parse("2026-12-29T06:00:00.000Z");

        try {
            // 1. L0 写者初始化并获取一张持久化 Gate B 租约，随后以低内存触发滞回降档并在 t0+65s 升档
            const writer = new SwarmStore(paths);
            const init = writer.initOrResumeRun({
                topology,
                policy,
                seedState,
                telemetry: makeHealthyTelemetry({sampledAt: new Date(t0).toISOString(), availableMemoryGiB: 3.0}),
                nowIso: new Date(t0).toISOString(),
            });
            const leaseRes = writer.acquirePermitLease(init.runId, {
                leaseId: "lease-persist-1",
                permitClass: "build",
                holder: "S4-Workflow",
                attempt: 1,
                pid: 4242,
                startTicks: 100,
                availableMemoryGiB: 6.0,
                nowIso: new Date(t0).toISOString(),
            });
            expect(leaseRes.ok).toBe(true);
            // 先记录 8 GiB 恢复起点（t0+10s -> currentCap 保持原值但 recoverySinceMs 落盘）
            writer.updateTelemetry(makeHealthyTelemetry({sampledAt: new Date(t0 + 10_000).toISOString(), availableMemoryGiB: 8.0, load1m: 1.0}), []);
            const s1 = writer.projectStateSnapshot(init.runId, new Date(t0 + 10_000).toISOString());
            const revBeforeRead = s1.stateRevision;
            const diskBeforeRead = readFileSync(paths.statePath, "utf8");
            writer.close();

            // 2. 只读实例连续读取两次：不得自增 stateRevision，不得改动磁盘 state.json，且能读到持久化 Gate B 租约
            const reader = new SwarmStore(paths, {readonly: true});
            const r1 = reader.readStateSnapshot(init.runId, {
                telemetry: makeHealthyTelemetry({sampledAt: new Date(t0 + 15_000).toISOString(), availableMemoryGiB: 8.0}),
                nowIso: new Date(t0 + 15_000).toISOString(),
            });
            const r2 = reader.readStateSnapshot(init.runId, {
                telemetry: makeHealthyTelemetry({sampledAt: new Date(t0 + 20_000).toISOString(), availableMemoryGiB: 8.0}),
                nowIso: new Date(t0 + 20_000).toISOString(),
            });
            expect(r1.stateRevision).toBe(revBeforeRead);
            expect(r2.stateRevision).toBe(revBeforeRead);
            expect(r1.cockpit.permits.buildTypecheck.inUse).toBe(1);
            expect(readFileSync(paths.statePath, "utf8")).toBe(diskBeforeRead);
            reader.close();

            // 3. 新建写者实例在 t0+75s（满 60s 冷却）投影：滞回持久化生效，成功从 4 升档到 8
            const writer2 = new SwarmStore(paths);
            writer2.updateTelemetry(makeHealthyTelemetry({sampledAt: new Date(t0 + 75_000).toISOString(), availableMemoryGiB: 8.0, load1m: 1.0}), []);
            const s2 = writer2.projectStateSnapshot(init.runId, new Date(t0 + 75_000).toISOString());
            expect(s2.cockpit.agents.effectiveCap).toBeGreaterThan(s1.cockpit.agents.effectiveCap);
            expect(s2.cockpit.permits.buildTypecheck.inUse).toBe(1);
            writer2.close();
        } finally {
            rmSync(tmpRoot, {recursive: true, force: true});
        }
    });

    test("MF-5 + MF-6 + SF-2 + SF-5：审批强绑定、种子原语验重补丁闭环、cancel 压制 resume、审计与节点预算上限", async () => {
        const tmpRoot = await createTestTmpRoot("swarm-mf56", "dev-panel swarm mf56");
        const isoDir = resolve(tmpRoot, "isolated-wt");
        mkdirSync(isoDir, {recursive: true});
        const paths = resolveIsolatedSwarmPaths({checkoutRoot: isoDir, workId: "w00076-ui-fidelity-and-ux-overhaul"});
        const {topology: baseTopo, policy, state: seedState} = loadBundle(W76_DIR);
        const topology = structuredClone(baseTopo);
        topology.organization.l1DomainTeams.find((t) => t.teamId === "T0-foundation")!.ownedPaths.push("packages/nb-ui-ext/**");
        const nowIso = "2026-12-29T06:00:00.000Z";
        const store = new SwarmStore(paths);
        try {
            const init = store.initOrResumeRun({topology, policy, seedState, nowIso});
            const cr = init.state.changeRequests.find((c) => c.requestId === "cr-0001-tabs-polish")!;
            expect(cr).toBeDefined();

            // MF-5：省略版本或摘要 -> 400；对 submitted 态直接 approve_change -> 409
            const missingRev = store.enqueueCommand({
                runId: init.runId,
                commandId: "cmd-no-rev",
                source: "nbdev-swarm-inbox",
                targetNodeId: null,
                targetEntityId: cr.requestId,
                targetRevision: null,
                targetDigest: null,
                intent: "approve_change",
                message: "try bypass",
            });
            expect(!missingRev.ok && missingRev.httpStatus === 400).toBe(true);

            const earlyApprove = store.enqueueCommand({
                runId: init.runId,
                commandId: "cmd-early-approve",
                source: "nbdev-swarm-inbox",
                targetNodeId: null,
                targetEntityId: cr.requestId,
                targetRevision: cr.baseTopologyRevision,
                targetDigest: cr.payloadDigest,
                intent: "approve_change",
                message: "approve submitted",
            });
            expect(!earlyApprove.ok && earlyApprove.httpStatus === 409 && earlyApprove.code === "not_ready_for_approval").toBe(true);

            // defer_change 绑定版本与摘要：错误版本 -> 409，正确版本与摘要 -> 202
            const deferStale = store.enqueueCommand({
                runId: init.runId,
                commandId: "cmd-defer-stale",
                source: "nbdev-swarm-inbox",
                targetNodeId: null,
                targetEntityId: cr.requestId,
                targetRevision: cr.baseTopologyRevision + 9,
                targetDigest: cr.payloadDigest,
                intent: "defer_change",
                message: "defer",
            });
            expect(!deferStale.ok && deferStale.httpStatus === 409).toBe(true);

            const deferOk = store.enqueueCommand({
                runId: init.runId,
                commandId: "cmd-defer-ok",
                source: "nbdev-swarm-inbox",
                targetNodeId: null,
                targetEntityId: cr.requestId,
                targetRevision: cr.baseTopologyRevision,
                targetDigest: cr.payloadDigest,
                intent: "defer_change",
                message: "defer ok",
            });
            expect(deferOk.ok && deferOk.httpStatus === 202).toBe(true);

            // MF-6：为 submitted 态种子原语申购登记审计验重与补丁 -> 完整走通 validate -> decide -> apply
            const enriched = store.enrichStoredPrimitiveRequest({
                runId: init.runId,
                requestId: cr.requestId,
                auditDecision: "approved_new",
                auditorId: "C-Audit",
                topologyPatch: {
                    addNodes: [makeDynamicNode("dyn-tabs-polish", 0, "T0-foundation", ["packages/nb-ui-ext/tabs-polish/**"], ["S0-Core-Primitives"])],
                    addNotifications: [],
                    addDependsOn: [],
                },
                nowIso,
            });
            expect(enriched.ok).toBe(true);
            const validated = store.validateStoredChange(init.runId, cr.requestId, nowIso);
            expect(validated.ok && validated.value.status === "validating").toBe(true);
            const decided = store.decideStoredChange({
                runId: init.runId,
                requestId: cr.requestId,
                expectedTopologyRevision: topology.topologyRevision,
                expectedPayloadDigest: validated.ok ? validated.value.payloadDigest : "",
                decision: "approve",
                actorId: "owner",
                actorRole: "owner",
                nowIso,
            });
            expect(decided.ok && decided.value.status === "approved").toBe(true);
            const applied = store.applyStoredChange(init.runId, cr.requestId, nowIso);
            expect(applied.ok && applied.value.topology.topologyRevision === topology.topologyRevision + 1).toBe(true);

            // SF-5：节点 subBudget.maxCalls 与审计子预算拦截
            const dynNodeReserve1 = store.reserveAttempt({runId: init.runId, nodeId: "dyn-tabs-polish", sliceId: "slice-dyn", attempt: 1, teamId: "T0-foundation", kind: "initial_dispatch"});
            const dynNodeReserve2 = store.reserveAttempt({runId: init.runId, nodeId: "dyn-tabs-polish", sliceId: "slice-dyn", attempt: 2, teamId: "T0-foundation", kind: "initial_dispatch"});
            const dynNodeReserve3 = store.reserveAttempt({runId: init.runId, nodeId: "dyn-tabs-polish", sliceId: "slice-dyn", attempt: 3, teamId: "T0-foundation", kind: "initial_dispatch"});
            const dynNodeReserve4 = store.reserveAttempt({runId: init.runId, nodeId: "dyn-tabs-polish", sliceId: "slice-dyn", attempt: 4, teamId: "T0-foundation", kind: "initial_dispatch"});
            const dynNodeOver = store.reserveAttempt({runId: init.runId, nodeId: "dyn-tabs-polish", sliceId: "slice-dyn", attempt: 5, teamId: "T0-foundation", kind: "initial_dispatch"});
            expect(dynNodeReserve1.ok && dynNodeReserve2.ok && dynNodeReserve3.ok && dynNodeReserve4.ok).toBe(true);
            expect(!dynNodeOver.ok && dynNodeOver.code === "insufficient_budget").toBe(true);

            // SF-2：cancel 置 aborted 并把同批较早 resume 标为 stale；MF-6：aborted 后 getActiveRunId 返回 null
            store.enqueueCommand({runId: init.runId, commandId: "cmd-r-before-cancel", source: "nbdev-swarm-inbox", targetNodeId: null, intent: "resume", message: "resume"});
            store.enqueueCommand({runId: init.runId, commandId: "cmd-cancel-global", source: "nbdev-swarm-inbox", targetNodeId: null, intent: "cancel", message: "abort run"});
            const handled = store.consumePendingCommands(init.runId, nowIso);
            expect(handled.find((h) => h.commandId === "cmd-cancel-global")?.status).toBe("applied");
            expect(handled.find((h) => h.commandId === "cmd-r-before-cancel")?.status).toBe("stale");
            expect(store.getActiveRunId(topology.swarmId)).toBeNull();
        } finally {
            store.close();
            rmSync(tmpRoot, {recursive: true, force: true});
        }
    });

    test("SF-1 + SF-3 + SF-4 + SF-6：首张 Gate B 租约内存检查、非法 worktreeName、同批 addNodes 重叠与坏 JSON 防护", () => {
        const {topology, policy} = loadBundle(MINIMAL_DIR);
        const now = "2026-12-29T06:00:00Z";

        // SF-1：首张 Gate B 租约在可用内存仅 0.2 GiB 时必须被拒
        const mgr = new GateBLeaseManager(policy);
        const lowMem = mgr.acquire({
            leaseId: "lease-oom-1",
            permitClass: "build",
            holder: "N0-types",
            attempt: 1,
            pid: 1001,
            startTicks: 1,
            availableMemoryGiB: 0.2,
            nowIso: now,
        });
        expect(!lowMem.ok && lowMem.code === "memory_below_floor").toBe(true);

        // SF-3 & SF-6：非法 worktreeName 与无条件 readOnlyRefs 路径语法校验 & 损坏输入结构守卫
        const badTopo = structuredClone(topology);
        badTopo.integrationWorktreeName = "../evil-escape";
        badTopo.nodes[0]!.readOnlyRefs = [{kind: "spec", path: "../outside.md", label: "bad"}];
        const resBad = validateSwarmBundle(badTopo, policy);
        expect(resBad.errors.some((e) => e.code === "invalid_worktree_name")).toBe(true);
        expect(resBad.errors.some((e) => e.code === "invalid_ref_path")).toBe(true);

        const malformed = validateSwarmBundle({} as SwarmTopology, {} as SwarmBudgetPolicy);
        expect(malformed.ok).toBe(false);
        expect(malformed.errors.some((e) => e.code === "invalid_structure")).toBe(true);

        // SF-4：同批 addNodes 内部路径重叠与超出父战队边界在 validateChangeRequest 阶段即被拦截
        const subOverlap = submitChangeRequest(topology, {
            requestId: "cr-overlap-batch",
            kind: "owner_feature",
            actor: {actorType: "owner", actorId: "owner", authenticatedChannel: "nbdev-swarm-inbox"},
            title: "同批重叠",
            description: "两个动态节点重叠",
            topologyPatch: {
                addNodes: [
                    makeDynamicNode("dyn-a", 1, "T1-services", ["src/invoices/sub/**"], ["N0-types"]),
                    makeDynamicNode("dyn-b", 1, "T1-services", ["src/invoices/sub/child/**"], ["N0-types"]),
                ],
                addNotifications: [],
                addDependsOn: [],
            },
            nowIso: now,
        });
        expect(subOverlap.ok).toBe(true);
        const valOverlap = validateChangeRequest({
            request: subOverlap.ok ? subOverlap.value : (() => { throw new Error(); })(),
            topology,
            policy,
            poolAvailable: {mainline: 40, rework: 12, dynamicReserve: 6},
            runningOrCompletedNodeIds: new Set(),
            nowIso: now,
        });
        expect(valOverlap.ok).toBe(false);
        expect(!valOverlap.ok && valOverlap.error.code === "validation_failed").toBe(true);
    });
});
