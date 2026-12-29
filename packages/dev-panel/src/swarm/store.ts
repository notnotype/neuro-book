import {Database} from "bun:sqlite";
import {randomBytes} from "node:crypto";
import {closeSync, existsSync, fsyncSync, mkdirSync, openSync, realpathSync, renameSync, writeSync} from "node:fs";
import {dirname, resolve} from "node:path";
import {
    applyChangeRequest,
    decideChangeRequest,
    invalidateStaleMergeTickets,
    submitChangeRequest,
    validateChangeRequest,
    type ReducerResult,
    type SubmitChangeInput,
} from "./change-reducer.js";
import {
    attemptCostAndPool,
    computeLedgerSummary,
    evaluateGateA,
    GateBLeaseManager,
    makeAttemptKey,
    type AttemptKind,
    type BudgetAttemptRecord,
    type GateAHysteresisState,
} from "./dual-gate.js";
import {
    SWARM_SCHEMA_VERSIONS,
    type BudgetPoolName,
    type HostTelemetrySnapshot,
    type MergeTicket,
    type NodeExecutionStatus,
    type NodeIntegrationStatus,
    type NodeLiveState,
    type OwnerCommandIntent,
    type OwnerCommandRecord,
    type QuotaSnapshot,
    type SwarmBudgetPolicy,
    type SwarmChangeRequest,
    type SwarmStateSnapshot,
    type SwarmTopology,
    type VisualCapture,
    type VisualEvidence,
} from "./types.js";
import {computePolicyDigest, stableSha256, validateSwarmBundle} from "./validator.js";

/**
 * 裁定 2 & 裁定 5：本机 SQLite 账本与命令收件箱（单写者 L0 持有，4400 HTTP 仅允许插入收件行与读只读投影）。
 * 存储严格隔离在 `<isolatedCheckout>/.local/agent/works/<workId>/swarm/swarm.sqlite`，绝不触碰主工作区与 `.agents/works/`。
 */

export type SwarmStorePaths = {
    dir: string;
    dbPath: string;
    statePath: string;
};

/** 解析并校验隔离工作区内的 swarm 运行目录，严禁落入主工作区或 `.agents/works/` 追踪树。 */
export function resolveIsolatedSwarmPaths(options: {
    checkoutRoot: string;
    workId: string;
    mainRoot?: string | null;
}): SwarmStorePaths {
    if (!/^[a-z0-9][a-z0-9-]{1,80}$/u.test(options.workId)) {
        throw new Error(`非法 workId：${options.workId}`);
    }
    const resolvedCheckout = existsSync(options.checkoutRoot) ? realpathSync(options.checkoutRoot) : resolve(options.checkoutRoot);
    if (options.mainRoot) {
        const resolvedMain = existsSync(options.mainRoot) ? realpathSync(options.mainRoot) : resolve(options.mainRoot);
        if (resolvedCheckout === resolvedMain) {
            throw new Error(`严禁在主工作区（${resolvedMain}）写入蜂群运行账本，请指定隔离总装 checkout`);
        }
    }
    const dir = resolve(resolvedCheckout, ".local", "agent", "works", options.workId, "swarm");
    return {
        dir,
        dbPath: resolve(dir, "swarm.sqlite"),
        statePath: resolve(dir, "state.json"),
    };
}

export type InitRunOptions = {
    topology: SwarmTopology;
    policy: SwarmBudgetPolicy;
    runId?: string;
    integrationHeadSha?: string | null;
    historicalImport?: {spentCalls: number; sourceNote: string; importedAt: string} | null;
    /** 可选只读待命种子快照：首次从待命配置导入账本时一并带入已登记的变更请求、审计意见与差异清单。 */
    seedState?: SwarmStateSnapshot | null;
    telemetry?: HostTelemetrySnapshot;
    quotas?: QuotaSnapshot[];
    nowIso?: string;
};

export type InitRunResult = {
    created: boolean;
    runId: string;
    state: SwarmStateSnapshot;
};

export type EnqueueCommandInput = {
    runId: string;
    commandId: string;
    source: OwnerCommandRecord["source"];
    targetNodeId: string | null;
    targetEntityId?: string | null;
    targetRevision?: number | null;
    targetDigest?: string | null;
    intent: OwnerCommandIntent;
    message: string;
    nowIso?: string;
};

export type EnqueueCommandResult =
    | {ok: true; httpStatus: 202; idempotentReplay: boolean; command: OwnerCommandRecord}
    | {ok: false; httpStatus: 400 | 404 | 409; code: string; message: string};

export class SwarmStore {
    readonly paths: SwarmStorePaths;
    private readonly db: Database;
    readonly gateB: GateBLeaseManager | null = null;
    private hysteresis: GateAHysteresisState = {currentCap: 4, recoverySinceMs: null};
    private latestTelemetry: HostTelemetrySnapshot;
    private latestQuotas: QuotaSnapshot[] = [];

    constructor(paths: SwarmStorePaths) {
        this.paths = paths;
        mkdirSync(paths.dir, {recursive: true});
        this.db = new Database(paths.dbPath, {create: true});
        this.db.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA foreign_keys = ON;");
        this.initSchema();
        this.latestTelemetry = {
            sampledAt: new Date().toISOString(),
            stale: true,
            cpuCores: 1,
            totalMemoryGiB: 1,
            availableMemoryGiB: 0,
            swapTotalGiB: 0,
            swapUsedGiB: 0,
            swapGrowthMiBPerMin: 0,
            load1m: 0,
            load5m: 0,
            load15m: 0,
            limitingGate: "staleTelemetry",
        };
    }

    close(): void {
        this.db.close();
    }

