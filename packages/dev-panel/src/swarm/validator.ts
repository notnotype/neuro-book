import {createHash} from "node:crypto";
import {existsSync} from "node:fs";
import {resolve} from "node:path";
import {allocateBudgetPools} from "./dual-gate.js";
import {
    parseExactRepoPath,
    parseOwnershipPattern,
    patternContains,
    patternsOverlap,
    type ParsedOwnershipPattern,
} from "./paths.js";
import {
    SWARM_SCHEMA_VERSIONS,
    type DagNode,
    type SwarmBudgetPolicy,
    type SwarmChangeRequest,
    type SwarmStateSnapshot,
    type SwarmTopology,
} from "./types.js";

/**
 * M1 + 裁定 3 唯一准入纯函数校验器：
 * 初始化、迁移、补丁试算、恢复、派发、入列全部经由此处，拒绝所有非法拓扑、环路、逆层、路径重叠、预算失衡与伪造状态。
 */

export type ValidationIssue = {
    severity: "error" | "warning";
    code: string;
    path: string;
    message: string;
    details?: Record<string, unknown>;
};

export type SwarmValidationOptions = {
    /** 仓库根目录：提供时核验 readOnlyRefs 物理文件存在性。 */
    repoRoot?: string;
    /** 当前有效节点列表上的额外外部占用文件检查。 */
    checkRefExistence?: boolean;
};

export type SwarmValidationResult = {
    ok: boolean;
    errors: ValidationIssue[];
    warnings: ValidationIssue[];
    summary: {
        teamCount: number;
        nodeCount: number;
        productDeliverableCount: number;
        dependencyEdgeCount: number;
        allocatedPools: {mainline: number; rework: number; dynamicReserve: number} | null;
        policyDigest: string;
    };
};

const NODE_ID_RE = /^[A-Za-z][A-Za-z0-9_-]{1,48}$/u;
const SLUG_ID_RE = /^[a-z0-9][a-z0-9-]{1,63}$/u;
const DYN_ID_RE = /^dyn-[a-z0-9][a-z0-9-]{1,44}$/u;
const WORKTREE_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/u;
const SHA256_RE = /^sha256:[0-9a-f]{64}$/u;
const PROTECTED_BRANCH_RE = /^(?:master|main)$/u;

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** 对规范化 JSON 计算稳定 SHA-256 摘要（按对象键字典序排序）。 */
export function stableSha256(value: unknown): string {
    const canonical = canonicalJson(value);
    return `sha256:${createHash("sha256").update(canonical).digest("hex")}`;
}

