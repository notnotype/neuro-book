<script setup lang="ts">
import {computed, shallowRef} from "vue";
import {Button} from "@notnotype/nb-ui/components";

import type {CanonReads} from "nbook/plugins/canon/shared/reads";

import {plotLineMap} from "../content-map";
import type {BinderMap, ContentMapTarget} from "../content-map";
import {usePlotText} from "../text";
import ContentMapTree from "./ContentMapTree.vue";

const props = defineProps<{id: string; name: string; binder: BinderMap; reads: CanonReads}>();
const emit = defineEmits<{open: [target: ContentMapTarget]}>();
const text = usePlotText();
const expanded = shallowRef(false);
const list = props.reads.useList("changes", () => expanded.value ? {filter: {line: props.id, status: "active" as const, order: "asc" as const}} : null, 100);
const nodes = computed(() => plotLineMap(props.id, list.state.value?.items.map((item) => item.change) ?? [], props.binder));
</script>

<template>
    <li class="py-2" :data-map-line="props.id">
        <Button size="sm" variant="ghost" class="h-auto max-w-full whitespace-normal text-left" :aria-expanded="expanded" @click="expanded = !expanded">
            <span :class="expanded ? 'i-lucide-chevron-down' : 'i-lucide-chevron-right'" class="shrink-0" aria-hidden="true" />
            <span class="break-words">{{ props.name }}</span>
        </Button>
        <div v-if="expanded" class="ml-3 border-l border-[var(--divider)] pl-4">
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
