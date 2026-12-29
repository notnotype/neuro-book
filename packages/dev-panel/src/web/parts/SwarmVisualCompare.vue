<script setup lang="ts">
import {Button, ViewSwitch, type ViewSwitchOption, type ViewSwitchValue} from "@notnotype/nb-ui/components";
import {computed, ref, watch} from "vue";
import {
    buildNodeEvidenceItems,
    DISPOSITION_LABELS,
    NODE_EXEC_LABELS,
    NODE_INTEGRATION_LABELS,
    type SwarmApiStateData,
    type VisualEvidenceItem,
} from "../host/swarm.js";

/** 节点检查器 + 横屏全宽视觉证据对照墙。契约见同名 .md。 */
const props = defineProps<{
    data: SwarmApiStateData;
    nodeId: string;
    canControl: boolean;
    disabledReason?: string | null;
    busyIntent: string | null;
}>();

const emit = defineEmits<{
    "select-node": [nodeId: string];
    "node-pause": [nodeId: string];
    "node-resume": [nodeId: string];
}>();

const node = computed(() => props.data.snapshot.nodes.find((n) => n.nodeId === props.nodeId) ?? null);
const topoNode = computed(() => props.data.topology.nodes.find((n) => n.id === props.nodeId) ?? null);
const nodeSlices = computed(() => props.data.snapshot.handoffSlices.filter((s) => s.nodeId === props.nodeId));
const nodeFrozenGrants = computed(() =>
    (props.data.topology.ownershipPolicy.frozenOverlapGrants ?? []).filter(
        (g) => g.holderNodeId === props.nodeId || g.deductedFromNodeIds.includes(props.nodeId),
    ),
);

const evidence = computed(() => (
    node.value
        ? buildNodeEvidenceItems(node.value, props.data)
        : {references: [], realCaptures: [], designCaptures: [], baseCaptures: [], allItems: []}
));

/** S3：原定案稿侧仅包含定案图集、原稿参考图与 4401 活原型，不再混入改造前基线图。 */
const designCandidates = computed<VisualEvidenceItem[]>(() => [
    ...evidence.value.references.filter((r) => r.isImage),
    ...evidence.value.designCaptures,
    ...evidence.value.references.filter((r) => r.openableInIframe),
]);
const realCandidates = computed<VisualEvidenceItem[]>(() => evidence.value.realCaptures);
const baseCandidates = computed<VisualEvidenceItem[]>(() => evidence.value.baseCaptures);
const protoCandidates = computed<VisualEvidenceItem[]>(() => evidence.value.references.filter((r) => r.openableInIframe));
const docCandidates = computed<VisualEvidenceItem[]>(() => evidence.value.references.filter((r) => !r.isImage && !r.openableInIframe));

const compareMode = ref<"instant" | "side" | "live-proto">("instant");
/** 0ms 瞬切当前可见面："real"（2x 真机图）、"design"（原定案稿）或 "base"（改造前基线）。 */
const activeSide = ref<"real" | "design" | "base">("real");
const selectedRealIndex = ref(0);
const selectedDesignIndex = ref(0);
const selectedBaseIndex = ref(0);
const selectedProtoIndex = ref(0);
const fitContain = ref(true);
const showAllFrozen = ref(false);
const showFullCatalog = ref(false);

/** M3：记录加载失败（404 / 损坏）的图片 URL，避免破图与纯空白占位。 */
const brokenUrls = ref<Record<string, boolean>>({});
function onImgError(url: string | null | undefined): void {
    if (!url) return;
    brokenUrls.value = {...brokenUrls.value, [url]: true};
}
function isImgAvailable(item: VisualEvidenceItem | null): boolean {
    return Boolean(item?.url && !brokenUrls.value[item.url]);
}

type CatalogJumpTarget = {
    nodeId: string;
    side: "real" | "design" | "base" | "live-proto";
    evidenceId: string;
};
const pendingJump = ref<CatalogJumpTarget | null>(null);

function applyJumpForCurrentNode(target: CatalogJumpTarget): void {
    if (target.side === "live-proto") {
        const idx = protoCandidates.value.findIndex((p) => p.id === target.evidenceId);
        if (idx >= 0) {
            selectedProtoIndex.value = idx;
            compareMode.value = "live-proto";
            return;
        }
    }
    if (target.side === "real") {
        const idx = realCandidates.value.findIndex((c) => c.id === target.evidenceId);
        if (idx >= 0) {
            selectedRealIndex.value = idx;
            activeSide.value = "real";
            compareMode.value = "instant";
            return;
        }
    }
    if (target.side === "base") {
        const idx = baseCandidates.value.findIndex((c) => c.id === target.evidenceId);
        if (idx >= 0) {
            selectedBaseIndex.value = idx;
            activeSide.value = "base";
            compareMode.value = "instant";
            return;
        }
    }
    if (target.side === "design") {
        const idx = designCandidates.value.findIndex((d) => d.id === target.evidenceId);
        if (idx >= 0) {
            selectedDesignIndex.value = idx;
            activeSide.value = "design";
            compareMode.value = "instant";
            return;
        }
    }
}

watch(() => props.nodeId, () => {
    selectedRealIndex.value = 0;
    selectedDesignIndex.value = 0;
    selectedBaseIndex.value = 0;
    selectedProtoIndex.value = 0;
    showAllFrozen.value = false;
    brokenUrls.value = {};
    // 切换节点时立刻收起活原型 iframe，确保全局至多 1 个活 iframe
    compareMode.value = "instant";
    activeSide.value = realCandidates.value.length > 0
        ? "real"
        : designCandidates.value.length > 0
            ? "design"
            : baseCandidates.value.length > 0
                ? "base"
                : "real";

    if (pendingJump.value && pendingJump.value.nodeId === props.nodeId) {
        const jump = pendingJump.value;
        pendingJump.value = null;
        applyJumpForCurrentNode(jump);
    }
}, {immediate: true});

