import {describe, expect, test} from "bun:test";
import type {NodeLiveState} from "../src/swarm/types.js";
import type {SwarmApiStateData} from "../src/web/host/swarm.js";
import {
    buildSwarmLiveGraph,
    computeGraphFocusSets,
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
        expect(layout.headerSummary).toContain("未连上 Orca");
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
});
