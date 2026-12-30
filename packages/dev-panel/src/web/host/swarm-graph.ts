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
    resolveNodeBadgeLabel,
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
 * - 第 2 层（中部）：专家团宣纸分组容器（全仓按 Work + 真实战队归属自动聚合，未匹配分支入独立「未归组提交」框；单项目按 L1 领域战队分组并收拢 `+N 待命` 与已完工静默分组）；
 * - 第 3 层（框内双列）：左列放实时在跑会话、静默提醒与等你拍板决策卡，右列并排放已交稿 `2×` 实拍卡与近期分支提交（默认每团最多 2 条分支，超出以 `+N 条` 展开）；
 * - 第 4 层（最右）：`独立验收与待确认` → `合入 master` 终站；
 * - 强制活跃优先与稳定键排序（在动分组自动置顶按活跃席数降序 + 拓扑原序，其次待拍板分组，再推进中/已交稿分组，最后已完工/待命分组退后半阶；卡按 `startedAt` + `sessionId` / 分支时间 + 分支名），杜绝轮询抖动换位；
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

export type SwarmActiveAgentCard = {
    nodeId: string;
    sessionId: string | null;
    title: string;
    runnerLabel: string;
    actionText: string;
    workTag: string;
    worktreeLabel: string | null;
    elapsedText: string;
    tone: "running" | "quiet";
};

export type SwarmGraphNode = {
    id: string;
    kind: SwarmGraphNodeKind;
    tone: SwarmGraphTone;
    title: string;
    workTag: string;
    shortBadge: string | null;
    /** 模型或运行器短标（如 Gemini Carbon / Claude Sonnet 5.6 / Antigravity），非实时会话为 null。 */
    runnerLabel: string | null;
    runningMinutes: number | null;
    quietMinutes: number | null;
    squadId: string | null;
    squadLabel: string;
    untracked: boolean;
    actionText: string;
    warnAction: boolean;
    footLeftText: string;
    footRightTitle?: string | null;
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
    baseId: string;
    name: string;
    workTag: string;
    workId: string | null;
    purpose: string;
    summaryText: string;
    colAIds: string[];
    colBIds: string[];
    standbyIds: string[];
    standbyCount: number;
    foldedCompletedIds: string[];
    foldedCompletedCount: number;
    foldedMergedCount: number;
    hiddenBranchCount: number;
    branchesExpanded: boolean;
    expanded: boolean;
    activeCount: number;
    gateCount: number;
    receded: boolean;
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
    receded: boolean;
    activeCount: number;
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
    gitError: string | null;
    gitFetchedAt: string | null;
    headerSummary: string;
    activeAgents: SwarmActiveAgentCard[];
    totalStandbyCount: number;
    allStandbyExpanded: boolean;
    gateNodeIds: string[];
    patrolOrderIds: string[];
    placedSquads: PlacedGraphSquad[];
    placedNodes: Map<string, PlacedGraphNode>;
    nodeList: PlacedGraphNode[];
    edges: SwarmGraphEdge[];
    /** 单 Work 作用域尚未拿到 swarmData 时的加载占位标识（供控制器区分真实消失与初始等待）。 */
    isPendingPlaceholder?: boolean;
};

export type BuildSwarmGraphInput = {
    scope: SwarmGraphScope;
    nowData: NowData | null;
    swarmData?: SwarmApiStateData | null;
    /** 全仓视图下可选挂载的已预取蜂群详情（用于点亮真实 2× 缩略图与战队归组）。 */
    swarmStatesByWork?: ReadonlyMap<string, SwarmApiStateData>;
    works?: readonly OverviewWork[] | null;
    expandedSquadIds?: ReadonlySet<string>;
    /** 右列超出默认 2 条分支时已点击 `+N 条` 展开的专家团 ID 集合。 */
    expandedBranchSquadIds?: ReadonlySet<string>;
    /** 当前选中的节点或分组 ID：包含当前选中节点的纯已完工分组不会在轮询中被自动收折。 */
    selectedId?: string | null;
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
    headH: 36,
    padBottom: 10,
    /** 组内间距 7px <= 0.5 × 组间距 14px（满足 Gate 3 工程清单分组层级比例）。 */
    rowGap: 7,
    squadGap: 14,
    foldedSquadH: 48,
    corridorGap: 78,
    terminalW: 226,
    gate3H: 112,
    masterH: 100,
    terminalGapY: 48,
    /** 单团单列软上限：超出时自动双列均衡或分片，杜绝巨型竖长条。 */
    maxRowsPerSquadCol: 5,
    /** 单团右列默认展示的最近分支记录上限（超出收进 `+N 条` 可点胶囊，绝不静默丢弃）。 */
    defaultVisibleBranchesPerSquad: 2,
    /** 连续无新动作超过该分钟数标为暖琥珀静默提醒。 */
    quietThresholdMinutes: 25,
} as const;

const FINITE = (v: number): number => (Number.isFinite(v) ? Math.round(v * 10) / 10 : 0);

export function cardHeightOfKind(kind: SwarmGraphNodeKind, hasThumb = true): number {
    if (kind === "chief") return GRAPH_METRICS.chiefH;
    if (kind === "terminal") return GRAPH_METRICS.gate3H;
    if (kind === "delivered") return hasThumb ? 110 : 92;
    if (kind === "gate") return 94;
    if (kind === "merged") return 96;
    if (kind === "standby") return 92;
    return 104;
}

const RUNNER_DISPLAY_MAP: Readonly<Record<string, string>> = {
    antigravity: "Antigravity",
    agy: "Antigravity",
    claude: "Claude",
    "claude-code": "Claude",
    codex: "Codex",
    omp: "OMP",
    gemini: "Gemini",
};

/** 将实时 Orca 会话的 `model` / `agentType` 归一化为紧凑易读的模型或运行器短标（缺失 model 时稳健回退运行器名）。 */
export function formatAgentRunnerLabel(agentType: string, model?: string | null): string {
    const rawModel = model?.trim() ?? "";
    if (rawModel) {
        const lower = rawModel.toLowerCase();
        // 已是人类可读名称（如 "Gemini Carbon"、"Claude Sonnet 5.6"、"Opus 5.6"）直接保留
        if (/\s/u.test(rawModel)) return rawModel;
        const claudeMatch = /^claude-(opus|sonnet|haiku)-(\d+)[.-](\d+)/u.exec(lower);
        if (claudeMatch) {
            const tier = claudeMatch[1]![0]!.toUpperCase() + claudeMatch[1]!.slice(1);
            return `Claude ${tier} ${claudeMatch[2]}.${claudeMatch[3]}`;
        }
        const geminiCodename = /^gemini-(?:\d+(?:\.\d+)?-)?(neon|carbon|helium|hydrogen|argon)(?:-([a-z0-9]+))?/u.exec(lower);
        if (geminiCodename) {
            const family = geminiCodename[1]![0]!.toUpperCase() + geminiCodename[1]!.slice(1);
            return `Gemini ${family}`;
        }
        const geminiVersioned = /^gemini-(\d+(?:\.\d+)?)-(pro|flash)(?:-([a-z0-9]+))?/u.exec(lower);
        if (geminiVersioned) {
            const family = geminiVersioned[2]![0]!.toUpperCase() + geminiVersioned[2]!.slice(1);
            return `Gemini ${geminiVersioned[1]} ${family}`;
        }
        const geminiPlain = /^gemini-(pro|flash)(?:-([a-z0-9]+))?/u.exec(lower);
        if (geminiPlain) {
            const family = geminiPlain[1]![0]!.toUpperCase() + geminiPlain[1]!.slice(1);
            return `Gemini ${family}`;
        }
        const gptMatch = /^gpt-(\d+(?:\.\d+)?)(?:-(codex|mini|pro|nano))?/u.exec(lower);
        if (gptMatch) {
            const suffix = gptMatch[2] ? ` ${gptMatch[2][0]!.toUpperCase()}${gptMatch[2].slice(1)}` : "";
            return `GPT-${gptMatch[1]}${suffix}`;
        }
        return rawModel;
    }
    const normType = agentType.trim().toLowerCase();
    if (Object.hasOwn(RUNNER_DISPLAY_MAP, normType)) return RUNNER_DISPLAY_MAP[normType]!;
    if (!normType) return "Agent";
    return normType[0]!.toUpperCase() + normType.slice(1);
}

