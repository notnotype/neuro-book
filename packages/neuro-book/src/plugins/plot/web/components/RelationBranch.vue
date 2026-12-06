<script setup lang="ts">
import {computed, shallowRef} from "vue";
import {Button} from "@notnotype/nb-ui/components";
import type {CanonReads} from "nbook/plugins/canon/shared/reads";
import type {MapEntity, RelationRow} from "../../core/author/relation-map";
import type {PlotAuthorClient} from "../author";
import type {ContentMapNode, ContentMapTarget} from "../content-map";
import type {RelationDrafts} from "../relation-drafts";
import {useRelationRows} from "../relation-rows";
import {usePlotText} from "../text";
import type {relationNetwork} from "../relation-network";

const props = defineProps<{node: MapEntity; focusId?: string; path: readonly string[]; reads: CanonReads; client: PlotAuthorClient; chapters: ReadonlyMap<string, ContentMapNode>; drafts?: RelationDrafts; draftId?: string; ideaGraph: ReturnType<typeof relationNetwork>}>();
const emit = defineEmits<{open: [target: ContentMapTarget]; focus: [node: MapEntity]; edit: [node: MapEntity]; revise: [id: string]}>();
const text = usePlotText();
const expanded = shallowRef(!props.path.length);
const limit = shallowRef(50);
const cycle = computed(() => props.path.includes(props.node.id));
const manualOnly = computed(() => props.node.kind === "note" || props.node.kind === "chapter");
const leaf = computed(() => cycle.value || (manualOnly.value && !draftRows.value.length));
const chapter = computed(() => props.node.kind === "chapter" ? props.chapters.get(props.node.name) : undefined);
const list = useRelationRows(props.reads, props.client, () => expanded.value && !cycle.value && !manualOnly.value && !props.node.id.startsWith("local:") ? {parent: props.node.id} : null);
const draftRows = computed(() => {
    const rows: (RelationRow & {draftId?: string})[] = [];
    const data = props.drafts?.board.value;
    for (const edge of data?.edges ?? []) {
        const incoming = edge.to.id === props.node.id;
        if (!incoming && edge.from.id !== props.node.id) continue;
        const other = incoming ? edge.from : edge.to;
        const live = props.ideaGraph.nodes.get(other.id);
        if (other.id.startsWith("idea:") && !live) continue;
        const note = other.kind === "note" && data?.notes.find(n => n.id === other.id);
        rows.push({node: live ?? (note ? {...other, name:note.text} : other), via: "named", label: edge.label, incoming, draftId: edge.id});
    }
    for (const n of data?.notes ?? []) if (n.owner === props.node.id) rows.push({node: {kind: "note", id: n.id, name: n.text}, draftId: n.id});
    if (manualOnly.value) for (const e of props.ideaGraph.edges) {
        const incoming = e.to === props.node.id;
        if (!incoming && e.from !== props.node.id) continue;
        const node = props.ideaGraph.nodes.get(incoming ? e.from : e.to);
        if (node) rows.push({node, via:"named", label:text(e.via === "causes" ? "ideas.causes" : "ideas.related"), incoming});
    }
    return rows;
});
const rows = computed<readonly (RelationRow & {draftId?: string})[]>(() => [...draftRows.value, ...list.state.value?.items ?? []]);
const groups = computed(() => {
    const all = rows.value.slice(0, limit.value);
    return (["named", "line", "participant", "chapter", "event", "note"] as const).map(kind => ({
        kind, rows: all.filter(r => (r.node.kind === "note" ? "note" : r.node.kind === "chapter" ? "chapter" : r.via) === kind),
    })).filter(group => group.rows.length > 0);
});
const closed = shallowRef<ReadonlySet<string>>(new Set(props.node.kind === "line" ? ["participant"] : props.node.kind === "person" || props.node.kind === "organization" ? ["event"] : []));
function toggleGroup(kind: string) {
    const next = new Set(closed.value);
    if (next.has(kind)) next.delete(kind);
    else next.add(kind);
    closed.value = next;
}
function more() {
    limit.value += 50;
    if (rows.value.length < limit.value && list.state.value?.more) list.more();
}
// 手工边保存引用。条目改名以后显示现在的名字，条目缺失时仍能辨认原先的构思。
const referenced = props.reads.useRead("entry", () => props.draftId && !props.node.id.startsWith("local:") && ["person","organization","line"].includes(props.node.kind) ? {id: props.node.id, mode: "actual"} : null);
const title = computed(() => props.node.kind === "chapter" ? text("map.chapter", {id: props.node.name, title: chapter.value?.label ?? ""}) : referenced.value?.data?.view?.name ?? props.node.name);
const keyOf = (r: RelationRow & {draftId?: string}) => r.draftId ?? JSON.stringify([r.node.id, r.via, r.label, r.incoming]);
</script>

