<script setup lang="ts">
import {computed, nextTick, shallowRef, useId, watch} from "vue";
import {Button, Input, SearchSelect, SegmentedControl, Select, Textarea} from "@notnotype/nb-ui/components";
import type {CanonReads} from "nbook/plugins/canon/shared/reads";
import type {MapEntity} from "../../core/author/relation-map";
import type {AuthorOutputs, PlotAuthorClient} from "../author";
import type {ContentMapNode, ContentMapTarget} from "../content-map";
import {createRelationDrafts} from "../relation-drafts";
import type {DraftRoot, RelationDrafts} from "../relation-drafts";
import {useRelationRows} from "../relation-rows";
import {usePlotText} from "../text";
import RelationBranch from "./RelationBranch.vue";
import RelationNetwork from "./RelationNetwork.vue";
import RelationComparison from "./RelationComparison.vue";
import type {IdeaBoard} from "../idea-board";
import {relationNetwork} from "../relation-network";

const props = defineProps<{reads: CanonReads; client: PlotAuthorClient; chapters: ReadonlyMap<string, ContentMapNode>; ideas?: IdeaBoard; getDrafts?: (create: typeof createRelationDrafts) => RelationDrafts; initialRoot?: MapEntity | null}>();
const emit = defineEmits<{open: [target: ContentMapTarget]}>();
const text = usePlotText();
const drafts = props.getDrafts?.(createRelationDrafts);
const ideaGraph = computed(() => relationNetwork([], props.chapters.keys(), undefined, props.ideas?.board.value));
const writable = computed(() => drafts?.writable.value === true);
const selected = shallowRef<MapEntity | null>(props.initialRoot ?? null);
const comparisons = shallowRef<MapEntity[]>([]);
const columns = computed(() => selected.value ? [selected.value, ...comparisons.value] : comparisons.value);
const focus = shallowRef<MapEntity | null>(props.initialRoot ?? null);
const mode = shallowRef("tree");
const treeZoom = shallowRef(100);
const canvas = shallowRef<HTMLElement | null>(null);
const treeViewport = shallowRef<HTMLElement | null>(null);
const canvasId = useId();
const fullscreen = shallowRef(false);
const fullscreenFailed = shallowRef(false);
const showStarts = shallowRef(false);
const menuTarget = computed(() => fullscreen.value ? `#${CSS.escape(canvasId)}` : undefined);
let panelTrigger: HTMLElement | SVGElement | null = null;

function rememberPanelTrigger() {
    const active = document.activeElement;
    if ((active instanceof HTMLElement || active instanceof SVGElement) && canvas.value?.contains(active) && !active.closest(".floating-panel")) {
        panelTrigger = active;
    }
}

function closePanel() {
    form.value = null;
    adding.value = false;
    const trigger = panelTrigger;
    panelTrigger = null;
    nextTick(() => {
        if (trigger?.isConnected && trigger.getClientRects().length) trigger.focus({preventScroll: true});
        else canvas.value?.focus({preventScroll: true});
    });
}

function toggleCompare() {
    if (adding.value) return closePanel();
    rememberPanelTrigger();
    form.value = null;
    adding.value = true;
}

watch(() => props.initialRoot, root => {
    if (root) primary(root);
});

function syncFullscreen() {
    fullscreen.value = document.fullscreenElement === canvas.value;
}

function closeOnEscape(event: KeyboardEvent) {
    if (event.defaultPrevented) return;
    if (form.value || adding.value) {
        event.preventDefault();
        closePanel();
        return;
    }
    if (fullscreen.value) void document.exitFullscreen();
}

async function toggleFullscreen() {
    fullscreenFailed.value = false;
    try {
        if (fullscreen.value) await document.exitFullscreen();
        else await canvas.value?.requestFullscreen();
    } catch {
        fullscreenFailed.value = true;
    }
}

async function openTarget(target: ContentMapTarget) {
    if (fullscreen.value) await document.exitFullscreen();
    emit("open", target);
}

