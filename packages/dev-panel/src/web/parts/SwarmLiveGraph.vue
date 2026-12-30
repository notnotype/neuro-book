<script setup lang="ts">
import {Button} from "@notnotype/nb-ui/components";
import {computed, nextTick, onBeforeUnmount, onMounted, ref, watch} from "vue";
import {
    computeGraphFocusSets,
    type PlacedGraphNode,
    type PlacedGraphSquad,
    type SwarmGraphEdge,
    type SwarmGraphLayout,
} from "../host/swarm-graph.js";

/**
 * S01 左→右四层活态蜂群树状裂变图谱画布（受控零件 state:local，耦合度 0）。
 * 行为与状态转移合同见并列同名 SwarmLiveGraph.md。
 */
const props = withDefaults(defineProps<{
    layout: SwarmGraphLayout;
    scopeKey: string;
    selectedId?: string | null;
    gateSpotlight?: boolean;
    retryingOrca?: boolean;
}>(), {
    selectedId: null,
    gateSpotlight: false,
    retryingOrca: false,
});

const emit = defineEmits<{
    select: [targetId: string | null];
    "toggle-squad-standby": [squadId: string];
    "toggle-squad-branches": [baseSquadId: string];
    "toggle-gate-spotlight": [];
    "retry-orca": [];
}>();

const ZOOM_MIN = 0.65;
const ZOOM_MAX = 1.30;

const viewportEl = ref<HTMLElement | null>(null);
const zoom = ref(1);
const userZoom = ref<number | null>(null);
const userMovedViewport = ref(false);
const panX = ref(16);
const panY = ref(16);
const isPanning = ref(false);
const isMovingViewport = ref(false);
const isSmoothCentering = ref(false);
const hoveredId = ref<string | null>(null);
const brokenThumbs = ref<Record<string, boolean>>({});
const hasFittedOnce = ref(false);

let settleWillChangeTimer: ReturnType<typeof setTimeout> | null = null;
let smoothCenterTimer: ReturnType<typeof setTimeout> | null = null;
let suppressHoverTimer: ReturnType<typeof setTimeout> | null = null;
let resizeObserver: ResizeObserver | null = null;
let suppressHoverUntilPointerMove = false;

function armHoverSuppression(): void {
    hoveredId.value = null;
    suppressHoverUntilPointerMove = true;
    if (suppressHoverTimer) clearTimeout(suppressHoverTimer);
    // N1：320ms 自动释放悬停抑制兜底，避免指针从画布外移入首张卡漏掉一次高亮
    suppressHoverTimer = setTimeout(() => {
        suppressHoverTimer = null;
        suppressHoverUntilPointerMove = false;
    }, 320);
}

function clampZoom(z: number): number {
    return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round(z * 100) / 100));
}

/** 按设备像素取整位移（design-language.md 坑 #94），消除 1.5x/2x 屏平移缩放后卡片文字发虚。 */
function snapToDpr(value: number): number {
    const dpr = typeof window !== "undefined" && window.devicePixelRatio > 0 ? window.devicePixelRatio : 1;
    return Math.round(value * dpr) / dpr;
}

function pulseMovingViewport(): void {
    isMovingViewport.value = true;
    if (settleWillChangeTimer) clearTimeout(settleWillChangeTimer);
    settleWillChangeTimer = setTimeout(() => {
        settleWillChangeTimer = null;
        isMovingViewport.value = false;
    }, 140);
}

function stopSmoothCentering(): void {
    isSmoothCentering.value = false;
    if (smoothCenterTimer) {
        clearTimeout(smoothCenterTimer);
        smoothCenterTimer = null;
    }
}

/** 读取 CSS 令牌 `--motion-move`（ms）用于居中过渡的安全兜底时长，不硬编码短于令牌的毫秒数。 */
function readMotionMoveMs(el: HTMLElement): number {
    if (typeof window === "undefined") return 340;
    const raw = window.getComputedStyle(el).getPropertyValue("--motion-move").trim();
    if (raw.endsWith("ms")) {
        const n = Number.parseFloat(raw);
        if (Number.isFinite(n) && n > 0) return Math.ceil(n) + 60;
    } else if (raw.endsWith("s")) {
        const n = Number.parseFloat(raw);
        if (Number.isFinite(n) && n > 0) return Math.ceil(n * 1000) + 60;
    }
    return 340;
}

function prefersReducedMotion(): boolean {
    return typeof window !== "undefined" && Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
}

function onWorldTransitionEnd(event: TransitionEvent): void {
    if (event.target !== event.currentTarget || event.propertyName !== "transform") return;
    stopSmoothCentering();
}

/** 自适应计算最佳缩放倍率并水平垂直居中（避开底部 36px 悬浮控制岛）。 */
function fitAndCenter(resetUserZoom = false): void {
    if (resetUserZoom) {
        userZoom.value = null;
        userMovedViewport.value = false;
        pendingRevealId = null;
        pendingCenterId = null;
    }
    stopSmoothCentering();
    const el = viewportEl.value;
    if (!el) return;
    const vw = el.clientWidth;
    const vh = el.clientHeight;
    if (vw <= 0 || vh <= 0) return;

    const padW = 28;
    const padH = 56;
    const fitZ = Math.min(1, (vw - padW) / Math.max(1, props.layout.worldW), (vh - padH) / Math.max(1, props.layout.worldH));
    const nextZoom = userZoom.value !== null ? userZoom.value : clampZoom(fitZ);
    zoom.value = nextZoom;
    panX.value = snapToDpr((vw - props.layout.worldW * nextZoom) / 2);
    panY.value = snapToDpr(Math.max(10, (vh - 36 - props.layout.worldH * nextZoom) / 2));
    hasFittedOnce.value = true;
}

/** 将指定节点或专家团丝滑居中至画布视口中央（用于点击顶部在动代理直达条定位）。 */
function centerTarget(targetId: string | null, animate = true): void {
    if (!targetId) return;
    const el = viewportEl.value;
    if (!el) return;
    const vw = el.clientWidth;
    const vh = el.clientHeight;
    if (vw <= 0 || vh <= 0) return;

    let box: {x: number; y: number; w: number; h: number} | undefined = props.layout.placedNodes.get(targetId);
    if (!box && targetId.startsWith("squad:")) {
        const sqId = targetId.slice(6);
        box = props.layout.placedSquads.find((s) => s.id === sqId);
    }
    if (!box) return;

    userMovedViewport.value = true;
    pendingCenterId = targetId;
    pendingRevealId = null;

    const nextZoom = Math.max(zoom.value, 0.92);
    if (nextZoom !== zoom.value) {
        zoom.value = clampZoom(nextZoom);
        userZoom.value = zoom.value;
    }
    const z = zoom.value;
    const targetPanX = snapToDpr(vw / 2 - (box.x + box.w / 2) * z);
    const targetPanY = snapToDpr(Math.max(24, (vh - 36) / 2 - (box.y + box.h / 2) * z));

    if (animate && !prefersReducedMotion()) {
        isSmoothCentering.value = true;
        if (smoothCenterTimer) clearTimeout(smoothCenterTimer);
        smoothCenterTimer = setTimeout(() => {
            smoothCenterTimer = null;
            isSmoothCentering.value = false;
        }, readMotionMoveMs(el));
    } else {
        stopSmoothCentering();
    }
    panX.value = targetPanX;
    panY.value = targetPanY;
}