<template>
    <div class="branch" :data-rel-node="node.id">
        <div class="box" :class="{root: !path.length, focused: focusId === node.id}" @click="emit('focus', node)">
            <span class="kind">{{ text('relations.' + node.kind as `relations.${MapEntity['kind']}`) }}<template v-if="cycle"> · {{ text('relations.cycle') }}</template></span>
            <Button v-if="!leaf" size="sm" variant="ghost" class="label" :aria-expanded="expanded" @click="expanded = !expanded">{{ title }} <span :class="expanded ? 'i-lucide-chevron-down' : 'i-lucide-chevron-right'" /></Button>
            <Button v-else-if="chapter?.target" size="sm" variant="ghost" class="label" @click="emit('open', chapter.target)">{{ title }}</Button>
            <Button v-else size="sm" variant="ghost" class="plain">{{ title }}</Button>
            <div class="actions">
                <Button v-if="!leaf && chapter?.target" size="sm" variant="ghost" @click="emit('open',chapter.target)">{{ text('network.open') }}</Button>
                <Button v-if="!leaf && !manualOnly && drafts" size="sm" variant="ghost" :aria-label="text('relations.extend', {name: title})" :title="text('relations.extend', {name: title})" @click="expanded = true; emit('edit', node)">＋</Button>
                <Button v-if="node.kind === 'event' || node.kind === 'plan'" size="sm" variant="ghost" @click="emit('open', {kind: 'change', id: node.id})">{{ text('relations.details') }}</Button>
                <Button v-if="draftId" size="sm" variant="ghost" @click="emit('revise', draftId)">{{ text('relations.editDraft') }}</Button>
            </div>
        </div>
        <div v-if="expanded && !leaf" class="limbs">
            <section v-for="group in groups" :key="group.kind">
            <Button variant="ghost" size="sm" class="group-label" :aria-expanded="!closed.has(group.kind)" @click="toggleGroup(group.kind)">{{ text(`relations.group.${group.kind}`) }} <span :class="closed.has(group.kind) ? 'i-lucide-chevron-right' : 'i-lucide-chevron-down'" /></Button>
            <ul v-if="!closed.has(group.kind)">
            <li v-for="r in group.rows" :key="keyOf(r)">
                <span v-if="r.label || r.node.kind === 'chapter'" class="edge">{{ r.incoming ? '←' : '→' }} {{ r.label || text(r.via === 'told' ? 'relations.edge.told' : 'relations.edge.placed') }}<template v-if="r.draftId && r.label"> · {{ text('relations.draft') }}</template></span>
                <RelationBranch :node="r.node" :draft-id="r.draftId" :focus-id="focusId" :path="[...path, node.id]" :reads="reads" :client="client" :chapters="chapters" :drafts="drafts" :idea-graph="ideaGraph" @focus="emit('focus', $event)" @open="emit('open', $event)" @edit="emit('edit', $event)" @revise="emit('revise', $event)" />
            </li>
            </ul></section>
            <p v-if="list.state.value?.error" role="alert">{{ text('relations.failed') }} <Button size="sm" @click="reads.retry()">{{ text('page.retry') }}</Button></p>
            <p v-else-if="list.state.value?.loading" role="status">{{ text('page.loading') }}</p>
            <p v-else-if="!rows.length" class="empty">{{ text('relations.noBranches') }}</p>
            <Button v-if="rows.length > limit || list.state.value?.more" size="sm" variant="ghost" @click="more">{{ text('page.moreUnknown') }}</Button>
        </div>
    </div>
</template>

<style scoped>
.branch { display:flex; align-items:flex-start; width:max-content; font-size:var(--text-sm); }
.box { display:flex; flex-direction:column; align-items:flex-start; width:max-content; max-width:14rem; min-width:7rem; border:1px solid var(--divider); padding:6px 10px; border-radius:var(--radius-control); background:var(--panel-surface); }
.root { border-inline-start:3px solid var(--accent-main); }
.box.focused { outline:2px solid var(--accent-main); outline-offset:-2px; }
.kind,.edge,.empty { font-size:var(--text-xs); color:var(--text-secondary); }
.edge { display:block; padding:0 0 3px; max-width:14rem; overflow-wrap:anywhere; }
.label,.plain { height:auto; min-height:24px; white-space:normal; overflow-wrap:anywhere; text-align:start; padding:2px 0; }
.actions { display:flex; align-items:center; }
.limbs { padding-left:20px; margin-left:12px; border-left:1px solid var(--divider); }
.limbs li { position:relative; padding:0 0 9px; }
.limbs li::before { content:""; position:absolute; left:-20px; top:10px; width:16px; border-top:1px solid var(--divider); }
.group-label { color:var(--accent-text); padding-inline:0; margin-bottom:3px; }
.box:has(+ .limbs) { position:relative; }
.box:has(+ .limbs)::after { content:""; position:absolute; left:100%; top:16px; width:13px; border-top:1px solid var(--divider); }
@container relation (max-width: 400px) { .branch { flex-direction:column; } .limbs { margin-top:5px; } .box:has(+ .limbs)::after { display:none; } }
</style>
