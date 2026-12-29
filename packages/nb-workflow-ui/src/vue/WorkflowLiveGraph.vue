<script setup lang="ts">
/**
 * 活态拓扑图（同名 .md）：坐标全部来自核心的 `layoutWorkflowGraph`，这里只画。缩放改 SVG 的显示尺寸、不改坐标，所以放大后文字仍是矢量的，
 * 横向滚动归外层的滚动容器。
 */
import {computed, nextTick, onBeforeUnmount, ref, useTemplateRef, watch} from "vue";

import {Button, IconButton} from "@notnotype/nb-ui/components";
import type {WorkflowGraphSnapshot} from "@notnotype/nb-workflow/protocol";

import {formatDuration} from "../format";
import {causalPath} from "../layout/causal";
import {roundsOfNode} from "../layout/fold";
import type {ShownRounds} from "../layout/fold";
import {GRAPH_METRICS as M, GRAPH_TYPE as TYPE, layoutWorkflowGraph} from "../layout/graph";
import type {LayoutEdge, LayoutLoop, LayoutNode} from "../layout/graph";
import {nextReplayStep, replayStatus} from "../layout/replay";
import {textWidth} from "../layout/text-metrics";
import {useWorkflowText} from "./text";
import {BOLT_PATH, elapsedOf, KIND_TEXT, nodeTone, TONE_TEXT} from "./types";
import type {NodeTone} from "./types";

const props = defineProps<{
    graph: WorkflowGraphSnapshot;
    selected?: string | null;
    now?: number;
}>();
const emit = defineEmits<{(event: "select", nodeId: string | null): void}>();

const {t} = useWorkflowText();

const MIN_ZOOM = 0.35;
const MAX_ZOOM = 1.6;
/** 自动适合宽度时允许缩到 0.36：保证 1440 / 1280 宽工作台与右侧检视器并排时 4–5 列拓扑均能一屏完整居中、零左列裁切。 */
const FIT_FLOOR = 0.36;
const SCROLLER_PAD_X = 24;
const ZOOM_STEP = 0.1;

const rounds = ref<ShownRounds>({});
const layout = computed(() => layoutWorkflowGraph(props.graph, {rounds: rounds.value}));
const clock = computed(() => props.now ?? props.graph.updatedAt);

// 从时间线或进度链选到折起来的一轮：图换到那一轮，不然选中了却看不见。
watch(() => props.selected, (id) => {
    if (typeof id === "string") rounds.value = {...rounds.value, ...roundsOfNode(props.graph, id)};
}, {immediate: true});

/* ---------- 单步回放 ---------- */

const step = ref<number | null>(null);
const statusOf = (item: LayoutNode): NodeTone => nodeTone(item.node, replayStatus(item.node, item.column, step.value));
const tones = computed(() => new Map(layout.value.nodes.map((item) => [item.id, statusOf(item)])));
function advance(): void {
    step.value = nextReplayStep(step.value, layout.value.columnCount);
    const at = layout.value.nodes.find((item) => item.column === step.value);
    if (at !== undefined) reveal(at);
}

/* ---------- 因果高亮 ---------- */

const allEdges = computed(() => [...layout.value.edges, ...layout.value.loops.flatMap((loop) => (loop.back === null ? [] : [loop.back]))]);
const lit = computed(() => {
    const id = props.selected;
    return typeof id === "string" && layout.value.nodes.some((item) => item.id === id) ? causalPath(allEdges.value, id) : null;
});
const nodeFocus = (id: string): string | undefined => (lit.value === null ? undefined : id === props.selected ? "self" : lit.value.nodes.has(id) ? "near" : "far");
const edgeFocus = (id: string): string | undefined => (lit.value === null ? undefined : lit.value.edges.has(id) ? "near" : "far");

function edgeState(edge: LayoutEdge): "gate" | "live" | "idle" | "done" {
    const target = tones.value.get(edge.to);
    if (target === "waiting") return "gate";
    if (target === "running") return "live";
    return target === "pending" || target === "skipped" ? "idle" : "done";
}

