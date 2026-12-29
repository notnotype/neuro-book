<script setup lang="ts">
import {Button} from "@notnotype/nb-ui/components";
import {computed, nextTick, onBeforeUnmount, onMounted, ref, watch} from "vue";
import type {NodeLiveState} from "../../swarm/types.js";
import {
    buildNodeEvidenceItems,
    buildSmoothCorridorCurve,
    cleanTeamShortCode,
    computeCausalChain,
    computeSwimlaneBarLayout,
    findPendingFinalMerge,
    groupNodesIntoSwimlanes,
    pickLeadRealCaptureIndex,
    SWARM_BTN_APPROVE_SM,
    SWARM_BTN_PAPER_SM,
    type ChangeDecisionReceipt,
    type SwarmApiStateData,
    type SwarmMainViewMode,
    type SwarmVisualTone,
    type SwimlaneBarLayout,
} from "../host/swarm.js";

/**
 * R2 蜂群总控台主画布容器：
 * 1) 默认主视角 `swimlane`：S05 宣纸主泳道岛 + 1:1 右端总装站台 + S02 同画布走廊感知 SVG 三次贝塞尔真连线；
 * 2) 次级视角 `gallery`：S01 已交稿 2× 真机实拍大画幅视觉展板（无图态出引导不画空框）；
 * 3) 次级视角 `org`：S08 四级组织架构（L00 → L0 + 独立审计 → 各领域战队）。
 * 契约见同名 .md（受控零件 state:local，耦合度 0，零业务节点/战队硬编码）。
 */
const props = defineProps<{
    data: SwarmApiStateData;
    activeView: SwarmMainViewMode;
    selectedNodeId: string | null;
    drawerOpen: boolean;
    hoveredNodeId: string | null;
    canWrite: boolean;
    writeDisabledReason: string | null;
    busyIntent: string | null;
    finalMergeReceipt?: ChangeDecisionReceipt | null;
}>();

const emit = defineEmits<{
    "hover-node": [nodeId: string | null];
    "inspect-node": [nodeId: string];
    "switch-view": [view: SwarmMainViewMode];
    "approve-final-merge": [];
}>();

const snap = computed(() => props.data.snapshot);
const org = computed(() => props.data.topology.organization);
const mergeBranch = computed(() => snap.value.integrationBranch);

const swimlaneRows = computed(() => groupNodesIntoSwimlanes(props.data));

const brokenThumbs = ref<Record<string, boolean>>({});
function onThumbError(url: string | null | undefined): void {
    if (!url) return;
    brokenThumbs.value = {...brokenThumbs.value, [url]: true};
    void nextTick(() => recomputeEdges());
}

/** 提取每个节点的首张可用 2× 真机截图 URL（无真机图或图片破损返回 null，确保 0 空图框）。 */
const leadRealShotByNode = computed(() => {
    const map = new Map<string, {url: string; label: string; totalReal: number; totalDesign: number}>();
    for (const node of snap.value.nodes) {
        const ev = buildNodeEvidenceItems(node, props.data);
        const validReals = ev.realCaptures.filter((c) => Boolean(c.url && !brokenThumbs.value[c.url]));
        if (validReals.length > 0) {
            const leadIdx = pickLeadRealCaptureIndex(validReals, "light");
            const lead = validReals[leadIdx] ?? validReals[0]!;
            const validDesigns = [
                ...ev.references.filter((r) => r.isImage || r.openableInIframe),
                ...ev.designCaptures,
            ];
            map.set(node.nodeId, {
                url: lead.url!,
                label: lead.label,
                totalReal: validReals.length,
                totalDesign: validDesigns.length,
            });
        }
    }
    return map;
});

const layoutByNode = computed(() => {
    const map = new Map<string, SwimlaneBarLayout>();
    for (const node of snap.value.nodes) {
        map.set(node.nodeId, computeSwimlaneBarLayout(node, props.data));
    }
    return map;
});

const focusNodeId = computed(() =>
    props.hoveredNodeId ?? (props.drawerOpen ? props.selectedNodeId : null),
);

const causalChain = computed(() =>
    focusNodeId.value
        ? computeCausalChain(
            focusNodeId.value,
            snap.value.nodes,
            mergeBranch.value.mergedNodeIds,
            mergeBranch.value.mergeQueue,
        )
        : null,
);

function isNodeInChain(nodeId: string): boolean {
    const c = causalChain.value;
    if (!c) return false;
    return nodeId === c.focusId || c.ancestors.has(nodeId) || c.descendants.has(nodeId);
}

function isNodeDimmed(nodeId: string): boolean {
    const c = causalChain.value;
    if (!c) return false;
    return !isNodeInChain(nodeId);
}

function dotOfTone(tone: SwarmVisualTone): string {
    switch (tone) {
    case "running": return "dot-running";
    case "review": return "dot-review";
    case "decision": return "dot-decision";
    case "merged": return "dot-merged";
    case "paused": return "dot-paused";
    case "external": return "dot-external";
    default: return "dot-standby";
    }
}

function pillOfTone(tone: SwarmVisualTone): string {
    switch (tone) {
    case "running":
    case "external": return "pill-running";
    case "review":
    case "decision": return "pill-review";
    case "merged": return "pill-merged";
    case "paused": return "pill-paused";
    default: return "pill-standby";
    }
}

function fillOfTone(tone: SwarmVisualTone): string {
    switch (tone) {
    case "running": return "fill-running";
    case "review":
    case "decision": return "fill-review";
    case "merged": return "fill-merged";
    case "paused": return "fill-paused";
    default: return "fill-none";
    }
}

type TrainSlotView =
    | {kind: "ticket"; nodeId: string; title: string; note: string; stateCls: string; dotCls: string}
    | {kind: "quiet"; nodeId: string; text: string};

