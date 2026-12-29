import {existsSync, readFileSync} from "node:fs";
import {resolve} from "node:path";
import {NbdevError} from "../core/errors.js";
import {locateRepository} from "../core/repo.js";
import {
    resolveIsolatedSwarmPaths,
    sampleHostTelemetry,
    sampleOrcaQuotas,
    SwarmStore,
    validateSwarmBundle,
    type SwarmBudgetPolicy,
    type SwarmStateSnapshot,
    type SwarmTopology,
} from "../swarm/index.js";
import {requireValue, stringValue, type CommandSpec} from "./common.js";

/**
 * `nbdev swarm` 子命令集（全部只在隔离目录读取或落盘 `.local/agent/works/<W>/swarm/`，绝不触碰主工作区 Git）。
 */

export const SWARM_USAGE = `  swarm validate --dir <配置目录> [--root <仓库根>]
  swarm init --work <workId> --config-dir <配置目录> --checkout <隔离工作区路径> [--integration-sha <sha>]
  swarm status --work <workId> --checkout <隔离工作区路径> [--no-quota-probe]`;

function readJsonFile<T>(filePath: string, label: string): T {
    if (!existsSync(filePath)) {
        throw new NbdevError("target_missing", `找不到${label}：${filePath}`, {details: {path: filePath}});
    }
    try {
        return JSON.parse(readFileSync(filePath, "utf8")) as T;
    } catch (error) {
        throw new NbdevError("invalid_record", `${label} JSON 解析失败：${filePath}`, {
            details: {path: filePath},
            cause: error,
        });
    }
}

function loadSwarmConfigDir(configDir: string): {
    topology: SwarmTopology;
    policy: SwarmBudgetPolicy;
    state: SwarmStateSnapshot | null;
} {
    const absDir = resolve(configDir);
    const topology = readJsonFile<SwarmTopology>(resolve(absDir, "topology.json"), "topology.json");
    const policy = readJsonFile<SwarmBudgetPolicy>(resolve(absDir, "budget-policy.json"), "budget-policy.json");
    const statePath = resolve(absDir, "state.json");
    const state = existsSync(statePath) ? readJsonFile<SwarmStateSnapshot>(statePath, "state.json") : null;
    return {topology, policy, state};
}