/* ---------- 缩放与滚动 ---------- */

const scroller = useTemplateRef<HTMLElement>("scroller");
const available = ref(0);
/** 用户自己定的缩放；为 null 时跟着宽度走。 */
const chosen = ref<number | null>(null);
const fitted = computed(() => {
    const inner = Math.max(0, available.value - SCROLLER_PAD_X);
    return inner === 0 || layout.value.width === 0 ? 1 : Math.min(1, Math.max(FIT_FLOOR, inner / layout.value.width));
});
const zoom = computed(() => chosen.value ?? fitted.value);
function zoomBy(delta: number): void {
    chosen.value = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round((zoom.value + delta) * 10) / 10));
}

let observer: ResizeObserver | null = null;
watch(scroller, (element) => {
    observer?.disconnect();
    if (element === null || typeof ResizeObserver === "undefined") return;
    observer = new ResizeObserver(() => {
        available.value = element.clientWidth;
    });
    observer.observe(element);
    available.value = element.clientWidth;
}, {flush: "post"});
onBeforeUnmount(() => observer?.disconnect());

/** 把一个节点带进视野；已经看得见就不动，免得点一下画布就跳。 */
function reveal(item: LayoutNode): void {
    void nextTick(() => {
        const element = scroller.value;
        if (element === null || element.clientWidth === 0) return;
        const left = item.x * zoom.value;
        const right = (item.x + item.width) * zoom.value;
        if (left >= element.scrollLeft && right <= element.scrollLeft + element.clientWidth) return;
        const calm = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
        element.scrollTo({left: Math.max(0, (left + right - element.clientWidth) / 2), behavior: calm ? "auto" : "smooth"});
    });
}
/** 跟着谁走：选中的优先，没选时跟正在进行的。值是节点 id，进度推送不换节点时不滚动。 */
const followed = computed(() => props.selected ?? props.graph.activeNodeIds.at(-1) ?? null);
watch([followed, available], () => {
    const item = layout.value.nodes.find((candidate) => candidate.id === followed.value);
    if (item !== undefined) reveal(item);
}, {immediate: true, flush: "post"});

/* ---------- 每张卡片上的字 ---------- */

function footOf(item: LayoutNode): string {
    const tone = tones.value.get(item.id)!;
    const elapsed = step.value === null || item.column < step.value ? elapsedOf(item.node, clock.value) : null;
    return elapsed === null || tone === "waiting" || tone === "failed" ? t(TONE_TEXT[tone]) : formatDuration(elapsed);
}
/** 第二行：有能读的摘要写摘要，没有写这是哪一类步骤。批处理固定写进度。 */
function subOf(item: LayoutNode): string {
    const batch = item.node.batchSummary;
    if (batch !== undefined) return t("batch.progress", {completed: batch.completed, total: batch.total});
    return item.sub ?? t(KIND_TEXT[item.node.kind]);
}
function flagText(item: LayoutNode): string | null {
    const batch = item.node.batchSummary;
    if (batch === undefined) return null;
    if (batch.flagged > 0) return t("batch.flagged", {count: batch.flagged});
    return batch.failed > 0 ? t("batch.failed", {count: batch.failed}) : null;
}
function ariaOf(item: LayoutNode): string {
    const parts = [t("node.aria", {label: item.node.label, status: t(TONE_TEXT[tones.value.get(item.id)!])}), item.node.actorTag, flagText(item) ?? undefined, item.node.cacheHit === true ? t("node.cacheHit") : undefined];
    return parts.filter((part) => part !== undefined).join(" · ");
}
const countWidth = (item: LayoutNode): number => textWidth(t("batch.count", {total: item.node.batchSummary?.total ?? 0}), TYPE.meta) + 12;
const progressOf = (item: LayoutNode): number => {
    const batch = item.node.batchSummary;
    return batch === undefined || batch.total === 0 ? 0 : batch.completed / batch.total;
};