// 单起点树画布的拖拽平移与快捷键缩放
let treePan: {pointerId: number; x: number; y: number; scrollLeft: number; scrollTop: number} | undefined;
const treePanning = shallowRef(false);
function onTreePointerDown(e: PointerEvent) {
    if (e.button !== 0 || !e.isPrimary || !treeViewport.value) return;
    const el = e.target as HTMLElement | null;
    if (el?.closest("button, a, input, textarea, [role='button'], .floating-zoom")) return;
    treePan = {pointerId: e.pointerId, x: e.clientX, y: e.clientY, scrollLeft: treeViewport.value.scrollLeft, scrollTop: treeViewport.value.scrollTop};
    treePanning.value = true;
    treeViewport.value.setPointerCapture(e.pointerId);
}
function onTreePointerMove(e: PointerEvent) {
    if (!treePan || treePan.pointerId !== e.pointerId || !treeViewport.value) return;
    treeViewport.value.scrollLeft = treePan.scrollLeft - (e.clientX - treePan.x);
    treeViewport.value.scrollTop = treePan.scrollTop - (e.clientY - treePan.y);
}
function onTreePointerUp(e: PointerEvent) {
    if (!treePan || treePan.pointerId !== e.pointerId) return;
    if (treeViewport.value?.hasPointerCapture(e.pointerId)) treeViewport.value.releasePointerCapture(e.pointerId);
    treePan = undefined;
    treePanning.value = false;
}
function onTreeWheel(e: WheelEvent) {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    const step = e.deltaY < 0 ? 15 : -15;
    treeZoom.value = Math.max(50, Math.min(200, treeZoom.value + step));
}

const visited = shallowRef(false);
watch(mode, m => { if (m === "network") visited.value = true; });
const pages = props.reads.useExternalList<{}, AuthorOutputs["relationGraph"]>("relationGraph",
    () => visited.value || columns.value.length > 1 ? {} : null,
    (_, cursor, limit) => props.client.call("relationGraph", {cursor, limit}), 200);
watch(pages.state, state => {
    if (state?.more && !state.stale && !state.error) pages.more();
}, {immediate: true, flush: "post"});
const loadingGraph = computed(() => !pages.state.value || pages.state.value.loading || pages.state.value.more);
const graph = computed(() => relationNetwork(pages.state.value?.items ?? [], props.chapters.keys(), drafts?.board.value, props.ideas?.board.value));

const compareQuery = shallowRef("");
const adding = shallowRef(false);
const compareRows = useRelationRows(props.reads, props.client, () => adding.value ? {query: compareQuery.value} : null);
const compareOptions = computed(() => choices(compareRows, compareQuery.value).filter(n => !columns.value.some(c => c.id === n.id)));
function addColumn(node: MapEntity) {
    if (!selected.value) selected.value = node;
    else if (!columns.value.some(c => c.id === node.id)) comparisons.value = [...comparisons.value, node];
    focus.value = node;
    if (adding.value) closePanel();
    compareQuery.value = "";
}
function dropColumn(id: string) {
    const remaining = columns.value.filter(c => c.id !== id);
    selected.value = remaining[0] ?? null;
    comparisons.value = remaining.slice(1);
    if (focus.value?.id === id) focus.value = selected.value;
}
function primary(node: MapEntity) {
    comparisons.value = comparisons.value.filter(c => c.id !== node.id);
    selected.value = node;
    focus.value = node;
}

