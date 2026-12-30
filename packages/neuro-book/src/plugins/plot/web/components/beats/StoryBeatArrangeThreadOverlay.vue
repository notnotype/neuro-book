<script setup lang="ts">
/**
 * 按标签「穿线」覆盖层（移植自旧版穿线覆盖层）：
 * - 纯叠加绘制，不修改任何卡片或列的内边距与文档流位置；
 * - 颜色复用与卡片标签圆点同一套标签色槽函数（`resolveTagHue` -> `thread.hue`）；
 * - 几何排线、通道分轨与标签碰撞避让全部委托给纯函数模块 `story-beat-arrange-thread-routing.ts`；
 * - 第一层：按阅读顺序串联带该标签卡片的细正交圆角线（走卡间/列间/行间空隙）；
 * - 第二层：因 / 倒因 / 跨因正交圆角线，端口分散、并行分轨不重叠；
 * - 标签：字号 `--text-xs`，底色与文字完全不透明，严格落在安全视窗内且互不重叠；
 * - 支持横向单轴、横向多视角与纵向单轴三种布局，并提供视窗外上一张/下一张跳转胶囊。
 */
import {computed, nextTick, onBeforeUnmount, onMounted, ref, useId, watch} from "vue";

import {Button, Tooltip} from "@notnotype/nb-ui/components";

import type {TagThreadData, TagThreadRef} from "../../beats/story-beat-arrange-model";
import {
    routePlotlineThread,
    type RoutedCausalPath,
    type RoutedNodeDot,
    type RoutedSequencePath,
    type ThreadCardNode,
    type ThreadCausalEdgeInput,
    type ThreadRect,
    type ThreadRoutingMode,
    type ThreadSequenceEdge,
} from "../../beats/story-beat-arrange-thread-routing";
import type {BeatChapter} from "../../beats/story-beat-model";
import type {TellCard} from "../../beats/story-beat-telling";
import {bt} from "../../beats/beat-text";

const props = withDefaults(
    defineProps<{
        thread: TagThreadData | null;
        chapters: readonly BeatChapter[];
        cardsByChapter: ReadonlyMap<string, readonly TellCard[]>;
        scrollEl: HTMLElement | null;
        direction: "horizontal" | "vertical";
        layout: "single" | "lanes";
        selectedCardKey: string | null;
        /** 卡片展开/收起或版面变化键，变化时重算连线几何。 */
        measureKey: string;
        dockReservePx: number;
        stickyLeftPx?: number;
        stickyTopPx?: number;
        suspendMeasure?: boolean;
    }>(),
    {
        stickyLeftPx: 216,
        stickyTopPx: 56,
        suspendMeasure: false,
    },
);

const emit = defineEmits<{
    (e: "jump-to-card", payload: {readonly cardKey: string; readonly firstTellingId: string; readonly chapterId: string; readonly fromCardKey: string | null}): void;
}>();

const uid = useId();
const clipId = `sbat-clip-${uid}`;
const threadArrowId = `sbat-tarrow-${uid}`;
const causeArrowId = `sbat-carrow-${uid}`;
const causeArrowDangerId = `sbat-cdarrow-${uid}`;

interface EdgeLeader {
    readonly key: string;
    readonly d: string;
}

const svgSize = ref({w: 0, h: 0});
const clipRect = ref({x: 0, y: 0, w: 0, h: 0});
const threadSegs = ref<readonly RoutedSequencePath[]>([]);
const threadDots = ref<readonly RoutedNodeDot[]>([]);
const edgeLeaders = ref<EdgeLeader[]>([]);
const causeArcs = ref<readonly RoutedCausalPath[]>([]);
const offscreenPrev = ref<{ref: TagThreadRef; count: number; anchorCardKey: string | null} | null>(null);
const offscreenNext = ref<{ref: TagThreadRef; count: number; anchorCardKey: string | null} | null>(null);

const isHorizontal = computed(() => props.direction === "horizontal");
const isSelectionDominant = computed(() => Boolean(props.selectedCardKey));

