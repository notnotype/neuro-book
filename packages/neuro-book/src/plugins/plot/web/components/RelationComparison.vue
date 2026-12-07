<script setup lang="ts">
import {computed, shallowRef, useId} from "vue";
import {Button} from "@notnotype/nb-ui/components";
import type {MapEntity} from "../../core/author/relation-map";
import type {ContentMapNode, ContentMapTarget} from "../content-map";
import {edgeTitle, entityTarget, entityTitle} from "../relation-network";
import type {RelationGraph} from "../relation-network";
import {usePlotText} from "../text";
import {comparisonLayers, comparisonPaths} from "../comparison-layers";

const props = withDefaults(defineProps<{graph: RelationGraph; roots: MapEntity[]; focus: MapEntity | null; chapters: ReadonlyMap<string, ContentMapNode>; writable: boolean; zoom?: number}>(), {zoom: 1});
const emit = defineEmits<{focus: [node: MapEntity]; edit: [node: MapEntity]; revise: [id: string]; open: [target: ContentMapTarget]; viewportWheel: [event: WheelEvent]}>();
const text = usePlotText();
const arrow = useId();
const expanded = shallowRef(new Set<string>());
const board = shallowRef<HTMLElement | null>(null);
const panning = shallowRef(false);
let panState: {pointerId: number; x: number; y: number; scrollLeft: number; scrollTop: number} | undefined;

const CARD_W = 184;
const CARD_H = 48;
const COL_STEP = 296;
const ROW_STEP = 72;

const near = computed(() => {
    const index = new Map<string, Set<string>>();
    for (const {from, to} of props.graph.edges) {
        if (!index.has(from)) index.set(from, new Set());
        if (!index.has(to)) index.set(to, new Set());
        index.get(from)!.add(to); index.get(to)!.add(from);
    }
    return index;
});
const rootIds = computed(() => props.roots.map(n => n.id));
const paths = computed(() => comparisonPaths(rootIds.value, near.value));
// 先看起点之间的联系。共同事件很多时按需展开，避免背景资料淹没主路径。
const preview = computed(() => {
    const counts = new Map<string, number>(), ids = new Set(rootIds.value);
    for (const root of ids) for (const n of near.value.get(root) ?? []) counts.set(n, (counts.get(n) ?? 0) + 1);
    const shared = [...counts.keys()].filter(id => counts.get(id)! > 1 && !paths.value.has(id));
    const score = (id: string) => (props.graph.nodes.get(id)?.kind === "event" ? ids.size + 1 : 0) + counts.get(id)!;
    const result = shared.sort((a, b) => score(b) - score(a)).slice(0, 2);
    for (const root of ids) {
        const named = props.graph.edges.find(e => e.via === "named" && ((e.from === root && !paths.value.has(e.to)) || (e.to === root && !paths.value.has(e.from))));
        if (named) result.push(named.from === root ? named.to : named.from);
    }
    return result;
});
const layout = computed(() => {
    const placed = new Map<string, {node: MapEntity; x: number; y: number}>();
    const layers = comparisonLayers(rootIds.value, paths.value, near.value, expanded.value, preview.value);
    let height = 0;
    layers.forEach((layer, depth) => {
        layer.forEach((id, row) => {
            const node = props.graph.nodes.get(id) ?? props.roots.find(n => n.id === id);
            if (!node) return;
            placed.set(id, {node, x: 52 + depth * COL_STEP, y: 28 + row * ROW_STEP});
        });
        height = Math.max(height, layer.length * ROW_STEP + 60);
    });
    const grouped = new Map<string, typeof props.graph.edges>();
    for (const e of props.graph.edges) {
        if (!placed.has(e.from) || !placed.has(e.to)) continue;
        const key = JSON.stringify([e.from, e.to]);
        if (!grouped.has(key)) grouped.set(key, []);
        grouped.get(key)!.push(e);
    }
    const edges = [...grouped.values()].flatMap(group => {
        const edge = group[0];
        const a = placed.get(edge.from), b = placed.get(edge.to);
        if (!a || !b) return [];
        const forward = b.x > a.x, same = b.x === a.x;
        const x1 = a.x + (forward ? CARD_W : 0), x2 = b.x + (forward || same ? 0 : CARD_W);
        const y1 = a.y + CARD_H / 2, y2 = b.y + CARD_H / 2;
        const reciprocal = grouped.has(JSON.stringify([edge.to, edge.from]));
        const offset = reciprocal ? (edge.from < edge.to ? -14 : 14) : 0;
        const bend = same ? x1 - 44 - offset : (x1 + x2) / 2;
        const names = [...new Set(group.map(e => edgeTitle(e, text)))];
        const shortest = [...names].sort((a, b) => a.length - b.length)[0];
        const label = (shortest.length > 10 ? shortest.slice(0, 9) + "…" : shortest) + (names.length > 1 ? " +" + (names.length - 1) : "");
        return [{edge, label, names, path: `M${x1},${y1} C${bend},${y1 + offset} ${bend},${y2 + offset} ${x2},${y2}`, x: same ? x1 - (x1 - bend) * 0.75 : bend, y: (y1 + y2) / 2 + offset * 0.75 - 5}];
    });
    return {placed, edges, width: Math.max(280, layers.length * COL_STEP + 60), height: Math.max(240, height)};
});

