<script setup lang="ts">
import {computed, onMounted, onScopeDispose, shallowRef, watch} from "vue";
import {Button, Input, SegmentedControl} from "@notnotype/nb-ui/components";
import type {MapEntity} from "../../core/author/relation-map";
import type {ContentMapNode, ContentMapTarget} from "../content-map";
import type {IdeaBoard} from "../idea-board";
import {canCompare, edgeTitle, entityTarget, entityTitle} from "../relation-network";
import type {NetworkEdge, RelationGraph} from "../relation-network";
import {usePlotText} from "../text";
import {createNodePull} from "../relation-drag";
import type {Point} from "../relation-drag";

const props = defineProps<{active: boolean; graph: RelationGraph; ready: boolean; chapters: ReadonlyMap<string, ContentMapNode>; ideas?: IdeaBoard; roots: MapEntity[]; focus: MapEntity | null; writable: boolean}>();
const emit = defineEmits<{focus: [node: MapEntity]; compare: [node: MapEntity]; connect: [from: MapEntity, to: MapEntity]; revise: [id: string]; open: [target: ContentMapTarget]}>();
const text = usePlotText();
const graph = computed(() => props.graph);
const kinds = ["person", "organization", "line", "event", "plan", "chapter", "note"] as const;
type EntityKind = typeof kinds[number];

const hovered = shallowRef("");
const scope = shallowRef<"all" | "roots" | "roots2">("all");
const hiddenKinds = shallowRef<ReadonlySet<EntityKind>>(new Set());
const searchQuery = shallowRef("");
const inspectorClosed = shallowRef(false);

watch(() => props.focus?.id, () => { inspectorClosed.value = false; });

function toggleKind(kind: EntityKind) {
    const next = new Set(hiddenKinds.value);
    if (next.has(kind)) next.delete(kind);
    else next.add(kind);
    hiddenKinds.value = next;
}

const roots = computed(() => new Set(props.roots.map(n => n.id)));
const scopeIds = computed(() => {
    if (scope.value === "all") return new Set(graph.value.nodes.keys());
    const ids = new Set(roots.value);
    const expandOnce = (frontier: ReadonlySet<string>) => {
        const added = new Set<string>();
        for (const e of graph.value.edges) {
            if (frontier.has(e.from) && !ids.has(e.to)) { ids.add(e.to); added.add(e.to); }
            if (frontier.has(e.to) && !ids.has(e.from)) { ids.add(e.from); added.add(e.from); }
        }
        return added;
    };
    const hop1 = expandOnce(roots.value);
    if (scope.value === "roots2" && hop1.size) expandOnce(hop1);
    return ids;
});

const kindCounts = computed(() => {
    const counts = new Map<EntityKind, number>();
    for (const id of scopeIds.value) {
        const node = graph.value.nodes.get(id);
        if (node) counts.set(node.kind as EntityKind, (counts.get(node.kind as EntityKind) ?? 0) + 1);
    }
    return counts;
});

const visibleIds = computed(() => {
    if (!hiddenKinds.value.size) return scopeIds.value;
    const result = new Set<string>();
    for (const id of scopeIds.value) {
        const node = graph.value.nodes.get(id);
        if (!node) continue;
        if (!hiddenKinds.value.has(node.kind as EntityKind) || roots.value.has(id) || id === props.focus?.id) result.add(id);
    }
    return result;
});

const selected = computed(() => props.focus && graph.value.nodes.get(props.focus.id));
const activeId = computed(() => hovered.value || selected.value?.id || "");
const incident = computed(() => graph.value.edges.filter(e => e.from === selected.value?.id || e.to === selected.value?.id));
const neighbours = computed(() => new Set(incident.value.flatMap(e => [e.from, e.to])));

const degree = computed(() => {
    const counts = new Map<string, number>();
    for (const e of graph.value.edges) for (const id of [e.from, e.to]) counts.set(id, (counts.get(id) ?? 0) + 1);
    return counts;
});

const title = (node: MapEntity) => entityTitle(node, props.chapters, text);
const relation = (edge: NetworkEdge) => edgeTitle(edge, text);

const searchMatches = computed(() => {
    const q = searchQuery.value.trim().toLocaleLowerCase();
    if (!q) return [];
    const results: MapEntity[] = [];
    for (const id of visibleIds.value) {
        const node = graph.value.nodes.get(id);
        if (!node) continue;
        if (title(node).toLocaleLowerCase().includes(q)) {
            results.push(node);
            if (results.length >= 8) break;
        }
    }
    return results;
});

const points = shallowRef(new Map<string, Point>());
let pendingLayout: Map<string, Point> | undefined;
let motion: ReturnType<typeof createNodePull> | undefined;
let holdingNode = false;
const movingIds = shallowRef(new Set<string>());
const busy = shallowRef(false), layoutError = shallowRef(false), retry = shallowRef(0);