let rafId = 0;
let settleTimer: number | null = null;
let pendingAfterSuspend = false;
let resizeObs: ResizeObserver | null = null;
let observedScrollEl: HTMLElement | null = null;

function isMeasureSuspended(): boolean {
    return Boolean(props.suspendMeasure);
}

function clearOverlay() {
    threadSegs.value = [];
    threadDots.value = [];
    edgeLeaders.value = [];
    causeArcs.value = [];
    offscreenPrev.value = null;
    offscreenNext.value = null;
}

function measureNow() {
    const container = props.scrollEl;
    const thread = props.thread;
    if (!container || !thread) {
        clearOverlay();
        return;
    }

    const cRect = container.getBoundingClientRect();
    if (cRect.width <= 0 || cRect.height <= 0) {
        clearOverlay();
        return;
    }

    const w = cRect.width;
    const h = cRect.height;
    svgSize.value = {w, h};

    const mode: ThreadRoutingMode = !isHorizontal.value
        ? "v-single"
        : props.layout === "lanes"
          ? "h-lanes"
          : "h-single";

    let clipLeft = 0;
    let clipTop = 0;
    if (mode === "h-lanes") {
        const corner = container.querySelector<HTMLElement>("[data-ba-lanes-corner]");
        if (corner) {
            const cr = corner.getBoundingClientRect();
            clipLeft = Math.max(0, Math.round(cr.width));
            clipTop = Math.max(0, Math.round(cr.height));
        } else {
            clipLeft = props.stickyLeftPx;
            clipTop = props.stickyTopPx;
        }
    } else if (mode === "h-single") {
        const firstColBody = container.querySelector<HTMLElement>("[data-ba-col-body]");
        if (firstColBody) {
            clipTop = Math.max(0, firstColBody.getBoundingClientRect().top - cRect.top - 4);
        }
    }

    const hasVerticalPovRail = mode === "v-single" && Boolean(container.querySelector("[data-ba-pov-rail]"));
    const clipBottom = Math.max(clipTop + 24, h - props.dockReservePx);
    const clipW = Math.max(0, w - clipLeft);
    const clipH = Math.max(0, clipBottom - clipTop);
    clipRect.value = {x: clipLeft, y: clipTop, w: clipW, h: clipH};

    const vLeft = cRect.left + clipLeft;
    const vRight = cRect.right;
    const vTop = cRect.top + clipTop;
    const vBottom = cRect.top + clipBottom;

    // 收集画布内当前已挂载的全部卡片 DOM（含非本标签障碍卡），用于通道发现与避让
    const cardEls = container.querySelectorAll<HTMLElement>("[data-ba-card]");
    const elByKey = new Map<string, HTMLElement>();
    for (const el of cardEls) {
        const key = el.dataset.baCard;
        if (key) elByKey.set(key, el);
    }

    const allCardNodes: ThreadCardNode[] = [];
    const mountedCardKeys = new Set<string>();
    const rectByCardKey = new Map<string, DOMRect>();
    const orderedThreadCards: {key: string; rect: DOMRect; inView: boolean}[] = [];
    let minMountedOrder = Infinity;
    let maxMountedOrder = -Infinity;

    for (const ch of props.chapters) {
        const chCards = props.cardsByChapter.get(ch.id) ?? [];
        for (const card of chCards) {
            const el = elByKey.get(card.key);
            if (!el) continue;
            const rect = el.getBoundingClientRect();
            if (rect.width <= 0 || rect.height <= 0) continue;

            if (ch.order < minMountedOrder) minMountedOrder = ch.order;
            if (ch.order > maxMountedOrder) maxMountedOrder = ch.order;

            const colBody = el.closest<HTMLElement>("[data-ba-col-body]");
            if (colBody) {
                const br = colBody.getBoundingClientRect();
                if (rect.bottom <= br.top + 2 || rect.top >= br.bottom - 2) continue;
            }

            const isMember = thread.cardKeys.has(card.key);
            const colEl = mode === "h-single" ? el.closest<HTMLElement>("[data-ba-chapter-col]") : null;
            const colRect = colEl ? colEl.getBoundingClientRect() : null;
            const laneCell = mode === "h-lanes" ? el.closest<HTMLElement>("[data-ba-lane-index]") : null;
            const laneIdxRaw = laneCell?.dataset.baLaneIndex;
            const laneIndex =
                laneIdxRaw !== undefined && laneIdxRaw !== ""
                    ? Number(laneIdxRaw)
                    : mode === "h-lanes"
                      ? Math.round((rect.top - cRect.top) / 100)
                      : undefined;

            const localRect: ThreadRect = {
                left: rect.left - cRect.left,
                top: rect.top - cRect.top,
                right: rect.right - cRect.left,
                bottom: rect.bottom - cRect.top,
            };

            mountedCardKeys.add(card.key);
            allCardNodes.push({
                key: card.key,
                sceneId: card.key,
                chapterId: ch.id,
                rect: localRect,
                colBounds: colRect ? {left: colRect.left - cRect.left, right: colRect.right - cRect.left} : undefined,
                laneIndex,
                isThreadMember: isMember,
            });

            if (isMember) {
                rectByCardKey.set(card.key, rect);
                const hOverlap = Math.min(vRight, rect.right) - Math.max(vLeft, rect.left);
                const vOverlap = Math.min(vBottom, rect.bottom) - Math.max(vTop, rect.top);
                const inView = hOverlap > 12 && vOverlap > 10;
                orderedThreadCards.push({key: card.key, rect, inView});
            }
        }
    }

    // ---- 计算视窗外上一张 / 下一张 ----
    const beforeRefs: TagThreadRef[] = [];
    const afterRefs: TagThreadRef[] = [];
    const visibleCardKeys: string[] = [];

    for (const refItem of thread.refs) {
        const r = rectByCardKey.get(refItem.cardKey);
        if (!r) {
            if (refItem.chapterOrder < minMountedOrder) beforeRefs.push(refItem);
            else if (refItem.chapterOrder > maxMountedOrder) afterRefs.push(refItem);
            continue;
        }
        if (isHorizontal.value) {
            if (r.right <= vLeft + 12) beforeRefs.push(refItem);
            else if (r.left >= vRight - 12) afterRefs.push(refItem);
            else visibleCardKeys.push(refItem.cardKey);
        } else {
            if (r.bottom <= vTop + 12) beforeRefs.push(refItem);
            else if (r.top >= vBottom - 12) afterRefs.push(refItem);
            else visibleCardKeys.push(refItem.cardKey);
        }
    }

    const firstVisKey = visibleCardKeys[0] ?? null;
    const lastVisKey = visibleCardKeys[visibleCardKeys.length - 1] ?? null;
    const nextPrev =
        beforeRefs.length > 0
            ? {ref: beforeRefs[beforeRefs.length - 1]!, count: beforeRefs.length, anchorCardKey: firstVisKey}
            : null;
    const nextAfter =
        afterRefs.length > 0
            ? {ref: afterRefs[0]!, count: afterRefs.length, anchorCardKey: lastVisKey}
            : null;
    offscreenPrev.value = nextPrev;
    offscreenNext.value = nextAfter;

    // 预留边缘跳转胶囊占位，避免因果标签与按钮重叠
    const reservedRects: ThreadRect[] = [];
    if (nextPrev) {
        if (isHorizontal.value) {
            reservedRects.push({
                left: clipLeft + 8,
                top: Math.max(clipTop, h - props.dockReservePx - 48),
                right: clipLeft + 136,
                bottom: h - props.dockReservePx - 8,
            });
        } else {
            reservedRects.push({
                left: w / 2 - 68,
                top: clipTop + 6,
                right: w / 2 + 68,
                bottom: clipTop + 42,
            });
        }
    }
    if (nextAfter) {
        if (isHorizontal.value) {
            reservedRects.push({
                left: Math.max(clipLeft, w - 136),
                top: Math.max(clipTop, h - props.dockReservePx - 48),
                right: w - 8,
                bottom: h - props.dockReservePx - 8,
            });
        } else {
            reservedRects.push({
                left: w / 2 - 68,
                top: Math.max(clipTop, h - props.dockReservePx - 44),
                right: w / 2 + 68,
                bottom: h - props.dockReservePx - 6,
            });
        }
    }

    const sequencePairs: ThreadSequenceEdge[] = [];
    for (let i = 0; i < orderedThreadCards.length - 1; i += 1) {
        const a = orderedThreadCards[i]!;
        const b = orderedThreadCards[i + 1]!;
        sequencePairs.push({key: `t-${a.key}->${b.key}`, fromKey: a.key, toKey: b.key});
    }

    const selectedKey = props.selectedCardKey;
    const causalEdges: ThreadCausalEdgeInput[] = thread.causalEdges
        .filter((edge) => mountedCardKeys.has(edge.sourceCardKey) && mountedCardKeys.has(edge.targetCardKey))
        .map((edge) => ({
            key: edge.key,
            sourceId: edge.sourceCardKey,
            targetId: edge.targetCardKey,
            label: edge.inverted ? bt("causeToldLater") : edge.crossWorld ? bt("causeAcrossChapters") : bt("cause2"),
            inverted: edge.inverted,
            crossWorld: edge.crossWorld,
            isHighlighted: Boolean(selectedKey && (selectedKey === edge.sourceCardKey || selectedKey === edge.targetCardKey)),
        }));

    const routed = routePlotlineThread({
        mode,
        viewport: {x: clipLeft, y: clipTop, w: clipW, h: clipH},
        cards: allCardNodes,
        sequencePairs,
        causalEdges,
        hasVerticalPovRail,
        reservedRects,
        labelMetrics: {
            height: 20,
            padX: 7,
            charWidth: 12,
            minGap: 8,
            edgeMargin: 6,
        },
    });

    // 首/尾可见卡离视窗边缘较远且存在视窗外卡片时，补画虚线引线
    const leaders: EdgeLeader[] = [];
    const extraDots: RoutedNodeDot[] = [...routed.dots];
    const dotSeen = new Set(extraDots.map((d) => d.key));
    if (nextPrev && orderedThreadCards.length > 0 && isHorizontal.value) {
        const firstInIdx = orderedThreadCards.findIndex((s) => s.inView);
        const firstIn = firstInIdx === 0 ? orderedThreadCards[0] : undefined;
        if (firstIn) {
            const tx = firstIn.rect.left - cRect.left;
            const ty = firstIn.rect.top - cRect.top + Math.min(20, firstIn.rect.height * 0.32);
            if (tx > clipLeft + 8) {
                leaders.push({key: "leader-prev", d: `M ${clipLeft} ${ty} L ${tx} ${ty}`});
                const dk = `${firstIn.key}-l`;
                if (!dotSeen.has(dk)) {
                    dotSeen.add(dk);
                    extraDots.push({key: dk, x: tx, y: ty});
                }
            }
        }
    }
    if (nextAfter && orderedThreadCards.length > 0 && isHorizontal.value) {
        let lastInIdx = -1;
        for (let i = orderedThreadCards.length - 1; i >= 0; i -= 1) {
            if (orderedThreadCards[i]!.inView) {
                lastInIdx = i;
                break;
            }
        }
        const lastIn = lastInIdx === orderedThreadCards.length - 1 ? orderedThreadCards[lastInIdx] : undefined;
        if (lastIn) {
            const sx = lastIn.rect.right - cRect.left;
            const sy = lastIn.rect.top - cRect.top + Math.min(20, lastIn.rect.height * 0.32);
            if (sx < w - 8) {
                leaders.push({key: "leader-next", d: `M ${sx} ${sy} L ${w} ${sy}`});
                const dk = `${lastIn.key}-r`;
                if (!dotSeen.has(dk)) {
                    dotSeen.add(dk);
                    extraDots.push({key: dk, x: sx, y: sy});
                }
            }
        }
    }

    threadSegs.value = routed.sequences;
    threadDots.value = extraDots;
    edgeLeaders.value = leaders;
    causeArcs.value = routed.causals;
}

