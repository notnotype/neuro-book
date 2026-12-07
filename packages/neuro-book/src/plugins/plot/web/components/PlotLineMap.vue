<script setup lang="ts">
import {computed, shallowRef} from "vue";
import {Button} from "@notnotype/nb-ui/components";

import type {CanonReads} from "nbook/plugins/canon/shared/reads";

import {plotLineMap} from "../content-map";
import type {BinderMap, ContentMapTarget} from "../content-map";
import {usePlotText} from "../text";
import ContentMapTree from "./ContentMapTree.vue";

const props = defineProps<{id: string; name: string; binder: BinderMap; reads: CanonReads}>();
const emit = defineEmits<{open: [target: ContentMapTarget]; inspect: [line: {id: string; name: string}]}>();
const text = usePlotText();
const expanded = shallowRef(false);
const list = props.reads.useList("changes", () => expanded.value ? {filter: {line: props.id, status: "active" as const, order: "asc" as const}} : null, 100);
const nodes = computed(() => plotLineMap(props.id, list.state.value?.items.map((item) => item.change) ?? [], props.binder));
</script>

<template>
    <li class="line-item" :data-map-line="props.id">
        <div class="line-header">
            <Button size="sm" variant="ghost" class="line-toggle" :aria-expanded="expanded" @click="expanded = !expanded">
                <span :class="expanded ? 'i-lucide-chevron-down' : 'i-lucide-chevron-right'" class="shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
                <i class="line-dot" aria-hidden="true" />
                <span class="break-words font-medium">{{ props.name }}</span>
            </Button>
            <Button size="sm" variant="ghost" class="line-jump" :title="text('map.viewInRelations')" @click="emit('inspect', {id: props.id, name: props.name})">
                <span class="i-lucide-network" aria-hidden="true" />
                <span class="line-jump-text">{{ text('map.viewInRelations') }}</span>
            </Button>
        </div>
        <div v-if="expanded" class="line-body">
            <p v-if="list.state.value?.error" role="alert" class="py-2 text-[length:var(--text-sm)] text-[var(--text-secondary)]">{{ text('map.changesFailed') }} <Button size="sm" variant="ghost" @click="props.reads.retry()">{{ text('page.retry') }}</Button></p>
            <p v-if="list.state.value === null || list.state.value.loading" role="status" aria-busy="true" class="py-2 text-[length:var(--text-sm)] text-[var(--text-muted)]">{{ text('page.loading') }}</p>
            <template v-else-if="list.state.value.data !== undefined">
                <p v-if="nodes.length === 0" class="py-2 text-[length:var(--text-sm)] text-[var(--text-muted)]">{{ text('map.noChanges') }}</p>
                <ContentMapTree v-else :nodes="nodes" nested @open="emit('open', $event)" />
                <Button v-if="list.state.value.more" class="mt-2" size="sm" variant="ghost" @click="list.more()">{{ text('page.moreUnknown') }}</Button>
            </template>
        </div>
    </li>
</template>

<style scoped>
.line-item {
    list-style: none;
    padding-top: 6px;
}

.line-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    width: fit-content;
    min-width: min(22rem, 100%);
    max-width: 100%;
    padding: 3px 6px 3px 4px;
    border: 1px solid var(--divider);
    border-inline-start: 3px solid var(--syntax-keyword);
    border-radius: var(--radius-control);
    background: color-mix(in oklch, var(--text-main) 2.5%, var(--panel-surface));
}

.line-toggle {
    flex: 1 1 auto;
    min-width: 0;
    height: auto;
    white-space: normal;
    text-align: left;
    justify-content: flex-start;
    gap: 6px;
}

.line-dot {
    display: inline-block;
    width: 8px;
    height: 8px;
    border-radius: 2px;
    background: var(--syntax-keyword);
    flex-shrink: 0;
}

.line-jump {
    flex-shrink: 0;
    color: var(--text-secondary);
    opacity: .6;
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.line-header:hover .line-jump,
.line-header:focus-within .line-jump {
    opacity: 1;
}

.line-body {
    margin-left: 14px;
    padding-left: 16px;
    border-left: 1px solid var(--divider);
}

@media (max-width: 480px) {
    .line-jump {
        opacity: 1;
    }

    .line-jump-text {
        display: none;
    }
}
</style>