const loopText = (loop: LayoutLoop): string => t(loop.loopKind === "tick" ? "loop.tick" : "loop.reflect", {round: loop.shownRound, max: loop.maxRounds});
const PIP = 20;

function choose(id: string): void {
    emit("select", props.selected === id ? null : id);
}
</script>

<template>
    <div class="live-graph" data-workflow-graph>
        <p v-if="layout.nodes.length === 0" class="live-graph__empty" data-workflow-graph-empty>{{ t("graph.empty") }}</p>
        <template v-else>
            <div class="live-graph__controls nb-surface-glass-subtle" role="group" :aria-label="t('graph.label')">
                <span v-if="step !== null" class="live-graph__step" role="status" data-workflow-replay>{{ t("graph.replaying", {step: step + 1, total: layout.columnCount}) }}</span>
                <Button size="xs" variant="ghost" :aria-label="t('graph.stepAria')" data-workflow-step @click="advance">{{ t("graph.step") }}</Button>
                <Button v-if="step !== null" size="xs" variant="ghost" data-workflow-live @click="step = null">{{ t("graph.live") }}</Button>
                <span class="live-graph__rule" aria-hidden="true"></span>
                <IconButton size="xs" icon-class="i-lucide-minus" :title="t('graph.zoomOut')" :disabled="zoom <= MIN_ZOOM" data-workflow-zoom="out" @click="zoomBy(-ZOOM_STEP)" />
                <Button size="xs" variant="ghost" class="live-graph__zoom" :title="t('graph.fit')" :aria-label="t('graph.fit')" data-workflow-zoom="fit" @click="chosen = null">{{ Math.round(zoom * 100) }}%</Button>
                <IconButton size="xs" icon-class="i-lucide-plus" :title="t('graph.zoomIn')" :disabled="zoom >= MAX_ZOOM" data-workflow-zoom="in" @click="zoomBy(ZOOM_STEP)" />
            </div>
            <div ref="scroller" class="live-graph__scroller" @click.self="emit('select', null)">
                <svg
                    class="live-graph__canvas"
                    :width="layout.width * zoom"
                    :height="layout.height * zoom"
                    :viewBox="`0 0 ${layout.width} ${layout.height}`"
                    role="group"
                    :aria-label="t('graph.label')"
                    :data-lit="lit === null ? undefined : ''"
                    @click.self="emit('select', null)"
                >
                    <g v-for="loop in layout.loops" :key="loop.id" class="loop" :data-workflow-loop="loop.id">
                        <rect class="loop__well" :x="loop.x" :y="loop.y" :width="loop.width" :height="loop.height" rx="14" />
                        <text class="loop__name" :x="loop.x + 16" :y="loop.y + 23" :font-size="TYPE.label">{{ loop.label }}<tspan class="loop__round" dx="8">{{ loopText(loop) }}</tspan></text>
                        <g v-if="loop.rounds.length > 1" role="group" :aria-label="t('loop.rounds', {label: loop.label})">
                            <g
                                v-for="(round, index) in loop.rounds"
                                :key="round"
                                class="pip"
                                role="button"
                                tabindex="0"
                                :aria-label="t('loop.show', {round})"
                                :aria-pressed="round === loop.shownRound"
                                :data-workflow-round="round"
                                :transform="`translate(${loop.x + loop.width - 14 - (loop.rounds.length - index) * (PIP + 4)} ${loop.y + 8})`"
                                @click="rounds = {...rounds, [loop.id]: round}"
                                @keydown.enter.prevent="rounds = {...rounds, [loop.id]: round}"
                                @keydown.space.prevent="rounds = {...rounds, [loop.id]: round}"
                            >
                                <rect class="pip__box" :width="PIP" :height="PIP" rx="6" />
                                <text class="pip__text" :x="PIP / 2" :y="PIP / 2 + 4" text-anchor="middle" :font-size="TYPE.meta">{{ round }}</text>
                            </g>
                        </g>
                        <g v-if="loop.back !== null" class="edge edge--back" :class="{'edge--dashed': loop.back.dashed}" :data-state="loop.back.taken ? 'done' : 'idle'" :data-focus="edgeFocus(loop.back.id)" :data-workflow-edge="loop.back.id">
                            <path class="edge__line" :d="loop.back.path" />
                            <path class="edge__tip" :d="loop.back.arrow" />
                        </g>
                    </g>

                    <g
                        v-for="edge in layout.edges"
                        :key="edge.id"
                        class="edge"
                        :class="{'edge--dashed': edge.dashed}"
                        :data-state="edgeState(edge)"
                        :data-focus="edgeFocus(edge.id)"
                        :data-workflow-edge="edge.id"
                    >
                        <path class="edge__line" :d="edge.path" />
                        <path class="edge__tip" :d="edge.arrow" />
                    </g>
                    <template v-for="edge in allEdges" :key="`${edge.id}:label`">
                        <g v-if="edge.label !== null" class="tag" :data-focus="edgeFocus(edge.id)">
                            <rect class="tag__box" :x="edge.label.x - edge.label.width / 2" :y="edge.label.y - 10" :width="edge.label.width" height="20" rx="10" />
                            <text class="tag__text" :x="edge.label.x" :y="edge.label.y + 4" text-anchor="middle" :font-size="TYPE.label">{{ edge.label.text }}</text>
                        </g>
                    </template>

                    <g
                        v-for="item in layout.nodes"
                        :key="item.id"
                        class="slip"
                        role="button"
                        tabindex="0"
                        :transform="`translate(${item.x} ${item.y})`"
                        :aria-label="ariaOf(item)"
                        :aria-pressed="item.id === selected"
                        :data-tone="tones.get(item.id)"
                        :data-kind="item.node.kind"
                        :data-focus="nodeFocus(item.id)"
                        :data-workflow-node="item.id"
                        @click="choose(item.id)"
                        @keydown.enter.prevent="choose(item.id)"
                        @keydown.space.prevent="choose(item.id)"
                    >
                        <title>{{ item.node.label }}{{ item.node.ioPreview && item.sub !== null ? `\n${item.node.ioPreview}` : "" }}</title>
                        <template v-if="item.node.kind === 'batch'">
                            <rect class="slip__sheet" :x="M.sheet * 2" :y="M.sheet * 2" :width="item.width" :height="item.height" rx="10" />
                            <rect class="slip__sheet" :x="M.sheet" :y="M.sheet" :width="item.width" :height="item.height" rx="10" />
                        </template>
                        <rect class="slip__paper" :width="item.width" :height="item.height" rx="10" />
                        <rect v-if="item.node.kind === 'human_gate'" class="slip__inner" x="3.5" y="3.5" :width="item.width - 7" :height="item.height - 7" rx="7" />

                        <g :transform="`translate(${M.paddingX + 4} 20)`">
                            <circle class="slip__halo" r="4" />
                            <path v-if="item.node.kind === 'human_gate'" class="slip__dot" d="M0 -5 5 0 0 5 -5 0Z" />
                            <circle v-else class="slip__dot" r="4" />
                        </g>
                        <text class="slip__title" :x="M.paddingX + M.lead - 2" y="24.5" :font-size="TYPE.title">{{ item.title }}</text>
                        <path v-if="item.node.cacheHit" class="slip__bolt" :d="BOLT_PATH" :transform="`translate(${item.width - M.paddingX - 13} ${item.height - 23}) scale(.82)`" data-workflow-bolt />

                        <text class="slip__sub" :x="M.paddingX" y="43" :font-size="TYPE.sub">{{ subOf(item) }}<tspan v-if="flagText(item) !== null" class="slip__flag" dx="8">{{ flagText(item) }}</tspan></text>
                        <text class="slip__actor" :x="M.paddingX" :y="item.height - (item.node.kind === 'batch' ? 15 : 12)" :font-size="TYPE.meta">{{ item.actor ?? "" }}</text>
                        <text class="slip__time" :x="item.width - M.paddingX - (item.node.cacheHit ? 16 : 0)" :y="item.height - (item.node.kind === 'batch' ? 15 : 12)" text-anchor="end" :font-size="TYPE.meta">{{ footOf(item) }}</text>

                        <template v-if="item.node.batchSummary !== undefined">
                            <rect class="slip__count" :x="item.width - M.paddingX - countWidth(item) + 4" y="10" :width="countWidth(item)" height="18" rx="6" />
                            <text class="slip__count-text" :x="item.width - M.paddingX - countWidth(item) / 2 + 4" y="23" text-anchor="middle" :font-size="TYPE.meta">{{ t("batch.count", {total: item.node.batchSummary.total}) }}</text>
                            <rect class="slip__track" :x="M.paddingX" :y="item.height - 8" :width="item.width - M.paddingX * 2" height="2.5" rx="1.25" />
                            <rect class="slip__fill" :x="M.paddingX" :y="item.height - 8" :width="(item.width - M.paddingX * 2) * progressOf(item)" height="2.5" rx="1.25" />
                        </template>
                        <g v-if="item.node.kind === 'human_gate'" class="seal" :transform="`translate(${item.width - M.paddingX - 23} 11) rotate(-3 12 12)`" aria-hidden="true" data-workflow-seal>
                            <rect class="seal__box" width="24" height="24" rx="4" />
                            <rect class="seal__rim" x="2.5" y="2.5" width="19" height="19" rx="2.5" />
                            <text class="seal__text" x="12" y="16.6" text-anchor="middle" :font-size="TYPE.title">{{ t("gate.seal") }}</text>
                        </g>
                    </g>
                </svg>
            </div>
        </template>
    </div>