function scheduleMeasure() {
    if (isMeasureSuspended()) {
        pendingAfterSuspend = true;
        if (rafId) {
            cancelAnimationFrame(rafId);
            rafId = 0;
        }
        return;
    }
    pendingAfterSuspend = false;
    if (rafId) cancelAnimationFrame(rafId);
    rafId = requestAnimationFrame(() => {
        rafId = 0;
        if (isMeasureSuspended()) {
            pendingAfterSuspend = true;
            return;
        }
        measureNow();
    });
}

function scheduleWithSettle() {
    scheduleMeasure();
    if (settleTimer !== null) window.clearTimeout(settleTimer);
    settleTimer = window.setTimeout(() => {
        settleTimer = null;
        scheduleMeasure();
    }, 280);
}

function onAnyScroll() {
    if (!props.thread || isMeasureSuspended()) return;
    scheduleMeasure();
}

function bindScroll(el: HTMLElement | null) {
    if (observedScrollEl === el) return;
    if (observedScrollEl) {
        observedScrollEl.removeEventListener("scroll", onAnyScroll, true);
        resizeObs?.disconnect();
        resizeObs = null;
    }
    observedScrollEl = el;
    if (el) {
        el.addEventListener("scroll", onAnyScroll, {capture: true, passive: true});
        if (typeof ResizeObserver !== "undefined") {
            resizeObs = new ResizeObserver(() => {
                if (!props.thread) return;
                if (isMeasureSuspended()) {
                    pendingAfterSuspend = true;
                    return;
                }
                scheduleMeasure();
            });
            resizeObs.observe(el);
        }
    }
}