/** 当选中节点或专家团落在可视区边缘之外时，微调平移将其纳入视野（不重置用户缩放倍率）。 */
function revealTarget(targetId: string | null): void {
    if (!targetId) return;
    const el = viewportEl.value;
    if (!el) return;
    const vw = el.clientWidth;
    const vh = el.clientHeight;
    if (vw <= 0 || vh <= 0) return;

    let box: {x: number; y: number; w: number; h: number} | undefined = props.layout.placedNodes.get(targetId);
    if (!box && targetId.startsWith("squad:")) {
        const sqId = targetId.slice(6);
        box = props.layout.placedSquads.find((s) => s.id === sqId);
    }
    if (!box) return;

    const z = zoom.value;
    const left = panX.value + box.x * z;
    const right = panX.value + (box.x + box.w) * z;
    const top = panY.value + box.y * z;
    const bottom = panY.value + (box.y + box.h) * z;

    const marginX = 32;
    const marginTop = 32;
    const marginBottom = 56;
    let nextX = panX.value;
    let nextY = panY.value;

    if (left < marginX) nextX += marginX - left;
    else if (right > vw - marginX) nextX -= right - (vw - marginX);

    if (top < marginTop) nextY += marginTop - top;
    else if (bottom > vh - marginBottom) nextY -= bottom - (vh - marginBottom);

    if (nextX !== panX.value || nextY !== panY.value) {
        panX.value = snapToDpr(nextX);
        panY.value = snapToDpr(nextY);
    }
}

function stepZoom(delta: number): void {
    const el = viewportEl.value;
    const vw = el?.clientWidth ?? 960;
    const vh = el?.clientHeight ?? 600;
    const cx = vw / 2;
    const cy = vh / 2;
    const prevZ = zoom.value;
    const nextZ = clampZoom(prevZ + delta);
    if (nextZ === prevZ) return;
    pulseMovingViewport();
    stopSmoothCentering();
    userZoom.value = nextZ;
    userMovedViewport.value = true;
    pendingRevealId = null;
    pendingCenterId = null;
    panX.value = snapToDpr(cx - ((cx - panX.value) / prevZ) * nextZ);
    panY.value = snapToDpr(cy - ((cy - panY.value) / prevZ) * nextZ);
    zoom.value = nextZ;
}

function resetTo100(): void {
    pulseMovingViewport();
    stopSmoothCentering();
    pendingRevealId = null;
    pendingCenterId = null;
    userZoom.value = 1;
    fitAndCenter(false);
    userMovedViewport.value = true;
}

let pendingRevealId: string | null = null;
let pendingCenterId: string | null = null;

// 仅在切换作用域（repo <-> work）时重置缩放居中；轮询数据刷新绝不重置 zoom / panX / panY！
watch(() => props.scopeKey, () => {
    armHoverSuppression();
    pendingRevealId = null;
    pendingCenterId = null;
    void nextTick(() => fitAndCenter(true));
});

// S1：用户尚未主动拖拽/缩放（userMovedViewport === false）时，异步蜂群详情或 Work 标题到位引起世界尺寸变化自动重新适配居中
watch([() => props.layout.worldW, () => props.layout.worldH], ([w, h], [prevW, prevH]) => {
    if (w === prevW && h === prevH) return;
    if (!userMovedViewport.value) {
        void nextTick(() => {
            fitAndCenter(false);
            if (props.selectedId) revealTarget(props.selectedId);
        });
    }
});

watch(() => props.selectedId, (nextId) => {
    armHoverSuppression();
    pendingRevealId = nextId ?? null;
    if (pendingCenterId && pendingCenterId !== nextId) {
        pendingCenterId = null;
    }
});

onMounted(() => {
    fitAndCenter(true);
    if (typeof ResizeObserver !== "undefined" && viewportEl.value) {
        resizeObserver = new ResizeObserver(() => {
            const el = viewportEl.value;
            if (!el || el.clientWidth <= 0 || el.clientHeight <= 0) return;
            armHoverSuppression();
            if (!hasFittedOnce.value) {
                fitAndCenter(true);
                if (props.selectedId) revealTarget(props.selectedId);
                return;
            }
            if (pendingCenterId && pendingCenterId === props.selectedId) {
                centerTarget(pendingCenterId, false);
                return;
            }
            // M1：userMovedViewport === false 时随容器可用宽度自适应居中，保证开窗后整图（含最右终站）不被遮挡；
            // userMovedViewport === true 时严禁重跑 fitAndCenter，保持用户当前 zoom 与 panY，仅在刚选中的目标被监视窗遮住时微调露出！
            if (!userMovedViewport.value) {
                fitAndCenter(false);
                if (props.selectedId) revealTarget(props.selectedId);
                return;
            }
            if (pendingRevealId && pendingRevealId === props.selectedId) {
                revealTarget(pendingRevealId);
            }
        });
        resizeObserver.observe(viewportEl.value);
    }
});

onBeforeUnmount(() => {
    resizeObserver?.disconnect();
    resizeObserver = null;
    if (settleWillChangeTimer) clearTimeout(settleWillChangeTimer);
    if (smoothCenterTimer) clearTimeout(smoothCenterTimer);
    if (suppressHoverTimer) clearTimeout(suppressHoverTimer);
});

/* ---------------- 双向因果路径高亮计算 ---------------- */
const activeFocusTarget = computed(() => hoveredId.value ?? props.selectedId ?? null);
const focusSets = computed(() =>
    computeGraphFocusSets(
        props.layout,
        activeFocusTarget.value,
        Boolean(props.gateSpotlight && !hoveredId.value),
    ),
);

function edgeFocusAttr(edge: SwarmGraphEdge): "near" | "far" | undefined {
    const f = focusSets.value;
    if (!f) return undefined;
    return f.nearEdges.has(edge.id) ? "near" : "far";
}

function squadFocusAttr(ps: PlacedGraphSquad): "self" | "near" | "far" | undefined {
    const f = focusSets.value;
    if (!f) return undefined;
    if (f.selfIds.has(`squad:${ps.id}`)) return "self";
    return f.nearSquads.has(ps.id) ? "near" : "far";
}

function nodeFocusAttr(box: PlacedGraphNode): "self" | "near" | "far" | undefined {
    const f = focusSets.value;
    if (!f) return undefined;
    if (f.selfIds.has(box.id)) return "self";
    return f.nearNodes.has(box.id) ? "near" : "far";
}

function setHover(id: string): void {
    if (suppressHoverUntilPointerMove) return;
    hoveredId.value = id;
}

// S7：键盘 Tab 聚焦节点或团头时同步点亮双向因果路径
function setFocusHover(id: string): void {
    hoveredId.value = id;
}

function clearHover(id: string): void {
    if (hoveredId.value === id) {
        hoveredId.value = null;
    }
}

function markThumbBroken(url: string | null): void {
    if (!url) return;
    brokenThumbs.value = {...brokenThumbs.value, [url]: true};
}

function hasValidThumb(box: PlacedGraphNode): boolean {
    const url = box.node.thumbUrl;
    return Boolean(url && !brokenThumbs.value[url]);
}

/* ---------------- 指针拖拽平移与滚轮缩放 ---------------- */
type DragSession = {
    pointerId: number;
    startX: number;
    startY: number;
    originPanX: number;
    originPanY: number;
    moved: boolean;
};
let dragSession: DragSession | null = null;

function onViewportPointerDown(event: PointerEvent): void {
    if (event.button !== 0) return;
    const target = event.target instanceof Element ? event.target : null;
    if (
        target?.closest(".graph-node")
        || target?.closest(".squad-frame__head")
        || target?.closest(".hud-island")
        || target?.closest(".offline-toast")
    ) {
        return;
    }
    dragSession = {
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        originPanX: panX.value,
        originPanY: panY.value,
        moved: false,
    };
    viewportEl.value?.setPointerCapture?.(event.pointerId);
}

function onViewportPointerMove(event: PointerEvent): void {
    if (suppressHoverUntilPointerMove) {
        suppressHoverUntilPointerMove = false;
        if (suppressHoverTimer) {
            clearTimeout(suppressHoverTimer);
            suppressHoverTimer = null;
        }
    }
    if (!dragSession || event.pointerId !== dragSession.pointerId) return;
    const dx = event.clientX - dragSession.startX;
    const dy = event.clientY - dragSession.startY;
    if (!dragSession.moved && Math.hypot(dx, dy) >= 4) {
        dragSession.moved = true;
        isPanning.value = true;
        isSmoothCentering.value = false;
        userMovedViewport.value = true;
        pendingRevealId = null;
        pendingCenterId = null;
    }
    if (dragSession.moved) {
        pulseMovingViewport();
        panX.value = snapToDpr(dragSession.originPanX + dx);
        panY.value = snapToDpr(dragSession.originPanY + dy);
    }
}

