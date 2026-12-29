import {describe, expect, test} from "bun:test";
import {
    buildNodeEvidenceItems,
    buildPlainPostureText,
    buildSmoothCorridorCurve,
    computeCausalChain,
    computeSwimlaneBarLayout,
    formatCommandError,
    formatQuotaShortLabel,
    getChangeApprovalGate,
    groupNodesIntoSwimlanes,
    isTerminalChangeStatus,
    pickDefaultNodeId,
    pickLeadRealCaptureIndex,
    resolveNodeBadgeLabel,
    resolveNodeVisualTone,
    shouldAcceptSnapshot,
    type SwarmApiStateData,
} from "../src/web/host/swarm.js";
import type {NodeLiveState, SwarmChangeRequest} from "../src/swarm/types.js";

/**
 * 蜂群总控页前端纯函数单测（S6）：
 * 覆盖快照防乱序/防退步、通用预选节点启发式、改造前基线图分离、状态机审批门禁与人话报错格式化。
 */

function makeNode(nodeId: string, overrides: Partial<NodeLiveState> = {}): NodeLiveState {
    return {
        nodeId,
        title: `节点 ${nodeId}`,
        parentTeamId: "T1-alpha",
        tier: 1,
        wave: "Wave 1",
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
    };
}

function makeMockData(
    nodes: NodeLiveState[],
    captureCategories: Record<string, "real" | "design" | "base"> = {},
): SwarmApiStateData {
    return {
        workId: "w00099-generic",
        source: "standby-config",
        isolatedWritable: true,
        isolatedCheckoutKey: "w99-iso",
        artifactBase: "http://127.0.0.1:4401/a/test",
        snapshot: {
            schemaVersion: "swarm.state/v1",
            runId: "run-1",
            swarmId: "generic-swarm",
            title: "Generic Swarm",
            projectName: "generic-project",
            topologyRevision: 1,
            stateRevision: 1,
            policyDigest: "sha256:0000000000000000000000000000000000000000000000000000000000000000",
            updatedAt: "2026-12-29T07:00:00Z",
            lifecyclePhase: "standby",
            integrationBranch: {
                name: "integration/generic",
                worktreeName: null,
                headSha: null,
                coreVersion: 0,
                mergedNodeIds: [],
                mergeQueue: [],
            },
            cockpit: {
                agents: {active: 0, standby: nodes.length, externalObserved: 0, completed: 0, needsOwner: 0, effectiveCap: 16, hardCap: 32},
                budget: {
                    totalCalls: 256,
                    spentCalls: 0,
                    reservedCalls: 0,
                    availableCalls: 256,
                    historicalImport: null,
                    pools: {
                        mainline: {allocated: 179, spent: 0, reserved: 0, available: 179},
                        rework: {allocated: 51, spent: 0, reserved: 0, available: 51},
                        dynamicReserve: {allocated: 26, spent: 2, reserved: 0, available: 24},
                    },
                    auditBudget: {allocated: 14, spent: 0, reserved: 0, available: 14},
                },
                hostTelemetry: {
                    sampledAt: "2026-12-29T07:00:00Z",
                    cpuCores: 8,
                    totalMemoryGiB: 15.3,
                    availableMemoryGiB: 6.2,
                    swapTotalGiB: 23,
                    swapUsedGiB: 1.4,
                    swapGrowthMiBPerMin: 0,
                    load1m: 1.5,
                    limitingGate: "none",
                },
                permits: {
                    buildTypecheck: {inUse: 0, limit: 1},
                    browserPreview: {inUse: 0, limit: 1},
                },
                quotas: [],
            } as unknown as SwarmApiStateData["snapshot"]["cockpit"],
            teams: [
                {
                    teamId: "T1-alpha",
                    name: "甲组核心战队",
                    tier: 1,
                    status: "standby",
                    allocatedCalls: 40,
                    spentCalls: 3,
                    reservedCalls: 0,
                    activeAgents: 0,
                    nodeIds: nodes.map((n) => n.nodeId),
                },
            ],
            nodes,
            handoffSlices: [],
            notifications: [],
            changeRequests: [],
            ownerCommands: [],
            recentEvents: [],
        },
        topology: {
            swarmId: "generic-swarm",
            topologyRevision: 1,
            title: "通用蜂群测试总控",
            description: null,
            integrationBranch: "integration/generic",
            integrationWorktreeName: null,
            workRef: {workId: "w00099-generic", title: "Generic Work"},
            organization: {
                l1DomainTeams: [
                    {
                        teamId: "T1-alpha",
                        name: "甲组核心战队",
                        description: "独立子域",
                        ownedPaths: ["packages/alpha/**"],
                        subBudget: {allocatedCalls: 40, maxParallelAgents: 4},
                    },
                ],
                independentAudit: {
                    auditorId: "A0-Audit",
                    name: "独立审计席",
                    vetoPower: true,
                    subBudget: {allocatedCalls: 14, maxParallelAgents: 2},
                },
                mergeTrain: {
                    mode: "single-channel",
                    gate1: {name: "Gate 1 编译门禁"},
                    gate2: {name: "Gate 2 终验门禁"},
                },
            },
            ownershipPolicy: {mode: "disjoint", frozenOverlapGrants: []},
            nodes: nodes.map((n) => ({
                id: n.nodeId,
                title: n.title,
                description: `描述 ${n.nodeId}`,
                kind: n.kind,
                deliverableKind: n.deliverableKind,
                wave: n.wave,
                parentTeamId: n.parentTeamId,
                tier: n.tier,
                ownedPaths: [`packages/${n.nodeId.toLowerCase()}/**`],
                dependsOn: n.canonicalDependsOn,
                heavyClass: "light",
                subBudget: {maxCalls: 12, maxParallelAgents: 2},
                modelAssignment: null,
                acceptance: {criteria: ["验收通过"], requiresVisualEvidence: false},
            })),
        } as unknown as SwarmApiStateData["topology"],
        policy: {} as SwarmApiStateData["policy"],
        evidenceUrls: {
            references: {
                "docs/proto/index.html": {url: "http://127.0.0.1:4401/proto.html", kind: "prototype-html", openableInIframe: true, isImage: false},
                "docs/gallery/hero.webp": {url: "http://127.0.0.1:4401/hero.webp", kind: "gallery-image", openableInIframe: false, isImage: true},
            },
            captures: {
                "cap-real-1": "/api/swarm/w00099-generic/capture/cap-real-1",
                "cap-design-1": "/api/swarm/w00099-generic/capture/cap-design-1",
                "cap-base-1": "/api/swarm/w00099-generic/capture/cap-base-1",
            },
            captureCategories,
        },
        changeRequestDetails: [],
    };
}

