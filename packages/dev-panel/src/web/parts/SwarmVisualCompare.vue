<script setup lang="ts">
import {computed, ref, watch} from "vue";
import {
    buildNodeEvidenceItems,
    cleanTeamDisplayName,
    cleanTeamShortCode,
    computeSwimlaneBarLayout,
    DISPOSITION_LABELS,
    getChangeApprovalGate,
    isTerminalChangeStatus,
    resolveNodeVisualTone,
    teamForNode,
    type SwarmApiStateData,
    type SwarmVisualTone,
    type VisualEvidenceItem,
} from "../host/swarm.js";

/**
 * R2 右侧滑出宽幅实景检视抽屉（690px ⇄ 1060px 扩宽审片 + ↑/↓ 免关抽屉连翻 + 16:10 0ms 瞬切舞台 + 底部 L2 工程详情标签）。
 * 契约见同名 .md（受控零件 state:local，耦合度 0）。
 */
const props = defineProps<{
    data: SwarmApiStateData;
    open: boolean;
    nodeId: string | null;
    canControl: boolean;
    disabledReason?: string | null;
    busyIntent: string | null;
    busyRequestId: string | null;
}>();

const emit = defineEmits<{
    close: [];
    "select-node": [nodeId: string];
    "node-pause": [nodeId: string];
    "node-resume": [nodeId: string];
    "approve-cr": [payload: {
        requestId: string;
        action: "approve";
        baseTopologyRevision: number;
        payloadDigest: string;
        title: string;
    }];
    "open-all-crs": [];
    "approve-final-merge": [];
}>();

const drawerWide = ref(false);
const compareMode = ref<"flip" | "split" | "live-proto">("flip");
const activeSide = ref<"real" | "design" | "base">("real");
const selectedRealIndex = ref(0);
const selectedDesignIndex = ref(0);
const selectedBaseIndex = ref(0);
const selectedProtoIndex = ref(0);

const l2Tab = ref<"scope" | "slice" | "audit">("scope");
const l2Collapsed = ref(false);
const showAllFrozen = ref(false);
const brokenUrls = ref<Record<string, boolean>>({});

const snap = computed(() => props.data.snapshot);
const nodes = computed(() => snap.value.nodes);

const node = computed(() =>
    (props.nodeId ? nodes.value.find((n) => n.nodeId === props.nodeId) : null)
    ?? nodes.value[0]
    ?? null,
);

const nodeIndex = computed(() =>
    node.value ? Math.max(0, nodes.value.findIndex((n) => n.nodeId === node.value!.nodeId)) : 0,
);

const topoNode = computed(() =>
    node.value ? props.data.topology.nodes.find((n) => n.id === node.value!.nodeId) ?? null : null,
);

const team = computed(() =>
    node.value
        ? teamForNode(node.value.nodeId, props.data.topology.organization.l1DomainTeams, props.data.topology.nodes)
        : null,
);

const nodeLayout = computed(() =>
    node.value ? computeSwimlaneBarLayout(node.value, props.data) : null,
);

const nodeSlices = computed(() =>
    node.value ? snap.value.handoffSlices.filter((s) => s.nodeId === node.value!.nodeId) : [],
);

const nodeFrozenGrants = computed(() =>
    node.value
        ? (props.data.topology.ownershipPolicy.frozenOverlapGrants ?? []).filter(
            (g) => g.holderNodeId === node.value!.nodeId || g.deductedFromNodeIds.includes(node.value!.nodeId),
        )
        : [],
);

const evidence = computed(() =>
    node.value
        ? buildNodeEvidenceItems(node.value, props.data)
        : {references: [], realCaptures: [], designCaptures: [], baseCaptures: [], allItems: []},
);

/** S3：原定案稿侧仅含定案图集、原稿参考图与 4401 活原型，改造前基线图独立在 baseCandidates。 */
const designCandidates = computed<VisualEvidenceItem[]>(() => [
    ...evidence.value.references.filter((r) => r.isImage),
    ...evidence.value.designCaptures,
    ...evidence.value.references.filter((r) => r.openableInIframe),
]);
const realCandidates = computed<VisualEvidenceItem[]>(() => evidence.value.realCaptures);
const baseCandidates = computed<VisualEvidenceItem[]>(() => evidence.value.baseCaptures);
const protoCandidates = computed<VisualEvidenceItem[]>(() => evidence.value.references.filter((r) => r.openableInIframe));
const docCandidates = computed<VisualEvidenceItem[]>(() => evidence.value.references.filter((r) => !r.isImage && !r.openableInIframe));

const hasVisualStage = computed(() =>
    realCandidates.value.length > 0
    || designCandidates.value.length > 0
    || baseCandidates.value.length > 0,
);

function onImgError(url: string | null | undefined): void {
    if (!url) return;
    brokenUrls.value = {...brokenUrls.value, [url]: true};
}
function isImgAvailable(item: VisualEvidenceItem | null): boolean {
    return Boolean(item?.url && item.isImage && !brokenUrls.value[item.url]);
}

watch(() => node.value?.nodeId, () => {
    selectedRealIndex.value = 0;
    selectedDesignIndex.value = 0;
    selectedBaseIndex.value = 0;
    selectedProtoIndex.value = 0;
    showAllFrozen.value = false;
    brokenUrls.value = {};
    // 切换节点时立即卸载活原型 iframe，确保全局至多 1 个活 iframe
    compareMode.value = "flip";
    activeSide.value = realCandidates.value.length > 0
        ? "real"
        : designCandidates.value.length > 0
            ? "design"
            : baseCandidates.value.length > 0
                ? "base"
                : "real";
}, {immediate: true});

watch(() => props.open, (isOpen) => {
    if (!isOpen && compareMode.value === "live-proto") {
        compareMode.value = "flip";
    }
});

const activeReal = computed(() => realCandidates.value[selectedRealIndex.value] ?? null);
const activeDesign = computed(() => designCandidates.value[selectedDesignIndex.value] ?? null);
const activeBase = computed(() => baseCandidates.value[selectedBaseIndex.value] ?? null);
const activeProto = computed(() => protoCandidates.value[selectedProtoIndex.value] ?? null);

const activeStageItem = computed<VisualEvidenceItem | null>(() => {
    if (activeSide.value === "real") return activeReal.value;
    if (activeSide.value === "base") return activeBase.value;
    return activeDesign.value;
});

const flipButtonLabel = computed(() => {
    if (activeSide.value === "real") {
        return activeDesign.value ? "当前：2× 真机实拍 · 按 Space 切原稿" : "当前：2× 真机实拍";
    }
    if (activeSide.value === "design") {
        return activeReal.value ? "当前：定案原稿 · 按 Space 切 2× 实拍" : "当前：定案原稿";
    }
    return "当前：改造前基线 · 按 Space 切 2× 实拍";
});

const stageCaptionText = computed(() => {
    const item = activeStageItem.value;
    if (!item) return "暂无选中图像";
    return `${item.label}${item.metaText ? ` · ${item.metaText}` : ""}`;
});