function onViewportPointerEnd(event: PointerEvent): void {
    if (!dragSession || event.pointerId !== dragSession.pointerId) return;
    const wasMoved = dragSession.moved;
    dragSession = null;
    isPanning.value = false;
    try {
        if (viewportEl.value?.hasPointerCapture?.(event.pointerId)) {
            viewportEl.value.releasePointerCapture(event.pointerId);
        }
    } catch {
        // 个别合成事件无活跃 capture，安全忽略
    }
    if (!wasMoved) {
        emit("select", null);
    }
}

function onViewportWheel(event: WheelEvent): void {
    event.preventDefault();
    const el = viewportEl.value;
    if (!el) return;
    pulseMovingViewport();
    isSmoothCentering.value = false;
    userMovedViewport.value = true;
    pendingRevealId = null;
    pendingCenterId = null;
    if (event.ctrlKey || event.metaKey) {
        const rect = el.getBoundingClientRect();
        const mx = event.clientX - rect.left;
        const my = event.clientY - rect.top;
        const prevZ = zoom.value;
        const nextZ = clampZoom(prevZ + (event.deltaY < 0 ? 0.08 : -0.08));
        if (nextZ !== prevZ) {
            userZoom.value = nextZ;
            panX.value = snapToDpr(mx - ((mx - panX.value) / prevZ) * nextZ);
            panY.value = snapToDpr(my - ((my - panY.value) / prevZ) * nextZ);
            zoom.value = nextZ;
        }
    } else {
        panX.value = snapToDpr(panX.value - event.deltaX);
        panY.value = snapToDpr(panY.value - event.deltaY);
    }
}

const zoomPercentLabel = computed(() => `${Math.round(zoom.value * 100)}%`);

function shouldShowShortBadge(box: PlacedGraphNode): boolean {
    const sb = box.node.shortBadge;
    if (!sb) return false;
    if (!box.node.runnerLabel) return true;
    return sb.toLowerCase() !== box.node.runnerLabel.toLowerCase()
        && !["antigravity", "agy", "claude", "codex", "omp", "gemini", "agent"].includes(sb.toLowerCase());
}

function onToggleCompletedSquad(ps: PlacedGraphSquad): void {
    const wasExpanded = ps.squad.expanded;
    const selectedInside = Boolean(props.selectedId && ps.memberIds.includes(props.selectedId));
    emit("toggle-squad-standby", ps.id);
    // N-S1：用户主动点击「收起 N 已完工」时，若当前选中节点属于该组，同步清掉选中态确保立即收起
    if (wasExpanded && selectedInside) {
        emit("select", null);
    }
}

defineExpose({
    fitAndCenter,
    revealTarget,
    centerTarget,
    stepZoom,
});
</script>