watch(
    () => props.scrollEl,
    (el) => {
        bindScroll(el);
        if (props.thread) nextTick(scheduleWithSettle);
    },
    {immediate: true},
);

watch(
    () => [
        props.thread?.tagId ?? null,
        props.thread?.refs.length ?? 0,
        props.thread?.causalEdges.length ?? 0,
        props.direction,
        props.layout,
        props.selectedCardKey,
        props.measureKey,
        props.dockReservePx,
    ],
    () => {
        if (!props.thread) {
            clearOverlay();
            return;
        }
        nextTick(scheduleWithSettle);
    },
);

watch(
    () => props.suspendMeasure,
    (suspended) => {
        if (!suspended && pendingAfterSuspend && props.thread) {
            pendingAfterSuspend = false;
            scheduleMeasure();
        }
    },
);

onMounted(() => {
    if (props.thread) nextTick(scheduleWithSettle);
});

onBeforeUnmount(() => {
    bindScroll(null);
    if (rafId) cancelAnimationFrame(rafId);
    if (settleTimer !== null) window.clearTimeout(settleTimer);
});

defineExpose({scheduleMeasure});
</script>

<template>
    <Transition name="sbat-fade">
        <div
            v-if="thread"
            class="sbat-layer"
            :class="{'is-sel-dominant': isSelectionDominant}"
            :style="{'--thread-hue': thread.hue}"
            :data-ba-thread-tag="thread.tagId"
        >
            <svg
                v-if="svgSize.w > 0 && svgSize.h > 0"
                class="sbat-svg"
                :width="svgSize.w"
                :height="svgSize.h"
                :viewBox="`0 0 ${svgSize.w} ${svgSize.h}`"
                aria-hidden="true"
                data-ba-thread-svg
                :data-clip-rect="`${clipRect.x},${clipRect.y},${clipRect.w},${clipRect.h}`"
            >
                <defs>
                    <clipPath :id="clipId">
                        <rect :x="clipRect.x" :y="clipRect.y" :width="clipRect.w" :height="clipRect.h" />
                    </clipPath>
                    <marker :id="threadArrowId" viewBox="0 0 8 8" refX="6" refY="4" markerWidth="5" markerHeight="5" orient="auto">
                        <path d="M 1.2 1.4 L 6.4 4 L 1.2 6.6 z" :fill="thread.hue" />
                    </marker>
                    <marker :id="causeArrowId" viewBox="0 0 8 8" refX="6.2" refY="4" markerWidth="6" markerHeight="6" orient="auto">
                        <path d="M 1 1 L 6.8 4 L 1 7 z" fill="var(--status-info)" />
                    </marker>
                    <marker :id="causeArrowDangerId" viewBox="0 0 8 8" refX="6.2" refY="4" markerWidth="6" markerHeight="6" orient="auto">
                        <path d="M 1 1 L 6.8 4 L 1 7 z" fill="var(--status-danger)" />
                    </marker>
                </defs>

                <g :clip-path="`url(#${clipId})`">
                    <g class="sbat-thread-layer">
                        <path
                            v-for="ld in edgeLeaders"
                            :key="ld.key"
                            :d="ld.d"
                            class="sbat-leader"
                            fill="none"
                            :stroke="thread.hue"
                        />

                        <g v-for="seg in threadSegs" :key="seg.key" data-ba-thread-seg>
                            <path :d="seg.d" class="sbat-thread-casing" fill="none" />
                            <path
                                :d="seg.d"
                                class="sbat-thread-stroke"
                                fill="none"
                                :stroke="thread.hue"
                                :marker-end="`url(#${threadArrowId})`"
                            />
                        </g>

                        <circle
                            v-for="dot in threadDots"
                            :key="dot.key"
                            :cx="dot.x"
                            :cy="dot.y"
                            r="2.8"
                            class="sbat-node-dot"
                            :fill="thread.hue"
                        />
                    </g>

                    <!-- 因果关系走线层（先画线再画标签，确保后画的线不压住标签） -->
                    <g
                        v-for="arc in causeArcs"
                        :key="`path-${arc.key}`"
                        class="sbat-cause-group"
                        :class="{'is-inverted': arc.inverted, 'is-hl': arc.isHighlighted}"
                        :data-corridor="arc.corridorId"
                        :data-track="arc.trackIndex"
                        data-ba-thread-causal-edge
                    >
                        <path :d="arc.d" class="sbat-cause-casing" fill="none" />
                        <path
                            :d="arc.d"
                            class="sbat-cause-stroke"
                            :class="{'is-cross-world': arc.crossWorld, 'is-inverted': arc.inverted, 'is-hl': arc.isHighlighted}"
                            fill="none"
                            :stroke="arc.inverted ? 'var(--status-danger)' : 'var(--status-info)'"
                            :marker-end="arc.inverted ? `url(#${causeArrowDangerId})` : `url(#${causeArrowId})`"
                        />
                        <path
                            v-if="arc.label?.leaderD"
                            :d="arc.label.leaderD"
                            class="sbat-label-leader"
                            :class="{'is-inverted': arc.inverted}"
                            fill="none"
                        />
                    </g>

                    <!-- 因果标签顶层（完全不透明，字号 --text-xs） -->
                    <template v-for="arc in causeArcs" :key="`lbl-${arc.key}`">
                        <g
                            v-if="arc.label"
                            class="sbat-label-group"
                            :class="{'is-inverted': arc.inverted, 'is-hl': arc.isHighlighted}"
                            :transform="`translate(${arc.label.cx}, ${arc.label.cy})`"
                            :data-ba-thread-label-key="arc.key"
                        >
                            <rect
                                :x="-arc.label.width / 2"
                                :y="-arc.label.height / 2"
                                :width="arc.label.width"
                                :height="arc.label.height"
                                :rx="arc.label.height / 2"
                                class="sbat-cause-pill"
                                :class="{'is-inverted': arc.inverted}"
                                data-ba-thread-label
                            />
                            <text
                                x="0"
                                y="0"
                                dominant-baseline="central"
                                text-anchor="middle"
                                class="sbat-cause-label"
                                :class="{'is-inverted': arc.inverted}"
                            >
                                {{ arc.label.text }}
                            </text>
                        </g>
                    </template>
                </g>
            </svg>

            <!-- 边缘跳转胶囊：上一张 -->
            <Transition name="sbat-edge-fade">
                <div
                    v-if="offscreenPrev"
                    class="sbat-edge-wrap"
                    :class="isHorizontal ? 'is-left' : 'is-top'"
                    :style="isHorizontal ? {left: `${clipRect.x + 12}px`, bottom: `${dockReservePx + 14}px`} : undefined"
                >
                    <Tooltip
                        :text="bt('previousBeforeThis', {chapterLabel: offscreenPrev.ref.chapterLabel, title: offscreenPrev.ref.title, total: offscreenPrev.count})"
                        :side="isHorizontal ? 'right' : 'bottom'"
                    >
                        <Button
                            size="sm"
                            variant="secondary"
                            focus-ring="inset"
                            class="sbat-edge-btn nb-ui-popover-surface"
                            :icon-class="isHorizontal ? 'i-lucide-chevron-left' : 'i-lucide-chevron-up'"
                            :aria-label="bt('jumpToThePrevious', {tagName: thread.tagName, chapterLabel: offscreenPrev.ref.chapterLabel, title: offscreenPrev.ref.title})"
                            data-ba-thread-edge="prev"
                            @click="emit('jump-to-card', {cardKey: offscreenPrev.ref.cardKey, firstTellingId: offscreenPrev.ref.firstTellingId, chapterId: offscreenPrev.ref.chapterId, fromCardKey: offscreenPrev.anchorCardKey})"
                        >
                            <span class="sbat-edge-dot" aria-hidden="true" />
                            <span class="sbat-num">{{ offscreenPrev.ref.chapterLabel }}</span>
                            <span v-if="offscreenPrev.count > 1" class="sbat-edge-cnt sbat-num">({{ offscreenPrev.count }})</span>
                        </Button>
                    </Tooltip>
                </div>
            </Transition>

            <!-- 边缘跳转胶囊：下一张 -->
            <Transition name="sbat-edge-fade">
                <div
                    v-if="offscreenNext"
                    class="sbat-edge-wrap"
                    :class="isHorizontal ? 'is-right' : 'is-bottom'"
                    :style="isHorizontal ? {bottom: `${dockReservePx + 14}px`} : {bottom: `${dockReservePx + 12}px`}"
                >
                    <Tooltip
                        :text="bt('nextAfterThis', {chapterLabel: offscreenNext.ref.chapterLabel, title: offscreenNext.ref.title, total: offscreenNext.count})"
                        :side="isHorizontal ? 'left' : 'top'"
                    >
                        <Button
                            size="sm"
                            variant="secondary"
                            focus-ring="inset"
                            class="sbat-edge-btn nb-ui-popover-surface"
                            :aria-label="bt('jumpToTheNext', {tagName: thread.tagName, chapterLabel: offscreenNext.ref.chapterLabel, title: offscreenNext.ref.title})"
                            data-ba-thread-edge="next"
                            @click="emit('jump-to-card', {cardKey: offscreenNext.ref.cardKey, firstTellingId: offscreenNext.ref.firstTellingId, chapterId: offscreenNext.ref.chapterId, fromCardKey: offscreenNext.anchorCardKey})"
                        >
                            <span class="sbat-edge-dot" aria-hidden="true" />
                            <span class="sbat-num">{{ offscreenNext.ref.chapterLabel }}</span>
                            <span v-if="offscreenNext.count > 1" class="sbat-edge-cnt sbat-num">({{ offscreenNext.count }})</span>
                            <span :class="isHorizontal ? 'i-lucide-chevron-right' : 'i-lucide-chevron-down'" class="size-3.5" aria-hidden="true" />
                        </Button>
                    </Tooltip>
                </div>
            </Transition>
        </div>
    </Transition>