const trainSlotByNode = computed(() => {
    const map = new Map<string, TrainSlotView>();
    const mergedIds = mergeBranch.value.mergedNodeIds;
    const queue = mergeBranch.value.mergeQueue;

    for (const node of snap.value.nodes) {
        const mergedIdx = mergedIds.indexOf(node.nodeId);
        if (mergedIdx >= 0) {
            map.set(node.nodeId, {
                kind: "ticket",
                nodeId: node.nodeId,
                title: node.title,
                note: `#${mergedIdx + 1} 已合入总装 · core v${mergeBranch.value.coreVersion}`,
                stateCls: "is-merged",
                dotCls: "dot-merged",
            });
            continue;
        }
        const qIdx = queue.findIndex((t) => t.nodeId === node.nodeId);
        if (qIdx >= 0) {
            const ticket = queue[qIdx]!;
            const order = mergedIds.length + qIdx + 1;
            const gateText = ticket.ticketState === "stale"
                ? "候选票已失效"
                : ticket.gate1Status === "passed"
                    ? "Gate 1 已通过"
                    : ticket.gate1Status === "running"
                        ? "正在校验入列"
                        : ticket.gate1Status === "failed"
                            ? "Gate 1 未通过"
                            : "排队等候校验";
            map.set(node.nodeId, {
                kind: "ticket",
                nodeId: node.nodeId,
                title: node.title,
                note: `#${order} ${gateText} · rev ${ticket.topologyRevision}`,
                stateCls: ticket.gate1Status === "running" || ticket.gate1Status === "passed" ? "is-verifying" : "",
                dotCls: ticket.ticketState === "stale" || ticket.gate1Status === "failed"
                    ? "dot-paused"
                    : ticket.gate1Status === "passed" || ticket.gate1Status === "running"
                        ? "dot-review"
                        : "dot-standby",
            });
            continue;
        }
        if (node.integrationStatus === "ready_for_audit") {
            const shotCount = leadRealShotByNode.value.get(node.nodeId)?.totalReal ?? 0;
            map.set(node.nodeId, {
                kind: "ticket",
                nodeId: node.nodeId,
                title: node.title,
                note: shotCount > 0 ? `已交稿（${shotCount} 张 2× 图）· 待首审入列` : "已交稿 · 待首审入列",
                stateCls: "is-verifying",
                dotCls: "dot-review",
            });
            continue;
        }

        const lay = layoutByNode.value.get(node.nodeId);
        let quietText = "通道待命";
        if (node.deliverableKind === "tooling") quietText = "工具链底座";
        else if (lay?.tone === "running") quietText = `${lay.pctLabel || "进行中"} · 实装推进中`;
        else if (lay?.tone === "decision") quietText = "等待拍板后继续";
        else if (lay?.tone === "review") quietText = "已交稿 · 待拆锁入列";
        else if (lay?.tone === "external") quietText = "外部交接观测";
        else if (node.integrationStatus === "blocked_by_deps") quietText = "等待前置合入";

        map.set(node.nodeId, {kind: "quiet", nodeId: node.nodeId, text: quietText});
    }
    return map;
});

const trainHeaderSummary = computed(() => {
    const merged = mergeBranch.value.mergedNodeIds.length;
    const queued = mergeBranch.value.mergeQueue.length;
    const readyAudit = snap.value.nodes.filter((n) => n.integrationStatus === "ready_for_audit").length;
    if (merged === 0 && queued === 0 && readyAudit === 0) {
        return "0 入列 · 通道待命";
    }
    return `${merged} 合入 · ${readyAudit} 待审 · ${queued} 排队`;
});

const awaitingOwnerMerge = computed(() => snap.value.lifecyclePhase === "awaiting_owner_merge");
const pendingFinalMerge = computed(() =>
    findPendingFinalMerge(snap.value.ownerCommands, props.finalMergeReceipt),
);

const gateCardSummary = computed(() => {
    if (pendingFinalMerge.value) {
        return {
            pillCls: "pill-merged",
            pillText: "已收件",
            note: pendingFinalMerge.value,
        };
    }
    if (props.finalMergeReceipt && props.finalMergeReceipt.status !== "ok") {
        return {
            pillCls: "pill-paused",
            pillText: "需复核",
            note: props.finalMergeReceipt.message,
        };
    }
    if (awaitingOwnerMerge.value) {
        return {
            pillCls: "pill-review",
            pillText: "终审就绪",
            note: !props.canWrite && props.writeDisabledReason
                ? props.writeDisabledReason
                : `单通道校验已通过（${mergeBranch.value.name}），可批准合入基准分支`,
        };
    }
    const productNodes = snap.value.nodes.filter((n) => n.deliverableKind === "product");
    const allMerged = productNodes.length > 0 && productNodes.every((n) => mergeBranch.value.mergedNodeIds.includes(n.nodeId));
    if (allMerged) {
        return {
            pillCls: "pill-merged",
            pillText: "全部已合入",
            note: "全部产品交付节点均已合入总装主线",
        };
    }
    return {
        pillCls: "pill-standby",
        pillText: "守候合龙",
        note: `待各节点交稿并通过 ${org.value.mergeTrain.gate1.name} / ${org.value.mergeTrain.gate2.name} 后开放终审`,
    };
});

function teamCountDesc(nodes: readonly NodeLiveState[]): string {
    const running = nodes.filter((n) => n.executionStatus === "running" || n.executionStatus === "reflecting").length;
    const merged = nodes.filter((n) => n.integrationStatus === "merged").length;
    const ready = nodes.filter((n) => n.integrationStatus === "ready_for_audit" || leadRealShotByNode.value.has(n.nodeId)).length;
    let desc = `${nodes.length} 项`;
    if (running > 0) desc += ` · ${running} 在跑`;
    else if (merged > 0) desc += ` · ${merged} 已合入`;
    else if (ready > 0) desc += ` · ${ready} 已交稿`;
    return desc;
}

// ---- S02 同画布走廊感知 SVG 三次贝塞尔连线动态测量 ----
type SvgEdgeItem = {
    key: string;
    d: string;
    dashed: boolean;
    dimmed: boolean;
    highlighted: boolean;
    stroke: string;
};
type SvgPortItem = {
    key: string;
    cx: number;
    cy: number;
    filled: boolean;
    stroke: string;
};

const swimlaneSheetRef = ref<HTMLElement | null>(null);
const swimlaneBodyRef = ref<HTMLElement | null>(null);
const svgViewBox = ref("0 0 1000 400");
const bgEdges = ref<SvgEdgeItem[]>([]);
const fgEdges = ref<SvgEdgeItem[]>([]);
const portCircles = ref<SvgPortItem[]>([]);