<template>
    <section
        ref="viewportEl"
        class="graph-viewport"
        :class="{'is-panning': isPanning}"
        aria-label="左向右活态树状蜂群编排图谱"
        data-testid="swarm-live-graph"
        @pointerdown="onViewportPointerDown"
        @pointermove="onViewportPointerMove"
        @pointerup="onViewportPointerEnd"
        @pointercancel="onViewportPointerEnd"
        @wheel="onViewportWheel"
    >
        <!-- Orca 断开态诚实顶部轻提示浮条（保留上次快照，本地 git 与评审板照常可点） -->
        <div
            v-if="!layout.orcaOnline"
            class="offline-toast"
            role="status"
            :title="layout.orcaError ?? '连不上 Orca'"
            data-testid="swarm-orca-offline-banner"
        >
            <span class="i-lucide-wifi-off size-3.5 shrink-0 text-[var(--status-warning)]" aria-hidden="true" />
            <span class="min-w-0 truncate">
                <strong>连不上 Orca（保留上次快照）</strong>
                <span class="hidden sm:inline">
                    · {{ layout.gitAvailable ? "本地 git 提交与待答评审板仍实时可用" : "待答评审板仍可查看，git 沿用上次快照" }}
                </span>
            </span>
            <Button
                size="xs"
                variant="secondary"
                icon-class="i-lucide-refresh-cw"
                :loading="retryingOrca"
                class="shrink-0 bg-[var(--bg-input)] shadow-[0_0_0_1px_var(--divider)]"
                data-testid="swarm-retry-orca-btn"
                @click.stop="emit('retry-orca')"
            >
                重连探测
            </Button>
        </div>

        <!-- 四层可平移与缩放世界坐标层 -->
        <div
            class="graph-world"
            :class="{'graph-world--centering': isSmoothCentering}"
            :data-has-focus="focusSets !== null ? 'true' : 'false'"
            :data-gate-spotlight="gateSpotlight && !hoveredId ? 'true' : 'false'"
            :style="{
                width: `${layout.worldW}px`,
                height: `${layout.worldH}px`,
                transform: `translate(${panX}px, ${panY}px) scale(${zoom})`,
                willChange: isMovingViewport ? 'transform' : 'auto',
            }"
            data-testid="swarm-graph-world"
            @transitionend="onWorldTransitionEnd"
        >
            <!-- 1) SVG 三次贝塞尔走廊连线层 -->
            <svg
                class="graph-svg"
                :width="layout.worldW"
                :height="layout.worldH"
                :viewBox="`0 0 ${layout.worldW} ${layout.worldH}`"
                aria-hidden="true"
            >
                <g
                    v-for="edge in layout.edges"
                    :key="edge.id"
                    class="swarm-edge"
                    :class="{
                        'swarm-edge--trunk': edge.trunk,
                        'swarm-edge--dashed': edge.dashed,
                    }"
                    :data-edge-id="edge.id"
                    :data-kind="edge.kind"
                    :data-focus="edgeFocusAttr(edge)"
                >
                    <path class="swarm-edge__base" :d="edge.path" />
                    <path v-if="edge.flow" class="swarm-edge__flow" :d="edge.path" />
                    <path v-if="edge.tip" class="swarm-edge__tip" :d="edge.tip" />
                </g>
            </svg>

            <!-- 2) 第 2 层：专家团宣纸分组容器 -->
            <div
                v-for="ps in layout.placedSquads"
                :key="ps.id"
                class="squad-frame"
                :class="{
                    'squad-frame--folded': ps.folded,
                    'squad-frame--standby-only': ps.standbyOnly,
                    'squad-frame--receded': ps.receded,
                    'squad-frame--active': ps.activeCount > 0,
                }"
                :data-squad-box="ps.id"
                :data-squad-active="ps.activeCount > 0 ? 'true' : 'false'"
                :data-squad-receded="ps.receded ? 'true' : 'false'"
                :data-focus="squadFocusAttr(ps)"
                :style="{
                    left: `${ps.x}px`,
                    top: `${ps.y}px`,
                    width: `${ps.w}px`,
                    height: `${ps.h}px`,
                }"
            >
                <div
                    class="squad-frame__head"
                    role="button"
                    tabindex="0"
                    :aria-label="`专家团：${ps.squad.name}`"
                    :aria-pressed="selectedId === `squad:${ps.id}`"
                    :data-select-squad="ps.id"
                    @click.stop="emit('select', `squad:${ps.id}`)"
                    @keydown.enter.prevent="emit('select', `squad:${ps.id}`)"
                    @keydown.space.prevent="emit('select', `squad:${ps.id}`)"
                    @pointerenter="setHover(`squad:${ps.id}`)"
                    @pointerleave="clearHover(`squad:${ps.id}`)"
                    @focus="setFocusHover(`squad:${ps.id}`)"
                    @blur="clearHover(`squad:${ps.id}`)"
                >
                    <div class="squad-frame__title-group">
                        <span v-if="ps.activeCount > 0" class="status-dot-wrap" aria-hidden="true">
                            <span class="status-halo" />
                            <span class="status-dot status-dot--running" />
                        </span>
                        <span class="squad-frame__name">{{ ps.squad.name }}</span>
                        <span class="work-tag">{{ ps.squad.workTag }}</span>
                        <span class="squad-frame__counts tabular">{{ ps.squad.summaryText }}</span>
                    </div>

                    <div class="flex shrink-0 items-center gap-1">
                        <button
                            v-if="!(ps.folded && ps.squad.foldedCompletedCount > 0) && (ps.squad.hiddenBranchCount > 0 || ps.squad.branchesExpanded)"
                            type="button"
                            class="standby-chip tabular"
                            :title="ps.squad.branchesExpanded ? '收起本团更多分支记录' : `展开本团其余 ${ps.squad.hiddenBranchCount} 条分支记录`"
                            :aria-expanded="ps.squad.branchesExpanded"
                            :data-toggle-squad-branches="ps.squad.baseId"
                            @click.stop="emit('toggle-squad-branches', ps.squad.baseId)"
                        >
                            <span>{{ ps.squad.branchesExpanded ? "收起更多分支" : `+${ps.squad.hiddenBranchCount} 条` }}</span>
                        </button>

                        <button
                            v-if="ps.squad.standbyCount > 0"
                            type="button"
                            class="standby-chip tabular"
                            :title="ps.squad.expanded ? '收起本团未开工计划节点' : '展开本团未开工计划节点'"
                            :aria-expanded="ps.squad.expanded"
                            :data-toggle-squad-standby="ps.id"
                            @click.stop="emit('toggle-squad-standby', ps.id)"
                        >
                            <span>{{ ps.squad.expanded ? `收起 ${ps.squad.standbyCount} 待命` : `+${ps.squad.standbyCount} 待命` }}</span>
                        </button>

                        <button
                            v-else-if="ps.squad.foldedCompletedCount > 0"
                            type="button"
                            class="standby-chip standby-chip--quiet tabular"
                            :title="ps.squad.expanded ? '收起本团已完工节点' : '展开本团已完工节点'"
                            :aria-expanded="ps.squad.expanded"
                            :data-toggle-squad-completed="ps.id"
                            @click.stop="onToggleCompletedSquad(ps)"
                        >
                            <span>{{ ps.squad.expanded ? `收起 ${ps.squad.foldedCompletedCount} 已完工` : `展开 ${ps.squad.foldedCompletedCount} 已完工` }}</span>
                        </button>
                    </div>
                </div>
            </div>

            <!-- 3) 第 1 / 3 / 4 层节点卡 -->
            <template v-for="box in layout.nodeList" :key="box.id">
                <!-- 3A. 第 1 层：NeuroBook Chief 总调度根卡（内部含子按钮芯片，外框用 role="button" 避免 button 嵌套） -->
                <div
                    v-if="box.node.kind === 'chief'"
                    class="graph-node chief-node"
                    role="button"
                    tabindex="0"
                    :data-node-id="box.id"
                    :data-tone="box.node.tone"
                    :data-focus="nodeFocusAttr(box)"
                    :aria-pressed="selectedId === box.id"
                    :style="{
                        left: `${box.x}px`,
                        top: `${box.y}px`,
                        width: `${box.w}px`,
                        height: `${box.h}px`,
                    }"
                    @click.stop="emit('select', box.id)"
                    @keydown.enter.prevent="emit('select', box.id)"
                    @keydown.space.prevent="emit('select', box.id)"
                    @pointerenter="setHover(box.id)"
                    @pointerleave="clearHover(box.id)"
                    @focus="setFocusHover(box.id)"
                    @blur="clearHover(box.id)"
                >
                    <div class="min-w-0">
                        <div class="node-head">
                            <span class="status-dot-wrap" aria-hidden="true">
                                <span v-if="box.node.tone === 'running'" class="status-halo" />
                                <span class="status-dot" :class="`status-dot--${box.node.tone}`" />
                            </span>
                            <span class="node-title font-serif-title text-[14.5px]">{{ box.node.title }}</span>
                            <span class="node-badge">{{ box.node.shortBadge ?? "总调度" }}</span>
                        </div>
                        <div class="mt-1.5 line-clamp-2 text-[11.5px] leading-[1.45] text-[var(--text-secondary)]">
                            {{ box.node.actionText }}
                        </div>
                        <div
                            class="tabular mt-1 truncate text-[11px] text-[var(--text-muted)]"
                            :title="box.node.footRightTitle ?? undefined"
                        >
                            {{ box.node.footRightText }}
                        </div>
                    </div>

                    <div
                        v-if="(box.node.chiefChips?.waitingCount ?? 0) > 0 || (box.node.chiefChips?.quietAgents.length ?? 0) > 0"
                        class="chief-chips"
                    >
                        <button
                            v-if="(box.node.chiefChips?.waitingCount ?? 0) > 0"
                            type="button"
                            class="mini-chip mini-chip--amber tabular"
                            :aria-pressed="gateSpotlight"
                            data-testid="swarm-chief-gate-chip"
                            @click.stop="emit('toggle-gate-spotlight')"
                        >
                            <span>等你拍板 ({{ box.node.chiefChips!.waitingCount }})</span>
                        </button>
                        <button
                            v-for="qa in box.node.chiefChips?.quietAgents ?? []"
                            :key="qa.nodeId"
                            type="button"
                            class="mini-chip mini-chip--quiet tabular"
                            title="点击定位长时间无新动作的静默会话"
                            @click.stop="emit('select', qa.nodeId)"
                        >
                            <span>{{ qa.label }}</span>
                        </button>
                    </div>
                </div>

                <!-- 3B. 第 3 层：已交稿带 2× 真实缩略图的成果卡（破图或无图自动退化为干净文本卡，零空图框） -->
                <button
                    v-else-if="box.node.kind === 'delivered' && hasValidThumb(box)"
                    type="button"
                    class="graph-node"
                    :data-node-id="box.id"
                    data-tone="delivered"
                    :data-focus="nodeFocusAttr(box)"
                    :aria-pressed="selectedId === box.id"
                    :style="{
                        left: `${box.x}px`,
                        top: `${box.y}px`,
                        width: `${box.w}px`,
                        height: `${box.h}px`,
                    }"
                    @click.stop="emit('select', box.id)"
                    @pointerenter="setHover(box.id)"
                    @pointerleave="clearHover(box.id)"
                    @focus="setFocusHover(box.id)"
                    @blur="clearHover(box.id)"
                >
                    <div class="delivered-card-body">
                        <div class="delivered-info">
                            <div class="min-w-0">
                                <div class="node-head">
                                    <span class="status-dot-wrap" aria-hidden="true">
                                        <span class="status-dot status-dot--delivered" />
                                    </span>
                                    <span class="node-title">{{ box.node.title }}</span>
                                </div>
                                <div class="node-action mt-1">{{ box.node.actionText }}</div>
                            </div>
                            <div class="node-foot tabular">
                                <span class="truncate font-mono text-[10.5px]">{{ box.node.footLeftText }}</span>
                                <span class="shrink-0 font-medium text-[var(--status-info)]">{{ box.node.footRightText }}</span>
                            </div>
                        </div>

                        <div class="delivered-thumb-frame">
                            <img
                                :src="box.node.thumbUrl!"
                                :alt="`${box.node.title} 2× 实拍预览`"
                                loading="lazy"
                                @error="markThumbBroken(box.node.thumbUrl)"
                            />
                            <span v-if="box.node.shotCountLabel" class="thumb-2x-pill tabular">
                                {{ box.node.shotCountLabel }}
                            </span>
                        </div>
                    </div>
                </button>

                <!-- 3C. 第 4 层：独立验收与合入 master 终站卡 -->
                <button
                    v-else-if="box.node.kind === 'terminal'"
                    type="button"
                    class="graph-node terminal-node"
                    :data-node-id="box.id"
                    :data-tone="box.node.tone"
                    :data-focus="nodeFocusAttr(box)"
                    :aria-pressed="selectedId === box.id"
                    :style="{
                        left: `${box.x}px`,
                        top: `${box.y}px`,
                        width: `${box.w}px`,
                        height: `${box.h}px`,
                    }"
                    @click.stop="emit('select', box.id)"
                    @pointerenter="setHover(box.id)"
                    @pointerleave="clearHover(box.id)"
                    @focus="setFocusHover(box.id)"
                    @blur="clearHover(box.id)"
                >
                    <div class="min-w-0">
                        <div class="node-head">
                            <span
                                :class="
                                    box.node.terminalIcon === 'shield-check'
                                        ? 'i-lucide-shield-check text-[var(--status-info)]'
                                        : 'i-lucide-git-merge text-[var(--status-success)]'
                                "
                                class="size-[15px] shrink-0"
                                aria-hidden="true"
                            />
                            <span class="node-title font-serif-title text-[13.5px]">{{ box.node.title }}</span>
                        </div>
                        <div class="mt-1.5 line-clamp-2 text-[11.5px] leading-[1.42] text-[var(--text-secondary)]">
                            {{ box.node.actionText }}
                        </div>
                    </div>
                    <div class="node-foot tabular">
                        <span class="truncate" :title="box.node.footRightTitle ?? undefined">{{ box.node.footRightText }}</span>
                    </div>
                </button>

                <!-- 3D. 第 3 层：实时在跑会话 / 静默提醒 / 等你拍板 / 已合入 / 待命计划节点 -->
                <button
                    v-else
                    type="button"
                    class="graph-node"
                    :data-node-id="box.id"
                    :data-tone="box.node.tone"
                    :data-live-working="box.node.kind === 'worker' && box.node.tone === 'running' ? 'true' : undefined"
                    :data-focus="nodeFocusAttr(box)"
                    :aria-pressed="selectedId === box.id"
                    :style="{
                        left: `${box.x}px`,
                        top: `${box.y}px`,
                        width: `${box.w}px`,
                        height: `${box.h}px`,
                    }"
                    @click.stop="emit('select', box.id)"
                    @pointerenter="setHover(box.id)"
                    @pointerleave="clearHover(box.id)"
                    @focus="setFocusHover(box.id)"
                    @blur="clearHover(box.id)"
                >
                    <div class="node-head node-head--top">
                        <span class="status-dot-wrap mt-[3px]" aria-hidden="true">
                            <span v-if="box.node.kind === 'gate'" class="status-diamond" />
                            <template v-else>
                                <span v-if="box.node.tone === 'running'" class="status-halo" />
                                <span class="status-dot" :class="`status-dot--${box.node.tone}`" />
                            </template>
                        </span>
                        <span class="node-title node-title--wrap" :title="box.node.title">{{ box.node.title }}</span>
                        <div class="node-badges">
                            <span
                                v-if="box.node.runnerLabel"
                                class="node-badge node-badge--runner"
                                :class="box.node.tone === 'quiet' ? 'node-badge--runner-quiet' : ''"
                                data-testid="node-runner-badge"
                            >
                                {{ box.node.runnerLabel }}
                            </span>
                            <span v-else-if="box.node.kind === 'gate'" class="node-badge node-badge--seal">拍板</span>
                            <span v-if="shouldShowShortBadge(box)" class="node-badge font-mono">{{ box.node.shortBadge }}</span>
                        </div>
                    </div>

                    <div
                        class="node-action"
                        :class="{
                            'node-action--warn': box.node.warnAction,
                            'node-action--live': box.node.tone === 'running' && !box.node.warnAction,
                        }"
                        :title="box.node.actionText"
                    >
                        {{ box.node.actionText }}
                    </div>

                    <div class="node-foot tabular">
                        <span v-if="box.node.kind === 'gate'" class="truncate font-medium text-[var(--status-warning)]">
                            {{ box.node.footLeftText }}
                        </span>
                        <span v-else-if="box.node.diffCounts" class="truncate">
                            {{ box.node.diffCounts.files }} 文件
                            <span class="diff-plus">+{{ box.node.diffCounts.added }}</span>
                            <span class="diff-minus">-{{ box.node.diffCounts.removed }}</span>
                        </span>
                        <span v-else class="truncate font-mono text-[10.5px]" :title="box.node.footLeftText">
                            {{ box.node.footLeftText }}
                        </span>
                        <span class="shrink-0" :class="box.node.tone === 'running' ? 'node-foot__live' : ''">
                            {{ box.node.footRightText }}
                        </span>
                    </div>
                </button>
            </template>
        </div>

        <!-- 画布底部悬浮图例与 65%–130% 缩放复位控制岛 -->
        <div class="canvas-hud-bottom">
            <div class="hud-island hud-legend" aria-hidden="true">
                <span class="legend-item">
                    <span class="status-dot status-dot--running" />
                    <span>实时在跑</span>
                </span>
                <span class="legend-item">
                    <span class="legend-line legend-line--dashed" />
                    <span>独立工作树在跑</span>
                </span>
                <span class="legend-item">
                    <span class="status-diamond" />
                    <span>等你拍板</span>
                </span>
                <span class="legend-item">
                    <span class="status-dot status-dot--delivered" />
                    <span>已交稿 2× 实拍</span>
                </span>
                <span class="legend-item legend-item--hint">
                    <span><span class="font-mono">↑/↓</span> 切换节点 · 拖拽平移</span>
                </span>
            </div>

            <div class="hud-island ml-auto" role="group" aria-label="画布缩放与复位">
                <button
                    type="button"
                    class="ctrl-btn"
                    title="缩小画布（最低 65%）"
                    aria-label="缩小画布"
                    :disabled="zoom <= ZOOM_MIN + 0.001"
                    data-testid="swarm-graph-zoom-out"
                    @click.stop="stepZoom(-0.10)"
                >
                    <span class="i-lucide-minus size-3.5" aria-hidden="true" />
                </button>
                <button
                    type="button"
                    class="ctrl-btn min-w-[46px] tabular"
                    title="重置为 100% 视野"
                    aria-label="重置为 100% 缩放"
                    data-testid="swarm-graph-zoom-pct"
                    @click.stop="resetTo100"
                >
                    {{ zoomPercentLabel }}
                </button>
                <button
                    type="button"
                    class="ctrl-btn"
                    title="放大画布（最高 130%）"
                    aria-label="放大画布"
                    :disabled="zoom >= ZOOM_MAX - 0.001"
                    data-testid="swarm-graph-zoom-in"
                    @click.stop="stepZoom(0.10)"
                >
                    <span class="i-lucide-plus size-3.5" aria-hidden="true" />
                </button>
                <span class="hud-sep" aria-hidden="true" />
                <button
                    type="button"
                    class="ctrl-btn px-2"
                    title="自适应居中复位整张画布"
                    data-testid="swarm-graph-zoom-fit"
                    @click.stop="fitAndCenter(true)"
                >
                    <span class="i-lucide-locate-fixed size-3.5" aria-hidden="true" />
                    <span>复位</span>
                </button>
            </div>
        </div>
    </section>
