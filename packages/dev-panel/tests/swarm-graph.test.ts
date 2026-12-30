import {describe, expect, test} from "bun:test";
import type {NodeLiveState} from "../src/swarm/types.js";
import type {SwarmApiStateData} from "../src/web/host/swarm.js";
import {
    buildSwarmLiveGraph,
    computeGraphFocusSets,
    formatAgentRunnerLabel,
    type SwarmGraphLayout,
} from "../src/web/host/swarm-graph.js";
import type {LiveAgent, NowData, OverviewWork, RecordedValue} from "../src/web/host/types.js";

/**
 * 活态蜂群四层裂变图谱纯函数引擎单测：
 * 硬性验证 4 组夹具（忙碌 8 代理 + 编排外、全员空闲 0 代理、Orca 断开、高压 20 代理）及单项目编排全景（+N 待命折叠/展开）：
 * 1) 任意节点与专家团分组框包围盒 0 重叠；
 * 2) 全部 SVG 贝塞尔路径坐标有限、无 NaN、无断线；
 * 3) 三态诚实语义（断开态禁流光且标快照、空闲态诚实展示 0 在动）。
 */

const NOW_MS = Date.parse("2026-12-29T16:00:00Z");

const rec = <T extends string>(value: T | null): RecordedValue<T> => ({
    value,
    origin: value === null ? "unset" : "recorded",
});

const WORKS: OverviewWork[] = [
    {
        workId: "w00076-ui-fidelity-and-ux-overhaul",
        title: "UI 1:1 还原与全站交互体验大修",
        status: rec("active"),
        goal: rec("全站界面高保真还原"),
        updated: rec("2026-12-29"),
        source: "master",
        branch: null,
        checkoutKey: null,
        executionRule: null,
        uncommitted: false,
        taskCounts: {planned: 2, active: 5, done: 4, shelved: 0, unset: 0, invalid: 0},
        waiting: 2,
        hasSwarm: true,
        activeLeases: [],
        tasks: [
            {taskId: "t05-workbench-shell-slot-slimming", title: "工作流三形态与壳层席位", status: rec("active"), updated: rec("2026-12-29"), currentState: null, source: "master", uncommitted: false, waiting: 1, artifactCount: 1, leaseCount: 1},
            {taskId: "t08-fidelity-chapter-story-and-now", title: "设定页 RPG 档案卡回归", status: rec("active"), updated: rec("2026-12-29"), currentState: null, source: "master", uncommitted: false, waiting: 0, artifactCount: 0, leaseCount: 1},
            {taskId: "t15-replace-segmented-control", title: "设置与外观停用分段条", status: rec("active"), updated: rec("2026-12-29"), currentState: null, source: "master", uncommitted: false, waiting: 0, artifactCount: 0, leaseCount: 1},
        ],
    },
    {
        workId: "w00074-external-agent-sessions",
        title: "外部 Agent 并入统一选模",
        status: rec("active"),
        goal: rec("外接 CLI Agent 融合"),
        updated: rec("2026-12-29"),
        source: "master",
        branch: null,
        checkoutKey: null,
        executionRule: null,
        uncommitted: false,
        taskCounts: {planned: 0, active: 1, done: 2, shelved: 0, unset: 0, invalid: 0},
        waiting: 0,
        activeLeases: [],
        tasks: [],
    },
    {
        workId: "w00022-dev-panel",
        title: "开发者项目面板 nbdev",
        status: rec("active"),
        goal: rec("评审板与实时监工台"),
        updated: rec("2026-12-29"),
        source: "master",
        branch: null,
        checkoutKey: null,
        executionRule: null,
        uncommitted: false,
        taskCounts: {planned: 0, active: 2, done: 30, shelved: 0, unset: 0, invalid: 0},
        waiting: 0,
        activeLeases: [],
        tasks: [],
    },
];

function makeLiveAgent(id: string, patch: Partial<LiveAgent> = {}): LiveAgent {
    return {
        sessionId: id,
        agentType: "antigravity",
        title: `代理任务 ${id}`,
        state: "working",
        action: `在改 View-${id}.vue`,
        startedAt: "2026-12-29T15:48:00Z",
        updatedAt: "2026-12-29T15:59:45Z",
        checkoutRoot: `/repo/.worktree/${id}`,
        branch: `notnotype/${id}`,
        quietMinutes: 0,
        runningMinutes: 12,
        rule: "task-number",
        workId: "w00076-ui-fidelity-and-ux-overhaul",
        taskId: "t05-workbench-shell-slot-slimming",
        swarmWorkId: null,
        nodeId: null,
        checkoutKey: id,
        ...patch,
    };
}