function recomputeEdges(): void {
    const body = swimlaneBodyRef.value;
    if (!body || props.activeView !== "swimlane") return;
    const bodyRect = body.getBoundingClientRect();
    if (bodyRect.width <= 0 || bodyRect.height <= 0) return;

    const w = body.clientWidth || Math.round(bodyRect.width);
    const h = body.clientHeight || Math.round(bodyRect.height);
    svgViewBox.value = `0 0 ${w} ${h}`;

    const barEls = new Map<string, HTMLElement>();
    body.querySelectorAll<HTMLElement>("[data-node-bar]").forEach((el) => {
        const id = el.getAttribute("data-node-bar");
        if (id) barEls.set(id, el);
    });

    const trainEls = new Map<string, HTMLElement>();
    body.querySelectorAll<HTMLElement>("[data-train-node]").forEach((el) => {
        const id = el.getAttribute("data-train-node");
        if (id) trainEls.set(id, el);
    });

    const pt = (el: HTMLElement, side: "in" | "out" | "bottom") => {
        const r = el.getBoundingClientRect();
        const x = side === "out" ? r.right - bodyRect.left : r.left - bodyRect.left;
        const y = side === "bottom" ? r.bottom - bodyRect.top : r.top + r.height * 0.5 - bodyRect.top;
        return {x, y};
    };

    const nodeById = new Map(snap.value.nodes.map((n) => [n.nodeId, n]));
    const chain = causalChain.value;
    const nextBg: SvgEdgeItem[] = [];
    const nextFg: SvgEdgeItem[] = [];
    const nextPorts: SvgPortItem[] = [];

    // 1) 上下游规范因果依赖曲线
    for (const target of snap.value.nodes) {
        const targetEl = barEls.get(target.nodeId);
        if (!targetEl) continue;

        for (const srcId of target.canonicalDependsOn) {
            const src = nodeById.get(srcId);
            const srcEl = barEls.get(srcId);
            if (!src || !srcEl) continue;

            const srcRect = srcEl.getBoundingClientRect();
            const tgtRect = targetEl.getBoundingClientRect();

            let p1: {x: number; y: number};
            let p2: {x: number; y: number};
            let curveMode: "corridor" | "drop" | "elbow" = "corridor";

            if (src.parentTeamId === target.parentTeamId && srcRect.right > tgtRect.left - 8 && tgtRect.left >= srcRect.left) {
                p1 = {
                    x: Math.min(srcRect.left - bodyRect.left + 16, tgtRect.left - bodyRect.left - 10),
                    y: srcRect.bottom - bodyRect.top,
                };
                p2 = pt(targetEl, "in");
                curveMode = "elbow";
            } else if (srcRect.right > tgtRect.left + 8) {
                const corridorX = tgtRect.left - bodyRect.left - 14;
                p1 = {x: corridorX, y: srcRect.bottom - bodyRect.top};
                p2 = pt(targetEl, "in");
                curveMode = "drop";
            } else {
                p1 = pt(srcEl, "out");
                p2 = pt(targetEl, "in");
            }

            const d = buildSmoothCorridorCurve(p1, p2, curveMode);
            const edgeKey = `${srcId}->${target.nodeId}`;
            const isHi = chain ? chain.activeEdges.has(edgeKey) : false;
            const isDim = Boolean(chain && !isHi);
            const tgtTone = layoutByNode.value.get(target.nodeId)?.tone ?? "standby";
            const srcTone = layoutByNode.value.get(srcId)?.tone ?? "standby";
            const dashed = snap.value.lifecyclePhase === "standby" || tgtTone === "standby";

            let stroke = "var(--accent-main)";
            if (srcTone === "merged" && tgtTone === "merged") stroke = "var(--status-success)";
            else if (tgtTone === "decision" || srcTone === "decision") stroke = "var(--status-warning)";

            nextBg.push({key: `bg-${edgeKey}`, d, dashed, dimmed: isDim, highlighted: isHi, stroke});
            if (isHi) {
                nextFg.push({key: `fg-${edgeKey}`, d, dashed, dimmed: false, highlighted: true, stroke});
                nextPorts.push(
                    {key: `p1-${edgeKey}`, cx: Number(p1.x.toFixed(1)), cy: Number(p1.y.toFixed(1)), filled: false, stroke},
                    {key: `p2-${edgeKey}`, cx: Number(p2.x.toFixed(1)), cy: Number(p2.y.toFixed(1)), filled: true, stroke},
                );
            }
        }
    }

    // 2) 已延伸至独立审计右缘的节点 → 右侧 1:1 对齐总装票卡输送短桥
    for (const [nodeId, slot] of trainSlotByNode.value.entries()) {
        if (slot.kind !== "ticket") continue;
        const lay = layoutByNode.value.get(nodeId);
        if (!lay || lay.left + lay.width < 85) continue;
        const srcEl = barEls.get(nodeId);
        const slotEl = trainEls.get(nodeId);
        if (!srcEl || !slotEl) continue;

        const p1 = pt(srcEl, "out");
        const p2 = pt(slotEl, "in");
        const d = buildSmoothCorridorCurve(p1, p2, "corridor");
        const edgeKey = `${nodeId}=>train:${nodeId}`;
        const isHi = chain ? (chain.activeEdges.has(edgeKey) || chain.focusId === nodeId) : false;
        const isDim = Boolean(chain && !isHi);
        const isMerged = slot.stateCls === "is-merged";
        const stroke = isMerged ? "var(--status-success)" : "var(--status-warning)";

        nextBg.push({key: `bg-${edgeKey}`, d, dashed: !isMerged, dimmed: isDim, highlighted: isHi, stroke});
        if (isHi) {
            nextFg.push({key: `fg-${edgeKey}`, d, dashed: !isMerged, dimmed: false, highlighted: true, stroke});
            nextPorts.push(
                {key: `p1-${edgeKey}`, cx: Number(p1.x.toFixed(1)), cy: Number(p1.y.toFixed(1)), filled: false, stroke},
                {key: `p2-${edgeKey}`, cx: Number(p2.x.toFixed(1)), cy: Number(p2.y.toFixed(1)), filled: true, stroke},
            );
        }
    }

    bgEdges.value = nextBg;
    fgEdges.value = nextFg;
    portCircles.value = nextPorts;
}

let resizeObserver: ResizeObserver | null = null;
const onWindowResize = () => recomputeEdges();

// S10：监听 swimlaneSheetRef，在 v-if 切去展板/架构再切回泳道时自动重绑 ResizeObserver
watch(
    swimlaneSheetRef,
    (el) => {
        resizeObserver?.disconnect();
        resizeObserver = null;
        if (el && typeof ResizeObserver !== "undefined") {
            resizeObserver = new ResizeObserver(() => recomputeEdges());
            resizeObserver.observe(el);
        }
        void nextTick(() => recomputeEdges());
    },
    {immediate: true},
);

onMounted(() => {
    window.addEventListener("resize", onWindowResize);
});

onBeforeUnmount(() => {
    resizeObserver?.disconnect();
    resizeObserver = null;
    window.removeEventListener("resize", onWindowResize);
});

watch(
    [
        () => props.data,
        () => props.activeView,
        () => props.hoveredNodeId,
        () => props.selectedNodeId,
        () => props.drawerOpen,
    ],
    () => {
        void nextTick(() => recomputeEdges());
    },
);

// ---- 视觉展板（Gallery）数据列表 ----
const galleryNodes = computed(() =>
    snap.value.nodes
        .filter((n) => leadRealShotByNode.value.has(n.nodeId))
        .map((node) => ({
            node,
            shot: leadRealShotByNode.value.get(node.nodeId)!,
            layout: layoutByNode.value.get(node.nodeId)!,
        })),
);
</script>