// 标签编辑只更新文字；保持拓扑相同的布局和观察位置。
const topology = computed(() => props.ready ? JSON.stringify([[...graph.value.nodes.keys()], graph.value.edges.map(e => [e.from, e.to])]) : "");
watch([topology, retry], ([key], _, clean) => {
    if (!key) return;
    const data = graph.value;
    layoutError.value = false;
    if (!data.nodes.size) { points.value = new Map(); busy.value = false; return; }
    busy.value = true;
    const worker = new Worker(new URL("../relation-layout.worker.ts", import.meta.url), {type: "module"});
    clean(() => worker.terminate());
    worker.onerror = () => { busy.value = false; layoutError.value = true; worker.terminate(); };
    worker.onmessage = ({data: result}: MessageEvent<{done: boolean; nodes: (Point & {id: string})[]}>) => {
        const positions = new Map(result.nodes.map(p => [p.id, p]));
        if (holdingNode || motion) pendingLayout = positions;
        else points.value = positions;
        if (result.done) { busy.value = false; worker.terminate(); }
    };
    worker.postMessage({ids: [...data.nodes.keys()], pairs: data.edges.map(e => [e.from, e.to])});
}, {immediate: true});

const dots = computed(() => Array.from(visibleIds.value).flatMap(id => {
    const p = points.value.get(id), node = graph.value.nodes.get(id);
    return p && node ? [{node, ...p, radius: Math.min(11, 4 + Math.sqrt(degree.value.get(id) ?? 0) * 1.1)}] : [];
}));
const visibleEdges = computed(() => graph.value.edges.filter(e => visibleIds.value.has(e.from) && visibleIds.value.has(e.to)));

const activeIncident = computed(() => activeId.value ? visibleEdges.value.filter(e => e.from === activeId.value || e.to === activeId.value) : []);
const activeNeighbours = computed(() => {
    const set = new Set<string>();
    if (!activeId.value) return set;
    set.add(activeId.value);
    for (const e of activeIncident.value) { set.add(e.from); set.add(e.to); }
    return set;
});

const adjacentNodes = computed(() => {
    const index = new Map<string, Set<string>>();
    for (const {from, to} of visibleEdges.value) {
        if (!index.has(from)) index.set(from, new Set());
        if (!index.has(to)) index.set(to, new Set());
        index.get(from)!.add(to); index.get(to)!.add(from);
    }
    return index;
});

// 拖动时只重画局部边，弧度仍由全图中同一对端点的边决定。
const bends = computed(() => {
    const groups = new Map<string, NetworkEdge[]>();
    for (const edge of visibleEdges.value) {
        const key = JSON.stringify(edge.from < edge.to ? [edge.from, edge.to] : [edge.to, edge.from]);
        const group = groups.get(key);
        if (group) group.push(edge);
        else groups.set(key, [edge]);
    }
    const result = new Map<NetworkEdge, number>();
    for (const group of groups.values()) {
        if (group.length < 2) continue;
        group.forEach((edge, i) => {
            const side = edge.from < edge.to ? 1 : -1;
            result.set(edge, side * (i - (group.length - 1) / 2) * 24);
        });
    }
    return result;
});

const surface = shallowRef<SVGSVGElement | null>(null);
const center = shallowRef<Point>({x: 0, y: 0}), zoom = shallowRef(1);
const size = shallowRef({width: 640, height: 400});
const fitScale = shallowRef(1);
const angle = shallowRef(0);
let autoFit = true;

function drawEdges(edges: readonly NetworkEdge[], position: (id: string) => Point | undefined) {
    const rest: string[] = [], highlighted: string[] = [];
    const focusKey = activeId.value;
    // 箭头按当前缩放比例归一化，避免放大时箭头过大或缩小时消失。
    const arrowLen = Math.max(3, Math.min(9, 6.5 / Math.max(zoom.value, 0.35)));
    const arrowHalf = arrowLen * 0.42;
    for (const e of edges) {
        const a = position(e.from), b = position(e.to);
        if (!a || !b) continue;
        const batch = focusKey && (e.from === focusKey || e.to === focusKey) ? highlighted : rest;
        const bend = bends.value.get(e) ?? 0;
        let tx = b.x - a.x, ty = b.y - a.y;
        if (bend && (tx || ty)) {
            const length = Math.hypot(tx, ty);
            const cx = (a.x + b.x) / 2 - ty * bend / length;
            const cy = (a.y + b.y) / 2 + tx * bend / length;
            batch.push(`M${a.x},${a.y}Q${cx},${cy} ${b.x},${b.y}`);
            tx = b.x - cx;
            ty = b.y - cy;
        } else batch.push(`M${a.x},${a.y}L${b.x},${b.y}`);
        if (batch === highlighted) {
            const length = Math.hypot(tx, ty);
            if (!length) continue;
            const dx = tx / length, dy = ty / length;
            const inset = Math.min(11, 4 + Math.sqrt(degree.value.get(e.to) ?? 0) * 1.1) + 1.5;
            const x = b.x - dx * inset, y = b.y - dy * inset;
            highlighted.push(`M${x - arrowLen * dx + arrowHalf * dy},${y - arrowLen * dy - arrowHalf * dx}L${x},${y}l${-arrowLen * dx - arrowHalf * dy},${-arrowLen * dy + arrowHalf * dx}`);
        }
    }
    return {rest: rest.join(" "), highlighted: highlighted.join(" ")};
}

const incidentToPull = (e: NetworkEdge) => movingIds.value.has(e.from) || movingIds.value.has(e.to);
const strokes = computed(() => drawEdges(visibleEdges.value.filter(e => !incidentToPull(e)), id => points.value.get(id)));