</template>

<style scoped>
.font-serif-title {
    font-family: var(--font-display);
}
.tabular {
    font-variant-numeric: tabular-nums;
}

/* 18px 宣纸点阵大画布（100% 消费 nbook L1 语义令牌，overflow: clip 防焦点滚偏画布） */
.graph-viewport {
    --graph-border-strong: color-mix(in srgb, var(--text-main) 17%, transparent);
    --graph-card-shadow:
        0 1px 2px color-mix(in srgb, var(--shadow-color) 8%, transparent),
        0 4px 12px -2px color-mix(in srgb, var(--shadow-color) 6%, transparent);
    --graph-elevated-shadow:
        0 0 0 1px color-mix(in srgb, var(--text-main) 8%, transparent),
        0 10px 28px -6px color-mix(in srgb, var(--shadow-color) 13%, transparent),
        0 2px 6px -1px color-mix(in srgb, var(--shadow-color) 7%, transparent);

    flex: 1 1 0%;
    min-width: 0;
    height: 100%;
    position: relative;
    overflow: clip;
    container: graph-canvas / inline-size;
    background-color: color-mix(in srgb, var(--bg-subtle) 42%, var(--bg-panel));
    background-image: radial-gradient(color-mix(in srgb, var(--text-main) 13%, transparent) 1px, transparent 1px);
    background-size: 18px 18px;
    cursor: grab;
    user-select: none;
    touch-action: none;
}