const selected = computed(() => props.focus && layout.value.placed.get(props.focus.id)?.node);
const selectedNeighbors = computed(() => {
    const set = new Set<string>();
    if (!selected.value) return set;
    set.add(selected.value.id);
    for (const e of layout.value.edges) {
        if (e.edge.from === selected.value.id || e.edge.to === selected.value.id) {
            set.add(e.edge.from);
            set.add(e.edge.to);
        }
    }
    return set;
});
const target = computed(() => entityTarget(selected.value, props.chapters));
const relations = computed(() => props.graph.edges.filter(e => e.from === selected.value?.id || e.to === selected.value?.id));
function toggle(id: string) {
    const ids = new Set(expanded.value);
    if (ids.has(id)) ids.delete(id); else ids.add(id);
    expanded.value = ids;
}
function follow(id: string) {
    const node = props.graph.nodes.get(id);
    if (!node || !selected.value) return;
    if (!layout.value.placed.has(id)) expanded.value = new Set([...expanded.value, selected.value.id]);
    emit("focus", node);
    requestAnimationFrame(() => board.value?.querySelector<HTMLElement>(`[data-tree-id="${CSS.escape(id)}"]`)?.scrollIntoView({block: "nearest", inline: "nearest"}));
}
function onPointerDown(e: PointerEvent) {
    if (e.button !== 0 || !e.isPrimary || !board.value) return;
    if ((e.target as HTMLElement | null)?.closest("button, [data-tree-id]")) return;
    panState = {pointerId: e.pointerId, x: e.clientX, y: e.clientY, scrollLeft: board.value.scrollLeft, scrollTop: board.value.scrollTop};
    panning.value = true;
    board.value.setPointerCapture(e.pointerId);
}
function onPointerMove(e: PointerEvent) {
    if (!panState || panState.pointerId !== e.pointerId || !board.value) return;
    board.value.scrollLeft = panState.scrollLeft - (e.clientX - panState.x);
    board.value.scrollTop = panState.scrollTop - (e.clientY - panState.y);
}
function onPointerUp(e: PointerEvent) {
    if (!panState || panState.pointerId !== e.pointerId) return;
    if (board.value?.hasPointerCapture(e.pointerId)) board.value.releasePointerCapture(e.pointerId);
    panState = undefined;
    panning.value = false;
}
const title = (n: MapEntity) => entityTitle(n, props.chapters, text);
</script>