/** 关联该节点的已就绪待拍板原语申购（可在抽屉进展条一键拍板）。 */
const relatedReadyCr = computed(() => {
    if (!node.value) return null;
    const detailMap = new Map(props.data.changeRequestDetails.map((d) => [d.requestId, d]));
    for (const cr of snap.value.changeRequests) {
        if (isTerminalChangeStatus(cr.status)) continue;
        const detail = detailMap.get(cr.requestId);
        const fromNode = detail?.kind === "agent_primitive_request"
            ? detail.primitiveRequestDetail.requestingNodeId
            : cr.submittedBy;
        if (fromNode !== node.value.nodeId) continue;
        if (getChangeApprovalGate(cr, detail).canApprove) {
            return cr;
        }
    }
    return null;
});

const upstreamNodes = computed(() => {
    if (!node.value) return [];
    const byId = new Map(nodes.value.map((n) => [n.nodeId, n]));
    return node.value.canonicalDependsOn.map((id) => byId.get(id)).filter((x): x is NonNullable<typeof x> => Boolean(x));
});

const downstreamNodes = computed(() => {
    if (!node.value) return [];
    return nodes.value.filter((n) => n.canonicalDependsOn.includes(node.value!.nodeId));
});

const isNodePaused = computed(() => node.value?.executionStatus === "paused");
const isNodeMerged = computed(() =>
    Boolean(node.value && (node.value.integrationStatus === "merged" || node.value.executionStatus === "completed")),
);

const trainStatusText = computed(() => {
    if (!node.value) return "尚未进入总装队列";
    const mIdx = snap.value.integrationBranch.mergedNodeIds.indexOf(node.value.nodeId);
    if (mIdx >= 0) return `#${mIdx + 1} 已合入总装主线（${snap.value.integrationBranch.name}）`;
    const qIdx = snap.value.integrationBranch.mergeQueue.findIndex((t) => t.nodeId === node.value!.nodeId);
    if (qIdx >= 0) {
        const t = snap.value.integrationBranch.mergeQueue[qIdx]!;
        return `#${snap.value.integrationBranch.mergedNodeIds.length + qIdx + 1} 队列候选 · Gate 1 ${t.gate1Status}`;
    }
    if (node.value.integrationStatus === "ready_for_audit") {
        return "已交稿待首审候选，审计通过后入列总装";
    }
    return "尚未进入总装队列";
});

const writeModeLabel = computed(() => {
    if (!topoNode.value) return "标准边界";
    if (topoNode.value.ownedPaths.length === 0) return "只读校验";
    if (topoNode.value.tier === 0) return "底座专属";
    if (topoNode.value.tier === 2) return "壳层合龙";
    return "独占写权";
});

const AUDIT_LABELS: Record<string, {label: string; pill: string}> = {
    pending: {label: "待独立审计", pill: "pill-standby"},
    pass: {label: "审计通过", pill: "pill-merged"},
    warn: {label: "审计有告警", pill: "pill-review"},
    reject: {label: "审计已否决", pill: "pill-paused"},
    revoked: {label: "审计已撤回", pill: "pill-paused"},
    disconnected: {label: "审计断连", pill: "pill-paused"},
};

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

function dotForOtherNode(other: SwarmApiStateData["snapshot"]["nodes"][number]): string {
    const hasReal = (other.visualEvidence?.latestCaptures ?? []).some(
        (c) => (props.data.evidenceUrls.captureCategories[c.captureId] ?? "real") === "real",
    );
    return dotOfTone(resolveNodeVisualTone(other, snap.value.handoffSlices, hasReal));
}

/** S03：免关抽屉连续翻看上一席 / 下一席节点。 */
function stepNode(delta: -1 | 1): void {
    if (nodes.value.length === 0) return;
    const nextIdx = (nodeIndex.value + delta + nodes.value.length) % nodes.value.length;
    emit("select-node", nodes.value[nextIdx]!.nodeId);
}

/** S04：0ms 瞬切（仅翻转预挂载图像的 visibility，零闪烁零过渡）。 */
function flipInstant(): void {
    if (!hasVisualStage.value) return;
    if (compareMode.value !== "flip") {
        compareMode.value = "flip";
        return;
    }
    if (activeSide.value === "real" && activeDesign.value) {
        activeSide.value = "design";
    } else if (activeSide.value === "design" && activeReal.value) {
        activeSide.value = "real";
    } else if (activeSide.value === "base") {
        if (activeReal.value) activeSide.value = "real";
        else if (activeDesign.value) activeSide.value = "design";
    }
}

/** 切换同面的多张截图；若当前面只有 1 张则不动作（由宿主按需 fallback 连翻节点）。 */
function stepEvidence(delta: -1 | 1): boolean {
    if (compareMode.value === "live-proto" && protoCandidates.value.length > 1) {
        selectedProtoIndex.value = (selectedProtoIndex.value + delta + protoCandidates.value.length) % protoCandidates.value.length;
        return true;
    }
    if (activeSide.value === "real" && realCandidates.value.length > 1) {
        selectedRealIndex.value = (selectedRealIndex.value + delta + realCandidates.value.length) % realCandidates.value.length;
        return true;
    }
    if (activeSide.value === "design" && designCandidates.value.length > 1) {
        selectedDesignIndex.value = (selectedDesignIndex.value + delta + designCandidates.value.length) % designCandidates.value.length;
        return true;
    }
    if (activeSide.value === "base" && baseCandidates.value.length > 1) {
        selectedBaseIndex.value = (selectedBaseIndex.value + delta + baseCandidates.value.length) % baseCandidates.value.length;
        return true;
    }
    return false;
}

defineExpose({flipInstant, stepEvidence, stepNode});
</script>