    private initSchema(): void {
        this.db.exec(`
            CREATE TABLE IF NOT EXISTS runs (
                run_id TEXT PRIMARY KEY,
                swarm_id TEXT NOT NULL,
                lifecycle_phase TEXT NOT NULL,
                topology_json TEXT NOT NULL,
                policy_json TEXT NOT NULL,
                policy_digest TEXT NOT NULL,
                integration_head_sha TEXT,
                core_version INTEGER NOT NULL DEFAULT 0,
                state_revision INTEGER NOT NULL DEFAULT 0,
                historical_spent INTEGER NOT NULL DEFAULT 0,
                historical_note TEXT,
                historical_imported_at TEXT,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS node_runtime (
                run_id TEXT NOT NULL,
                node_id TEXT NOT NULL,
                execution_status TEXT NOT NULL,
                integration_status TEXT NOT NULL,
                active_seats INTEGER NOT NULL DEFAULT 0,
                reflection_round INTEGER NOT NULL DEFAULT 0,
                runtime_kind TEXT NOT NULL DEFAULT 'none',
                branch TEXT,
                workspace TEXT,
                ref_id TEXT,
                attempt INTEGER,
                last_heartbeat_at TEXT,
                stalled_since TEXT,
                visual_json TEXT,
                PRIMARY KEY (run_id, node_id),
                FOREIGN KEY (run_id) REFERENCES runs(run_id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS budget_attempts (
                attempt_key TEXT PRIMARY KEY,
                run_id TEXT NOT NULL,
                node_id TEXT NOT NULL,
                slice_id TEXT NOT NULL,
                attempt INTEGER NOT NULL,
                team_id TEXT,
                pool TEXT NOT NULL,
                is_audit INTEGER NOT NULL DEFAULT 0,
                cost INTEGER NOT NULL,
                status TEXT NOT NULL,
                kind TEXT NOT NULL,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                reason TEXT,
                FOREIGN KEY (run_id) REFERENCES runs(run_id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS change_requests (
                request_id TEXT PRIMARY KEY,
                run_id TEXT NOT NULL,
                kind TEXT NOT NULL,
                status TEXT NOT NULL,
                base_topology_revision INTEGER NOT NULL,
                payload_digest TEXT NOT NULL,
                request_json TEXT NOT NULL,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                FOREIGN KEY (run_id) REFERENCES runs(run_id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS owner_commands (
                run_id TEXT NOT NULL,
                command_id TEXT NOT NULL,
                payload_digest TEXT NOT NULL,
                received_at TEXT NOT NULL,
                source TEXT NOT NULL,
                target_node_id TEXT,
                target_entity_id TEXT,
                target_revision INTEGER,
                target_digest TEXT,
                intent TEXT NOT NULL,
                message TEXT NOT NULL,
                status TEXT NOT NULL,
                handled_at TEXT,
                reason TEXT,
                seq INTEGER NOT NULL,
                PRIMARY KEY (run_id, command_id),
                FOREIGN KEY (run_id) REFERENCES runs(run_id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS merge_tickets (
                ticket_id TEXT PRIMARY KEY,
                run_id TEXT NOT NULL,
                node_id TEXT NOT NULL,
                slice_id TEXT,
                integration_base_sha TEXT NOT NULL,
                source_head_sha TEXT NOT NULL,
                candidate_sha TEXT,
                core_version INTEGER NOT NULL,
                topology_revision INTEGER NOT NULL,
                queued_at TEXT NOT NULL,
                priority TEXT NOT NULL,
                gate1_status TEXT NOT NULL,
                ticket_state TEXT NOT NULL,
                attempts INTEGER NOT NULL DEFAULT 0,
                invalidated_reason TEXT,
                FOREIGN KEY (run_id) REFERENCES runs(run_id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS audit_events (
                event_id INTEGER PRIMARY KEY AUTOINCREMENT,
                run_id TEXT NOT NULL,
                at TEXT NOT NULL,
                level TEXT NOT NULL,
                category TEXT NOT NULL,
                node_id TEXT,
                message TEXT NOT NULL,
                FOREIGN KEY (run_id) REFERENCES runs(run_id) ON DELETE CASCADE
            );
        `);
    }