const owner = shallowRef<MapEntity | null>(null);
const form = shallowRef<"root" | "note" | "edge" | null>(null);
const editing = shallowRef("");
const confirmRemove = shallowRef(false);
const value = shallowRef("");
const kind = shallowRef<"person" | "line">("person");
const target = shallowRef<MapEntity | null>(null);
const inputArea = shallowRef<HTMLElement | null>(null);
const query = shallowRef(""), targetQuery = shallowRef("");
const roots = useRelationRows(props.reads, props.client, () => ({query: query.value}));
const targets = useRelationRows(props.reads, props.client, () => form.value === "edge" ? {query: targetQuery.value} : null);
function choices(list: typeof roots, filter: string): DraftRoot[] {
    const local = drafts?.board.value.roots.filter(n => n.name.toLocaleLowerCase().includes(filter.trim().toLocaleLowerCase())) ?? [];
    const recorded = (list.state.value?.items ?? []).flatMap(({node}) => {
        const k = node.kind;
        return k === "person" || k === "line" || k === "organization" ? [{...node, kind: k}] : [];
    });
    return [...local, ...recorded];
}
const available = computed(() => choices(roots, query.value));
const possible = computed(() => choices(targets, targetQuery.value).filter(n => n.id !== owner.value?.id));
const options = (nodes: DraftRoot[]) => nodes.map(n => ({value: n.id, label: n.name, description: text(`relations.${n.kind}`)}));
watch(available, nodes => {
    if (!selected.value && !query.value && nodes.length) selected.value = nodes.find(n => n.kind === "person") ?? nodes[0];
}, {immediate: true});
function choose(id: string) {
    const root = available.value.find(n => n.id === id);
    if (root) { primary(root); form.value = null; }
}
function edit(node: MapEntity | null, type: "root" | "edge" | "note", id = "", initial = "") {
    rememberPanelTrigger();
    adding.value = false;
    owner.value = node;
    form.value = type;
    editing.value = id;
    confirmRemove.value = false;
    value.value = initial;
    target.value = null;
    targetQuery.value = "";
    nextTick(() => inputArea.value?.querySelector<HTMLElement>("input,textarea")?.focus());
}
function extend(node: MapEntity) {
    edit(node, node.kind === "person" || node.kind === "line" || node.kind === "organization" ? "edge" : "note");
}
function connect(from: MapEntity, to: MapEntity) {
    edit(from, "edge");
    target.value = to;
}
function revise(id: string) {
    const data = drafts?.board.value;
    const edge = data?.edges.find(e => e.id === id);
    if (edge) { edit(edge.from, "edge", id, edge.label); target.value = edge.to; return; }
    const note = data?.notes.find(n => n.id === id);
    if (note) edit(null, "note", id, note.text);
}
function editRoot() {
    const node = drafts?.board.value.roots.find(n => n.id === selected.value?.id);
    if (!node || node.kind === "organization") return;
    edit(null, "root", node.id, node.name);
    kind.value = node.kind;
}
function submit() {
    const name = value.value.trim();
    if (!name || !drafts || !writable.value) return;
    const board = drafts.board.value, id = editing.value || "local:" + crypto.randomUUID();
    if (form.value === "root") {
        const node = {id, name, kind: kind.value};
        drafts.set(editing.value ? {...board, roots: board.roots.map(n => n.id === id ? node : n), edges: board.edges.map(edge => ({
            ...edge, from: edge.from.id === id ? node : edge.from, to: edge.to.id === id ? node : edge.to,
        }))} : {...board, roots: [...board.roots, node]});
        primary(node);
        query.value = "";
    } else if (form.value === "note") {
        if (editing.value) drafts.set({...board, notes: board.notes.map(n => n.id === id ? {...n, text: name} : n)});
        else if (owner.value) drafts.set({...board, notes: [...board.notes, {owner: owner.value.id, text: name, id}]});
    } else if (form.value === "edge" && owner.value && target.value) {
        const edge = {id, from: owner.value, to: target.value, label: name};
        drafts.set({...board, edges: editing.value ? board.edges.map(e => e.id === id ? edge : e) : [...board.edges, edge]});
    }
    closePanel();
}
function remove() {
    if (!drafts || !writable.value || !editing.value) return;
    const b = drafts.board.value;
    const id = editing.value;
    if (form.value === "root") {
        if (!confirmRemove.value) { confirmRemove.value = true; return; }
        dropColumn(id);
        const removed = new Set([id, ...b.notes.filter(n => n.owner === id).map(n => n.id)]);
        drafts.set({roots: b.roots.filter(n => n.id !== id), edges: b.edges.filter(e => !removed.has(e.from.id) && !removed.has(e.to.id)), notes: b.notes.filter(n => n.owner !== id)});
        query.value = "";
    } else drafts.set({...b, edges: b.edges.filter(e => e.id !== id && e.from.id !== id && e.to.id !== id), notes: b.notes.filter(n => n.id !== id)});
    closePanel();
}
</script>

