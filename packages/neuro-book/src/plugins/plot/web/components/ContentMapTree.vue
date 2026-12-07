<script setup lang="ts">
import {shallowRef, watch} from "vue";
import {Button} from "@notnotype/nb-ui/components";

import {contentMapLabel, type ContentMapNode, type ContentMapTarget} from "../content-map";
import {usePlotText} from "../text";

const props = withDefaults(defineProps<{nodes: readonly ContentMapNode[]; nested?: boolean; expandSignal?: {version: number; open: boolean}}>(), {nested: false});
const emit = defineEmits<{open: [target: ContentMapTarget]}>();
const expanded = shallowRef<ReadonlySet<string>>(new Set());
const limit = shallowRef(100);
const text = usePlotText();
const label = (node: ContentMapNode): string => contentMapLabel(node, text);
const toggle = (id: string): void => {
    const next = new Set(expanded.value);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    expanded.value = next;
};
watch(() => props.expandSignal?.version, () => {
    if (!props.expandSignal) return;
    expanded.value = props.expandSignal.open
        ? new Set(props.nodes.filter(n => n.children.length > 0).map(n => n.id))
        : new Set();
}, {immediate: true});
</script>

<template>
    <ul class="content-map-tree" :class="{'content-map-nested': props.nested}">
        <li v-for="node in props.nodes.slice(0, limit)" :key="node.id" class="content-map-branch" :data-map-node="node.id" :data-map-kind="node.kind">
            <div class="content-map-card" :class="['kind-' + node.kind, {'is-expandable': node.children.length > 0}]">
                <Button v-if="node.children.length > 0" size="sm" variant="ghost" class="toggle-btn" :aria-label="text(expanded.has(node.id) ? 'map.collapse' : 'map.expand', {name: label(node)})" :aria-expanded="expanded.has(node.id)" @click="toggle(node.id)">
                    <span :class="expanded.has(node.id) ? 'i-lucide-chevron-down' : 'i-lucide-chevron-right'" aria-hidden="true" />
                </Button>
                <span v-else-if="node.kind === 'written' || node.kind === 'plan'" class="status-dot" :class="'dot-' + node.kind" aria-hidden="true" />
                <span v-else class="leaf-icon" :class="node.kind === 'chapter' ? 'i-lucide-file-text' : 'i-lucide-circle-small'" aria-hidden="true" />

                <span v-if="node.children.length > 0 && (node.kind === 'group' || node.kind === 'unlisted')" class="folder-icon" :class="expanded.has(node.id) ? 'i-lucide-folder-open' : 'i-lucide-folder'" aria-hidden="true" />

                <Button v-if="node.target" size="sm" variant="ghost" class="content-map-label" @click="emit('open', node.target)">{{ label(node) }}</Button>
                <Button v-else-if="node.children.length > 0" size="sm" variant="ghost" class="content-map-label" :aria-expanded="expanded.has(node.id)" @click="toggle(node.id)">{{ label(node) }}</Button>
                <span v-else class="plain-label">{{ label(node) }}</span>

                <span
                    v-if="(node.kind === 'chapter' && !node.target) || node.kind === 'written' || node.kind === 'plan' || node.children.length > 0"
                    class="meta-badge"
                    :class="{'is-warning': node.kind === 'chapter' && !node.target, 'is-plan': node.kind === 'plan'}"
                >
                    {{ node.kind === 'chapter' && !node.target ? text('map.missingText') : node.kind === 'written' ? text('map.written') : node.kind === 'plan' ? text('map.plan') : node.children.length }}
                </span>
            </div>
            <ContentMapTree v-if="node.children.length > 0 && expanded.has(node.id)" :nodes="node.children" :expand-signal="props.expandSignal" nested @open="emit('open', $event)" />
        </li>
        <li v-if="props.nodes.length > limit" class="py-2">
            <Button size="sm" variant="ghost" @click="limit += 100">{{ text('page.more', {count: props.nodes.length - limit}) }}</Button>
        </li>
    </ul>
</template>

<style scoped>
.content-map-tree {
    min-width: 0;
    list-style: none;
    margin: 0;
    padding: 0;
}

.content-map-nested {
    margin-left: 14px;
    padding-left: 16px;
}

.content-map-branch {
    position: relative;
    padding-top: 4px;
}

.content-map-nested > .content-map-branch::before {
    content: "";
    position: absolute;
    left: -16px;
    top: 0;
    bottom: 0;
    border-left: 1px solid var(--divider);
}

.content-map-nested > .content-map-branch:last-child::before {
    bottom: auto;
    height: 22px;
}

.content-map-nested > .content-map-branch::after {
    content: "";
    position: absolute;
    left: -16px;
    top: 22px;
    width: 14px;
    border-top: 1px solid var(--divider);
}

.content-map-card {
    display: flex;
    align-items: center;
    gap: 4px;
    min-height: 36px;
    width: fit-content;
    max-width: 100%;
    border-radius: var(--radius-control);
    padding: 2px 8px 2px 4px;
    font-size: var(--text-sm);
    transition: background-color var(--motion-fast) var(--ease-layout), border-color var(--motion-fast) var(--ease-layout);
}

.content-map-card.kind-group,
.content-map-card.kind-unlisted {
    background: color-mix(in oklch, var(--text-main) 3.5%, var(--panel-surface));
    border: 1px solid var(--divider);
    font-weight: 500;
}

.content-map-card.kind-chapter,
.content-map-card.kind-written,
.content-map-card.kind-plan {
    border: 1px solid transparent;
}

.content-map-card.kind-chapter:hover,
.content-map-card.kind-written:hover,
.content-map-card.kind-plan:hover {
    background: color-mix(in oklch, var(--text-main) 4%, transparent);
    border-color: var(--divider);
}

.folder-icon,
.leaf-icon {
    display: inline-flex;
    width: 16px;
    height: 16px;
    flex-shrink: 0;
    color: var(--text-muted);
}

.leaf-icon {
    margin-left: 4px;
}

.status-dot {
    display: inline-block;
    width: 8px;
    height: 8px;
    margin-inline: 6px 2px;
    border-radius: 50%;
    flex-shrink: 0;
}

.dot-written {
    background: var(--status-warning);
}

.dot-plan {
    border: 1.5px dashed var(--status-warning);
    background: transparent;
}

.content-map-label {
    min-width: 0;
    height: auto;
    white-space: normal;
    overflow-wrap: anywhere;
    text-align: left;
    justify-content: flex-start;
}

.plain-label {
    min-width: 0;
    overflow-wrap: anywhere;
    padding: 4px 6px;
}

.meta-badge {
    flex-shrink: 0;
    padding: 1px 7px;
    border-radius: var(--radius-pill);
    background: color-mix(in oklch, var(--text-muted) 12%, transparent);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    color: var(--text-muted);
}

.meta-badge.is-warning {
    color: var(--status-warning);
    background: color-mix(in oklch, var(--status-warning) 14%, transparent);
}

.meta-badge.is-plan {
    color: var(--status-warning);
}
</style>