const activeReal = computed(() => realCandidates.value[selectedRealIndex.value] ?? null);
const activeDesign = computed(() => designCandidates.value[selectedDesignIndex.value] ?? null);
const activeBase = computed(() => baseCandidates.value[selectedBaseIndex.value] ?? null);
const activeProto = computed(() => protoCandidates.value[selectedProtoIndex.value] ?? null);

watch([() => activeReal.value?.url, () => activeDesign.value?.url, () => activeBase.value?.url], () => {
    // 切图或 URL 更新时重置破图记录，确保重试与新图可重新渲染
    const next: Record<string, boolean> = {};
    for (const [k, v] of Object.entries(brokenUrls.value)) {
        if (k === activeReal.value?.url || k === activeDesign.value?.url || k === activeBase.value?.url) {
            next[k] = v;
        }
    }
    brokenUrls.value = next;
});

const compareOptions = computed<ViewSwitchOption[]>(() => [
    {value: "instant", label: "0ms 瞬切", iconClass: "i-lucide-layers", testId: "compare-mode-instant"},
    {value: "side", label: "横屏并排", iconClass: "i-lucide-columns-2", testId: "compare-mode-side"},
    {
        value: "live-proto",
        label: "4401 活原型",
        iconClass: "i-lucide-globe",
        count: protoCandidates.value.length || undefined,
        disabled: protoCandidates.value.length === 0,
        testId: "compare-mode-proto",
    },
]);

function onCompareMode(value: ViewSwitchValue): void {
    if (value === "instant" || value === "side" || value === "live-proto") {
        compareMode.value = value;
    }
}