<template>
    <section :id="canvasId" ref="canvas" class="relation-map" data-relation-map tabindex="-1" @fullscreenchange="syncFullscreen" @keydown.esc="closeOnEscape">
        <div class="view-controls">
            <SegmentedControl v-model="mode" size="sm" :aria-label="text('network.view')" :options="[{value: 'tree', label: text('network.tree')}, {value: 'network', label: text('network.title')}]" />
            <Button class="starts-toggle" variant="ghost" size="sm" :aria-expanded="showStarts" @click="showStarts = !showStarts">{{ text('network.starts') }}</Button>
            <div class="start-controls" :class="{shown: showStarts}">
                <SearchSelect size="sm" class="picker" :teleport-target="menuTarget" :aria-label="text('relations.start')" :placeholder="text('relations.start')" :model-value="selected?.id ?? ''" :selected-label="selected?.name" :filter="false" :options="options(available)" @search="query = $event" @update:model-value="choose" />
                <Button v-if="roots.state.value?.more" variant="ghost" size="sm" @click="roots.more()">{{ text('page.moreUnknown') }}</Button>
                <Button size="sm" variant="ghost" :aria-expanded="adding" @click="toggleCompare">{{ text('network.compare') }}</Button>
                <Button v-if="drafts" size="sm" variant="ghost" :disabled="!writable" @click="edit(null, 'root')">{{ text('relations.newRoot') }}</Button>
                <Button v-if="selected?.id.startsWith('local:')" size="sm" variant="ghost" :disabled="!writable" @click="editRoot">{{ text('relations.editRoot') }}</Button>
            </div>
            <Button size="sm" variant="ghost" class="fullscreen-button" :aria-pressed="fullscreen" @click="toggleFullscreen">
                <span :class="fullscreen ? 'i-lucide-minimize' : 'i-lucide-maximize'" aria-hidden="true" />{{ text(fullscreen ? 'network.exitFullscreen' : 'network.fullscreen') }}
            </Button>
        </div>

        <div v-if="columns.length > 1" class="compare-chips">
            <Button v-for="node in columns" :key="node.id" size="sm" variant="ghost" class="compare-chip" :data-kind="node.kind" :aria-label="text('network.drop', {name: node.name})" @click="dropColumn(node.id)">
                <i class="chip-dot" aria-hidden="true" />{{ node.name }} <span class="chip-x" aria-hidden="true">×</span>
            </Button>
        </div>

        <p v-if="fullscreenFailed" role="alert" class="notice">{{ text('network.fullscreenFailed') }}</p>
        <p v-if="roots.state.value?.error" role="alert" class="notice">{{ text('relations.failed') }} <Button size="sm" @click="reads.retry()">{{ text('page.retry') }}</Button></p>
        <p v-else-if="roots.state.value?.loading && !selected" role="status" class="notice">{{ text('page.loading') }}</p>
        <p v-else-if="!selected" role="status" class="notice">{{ text('relations.empty') }}</p>
        <p v-if="drafts?.status.value === 'saving'" role="status" class="notice">{{ text('ideas.saving') }}</p>
        <div v-if="drafts?.status.value === 'error'" role="alert" class="notice">
            {{ text(drafts.dirty.value ? 'ideas.saveError' : 'ideas.readError', {reason: drafts.error.value}) }}
            <Button v-if="drafts.dirty.value && drafts.error.value !== 'conflict'" size="sm" @click="drafts.flush()">{{ text('page.retry') }}</Button>
            <Button size="sm" @click="drafts.load()">{{ text(drafts.dirty.value ? 'ideas.reload' : 'page.retry') }}</Button>
        </div>

        <div v-if="adding" class="floating-panel compare-popover nb-ui-popover-surface">
            <div class="floating-panel-head">
                <strong>{{ text('network.compare') }}</strong>
                <Button size="sm" variant="ghost" :aria-label="text('ideas.cancel')" @click="closePanel"><span class="i-lucide-x" aria-hidden="true" /></Button>
            </div>
            <div class="floating-panel-body">
                <SearchSelect size="sm" class="picker-full" :teleport-target="menuTarget" :aria-label="text('network.compare')" :placeholder="text('network.compare')" model-value="" :filter="false" :options="options(compareOptions)" @search="compareQuery = $event" @update:model-value="id => { const n = compareOptions.find(c => c.id === id); if (n) addColumn(n) }" />
                <Button v-if="compareRows.state.value?.more" size="sm" variant="ghost" @click="compareRows.more()">{{ text('page.moreUnknown') }}</Button>
                <Button v-if="compareRows.state.value?.error" size="sm" @click="reads.retry()">{{ text('page.retry') }}</Button>
            </div>
        </div>

        <form v-if="form" ref="inputArea" class="floating-panel draft-form nb-ui-popover-surface" @submit.prevent="submit">
            <div class="floating-panel-head">
                <strong>{{ owner ? owner.name : text(form === 'root' ? (editing ? 'relations.editRoot' : 'relations.newRoot') : 'relations.note') }}</strong>
                <Button type="button" size="sm" variant="ghost" :aria-label="text('ideas.cancel')" @click="closePanel"><span class="i-lucide-x" aria-hidden="true" /></Button>
            </div>
            <template v-if="form === 'root'">
                <Select size="sm" :teleport-target="menuTarget" v-model="kind" :aria-label="text('relations.kind')" :options="[{value: 'person', label: text('relations.person')}, {value: 'line', label: text('relations.line')}]" />
                <Input v-model="value" :aria-label="text('relations.name')" :placeholder="text('relations.name')" />
            </template>
            <template v-else>
                <div v-if="!editing && owner && ['person', 'line', 'organization'].includes(owner.kind)" class="tools">
                    <Button size="sm" :variant="form === 'edge' ? 'primary' : 'ghost'" type="button" :aria-pressed="form === 'edge'" @click="edit(owner, 'edge')">{{ text('relations.newEdge') }}</Button>
                    <Button size="sm" :variant="form === 'note' ? 'primary' : 'ghost'" type="button" :aria-pressed="form === 'note'" @click="edit(owner, 'note')">{{ text('relations.newNote') }}</Button>
                </div>
                <template v-if="form === 'edge'">
                    <SearchSelect size="sm" :teleport-target="menuTarget" :aria-label="text('relations.target')" :placeholder="text('relations.target')" :model-value="target?.id ?? ''" :selected-label="target?.name" :filter="false" :options="options(possible)" @search="targetQuery = $event" @update:model-value="id => target = possible.find(n => n.id === id) ?? null" />
                    <Button v-if="targets.state.value?.more" type="button" size="sm" @click="targets.more()">{{ text('page.moreUnknown') }}</Button>
                    <p v-if="targets.state.value?.error" role="alert">{{ text('relations.failed') }} <Button type="button" size="sm" @click="reads.retry()">{{ text('page.retry') }}</Button></p>
                    <Input v-model="value" :aria-label="text('relations.relation')" :placeholder="text('relations.example')" />
                </template>
                <Textarea v-else v-model="value" :rows="2" :aria-label="text('relations.note')" :placeholder="text('ideas.placeholder')" />
            </template>
            <div class="tools">
                <Button type="submit" size="sm" variant="primary" :disabled="!writable || !value.trim() || (form === 'edge' && !target)">{{ text('relations.save') }}</Button>
                <Button type="button" size="sm" variant="ghost" @click="closePanel">{{ text('ideas.cancel') }}</Button>
                <Button v-if="editing" type="button" size="sm" variant="ghost" :disabled="!writable" @click="remove">{{ text(confirmRemove ? 'relations.removeRoot' : 'relations.remove') }}</Button>
            </div>
        </form>

        <div v-if="selected" v-show="mode === 'tree' && columns.length === 1" class="tree-shell">
            <div
                ref="treeViewport"
                class="tree"
                :class="{panning: treePanning}"
                tabindex="0"
                :aria-label="selected.name"
                @pointerdown="onTreePointerDown"
                @pointermove="onTreePointerMove"
                @pointerup="onTreePointerUp"
                @pointercancel="onTreePointerUp"
                @wheel="onTreeWheel"
            >
                <div class="tree-scaled" :style="{transform: `scale(${treeZoom / 100})`}">
                    <RelationBranch :key="selected.id" :node="selected" :focus-id="focus?.id" :path="[]" :chapters="chapters" :reads="reads" :client="client" :drafts="drafts" :idea-graph="ideaGraph" @focus="focus = $event" @open="openTarget" @edit="extend" @revise="revise" />
                </div>
            </div>
            <div class="floating-zoom nb-ui-popover-surface">
                <Button variant="ghost" size="sm" :title="text('network.zoomOut')" :aria-label="text('network.zoomOut')" :disabled="!selected || treeZoom <= 50" @click="treeZoom = Math.max(50, treeZoom - 25)">−</Button>
                <button type="button" class="zoom-readout" :title="text('network.resetZoom')" @click="treeZoom = 100">{{ treeZoom }}%</button>
                <Button variant="ghost" size="sm" :title="text('network.zoomIn')" :aria-label="text('network.zoomIn')" :disabled="!selected || treeZoom >= 200" @click="treeZoom = Math.min(200, treeZoom + 25)">＋</Button>
            </div>
        </div>

        <template v-if="mode === 'network' || columns.length > 1">
            <p v-if="pages.state.value?.error" role="alert" class="notice">{{ text('relations.failed') }} <Button size="sm" @click="reads.retry()">{{ text('page.retry') }}</Button></p>
            <p v-else-if="loadingGraph" role="status" class="notice">{{ text('page.loading') }}</p>
        </template>

        <div v-if="columns.length > 1" v-show="mode === 'tree'" class="comparison-shell">
            <RelationComparison :zoom="treeZoom / 100" :graph="graph" :roots="columns" :focus="focus" :chapters="chapters" :writable="writable" @viewport-wheel="onTreeWheel" @focus="focus = $event" @open="openTarget" @edit="extend" @revise="revise" />
            <div class="floating-zoom nb-ui-popover-surface">
                <Button variant="ghost" size="sm" :title="text('network.zoomOut')" :aria-label="text('network.zoomOut')" :disabled="!selected || treeZoom <= 50" @click="treeZoom = Math.max(50, treeZoom - 25)">−</Button>
                <button type="button" class="zoom-readout" :title="text('network.resetZoom')" @click="treeZoom = 100">{{ treeZoom }}%</button>
                <Button variant="ghost" size="sm" :title="text('network.zoomIn')" :aria-label="text('network.zoomIn')" :disabled="!selected || treeZoom >= 200" @click="treeZoom = Math.min(200, treeZoom + 25)">＋</Button>
            </div>
        </div>

        <RelationNetwork v-if="visited" v-show="mode === 'network'" :active="mode === 'network'" :graph="graph" :ready="!loadingGraph && !pages.state.value?.error" :chapters="chapters" :ideas="ideas" :roots="columns" :focus="focus" :writable="writable" @focus="focus = $event" @compare="addColumn" @connect="connect" @revise="revise" @open="openTarget" />
    </section>