:root[data-nb-appearance="dark"] .graph-viewport {
    --graph-border-strong: color-mix(in srgb, var(--text-main) 18%, transparent);
    --graph-card-shadow:
        0 1px 3px color-mix(in srgb, var(--shadow-color) 36%, transparent),
        0 6px 14px -3px color-mix(in srgb, var(--shadow-color) 30%, transparent);
    --graph-elevated-shadow:
        0 0 0 1px color-mix(in srgb, var(--text-main) 11%, transparent),
        0 14px 34px -6px color-mix(in srgb, var(--shadow-color) 52%, transparent),
        0 3px 8px -2px color-mix(in srgb, var(--shadow-color) 36%, transparent);
}

.graph-viewport.is-panning {
    cursor: grabbing;
}

/* 断开态诚实顶部轻提示浮条 */
.offline-toast {
    position: absolute;
    top: 12px;
    left: 14px;
    right: 14px;
    max-width: max-content;
    z-index: 12;
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 5px 10px;
    border-radius: calc(var(--radius-control) + 2px);
    background-color: color-mix(in srgb, var(--bg-panel) 94%, var(--status-warning));
    box-shadow:
        0 0 0 1px color-mix(in srgb, var(--status-warning) 36%, transparent),
        0 4px 14px color-mix(in srgb, var(--shadow-color) 10%, transparent);
    font-size: var(--text-xs);
    color: var(--text-main);
}

/* 世界坐标变换层 */
.graph-world {
    position: absolute;
    top: 0;
    left: 0;
    transform-origin: 0 0;
}
.graph-world--centering {
    transition: transform var(--motion-move) var(--ease-layout);
}

.graph-svg {
    position: absolute;
    top: 0;
    left: 0;
    overflow: visible;
    pointer-events: none;
}

/* SVG 三次贝塞尔曲线与活态流光 */
.swarm-edge {
    --edge-color: color-mix(in srgb, var(--text-main) 24%, var(--bg-panel));
    transition: opacity var(--motion-base) var(--ease-layout);
}
.swarm-edge[data-kind="live"] {
    --edge-color: color-mix(in srgb, var(--status-success) 74%, var(--bg-panel));
}
.swarm-edge[data-kind="untracked"] {
    --edge-color: color-mix(in srgb, var(--status-success) 68%, var(--bg-panel));
}
.swarm-edge[data-kind="delivered"] {
    --edge-color: color-mix(in srgb, var(--status-info) 58%, var(--bg-panel));
}
.swarm-edge[data-kind="merged"] {
    --edge-color: color-mix(in srgb, var(--status-success) 42%, var(--bg-panel));
}
.swarm-edge[data-kind="gate"] {
    --edge-color: color-mix(in srgb, var(--status-warning) 62%, var(--bg-panel));
}
.swarm-edge[data-kind="standby"] {
    --edge-color: color-mix(in srgb, var(--text-main) 16%, var(--bg-panel));
}

.swarm-edge__base {
    fill: none;
    stroke: var(--edge-color);
    stroke-width: 1.5;
    stroke-linecap: round;
    transition:
        stroke var(--motion-base) var(--ease-layout),
        stroke-width var(--motion-base) var(--ease-layout);
}
.swarm-edge--trunk .swarm-edge__base {
    stroke-width: 1.9;
}
.swarm-edge[data-kind="live"] .swarm-edge__base,
.swarm-edge[data-kind="untracked"] .swarm-edge__base {
    stroke-width: 2.2;
}
.swarm-edge--trunk[data-kind="live"] .swarm-edge__base,
.swarm-edge--trunk[data-kind="untracked"] .swarm-edge__base {
    stroke-width: 2.6;
}
.swarm-edge--dashed .swarm-edge__base {
    stroke-dasharray: 5 4;
}
.swarm-edge__tip {
    fill: var(--edge-color);
    transition: fill var(--motion-base) var(--ease-layout);
}

.swarm-edge__flow {
    fill: none;
    stroke: var(--status-success);
    stroke-width: 2.8;
    stroke-linecap: round;
    stroke-dasharray: 9 30;
    opacity: 0.9;
    animation: swarm-flow 2.1s linear infinite;
}

@keyframes swarm-flow {
    from { stroke-dashoffset: 82; }
    to { stroke-dashoffset: 0; }
}

/* 双向因果路径高亮与无关项柔淡 */
.graph-world[data-has-focus="true"] .swarm-edge[data-focus="far"] {
    opacity: 0.22;
}
.graph-world[data-has-focus="true"] .swarm-edge[data-focus="near"] {
    opacity: 1;
}
.graph-world[data-has-focus="true"] .swarm-edge[data-focus="near"] .swarm-edge__base {
    stroke: var(--accent-main);
    stroke-width: 2.35;
}
.graph-world[data-has-focus="true"] .swarm-edge[data-focus="near"][data-kind="gate"] .swarm-edge__base,
.graph-world[data-gate-spotlight="true"] .swarm-edge[data-focus="near"] .swarm-edge__base {
    stroke: var(--status-warning);
    stroke-width: 2.4;
}
.graph-world[data-has-focus="true"] .swarm-edge[data-focus="near"] .swarm-edge__tip {
    fill: var(--accent-main);
}
.graph-world[data-gate-spotlight="true"] .swarm-edge[data-focus="near"] .swarm-edge__tip {
    fill: var(--status-warning);
}
.graph-world[data-has-focus="true"] .graph-node[data-focus="far"],
.graph-world[data-has-focus="true"] .squad-frame[data-focus="far"] {
    opacity: 0.38;
}

/* 第 2 层：专家团宣纸分组容器 */
.squad-frame {
    position: absolute;
    border-radius: var(--radius-dialog);
    background-color: color-mix(in srgb, var(--bg-subtle) 64%, var(--bg-panel));
    border: 1px solid color-mix(in srgb, var(--text-main) 11%, transparent);
    transition:
        opacity var(--motion-base) var(--ease-layout),
        border-color var(--motion-base) var(--ease-layout),
        box-shadow var(--motion-base) var(--ease-layout);
}
.squad-frame--standby-only {
    background-color: color-mix(in srgb, var(--bg-subtle) 36%, transparent);
    border-style: dashed;
    border-color: color-mix(in srgb, var(--text-main) 14%, transparent);
}
.squad-frame--active {
    background-color: color-mix(in srgb, var(--status-success) 4%, var(--bg-subtle));
    border-color: color-mix(in srgb, var(--status-success) 34%, var(--divider));
    box-shadow: 0 2px 10px -4px color-mix(in srgb, var(--status-success) 14%, transparent);
}
.squad-frame--receded {
    background-color: color-mix(in srgb, var(--bg-subtle) 42%, transparent);
    border-color: color-mix(in srgb, var(--text-main) 9%, transparent);
}
.squad-frame--receded .squad-frame__name {
    color: var(--text-secondary);
    font-weight: 500;
}
.squad-frame--receded .work-tag {
    opacity: 0.8;
}
.squad-frame[data-focus="near"],
.squad-frame[data-focus="self"] {
    border-color: color-mix(in srgb, var(--accent-main) 48%, var(--divider));
    box-shadow: 0 0 0 1px color-mix(in srgb, var(--accent-main) 18%, transparent);
}