/** 0ms 瞬切（Space 快捷键或按钮触发）：立即切换原定案稿 ⇄ 2x 真机图。 */
function flipInstant(): void {
    if (compareMode.value !== "instant") {
        compareMode.value = "instant";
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

/** 键盘 ← / → 切换当前面的上一张 / 下一张。 */
function stepEvidence(delta: -1 | 1): void {
    if (compareMode.value === "live-proto" && protoCandidates.value.length > 1) {
        selectedProtoIndex.value = (selectedProtoIndex.value + delta + protoCandidates.value.length) % protoCandidates.value.length;
        return;
    }
    if (activeSide.value === "real" && realCandidates.value.length > 1) {
        selectedRealIndex.value = (selectedRealIndex.value + delta + realCandidates.value.length) % realCandidates.value.length;
    } else if (activeSide.value === "design" && designCandidates.value.length > 1) {
        selectedDesignIndex.value = (selectedDesignIndex.value + delta + designCandidates.value.length) % designCandidates.value.length;
    } else if (activeSide.value === "base" && baseCandidates.value.length > 1) {
        selectedBaseIndex.value = (selectedBaseIndex.value + delta + baseCandidates.value.length) % baseCandidates.value.length;
    }
}

defineExpose({flipInstant, stepEvidence});

/** S3：全蜂群完整证据目录（含全部活原型 + 定案图集 + 全部已登记 2x 截图），点击直接定位到具体节点与具体条目。 */
type FullCatalogItem = {
    nodeId: string;
    evidenceId: string;
    side: "real" | "design" | "base" | "live-proto";
    kind: "活原型" | "定案图集" | "2x 真机图" | "原稿参考" | "改造前基线";
    label: string;
};

const fullCatalog = computed<FullCatalogItem[]>(() => {
    const items: FullCatalogItem[] = [];
    for (const n of props.data.snapshot.nodes) {
        for (const r of n.visualEvidence?.references ?? []) {
            if (r.kind === "prototype-html") {
                items.push({nodeId: n.nodeId, evidenceId: `ref:${r.path}`, side: "live-proto", kind: "活原型", label: r.label});
            } else if (r.kind === "gallery-image") {
                items.push({nodeId: n.nodeId, evidenceId: `ref:${r.path}`, side: "design", kind: "定案图集", label: r.label});
            }
        }
        for (const cap of n.visualEvidence?.latestCaptures ?? []) {
            const cat = props.data.evidenceUrls.captureCategories[cap.captureId] ?? "real";
            items.push({
                nodeId: n.nodeId,
                evidenceId: `cap:${cap.captureId}`,
                side: cat === "real" ? "real" : cat === "base" ? "base" : "design",
                kind: cat === "real" ? "2x 真机图" : cat === "base" ? "改造前基线" : "原稿参考",
                label: cap.label,
            });
        }
    }
    return items;
});

function jumpToCatalogItem(item: FullCatalogItem): void {
    showFullCatalog.value = false;
    const target: CatalogJumpTarget = {nodeId: item.nodeId, side: item.side, evidenceId: item.evidenceId};
    if (item.nodeId === props.nodeId) {
        applyJumpForCurrentNode(target);
    } else {
        pendingJump.value = target;
        emit("select-node", item.nodeId);
    }
}

const catalogStats = computed(() => ({
    protos: fullCatalog.value.filter((i) => i.kind === "活原型").length,
    galleries: fullCatalog.value.filter((i) => i.kind === "定案图集").length,
    captures: fullCatalog.value.filter((i) => i.kind === "2x 真机图" || i.kind === "原稿参考" || i.kind === "改造前基线").length,
}));

const isNodePaused = computed(() => node.value?.executionStatus === "paused");

const activeStageItem = computed<VisualEvidenceItem | null>(() => {
    if (activeSide.value === "real") return activeReal.value;
    if (activeSide.value === "base") return activeBase.value;
    return activeDesign.value;
});

const activeStageHeading = computed(() => {
    if (activeSide.value === "real" && activeReal.value) return `2x 真机实装：${activeReal.value.label}`;
    if (activeSide.value === "design" && activeDesign.value) return `原定案稿：${activeDesign.value.label}`;
    if (activeSide.value === "base" && activeBase.value) return `改造前基线：${activeBase.value.label}`;
    return "该节点暂无已登记视觉图像";
});

const AUDIT_LABELS: Record<string, {label: string; cls: string}> = {
    pending: {label: "待审计", cls: "vc-pill-neutral"},
    pass: {label: "审计通过", cls: "vc-pill-success"},
    warn: {label: "有告警", cls: "vc-pill-warning"},
    reject: {label: "已否决", cls: "vc-pill-danger"},
    revoked: {label: "已撤回", cls: "vc-pill-danger"},
    disconnected: {label: "审计断连", cls: "vc-pill-danger"},
};
</script>

<template>
    <section v-if="node && topoNode" class="nbdev-surface flex min-w-0 flex-col" aria-label="节点检查器与横屏视觉证据对照" data-testid="swarm-visual-compare">
        <!-- 节点头部 -->
        <header class="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--divider)] px-4 py-3">
            <div class="flex min-w-0 flex-col gap-1">
                <div class="flex flex-wrap items-center gap-2">
                    <span class="font-mono text-sm font-semibold text-[var(--text-main)]" data-testid="swarm-inspector-node-id">{{ node.nodeId }}</span>
                    <span class="vc-pill vc-pill-neutral">Tier {{ node.tier }} · {{ node.wave }}</span>
                    <span class="vc-pill vc-pill-neutral">{{ node.parentTeamId }}</span>
                    <span class="vc-pill" :class="`vc-pill-${NODE_EXEC_LABELS[node.executionStatus].tone}`">{{ NODE_EXEC_LABELS[node.executionStatus].label }}</span>
                    <span class="vc-pill" :class="`vc-pill-${NODE_INTEGRATION_LABELS[node.integrationStatus].tone}`">{{ NODE_INTEGRATION_LABELS[node.integrationStatus].label }}</span>
                </div>
                <h2 class="nbdev-card-title m-0">{{ node.title }}</h2>
                <p v-if="topoNode.description" class="m-0 text-xs text-[var(--text-secondary)]">{{ topoNode.description }}</p>
            </div>
            <div class="flex flex-wrap items-center gap-2">
                <Button size="sm" variant="subtle" :aria-expanded="showFullCatalog" data-testid="swarm-catalog-toggle" @click="showFullCatalog = !showFullCatalog">
                    <span class="i-lucide-library size-3.5" aria-hidden="true" />
                    全蜂群资产（{{ catalogStats.protos }} 原型 · {{ catalogStats.galleries }} 图集 · {{ catalogStats.captures }} 截图）
                </Button>
                <Button
                    size="sm"
                    variant="secondary"
                    :disabled="!canControl || Boolean(busyIntent)"
                    :loading="busyIntent === `node-pause:${node.nodeId}` || busyIntent === `node-resume:${node.nodeId}`"
                    :title="!canControl ? (disabledReason ?? '连接异常或只读态，暂不可操作') : undefined"
                    data-testid="swarm-node-pause-btn"
                    @click="isNodePaused ? emit('node-resume', node.nodeId) : emit('node-pause', node.nodeId)"
                >
                    <span :class="isNodePaused ? 'i-lucide-play' : 'i-lucide-pause'" class="size-3.5" aria-hidden="true" />
                    {{ isNodePaused ? "恢复该节点" : "暂停该节点" }}
                </Button>
            </div>
        </header>

        <!-- 可选展开：全蜂群全量资产快速目录（S3：含全部 52 截图且直达对应条目） -->
        <div v-if="showFullCatalog" class="border-b border-[var(--divider)] bg-[var(--bg-subtle)] px-4 py-3" data-testid="swarm-full-catalog">
            <div class="mb-2 flex items-center justify-between gap-2 text-xs">
                <strong class="font-medium text-[var(--text-main)]">全蜂群登记证据目录（{{ fullCatalog.length }} 项 · 点击直达）</strong>
                <button type="button" class="nbdev-hit text-[var(--text-secondary)] hover:text-[var(--text-main)]" @click="showFullCatalog = false">收起</button>
            </div>
            <div class="relative grid max-h-60 grid-cols-1 gap-1.5 overflow-y-auto sm:grid-cols-2 lg:grid-cols-3">
                <button
                    v-for="(item, idx) in fullCatalog"
                    :key="`${item.nodeId}-${item.evidenceId}-${idx}`"
                    type="button"
                    class="flex items-center justify-between gap-2 rounded-[var(--radius-control)] border border-[var(--divider)] bg-[var(--panel-surface)] px-2.5 py-1.5 text-left text-xs hover:bg-[var(--bg-hover)]"
                    @click="jumpToCatalogItem(item)"
                >
                    <span class="min-w-0 truncate text-[var(--text-main)]">{{ item.label }}</span>
                    <span class="shrink-0 font-mono text-[var(--text-2xs)] text-[var(--text-muted)]">{{ item.nodeId }} · {{ item.kind }}</span>
                </button>
            </div>
        </div>

        <!-- 横屏视觉对照工具条 -->
        <div class="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--divider)] bg-[var(--bg-subtle)] px-4 py-2.5">
            <div class="flex flex-wrap items-center gap-2">
                <ViewSwitch
                    :model-value="compareMode"
                    :options="compareOptions"
                    size="sm"
                    aria-label="切换视觉对照模式"
                    @update:model-value="onCompareMode"
                />
                <template v-if="compareMode === 'instant'">
                    <button
                        type="button"
                        class="vc-flip-btn inline-flex items-center gap-1.5 rounded-[var(--radius-control)] border px-2.5 py-1 text-xs font-medium"
                        :class="activeSide === 'design' ? 'vc-flip-active' : 'vc-flip-idle'"
                        :aria-pressed="activeSide === 'design'"
                        :disabled="!activeDesign"
                        data-testid="swarm-flip-design"
                        @click="activeSide = 'design'"
                    >
                        原定案稿
                        <span v-if="designCandidates.length > 0" class="font-mono text-[var(--text-2xs)] nbdev-num">{{ selectedDesignIndex + 1 }}/{{ designCandidates.length }}</span>
                    </button>
                    <button
                        type="button"
                        class="vc-flip-btn inline-flex items-center gap-1.5 rounded-[var(--radius-control)] border px-2.5 py-1 text-xs font-medium"
                        :class="activeSide === 'real' ? 'vc-flip-active' : 'vc-flip-idle'"
                        :aria-pressed="activeSide === 'real'"
                        :disabled="!activeReal"
                        data-testid="swarm-flip-real"
                        @click="activeSide = 'real'"
                    >
                        2x 真机图
                        <span v-if="realCandidates.length > 0" class="font-mono text-[var(--text-2xs)] nbdev-num">{{ selectedRealIndex + 1 }}/{{ realCandidates.length }}</span>
                    </button>
                    <button
                        v-if="baseCandidates.length > 0"
                        type="button"
                        class="vc-flip-btn inline-flex items-center gap-1.5 rounded-[var(--radius-control)] border px-2.5 py-1 text-xs font-medium"
                        :class="activeSide === 'base' ? 'vc-flip-active' : 'vc-flip-idle'"
                        :aria-pressed="activeSide === 'base'"
                        data-testid="swarm-flip-base"
                        @click="activeSide = 'base'"
                    >
                        改造前基线
                        <span class="font-mono text-[var(--text-2xs)] nbdev-num">{{ selectedBaseIndex + 1 }}/{{ baseCandidates.length }}</span>
                    </button>
                    <!-- S5：避免与左侧 ViewSwitch 的「0ms 瞬切」重名 -->
                    <Button size="sm" variant="subtle" :disabled="!activeDesign || !activeReal" data-testid="swarm-flip-toggle" @click="flipInstant">
                        <span class="i-lucide-arrow-left-right size-3.5" aria-hidden="true" />
                        正反切换
                    </Button>
                </template>
            </div>

            <div class="flex flex-wrap items-center gap-2 text-xs text-[var(--text-secondary)]">
                <span v-if="compareMode === 'instant'" class="hidden items-center gap-1 sm:inline-flex">
                    <kbd class="vc-kbd">Space</kbd><span>瞬切</span>
                    <kbd class="vc-kbd">←</kbd><kbd class="vc-kbd">→</kbd><span>切图</span>
                </span>
                <Button v-if="compareMode !== 'live-proto'" size="sm" variant="ghost" @click="fitContain = !fitContain">
                    {{ fitContain ? "原始比例" : "适应宽屏" }}
                </Button>
                <a
                    v-if="activeProto?.url"
                    :href="activeProto.url"
                    target="_blank"
                    rel="noopener noreferrer"
                    class="inline-flex items-center gap-1 text-xs nbdev-accent hover:underline"
                >
                    <span class="i-lucide-external-link size-3.5" aria-hidden="true" />
                    新标签页看活原型
                </a>
            </div>
        </div>

        <!-- 全宽横屏视觉舞台（绝不挤压成窄竖栏；M3 全部图片挂 @error 与缺图占位态） -->
        <div class="flex flex-col gap-3 p-4">
            <!-- 1) 0ms 瞬切模式 -->
            <div v-if="compareMode === 'instant'" class="flex flex-col gap-2" data-testid="swarm-stage-instant">
                <div class="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-secondary)]">
                    <span class="font-medium text-[var(--text-main)]" data-testid="swarm-active-evidence-label">
                        {{ activeStageHeading }}
                    </span>
                    <span class="font-mono text-[var(--text-2xs)] text-[var(--text-muted)]">
                        {{ activeStageItem?.metaText ?? "" }}
                    </span>
                </div>

                <div class="relative flex min-h-72 w-full items-center justify-center overflow-auto rounded-[var(--radius-panel)] border border-[var(--divider)] bg-[var(--bg-main)] p-3">
                    <!-- 2x 真机图 -->
                    <img
                        v-if="isImgAvailable(activeReal)"
                        v-show="activeSide === 'real'"
                        :src="activeReal!.url!"
                        :alt="activeReal!.label"
                        class="block rounded-[var(--radius-control)]"
                        :class="fitContain ? 'max-h-[58vh] w-auto max-w-full object-contain' : 'h-auto max-w-none'"
                        data-testid="swarm-real-capture-img"
                        @error="onImgError(activeReal?.url)"
                    />
                    <!-- 原定案稿（图片型） -->
                    <img
                        v-if="activeDesign?.isImage && isImgAvailable(activeDesign)"
                        v-show="activeSide === 'design'"
                        :src="activeDesign!.url!"
                        :alt="activeDesign!.label"
                        class="block rounded-[var(--radius-control)]"
                        :class="fitContain ? 'max-h-[58vh] w-auto max-w-full object-contain' : 'h-auto max-w-none'"
                        data-testid="swarm-design-ref-img"
                        @error="onImgError(activeDesign?.url)"
                    />
                    <!-- 改造前基线图 -->
                    <img
                        v-if="isImgAvailable(activeBase)"
                        v-show="activeSide === 'base'"
                        :src="activeBase!.url!"
                        :alt="activeBase!.label"
                        class="block rounded-[var(--radius-control)]"
                        :class="fitContain ? 'max-h-[58vh] w-auto max-w-full object-contain' : 'h-auto max-w-none'"
                        data-testid="swarm-base-capture-img"
                        @error="onImgError(activeBase?.url)"
                    />
                    <!-- 原定案稿是 HTML 活原型时，默认不自动挂 iframe，提供一键按需挂载 -->
                    <div
                        v-if="activeSide === 'design' && activeDesign?.openableInIframe"
                        class="flex flex-col items-center gap-3 py-10 text-center"
                    >
                        <span class="i-lucide-layout-template size-7 text-[var(--text-muted)]" aria-hidden="true" />
                        <p class="m-0 text-sm font-medium text-[var(--text-main)]">{{ activeDesign.label }}</p>
                        <div class="flex flex-wrap justify-center gap-2">
                            <Button size="sm" variant="primary" data-testid="swarm-mount-proto-btn" @click="compareMode = 'live-proto'">挂载 4401 活原型（单 iframe）</Button>
                            <a v-if="activeDesign.url" :href="activeDesign.url" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-1 rounded-[var(--radius-button-md)] border border-[var(--divider)] bg-[var(--panel-surface)] px-3 py-1.5 text-xs text-[var(--text-main)] hover:bg-[var(--bg-hover)]">新标签页打开</a>
                        </div>
                    </div>
                    <!-- M3：无图、URL 缺失或图片加载失败（404）统一呈现体面占位卡 -->
                    <div
                        v-if="(activeSide === 'real' && !isImgAvailable(activeReal)) || (activeSide === 'design' && !activeDesign?.openableInIframe && !isImgAvailable(activeDesign)) || (activeSide === 'base' && !isImgAvailable(activeBase))"
                        class="flex flex-col items-center gap-2 py-12 text-center text-xs text-[var(--text-secondary)]"
                        data-testid="swarm-stage-fallback"
                    >
                        <span class="i-lucide-image-off size-6 text-[var(--text-muted)]" aria-hidden="true" />
                        <span v-if="activeStageItem && (!activeStageItem.url || brokenUrls[activeStageItem.url])">
                            图像文件缺失或尚未生成：{{ activeStageItem.label }}
                        </span>
                        <span v-else>
                            {{ activeSide === "real" ? "该节点尚未登记 2x 真机截图" : activeSide === "base" ? "该节点无改造前基线图" : "该节点尚未登记定案图集" }}
                        </span>
                        <div class="flex flex-wrap justify-center gap-2">
                            <Button v-if="activeSide !== 'design' && activeDesign" size="sm" variant="secondary" @click="activeSide = 'design'">查看原定案稿</Button>
                            <Button v-if="activeSide !== 'real' && activeReal" size="sm" variant="secondary" @click="activeSide = 'real'">查看 2x 真机图</Button>
                        </div>
                    </div>
                </div>
            </div>

            <!-- 2) 横屏缩放并排模式 -->
            <div v-else-if="compareMode === 'side'" class="grid grid-cols-1 gap-3 lg:grid-cols-2" data-testid="swarm-stage-side">
                <figure class="m-0 flex min-w-0 flex-col gap-1.5">
                    <figcaption class="flex items-center justify-between gap-2 text-xs text-[var(--text-secondary)]">
                        <strong class="font-medium text-[var(--text-main)]">原定案稿</strong>
                        <span class="truncate">{{ activeDesign?.label ?? "无" }}</span>
                    </figcaption>
                    <div class="relative flex min-h-64 items-center justify-center overflow-auto rounded-[var(--radius-panel)] border border-[var(--divider)] bg-[var(--bg-main)] p-2">
                        <img
                            v-if="activeDesign?.isImage && isImgAvailable(activeDesign)"
                            :src="activeDesign!.url!"
                            :alt="activeDesign!.label"
                            class="block rounded-[var(--radius-control)]"
                            :class="fitContain ? 'max-h-[54vh] w-auto max-w-full object-contain' : 'h-auto max-w-none'"
                            @error="onImgError(activeDesign?.url)"
                        />
                        <div v-else-if="activeDesign?.openableInIframe" class="flex flex-col items-center gap-2 py-10 text-xs text-[var(--text-secondary)]">
                            <span>该项为 HTML 活原型，请切到「4401 活原型」查看</span>
                            <Button size="sm" variant="secondary" @click="compareMode = 'live-proto'">打开 4401 活原型</Button>
                        </div>
                        <div v-else class="flex flex-col items-center gap-1.5 py-10 text-xs text-[var(--text-secondary)]">
                            <span class="i-lucide-image-off size-5 text-[var(--text-muted)]" aria-hidden="true" />
                            <span>{{ activeDesign ? `图像缺失：${activeDesign.label}` : "暂无原稿图" }}</span>
                        </div>
                    </div>
                </figure>
                <figure class="m-0 flex min-w-0 flex-col gap-1.5">
                    <figcaption class="flex items-center justify-between gap-2 text-xs text-[var(--text-secondary)]">
                        <strong class="font-medium text-[var(--text-main)]">2x 真机实装</strong>
                        <span class="truncate">{{ activeReal?.label ?? "无" }}</span>
                    </figcaption>
                    <div class="relative flex min-h-64 items-center justify-center overflow-auto rounded-[var(--radius-panel)] border border-[var(--divider)] bg-[var(--bg-main)] p-2">
                        <img
                            v-if="isImgAvailable(activeReal)"
                            :src="activeReal!.url!"
                            :alt="activeReal!.label"
                            class="block rounded-[var(--radius-control)]"
                            :class="fitContain ? 'max-h-[54vh] w-auto max-w-full object-contain' : 'h-auto max-w-none'"
                            @error="onImgError(activeReal?.url)"
                        />
                        <div v-else class="flex flex-col items-center gap-1.5 py-10 text-xs text-[var(--text-secondary)]">
                            <span class="i-lucide-image-off size-5 text-[var(--text-muted)]" aria-hidden="true" />
                            <span>{{ activeReal ? `截图文件缺失：${activeReal.label}` : "暂无 2x 真机截图" }}</span>
                        </div>
                    </div>
                </figure>
            </div>

            <!-- 3) 4401 活原型按需单 iframe（全局最多 1 个） -->
            <div v-else class="flex flex-col gap-2" data-testid="swarm-stage-proto">
                <div class="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-secondary)]">
                    <div class="flex flex-wrap items-center gap-1.5">
                        <button
                            v-for="(proto, idx) in protoCandidates"
                            :key="proto.id"
                            type="button"
                            class="vc-chip"
                            :class="selectedProtoIndex === idx ? 'vc-chip-active' : 'vc-chip-idle'"
                            :aria-pressed="selectedProtoIndex === idx"
                            @click="selectedProtoIndex = idx"
                        >
                            {{ proto.label }}
                        </button>
                    </div>
                    <Button size="sm" variant="ghost" @click="compareMode = 'instant'">卸载原型返回对照</Button>
                </div>
                <iframe
                    v-if="activeProto?.url"
                    :src="activeProto.url"
                    :title="activeProto.label"
                    class="h-[60vh] w-full rounded-[var(--radius-panel)] border border-[var(--divider)] bg-[var(--bg-main)]"
                    data-testid="swarm-live-proto-iframe"
                />
            </div>

            <!-- 节点证据条目选择条（全部真机图 + 全部原定案稿 + 独立改造前基线 + 关联文档） -->
            <div class="flex flex-col gap-2 border-t border-[var(--divider)] pt-3">
                <div v-if="realCandidates.length > 0" class="flex flex-col gap-1.5">
                    <span class="text-[var(--text-2xs)] font-medium text-[var(--text-secondary)] nbdev-num">已登记 2x 真机图（{{ realCandidates.length }}）</span>
                    <div class="relative flex gap-1.5 overflow-x-auto pb-1">
                        <button
                            v-for="(cap, idx) in realCandidates"
                            :key="cap.id"
                            type="button"
                            class="vc-chip shrink-0"
                            :class="selectedRealIndex === idx && activeSide === 'real' ? 'vc-chip-active' : 'vc-chip-idle'"
                            :aria-pressed="selectedRealIndex === idx && activeSide === 'real'"
                            :data-testid="`swarm-capture-chip-${idx}`"
                            @click="selectedRealIndex = idx; activeSide = 'real'; if (compareMode === 'live-proto') compareMode = 'instant'"
                        >
                            {{ cap.label }}
                        </button>
                    </div>
                </div>

                <div v-if="designCandidates.length > 0" class="flex flex-col gap-1.5">
                    <span class="text-[var(--text-2xs)] font-medium text-[var(--text-secondary)] nbdev-num">定案原稿 / 图集 / 活原型（{{ designCandidates.length }}）</span>
                    <div class="relative flex gap-1.5 overflow-x-auto pb-1">
                        <button
                            v-for="(refItem, idx) in designCandidates"
                            :key="refItem.id"
                            type="button"
                            class="vc-chip shrink-0"
                            :class="selectedDesignIndex === idx && activeSide === 'design' ? 'vc-chip-active' : 'vc-chip-idle'"
                            :aria-pressed="selectedDesignIndex === idx && activeSide === 'design'"
                            :data-testid="`swarm-ref-chip-${idx}`"
                            @click="selectedDesignIndex = idx; activeSide = 'design'; if (refItem.openableInIframe) { selectedProtoIndex = Math.max(0, protoCandidates.findIndex((p) => p.id === refItem.id)); } else if (compareMode === 'live-proto') { compareMode = 'instant'; }"
                        >
                            {{ refItem.label }}
                        </button>
                    </div>
                </div>

                <div v-if="baseCandidates.length > 0" class="flex flex-col gap-1.5">
                    <span class="text-[var(--text-2xs)] font-medium text-[var(--text-secondary)] nbdev-num">改造前基线图（{{ baseCandidates.length }}）</span>
                    <div class="relative flex gap-1.5 overflow-x-auto pb-1">
                        <button
                            v-for="(baseItem, idx) in baseCandidates"
                            :key="baseItem.id"
                            type="button"
                            class="vc-chip shrink-0"
                            :class="selectedBaseIndex === idx && activeSide === 'base' ? 'vc-chip-active' : 'vc-chip-idle'"
                            :aria-pressed="selectedBaseIndex === idx && activeSide === 'base'"
                            :data-testid="`swarm-base-chip-${idx}`"
                            @click="selectedBaseIndex = idx; activeSide = 'base'; if (compareMode === 'live-proto') compareMode = 'instant'"
                        >
                            {{ baseItem.label }}
                        </button>
                    </div>
                </div>

                <div v-if="docCandidates.length > 0" class="flex flex-wrap items-center gap-2 text-xs text-[var(--text-secondary)]">
                    <span class="text-[var(--text-2xs)] font-medium">关联任务与文档</span>
                    <a
                        v-for="doc in docCandidates"
                        :key="doc.id"
                        :href="doc.url ?? undefined"
                        target="_blank"
                        rel="noopener noreferrer"
                        class="inline-flex items-center gap-1 rounded-[var(--radius-control)] bg-[var(--bg-subtle)] px-2 py-0.5 text-[var(--text-2xs)] text-[var(--text-main)] hover:underline"
                    >
                        <span class="i-lucide-file-text size-3" aria-hidden="true" />
                        {{ doc.label }}
                    </a>
                </div>
            </div>
        </div>

        <!-- 节点详情三列：三档文件所有权 / 交接切片 / 验收与审计差异 -->
        <div class="grid grid-cols-1 divide-y divide-[var(--divider)] border-t border-[var(--divider)] lg:grid-cols-3 lg:divide-x lg:divide-y-0">
            <!-- 1. 三档文件所有权 -->
            <div class="flex min-w-0 flex-col gap-2 p-4">
                <h3 class="m-0 text-xs font-semibold text-[var(--text-main)]">三档文件所有权</h3>
                <div class="flex flex-col gap-1">
                    <span class="text-[var(--text-2xs)] text-[var(--text-muted)]">独占写路径（exclusive）</span>
                    <ul v-if="topoNode.ownedPaths.length > 0" class="m-0 flex list-none flex-col gap-1 p-0">
                        <li v-for="p in topoNode.ownedPaths" :key="p" class="truncate rounded-[var(--radius-control)] bg-[var(--bg-subtle)] px-2 py-0.5 font-mono text-[var(--text-2xs)] text-[var(--text-main)]" :title="p">{{ p }}</li>
                    </ul>
                    <span v-else class="text-xs text-[var(--text-secondary)]">只读或无独占路径（gate / 校验节点）</span>
                </div>
                <div v-if="nodeFrozenGrants.length > 0" class="flex flex-col gap-1 border-t border-[var(--divider)] pt-2">
                    <div v-for="g in nodeFrozenGrants" :key="g.sliceId" class="flex flex-col gap-1 text-xs">
                        <div class="flex items-center justify-between gap-2">
                            <span class="font-medium nbdev-warn">
                                {{ g.holderNodeId === nodeId ? `临时独占 ${g.paths.length} 个跨插件文件` : `已冻结扣除 ${g.paths.length} 个文件（归 ${g.holderNodeId}）` }}
                            </span>
                            <button type="button" class="nbdev-hit text-[var(--text-2xs)] nbdev-accent hover:underline" :aria-expanded="showAllFrozen" @click="showAllFrozen = !showAllFrozen">
                                {{ showAllFrozen ? "收起清单" : "展开路径" }}
                            </button>
                        </div>
                        <p class="m-0 text-[var(--text-2xs)] text-[var(--text-secondary)]">{{ g.reason }}</p>
                        <ul v-if="showAllFrozen" class="relative m-0 flex max-h-36 list-none flex-col gap-0.5 overflow-y-auto p-0">
                            <li v-for="fp in g.paths" :key="fp" class="truncate font-mono text-[var(--text-2xs)] text-[var(--text-muted)]" :title="fp">{{ fp }}</li>
                        </ul>
                    </div>
                </div>
            </div>

            <!-- 2. 交接切片 handoffSlices -->
            <div class="flex min-w-0 flex-col gap-2 p-4">
                <h3 class="m-0 text-xs font-semibold text-[var(--text-main)]">交接切片（handoffSlices）</h3>
                <p v-if="nodeSlices.length === 0" class="m-0 text-xs text-[var(--text-secondary)]">尚无在制或已交接切片（按 DAG 依序派发）</p>
                <ul v-else class="m-0 flex list-none flex-col gap-2 p-0">
                    <li v-for="s in nodeSlices" :key="s.sliceId" class="flex flex-col gap-1 rounded-[var(--radius-control)] border border-[var(--divider)] bg-[var(--bg-subtle)] p-2.5 text-xs">
                        <div class="flex flex-wrap items-center justify-between gap-1.5">
                            <span class="font-mono font-medium text-[var(--text-main)]">{{ s.sliceId }}</span>
                            <span class="vc-pill" :class="`vc-pill-${DISPOSITION_LABELS[s.disposition].tone}`">{{ DISPOSITION_LABELS[s.disposition].label }}</span>
                        </div>
                        <div class="flex flex-wrap gap-x-2.5 gap-y-0.5 font-mono text-[var(--text-2xs)] text-[var(--text-secondary)]">
                            <span>分支 {{ s.branch }}</span>
                            <span v-if="s.knownHeadSha">SHA {{ s.knownHeadSha.slice(0, 10) }}</span>
                            <span v-if="s.worktreeName">worktree {{ s.worktreeName }}</span>
                            <span v-if="s.doNotRespawn" class="nbdev-warn">doNotRespawn</span>
                        </div>
                        <p class="m-0 text-[var(--text-2xs)] text-[var(--text-secondary)]">{{ s.note }}</p>
                    </li>
                </ul>
            </div>

            <!-- 3. 审计意见、验收标准与差异清单 -->
            <div class="flex min-w-0 flex-col gap-2 p-4">
                <div class="flex items-center justify-between gap-2">
                    <h3 class="m-0 text-xs font-semibold text-[var(--text-main)]">审计意见与未做/差异</h3>
                    <span v-if="node.visualEvidence" class="vc-pill" :class="AUDIT_LABELS[node.visualEvidence.auditVerdict.status]?.cls ?? 'vc-pill-neutral'">
                        {{ AUDIT_LABELS[node.visualEvidence.auditVerdict.status]?.label ?? node.visualEvidence.auditVerdict.status }}
                    </span>
                </div>
                <p v-if="node.visualEvidence?.auditVerdict.comment" class="m-0 text-xs text-[var(--text-main)]">{{ node.visualEvidence.auditVerdict.comment }}</p>
                <div v-if="topoNode.acceptance.criteria.length > 0" class="flex flex-col gap-1">
                    <span class="text-[var(--text-2xs)] text-[var(--text-muted)]">验收条款</span>
                    <ul class="m-0 flex list-disc flex-col gap-1 pl-4 text-xs text-[var(--text-secondary)]">
                        <li v-for="(c, i) in topoNode.acceptance.criteria" :key="i">{{ c }}</li>
                    </ul>
                </div>
                <div v-if="node.blockedReasons.length > 0" class="flex flex-col gap-1 border-t border-[var(--divider)] pt-2">
                    <span class="text-[var(--text-2xs)] text-[var(--text-muted)]">当前阻塞</span>
                    <p v-for="(b, i) in node.blockedReasons" :key="i" class="m-0 text-xs nbdev-warn">{{ b.detail }}</p>
                </div>
                <div v-if="(node.visualEvidence?.gapList.length ?? 0) > 0" class="flex flex-col gap-1 border-t border-[var(--divider)] pt-2">
                    <span class="text-[var(--text-2xs)] text-[var(--text-muted)]">未做/差异清单</span>
                    <ul class="m-0 flex list-none flex-col gap-1 p-0 text-xs">
                        <li v-for="(g, i) in node.visualEvidence!.gapList" :key="i" class="flex items-start gap-1.5">
                            <span class="vc-pill vc-pill-warning uppercase">{{ g.severity }}</span>
                            <span class="text-[var(--text-secondary)]">{{ g.item }}<template v-if="g.note">（{{ g.note }}）</template></span>
                        </li>
                    </ul>
                </div>
            </div>
        </div>
    </section>