<template>
    <div>
        <!-- 半透明轻遮罩（让出顶栏与眉栏 88px） -->
        <div
            class="drawer-scrim"
            :data-open="open"
            aria-hidden="true"
            @click="emit('close')"
        />

        <!-- 右侧滑出宽幅实景检视抽屉 -->
        <aside
            class="inspector-drawer"
            :data-open="open"
            :data-wide="drawerWide"
            :inert="!open || undefined"
            aria-label="代理工作实景检视台"
            data-testid="swarm-visual-compare"
        >
            <template v-if="node && topoNode && nodeLayout">
                <!-- 抽屉顶栏 -->
                <header class="drawer-header">
                    <div class="flex min-w-0 items-center gap-2.5">
                        <span class="status-dot" :class="dotOfTone(nodeLayout.tone)" aria-hidden="true" />
                        <div class="min-w-0">
                            <div class="flex min-w-0 items-center gap-2">
                                <h2 class="font-serif-title m-0 truncate text-[16px] font-semibold text-[var(--text-main)]">
                                    {{ node.title }}
                                </h2>
                                <span class="state-pill shrink-0" :class="pillOfTone(nodeLayout.tone)">
                                    {{ nodeLayout.badgeLabel }}
                                </span>
                            </div>
                            <div class="tabular truncate text-[11.5px] text-[var(--text-muted)]">
                                <span class="font-mono" data-testid="swarm-inspector-node-id">{{ node.nodeId }}</span>
                                <span> · 战队 {{ team ? `${cleanTeamShortCode(team.teamId)} ${cleanTeamDisplayName(team.name)}` : node.parentTeamId }} · Tier {{ node.tier }} {{ node.wave }}</span>
                            </div>
                        </div>
                    </div>

                    <!-- S03 免关抽屉连翻控制 + 扩宽审片 + 暂停/恢复 + 关闭 -->
                    <div class="flex shrink-0 items-center gap-1.5">
                        <div class="inline-flex items-center gap-0.5 rounded-[var(--radius-button-md)] border border-[var(--border-color)] bg-[var(--bg-panel)] px-1 py-0.5">
                            <button
                                type="button"
                                class="nb-btn nb-btn-quiet nb-btn-icon-sm"
                                aria-label="上一席代理"
                                title="上一席代理（↑）"
                                data-testid="swarm-drawer-prev"
                                @click="stepNode(-1)"
                            >
                                <span class="i-lucide-chevron-up size-3.5" aria-hidden="true" />
                            </button>
                            <span class="tabular px-1.5 text-[11.5px] font-medium text-[var(--text-secondary)]">
                                {{ nodeIndex + 1 }} / {{ nodes.length }}
                            </span>
                            <button
                                type="button"
                                class="nb-btn nb-btn-quiet nb-btn-icon-sm"
                                aria-label="下一席代理"
                                title="下一席代理（↓）"
                                data-testid="swarm-drawer-next"
                                @click="stepNode(1)"
                            >
                                <span class="i-lucide-chevron-down size-3.5" aria-hidden="true" />
                            </button>
                        </div>

                        <button
                            type="button"
                            class="nb-btn nb-btn-paper nb-btn-sm"
                            :title="drawerWide ? '恢复标准审片宽度' : '扩宽至 1060px 大画幅审片'"
                            data-testid="swarm-drawer-wide-btn"
                            @click="drawerWide = !drawerWide"
                        >
                            <span :class="drawerWide ? 'i-lucide-minimize-2' : 'i-lucide-maximize-2'" class="size-3" aria-hidden="true" />
                            <span>{{ drawerWide ? "标准宽度" : "扩宽审片" }}</span>
                        </button>

                        <button
                            type="button"
                            class="nb-btn nb-btn-paper nb-btn-sm"
                            :disabled="!canControl || Boolean(busyIntent) || isNodeMerged"
                            :title="!canControl ? (disabledReason ?? '当前只读或连接异常') : isNodeMerged ? '该节点已合入或已完成，无需暂停' : undefined"
                            data-testid="swarm-node-pause-btn"
                            @click="isNodePaused ? emit('node-resume', node.nodeId) : emit('node-pause', node.nodeId)"
                        >
                            <span :class="isNodeMerged ? 'i-lucide-check' : isNodePaused ? 'i-lucide-play' : 'i-lucide-pause'" class="size-3" aria-hidden="true" />
                            <span>
                                {{
                                    isNodeMerged
                                        ? "已合入"
                                        : (busyIntent === `node-pause:${node.nodeId}` || busyIntent === `node-resume:${node.nodeId}`)
                                            ? "提交中…"
                                            : isNodePaused
                                                ? "恢复代理"
                                                : "暂停代理"
                                }}
                            </span>
                        </button>

                        <button
                            type="button"
                            class="nb-btn nb-btn-quiet nb-btn-icon-sm"
                            aria-label="关闭检视抽屉"
                            title="关闭（Esc）"
                            data-testid="swarm-drawer-close"
                            @click="emit('close')"
                        >
                            <span class="i-lucide-x size-3.5" aria-hidden="true" />
                        </button>
                    </div>
                </header>

                <!-- 抽屉单层滚动主体（带 relative） -->
                <div class="drawer-body nb-scroll relative">
                    <!-- 1. 当前进展摘要与上下文快捷拍板条 -->
                    <div class="flex flex-col gap-2 rounded-[var(--radius-button-lg)] bg-[var(--bg-subtle)] px-3.5 py-2.5">
                        <div class="flex items-center justify-between gap-3 text-[12.5px]">
                            <span class="text-[var(--text-main)]">{{ nodeLayout.actionText }}</span>
                            <span v-if="nodeLayout.pctLabel" class="tabular shrink-0 font-mono font-semibold text-[var(--text-secondary)]">
                                {{ nodeLayout.pctLabel }}
                            </span>
                        </div>

                        <div
                            v-if="relatedReadyCr"
                            class="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--divider)] pt-2"
                        >
                            <span class="text-[12px] text-[var(--text-main)]">
                                关联原语申购 <strong class="font-mono">{{ relatedReadyCr.requestId }}</strong>（{{ relatedReadyCr.title }}）已过查重待拍板
                            </span>
                            <div class="flex shrink-0 items-center gap-1.5">
                                <button
                                    type="button"
                                    class="nb-btn nb-btn-approve-outline nb-btn-sm"
                                    :disabled="!canControl || Boolean(busyRequestId)"
                                    @click="emit('approve-cr', {requestId: relatedReadyCr.requestId, action: 'approve', baseTopologyRevision: relatedReadyCr.baseTopologyRevision, payloadDigest: relatedReadyCr.payloadDigest, title: relatedReadyCr.title})"
                                >
                                    <span>批准申购</span>
                                </button>
                                <button
                                    type="button"
                                    class="nb-btn nb-btn-paper nb-btn-sm"
                                    @click="emit('open-all-crs')"
                                >
                                    <span>查看全部 ({{ snap.changeRequests.length }})</span>
                                </button>
                            </div>
                        </div>

                        <div
                            v-if="snap.lifecyclePhase === 'awaiting_owner_merge'"
                            class="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--divider)] pt-2"
                        >
                            <span class="text-[12px] text-[var(--text-main)]">
                                总装分支终审门禁校验已全部通过，等待最终合入放行
                            </span>
                            <button
                                type="button"
                                class="nb-btn nb-btn-approve-outline nb-btn-sm shrink-0"
                                :disabled="!canControl || busyIntent === 'approve_final_merge'"
                                @click="emit('approve-final-merge')"
                            >
                                <span>批准终审合入</span>
                            </button>
                        </div>
                    </div>

                    <!-- 2A. S04 16:10 宽幅审片级 0ms 瞬切视觉舞台（有视觉证据时显示） -->
                    <div v-if="hasVisualStage" class="flex flex-col gap-2.5" data-testid="swarm-visual-stage">
                        <div class="flex flex-wrap items-center justify-between gap-2">
                            <!-- 面切换：2× 真机实拍 / 定案原稿 / 改造前基线（严格分离） -->
                            <div class="unboxed-switch" role="tablist" aria-label="视觉证据面切换">
                                <button
                                    type="button"
                                    role="tab"
                                    class="unboxed-switch-btn is-compact"
                                    :aria-selected="compareMode !== 'live-proto' && activeSide === 'real'"
                                    :disabled="realCandidates.length === 0"
                                    data-testid="swarm-flip-real"
                                    @click="activeSide = 'real'; if (compareMode === 'live-proto') compareMode = 'flip'"
                                >
                                    <span class="i-lucide-camera size-3" aria-hidden="true" />
                                    <span class="zero-shift-text" data-text="2× 真机实拍"><span>2× 真机实拍</span></span>
                                    <span v-if="realCandidates.length > 0" class="tabular font-mono text-[11px] text-[var(--text-muted)]">
                                        {{ selectedRealIndex + 1 }}/{{ realCandidates.length }}
                                    </span>
                                </button>

                                <button
                                    type="button"
                                    role="tab"
                                    class="unboxed-switch-btn is-compact"
                                    :aria-selected="compareMode !== 'live-proto' && activeSide === 'design'"
                                    :disabled="designCandidates.length === 0"
                                    data-testid="swarm-flip-design"
                                    @click="activeSide = 'design'; if (compareMode === 'live-proto') compareMode = 'flip'"
                                >
                                    <span class="i-lucide-swatch-book size-3" aria-hidden="true" />
                                    <span class="zero-shift-text" data-text="定案原稿"><span>定案原稿</span></span>
                                    <span v-if="designCandidates.length > 0" class="tabular font-mono text-[11px] text-[var(--text-muted)]">
                                        {{ selectedDesignIndex + 1 }}/{{ designCandidates.length }}
                                    </span>
                                </button>

                                <button
                                    v-if="baseCandidates.length > 0"
                                    type="button"
                                    role="tab"
                                    class="unboxed-switch-btn is-compact"
                                    :aria-selected="compareMode !== 'live-proto' && activeSide === 'base'"
                                    data-testid="swarm-flip-base"
                                    @click="activeSide = 'base'; if (compareMode === 'live-proto') compareMode = 'flip'"
                                >
                                    <span class="i-lucide-history size-3" aria-hidden="true" />
                                    <span class="zero-shift-text" data-text="改造前基线"><span>改造前基线</span></span>
                                    <span class="tabular font-mono text-[11px] text-[var(--text-muted)]">
                                        {{ selectedBaseIndex + 1 }}/{{ baseCandidates.length }}
                                    </span>
                                </button>
                            </div>

                            <!-- 叠图瞬切 / 并排对照 / 4401 活原型（相邻项 0.00px 挪位） -->
                            <div class="unboxed-switch shrink-0" role="group" aria-label="对照显示方式">
                                <button
                                    type="button"
                                    class="unboxed-switch-btn is-compact"
                                    :data-active="compareMode === 'flip'"
                                    data-testid="compare-mode-instant"
                                    @click="compareMode = 'flip'"
                                >
                                    <span class="i-lucide-layers size-3" aria-hidden="true" />
                                    <span class="zero-shift-text" data-text="0ms 瞬切"><span>0ms 瞬切</span></span>
                                </button>
                                <button
                                    type="button"
                                    class="unboxed-switch-btn is-compact"
                                    :data-active="compareMode === 'split'"
                                    data-testid="compare-mode-side"
                                    @click="compareMode = 'split'"
                                >
                                    <span class="i-lucide-columns-2 size-3" aria-hidden="true" />
                                    <span class="zero-shift-text" data-text="并排对照"><span>并排对照</span></span>
                                </button>
                                <button
                                    v-if="protoCandidates.length > 0"
                                    type="button"
                                    class="unboxed-switch-btn is-compact"
                                    :data-active="compareMode === 'live-proto'"
                                    data-testid="compare-mode-proto"
                                    @click="compareMode = 'live-proto'"
                                >
                                    <span class="i-lucide-globe size-3" aria-hidden="true" />
                                    <span class="zero-shift-text" data-text="4401 活原型"><span>4401 活原型</span></span>
                                </button>
                            </div>
                        </div>

                        <!-- 模式 1：刻意 0ms 瞬切叠图视口（预挂载图像层，仅切 visibility，零 transition） -->
                        <div
                            v-if="compareMode === 'flip'"
                            class="stage-flip-viewport"
                            title="点击画面或按 Space 键 0ms 切换定案原稿与 2× 真机实拍"
                            data-testid="swarm-stage-instant"
                            @click="flipInstant"
                        >
                            <img
                                v-if="isImgAvailable(activeReal)"
                                class="premounted-shot-img"
                                :src="activeReal!.url!"
                                :alt="activeReal!.label"
                                :data-visible="activeSide === 'real'"
                                loading="eager"
                                decoding="sync"
                                data-testid="swarm-real-capture-img"
                                @error="onImgError(activeReal?.url)"
                            />
                            <img
                                v-if="isImgAvailable(activeDesign)"
                                class="premounted-shot-img"
                                :src="activeDesign!.url!"
                                :alt="activeDesign!.label"
                                :data-visible="activeSide === 'design'"
                                loading="eager"
                                decoding="sync"
                                data-testid="swarm-design-ref-img"
                                @error="onImgError(activeDesign?.url)"
                            />
                            <img
                                v-if="isImgAvailable(activeBase)"
                                class="premounted-shot-img"
                                :src="activeBase!.url!"
                                :alt="activeBase!.label"
                                :data-visible="activeSide === 'base'"
                                loading="eager"
                                decoding="sync"
                                data-testid="swarm-base-capture-img"
                                @error="onImgError(activeBase?.url)"
                            />

                            <!-- 原定案稿为 4401 HTML 活原型时的引导卡（不自动偷挂多 iframe） -->
                            <div
                                v-if="activeSide === 'design' && activeDesign?.openableInIframe"
                                class="flex h-full w-full flex-col items-center justify-center gap-2.5 p-6 text-center"
                                @click.stop
                            >
                                <span class="i-lucide-layout-template size-6 text-[var(--text-muted)]" aria-hidden="true" />
                                <div class="text-[13px] font-medium text-[var(--text-main)]">{{ activeDesign.label }}</div>
                                <div class="text-[12px] text-[var(--text-secondary)]">该定案参照为可交互 HTML 原型（由 4401 产物源隔离托管）</div>
                                <div class="mt-1 flex flex-wrap items-center justify-center gap-2">
                                    <button
                                        type="button"
                                        class="nb-btn nb-btn-paper nb-btn-sm"
                                        data-testid="swarm-mount-proto-btn"
                                        @click="compareMode = 'live-proto'"
                                    >
                                        <span class="i-lucide-globe size-3" aria-hidden="true" />
                                        <span>在舞台挂载 4401 活原型</span>
                                    </button>
                                    <a
                                        v-if="activeDesign.url"
                                        :href="activeDesign.url"
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        class="nb-btn nb-btn-quiet nb-btn-sm no-underline"
                                    >
                                        <span class="i-lucide-external-link size-3" aria-hidden="true" />
                                        <span>新标签页打开</span>
                                    </a>
                                </div>
                            </div>

                            <!-- M3：该面暂无图或图片 404 时的体面兜底（不露破图） -->
                            <div
                                v-else-if="(activeSide === 'real' && !isImgAvailable(activeReal)) || (activeSide === 'design' && !isImgAvailable(activeDesign)) || (activeSide === 'base' && !isImgAvailable(activeBase))"
                                class="flex h-full w-full flex-col items-center justify-center gap-2 p-6 text-center text-[12px] text-[var(--text-secondary)]"
                                data-testid="swarm-stage-fallback"
                                @click.stop
                            >
                                <span class="i-lucide-image-off size-5 text-[var(--text-muted)]" aria-hidden="true" />
                                <span>
                                    {{
                                        activeStageItem && (!activeStageItem.url || brokenUrls[activeStageItem.url])
                                            ? `图像文件暂不可读：${activeStageItem.label}`
                                            : activeSide === "real"
                                                ? "该节点尚未上传 2× 真机实拍图，可先切换查看定案原稿"
                                                : "该面暂无静态图集"
                                    }}
                                </span>
                                <div class="mt-1 flex items-center gap-2">
                                    <button
                                        v-if="activeSide !== 'design' && activeDesign"
                                        type="button"
                                        class="nb-btn nb-btn-paper nb-btn-sm"
                                        @click="activeSide = 'design'"
                                    >
                                        <span>查看定案原稿</span>
                                    </button>
                                    <button
                                        v-if="activeSide !== 'real' && activeReal"
                                        type="button"
                                        class="nb-btn nb-btn-paper nb-btn-sm"
                                        @click="activeSide = 'real'"
                                    >
                                        <span>查看 2× 真机实拍</span>
                                    </button>
                                </div>
                            </div>
                        </div>

                        <!-- 模式 2：横屏并排对照视口 -->
                        <div v-else-if="compareMode === 'split'" class="stage-split-grid" data-testid="swarm-stage-side">
                            <div class="stage-split-pane">
                                <div class="stage-split-head">
                                    <span>定案原稿</span>
                                    <span class="truncate text-[11px] text-[var(--text-muted)]">{{ activeDesign?.label ?? "无" }}</span>
                                </div>
                                <div class="stage-split-frame">
                                    <img
                                        v-if="isImgAvailable(activeDesign)"
                                        :src="activeDesign!.url!"
                                        :alt="activeDesign!.label"
                                        @error="onImgError(activeDesign?.url)"
                                    />
                                    <div v-else-if="activeDesign?.openableInIframe" class="flex flex-col items-center gap-2 p-4 text-center text-[11.5px] text-[var(--text-secondary)]">
                                        <span>HTML 活原型请切至「4401 活原型」查看</span>
                                        <button type="button" class="nb-btn nb-btn-paper nb-btn-sm" @click="compareMode = 'live-proto'">打开活原型</button>
                                    </div>
                                    <span v-else class="text-[11.5px] text-[var(--text-muted)]">暂无静态原稿图</span>
                                </div>
                            </div>

                            <div class="stage-split-pane">
                                <div class="stage-split-head">
                                    <span>2× 真机实拍</span>
                                    <span class="truncate text-[11px] text-[var(--status-success)]">{{ activeReal?.label ?? "待上传" }}</span>
                                </div>
                                <div class="stage-split-frame">
                                    <img
                                        v-if="isImgAvailable(activeReal)"
                                        :src="activeReal!.url!"
                                        :alt="activeReal!.label"
                                        @error="onImgError(activeReal?.url)"
                                    />
                                    <span v-else class="text-[11.5px] text-[var(--text-muted)]">暂无 2× 真机截图</span>
                                </div>
                            </div>
                        </div>

                        <!-- 模式 3：4401 活原型单 iframe（仅显式打开时挂载） -->
                        <div v-else-if="compareMode === 'live-proto' && open" class="flex flex-col gap-2" data-testid="swarm-stage-proto">
                            <div class="flex flex-wrap items-center justify-between gap-2">
                                <div class="flex flex-wrap items-center gap-1.5">
                                    <button
                                        v-for="(proto, idx) in protoCandidates"
                                        :key="proto.id"
                                        type="button"
                                        class="shot-chip"
                                        :data-active="selectedProtoIndex === idx"
                                        @click="selectedProtoIndex = idx"
                                    >
                                        {{ proto.label }}
                                    </button>
                                </div>
                                <button type="button" class="nb-btn nb-btn-quiet nb-btn-sm" @click="compareMode = 'flip'">
                                    <span>卸载原型返回瞬切</span>
                                </button>
                            </div>
                            <iframe
                                v-if="activeProto?.url"
                                :src="activeProto.url"
                                :title="activeProto.label"
                                class="h-[46vh] w-full rounded-[var(--radius-button-lg)] border border-[var(--border-color)] bg-[var(--bg-main)]"
                                data-testid="swarm-live-proto-iframe"
                            />
                        </div>

                        <!-- 舞台底注与一键 0ms 瞬切按钮 -->
                        <div v-if="compareMode === 'flip'" class="flex items-center justify-between gap-3">
                            <div class="truncate text-[12px] text-[var(--text-muted)]" data-testid="swarm-active-evidence-label">
                                {{ stageCaptionText }}
                            </div>
                            <button
                                type="button"
                                class="nb-btn nb-btn-paper nb-btn-sm tabular shrink-0"
                                :disabled="!activeReal && !activeDesign"
                                title="按空格键 Space 或点击画面 0ms 瞬切原稿与实拍"
                                data-testid="swarm-flip-toggle"
                                @click="flipInstant"
                            >
                                <span class="i-lucide-repeat size-3" aria-hidden="true" />
                                <span>{{ flipButtonLabel }}</span>
                            </button>
                        </div>

                        <!-- 多张截图与原稿快速选片条（例如 S4-Workflow 的 10 张 2× 真机图） -->
                        <div v-if="realCandidates.length > 1 || designCandidates.length > 1 || baseCandidates.length > 0" class="flex flex-col gap-1.5 pt-1">
                            <div v-if="realCandidates.length > 0" class="nb-scroll relative flex items-center gap-1.5 overflow-x-auto pb-1">
                                <span class="tabular shrink-0 text-[11px] font-medium text-[var(--text-muted)]">真机 ({{ realCandidates.length }})：</span>
                                <button
                                    v-for="(cap, idx) in realCandidates"
                                    :key="cap.id"
                                    type="button"
                                    class="shot-chip shrink-0"
                                    :data-active="activeSide === 'real' && selectedRealIndex === idx && compareMode !== 'live-proto'"
                                    :data-testid="`swarm-capture-chip-${idx}`"
                                    @click="selectedRealIndex = idx; activeSide = 'real'; if (compareMode === 'live-proto') compareMode = 'flip'"
                                >
                                    {{ cap.label.replace(/^实装 2x · /u, "") }}
                                </button>
                            </div>
                            <div v-if="designCandidates.length > 0" class="nb-scroll relative flex items-center gap-1.5 overflow-x-auto pb-1">
                                <span class="tabular shrink-0 text-[11px] font-medium text-[var(--text-muted)]">原稿 ({{ designCandidates.length }})：</span>
                                <button
                                    v-for="(refItem, idx) in designCandidates"
                                    :key="refItem.id"
                                    type="button"
                                    class="shot-chip shrink-0"
                                    :data-active="activeSide === 'design' && selectedDesignIndex === idx && compareMode !== 'live-proto'"
                                    :data-testid="`swarm-ref-chip-${idx}`"
                                    @click="selectedDesignIndex = idx; activeSide = 'design'; if (refItem.openableInIframe) { selectedProtoIndex = Math.max(0, protoCandidates.findIndex((p) => p.id === refItem.id)); }"
                                >
                                    {{ refItem.label }}
                                </button>
                            </div>
                        </div>
                    </div>

                    <!-- 2B. 无视觉图像席位：干净展示当前工序与上下游依赖跳链（零空图框！） -->
                    <div v-else class="rounded-[var(--radius-button-lg)] border border-[var(--border-color)] bg-[var(--bg-panel)] p-3.5">
                        <div class="flex items-center justify-between gap-2">
                            <span class="text-[12.5px] font-semibold text-[var(--text-main)]">当前工序与上下游依赖链路</span>
                            <span class="text-[11.5px] text-[var(--text-muted)]">本阶段无截图产出 · 点关联节点直跳</span>
                        </div>

                        <div class="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                            <div class="space-y-1.5 rounded-[var(--radius-button-md)] bg-[var(--bg-subtle)] p-2.5">
                                <div class="tabular text-[11.5px] font-medium text-[var(--text-muted)]">
                                    上游前置依赖（{{ upstreamNodes.length }}）
                                </div>
                                <div class="flex flex-wrap gap-1.5">
                                    <template v-if="upstreamNodes.length > 0">
                                        <button
                                            v-for="u in upstreamNodes"
                                            :key="u.nodeId"
                                            type="button"
                                            class="nb-btn nb-btn-paper nb-btn-sm"
                                            @click="emit('select-node', u.nodeId)"
                                        >
                                            <span class="status-dot" :class="dotForOtherNode(u)" aria-hidden="true" />
                                            <span>{{ u.nodeId }}</span>
                                        </button>
                                    </template>
                                    <span v-else class="text-[12px] text-[var(--text-secondary)]">无前置依赖（顶层底座节点）</span>
                                </div>
                            </div>

                            <div class="space-y-1.5 rounded-[var(--radius-button-md)] bg-[var(--bg-subtle)] p-2.5">
                                <div class="tabular text-[11.5px] font-medium text-[var(--text-muted)]">
                                    下游解锁席位（{{ downstreamNodes.length }}）
                                </div>
                                <div class="flex flex-wrap gap-1.5">
                                    <template v-if="downstreamNodes.length > 0">
                                        <button
                                            v-for="dn in downstreamNodes.slice(0, 6)"
                                            :key="dn.nodeId"
                                            type="button"
                                            class="nb-btn nb-btn-paper nb-btn-sm"
                                            @click="emit('select-node', dn.nodeId)"
                                        >
                                            <span class="status-dot" :class="dotForOtherNode(dn)" aria-hidden="true" />
                                            <span>{{ dn.nodeId }}</span>
                                        </button>
                                        <span v-if="downstreamNodes.length > 6" class="tabular self-center text-[11.5px] text-[var(--text-muted)]">
                                            等 {{ downstreamNodes.length }} 席
                                        </span>
                                    </template>
                                    <span v-else class="text-[12px] text-[var(--text-secondary)]">终验出口门禁</span>
                                </div>
                            </div>
                        </div>
                    </div>

                    <!-- 3. S08 底部安静 L2 工程详情（三档文件写权 / 交接切片与提交 / 审计验收条款） -->
                    <div class="border-t border-[var(--divider)] pt-2.5">
                        <div class="flex flex-wrap items-center justify-between gap-2">
                            <div class="unboxed-switch" role="tablist" aria-label="L2 工程详情标签">
                                <button
                                    type="button"
                                    role="tab"
                                    class="unboxed-switch-btn is-compact"
                                    :aria-selected="l2Tab === 'scope'"
                                    @click="l2Tab = 'scope'; l2Collapsed = false"
                                >
                                    <span class="i-lucide-folder-lock size-3" aria-hidden="true" />
                                    <span class="zero-shift-text" data-text="文件写权范围"><span>文件写权范围</span></span>
                                </button>
                                <button
                                    type="button"
                                    role="tab"
                                    class="unboxed-switch-btn is-compact"
                                    :aria-selected="l2Tab === 'slice'"
                                    @click="l2Tab = 'slice'; l2Collapsed = false"
                                >
                                    <span class="i-lucide-git-branch size-3" aria-hidden="true" />
                                    <span class="zero-shift-text" data-text="交接切片与提交"><span>交接切片与提交</span></span>
                                </button>
                                <button
                                    type="button"
                                    role="tab"
                                    class="unboxed-switch-btn is-compact"
                                    :aria-selected="l2Tab === 'audit'"
                                    @click="l2Tab = 'audit'; l2Collapsed = false"
                                >
                                    <span class="i-lucide-shield-check size-3" aria-hidden="true" />
                                    <span class="zero-shift-text" data-text="审计验收条款"><span>审计验收条款</span></span>
                                </button>
                            </div>

                            <button
                                type="button"
                                class="nb-btn nb-btn-quiet nb-btn-sm"
                                :aria-expanded="!l2Collapsed"
                                @click="l2Collapsed = !l2Collapsed"
                            >
                                <span>{{ l2Collapsed ? "展开明细" : "收起明细" }}</span>
                                <span :class="l2Collapsed ? 'i-lucide-chevron-up' : 'i-lucide-chevron-down'" class="size-3" aria-hidden="true" />
                            </button>
                        </div>

                        <div v-if="!l2Collapsed" class="mt-2.5 rounded-[calc(var(--radius-button-md)+1px)] bg-[var(--bg-subtle)] p-3 text-[12px]">
                            <!-- Tab 1：三档文件写权范围 -->
                            <div v-if="l2Tab === 'scope'" class="space-y-2">
                                <div class="flex items-center justify-between gap-2">
                                    <span class="font-medium text-[var(--text-main)]">三档文件写权核定</span>
                                    <span class="state-pill pill-running">{{ writeModeLabel }}</span>
                                </div>
                                <div v-if="topoNode.ownedPaths.length > 0" class="space-y-1.5">
                                    <div
                                        v-for="p in topoNode.ownedPaths"
                                        :key="p"
                                        class="truncate rounded-[var(--radius-control)] border border-[var(--border-color)] bg-[var(--bg-panel)] px-2.5 py-1.5 font-mono text-[11.5px] text-[var(--text-main)]"
                                        :title="p"
                                    >
                                        {{ p }}
                                    </div>
                                </div>
                                <div v-else class="text-[var(--text-secondary)]">只读校验或无独占写路径</div>

                                <div v-if="nodeFrozenGrants.length > 0" class="space-y-1.5 border-t border-[var(--divider)] pt-2">
                                    <div v-for="g in nodeFrozenGrants" :key="g.sliceId" class="space-y-1">
                                        <div class="flex items-center justify-between gap-2">
                                            <span class="font-medium text-[var(--status-warning)]">
                                                {{ g.holderNodeId === node.nodeId ? `临时独占 ${g.paths.length} 个跨插件文件` : `已冻结扣除 ${g.paths.length} 个文件（归 ${g.holderNodeId}）` }}
                                            </span>
                                            <button
                                                type="button"
                                                class="nbdev-hit cursor-pointer border-0 bg-transparent p-0 text-[11.5px] text-[var(--accent-text)] hover:underline"
                                                @click="showAllFrozen = !showAllFrozen"
                                            >
                                                {{ showAllFrozen ? "收起清单" : "展开路径" }}
                                            </button>
                                        </div>
                                        <div class="text-[11.5px] text-[var(--text-secondary)]">{{ g.reason }}</div>
                                        <ul v-if="showAllFrozen" class="nb-scroll relative m-0 max-h-32 list-none space-y-0.5 overflow-y-auto p-0 font-mono text-[11px] text-[var(--text-muted)]">
                                            <li v-for="fp in g.paths" :key="fp" class="truncate" :title="fp">{{ fp }}</li>
                                        </ul>
                                    </div>
                                </div>
                            </div>

                            <!-- Tab 2：交接切片与总装顺位 -->
                            <div v-else-if="l2Tab === 'slice'" class="space-y-2.5">
                                <div class="rounded-[var(--radius-control)] border border-[var(--border-color)] bg-[var(--bg-panel)] p-2.5">
                                    <div class="text-[11px] text-[var(--text-muted)]">总装站台顺位</div>
                                    <div class="tabular mt-0.5 font-medium text-[var(--text-main)]">{{ trainStatusText }}</div>
                                </div>

                                <div v-if="nodeSlices.length === 0" class="text-[var(--text-secondary)]">
                                    尚无在制或已交接切片（按拓扑依赖依序派发）
                                </div>
                                <div v-else class="space-y-2">
                                    <div
                                        v-for="s in nodeSlices"
                                        :key="s.sliceId"
                                        class="rounded-[var(--radius-control)] border border-[var(--border-color)] bg-[var(--bg-panel)] p-2.5"
                                    >
                                        <div class="flex flex-wrap items-center justify-between gap-1.5">
                                            <span class="font-mono font-medium text-[var(--text-main)]">{{ s.sliceId }}</span>
                                            <span class="state-pill pill-running">{{ DISPOSITION_LABELS[s.disposition]?.label ?? s.disposition }}</span>
                                        </div>
                                        <div class="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 font-mono text-[11px] text-[var(--text-secondary)]">
                                            <span>分支 {{ s.branch }}</span>
                                            <span v-if="s.knownHeadSha">提交 {{ s.knownHeadSha.slice(0, 10) }}</span>
                                            <span v-if="s.worktreeName">工作树 {{ s.worktreeName }}</span>
                                            <span v-if="s.doNotRespawn" class="text-[var(--status-warning)]">保持单实例</span>
                                        </div>
                                        <div class="mt-1 text-[11.5px] text-[var(--text-secondary)]">{{ s.note }}</div>
                                    </div>
                                </div>
                            </div>

                            <!-- Tab 3：审计验收条款与阻塞/差异 -->
                            <div v-else class="space-y-2">
                                <div v-if="node.visualEvidence" class="flex items-center justify-between gap-2">
                                    <span class="font-medium text-[var(--text-main)]">独立审计结论</span>
                                    <span class="state-pill" :class="AUDIT_LABELS[node.visualEvidence.auditVerdict.status]?.pill ?? 'pill-standby'">
                                        {{ AUDIT_LABELS[node.visualEvidence.auditVerdict.status]?.label ?? node.visualEvidence.auditVerdict.status }}
                                    </span>
                                </div>
                                <p v-if="node.visualEvidence?.auditVerdict.comment" class="m-0 text-[var(--text-main)]">
                                    {{ node.visualEvidence.auditVerdict.comment }}
                                </p>

                                <div v-if="topoNode.acceptance.criteria.length > 0" class="space-y-1.5">
                                    <div v-for="(c, idx) in topoNode.acceptance.criteria" :key="idx" class="flex items-start gap-2">
                                        <span class="font-semibold text-[var(--status-success)]">✓</span>
                                        <span class="text-[var(--text-secondary)]">{{ c }}</span>
                                    </div>
                                </div>

                                <div v-if="node.blockedReasons.length > 0" class="space-y-1 border-t border-[var(--divider)] pt-2">
                                    <div class="text-[11px] font-medium text-[var(--text-muted)]">当前前置或决策阻塞</div>
                                    <div v-for="(b, idx) in node.blockedReasons" :key="idx" class="text-[var(--status-warning)]">
                                        {{ b.detail }}
                                    </div>
                                </div>

                                <div v-if="(node.visualEvidence?.gapList.length ?? 0) > 0" class="space-y-1 border-t border-[var(--divider)] pt-2">
                                    <div class="text-[11px] font-medium text-[var(--text-muted)]">未做/差异清单</div>
                                    <div v-for="(g, idx) in node.visualEvidence!.gapList" :key="idx" class="flex items-start gap-1.5">
                                        <span class="state-pill pill-review uppercase">{{ g.severity }}</span>
                                        <span class="text-[var(--text-secondary)]">{{ g.item }}<template v-if="g.note">（{{ g.note }}）</template></span>
                                    </div>
                                </div>

                                <div v-if="docCandidates.length > 0" class="flex flex-wrap items-center gap-1.5 border-t border-[var(--divider)] pt-2">
                                    <span class="text-[11px] text-[var(--text-muted)]">关联文档：</span>
                                    <a
                                        v-for="doc in docCandidates"
                                        :key="doc.id"
                                        :href="doc.url ?? undefined"
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        class="inline-flex items-center gap-1 rounded-[var(--radius-control)] border border-[var(--border-color)] bg-[var(--bg-panel)] px-2 py-0.5 text-[11px] text-[var(--text-main)] no-underline hover:bg-[var(--bg-hover)]"
                                    >
                                        <span class="i-lucide-file-text size-3" aria-hidden="true" />
                                        <span>{{ doc.label }}</span>
                                    </a>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            </template>
        </aside>
    </div>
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