<template>
    <section class="comparison" data-joined-tree>
        <div
            ref="board"
            class="viewport"
            :class="{panning, 'has-focus': !!selected}"
            tabindex="0"
            :aria-label="text('network.compare')"
            @pointerdown="onPointerDown"
            @pointermove="onPointerMove"
            @pointerup="onPointerUp"
            @pointercancel="onPointerUp"
            @wheel="emit('viewportWheel', $event)"
        >
            <div class="canvas-sizer" :style="{width: layout.width * props.zoom + 'px', height: layout.height * props.zoom + 'px'}">
                <div class="canvas" :style="{width: layout.width + 'px', height: layout.height + 'px', transform: `scale(${props.zoom})`}">
                    <svg :width="layout.width" :height="layout.height" aria-hidden="true">
                        <defs>
                            <marker :id="arrow" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto">
                                <path d="M0 1 L7 4 L0 7" fill="none" stroke="context-stroke" />
                            </marker>
                        </defs>
                        <g
                            v-for="(e, i) in layout.edges"
                            :key="i"
                            :data-from="e.edge.from"
                            :data-to="e.edge.to"
                            :class="{lit: e.edge.from === selected?.id || e.edge.to === selected?.id}"
                        >
                            <path :d="e.path" :marker-end="`url(#${arrow})`" />
                            <title>{{ e.names.join(' · ') }}</title>
                            <text v-if="(paths.has(e.edge.from) && paths.has(e.edge.to)) || (e.edge.label && (e.edge.from === selected?.id || e.edge.to === selected?.id))" :x="e.x" :y="e.y">{{ e.label }}</text>
                        </g>
                    </svg>
                    <Button
                        v-for="p in layout.placed.values()"
                        :key="p.node.id"
                        class="card"
                        size="sm"
                        :data-tree-id="p.node.id"
                        :data-kind="p.node.kind"
                        :class="{lit: selectedNeighbors.has(p.node.id)}"
                        :aria-label="title(p.node)"
                        :aria-pressed="selected?.id === p.node.id"
                        :title="title(p.node)"
                        :style="{left: p.x + 'px', top: p.y + 'px'}"
                        @click="emit('focus', p.node)"
                    >
                        <span class="card-kind"><i class="kind-dot" aria-hidden="true" />{{ text(`relations.${p.node.kind}`) }}</span>
                        <strong>{{ title(p.node) }}</strong>
                    </Button>
                </div>
            </div>
        </div>

        <aside v-if="selected" class="inspector" :data-kind="selected.kind">
            <div class="inspector-head">
                <span class="inspector-kind"><i class="kind-dot" aria-hidden="true" />{{ text(`relations.${selected.kind}`) }}</span>
                <strong>{{ title(selected) }}</strong>
            </div>
            <div class="inspector-actions">
                <Button v-if="expanded.has(selected.id) || [...near.get(selected.id) ?? []].some(id => !layout.placed.has(id))" size="sm" @click="toggle(selected.id)">{{ text(expanded.has(selected.id) ? 'network.fold' : 'network.expand') }}</Button>
                <Button v-if="target" size="sm" variant="ghost" @click="emit('open', target)">{{ text('network.open') }}</Button>
                <Button v-if="writable && !['note', 'chapter'].includes(selected.kind)" size="sm" variant="ghost" @click="emit('edit', selected)">{{ text('relations.extend', {name: title(selected)}) }}</Button>
            </div>
            <ul class="inspector-list">
                <li v-for="(e, i) in relations" :key="i" class="inspector-row">
                    <span class="edge-badge">{{ e.from === selected.id ? '→' : '←' }} {{ edgeTitle(e, text) }}</span>
                    <Button size="sm" variant="ghost" @click="follow(e.from === selected.id ? e.to : e.from)">{{ title(graph.nodes.get(e.from === selected.id ? e.to : e.from)!) }}</Button>
                    <Button v-if="e.draftId || e.via === 'idea'" size="sm" variant="ghost" @click="emit('revise', e.draftId ?? e.to)">{{ text('relations.editDraft') }}</Button>
                </li>
            </ul>
        </aside>
    </section>
</template>

<style scoped src="../relation-colors.css"></style>
<style scoped>
.comparison {
    display: flex;
    flex: 1 1 auto;
    min-height: 0;
    border: 1px solid var(--divider);
    border-radius: var(--radius-panel);
    background: var(--panel-surface);
    overflow: hidden;
    user-select: none;
}

