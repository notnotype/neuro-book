<script setup lang="ts">
import {shallowRef} from "vue";
import {Button} from "@notnotype/nb-ui/components";

import type {ContentMapNode, ContentMapTarget} from "../content-map";
import {usePlotText} from "../text";

const props = withDefaults(defineProps<{nodes: readonly ContentMapNode[]; nested?: boolean}>(), {nested: false});
const emit = defineEmits<{open: [target: ContentMapTarget]}>();
const expanded = shallowRef<ReadonlySet<string>>(new Set());
const limit = shallowRef(100);
const text = usePlotText();
const label = (node: ContentMapNode): string => node.kind === "chapter" ? text("map.chapter", {id: node.chapter ?? node.id, title: node.label}) : node.kind === "unlisted" ? text("map.unlisted") : node.label || text("map.untitledGroup");
const toggle = (id: string): void => {
    const next = new Set(expanded.value);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    expanded.value = next;
};
</script>

<template>
    <ul class="content-map-tree" :class="{'content-map-nested': props.nested}">
        <li v-for="node in props.nodes.slice(0, limit)" :key="node.id" class="content-map-branch" :data-map-node="node.id" :data-map-kind="node.kind">
            <div class="content-map-card">
                <Button v-if="node.children.length > 0" size="sm" variant="ghost" :aria-label="text(expanded.has(node.id) ? 'map.collapse' : 'map.expand', {name: label(node)})" :aria-expanded="expanded.has(node.id)" @click="toggle(node.id)">
                    <span :class="expanded.has(node.id) ? 'i-lucide-chevron-down' : 'i-lucide-chevron-right'" aria-hidden="true" />
                </Button>
                <span v-else class="inline-flex size-6 shrink-0 items-center justify-center text-[var(--text-muted)]" :class="node.kind === 'chapter' ? 'i-lucide-file-text' : 'i-lucide-circle-small'" aria-hidden="true" />
                <Button v-if="node.target" size="sm" variant="ghost" class="content-map-label" @click="emit('open', node.target)">{{ label(node) }}</Button>
                <Button v-else-if="node.children.length > 0" size="sm" variant="ghost" class="content-map-label" :aria-expanded="expanded.has(node.id)" @click="toggle(node.id)">{{ label(node) }}</Button>
                <span v-else class="min-w-0 break-words px-2 py-1">{{ label(node) }}</span>
                <span class="shrink-0 px-2 text-[length:var(--text-xs)] tabular-nums text-[var(--text-muted)]">
                    {{ node.kind === 'chapter' && !node.target ? text('map.missingText') : node.kind === 'written' ? text('map.written') : node.kind === 'plan' ? text('map.plan') : node.children.length || '' }}
                </span>
            </div>
            <ContentMapTree v-if="node.children.length > 0 && expanded.has(node.id)" :nodes="node.children" nested @open="emit('open', $event)" />
        </li>
        <li v-if="props.nodes.length > limit" class="py-2"><Button size="sm" variant="ghost" @click="limit += 100">{{ text('page.more', {count: props.nodes.length - limit}) }}</Button></li>
    </ul>
</template>

<style scoped>
.content-map-tree { min-width: 0; }
.content-map-nested { margin-left: 12px; padding-left: 16px; border-left: 1px solid var(--divider); }
.content-map-branch { position: relative; padding-top: 8px; }
.content-map-nested > .content-map-branch::before { content: ""; position: absolute; left: -16px; top: 28px; width: 16px; border-top: 1px solid var(--divider); }
.content-map-card { display: flex; align-items: center; min-height: 40px; width: fit-content; max-width: 100%; border: 1px solid var(--divider); border-radius: var(--radius-control); padding: 2px 4px; font-size: var(--text-sm); }
.content-map-label { min-width: 0; height: auto; white-space: normal; overflow-wrap: anywhere; text-align: left; justify-content: flex-start; }
</style>