.drawer-scrim {
    position: fixed;
    top: 88px;
    left: 0;
    right: 0;
    bottom: 0;
    z-index: 43;
    background-color: var(--overlay-bg);
    opacity: 0;
    pointer-events: none;
    transition: opacity var(--motion-base) var(--ease-layout);
}
.drawer-scrim[data-open="true"] {
    opacity: 1;
    pointer-events: auto;
}

.inspector-drawer {
    position: fixed;
    top: 94px;
    right: 14px;
    bottom: 72px;
    width: min(690px, calc(100vw - 28px));
    z-index: 44;
    background-color: var(--bg-panel);
    border-radius: var(--radius-dialog);
    box-shadow: var(--elevation-dialog);
    border: 1px solid var(--border-color);
    display: flex;
    flex-direction: column;
    transform: translateX(calc(100% + 24px));
    transition:
        transform var(--motion-dialog-leave) var(--ease-dialog-leave),
        width var(--motion-move) var(--ease-layout);
}
.inspector-drawer[data-open="true"] {
    transform: translateX(0);
    transition:
        transform var(--motion-move) var(--ease-layout),
        width var(--motion-move) var(--ease-layout);
}
.inspector-drawer[data-wide="true"] {
    width: min(1060px, calc(100vw - 28px));
}