function makeSwarmFixture(): SwarmApiStateData {
    const mkNode = (nodeId: string, parentTeamId: string, overrides: Partial<NodeLiveState> = {}): NodeLiveState => ({
        nodeId,
        title: `节点 ${nodeId}`,
        parentTeamId,
        tier: 1,
        wave: "Wave-B",
        kind: "domain",
        deliverableKind: "product",
        executionStatus: "standby",
        integrationStatus: "not_queued",
        canonicalDependsOn: [],
        blockedReasons: [],
        activeSeats: 0,
        callsSpent: 0,
        callsReserved: 0,
        reflectionRound: 0,
        maxReflectionRounds: 3,
        executionRef: {runtime: "none", branch: null, workspace: null, refId: null, attempt: null},
        visualEvidence: null,
        ...overrides,
    });

    const nodes: NodeLiveState[] = [
        mkNode("S0-Core", "T0-base", {tier: 0}),
        mkNode("S1-Writing", "T1-writing", {
            executionStatus: "external_running",
            canonicalDependsOn: ["S0-Core"],
            visualEvidence: {
                references: [{kind: "task", label: "t08", path: ".agents/works/w00076-ui-fidelity-and-ux-overhaul/tasks/t08-fidelity-chapter-story-and-now/README.md"}],
                latestCaptures: [{
                    captureId: "s1-shot-1",
                    label: "写作景 2×",
                    theme: "light",
                    viewport: "desktop",
                    width: 2880,
                    height: 1800,
                    dpr: 2,
                    commitSha: "6b38ee7b",
                    scene: "scene-light",
                    capturedAt: "2026-12-29T15:30:00Z",
                    round: 1,
                }],
                labEmbed: null,
                auditVerdict: {status: "pending", vetoActive: false, defectCount: 0},
                gapList: [],
            },
        }),
        mkNode("S2-Canon", "T1-writing", {
            blockedReasons: [{kind: "owner_decision", detail: "日历天数自定义范围待拍板"}],
            canonicalDependsOn: ["S0-Core"],
        }),
        mkNode("S3-Plot", "T1-writing", {canonicalDependsOn: ["S0-Core"]}),
        mkNode("S4-Workflow", "T2-workflow", {
            executionStatus: "external_running",
            integrationStatus: "ready_for_audit",
            visualEvidence: {
                references: [{kind: "task", label: "t05", path: ".agents/works/w00076-ui-fidelity-and-ux-overhaul/tasks/t05-workbench-shell-slot-slimming/README.md"}],
                latestCaptures: [{
                    captureId: "s4-shot-1",
                    label: "工作流 R2 2×",
                    theme: "light",
                    viewport: "desktop",
                    width: 2880,
                    height: 1800,
                    dpr: 2,
                    commitSha: "608243db",
                    scene: "agents-light",
                    capturedAt: "2026-12-29T15:40:00Z",
                    round: 1,
                }],
                labEmbed: null,
                auditVerdict: {status: "pending", vetoActive: false, defectCount: 0},
                gapList: [],
            },
        }),
        mkNode("S6-Search", "T3-explore", {canonicalDependsOn: ["S0-Core"]}),
        mkNode("S7-Tracks", "T3-explore", {canonicalDependsOn: ["S6-Search"]}),
    ];

    return {
        workId: "w00076-ui-fidelity-and-ux-overhaul",
        source: "standby-config",
        isolatedWritable: true,
        isolatedCheckoutKey: "w76-iso",
        artifactBase: "http://127.0.0.1:4401/a/test",
        snapshot: {
            schemaVersion: "swarm.state/v1",
            runId: "run-w76",
            swarmId: "w76-swarm",
            title: "w00076 UI 还原蜂群",
            projectName: "neuro-book",
            topologyRevision: 2,
            stateRevision: 3,
            policyDigest: "sha256:" + "0".repeat(64),
            updatedAt: "2026-12-29T15:50:00Z",
            lifecyclePhase: "running",
            integrationBranch: {
                name: "integration/w76",
                worktreeName: null,
                headSha: "36c824ee55",
                coreVersion: 1,
                mergedNodeIds: [],
                mergeQueue: [],
            },
            cockpit: {
                agents: {active: 2, standby: 4, externalObserved: 2, completed: 0, needsOwner: 1, effectiveCap: 6, hardCap: 32},
                budget: {
                    totalCalls: 256,
                    spentCalls: 14,
                    reservedCalls: 0,
                    availableCalls: 242,
                    historicalImport: null,
                    pools: {
                        mainline: {allocated: 179, spent: 14, reserved: 0, available: 165},
                        rework: {allocated: 51, spent: 0, reserved: 0, available: 51},
                        dynamicReserve: {allocated: 26, spent: 0, reserved: 0, available: 26},
                    },
                    auditBudget: {allocated: 14, spent: 0, reserved: 0, available: 14},
                },
                hostTelemetry: {
                    sampledAt: "2026-12-29T15:50:00Z",
                    cpuCores: 8,
                    totalMemoryGiB: 15,
                    availableMemoryGiB: 7,
                    swapTotalGiB: 23,
                    swapUsedGiB: 4,
                    swapGrowthMiBPerMin: 0,
                    load1m: 2.1,
                    limitingGate: "none",
                },
                permits: {buildTypecheck: {inUse: 0, limit: 1}, browserPreview: {inUse: 0, limit: 1}},
                quotas: [],
            } as unknown as SwarmApiStateData["snapshot"]["cockpit"],
            teams: [],
            nodes,
            handoffSlices: [
                {
                    sliceId: "slice-s4",
                    nodeId: "S4-Workflow",
                    teamId: "T2-workflow",
                    project: "neuro-book",
                    sourceCoordinator: "c",
                    sourceWorkId: "w00076-ui-fidelity-and-ux-overhaul",
                    sourceTaskId: "t09-fidelity-workflow-ui",
                    branch: "notnotype/w76-swarm-s4-workflow",
                    worktreeName: "w76-swarm-s4-workflow",
                    runId: null,
                    taskId: null,
                    dispatchId: null,
                    attempt: 1,
                    knownHeadSha: "608243db0b",
                    touchedPaths: [],
                    lastEvidenceAt: "2026-12-29T15:40:00Z",
                    state: "delivered",
                    doNotRespawn: true,
                    disposition: "ready_for_audit",
                    note: "S4 工作流运行视图 10 张 2× 实拍已就绪",
                },
                {
                    sliceId: "slice-s1",
                    nodeId: "S1-Writing",
                    teamId: "T1-writing",
                    project: "neuro-book",
                    sourceCoordinator: "c",
                    sourceWorkId: "w00076-ui-fidelity-and-ux-overhaul",
                    sourceTaskId: "t08-fidelity-chapter-story-and-now",
                    branch: "notnotype/w76-swarm-s1-writing",
                    worktreeName: "w76-swarm-s1-writing",
                    runId: null,
                    taskId: null,
                    dispatchId: null,
                    attempt: 1,
                    knownHeadSha: "6b38ee7b6d",
                    touchedPaths: [],
                    lastEvidenceAt: "2026-12-29T15:35:00Z",
                    state: "delivered",
                    doNotRespawn: true,
                    disposition: "freeze_overlap",
                    note: "S1 写作景 20 张 2× 实拍已就绪",
                },
            ],
            notifications: [],
            changeRequests: [],
            ownerCommands: [],
            recentEvents: [],
        },
        topology: {
            swarmId: "w76-swarm",
            topologyRevision: 2,
            title: "w00076 UI 还原蜂群",
            description: null,
            integrationBranch: "integration/w76",
            integrationWorktreeName: null,
            workRef: {system: "nbdev", workId: "w00076-ui-fidelity-and-ux-overhaul"},
            organization: {
                owner: {label: "主人"},
                l0Chief: {name: "NeuroBook Chief"},
                auditGroup: {teamId: "C-Audit", name: "独立审计团", subBudget: {allocatedCalls: 14, maxParallelAgents: 2}},
                l1DomainTeams: [
                    {teamId: "T0-base", name: "底座与公共原语战队", description: "公共原语", ownedPaths: ["packages/nb-ui/**"], subBudget: {allocatedCalls: 28, maxParallelAgents: 4}},
                    {teamId: "T1-writing", name: "写作与设定战队", description: "写作设定", ownedPaths: ["packages/neuro-book/src/plugins/writing/**"], subBudget: {allocatedCalls: 42, maxParallelAgents: 6}},
                    {teamId: "T2-workflow", name: "工作流与会话战队", description: "工作流", ownedPaths: ["packages/nb-workflow-ui/**"], subBudget: {allocatedCalls: 30, maxParallelAgents: 5}},
                    {teamId: "T3-explore", name: "探索与创新赛道战队", description: "扫榜与 RP", ownedPaths: ["packages/neuro-book/src/plugins/radar/**"], subBudget: {allocatedCalls: 20, maxParallelAgents: 4}},
                ],
                mergeTrain: {mode: "single-channel", gate1: {name: "Gate 1"}, gate2: {name: "Gate 2"}},
            } as unknown as SwarmApiStateData["topology"]["organization"],
            ownershipPolicy: {
                pathSyntax: "exact-or-dir-glob",
                appendSerializedPaths: [],
                tier0OnlyPaths: [],
                frozenOverlapGrants: [],
            },
            nodes: nodes.map((n) => ({
                id: n.nodeId,
                title: n.title,
                description: `计划说明 ${n.nodeId}`,
                kind: n.kind,
                deliverableKind: n.deliverableKind,
                wave: n.wave,
                parentTeamId: n.parentTeamId,
                tier: n.tier,
                ownedPaths: ["packages/**"],
                dependsOn: n.canonicalDependsOn,
                heavyClass: "light",
                subBudget: {maxCalls: 12, maxParallelSeats: 2},
                modelAssignment: null,
                acceptance: {criteria: ["通过 Gate 3"], visualCompareRequired: true, gate: "gate2"},
            })),
        },
        policy: {} as SwarmApiStateData["policy"],
        evidenceUrls: {
            references: {},
            captures: {
                "s1-shot-1": "/api/swarm/w00076-ui-fidelity-and-ux-overhaul/capture/s1-shot-1",
                "s4-shot-1": "/api/swarm/w00076-ui-fidelity-and-ux-overhaul/capture/s4-shot-1",
            },
            captureCategories: {"s1-shot-1": "real", "s4-shot-1": "real"},
        },
        changeRequestDetails: [],
    };
}