</template>

<style scoped>
.live-graph {
    position: relative;
    display: flex;
    flex: 1 1 auto;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
}

/* 点阵只铺在滚动容器上、跟着内容滚：它是坐标纸，不是装饰背景。 */
.live-graph__scroller {
    display: flex;
    flex: 1 1 auto;
    overflow: auto;
    min-height: 220px;
    padding: 36px var(--space-4) var(--space-4);
    background-color: var(--paper-surface);
    background-image: radial-gradient(color-mix(in srgb, var(--text-main) 11%, transparent) 1px, transparent 1px);
    background-size: 18px 18px;
    background-attachment: local;
}

/* 图比容器窄时居中；宽时从左边开始滚，`margin: auto` 不会把左半截顶出去。 */
.live-graph__canvas {
    flex: none;
    margin: auto;
    font-family: var(--font-ui);
}

.live-graph__controls {
    position: absolute;
    z-index: 1;
    top: 10px;
    right: 12px;
    display: flex;
    align-items: center;
    gap: 2px;
    padding: 2px 4px;
    border-radius: var(--radius-control);
}

.live-graph__zoom {
    min-width: 46px;
    font-variant-numeric: tabular-nums;
}

.live-graph__step {
    padding-inline: var(--space-4) var(--space-2);
    color: var(--text-secondary);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
}