.drawer-header {
    padding: 12px 16px;
    border-bottom: 1px solid var(--divider);
    background-color: color-mix(in srgb, var(--bg-sidebar) 46%, var(--bg-panel));
    border-radius: var(--radius-dialog) var(--radius-dialog) 0 0;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    flex-shrink: 0;
}

.drawer-body {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 14px 16px 16px;
    display: flex;
    flex-direction: column;
    gap: 14px;
}

/* 刻意 0ms 瞬切叠图画幅：严禁任何 transition，仅切换预挂 img 的 visibility */
.stage-flip-viewport {
    position: relative;
    width: 100%;
    aspect-ratio: 16 / 10;
    max-height: 50vh;
    border-radius: var(--radius-button-lg);
    background-color: var(--bg-subtle);
    border: 1px solid var(--border-color);
    overflow: hidden;
    cursor: pointer;
}

.premounted-shot-img {
    position: absolute;
    inset: 0;
    margin: auto;
    width: calc(100% - 12px);
    height: calc(100% - 12px);
    object-fit: contain;
    border-radius: calc(var(--radius-control) - 1px);
    visibility: hidden;
    pointer-events: none;
    transition: none !important;
}
.premounted-shot-img[data-visible="true"] {
    visibility: visible;
}

.stage-split-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 12px;
}
@media (max-width: 720px) {
    .stage-split-grid {
        grid-template-columns: 1fr;
    }
}