    /** 幂等初始化或恢复同一 swarmId 的唯一活动 Run（重复调用同一句启动只返回一个活动 Run，绝不重复扣款）。 */
    initOrResumeRun(options: InitRunOptions): InitRunResult {
        const check = validateSwarmBundle(options.topology, options.policy);
        if (!check.ok) {
            throw new Error(`准入校验失败：${check.errors.map((e) => `[${e.code}] ${e.message}`).join("；")}`);
        }
        const nowIso = options.nowIso ?? new Date().toISOString();
        if (options.telemetry) this.latestTelemetry = options.telemetry;
        if (options.quotas) this.latestQuotas = options.quotas;

        const existing = this.db
            .query<{run_id: string}, [string]>("SELECT run_id FROM runs WHERE swarm_id = ? AND lifecycle_phase NOT IN ('completed', 'aborted') ORDER BY created_at DESC LIMIT 1")
            .get(options.topology.swarmId);

        if (existing) {
            const state = this.projectStateSnapshot(existing.run_id, nowIso);
            return {created: false, runId: existing.run_id, state};
        }

        const runId = options.runId ?? `run-${options.topology.swarmId}-${nowIso.replace(/[-:TZ.]/gu, "").slice(0, 14)}`;
        const policyDigest = computePolicyDigest(options.policy);

        const tx = this.db.transaction(() => {
            this.db.run(
                `INSERT INTO runs (
                    run_id, swarm_id, lifecycle_phase, topology_json, policy_json, policy_digest,
                    integration_head_sha, core_version, state_revision,
                    historical_spent, historical_note, historical_imported_at, created_at, updated_at
                ) VALUES (?, ?, 'standby', ?, ?, ?, ?, 0, 1, ?, ?, ?, ?, ?)`,
                [
                    runId,
                    options.topology.swarmId,
                    JSON.stringify(options.topology),
                    JSON.stringify(options.policy),
                    policyDigest,
                    options.integrationHeadSha ?? null,
                    options.historicalImport?.spentCalls ?? 0,
                    options.historicalImport?.sourceNote ?? null,
                    options.historicalImport?.importedAt ?? null,
                    nowIso,
                    nowIso,
                ],
            );

            const seedNodeById = new Map((options.seedState?.nodes ?? []).map((n) => [n.nodeId, n]));
            for (const node of options.topology.nodes) {
                const seedNode = seedNodeById.get(node.id);
                const slices = options.topology.handoffSlices.filter((s) => s.nodeId === node.id);
                const readyAudit = slices.some((s) => s.disposition === "ready_for_audit" && s.state === "delivered");
                const execStatus: NodeExecutionStatus = seedNode?.executionStatus ?? node.initialStatus ?? "standby";
                const integrationStatus: NodeIntegrationStatus = seedNode?.integrationStatus ?? (node.deliverableKind === "tooling"
                    ? "tooling_only"
                    : readyAudit
                        ? "ready_for_audit"
                        : node.dependsOn.length > 0
                            ? "blocked_by_deps"
                            : "not_queued");
                const primarySlice = slices.find((s) => s.state !== "integrated" && s.state !== "released") ?? null;
                const visual: VisualEvidence | null = seedNode?.visualEvidence
                    ? {
                        ...seedNode.visualEvidence,
                        references: node.readOnlyRefs,
                    }
                    : (node.acceptance.visualCompareRequired || node.readOnlyRefs.length > 0
                        ? {
                            references: node.readOnlyRefs,
                            latestCaptures: [],
                            labEmbed: null,
                            auditVerdict: {
                                status: "pending",
                                vetoActive: false,
                                auditorRef: null,
                                candidateSha: primarySlice?.knownHeadSha ?? null,
                                reviewedAt: null,
                                comment: null,
                                defectCount: 0,
                            },
                            gapList: [],
                        }
                        : null);

                this.db.run(
                    `INSERT INTO node_runtime (
                        run_id, node_id, execution_status, integration_status, active_seats, reflection_round,
                        runtime_kind, branch, workspace, ref_id, attempt, last_heartbeat_at, stalled_since, visual_json
                    ) VALUES (?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, NULL, ?)`,
                    [
                        runId,
                        node.id,
                        execStatus,
                        integrationStatus,
                        seedNode?.reflectionRound ?? 0,
                        seedNode?.executionRef.runtime ?? (primarySlice ? "external" : "none"),
                        seedNode?.executionRef.branch ?? primarySlice?.branch ?? null,
                        seedNode?.executionRef.workspace ?? primarySlice?.worktreeName ?? null,
                        seedNode?.executionRef.refId ?? primarySlice?.dispatchId ?? null,
                        seedNode?.executionRef.attempt ?? primarySlice?.attempt ?? null,
                        seedNode?.lastHeartbeatAt ?? primarySlice?.lastEvidenceAt ?? null,
                        visual ? JSON.stringify(visual) : null,
                    ],
                );
            }

            // 同步导入待命种子中的已登记变更请求（保留原 requestId / baseTopologyRevision / payloadDigest 以便审批验签）
            for (const cr of options.seedState?.changeRequests ?? []) {
                const seededRequest = buildSeededChangeRequest(options.topology, cr);
                this.db.run(
                    `INSERT OR IGNORE INTO change_requests (
                        request_id, run_id, kind, status, base_topology_revision, payload_digest, request_json, created_at, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                    [
                        cr.requestId,
                        runId,
                        cr.kind,
                        cr.status,
                        cr.baseTopologyRevision,
                        cr.payloadDigest,
                        JSON.stringify(seededRequest),
                        cr.submittedAt,
                        cr.submittedAt,
                    ],
                );
            }

            this.appendEventInternal(runId, nowIso, "info", "lifecycle", null, `初始化蜂群 Run ${runId}（standby 待命态，topology rev ${options.topology.topologyRevision}）`);
        });
        tx();

        this.hysteresis = {
            currentCap: Math.min(options.policy.concurrency.maxLaunchBatchSize, options.policy.concurrency.maxParallelAgents),
            recoverySinceMs: null,
        };
        const state = this.projectStateSnapshot(runId, nowIso);
        return {created: true, runId, state};
    }

    getActiveRunId(swarmId?: string): string | null {
        const row = swarmId
            ? this.db.query<{run_id: string}, [string]>("SELECT run_id FROM runs WHERE swarm_id = ? ORDER BY created_at DESC LIMIT 1").get(swarmId)
            : this.db.query<{run_id: string}, []>("SELECT run_id FROM runs ORDER BY created_at DESC LIMIT 1").get();
        return row?.run_id ?? null;
    }

    /** 只读取出当前 Run 的拓扑、预算策略与完整变更请求详情（供 4400 状态端点与 UI 展示）。 */
    getRunContext(runId: string): {
        topology: SwarmTopology;
        policy: SwarmBudgetPolicy;
        changeRequests: SwarmChangeRequest[];
    } {
        const run = this.loadRunRow(runId);
        return {
            topology: JSON.parse(run.topology_json) as SwarmTopology,
            policy: JSON.parse(run.policy_json) as SwarmBudgetPolicy,
            changeRequests: this.listChangeRequests(runId),
        };
    }

    /** 纯只读列出各节点在账本中登记的 `latestCaptures`（不递增 state_revision，不落盘）。 */
    listNodeVisualCaptures(runId: string): Map<string, VisualCapture[]> {
        const rows = this.db
            .query<{node_id: string; visual_json: string | null}, [string]>("SELECT node_id, visual_json FROM node_runtime WHERE run_id = ?")
            .all(runId);
        const out = new Map<string, VisualCapture[]>();
        for (const row of rows) {
            if (!row.visual_json) continue;
            const visual = JSON.parse(row.visual_json) as VisualEvidence;
            if (visual.latestCaptures.length > 0) out.set(row.node_id, visual.latestCaptures);
        }
        return out;
    }

    /** 256 席次账务：按 `(runId, nodeId, sliceId, attempt)` 幂等预留一笔有成本尝试，防止重复启动双扣。 */
    reserveAttempt(input: {
        runId: string;
        nodeId: string;
        sliceId: string;
        attempt: number;
        teamId: string | null;
        kind: AttemptKind;
        overridePool?: BudgetPoolName;
        nowIso?: string;
    }): {ok: true; idempotentReplay: boolean; record: BudgetAttemptRecord} | {ok: false; code: "insufficient_budget"; message: string} {
        const nowIso = input.nowIso ?? new Date().toISOString();
        const attemptKey = makeAttemptKey(input.runId, input.nodeId, input.sliceId, input.attempt);
        const existing = this.db.query<Record<string, unknown>, [string]>("SELECT * FROM budget_attempts WHERE attempt_key = ?").get(attemptKey);
        if (existing) {
            return {ok: true, idempotentReplay: true, record: rowToAttempt(existing)};
        }

        const run = this.loadRunRow(input.runId);
        const policy = JSON.parse(run.policy_json) as SwarmBudgetPolicy;
        const topology = JSON.parse(run.topology_json) as SwarmTopology;
        const attempts = this.listAttempts(input.runId);
        const summary = computeLedgerSummary(policy, topology.organization.auditGroup.subBudget.allocatedCalls, run.historical_spent, attempts);
        const {cost, pool, isAudit} = attemptCostAndPool(input.kind, input.overridePool);

        if (cost > 0 && summary.pools[pool].available < cost) {
            return {
                ok: false,
                code: "insufficient_budget",
                message: `预算池 ${pool} 余量不足（available=${summary.pools[pool].available}，需要 ${cost}）`,
            };
        }

        const record: BudgetAttemptRecord = {
            attemptKey,
            runId: input.runId,
            nodeId: input.nodeId,
            sliceId: input.sliceId,
            attempt: input.attempt,
            teamId: input.teamId,
            pool,
            isAudit,
            cost,
            status: cost === 0 ? "spent" : "reserved",
            kind: input.kind,
            createdAt: nowIso,
            updatedAt: nowIso,
        };
        this.db.run(
            `INSERT INTO budget_attempts (
                attempt_key, run_id, node_id, slice_id, attempt, team_id, pool, is_audit, cost, status, kind, created_at, updated_at, reason
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
            [
                record.attemptKey,
                record.runId,
                record.nodeId,
                record.sliceId,
                record.attempt,
                record.teamId,
                record.pool,
                record.isAudit ? 1 : 0,
                record.cost,
                record.status,
                record.kind,
                record.createdAt,
                record.updatedAt,
            ],
        );
        return {ok: true, idempotentReplay: false, record};
    }

    commitAttempt(runId: string, nodeId: string, sliceId: string, attempt: number, nowIso = new Date().toISOString()): boolean {
        const key = makeAttemptKey(runId, nodeId, sliceId, attempt);
        const res = this.db.run("UPDATE budget_attempts SET status = 'spent', updated_at = ? WHERE attempt_key = ? AND status = 'reserved'", [nowIso, key]);
        return res.changes > 0;
    }

    /** 仅当明确未开始运行前释放预留；已进入 spent 的尝试不回退。 */
    releaseAttempt(runId: string, nodeId: string, sliceId: string, attempt: number, reason: string, nowIso = new Date().toISOString()): boolean {
        const key = makeAttemptKey(runId, nodeId, sliceId, attempt);
        const res = this.db.run("UPDATE budget_attempts SET status = 'released', updated_at = ?, reason = ? WHERE attempt_key = ? AND status = 'reserved'", [nowIso, reason, key]);
        return res.changes > 0;
    }

    /** 裁定 5：幂等命令收件箱写入（供 4400 POST /api/swarm/:workId/command 直接调用，持久化后即回 202）。 */
    enqueueCommand(input: EnqueueCommandInput): EnqueueCommandResult {
        const nowIso = input.nowIso ?? new Date().toISOString();
        const runRow = this.db.query<{run_id: string; topology_json: string}, [string]>("SELECT run_id, topology_json FROM runs WHERE run_id = ?").get(input.runId);
        if (!runRow) {
            return {ok: false, httpStatus: 404, code: "run_not_found", message: `找不到 Run：${input.runId}`};
        }
        if (!input.commandId.trim() || !input.message.trim()) {
            return {ok: false, httpStatus: 400, code: "invalid_command", message: "commandId 与 message 不能为空"};
        }

        const digest = stableSha256({
            source: input.source,
            targetNodeId: input.targetNodeId,
            targetEntityId: input.targetEntityId ?? null,
            targetRevision: input.targetRevision ?? null,
            targetDigest: input.targetDigest ?? null,
            intent: input.intent,
            message: input.message,
        });

        // 幂等检查：同 (runId, commandId) 同内容回原回执，不同内容回 409
        const existing = this.db
            .query<Record<string, unknown>, [string, string]>("SELECT * FROM owner_commands WHERE run_id = ? AND command_id = ?")
            .get(input.runId, input.commandId);
        if (existing) {
            if (existing.payload_digest !== digest) {
                return {
                    ok: false,
                    httpStatus: 409,
                    code: "command_conflict",
                    message: `commandId ${input.commandId} 已存在但载荷不同，拒绝覆盖`,
                };
            }
            return {ok: true, httpStatus: 202, idempotentReplay: true, command: rowToCommand(existing)};
        }

        // 若是审批/拒绝变更请求，入队前立即核对目标实体版本与摘要，过期直接回 409
        if (input.intent === "approve_change" || input.intent === "reject_change") {
            if (!input.targetEntityId) {
                return {ok: false, httpStatus: 400, code: "missing_target_entity", message: `${input.intent} 必须指定 targetEntityId（requestId）`};
            }
            const crRow = this.db
                .query<{base_topology_revision: number; payload_digest: string; status: string}, [string, string]>(
                    "SELECT base_topology_revision, payload_digest, status FROM change_requests WHERE run_id = ? AND request_id = ?",
                )
                .get(input.runId, input.targetEntityId);
            if (!crRow) {
                return {ok: false, httpStatus: 404, code: "change_request_not_found", message: `找不到变更请求：${input.targetEntityId}`};
            }
            const topology = JSON.parse(runRow.topology_json) as SwarmTopology;
            if (input.targetRevision !== undefined && input.targetRevision !== null && (input.targetRevision !== crRow.base_topology_revision || input.targetRevision !== topology.topologyRevision)) {
                return {ok: false, httpStatus: 409, code: "stale_target", message: `审批目标版本已过期（提交 ${input.targetRevision}，当前 ${topology.topologyRevision}）`};
            }
            if (input.targetDigest && input.targetDigest !== crRow.payload_digest) {
                return {ok: false, httpStatus: 409, code: "stale_target", message: "审批目标 payloadDigest 不匹配，请求内容已变更"};
            }
        }

        const maxSeqRow = this.db.query<{max_seq: number | null}, [string]>("SELECT MAX(seq) AS max_seq FROM owner_commands WHERE run_id = ?").get(input.runId);
        const nextSeq = (maxSeqRow?.max_seq ?? 0) + 1;

        this.db.run(
            `INSERT INTO owner_commands (
                run_id, command_id, payload_digest, received_at, source, target_node_id, target_entity_id,
                target_revision, target_digest, intent, message, status, handled_at, reason, seq
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'accepted', NULL, NULL, ?)`,
            [
                input.runId,
                input.commandId,
                digest,
                nowIso,
                input.source,
                input.targetNodeId,
                input.targetEntityId ?? null,
                input.targetRevision ?? null,
                input.targetDigest ?? null,
                input.intent,
                input.message,
                nextSeq,
            ],
        );
        this.appendEventInternal(input.runId, nowIso, "info", "owner_command", input.targetNodeId, `收件 ${input.intent} (${input.commandId})：${input.message.slice(0, 80)}`);

        const inserted = this.db
            .query<Record<string, unknown>, [string, string]>("SELECT * FROM owner_commands WHERE run_id = ? AND command_id = ?")
            .get(input.runId, input.commandId)!;
        return {ok: true, httpStatus: 202, idempotentReplay: false, command: rowToCommand(inserted)};
    }

    /**
     * 消费待处理命令：
     * - 严格把 `pause` / `cancel` 排在其它动作前优先执行；
     * - 若收件队列中存在序号更新的 `pause`，所有序号较早的 `resume` 自动标为 `stale`，绝不允许晚到/旧的 `resume` 越过更新的 `pause`。
     */
    consumePendingCommands(runId: string, nowIso = new Date().toISOString()): OwnerCommandRecord[] {
        const pendingRows = this.db
            .query<Record<string, unknown>, [string]>("SELECT * FROM owner_commands WHERE run_id = ? AND status = 'accepted' ORDER BY seq ASC")
            .all(runId);
        if (pendingRows.length === 0) return [];

        const latestPauseSeqByScope = new Map<string, number>();
        for (const row of pendingRows) {
            if (row.intent === "pause") {
                const scope = (row.target_node_id as string | null) ?? "__GLOBAL__";
                latestPauseSeqByScope.set(scope, Math.max(latestPauseSeqByScope.get(scope) ?? 0, Number(row.seq)));
            }
        }

        // 排序：pause / cancel 绝对优先，其次按原始 seq 升序
        const prioritized = [...pendingRows].sort((a, b) => {
            const pa = a.intent === "pause" || a.intent === "cancel" ? 0 : 1;
            const pb = b.intent === "pause" || b.intent === "cancel" ? 0 : 1;
            return (pa - pb) || (Number(a.seq) - Number(b.seq));
        });

        const handled: OwnerCommandRecord[] = [];
        const tx = this.db.transaction(() => {
            for (const row of prioritized) {
                const cmd = rowToCommand(row);
                const seq = Number(row.seq);
                const scope = cmd.targetNodeId ?? "__GLOBAL__";

                if (cmd.intent === "resume") {
                    const newerGlobalPause = latestPauseSeqByScope.get("__GLOBAL__") ?? 0;
                    const newerNodePause = latestPauseSeqByScope.get(scope) ?? 0;
                    if (Math.max(newerGlobalPause, newerNodePause) > seq) {
                        this.markCommandStatus(runId, cmd.commandId, "stale", nowIso, "被更新的 pause 指令取代，禁止越过暂停");
                        handled.push({...cmd, status: "stale", handledAt: nowIso, reason: "被更新的 pause 指令取代，禁止越过暂停"});
                        continue;
                    }
                    if (cmd.targetNodeId === null) {
                        this.db.run("UPDATE runs SET lifecycle_phase = 'running', updated_at = ? WHERE run_id = ? AND lifecycle_phase = 'paused'", [nowIso, runId]);
                    } else {
                        this.db.run("UPDATE node_runtime SET execution_status = 'standby' WHERE run_id = ? AND node_id = ? AND execution_status = 'paused'", [runId, cmd.targetNodeId]);
                    }
                    this.markCommandStatus(runId, cmd.commandId, "applied", nowIso, "已恢复执行");
                    handled.push({...cmd, status: "applied", handledAt: nowIso, reason: "已恢复执行"});
                    continue;
                }

                if (cmd.intent === "pause") {
                    if (cmd.targetNodeId === null) {
                        this.db.run("UPDATE runs SET lifecycle_phase = 'paused', updated_at = ? WHERE run_id = ?", [nowIso, runId]);
                    } else {
                        this.db.run("UPDATE node_runtime SET execution_status = 'paused' WHERE run_id = ? AND node_id = ?", [runId, cmd.targetNodeId]);
                    }
                    this.markCommandStatus(runId, cmd.commandId, "applied", nowIso, "已优先暂停目标范围");
                    handled.push({...cmd, status: "applied", handledAt: nowIso, reason: "已优先暂停目标范围"});
                    continue;
                }

                this.markCommandStatus(runId, cmd.commandId, "routed", nowIso, "已路由至 L0 协调器处理");
                handled.push({...cmd, status: "routed", handledAt: nowIso, reason: "已路由至 L0 协调器处理"});
            }
        });
        tx();
        return handled;
    }

    private markCommandStatus(runId: string, commandId: string, status: OwnerCommandRecord["status"], handledAt: string, reason: string): void {
        this.db.run(
            "UPDATE owner_commands SET status = ?, handled_at = ?, reason = ? WHERE run_id = ? AND command_id = ?",
            [status, handledAt, reason, runId, commandId],
        );
    }

    /** 变更请求全流程持久化包装：submit -> validate -> decide -> apply（带事务与旧 Merge 票自动失效）。 */
    submitAndStoreChange(runId: string, input: SubmitChangeInput): ReducerResult<SwarmChangeRequest> {
        const run = this.loadRunRow(runId);
        const topology = JSON.parse(run.topology_json) as SwarmTopology;
        const res = submitChangeRequest(topology, input);
        if (!res.ok) return res;
        this.db.run(
            `INSERT INTO change_requests (request_id, run_id, kind, status, base_topology_revision, payload_digest, request_json, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                res.value.requestId,
                runId,
                res.value.kind,
                res.value.status,
                res.value.baseTopologyRevision,
                res.value.payloadDigest,
                JSON.stringify(res.value),
                input.nowIso,
                input.nowIso,
            ],
        );
        return res;
    }

    validateStoredChange(runId: string, requestId: string, nowIso = new Date().toISOString()): ReducerResult<SwarmChangeRequest> {
        const run = this.loadRunRow(runId);
        const topology = JSON.parse(run.topology_json) as SwarmTopology;
        const policy = JSON.parse(run.policy_json) as SwarmBudgetPolicy;
        const cr = this.loadChangeRequest(runId, requestId);
        const attempts = this.listAttempts(runId);
        const summary = computeLedgerSummary(policy, topology.organization.auditGroup.subBudget.allocatedCalls, run.historical_spent, attempts);
        const activeRows = this.db
            .query<{node_id: string}, [string]>("SELECT node_id FROM node_runtime WHERE run_id = ? AND execution_status IN ('running', 'reflecting', 'auditing', 'completed')")
            .all(runId);
        const res = validateChangeRequest({
            request: cr,
            topology,
            policy,
            poolAvailable: {
                mainline: summary.pools.mainline.available,
                rework: summary.pools.rework.available,
                dynamicReserve: summary.pools.dynamicReserve.available,
            },
            runningOrCompletedNodeIds: new Set(activeRows.map((r) => r.node_id)),
            nowIso,
        });
        if (!res.ok) return res;
        this.saveChangeRequest(runId, res.value, nowIso);
        return res;
    }

    decideStoredChange(options: {
        runId: string;
        requestId: string;
        expectedTopologyRevision: number;
        expectedPayloadDigest: string;
        decision: "approve" | "reject" | "defer";
        actorId: string;
        actorRole: "owner" | "l0" | "audit";
        note?: string;
        nowIso?: string;
    }): ReducerResult<SwarmChangeRequest> {
        const nowIso = options.nowIso ?? new Date().toISOString();
        const run = this.loadRunRow(options.runId);
        const topology = JSON.parse(run.topology_json) as SwarmTopology;
        const cr = this.loadChangeRequest(options.runId, options.requestId);
        const res = decideChangeRequest({
            request: cr,
            currentTopologyRevision: topology.topologyRevision,
            expectedTopologyRevision: options.expectedTopologyRevision,
            expectedPayloadDigest: options.expectedPayloadDigest,
            decision: options.decision,
            actorId: options.actorId,
            actorRole: options.actorRole,
            note: options.note,
            nowIso,
        });
        if (!res.ok) return res;
        this.saveChangeRequest(options.runId, res.value, nowIso);
        return res;
    }

    applyStoredChange(runId: string, requestId: string, nowIso = new Date().toISOString()): ReducerResult<{topology: SwarmTopology; request: SwarmChangeRequest; invalidatedTickets: string[]}> {
        const run = this.loadRunRow(runId);
        const topology = JSON.parse(run.topology_json) as SwarmTopology;
        const policy = JSON.parse(run.policy_json) as SwarmBudgetPolicy;
        const cr = this.loadChangeRequest(runId, requestId);

        const res = applyChangeRequest({request: cr, topology, policy, nowIso});
        if (!res.ok) return res;

        const nextCoreVersion = cr.kind === "owner_core" ? run.core_version + 1 : run.core_version;
        const existingTickets = this.listMergeTickets(runId);
        const inv = invalidateStaleMergeTickets({
            queue: existingTickets,
            currentIntegrationHeadSha: run.integration_head_sha ?? "0000000",
            currentCoreVersion: nextCoreVersion,
            currentTopologyRevision: res.value.topology.topologyRevision,
            reason: `变更请求 ${requestId} (${cr.kind}) 推进至 topology rev ${res.value.topology.topologyRevision} / core v${nextCoreVersion}`,
        });

        const tx = this.db.transaction(() => {
            this.db.run(
                "UPDATE runs SET topology_json = ?, core_version = ?, updated_at = ? WHERE run_id = ?",
                [JSON.stringify(res.value.topology), nextCoreVersion, nowIso, runId],
            );
            this.saveChangeRequest(runId, res.value.request, nowIso);

            // 为新增动态节点补建 node_runtime 行
            for (const added of res.value.request.kind !== "agent_scope_rfc" ? (res.value.request.topologyPatch?.addNodes ?? []) : []) {
                this.db.run(
                    `INSERT INTO node_runtime (run_id, node_id, execution_status, integration_status, active_seats, reflection_round, runtime_kind, visual_json)
                     VALUES (?, ?, 'standby', ?, 0, 0, 'none', NULL)`,
                    [runId, added.id, added.dependsOn.length > 0 ? "blocked_by_deps" : "not_queued"],
                );
            }
            for (const t of inv.queue) {
                this.db.run(
                    "UPDATE merge_tickets SET ticket_state = ?, invalidated_reason = ? WHERE ticket_id = ?",
                    [t.ticketState, t.invalidatedReason ?? null, t.ticketId],
                );
            }
            this.appendEventInternal(runId, nowIso, "info", "change_request", null, `已应用 ${requestId}，拓扑升至 rev ${res.value.topology.topologyRevision}，失效旧票 ${inv.invalidatedTicketIds.length} 张`);
        });
        tx();

        return {ok: true, value: {topology: res.value.topology, request: res.value.request, invalidatedTickets: inv.invalidatedTicketIds}};
    }

    enqueueMergeTicket(runId: string, ticket: MergeTicket): void {
        this.db.run(
            `INSERT INTO merge_tickets (
                ticket_id, run_id, node_id, slice_id, integration_base_sha, source_head_sha, candidate_sha,
                core_version, topology_revision, queued_at, priority, gate1_status, ticket_state, attempts, invalidated_reason
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                ticket.ticketId,
                runId,
                ticket.nodeId,
                ticket.sliceId,
                ticket.integrationBaseSha,
                ticket.sourceHeadSha,
                ticket.candidateSha,
                ticket.coreVersion,
                ticket.topologyRevision,
                ticket.queuedAt,
                ticket.priority,
                ticket.gate1Status,
                ticket.ticketState,
                ticket.attempts,
                ticket.invalidatedReason ?? null,
            ],
        );
    }

    /** 登记单节点的实拍截图，返回给 4400 `/api/swarm/:workId/capture/:captureId` 读取。 */
    recordVisualCapture(runId: string, nodeId: string, capture: VisualCapture): void {
        const row = this.db.query<{visual_json: string | null}, [string, string]>("SELECT visual_json FROM node_runtime WHERE run_id = ? AND node_id = ?").get(runId, nodeId);
        if (!row) throw new Error(`找不到节点：${nodeId}`);
        const visual: VisualEvidence = row.visual_json
            ? JSON.parse(row.visual_json) as VisualEvidence
            : {
                references: [],
                latestCaptures: [],
                labEmbed: null,
                auditVerdict: {status: "pending", vetoActive: false, defectCount: 0},
                gapList: [],
            };
        visual.latestCaptures = [...visual.latestCaptures.filter((c) => c.captureId !== capture.captureId), capture];
        this.db.run("UPDATE node_runtime SET visual_json = ? WHERE run_id = ? AND node_id = ?", [JSON.stringify(visual), runId, nodeId]);
    }

    updateTelemetry(telemetry: HostTelemetrySnapshot, quotas: QuotaSnapshot[]): void {
        this.latestTelemetry = telemetry;
        this.latestQuotas = quotas;
    }

    /**
     * 从 SQLite 账本投影完整的只读 `state.json` 快照，并以同目录 `tmp + fsync + rename` 原子落盘。
     * 所有合计数均由账本现算，绝不手填。
     */
    projectStateSnapshot(runId: string, nowIso = new Date().toISOString(), gateB?: GateBLeaseManager): SwarmStateSnapshot {
        const run = this.loadRunRow(runId);
        const topology = JSON.parse(run.topology_json) as SwarmTopology;
        const policy = JSON.parse(run.policy_json) as SwarmBudgetPolicy;
        const attempts = this.listAttempts(runId);
        const summary = computeLedgerSummary(policy, topology.organization.auditGroup.subBudget.allocatedCalls, run.historical_spent, attempts);
        const runtimeRows = this.db.query<Record<string, unknown>, [string]>("SELECT * FROM node_runtime WHERE run_id = ?").all(runId);
        const runtimeByNode = new Map(runtimeRows.map((r) => [String(r.node_id), r]));
        const tickets = this.listMergeTickets(runId);
        const commands = this.listOwnerCommands(runId);
        const crs = this.listChangeRequests(runId);
        const events = this.listRecentEvents(runId, 200);

        // 统计各节点已消耗与预留尝试数
        const spentByNode = new Map<string, number>();
        const reservedByNode = new Map<string, number>();
        for (const a of attempts) {
            if (a.cost === 0 || a.status === "released") continue;
            if (a.status === "spent") spentByNode.set(a.nodeId, (spentByNode.get(a.nodeId) ?? 0) + a.cost);
            if (a.status === "reserved") reservedByNode.set(a.nodeId, (reservedByNode.get(a.nodeId) ?? 0) + a.cost);
        }

        const mergedNodeIds = tickets.filter((t) => t.ticketState === "merged").map((t) => t.nodeId);
        const mergedSet = new Set(mergedNodeIds);

        let activeAgents = 0;
        let standbyCount = 0;
        let pausedCount = 0;
        let needsOwnerCount = 0;
        let externalObserved = 0;
        let greenCount = 0;
        let yellowCount = 0;
        let redCount = 0;
        let activeVetoCount = 0;

        const nodes: NodeLiveState[] = topology.nodes.map((node) => {
            const rt = runtimeByNode.get(node.id);
            const execStatus = (rt?.execution_status as NodeExecutionStatus | undefined) ?? "standby";
            const intStatus = (rt?.integration_status as NodeIntegrationStatus | undefined) ?? "not_queued";
            const activeSeats = Number(rt?.active_seats ?? 0);
            activeAgents += activeSeats;
            if (execStatus === "standby") standbyCount += 1;
            if (execStatus === "paused") pausedCount += 1;
            if (execStatus === "needs_owner") needsOwnerCount += 1;
            if (execStatus === "external_running") externalObserved += 1;

            const blockedReasons: NodeLiveState["blockedReasons"] = [];
            for (const dep of node.dependsOn) {
                if (!mergedSet.has(dep)) {
                    blockedReasons.push({kind: "dependency", detail: `等待前置节点 ${dep} 合入总装分支`});
                }
            }
            for (const slice of topology.handoffSlices) {
                if (slice.nodeId === node.id && slice.disposition === "awaiting_owner_decision") {
                    blockedReasons.push({kind: "owner_decision", detail: `${slice.sliceId}：${slice.note}`});
                }
                if (slice.nodeId === node.id && slice.disposition === "freeze_overlap") {
                    blockedReasons.push({kind: "overlap_freeze", detail: `${slice.sliceId}：存在相交路径冻结待拆解`});
                }
            }

            const visual = rt?.visual_json ? (JSON.parse(String(rt.visual_json)) as VisualEvidence) : null;
            if (visual) {
                // 始终从拓扑完整投影全部 readOnlyRefs（不再漏图）
                visual.references = node.readOnlyRefs;
                if (visual.auditVerdict.status === "pass") greenCount += 1;
                else if (visual.auditVerdict.status === "warn") yellowCount += 1;
                else if (visual.auditVerdict.status === "reject") redCount += 1;
                if (visual.auditVerdict.vetoActive) activeVetoCount += 1;
            }

            return {
                nodeId: node.id,
                title: node.title,
                parentTeamId: node.parentTeamId,
                tier: node.tier,
                wave: node.wave,
                kind: node.kind,
                deliverableKind: node.deliverableKind,
                executionStatus: execStatus,
                integrationStatus: intStatus,
                canonicalDependsOn: [...node.dependsOn],
                blockedReasons,
                activeSeats,
                callsSpent: spentByNode.get(node.id) ?? 0,
                callsReserved: reservedByNode.get(node.id) ?? 0,
                reflectionRound: Number(rt?.reflection_round ?? 0),
                maxReflectionRounds: node.maxReflectionRounds,
                executionRef: {
                    runtime: ((rt?.runtime_kind as NodeLiveState["executionRef"]["runtime"]) ?? "none"),
                    branch: (rt?.branch as string | null) ?? null,
                    workspace: (rt?.workspace as string | null) ?? null,
                    refId: (rt?.ref_id as string | null) ?? null,
                    attempt: rt?.attempt !== null && rt?.attempt !== undefined ? Number(rt.attempt) : null,
                },
                lastHeartbeatAt: (rt?.last_heartbeat_at as string | null) ?? null,
                stalledSince: (rt?.stalled_since as string | null) ?? null,
                visualEvidence: visual,
            };
        });

        const gateAEval = evaluateGateA({
            policy,
            telemetry: this.latestTelemetry,
            quotas: this.latestQuotas,
            occupancy: {
                active: activeAgents,
                starting: 0,
                externalObserved,
                systemReservedUnused: policy.concurrency.reservedSystemSeats.l0Chief + policy.concurrency.reservedSystemSeats.auditMin,
            },
            previous: this.hysteresis,
            nowMs: Date.parse(nowIso) || Date.now(),
        });
        this.hysteresis = gateAEval.nextHysteresis;

        const teams = topology.organization.l1DomainTeams.map((team) => {
            const teamNodes = nodes.filter((n) => n.parentTeamId === team.teamId);
            const teamSpent = teamNodes.reduce((acc, n) => acc + n.callsSpent, 0);
            const teamReserved = teamNodes.reduce((acc, n) => acc + n.callsReserved, 0);
            const teamActive = teamNodes.reduce((acc, n) => acc + n.activeSeats, 0);
            const hasRunning = teamNodes.some((n) => n.executionStatus === "running" || n.executionStatus === "reflecting" || n.executionStatus === "external_running");
            const allDone = teamNodes.length > 0 && teamNodes.every((n) => n.executionStatus === "completed" || n.integrationStatus === "merged");
            return {
                teamId: team.teamId,
                name: team.name,
                tier: team.tier,
                status: (allDone ? "completed" : hasRunning ? "active" : "standby") as "standby" | "active" | "blocked" | "completed" | "paused",
                allocatedCalls: team.subBudget.allocatedCalls,
                spentCalls: teamSpent,
                reservedCalls: teamReserved,
                activeAgents: teamActive,
                nodeIds: teamNodes.map((n) => n.nodeId),
            };
        });

        const nextRevision = run.state_revision + 1;
        this.db.run("UPDATE runs SET state_revision = ?, updated_at = ? WHERE run_id = ?", [nextRevision, nowIso, runId]);

        const permits = gateB
            ? gateB.snapshot(this.latestTelemetry.availableMemoryGiB)
            : {
                buildTypecheck: {
                    inUse: 0,
                    suspectCount: 0,
                    limit: policy.gateBHeavyPermits.buildTypecheckPermits.defaultPermits,
                    leases: [],
                },
                browserPreview: {
                    inUse: 0,
                    suspectCount: 0,
                    limit: policy.gateBHeavyPermits.browserPreviewPermits.defaultPermits,
                    leases: [],
                },
            };

        const snapshot: SwarmStateSnapshot = {
            schemaVersion: SWARM_SCHEMA_VERSIONS.state,
            swarmId: topology.swarmId,
            runId,
            title: topology.title,
            projectName: topology.project.name,
            topologyRevision: topology.topologyRevision,
            policyDigest: run.policy_digest,
            stateRevision: nextRevision,
            updatedAt: nowIso,
            lifecyclePhase: run.lifecycle_phase as SwarmStateSnapshot["lifecyclePhase"],
            integrationBranch: {
                name: topology.integrationBranch,
                worktreeName: topology.integrationWorktreeName ?? null,
                headSha: run.integration_head_sha,
                coreVersion: run.core_version,
                mergedNodeIds: [...new Set(mergedNodeIds)],
                mergeQueue: tickets,
            },
            cockpit: {
                agents: {
                    active: activeAgents,
                    starting: 0,
                    externalObserved,
                    systemReservedUnused: policy.concurrency.reservedSystemSeats.l0Chief + policy.concurrency.reservedSystemSeats.auditMin,
                    availableForNewDispatch: gateAEval.availableForNewDispatch,
                    effectiveCap: gateAEval.effectiveCap,
                    hardCap: policy.concurrency.maxParallelAgents,
                    standby: standbyCount,
                    paused: pausedCount,
                    needsOwner: needsOwnerCount,
                },
                budget: {
                    ...summary,
                    historicalImport: run.historical_spent > 0
                        ? {
                            spentCalls: run.historical_spent,
                            sourceNote: run.historical_note ?? "历史快照导入",
                            importedAt: run.historical_imported_at ?? run.created_at,
                        }
                        : null,
                },
                hostTelemetry: {
                    ...this.latestTelemetry,
                    limitingGate: gateAEval.limitingGate,
                },
                permits,
                quotas: this.latestQuotas,
                auditSummary: {greenCount, yellowCount, redCount, activeVetoCount},
            },
            teams,
            nodes,
            notifications: topology.notifications ?? [],
            handoffSlices: topology.handoffSlices,
            changeRequests: crs.map((cr) => ({
                requestId: cr.requestId,
                kind: cr.kind,
                title: cr.title,
                status: cr.status,
                baseTopologyRevision: cr.baseTopologyRevision,
                payloadDigest: cr.payloadDigest,
                submittedAt: cr.submittedAt,
                submittedBy: cr.submittedBy.actorId,
                requiresOwnerAction: cr.kind === "agent_scope_rfc" && cr.status === "pending_owner",
                ownerDecisionCard: cr.kind === "agent_scope_rfc" ? cr.scopeRfcDetail.ownerDecisionCard : null,
            })),
            ownerCommands: commands,
            recentEvents: events,
        };

        atomicWriteJson(this.paths.statePath, snapshot);
        return snapshot;
    }

    private loadRunRow(runId: string): {
        run_id: string;
        swarm_id: string;
        lifecycle_phase: string;
        topology_json: string;
        policy_json: string;
        policy_digest: string;
        integration_head_sha: string | null;
        core_version: number;
        state_revision: number;
        historical_spent: number;
        historical_note: string | null;
        historical_imported_at: string | null;
        created_at: string;
    } {
        const row = this.db.query<Record<string, unknown>, [string]>("SELECT * FROM runs WHERE run_id = ?").get(runId);
        if (!row) throw new Error(`找不到 Run：${runId}`);
        return row as ReturnType<SwarmStore["loadRunRow"]>;
    }

    private loadChangeRequest(runId: string, requestId: string): SwarmChangeRequest {
        const row = this.db.query<{request_json: string}, [string, string]>("SELECT request_json FROM change_requests WHERE run_id = ? AND request_id = ?").get(runId, requestId);
        if (!row) throw new Error(`找不到变更请求：${requestId}`);
        return JSON.parse(row.request_json) as SwarmChangeRequest;
    }

    private saveChangeRequest(runId: string, cr: SwarmChangeRequest, nowIso: string): void {
        this.db.run(
            "UPDATE change_requests SET status = ?, base_topology_revision = ?, request_json = ?, updated_at = ? WHERE run_id = ? AND request_id = ?",
            [cr.status, cr.baseTopologyRevision, JSON.stringify(cr), nowIso, runId, cr.requestId],
        );
    }

    private listAttempts(runId: string): BudgetAttemptRecord[] {
        return this.db.query<Record<string, unknown>, [string]>("SELECT * FROM budget_attempts WHERE run_id = ?").all(runId).map(rowToAttempt);
    }

    private listMergeTickets(runId: string): MergeTicket[] {
        return this.db.query<Record<string, unknown>, [string]>("SELECT * FROM merge_tickets WHERE run_id = ? ORDER BY queued_at ASC").all(runId).map((r) => ({
            ticketId: String(r.ticket_id),
            nodeId: String(r.node_id),
            sliceId: (r.slice_id as string | null) ?? null,
            integrationBaseSha: String(r.integration_base_sha),
            sourceHeadSha: String(r.source_head_sha),
            candidateSha: (r.candidate_sha as string | null) ?? null,
            coreVersion: Number(r.core_version),
            topologyRevision: Number(r.topology_revision),
            queuedAt: String(r.queued_at),
            priority: r.priority as MergeTicket["priority"],
            gate1Status: r.gate1_status as MergeTicket["gate1Status"],
            ticketState: r.ticket_state as MergeTicket["ticketState"],
            attempts: Number(r.attempts),
            invalidatedReason: (r.invalidated_reason as string | null) ?? null,
        }));
    }

    private listOwnerCommands(runId: string): OwnerCommandRecord[] {
        return this.db.query<Record<string, unknown>, [string]>("SELECT * FROM owner_commands WHERE run_id = ? ORDER BY seq DESC LIMIT 100").all(runId).map(rowToCommand);
    }

    private listChangeRequests(runId: string): SwarmChangeRequest[] {
        return this.db.query<{request_json: string}, [string]>("SELECT request_json FROM change_requests WHERE run_id = ? ORDER BY created_at DESC").all(runId).map((r) => JSON.parse(r.request_json) as SwarmChangeRequest);
    }

    private listRecentEvents(runId: string, limit: number): SwarmStateSnapshot["recentEvents"] {
        return this.db
            .query<Record<string, unknown>, [string, number]>("SELECT * FROM audit_events WHERE run_id = ? ORDER BY event_id DESC LIMIT ?")
            .all(runId, limit)
            .reverse()
            .map((r) => ({
                eventId: Number(r.event_id),
                at: String(r.at),
                level: r.level as "info" | "warn" | "error",
                category: r.category as SwarmStateSnapshot["recentEvents"][number]["category"],
                nodeId: (r.node_id as string | null) ?? null,
                message: String(r.message),
            }));
    }

    private appendEventInternal(runId: string, at: string, level: "info" | "warn" | "error", category: string, nodeId: string | null, message: string): void {
        this.db.run("INSERT INTO audit_events (run_id, at, level, category, node_id, message) VALUES (?, ?, ?, ?, ?, ?)", [runId, at, level, category, nodeId, message]);
    }
}

/** 同目录 tmp + fsync + rename 原子写入 JSON，防止 4400 读到半截文件。 */
export function atomicWriteJson(targetPath: string, data: unknown): void {
    const dir = dirname(targetPath);
    mkdirSync(dir, {recursive: true});
    const tmpPath = resolve(dir, `.state.tmp.${process.pid}.${randomBytes(4).toString("hex")}`);
    const payload = `${JSON.stringify(data, null, 2)}\n`;
    const fd = openSync(tmpPath, "w", 0o644);
    try {
        writeSync(fd, payload, null, "utf8");
        fsyncSync(fd);
    } finally {
        closeSync(fd);
    }
    renameSync(tmpPath, targetPath);
}

function rowToAttempt(row: Record<string, unknown>): BudgetAttemptRecord {
    return {
        attemptKey: String(row.attempt_key),
        runId: String(row.run_id),
        nodeId: String(row.node_id),
        sliceId: String(row.slice_id),
        attempt: Number(row.attempt),
        teamId: (row.team_id as string | null) ?? null,
        pool: row.pool as BudgetPoolName,
        isAudit: Number(row.is_audit) === 1,
        cost: Number(row.cost) as 0 | 1,
        status: row.status as BudgetAttemptRecord["status"],
        kind: row.kind as AttemptKind,
        createdAt: String(row.created_at),
        updatedAt: String(row.updated_at),
        reason: (row.reason as string | undefined) ?? undefined,
    };
}

function buildSeededChangeRequest(
    topology: SwarmTopology,
    summary: SwarmStateSnapshot["changeRequests"][number],
): SwarmChangeRequest {
    const common = {
        schemaVersion: SWARM_SCHEMA_VERSIONS.changeRequest,
        requestId: summary.requestId,
        swarmId: topology.swarmId,
        baseTopologyRevision: summary.baseTopologyRevision,
        payloadDigest: summary.payloadDigest,
        submittedAt: summary.submittedAt,
        submittedBy: {
            actorType: summary.kind === "owner_feature" || summary.kind === "owner_core" ? "owner" as const : "l1" as const,
            actorId: summary.submittedBy,
            authenticatedChannel: summary.kind === "owner_feature" || summary.kind === "owner_core"
                ? "nbdev-swarm-inbox" as const
                : "orca-run-mailbox" as const,
        },
        title: summary.title,
        description: summary.title,
        approval: {
            requiredApprover: summary.kind === "agent_primitive_request"
                ? "audit-and-l0" as const
                : summary.kind === "agent_scope_rfc"
                    ? "owner" as const
                    : "owner-channel" as const,
            decision: "pending" as const,
            decidedBy: null,
            decidedAt: null,
            boundTopologyRevision: null,
            boundPayloadDigest: null,
            note: null,
        },
        validationReport: null,
        auditLog: [{
            at: summary.submittedAt,
            actor: summary.submittedBy,
            action: "seed_import",
            fromStatus: null,
            toStatus: summary.status,
            detail: "自待命配置快照导入既有变更请求",
        }],
    };
    if (summary.kind === "agent_scope_rfc") {
        return {
            ...common,
            kind: "agent_scope_rfc",
            status: (summary.status as Extract<SwarmChangeRequest, {kind: "agent_scope_rfc"}>["status"]) ?? "pending_owner",
            topologyPatch: null,
            scopeRfcDetail: {
                hardGateBlocked: true,
                budgetBurnForbidden: true,
                ownerDecisionCard: summary.ownerDecisionCard ?? {
                    problem: summary.title,
                    proposedScope: summary.title,
                    estimatedCalls: 0,
                    riskSummary: "待 Owner 审阅决定",
                    recommendedOption: "approve",
                    options: [
                        {id: "approve", label: "批准转化"},
                        {id: "defer", label: "暂缓入候选池"},
                        {id: "reject", label: "拒绝"},
                    ],
                },
            },
        };
    }
    if (summary.kind === "owner_core") {
        return {
            ...common,
            kind: "owner_core",
            status: (summary.status as Extract<SwarmChangeRequest, {kind: "owner_core"}>["status"]) ?? "submitted",
            ownerCoreDetail: {
                targetTier: 0,
                backwardCompatible: true,
                mergeTrainPriority: "urgent",
                broadcastToActiveTeams: true,
            },
            topologyPatch: null,
        };
    }
    if (summary.kind === "owner_feature") {
        return {
            ...common,
            kind: "owner_feature",
            status: (summary.status as Extract<SwarmChangeRequest, {kind: "owner_feature"}>["status"]) ?? "submitted",
            topologyPatch: null,
        };
    }
    return {
        ...common,
        kind: "agent_primitive_request",
        status: (summary.status as Extract<SwarmChangeRequest, {kind: "agent_primitive_request"}>["status"]) ?? "submitted",
        primitiveRequestDetail: {
            requestingNodeId: summary.submittedBy,
            targetPackage: "packages/nb-ui",
            requestedPrimitive: summary.title,
            localFallbackStrategy: "沿用局部样式兜底，等待 Tier 0 补件广播",
            nonBlockingConfirmed: true,
            deduplication: {
                auditDecision: "pending",
                affectedTeamIds: [summary.submittedBy],
            },
        },
        topologyPatch: null,
    };
}

function rowToCommand(row: Record<string, unknown>): OwnerCommandRecord {
    return {
        commandId: String(row.command_id),
        runId: String(row.run_id),
        receivedAt: String(row.received_at),
        source: row.source as OwnerCommandRecord["source"],
        targetNodeId: (row.target_node_id as string | null) ?? null,
        targetEntityId: (row.target_entity_id as string | null) ?? null,
        targetRevision: row.target_revision !== null && row.target_revision !== undefined ? Number(row.target_revision) : null,
        targetDigest: (row.target_digest as string | null) ?? null,
        intent: row.intent as OwnerCommandIntent,
        message: String(row.message),
        status: row.status as OwnerCommandRecord["status"],
        handledAt: (row.handled_at as string | null) ?? null,
        reason: (row.reason as string | null) ?? null,
    };
}