</template>

<style scoped>
.vc-pill {
    display: inline-flex;
    align-items: center;
    border-radius: var(--radius-tag);
    border: var(--border-w, 1px) solid var(--divider);
    padding: 0.0625rem 0.375rem;
    font-size: var(--text-2xs);
    font-weight: 500;
    line-height: 1.35;
    white-space: nowrap;
}
.vc-pill-neutral { background: var(--bg-subtle); color: var(--text-secondary); }
.vc-pill-info { border-color: var(--status-info-border, var(--divider)); background: var(--status-info-bg, var(--bg-subtle)); color: color-mix(in srgb, var(--status-info) 82%, var(--text-main)); }
.vc-pill-success { border-color: var(--status-success-border, var(--divider)); background: var(--status-success-bg, var(--bg-subtle)); color: color-mix(in srgb, var(--status-success) 82%, var(--text-main)); }
.vc-pill-warning { border-color: var(--status-warning-border, var(--divider)); background: var(--status-warning-bg, var(--bg-subtle)); color: color-mix(in srgb, var(--status-warning) 82%, var(--text-main)); }
.vc-pill-danger { border-color: var(--status-danger-border, var(--divider)); background: var(--status-danger-bg, var(--bg-subtle)); color: color-mix(in srgb, var(--status-danger) 82%, var(--text-main)); }