.stage-split-pane {
    border-radius: var(--radius-button-lg);
    border: 1px solid var(--border-color);
    background-color: var(--bg-subtle);
    overflow: hidden;
    display: flex;
    flex-direction: column;
}
.stage-split-head {
    padding: 6px 10px;
    font-size: 11.5px;
    font-weight: 500;
    color: var(--text-secondary);
    background-color: var(--bg-panel);
    border-bottom: 1px solid var(--divider);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
}
.stage-split-frame {
    aspect-ratio: 16 / 10;
    padding: 6px;
    display: flex;
    align-items: center;
    justify-content: center;
}
.stage-split-frame img {
    width: 100%;
    height: 100%;
    object-fit: contain;
    border-radius: calc(var(--radius-control) - 2px);
}

.shot-chip {
    display: inline-flex;
    align-items: center;
    height: 24px;
    padding: 0 8px;
    border-radius: var(--radius-control);
    border: 1px solid var(--border-color);
    background-color: var(--bg-panel);
    color: var(--text-secondary);
    font-size: 11.5px;
    font-weight: 500;
    cursor: pointer;
    white-space: nowrap;
    transition:
        background-color var(--motion-fast) var(--ease-layout),
        border-color var(--motion-fast) var(--ease-layout),
        color var(--motion-fast) var(--ease-layout);
}
.shot-chip:hover {
    background-color: var(--bg-hover);
    color: var(--text-main);
}
.shot-chip[data-active="true"] {
    border-color: var(--accent-main);
    background-color: var(--accent-bg);
    color: var(--text-main);
}