<template>
    <main class="workspace-scroll nb-scroll relative" data-testid="swarm-workspace-scroll">
        <!-- ==================== 主视图 A：S05 战队水平并行泳道 + 1:1 总装站台 + S02 走廊贝塞尔真连线 ==================== -->
        <section
            v-if="activeView === 'swimlane'"
            aria-label="战队并行推进泳道与总装站台"
            data-testid="swarm-swimlane-view"
        >
            <div ref="swimlaneSheetRef" class="swimlane-sheet">
                <div class="swimlane-header">
                    <div class="sh-rail">
                        <span>{{ swimlaneRows.length }} 大战队泳道</span>
                        <span class="tabular text-[11px] font-normal text-[var(--text-muted)]">{{ snap.nodes.length }} 节点</span>
                    </div>
                    <div class="sh-stages">
                        <div class="sh-stage-cell">
                            <span>底座就绪</span>
                            <span class="sh-stage-sub">公共原语与面板</span>
                        </div>
                        <div class="sh-stage-cell">
                            <span>并行实装</span>
                            <span class="sh-stage-sub">多战队隔离工作树</span>
                        </div>
                        <div class="sh-stage-cell">
                            <span>独立审计</span>
                            <span class="sh-stage-sub">视觉复核与终验</span>
                        </div>
                    </div>
                    <div class="sh-train" data-testid="swarm-merge-train-header">
                        <span class="inline-flex items-center gap-1.5 whitespace-nowrap">
                            <span class="i-lucide-git-merge size-3.5 text-[var(--text-secondary)]" aria-hidden="true" />
                            <span>总装站台</span>
                        </span>
                        <span class="tabular whitespace-nowrap text-[11px] font-normal text-[var(--text-muted)]">{{ trainHeaderSummary }}</span>
                    </div>
                </div>

                <div
                    ref="swimlaneBodyRef"
                    class="swimlane-body"
                    @mouseleave="emit('hover-node', null)"
                >
                    <!-- 阶段净空竖向细标线 -->
                    <div class="stage-guide-layer" aria-hidden="true">
                        <div class="stage-guide-line" style="left: 26.8%;" />
                        <div class="stage-guide-line" style="left: 69.0%;" />
                    </div>

                    <!-- S02 走廊感知平滑 SVG 贝塞尔因果连线三层 -->
                    <svg class="causal-svg causal-svg-bg" :viewBox="svgViewBox" aria-hidden="true">
                        <path
                            v-for="edge in bgEdges"
                            :key="edge.key"
                            :d="edge.d"
                            class="causal-edge-bg"
                            :class="edge.dimmed ? 'is-dimmed' : ''"
                            stroke-linecap="round"
                            :stroke-dasharray="edge.dashed ? '3.5 3.5' : undefined"
                        />
                    </svg>
                    <svg class="causal-svg causal-svg-fg" :viewBox="svgViewBox" aria-hidden="true">
                        <path
                            v-for="edge in fgEdges"
                            :key="edge.key"
                            :d="edge.d"
                            class="causal-edge-fg"
                            :stroke="edge.stroke"
                            stroke-linecap="round"
                            :stroke-dasharray="edge.dashed ? '3.5 3.5' : undefined"
                        />
                    </svg>
                    <svg class="causal-svg causal-svg-ports" :viewBox="svgViewBox" aria-hidden="true">
                        <circle
                            v-for="port in portCircles"
                            :key="port.key"
                            :cx="port.cx"
                            :cy="port.cy"
                            r="2.8"
                            :fill="port.filled ? port.stroke : 'var(--bg-panel)'"
                            :stroke="port.filled ? undefined : port.stroke"
                            :stroke-width="port.filled ? undefined : '1.6'"
                        />
                    </svg>

                    <!-- 各战队并行泳道行 -->
                    <div
                        v-for="(teamRow, teamIdx) in swimlaneRows"
                        :key="teamRow.teamId"
                        class="lane-row"
                        :data-testid="`swarm-lane-${teamRow.teamId}`"
                    >
                        <div class="lane-rail">
                            <div class="lane-title-row">
                                <span class="lane-title truncate" :title="teamRow.displayName">{{ teamRow.displayName }}</span>
                                <span class="lane-code shrink-0">{{ teamRow.shortCode }}</span>
                            </div>
                            <div class="lane-meta">预算 {{ teamRow.allocatedCalls }} · 上限 {{ teamRow.maxParallelAgents }}</div>
                            <div class="lane-meta">{{ teamCountDesc(teamRow.nodes) }}</div>
                        </div>

                        <div class="lane-track">
                            <div
                                v-for="node in teamRow.nodes"
                                :key="node.nodeId"
                                class="bar-slot"
                                :class="leadRealShotByNode.has(node.nodeId) ? 'is-visual-slot' : ''"
                            >
                                <button
                                    type="button"
                                    class="swim-bar"
                                    :class="[
                                        (layoutByNode.get(node.nodeId)?.tone === 'standby' || layoutByNode.get(node.nodeId)?.tone === 'external') ? 'is-standby-style' : '',
                                        drawerOpen && selectedNodeId === node.nodeId ? 'is-selected' : '',
                                        causalChain && isNodeInChain(node.nodeId) ? 'is-in-chain' : '',
                                        isNodeDimmed(node.nodeId) ? 'is-dimmed' : '',
                                    ]"
                                    :style="{
                                        left: `${layoutByNode.get(node.nodeId)?.left ?? 28.2}%`,
                                        width: `${layoutByNode.get(node.nodeId)?.width ?? 34.5}%`,
                                    }"
                                    :data-node-bar="node.nodeId"
                                    :data-testid="`swarm-node-${node.nodeId}`"
                                    :aria-pressed="drawerOpen && selectedNodeId === node.nodeId"
                                    :aria-label="`${node.nodeId} ${node.title}，${layoutByNode.get(node.nodeId)?.badgeLabel ?? ''}`"
                                    @mouseenter="emit('hover-node', node.nodeId)"
                                    @focus="emit('hover-node', node.nodeId)"
                                    @blur="emit('hover-node', null)"
                                    @click="emit('inspect-node', node.nodeId)"
                                >
                                    <span class="swim-bar-clip">
                                        <span
                                            class="swim-bar-fill"
                                            :class="fillOfTone(layoutByNode.get(node.nodeId)?.tone ?? 'standby')"
                                            :style="{width: `${layoutByNode.get(node.nodeId)?.fillPct ?? 0}%`}"
                                        />
                                    </span>

                                    <span class="swim-bar-content">
                                        <!-- 有实拍图节点内嵌 56×34 2× 缩略帧；无图节点 0 空图框！ -->
                                        <img
                                            v-if="leadRealShotByNode.has(node.nodeId)"
                                            class="swim-mini-thumb"
                                            :src="leadRealShotByNode.get(node.nodeId)!.url"
                                            :alt="`${node.title} 2× 实拍微缩帧`"
                                            @error="onThumbError(leadRealShotByNode.get(node.nodeId)?.url)"
                                        />

                                        <span class="swim-text-col">
                                            <span class="swim-title-row">
                                                <span
                                                    class="status-dot"
                                                    :class="dotOfTone(layoutByNode.get(node.nodeId)?.tone ?? 'standby')"
                                                    aria-hidden="true"
                                                />
                                                <span class="swim-title" :title="`${node.nodeId} · ${node.title}`">{{ node.title }}</span>
                                            </span>
                                            <span class="swim-action" :title="`${node.nodeId} · ${layoutByNode.get(node.nodeId)?.actionText ?? ''}`">
                                                <span class="font-mono text-[10.5px] text-[var(--text-secondary)]">{{ node.nodeId }}</span>
                                                <span aria-hidden="true"> · </span>
                                                <span>{{ layoutByNode.get(node.nodeId)?.actionText }}</span>
                                            </span>
                                        </span>

                                        <span class="swim-meta-end">
                                            <span v-if="layoutByNode.get(node.nodeId)?.pctLabel" class="swim-pct">
                                                {{ layoutByNode.get(node.nodeId)!.pctLabel }}
                                            </span>
                                            <span class="state-pill" :class="pillOfTone(layoutByNode.get(node.nodeId)?.tone ?? 'standby')">
                                                {{ layoutByNode.get(node.nodeId)?.badgeLabel }}
                                            </span>
                                        </span>
                                    </span>
                                </button>
                            </div>
                        </div>

                        <!-- 右列：1:1 水平对齐的 Merge Train 单通道总装站台 -->
                        <div class="lane-train" :data-testid="teamIdx === swimlaneRows.length - 1 ? 'swarm-merge-train' : undefined">
                            <template v-if="teamIdx < swimlaneRows.length - 1">
                                <div
                                    v-for="node in teamRow.nodes"
                                    :key="node.nodeId"
                                    class="train-slot"
                                    :class="leadRealShotByNode.has(node.nodeId) ? 'is-visual-slot' : ''"
                                >
                                    <button
                                        v-if="trainSlotByNode.get(node.nodeId)?.kind === 'ticket'"
                                        type="button"
                                        class="train-ticket"
                                        :class="[
                                            (trainSlotByNode.get(node.nodeId) as Extract<TrainSlotView, {kind: 'ticket'}>).stateCls,
                                            causalChain && causalChain.focusId === node.nodeId ? 'is-in-chain' : '',
                                            causalChain && causalChain.focusId !== node.nodeId ? 'is-dimmed' : '',
                                        ]"
                                        :data-train-node="node.nodeId"
                                        @mouseenter="emit('hover-node', node.nodeId)"
                                        @click="emit('inspect-node', node.nodeId)"
                                    >
                                        <span class="flex w-full items-center justify-between gap-1.5">
                                            <span class="truncate text-[12px] font-medium text-[var(--text-main)]">
                                                {{ node.nodeId }} · {{ (trainSlotByNode.get(node.nodeId) as Extract<TrainSlotView, {kind: 'ticket'}>).title }}
                                            </span>
                                            <span
                                                class="status-dot"
                                                :class="(trainSlotByNode.get(node.nodeId) as Extract<TrainSlotView, {kind: 'ticket'}>).dotCls"
                                                aria-hidden="true"
                                            />
                                        </span>
                                        <span class="tabular truncate text-[11px] text-[var(--text-secondary)]">
                                            {{ (trainSlotByNode.get(node.nodeId) as Extract<TrainSlotView, {kind: 'ticket'}>).note }}
                                        </span>
                                    </button>
                                    <span v-else class="train-quiet-hint">
                                        {{ (trainSlotByNode.get(node.nodeId) as Extract<TrainSlotView, {kind: 'quiet'}> | undefined)?.text ?? "通道待命" }}
                                    </span>
                                </div>
                            </template>

                            <!-- 末行总装站台：终审合入闸门操作卡 -->
                            <div v-else class="train-gate-card">
                                <div>
                                    <div class="flex items-center justify-between gap-1.5">
                                        <span class="text-[12px] font-semibold text-[var(--text-main)]">终审合入闸门</span>
                                        <span class="state-pill" :class="gateCardSummary.pillCls">{{ gateCardSummary.pillText }}</span>
                                    </div>
                                    <div
                                        id="swarm-train-gate-reason"
                                        role="status"
                                        class="mt-1 line-clamp-2 text-[11.5px]"
                                        :class="props.finalMergeReceipt && props.finalMergeReceipt.status !== 'ok' ? 'text-[var(--status-danger)]' : pendingFinalMerge ? 'text-[var(--status-success)]' : 'text-[var(--text-secondary)]'"
                                    >
                                        {{ gateCardSummary.note }}
                                    </div>
                                </div>

                                <span
                                    v-if="awaitingOwnerMerge"
                                    class="block w-full"
                                    :title="!canWrite ? (writeDisabledReason ?? '当前不可终审合入') : pendingFinalMerge ?? undefined"
                                >
                                    <Button
                                        variant="ghost"
                                        size="sm"
                                        block
                                        icon-class="i-lucide-git-merge"
                                        :class="SWARM_BTN_APPROVE_SM"
                                        :disabled="!canWrite || busyIntent === 'approve_final_merge' || Boolean(pendingFinalMerge)"
                                        aria-describedby="swarm-train-gate-reason"
                                        data-testid="swarm-approve-final-merge-btn"
                                        @click="emit('approve-final-merge')"
                                    >
                                        {{
                                            busyIntent === "approve_final_merge"
                                                ? "正在提交…"
                                                : pendingFinalMerge
                                                    ? "已收件待合入"
                                                    : "批准终审合入"
                                        }}
                                    </Button>
                                </span>
                                <Button
                                    v-else
                                    variant="ghost"
                                    size="sm"
                                    block
                                    :class="SWARM_BTN_PAPER_SM"
                                    disabled
                                    aria-describedby="swarm-train-gate-reason"
                                >
                                    暂无待放行项
                                </Button>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </section>

        <!-- ==================== 次级视图 B：S01 已交稿 2× 真机实拍视觉展板 ==================== -->
        <section
            v-else-if="activeView === 'gallery'"
            aria-label="已交稿视觉展板"
            data-testid="swarm-gallery-view"
        >
            <div v-if="galleryNodes.length === 0" class="swimlane-sheet mx-auto max-w-[680px] px-8 py-12 text-center">
                <h2 class="font-serif-title m-0 text-[17px] font-semibold text-[var(--text-main)]">
                    当前暂无已登记的 2× 真机实拍截图
                </h2>
                <p class="mx-auto mt-2 max-w-[46em] text-[13px] text-[var(--text-secondary)]">
                    各席位完成界面实装并上传 2× 真机截图后将自动在此按 16:10 画幅平铺展示；你现在可以在并行泳道跟踪各战队状态，或点开任意节点检视其定案活原型与验收条款。
                </p>
                <div class="mt-5 flex items-center justify-center">
                    <Button
                        variant="ghost"
                        size="sm"
                        icon-class="i-lucide-sliders-horizontal"
                        :class="SWARM_BTN_PAPER_SM"
                        @click="emit('switch-view', 'swimlane')"
                    >
                        返回并行泳道查看进度
                    </Button>
                </div>
            </div>

            <div v-else class="gallery-grid">
                <article
                    v-for="entry in galleryNodes"
                    :key="entry.node.nodeId"
                    class="gallery-card"
                    tabindex="0"
                    role="button"
                    :aria-label="`打开 ${entry.node.nodeId} ${entry.node.title} 16:10 0ms 瞬切审片台`"
                    :data-testid="`swarm-gallery-card-${entry.node.nodeId}`"
                    @click="emit('inspect-node', entry.node.nodeId)"
                    @keydown.enter.prevent="emit('inspect-node', entry.node.nodeId)"
                    @keydown.space.prevent="emit('inspect-node', entry.node.nodeId)"
                >
                    <div class="gallery-img-frame">
                        <img
                            :src="entry.shot.url"
                            :alt="`${entry.node.title} 2× 真机实拍`"
                            @error="onThumbError(entry.shot.url)"
                        />
                    </div>
                    <div class="flex flex-col gap-2 p-4">
                        <div class="flex items-center justify-between gap-2">
                            <div class="flex min-w-0 items-center gap-2">
                                <span class="status-dot" :class="dotOfTone(entry.layout.tone)" aria-hidden="true" />
                                <h3 class="font-serif-title m-0 truncate text-[16px] font-semibold text-[var(--text-main)]">
                                    {{ entry.node.nodeId }} · {{ entry.node.title }}
                                </h3>
                            </div>
                            <span class="state-pill shrink-0" :class="pillOfTone(entry.layout.tone)">
                                {{ entry.layout.badgeLabel }}
                            </span>
                        </div>
                        <p class="m-0 text-[12.5px] text-[var(--text-secondary)]">{{ entry.layout.actionText }}</p>
                        <div class="flex items-center justify-between border-t border-[var(--divider)] pt-2 text-[12px] text-[var(--text-muted)]">
                            <span class="tabular">
                                {{ cleanTeamShortCode(entry.node.parentTeamId) }} · {{ entry.shot.totalReal }} 张 2× 真机图 / {{ entry.shot.totalDesign }} 份原稿参照
                            </span>
                            <span class="font-medium text-[var(--accent-text)]">打开 0ms 瞬切舞台</span>
                        </div>
                    </div>
                </article>
            </div>
        </section>

        <!-- ==================== 次级视图 C：S08 四级组织架构 ==================== -->
        <section
            v-else
            class="org-wrap"
            aria-label="四级组织架构"
            data-testid="swarm-org-panel"
        >
            <!-- L00 + L0 + 独立审计顶层架构 -->
            <div class="grid w-full grid-cols-1 gap-3.5 md:grid-cols-3">
                <div class="org-node-box">
                    <div class="flex items-center justify-between gap-2">
                        <span class="font-mono text-[11.5px] text-[var(--text-muted)]">L00 · 最高决策层</span>
                        <span class="state-pill pill-merged">随时插嘴与终裁</span>
                    </div>
                    <div class="font-serif-title mt-1 text-[15.5px] font-semibold text-[var(--text-main)]">
                        {{ org.owner.label }}
                    </div>
                    <div class="mt-1 text-[12px] text-[var(--text-secondary)]">
                        需求热插派发、原语申购拍板、2× 视觉验收与总装终审放行。
                    </div>
                </div>

                <div class="org-node-box">
                    <div class="flex items-center justify-between gap-2">
                        <span class="font-mono text-[11.5px] text-[var(--text-muted)]">L0 · 调度中枢</span>
                        <span class="state-pill pill-running tabular">
                            席位 {{ snap.cockpit.agents.active }}/{{ snap.cockpit.agents.effectiveCap }}
                        </span>
                    </div>
                    <div class="font-serif-title mt-1 text-[15.5px] font-semibold text-[var(--text-main)]">
                        {{ org.l0Chief.name }}
                    </div>
                    <div class="tabular mt-1 text-[12px] text-[var(--text-secondary)]">
                        统筹 {{ snap.cockpit.budget.totalCalls }} 预算池（余 {{ snap.cockpit.budget.availableCalls }}）、双闸滞回扩缩与 Merge Train 单通道秩序。
                    </div>
                </div>

                <div class="org-node-box">
                    <div class="flex items-center justify-between gap-2">
                        <span class="font-mono text-[11.5px] text-[var(--text-muted)]">{{ org.auditGroup.teamId }} · 独立只读审计</span>
                        <span class="state-pill pill-review tabular">
                            专用池 {{ snap.cockpit.budget.auditBudget.available }}/{{ snap.cockpit.budget.auditBudget.allocated }}
                        </span>
                    </div>
                    <div class="font-serif-title mt-1 text-[15.5px] font-semibold text-[var(--text-main)]">
                        {{ org.auditGroup.name }}
                    </div>
                    <div class="mt-1 text-[12px] text-[var(--text-secondary)]">
                        与实装隔离：执行公共原语查重、12 锚点计算样式核验与视觉终审（绿 {{ snap.cockpit.auditSummary.greenCount }} · 黄 {{ snap.cockpit.auditSummary.yellowCount }} · 红/否决 {{ snap.cockpit.auditSummary.redCount }}/{{ snap.cockpit.auditSummary.activeVetoCount }}）。
                    </div>
                </div>
            </div>

            <!-- 领域战队网格（L1 / L2） -->
            <div class="org-teams-grid">
                <div
                    v-for="teamRow in swimlaneRows"
                    :key="teamRow.teamId"
                    class="org-node-box flex flex-col gap-2.5"
                >
                    <div>
                        <div class="flex items-center justify-between gap-2">
                            <span class="text-[13.5px] font-semibold text-[var(--text-main)]">
                                {{ teamRow.shortCode }} · {{ teamRow.displayName }}
                            </span>
                            <span class="tabular shrink-0 text-[11.5px] text-[var(--text-muted)]">
                                预算 {{ teamRow.spentCalls }}/{{ teamRow.allocatedCalls }} · 上限 {{ teamRow.maxParallelAgents }}
                            </span>
                        </div>
                        <div class="mt-0.5 truncate text-[11.5px] text-[var(--text-muted)]" :title="teamRow.roleSummary">
                            {{ teamRow.roleSummary }}
                        </div>
                    </div>

                    <div class="space-y-1.5">
                        <button
                            v-for="m in teamRow.nodes"
                            :key="m.nodeId"
                            type="button"
                            class="org-member-btn flex w-full cursor-pointer items-center justify-between gap-2 rounded-[var(--radius-button-md)] border border-transparent bg-[var(--bg-subtle)] px-2.5 py-2 text-left hover:bg-[var(--bg-hover)]"
                            :aria-pressed="drawerOpen && selectedNodeId === m.nodeId"
                            @click="emit('inspect-node', m.nodeId)"
                        >
                            <span class="flex min-w-0 items-center gap-2">
                                <span
                                    class="status-dot"
                                    :class="dotOfTone(layoutByNode.get(m.nodeId)?.tone ?? 'standby')"
                                    aria-hidden="true"
                                />
                                <span class="truncate text-[12.5px] font-medium text-[var(--text-main)]">
                                    {{ m.nodeId }} · {{ m.title }}
                                </span>
                            </span>
                            <span
                                class="state-pill shrink-0"
                                :class="pillOfTone(layoutByNode.get(m.nodeId)?.tone ?? 'standby')"
                            >
                                {{ layoutByNode.get(m.nodeId)?.badgeLabel }}
                            </span>
                        </button>
                    </div>
                </div>
            </div>
        </section>
    </main>
