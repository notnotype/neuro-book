import type {HandoffSlice, NodeLiveState} from "../../swarm/types.js";
import {isSwarmNodeWaitingForOwner} from "../../swarm/owner-wait.js";
import {relativeTime, taskLabel, workLabel} from "./format.js";
import {artifactHref, swarmHref, taskHref, workHref} from "./routes.js";
import {
    buildNodeEvidenceItems,
    cleanTeamDisplayName,
    cleanTeamShortCode,
    DISPOSITION_LABELS,
    pickLeadRealCaptureIndex,
    resolveNodeVisualTone,
    type SwarmApiStateData,
} from "./swarm.js";
import type {
    DiffStatData,
    LiveAgent,
    NowData,
    NowDeliveredItem,
    NowWaitingItem,
    OverviewWork,
} from "./types.js";

/**
 * 左→右四层活态蜂群裂变图谱纯函数几何布局与动态分组引擎（S01 定稿还原）：
 * - 第 1 层（最左）：`NeuroBook Chief` 总调度根卡；
 * - 第 2 层（中部）：专家团宣纸分组容器（全仓按 Work / 编排战队自动聚合且防巨型长条；单项目按 L1 领域战队分组并收拢 `+N 待命`）；
 * - 第 3 层（框内双列）：左列放正在干活、静默提醒、编排外单兵与等你拍板决策卡，右列并排放已交稿 `2×` 实拍卡与最新已合入卡；
 * - 第 4 层（最右）：`独立审计与待验收` → `合入 master` 终站；
 * - 零 DOM / Node / Bun 运行时依赖，全部输出坐标保证有限（无 NaN）且任意节点与分组框包围盒 0 重叠。
 */

export type SwarmGraphScope =
    | {kind: "repo"}
    | {kind: "work"; workId: string};

export type SwarmGraphTone =
    | "running"
    | "quiet"
    | "gate"
    | "delivered"
    | "merged"
    | "standby"
    | "snapshot";

export type SwarmGraphNodeKind =
    | "chief"
    | "worker"
    | "gate"
    | "delivered"
    | "merged"
    | "standby"
    | "terminal";

export type SwarmGraphEdgeKind =
    | "live"
    | "untracked"
    | "delivered"
    | "merged"
    | "gate"
    | "standby";

export type SwarmGraphStaticStep = {
    time: string;
    kind: string;
    live?: boolean;
    warn?: boolean;
    text: string;
};

export type SwarmGraphLink = {
    label: string;
    href: string;
    external?: boolean;
};

export type SwarmGraphNode = {
    id: string;
    kind: SwarmGraphNodeKind;
    tone: SwarmGraphTone;
    title: string;
    workTag: string;
    shortBadge: string | null;
    squadId: string | null;
    squadLabel: string;
    untracked: boolean;
    actionText: string;
    warnAction: boolean;
    footLeftText: string;
    diffCounts: {files: number; added: number; removed: number} | null;
    footRightText: string;
    thumbUrl: string | null;
    shotCountLabel: string | null;
    terminalIcon: "shield-check" | "git-merge" | null;
    sessionId: string | null;
    checkoutKey: string | null;
    branch: string | null;
    worktreeName: string | null;
    workId: string | null;
    taskId: string | null;
    artifactId: string | null;
    swarmWorkId: string | null;
    swarmNodeId: string | null;
    chiefChips?: {
        waitingCount: number;
        quietAgents: Array<{nodeId: string; label: string}>;
    };
    links: SwarmGraphLink[];
    staticSteps: SwarmGraphStaticStep[];
};

export type SwarmGraphSquad = {
    id: string;
    name: string;
    workTag: string;
    workId: string | null;
    purpose: string;
    summaryText: string;
    colAIds: string[];
    colBIds: string[];
    standbyIds: string[];
    standbyCount: number;
    foldedMergedCount: number;
    expanded: boolean;
};

export type PlacedGraphNode = {
    id: string;
    node: SwarmGraphNode;
    squadId: string | null;
    x: number;
    y: number;
    w: number;
    h: number;
};

export type PlacedGraphSquad = {
    id: string;
    squad: SwarmGraphSquad;
    x: number;
    y: number;
    w: number;
    h: number;
    portY: number;
    folded: boolean;
    standbyOnly: boolean;
    memberIds: string[];
};

export type SwarmGraphEdge = {
    id: string;
    from: string;
    to: string;
    squadId: string | null;
    path: string;
    tip: string | null;
    kind: SwarmGraphEdgeKind;
    trunk: boolean;
    dashed: boolean;
    flow: boolean;
};

export type SwarmGraphFocusSets = {
    selfIds: Set<string>;
    nearNodes: Set<string>;
    nearSquads: Set<string>;
    nearEdges: Set<string>;
};

export type SwarmGraphLayout = {
    worldW: number;
    worldH: number;
    orcaOnline: boolean;
    orcaError: string | null;
    orcaFetchedAt: string | null;
    gitAvailable: boolean;
    gitFetchedAt: string | null;
    headerSummary: string;
    totalStandbyCount: number;
    allStandbyExpanded: boolean;
    gateNodeIds: string[];
    patrolOrderIds: string[];
    placedSquads: PlacedGraphSquad[];
    placedNodes: Map<string, PlacedGraphNode>;
    nodeList: PlacedGraphNode[];
    edges: SwarmGraphEdge[];
};

export type BuildSwarmGraphInput = {
    scope: SwarmGraphScope;
    nowData: NowData | null;
    swarmData?: SwarmApiStateData | null;
    /** 全仓视图下可选挂载的已预取蜂群详情（用于点亮真实 2× 缩略图与战队归组）。 */
    swarmStatesByWork?: ReadonlyMap<string, SwarmApiStateData>;
    works?: readonly OverviewWork[] | null;
    expandedSquadIds?: ReadonlySet<string>;
    /** 已按需拉取过的 checkout diff-stat 缓存，绝不虚构未拉取工作树的增减行数。 */
    diffByCheckoutKey?: ReadonlyMap<string, DiffStatData>;
    theme?: "light" | "dark";
    nowMs?: number;
};

export const GRAPH_METRICS = {
    chiefX: 22,
    chiefW: 228,
    chiefH: 176,
    squadX: 310,
    cardW: 282,
    deliveredCardW: 312,
    colGap: 28,
    padX: 14,
    headH: 38,
    padBottom: 14,
    rowGap: 10,
    squadGap: 16,
    foldedSquadH: 50,
    corridorGap: 78,
    terminalW: 226,
    gate3H: 112,
    masterH: 100,
    terminalGapY: 48,
    bottomCorridorLaneH: 16,
    /** 单团单列软上限：超出时自动双列均衡或分片，杜绝巨型竖长条。 */
    maxRowsPerSquadCol: 5,
    /** 全仓视图下单团默认保留的最新已合入分支卡片数（更早的折叠计数，清单视图可看全量）。 */
    maxMergedBranchesPerRepoSquad: 2,
    /** 连续无新动作超过该分钟数标为暖琥珀静默提醒。 */
    quietThresholdMinutes: 25,
} as const;

const FINITE = (v: number): number => (Number.isFinite(v) ? Math.round(v * 10) / 10 : 0);

export function cardHeightOfKind(kind: SwarmGraphNodeKind): number {
    if (kind === "chief") return GRAPH_METRICS.chiefH;
    if (kind === "terminal") return GRAPH_METRICS.gate3H;
    if (kind === "delivered") return 102;
    if (kind === "gate") return 76;
    if (kind === "standby") return 68;
    return 80;
}

function cubicPath(x1: number, y1: number, x2: number, y2: number, tension = 0.5): string {
    const sx = FINITE(x1);
    const sy = FINITE(y1);
    const tx = FINITE(x2);
    const ty = FINITE(y2);
    const dx = FINITE(Math.max(28, Math.abs(tx - sx) * tension));
    return `M ${sx} ${sy} C ${FINITE(sx + dx)} ${sy}, ${FINITE(tx - dx)} ${ty}, ${tx} ${ty}`;
}

function arrowTip(x: number, y: number, dir: "right" | "down" = "right"): string {
    const px = FINITE(x);
    const py = FINITE(y);
    if (dir === "down") {
        return `M ${FINITE(px - 3.6)} ${FINITE(py - 6)} L ${px} ${py} L ${FINITE(px + 3.6)} ${FINITE(py - 6)} Z`;
    }
    return `M ${FINITE(px - 6.2)} ${FINITE(py - 3.5)} L ${px} ${py} L ${FINITE(px - 6.2)} ${FINITE(py + 3.5)} Z`;
}

