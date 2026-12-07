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
        rows.push({node: live ?? (note ? {...other, name: note.text} : other), via: "named", label: edge.label, incoming, draftId: edge.id});
    }
    for (const n of data?.notes ?? []) if (n.owner === props.node.id) rows.push({node: {kind: "note", id: n.id, name: n.text}, draftId: n.id});
    if (manualOnly.value) for (const e of props.ideaGraph.edges) {
        const incoming = e.to === props.node.id;
        if (!incoming && e.from !== props.node.id) continue;
        const node = props.ideaGraph.nodes.get(incoming ? e.from : e.to);
        if (node) rows.push({node, via: "named", label: text(e.via === "causes" ? "ideas.causes" : "ideas.related"), incoming});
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
const referenced = props.reads.useRead("entry", () => props.draftId && !props.node.id.startsWith("local:") && ["person", "organization", "line"].includes(props.node.kind) ? {id: props.node.id, mode: "actual"} : null);
const title = computed(() => props.node.kind === "chapter" ? text("map.chapter", {id: props.node.name, title: chapter.value?.label ?? ""}) : referenced.value?.data?.view?.name ?? props.node.name);
const keyOf = (r: RelationRow & {draftId?: string}) => r.draftId ?? JSON.stringify([r.node.id, r.via, r.label, r.incoming]);
</script>

<template>
    <div class="branch" :data-rel-node="node.id">
        <div class="box" :data-kind="node.kind" :class="{root: !path.length, focused: focusId === node.id, cyclic: cycle}" @click="emit('focus', node)">
            <div class="box-head">
                <span class="kind">
                    <i class="kind-dot" aria-hidden="true" />
                    {{ text('relations.' + node.kind as `relations.${MapEntity['kind']}`) }}<template v-if="cycle"> · {{ text('relations.cycle') }}</template>
                </span>
                <div class="actions">
                    <Button v-if="!leaf && chapter?.target" size="sm" variant="ghost" @click.stop="emit('open', chapter.target)">{{ text('network.open') }}</Button>
                    <Button v-if="!leaf && !manualOnly && drafts" size="sm" variant="ghost" :aria-label="text('relations.extend', {name: title})" :title="text('relations.extend', {name: title})" @click.stop="expanded = true; emit('edit', node)">＋</Button>
                    <Button v-if="node.kind === 'event' || node.kind === 'plan'" size="sm" variant="ghost" @click.stop="emit('open', {kind: 'change', id: node.id})">{{ text('relations.details') }}</Button>
                    <Button v-if="draftId" size="sm" variant="ghost" @click.stop="emit('revise', draftId)">{{ text('relations.editDraft') }}</Button>
                </div>
            </div>
            <Button v-if="!leaf" size="sm" variant="ghost" class="label" :aria-expanded="expanded" @click="expanded = !expanded">
                <span class="label-text">{{ title }}</span>
                <span :class="expanded ? 'i-lucide-chevron-down' : 'i-lucide-chevron-right'" class="chevron" aria-hidden="true" />
            </Button>
            <Button v-else-if="chapter?.target" size="sm" variant="ghost" class="label" @click="emit('open', chapter.target)">
                <span class="label-text">{{ title }}</span>
            </Button>
            <Button v-else size="sm" variant="ghost" class="plain">
                <span class="label-text">{{ title }}</span>
            </Button>
        </div>

        <div v-if="expanded && !leaf" class="limbs">
            <section v-for="group in groups" :key="group.kind" class="group-section">
                <Button variant="ghost" size="sm" class="group-label" :aria-expanded="!closed.has(group.kind)" @click="toggleGroup(group.kind)">
                    <span :class="closed.has(group.kind) ? 'i-lucide-chevron-right' : 'i-lucide-chevron-down'" aria-hidden="true" />
                    <span>{{ text(`relations.group.${group.kind}`) }}</span>
                    <span class="group-count">{{ group.rows.length }}</span>
                </Button>
                <ul v-if="!closed.has(group.kind)" class="group-list">
                    <li v-for="r in group.rows" :key="keyOf(r)" class="group-item">
                        <span v-if="r.label || r.node.kind === 'chapter'" class="edge">
                            {{ r.incoming ? '←' : '→' }} {{ r.label || text(r.via === 'told' ? 'relations.edge.told' : 'relations.edge.placed') }}<template v-if="r.draftId && r.label"> · {{ text('relations.draft') }}</template>
                        </span>
                        <RelationBranch :node="r.node" :draft-id="r.draftId" :focus-id="focusId" :path="[...path, node.id]" :reads="reads" :client="client" :chapters="chapters" :drafts="drafts" :idea-graph="ideaGraph" @focus="emit('focus', $event)" @open="emit('open', $event)" @edit="emit('edit', $event)" @revise="emit('revise', $event)" />
                    </li>
                </ul>
            </section>
            <p v-if="list.state.value?.error" role="alert" class="branch-status">{{ text('relations.failed') }} <Button size="sm" @click="reads.retry()">{{ text('page.retry') }}</Button></p>
            <p v-else-if="list.state.value?.loading" role="status" class="branch-status">{{ text('page.loading') }}</p>
            <p v-else-if="!rows.length" class="empty">{{ text('relations.noBranches') }}</p>
            <Button v-if="rows.length > limit || list.state.value?.more" size="sm" variant="ghost" @click="more">{{ text('page.moreUnknown') }}</Button>
        </div>
    </div>
</template>

<style scoped src="../relation-colors.css"></style>
<style scoped>
.branch {
    display: flex;
    align-items: flex-start;
    width: max-content;
    font-size: var(--text-sm);
}

.box {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    width: max-content;
    max-width: 17rem;
    min-width: 9.5rem;
    border: 1px solid var(--divider);
    border-inline-start: 3px solid var(--node-color, var(--divider));
    padding: 6px 10px 7px;
    border-radius: var(--radius-control);
    background: var(--panel-surface);
    box-shadow: var(--elevation-raised);
    transition: border-color var(--motion-fast) var(--ease-layout), box-shadow var(--motion-fast) var(--ease-layout);
}

.box:hover {
    border-color: color-mix(in oklch, var(--node-color, var(--accent-main)) 55%, var(--divider));
}

.box.root {
    border-inline-start-width: 4px;
    background: color-mix(in oklch, var(--node-color, var(--accent-main)) 6%, var(--panel-surface));
}

.box.focused {
    outline: 2px solid var(--accent-main);
    outline-offset: -2px;
}

.box.cyclic {
    border-style: dashed;
    opacity: .8;
}

.box-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    min-height: 22px;
}