function cardHeightOfNode(node: SwarmGraphNode): number {
    return cardHeightOfKind(node.kind, Boolean(node.thumbUrl));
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

/**
 * 稳定排序辅助（M4）：
 * 代理严格按 `startedAt` 升序 + `sessionId` 字典序排列，绝不随易变的 `updatedAt` 跳位；
 * 分支按「未合入优先 → 提交时间倒序 → 分支名字典序」，确保输入数组任意乱序/倒序均产出逐像素一致的坐标。
 */
function compareLiveAgentsStably(a: LiveAgent, b: LiveAgent): number {
    const ta = a.startedAt ? Date.parse(a.startedAt) : Number.NaN;
    const tb = b.startedAt ? Date.parse(b.startedAt) : Number.NaN;
    const aValid = !Number.isNaN(ta);
    const bValid = !Number.isNaN(tb);
    if (aValid && bValid && ta !== tb) return ta - tb;
    if (aValid !== bValid) return aValid ? -1 : 1;
    return a.sessionId.localeCompare(b.sessionId);
}

function waitingItemStableKey(item: NowWaitingItem): string {
    if (item.kind === "agent") {
        const ts = item.agent.startedAt ? String(Date.parse(item.agent.startedAt)).padStart(16, "0") : "9999999999999999";
        return `3:agent:${ts}:${item.agent.sessionId}`;
    }
    if (item.kind === "swarm") {
        return `1:swarm:${item.workId}:${item.item.kind}:${item.item.id}`;
    }
    if (item.kind === "board") {
        return `2:board:${item.workId}/${item.taskId}/${item.artifactId}`;
    }
    return `0:conflict:${item.label}`;
}

function compareWaitingItemsStably(a: NowWaitingItem, b: NowWaitingItem): number {
    return waitingItemStableKey(a).localeCompare(waitingItemStableKey(b));
}

function compareDeliveredBranchesStably(
    a: Extract<NowDeliveredItem, {kind: "branch"}>,
    b: Extract<NowDeliveredItem, {kind: "branch"}>,
): number {
    if (a.merged !== b.merged) return a.merged ? 1 : -1;
    const cmpAt = b.at.localeCompare(a.at);
    if (cmpAt !== 0) return cmpAt;
    return a.branch.localeCompare(b.branch);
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
    const worktreeName = agent.checkoutRoot.split("/").filter(Boolean).at(-1) ?? null;
    const runnerLabel = formatAgentRunnerLabel(agent.agentType, agent.model);
    const footLeftText = isWaiting
        ? "待主人回应"
        : diff.counts
            ? `${diff.counts.files} 文件 +${diff.counts.added} -${diff.counts.removed}`
            : (worktreeName ?? (agent.branch ? agent.branch.replace(/^notnotype\//u, "") : (diff.fallbackText ?? runnerLabel)));

    return {
        id: `agent:${agent.sessionId}`,
        kind,
        tone,
        title: agentDisplayName(agent, workMap),
        workTag,
        shortBadge: tShort,
        runnerLabel,
        runningMinutes: agent.runningMinutes,
        quietMinutes: agent.quietMinutes,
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
                kind: isWaiting ? "待回应" : isQuiet ? "静默" : "运行中",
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
            runnerLabel: null,
            runningMinutes: null,
            quietMinutes: null,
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
            runnerLabel: null,
            runningMinutes: null,
            quietMinutes: null,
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
        runnerLabel: null,
        runningMinutes: null,
        quietMinutes: null,
        squadId,
        squadLabel,
        untracked: false,
        actionText: item.item.detail ?? `${item.swarmTitle} 待主人拍板`,
        warnAction: true,
        footLeftText: "待主人拍板",
        diffCounts: null,
        footRightText: "待你拍板",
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
        runnerLabel: null,
        runningMinutes: null,
        quietMinutes: null,
        squadId,
        squadLabel,
        untracked: false,
        actionText: isMerged ? `已合入 master · ${cleanBranch}` : `未合入 · ${cleanBranch}`,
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
                kind: isMerged ? "已合入" : "未合入",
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

/**
 * 真实归团匹配（M3）：仅凭明确的 `nodeId`、交接切片或参考产物路径中的 `taskId` / `branch` 归入战队；
 * 匹配不到时如实返回 `null`，绝不强塞进第一个战队。
 */
export function matchTeamForWorkTask(
    swarmData: SwarmApiStateData,
    taskId: string | null,
    branch: string | null,
    nodeId: string | null = null,
): string | null {
    if (nodeId) {
        const matchedByNode = swarmData.snapshot.nodes.find((n) => n.nodeId === nodeId);
        if (matchedByNode) return matchedByNode.parentTeamId;
    }
    const shortT = taskId ? taskLabel(taskId).toLowerCase() : null;
    const branchLower = branch?.toLowerCase() ?? "";

    for (const slice of swarmData.snapshot.handoffSlices) {
        if (branchLower && slice.branch.toLowerCase() === branchLower) return slice.teamId;
        if (taskId && slice.sourceTaskId === taskId) return slice.teamId;
        if (shortT && slice.sourceTaskId?.toLowerCase().startsWith(`${shortT}-`)) return slice.teamId;
    }
    for (const node of swarmData.snapshot.nodes) {
        if (branchLower && node.executionRef.branch?.toLowerCase() === branchLower) {
            return node.parentTeamId;
        }
        for (const ref of node.visualEvidence?.references ?? []) {
            const p = ref.path.toLowerCase();
            if (taskId && p.includes(`/tasks/${taskId.toLowerCase()}/`)) return node.parentTeamId;
            if (shortT && new RegExp(`/tasks/${shortT}[-/]`, "u").test(p)) return node.parentTeamId;
        }
    }
    return null;
}

function makeSwarmTopologyNode(opts: {
    idPrefix: string;
    node: NodeLiveState;
    swarmData: SwarmApiStateData;
    squadId: string;
    squadLabel: string;
    liveAgent: LiveAgent | null;
    orcaOnline: boolean;
    theme: "light" | "dark";
    diffByCheckoutKey?: ReadonlyMap<string, DiffStatData>;
}): {graphNode: SwarmGraphNode; bucket: "colA" | "colB" | "standby"} {
    const {idPrefix, node, swarmData, squadId, squadLabel, liveAgent, orcaOnline, theme, diffByCheckoutKey} = opts;
    const graphNodeId = `${idPrefix}${node.nodeId}`;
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
    const checkoutKey = liveAgent?.checkoutKey ?? primarySlice?.worktreeName ?? node.executionRef?.workspace ?? null;
    const branch = liveAgent?.branch ?? primarySlice?.branch ?? node.executionRef?.branch ?? null;
    const diff = diffFromCache(checkoutKey, diffByCheckoutKey);

    const conciseTitle = node.title.replace(/（已交付[^）]*）/gu, "").trim() || node.title;
    const wShort = workLabel(swarmData.workId);
    const isTerminalSwarm = snap.lifecyclePhase === "completed" || snap.lifecyclePhase === "aborted";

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
        const runnerLabel = formatAgentRunnerLabel(liveAgent.agentType, liveAgent.model);
        const liveWorktree = liveAgent.checkoutRoot.split("/").filter(Boolean).at(-1) ?? checkoutKey;
        return {
            bucket: "colA",
            graphNode: {
                id: graphNodeId,
                kind: isWaiting ? "gate" : "worker",
                tone,
                title: conciseTitle,
                workTag: `${wShort} / ${node.nodeId}`,
                shortBadge: node.nodeId,
                runnerLabel,
                runningMinutes: liveAgent.runningMinutes,
                quietMinutes: liveAgent.quietMinutes,
                squadId,
                squadLabel,
                untracked: false,
                actionText,
                warnAction: isWaiting || isQuiet,
                footLeftText: diff.counts
                    ? `${diff.counts.files} 文件 +${diff.counts.added} -${diff.counts.removed}`
                    : (liveWorktree ?? (branch ? branch.replace(/^notnotype\//u, "") : node.nodeId)),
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
                worktreeName: liveWorktree,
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
                        kind: "运行中",
                        live: orcaOnline,
                        text: actionText,
                    },
                ],
            },
        };
    }

    const makeMergedCard = (isIntegrated: boolean): {graphNode: SwarmGraphNode; bucket: "colB"} => {
        const mergedAction = isIntegrated ? "已合入总装分支" : "节点已完成";
        return {
            bucket: "colB",
            graphNode: {
                id: graphNodeId,
                kind: "merged",
                tone: "merged",
                title: conciseTitle,
                workTag: `${wShort} / ${node.nodeId}`,
                shortBadge: node.nodeId,
                runnerLabel: null,
                runningMinutes: null,
                quietMinutes: null,
                squadId,
                squadLabel,
                untracked: false,
                actionText: mergedAction,
                warnAction: false,
                footLeftText: diff.counts
                    ? `${diff.counts.files} 文件 +${diff.counts.added} -${diff.counts.removed}`
                    : (primarySlice?.knownHeadSha ? `SHA ${primarySlice.knownHeadSha.slice(0, 8)}` : node.nodeId),
                diffCounts: diff.counts,
                footRightText: isIntegrated ? "已合入" : "已完成",
                thumbUrl: null,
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
                staticSteps: [
                    {
                        time: shortClock(node.lastHeartbeatAt ?? snap.updatedAt),
                        kind: isIntegrated ? "已合入" : "已完成",
                        live: true,
                        text: `${node.nodeId}：${mergedAction}`,
                    },
                ],
            },
        };
    };

    // 2) 仅终态已收官蜂群（completed / aborted）提前把已完工/已合入节点归入 merged 态，避免终态仍挂出旧待验收或待拍板卡；
    // 非终态（如 running / awaiting_owner_merge）沿用下方原顺序，完整保留 2× 实拍交付卡与待验收计数！
    if (isTerminalSwarm && rawTone === "merged") {
        return makeMergedCard(node.integrationStatus === "merged");
    }

    // 3) 已交稿带真实交付证据（2× 实拍图或已登记待验收状态）的成果节点 → 右列 Col B（绝不编造审计结论）
    if (hasRealShots || rawTone === "review") {
        const leadIdx = pickLeadRealCaptureIndex(realShots, theme);
        const leadShot = realShots[leadIdx] ?? realShots[0] ?? null;
        const dispLabel = primarySlice
            ? (DISPOSITION_LABELS[primarySlice.disposition]?.label ?? resolveNodeBadgeLabel(node, snap.handoffSlices, hasRealShots))
            : resolveNodeBadgeLabel(node, snap.handoffSlices, hasRealShots);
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
                text: `已登记 ${realShots.length} 张 2× 实拍图，支持按空格键对比设计稿与实拍`,
            });
        }
        if (steps.length === 0) {
            steps.push({
                time: shortClock(node.lastHeartbeatAt ?? snap.updatedAt),
                kind: "状态",
                text: `${node.nodeId}：${dispLabel}`,
            });
        }
        return {
            bucket: "colB",
            graphNode: {
                id: graphNodeId,
                kind: "delivered",
                tone: "delivered",
                title: conciseTitle,
                workTag: `${wShort} / ${node.nodeId}`,
                shortBadge: node.nodeId,
                runnerLabel: null,
                runningMinutes: null,
                quietMinutes: null,
                squadId,
                squadLabel,
                untracked: false,
                actionText: hasRealShots ? `${dispLabel} · ${realShots.length} 张 2× 实拍` : dispLabel,
                warnAction: false,
                footLeftText: node.nodeId,
                diffCounts: diff.counts,
                footRightText: hasRealShots ? "对比设计稿与实拍" : (primarySlice?.knownHeadSha?.slice(0, 8) ?? dispLabel),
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

    // 4) 等你拍板决策节点 → 左列 Col A（终态已完工蜂群绝不凭旧切片制造残留拍板卡）
    if (!isTerminalSwarm && (rawTone === "decision" || isSwarmNodeWaitingForOwner(node, snap.handoffSlices))) {
        const ownerReason = node.blockedReasons.find((b) => b.kind === "owner_decision")?.detail
            ?? activeSlices.find((s) => s.disposition === "awaiting_owner_decision")?.note
            ?? node.blockedReasons[0]?.detail
            ?? "存在范围或方案分支待主人拍板";
        return {
            bucket: "colA",
            graphNode: {
                id: graphNodeId,
                kind: "gate",
                tone: "gate",
                title: conciseTitle,
                workTag: `${wShort} / ${node.nodeId}`,
                shortBadge: node.nodeId,
                runnerLabel: null,
                runningMinutes: null,
                quietMinutes: null,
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

    // 5) 非终态下无实拍图的已合入或工具链节点 → merged（tooling_only 不需合入总装分支，显示“已完成”且不计入待验收）；
    // 其余已完成但尚未合入总装分支的产品节点保留为待合入交付卡（不画合入实线、不收进“已完工”）
    if (rawTone === "merged") {
        if (node.integrationStatus === "merged") {
            return makeMergedCard(true);
        }
        if (node.integrationStatus === "tooling_only") {
            return makeMergedCard(false);
        }
        return {
            bucket: "colB",
            graphNode: {
                id: graphNodeId,
                kind: "delivered",
                tone: "delivered",
                title: conciseTitle,
                workTag: `${wShort} / ${node.nodeId}`,
                shortBadge: node.nodeId,
                runnerLabel: null,
                runningMinutes: null,
                quietMinutes: null,
                squadId,
                squadLabel,
                untracked: false,
                actionText: "已完成执行 · 待合入总装分支",
                warnAction: false,
                footLeftText: diff.counts
                    ? `${diff.counts.files} 文件 +${diff.counts.added} -${diff.counts.removed}`
                    : (primarySlice?.knownHeadSha ? `SHA ${primarySlice.knownHeadSha.slice(0, 8)}` : node.nodeId),
                diffCounts: diff.counts,
                footRightText: "待合入",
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
                        kind: "待合入",
                        text: `${node.nodeId}：执行已完成，等待合入总装分支`,
                    },
                ],
            },
        };
    }

    // 6) 正在运行或外部交接推进中的节点 → 左列 Col A
    if (rawTone === "running" || rawTone === "external" || rawTone === "paused") {
        const noteText = primarySlice
            ? `${DISPOSITION_LABELS[primarySlice.disposition]?.label ?? "正在交接"} · ${primarySlice.note}`
            : (branch ? `分支 ${branch.replace(/^notnotype\//u, "")} 进行中` : "按拓扑计划执行中");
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
                id: graphNodeId,
                kind: "worker",
                tone,
                title: conciseTitle,
                workTag: `${wShort} / ${node.nodeId}`,
                shortBadge: node.nodeId,
                runnerLabel: null,
                runningMinutes: null,
                quietMinutes: null,
                squadId,
                squadLabel,
                untracked: false,
                actionText: noteText,
                warnAction: rawTone === "paused",
                footLeftText: diff.counts
                    ? `${diff.counts.files} 文件 +${diff.counts.added} -${diff.counts.removed}`
                    : (primarySlice?.knownHeadSha ? `SHA ${primarySlice.knownHeadSha.slice(0, 8)}` : node.nodeId),
                diffCounts: diff.counts,
                footRightText: rawTone === "external" ? "正在交接" : (rawTone === "paused" ? "已暂停" : "进行中"),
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
                        kind: rawTone === "external" ? "正在交接" : "状态",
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
            id: graphNodeId,
            kind: "standby",
            tone: "standby",
            title: conciseTitle,
            workTag: `${wShort} / ${node.nodeId}`,
            shortBadge: node.nodeId,
            runnerLabel: null,
            runningMinutes: null,
            quietMinutes: null,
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
    squad: {
        colAIds: readonly string[];
        colBIds: readonly string[];
        standbyIds: readonly string[];
        foldedMergedCount: number;
        hiddenUnmergedCount: number;
    },
    nodesById: ReadonlyMap<string, SwarmGraphNode>,
    orcaOnline: boolean,
): string {
    const visibleIds = [...squad.colAIds, ...squad.colBIds];
    if (visibleIds.length === 0) {
        if (squad.standbyIds.length > 0) {
            return `${squad.standbyIds.length} 项计划待命 · 等待前置完成`;
        }
        if (squad.foldedMergedCount > 0) {
            return `${squad.foldedMergedCount} 已合入`;
        }
        return "当前无活跃会话";
    }
    let active = 0;
    let snapshot = 0;
    let delivered = 0;
    let unmergedBranch = squad.hiddenUnmergedCount;
    let gate = 0;
    let merged = squad.foldedMergedCount;
    for (const id of visibleIds) {
        const n = nodesById.get(id);
        if (!n) continue;
        if (n.kind === "gate") gate += 1;
        else if (n.kind === "delivered") delivered += 1;
        else if (n.kind === "merged" || n.tone === "merged") merged += 1;
        else if (n.id.startsWith("branch:")) unmergedBranch += 1;
        else if (n.tone === "snapshot") snapshot += 1;
        else if (n.tone === "running" || n.tone === "quiet") active += 1;
        else if (n.tone === "delivered") active += 1;
    }
    const parts: string[] = [];
    if (!orcaOnline && snapshot > 0) parts.push(`${snapshot} 快照`);
    else if (active > 0) parts.push(`${active} 在动`);
    if (delivered > 0) parts.push(`${delivered} 已交稿`);
    if (gate > 0) parts.push(`${gate} 待拍板`);
    if (unmergedBranch > 0) parts.push(`${unmergedBranch} 未合入`);
    if (merged > 0) parts.push(`${merged} 已合入`);
    if (parts.length === 0 && squad.standbyIds.length > 0) {
        parts.push(`${squad.standbyIds.length} 待命已展开`);
    }
    return parts.join(" / ");
}

type SquadDraft = {
    id: string;
    baseId: string;
    name: string;
    workTag: string;
    workId: string | null;
    purpose: string;
    colAIds: string[];
    colBIds: string[];
    standbyIds: string[];
    foldedMergedCount: number;
    hiddenUnmergedCount: number;
    hiddenBranchCount: number;
    branchesExpanded: boolean;
    /** 稳定排序四元组：[组类别 0=蜂群Work/1=普通Work/2=未归属, workId, 团内稳定序号, draftId] */
    sortRank: [number, string, number, string];
    intraEdges: Array<{from: string; to: string; kind: SwarmGraphEdgeKind; dashed: boolean; flow: boolean}>;
};

function squadActivityStats(
    draft: Pick<SquadDraft, "colAIds" | "colBIds" | "hiddenUnmergedCount">,
    nodesById: ReadonlyMap<string, SwarmGraphNode>,
): {
    activeCount: number;
    runningCount: number;
    gateCount: number;
    deliveredCount: number;
    unmergedCount: number;
    bucket: 0 | 1 | 2 | 3;
} {
    let activeCount = 0;
    let runningCount = 0;
    let gateCount = 0;
    let deliveredCount = 0;
    let unmergedCount = draft.hiddenUnmergedCount;
    for (const id of [...draft.colAIds, ...draft.colBIds]) {
        const n = nodesById.get(id);
        if (!n) continue;
        if (n.kind === "worker" && (n.tone === "running" || n.tone === "quiet")) {
            activeCount += 1;
            if (n.tone === "running") runningCount += 1;
        } else if (n.kind === "gate") {
            gateCount += 1;
        } else if (n.kind === "delivered") {
            deliveredCount += 1;
        } else if (n.id.startsWith("branch:") && n.kind !== "merged") {
            unmergedCount += 1;
        }
    }
    const bucket: 0 | 1 | 2 | 3 = activeCount > 0
        ? 0
        : gateCount > 0
            ? 1
            : (deliveredCount > 0 || unmergedCount > 0)
                ? 2
                : 3;
    return {activeCount, runningCount, gateCount, deliveredCount, unmergedCount, bucket};
}

/**
 * 确定性活跃优先分组排序：
 * 0. 有实时在动代理的分组置顶（按总活跃席数降序 → 原拓扑/Work 稳定序，不因代理跨过静默阈值换位）；
 * 1. 待拍板分组次之（按待拍板数降序 → 原序）；
 * 2. 已交稿/未合入推进中分组再次；
 * 3. 已完工/纯待命静默分组退后至最下方（按原序）。
 * 全程只依赖稳定成员集合与固定拓扑键，绝不随 `updatedAt`、静默阈值切换或轮询数组顺序抖动换位。
 */
function compareSquadDraftsStably(
    a: SquadDraft,
    b: SquadDraft,
    nodesById: ReadonlyMap<string, SwarmGraphNode>,
): number {
    const sa = squadActivityStats(a, nodesById);
    const sb = squadActivityStats(b, nodesById);
    if (sa.bucket !== sb.bucket) return sa.bucket - sb.bucket;
    if (sa.bucket === 0) {
        if (sa.activeCount !== sb.activeCount) return sb.activeCount - sa.activeCount;
    } else if (sa.bucket === 1) {
        if (sa.gateCount !== sb.gateCount) return sb.gateCount - sa.gateCount;
    }
    if (a.sortRank[0] !== b.sortRank[0]) return a.sortRank[0] - b.sortRank[0];
    const cmpWork = a.sortRank[1].localeCompare(b.sortRank[1]);
    if (cmpWork !== 0) return cmpWork;
    if (a.sortRank[2] !== b.sortRank[2]) return a.sortRank[2] - b.sortRank[2];
    return a.sortRank[3].localeCompare(b.sortRank[3]);
}

/**
 * 防巨型长条平衡器：
 * 1) 若某团无右列（`colBIds.length === 0`）且左列超过 `maxRowsPerSquadCol`，自动平分为左右双列并排；
 * 2) 若左列或右列仍超过单团容量上限（例如单 Work 压入 20 个并发代理或展开 30 条分支），自动切分为紧凑分片组，杜绝单列高耸长条。
 */
function rebalanceDraftSquads(drafts: readonly SquadDraft[], nodesById: Map<string, SwarmGraphNode>): SquadDraft[] {
    const out: SquadDraft[] = [];
    const maxCol = GRAPH_METRICS.maxRowsPerSquadCol;

    for (const d of drafts) {
        if (d.colAIds.length <= maxCol && d.colBIds.length <= maxCol) {
            out.push(d);
            continue;
        }

        if (d.colBIds.length === 0 && d.colAIds.length <= maxCol * 2) {
            const splitAt = Math.ceil(d.colAIds.length / 2);
            out.push({
                ...d,
                colAIds: d.colAIds.slice(0, splitAt),
                colBIds: d.colAIds.slice(splitAt),
            });
            continue;
        }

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
                    ...d,
                    id: chunkId,
                    baseId: d.baseId,
                    name: chunkName,
                    colAIds: slice.slice(0, half),
                    colBIds: slice.slice(half),
                    standbyIds: c === 0 ? d.standbyIds : [],
                    foldedMergedCount: c === 0 ? d.foldedMergedCount : 0,
                    hiddenUnmergedCount: c === 0 ? d.hiddenUnmergedCount : 0,
                    hiddenBranchCount: c === 0 ? d.hiddenBranchCount : 0,
                    intraEdges: c === 0 ? d.intraEdges : [],
                });
            }
            continue;
        }

        // 右列很多而左列为空时同样支持双列并排或分片
        if (d.colAIds.length === 0 && d.colBIds.length <= maxCol * 2) {
            const splitAt = Math.ceil(d.colBIds.length / 2);
            out.push({
                ...d,
                colAIds: d.colBIds.slice(0, splitAt),
                colBIds: d.colBIds.slice(splitAt),
            });
            continue;
        }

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
                ...d,
                id: chunkId,
                baseId: d.baseId,
                name: chunkName,
                colAIds: subA,
                colBIds: subB,
                standbyIds: c === 0 ? d.standbyIds : [],
                foldedMergedCount: c === 0 ? d.foldedMergedCount : 0,
                hiddenUnmergedCount: c === 0 ? d.hiddenUnmergedCount : 0,
                hiddenBranchCount: c === 0 ? d.hiddenBranchCount : 0,
                intraEdges: c === 0 ? d.intraEdges : [],
            });
        }
    }

    return out;
}

function buildWorkScopeDrafts(opts: {
    idPrefix: string;
    swarmData: SwarmApiStateData;
    nowData: NowData | null;
    orcaOnline: boolean;
    workMap: ReadonlyMap<string, OverviewWork>;
    diffByCheckoutKey?: ReadonlyMap<string, DiffStatData>;
    theme: "light" | "dark";
}): {
    nodesById: Map<string, SwarmGraphNode>;
    drafts: SquadDraft[];
    draftsByRawTeamId: Map<string, SquadDraft>;
} {
    const {idPrefix, swarmData, nowData, orcaOnline, workMap, diffByCheckoutKey, theme} = opts;
    const nodesById = new Map<string, SwarmGraphNode>();
    const draftsByRawTeamId = new Map<string, SquadDraft>();
    const extraDrafts: SquadDraft[] = [];
    const workId = swarmData.workId;

    // 找出本 Work 在 `/api/now` 里的全部活跃与等待会话，并按 startedAt + sessionId 稳定排序（M4）
    const allLiveAgents: LiveAgent[] = [
        ...(nowData?.workingNow ?? []),
        ...(nowData?.waitingForOwner ?? []).flatMap((w) => (w.kind === "agent" ? [w.agent] : [])),
    ]
        .filter((a) => a.workId === workId || a.swarmWorkId === workId)
        .sort(compareLiveAgentsStably);

    const knownNodeIds = new Set(swarmData.snapshot.nodes.map((n) => n.nodeId));
    const agentByNodeId = new Map<string, LiveAgent>();
    const untrackedAgents: LiveAgent[] = [];
    for (const ag of allLiveAgents) {
        if (ag.swarmWorkId === workId && ag.nodeId && knownNodeIds.has(ag.nodeId) && !agentByNodeId.has(ag.nodeId)) {
            agentByNodeId.set(ag.nodeId, ag);
        } else {
            untrackedAgents.push(ag);
        }
    }

    swarmData.topology.organization.l1DomainTeams.forEach((team, teamIdx) => {
        const displayName = cleanTeamDisplayName(team.name);
        const code = cleanTeamShortCode(team.teamId);
        const squadId = `${idPrefix}${team.teamId}`;
        draftsByRawTeamId.set(team.teamId, {
            id: squadId,
            baseId: squadId,
            name: displayName,
            workTag: `${workLabel(workId)} · ${code}`,
            workId,
            purpose: team.description ?? (team.ownedPaths.slice(0, 3).join("、") || "领域隔离专家团"),
            colAIds: [],
            colBIds: [],
            standbyIds: [],
            foldedMergedCount: 0,
            hiddenUnmergedCount: 0,
            hiddenBranchCount: 0,
            branchesExpanded: false,
            sortRank: [0, workId, teamIdx, squadId],
            intraEdges: [],
        });
    });

    // 本 Work 待答评审板先按真实归团收集，匹配不到的绝不塞入第一团（M3）
    const sortedBoards = (nowData?.waitingForOwner ?? [])
        .filter((w): w is Extract<NowWaitingItem, {kind: "board"}> => w.kind === "board" && w.workId === workId)
        .sort(compareWaitingItemsStably);
    const unmatchedBoards: Array<Extract<NowWaitingItem, {kind: "board"}>> = [];
    for (const wItem of sortedBoards) {
        const matchedRawTeamId = matchTeamForWorkTask(swarmData, wItem.taskId, null, null);
        const targetDraft = matchedRawTeamId ? draftsByRawTeamId.get(matchedRawTeamId) : undefined;
        if (targetDraft) {
            const bNode = makeWaitingRecordNode({
                item: wItem,
                squadId: targetDraft.id,
                squadLabel: targetDraft.name,
            });
            nodesById.set(bNode.id, bNode);
            targetDraft.colAIds.push(bNode.id);
        } else {
            unmatchedBoards.push(wItem);
        }
    }

    let dynOrder = 500;
    for (const node of swarmData.snapshot.nodes) {
        const rawTeamKey = node.parentTeamId || "dyn-team";
        let draft = draftsByRawTeamId.get(rawTeamKey);
        if (!draft) {
            const dynId = `${idPrefix}${rawTeamKey}`;
            draft = {
                id: dynId,
                baseId: dynId,
                name: node.parentTeamId || "运行中新增分组",
                workTag: `${workLabel(workId)} · DYN`,
                workId,
                purpose: "运行期新增编排席位",
                colAIds: [],
                colBIds: [],
                standbyIds: [],
                foldedMergedCount: 0,
                hiddenUnmergedCount: 0,
                hiddenBranchCount: 0,
                branchesExpanded: false,
                sortRank: [0, workId, dynOrder++, dynId],
                intraEdges: [],
            };
            draftsByRawTeamId.set(rawTeamKey, draft);
        }
        const liveAg = agentByNodeId.get(node.nodeId) ?? null;
        const {graphNode, bucket} = makeSwarmTopologyNode({
            idPrefix,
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

    // 本 Work 尚未登记进 handoffSlices 的真实活跃会话 → 优先挂入匹配战队，未匹配到战队时归入独立实时会话框
    const soloUntracked: LiveAgent[] = [];
    for (const ag of untrackedAgents) {
        const matchedRawTeamId = matchTeamForWorkTask(swarmData, ag.taskId, ag.branch, ag.nodeId);
        const targetDraft = matchedRawTeamId ? draftsByRawTeamId.get(matchedRawTeamId) : undefined;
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

    if (unmatchedBoards.length > 0) {
        const boardSqId = `${idPrefix}${workId}--unmatched-boards`;
        const boardSqName = "未归组评审板";
        const boardDraft: SquadDraft = {
            id: boardSqId,
            baseId: boardSqId,
            name: boardSqName,
            workTag: `${workLabel(workId)} · 评审板`,
            workId,
            purpose: "归属本 Work 但尚未关联到具体拓扑战队的待答评审板。",
            colAIds: [],
            colBIds: [],
            standbyIds: [],
            foldedMergedCount: 0,
            hiddenUnmergedCount: 0,
            hiddenBranchCount: 0,
            branchesExpanded: false,
            sortRank: [0, workId, 900, boardSqId],
            intraEdges: [],
        };
        for (const wItem of unmatchedBoards) {
            const bNode = makeWaitingRecordNode({
                item: wItem,
                squadId: boardSqId,
                squadLabel: boardSqName,
            });
            nodesById.set(bNode.id, bNode);
            boardDraft.colAIds.push(bNode.id);
        }
        extraDrafts.push(boardDraft);
    }

    if (soloUntracked.length > 0) {
        const soloId = `${idPrefix}${workId}--untracked-solo`;
        const soloName = "实时活跃会话";
        const soloDraft: SquadDraft = {
            id: soloId,
            baseId: soloId,
            name: soloName,
            workTag: `${workLabel(workId)} · 独立工作树`,
            workId,
            purpose: "归属本 Work 的实时并行工作树会话。",
            colAIds: [],
            colBIds: [],
            standbyIds: [],
            foldedMergedCount: 0,
            hiddenUnmergedCount: 0,
            hiddenBranchCount: 0,
            branchesExpanded: false,
            sortRank: [0, workId, 920, soloId],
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
        extraDrafts.push(soloDraft);
    }

    // 同战队内的拓扑依赖边
    for (const node of swarmData.snapshot.nodes) {
        const draft = draftsByRawTeamId.get(node.parentTeamId || "dyn-team");
        if (!draft) continue;
        const toGraphId = `${idPrefix}${node.nodeId}`;
        for (const depId of node.canonicalDependsOn) {
            const depNode = swarmData.snapshot.nodes.find((n) => n.nodeId === depId);
            if (depNode && depNode.parentTeamId === node.parentTeamId) {
                const fromGraphId = `${idPrefix}${depId}`;
                const targetGraphNode = nodesById.get(toGraphId);
                const isStandby = targetGraphNode?.kind === "standby" || nodesById.get(fromGraphId)?.kind === "standby";
                draft.intraEdges.push({
                    from: fromGraphId,
                    to: toGraphId,
                    kind: isStandby ? "standby" : "delivered",
                    dashed: isStandby || !orcaOnline,
                    flow: false,
                });
            }
        }
    }

    const combined = [...draftsByRawTeamId.values(), ...extraDrafts].sort((a, b) =>
        compareSquadDraftsStably(a, b, nodesById),
    );

    return {
        nodesById,
        drafts: combined,
        draftsByRawTeamId,
    };
}

function applySquadBranchFolding(opts: {
    draft: SquadDraft;
    branches: ReadonlyArray<Extract<NowDeliveredItem, {kind: "branch"}>>;
    expandedBranchSquadIds: ReadonlySet<string>;
    nodesById: Map<string, SwarmGraphNode>;
    diffByCheckoutKey?: ReadonlyMap<string, DiffStatData>;
}): void {
    const {draft, branches, expandedBranchSquadIds, nodesById, diffByCheckoutKey} = opts;
    if (branches.length === 0) return;

    const isExpanded = expandedBranchSquadIds.has(draft.baseId) || expandedBranchSquadIds.has(draft.id);
    // 左列仅 1 张活跃/待拍板卡且右列尚无交稿卡时默认配 1 条最新分支保持单行紧凑高度，其余情况默认最多 2 条，超出全部收进 `+N 条` 胶囊
    const baseCap = draft.colAIds.length === 1 && draft.colBIds.length === 0
        ? 1
        : GRAPH_METRICS.defaultVisibleBranchesPerSquad;
    const defaultSlot = Math.max(0, baseCap - draft.colBIds.length);
    const limit = isExpanded ? branches.length : defaultSlot;
    const visible = branches.slice(0, limit);
    const hidden = branches.slice(limit);

    draft.branchesExpanded = isExpanded;
    draft.hiddenBranchCount += hidden.length;
    for (const h of hidden) {
        if (h.merged) draft.foldedMergedCount += 1;
        else draft.hiddenUnmergedCount += 1;
    }

    for (const item of visible) {
        const bNode = makeDeliveredBranchNode({
            item,
            squadId: draft.id,
            squadLabel: draft.name,
            diffByCheckoutKey,
        });
        nodesById.set(bNode.id, bNode);
        draft.colBIds.push(bNode.id);
    }
}

function buildRepoScopeDrafts(opts: {
    nowData: NowData | null;
    swarmStatesByWork?: ReadonlyMap<string, SwarmApiStateData>;
    expandedBranchSquadIds: ReadonlySet<string>;
    orcaOnline: boolean;
    workMap: ReadonlyMap<string, OverviewWork>;
    diffByCheckoutKey?: ReadonlyMap<string, DiffStatData>;
    theme: "light" | "dark";
}): {nodesById: Map<string, SwarmGraphNode>; drafts: SquadDraft[]} {
    const {nowData, swarmStatesByWork, expandedBranchSquadIds, orcaOnline, workMap, diffByCheckoutKey, theme} = opts;
    const nodesById = new Map<string, SwarmGraphNode>();
    const draftsByKey = new Map<string, SquadDraft>();
    const configuredSwarmWorks = new Set((nowData?.swarms ?? []).map((s) => s.workId));

    const ensurePlainWorkDraft = (workId: string | null): SquadDraft => {
        const key = workId ? `work:${workId}` : "work:__unassigned__";
        const existing = draftsByKey.get(key);
        if (existing) return existing;
        const wInfo = workId ? workMap.get(workId) : undefined;
        const swInfo = workId ? (nowData?.swarms ?? []).find((s) => s.workId === workId) : undefined;
        const rawTitle = wInfo?.title ?? swInfo?.title ?? (workId ? workLabel(workId) : "独立会话与未归属工作树");
        const cleanName = workId
            ? (rawTitle.length > 18 ? `${rawTitle.slice(0, 17)}…` : rawTitle)
            : "独立会话与未归属工作树";
        const sqId = `repo-sq:${workId ?? "__unassigned__"}`;
        const rankGroup = workId === null ? 2 : (configuredSwarmWorks.has(workId) ? 0 : 1);
        const created: SquadDraft = {
            id: sqId,
            baseId: sqId,
            name: cleanName,
            workTag: workId ? workLabel(workId) : "未归属",
            workId,
            purpose: wInfo?.goal.value ?? (swInfo ? `${swInfo.title} 实时推进现场` : "本仓活跃工作树与近期交付汇总"),
            colAIds: [],
            colBIds: [],
            standbyIds: [],
            foldedMergedCount: 0,
            hiddenUnmergedCount: 0,
            hiddenBranchCount: 0,
            branchesExpanded: false,
            sortRank: [rankGroup, workId ?? "~", 0, sqId],
            intraEdges: [],
        };
        draftsByKey.set(key, created);
        return created;
    };

    const ensureUnmatchedBranchDraft = (workId: string | null): SquadDraft => {
        const key = `unmatched-branch:${workId ?? "__repo__"}`;
        const existing = draftsByKey.get(key);
        if (existing) return existing;
        const sqId = `repo-unmatched-branch:${workId ?? "__repo__"}`;
        const name = workId ? `${workLabel(workId)} 未归组提交` : "未归组提交";
        const workTag = workId ? `${workLabel(workId)} · 分支` : "git 分支";
        const rankGroup = workId === null ? 2 : (configuredSwarmWorks.has(workId) || swarmStatesByWork?.has(workId) ? 0 : 1);
        const created: SquadDraft = {
            id: sqId,
            baseId: sqId,
            name,
            workTag,
            workId,
            purpose: workId
                ? `归属 ${workLabel(workId)} 但未关联到具体编排战队的近期分支提交。`
                : "尚未匹配到具体 Work 的近期分支提交。",
            colAIds: [],
            colBIds: [],
            standbyIds: [],
            foldedMergedCount: 0,
            hiddenUnmergedCount: 0,
            hiddenBranchCount: 0,
            branchesExpanded: false,
            sortRank: [rankGroup, workId ?? "~", 910, sqId],
            intraEdges: [],
        };
        draftsByKey.set(key, created);
        return created;
    };

    const ensureUnmatchedGateDraft = (workId: string): SquadDraft => {
        const key = `unmatched-gate:${workId}`;
        const existing = draftsByKey.get(key);
        if (existing) return existing;
        const sqId = `repo-unmatched-gate:${workId}`;
        const created: SquadDraft = {
            id: sqId,
            baseId: sqId,
            name: `${workLabel(workId)} 未归组待决项`,
            workTag: `${workLabel(workId)} · 待拍板`,
            workId,
            purpose: `归属 ${workLabel(workId)} 但未关联具体战队的待主人拍板事项。`,
            colAIds: [],
            colBIds: [],
            standbyIds: [],
            foldedMergedCount: 0,
            hiddenUnmergedCount: 0,
            hiddenBranchCount: 0,
            branchesExpanded: false,
            sortRank: [0, workId, 900, sqId],
            intraEdges: [],
        };
        draftsByKey.set(key, created);
        return created;
    };

    // S9：全仓作用域下预取蜂群详情时，团与节点 ID 统一加 `${swWorkId}::` 前缀，彻底杜绝多蜂群同名战队/节点碰撞覆盖！
    const handledWorksWithSwarmDetail = new Set<string>();
    const swarmSubByWork = new Map<string, ReturnType<typeof buildWorkScopeDrafts>>();

    const sortedSwarmEntries = [...(swarmStatesByWork?.entries() ?? [])].sort((a, b) => a[0].localeCompare(b[0]));
    for (const [swWorkId, swState] of sortedSwarmEntries) {
        const sub = buildWorkScopeDrafts({
            idPrefix: `${swWorkId}::`,
            swarmData: swState,
            nowData,
            orcaOnline,
            workMap,
            diffByCheckoutKey,
            theme,
        });
        swarmSubByWork.set(swWorkId, sub);
        handledWorksWithSwarmDetail.add(swWorkId);

        // 全仓视角默认挂载有在动/待拍板/已交稿的活跃专家团（纯待命空团不铺满全仓页，但后续若有分支归入该战队可按需激活）
        for (const d of sub.drafts) {
            if (d.colAIds.length === 0 && d.colBIds.length === 0) continue;
            for (const nid of [...d.colAIds, ...d.colBIds]) {
                const n = sub.nodesById.get(nid);
                if (n) nodesById.set(nid, n);
            }
            draftsByKey.set(`sw:${d.id}`, {
                ...d,
                standbyIds: [],
                intraEdges: d.intraEdges.filter(
                    (e) => d.colAIds.includes(e.from) || d.colBIds.includes(e.from),
                ),
            });
        }
    }

    const materializeSwarmTeamDraft = (swWorkId: string, rawTeamId: string): SquadDraft | undefined => {
        const sub = swarmSubByWork.get(swWorkId);
        const rawDraft = sub?.draftsByRawTeamId.get(rawTeamId);
        if (!rawDraft) return undefined;
        const key = `sw:${rawDraft.id}`;
        const existing = draftsByKey.get(key);
        if (existing) return existing;
        const materialized: SquadDraft = {
            ...rawDraft,
            colAIds: [],
            colBIds: [],
            standbyIds: [],
            intraEdges: [],
        };
        draftsByKey.set(key, materialized);
        return materialized;
    };

    const activeBranches = new Set<string>();

    // 1) 等你拍板项（按稳定键排序，M4）
    const sortedWaiting = [...(nowData?.waitingForOwner ?? [])].sort(compareWaitingItemsStably);
    for (const wItem of sortedWaiting) {
        if (wItem.kind === "agent") {
            if (wItem.agent.branch) activeBranches.add(wItem.agent.branch);
            const targetWork = wItem.agent.swarmWorkId ?? wItem.agent.workId;
            if (targetWork && handledWorksWithSwarmDetail.has(targetWork)) continue;
            const draft = ensurePlainWorkDraft(targetWork);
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
            nodesById.set(node.id, node);
            draft.colAIds.push(node.id);
            continue;
        }

        const itemWorkId = wItem.kind === "conflict" ? null : wItem.workId;
        if (itemWorkId && handledWorksWithSwarmDetail.has(itemWorkId) && wItem.kind !== "conflict") {
            if (wItem.kind === "swarm") {
                const swState = swarmStatesByWork?.get(itemWorkId);
                const prefixedNodeId = `${itemWorkId}::${wItem.item.id}`;
                if (nodesById.has(prefixedNodeId)) continue;
                const matchedTeamId = swState && wItem.item.kind === "node"
                    ? matchTeamForWorkTask(swState, null, null, wItem.item.id)
                    : null;
                const targetDraft = (matchedTeamId ? materializeSwarmTeamDraft(itemWorkId, matchedTeamId) : undefined)
                    ?? ensureUnmatchedGateDraft(itemWorkId);
                const gNode = makeWaitingRecordNode({item: wItem, squadId: targetDraft.id, squadLabel: targetDraft.name});
                nodesById.set(gNode.id, gNode);
                targetDraft.colAIds.push(gNode.id);
            }
            continue;
        }

        const draft = itemWorkId === null ? ensurePlainWorkDraft(null) : ensurePlainWorkDraft(itemWorkId);
        const node = makeWaitingRecordNode({item: wItem, squadId: draft.id, squadLabel: draft.name});
        nodesById.set(node.id, node);
        draft.colAIds.push(node.id);
    }

    // 2) 正在干活的 Orca 会话（按 startedAt + sessionId 稳定升序，M4）
    const sortedWorking = [...(nowData?.workingNow ?? [])].sort(compareLiveAgentsStably);
    for (const agent of sortedWorking) {
        const targetWork = agent.swarmWorkId ?? agent.workId;
        if (agent.branch) activeBranches.add(agent.branch);
        if (targetWork && handledWorksWithSwarmDetail.has(targetWork)) continue;
        const draft = ensurePlainWorkDraft(targetWork);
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

    // 3) 近 24h 分支提交（M3 真实归团，匹配不到进「未归组提交」；S1 默认每团最多 2 条，其余收进 `+N 条` 可点胶囊，零静默丢弃！）
    const candidateBranches = (nowData?.recentDelivered ?? [])
        .filter((d): d is Extract<NowDeliveredItem, {kind: "branch"}> =>
            d.kind === "branch"
            && d.branch !== "master"
            && d.branch !== "main"
            && !activeBranches.has(d.branch),
        )
        .sort(compareDeliveredBranchesStably);

    const branchesByDraft = new Map<SquadDraft, Array<Extract<NowDeliveredItem, {kind: "branch"}>>>();
    const pushBranchToDraft = (draft: SquadDraft, item: Extract<NowDeliveredItem, {kind: "branch"}>) => {
        const list = branchesByDraft.get(draft);
        if (list) list.push(item);
        else branchesByDraft.set(draft, [item]);
    };

    // 非活跃纯历史已合入 Work 团最多新建 2 个（按稳定排序后的候选确定性选取）
    let passiveMergedWorkDrafts = 0;

    for (const dItem of candidateBranches) {
        const targetWork = dItem.swarmWorkId ?? dItem.workId;
        if (targetWork && handledWorksWithSwarmDetail.has(targetWork)) {
            const swState = swarmStatesByWork?.get(targetWork);
            const matchedRawTeamId = swState
                ? matchTeamForWorkTask(swState, dItem.taskId, dItem.branch, dItem.nodeId)
                : null;
            const teamDraft = matchedRawTeamId
                ? materializeSwarmTeamDraft(targetWork, matchedRawTeamId)
                : undefined;
            if (teamDraft) {
                // 若该分支已被编排切片节点自身代表（同 branch），避免重复一张分支卡
                const alreadyRepresented = [...teamDraft.colAIds, ...teamDraft.colBIds].some(
                    (nid) => nodesById.get(nid)?.branch === dItem.branch,
                );
                if (!alreadyRepresented) {
                    pushBranchToDraft(teamDraft, dItem);
                }
            } else {
                pushBranchToDraft(ensureUnmatchedBranchDraft(targetWork), dItem);
            }
            continue;
        }

        if (targetWork === null) {
            if (dItem.merged && !draftsByKey.has("unmatched-branch:__repo__") && draftsByKey.size >= 5) {
                continue;
            }
            pushBranchToDraft(ensureUnmatchedBranchDraft(null), dItem);
            continue;
        }

        const workKey = `work:${targetWork}`;
        if (dItem.merged && !draftsByKey.has(workKey)) {
            if (passiveMergedWorkDrafts >= 2 && draftsByKey.size >= 4) {
                continue;
            }
            passiveMergedWorkDrafts += 1;
        }
        pushBranchToDraft(ensurePlainWorkDraft(targetWork), dItem);
    }

    for (const [draft, branchList] of branchesByDraft.entries()) {
        applySquadBranchFolding({
            draft,
            branches: branchList,
            expandedBranchSquadIds,
            nodesById,
            diffByCheckoutKey,
        });
    }

    // 清理未填入任何可见或折叠节点的空团
    for (const [k, d] of draftsByKey.entries()) {
        if (d.colAIds.length === 0 && d.colBIds.length === 0 && d.hiddenBranchCount === 0 && d.standbyIds.length === 0) {
            draftsByKey.delete(k);
        }
    }

    // 4) 若全仓完全空闲（0 在跑、0 待拍板、0 近 24h 分支），给出诚实待命分组框
    if (draftsByKey.size === 0) {
        if ((nowData?.swarms.length ?? 0) > 0) {
            const sortedSwarms = [...nowData!.swarms].sort((a, b) => a.workId.localeCompare(b.workId));
            for (const sw of sortedSwarms) {
                const sqId = `idle-sw:${sw.workId}`;
                draftsByKey.set(sqId, {
                    id: sqId,
                    baseId: sqId,
                    name: sw.title.length > 18 ? `${sw.title.slice(0, 17)}…` : sw.title,
                    workTag: sw.workNumber,
                    workId: sw.workId,
                    purpose: `共 ${sw.totalNodes} 节点已登记（已交稿 ${sw.deliveredNodes} · 总装 ${sw.mergedNodes}/${sw.trainTotal}）`,
                    colAIds: [],
                    colBIds: [],
                    standbyIds: [],
                    foldedMergedCount: sw.mergedNodes,
                    hiddenUnmergedCount: 0,
                    hiddenBranchCount: 0,
                    branchesExpanded: false,
                    sortRank: [0, sw.workId, 0, sqId],
                    intraEdges: [],
                });
            }
        } else {
            draftsByKey.set("repo-idle", {
                id: "repo-idle",
                baseId: "repo-idle",
                name: "全仓工作树待命中",
                workTag: "neuro-book",
                workId: null,
                purpose: orcaOnline
                    ? "当前 Orca 无活跃代理会话，评审板无待答事项。"
                    : "连不上 Orca，且暂无保留的本仓会话快照。",
                colAIds: [],
                colBIds: [],
                standbyIds: [],
                foldedMergedCount: 0,
                hiddenUnmergedCount: 0,
                hiddenBranchCount: 0,
                branchesExpanded: false,
                sortRank: [2, "~", 0, "repo-idle"],
                intraEdges: [],
            });
        }
    }

    const ordered = [...draftsByKey.values()].sort((a, b) =>
        compareSquadDraftsStably(a, b, nodesById),
    );

    return {
        nodesById,
        drafts: rebalanceDraftSquads(ordered, nodesById),
    };
}

function buildPendingWorkScopePlaceholder(workId: string): {nodesById: Map<string, SwarmGraphNode>; drafts: SquadDraft[]} {
    const sqId = `${workId}--loading`;
    return {
        nodesById: new Map(),
        drafts: [{
            id: sqId,
            baseId: sqId,
            name: `${workLabel(workId)} 编排状态未就绪`,
            workTag: workLabel(workId),
            workId,
            purpose: "正在等待或重试读取该 Work 的蜂群状态快照。",
            colAIds: [],
            colBIds: [],
            standbyIds: [],
            foldedMergedCount: 0,
            hiddenUnmergedCount: 0,
            hiddenBranchCount: 0,
            branchesExpanded: false,
            sortRank: [0, workId, 0, sqId],
            intraEdges: [],
        }],
    };
}

/**
 * 构建完整四层左→右活态裂变图谱几何布局与走廊贝塞尔路径。
 */
export function buildSwarmLiveGraph(input: BuildSwarmGraphInput): SwarmGraphLayout {
    const nowMs = input.nowMs ?? Date.now();
    const theme = input.theme ?? "light";
    const expandedSet = input.expandedSquadIds ?? new Set<string>();
    const expandedBranchSet = input.expandedBranchSquadIds ?? new Set<string>();
    const workMap = workTitleMap(input.works);

    const orcaSource = input.nowData?.sources.orca ?? null;
    const gitSource = input.nowData?.sources.git ?? null;
    const orcaOnline = orcaSource ? orcaSource.available : true;
    const orcaError = orcaSource?.error ?? null;
    const orcaFetchedAt = orcaSource?.fetchedAt ?? null;
    const gitAvailable = gitSource ? gitSource.available : true;
    const gitError = gitSource?.error ?? null;
    const gitFetchedAt = gitSource?.fetchedAt ?? null;

    // M5：当 scope.kind === "work" 且 swarmData 尚未加载或失败时，严禁静默回退到全仓视图用其它 Work 冒充！
    let nodesById: Map<string, SwarmGraphNode>;
    let drafts: SquadDraft[];
    let isPendingPlaceholder = false;
    if (input.scope.kind === "work") {
        if (input.swarmData) {
            const sub = buildWorkScopeDrafts({
                idPrefix: "",
                swarmData: input.swarmData,
                nowData: input.nowData,
                orcaOnline,
                workMap,
                diffByCheckoutKey: input.diffByCheckoutKey,
                theme,
            });
            nodesById = sub.nodesById;
            drafts = rebalanceDraftSquads(sub.drafts, nodesById);
        } else {
            const ph = buildPendingWorkScopePlaceholder(input.scope.workId);
            nodesById = ph.nodesById;
            drafts = ph.drafts;
            isPendingPlaceholder = true;
        }
    } else {
        const repoBuilt = buildRepoScopeDrafts({
            nowData: input.nowData,
            swarmStatesByWork: input.swarmStatesByWork,
            expandedBranchSquadIds: expandedBranchSet,
            orcaOnline,
            workMap,
            diffByCheckoutKey: input.diffByCheckoutKey,
            theme,
        });
        nodesById = repoBuilt.nodesById;
        drafts = repoBuilt.drafts;
    }

    const placedSquads: PlacedGraphSquad[] = [];
    const placedNodes = new Map<string, PlacedGraphNode>();
    const edges: SwarmGraphEdge[] = [];

    const twoColWidth = GRAPH_METRICS.padX * 2 + GRAPH_METRICS.cardW + GRAPH_METRICS.colGap + GRAPH_METRICS.deliveredCardW;
    const oneColWidth = GRAPH_METRICS.padX * 2 + GRAPH_METRICS.cardW;
    const anySquadHasTwoCols = drafts.some((d) => {
        const exp = expandedSet.has(d.id) || expandedSet.has(d.baseId);
        const stCount = exp ? d.standbyIds.length : 0;
        return d.colBIds.length > 0 || (d.colAIds.length === 0 && stCount > 1);
    });

    let cursorY = 12;
    let maxSquadRight = GRAPH_METRICS.squadX + oneColWidth;
    let totalStandbyCount = 0;
    const expandableSquadIds: string[] = [];

    for (const draft of drafts) {
        totalStandbyCount += draft.standbyIds.length;
        if (draft.standbyIds.length > 0) expandableSquadIds.push(draft.id);

        const isExpanded = expandedSet.has(draft.id) || expandedSet.has(draft.baseId);
        const stats = squadActivityStats(draft, nodesById);
        // S3：单项目与全仓 `/now` 视图一致，0 在动、0 待拍板、0 未合入交付分支的纯已完工/已合入组默认收折为安静单行；
        // S4：若用户正在查看本组内某个已完工节点（selectedId 命中），自动保持展开，避免轮询悄悄把正在看的监视窗关掉。
        const containsSelectedNode = Boolean(
            input.selectedId
            && !input.selectedId.startsWith("squad:")
            && (draft.colAIds.includes(input.selectedId) || draft.colBIds.includes(input.selectedId)),
        );
        const isCompletedOnlySquad = stats.activeCount === 0
            && stats.gateCount === 0
            && stats.deliveredCount === 0
            && stats.unmergedCount === 0
            && draft.colAIds.length === 0
            && draft.colBIds.length > 0
            && draft.colBIds.every((id) => nodesById.get(id)?.kind === "merged");
        const foldedCompletedIds = isCompletedOnlySquad ? [...draft.colBIds] : [];
        const shouldFoldCompleted = isCompletedOnlySquad && !isExpanded && !containsSelectedNode;
        const activeStandbyIds = isExpanded ? draft.standbyIds : [];
        let colAIds = [...draft.colAIds];
        let colBIds = shouldFoldCompleted ? [] : [...draft.colBIds];

        if (activeStandbyIds.length > 0) {
            if (colAIds.length === 0 && colBIds.length === 0 && activeStandbyIds.length >= 2) {
                const half = Math.ceil(activeStandbyIds.length / 2);
                colAIds = activeStandbyIds.slice(0, half);
                colBIds = activeStandbyIds.slice(half);
            } else {
                colAIds = [...colAIds, ...activeStandbyIds];
            }
        } else if (colAIds.length === 0 && colBIds.length >= 2) {
            // 纯分支交付组（无左列在动会话/待拍板项）自动左右双列均衡排布，避免左半幅留白并压缩首屏总高（S1）
            const half = Math.ceil(colBIds.length / 2);
            colAIds = colBIds.slice(0, half);
            colBIds = colBIds.slice(half);
        }

        const isReceded = stats.activeCount === 0
            && stats.gateCount === 0
            && stats.deliveredCount === 0
            && stats.unmergedCount === 0;
        const totalCompletedCount = foldedCompletedIds.length + draft.foldedMergedCount;
        const summaryText = shouldFoldCompleted
            ? `${totalCompletedCount} 已完工${draft.standbyIds.length > 0 ? ` / ${draft.standbyIds.length} 待命` : ""}`
            : summarizeSquadCounts(
                {
                    colAIds,
                    colBIds,
                    standbyIds: draft.standbyIds,
                    foldedMergedCount: draft.foldedMergedCount,
                    hiddenUnmergedCount: draft.hiddenUnmergedCount,
                },
                nodesById,
                orcaOnline,
            );
        const squadModel: SwarmGraphSquad = {
            id: draft.id,
            baseId: draft.baseId,
            name: draft.name,
            workTag: draft.workTag,
            workId: draft.workId,
            purpose: draft.purpose,
            summaryText,
            colAIds,
            colBIds,
            standbyIds: draft.standbyIds,
            standbyCount: draft.standbyIds.length,
            foldedCompletedIds,
            foldedCompletedCount: foldedCompletedIds.length,
            foldedMergedCount: draft.foldedMergedCount,
            hiddenBranchCount: draft.hiddenBranchCount,
            branchesExpanded: draft.branchesExpanded,
            expanded: isExpanded || (isCompletedOnlySquad && containsSelectedNode),
            activeCount: stats.activeCount,
            gateCount: stats.gateCount,
            receded: isReceded,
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
                standbyOnly: draft.standbyIds.length > 0 && foldedCompletedIds.length === 0,
                receded: isReceded,
                activeCount: stats.activeCount,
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
            const nh = cardHeightOfNode(node);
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
            const nh = cardHeightOfNode(node);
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

        // 计算本团需走底部多车道避让右列卡片的左列节点数（S3 分道防叠线）
        const intraSources = new Set(draft.intraEdges.map((e) => e.from));
        let blockedColACount = 0;
        if (colBBoxes.length > 0) {
            for (const aBox of colABoxes) {
                if (intraSources.has(aBox.id) || aBox.node.kind === "gate") continue;
                const midY = Math.round(aBox.y + aBox.h / 2);
                if (colBBoxes.some((bb) => midY >= bb.y - 6 && midY <= bb.y + bb.h + 6)) {
                    blockedColACount += 1;
                }
            }
        }
        const bottomCorridorH = blockedColACount > 0 ? 14 + Math.max(0, blockedColACount - 1) * 6 : 0;
        const contentH = Math.max(colAH, colBH) + bottomCorridorH;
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
            receded: isReceded,
            activeCount: stats.activeCount,
            memberIds: [...colAIds, ...colBIds],
        });
        maxSquadRight = Math.max(maxSquadRight, GRAPH_METRICS.squadX + frameW);
        cursorY += frameH + GRAPH_METRICS.squadGap;
    }

    const totalSquadsBottom = Math.max(260, cursorY - GRAPH_METRICS.squadGap);
    const terminalX = maxSquadRight + GRAPH_METRICS.corridorGap;
    // S1 + R4：终站锚定在画布右上方，配合右列分支默认收拢，常规 <= 7 组可在 1440×900 首屏内完整呈现；
    // 同时保持 65% 字号可读缩放下界，当并发组数继续增多超出单屏高度时不缩破下界，末尾卡片经拖拽或滚轮浏览。
    const gate3Y = 44;
    const masterY = gate3Y + GRAPH_METRICS.gate3H + GRAPH_METRICS.terminalGapY;
    const worldH = Math.max(460, totalSquadsBottom + 24, masterY + GRAPH_METRICS.masterH + 28);
    const worldW = terminalX + GRAPH_METRICS.terminalW + 28;

    // 汇总实时计数以填充第 1 层 NeuroBook Chief 与第 4 层终站（M3 + R6：activeSquadCount 严格只统计含真实在动会话的专家团，不含历史分支组与未归组框）
    const allMemberNodes = [...placedNodes.values()].map((p) => p.node);
    const activeWorkerNodes = allMemberNodes.filter((n) => n.tone === "running" || n.tone === "quiet");
    const snapshotWorkerNodes = allMemberNodes.filter((n) => n.tone === "snapshot");
    const quietWorkerNodes = allMemberNodes.filter((n) => n.tone === "quiet");
    const gateNodes = allMemberNodes.filter((n) => n.kind === "gate");
    const deliveredNodes = allMemberNodes.filter((n) => n.kind === "delivered");
    const totalGroupCount = placedSquads.length;
    const activeSquadCount = placedSquads.filter((ps) => {
        if (ps.folded || ps.standbyOnly || ps.id.startsWith("repo-unmatched-")) return false;
        return ps.memberIds.some((mid) => {
            const n = placedNodes.get(mid)?.node;
            return Boolean(n && n.kind === "worker" && (n.tone === "running" || n.tone === "quiet"));
        });
    }).length;

    const orcaAgeText = orcaOnline
        ? formatSourceAge(orcaFetchedAt, "Orca", nowMs)
        : `连不上 Orca${orcaFetchedAt ? `（${relativeTime(orcaFetchedAt)}快照）` : ""}`;
    // S2：git 不可用且保留有上次 fetchedAt 时，如实显示「git 暂不可用 · 沿用 Xs 前」
    const gitAgeText = gitAvailable
        ? formatSourceAge(gitFetchedAt, "git", nowMs)
        : gitFetchedAt
            ? `git 暂不可用 · ${formatSourceAge(gitFetchedAt, "沿用", nowMs)}`
            : "git 暂不可用";

    // N3 + R6：离线提示根据 gitAvailable 动态表述；在线时如实区分推进中的专家团数与总分组数
    let chiefAction: string;
    if (!orcaOnline) {
        const localFallback = gitAvailable
            ? "本地 git 提交与评审板仍实时可用"
            : "待答评审板仍可查看，git 沿用上次快照";
        chiefAction = `连不上 Orca（${orcaError ?? "保留上次快照"}）· ${localFallback}`;
    } else if (activeWorkerNodes.length > 0) {
        const squadClause = activeSquadCount > 0
            ? `${activeSquadCount} 团推进中（共 ${totalGroupCount} 组）`
            : `独立会话运行中（共 ${totalGroupCount} 组）`;
        chiefAction = `${squadClause} · ${activeWorkerNodes.length} 代理在动${gateNodes.length > 0 ? ` · ${gateNodes.length} 项等你拍板` : ""}`;
    } else if (gateNodes.length > 0 || deliveredNodes.length > 0) {
        const parts: string[] = [`当前无在动团队（共 ${totalGroupCount} 组）`, "0 代理在动"];
        if (gateNodes.length > 0) parts.push(`${gateNodes.length} 项待拍板`);
        if (deliveredNodes.length > 0) parts.push(`${deliveredNodes.length} 份已交稿待验收`);
        chiefAction = parts.join(" · ");
    } else {
        chiefAction = "当前无在动团队 · 0 代理在动 · 全仓工作树空闲待命";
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
        runnerLabel: null,
        runningMinutes: null,
        quietMinutes: null,
        squadId: null,
        squadLabel: "总调度核心",
        untracked: false,
        actionText: chiefAction,
        warnAction: !orcaOnline,
        footLeftText: "",
        footRightTitle: !gitAvailable && gitError ? gitError : null,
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
                kind: "实时在跑",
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

    const chiefY = Math.round(Math.max(44, Math.min(200, (totalSquadsBottom + 20) * 0.28 - GRAPH_METRICS.chiefH / 2)));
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

    // 第 4 层终站 A：独立验收与待确认（S4 扫净内部流程黑话）
    const auditQueueLabels = deliveredNodes.map((n) => n.shortBadge ?? n.title).slice(0, 3);
    const gate3Node: SwarmGraphNode = {
        id: "gate-3",
        kind: "terminal",
        tone: "delivered",
        title: "独立验收与待确认",
        workTag: "交付验收",
        shortBadge: "待验收",
        runnerLabel: null,
        runningMinutes: null,
        quietMinutes: null,
        squadId: null,
        squadLabel: "独立质量验收",
        untracked: false,
        actionText: deliveredNodes.length > 0
            ? `${deliveredNodes.length} 份已交稿待验收${activeWorkerNodes.length > 0 ? ` · ${activeWorkerNodes.length} 个会话进行中` : ""}`
            : activeWorkerNodes.length > 0
                ? `${activeWorkerNodes.length} 个会话进行中 · 暂无待验收稿件`
                : "暂无待验收稿件",
        warnAction: false,
        footLeftText: "",
        diffCounts: null,
        footRightText: auditQueueLabels.length > 0 ? `${auditQueueLabels.join(" · ")} 待验收` : "暂无待验收稿件",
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
        staticSteps: deliveredNodes.length > 0
            ? deliveredNodes.map((dn) => ({
                time: dn.shortBadge ?? "待验收",
                kind: dn.shotCountLabel ?? "交稿",
                live: true,
                text: `${dn.title}（${dn.actionText}）`,
            }))
            : [{time: "就绪", kind: "状态", text: "当前暂无待验收稿件，工作树完成交稿后在此汇总核对"}],
    };

    // 第 4 层终站 B：合入 master
    const recentMergedBranches = (input.nowData?.recentDelivered ?? [])
        .filter((d): d is Extract<NowDeliveredItem, {kind: "branch"}> => d.kind === "branch" && d.merged)
        .sort(compareDeliveredBranchesStably);
    const latestMasterTip = recentMergedBranches.find((b) => b.branch === "master") ?? recentMergedBranches[0] ?? null;
    const integrationHead = input.swarmData?.snapshot.integrationBranch.headSha ?? null;
    const masterActionText = latestMasterTip
        ? `最近合入：${latestMasterTip.subject}`
        : integrationHead
            ? `总装分支 HEAD ${integrationHead.slice(0, 8)} · 等待合入`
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
        runnerLabel: null,
        runningMinutes: null,
        quietMinutes: null,
        squadId: null,
        squadLabel: "主分支交付汇流",
        untracked: false,
        actionText: masterActionText,
        warnAction: false,
        footLeftText: "",
        footRightTitle: !gitAvailable && gitError ? gitError : null,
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

        for (const nid of ps.squad.colAIds) {
            const nb = placedNodes.get(nid);
            if (!nb) continue;
            const nx = nb.x;
            const ny = Math.round(nb.y + nb.h / 2);
            const n = nb.node;
            const isStandby = n.kind === "standby";
            const isUnmergedBranch = nid.startsWith("branch:") && n.kind !== "merged";
            const nKind: SwarmGraphEdgeKind = isStandby
                ? "standby"
                : n.untracked
                    ? "untracked"
                    : n.kind === "gate"
                        ? "gate"
                        : n.kind === "merged"
                            ? "merged"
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
                dashed: n.untracked || isStandby || n.tone === "snapshot" || isUnmergedBranch,
                flow: orcaOnline && n.tone === "running",
            });
        }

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

    // 2) 团内同列/跨列依赖连线（N4：同列非相邻卡片沿左侧内边距微弧绕行，不穿中间卡片）
    for (const draft of drafts) {
        for (const ie of draft.intraEdges) {
            const a = placedNodes.get(ie.from);
            const b = placedNodes.get(ie.to);
            if (!a || !b) continue;
            let path: string;
            let tip: string;
            if (Math.abs(a.x - b.x) < 10 && b.y > a.y) {
                const gapBetween = b.y - (a.y + a.h);
                if (gapBetween > GRAPH_METRICS.rowGap + 6) {
                    const sideX = FINITE(a.x - 8);
                    const y1 = FINITE(a.y + a.h * 0.65);
                    const y2 = FINITE(b.y + b.h * 0.35);
                    path = `M ${FINITE(a.x)} ${y1} C ${FINITE(sideX - 5)} ${y1}, ${FINITE(sideX - 5)} ${y2}, ${FINITE(b.x)} ${y2}`;
                    tip = arrowTip(b.x, y2);
                } else {
                    const x = Math.round(a.x + 32);
                    path = `M ${x} ${FINITE(a.y + a.h)} L ${x} ${FINITE(b.y)}`;
                    tip = arrowTip(x, b.y, "down");
                }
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

    // 3) 各团成果、活跃流与折叠待命团 → 第 4 层终站（S3：统一先水平延伸至 maxSquadRight + 12 走廊外缘再折向终站，彻底杜绝窄团斜线穿透宽团框！）
    type OutgoingSpec = {
        fromId: string;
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
    const globalCorridorExitX = maxSquadRight + 12;

    for (const ps of placedSquads) {
        if (ps.folded) {
            const isFoldedCompleted = ps.squad.foldedCompletedCount > 0 && ps.squad.standbyCount === 0;
            outgoing.push({
                fromId: `squad:${ps.id}`,
                squadId: ps.id,
                startX: ps.x + ps.w,
                startY: Math.round(ps.portY),
                corridorExitX: ps.x + ps.w < maxSquadRight - 4 ? globalCorridorExitX : undefined,
                targetId: isFoldedCompleted ? "master-merge" : "gate-3",
                kind: isFoldedCompleted ? "merged" : "standby",
                dashed: !isFoldedCompleted,
                flow: false,
            });
            continue;
        }

        const colBBoxes = ps.squad.colBIds.map((id) => placedNodes.get(id)).filter((b): b is PlacedGraphNode => Boolean(b));

        for (let bIdx = 0; bIdx < colBBoxes.length; bIdx += 1) {
            const bBox = colBBoxes[bIdx]!;
            const isMerged = bBox.node.kind === "merged" || bBox.node.tone === "merged";
            const isUnmergedBranch = bBox.id.startsWith("branch:") && !isMerged;
            const isWorkerInColB = bBox.node.kind === "worker" && (bBox.node.tone === "running" || bBox.node.tone === "quiet" || bBox.node.tone === "snapshot");
            const rightEdge = bBox.x + bBox.w;
            outgoing.push({
                fromId: bBox.id,
                squadId: ps.id,
                startX: rightEdge,
                startY: Math.round(bBox.y + bBox.h / 2),
                corridorExitX: rightEdge < maxSquadRight - 16 ? globalCorridorExitX + (bIdx % 3) * 4 : undefined,
                targetId: isMerged || isUnmergedBranch ? "master-merge" : "gate-3",
                kind: isMerged
                    ? "merged"
                    : bBox.node.kind === "standby"
                        ? "standby"
                        : bBox.node.untracked
                            ? "untracked"
                            : isWorkerInColB && bBox.node.tone === "running"
                                ? "live"
                                : "delivered",
                dashed: bBox.node.kind === "standby" || bBox.node.untracked || bBox.node.tone === "snapshot" || isUnmergedBranch,
                flow: orcaOnline && bBox.node.tone === "running",
            });
        }

        // 左列在动/静默/待命节点经团底独立分道走廊汇入终站（S3 多车道错位，不压成一线）
        const hasOutgoingIntra = new Set(edges.map((e) => e.from));
        const colAExits: Array<{aBox: PlacedGraphNode; midY: number; blocked: boolean}> = [];
        for (const nid of ps.squad.colAIds) {
            if (hasOutgoingIntra.has(nid)) continue;
            const aBox = placedNodes.get(nid);
            if (!aBox || aBox.node.kind === "gate") continue;
            const midY = Math.round(aBox.y + aBox.h / 2);
            const blocked = colBBoxes.some((bb) => midY >= bb.y - 6 && midY <= bb.y + bb.h + 6);
            colAExits.push({aBox, midY, blocked});
        }
        const totalBlocked = colAExits.filter((item) => item.blocked).length;
        let blockedIdx = 0;

        colAExits.forEach(({aBox, midY, blocked}, exitIdx) => {
            const n = aBox.node;
            let laneY: number | undefined;
            if (blocked) {
                laneY = Math.round(ps.y + ps.h - 8 - (totalBlocked - 1 - blockedIdx) * 6);
                blockedIdx += 1;
            } else if (colAExits.length > 1) {
                // 未被右列遮挡的多张左列卡片也在各自水平高度错开离团锚点 X，避免在右侧走廊汇成同一垂直切线
                laneY = midY;
            }
            const isStandby = n.kind === "standby";
            const isUnmergedBranch = aBox.id.startsWith("branch:") && n.kind !== "merged";
            const isMerged = n.kind === "merged" || n.tone === "merged";

            outgoing.push({
                fromId: aBox.id,
                squadId: ps.id,
                startX: aBox.x + aBox.w,
                startY: midY,
                laneY,
                corridorExitX: globalCorridorExitX + (exitIdx % 4) * 5,
                targetId: isMerged || isUnmergedBranch ? "master-merge" : "gate-3",
                kind: isMerged
                    ? "merged"
                    : isStandby
                        ? "standby"
                        : n.untracked
                            ? "untracked"
                            : n.tone === "quiet"
                                ? "gate"
                                : n.tone === "running"
                                    ? "live"
                                    : "delivered",
                dashed: isStandby || n.untracked || n.tone === "quiet" || n.tone === "snapshot" || isUnmergedBranch,
                flow: orcaOnline && n.tone === "running",
            });
        });
    }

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
                const cSpan = FINITE(Math.max(26, (x2 - exitX) * 0.55));
                if (item.laneY !== undefined && Math.abs(item.laneY - item.startY) > 6) {
                    const stepX = FINITE(item.startX + 13);
                    path = `M ${FINITE(item.startX)} ${FINITE(item.startY)} C ${stepX} ${FINITE(item.startY)}, ${stepX} ${yLane}, ${FINITE(stepX + 13)} ${yLane} L ${exitX} ${yLane} C ${FINITE(exitX + cSpan)} ${yLane}, ${FINITE(x2 - cSpan)} ${y2}, ${x2} ${y2}`;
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

    // 4) 独立验收与待确认 ↓ 合入 master 闭环主干线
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

    // 顶部岛头单行状态摘要（R6：严格区分有在动会话的推进中专家团数与总分组数）
    let headerSummary: string;
    if (!orcaOnline) {
        headerSummary = `连不上 Orca${snapshotWorkerNodes.length > 0 ? ` · 保留 ${snapshotWorkerNodes.length} 快照` : ""} · ${gitAgeText}`;
    } else if (input.scope.kind === "work") {
        const squadPart = activeSquadCount > 0
            ? `${activeSquadCount} 团推进中（共 ${totalGroupCount} 组）`
            : `当前无在动团队 · 共 ${totalGroupCount} 组`;
        headerSummary = `${squadPart} · ${activeWorkerNodes.length} 代理在动`;
    } else {
        headerSummary = activeWorkerNodes.length > 0
            ? `${activeSquadCount > 0 ? `${activeSquadCount} 团推进中（共 ${totalGroupCount} 组）` : `共 ${totalGroupCount} 组`} · ${activeWorkerNodes.length} 代理在动 · ${orcaAgeText}`
            : `当前无在动团队 · 共 ${totalGroupCount} 组 · 0 代理在动${deliveredNodes.length > 0 ? ` · ${deliveredNodes.length} 份待验收` : ""}${gateNodes.length > 0 ? ` · ${gateNodes.length} 项待拍板` : ""}`;
    }

    // 键盘 ↑/↓ 切换节点顺序：按专家团从上到下组内节点 → 独立验收 → 合入 master → Chief
    const patrolOrderIds: string[] = [];
    for (const ps of placedSquads) {
        for (const mid of ps.memberIds) {
            if (placedNodes.has(mid)) patrolOrderIds.push(mid);
        }
    }
    patrolOrderIds.push("gate-3", "master-merge", "chief");

    const gateNodeIds = patrolOrderIds.filter((id) => placedNodes.get(id)?.node.kind === "gate");
    const allStandbyExpanded = expandableSquadIds.length > 0 && expandableSquadIds.every((id) => expandedSet.has(id));
    const activeAgents: SwarmActiveAgentCard[] = orcaOnline
        ? patrolOrderIds.flatMap((id): SwarmActiveAgentCard[] => {
            const n = placedNodes.get(id)?.node;
            if (!n || n.kind !== "worker" || (n.tone !== "running" && n.tone !== "quiet")) return [];
            return [{
                nodeId: n.id,
                sessionId: n.sessionId,
                title: n.title,
                runnerLabel: n.runnerLabel ?? "实时在跑",
                actionText: n.actionText,
                workTag: n.workTag,
                worktreeLabel: n.worktreeName ?? (n.branch ? n.branch.replace(/^notnotype\//u, "") : null),
                elapsedText: conciseMinutes(n.runningMinutes, "已跑"),
                tone: n.tone,
            }];
        })
        : [];

    return {
        worldW,
        worldH,
        orcaOnline,
        orcaError,
        orcaFetchedAt,
        gitAvailable,
        gitError,
        gitFetchedAt,
        headerSummary,
        activeAgents,
        totalStandbyCount,
        allStandbyExpanded,
        gateNodeIds,
        patrolOrderIds,
        placedSquads,
        placedNodes,
        nodeList: [...placedNodes.values()],
        edges,
        isPendingPlaceholder,
    };
}

function isTargetPresentInLayout(layout: SwarmGraphLayout, targetId: string): boolean {
    if (targetId.startsWith("squad:")) {
        const sqId = targetId.slice(6);
        return layout.placedSquads.some((s) => s.id === sqId);
    }
    return layout.placedNodes.has(targetId);
}

/**
 * 计算悬停、选中或「等你拍板」高亮时的双向因果路径集合（M2 + N2）：
 * - 先剔除 `placedNodes` 与 `placedSquads` 中已不存在的目标；若全部不存在则直接返回 `null`（画布 100% 恢复清晰，绝不全暗锁死）；
 * - `gateSpotlight === true` 且无临时悬停覆盖时，同时高亮全部待拍板节点及其因果链路。
 */
export function computeGraphFocusSets(
    layout: SwarmGraphLayout,
    focusTargetId: string | null,
    gateSpotlight = false,
): SwarmGraphFocusSets | null {
    if (focusTargetId && isTargetPresentInLayout(layout, focusTargetId)) {
        return mergeFocusTargets(layout, [focusTargetId]);
    }
    if (gateSpotlight && layout.gateNodeIds.length > 0) {
        return mergeFocusTargets(layout, layout.gateNodeIds);
    }
    return null;
}

function mergeFocusTargets(layout: SwarmGraphLayout, targetIds: readonly string[]): SwarmGraphFocusSets | null {
    const validTargets = targetIds.filter((tid) => isTargetPresentInLayout(layout, tid));
    if (validTargets.length === 0) return null;

    const nearNodes = new Set<string>();
    const nearSquads = new Set<string>();
    const nearEdges = new Set<string>();
    const selfIds = new Set<string>(validTargets);

    for (const tid of validTargets) {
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