.squad-frame__head {
    height: 36px;
    padding: 0 12px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    cursor: pointer;
    border-radius: calc(var(--radius-dialog) - 1px) calc(var(--radius-dialog) - 1px) 0 0;
    transition: background-color var(--motion-fast) var(--ease-layout);
}
.squad-frame--folded .squad-frame__head {
    height: 100%;
    border-radius: calc(var(--radius-dialog) - 1px);
}
.squad-frame__head:hover {
    background-color: color-mix(in srgb, var(--bg-hover) 45%, transparent);
}

.squad-frame__title-group {
    display: flex;
    align-items: center;
    gap: 7px;
    min-width: 0;
}
.squad-frame__name {
    font-size: 12.5px;
    font-weight: 600;
    color: var(--text-main);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}
.work-tag {
    padding: 1px 6px;
    border-radius: calc(var(--radius-control) - 2px);
    font-size: 11px;
    font-family: var(--font-mono);
    font-variant-numeric: tabular-nums;
    background-color: color-mix(in srgb, var(--text-main) 7%, transparent);
    color: var(--text-secondary);
    white-space: nowrap;
    flex-shrink: 0;
}
.squad-frame__counts {
    font-size: 11.5px;
    color: var(--text-muted);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.standby-chip {
    height: 24px;
    padding: 0 8px;
    border-radius: var(--radius-pill);
    border: 1px dashed color-mix(in srgb, var(--accent-main) 38%, var(--graph-border-strong));
    background-color: var(--bg-panel);
    color: var(--accent-main);
    font-size: 11px;
    font-weight: 500;
    display: inline-flex;
    align-items: center;
    gap: 4px;
    cursor: pointer;
    white-space: nowrap;
    flex-shrink: 0;
    transition:
        background-color var(--motion-fast) var(--ease-layout),
        border-color var(--motion-fast) var(--ease-layout);
}
.standby-chip:hover {
    background-color: var(--accent-bg);
    border-style: solid;
}
.standby-chip--quiet {
    border-style: solid;
    border-color: var(--divider);
    color: var(--text-secondary);
}
.standby-chip--quiet:hover {
    color: var(--text-main);
    border-color: var(--graph-border-strong);
    background-color: var(--bg-hover);
}

/* 节点卡通用底座（零 border-left 粗色条，靠宣纸底色、状态点、字阶与细腻描边分层） */
.graph-node {
    position: absolute;
    border-radius: var(--radius-button-lg);
    background-color: var(--bg-panel);
    border: 1px solid var(--graph-border-strong);
    box-shadow: var(--graph-card-shadow);
    padding: 9px 11px;
    cursor: pointer;
    text-align: left;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    color: var(--text-main);
    transition:
        opacity var(--motion-base) var(--ease-layout),
        border-color var(--motion-fast) var(--ease-layout),
        box-shadow var(--motion-fast) var(--ease-layout);
}
.graph-node:hover {
    border-color: color-mix(in srgb, var(--text-main) 32%, transparent);
}
.graph-node[data-tone="running"] {
    background-color: var(--bg-panel);
    border-color: color-mix(in srgb, var(--status-success) 64%, var(--graph-border-strong));
    box-shadow:
        0 0 0 0.5px color-mix(in srgb, var(--status-success) 48%, transparent),
        0 5px 16px -3px color-mix(in srgb, var(--status-success) 18%, transparent),
        var(--graph-card-shadow);
}
:root[data-nb-appearance="dark"] .graph-node[data-tone="running"] {
    background-color: color-mix(in srgb, var(--bg-panel) 84%, var(--text-main) 6%);
    border-color: color-mix(in srgb, var(--status-success) 68%, var(--graph-border-strong));
    box-shadow:
        0 0 0 0.5px color-mix(in srgb, var(--status-success) 46%, transparent),
        0 6px 20px -4px color-mix(in srgb, var(--shadow-color) 52%, transparent),
        var(--graph-card-shadow);
}
.graph-node[data-tone="quiet"] {
    border-color: color-mix(in srgb, var(--status-warning) 44%, var(--graph-border-strong));
}
.graph-node[data-tone="gate"] {
    background-color: color-mix(in srgb, var(--status-warning) 4%, var(--bg-panel));
    border-color: color-mix(in srgb, var(--status-warning) 52%, var(--graph-border-strong));
    box-shadow:
        0 0 0 2px color-mix(in srgb, var(--status-warning) 9%, transparent),
        var(--graph-card-shadow);
}
.graph-node[data-tone="delivered"] {
    border-color: color-mix(in srgb, var(--status-info) 40%, var(--graph-border-strong));
}
.graph-node[data-tone="merged"] {
    background-color: color-mix(in srgb, var(--status-success) 3%, var(--bg-panel));
    border-color: color-mix(in srgb, var(--status-success) 34%, var(--graph-border-strong));
}
.graph-node[data-tone="standby"] {
    background-color: color-mix(in srgb, var(--bg-panel) 58%, transparent);
    border-style: dashed;
    border-color: color-mix(in srgb, var(--text-main) 20%, transparent);
    box-shadow: none;
}
.graph-node[data-tone="snapshot"] {
    border-style: dashed;
    border-color: color-mix(in srgb, var(--text-muted) 36%, transparent);
}

.graph-node[aria-pressed="true"],
.graph-node[data-focus="self"] {
    border-color: var(--accent-main);
    box-shadow:
        0 0 0 1.5px var(--accent-main),
        var(--graph-card-shadow);
}
.graph-node[data-tone="gate"][aria-pressed="true"],
.graph-world[data-gate-spotlight="true"] .graph-node[data-tone="gate"] {
    border-color: var(--status-warning);
    box-shadow:
        0 0 0 1.5px var(--status-warning),
        0 4px 16px color-mix(in srgb, var(--status-warning) 18%, transparent);
}

/* 第 1 层：NeuroBook Chief 调度中枢根卡 */
.chief-node {
    border-radius: var(--radius-panel);
    padding: 12px 13px;
    background-color: var(--bg-panel);
    border: 1px solid color-mix(in srgb, var(--accent-main) 36%, var(--graph-border-strong));
    box-shadow: var(--graph-elevated-shadow);
}
.chief-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 5px;
    margin-top: 7px;
    padding-top: 7px;
    box-shadow: inset 0 1px 0 0 var(--divider);
}
.mini-chip {
    height: 24px;
    padding: 0 8px;
    border-radius: var(--radius-control);
    border: 0;
    font-size: 11.5px;
    font-weight: 500;
    display: inline-flex;
    align-items: center;
    gap: 4px;
    cursor: pointer;
    white-space: nowrap;
    transition:
        background-color var(--motion-fast) var(--ease-layout),
        box-shadow var(--motion-fast) var(--ease-layout),
        color var(--motion-fast) var(--ease-layout);
}
.mini-chip--amber {
    background-color: color-mix(in srgb, var(--status-warning) 13%, transparent);
    color: color-mix(in srgb, var(--status-warning) 88%, var(--text-main));
}
.mini-chip--amber:hover,
.mini-chip--amber[aria-pressed="true"] {
    background-color: color-mix(in srgb, var(--status-warning) 22%, transparent);
    box-shadow: 0 0 0 1px color-mix(in srgb, var(--status-warning) 45%, transparent);
}
.mini-chip--quiet {
    background-color: color-mix(in srgb, var(--text-main) 7%, transparent);
    color: var(--text-secondary);
}
.mini-chip--quiet:hover {
    background-color: var(--bg-hover);
    color: var(--text-main);
}