.kind {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-size: var(--text-xs);
    color: var(--text-secondary);
    white-space: nowrap;
}

.kind-dot {
    display: inline-block;
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: var(--node-color, var(--text-muted));
    flex-shrink: 0;
}

[data-kind="plan"] .kind-dot {
    background: transparent;
    border: 1.5px dashed var(--node-color);
}

.actions {
    display: flex;
    align-items: center;
    gap: 2px;
    opacity: .22;
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.box:hover .actions,
.box:focus-within .actions,
.box.focused .actions {
    opacity: 1;
}

.label,
.plain {
    height: auto;
    min-height: 26px;
    justify-content: space-between;
    gap: 6px;
    white-space: normal;
    overflow-wrap: anywhere;
    text-align: start;
    padding: 2px 0;
    font-weight: 500;
}

.label-text {
    min-width: 0;
}

.chevron {
    flex-shrink: 0;
    color: var(--text-muted);
}

.limbs {
    position: relative;
    padding-left: 22px;
    margin-left: 14px;
}

.box:has(+ .limbs) {
    position: relative;
}

.box:has(+ .limbs)::after {
    content: "";
    position: absolute;
    left: 100%;
    top: 22px;
    width: 15px;
    border-top: 1.5px solid var(--divider);
}

.group-section {
    margin-bottom: 8px;
}

.group-section:last-child {
    margin-bottom: 0;
}

.group-label {
    color: var(--text-secondary);
    padding-inline: 4px;
    margin-bottom: 4px;
    gap: 5px;
    font-size: var(--text-xs);
}

.group-count {
    font-variant-numeric: tabular-nums;
    font-size: var(--text-2xs);
    color: var(--text-muted);
    background: color-mix(in oklch, var(--text-muted) 12%, transparent);
    padding: 0 5px;
    border-radius: var(--radius-pill);
}

.group-list {
    list-style: none;
    margin: 0;
    padding: 0 0 0 14px;
}

.group-item {
    position: relative;
    padding: 0 0 10px 14px;
}

.group-item::before {
    content: "";
    position: absolute;
    left: 0;
    top: 0;
    bottom: 0;
    border-left: 1.5px solid var(--divider);
}

.group-item:last-child::before {
    bottom: auto;
    height: 22px;
}

.group-item::after {
    content: "";
    position: absolute;
    left: 0;
    top: 22px;
    width: 14px;
    border-top: 1.5px solid var(--divider);
}

.group-item:last-child {
    padding-bottom: 2px;
}

.edge {
    display: inline-block;
    margin: 0 0 4px;
    padding: 1px 7px;
    border-radius: var(--radius-pill);
    background: color-mix(in oklch, var(--text-muted) 11%, transparent);
    font-size: var(--text-xs);
    color: var(--text-secondary);
    max-width: 16rem;
    overflow-wrap: anywhere;
}

.empty,
.branch-status {
    margin: 2px 0;
    font-size: var(--text-xs);
    color: var(--text-secondary);
}

@container relation (max-width: 460px) {
    .branch {
        flex-direction: column;
    }

    .limbs {
        margin-left: 8px;
        margin-top: 6px;
        padding-left: 10px;
    }

    .box:has(+ .limbs)::after {
        display: none;
    }

    .actions {
        opacity: 1;
    }
}
</style>