const activeEdgeLabels = computed(() => {
    if (!activeId.value || movingIds.value.size > 0) return [];
    const items: {key: string; x: number; y: number; text: string}[] = [];
    for (const e of activeIncident.value) {
        const a = points.value.get(e.from), b = points.value.get(e.to);
        if (!a || !b) continue;
        const raw = relation(e);
        if (!raw) continue;
        const bend = bends.value.get(e) ?? 0;
        let x = (a.x + b.x) / 2, y = (a.y + b.y) / 2;
        if (bend) {
            const tx = b.x - a.x, ty = b.y - a.y, length = Math.hypot(tx, ty);
            if (length) {
                const cx = x - ty * bend / length, cy = y + tx * bend / length;
                x = (a.x + 2 * cx + b.x) / 4;
                y = (a.y + 2 * cy + b.y) / 4;
            }
        }
        items.push({key: e.draftId ?? `${e.from}:${e.to}:${raw}`, x, y, text: raw.length > 10 ? raw.slice(0, 9) + "…" : raw});
        if (items.length >= 16) break;
    }
    return items;
});

const field = shallowRef<SVGGElement | null>(null);
const arrived = shallowRef(false);
const movingLines = shallowRef<SVGPathElement | null>(null), movingLit = shallowRef<SVGPathElement | null>(null);
let localEdges: NetworkEdge[] = [];
const elements = new Map<string, SVGGElement>();
let frame = 0, previousFrame = 0, settling = false;
let preference: MediaQueryList | undefined;
const reduced = () => (preference ??= window.matchMedia("(prefers-reduced-motion: reduce)")).matches;

function finishMotion() {
    cancelAnimationFrame(frame);
    frame = 0;
    if (!motion) {
        if (pendingLayout) { points.value = pendingLayout; pendingLayout = undefined; }
        return;
    }
    const next = new Map(pendingLayout ?? points.value);
    for (const [id, p] of motion.particles) if (next.has(id)) next.set(id, {x: p.x, y: p.y});
    points.value = next;
    pendingLayout = undefined;
    motion = undefined;
    movingIds.value = new Set();
    elements.clear(); localEdges = []; settling = false;
    movingLines.value?.removeAttribute("d"); movingLit.value?.removeAttribute("d");
}
function renderPull(now: number) {
    frame = 0;
    if (!motion) return;
    const moving = motion.step(now - previousFrame, reduced());
    previousFrame = now;
    // 每帧仅改局部 SVG；全书标签、背景边和视口不参与拖动积分。
    for (const [id, p] of motion.particles) elements.get(id)?.setAttribute("transform", `translate(${p.x} ${p.y})`);
    const paths = drawEdges(localEdges, id => motion?.particles.get(id) ?? points.value.get(id));
    movingLines.value?.setAttribute("d", paths.rest);
    movingLit.value?.setAttribute("d", paths.highlighted);
    if (moving) frame = requestAnimationFrame(renderPull);
    else if (settling) finishMotion();
}
function schedulePull() {
    if (!frame) { previousFrame = performance.now(); frame = requestAnimationFrame(renderPull); }
}
function startPull(id: string) {
    motion = createNodePull(id, points.value, adjacentNodes.value);
    movingIds.value = new Set(motion.particles.keys());
    localEdges = visibleEdges.value.filter(incidentToPull);
    for (const el of field.value!.querySelectorAll<SVGGElement>("[data-dot]")) {
        const key = el.getAttribute("data-dot")!;
        if (movingIds.value.has(key)) elements.set(key, el);
    }
    autoFit = false;
}

function turn(p: Point, degrees: number): Point {
    const r = degrees * Math.PI / 180, c = Math.cos(r), s = Math.sin(r);
    return {x: c * p.x - s * p.y, y: s * p.x + c * p.y};
}
function rotate(degrees: number) {
    const pivot = points.value.get(selected.value?.id ?? "") ?? center.value;
    const offset = turn({x: center.value.x - pivot.x, y: center.value.y - pivot.y}, -degrees);
    center.value = {x: pivot.x + offset.x, y: pivot.y + offset.y};
    angle.value = (angle.value + degrees) % 360;
    autoFit = false;
}
function fit() {
    let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
    for (const p of dots.value) {
        left = Math.min(left, p.x); right = Math.max(right, p.x); top = Math.min(top, p.y); bottom = Math.max(bottom, p.y);
    }
    if (!Number.isFinite(left)) return;
    angle.value = 0;
    autoFit = true;
    center.value = {x: (left + right) / 2, y: (top + bottom) / 2};
    zoom.value = Math.min(2.5, size.value.width / (right - left + 100), size.value.height / (bottom - top + 84));
    fitScale.value = zoom.value;
}
function focusAndCenter(node: MapEntity) {
    const p = points.value.get(node.id);
    if (p) {
        center.value = {x: p.x, y: p.y};
        if (zoom.value < fitScale.value * 1.4) zoom.value = Math.min(2.2, Math.max(1.1, fitScale.value * 1.5));
        autoFit = false;
    }
    searchQuery.value = "";
    inspectorClosed.value = false;
    emit("focus", node);
}

function clearSearch(event: KeyboardEvent) {
    if (!searchQuery.value) return;
    event.stopPropagation();
    searchQuery.value = "";
}

watch(points, () => { if (autoFit) fit(); });
watch(scope, fit, {flush: "post"});
watch(roots, () => { if (scope.value !== "all") fit(); }, {flush: "post"});