/* 第 4 层：终站卡 */
.terminal-node {
    border-radius: var(--radius-panel);
    padding: 11px 13px;
    background-color: color-mix(in srgb, var(--bg-panel) 92%, var(--bg-subtle));
    box-shadow: var(--graph-elevated-shadow);
}

/* 状态圆点、呼吸光晕与拍板菱形 */
.status-dot-wrap {
    position: relative;
    width: 10px;
    height: 10px;
    flex-shrink: 0;
    display: inline-flex;
    align-items: center;
    justify-content: center;
}
.status-dot {
    width: 7px;
    height: 7px;
    border-radius: var(--radius-pill);
    background-color: var(--text-muted);
    display: inline-block;
}
.status-dot--running {
    background-color: var(--status-success);
}
.status-halo {
    position: absolute;
    inset: 1px;
    border-radius: var(--radius-pill);
    background-color: var(--status-success);
    opacity: 0;
    animation: dot-breathe 2.1s var(--ease-loop) infinite;
}
@keyframes dot-breathe {
    0% { opacity: 0.48; transform: scale(1); }
    75%, 100% { opacity: 0; transform: scale(2.5); }
}
.status-dot--quiet {
    background-color: var(--status-warning);
}
.status-dot--delivered {
    background-color: var(--status-info);
}
.status-dot--merged {
    background-color: var(--status-success);
}
.status-dot--standby,
.status-dot--snapshot {
    background-color: transparent;
    border: 1.5px solid var(--text-muted);
}
.status-diamond {
    width: 7px;
    height: 7px;
    background-color: var(--status-warning);
    transform: rotate(45deg);
    border-radius: 1.5px;
    display: inline-block;
    flex-shrink: 0;
}

/* 节点内部排版 */
.node-head {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
}
.node-head--top {
    align-items: flex-start;
}
.node-title {
    font-size: 13px;
    font-weight: 600;
    color: var(--text-main);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    flex: 1 1 0%;
    min-width: 0;
}
.node-title--wrap {
    white-space: normal;
    line-height: 1.35;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
}
.node-badges {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    flex-shrink: 0;
}
.graph-node[data-tone="standby"] .node-title {
    color: var(--text-secondary);
    font-weight: 500;
}
.node-badge {
    font-size: 10.5px;
    padding: 1px 5px;
    border-radius: calc(var(--radius-control) - 3px);
    background-color: color-mix(in srgb, var(--text-main) 6%, transparent);
    color: var(--text-muted);
    white-space: nowrap;
    flex-shrink: 0;
}
.node-badge--runner {
    background-color: color-mix(in srgb, var(--status-success) 12%, transparent);
    color: color-mix(in srgb, var(--status-success) 88%, var(--text-main));
    font-weight: 500;
}
.node-badge--runner-quiet {
    background-color: color-mix(in srgb, var(--status-warning) 13%, transparent);
    color: color-mix(in srgb, var(--status-warning) 88%, var(--text-main));
}
.node-badge--seal {
    font-family: var(--font-emphasis);
    font-style: normal;
    font-size: 11px;
    padding: 0 5px;
    color: color-mix(in srgb, var(--status-warning) 88%, var(--text-main));
    background-color: color-mix(in srgb, var(--status-warning) 12%, transparent);
    border: 1px solid color-mix(in srgb, var(--status-warning) 35%, transparent);
}
.node-action {
    font-size: 12px;
    color: var(--text-secondary);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    margin-top: 2px;
}
.node-action--live {
    color: var(--text-main);
    font-weight: 500;
}
.node-action--warn {
    color: color-mix(in srgb, var(--status-warning) 88%, var(--text-main));
    font-weight: 500;
}
.node-foot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    font-size: 11px;
    color: var(--text-muted);
    margin-top: 3px;
}
.node-foot__live {
    color: color-mix(in srgb, var(--status-success) 82%, var(--text-secondary));
    font-weight: 500;
}
.diff-plus {
    color: var(--status-success);
}
.diff-minus {
    color: var(--status-danger);
}

/* 已交稿 2× 实拍微缩预览卡 */
.delivered-card-body {
    display: flex;
    align-items: stretch;
    justify-content: space-between;
    gap: 10px;
    height: 100%;
}
.delivered-info {
    flex: 1 1 0%;
    min-width: 0;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
}
.delivered-thumb-frame {
    width: 104px;
    height: 76px;
    flex-shrink: 0;
    align-self: center;
    border-radius: var(--radius-control);
    overflow: hidden;
    border: 1px solid var(--graph-border-strong);
    background-color: var(--bg-subtle);
    position: relative;
    pointer-events: none;
}
.delivered-thumb-frame img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    object-position: left top;
    display: block;
}
.thumb-2x-pill {
    position: absolute;
    right: 4px;
    bottom: 4px;
    padding: 0 5px;
    height: 16px;
    line-height: 16px;
    border-radius: calc(var(--radius-control) - 3px);
    font-size: 10px;
    font-weight: 600;
    background-color: color-mix(in srgb, var(--bg-panel) 90%, transparent);
    color: var(--text-main);
    box-shadow: 0 1px 3px color-mix(in srgb, var(--shadow-color) 18%, transparent);
}

/* 底部极简悬浮图例与缩放控制胶囊 */
.canvas-hud-bottom {
    position: absolute;
    bottom: 12px;
    left: 14px;
    right: 14px;
    z-index: 10;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    pointer-events: none;
}
.hud-island {
    pointer-events: auto;
    flex-shrink: 0;
    display: inline-flex;
    align-items: center;
    gap: 3px;
    padding: 4px 6px;
    border-radius: calc(var(--radius-control) + 2px);
    background-color: color-mix(in srgb, var(--bg-panel) 88%, transparent);
    backdrop-filter: var(--overlay-blur);
    box-shadow:
        0 0 0 1px var(--divider),
        0 3px 10px color-mix(in srgb, var(--shadow-color) 8%, transparent);
}
.hud-legend {
    flex-shrink: 1;
    min-width: 0;
    overflow: hidden;
    gap: 12px;
    padding: 5px 11px;
    font-size: 11.5px;
    color: var(--text-muted);
}
.legend-item {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    white-space: nowrap;
}
.legend-line {
    width: 16px;
    height: 2px;
    border-radius: 2px;
    background-color: var(--accent-main);
    display: inline-block;
}
.legend-line--dashed {
    background: repeating-linear-gradient(90deg, var(--status-success) 0 4px, transparent 4px 7px);
}
.hud-sep {
    width: 1px;
    height: 14px;
    background-color: var(--divider);
    flex-shrink: 0;
}
.ctrl-btn {
    min-width: 26px;
    height: 24px;
    padding: 0 6px;
    border-radius: calc(var(--radius-control) - 1px);
    border: 0;
    background-color: transparent;
    color: var(--text-secondary);
    font-size: var(--text-xs);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 4px;
    cursor: pointer;
    transition:
        background-color var(--motion-fast) var(--ease-layout),
        color var(--motion-fast) var(--ease-layout);
}
.ctrl-btn:hover:not(:disabled) {
    background-color: var(--bg-hover);
    color: var(--text-main);
}
.ctrl-btn:disabled {
    opacity: 0.38;
    cursor: not-allowed;
}

@container graph-canvas (max-width: 820px) {
    .legend-item--hint {
        display: none;
    }
}
@container graph-canvas (max-width: 640px) {
    .hud-legend {
        display: none;
    }
}

@media (prefers-reduced-transparency: reduce), (prefers-contrast: more) {
    .hud-island {
        background-color: var(--bg-panel);
        backdrop-filter: none;
    }
}

@media (prefers-reduced-motion: reduce) {
    .swarm-edge__flow,
    .status-halo {
        animation: none;
    }
    .swarm-edge__flow {
        opacity: 0;
    }
    .graph-world--centering {
        transition: none;
    }
}
</style>