export const SWARM_COMMANDS: Record<string, CommandSpec> = {
    "swarm validate": {
        schema: "nbdev.swarm-validate/v1",
        positionals: [],
        options: {
            dir: {type: "string"},
            root: {type: "string"},
            "skip-ref-check": {type: "boolean"},
        },
        async run({io, values}) {
            const dir = resolve(io.cwd, requireValue(values, "dir"));
            const repoRoot = stringValue(values, "root") ? resolve(io.cwd, stringValue(values, "root")!) : io.cwd;
            const {topology, policy, state} = loadSwarmConfigDir(dir);
            const result = validateSwarmBundle(topology, policy, state, {
                repoRoot,
                checkRefExistence: values["skip-ref-check"] !== true,
            });

            const readySlices = topology.handoffSlices
                .filter((s) => s.disposition === "ready_for_audit" && s.state === "delivered")
                .map((s) => `${s.sliceId}(${s.nodeId} @ ${s.knownHeadSha ?? "unknown"})`);
            const blockedSlices = topology.handoffSlices
                .filter((s) => s.disposition === "freeze_overlap" || s.disposition === "awaiting_owner_decision" || s.disposition === "split_required")
                .map((s) => `${s.sliceId}[${s.disposition}]`);

            const human = [
                result.ok
                    ? `校验通过：${topology.swarmId}（${result.summary.teamCount} 战队 + 审计团，${result.summary.nodeCount} 节点，${result.summary.dependencyEdgeCount} 条规范依赖，三池 ${result.summary.allocatedPools?.mainline}/${result.summary.allocatedPools?.rework}/${result.summary.allocatedPools?.dynamicReserve}）`
                    : `校验失败：${result.errors.length} 项错误，${result.warnings.length} 项警告`,
                ...result.errors.map((e) => `  [ERROR ${e.code}] ${e.path}: ${e.message}`),
                ...result.warnings.map((w) => `  [WARN ${w.code}] ${w.path}: ${w.message}`),
                ...(readySlices.length > 0 ? [`可立即独立审计候选：${readySlices.join("、")}`] : []),
                ...(blockedSlices.length > 0 ? [`待决/锁定切片：${blockedSlices.join("、")}`] : []),
            ];

            return {
                schema: "nbdev.swarm-validate/v1",
                data: {
                    ...result,
                    swarmId: topology.swarmId,
                    readyForAuditSlices: readySlices,
                    lockedOrPendingSlices: blockedSlices,
                },
                warnings: result.warnings.map((w) => ({code: w.code, message: `${w.path}: ${w.message}`})),
                error: result.ok
                    ? null
                    : new NbdevError("invalid_record", `蜂群配置校验未通过（${result.errors.length} 项错误）`, {
                        details: {errors: result.errors},
                    }),
                human,
            };
        },
    },
    "swarm init": {
        schema: "nbdev.swarm-init/v1",
        positionals: [],
        options: {
            work: {type: "string"},
            "config-dir": {type: "string"},
            checkout: {type: "string"},
            "integration-sha": {type: "string"},
            "no-quota-probe": {type: "boolean"},
        },
        async run({io, values}) {
            const workId = requireValue(values, "work");
            const configDir = resolve(io.cwd, requireValue(values, "config-dir"));
            const checkoutRoot = resolve(io.cwd, requireValue(values, "checkout"));
            let mainRoot: string | null = null;
            try {
                mainRoot = (await locateRepository(io.cwd)).mainRoot;
            } catch {
                mainRoot = null;
            }

            const {topology, policy, state: seedState} = loadSwarmConfigDir(configDir);
            const validation = validateSwarmBundle(topology, policy);
            if (!validation.ok) {
                throw new NbdevError("invalid_record", `初始化拒绝：配置校验失败（${validation.errors.length} 项错误）`, {
                    details: {errors: validation.errors},
                });
            }

            const paths = resolveIsolatedSwarmPaths({checkoutRoot, workId, mainRoot});
            const telemetry = await sampleHostTelemetry();
            const quotaProbe = values["no-quota-probe"] === true || policy.modelRouting.quotaSource !== "orca-account-api"
                ? {quotas: seedState?.cockpit.quotas ?? [], warning: null}
                : await sampleOrcaQuotas();

            const store = new SwarmStore(paths);
            try {
                const init = store.initOrResumeRun({
                    topology,
                    policy,
                    integrationHeadSha: stringValue(values, "integration-sha") ?? seedState?.integrationBranch.headSha ?? null,
                    historicalImport: seedState?.cockpit.budget.historicalImport ?? null,
                    seedState,
                    telemetry,
                    quotas: quotaProbe.quotas,
                });
                return {
                    schema: "nbdev.swarm-init/v1",
                    data: {
                        created: init.created,
                        runId: init.runId,
                        dbPath: paths.dbPath,
                        statePath: paths.statePath,
                        stateRevision: init.state.stateRevision,
                        lifecyclePhase: init.state.lifecyclePhase,
                    },
                    warnings: quotaProbe.warning ? [{code: "quota_probe_unavailable", message: quotaProbe.warning}] : [],
                    error: null,
                    human: [
                        init.created ? `已初始化唯一活动 Run：${init.runId}` : `已幂等恢复既有活动 Run：${init.runId}`,
                        `隔离账本：${paths.dbPath}`,
                        `只读投影：${paths.statePath}（rev ${init.state.stateRevision}，phase=${init.state.lifecyclePhase}）`,
                    ],
                };
            } finally {
                store.close();
            }
        },
    },
    "swarm status": {
        schema: "nbdev.swarm-status/v1",
        positionals: [],
        options: {
            work: {type: "string"},
            checkout: {type: "string"},
            "no-quota-probe": {type: "boolean"},
        },
        async run({io, values}) {
            const workId = requireValue(values, "work");
            const checkoutRoot = resolve(io.cwd, requireValue(values, "checkout"));
            let mainRoot: string | null = null;
            try {
                mainRoot = (await locateRepository(io.cwd)).mainRoot;
            } catch {
                mainRoot = null;
            }
            const paths = resolveIsolatedSwarmPaths({checkoutRoot, workId, mainRoot});
            if (!existsSync(paths.dbPath)) {
                throw new NbdevError("run_not_found", `尚未在该隔离工作区初始化蜂群账本：${paths.dbPath}`, {details: {dbPath: paths.dbPath}});
            }

            const store = new SwarmStore(paths, {readonly: true});
            try {
                const runId = store.getActiveRunId();
                if (!runId) {
                    throw new NbdevError("run_not_found", "账本中无可用活动 Run");
                }
                const telemetry = await sampleHostTelemetry();
                const quotaProbe = values["no-quota-probe"] === true ? {quotas: [], warning: null} : await sampleOrcaQuotas();
                const snapshot = store.readStateSnapshot(runId, {
                    telemetry,
                    quotas: quotaProbe.quotas,
                });

                const readyAudit = snapshot.nodes.filter((n) => n.integrationStatus === "ready_for_audit").map((n) => n.nodeId);
                return {
                    schema: "nbdev.swarm-status/v1",
                    data: snapshot,
                    warnings: quotaProbe.warning ? [{code: "quota_probe_unavailable", message: quotaProbe.warning}] : [],
                    error: null,
                    human: [
                        `Run ${snapshot.runId}（${snapshot.lifecyclePhase}，rev ${snapshot.stateRevision}，topology rev ${snapshot.topologyRevision}）`,
                        `并发：active=${snapshot.cockpit.agents.active} / effectiveCap=${snapshot.cockpit.agents.effectiveCap} / hardCap=${snapshot.cockpit.agents.hardCap}（可新派 ${snapshot.cockpit.agents.availableForNewDispatch}，限流闸=${snapshot.cockpit.hostTelemetry.limitingGate}）`,
                        `预算：已用 ${snapshot.cockpit.budget.spentCalls} / 预留 ${snapshot.cockpit.budget.reservedCalls} / 剩余 ${snapshot.cockpit.budget.availableCalls}（总额 ${snapshot.cockpit.budget.totalCalls}）`,
                        `宿主：可用内存 ${snapshot.cockpit.hostTelemetry.availableMemoryGiB} GiB，load1m ${snapshot.cockpit.hostTelemetry.load1m}，Swap ${snapshot.cockpit.hostTelemetry.swapUsedGiB}/${snapshot.cockpit.hostTelemetry.swapTotalGiB} GiB`,
                        ...(readyAudit.length > 0 ? [`就绪待独立审计：${readyAudit.join("、")}`] : []),
                    ],
                };
            } finally {
                store.close();
            }
        },
    },
};