</template>

<style scoped>
.sbat-layer {
    position: absolute;
    inset: 0;
    pointer-events: none;
    z-index: 22;
    overflow: hidden;
    transition: opacity var(--motion-base) var(--ease-layout);
}
.sbat-svg {
    position: absolute;
    inset: 0;
    pointer-events: none;
    overflow: hidden;
}
.sbat-thread-layer,
.sbat-cause-group,
.sbat-label-group {
    transition: opacity var(--motion-fast) var(--ease-layout);
}
.sbat-layer.is-sel-dominant .sbat-thread-layer,
.sbat-layer.is-sel-dominant .sbat-cause-group:not(.is-hl),
.sbat-layer.is-sel-dominant .sbat-label-group:not(.is-hl) {
    opacity: 0.24;
}
.sbat-leader {
    stroke-width: 1.5;
    stroke-dasharray: 4 4;
    opacity: 0.65;
}
.sbat-thread-casing {
    stroke: var(--sba-canvas, var(--panel-surface));
    stroke-width: 3;
    stroke-linecap: round;
    stroke-linejoin: round;
    opacity: 0.9;
}
.sbat-thread-stroke {
    stroke-width: 1.5;
    stroke-linecap: round;
    stroke-linejoin: round;
    opacity: 0.82;
}
.sbat-node-dot {
    stroke: var(--sba-canvas, var(--panel-surface));
    stroke-width: 1.5;
}
.sbat-cause-casing {
    stroke: var(--sba-canvas, var(--panel-surface));
    stroke-width: 4.4;
    stroke-linecap: round;
    stroke-linejoin: round;
}
.sbat-cause-stroke {
    stroke-width: 1.8;
    stroke-linecap: round;
    stroke-linejoin: round;
    transition: stroke-width var(--motion-fast) var(--ease-layout);
}
.sbat-cause-stroke.is-cross-world {
    stroke-dasharray: 4 3;
}
.sbat-cause-stroke.is-hl {
    stroke-width: 2.4;
}
.sbat-label-leader {
    stroke: var(--status-info);
    stroke-width: 1;
    stroke-dasharray: 2 2;
}
.sbat-label-leader.is-inverted {
    stroke: var(--status-danger);
}
.sbat-cause-pill {
    fill: color-mix(in srgb, var(--status-info) 18%, var(--bg-panel));
    stroke: var(--status-info);
    stroke-width: 1.25;
}
.sbat-cause-pill.is-inverted {
    fill: color-mix(in srgb, var(--status-danger) 18%, var(--bg-panel));
    stroke: var(--status-danger);
}
.sbat-cause-label {
    font-family: var(--font-ui);
    font-size: var(--text-xs);
    font-weight: var(--weight-strong);
    fill: var(--text-main);
    user-select: none;
}
.sbat-cause-label.is-inverted {
    fill: color-mix(in srgb, var(--status-danger) 78%, var(--text-main));
}
.sbat-edge-wrap {
    position: absolute;
    pointer-events: auto;
    z-index: 2;
    transition:
        left var(--motion-base) var(--ease-layout),
        bottom var(--motion-base) var(--ease-layout);
}
.sbat-edge-wrap.is-left {
    bottom: 14px;
}
.sbat-edge-wrap.is-right {
    right: 12px;
    bottom: 14px;
}
.sbat-edge-wrap.is-top {
    top: 10px;
    left: 50%;
    transform: translateX(-50%);
}
.sbat-edge-wrap.is-bottom {
    left: 50%;
    transform: translateX(-50%);
}
.sbat-edge-btn {
    height: 28px;
    padding: 0 9px;
    gap: 4px;
    border-radius: var(--radius-pill);
    border-color: color-mix(in srgb, var(--thread-hue) 52%, var(--border-strong));
    font-size: var(--text-2xs);
    font-weight: var(--weight-medium);
    color: var(--text-main);
}
.sbat-edge-btn:hover {
    border-color: var(--thread-hue);
}
.sbat-edge-dot {
    width: 6px;
    height: 6px;
    border-radius: var(--radius-pill);
    background: var(--thread-hue);
    flex-shrink: 0;
}
.sbat-edge-cnt {
    color: var(--text-muted);
}
.sbat-num {
    font-variant-numeric: tabular-nums;
}
.sbat-fade-enter-active,
.sbat-fade-leave-active,
.sbat-edge-fade-enter-active,
.sbat-edge-fade-leave-active {
    transition: opacity var(--motion-base) var(--ease-layout);
}
.sbat-fade-enter-from,
.sbat-fade-leave-to,
.sbat-edge-fade-enter-from,
.sbat-edge-fade-leave-to {
    opacity: 0;
}
</style>