</template>

<style scoped src="../relation-colors.css"></style>
<style scoped>
.relation-map {
    container: relation / inline-size;
    position: relative;
    display: flex;
    flex-direction: column;
    flex: 1 1 auto;
    min-width: 0;
    min-height: 0;
    font-size: var(--text-sm);
    user-select: none;
}

.view-controls,
.start-controls {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
}

.view-controls {
    flex-shrink: 0;
}

.start-controls {
    flex: 1 1 auto;
    min-width: 0;
}

.view-controls .starts-toggle {
    display: none;
}

.fullscreen-button {
    margin-left: auto;
}

.picker {
    flex: 1 1 11rem;
    max-width: 22rem;
}

.picker-full {
    width: 100%;
}

.compare-chips {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px;
    margin-top: 6px;
    flex-shrink: 0;
}

.compare-chip {
    border: 1px solid var(--divider);
    border-radius: var(--radius-pill);
    padding-inline: 8px;
}

.chip-dot {
    display: inline-block;
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: var(--node-color, var(--text-muted));
    margin-right: 4px;
}

.chip-x {
    margin-left: 2px;
    color: var(--text-muted);
}

.notice {
    margin: 6px 0 0;
    font-size: var(--text-xs);
    color: var(--text-secondary);
    flex-shrink: 0;
}