let observer: ResizeObserver | undefined;
onMounted(() => {
    observer = new ResizeObserver(([entry]) => {
        const {width, height} = entry.contentRect;
        if (!width || !height || (width === size.value.width && height === size.value.height)) return;
        size.value = {width, height}; if (autoFit) fit();
    });
    if (surface.value) observer.observe(surface.value);
});
onScopeDispose(() => observer?.disconnect());
onScopeDispose(() => cancelAnimationFrame(frame));

function zoomBy(factor: number, at?: Point) {
    const old = zoom.value, next = Math.max(0.02, Math.min(12, old * factor));
    autoFit = false;
    if (at) {
        const delta = turn(at, -angle.value);
        center.value = {x: center.value.x + delta.x * (1 / old - 1 / next), y: center.value.y + delta.y * (1 / old - 1 / next)};
    }
    zoom.value = next;
}
function wheel(e: WheelEvent) {
    const r = surface.value!.getBoundingClientRect();
    zoomBy(e.deltaY < 0 ? 1.15 : 1 / 1.15, {x: e.clientX - r.left - r.width / 2, y: e.clientY - r.top - r.height / 2});
}

const linking = shallowRef(false), source = shallowRef<MapEntity | null>(null), pointer = shallowRef<Point | null>(null);
function stopLink() { linking.value = false; source.value = null; pointer.value = null; }
watch(() => props.active, active => {
    cancelGesture();
    stopLink();
    if (active && selected.value && !scopeIds.value.has(selected.value.id)) scope.value = "all";
});
function pick(n: MapEntity) {
    if (linking.value) {
        if (!source.value) source.value = n;
        else if (source.value.id !== n.id) { emit("connect", source.value, n); stopLink(); }
    } else {
        inspectorClosed.value = false;
        emit("focus", n);
    }
}

type Gesture = {client: Point; center: Point; from?: string; pointerId: number; mode: "node" | "link" | "pan" | "rotate"; offset: Point; moved: boolean};
let drag: Gesture | undefined;
watch(scope, cancelGesture);
const dragSource = shallowRef("");
const dotAt = (el: Element | null) => el?.closest("[data-dot]")?.getAttribute("data-dot") ?? undefined;

function down(e: PointerEvent) {
    if (e.button !== 0 || !e.isPrimary || drag) return;
    finishMotion();
    const id = dotAt(e.target as Element);
    const mode = e.shiftKey && !linking.value ? "rotate" : id ? (linking.value ? "link" : "node") : "pan";
    holdingNode = mode === "node";
    const p = id && points.value.get(id);
    const cursor = worldAt(e);
    drag = {client: {x: e.clientX, y: e.clientY}, center: center.value, from: id, pointerId: e.pointerId, mode, moved: false,
        offset: p ? {x: p.x - cursor.x, y: p.y - cursor.y} : {x: 0, y: 0}};
    dragSource.value = mode === "link" ? id ?? "" : "";
    surface.value?.setPointerCapture(e.pointerId);
}
function worldAt(e: PointerEvent): Point {
    return new DOMPoint(e.clientX, e.clientY).matrixTransform(field.value!.getScreenCTM()!.inverse());
}
function move(e: PointerEvent) {
    if (!drag) {
        if (source.value && linking.value && e.isPrimary) pointer.value = worldAt(e);
        return;
    }
    if (drag.pointerId !== e.pointerId) return;
    if (drag.mode === "node" && drag.from) {
        if (!drag.moved && Math.hypot(e.clientX - drag.client.x, e.clientY - drag.client.y) < 4) return;
        if (!drag.moved) { startPull(drag.from); drag.moved = true; }
        const pos = worldAt(e);
        motion?.move({x: pos.x + drag.offset.x, y: pos.y + drag.offset.y});
        schedulePull();
    } else if (drag.mode === "rotate") {
        rotate((e.clientX - drag.client.x) * 0.5);
        drag.client = {x: e.clientX, y: e.clientY};
    } else if (drag.mode === "link") {
        pointer.value = worldAt(e);
    } else {
        autoFit = false;
        const d = turn({x: e.clientX - drag.client.x, y: e.clientY - drag.client.y}, -angle.value);
        center.value = {x: drag.center.x - d.x / zoom.value, y: drag.center.y - d.y / zoom.value};
    }
}
const startPoint = computed(() => points.value.get(dragSource.value || source.value?.id || ""));
function end(e: PointerEvent) {
    if (!drag || drag.pointerId !== e.pointerId) return;
    const {from, mode, moved} = drag;
    if (mode === "node" && moved) move(e);
    drag = undefined; holdingNode = false; pointer.value = null; dragSource.value = "";
    if (!from) return;
    if (mode === "node") {
        if (motion) { motion.release(); settling = true; schedulePull(); }
        else {
            finishMotion();
            const n = graph.value.nodes.get(from);
            if (n) { inspectorClosed.value = false; emit("focus", n); }
        }
        return;
    }
    if (mode !== "link") return;
    const to = dotAt(document.elementFromPoint(e.clientX, e.clientY));
    if (!to) return;
    if (from !== to) source.value = graph.value.nodes.get(from) ?? null;
    const n = graph.value.nodes.get(to);
    if (n) pick(n);
}
function cancelGesture() {
    const current = drag;
    drag = undefined; holdingNode = false;
    if (current && surface.value?.hasPointerCapture(current.pointerId)) surface.value.releasePointerCapture(current.pointerId);
    pointer.value = null; dragSource.value = "";
    finishMotion();
}
function lostCapture(e: PointerEvent) {
    if (e.target === surface.value && e.pointerId === drag?.pointerId) cancelGesture();
}
function adjacent(e: NetworkEdge) { return graph.value.nodes.get(e.from === selected.value?.id ? e.to : e.from)!; }
function inspect(node: MapEntity) {
    if (!scopeIds.value.has(node.id)) scope.value = "all";
    if (hiddenKinds.value.has(node.kind as EntityKind)) toggleKind(node.kind as EntityKind);
    focusAndCenter(node);
}
const openTarget = computed(() => entityTarget(selected.value, props.chapters));
const zoomPercent = computed(() => Math.round(zoom.value / Math.max(fitScale.value, 0.01) * 100));