</template>

<style scoped>
.font-serif-title {
    font-family: var(--font-display);
}
.tabular {
    font-variant-numeric: tabular-nums;
}
.nb-scroll {
    position: relative;
    scrollbar-width: thin;
    scrollbar-color: color-mix(in srgb, var(--text-main) 24%, transparent) transparent;
}

.workspace-scroll {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    overflow-x: hidden;
    padding: 8px 18px 84px 18px;
}
@container nbdev-main (max-width: 1120px) {
    .workspace-scroll {
        padding: 8px 14px 84px 14px;
    }
}

.swimlane-sheet {
    --rail-w: 168px;
    --train-w: 228px;
    background-color: var(--bg-panel);
    border-radius: var(--radius-panel);
    border: 1px solid var(--nbdev-island-border);
    box-shadow: var(--nbdev-subisland-shadow);
    position: relative;
}
@container nbdev-main (max-width: 1320px) {
    .swimlane-sheet {
        --rail-w: 152px;
        --train-w: 212px;
    }
}
@container nbdev-main (max-width: 1120px) {
    .swimlane-sheet {
        --rail-w: 138px;
        --train-w: 192px;
    }
}

.swimlane-header {
    display: grid;
    grid-template-columns: var(--rail-w) minmax(0, 1fr) var(--train-w);
    border-bottom: 1px solid var(--divider);
    background-color: color-mix(in srgb, var(--bg-sidebar) 56%, var(--bg-panel));
    border-radius: var(--radius-panel) var(--radius-panel) 0 0;
    user-select: none;
}