export function canonicalJson(value: unknown): string {
    if (value === null || typeof value !== "object") return JSON.stringify(value);
    if (Array.isArray(value)) return `[${value.map((item) => canonicalJson(item)).join(",")}]`;
    const entries = Object.entries(value as Record<string, unknown>)
        .filter(([, v]) => v !== undefined)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(",")}}`;
}

export function computePolicyDigest(policy: SwarmBudgetPolicy): string {
    return stableSha256(policy);
}

/** 精确 DFS 检环，返回发现的第一条完整环路节点序列（`[A, B, ..., A]`），无环返回 `null`。 */
export function findFirstCycle(nodes: readonly DagNode[]): string[] | null {
    const byId = new Map<string, DagNode>(nodes.map((n) => [n.id, n]));
    // 边方向：dep -> node（前置指向后继），同时检测自环
    const adj = new Map<string, string[]>();
    for (const n of nodes) adj.set(n.id, []);
    for (const n of nodes) {
        for (const dep of n.dependsOn) {
            if (dep === n.id) return [n.id, n.id];
            if (byId.has(dep)) adj.get(dep)!.push(n.id);
        }
    }

    const color = new Map<string, 0 | 1 | 2>();
    const stack: string[] = [];
    const indexInStack = new Map<string, number>();

    const dfs = (u: string): string[] | null => {
        color.set(u, 1);
        indexInStack.set(u, stack.length);
        stack.push(u);
        for (const v of adj.get(u) ?? []) {
            const c = color.get(v) ?? 0;
            if (c === 1) {
                const start = indexInStack.get(v)!;
                return [...stack.slice(start), v];
            }
            if (c === 0) {
                const found = dfs(v);
                if (found) return found;
            }
        }
        stack.pop();
        indexInStack.delete(u);
        color.set(u, 2);
        return null;
    };

    for (const n of nodes) {
        if ((color.get(n.id) ?? 0) === 0) {
            const cycle = dfs(n.id);
            if (cycle) return cycle;
        }
    }
    return null;
}

/** 计算节点的前置可达祖先集合（含自身），用于检验终验屏障是否覆盖全部 product 交付节点。 */
export function ancestorClosure(nodeId: string, nodesById: ReadonlyMap<string, DagNode>): Set<string> {
    const visited = new Set<string>();
    const queue = [nodeId];
    while (queue.length > 0) {
        const cur = queue.shift()!;
        if (visited.has(cur)) continue;
        visited.add(cur);
        const node = nodesById.get(cur);
        if (!node) continue;
        for (const dep of node.dependsOn) {
            if (!visited.has(dep)) queue.push(dep);
        }
    }
    return visited;
}

export function validateSwarmBundle(
    topology: SwarmTopology,
    policy: SwarmBudgetPolicy,
    state?: SwarmStateSnapshot | null,
    options: SwarmValidationOptions = {},
): SwarmValidationResult {
    const errors: ValidationIssue[] = [];
    const warnings: ValidationIssue[] = [];
    const addErr = (code: string, path: string, message: string, details?: Record<string, unknown>) => {
        errors.push({severity: "error", code, path, message, ...(details ? {details} : {})});
    };
    const addWarn = (code: string, path: string, message: string, details?: Record<string, unknown>) => {
        warnings.push({severity: "warning", code, path, message, ...(details ? {details} : {})});
    };

    // 0. 外部损坏 JSON 顶层结构防空守卫（SF-6）：拒绝缺关键子对象时抛 TypeError
    if (
        !isRecord(topology)
        || !isRecord(policy)
        || !isRecord(topology.project)
        || !isRecord(topology.organization)
        || !isRecord(topology.organization.l0Chief)
        || !Array.isArray(topology.organization.l1DomainTeams)
        || !isRecord(topology.organization.auditGroup)
        || !isRecord(topology.organization.mergeTrain)
        || !isRecord(topology.ownershipPolicy)
        || !Array.isArray(topology.ownershipPolicy.tier0OnlyPaths)
        || !Array.isArray(topology.ownershipPolicy.appendSerializedPaths)
        || !isRecord(topology.dagRules)
        || !Array.isArray(topology.nodes)
        || !Array.isArray(topology.handoffSlices)
        || !isRecord(policy.concurrency)
        || !isRecord(policy.callBudget)
        || !isRecord(policy.callBudget.poolsBps)
        || !isRecord(policy.gateAEffectiveSlots)
        || !Array.isArray(policy.gateAEffectiveSlots.ramTiers)
        || !Array.isArray(policy.gateAEffectiveSlots.loadTiers)
        || !Array.isArray(policy.gateAEffectiveSlots.tokenTiers)
        || !isRecord(policy.gateBHeavyPermits)
        || !isRecord(policy.modelRouting)
        || !isRecord(policy.modelRouting.modes)
        || !isRecord(policy.modelRouting.roleBindings)
    ) {
        addErr("invalid_structure", "bundle", "topology 或 budget-policy 缺少必需的顶层结构字段或字段类型错误");
        return {
            ok: false,
            errors,
            warnings,
            summary: {
                teamCount: 0,
                nodeCount: 0,
                productDeliverableCount: 0,
                dependencyEdgeCount: 0,
                allocatedPools: null,
                policyDigest: isRecord(policy) ? computePolicyDigest(policy) : "sha256:0000000000000000000000000000000000000000000000000000000000000000",
            },
        };
    }

    const policyDigest = computePolicyDigest(policy);

    // 1. 顶层版本与基本身份校验
    if (topology.schemaVersion !== SWARM_SCHEMA_VERSIONS.topology) {
        addErr("invalid_schema_version", "topology.schemaVersion", `期望 ${SWARM_SCHEMA_VERSIONS.topology}`);
    }
    if (policy.schemaVersion !== SWARM_SCHEMA_VERSIONS.budgetPolicy) {
        addErr("invalid_schema_version", "policy.schemaVersion", `期望 ${SWARM_SCHEMA_VERSIONS.budgetPolicy}`);
    }
    if (!SLUG_ID_RE.test(topology.swarmId)) {
        addErr("invalid_id", "topology.swarmId", `非法 swarmId：${topology.swarmId}`);
    }
    if (!Number.isInteger(topology.topologyRevision) || topology.topologyRevision < 0) {
        addErr("invalid_revision", "topology.topologyRevision", "topologyRevision 必须是非负整数");
    }
    if (PROTECTED_BRANCH_RE.test(topology.integrationBranch) || topology.integrationBranch === topology.project.defaultBaseBranch) {
        addErr("protected_branch_target", "topology.integrationBranch", `隔离总装分支不得指向受保护主线：${topology.integrationBranch}`);
    }
    if (topology.integrationWorktreeName !== undefined && topology.integrationWorktreeName !== null && !WORKTREE_NAME_RE.test(topology.integrationWorktreeName)) {
        addErr("invalid_worktree_name", "topology.integrationWorktreeName", `非法隔离工作区单段名：${topology.integrationWorktreeName}`);
    }
    if (topology.organization.mergeTrain.branch !== topology.integrationBranch) {
        addErr("branch_mismatch", "topology.organization.mergeTrain.branch", "mergeTrain.branch 必须与顶层 integrationBranch 一致");
    }

    // 2. 组织跨度与单写者/单派发门禁
    const l0 = topology.organization.l0Chief;
    if (l0.writesProductCode !== false) {
        addErr("l0_writes_code", "topology.organization.l0Chief.writesProductCode", "L0 总主管禁止直接写产品代码");
    }
    if (l0.stateSingleWriter !== true) {
        addErr("single_writer_required", "topology.organization.l0Chief.stateSingleWriter", "L0 必须启用 stateSingleWriter");
    }
    if (l0.dispatchMode !== "l0-broker-only") {
        addErr("invalid_dispatch_mode", "topology.organization.l0Chief.dispatchMode", "只允许 l0-broker-only 单一派发路径");
    }
    const directReports = topology.organization.l1DomainTeams.length + 1; // +1 为独立横向审计团
    if (directReports > l0.maxDirectReports) {
        addErr(
            "span_of_control_exceeded",
            "topology.organization.l1DomainTeams",
            `直属回报数 ${directReports}（L1 战队 + 审计团）超过 maxDirectReports=${l0.maxDirectReports}`,
        );
    }

    // 3. 战队、模型角色与预算策略交叉核验
    const teamsById = new Map<string, SwarmTopology["organization"]["l1DomainTeams"][number]>();
    const knownRoles = new Set(Object.keys(policy.modelRouting.roleBindings));
    if (!knownRoles.has(l0.modelRole)) {
        addErr("unknown_model_role", "topology.organization.l0Chief.modelRole", `未知模型角色：${l0.modelRole}`);
    }
    if (!policy.modelRouting.modes[policy.modelRouting.activeMode]) {
        addErr("unknown_routing_mode", "policy.modelRouting.activeMode", `activeMode ${policy.modelRouting.activeMode} 未在 modes 中定义`);
    }
    for (const [modeName, modeSpec] of Object.entries(policy.modelRouting.modes)) {
        if (!policy.modelRouting.modes[modeSpec.fallbackMode]) {
            addErr("unknown_fallback_mode", `policy.modelRouting.modes.${modeName}.fallbackMode`, `fallbackMode ${modeSpec.fallbackMode} 未定义`);
        }
    }

    const auditTeamId = topology.organization.auditGroup.teamId;
    if (!NODE_ID_RE.test(auditTeamId)) {
        addErr("invalid_id", "topology.organization.auditGroup.teamId", `非法审计团 ID：${auditTeamId}`);
    }
    for (const r of topology.organization.auditGroup.modelRoles) {
        if (!knownRoles.has(r)) addErr("unknown_model_role", "topology.organization.auditGroup.modelRoles", `未知审计模型角色：${r}`);
    }

    for (const [idx, team] of topology.organization.l1DomainTeams.entries()) {
        const p = `topology.organization.l1DomainTeams[${idx}]`;
        if (!NODE_ID_RE.test(team.teamId)) addErr("invalid_id", `${p}.teamId`, `非法战队 ID：${team.teamId}`);
        if (teamsById.has(team.teamId) || team.teamId === auditTeamId || team.teamId === l0.roleId) {
            addErr("duplicate_id", `${p}.teamId`, `战队 ID 重复：${team.teamId}`);
        }
        teamsById.set(team.teamId, team);
        if (!knownRoles.has(team.leadModelRole)) {
            addErr("unknown_model_role", `${p}.leadModelRole`, `未知模型角色：${team.leadModelRole}`);
        }
        for (const tpl of team.squadTemplates) {
            if (!knownRoles.has(tpl.modelRole)) {
                addErr("unknown_model_role", `${p}.squadTemplates`, `未知小组模型角色：${tpl.modelRole}`);
            }
            if (tpl.burstSeats < tpl.normalSeats) {
                addErr("invalid_seat_bounds", `${p}.squadTemplates`, `burstSeats (${tpl.burstSeats}) 小于 normalSeats (${tpl.normalSeats})`);
            }
        }
        for (const rawPath of team.ownedPaths) {
            const parsed = parseOwnershipPattern(rawPath);
            if (!parsed.ok) addErr("invalid_ownership_path", `${p}.ownedPaths`, parsed.reason);
        }
    }

    // 4. 预算基点守恒、单队软上限与阶梯严格单调检查
    let allocatedPools: {mainline: number; rework: number; dynamicReserve: number} | null = null;
    const bps = policy.callBudget.poolsBps;
    if (bps.mainlineBps + bps.reworkBps + bps.dynamicReserveBps !== 10_000) {
        addErr(
            "invalid_budget_bps",
            "policy.callBudget.poolsBps",
            `三池基点合计必须为 10000，当前为 ${bps.mainlineBps + bps.reworkBps + bps.dynamicReserveBps}`,
        );
    } else {
        allocatedPools = allocateBudgetPools(policy);
        const softCapCeiling = Math.floor(policy.callBudget.totalCallBudget * policy.callBudget.perTeamSoftCapRatio);
        let teamAllocSum = topology.organization.auditGroup.subBudget.allocatedCalls;
        if (topology.organization.auditGroup.subBudget.allocatedCalls > topology.organization.auditGroup.subBudget.softCapCalls) {
            addErr("budget_softcap_order", "topology.organization.auditGroup.subBudget", "审计团 allocatedCalls 不得大于 softCapCalls");
        }
        if (topology.organization.auditGroup.subBudget.softCapCalls > softCapCeiling) {
            addErr("budget_softcap_exceeded", "topology.organization.auditGroup.subBudget", `审计团 softCapCalls 超出上限 ${softCapCeiling}`);
        }
        for (const team of topology.organization.l1DomainTeams) {
            teamAllocSum += team.subBudget.allocatedCalls;
            if (team.subBudget.allocatedCalls > team.subBudget.softCapCalls) {
                addErr("budget_softcap_order", `team:${team.teamId}`, `${team.teamId} allocatedCalls (${team.subBudget.allocatedCalls}) > softCapCalls (${team.subBudget.softCapCalls})`);
            }
            if (team.subBudget.softCapCalls > softCapCeiling) {
                addErr("budget_softcap_exceeded", `team:${team.teamId}`, `${team.teamId} softCapCalls (${team.subBudget.softCapCalls}) 超过单队软上限 ${softCapCeiling}`);
            }
        }
        if (teamAllocSum > allocatedPools.mainline) {
            addErr(
                "mainline_overallocated",
                "topology.organization.l1DomainTeams",
                `各战队与审计团主线分配合计 ${teamAllocSum} 超过 mainline 池 ${allocatedPools.mainline}`,
            );
        }
    }

    validateMonotonicTiers(policy, addErr);

    // 5. 节点 ID 唯一性、父队归属与层级对齐、动态节点命名、依赖归一化与 DAG 无环/单调校验
    const nodesById = new Map<string, DagNode>();
    let dependencyEdgeCount = 0;
    for (const [idx, node] of topology.nodes.entries()) {
        const p = `topology.nodes[${idx}]`;
        if (!NODE_ID_RE.test(node.id)) addErr("invalid_id", `${p}.id`, `非法节点 ID：${node.id}`);
        if (nodesById.has(node.id)) addErr("duplicate_id", `${p}.id`, `节点 ID 重复：${node.id}`);
        nodesById.set(node.id, node);

        if (node.kind === "dynamic" && !DYN_ID_RE.test(node.id)) {
            addErr("invalid_dynamic_id", `${p}.id`, `动态节点必须以 dyn- 开头：${node.id}`);
        }
        const parentTeam = teamsById.get(node.parentTeamId);
        if (!parentTeam) {
            addErr("unknown_parent_team", `${p}.parentTeamId`, `节点 ${node.id} 指向未知战队：${node.parentTeamId}`);
        } else if (parentTeam.tier !== node.tier) {
            addErr(
                "tier_mismatch_with_team",
                `${p}.tier`,
                `节点 ${node.id} (Tier ${node.tier}) 与父战队 ${parentTeam.teamId} (Tier ${parentTeam.tier}) 层级不符`,
            );
        }

        if (node.modelAssignment) {
            if (!knownRoles.has(node.modelAssignment.leadRole)) {
                addErr("unknown_model_role", `${p}.modelAssignment.leadRole`, `未知角色：${node.modelAssignment.leadRole}`);
            }
            for (const wr of node.modelAssignment.workerRoles) {
                if (!knownRoles.has(wr)) addErr("unknown_model_role", `${p}.modelAssignment.workerRoles`, `未知角色：${wr}`);
            }
            if (node.modelAssignment.reviewerRole && !knownRoles.has(node.modelAssignment.reviewerRole)) {
                addErr("unknown_model_role", `${p}.modelAssignment.reviewerRole`, `未知角色：${node.modelAssignment.reviewerRole}`);
            }
        }

        // 检查 dependsOn 去重
        const seenDeps = new Set<string>();
        for (const dep of node.dependsOn) {
            if (seenDeps.has(dep)) {
                addErr("duplicate_dependency", `${p}.dependsOn`, `节点 ${node.id} 重复依赖 ${dep}`);
            }
            seenDeps.add(dep);
            dependencyEdgeCount += 1;
        }
    }

    // 校验 dependsOn 端点存在、禁止自环、禁止逆层
    for (const node of topology.nodes) {
        for (const dep of node.dependsOn) {
            if (dep === node.id) {
                addErr("self_dependency", `node:${node.id}`, `节点 ${node.id} 存在自环依赖`);
                continue;
            }
            const depNode = nodesById.get(dep);
            if (!depNode) {
                addErr("unknown_dependency", `node:${node.id}`, `节点 ${node.id} 依赖不存在的节点 ${dep}`);
                continue;
            }
            if (depNode.tier > node.tier) {
                addErr(
                    "tier_inversion",
                    `node:${node.id}`,
                    `逆层依赖违规：${dep}(Tier ${depNode.tier}) -> ${node.id}(Tier ${node.tier})`,
                );
            }
        }
    }

    // 检查非阻断通知边端点
    for (const [idx, edge] of (topology.notifications ?? []).entries()) {
        if (!nodesById.has(edge.from) || !nodesById.has(edge.to)) {
            addErr("unknown_notification_endpoint", `topology.notifications[${idx}]`, `通知边存在未知节点：${edge.from} -> ${edge.to}`);
        }
    }

    // 全图精确 DFS 检环
    const cycle = findFirstCycle(topology.nodes);
    if (cycle) {
        addErr("dag_cycle", "topology.nodes", `检测到依赖环路：${cycle.join(" -> ")}`, {cyclePath: cycle});
    }

    // 终验屏障覆盖校验：所有 product 交付节点必须被 gate 节点可达覆盖
    const gateNodes = topology.nodes.filter((n) => n.deliverableKind === "gate");
    const productNodes = topology.nodes.filter((n) => n.deliverableKind === "product");
    if (topology.dagRules.requireProductDeliverablesInFinalGate && productNodes.length > 0) {
        if (gateNodes.length === 0) {
            addErr("missing_final_gate", "topology.nodes", "缺少 deliverableKind=gate 的终验屏障节点");
        } else {
            const covered = new Set<string>();
            for (const g of gateNodes) {
                for (const id of ancestorClosure(g.id, nodesById)) covered.add(id);
            }
            for (const prod of productNodes) {
                if (!covered.has(prod.id)) {
                    addErr(
                        "orphan_product_deliverable",
                        `node:${prod.id}`,
                        `产品交付节点 ${prod.id} 未被任何终验 gate 节点覆盖`,
                    );
                }
            }
        }
    }

    // 6. 三档文件所有权校验（裁定 3）
    validateOwnershipRules(topology, teamsById, nodesById, addErr);

    // 7. handoffSlices 交接切片一致性校验（M3）
    const slicesById = new Map<string, SwarmTopology["handoffSlices"][number]>();
    const activeSlicesByNode = new Map<string, number>();
    for (const [idx, slice] of topology.handoffSlices.entries()) {
        const p = `topology.handoffSlices[${idx}]`;
        if (!NODE_ID_RE.test(slice.sliceId)) addErr("invalid_id", `${p}.sliceId`, `非法 sliceId：${slice.sliceId}`);
        if (slicesById.has(slice.sliceId)) addErr("duplicate_id", `${p}.sliceId`, `sliceId 重复：${slice.sliceId}`);
        slicesById.set(slice.sliceId, slice);

        const targetNode = nodesById.get(slice.nodeId);
        if (!targetNode) {
            addErr("unknown_slice_node", `${p}.nodeId`, `切片 ${slice.sliceId} 指向未知节点 ${slice.nodeId}`);
        } else if (targetNode.parentTeamId !== slice.teamId) {
            addErr("slice_team_mismatch", `${p}.teamId`, `切片 ${slice.sliceId} 的 teamId (${slice.teamId}) 与节点父队 (${targetNode.parentTeamId}) 不一致`);
        }
        if (slice.worktreeName !== null && !WORKTREE_NAME_RE.test(slice.worktreeName)) {
            addErr("invalid_worktree_name", `${p}.worktreeName`, `切片 ${slice.sliceId} 包含非法 worktreeName：${slice.worktreeName}`);
        }
        for (const tp of slice.touchedPaths) {
            const parsed = parseOwnershipPattern(tp);
            if (!parsed.ok) addErr("invalid_ownership_path", `${p}.touchedPaths`, parsed.reason);
        }
        if (slice.state === "running" || slice.state === "observing" || slice.state === "delivered") {
            activeSlicesByNode.set(slice.nodeId, (activeSlicesByNode.get(slice.nodeId) ?? 0) + 1);
        }
    }

    for (const node of topology.nodes) {
        if (node.initialStatus === "external_running" && (activeSlicesByNode.get(node.id) ?? 0) === 0) {
            addErr(
                "external_running_missing_slice",
                `node:${node.id}`,
                `节点 ${node.id} 标为 external_running，但 handoffSlices 中缺少对应的在制/已交付交接切片`,
            );
        }
    }

    // 8. 只读真相源路径语法无条件校验（SF-6），物理存在性按 checkRefExistence 核验
    for (const node of topology.nodes) {
        for (const ref of node.readOnlyRefs) {
            const parsed = parseExactRepoPath(ref.path);
            if (!parsed.ok) {
                addErr("invalid_ref_path", `node:${node.id}`, parsed.reason);
                continue;
            }
            if (options.checkRefExistence && options.repoRoot) {
                const abs = resolve(options.repoRoot, ref.path);
                if (!existsSync(abs)) {
                    addErr("missing_readonly_ref", `node:${node.id}`, `只读真相源不存在：${ref.path}`);
                }
            }
        }
    }

    // 9. 如提供 state.json 快照，执行跨文档强一致性校验（M1 #3）
    if (state) {
        validateStateConsistency(topology, policy, state, policyDigest, allocatedPools, nodesById, addErr, addWarn);
    }

    return {
        ok: errors.length === 0,
        errors,
        warnings,
        summary: {
            teamCount: topology.organization.l1DomainTeams.length,
            nodeCount: topology.nodes.length,
            productDeliverableCount: productNodes.length,
            dependencyEdgeCount,
            allocatedPools,
            policyDigest,
        },
    };
}

function validateMonotonicTiers(
    policy: SwarmBudgetPolicy,
    addErr: (code: string, path: string, message: string) => void,
): void {
    const gateA = policy.gateAEffectiveSlots;

    // RAM 阶梯：严格降序，末项必须为 0 兜底，maxSlots 非递增
    for (let i = 0; i < gateA.ramTiers.length; i += 1) {
        const cur = gateA.ramTiers[i]!;
        if (i > 0) {
            const prev = gateA.ramTiers[i - 1]!;
            if (cur.minAvailableGiB >= prev.minAvailableGiB) {
                addErr("tier_order_invalid", "policy.gateAEffectiveSlots.ramTiers", "ramTiers 必须按 minAvailableGiB 严格降序");
            }
            if (cur.maxSlots > prev.maxSlots) {
                addErr("tier_slots_non_monotonic", "policy.gateAEffectiveSlots.ramTiers", "ramTiers.maxSlots 必须随内存下降单调非递增");
            }
        }
    }
    if (gateA.ramTiers.at(-1)?.minAvailableGiB !== 0) {
        addErr("tier_missing_fallback", "policy.gateAEffectiveSlots.ramTiers", "ramTiers 末项必须为 minAvailableGiB=0 兜底");
    }

    // Load 阶梯：严格升序，maxSlots 非递增
    for (let i = 1; i < gateA.loadTiers.length; i += 1) {
        const prev = gateA.loadTiers[i - 1]!;
        const cur = gateA.loadTiers[i]!;
        if (cur.maxLoadPerCore <= prev.maxLoadPerCore) {
            addErr("tier_order_invalid", "policy.gateAEffectiveSlots.loadTiers", "loadTiers 必须按 maxLoadPerCore 严格升序");
        }
        if (cur.maxSlots > prev.maxSlots) {
            addErr("tier_slots_non_monotonic", "policy.gateAEffectiveSlots.loadTiers", "loadTiers.maxSlots 必须随负载升高单调非递增");
        }
    }

    // Token 阶梯：严格降序，末项必须为 0 兜底，maxSlots 非递增
    for (let i = 1; i < gateA.tokenTiers.length; i += 1) {
        const prev = gateA.tokenTiers[i - 1]!;
        const cur = gateA.tokenTiers[i]!;
        if (cur.minRemainingPct >= prev.minRemainingPct) {
            addErr("tier_order_invalid", "policy.gateAEffectiveSlots.tokenTiers", "tokenTiers 必须按 minRemainingPct 严格降序");
        }
        if (cur.maxSlots > prev.maxSlots) {
            addErr("tier_slots_non_monotonic", "policy.gateAEffectiveSlots.tokenTiers", "tokenTiers.maxSlots 必须单调非递增");
        }
    }
    if (gateA.tokenTiers.at(-1)?.minRemainingPct !== 0) {
        addErr("tier_missing_fallback", "policy.gateAEffectiveSlots.tokenTiers", "tokenTiers 末项必须为 minRemainingPct=0 兜底");
    }
}

function validateOwnershipRules(
    topology: SwarmTopology,
    teamsById: ReadonlyMap<string, SwarmTopology["organization"]["l1DomainTeams"][number]>,
    nodesById: ReadonlyMap<string, DagNode>,
    addErr: (code: string, path: string, message: string, details?: Record<string, unknown>) => void,
): void {
    const policy = topology.ownershipPolicy;
    const tier0Rules: ParsedOwnershipPattern[] = [];
    for (const raw of policy.tier0OnlyPaths) {
        const parsed = parseOwnershipPattern(raw);
        if (!parsed.ok) addErr("invalid_ownership_path", "topology.ownershipPolicy.tier0OnlyPaths", parsed.reason);
        else tier0Rules.push(parsed.pattern);
    }
    for (const rule of policy.appendSerializedPaths) {
        const parsed = parseOwnershipPattern(rule.path);
        if (!parsed.ok) addErr("invalid_ownership_path", "topology.ownershipPolicy.appendSerializedPaths", parsed.reason);
    }

    const parsedByNode = new Map<string, ParsedOwnershipPattern[]>();
    for (const node of topology.nodes) {
        const team = teamsById.get(node.parentTeamId);
        const teamParsed = (team?.ownedPaths ?? [])
            .map((raw) => parseOwnershipPattern(raw))
            .filter((r): r is {ok: true; pattern: ParsedOwnershipPattern} => r.ok)
            .map((r) => r.pattern);

        const list: ParsedOwnershipPattern[] = [];
        for (const raw of node.ownedPaths) {
            const parsed = parseOwnershipPattern(raw);
            if (!parsed.ok) {
                addErr("invalid_ownership_path", `node:${node.id}.ownedPaths`, parsed.reason);
                continue;
            }
            list.push(parsed.pattern);
            if (team && !teamParsed.some((tp) => patternContains(tp, parsed.pattern))) {
                addErr(
                    "node_path_outside_team",
                    `node:${node.id}.ownedPaths`,
                    `节点 ${node.id} 声明的路径 ${raw} 超出父战队 ${team.teamId} 的 ownedPaths 范围`,
                );
            }
            if (node.tier !== 0) {
                const hitTier0 = tier0Rules.find((t0) => patternsOverlap(t0, parsed.pattern));
                if (hitTier0) {
                    addErr(
                        "tier0_path_in_non_tier0_node",
                        `node:${node.id}.ownedPaths`,
                        `Tier ${node.tier} 节点 ${node.id} 声明的路径 ${raw} 与 tier0OnlyPaths (${hitTier0.raw}) 相交`,
                    );
                }
            }
        }
        parsedByNode.set(node.id, list);
    }

    // 校验所有节点的 exclusive 白名单两两零重叠
    if (topology.dagRules.forbidExclusiveOverlap) {
        const nodes = topology.nodes;
        for (let i = 0; i < nodes.length; i += 1) {
            const ni = nodes[i]!;
            const piList = parsedByNode.get(ni.id) ?? [];
            for (let j = i + 1; j < nodes.length; j += 1) {
                const nj = nodes[j]!;
                const pjList = parsedByNode.get(nj.id) ?? [];
                for (const pi of piList) {
                    for (const pj of pjList) {
                        if (patternsOverlap(pi, pj)) {
                            addErr(
                                "owned_path_overlap",
                                `node:${ni.id}`,
                                `写路径碰撞：${ni.id} (${pi.raw}) 与 ${nj.id} (${pj.raw}) 重叠`,
                                {nodeA: ni.id, pathA: pi.raw, nodeB: nj.id, pathB: pj.raw},
                            );
                        }
                    }
                }
            }
        }
    }

    // 校验 frozenOverlapGrants 合法性（精确路径、不与其它 grant 重复授予不同 holder）
    const grantedExact = new Map<string, string>();
    for (const [idx, grant] of (policy.frozenOverlapGrants ?? []).entries()) {
        if (!nodesById.has(grant.holderNodeId)) {
            addErr("unknown_grant_holder", `ownershipPolicy.frozenOverlapGrants[${idx}]`, `未知 holderNodeId：${grant.holderNodeId}`);
        }
        for (const deductedId of grant.deductedFromNodeIds) {
            if (!nodesById.has(deductedId)) {
                addErr("unknown_grant_target", `ownershipPolicy.frozenOverlapGrants[${idx}]`, `未知 deductedFromNodeId：${deductedId}`);
            }
        }
        for (const p of grant.paths) {
            const parsed = parseExactRepoPath(p);
            if (!parsed.ok) {
                addErr("invalid_grant_path", `ownershipPolicy.frozenOverlapGrants[${idx}]`, parsed.reason);
                continue;
            }
            const existing = grantedExact.get(p);
            if (existing && existing !== grant.holderNodeId) {
                addErr("duplicate_frozen_grant", `ownershipPolicy.frozenOverlapGrants[${idx}]`, `精确路径 ${p} 同时授予了 ${existing} 与 ${grant.holderNodeId}`);
            }
            grantedExact.set(p, grant.holderNodeId);
        }
    }
}

function validateStateConsistency(
    topology: SwarmTopology,
    policy: SwarmBudgetPolicy,
    state: SwarmStateSnapshot,
    expectedPolicyDigest: string,
    allocatedPools: {mainline: number; rework: number; dynamicReserve: number} | null,
    nodesById: ReadonlyMap<string, DagNode>,
    addErr: (code: string, path: string, message: string) => void,
    addWarn: (code: string, path: string, message: string) => void,
): void {
    if (state.schemaVersion !== SWARM_SCHEMA_VERSIONS.state) {
        addErr("invalid_schema_version", "state.schemaVersion", `期望 ${SWARM_SCHEMA_VERSIONS.state}`);
    }
    if (state.swarmId !== topology.swarmId) {
        addErr("swarm_id_mismatch", "state.swarmId", `state.swarmId (${state.swarmId}) != topology.swarmId (${topology.swarmId})`);
    }
    if (state.topologyRevision !== topology.topologyRevision) {
        addErr("revision_mismatch", "state.topologyRevision", `state.topologyRevision (${state.topologyRevision}) != topology.topologyRevision (${topology.topologyRevision})`);
    }
    if (!SHA256_RE.test(state.policyDigest)) {
        addErr("invalid_digest", "state.policyDigest", "policyDigest 必须是 sha256:... 格式");
    } else if (state.policyDigest !== expectedPolicyDigest) {
        addWarn("policy_digest_stale", "state.policyDigest", `state.policyDigest 与当前 budget-policy 摘要不一致（期望 ${expectedPolicyDigest}）`);
    }

    // 预算总额与三池守恒检查（杜绝 999/256 等非法态）
    const b = state.cockpit.budget;
    if (b.totalCalls !== policy.callBudget.totalCallBudget) {
        addErr("budget_total_mismatch", "state.cockpit.budget.totalCalls", `总额 ${b.totalCalls} != 策略 ${policy.callBudget.totalCallBudget}`);
    }
    if (b.spentCalls + b.reservedCalls + b.availableCalls !== b.totalCalls) {
        addErr("budget_not_conserved", "state.cockpit.budget", `spent(${b.spentCalls}) + reserved(${b.reservedCalls}) + available(${b.availableCalls}) != total(${b.totalCalls})`);
    }
    if (b.spentCalls > b.totalCalls) {
        addErr("budget_overspent", "state.cockpit.budget.spentCalls", `已消耗 ${b.spentCalls} 超过上限 ${b.totalCalls}`);
    }
    for (const poolName of ["mainline", "rework", "dynamicReserve"] as const) {
        const counter = b.pools[poolName];
        if (counter.spent + counter.reserved + counter.available !== counter.allocated) {
            addErr("pool_not_conserved", `state.cockpit.budget.pools.${poolName}`, `${poolName} 池账目不守恒`);
        }
        if (allocatedPools && counter.allocated !== allocatedPools[poolName]) {
            addErr("pool_allocation_mismatch", `state.cockpit.budget.pools.${poolName}`, `${poolName} 池额度 ${counter.allocated} != 基点分配 ${allocatedPools[poolName]}`);
        }
    }

    // 节点一一对应、禁止全局 completed 而仍有在跑节点
    const seenNodeIds = new Set<string>();
    for (const node of state.nodes) {
        if (seenNodeIds.has(node.nodeId)) addErr("duplicate_id", "state.nodes", `state.nodes 重复节点：${node.nodeId}`);
        seenNodeIds.add(node.nodeId);
        if (!nodesById.has(node.nodeId)) addErr("unknown_state_node", "state.nodes", `state.nodes 包含拓扑中不存在的节点：${node.nodeId}`);
        if (state.lifecyclePhase === "completed" && (node.executionStatus === "running" || node.executionStatus === "reflecting" || node.executionStatus === "external_running")) {
            addErr("completed_with_running_node", `state.nodes.${node.nodeId}`, `全局已标 completed，但节点 ${node.nodeId} 仍为 ${node.executionStatus}`);
        }
    }
    for (const id of nodesById.keys()) {
        if (!seenNodeIds.has(id)) addErr("missing_state_node", "state.nodes", `state.nodes 缺少拓扑节点：${id}`);
    }

    // 检查命令、变更与队列 ID 唯一性
    const seenCmd = new Set<string>();
    for (const cmd of state.ownerCommands) {
        if (seenCmd.has(cmd.commandId)) addErr("duplicate_id", "state.ownerCommands", `重复 commandId：${cmd.commandId}`);
        seenCmd.add(cmd.commandId);
    }
    const seenCr = new Set<string>();
    for (const cr of state.changeRequests) {
        if (seenCr.has(cr.requestId)) addErr("duplicate_id", "state.changeRequests", `重复 requestId：${cr.requestId}`);
        seenCr.add(cr.requestId);
    }
    const seenTicket = new Set<string>();
    for (const t of state.integrationBranch.mergeQueue) {
        if (seenTicket.has(t.ticketId)) addErr("duplicate_id", "state.integrationBranch.mergeQueue", `重复 ticketId：${t.ticketId}`);
        seenTicket.add(t.ticketId);
    }
}

/** 独立校验一条 ChangeRequest 的结构互斥与状态机不变量（M2 强防伪入口）。 */
export function validateChangeRequestInvariants(cr: SwarmChangeRequest): ValidationIssue[] {
    const errors: ValidationIssue[] = [];
    const addErr = (code: string, path: string, message: string) => errors.push({severity: "error", code, path, message});

    if (cr.schemaVersion !== SWARM_SCHEMA_VERSIONS.changeRequest) {
        addErr("invalid_schema_version", "schemaVersion", `期望 ${SWARM_SCHEMA_VERSIONS.changeRequest}`);
    }
    if (!SHA256_RE.test(cr.payloadDigest)) {
        addErr("invalid_digest", "payloadDigest", "payloadDigest 必须是 sha256:... 格式");
    }

    const raw = cr as Record<string, unknown>;
    if (cr.kind === "owner_feature") {
        if ("ownerCoreDetail" in raw || "primitiveRequestDetail" in raw || "scopeRfcDetail" in raw) {
            addErr("mutually_exclusive_detail", "kind", "owner_feature 禁止携带其他类型的 detail 字段");
        }
        if (cr.submittedBy.actorType !== "owner") {
            addErr("unauthorized_actor", "submittedBy.actorType", "owner_feature 只能由 owner 提交");
        }
    } else if (cr.kind === "owner_core") {
        if ("primitiveRequestDetail" in raw || "scopeRfcDetail" in raw) {
            addErr("mutually_exclusive_detail", "kind", "owner_core 禁止携带其他类型的 detail 字段");
        }
        if (cr.submittedBy.actorType !== "owner") {
            addErr("unauthorized_actor", "submittedBy.actorType", "owner_core 只能由 owner 提交");
        }
        if (!cr.ownerCoreDetail.backwardCompatible && !cr.ownerCoreDetail.breakingMigrationPlan?.trim()) {
            addErr("missing_migration_plan", "ownerCoreDetail.breakingMigrationPlan", "破坏性 owner_core 变更必须提供非空 breakingMigrationPlan");
        }
        for (const node of cr.topologyPatch?.addNodes ?? []) {
            if (node.tier !== 0 || node.kind !== "dynamic" || !DYN_ID_RE.test(node.id)) {
                addErr("invalid_core_patch_node", "topologyPatch.addNodes", `owner_core 新增节点必须是 Tier 0 + dynamic + dyn- 前缀：${node.id}`);
            }
        }
    } else if (cr.kind === "agent_primitive_request") {
        if ("ownerCoreDetail" in raw || "scopeRfcDetail" in raw) {
            addErr("mutually_exclusive_detail", "kind", "agent_primitive_request 禁止携带其他类型的 detail 字段");
        }
        if (cr.submittedBy.actorType === "owner") {
            addErr("invalid_actor", "submittedBy.actorType", "agent_primitive_request 不得以 owner 身份提交");
        }
        if (!cr.primitiveRequestDetail.localFallbackStrategy.trim()) {
            addErr("missing_fallback_strategy", "primitiveRequestDetail.localFallbackStrategy", "缺件申购必须说明局部兜底方案");
        }
    } else if (cr.kind === "agent_scope_rfc") {
        if ("ownerCoreDetail" in raw || "primitiveRequestDetail" in raw) {
            addErr("mutually_exclusive_detail", "kind", "agent_scope_rfc 禁止携带其他类型的 detail 字段");
        }
        if (cr.topologyPatch !== null) {
            addErr("rfc_patch_forbidden", "topologyPatch", "agent_scope_rfc 的 topologyPatch 必须为 null");
        }
        if ((cr.status as string) === "applied") {
            addErr("rfc_applied_forbidden", "status", "agent_scope_rfc 严禁直接进入 applied，批准后须转化为新 owner 单");
        }
        if (cr.validationReport && (cr.validationReport.fundingPool !== "none" || cr.validationReport.estimatedCalls !== 0)) {
            addErr("rfc_budget_forbidden", "validationReport", "agent_scope_rfc 执行费用必须为 0 且 fundingPool=none");
        }
    }

    // 严禁伪造 approved / applied
    if (cr.status === "approved" || cr.status === "applied") {
        if (cr.approval.decision !== "approved" && cr.approval.decision !== "auto_approved") {
            addErr("forged_approval_status", "approval.decision", `状态为 ${cr.status} 但 approval.decision=${cr.approval.decision}`);
        }
        if (!cr.validationReport || !cr.validationReport.computedBySystem) {
            addErr("missing_system_validation", "validationReport", `状态为 ${cr.status} 必须具有系统计算的 validationReport`);
        } else {
            if (!cr.validationReport.acyclic || !cr.validationReport.tierMonotonicityOk || cr.validationReport.pathConflicts.length > 0 || !cr.validationReport.budgetAvailable) {
                addErr("failed_validation_approved", "validationReport", "校验未通过的请求禁止标记为 approved 或 applied");
            }
        }
        if (cr.approval.boundTopologyRevision !== cr.baseTopologyRevision || cr.approval.boundPayloadDigest !== cr.payloadDigest) {
            addErr("unbound_decision", "approval", "审批决定未绑定匹配的 baseTopologyRevision 与 payloadDigest");
        }
    }

    return errors;
}