// 按屏幕像素占位，缩放越大可标注的节点越多。焦点与悬停优先。
const labels = computed(() => {
    const {width, height} = size.value, scale = zoom.value;
    const occupied = new Set<string>(), visible = new Set<string>();
    const ranked = dots.value.map(dot => {
        const id = dot.node.id;
        const priority = id === hovered.value ? 5 : id === selected.value?.id ? 4 : roots.value.has(id) ? 3 : neighbours.value.has(id) ? 2 : 1;
        return {dot, priority};
    }).sort((a, b) => b.priority - a.priority || b.dot.radius - a.dot.radius);
    for (const {dot, priority} of ranked) {
        const p = turn({x: dot.x - center.value.x, y: dot.y - center.value.y}, angle.value);
        const x = Math.round(width / 2 + p.x * scale + dot.radius * scale + 4), y = Math.round(height / 2 + p.y * scale);
        if (x < 0 || x > width || y < 0 || y > height) continue;
        if (priority < 3 && scale < fitScale.value * 1.08 && dot.radius < 7) continue;
        const chars = Math.min(title(dot.node).length, 18);
        const cells: string[] = [];
        for (let col = Math.floor(x / 24); col <= Math.floor((x + chars * 12 + 4) / 24); col++) {
            for (let row = Math.floor((y - 9) / 16); row <= Math.floor((y + 7) / 16); row++) cells.push(col + "," + row);
        }
        if (priority < 4 && cells.some(c => occupied.has(c))) continue;
        visible.add(dot.node.id);
        for (const c of cells) occupied.add(c);
    }
    return visible;
});
</script>