.live-graph__rule {
    width: 1px;
    height: 14px;
    background: var(--border-color);
}

.live-graph__empty {
    margin: 0;
    padding: var(--space-8);
    color: var(--text-muted);
    font-size: var(--text-sm);
    text-align: center;
}

/* ---------- 循环 ---------- */

.loop__well {
    fill: color-mix(in srgb, var(--accent-main) 5%, transparent);
    stroke: color-mix(in srgb, var(--accent-main) 38%, transparent);
    stroke-dasharray: 5 4;
}

.loop__name {
    fill: var(--accent-text);
    font-weight: var(--weight-medium);
}

.loop__round {
    fill: var(--text-secondary);
    font-weight: var(--weight-normal);
    font-variant-numeric: tabular-nums;
}

.pip,
.slip {
    cursor: pointer;
    outline: none;
}

.pip__box {
    fill: transparent;
    stroke: transparent;
    transition: fill var(--motion-fast) var(--ease-layout);
}

.pip__text {
    fill: var(--text-secondary);
    font-variant-numeric: tabular-nums;
}

.pip:hover .pip__box {
    fill: var(--bg-hover);
}

.pip[aria-pressed="true"] .pip__box {
    fill: var(--bg-panel);
    stroke: var(--border-strong);
}

.pip[aria-pressed="true"] .pip__text {
    fill: var(--text-main);
    font-weight: var(--weight-medium);
}