.vc-flip-btn {
    cursor: pointer;
    transition: border-color var(--motion-fast) var(--ease-layout), background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}
.vc-flip-btn:disabled { opacity: 0.45; cursor: not-allowed; }
.vc-flip-idle {
    border-color: var(--divider);
    background: var(--panel-surface);
    color: var(--text-secondary);
}
.vc-flip-idle:hover:not(:disabled) {
    background: var(--bg-hover);
    color: var(--text-main);
}
.vc-flip-active {
    border-color: var(--accent-main);
    background: var(--accent-bg);
    color: var(--text-main);
}
/* S5：固定 font-weight: 500 保证激活切换零宽度位移 */
.vc-chip {
    border-radius: var(--radius-control);
    border: var(--border-w, 1px) solid var(--divider);
    padding: 0.25rem 0.6rem;
    font-size: var(--text-xs);
    font-weight: 500;
    cursor: pointer;
    transition: border-color var(--motion-fast) var(--ease-layout), background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}
.vc-chip-idle {
    background: var(--panel-surface);
    color: var(--text-secondary);
}
.vc-chip-idle:hover {
    background: var(--bg-hover);
    color: var(--text-main);
}
.vc-chip-active {
    border-color: var(--accent-main);
    background: var(--accent-bg);
    color: var(--text-main);
}
.vc-kbd {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 1.4rem;
    padding: 0.0625rem 0.35rem;
    border-radius: var(--radius-inline, 4px);
    border: var(--border-w, 1px) solid var(--divider);
    background: var(--panel-surface);
    font-family: var(--font-mono);
    font-size: var(--text-2xs);
    color: var(--text-main);
}
</style>