.viewport {
    flex: 1 1 auto;
    min-width: 0;
    min-height: 0;
    overflow: auto;
    cursor: grab;
    background-color: var(--panel-surface);
    background-image: radial-gradient(circle, color-mix(in oklch, var(--text-muted) 20%, transparent) 1px, transparent 1px);
    background-size: 20px 20px;
}

.viewport.panning {
    cursor: grabbing;
}

.canvas-sizer {
    position: relative;
}

.canvas {
    position: relative;
    transform-origin: 0 0;
    transition: transform var(--motion-layout) var(--ease-layout);
}

svg {
    position: absolute;
    inset: 0;
}

g > path {
    fill: none;
    stroke: var(--text-muted);
    stroke-width: 1.25;
    opacity: .55;
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.viewport.has-focus g:not(.lit) > path {
    opacity: .18;
}

.lit > path {
    stroke: var(--accent-main);
    opacity: 1;
    stroke-width: 1.9;
}

text {
    text-anchor: middle;
    font-size: 11px;
    font-weight: 500;
    fill: var(--text-main);
    stroke: var(--panel-surface);
    stroke-width: 4px;
    paint-order: stroke;
    stroke-linejoin: round;
}

.card {
    position: absolute;
    width: 184px;
    height: 48px;
    display: grid;
    align-content: center;
    justify-items: start;
    gap: 2px;
    padding: 4px 10px;
    border: 1px solid var(--divider);
    border-inline-start: 4px solid var(--node-color);
    background: var(--panel-surface);
    box-shadow: var(--elevation-raised);
    transition: border-color var(--motion-fast) var(--ease-layout), box-shadow var(--motion-fast) var(--ease-layout);
}

.viewport.has-focus .card:not(.lit) {
    border-inline-start-color: var(--divider);
    box-shadow: none;
}

.card-kind {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    font-size: var(--text-xs);
    color: var(--text-secondary);
}

.kind-dot {
    display: inline-block;
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: var(--node-color, var(--text-muted));
    flex-shrink: 0;
}

.card strong {
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.card[aria-pressed="true"] {
    outline: 2px solid var(--accent-main);
    outline-offset: -2px;
}

.inspector {
    width: 280px;
    flex-shrink: 0;
    border-left: 1px solid var(--divider);
    border-top: 3px solid var(--node-color, var(--divider));
    background: var(--panel-surface);
    display: flex;
    flex-direction: column;
    min-height: 0;
    overflow: hidden;
    user-select: text;
}

.inspector-head {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 10px 12px 8px;
    border-bottom: 1px solid var(--divider);
    overflow-wrap: anywhere;
}

.inspector-kind {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-size: var(--text-xs);
    color: var(--text-secondary);
}

.inspector-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    padding: 8px 12px;
    border-bottom: 1px solid var(--divider);
}

.inspector-list {
    flex: 1 1 auto;
    min-height: 0;
    overflow-y: auto;
    list-style: none;
    margin: 0;
    padding: 6px 8px;
    display: flex;
    flex-direction: column;
    gap: 4px;
}

.inspector-row {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 4px;
    padding: 3px 4px;
    border-radius: var(--radius-control);
}

.inspector-row:hover {
    background: color-mix(in oklch, var(--text-main) 4%, transparent);
}

.edge-badge {
    font-size: var(--text-xs);
    color: var(--text-secondary);
    background: color-mix(in oklch, var(--text-muted) 12%, transparent);
    padding: 1px 6px;
    border-radius: var(--radius-pill);
}

@container relation (max-width: 780px) {
    .comparison {
        flex-direction: column;
    }

    .inspector {
        width: auto;
        max-height: min(35%, 14rem);
        overflow-y: auto;
        border-left: 0;
        border-top: 2px solid var(--node-color, var(--divider));
    }

    .inspector > * {
        flex: none;
        overflow: visible;
    }
}
</style>