describe("Swarm 前端纯函数（S6 + M4 + M6 + S3 + S4 + S5）", () => {
    test("shouldAcceptSnapshot：防同 Run 乱序、禁止 live-ledger 退回 standby-config、允许 standby 升级 live", () => {
        const standby = {runId: "run-seed", stateRevision: 3, updatedAt: "2026-12-29T07:00:00Z", source: "standby-config" as const};
        const liveV2 = {runId: "run-live", stateRevision: 2, updatedAt: "2026-12-29T07:00:05Z", source: "live-ledger" as const};
        const liveV3 = {runId: "run-live", stateRevision: 3, updatedAt: "2026-12-29T07:00:10Z", source: "live-ledger" as const};
        const liveOld = {runId: "run-live", stateRevision: 1, updatedAt: "2026-12-29T07:00:02Z", source: "live-ledger" as const};

        expect(shouldAcceptSnapshot(null, standby)).toBe(true);
        // standby rev 3 -> live rev 2 必须放行
        expect(shouldAcceptSnapshot(standby, liveV2)).toBe(true);
        // live -> 旧 standby 必须拒绝（哪怕 standby rev 更高）
        expect(shouldAcceptSnapshot(liveV2, standby)).toBe(false);
        // 同 runId 低版本号拒绝，高版本号放行
        expect(shouldAcceptSnapshot(liveV2, liveOld)).toBe(false);
        expect(shouldAcceptSnapshot(liveV2, liveV3)).toBe(true);
    });

    test("pickDefaultNodeId：通用启发式无业务节点硬编码（优先 2x真机图+待首审 -> 2x真机图 -> 待首审 -> 首节点）", () => {
        const cap = (captureId: string) => ({
            captureId,
            label: captureId,
            theme: "light" as const,
            viewport: "desktop" as const,
            dpr: 2,
            width: 1440,
            height: 900,
            scene: "main",
            round: 1,
            capturedAt: "2026-12-29T07:00:00Z",
            commitSha: "abcdef1234",
        });
        const n1 = makeNode("A1-Core");
        const n2 = makeNode("B2-Billing", {
            integrationStatus: "not_queued",
            visualEvidence: {references: [], latestCaptures: [cap("cap-real-1")], labEmbed: null, auditVerdict: {status: "pending", vetoActive: false, defectCount: 0}, gapList: []},
        });
        const n3 = makeNode("C3-Invoices", {
            integrationStatus: "ready_for_audit",
            visualEvidence: {references: [], latestCaptures: [cap("cap-real-2")], labEmbed: null, auditVerdict: {status: "pending", vetoActive: false, defectCount: 0}, gapList: []},
        });
        const data = makeMockData([n1, n2, n3], {"cap-real-1": "real", "cap-real-2": "real"});
        expect(pickDefaultNodeId(data)).toBe("C3-Invoices");

        // 若 C3 仅有改造前基线图（base），则优先选拥有真实 2x 图的 B2
        const data2 = makeMockData([n1, n2, n3], {"cap-real-1": "real", "cap-real-2": "base"});
        expect(pickDefaultNodeId(data2)).toBe("B2-Billing");

        // 全无真机图时优先待首审节点
        const n4 = makeNode("D4-AuditReady", {integrationStatus: "ready_for_audit"});
        expect(pickDefaultNodeId(makeMockData([n1, n4]))).toBe("D4-AuditReady");
    });

    test("buildNodeEvidenceItems：将 base-* 改造前基线图独立拆出 baseCaptures，绝不混入 designCaptures", () => {
        const cap = (captureId: string) => ({
            captureId,
            label: captureId,
            theme: "light" as const,
            viewport: "desktop" as const,
            dpr: 2,
            width: 1440,
            height: 900,
            scene: "main",
            round: 1,
            capturedAt: "2026-12-29T07:00:00Z",
            commitSha: "abcdef1234",
        });
        const node = makeNode("N1", {
            visualEvidence: {
                references: [
                    {kind: "prototype-html", path: "docs/proto/index.html", label: "原型"},
                    {kind: "gallery-image", path: "docs/gallery/hero.webp", label: "定案图"},
                ],
                latestCaptures: [cap("cap-real-1"), cap("cap-design-1"), cap("cap-base-1")],
                labEmbed: null,
                auditVerdict: {status: "pending", vetoActive: false, defectCount: 0},
                gapList: [],
            },
        });
        const data = makeMockData([node], {
            "cap-real-1": "real",
            "cap-design-1": "design",
            "cap-base-1": "base",
        });
        const items = buildNodeEvidenceItems(node, data);
        expect(items.realCaptures.map((i) => i.id)).toEqual(["cap:cap-real-1"]);
        expect(items.designCaptures.map((i) => i.id)).toEqual(["cap:cap-design-1"]);
        expect(items.baseCaptures.map((i) => i.id)).toEqual(["cap:cap-base-1"]);
        expect(items.references.length).toBe(2);

        // pickLeadRealCaptureIndex：16:10 舞台与展板优先横屏亮色桌面图，避免先选中窄竖屏手机图
        const mobileShot = {
            ...items.realCaptures[0]!,
            id: "cap:mob",
            theme: "light" as const,
            capture: {...cap("mob"), viewport: "mobile" as const, width: 390, height: 844},
        };
        const darkDesktopShot = {
            ...items.realCaptures[0]!,
            id: "cap:dark-desk",
            theme: "dark" as const,
            capture: {...cap("dark-desk"), viewport: "desktop" as const, width: 1440, height: 900, theme: "dark" as const},
        };
        const lightDesktopShot = {
            ...items.realCaptures[0]!,
            id: "cap:light-desk",
            theme: "light" as const,
            capture: {...cap("light-desk"), viewport: "desktop" as const, width: 1440, height: 900, theme: "light" as const},
        };
        expect(pickLeadRealCaptureIndex([mobileShot, darkDesktopShot, lightDesktopShot], "light")).toBe(2);
        expect(pickLeadRealCaptureIndex([mobileShot, darkDesktopShot, lightDesktopShot], "dark")).toBe(1);
    });

    test("getChangeApprovalGate + isTerminalChangeStatus + formatCommandError：严守状态机并输出人话提示", () => {
        expect(isTerminalChangeStatus("approved")).toBe(true);
        expect(isTerminalChangeStatus("deferred_to_backlog")).toBe(true);
        expect(isTerminalChangeStatus("validating")).toBe(false);

        const baseCr = {
            requestId: "cr-1",
            kind: "agent_primitive_request" as const,
            title: "补原语",
            status: "submitted" as const,
            baseTopologyRevision: 2,
            payloadDigest: "sha256:" + "a".repeat(64),
            submittedAt: "2026-12-29T07:00:00Z",
            submittedBy: "T1",
            requiresOwnerAction: false,
            ownerDecisionCard: null,
        };
        const pendingDetail = {
            kind: "agent_primitive_request",
            primitiveRequestDetail: {deduplication: {auditDecision: "pending"}},
        } as unknown as SwarmChangeRequest;

        expect(getChangeApprovalGate(baseCr, pendingDetail).canApprove).toBe(false);
        expect(getChangeApprovalGate({...baseCr, status: "validating"}, pendingDetail).canApprove).toBe(false);
        expect(
            getChangeApprovalGate(
                {...baseCr, status: "validating"},
                {kind: "agent_primitive_request", primitiveRequestDetail: {deduplication: {auditDecision: "approved_new"}}} as unknown as SwarmChangeRequest,
            ).canApprove,
        ).toBe(true);

        const err409 = formatCommandError(409, "stale");
        const err0 = formatCommandError(0, "network down");
        expect(err409).not.toContain("HTTP");
        expect(err0).not.toContain("HTTP");
        expect(err409).toContain("重新核对");
    });

    test("groupNodesIntoSwimlanes：按领域战队分组，并为运行期动态热插未归队节点自动生成兜底泳道行", () => {
        const n1 = makeNode("Alpha-1", {parentTeamId: "T1-alpha"});
        const nDyn = makeNode("Hotfix-9", {parentTeamId: "T9-unregistered"});
        const rows = groupNodesIntoSwimlanes(makeMockData([n1, nDyn]));

        expect(rows.length).toBe(2);
        expect(rows[0]?.shortCode).toBe("T1");
        expect(rows[0]?.displayName).toBe("甲组核心");
        expect(rows[0]?.nodes.map((n) => n.nodeId)).toEqual(["Alpha-1"]);

        expect(rows[1]?.teamId).toBe("dyn-pool");
        expect(rows[1]?.nodes.map((n) => n.nodeId)).toEqual(["Hotfix-9"]);
    });

    test("computeSwimlaneBarLayout + resolveNodeVisualTone/Badge：按 Tier 0/1/2 与同层依赖深度动态算位，零硬编码节点名", () => {
        const base = makeNode("K0-Base", {tier: 0, executionStatus: "completed", integrationStatus: "merged"});
        const domainRun = makeNode("M1-Run", {tier: 1, executionStatus: "running", callsSpent: 6, canonicalDependsOn: ["K0-Base"]});
        const shell = makeNode("G2-Shell", {tier: 2, canonicalDependsOn: ["M1-Run"]});
        const gate = makeNode("G2-FinalGate", {tier: 2, deliverableKind: "gate", canonicalDependsOn: ["G2-Shell"]});

        const data = makeMockData([base, domainRun, shell, gate]);
        const layBase = computeSwimlaneBarLayout(base, data);
        const layRun = computeSwimlaneBarLayout(domainRun, data);
        const layShell = computeSwimlaneBarLayout(shell, data);
        const layGate = computeSwimlaneBarLayout(gate, data);

        // Tier 0 落在底座就绪区（0..26.8%），已合入为 merged 满进度
        expect(layBase.left).toBeLessThan(5);
        expect(layBase.left + layBase.width).toBeLessThan(26.8);
        expect(layBase.tone).toBe("merged");
        expect(layBase.fillPct).toBe(100);

        // Tier 1 运行中落在并行实装区（26.8..69%），按 6/12 计算出 50%
        expect(layRun.left).toBeGreaterThan(26.8);
        expect(layRun.fillPct).toBe(50);
        expect(layRun.pctLabel).toBe("50%");
        expect(resolveNodeVisualTone(domainRun)).toBe("running");

        // Tier 2 同层依赖节点向右自动错位，避免重叠穿字
        expect(layShell.left).toBeGreaterThanOrEqual(70);
        expect(layGate.left).toBeGreaterThan(layShell.left);
        expect(resolveNodeBadgeLabel(gate)).toBe("终验守候");
    });

    test("computeCausalChain + buildSmoothCorridorCurve：递归追踪上下游因果链与总装输送边，生成平滑走廊贝塞尔曲线", () => {
        const n0 = makeNode("N0");
        const n1 = makeNode("N1", {canonicalDependsOn: ["N0"]});
        const n2 = makeNode("N2", {canonicalDependsOn: ["N1"]});
        const nSide = makeNode("NSide");

        const chain = computeCausalChain("N1", [n0, n1, n2, nSide], ["N1"], []);
        expect([...chain.ancestors]).toEqual(["N0"]);
        expect([...chain.descendants]).toEqual(["N2"]);
        expect(chain.activeEdges.has("N0->N1")).toBe(true);
        expect(chain.activeEdges.has("N1->N2")).toBe(true);
        expect(chain.activeEdges.has("N1=>train:N1")).toBe(true);
        expect(chain.ancestors.has("NSide")).toBe(false);

        // 水平近似直连使用 L，跨行正偏移走走廊 C 曲线，同泳道走 elbow
        expect(buildSmoothCorridorCurve({x: 100, y: 50}, {x: 220, y: 51}, "corridor")).toContain(" L ");
        expect(buildSmoothCorridorCurve({x: 100, y: 50}, {x: 240, y: 140}, "corridor")).toContain(" C ");
        expect(buildSmoothCorridorCurve({x: 180, y: 80}, {x: 210, y: 130}, "elbow")).toContain(" C ");
    });

    test("formatQuotaShortLabel + buildPlainPostureText：输出直白人话态势概况与聚焦节点因果解读", () => {
        expect(formatQuotaShortLabel("antigravity:gemini-weekly", "antigravity")).toBe("Gemini");
        expect(formatQuotaShortLabel("antigravity:3p-5h", "antigravity")).toBe("AGY 3p");
        expect(formatQuotaShortLabel("claude:max-5x", "claude")).toBe("Claude Max");
        expect(formatQuotaShortLabel("custom:pool-a", "vendorX")).toBe("vendorX · pool-a");

        const n0 = makeNode("N0", {title: "公共原语基座"});
        const n1 = makeNode("N1", {title: "章节编排画布", canonicalDependsOn: ["N0"]});
        const data = makeMockData([n0, n1]);

        const idleText = buildPlainPostureText({
            data,
            focusNodeId: null,
            connectionHealth: "live",
            pollError: null,
            writeDisabledReason: null,
        });
        expect(idleText).toContain("就绪待命");
        expect(idleText).toContain("2 个席位已登记");

        const causalText = buildPlainPostureText({
            data,
            focusNodeId: "N1",
            connectionHealth: "live",
            pollError: null,
            writeDisabledReason: null,
        });
        expect(causalText).toContain("因果解读 · 章节编排画布");
        expect(causalText).toContain("公共原语基座");

        const errText = buildPlainPostureText({
            data,
            focusNodeId: null,
            connectionHealth: "error",
            pollError: "socket closed",
            writeDisabledReason: "轮询连接异常",
        });
        expect(errText).toContain("轮询连接异常");
    });
});