.sh-rail {
    padding: 9px 14px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 2px 4px;
    white-space: nowrap;
    font-size: 12px;
    font-weight: 600;
    color: var(--text-secondary);
    border-right: 1px solid var(--divider);
}

.sh-stages {
    display: grid;
    grid-template-columns: 26.8% 42.2% 31%;
}

.sh-stage-cell {
    padding: 9px 12px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    font-size: 12px;
    font-weight: 600;
    color: var(--text-secondary);
}
.sh-stage-sub {
    font-size: 11px;
    font-weight: 400;
    color: var(--text-muted);
}
@container nbdev-main (max-width: 1180px) {
    .sh-stage-sub {
        display: none;
    }
}

.sh-train {
    padding: 9px 12px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 2px 6px;
    border-left: 1px solid var(--divider);
    background-color: color-mix(in srgb, var(--bg-sidebar) 84%, var(--bg-panel));
    border-radius: 0 var(--radius-panel) 0 0;
    font-size: 12px;
    font-weight: 600;
    color: var(--text-main);
}

.swimlane-body {
    position: relative;
}

.stage-guide-layer {
    position: absolute;
    top: 10px;
    bottom: 10px;
    left: var(--rail-w);
    right: var(--train-w);
    pointer-events: none;
    z-index: 1;
}