<template>
    <section class="network" data-relation-network>
        <div class="bar top-bar">
            <SegmentedControl
                size="sm"
                v-model="scope"
                :aria-label="text('network.scope')"
                :options="[{value: 'all', label: text('network.all')}, {value: 'roots', label: text('network.near')}, {value: 'roots2', label: text('network.near2')}]"
            />
            <div class="bar-right">
                <div class="find-box">
                    <Input
                        v-model="searchQuery"
                        size="sm"
                        class="find-input"
                        :aria-label="text('network.find')"
                        :placeholder="text('network.find')"
                        @keydown.esc="clearSearch"
                        @keydown.enter.prevent="searchMatches[0] && focusAndCenter(searchMatches[0])"
                    />
                    <ul v-if="searchMatches.length" class="find-results nb-ui-popover-surface nb-ui-menu-surface">
                        <li v-for="node in searchMatches" :key="node.id" :data-kind="node.kind">
                            <button type="button" class="find-item nb-ui-menu-item" @click="focusAndCenter(node)">
                                <i class="kind-dot" aria-hidden="true" />
                                <span class="find-name">{{ title(node) }}</span>
                                <span class="find-kind">{{ text(`relations.${node.kind}`) }}</span>
                            </button>
                        </li>
                    </ul>
                </div>
                <Button size="sm" :variant="linking ? 'primary' : 'ghost'" :disabled="!writable" :aria-pressed="linking" @click="linking ? stopLink() : linking = true">
                    <span class="i-lucide-git-commit-horizontal" aria-hidden="true" />{{ text('network.link') }}
                </Button>
            </div>
        </div>

        <p v-if="layoutError" role="alert" class="status-banner">{{ text('relations.failed') }} <Button size="sm" @click="retry++">{{ text('page.retry') }}</Button></p>
        <p v-else-if="busy" role="status" class="status-banner" :class="{'sr-only': dots.length}">{{ text('page.loading') }}</p>
        <p v-else-if="ready && !dots.length" role="status" class="status-banner">{{ text('relations.noBranches') }}</p>
        <p v-if="ideas?.status.value === 'error'" role="alert" class="status-banner">
            {{ text(ideas.dirty.value ? 'ideas.saveError' : 'ideas.readError', {reason: ideas.error.value}) }}
            <Button v-if="ideas.dirty.value && ideas.error.value !== 'conflict'" size="sm" @click="ideas.flush()">{{ text('page.retry') }}</Button>
            <Button size="sm" @click="ideas.load()">{{ text(ideas.dirty.value ? 'ideas.reload' : 'page.retry') }}</Button>
        </p>
        <p v-if="linking" role="status" class="link-banner">{{ source ? text('network.pickTarget', {name: title(source)}) : text('network.pickPair') }}</p>

        <div class="workspace">
            <div class="canvas-pane">
                <svg
                    ref="surface"
                    class="surface"
                    :class="{'has-focus': !!activeId}"
                    :aria-label="text('network.title')"
                    @wheel.prevent="wheel"
                    @pointerdown="down"
                    @pointermove="move"
                    @pointerup="end"
                    @pointercancel="cancelGesture"
                    @lostpointercapture="lostCapture"
                    @keydown.esc="cancelGesture(); stopLink()"
                >
                    <g :transform="`translate(${size.width / 2} ${size.height / 2})`">
                        <g :class="{arriving: active && dots.length > 0, arrived}" @animationend.self="arrived = true">
                            <g ref="field" :transform="`rotate(${angle}) scale(${zoom}) translate(${-center.x} ${-center.y})`">
                                <path class="lines" :d="strokes.rest" />
                                <path class="lit" :d="strokes.highlighted" />
                                <path ref="movingLines" class="lines" />
                                <path ref="movingLit" class="lit" />
                                <line v-if="pointer && startPoint" class="lit" :x1="startPoint.x" :y1="startPoint.y" :x2="pointer.x" :y2="pointer.y" />
                                <g v-if="activeEdgeLabels.length" class="edge-labels">
                                    <g v-for="el in activeEdgeLabels" :key="el.key" :transform="`translate(${el.x} ${el.y}) rotate(${-angle}) scale(${1 / zoom})`">
                                        <text class="edge-label" y="3">{{ el.text }}</text>
                                    </g>
                                </g>
                                <g
                                    v-for="p in dots"
                                    :key="p.node.id"
                                    :data-dot="p.node.id"
                                    :data-kind="p.node.kind"
                                    :transform="`translate(${p.x} ${p.y})`"
                                    role="button"
                                    tabindex="0"
                                    :aria-label="title(p.node)"
                                    :aria-pressed="selected?.id === p.node.id"
                                    :class="{
                                        pinned: roots.has(p.node.id),
                                        chosen: selected?.id === p.node.id || source?.id === p.node.id,
                                        'lit-node': activeNeighbours.has(p.node.id),
                                    }"
                                    @pointerenter="hovered = p.node.id"
                                    @pointerleave="hovered = ''"
                                    @focus="hovered = p.node.id"
                                    @blur="hovered = ''"
                                    @click="$event.detail === 0 && pick(p.node)"
                                    @keydown.enter.prevent="pick(p.node)"
                                    @keydown.space.prevent="pick(p.node)"
                                >
                                    <title>{{ title(p.node) }}</title>
                                    <circle v-if="selected?.id === p.node.id || hovered === p.node.id" class="halo" :r="p.radius + 5" />
                                    <circle class="hit" :r="p.radius + 3.5" />
                                    <rect v-if="p.node.kind === 'organization'" class="dot" :x="-p.radius * 0.88" :y="-p.radius * 0.88" :width="p.radius * 1.76" :height="p.radius * 1.76" rx="1.6" transform="rotate(45)" />
                                    <rect v-else-if="p.node.kind === 'line'" class="dot" :x="-p.radius * 0.9" :y="-p.radius * 0.9" :width="p.radius * 1.8" :height="p.radius * 1.8" :rx="p.radius * 0.35" />
                                    <rect v-else-if="p.node.kind === 'chapter'" class="dot" :x="-p.radius * 0.76" :y="-p.radius * 0.94" :width="p.radius * 1.52" :height="p.radius * 1.88" rx="1.5" />
                                    <polygon v-else-if="p.node.kind === 'note'" class="dot" :points="`0,${-p.radius * 1.15} ${p.radius * 1.15},0 0,${p.radius * 1.15} ${-p.radius * 1.15},0`" />
                                    <circle v-else class="dot" :r="p.radius" />
                                    <text v-if="labels.has(p.node.id)" class="node-label" :transform="`rotate(${-angle}) scale(${1 / zoom})`" :x="p.radius * zoom + 4" y="4">{{ title(p.node).length > 18 ? title(p.node).slice(0, 17) + '…' : title(p.node) }}</text>
                                </g>
                            </g>
                        </g>
                    </g>
                </svg>

                <div class="floating-legend nb-ui-popover-surface" role="group" :aria-label="text('network.legend')">
                    <button
                        v-for="kind in kinds"
                        :key="kind"
                        type="button"
                        class="legend-chip"
                        :data-kind="kind"
                        :class="{muted: hiddenKinds.has(kind)}"
                        :aria-pressed="!hiddenKinds.has(kind)"
                        :title="text('network.toggleKind', {name: text(`relations.${kind}`)})"
                        @click="toggleKind(kind)"
                    >
                        <i aria-hidden="true" />
                        <span>{{ text(`relations.${kind}`) }}</span>
                        <em v-if="kindCounts.get(kind)" class="legend-count">{{ kindCounts.get(kind) }}</em>
                    </button>
                </div>

                <div class="floating-controls nb-ui-popover-surface">
                    <Button size="sm" variant="ghost" :title="text('network.zoomOut')" :aria-label="text('network.zoomOut')" @click="zoomBy(1 / 1.3)">−</Button>
                    <button type="button" class="zoom-readout" :title="text('ideas.all')" @click="fit">{{ zoomPercent }}%</button>
                    <Button size="sm" variant="ghost" :title="text('network.zoomIn')" :aria-label="text('network.zoomIn')" @click="zoomBy(1.3)">＋</Button>
                    <span class="pill-sep" aria-hidden="true" />
                    <Button size="sm" variant="ghost" :aria-label="text('network.left')" :title="text('network.left')" @click="rotate(-15)">↶</Button>
                    <Button size="sm" variant="ghost" :aria-label="text('network.right')" :title="text('network.right')" @click="rotate(15)">↷</Button>
                    <Button v-if="angle" size="sm" variant="ghost" @click="rotate(-angle)">{{ text('network.resetAngle') }}</Button>
                    <span class="pill-sep" aria-hidden="true" />
                    <Button size="sm" variant="ghost" @click="fit">{{ text('ideas.all') }}</Button>
                </div>
            </div>

            <aside v-if="selected && !inspectorClosed" class="details" :data-kind="selected.kind">
                <div class="details-header">
                    <div class="details-title">
                        <span class="details-kind"><i class="kind-dot" aria-hidden="true" />{{ text(`relations.${selected.kind}`) }}</span>
                        <strong>{{ title(selected) }}</strong>
                    </div>
                    <Button size="sm" variant="ghost" :aria-label="text('network.closeDetails')" :title="text('network.closeDetails')" @click="inspectorClosed = true">
                        <span class="i-lucide-x" aria-hidden="true" />
                    </Button>
                </div>
                <div v-if="(canCompare(selected) && !roots.has(selected.id)) || openTarget" class="details-actions">
                    <Button v-if="canCompare(selected) && !roots.has(selected.id)" size="sm" @click="emit('compare', selected)">{{ text('network.pin') }}</Button>
                    <Button v-if="openTarget" size="sm" variant="ghost" @click="emit('open', openTarget)">{{ text('network.open') }}</Button>
                </div>
                <ul class="details-list">
                    <li v-for="(e, i) in incident" :key="e.draftId ?? i" class="details-row">
                        <span class="edge-badge">{{ e.from === selected.id ? '→' : '←' }} {{ relation(e) }}</span>
                        <Button size="sm" variant="ghost" class="target-btn" @click="inspect(adjacent(e))">{{ title(adjacent(e)) }}</Button>
                        <Button v-if="e.draftId" size="sm" variant="ghost" @click="emit('revise', e.draftId)">{{ text('relations.editDraft') }}</Button>
                    </li>
                </ul>
            </aside>
        </div>
    </section>