.unboxed-switch {
    display: inline-flex;
    align-items: center;
    gap: 3px;
}
.unboxed-switch-btn {
    position: relative;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
    height: 26px;
    padding: 0 8.5px;
    border-radius: var(--radius-button-sm);
    border: 1px solid transparent;
    background-color: transparent;
    color: var(--text-secondary);
    font-size: 12px;
    font-weight: 500;
    line-height: 1;
    white-space: nowrap;
    cursor: pointer;
    transition:
        background-color var(--motion-fast) var(--ease-layout),
        color var(--motion-fast) var(--ease-layout),
        border-color var(--motion-fast) var(--ease-layout),
        box-shadow var(--motion-fast) var(--ease-layout);
}
.unboxed-switch-btn:disabled {
    opacity: 0.4;
    cursor: not-allowed;
}
.unboxed-switch-btn:hover:not(:disabled):not([aria-selected="true"]):not([data-active="true"]) {
    background-color: color-mix(in srgb, var(--text-main) 5%, transparent);
    color: var(--text-main);
}
.unboxed-switch-btn[aria-selected="true"],
.unboxed-switch-btn[data-active="true"] {
    background-color: var(--bg-panel);
    color: var(--text-main);
    border-color: var(--border-color);
    box-shadow: 0 1px 2px color-mix(in srgb, var(--shadow-color) 9%, transparent);
}