.pip:focus-visible .pip__box {
    stroke: var(--focus-outline);
    stroke-width: 2;
}

/* ---------- 边 ---------- */

.edge {
    --edge-ink: color-mix(in srgb, var(--text-main) 34%, var(--bg-panel));
    transition: opacity var(--motion-base) var(--ease-layout);
}

.edge__line {
    fill: none;
    stroke: var(--edge-ink);
    stroke-width: 1.5;
    transition: stroke var(--motion-base) var(--ease-layout);
}

.edge__tip {
    fill: var(--edge-ink);
    transition: fill var(--motion-base) var(--ease-layout);
}

.edge[data-state="idle"] {
    --edge-ink: color-mix(in srgb, var(--text-main) 20%, var(--bg-panel));
}

.edge[data-state="gate"] {
    --edge-ink: var(--status-warning);
}

.edge[data-state="live"],
.edge--back,
.edge[data-focus="near"]:not([data-state="gate"]) {
    --edge-ink: var(--accent-main);
}

.edge--back[data-state="idle"] {
    --edge-ink: color-mix(in srgb, var(--accent-main) 45%, var(--bg-panel));
}

.edge--dashed .edge__line {
    stroke-dasharray: 5 4;
}

.edge[data-focus="near"] .edge__line {
    stroke-width: 2.25;
}

.edge[data-focus="far"],
.tag[data-focus="far"],
.slip[data-focus="far"] {
    opacity: 0.5;
}

.tag {
    transition: opacity var(--motion-base) var(--ease-layout);
}

.tag__box {
    fill: var(--bg-panel);
    stroke: var(--border-color);
}

.tag__text {
    fill: var(--text-secondary);
}

/* ---------- 卡片 ---------- */

.slip {
    --tone: var(--status-success);
    transition: opacity var(--motion-base) var(--ease-layout);
}

.slip[data-tone="running"] {
    --tone: var(--accent-main);
}

.slip[data-tone="waiting"] {
    --tone: var(--status-warning);
}

.slip[data-tone="failed"] {
    --tone: var(--status-danger);
}

.slip[data-tone="pending"],
.slip[data-tone="skipped"],
.slip[data-tone="cancelled"],
.slip[data-tone="rolled_back"] {
    --tone: var(--text-muted);
}

.slip__paper {
    fill: var(--bg-panel);
    stroke: var(--border-color);
    filter: drop-shadow(0 1px 2px color-mix(in srgb, var(--shadow-color) 10%, transparent)) drop-shadow(0 4px 8px color-mix(in srgb, var(--shadow-color) 7%, transparent));
    transition: stroke var(--motion-fast) var(--ease-layout), fill var(--motion-fast) var(--ease-layout);
}

.slip__sheet {
    fill: color-mix(in srgb, var(--text-main) 4%, var(--bg-panel));
    stroke: var(--border-color);
}

.slip:hover .slip__paper {
    stroke: var(--border-strong);
}

.slip[data-tone="running"] .slip__paper,
.slip[data-tone="waiting"] .slip__paper,
.slip[data-tone="failed"] .slip__paper {
    stroke: color-mix(in srgb, var(--tone) 62%, var(--border-color));
}

