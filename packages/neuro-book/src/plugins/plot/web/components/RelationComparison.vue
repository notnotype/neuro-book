<script setup lang="ts">
import {computed, shallowRef, useId} from "vue";
import {Button} from "@notnotype/nb-ui/components";
import type {MapEntity} from "../../core/author/relation-map";
import type {ContentMapNode, ContentMapTarget} from "../content-map";
import {edgeTitle, entityTarget, entityTitle} from "../relation-network";
import type {RelationGraph} from "../relation-network";
import {usePlotText} from "../text";
import {comparisonLayers, comparisonPaths} from "../comparison-layers";

const props = defineProps<{graph:RelationGraph; roots:MapEntity[]; focus:MapEntity | null; chapters:ReadonlyMap<string,ContentMapNode>; writable:boolean}>();
const emit = defineEmits<{focus:[node:MapEntity]; edit:[node:MapEntity]; revise:[id:string]; open:[target:ContentMapTarget]}>();
const text = usePlotText();
const arrow = useId();
const expanded = shallowRef(new Set<string>());
const near = computed(() => {
    const index = new Map<string, Set<string>>();
    for (const {from,to} of props.graph.edges) {
        if (!index.has(from)) index.set(from,new Set());
        if (!index.has(to)) index.set(to,new Set());
        index.get(from)!.add(to); index.get(to)!.add(from);
    }
    return index;
});
const rootIds = computed(() => props.roots.map(n => n.id));
const paths = computed(() => comparisonPaths(rootIds.value,near.value));
// 先看起点之间的联系。共同事件很多时按需展开，避免背景资料淹没主路径。
const preview = computed(() => {
    const counts = new Map<string,number>(), ids = new Set(rootIds.value);
    for (const root of ids) for (const n of near.value.get(root) ?? []) counts.set(n,(counts.get(n) ?? 0)+1);
    const shared = [...counts.keys()].filter(id => counts.get(id)! > 1 && !paths.value.has(id));
    const score = (id:string) => (props.graph.nodes.get(id)?.kind === "event" ? ids.size+1 : 0) + counts.get(id)!;
    const result = shared.sort((a,b) => score(b)-score(a)).slice(0,2);
    for (const root of ids) {
        const named = props.graph.edges.find(e => e.via === "named" && ((e.from === root && !paths.value.has(e.to)) || (e.to === root && !paths.value.has(e.from))));
        if (named) result.push(named.from === root ? named.to : named.from);
    }
    return result;
});
const layout = computed(() => {
    const placed = new Map<string,{node:MapEntity; x:number; y:number}>();
    const layers = comparisonLayers(rootIds.value,paths.value,near.value,expanded.value,preview.value);
    let height = 0;
    layers.forEach((layer,depth) => {
        layer.forEach((id,row) => {
            const node = props.graph.nodes.get(id) ?? props.roots.find(n => n.id === id);
            if (!node) return;
            placed.set(id,{node,x:52+depth*258,y:26+row*66});
        });
        height = Math.max(height, layer.length*66+44);
    });
    const grouped = new Map<string,typeof props.graph.edges>();
    for (const e of props.graph.edges) {
        if (!placed.has(e.from) || !placed.has(e.to)) continue;
        const key = JSON.stringify([e.from,e.to]);
        if (!grouped.has(key)) grouped.set(key,[]);
        grouped.get(key)!.push(e);
    }
    const edges = [...grouped.values()].flatMap(group => {
        const edge = group[0];
        const a = placed.get(edge.from), b = placed.get(edge.to);
        if (!a || !b) return [];
        const forward = b.x > a.x, same = b.x === a.x;
        const x1 = a.x+(forward ? 152 : 0), x2 = b.x+(forward || same ? 0 : 152);
        const y1 = a.y+20, y2 = b.y+20;
        const reciprocal = grouped.has(JSON.stringify([edge.to,edge.from]));
        const offset = reciprocal ? (edge.from < edge.to ? -12 : 12) : 0;
        const bend = same ? x1-40-offset : (x1+x2)/2;
        const names = [...new Set(group.map(e => edgeTitle(e,text)))];
        const shortest = [...names].sort((a,b) => a.length-b.length)[0];
        const label = (shortest.length > 7 ? shortest.slice(0,6)+"…" : shortest) + (names.length > 1 ? " +"+(names.length-1) : "");
        return [{edge,label,names,path:`M${x1},${y1} C${bend},${y1+offset} ${bend},${y2+offset} ${x2},${y2}`, x:same ? x1-(x1-bend)*0.75 : bend, y:(y1+y2)/2+offset*0.75-4}];
    });
    return {placed,edges,width:Math.max(220,layers.length*258),height};
});
const selected = computed(() => props.focus && layout.value.placed.get(props.focus.id)?.node);
const target = computed(() => entityTarget(selected.value,props.chapters));
const relations = computed(() => props.graph.edges.filter(e => e.from === selected.value?.id || e.to === selected.value?.id));
function toggle(id:string) {
    const ids = new Set(expanded.value);
    if (ids.has(id)) ids.delete(id); else ids.add(id);
    expanded.value = ids;
}
function follow(id:string) {
    const node = props.graph.nodes.get(id);
    if (!node || !selected.value) return;
    if (!layout.value.placed.has(id)) expanded.value = new Set([...expanded.value,selected.value.id]);
    emit("focus",node);
    requestAnimationFrame(() => board.value?.querySelector<HTMLElement>(`[data-tree-id="${CSS.escape(id)}"]`)?.scrollIntoView({block:"nearest",inline:"nearest"}));
}
const board = shallowRef<HTMLElement | null>(null);
const title = (n:MapEntity) => entityTitle(n,props.chapters,text);
</script>
<template>
    <section data-joined-tree>
        <div ref="board" class="viewport" tabindex="0" :aria-label="text('network.compare')">
            <div class="canvas" :style="{width:layout.width+'px',height:layout.height+'px'}">
                <svg :width="layout.width" :height="layout.height" aria-hidden="true">
                    <defs><marker :id="arrow" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0 1 L7 4 L0 7" fill="none" stroke="context-stroke"/></marker></defs>
                    <g v-for="(e,i) in layout.edges" :key="i" :data-from="e.edge.from" :data-to="e.edge.to" :class="{lit:e.edge.from === selected?.id || e.edge.to === selected?.id}">
                        <path :d="e.path" :marker-end="`url(#${arrow})`"/><title>{{ e.names.join(' · ') }}</title>
                        <text v-if="(paths.has(e.edge.from) && paths.has(e.edge.to)) || (e.edge.label && (e.edge.from === selected?.id || e.edge.to === selected?.id))" :x="e.x" :y="e.y">{{ e.label }}</text>
                    </g>
                </svg>
                <Button v-for="p in layout.placed.values()" :key="p.node.id" class="card" size="sm" :data-tree-id="p.node.id" :data-kind="p.node.kind" :aria-label="title(p.node)" :aria-pressed="selected?.id === p.node.id" :title="title(p.node)" :style="{left:p.x+'px',top:p.y+'px'}" @click="emit('focus',p.node)"><span>{{ text(`relations.${p.node.kind}`) }}</span><strong>{{ title(p.node) }}</strong></Button>
            </div>
        </div>
        <div v-if="selected" class="inspector">
            <strong>{{ title(selected) }}</strong>
            <Button v-if="expanded.has(selected.id) || [...near.get(selected.id) ?? []].some(id => !layout.placed.has(id))" size="sm" @click="toggle(selected.id)">{{ text(expanded.has(selected.id) ? 'network.fold' : 'network.expand') }}</Button>
            <Button v-if="target" size="sm" @click="emit('open',target)">{{ text('network.open') }}</Button>
            <Button v-if="writable && !['note','chapter'].includes(selected.kind)" size="sm" @click="emit('edit',selected)">{{ text('relations.extend',{name:title(selected)}) }}</Button>
            <ul><li v-for="(e,i) in relations" :key="i">{{ e.from === selected.id ? '→' : '←' }} {{ edgeTitle(e,text) }}
                <Button size="sm" variant="ghost" @click="follow(e.from === selected.id ? e.to : e.from)">{{ title(graph.nodes.get(e.from === selected.id ? e.to : e.from)!) }}</Button>
                <Button v-if="e.draftId || e.via === 'idea'" size="sm" variant="ghost" @click="emit('revise',e.draftId ?? e.to)">{{ text('relations.editDraft') }}</Button>
            </li></ul>
        </div>
    </section>
</template>
<style scoped src="../relation-colors.css"></style>
<style scoped>
.viewport { max-height:54vh; overflow:auto; border:1px solid var(--divider); border-radius:var(--radius-control); margin-top:8px; }
.canvas { position:relative; zoom:var(--relation-zoom, 1); }
svg { position:absolute; inset:0; }
g > path { fill:none; stroke:var(--text-muted); stroke-width:1.2; opacity:.6; }
.lit > path { stroke:var(--accent-main); opacity:1; stroke-width:1.8; }
text { text-anchor:middle; font-size:11px; fill:var(--text-main); stroke:var(--panel-surface); stroke-width:4px; paint-order:stroke; }
.card { position:absolute; width:152px; height:42px; display:grid; align-content:center; justify-items:start; gap:1px; border-inline-start:4px solid var(--node-color); background:var(--panel-surface); }
.card span { font-size:var(--text-xs); color:var(--text-secondary); }
.card strong { max-width:100%; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.card[aria-pressed="true"] { outline:2px solid var(--accent-main); outline-offset:-2px; }
.inspector { margin-top:8px; overflow-wrap:anywhere; }
.inspector ul { max-height:12rem; overflow:auto; padding:4px; }
</style>