.stage-guide-line {
    position: absolute;
    top: 0;
    bottom: 0;
    width: 1px;
    background-color: color-mix(in srgb, var(--divider) 85%, transparent);
}

.causal-svg {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    pointer-events: none;
    overflow: visible;
}
.causal-svg-bg { z-index: 2; }
.causal-svg-fg { z-index: 4; }
.causal-svg-ports { z-index: 6; }

.causal-edge-bg {
    fill: none;
    stroke: var(--text-muted);
    stroke-width: 1.2;
    opacity: 0.22;
    transition:
        opacity var(--motion-fast) var(--ease-layout),
        stroke var(--motion-fast) var(--ease-layout);
}
:root[data-nb-appearance="dark"] .causal-edge-bg {
    opacity: 0.28;
}
.causal-edge-bg.is-dimmed {
    opacity: 0.06;
}
.causal-edge-fg {
    fill: none;
    stroke-width: 1.85;
    opacity: 0.94;
    transition:
        opacity var(--motion-fast) var(--ease-layout),
        stroke var(--motion-fast) var(--ease-layout);
}

.lane-row {
    display: grid;
    grid-template-columns: var(--rail-w) minmax(0, 1fr) var(--train-w);
    position: relative;
    border-bottom: 1px solid var(--divider);
}
.lane-row:last-child {
    border-bottom: none;
}
.lane-row:last-child .lane-rail {
    border-radius: 0 0 0 var(--radius-panel);
}
.lane-row:last-child .lane-train {
    border-radius: 0 0 var(--radius-panel) 0;
}

.lane-rail {
    padding: 9px 14px;
    border-right: 1px solid var(--divider);
    background-color: color-mix(in srgb, var(--bg-sidebar) 28%, var(--bg-panel));
    display: flex;
    flex-direction: column;
    justify-content: flex-start;
    gap: 2px;
    min-width: 0;
    user-select: none;
}

.lane-title-row {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 6px;
}

.lane-title {
    font-size: 13px;
    font-weight: 600;
    color: var(--text-main);
}

.lane-code {
    font-family: var(--font-mono);
    font-size: 11px;
    color: var(--text-muted);
}

.lane-meta {
    font-size: 11.5px;
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
}

.lane-track {
    padding: 7px 10px;
    display: flex;
    flex-direction: column;
    gap: 5px;
    position: relative;
    justify-content: center;
    min-width: 0;
}

.bar-slot {
    position: relative;
    width: 100%;
    height: 41px;
}
.bar-slot.is-visual-slot {
    height: 48px;
}

.swim-bar {
    position: absolute;
    top: 0;
    height: 100%;
    z-index: 3;
    border-radius: calc(var(--radius-button-md) + 1px);
    border: 1px solid var(--border-color);
    background-color: var(--bg-panel);
    padding: 0 10px;
    display: flex;
    align-items: center;
    cursor: pointer;
    text-align: left;
    box-shadow: 0 1px 2px color-mix(in srgb, var(--shadow-color) 6%, transparent);
    transition:
        opacity var(--motion-fast) var(--ease-layout),
        border-color var(--motion-fast) var(--ease-layout),
        box-shadow var(--motion-fast) var(--ease-layout),
        background-color var(--motion-fast) var(--ease-layout);
}
.swim-bar:hover {
    border-color: var(--border-strong);
    box-shadow: 0 3px 10px -3px color-mix(in srgb, var(--shadow-color) 15%, transparent);
}
.swim-bar.is-in-chain {
    z-index: 5;
    border-color: color-mix(in srgb, var(--accent-main) 58%, var(--border-color));
    box-shadow: 0 3px 12px -3px color-mix(in srgb, var(--shadow-color) 16%, transparent);
}
.swim-bar.is-selected {
    z-index: 5;
    border-color: var(--accent-main);
    box-shadow:
        0 0 0 1px var(--accent-main),
        0 5px 16px -4px color-mix(in srgb, var(--accent-main) 24%, transparent);
}
.swim-bar.is-dimmed {
    z-index: 1;
    opacity: 0.30;
}
.swim-bar.is-standby-style {
    background-color: color-mix(in srgb, var(--bg-subtle) 65%, var(--bg-panel));
    border-color: color-mix(in srgb, var(--border-color) 88%, transparent);
}

.swim-bar-clip {
    position: absolute;
    inset: 0;
    border-radius: var(--radius-button-md);
    overflow: hidden;
    pointer-events: none;
}
.swim-bar-fill {
    position: absolute;
    top: 0;
    bottom: 0;
    left: 0;
    transition: width var(--motion-move) var(--ease-layout);
}
.fill-running { background-color: color-mix(in srgb, var(--status-info) 10%, transparent); }
.fill-review  { background-color: color-mix(in srgb, var(--status-warning) 9%, transparent); }
.fill-merged  { background-color: color-mix(in srgb, var(--status-success) 9%, transparent); }
.fill-paused  { background-color: color-mix(in srgb, var(--status-danger) 8%, transparent); }
.fill-none    { background-color: transparent; }

.swim-bar-content {
    position: relative;
    z-index: 2;
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    min-width: 0;
}

.swim-mini-thumb {
    width: 56px;
    height: 34px;
    border-radius: calc(var(--radius-control) - 2px);
    object-fit: cover;
    object-position: top center;
    flex-shrink: 0;
    border: 1px solid color-mix(in srgb, var(--text-main) 12%, transparent);
    background-color: var(--bg-subtle);
}

.swim-text-col {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 0.5px;
}

.swim-title-row {
    display: flex;
    align-items: center;
    gap: 5px;
    min-width: 0;
}