.floating-panel {
    position: absolute;
    top: 42px;
    left: 12px;
    z-index: 30;
    width: min(26rem, calc(100% - 24px));
    padding: 12px;
    display: grid;
    gap: 10px;
}

.floating-panel-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
}

.floating-panel-body {
    display: grid;
    gap: 8px;
}

.tools {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
}

.tree-shell,
.comparison-shell {
    position: relative;
    display: flex;
    flex-direction: column;
    flex: 1 1 auto;
    min-height: 0;
    margin-top: 8px;
}

.tree {
    flex: 1 1 auto;
    min-height: 0;
    max-width: 100%;
    overflow: auto;
    padding: 20px 16px 56px;
    border: 1px solid var(--divider);
    border-radius: var(--radius-panel);
    background-color: var(--panel-surface);
    background-image: radial-gradient(circle, color-mix(in oklch, var(--text-muted) 20%, transparent) 1px, transparent 1px);
    background-size: 20px 20px;
    cursor: grab;
}

.tree.panning {
    cursor: grabbing;
}

.tree-scaled {
    transform-origin: 0 0;
    width: max-content;
    transition: transform var(--motion-layout) var(--ease-layout);
}

.floating-zoom {
    position: absolute;
    right: 12px;
    bottom: 12px;
    z-index: 15;
    display: flex;
    align-items: center;
    gap: 2px;
    padding: 3px 5px;
}

.zoom-readout {
    min-width: 3rem;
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

.relation-map:fullscreen {
    box-sizing: border-box;
    padding: 10px;
    background: var(--page-surface);
    color: var(--text-main);
    display: flex;
    flex-direction: column;
    overflow: hidden;
}

.relation-map:fullscreen > * {
    flex-shrink: 0;
}

.relation-map:fullscreen .tree-shell,
.relation-map:fullscreen .comparison-shell,
.relation-map:fullscreen :deep(.network) {
    flex: 1 1 auto;
    min-height: 0;
}

.relation-map:fullscreen .tree,
.relation-map:fullscreen :deep(.workspace) {
    min-height: 0;
    max-height: none;
    flex: 1 1 auto;
}

@media (max-width: 640px) {
    .view-controls .starts-toggle {
        display: inline-flex;
    }

    .start-controls {
        display: none;
    }

    .start-controls.shown {
        display: flex;
        flex-basis: 100%;
    }

    .floating-panel {
        left: 6px;
        width: calc(100% - 12px);
    }
}
</style>