function shortClock(iso: string | null | undefined): string {
    if (!iso) return "刚刚";
    const ms = Date.parse(iso);
    if (Number.isNaN(ms)) return "刚刚";
    const d = new Date(ms);
    const pad = (n: number) => String(n).padStart(2, "0");
    return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function formatSourceAge(fetchedAt: string | null, label: string, nowMs: number): string {
    if (!fetchedAt) return `${label} 待采样`;
    const parsed = Date.parse(fetchedAt);
    if (Number.isNaN(parsed)) return `${label} 刚同步`;
    const sec = Math.max(0, Math.floor((nowMs - parsed) / 1000));
    if (sec < 60) return `${label} ${sec}s 前`;
    const min = Math.floor(sec / 60);
    if (min < 60) return `${label} ${min}m 前`;
    return `${label} ${Math.floor(min / 60)}h 前`;
}

function conciseMinutes(mins: number | null | undefined, prefix: string): string {
    if (mins === null || mins === undefined) return prefix;
    if (mins < 1) return `${prefix} <1m`;
    if (mins < 60) return `${prefix} ${mins}m`;
    const h = Math.floor(mins / 60);
    const rem = mins % 60;
    return rem > 0 ? `${prefix} ${h}h${rem}m` : `${prefix} ${h}h`;
}

function workTitleMap(works: readonly OverviewWork[] | null | undefined): Map<string, OverviewWork> {
    const map = new Map<string, OverviewWork>();
    for (const w of works ?? []) map.set(w.workId, w);
    return map;
}

function taskTitleOf(workMap: ReadonlyMap<string, OverviewWork>, workId: string | null, taskId: string | null): string | null {
    if (!workId || !taskId) return null;
    const w = workMap.get(workId);
    const t = w?.tasks.find((item) => item.taskId === taskId);
    return t?.title ?? null;
}

function agentDisplayName(agent: LiveAgent, workMap: ReadonlyMap<string, OverviewWork>): string {
    if (agent.title) return agent.title;
    const tTitle = taskTitleOf(workMap, agent.workId, agent.taskId);
    if (tTitle) return tTitle;
    if (agent.branch) return agent.branch.replace(/^[a-z]+\//iu, "");
    return `${agent.agentType} 会话`;
}

function buildLinks(opts: {
    workId?: string | null;
    taskId?: string | null;
    artifactId?: string | null;
    swarmWorkId?: string | null;
    checkoutKey?: string | null;
}): SwarmGraphLink[] {
    const links: SwarmGraphLink[] = [];
    if (opts.workId && opts.taskId && opts.artifactId) {
        links.push({label: "打开评审板拍板", href: artifactHref(opts.workId, opts.taskId, opts.artifactId)});
    }
    if (opts.swarmWorkId) {
        links.push({label: "蜂群总控台", href: swarmHref(opts.swarmWorkId)});
    }
    if (opts.workId && opts.taskId) {
        links.push({label: `Task ${taskLabel(opts.taskId)}`, href: taskHref(opts.workId, opts.taskId)});
    }
    if (opts.workId) {
        links.push({label: `Work ${workLabel(opts.workId)}`, href: workHref(opts.workId)});
    }
    if (opts.checkoutKey) {
        links.push({label: `工作树 ${opts.checkoutKey}`, href: "/live/checkouts"});
    }
    return links;
}

function diffFromCache(
    checkoutKey: string | null,
    diffByCheckoutKey: ReadonlyMap<string, DiffStatData> | undefined,
): {counts: {files: number; added: number; removed: number} | null; fallbackText: string | null} {
    if (!checkoutKey) return {counts: null, fallbackText: null};
    const stat = diffByCheckoutKey?.get(checkoutKey);
    if (stat && !stat.error && !stat.timedOut) {
        return {
            counts: {files: stat.fileCount, added: stat.added, removed: stat.removed},
            fallbackText: null,
        };
    }
    return {counts: null, fallbackText: checkoutKey};
}

function makeLiveAgentNode(opts: {
    agent: LiveAgent;
    squadId: string;
    squadLabel: string;
    untracked: boolean;
    orcaOnline: boolean;
    workMap: ReadonlyMap<string, OverviewWork>;
    diffByCheckoutKey?: ReadonlyMap<string, DiffStatData>;
}): SwarmGraphNode {
    const {agent, squadId, squadLabel, untracked, orcaOnline, workMap, diffByCheckoutKey} = opts;
    const isWaiting = agent.state === "waiting";
    const isQuiet = !isWaiting && orcaOnline && (agent.quietMinutes ?? 0) >= GRAPH_METRICS.quietThresholdMinutes;
    const tone: SwarmGraphTone = isWaiting
        ? "gate"
        : !orcaOnline
            ? "snapshot"
            : isQuiet
                ? "quiet"
                : "running";
    const kind: SwarmGraphNodeKind = isWaiting ? "gate" : "worker";
    const wShort = agent.workId ? workLabel(agent.workId) : agent.swarmWorkId ? workLabel(agent.swarmWorkId) : "独立工作树";
    const tShort = agent.nodeId ?? (agent.taskId ? taskLabel(agent.taskId) : agent.agentType);
    const workTag = `${wShort} / ${tShort}`;

    let actionText = agent.action ?? (isWaiting ? "等待主人确认或输入" : "正在工作树推进任务");
    if (!orcaOnline) {
        actionText = `快照：${agent.action ?? "保留断连前最后状态"}`;
    } else if (isQuiet) {
        actionText = `${agent.action ?? "等待命令输出"} · ${agent.quietMinutes}m 无新动作`;
    }

    let footRightText: string;
    if (!orcaOnline) {
        footRightText = agent.quietMinutes !== null ? `快照 · ${agent.quietMinutes}m 前` : "断连前快照";
    } else if (isWaiting) {
        footRightText = conciseMinutes(agent.quietMinutes, "等你拍板 · 等了");
    } else if (isQuiet) {
        footRightText = `${conciseMinutes(agent.runningMinutes, "已跑")} · 静默提醒`;
    } else {
        const activeAge = agent.quietMinutes !== null && agent.quietMinutes > 0 ? `${agent.quietMinutes}m 前` : "实时活跃";
        footRightText = `${conciseMinutes(agent.runningMinutes, "已跑")} · ${activeAge}`;
    }

    const diff = diffFromCache(agent.checkoutKey, diffByCheckoutKey);
    const footLeftText = isWaiting
        ? "待主人回应"
        : diff.counts
            ? `${diff.counts.files} 文件 +${diff.counts.added} -${diff.counts.removed}`
            : (agent.branch ? agent.branch.replace(/^notnotype\//u, "") : (diff.fallbackText ?? agent.agentType));

    const worktreeName = agent.checkoutRoot.split("/").filter(Boolean).at(-1) ?? null;

    return {
        id: `agent:${agent.sessionId}`,
        kind,
        tone,
        title: agentDisplayName(agent, workMap),
        workTag,
        shortBadge: tShort,
        squadId,
        squadLabel,
        untracked,
        actionText,
        warnAction: isWaiting || isQuiet,
        footLeftText,
        diffCounts: diff.counts,
        footRightText,
        thumbUrl: null,
        shotCountLabel: null,
        terminalIcon: null,
        sessionId: agent.sessionId,
        checkoutKey: agent.checkoutKey,
        branch: agent.branch,
        worktreeName,
        workId: agent.workId,
        taskId: agent.taskId,
        artifactId: null,
        swarmWorkId: agent.swarmWorkId,
        swarmNodeId: agent.nodeId,
        links: buildLinks({
            workId: agent.workId,
            taskId: agent.taskId,
            swarmWorkId: agent.swarmWorkId,
            checkoutKey: agent.checkoutKey,
        }),
        staticSteps: [
            {
                time: shortClock(agent.updatedAt ?? agent.startedAt),
                kind: isWaiting ? "待回应" : isQuiet ? "静默" : "采集中",
                live: orcaOnline && !isWaiting && !isQuiet,
                warn: isWaiting || isQuiet || !orcaOnline,
                text: `${agent.agentType} 会话（${agent.branch ?? worktreeName ?? "主仓"}）：${actionText}`,
            },
        ],
    };
}

function makeWaitingRecordNode(opts: {
    item: Exclude<NowWaitingItem, {kind: "agent"}>;
    squadId: string;
    squadLabel: string;
}): SwarmGraphNode {
    const {item, squadId, squadLabel} = opts;
    if (item.kind === "board") {
        const tShort = taskLabel(item.taskId);
        const leadQuestion = item.labels[0] ?? "点击前往评审板裁决";
        return {
            id: `board:${item.workId}/${item.taskId}/${item.artifactId}`,
            kind: "gate",
            tone: "gate",
            title: item.title ?? item.artifactId,
            workTag: `${workLabel(item.workId)} / ${tShort}`,
            shortBadge: tShort,
            squadId,
            squadLabel,
            untracked: false,
            actionText: `评审板 ${item.questionCount} 题待答 · ${leadQuestion}`,
            warnAction: true,
            footLeftText: "待主人拍板",
            diffCounts: null,
            footRightText: `${item.questionCount} 题待答`,
            thumbUrl: null,
            shotCountLabel: null,
            terminalIcon: null,
            sessionId: null,
            checkoutKey: null,
            branch: null,
            worktreeName: null,
            workId: item.workId,
            taskId: item.taskId,
            artifactId: item.artifactId,
            swarmWorkId: null,
            swarmNodeId: null,
            links: buildLinks({workId: item.workId, taskId: item.taskId, artifactId: item.artifactId}),
            staticSteps: item.labels.map((label, idx) => ({
                time: `题 ${idx + 1}`,
                kind: "待拍板",
                warn: true,
                text: label,
            })),
        };
    }

    if (item.kind === "conflict") {
        return {
            id: `conflict:${item.label}`,
            kind: "gate",
            tone: "gate",
            title: `编号冲突：${item.label}`,
            workTag: "治理告警 / 撞号",
            shortBadge: "撞号",
            squadId,
            squadLabel,
            untracked: false,
            actionText: `涉及：${item.ids.join("、")}`,
            warnAction: true,
            footLeftText: "待消解冲突",
            diffCounts: null,
            footRightText: `${item.ids.length} 项撞号`,
            thumbUrl: null,
            shotCountLabel: null,
            terminalIcon: null,
            sessionId: null,
            checkoutKey: null,
            branch: null,
            worktreeName: null,
            workId: null,
            taskId: null,
            artifactId: null,
            swarmWorkId: null,
            swarmNodeId: null,
            links: [{label: "前往首页收件箱核查", href: "/"}],
            staticSteps: item.ids.map((cid) => ({
                time: "冲突项",
                kind: "撞号",
                warn: true,
                text: cid,
            })),
        };
    }

    // item.kind === "swarm"
    return {
        id: `swarm-wait:${item.workId}:${item.item.kind}:${item.item.id}`,
        kind: "gate",
        tone: "gate",
        title: item.item.title,
        workTag: `${workLabel(item.workId)} / ${item.item.id}`,
        shortBadge: item.item.id,
        squadId,
        squadLabel,
        untracked: false,
        actionText: item.item.detail ?? `${item.swarmTitle} 待主人拍板`,
        warnAction: true,
        footLeftText: "待主人拍板",
        diffCounts: null,
        footRightText: "蜂群决策闸",
        thumbUrl: null,
        shotCountLabel: null,
        terminalIcon: null,
        sessionId: null,
        checkoutKey: null,
        branch: null,
        worktreeName: null,
        workId: item.workId,
        taskId: null,
        artifactId: null,
        swarmWorkId: item.workId,
        swarmNodeId: item.item.kind === "node" ? item.item.id : null,
        links: buildLinks({workId: item.workId, swarmWorkId: item.workId}),
        staticSteps: [
            {
                time: "待定夺",
                kind: "拍板",
                warn: true,
                text: item.item.detail ?? item.item.title,
            },
        ],
    };
}

function makeDeliveredBranchNode(opts: {
    item: Extract<NowDeliveredItem, {kind: "branch"}>;
    squadId: string;
    squadLabel: string;
    diffByCheckoutKey?: ReadonlyMap<string, DiffStatData>;
}): SwarmGraphNode {
    const {item, squadId, squadLabel, diffByCheckoutKey} = opts;
    const isMerged = item.merged;
    const tShort = item.nodeId ?? (item.taskId ? taskLabel(item.taskId) : item.sha.slice(0, 7));
    const wShort = item.workId ? workLabel(item.workId) : "git 分支";
    const diff = diffFromCache(item.checkoutKey, diffByCheckoutKey);
    const cleanBranch = item.branch.replace(/^notnotype\//u, "");
    return {
        id: `branch:${item.branch}`,
        kind: isMerged ? "merged" : "worker",
        tone: isMerged ? "merged" : "delivered",
        title: item.subject,
        workTag: `${wShort} / ${tShort}`,
        shortBadge: tShort,
        squadId,
        squadLabel,
        untracked: false,
        actionText: isMerged ? `已合入 master · ${cleanBranch}` : `已提交待合流 · ${cleanBranch}`,
        warnAction: false,
        footLeftText: diff.counts
            ? `${diff.counts.files} 文件 +${diff.counts.added} -${diff.counts.removed}`
            : `SHA ${item.sha.slice(0, 8)}`,
        diffCounts: diff.counts,
        footRightText: relativeTime(item.at),
        thumbUrl: null,
        shotCountLabel: null,
        terminalIcon: null,
        sessionId: null,
        checkoutKey: item.checkoutKey,
        branch: item.branch,
        worktreeName: item.checkoutKey,
        workId: item.workId,
        taskId: item.taskId,
        artifactId: null,
        swarmWorkId: item.swarmWorkId,
        swarmNodeId: item.nodeId,
        links: buildLinks({
            workId: item.workId,
            taskId: item.taskId,
            swarmWorkId: item.swarmWorkId,
            checkoutKey: item.checkoutKey,
        }),
        staticSteps: [
            {
                time: shortClock(item.at),
                kind: isMerged ? "已合入" : "分支提交",
                live: isMerged,
                text: `${item.sha.slice(0, 8)}（${item.branch}）：${item.subject}`,
            },
        ],
    };
}

function extractTaskRefFromNode(swarmData: SwarmApiStateData, nodeId: string): string | null {
    const topoNode = swarmData.topology.nodes.find((n) => n.id === nodeId);
    const snapNode = swarmData.snapshot.nodes.find((n) => n.nodeId === nodeId);
    for (const ref of snapNode?.visualEvidence?.references ?? []) {
        const m = /\/tasks\/(t\d{2,3}[^/]*)\//u.exec(ref.path);
        if (m) return m[1]!;
    }
    const slice = swarmData.snapshot.handoffSlices.find((s) => s.nodeId === nodeId && s.sourceTaskId);
    if (slice?.sourceTaskId) return slice.sourceTaskId;
    if (topoNode?.description) {
        const m = /\b(t\d{2,3})\b/u.exec(topoNode.description);
        if (m) return m[1]!;
    }
    return null;
}

function matchTeamForWorkTask(swarmData: SwarmApiStateData, taskId: string | null, branch: string | null): string | null {
    const shortT = taskId ? taskLabel(taskId).toLowerCase() : null;
    const branchLower = branch?.toLowerCase() ?? "";
    for (const node of swarmData.snapshot.nodes) {
        for (const ref of node.visualEvidence?.references ?? []) {
            const p = ref.path.toLowerCase();
            if (taskId && p.includes(`/tasks/${taskId.toLowerCase()}/`)) return node.parentTeamId;
            if (shortT && new RegExp(`/tasks/${shortT}[-/]`, "u").test(p)) return node.parentTeamId;
        }
    }
    for (const slice of swarmData.snapshot.handoffSlices) {
        if (taskId && slice.sourceTaskId === taskId) return slice.teamId;
        if (shortT && slice.sourceTaskId?.toLowerCase().startsWith(`${shortT}-`)) return slice.teamId;
        if (branchLower && slice.branch.toLowerCase() === branchLower) return slice.teamId;
    }
    return null;
}

function makeSwarmTopologyNode(opts: {
    node: NodeLiveState;
    swarmData: SwarmApiStateData;
    squadId: string;
    squadLabel: string;
    liveAgent: LiveAgent | null;
    orcaOnline: boolean;
    theme: "light" | "dark";
    diffByCheckoutKey?: ReadonlyMap<string, DiffStatData>;
}): {graphNode: SwarmGraphNode; bucket: "colA" | "colB" | "standby"} {
    const {node, swarmData, squadId, squadLabel, liveAgent, orcaOnline, theme, diffByCheckoutKey} = opts;
    const snap = swarmData.snapshot;
    const evidence = buildNodeEvidenceItems(node, swarmData);
    const realShots = evidence.realCaptures.filter((c) => Boolean(c.url));
    const hasRealShots = realShots.length > 0;
    const rawTone = resolveNodeVisualTone(node, snap.handoffSlices, hasRealShots);
    const activeSlices: HandoffSlice[] = snap.handoffSlices.filter(
        (s) => s.nodeId === node.nodeId && s.state !== "released" && s.disposition !== "merged_consumed",
    );
    const primarySlice = activeSlices[0] ?? null;
    const taskId = primarySlice?.sourceTaskId ?? extractTaskRefFromNode(swarmData, node.nodeId);
    const checkoutKey = liveAgent?.checkoutKey ?? primarySlice?.worktreeName ?? node.executionRef.workspace ?? null;
    const branch = liveAgent?.branch ?? primarySlice?.branch ?? node.executionRef.branch ?? null;
    const diff = diffFromCache(checkoutKey, diffByCheckoutKey);

    const conciseTitle = node.title.replace(/（已交付[^）]*）/gu, "").trim() || node.title;
    const wShort = workLabel(swarmData.workId);

    // 1) 若该编排节点正绑定真实在跑 Orca 会话，优先呈现鲜活会话状态
    if (liveAgent) {
        const isWaiting = liveAgent.state === "waiting";
        const isQuiet = !isWaiting && orcaOnline && (liveAgent.quietMinutes ?? 0) >= GRAPH_METRICS.quietThresholdMinutes;
        const tone: SwarmGraphTone = isWaiting
            ? "gate"
            : !orcaOnline
                ? "snapshot"
                : isQuiet
                    ? "quiet"
                    : "running";
        const actionText = !orcaOnline
            ? `快照：${liveAgent.action ?? conciseTitle}`
            : (liveAgent.action ?? `正在推进 ${node.nodeId}`);
        return {
            bucket: "colA",
            graphNode: {
                id: node.nodeId,
                kind: isWaiting ? "gate" : "worker",
                tone,
                title: conciseTitle,
                workTag: `${wShort} / ${node.nodeId}`,
                shortBadge: node.nodeId,
                squadId,
                squadLabel,
                untracked: false,
                actionText,
                warnAction: isWaiting || isQuiet,
                footLeftText: diff.counts
                    ? `${diff.counts.files} 文件 +${diff.counts.added} -${diff.counts.removed}`
                    : (branch ? branch.replace(/^notnotype\//u, "") : node.nodeId),
                diffCounts: diff.counts,
                footRightText: !orcaOnline
                    ? "断连前快照"
                    : isWaiting
                        ? conciseMinutes(liveAgent.quietMinutes, "等你拍板 · 等了")
                        : conciseMinutes(liveAgent.runningMinutes, "已跑"),
                thumbUrl: null,
                shotCountLabel: hasRealShots ? `${realShots.length} 张 2×` : null,
                terminalIcon: null,
                sessionId: liveAgent.sessionId,
                checkoutKey,
                branch,
                worktreeName: checkoutKey,
                workId: swarmData.workId,
                taskId,
                artifactId: null,
                swarmWorkId: swarmData.workId,
                swarmNodeId: node.nodeId,
                links: buildLinks({
                    workId: swarmData.workId,
                    taskId,
                    swarmWorkId: swarmData.workId,
                    checkoutKey,
                }),
                staticSteps: [
                    {
                        time: shortClock(liveAgent.updatedAt ?? liveAgent.startedAt),
                        kind: "实干",
                        live: orcaOnline,
                        text: actionText,
                    },
                ],
            },
        };
    }

    // 2) 已交稿带 2× 实拍图（或进入审计复核态）的成果节点 → 右列 Col B
    if (hasRealShots || rawTone === "review") {
        const leadIdx = pickLeadRealCaptureIndex(realShots, theme);
        const leadShot = realShots[leadIdx] ?? realShots[0] ?? null;
        const dispText = primarySlice
            ? DISPOSITION_LABELS[primarySlice.disposition]?.label ?? "已交稿待审"
            : "已交稿 · 送达独立审计";
        const steps: SwarmGraphStaticStep[] = [];
        if (primarySlice) {
            steps.push({
                time: shortClock(primarySlice.lastEvidenceAt),
                kind: "交稿",
                live: true,
                text: primarySlice.note,
            });
        }
        if (hasRealShots) {
            steps.push({
                time: `${realShots.length} 张`,
                kind: "2× 实拍",
                text: `已采集 ${realShots.length} 张 2× 实拍图，支持按空格键 Space 0ms 瞬切核对原稿`,
            });
        }
        return {
            bucket: "colB",
            graphNode: {
                id: node.nodeId,
                kind: hasRealShots ? "delivered" : "worker",
                tone: "delivered",
                title: conciseTitle,
                workTag: `${wShort} / ${node.nodeId}`,
                shortBadge: node.nodeId,
                squadId,
                squadLabel,
                untracked: false,
                actionText: `${dispText} · 送达独立审计`,
                warnAction: false,
                footLeftText: node.nodeId,
                diffCounts: diff.counts,
                footRightText: hasRealShots ? "点开 0ms 对比" : (primarySlice?.knownHeadSha?.slice(0, 8) ?? "待审计"),
                thumbUrl: leadShot?.url ?? null,
                shotCountLabel: hasRealShots ? `${realShots.length} 张 2×` : null,
                terminalIcon: null,
                sessionId: null,
                checkoutKey,
                branch,
                worktreeName: checkoutKey,
                workId: swarmData.workId,
                taskId,
                artifactId: null,
                swarmWorkId: swarmData.workId,
                swarmNodeId: node.nodeId,
                links: buildLinks({
                    workId: swarmData.workId,
                    taskId,
                    swarmWorkId: swarmData.workId,
                    checkoutKey,
                }),
                staticSteps: steps,
            },
        };
    }

    // 3) 已合入节点 → 右列 Col B
    if (rawTone === "merged") {
        return {
            bucket: "colB",
            graphNode: {
                id: node.nodeId,
                kind: "merged",
                tone: "merged",
                title: conciseTitle,
                workTag: `${wShort} / ${node.nodeId}`,
                shortBadge: node.nodeId,
                squadId,
                squadLabel,
                untracked: false,
                actionText: "已合入总装主线 · 独立审计通过",
                warnAction: false,
                footLeftText: diff.counts
                    ? `${diff.counts.files} 文件 +${diff.counts.added} -${diff.counts.removed}`
                    : (primarySlice?.knownHeadSha ? `SHA ${primarySlice.knownHeadSha.slice(0, 8)}` : node.nodeId),
                diffCounts: diff.counts,
                footRightText: "已合入",
                thumbUrl: null,
                shotCountLabel: null,
                terminalIcon: null,
                sessionId: null,
                checkoutKey,
                branch,
                worktreeName: checkoutKey,
                workId: swarmData.workId,
                taskId,
                artifactId: null,
                swarmWorkId: swarmData.workId,
                swarmNodeId: node.nodeId,
                links: buildLinks({
                    workId: swarmData.workId,
                    taskId,
                    swarmWorkId: swarmData.workId,
                    checkoutKey,
                }),
                staticSteps: [
                    {
                        time: shortClock(node.lastHeartbeatAt ?? snap.updatedAt),
                        kind: "已合入",
                        live: true,
                        text: `${node.nodeId} 已完成收口并合入总装主线`,
                    },
                ],
            },
        };
    }

    // 4) 等你拍板决策节点 → 左列 Col A
    if (rawTone === "decision" || isSwarmNodeWaitingForOwner(node, snap.handoffSlices)) {
        const ownerReason = node.blockedReasons.find((b) => b.kind === "owner_decision")?.detail
            ?? activeSlices.find((s) => s.disposition === "awaiting_owner_decision")?.note
            ?? node.blockedReasons[0]?.detail
            ?? "存在范围或方案分支待主人拍板";
        return {
            bucket: "colA",
            graphNode: {
                id: node.nodeId,
                kind: "gate",
                tone: "gate",
                title: conciseTitle,
                workTag: `${wShort} / ${node.nodeId}`,
                shortBadge: node.nodeId,
                squadId,
                squadLabel,
                untracked: false,
                actionText: ownerReason,
                warnAction: true,
                footLeftText: "待主人拍板",
                diffCounts: diff.counts,
                footRightText: "等你拍板",
                thumbUrl: null,
                shotCountLabel: null,
                terminalIcon: null,
                sessionId: null,
                checkoutKey,
                branch,
                worktreeName: checkoutKey,
                workId: swarmData.workId,
                taskId,
                artifactId: null,
                swarmWorkId: swarmData.workId,
                swarmNodeId: node.nodeId,
                links: buildLinks({
                    workId: swarmData.workId,
                    taskId,
                    swarmWorkId: swarmData.workId,
                    checkoutKey,
                }),
                staticSteps: [
                    {
                        time: shortClock(primarySlice?.lastEvidenceAt ?? node.lastHeartbeatAt),
                        kind: "待拍板",
                        warn: true,
                        text: ownerReason,
                    },
                ],
            },
        };
    }

    // 5) 正在运行或外部交接推进中的节点 → 左列 Col A
    if (rawTone === "running" || rawTone === "external" || rawTone === "paused") {
        const noteText = primarySlice
            ? `${DISPOSITION_LABELS[primarySlice.disposition]?.label ?? "交接推进"} · ${primarySlice.note}`
            : (branch ? `分支 ${branch.replace(/^notnotype\//u, "")} 推进中` : "按拓扑计划执行中");
        const tone: SwarmGraphTone = rawTone === "paused"
            ? "quiet"
            : !orcaOnline && rawTone === "running"
                ? "snapshot"
                : rawTone === "running"
                    ? "running"
                    : "delivered";
        return {
            bucket: "colA",
            graphNode: {
                id: node.nodeId,
                kind: "worker",
                tone,
                title: conciseTitle,
                workTag: `${wShort} / ${node.nodeId}`,
                shortBadge: node.nodeId,
                squadId,
                squadLabel,
                untracked: false,
                actionText: noteText,
                warnAction: rawTone === "paused",
                footLeftText: diff.counts
                    ? `${diff.counts.files} 文件 +${diff.counts.added} -${diff.counts.removed}`
                    : (primarySlice?.knownHeadSha ? `SHA ${primarySlice.knownHeadSha.slice(0, 8)}` : node.nodeId),
                diffCounts: diff.counts,
                footRightText: rawTone === "external" ? "交接切片在途" : (rawTone === "paused" ? "已暂停" : "推进中"),
                thumbUrl: null,
                shotCountLabel: null,
                terminalIcon: null,
                sessionId: null,
                checkoutKey,
                branch,
                worktreeName: checkoutKey,
                workId: swarmData.workId,
                taskId,
                artifactId: null,
                swarmWorkId: swarmData.workId,
                swarmNodeId: node.nodeId,
                links: buildLinks({
                    workId: swarmData.workId,
                    taskId,
                    swarmWorkId: swarmData.workId,
                    checkoutKey,
                }),
                staticSteps: [
                    {
                        time: shortClock(primarySlice?.lastEvidenceAt ?? node.lastHeartbeatAt),
                        kind: rawTone === "external" ? "交接态" : "状态",
                        text: noteText,
                    },
                ],
            },
        };
    }

    // 6) 未开工待命计划节点 → 默认折叠进专家团右上 `+N 待命` 胶囊
    const topoNode = swarmData.topology.nodes.find((n) => n.id === node.nodeId);
    const depNote = node.canonicalDependsOn.length > 0
        ? `待前置 ${node.canonicalDependsOn.slice(0, 2).join("、")}${node.canonicalDependsOn.length > 2 ? ` 等 ${node.canonicalDependsOn.length} 项` : ""}`
        : "未开工 · 前置基座";
    return {
        bucket: "standby",
        graphNode: {
            id: node.nodeId,
            kind: "standby",
            tone: "standby",
            title: conciseTitle,
            workTag: `${wShort} / ${node.nodeId}`,
            shortBadge: node.nodeId,
            squadId,
            squadLabel,
            untracked: false,
            actionText: topoNode?.description ?? (node.blockedReasons[0]?.detail ?? "待命计划节点"),
            warnAction: false,
            footLeftText: "计划拓扑待命",
            diffCounts: null,
            footRightText: depNote,
            thumbUrl: null,
            shotCountLabel: null,
            terminalIcon: null,
            sessionId: null,
            checkoutKey: null,
            branch: null,
            worktreeName: null,
            workId: swarmData.workId,
            taskId,
            artifactId: null,
            swarmWorkId: swarmData.workId,
            swarmNodeId: node.nodeId,
            links: buildLinks({workId: swarmData.workId, taskId, swarmWorkId: swarmData.workId}),
            staticSteps: [
                {
                    time: node.wave,
                    kind: "计划项",
                    text: topoNode?.description ?? conciseTitle,
                },
                ...(node.canonicalDependsOn.length > 0
                    ? [{time: "依赖", kind: "前置", text: `依赖节点：${node.canonicalDependsOn.join("、")}`}]
                    : []),
            ],
        },
    };
}

function summarizeSquadCounts(
    squad: {colAIds: readonly string[]; colBIds: readonly string[]; standbyIds: readonly string[]; foldedMergedCount: number},
    nodesById: ReadonlyMap<string, SwarmGraphNode>,
    orcaOnline: boolean,
): string {
    const visibleIds = [...squad.colAIds, ...squad.colBIds];
    if (visibleIds.length === 0) {
        return squad.standbyIds.length > 0
            ? `${squad.standbyIds.length} 项计划待命 · 待前置合流`
            : "当前无活跃会话";
    }
    let active = 0;
    let snapshot = 0;
    let delivered = 0;
    let gate = 0;
    let merged = squad.foldedMergedCount;
    for (const id of visibleIds) {
        const n = nodesById.get(id);
        if (!n) continue;
        if (n.kind === "gate") gate += 1;
        else if (n.kind === "delivered" || n.tone === "delivered") delivered += 1;
        else if (n.kind === "merged" || n.tone === "merged") merged += 1;
        else if (n.tone === "snapshot") snapshot += 1;
        else if (n.tone === "running" || n.tone === "quiet") active += 1;
    }
    const parts: string[] = [];
    if (!orcaOnline && snapshot > 0) parts.push(`${snapshot} 快照`);
    else if (active > 0) parts.push(`${active} 在动`);
    if (delivered > 0) parts.push(`${delivered} 已交稿`);
    if (gate > 0) parts.push(`${gate} 待拍板`);
    if (merged > 0) parts.push(`${merged} 已合入`);
    if (parts.length === 0 && squad.standbyIds.length > 0) {
        parts.push(`${squad.standbyIds.length} 待命已展开`);
    }
    return parts.join(" / ");
}

type SquadDraft = {
    id: string;
    name: string;
    workTag: string;
    workId: string | null;
    purpose: string;
    colAIds: string[];
    colBIds: string[];
    standbyIds: string[];
    foldedMergedCount: number;
    intraEdges: Array<{from: string; to: string; kind: SwarmGraphEdgeKind; dashed: boolean; flow: boolean}>;
};

/**
 * 防巨型长条平衡器：
 * 1) 若某团无右列（`colBIds.length === 0`）且左列超过 `maxRowsPerSquadCol`，自动平分为左右双列并排；
 * 2) 若左列或右列仍超过单团容量上限（例如单 Work 压入 20 个并发代理），自动切分为紧凑分片组，杜绝单列高耸长条。
 */
function rebalanceDraftSquads(drafts: readonly SquadDraft[], nodesById: Map<string, SwarmGraphNode>): SquadDraft[] {
    const out: SquadDraft[] = [];
    const maxCol = GRAPH_METRICS.maxRowsPerSquadCol;

    for (const d of drafts) {
        if (d.colAIds.length <= maxCol && d.colBIds.length <= maxCol) {
            out.push(d);
            continue;
        }

        // 无右列且总量 <= 2 * maxCol：直接在同框内左右均衡排成双列
        if (d.colBIds.length === 0 && d.colAIds.length <= maxCol * 2) {
            const splitAt = Math.ceil(d.colAIds.length / 2);
            out.push({
                ...d,
                colAIds: d.colAIds.slice(0, splitAt),
                colBIds: d.colAIds.slice(splitAt),
            });
            continue;
        }

        // 超大容量（如高压 20 代理同属一团）：按每团左列 maxCol + 右列 maxCol 切分为分片团
        if (d.colBIds.length === 0) {
            const perChunk = maxCol * 2;
            const totalChunks = Math.ceil(d.colAIds.length / perChunk);
            for (let c = 0; c < totalChunks; c += 1) {
                const slice = d.colAIds.slice(c * perChunk, (c + 1) * perChunk);
                const half = slice.length > maxCol ? Math.ceil(slice.length / 2) : slice.length;
                const chunkId = c === 0 ? d.id : `${d.id}--part-${c + 1}`;
                const chunkName = totalChunks > 1 ? `${d.name}（${c + 1}/${totalChunks}）` : d.name;
                for (const nid of slice) {
                    const existing = nodesById.get(nid);
                    if (existing) {
                        nodesById.set(nid, {...existing, squadId: chunkId, squadLabel: chunkName});
                    }
                }
                out.push({
                    id: chunkId,
                    name: chunkName,
                    workTag: d.workTag,
                    workId: d.workId,
                    purpose: d.purpose,
                    colAIds: slice.slice(0, half),
                    colBIds: slice.slice(half),
                    standbyIds: c === 0 ? d.standbyIds : [],
                    foldedMergedCount: c === 0 ? d.foldedMergedCount : 0,
                    intraEdges: c === 0 ? d.intraEdges : [],
                });
            }
            continue;
        }

        // 左右两列均存在但某一列超长：按 maxCol 分批切片
        const chunks = Math.max(
            Math.ceil(d.colAIds.length / maxCol),
            Math.ceil(d.colBIds.length / maxCol),
        );
        for (let c = 0; c < chunks; c += 1) {
            const subA = d.colAIds.slice(c * maxCol, (c + 1) * maxCol);
            const subB = d.colBIds.slice(c * maxCol, (c + 1) * maxCol);
            const chunkId = c === 0 ? d.id : `${d.id}--part-${c + 1}`;
            const chunkName = chunks > 1 ? `${d.name}（${c + 1}/${chunks}）` : d.name;
            for (const nid of [...subA, ...subB]) {
                const existing = nodesById.get(nid);
                if (existing) {
                    nodesById.set(nid, {...existing, squadId: chunkId, squadLabel: chunkName});
                }
            }
            out.push({
                id: chunkId,
                name: chunkName,
                workTag: d.workTag,
                workId: d.workId,
                purpose: d.purpose,
                colAIds: subA,
                colBIds: subB,
                standbyIds: c === 0 ? d.standbyIds : [],
                foldedMergedCount: c === 0 ? d.foldedMergedCount : 0,
                intraEdges: c === 0 ? d.intraEdges : [],
            });
        }
    }

    return out;
}

function buildWorkScopeDrafts(opts: {
    swarmData: SwarmApiStateData;
    nowData: NowData | null;
    orcaOnline: boolean;
    workMap: ReadonlyMap<string, OverviewWork>;
    diffByCheckoutKey?: ReadonlyMap<string, DiffStatData>;
    theme: "light" | "dark";
}): {nodesById: Map<string, SwarmGraphNode>; drafts: SquadDraft[]} {
    const {swarmData, nowData, orcaOnline, workMap, diffByCheckoutKey, theme} = opts;
    const nodesById = new Map<string, SwarmGraphNode>();
    const draftsByTeam = new Map<string, SquadDraft>();
    const workId = swarmData.workId;

    // 找出本 Work 在 `/api/now` 里的全部活跃与等待会话
    const allLiveAgents: LiveAgent[] = [
        ...(nowData?.workingNow ?? []),
        ...(nowData?.waitingForOwner ?? []).flatMap((w) => (w.kind === "agent" ? [w.agent] : [])),
    ].filter((a) => a.workId === workId || a.swarmWorkId === workId);

    const agentByNodeId = new Map<string, LiveAgent>();
    const untrackedAgents: LiveAgent[] = [];
    for (const ag of allLiveAgents) {
        if (ag.swarmWorkId === workId && ag.nodeId && !agentByNodeId.has(ag.nodeId)) {
            agentByNodeId.set(ag.nodeId, ag);
        } else {
            untrackedAgents.push(ag);
        }
    }

    for (const team of swarmData.topology.organization.l1DomainTeams) {
        const displayName = cleanTeamDisplayName(team.name);
        const code = cleanTeamShortCode(team.teamId);
        draftsByTeam.set(team.teamId, {
            id: team.teamId,
            name: displayName,
            workTag: `${workLabel(workId)} · ${code}`,
            workId,
            purpose: team.description ?? (team.ownedPaths.slice(0, 3).join("、") || "领域隔离专家团"),
            colAIds: [],
            colBIds: [],
            standbyIds: [],
            foldedMergedCount: 0,
            intraEdges: [],
        });
    }

    for (const node of swarmData.snapshot.nodes) {
        let draft = draftsByTeam.get(node.parentTeamId);
        if (!draft) {
            draft = {
                id: node.parentTeamId || "dyn-team",
                name: node.parentTeamId || "动态热插专家团",
                workTag: `${workLabel(workId)} · DYN`,
                workId,
                purpose: "运行期动态编排席位",
                colAIds: [],
                colBIds: [],
                standbyIds: [],
                foldedMergedCount: 0,
                intraEdges: [],
            };
            draftsByTeam.set(draft.id, draft);
        }
        const liveAg = agentByNodeId.get(node.nodeId) ?? null;
        const {graphNode, bucket} = makeSwarmTopologyNode({
            node,
            swarmData,
            squadId: draft.id,
            squadLabel: draft.name,
            liveAgent: liveAg,
            orcaOnline,
            theme,
            diffByCheckoutKey,
        });
        nodesById.set(graphNode.id, graphNode);
        if (bucket === "colA") draft.colAIds.push(graphNode.id);
        else if (bucket === "colB") draft.colBIds.push(graphNode.id);
        else draft.standbyIds.push(graphNode.id);
    }

    // 本 Work 尚未登记进 handoffSlices 的真实活跃会话 → 以「编排外」虚线卡挂入匹配战队或独立单兵区
    const soloUntracked: LiveAgent[] = [];
    for (const ag of untrackedAgents) {
        const matchedTeamId = matchTeamForWorkTask(swarmData, ag.taskId, ag.branch);
        const targetDraft = matchedTeamId ? draftsByTeam.get(matchedTeamId) : undefined;
        if (targetDraft) {
            const gNode = makeLiveAgentNode({
                agent: ag,
                squadId: targetDraft.id,
                squadLabel: targetDraft.name,
                untracked: true,
                orcaOnline,
                workMap,
                diffByCheckoutKey,
            });
            nodesById.set(gNode.id, gNode);
            targetDraft.colAIds.push(gNode.id);
        } else {
            soloUntracked.push(ag);
        }
    }

    // 本 Work 待答的 nbdev 评审板（收件箱）一并挂入对应战队，确保拍板项零遗漏
    for (const wItem of nowData?.waitingForOwner ?? []) {
        if (wItem.kind !== "board" || wItem.workId !== workId) continue;
        const matchedTeamId = matchTeamForWorkTask(swarmData, wItem.taskId, null);
        const targetDraft = (matchedTeamId ? draftsByTeam.get(matchedTeamId) : undefined)
            ?? [...draftsByTeam.values()][0];
        if (!targetDraft) continue;
        const bNode = makeWaitingRecordNode({
            item: wItem,
            squadId: targetDraft.id,
            squadLabel: targetDraft.name,
        });
        nodesById.set(bNode.id, bNode);
        targetDraft.colAIds.unshift(bNode.id);
    }

    if (soloUntracked.length > 0) {
        const soloId = `${workId}--untracked-solo`;
        const soloName = "编排外活跃单兵";
        const soloDraft: SquadDraft = {
            id: soloId,
            name: soloName,
            workTag: `${workLabel(workId)} · 独立工作树`,
            workId,
            purpose: "归属本 Work 但未挂入蜂群切片台账的真实并行工作树会话。",
            colAIds: [],
            colBIds: [],
            standbyIds: [],
            foldedMergedCount: 0,
            intraEdges: [],
        };
        for (const ag of soloUntracked) {
            const gNode = makeLiveAgentNode({
                agent: ag,
                squadId: soloId,
                squadLabel: soloName,
                untracked: true,
                orcaOnline,
                workMap,
                diffByCheckoutKey,
            });
            nodesById.set(gNode.id, gNode);
            soloDraft.colAIds.push(gNode.id);
        }
        draftsByTeam.set(soloId, soloDraft);
    }

    // 同战队内的拓扑依赖边（如 S0-Core-Primitives -> S0-Bot-Fidelity，或 S8-Shell -> S9-Sweep）
    for (const node of swarmData.snapshot.nodes) {
        const draft = draftsByTeam.get(node.parentTeamId);
        if (!draft) continue;
        for (const depId of node.canonicalDependsOn) {
            const depNode = swarmData.snapshot.nodes.find((n) => n.nodeId === depId);
            if (depNode && depNode.parentTeamId === node.parentTeamId) {
                const targetGraphNode = nodesById.get(node.nodeId);
                const isStandby = targetGraphNode?.kind === "standby" || nodesById.get(depId)?.kind === "standby";
                draft.intraEdges.push({
                    from: depId,
                    to: node.nodeId,
                    kind: isStandby ? "standby" : "delivered",
                    dashed: isStandby || !orcaOnline,
                    flow: false,
                });
            }
        }
    }

    return {
        nodesById,
        drafts: rebalanceDraftSquads([...draftsByTeam.values()], nodesById),
    };
}

function buildRepoScopeDrafts(opts: {
    nowData: NowData | null;
    swarmStatesByWork?: ReadonlyMap<string, SwarmApiStateData>;
    orcaOnline: boolean;
    workMap: ReadonlyMap<string, OverviewWork>;
    diffByCheckoutKey?: ReadonlyMap<string, DiffStatData>;
    theme: "light" | "dark";
}): {nodesById: Map<string, SwarmGraphNode>; drafts: SquadDraft[]} {
    const {nowData, swarmStatesByWork, orcaOnline, workMap, diffByCheckoutKey, theme} = opts;
    const nodesById = new Map<string, SwarmGraphNode>();
    const draftsByKey = new Map<string, SquadDraft>();
    const configuredSwarmWorks = new Set((nowData?.swarms ?? []).map((s) => s.workId));

    const ensureWorkDraft = (workId: string | null): SquadDraft => {
        const key = workId ?? "__unassigned__";
        const existing = draftsByKey.get(key);
        if (existing) return existing;
        const wInfo = workId ? workMap.get(workId) : undefined;
        const swInfo = workId ? (nowData?.swarms ?? []).find((s) => s.workId === workId) : undefined;
        const rawTitle = wInfo?.title ?? swInfo?.title ?? (workId ? workLabel(workId) : "独立单兵与未归属工作树");
        const cleanName = workId
            ? (rawTitle.length > 18 ? `${rawTitle.slice(0, 17)}…` : rawTitle)
            : "独立单兵与未归属工作树";
        const created: SquadDraft = {
            id: `repo-sq:${key}`,
            name: cleanName,
            workTag: workId ? workLabel(workId) : "未归属",
            workId,
            purpose: wInfo?.goal.value ?? (swInfo ? `${swInfo.title} 实时推进现场` : "本仓活跃工作树与近期交付汇总"),
            colAIds: [],
            colBIds: [],
            standbyIds: [],
            foldedMergedCount: 0,
            intraEdges: [],
        };
        draftsByKey.set(key, created);
        return created;
    };

    // 若某个含活跃蜂群的 Work 已预取了 SwarmApiStateData，优先按该蜂群中有活跃/待拍板/2×交稿的战队建组（保留 S4/S1 的真实 2× 缩略图！）
    const handledWorksWithSwarmDetail = new Set<string>();
    for (const [swWorkId, swState] of swarmStatesByWork?.entries() ?? []) {
        const sub = buildWorkScopeDrafts({
            swarmData: swState,
            nowData,
            orcaOnline,
            workMap,
            diffByCheckoutKey,
            theme,
        });
        // 在「全仓此刻蜂群」视角下，只展示有在动/待拍板/已交稿的活跃专家团，不把纯未开工待命团铺满全仓页
        const activeTeamDrafts = sub.drafts.filter((d) => d.colAIds.length > 0 || d.colBIds.length > 0);
        if (activeTeamDrafts.length > 0) {
            handledWorksWithSwarmDetail.add(swWorkId);
            for (const d of activeTeamDrafts) {
                for (const nid of [...d.colAIds, ...d.colBIds]) {
                    const n = sub.nodesById.get(nid);
                    if (n) nodesById.set(nid, n);
                }
                // 全仓视角默认不挂未开工待命胶囊（切到该 Work 编排全景可展开全拓扑）
                draftsByKey.set(`sw:${swWorkId}:${d.id}`, {
                    ...d,
                    standbyIds: [],
                    intraEdges: d.intraEdges.filter(
                        (e) => d.colAIds.includes(e.from) || d.colBIds.includes(e.from),
                    ),
                });
            }
        }
    }

    const activeBranches = new Set<string>();

    // 1) 等你拍板项（评审板、撞号、蜂群待决、waiting 会话）
    for (const wItem of nowData?.waitingForOwner ?? []) {
        if (wItem.kind === "agent") {
            const targetWork = wItem.agent.swarmWorkId ?? wItem.agent.workId;
            if (targetWork && handledWorksWithSwarmDetail.has(targetWork)) continue;
            const draft = ensureWorkDraft(targetWork);
            const untracked = targetWork === null || (configuredSwarmWorks.has(targetWork) && wItem.agent.rule !== "swarm");
            const node = makeLiveAgentNode({
                agent: wItem.agent,
                squadId: draft.id,
                squadLabel: draft.name,
                untracked,
                orcaOnline,
                workMap,
                diffByCheckoutKey,
            });
            if (wItem.agent.branch) activeBranches.add(wItem.agent.branch);
            nodesById.set(node.id, node);
            draft.colAIds.push(node.id);
            continue;
        }
        const itemWorkId = wItem.kind === "conflict" ? null : wItem.workId;
        if (itemWorkId && handledWorksWithSwarmDetail.has(itemWorkId) && wItem.kind !== "conflict") {
            // swarm-wait 节点若未在上面出现则补入该 Work 第一个活跃团
            if (wItem.kind === "swarm") {
                const firstTeam = [...draftsByKey.values()].find((d) => d.workId === itemWorkId);
                if (firstTeam && !nodesById.has(wItem.item.id)) {
                    const gNode = makeWaitingRecordNode({item: wItem, squadId: firstTeam.id, squadLabel: firstTeam.name});
                    nodesById.set(gNode.id, gNode);
                    firstTeam.colAIds.unshift(gNode.id);
                }
            }
            continue;
        }
        const draft = ensureWorkDraft(itemWorkId);
        const node = makeWaitingRecordNode({item: wItem, squadId: draft.id, squadLabel: draft.name});
        nodesById.set(node.id, node);
        draft.colAIds.push(node.id);
    }

    // 2) 正在干活的 Orca 会话
    for (const agent of nowData?.workingNow ?? []) {
        const targetWork = agent.swarmWorkId ?? agent.workId;
        if (agent.branch) activeBranches.add(agent.branch);
        if (targetWork && handledWorksWithSwarmDetail.has(targetWork)) continue;
        const draft = ensureWorkDraft(targetWork);
        const untracked = targetWork === null || (configuredSwarmWorks.has(targetWork) && agent.rule !== "swarm");
        const node = makeLiveAgentNode({
            agent,
            squadId: draft.id,
            squadLabel: draft.name,
            untracked,
            orcaOnline,
            workMap,
            diffByCheckoutKey,
        });
        nodesById.set(node.id, node);
        draft.colAIds.push(node.id);
    }

    // 3) 近 24h 分支交付（去重已在跑的分支 & master 本身；每团限制历史已合入展示条数，防止 40 条历史提交拉成巨型长条）
    const mergedCountInDraft = new Map<string, number>();
    for (const dItem of nowData?.recentDelivered ?? []) {
        if (dItem.kind !== "branch") continue;
        if (dItem.branch === "master" || dItem.branch === "main") continue;
        if (activeBranches.has(dItem.branch)) continue;
        const targetWork = dItem.swarmWorkId ?? dItem.workId;
        let draft: SquadDraft | undefined;
        if (targetWork && handledWorksWithSwarmDetail.has(targetWork)) {
            draft = [...draftsByKey.values()].find((d) => d.workId === targetWork);
        } else {
            // 若该已合入分支所属 Work 当前既无在跑代理也无待拍板，仅保留最多 2 个最新非活跃交付团，避免全仓图谱被纯历史铺满
            if (dItem.merged && !draftsByKey.has(targetWork ?? "__unassigned__") && draftsByKey.size >= 4) {
                continue;
            }
            draft = ensureWorkDraft(targetWork);
        }
        if (!draft) continue;

        if (dItem.merged) {
            const seenMerged = mergedCountInDraft.get(draft.id) ?? 0;
            if (seenMerged >= GRAPH_METRICS.maxMergedBranchesPerRepoSquad) {
                draft.foldedMergedCount += 1;
                continue;
            }
            mergedCountInDraft.set(draft.id, seenMerged + 1);
        } else if (draft.colBIds.length >= GRAPH_METRICS.maxRowsPerSquadCol) {
            continue;
        }

        const bNode = makeDeliveredBranchNode({
            item: dItem,
            squadId: draft.id,
            squadLabel: draft.name,
            diffByCheckoutKey,
        });
        nodesById.set(bNode.id, bNode);
        draft.colBIds.push(bNode.id);
    }

    // 4) 若全仓完全空闲（0 在跑、0 待拍板、0 近 24h 分支），但存在已登记蜂群摘要或完全空仓，给出诚实待命分组框，绝不空白崩溃
    if (draftsByKey.size === 0) {
        if ((nowData?.swarms.length ?? 0) > 0) {
            for (const sw of nowData!.swarms) {
                draftsByKey.set(`idle-sw:${sw.workId}`, {
                    id: `idle-sw:${sw.workId}`,
                    name: sw.title.length > 18 ? `${sw.title.slice(0, 17)}…` : sw.title,
                    workTag: sw.workNumber,
                    workId: sw.workId,
                    purpose: `共 ${sw.totalNodes} 节点已登记（已交稿 ${sw.deliveredNodes} · 总装 ${sw.mergedNodes}/${sw.trainTotal}）`,
                    colAIds: [],
                    colBIds: [],
                    standbyIds: [],
                    foldedMergedCount: sw.mergedNodes,
                    intraEdges: [],
                });
            }
        } else {
            draftsByKey.set("repo-idle", {
                id: "repo-idle",
                name: "全仓工作树待命中",
                workTag: "neuro-book",
                workId: null,
                purpose: orcaOnline
                    ? "当前 Orca 无活跃代理会话，评审板无待答事项。"
                    : "未连上 Orca 守护进程，且暂无保留的本仓会话快照。",
                colAIds: [],
                colBIds: [],
                standbyIds: [],
                foldedMergedCount: 0,
                intraEdges: [],
            });
        }
    }

    // 排序：有待拍板与在动代理的专家团排最上
    const ordered = [...draftsByKey.values()].sort((a, b) => {
        const score = (d: SquadDraft) => (d.colAIds.length > 0 ? 0 : d.colBIds.length > 0 ? 1 : 2);
        return score(a) - score(b);
    });

    return {
        nodesById,
        drafts: rebalanceDraftSquads(ordered, nodesById),
    };
}

/**
 * 构建完整四层左→右活态裂变图谱几何布局与走廊贝塞尔路径。
 */
export function buildSwarmLiveGraph(input: BuildSwarmGraphInput): SwarmGraphLayout {
    const nowMs = input.nowMs ?? Date.now();
    const theme = input.theme ?? "light";
    const expandedSet = input.expandedSquadIds ?? new Set<string>();
    const workMap = workTitleMap(input.works);

    const orcaSource = input.nowData?.sources.orca ?? null;
    const gitSource = input.nowData?.sources.git ?? null;
    const orcaOnline = orcaSource ? orcaSource.available : true;
    const orcaError = orcaSource?.error ?? null;
    const orcaFetchedAt = orcaSource?.fetchedAt ?? null;
    const gitAvailable = gitSource ? gitSource.available : true;
    const gitFetchedAt = gitSource?.fetchedAt ?? null;

    const built = input.scope.kind === "work" && input.swarmData
        ? buildWorkScopeDrafts({
            swarmData: input.swarmData,
            nowData: input.nowData,
            orcaOnline,
            workMap,
            diffByCheckoutKey: input.diffByCheckoutKey,
            theme,
        })
        : buildRepoScopeDrafts({
            nowData: input.nowData,
            swarmStatesByWork: input.swarmStatesByWork,
            orcaOnline,
            workMap,
            diffByCheckoutKey: input.diffByCheckoutKey,
            theme,
        });

    const {nodesById, drafts} = built;
    const placedSquads: PlacedGraphSquad[] = [];
    const placedNodes = new Map<string, PlacedGraphNode>();
    const edges: SwarmGraphEdge[] = [];

    const twoColWidth = GRAPH_METRICS.padX * 2 + GRAPH_METRICS.cardW + GRAPH_METRICS.colGap + GRAPH_METRICS.deliveredCardW;
    const oneColWidth = GRAPH_METRICS.padX * 2 + GRAPH_METRICS.cardW;
    const anySquadHasTwoCols = drafts.some((d) => {
        const exp = expandedSet.has(d.id);
        const stCount = exp ? d.standbyIds.length : 0;
        return d.colBIds.length > 0 || (d.colAIds.length === 0 && stCount > 1);
    });

    let cursorY = 20;
    let maxSquadRight = GRAPH_METRICS.squadX + oneColWidth;
    let totalStandbyCount = 0;
    const expandableSquadIds: string[] = [];

    for (const draft of drafts) {
        totalStandbyCount += draft.standbyIds.length;
        if (draft.standbyIds.length > 0) expandableSquadIds.push(draft.id);

        const isExpanded = expandedSet.has(draft.id);
        const activeStandbyIds = isExpanded ? draft.standbyIds : [];
        let colAIds = [...draft.colAIds];
        let colBIds = [...draft.colBIds];

        if (activeStandbyIds.length > 0) {
            if (colAIds.length === 0 && colBIds.length === 0 && activeStandbyIds.length >= 2) {
                const half = Math.ceil(activeStandbyIds.length / 2);
                colAIds = activeStandbyIds.slice(0, half);
                colBIds = activeStandbyIds.slice(half);
            } else {
                colAIds = [...colAIds, ...activeStandbyIds];
            }
        }

        const summaryText = summarizeSquadCounts(
            {colAIds, colBIds, standbyIds: draft.standbyIds, foldedMergedCount: draft.foldedMergedCount},
            nodesById,
            orcaOnline,
        );
        const squadModel: SwarmGraphSquad = {
            id: draft.id,
            name: draft.name,
            workTag: draft.workTag,
            workId: draft.workId,
            purpose: draft.purpose,
            summaryText,
            colAIds,
            colBIds,
            standbyIds: draft.standbyIds,
            standbyCount: draft.standbyIds.length,
            foldedMergedCount: draft.foldedMergedCount,
            expanded: isExpanded,
        };

        const isFoldedEmpty = colAIds.length === 0 && colBIds.length === 0;
        if (isFoldedEmpty) {
            const w = input.scope.kind === "work" || anySquadHasTwoCols ? twoColWidth : oneColWidth;
            const h = GRAPH_METRICS.foldedSquadH;
            placedSquads.push({
                id: draft.id,
                squad: squadModel,
                x: GRAPH_METRICS.squadX,
                y: cursorY,
                w,
                h,
                portY: FINITE(cursorY + h / 2),
                folded: true,
                standbyOnly: draft.standbyIds.length > 0,
                memberIds: [],
            });
            maxSquadRight = Math.max(maxSquadRight, GRAPH_METRICS.squadX + w);
            cursorY += h + GRAPH_METRICS.squadGap;
            continue;
        }

        const hasColB = colBIds.length > 0;
        const frameW = hasColB || input.scope.kind === "work" ? twoColWidth : oneColWidth;
        const innerTop = cursorY + GRAPH_METRICS.headH;

        let yA = innerTop;
        const colABoxes: PlacedGraphNode[] = [];
        for (const nid of colAIds) {
            const node = nodesById.get(nid);
            if (!node) continue;
            const nh = cardHeightOfKind(node.kind);
            const box: PlacedGraphNode = {
                id: nid,
                node,
                squadId: draft.id,
                x: GRAPH_METRICS.squadX + GRAPH_METRICS.padX,
                y: yA,
                w: GRAPH_METRICS.cardW,
                h: nh,
            };
            placedNodes.set(nid, box);
            colABoxes.push(box);
            yA += nh + GRAPH_METRICS.rowGap;
        }
        const colAH = colABoxes.length > 0 ? yA - innerTop - GRAPH_METRICS.rowGap : 0;

        let yB = innerTop;
        const colBBoxes: PlacedGraphNode[] = [];
        const colBX = GRAPH_METRICS.squadX + GRAPH_METRICS.padX + GRAPH_METRICS.cardW + GRAPH_METRICS.colGap;
        for (const nid of colBIds) {
            const node = nodesById.get(nid);
            if (!node) continue;
            const nh = cardHeightOfKind(node.kind);
            const box: PlacedGraphNode = {
                id: nid,
                node,
                squadId: draft.id,
                x: colBX,
                y: yB,
                w: GRAPH_METRICS.deliveredCardW,
                h: nh,
            };
            placedNodes.set(nid, box);
            colBBoxes.push(box);
            yB += nh + GRAPH_METRICS.rowGap;
        }
        const colBH = colBBoxes.length > 0 ? yB - innerTop - GRAPH_METRICS.rowGap : 0;

        // 若左列存在需跨过右列直连第 4 层的节点，在框底预留干净走线走廊，杜绝线条横穿右列卡片
        const needsBottomCorridor = colABoxes.length > 0 && colBBoxes.length > 0;
        const contentH = Math.max(colAH, colBH) + (needsBottomCorridor ? GRAPH_METRICS.bottomCorridorLaneH : 0);
        const frameH = GRAPH_METRICS.headH + contentH + GRAPH_METRICS.padBottom;
        const portY = colABoxes.length > 0
            ? FINITE((colABoxes[0]!.y + colABoxes[colABoxes.length - 1]!.y + colABoxes[colABoxes.length - 1]!.h) / 2)
            : FINITE(cursorY + frameH / 2);

        placedSquads.push({
            id: draft.id,
            squad: squadModel,
            x: GRAPH_METRICS.squadX,
            y: cursorY,
            w: frameW,
            h: frameH,
            portY,
            folded: false,
            standbyOnly: draft.colAIds.length === 0 && draft.colBIds.length === 0,
            memberIds: [...colAIds, ...colBIds],
        });
        maxSquadRight = Math.max(maxSquadRight, GRAPH_METRICS.squadX + frameW);
        cursorY += frameH + GRAPH_METRICS.squadGap;
    }

    const totalSquadsBottom = Math.max(260, cursorY - GRAPH_METRICS.squadGap);
    const terminalX = maxSquadRight + GRAPH_METRICS.corridorGap;
    const gate3Y = Math.round(Math.max(44, totalSquadsBottom * 0.28 - GRAPH_METRICS.gate3H / 2));
    const masterY = Math.round(
        Math.max(
            gate3Y + GRAPH_METRICS.gate3H + GRAPH_METRICS.terminalGapY,
            Math.min(
                Math.max(gate3Y + GRAPH_METRICS.gate3H + GRAPH_METRICS.terminalGapY, totalSquadsBottom - GRAPH_METRICS.masterH - 12),
                totalSquadsBottom * 0.68 - GRAPH_METRICS.masterH / 2,
            ),
        ),
    );
    const worldH = Math.max(560, totalSquadsBottom + 28, masterY + GRAPH_METRICS.masterH + 28);
    const worldW = terminalX + GRAPH_METRICS.terminalW + 28;

    // 汇总实时计数以填充第 1 层 NeuroBook Chief 与第 4 层终站
    const allMemberNodes = [...placedNodes.values()].map((p) => p.node);
    const activeWorkerNodes = allMemberNodes.filter((n) => n.tone === "running" || n.tone === "quiet");
    const snapshotWorkerNodes = allMemberNodes.filter((n) => n.tone === "snapshot");
    const quietWorkerNodes = allMemberNodes.filter((n) => n.tone === "quiet");
    const gateNodes = allMemberNodes.filter((n) => n.kind === "gate");
    const delivered2xNodes = allMemberNodes.filter((n) => n.kind === "delivered" || (n.tone === "delivered" && n.kind !== "terminal"));
    const activeSquadCount = placedSquads.filter((s) => !s.folded).length;

    const orcaAgeText = orcaOnline
        ? formatSourceAge(orcaFetchedAt, "Orca", nowMs)
        : `Orca 断连${orcaFetchedAt ? `（${relativeTime(orcaFetchedAt)}快照）` : ""}`;
    const gitAgeText = gitAvailable
        ? formatSourceAge(gitFetchedAt, "git", nowMs)
        : "git 暂不可读";

    let chiefAction: string;
    if (!orcaOnline) {
        chiefAction = `未连上 Orca（${orcaError ?? "保留上次快照"}）· git 与评审板仍实时可用`;
    } else if (activeWorkerNodes.length > 0) {
        chiefAction = `正在统筹 ${Math.max(1, activeSquadCount)} 个专家团并行推进${gateNodes.length > 0 ? `，${gateNodes.length} 项等你拍板` : ""}`;
    } else if (gateNodes.length > 0 || delivered2xNodes.length > 0) {
        const parts: string[] = ["当前 0 代理在动"];
        if (gateNodes.length > 0) parts.push(`${gateNodes.length} 项待拍板`);
        if (delivered2xNodes.length > 0) parts.push(`${delivered2xNodes.length} 份成果待审计`);
        chiefAction = parts.join(" · ");
    } else {
        chiefAction = "当前 0 代理在动 · 全仓工作树空闲待命";
    }

    const chiefTone: SwarmGraphTone = !orcaOnline
        ? "snapshot"
        : activeWorkerNodes.length > 0
            ? "running"
            : "merged";

    const chiefNode: SwarmGraphNode = {
        id: "chief",
        kind: "chief",
        tone: chiefTone,
        title: "NeuroBook Chief",
        workTag: input.scope.kind === "work" ? `${workLabel(input.scope.workId)} 调度中枢` : "neuro-book 主仓",
        shortBadge: "总调度",
        squadId: null,
        squadLabel: "总调度核心",
        untracked: false,
        actionText: chiefAction,
        warnAction: !orcaOnline,
        footLeftText: "",
        diffCounts: null,
        footRightText: `${orcaAgeText} · ${gitAgeText}`,
        thumbUrl: null,
        shotCountLabel: null,
        terminalIcon: null,
        sessionId: null,
        checkoutKey: null,
        branch: null,
        worktreeName: null,
        workId: input.scope.kind === "work" ? input.scope.workId : null,
        taskId: null,
        artifactId: null,
        swarmWorkId: input.scope.kind === "work" ? input.scope.workId : null,
        swarmNodeId: null,
        chiefChips: {
            waitingCount: gateNodes.length,
            quietAgents: quietWorkerNodes.slice(0, 2).map((qn) => ({
                nodeId: qn.id,
                label: `${qn.shortBadge ?? "会话"} 静默`,
            })),
        },
        links: [
            {label: "查看全部工作树", href: "/live/checkouts"},
            {label: "查看会话与通知", href: "/live/sessions"},
        ],
        staticSteps: [
            {
                time: shortClock(orcaFetchedAt ?? gitFetchedAt),
                kind: orcaOnline ? "采样" : "断连",
                live: orcaOnline && activeWorkerNodes.length > 0,
                warn: !orcaOnline,
                text: chiefAction,
            },
            ...activeWorkerNodes.slice(0, 5).map((wn) => ({
                time: wn.shortBadge ?? "在动",
                kind: wn.untracked ? "编排外" : "实干",
                text: `${wn.title}：${wn.actionText}`,
            })),
            ...gateNodes.slice(0, 3).map((gn) => ({
                time: gn.shortBadge ?? "拍板",
                kind: "待拍板",
                warn: true,
                text: `${gn.title}：${gn.actionText}`,
            })),
        ],
    };

    const chiefY = Math.round(Math.max(32, (totalSquadsBottom + 20) / 2 - GRAPH_METRICS.chiefH / 2));
    const chiefBox: PlacedGraphNode = {
        id: "chief",
        node: chiefNode,
        squadId: null,
        x: GRAPH_METRICS.chiefX,
        y: chiefY,
        w: GRAPH_METRICS.chiefW,
        h: GRAPH_METRICS.chiefH,
    };
    placedNodes.set("chief", chiefBox);

    // 第 4 层终站 A：独立审计与待验收
    const auditQueueLabels = delivered2xNodes.map((n) => n.shortBadge ?? n.title).slice(0, 3);
    const gate3Node: SwarmGraphNode = {
        id: "gate-3",
        kind: "terminal",
        tone: "delivered",
        title: "独立审计与待验收",
        workTag: "双轨还原门禁",
        shortBadge: "Gate 3",
        squadId: null,
        squadLabel: "独立质量审查团",
        untracked: false,
        actionText: delivered2xNodes.length > 0
            ? `${delivered2xNodes.length} 份已交稿待核验${activeWorkerNodes.length > 0 ? ` · ${activeWorkerNodes.length} 条活跃流汇入中` : ""}`
            : activeWorkerNodes.length > 0
                ? `${activeWorkerNodes.length} 条活跃流推进中 · 待交稿送审`
                : "当前无排队待审稿件 · 审计通道就绪",
        warnAction: false,
        footLeftText: "",
        diffCounts: null,
        footRightText: auditQueueLabels.length > 0 ? `${auditQueueLabels.join(" · ")} 候审` : "12 锚点 + 0ms 瞬切门禁",
        thumbUrl: null,
        shotCountLabel: null,
        terminalIcon: "shield-check",
        sessionId: null,
        checkoutKey: null,
        branch: null,
        worktreeName: null,
        workId: input.scope.kind === "work" ? input.scope.workId : null,
        taskId: null,
        artifactId: null,
        swarmWorkId: input.scope.kind === "work" ? input.scope.workId : null,
        swarmNodeId: null,
        links: [{label: "产物与评审板列表", href: "/artifacts"}],
        staticSteps: delivered2xNodes.length > 0
            ? delivered2xNodes.map((dn) => ({
                time: dn.shortBadge ?? "待审",
                kind: dn.shotCountLabel ?? "交稿",
                live: true,
                text: `${dn.title}（${dn.actionText}）`,
            }))
            : [{time: "就绪", kind: "门禁", text: "等待在制工作树完成自检与 2× 实拍后进入独立审计"}],
    };

    // 第 4 层终站 B：合入 master
    const recentMergedBranches = (input.nowData?.recentDelivered ?? []).filter(
        (d): d is Extract<NowDeliveredItem, {kind: "branch"}> => d.kind === "branch" && d.merged,
    );
    const latestMasterTip = recentMergedBranches.find((b) => b.branch === "master") ?? recentMergedBranches[0] ?? null;
    const integrationHead = input.swarmData?.snapshot.integrationBranch.headSha ?? null;
    const masterActionText = latestMasterTip
        ? `最近合入：${latestMasterTip.subject}`
        : integrationHead
            ? `总装分支 HEAD ${integrationHead.slice(0, 8)} · 等待合龙`
            : "近 24 小时无新合入提交 · 主线保持干净";
    const masterFootText = latestMasterTip
        ? `HEAD ${latestMasterTip.sha.slice(0, 8)} · ${relativeTime(latestMasterTip.at)}`
        : integrationHead
            ? `HEAD ${integrationHead.slice(0, 8)}`
            : gitAgeText;

    const masterNode: SwarmGraphNode = {
        id: "master-merge",
        kind: "terminal",
        tone: "merged",
        title: "合入 master",
        workTag: "主线终站",
        shortBadge: "master",
        squadId: null,
        squadLabel: "主分支交付汇流",
        untracked: false,
        actionText: masterActionText,
        warnAction: false,
        footLeftText: "",
        diffCounts: null,
        footRightText: masterFootText,
        thumbUrl: null,
        shotCountLabel: null,
        terminalIcon: "git-merge",
        sessionId: null,
        checkoutKey: "main",
        branch: "master",
        worktreeName: "main",
        workId: null,
        taskId: null,
        artifactId: null,
        swarmWorkId: null,
        swarmNodeId: null,
        links: [{label: "查看工作树与领先落后", href: "/live/checkouts"}],
        staticSteps: recentMergedBranches.length > 0
            ? recentMergedBranches.slice(0, 8).map((mb, idx) => ({
                time: relativeTime(mb.at),
                kind: mb.branch === "master" ? "主线" : "已合入",
                live: idx === 0,
                text: `${mb.sha.slice(0, 8)} ${mb.subject}`,
            }))
            : [{time: "主线", kind: "基线", text: masterActionText}],
    };

    const gate3Box: PlacedGraphNode = {
        id: "gate-3",
        node: gate3Node,
        squadId: null,
        x: terminalX,
        y: gate3Y,
        w: GRAPH_METRICS.terminalW,
        h: GRAPH_METRICS.gate3H,
    };
    const masterBox: PlacedGraphNode = {
        id: "master-merge",
        node: masterNode,
        squadId: null,
        x: terminalX,
        y: masterY,
        w: GRAPH_METRICS.terminalW,
        h: GRAPH_METRICS.masterH,
    };
    placedNodes.set("gate-3", gate3Box);
    placedNodes.set("master-merge", masterBox);

    /* ---------------- 构建平滑无断线 SVG 三次贝塞尔走廊路径 ---------------- */
    const squadById = new Map(placedSquads.map((ps) => [ps.id, ps]));

    // 1) Chief → 各专家团主干裂变线 + 团入口 → 团内左列分支线
    placedSquads.forEach((ps, idx) => {
        const ratio = placedSquads.length === 1 ? 0.5 : 0.24 + (idx / (placedSquads.length - 1)) * 0.52;
        const x1 = chiefBox.x + chiefBox.w;
        const y1 = Math.round(chiefBox.y + chiefBox.h * ratio);
        const x2 = ps.x;
        const y2 = Math.round(ps.portY);

        const memberNodes = ps.memberIds.map((id) => placedNodes.get(id)?.node).filter((n): n is SwarmGraphNode => Boolean(n));
        const hasLiveRunning = orcaOnline && memberNodes.some((n) => n.tone === "running");
        const workersOnly = memberNodes.filter((n) => n.kind === "worker");
        const onlyUntracked = workersOnly.length > 0 && workersOnly.every((n) => n.untracked);
        const hasGate = memberNodes.some((n) => n.kind === "gate");
        const hasMergedOnly = memberNodes.length > 0 && memberNodes.every((n) => n.kind === "merged");

        let edgeKind: SwarmGraphEdgeKind = "standby";
        let dashed = ps.folded || ps.standbyOnly || !orcaOnline;
        let flow = false;

        if (!ps.folded && !ps.standbyOnly) {
            if (hasLiveRunning) {
                edgeKind = onlyUntracked ? "untracked" : "live";
                dashed = onlyUntracked;
                flow = true;
            } else if (hasGate) {
                edgeKind = "gate";
                dashed = false;
            } else if (hasMergedOnly) {
                edgeKind = "merged";
                dashed = false;
            } else {
                edgeKind = "delivered";
                dashed = !orcaOnline && workersOnly.length > 0;
            }
        }

        edges.push({
            id: `e:chief->${ps.id}`,
            from: "chief",
            to: `squad:${ps.id}`,
            squadId: ps.id,
            path: cubicPath(x1, y1, x2, y2, 0.52),
            tip: arrowTip(x2, y2),
            kind: edgeKind,
            trunk: true,
            dashed,
            flow,
        });

        // 团入口 → 左列各节点
        for (const nid of ps.squad.colAIds) {
            const nb = placedNodes.get(nid);
            if (!nb) continue;
            const nx = nb.x;
            const ny = Math.round(nb.y + nb.h / 2);
            const n = nb.node;
            const isStandby = n.kind === "standby";
            const nKind: SwarmGraphEdgeKind = isStandby
                ? "standby"
                : n.untracked
                    ? "untracked"
                    : n.kind === "gate"
                        ? "gate"
                        : n.tone === "running"
                            ? "live"
                            : "delivered";
            edges.push({
                id: `e:squad:${ps.id}->${nid}`,
                from: `squad:${ps.id}`,
                to: nid,
                squadId: ps.id,
                path: cubicPath(ps.x, y2, nx, ny, 0.48),
                tip: null,
                kind: nKind,
                trunk: false,
                dashed: n.untracked || isStandby || n.tone === "snapshot",
                flow: orcaOnline && n.tone === "running",
            });
        }

        // 若该团没有左列、只有右列（例如仅含已交稿/已合入卡片），由团入口平滑连至右列节点
        if (ps.squad.colAIds.length === 0) {
            for (const nid of ps.squad.colBIds) {
                const nb = placedNodes.get(nid);
                if (!nb) continue;
                edges.push({
                    id: `e:squad:${ps.id}->${nid}`,
                    from: `squad:${ps.id}`,
                    to: nid,
                    squadId: ps.id,
                    path: cubicPath(ps.x, y2, nb.x, Math.round(nb.y + nb.h / 2), 0.45),
                    tip: null,
                    kind: nb.node.kind === "merged" ? "merged" : "delivered",
                    trunk: false,
                    dashed: nb.node.kind === "standby",
                    flow: false,
                });
            }
        }
    });

    // 2) 团内同列/跨列依赖连线
    for (const draft of drafts) {
        for (const ie of draft.intraEdges) {
            const a = placedNodes.get(ie.from);
            const b = placedNodes.get(ie.to);
            if (!a || !b) continue;
            let path: string;
            let tip: string;
            if (Math.abs(a.x - b.x) < 10 && b.y > a.y) {
                const x = Math.round(a.x + 32);
                path = `M ${x} ${FINITE(a.y + a.h)} L ${x} ${FINITE(b.y)}`;
                tip = arrowTip(x, b.y, "down");
            } else {
                const x1 = a.x + a.w;
                const y1 = Math.round(a.y + a.h / 2);
                const x2 = b.x;
                const y2 = Math.round(b.y + b.h / 2);
                path = cubicPath(x1, y1, x2, y2, 0.46);
                tip = arrowTip(x2, y2);
            }
            edges.push({
                id: `e:${ie.from}->${ie.to}`,
                from: ie.from,
                to: ie.to,
                squadId: a.squadId ?? b.squadId,
                path,
                tip,
                kind: ie.kind,
                trunk: false,
                dashed: ie.dashed,
                flow: ie.flow,
            });
        }
    }

    // 3) 各团成果、活跃流与折叠待命团 → 第 4 层终站（`gate-3` 或 `master-merge`）
    type OutgoingSpec = {
        fromId: string;
        fromIsSquad?: boolean;
        squadId: string | null;
        startX: number;
        startY: number;
        laneY?: number;
        corridorExitX?: number;
        targetId: "gate-3" | "master-merge";
        kind: SwarmGraphEdgeKind;
        dashed: boolean;
        flow: boolean;
    };
    const outgoing: OutgoingSpec[] = [];

    for (const ps of placedSquads) {
        if (ps.folded) {
            outgoing.push({
                fromId: `squad:${ps.id}`,
                fromIsSquad: true,
                squadId: ps.id,
                startX: ps.x + ps.w,
                startY: Math.round(ps.portY),
                targetId: "gate-3",
                kind: "standby",
                dashed: true,
                flow: false,
            });
            continue;
        }

        const colBBoxes = ps.squad.colBIds.map((id) => placedNodes.get(id)).filter((b): b is PlacedGraphNode => Boolean(b));
        const corridorExitX = ps.x + ps.w + 12;

        // 右列节点直接汇入 Gate 3 或 合入 master
        for (const bBox of colBBoxes) {
            const isMerged = bBox.node.kind === "merged" || bBox.node.tone === "merged";
            const isWorkerInColB = bBox.node.kind === "worker" && (bBox.node.tone === "running" || bBox.node.tone === "quiet" || bBox.node.tone === "snapshot");
            outgoing.push({
                fromId: bBox.id,
                squadId: ps.id,
                startX: bBox.x + bBox.w,
                startY: Math.round(bBox.y + bBox.h / 2),
                targetId: isMerged ? "master-merge" : "gate-3",
                kind: isMerged
                    ? "merged"
                    : bBox.node.kind === "standby"
                        ? "standby"
                        : bBox.node.untracked
                            ? "untracked"
                            : isWorkerInColB && bBox.node.tone === "running"
                                ? "live"
                                : "delivered",
                dashed: bBox.node.kind === "standby" || bBox.node.untracked || bBox.node.tone === "snapshot",
                flow: orcaOnline && bBox.node.tone === "running",
            });
        }

        // 左列在动/静默/待命节点（不含已有同团下游连线的节点）经避让走廊汇入 Gate 3
        const hasOutgoingIntra = new Set(edges.map((e) => e.from));
        for (const nid of ps.squad.colAIds) {
            if (hasOutgoingIntra.has(nid)) continue;
            const aBox = placedNodes.get(nid);
            if (!aBox) continue;
            const n = aBox.node;
            // 待拍板卡停在团内等待主人裁决，不越闸汇入终站
            if (n.kind === "gate") continue;

            const midY = Math.round(aBox.y + aBox.h / 2);
            const blockedByColB = colBBoxes.some((bb) => midY >= bb.y - 6 && midY <= bb.y + bb.h + 6);
            const laneY = blockedByColB ? Math.round(ps.y + ps.h - 10) : undefined;
            const isStandby = n.kind === "standby";

            outgoing.push({
                fromId: aBox.id,
                squadId: ps.id,
                startX: aBox.x + aBox.w,
                startY: midY,
                laneY,
                corridorExitX,
                targetId: "gate-3",
                kind: isStandby
                    ? "standby"
                    : n.untracked
                        ? "untracked"
                        : n.tone === "quiet"
                            ? "gate"
                            : n.tone === "running"
                                ? "live"
                                : "delivered",
                dashed: isStandby || n.untracked || n.tone === "quiet" || n.tone === "snapshot",
                flow: orcaOnline && n.tone === "running",
            });
        }
    }

    // 按源 Y 排序后均匀分配终站左侧锚点，减少连线交叉
    for (const targetId of ["gate-3", "master-merge"] as const) {
        const tBox = targetId === "gate-3" ? gate3Box : masterBox;
        const group = outgoing
            .filter((o) => o.targetId === targetId)
            .sort((a, b) => (a.laneY ?? a.startY) - (b.laneY ?? b.startY));

        group.forEach((item, idx) => {
            const ratio = group.length === 1 ? 0.5 : 0.16 + (idx / (group.length - 1)) * 0.68;
            const x2 = tBox.x;
            const y2 = Math.round(tBox.y + tBox.h * ratio);
            let path: string;
            if (item.corridorExitX !== undefined) {
                const exitX = FINITE(item.corridorExitX);
                const yLane = FINITE(item.laneY ?? item.startY);
                const cSpan = FINITE(Math.max(32, (x2 - exitX) * 0.56));
                if (item.laneY !== undefined && Math.abs(item.laneY - item.startY) > 6) {
                    const stepX = FINITE(item.startX + 14);
                    path = `M ${FINITE(item.startX)} ${FINITE(item.startY)} C ${stepX} ${FINITE(item.startY)}, ${stepX} ${yLane}, ${FINITE(stepX + 14)} ${yLane} L ${exitX} ${yLane} C ${FINITE(exitX + cSpan)} ${yLane}, ${FINITE(x2 - cSpan)} ${y2}, ${x2} ${y2}`;
                } else {
                    path = `M ${FINITE(item.startX)} ${yLane} L ${exitX} ${yLane} C ${FINITE(exitX + cSpan)} ${yLane}, ${FINITE(x2 - cSpan)} ${y2}, ${x2} ${y2}`;
                }
            } else {
                path = cubicPath(item.startX, item.startY, x2, y2, 0.46);
            }

            const sq = item.squadId ? squadById.get(item.squadId) : undefined;
            edges.push({
                id: `e:${item.fromId}->${targetId}`,
                from: item.fromId,
                to: targetId,
                squadId: sq?.id ?? item.squadId,
                path,
                tip: arrowTip(x2, y2),
                kind: item.kind,
                trunk: false,
                dashed: item.dashed,
                flow: item.flow,
            });
        });
    }

    // 4) Gate 3 独立审计 ↓ 合入 master 闭环主干线
    const gx = Math.round(gate3Box.x + gate3Box.w / 2);
    edges.push({
        id: "e:gate-3->master-merge",
        from: "gate-3",
        to: "master-merge",
        squadId: null,
        path: `M ${gx} ${FINITE(gate3Box.y + gate3Box.h)} L ${gx} ${FINITE(masterBox.y)}`,
        tip: arrowTip(gx, masterBox.y, "down"),
        kind: "merged",
        trunk: true,
        dashed: false,
        flow: false,
    });

    // 顶部岛头单行状态摘要
    let headerSummary: string;
    if (!orcaOnline) {
        headerSummary = `未连上 Orca${snapshotWorkerNodes.length > 0 ? ` · 保留 ${snapshotWorkerNodes.length} 快照` : ""} · ${gitAgeText}`;
    } else if (input.scope.kind === "work") {
        const activeTeams = placedSquads.filter((s) => !s.folded && !s.standbyOnly).length;
        const standbyTeams = placedSquads.length - activeTeams;
        const parts = [`${activeTeams} 团推进`];
        if (standbyTeams > 0) parts.push(`${standbyTeams} 团待命`);
        if (activeWorkerNodes.length > 0) parts.push(`${activeWorkerNodes.length} 代理在动`);
        else parts.push("0 代理在动");
        headerSummary = parts.join(" · ");
    } else {
        headerSummary = activeWorkerNodes.length > 0
            ? `${Math.max(1, activeSquadCount)} 团并行 · ${activeWorkerNodes.length} 代理在动 · ${orcaAgeText}`
            : `0 代理在动${delivered2xNodes.length > 0 ? ` · ${delivered2xNodes.length} 份成果待审` : ""}${gateNodes.length > 0 ? ` · ${gateNodes.length} 项待拍板` : ""}`;
    }

    // 键盘 ↑/↓ 连续巡检顺序：按专家团从上到下组内节点 → Gate 3 → 合入 master → Chief
    const patrolOrderIds: string[] = [];
    for (const ps of placedSquads) {
        for (const mid of ps.memberIds) {
            if (placedNodes.has(mid)) patrolOrderIds.push(mid);
        }
    }
    patrolOrderIds.push("gate-3", "master-merge", "chief");

    const gateNodeIds = patrolOrderIds.filter((id) => placedNodes.get(id)?.node.kind === "gate");
    const allStandbyExpanded = expandableSquadIds.length > 0 && expandableSquadIds.every((id) => expandedSet.has(id));

    return {
        worldW,
        worldH,
        orcaOnline,
        orcaError,
        orcaFetchedAt,
        gitAvailable,
        gitFetchedAt,
        headerSummary,
        totalStandbyCount,
        allStandbyExpanded,
        gateNodeIds,
        patrolOrderIds,
        placedSquads,
        placedNodes,
        nodeList: [...placedNodes.values()],
        edges,
    };
}

/**
 * 计算悬停、选中或「等你拍板」高亮时的双向因果路径集合（根 → 专家团 → 节点 → 审计 / 合入 master）。
 */
export function computeGraphFocusSets(
    layout: SwarmGraphLayout,
    focusTargetId: string | null,
    gateSpotlight = false,
): SwarmGraphFocusSets | null {
    if (focusTargetId) {
        return mergeFocusTargets(layout, [focusTargetId]);
    }
    if (gateSpotlight && layout.gateNodeIds.length > 0) {
        return mergeFocusTargets(layout, layout.gateNodeIds);
    }
    return null;
}

function mergeFocusTargets(layout: SwarmGraphLayout, targetIds: readonly string[]): SwarmGraphFocusSets {
    const nearNodes = new Set<string>();
    const nearSquads = new Set<string>();
    const nearEdges = new Set<string>();
    const selfIds = new Set<string>(targetIds);

    for (const tid of targetIds) {
        if (tid.startsWith("squad:")) {
            const sqId = tid.slice(6);
            nearSquads.add(sqId);
            nearNodes.add("chief");
            const ps = layout.placedSquads.find((s) => s.id === sqId);
            if (ps) {
                for (const mid of ps.memberIds) nearNodes.add(mid);
            }
            for (const e of layout.edges) {
                if (e.squadId === sqId || e.to === tid || e.from === tid || (ps && ps.memberIds.includes(e.from))) {
                    nearEdges.add(e.id);
                    if (!e.from.startsWith("squad:")) nearNodes.add(e.from);
                    if (!e.to.startsWith("squad:")) nearNodes.add(e.to);
                }
            }
            continue;
        }

        nearNodes.add(tid);
        const box = layout.placedNodes.get(tid);
        if (box?.squadId) nearSquads.add(box.squadId);

        const upQueue = [tid];
        const seenUp = new Set([tid]);
        while (upQueue.length > 0) {
            const cur = upQueue.shift()!;
            for (const e of layout.edges) {
                if (e.to !== cur) continue;
                nearEdges.add(e.id);
                if (e.squadId) nearSquads.add(e.squadId);
                if (!seenUp.has(e.from)) {
                    seenUp.add(e.from);
                    if (!e.from.startsWith("squad:")) nearNodes.add(e.from);
                    else nearSquads.add(e.from.slice(6));
                    upQueue.push(e.from);
                }
            }
        }

        const downQueue = [tid];
        const seenDown = new Set([tid]);
        while (downQueue.length > 0) {
            const cur = downQueue.shift()!;
            for (const e of layout.edges) {
                if (e.from !== cur) continue;
                nearEdges.add(e.id);
                if (e.squadId) nearSquads.add(e.squadId);
                if (!seenDown.has(e.to)) {
                    seenDown.add(e.to);
                    if (!e.to.startsWith("squad:")) nearNodes.add(e.to);
                    else nearSquads.add(e.to.slice(6));
                    downQueue.push(e.to);
                }
            }
        }
    }

    return {selfIds, nearNodes, nearSquads, nearEdges};
}
