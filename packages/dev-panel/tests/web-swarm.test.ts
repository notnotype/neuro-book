import {describe, expect, test} from "bun:test";
import {
    buildNodeEvidenceItems,
    formatCommandError,
    getChangeApprovalGate,
    isTerminalChangeStatus,
    pickDefaultNodeId,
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
            cockpit: {} as SwarmApiStateData["snapshot"]["cockpit"],
            teams: [],
            nodes,
            handoffSlices: [],
            notifications: [],
            changeRequests: [],
            ownerCommands: [],
            recentEvents: [],
        },
        topology: {} as SwarmApiStateData["topology"],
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
});