</template>

<style scoped src="../relation-colors.css"></style>
<style scoped>
.network {
    margin-top: 8px;
    border: 1px solid var(--divider);
    border-radius: var(--radius-panel);
    background: var(--panel-surface);
    display: flex;
    flex-direction: column;
    flex: 1 1 auto;
    min-height: 0;
    overflow: hidden;
    user-select: none;
}

.top-bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 6px 10px;
    border-bottom: 1px solid var(--divider);
    background: var(--strip-surface, var(--panel-surface));
    flex-shrink: 0;
}

.bar-right {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
}

.find-box {
    position: relative;
    width: 11.5rem;
    max-width: 44vw;
}

.find-input {
    width: 100%;
}

.find-box:not(:focus-within) .find-results {
    display: none;
}

.find-results {
    position: absolute;
    top: calc(100% + 4px);
    right: 0;
    width: 16rem;
    max-width: 80vw;
    z-index: 20;
    list-style: none;
    margin: 0;
    padding: 4px;
}

.find-item {
    display: flex;
    align-items: center;
    gap: 6px;
    width: 100%;
    text-align: left;
    border: 0;
    background: transparent;
    color: var(--text-main);
    cursor: pointer;
}

.find-item:hover {
    background: var(--overlay-item-active);
}

.find-name {
    flex: 1 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.find-kind {
    font-size: var(--text-xs);
    color: var(--text-muted);
    flex-shrink: 0;
}

.status-banner,
.link-banner {
    margin: 0;
    padding: 5px 10px;
    font-size: var(--text-xs);
    color: var(--text-secondary);
    border-bottom: 1px solid var(--divider);
    flex-shrink: 0;
}

.link-banner {
    background: color-mix(in oklch, var(--accent-main) 10%, var(--panel-surface));
    color: var(--text-main);
}

.workspace {
    position: relative;
    display: flex;
    flex: 1 1 auto;
    min-height: 0;
    overflow: hidden;
}

.canvas-pane {
    position: relative;
    flex: 1 1 auto;
    min-width: 0;
    min-height: 0;
    background-color: var(--panel-surface);
    background-image: radial-gradient(circle, color-mix(in oklch, var(--text-muted) 22%, transparent) 1px, transparent 1px);
    background-size: 20px 20px;
}

.surface {
    width: 100%;
    height: 100%;
    display: block;
    touch-action: none;
    cursor: grab;
}

.surface:active {
    cursor: grabbing;
}

.lines,
.lit {
    fill: none;
    stroke: var(--text-muted);
    opacity: .42;
    stroke-width: 1;
    vector-effect: non-scaling-stroke;
    pointer-events: none;
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.surface.has-focus .lines {
    opacity: .12;
}

.lit {
    stroke: var(--accent-main);
    opacity: .95;
    stroke-width: 1.75;
}

[data-dot] {
    cursor: grab;
    transition: opacity var(--motion-fast) var(--ease-layout);
}

[data-dot]:active {
    cursor: grabbing;
}

.surface.has-focus [data-dot]:not(.lit-node) {
    opacity: .22;
}

@media (prefers-reduced-motion: no-preference) {
    .arriving:not(.arrived) {
        transform-origin: 0 0;
        animation: unfold 460ms cubic-bezier(.2, .72, .25, 1);
    }
    @keyframes unfold {
        from { transform: rotate(-4deg) scale(.96); }
        to { transform: rotate(0) scale(1); }
    }
}

.halo {
    fill: color-mix(in oklch, var(--node-color) 20%, transparent);
    pointer-events: none;
}

.hit {
    fill: transparent;
}

.dot {
    fill: var(--node-color);
}

[data-kind="plan"] .dot {
    fill: var(--panel-surface);
    stroke: var(--node-color);
    stroke-width: 2;
    stroke-dasharray: 2.5 2;
}

.pinned .hit,
.chosen .hit,
[data-dot]:focus-visible .hit {
    stroke: var(--text-main);
    stroke-width: 1.2;
}

.chosen .hit {
    stroke: var(--accent-main);
    stroke-width: 2;
}

.node-label {
    fill: var(--text-main);
    font-size: 12px;
    font-weight: 500;
    pointer-events: none;
    paint-order: stroke;
    stroke: var(--panel-surface);
    stroke-width: 3.5px;
    stroke-linejoin: round;
}

.edge-labels {
    pointer-events: none;
}

.edge-label {
    text-anchor: middle;
    fill: var(--accent-text, var(--text-main));
    font-size: 10.5px;
    font-weight: 500;
    paint-order: stroke;
    stroke: var(--panel-surface);
    stroke-width: 4px;
    stroke-linejoin: round;
}

.floating-legend {
    position: absolute;
    left: 10px;
    bottom: 10px;
    z-index: 10;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 2px;
    padding: 3px 5px;
    max-width: calc(100% - 20rem);
}

.legend-chip {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 3px 6px;
    border: 0;
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--text-secondary);
    font-size: var(--text-xs);
    cursor: pointer;
    transition: opacity var(--motion-fast) var(--ease-layout), background-color var(--motion-fast) var(--ease-layout);
}

.legend-chip:hover {
    background: var(--overlay-item-active);
    color: var(--text-main);
}

.legend-chip.muted {
    opacity: .38;
    text-decoration: line-through;
}

.legend-chip i,
.kind-dot {
    display: inline-block;
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--node-color);
    border: 1.5px solid var(--node-color);
    flex-shrink: 0;
}