function rectsOverlap(
    a: {x: number; y: number; w: number; h: number},
    b: {x: number; y: number; w: number; h: number},
): boolean {
    return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

/** 硬性几何与路径契约核验：0 包围盒重叠、0 NaN 坐标、0 悬空断线。 */
function assertGraphGeometryInvariants(layout: SwarmGraphLayout): void {
    expect(Number.isFinite(layout.worldW)).toBe(true);
    expect(Number.isFinite(layout.worldH)).toBe(true);
    expect(layout.worldW).toBeGreaterThan(600);
    expect(layout.worldH).toBeGreaterThan(400);

    // 1. 必须包含第 1 层 Chief 与第 4 层双终站
    const chief = layout.placedNodes.get("chief");
    const gate3 = layout.placedNodes.get("gate-3");
    const master = layout.placedNodes.get("master-merge");
    expect(chief).toBeDefined();
    expect(gate3).toBeDefined();
    expect(master).toBeDefined();

    // 2. 四层严格左→右走廊间距，零横向跨层碰撞
    for (const sq of layout.placedSquads) {
        expect(chief!.x + chief!.w).toBeLessThan(sq.x - 40);
        expect(sq.x + sq.w).toBeLessThan(gate3!.x - 40);
        expect(sq.x + sq.w).toBeLessThan(master!.x - 40);
    }

    // 3. 专家团分组框两两 0 重叠
    for (let i = 0; i < layout.placedSquads.length; i += 1) {
        const s1 = layout.placedSquads[i]!;
        expect(Number.isFinite(s1.x + s1.y + s1.w + s1.h + s1.portY)).toBe(true);
        for (let j = i + 1; j < layout.placedSquads.length; j += 1) {
            const s2 = layout.placedSquads[j]!;
            expect(rectsOverlap(s1, s2)).toBe(false);
        }
    }

    // 4. 全部节点卡两两 0 重叠，且组内节点严格落在所属专家团框内
    const squadMap = new Map(layout.placedSquads.map((s) => [s.id, s]));
    for (let i = 0; i < layout.nodeList.length; i += 1) {
        const n1 = layout.nodeList[i]!;
        expect(Number.isFinite(n1.x + n1.y + n1.w + n1.h)).toBe(true);
        if (n1.squadId) {
            const parent = squadMap.get(n1.squadId);
            expect(parent).toBeDefined();
            expect(n1.x).toBeGreaterThanOrEqual(parent!.x);
            expect(n1.y).toBeGreaterThanOrEqual(parent!.y + 30);
            expect(n1.x + n1.w).toBeLessThanOrEqual(parent!.x + parent!.w);
            expect(n1.y + n1.h).toBeLessThanOrEqual(parent!.y + parent!.h);
        }
        for (let j = i + 1; j < layout.nodeList.length; j += 1) {
            const n2 = layout.nodeList[j]!;
            expect(rectsOverlap(n1, n2)).toBe(false);
        }
    }

    // 5. 全部 SVG 连线无 NaN、无断线，起止端点均真实存在
    expect(layout.edges.length).toBeGreaterThan(0);
    const validEndpoints = new Set<string>([
        ...layout.placedNodes.keys(),
        ...layout.placedSquads.map((s) => `squad:${s.id}`),
    ]);
    for (const edge of layout.edges) {
        expect(validEndpoints.has(edge.from)).toBe(true);
        expect(validEndpoints.has(edge.to)).toBe(true);
        expect(edge.path.startsWith("M ")).toBe(true);
        expect(edge.path.includes("NaN")).toBe(false);
        expect(edge.path.includes("Infinity")).toBe(false);
        expect(edge.path.includes("undefined")).toBe(false);
        const nums = [...edge.path.matchAll(/-?\d+(?:\.\d+)?/gu)].map((m) => Number(m[0]));
        expect(nums.length).toBeGreaterThanOrEqual(4);
        expect(nums.every((n) => Number.isFinite(n))).toBe(true);
        if (edge.tip) {
            expect(edge.tip.includes("NaN")).toBe(false);
            const tipNums = [...edge.tip.matchAll(/-?\d+(?:\.\d+)?/gu)].map((m) => Number(m[0]));
            expect(tipNums.every((n) => Number.isFinite(n))).toBe(true);
        }
    }
}

describe("SwarmLiveGraph 四层裂变几何与分组引擎", () => {
    test("夹具 1：忙碌 8 代理 + 编排外单兵 + 待拍板评审板 + 2× 实拍交稿（0 重叠、编排外虚线识别、因果双向高亮）", () => {
        const swarm = makeSwarmFixture();
        const busyNow: NowData = {
            waitingForOwner: [
                {
                    kind: "board",
                    workId: "w00076-ui-fidelity-and-ux-overhaul",
                    taskId: "t05-workbench-shell-slot-slimming",
                    artifactId: "workflow-panel-r1-review",
                    title: "工作流三形态 R1 选型",
                    questionCount: 2,
                    labels: ["胶囊态切换手势选择"],
                },
            ],
            workingNow: [
                makeLiveAgent("ag-1", {rule: "swarm", swarmWorkId: "w00076-ui-fidelity-and-ux-overhaul", nodeId: "S4-Workflow"}),
                makeLiveAgent("ag-2", {taskId: "t08-fidelity-chapter-story-and-now", quietMinutes: 48, runningMinutes: 55}),
                makeLiveAgent("ag-3", {taskId: "t15-replace-segmented-control", rule: "task-number", swarmWorkId: null}),
                makeLiveAgent("ag-4", {workId: "w00074-external-agent-sessions", taskId: "t03-ext"}),
                makeLiveAgent("ag-5", {workId: "w00022-dev-panel", taskId: "t32-chip"}),
                makeLiveAgent("ag-6", {workId: "w00022-dev-panel", taskId: "t33-search"}),
                makeLiveAgent("ag-7", {workId: null, taskId: null, rule: "unassigned", branch: "scratch/exp-1"}),
                makeLiveAgent("ag-8", {state: "working", workId: "w00074-external-agent-sessions", taskId: "t04-menu"}),
            ],
            recentDelivered: [
                {
                    kind: "branch",
                    branch: "master",
                    sha: "9c4e21b00000",
                    subject: "feat(w76-t15): 扫榜与扮演页清零分段条",
                    at: "2026-12-29T15:00:00Z",
                    merged: true,
                    rule: "unassigned",
                    workId: null,
                    taskId: null,
                    swarmWorkId: null,
                    nodeId: null,
                    checkoutKey: "main",
                },
            ],
            deliveredTotal: 1,
            swarms: [{
                workId: "w00076-ui-fidelity-and-ux-overhaul",
                workNumber: "w00076",
                title: "UI 1:1 还原蜂群",
                lifecyclePhase: "running",
                source: "standby-config",
                isolatedWritable: true,
                activeAgents: 3,
                externalObserved: 2,
                hardCap: 32,
                totalNodes: 7,
                mergedNodes: 0,
                trainTotal: 7,
                deliveredNodes: 2,
                budgetAvailable: 242,
                budgetTotal: 256,
                readyCrCount: 0,
                auditCrCount: 0,
                needsOwnerCount: 1,
                ownerItems: [],
                awaitingFinalMerge: false,
                updatedAt: "2026-12-29T15:50:00Z",
                liveAgentCount: 3,
            }],
            sources: {
                orca: {available: true, error: null, fetchedAt: "2026-12-29T15:59:57Z"},
                git: {available: true, error: null, fetchedAt: "2026-12-29T15:59:55Z"},
                records: {fetchedAt: "2026-12-29T15:59:50Z"},
            },
        };

        const repoLayout = buildSwarmLiveGraph({
            scope: {kind: "repo"},
            nowData: busyNow,
            swarmStatesByWork: new Map([["w00076-ui-fidelity-and-ux-overhaul", swarm]]),
            works: WORKS,
            nowMs: NOW_MS,
        });
        assertGraphGeometryInvariants(repoLayout);

        // 校验编排外单兵被识别为 untracked：实时在动单兵带虚线流光，静默超时单兵保留虚线但停止流光
        const untrackedNodes = repoLayout.nodeList.filter((p) => p.node.untracked);
        expect(untrackedNodes.length).toBeGreaterThanOrEqual(2);
        const runningUntracked = untrackedNodes.find((p) => p.node.tone === "running");
        const quietUntracked = untrackedNodes.find((p) => p.node.tone === "quiet");
        expect(runningUntracked).toBeDefined();
        expect(quietUntracked).toBeDefined();
        const runningUntrackedEdge = repoLayout.edges.find((e) => e.to === runningUntracked!.id);
        expect(runningUntrackedEdge?.dashed).toBe(true);
        expect(runningUntrackedEdge?.flow).toBe(true);
        const quietUntrackedEdge = repoLayout.edges.find((e) => e.to === quietUntracked!.id);
        expect(quietUntrackedEdge?.dashed).toBe(true);
        expect(quietUntrackedEdge?.flow).toBe(false);

        // 校验静默提醒芯片出现在 Chief 根卡上
        const chief = repoLayout.placedNodes.get("chief")!.node;
        expect(chief.chiefChips?.quietAgents.length).toBe(1);
        expect(chief.chiefChips?.waitingCount).toBeGreaterThanOrEqual(2);

        // 校验双向因果路径：悬停节点向上回溯至 chief、向下追踪至 gate-3 和 master-merge
        const focus = computeGraphFocusSets(repoLayout, untrackedNodes[0]!.id);
        expect(focus).not.toBeNull();
        expect(focus!.nearNodes.has("chief")).toBe(true);
        expect(focus!.nearNodes.has("gate-3")).toBe(true);
        expect(focus!.nearNodes.has("master-merge")).toBe(true);
    });

    test("夹具 2：全员空闲 0 代理（诚实呈现 0 代理在动，绝不崩溃或出现 NaN 断线）", () => {
        const idleNow: NowData = {
            waitingForOwner: [],
            workingNow: [],
            recentDelivered: [],
            deliveredTotal: 0,
            swarms: [],
            sources: {
                orca: {available: true, error: null, fetchedAt: "2026-12-29T15:59:58Z"},
                git: {available: true, error: null, fetchedAt: "2026-12-29T15:59:56Z"},
                records: {fetchedAt: "2026-12-29T15:59:50Z"},
            },
        };
        const layout = buildSwarmLiveGraph({
            scope: {kind: "repo"},
            nowData: idleNow,
            works: WORKS,
            nowMs: NOW_MS,
        });
        assertGraphGeometryInvariants(layout);
        expect(layout.orcaOnline).toBe(true);
        expect(layout.headerSummary).toContain("0 代理在动");
        expect(layout.edges.every((e) => e.flow === false)).toBe(true);
    });

    test("夹具 3：Orca 断开态（停止全部流光、代理转快照虚线、绝不谎报 0 代理在动，本地 git 与评审板保持亮起）", () => {
        const offlineNow: NowData = {
            waitingForOwner: [
                {
                    kind: "board",
                    workId: "w00076-ui-fidelity-and-ux-overhaul",
                    taskId: "t05-workbench-shell-slot-slimming",
                    artifactId: "workflow-panel-r1-review",
                    title: "工作流三形态 R1 选型",
                    questionCount: 2,
                    labels: ["切换手势"],
                },
            ],
            workingNow: [
                makeLiveAgent("snap-1", {quietMinutes: 14}),
                makeLiveAgent("snap-2", {workId: "w00022-dev-panel", quietMinutes: 14}),
            ],
            recentDelivered: [
                {
                    kind: "branch",
                    branch: "notnotype/w76-t15-merged",
                    sha: "abcdef123456",
                    subject: "feat(w76): 已合入本地提交",
                    at: "2026-12-29T15:20:00Z",
                    merged: true,
                    rule: "work-number",
                    workId: "w00076-ui-fidelity-and-ux-overhaul",
                    taskId: null,
                    swarmWorkId: null,
                    nodeId: null,
                    checkoutKey: null,
                },
            ],
            deliveredTotal: 1,
            swarms: [],
            sources: {
                orca: {available: false, error: "orca 超过 4 秒没有回应", fetchedAt: "2026-12-29T15:46:00Z"},
                git: {available: true, error: null, fetchedAt: "2026-12-29T15:59:55Z"},
                records: {fetchedAt: "2026-12-29T15:59:50Z"},
            },
        };

        const layout = buildSwarmLiveGraph({
            scope: {kind: "repo"},
            nowData: offlineNow,
            works: WORKS,
            nowMs: NOW_MS,
        });
        assertGraphGeometryInvariants(layout);
        expect(layout.orcaOnline).toBe(false);
        expect(layout.headerSummary).toContain("连不上 Orca");
        expect(layout.headerSummary).not.toContain("0 代理在动");
        // 断开态所有边禁止流光动画
        expect(layout.edges.every((e) => e.flow === false)).toBe(true);
        // 代理会话全部转为 snapshot 语调，而本地评审板与 git 已合入节点仍保持 gate / merged
        expect(layout.placedNodes.get("agent:snap-1")?.node.tone).toBe("snapshot");
        expect(layout.gateNodeIds.length).toBe(1);
        expect(layout.placedNodes.get("branch:notnotype/w76-t15-merged")?.node.tone).toBe("merged");
    });

    test("夹具 4：高压 20 代理并发 + 30 条历史已合入分支（自动均衡分片防巨型长条，包围盒 0 重叠）", () => {
        const twentyAgents: LiveAgent[] = Array.from({length: 20}, (_, idx) => {
            const workPool = [
                "w00076-ui-fidelity-and-ux-overhaul",
                "w00076-ui-fidelity-and-ux-overhaul",
                "w00076-ui-fidelity-and-ux-overhaul",
                "w00074-external-agent-sessions",
                "w00022-dev-panel",
                null,
            ];
            const wid = workPool[idx % workPool.length]!;
            return makeLiveAgent(`stress-${idx + 1}`, {
                workId: wid,
                taskId: wid ? `t${String((idx % 9) + 1).padStart(2, "0")}-slice` : null,
                rule: wid ? "task-number" : "unassigned",
                quietMinutes: idx === 7 ? 42 : 1,
            });
        });
        const manyMerged = Array.from({length: 30}, (_, idx) => ({
            kind: "branch" as const,
            branch: `notnotype/w76-batch-${idx + 1}`,
            sha: `${String(idx).padStart(8, "a")}1234`,
            subject: `feat(w76): 批量收口子任务 #${idx + 1}`,
            at: "2026-12-29T14:00:00Z",
            merged: true,
            rule: "work-number" as const,
            workId: "w00076-ui-fidelity-and-ux-overhaul",
            taskId: null,
            swarmWorkId: null,
            nodeId: null,
            checkoutKey: null,
        }));

        const stressNow: NowData = {
            waitingForOwner: [],
            workingNow: twentyAgents,
            recentDelivered: manyMerged,
            deliveredTotal: manyMerged.length,
            swarms: [],
            sources: {
                orca: {available: true, error: null, fetchedAt: "2026-12-29T15:59:59Z"},
                git: {available: true, error: null, fetchedAt: "2026-12-29T15:59:58Z"},
                records: {fetchedAt: "2026-12-29T15:59:55Z"},
            },
        };

        const layout = buildSwarmLiveGraph({
            scope: {kind: "repo"},
            nowData: stressNow,
            works: WORKS,
            nowMs: NOW_MS,
        });
        assertGraphGeometryInvariants(layout);

        // 20 个活跃代理 100% 在画布上零遗漏
        const renderedAgents = layout.nodeList.filter((n) => n.id.startsWith("agent:stress-"));
        expect(renderedAgents.length).toBe(20);
        // 历史 30 条已合入分支被优雅折叠，单个专家团框高度不超过合理上限（绝无 3000px 巨型长条）
        for (const sq of layout.placedSquads) {
            expect(sq.h).toBeLessThan(700);
        }
    });

    test("单项目编排全景（w00076）：默认折叠 +N 待命胶囊、挂入编排外单兵、一键展开全拓扑仍 0 重叠", () => {
        const swarm = makeSwarmFixture();
        const nowWithUntracked: NowData = {
            waitingForOwner: [],
            workingNow: [
                makeLiveAgent("w76-free-t08", {
                    workId: "w00076-ui-fidelity-and-ux-overhaul",
                    taskId: "t08-fidelity-chapter-story-and-now",
                    swarmWorkId: null,
                    rule: "task-number",
                }),
            ],
            recentDelivered: [],
            deliveredTotal: 0,
            swarms: [],
            sources: {
                orca: {available: true, error: null, fetchedAt: "2026-12-29T15:59:58Z"},
                git: {available: true, error: null, fetchedAt: "2026-12-29T15:59:55Z"},
                records: {fetchedAt: "2026-12-29T15:59:50Z"},
            },
        };

        // 1) 默认收拢待命节点
        const foldedLayout = buildSwarmLiveGraph({
            scope: {kind: "work", workId: "w00076-ui-fidelity-and-ux-overhaul"},
            nowData: nowWithUntracked,
            swarmData: swarm,
            works: WORKS,
            expandedSquadIds: new Set(),
            nowMs: NOW_MS,
        });
        assertGraphGeometryInvariants(foldedLayout);
        expect(foldedLayout.totalStandbyCount).toBe(4);
        expect(foldedLayout.allStandbyExpanded).toBe(false);
        expect(foldedLayout.placedNodes.has("S6-Search")).toBe(false);
        expect(foldedLayout.placedNodes.get("S1-Writing")?.node.thumbUrl).toContain("/capture/s1-shot-1");
        expect(foldedLayout.placedNodes.get("S4-Workflow")?.node.thumbUrl).toContain("/capture/s4-shot-1");
        expect(foldedLayout.placedNodes.get("agent:w76-free-t08")?.node.untracked).toBe(true);

        // 2) 全局展开全部待命节点后，4 个待命节点全部现身且包围盒依然 0 重叠
        const allSquadIds = new Set(foldedLayout.placedSquads.map((s) => s.id));
        const expandedLayout = buildSwarmLiveGraph({
            scope: {kind: "work", workId: "w00076-ui-fidelity-and-ux-overhaul"},
            nowData: nowWithUntracked,
            swarmData: swarm,
            works: WORKS,
            expandedSquadIds: allSquadIds,
            nowMs: NOW_MS,
        });
        assertGraphGeometryInvariants(expandedLayout);
        expect(expandedLayout.allStandbyExpanded).toBe(true);
        expect(expandedLayout.placedNodes.has("S0-Core")).toBe(true);
        expect(expandedLayout.placedNodes.has("S3-Plot")).toBe(true);
        expect(expandedLayout.placedNodes.has("S6-Search")).toBe(true);
        expect(expandedLayout.placedNodes.has("S7-Tracks")).toBe(true);
    });

    test("M4 回归：将输入 workingNow / waitingForOwner / recentDelivered 数组完全倒序后，全部专家团与节点坐标 100% 逐像素一致", () => {
        const swarm = makeSwarmFixture();
        const agents: LiveAgent[] = [
            makeLiveAgent("ag-a", {startedAt: "2026-12-29T15:10:00Z", updatedAt: "2026-12-29T15:59:59Z", workId: "w00076-ui-fidelity-and-ux-overhaul", taskId: "t05-workbench-shell-slot-slimming"}),
            makeLiveAgent("ag-b", {startedAt: "2026-12-29T15:20:00Z", updatedAt: "2026-12-29T15:30:00Z", workId: "w00076-ui-fidelity-and-ux-overhaul", taskId: "t05-workbench-shell-slot-slimming"}),
            makeLiveAgent("ag-c", {startedAt: "2026-12-29T15:15:00Z", updatedAt: "2026-12-29T15:59:58Z", workId: "w00022-dev-panel", taskId: "t31-now"}),
            makeLiveAgent("ag-d", {startedAt: "2026-12-29T15:15:00Z", updatedAt: "2026-12-29T15:40:00Z", workId: "w00022-dev-panel", taskId: "t32-chip"}),
            makeLiveAgent("ag-e", {startedAt: "2026-12-29T15:05:00Z", updatedAt: "2026-12-29T15:59:50Z", workId: null, taskId: null, rule: "unassigned"}),
        ];
        const waiting: NowData["waitingForOwner"] = [
            {kind: "board", workId: "w00076-ui-fidelity-and-ux-overhaul", taskId: "t05-workbench-shell-slot-slimming", artifactId: "b1", title: "板 1", questionCount: 1, labels: ["Q1"]},
            {kind: "board", workId: "w00022-dev-panel", taskId: "t17-swarm", artifactId: "b2", title: "板 2", questionCount: 2, labels: ["Q2"]},
            {kind: "conflict", label: "w00099", ids: ["a", "b"]},
        ];
        const branches: NowData["recentDelivered"] = [
            {kind: "branch", branch: "notnotype/w76-t18-a", sha: "11111111aaaa", subject: "feat: A", at: "2026-12-29T15:45:00Z", merged: false, rule: "task-number", workId: "w00076-ui-fidelity-and-ux-overhaul", taskId: "t18-fork", swarmWorkId: null, nodeId: null, checkoutKey: null},
            {kind: "branch", branch: "notnotype/w76-t18-b", sha: "22222222bbbb", subject: "feat: B", at: "2026-12-29T15:45:00Z", merged: false, rule: "task-number", workId: "w00076-ui-fidelity-and-ux-overhaul", taskId: "t18-fork", swarmWorkId: null, nodeId: null, checkoutKey: null},
            {kind: "branch", branch: "notnotype/w76-t05-m", sha: "33333333cccc", subject: "feat: M", at: "2026-12-29T15:10:00Z", merged: true, rule: "task-number", workId: "w00076-ui-fidelity-and-ux-overhaul", taskId: "t05-workbench-shell-slot-slimming", swarmWorkId: null, nodeId: null, checkoutKey: null},
            {kind: "branch", branch: "notnotype/w22-t30", sha: "44444444dddd", subject: "fix: panel", at: "2026-12-29T15:20:00Z", merged: true, rule: "work-number", workId: "w00022-dev-panel", taskId: null, swarmWorkId: null, nodeId: null, checkoutKey: null},
        ];

        const baseSources: NowData["sources"] = {
            orca: {available: true, error: null, fetchedAt: "2026-12-29T15:59:58Z"},
            git: {available: true, error: null, fetchedAt: "2026-12-29T15:59:55Z"},
            records: {fetchedAt: "2026-12-29T15:59:50Z"},
        };

        const forwardLayout = buildSwarmLiveGraph({
            scope: {kind: "repo"},
            nowData: {waitingForOwner: waiting, workingNow: agents, recentDelivered: branches, deliveredTotal: branches.length, swarms: [], sources: baseSources},
            swarmStatesByWork: new Map([["w00076-ui-fidelity-and-ux-overhaul", swarm]]),
            works: WORKS,
            nowMs: NOW_MS,
        });
        const reversedLayout = buildSwarmLiveGraph({
            scope: {kind: "repo"},
            nowData: {
                waitingForOwner: [...waiting].reverse(),
                workingNow: [...agents].reverse(),
                recentDelivered: [...branches].reverse(),
                deliveredTotal: branches.length,
                swarms: [],
                sources: baseSources,
            },
            swarmStatesByWork: new Map([["w00076-ui-fidelity-and-ux-overhaul", swarm]]),
            works: WORKS,
            nowMs: NOW_MS,
        });

        expect(reversedLayout.placedSquads.map((s) => ({id: s.id, x: s.x, y: s.y, w: s.w, h: s.h, members: s.memberIds})))
            .toEqual(forwardLayout.placedSquads.map((s) => ({id: s.id, x: s.x, y: s.y, w: s.w, h: s.h, members: s.memberIds})));
        expect(reversedLayout.nodeList.map((n) => ({id: n.id, x: n.x, y: n.y, w: n.w, h: n.h})))
            .toEqual(forwardLayout.nodeList.map((n) => ({id: n.id, x: n.x, y: n.y, w: n.w, h: n.h})));
        expect(reversedLayout.edges.map((e) => ({id: e.id, path: e.path})))
            .toEqual(forwardLayout.edges.map((e) => ({id: e.id, path: e.path})));
    });

    test("M2 + M3 + M5 + S1 + S2 + S3 + S9 + N2 综合回归：消失节点不暗锁、未归组分支不塞第一团、普通分支不冒充已交稿、多蜂群同名 ID 零碰撞", () => {
        // 1) M3 + S1：3 条普通未合入分支 + 2 条已合入分支，无蜂群交稿证据时终站绝不报“已交稿待核验”，且每团默认最多显示 2 条分支并计入 hiddenBranchCount
        const fiveBranches: NowData["recentDelivered"] = Array.from({length: 5}, (_, idx) => ({
            kind: "branch" as const,
            branch: `notnotype/w76-t99-b${idx + 1}`,
            sha: `${idx + 1}`.repeat(12),
            subject: `feat: 提交 ${idx + 1}`,
            at: `2026-12-29T15:0${idx}:00Z`,
            merged: idx >= 3,
            rule: "task-number" as const,
            workId: "w00076-ui-fidelity-and-ux-overhaul",
            taskId: "t99-unmatched-task",
            swarmWorkId: null,
            nodeId: null,
            checkoutKey: null,
        }));
        const swarmW76 = makeSwarmFixture();
        const layoutFoldedBranches = buildSwarmLiveGraph({
            scope: {kind: "repo"},
            nowData: {
                waitingForOwner: [],
                workingNow: [],
                recentDelivered: fiveBranches,
                deliveredTotal: 5,
                swarms: [],
                sources: {
                    orca: {available: true, error: null, fetchedAt: "2026-12-29T15:59:58Z"},
                    git: {available: false, error: "git 读不出最近的分支", fetchedAt: "2026-12-29T15:59:52Z"},
                    records: {fetchedAt: "2026-12-29T15:59:50Z"},
                },
            },
            swarmStatesByWork: new Map([["w00076-ui-fidelity-and-ux-overhaul", swarmW76]]),
            works: WORKS,
            nowMs: NOW_MS,
        });
        assertGraphGeometryInvariants(layoutFoldedBranches);

        // t99 匹配不到任何战队：必须进入“w00076 未归组提交”框，绝不塞进 T0-base！
        const t0Squad = layoutFoldedBranches.placedSquads.find((s) => s.id.endsWith("T0-base"));
        expect(t0Squad).toBeUndefined();
        const unmatchedSquad = layoutFoldedBranches.placedSquads.find((s) => s.id === "repo-unmatched-branch:w00076-ui-fidelity-and-ux-overhaul");
        expect(unmatchedSquad).toBeDefined();
        expect(unmatchedSquad!.squad.name).toContain("未归组提交");
        expect(unmatchedSquad!.memberIds.length).toBe(2);
        expect(unmatchedSquad!.squad.colAIds.length).toBe(1);
        expect(unmatchedSquad!.squad.colBIds.length).toBe(1);
        expect(unmatchedSquad!.squad.hiddenBranchCount).toBe(3);

        // 点击 +3 条 展开后，5 条分支全部出现且 0 重叠
        const layoutExpandedBranches = buildSwarmLiveGraph({
            scope: {kind: "repo"},
            nowData: {
                waitingForOwner: [],
                workingNow: [],
                recentDelivered: fiveBranches,
                deliveredTotal: 5,
                swarms: [],
                sources: {
                    orca: {available: true, error: null, fetchedAt: "2026-12-29T15:59:58Z"},
                    git: {available: false, error: "git 读不出最近的分支", fetchedAt: "2026-12-29T15:59:52Z"},
                    records: {fetchedAt: "2026-12-29T15:59:50Z"},
                },
            },
            swarmStatesByWork: new Map([["w00076-ui-fidelity-and-ux-overhaul", swarmW76]]),
            expandedBranchSquadIds: new Set([unmatchedSquad!.squad.baseId]),
            works: WORKS,
            nowMs: NOW_MS,
        });
        assertGraphGeometryInvariants(layoutExpandedBranches);
        expect(layoutExpandedBranches.nodeList.filter((n) => n.id.startsWith("branch:notnotype/w76-t99-")).length).toBe(5);

        // M3：终站只统计真正的 S1-Writing 与 S4-Workflow 2 份已交稿，绝不把 3 条普通未合入分支算进去；且全图零“送达独立审计”/“独立审计通过”编造字样
        const gate3Node = layoutFoldedBranches.placedNodes.get("gate-3")!.node;
        expect(gate3Node.actionText).toContain("2 份已交稿待验收");
        for (const pn of layoutFoldedBranches.nodeList) {
            expect(pn.node.actionText).not.toContain("送达独立审计");
            expect(pn.node.actionText).not.toContain("独立审计通过");
        }

        // S2 + R6：git 不可用且保留 fetchedAt（8s 前）时，Chief 展示“git 暂不可用 · 沿用 8s 前”并挂上 gitError；
        // 且无在动会话时绝不把历史分支框或“未归组提交”框算作“并行推进”团队
        const chiefNode = layoutFoldedBranches.placedNodes.get("chief")!.node;
        expect(chiefNode.footRightText).toContain("git 暂不可用 · 沿用 8s 前");
        expect(chiefNode.footRightTitle).toBe("git 读不出最近的分支");
        expect(chiefNode.actionText).toContain("当前无在动团队（共 3 组）");
        expect(layoutFoldedBranches.headerSummary).toContain("当前无在动团队 · 共 3 组");

        // R6：仅有 1 个团队含真实在动会话、另有未归组分支框与已交稿无在动团队时，推进中团队严格统计为 1 团（共 4 组），绝不虚报 4 团并行
        const oneActiveTeamLayout = buildSwarmLiveGraph({
            scope: {kind: "repo"},
            nowData: {
                waitingForOwner: [],
                workingNow: [makeLiveAgent("ag-t0", {workId: "w00076-ui-fidelity-and-ux-overhaul", swarmWorkId: "w00076-ui-fidelity-and-ux-overhaul", nodeId: "S0-Board"})],
                recentDelivered: fiveBranches,
                deliveredTotal: 5,
                swarms: [],
                sources: {
                    orca: {available: true, error: null, fetchedAt: "2026-12-29T15:59:58Z"},
                    git: {available: true, error: null, fetchedAt: "2026-12-29T15:59:55Z"},
                    records: {fetchedAt: "2026-12-29T15:59:50Z"},
                },
            },
            swarmStatesByWork: new Map([["w00076-ui-fidelity-and-ux-overhaul", swarmW76]]),
            works: WORKS,
            nowMs: NOW_MS,
        });
        expect(oneActiveTeamLayout.placedNodes.get("chief")!.node.actionText).toContain("1 团推进中（共 3 组） · 1 代理在动");
        expect(oneActiveTeamLayout.headerSummary).toContain("1 团推进中（共 3 组） · 1 代理在动");

        // M2：传入已消失的节点 ID 时，computeGraphFocusSets 必须返回 null，绝不让全图变淡锁死
        expect(computeGraphFocusSets(layoutFoldedBranches, "agent:already-gone")).toBeNull();
        expect(computeGraphFocusSets(layoutFoldedBranches, "squad:non-existent")).toBeNull();

        // N2：开启 gateSpotlight 且无单节点覆盖时，同时高亮全部待拍板节点
        const spotlight = computeGraphFocusSets(layoutFoldedBranches, null, true);
        expect(spotlight).not.toBeNull();
        for (const gid of layoutFoldedBranches.gateNodeIds) {
            expect(spotlight!.selfIds.has(gid)).toBe(true);
        }

        // M5：当 scope 为单 Work 但 swarmData 尚未到位（null）时，严禁静默回退全仓把别的 Work（w00022）渲染出来
        const pendingWorkLayout = buildSwarmLiveGraph({
            scope: {kind: "work", workId: "w00076-ui-fidelity-and-ux-overhaul"},
            nowData: {
                waitingForOwner: [],
                workingNow: [makeLiveAgent("other-work-ag", {workId: "w00022-dev-panel"})],
                recentDelivered: [],
                deliveredTotal: 0,
                swarms: [],
                sources: {
                    orca: {available: true, error: null, fetchedAt: "2026-12-29T15:59:58Z"},
                    git: {available: true, error: null, fetchedAt: "2026-12-29T15:59:55Z"},
                    records: {fetchedAt: "2026-12-29T15:59:50Z"},
                },
            },
            swarmData: null,
            works: WORKS,
            nowMs: NOW_MS,
        });
        expect(pendingWorkLayout.placedSquads.every((s) => s.squad.workId === "w00076-ui-fidelity-and-ux-overhaul")).toBe(true);
        expect(pendingWorkLayout.placedNodes.has("agent:other-work-ag")).toBe(false);

        // S9：两个蜂群（w00076 与 w00088）拥有同名战队 T1-writing 与同名节点 S1-Writing 时，全仓视图加前缀隔离零覆盖
        const swarmW88: SwarmApiStateData = {
            ...makeSwarmFixture(),
            workId: "w00088-second-swarm",
        };
        const dualSwarmLayout = buildSwarmLiveGraph({
            scope: {kind: "repo"},
            nowData: {
                waitingForOwner: [],
                workingNow: [],
                recentDelivered: [],
                deliveredTotal: 0,
                swarms: [],
                sources: {
                    orca: {available: true, error: null, fetchedAt: "2026-12-29T15:59:58Z"},
                    git: {available: true, error: null, fetchedAt: "2026-12-29T15:59:55Z"},
                    records: {fetchedAt: "2026-12-29T15:59:50Z"},
                },
            },
            swarmStatesByWork: new Map([
                ["w00076-ui-fidelity-and-ux-overhaul", swarmW76],
                ["w00088-second-swarm", swarmW88],
            ]),
            works: WORKS,
            nowMs: NOW_MS,
        });
        assertGraphGeometryInvariants(dualSwarmLayout);
        expect(dualSwarmLayout.placedNodes.has("w00076-ui-fidelity-and-ux-overhaul::S1-Writing")).toBe(true);
        expect(dualSwarmLayout.placedNodes.has("w00088-second-swarm::S1-Writing")).toBe(true);
        expect(dualSwarmLayout.placedSquads.some((s) => s.id === "w00076-ui-fidelity-and-ux-overhaul::T1-writing")).toBe(true);
        expect(dualSwarmLayout.placedSquads.some((s) => s.id === "w00088-second-swarm::T1-writing")).toBe(true);
    });

    test("在动分组确定性置顶 + 已完工分组柔和退后折叠 + 模型/运行器格式化 + 零「未经调度」黑话残留", () => {
        // 1) 模型/运行器短标格式化与缺失回退（含版本号保留与原型键防护）
        expect(formatAgentRunnerLabel("antigravity", "gemini-4-carbon")).toBe("Gemini Carbon");
        expect(formatAgentRunnerLabel("antigravity", "gemini-2.5-pro")).toBe("Gemini 2.5 Pro");
        expect(formatAgentRunnerLabel("antigravity", "gemini-2.0-flash")).toBe("Gemini 2.0 Flash");
        expect(formatAgentRunnerLabel("claude", "claude-sonnet-5-6")).toBe("Claude Sonnet 5.6");
        expect(formatAgentRunnerLabel("claude", "claude-opus-5-6")).toBe("Claude Opus 5.6");
        expect(formatAgentRunnerLabel("antigravity", null)).toBe("Antigravity");
        expect(formatAgentRunnerLabel("claude", undefined)).toBe("Claude");
        expect(formatAgentRunnerLabel("codex", "")).toBe("Codex");
        expect(formatAgentRunnerLabel("constructor", null)).toBe("Constructor");

        // 2) 构造 T0..T2 均已完工、唯有最末战队 T3 有 1 席实时在动代理的单项目图谱
        const baseSwarm = makeSwarmFixture();
        const completedSwarm: SwarmApiStateData = {
            ...baseSwarm,
            snapshot: {
                ...baseSwarm.snapshot,
                lifecyclePhase: "completed",
                handoffSlices: [],
                nodes: baseSwarm.snapshot.nodes.map((n) => ({
                    ...n,
                    executionStatus: "completed",
                    integrationStatus: "merged",
                    blockedReasons: [],
                })),
            },
        };
        const liveInLastTeam = makeLiveAgent("ag-last-team", {
            agentType: "antigravity",
            model: "gemini-4-carbon",
            title: "Stage 2 真机实装：左侧剧情与设定条",
            action: "在读 panel-metrics.css",
            runningMinutes: 14,
            quietMinutes: 0,
            workId: "w00076-ui-fidelity-and-ux-overhaul",
            swarmWorkId: "w00076-ui-fidelity-and-ux-overhaul",
            nodeId: "S6-Search",
            rule: "swarm",
            checkoutRoot: "/repo/.worktree/w76-t05-left-story-s02",
        });
        const layout = buildSwarmLiveGraph({
            scope: {kind: "work", workId: "w00076-ui-fidelity-and-ux-overhaul"},
            nowData: {
                waitingForOwner: [],
                workingNow: [liveInLastTeam],
                recentDelivered: [],
                deliveredTotal: 0,
                swarms: [],
                sources: {
                    orca: {available: true, error: null, fetchedAt: "2026-12-29T15:59:58Z"},
                    git: {available: true, error: null, fetchedAt: "2026-12-29T15:59:55Z"},
                    records: {fetchedAt: "2026-12-29T15:59:50Z"},
                },
            },
            swarmData: completedSwarm,
            works: WORKS,
            nowMs: NOW_MS,
        });
        assertGraphGeometryInvariants(layout);

        // T3-explore（原本在拓扑最末行）因拥有在动代理，自动置顶为第 1 个分组！
        expect(layout.placedSquads[0]!.id).toBe("T3-explore");
        expect(layout.placedSquads[0]!.activeCount).toBe(1);
        expect(layout.placedSquads[0]!.receded).toBe(false);

        // 其余 T0/T1/T2 纯已完工分组自动退后半阶并收紧为单行摘要（48px）
        const recededSquads = layout.placedSquads.slice(1);
        expect(recededSquads.length).toBe(3);
        for (const sq of recededSquads) {
            expect(sq.receded).toBe(true);
            expect(sq.folded).toBe(true);
            expect(sq.h).toBe(48);
            expect(sq.squad.foldedCompletedCount).toBeGreaterThan(0);
        }

        // 展开某个已完工分组后，节点恢复呈现且 0 重叠
        const expandedOne = buildSwarmLiveGraph({
            scope: {kind: "work", workId: "w00076-ui-fidelity-and-ux-overhaul"},
            nowData: {
                waitingForOwner: [],
                workingNow: [liveInLastTeam],
                recentDelivered: [],
                deliveredTotal: 0,
                swarms: [],
                sources: {
                    orca: {available: true, error: null, fetchedAt: "2026-12-29T15:59:58Z"},
                    git: {available: true, error: null, fetchedAt: "2026-12-29T15:59:55Z"},
                    records: {fetchedAt: "2026-12-29T15:59:50Z"},
                },
            },
            swarmData: completedSwarm,
            expandedSquadIds: new Set(["T1-writing"]),
            works: WORKS,
            nowMs: NOW_MS,
        });
        assertGraphGeometryInvariants(expandedOne);
        expect(expandedOne.placedNodes.has("S1-Writing")).toBe(true);

        // 顶部直达条数据含完整模型短标、动作与已跑时长；整图零「未经调度」黑话
        expect(layout.activeAgents).toHaveLength(1);
        expect(layout.activeAgents[0]).toMatchObject({
            nodeId: "S6-Search",
            runnerLabel: "Gemini Carbon",
            actionText: "在读 panel-metrics.css",
            elapsedText: "已跑 14m",
        });
        expect(JSON.stringify(layout.nodeList)).not.toContain("未经调度");
        expect(JSON.stringify(layout.placedSquads)).not.toContain("未经调度");
    });

    test("Gate 3 回归（M1 / S3 / S4）：非终态已完成未合入带实拍保留交付卡、全仓收折纯已合入组、selectedId 保护正在看的节点不被轮询收折", () => {
        // M1：running 蜂群中 executionStatus === "completed"、未合入、有 2× 实拍图的节点必须保持 delivered 交付卡并计入独立验收
        const baseSwarm = makeSwarmFixture();
        const runningWithCompletedShot: SwarmApiStateData = {
            ...baseSwarm,
            snapshot: {
                ...baseSwarm.snapshot,
                lifecyclePhase: "running",
                nodes: baseSwarm.snapshot.nodes.map((n) => {
                    if (n.nodeId === "S1-Writing") {
                        return {
                            ...n,
                            executionStatus: "completed",
                            integrationStatus: "not_queued",
                        };
                    }
                    if (n.nodeId === "S2-Canon") {
                        return {
                            ...n,
                            executionStatus: "completed",
                            integrationStatus: "not_queued",
                            visualEvidence: n.visualEvidence
                                ? {...n.visualEvidence, latestCaptures: []}
                                : undefined,
                        };
                    }
                    return n;
                }),
            },
        };
        const m1Layout = buildSwarmLiveGraph({
            scope: {kind: "work", workId: "w00076-ui-fidelity-and-ux-overhaul"},
            nowData: {
                waitingForOwner: [],
                workingNow: [],
                recentDelivered: [],
                deliveredTotal: 0,
                swarms: [],
                sources: {
                    orca: {available: true, error: null, fetchedAt: "2026-12-29T15:59:58Z"},
                    git: {available: true, error: null, fetchedAt: "2026-12-29T15:59:55Z"},
                    records: {fetchedAt: "2026-12-29T15:59:50Z"},
                },
            },
            swarmData: runningWithCompletedShot,
            works: WORKS,
            nowMs: NOW_MS,
        });
        assertGraphGeometryInvariants(m1Layout);
        const s1Node = m1Layout.placedNodes.get("S1-Writing")?.node;
        expect(s1Node?.kind).toBe("delivered");
        expect(s1Node?.thumbUrl).toBeTruthy();
        const s2Node = m1Layout.placedNodes.get("S2-Canon")?.node;
        expect(s2Node?.kind).toBe("delivered");
        expect(s2Node?.footRightText).toBe("待合入");
        // 未合入已完成节点绝不能画合入实线连向 master-merge，且“独立验收与待确认”必须计入它
        const s1OutEdge = m1Layout.edges.find((e) => e.from === "S1-Writing" && (e.to === "gate-3" || e.to === "master-merge"));
        expect(s1OutEdge?.to).toBe("gate-3");
        const gate3Node = m1Layout.placedNodes.get("gate-3")?.node;
        expect(gate3Node?.actionText).toContain("份已交稿待验收");

        // S3 + S4：全仓 `/now` 中纯已完工/已合入组默认收折为单行；但当 selectedId 命中组内节点时自动保持展开不被轮询收折
        const completedSwarm: SwarmApiStateData = {
            ...baseSwarm,
            snapshot: {
                ...baseSwarm.snapshot,
                lifecyclePhase: "completed",
                handoffSlices: [],
                nodes: baseSwarm.snapshot.nodes.map((n) => ({
                    ...n,
                    executionStatus: "completed",
                    integrationStatus: "merged",
                    blockedReasons: [],
                })),
            },
        };
        const repoFolded = buildSwarmLiveGraph({
            scope: {kind: "repo"},
            nowData: {
                waitingForOwner: [],
                workingNow: [],
                recentDelivered: [],
                deliveredTotal: 0,
                swarms: [],
                sources: {
                    orca: {available: true, error: null, fetchedAt: "2026-12-29T15:59:58Z"},
                    git: {available: true, error: null, fetchedAt: "2026-12-29T15:59:55Z"},
                    records: {fetchedAt: "2026-12-29T15:59:50Z"},
                },
            },
            swarmStatesByWork: new Map([["w00076-ui-fidelity-and-ux-overhaul", completedSwarm]]),
            works: WORKS,
            nowMs: NOW_MS,
        });
        assertGraphGeometryInvariants(repoFolded);
        const repoT1 = repoFolded.placedSquads.find((s) => s.id === "w00076-ui-fidelity-and-ux-overhaul::T1-writing");
        expect(repoT1?.folded).toBe(true);
        expect(repoT1?.h).toBe(48);

        // 传入 selectedId 命中 T1 内的 S1-Writing 时，该组自动保持展开，避免轮询关闭正在看的 L2 监视窗
        const repoProtected = buildSwarmLiveGraph({
            scope: {kind: "repo"},
            nowData: {
                waitingForOwner: [],
                workingNow: [],
                recentDelivered: [],
                deliveredTotal: 0,
                swarms: [],
                sources: {
                    orca: {available: true, error: null, fetchedAt: "2026-12-29T15:59:58Z"},
                    git: {available: true, error: null, fetchedAt: "2026-12-29T15:59:55Z"},
                    records: {fetchedAt: "2026-12-29T15:59:50Z"},
                },
            },
            swarmStatesByWork: new Map([["w00076-ui-fidelity-and-ux-overhaul", completedSwarm]]),
            selectedId: "w00076-ui-fidelity-and-ux-overhaul::S1-Writing",
            works: WORKS,
            nowMs: NOW_MS,
        });
        assertGraphGeometryInvariants(repoProtected);
        const repoT1Protected = repoProtected.placedSquads.find((s) => s.id === "w00076-ui-fidelity-and-ux-overhaul::T1-writing");
        expect(repoT1Protected?.folded).toBe(false);
        expect(repoProtected.placedNodes.has("w00076-ui-fidelity-and-ux-overhaul::S1-Writing")).toBe(true);
    });

    test("N-S2：未收官蜂群里 integrationStatus === 'tooling_only' 的已完成节点呈现已完成卡且不计入待验收", () => {
        const baseSwarm = makeSwarmFixture();
        const runningToolingSwarm: SwarmApiStateData = {
            ...baseSwarm,
            snapshot: {
                ...baseSwarm.snapshot,
                lifecyclePhase: "running",
                handoffSlices: [],
                nodes: baseSwarm.snapshot.nodes.map((n) => {
                    if (n.nodeId === "S0-Core") {
                        return {
                            ...n,
                            executionStatus: "completed",
                            integrationStatus: "tooling_only",
                            visualEvidence: n.visualEvidence ? {...n.visualEvidence, latestCaptures: []} : null,
                        };
                    }
                    return {
                        ...n,
                        executionStatus: "standby",
                        integrationStatus: "not_queued",
                        blockedReasons: [],
                        visualEvidence: n.visualEvidence ? {...n.visualEvidence, latestCaptures: []} : null,
                    };
                }),
            },
        };
        const layout = buildSwarmLiveGraph({
            scope: {kind: "work", workId: "w00076-ui-fidelity-and-ux-overhaul"},
            nowData: {
                waitingForOwner: [],
                workingNow: [],
                recentDelivered: [],
                deliveredTotal: 0,
                swarms: [],
                sources: {
                    orca: {available: true, error: null, fetchedAt: "2026-12-29T15:59:58Z"},
                    git: {available: true, error: null, fetchedAt: "2026-12-29T15:59:55Z"},
                    records: {fetchedAt: "2026-12-29T15:59:50Z"},
                },
            },
            swarmData: runningToolingSwarm,
            expandedSquadIds: new Set(["T0-base"]),
            works: WORKS,
            nowMs: NOW_MS,
        });
        assertGraphGeometryInvariants(layout);
        const s0Node = layout.placedNodes.get("S0-Core")?.node;
        expect(s0Node?.kind).toBe("merged");
        expect(s0Node?.footRightText).toBe("已完成");
        expect(s0Node?.actionText).not.toContain("待合入总装分支");
        const gate3Node = layout.placedNodes.get("gate-3")?.node;
        expect(gate3Node?.actionText).toContain("暂无待验收稿件");
    });
});