.slip[data-tone="pending"] .slip__paper,
.slip[data-tone="skipped"] .slip__paper {
    fill: color-mix(in srgb, var(--bg-panel) 60%, transparent);
    filter: none;
    stroke-dasharray: 4 3;
}

.slip[data-tone="waiting"] .slip__paper {
    fill: color-mix(in srgb, var(--status-warning) 6%, var(--bg-panel));
    stroke: color-mix(in srgb, var(--status-warning) 68%, var(--border-color));
}

.slip[data-focus="self"] .slip__paper {
    stroke: var(--accent-main);
    stroke-width: 2;
}

.slip[data-tone="waiting"][data-focus="self"] .slip__paper {
    stroke: var(--status-warning);
    stroke-width: 2;
}

.slip:focus-visible .slip__paper {
    stroke: var(--focus-outline);
    stroke-width: 2.5;
}

.slip__inner {
    fill: none;
    stroke: color-mix(in srgb, var(--tone) 40%, var(--border-color));
}

.slip__dot {
    fill: var(--tone);
    transition: fill var(--motion-base) var(--ease-layout);
}

/* 没开始与没走到的画空心：只看明暗也分得出来。 */
.slip[data-tone="pending"] .slip__dot,
.slip[data-tone="skipped"] .slip__dot,
.slip[data-tone="rolled_back"] .slip__dot {
    fill: none;
    stroke: var(--tone);
    stroke-width: 1.5;
}

.slip__halo {
    fill: var(--tone);
    opacity: 0;
}

.slip[data-tone="running"] .slip__halo {
    animation: slip-breathe calc(var(--motion-layout) * 4) var(--ease-loop) infinite;
}

@keyframes slip-breathe {
    0% { opacity: 0.45; transform: scale(1); }
    70%, 100% { opacity: 0; transform: scale(2.4); }
}

.slip__title {
    fill: var(--text-main);
    font-weight: var(--weight-strong);
}

.slip__sub,
.slip__time {
    fill: var(--text-secondary);
}

.slip__actor {
    fill: var(--accent-text);
}

.slip__time,
.slip__count-text {
    font-variant-numeric: tabular-nums;
}

.slip[data-tone="pending"] :is(.slip__title, .slip__sub, .slip__actor, .slip__time),
.slip[data-tone="skipped"] :is(.slip__title, .slip__sub, .slip__actor, .slip__time) {
    fill: var(--text-muted);
}

.slip[data-tone="failed"] .slip__time,
.slip__flag {
    fill: var(--status-danger);
    font-weight: var(--weight-medium);
}

.slip[data-tone="waiting"] .slip__time {
    fill: var(--status-warning);
}

.slip__bolt {
    fill: var(--status-success);
}

.slip__count {
    fill: var(--bg-subtle);
}

.slip__count-text {
    fill: var(--text-secondary);
}

.slip__track {
    fill: color-mix(in srgb, var(--text-main) 10%, transparent);
}

.slip__fill {
    fill: var(--tone);
    transition: width var(--motion-move) var(--ease-layout);
}

/* 朱印只表示“这一步要人裁定”，与状态无关，所以颜色不跟状态走。 */
.seal__box {
    fill: color-mix(in srgb, var(--status-danger) 10%, var(--bg-panel));
    stroke: var(--status-danger);
}

.seal__rim {
    fill: none;
    stroke: color-mix(in srgb, var(--status-danger) 45%, transparent);
    stroke-width: 0.75;
}

.seal__text {
    fill: var(--status-danger);
    font-family: var(--font-emphasis, KaiTi, STKaiti, "Kaiti SC", serif);
    font-weight: var(--weight-strong);
}

@media (prefers-reduced-motion: reduce) {
    .slip[data-tone="running"] .slip__halo {
        animation: none;
        opacity: 0.25;
        transform: scale(1.8);
    }
}
</style>