.zero-shift-text {
    display: inline-grid;
    align-items: center;
    justify-items: center;
}
.zero-shift-text > span {
    grid-area: 1 / 1;
}
.zero-shift-text::after {
    content: attr(data-text);
    grid-area: 1 / 1;
    font-weight: 600;
    visibility: hidden;
    pointer-events: none;
    user-select: none;
    height: 0;
    overflow: hidden;
}

.nb-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
    border-radius: var(--radius-button-sm);
    border: 1px solid transparent;
    font-weight: 500;
    line-height: 1;
    white-space: nowrap;
    cursor: pointer;
    transition:
        background-color var(--motion-fast) var(--ease-layout),
        border-color var(--motion-fast) var(--ease-layout),
        color var(--motion-fast) var(--ease-layout),
        opacity var(--motion-fast) var(--ease-layout);
}
.nb-btn:disabled {
    opacity: 0.45;
    cursor: not-allowed;
}
.nb-btn-sm {
    height: 27px;
    padding: 0 9px;
    font-size: 12px;
}
.nb-btn-icon-sm {
    width: 26px;
    height: 26px;
    padding: 0;
}
.nb-btn-paper {
    background-color: var(--bg-panel);
    color: var(--text-main);
    border-color: var(--border-color);
}
.nb-btn-paper:hover:not(:disabled) {
    background-color: var(--bg-hover);
    border-color: var(--border-strong);
}
.nb-btn-quiet {
    background-color: transparent;
    color: var(--text-secondary);
}
.nb-btn-quiet:hover:not(:disabled) {
    background-color: color-mix(in srgb, var(--text-main) 6%, transparent);
    color: var(--text-main);
}
.nb-btn-approve-outline {
    background-color: var(--status-success-bg);
    color: var(--status-success);
    border-color: var(--status-success-border);
}
.nb-btn-approve-outline:hover:not(:disabled) {
    background-color: color-mix(in srgb, var(--status-success) 19%, transparent);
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