.swim-title {
    min-width: 0;
    font-size: 12.5px;
    font-weight: 500;
    color: var(--text-main);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.swim-action {
    font-size: 11.5px;
    color: var(--text-muted);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.swim-meta-end {
    flex-shrink: 0;
    display: flex;
    align-items: center;
    gap: 6px;
}

.swim-pct {
    font-family: var(--font-mono);
    font-size: 11.5px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    color: var(--text-secondary);
}

.lane-train {
    padding: 7px 10px;
    border-left: 1px solid var(--divider);
    background-color: color-mix(in srgb, var(--bg-sidebar) 58%, var(--bg-panel));
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: 5px;
    min-width: 0;
}

.train-slot {
    height: 41px;
    display: flex;
    align-items: center;
    min-width: 0;
}
.train-slot.is-visual-slot {
    height: 48px;
}

.train-ticket {
    position: relative;
    z-index: 3;
    width: 100%;
    height: 100%;
    border-radius: var(--radius-button-md);
    border: 1px solid var(--border-color);
    background-color: var(--bg-panel);
    padding: 0 9px;
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: 1px;
    cursor: pointer;
    text-align: left;
    min-width: 0;
    transition:
        opacity var(--motion-fast) var(--ease-layout),
        border-color var(--motion-fast) var(--ease-layout),
        background-color var(--motion-fast) var(--ease-layout),
        box-shadow var(--motion-fast) var(--ease-layout);
}
.train-ticket:hover {
    border-color: var(--border-strong);
}
.train-ticket.is-verifying {
    border-color: var(--status-warning-border);
    background-color: color-mix(in srgb, var(--status-warning-bg) 38%, var(--bg-panel));
}
.train-ticket.is-merged {
    border-color: var(--status-success-border);
    background-color: color-mix(in srgb, var(--status-success-bg) 28%, var(--bg-panel));
}
.train-ticket.is-in-chain {
    z-index: 5;
    box-shadow: 0 0 0 1px color-mix(in srgb, var(--accent-main) 55%, transparent);
}
.train-ticket.is-dimmed {
    z-index: 1;
    opacity: 0.30;
}

.train-quiet-hint {
    font-size: 11.5px;
    color: var(--text-muted);
    opacity: 0.72;
    padding: 0 6px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    font-variant-numeric: tabular-nums;
}

.train-gate-card {
    position: relative;
    z-index: 3;
    width: 100%;
    border-radius: calc(var(--radius-button-md) + 1px);
    border: 1px solid var(--border-color);
    background-color: var(--bg-panel);
    padding: 8px 9px;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    gap: 6px;
    min-height: 87px;
    box-shadow: 0 1px 2px color-mix(in srgb, var(--shadow-color) 6%, transparent);
}

.gallery-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 18px;
    max-width: 1360px;
    margin: 0 auto;
}
@container nbdev-main (max-width: 1040px) {
    .gallery-grid {
        grid-template-columns: 1fr;
    }
}

.gallery-card {
    background-color: var(--bg-panel);
    border-radius: var(--radius-panel);
    box-shadow: var(--shell-island-shadow), var(--paper-shadow);
    display: flex;
    flex-direction: column;
    cursor: pointer;
    transition: box-shadow var(--motion-fast) var(--ease-layout);
}
.gallery-card:hover {
    box-shadow:
        0 0 0 1px var(--border-strong),
        0 12px 30px -10px color-mix(in srgb, var(--shadow-color) 18%, transparent);
}

.gallery-img-frame {
    aspect-ratio: 16 / 10;
    width: 100%;
    background-color: var(--bg-subtle);
    border-radius: var(--radius-panel) var(--radius-panel) 0 0;
    overflow: hidden;
    border-bottom: 1px solid var(--divider);
    padding: 8px;
    display: flex;
    align-items: center;
    justify-content: center;
}
.gallery-img-frame img {
    width: 100%;
    height: 100%;
    object-fit: contain;
    border-radius: calc(var(--radius-control) - 1px);
    display: block;
}

.org-wrap {
    max-width: 1260px;
    margin: 0 auto;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 14px;
}
.org-node-box {
    background-color: var(--bg-panel);
    border-radius: var(--radius-panel);
    box-shadow: var(--shell-island-shadow);
    padding: 13px 18px;
}
.org-teams-grid {
    width: 100%;
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 14px;
}
@container nbdev-main (max-width: 1120px) {
    .org-teams-grid {
        grid-template-columns: repeat(2, minmax(0, 1fr));
    }
}
@container nbdev-main (max-width: 720px) {
    .org-teams-grid {
        grid-template-columns: 1fr;
    }
}

.org-member-btn {
    transition: background-color var(--motion-fast) var(--ease-layout);
}

/* S7：主浮岛窄于 860px（含 390×844 手机端）将三列泳道重排为单列纵向战队卡，保持零横向溢出与全部节点可点可读 */
@container nbdev-main (max-width: 860px) {
    .workspace-scroll {
        padding: 4px 10px 92px 10px;
    }
    .swimlane-header {
        grid-template-columns: minmax(0, 1fr);
    }
    .sh-stages,
    .sh-train,
    .stage-guide-layer,
    .causal-svg {
        display: none;
    }
    .sh-rail {
        border-right: none;
    }
    .lane-row {
        grid-template-columns: minmax(0, 1fr);
    }
    .lane-rail {
        border-right: none;
        border-bottom: 1px solid color-mix(in srgb, var(--divider) 65%, transparent);
        flex-direction: row;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        padding: 8px 12px;
    }
    .lane-track {
        padding: 8px 10px;
        gap: 6px;
    }
    .bar-slot,
    .bar-slot.is-visual-slot {
        height: auto;
        min-height: 44px;
    }
    .swim-bar {
        position: relative;
        left: 0 !important;
        width: 100% !important;
        min-height: 44px;
        padding: 6px 10px;
    }
    .lane-train {
        border-left: none;
        border-top: 1px solid color-mix(in srgb, var(--divider) 65%, transparent);
        padding: 8px 10px;
    }
    .train-slot {
        height: auto;
        min-height: 28px;
    }
}

.status-dot {
    width: 7px;
    height: 7px;
    border-radius: var(--radius-pill);
    flex-shrink: 0;
    display: inline-block;
}
.dot-running { background-color: var(--status-info); box-shadow: 0 0 0 2.5px var(--status-info-bg); }
.dot-review { background-color: var(--status-warning); box-shadow: 0 0 0 2.5px var(--status-warning-bg); }
.dot-decision { background-color: var(--status-warning); }
.dot-merged { background-color: var(--status-success); }
.dot-paused { background-color: var(--status-danger); }
.dot-standby { background-color: var(--text-muted); opacity: 0.65; }
.dot-external { background-color: transparent; border: 1.5px solid var(--status-info); }

.state-pill {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 4px;
    height: 19px;
    padding: 0 6.5px;
    border-radius: var(--radius-pill);
    font-size: 11px;
    font-weight: 500;
    line-height: 1;
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
}
.pill-running { background-color: var(--status-info-bg); color: var(--status-info); }
.pill-review { background-color: var(--status-warning-bg); color: var(--status-warning); }
.pill-merged { background-color: var(--status-success-bg); color: var(--status-success); }
.pill-paused { background-color: var(--status-danger-bg); color: var(--status-danger); }
.pill-standby { background-color: color-mix(in srgb, var(--text-main) 7%, transparent); color: var(--text-muted); }
</style>