.legend-chip[data-kind="organization"] i {
    border-radius: 1.5px;
    transform: rotate(45deg) scale(0.85);
}

.legend-chip[data-kind="line"] i {
    border-radius: 2px;
}

.legend-chip[data-kind="chapter"] i {
    border-radius: 1.5px;
    width: 7px;
    height: 9px;
}

.legend-chip[data-kind="note"] i {
    border-radius: 0;
    transform: rotate(45deg) scale(0.82);
}

.legend-chip[data-kind="plan"] i {
    background: transparent;
    border-style: dashed;
}

.legend-count {
    font-style: normal;
    font-variant-numeric: tabular-nums;
    font-size: var(--text-2xs);
    color: var(--text-muted);
}

.floating-controls {
    position: absolute;
    right: 10px;
    bottom: 10px;
    z-index: 10;
    display: flex;
    align-items: center;
    gap: 2px;
    padding: 3px 5px;
}

.zoom-readout {
    min-width: 3.1rem;
    padding: 2px 4px;
    border: 0;
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--text-secondary);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    text-align: center;
    cursor: pointer;
}

.zoom-readout:hover {
    background: var(--overlay-item-active);
    color: var(--text-main);
}

.pill-sep {
    width: 1px;
    height: 14px;
    background: var(--divider);
    margin-inline: 2px;
}

.details {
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

.details-header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 8px;
    padding: 10px 10px 8px 12px;
    border-bottom: 1px solid var(--divider);
}

.details-title {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
    overflow-wrap: anywhere;
}

.details-kind {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-size: var(--text-xs);
    color: var(--text-secondary);
}

.details-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    padding: 8px 12px;
    border-bottom: 1px solid var(--divider);
}

.details-list {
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

.details-row {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 4px;
    padding: 3px 4px;
    border-radius: var(--radius-control);
}

.details-row:hover {
    background: color-mix(in oklch, var(--text-main) 4%, transparent);
}

.edge-badge {
    font-size: var(--text-xs);
    color: var(--text-secondary);
    background: color-mix(in oklch, var(--text-muted) 12%, transparent);
    padding: 1px 6px;
    border-radius: var(--radius-pill);
}

.target-btn {
    max-width: 100%;
    text-align: left;
}

@container relation (max-width: 780px) {
    .workspace {
        flex-direction: column;
    }

    .floating-legend {
        position: static;
        flex: none;
        flex-wrap: nowrap;
        overflow-x: auto;
        max-width: none;
        border: 0;
        border-top: 1px solid var(--divider);
        border-radius: 0;
        box-shadow: none;
        backdrop-filter: none;
        background: var(--panel-surface);
        padding: 4px 8px;
    }

    .legend-chip {
        flex: none;
        white-space: nowrap;
    }

    .canvas-pane {
        display: flex;
        flex-direction: column;
    }

    .surface {
        flex: 1 1 0;
        min-height: 0;
        height: 0;
    }

    .floating-controls {
        bottom: auto;
        top: 8px;
        right: 8px;
        max-width: calc(100% - 16px);
        flex-wrap: wrap;
        justify-content: flex-end;
    }

    .details {
        width: auto;
        max-height: min(28%, 8.5rem);
        overflow-y: auto;
        border-left: 0;
        border-top: 2px solid var(--node-color, var(--divider));
    }

    .details > * {
        flex: none;
        overflow: visible;
    }
}
</style>
