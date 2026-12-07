<script setup lang="ts">
/**
 * 故事编排工作台（S4 接入统一侧栏入口与 plotline 筛选意图；S6 替换为完整双树工作台组件集）。
 */
import {computed, watch} from "vue";

import type {CanonReads} from "nbook/plugins/canon/shared/reads";

import type {AuthorOutputs, PlotAuthorClient} from "../../author";
import type {WorkshopPageState} from "../../pages";
import {usePlotText} from "../../text";
import {consumePendingWorkshopLine, pendingWorkshopLine} from "../../workshop-intent";
import ReadFailure from "../ReadFailure.vue";

const props = defineProps<{
    reads: CanonReads;
    client: PlotAuthorClient;
    state: WorkshopPageState;
    open: (id: string) => void;
}>();

const text = usePlotText();
const state = props.state;
const PageHead = props.reads.PageHead;
watch(pendingWorkshopLine, (value) => {
    if (value === null) return;
    const requested = consumePendingWorkshopLine();
    if (requested !== null) state.line = requested;
}, {immediate: true});

const position = props.reads.usePosition(() => state.position);
type Page = AuthorOutputs["workshop"];
const list = props.reads.useExternalList<{readonly position: NonNullable<typeof position.value>["position"]; readonly mode: "actual" | "planned"; readonly plotline?: string}, Page>(
    "workshop",
    () => (position.value === null ? null : {position: position.value.position, mode: state.planned ? "planned" : "actual", ...(state.line === null ? {} : {plotline: state.line})}),
    (input, cursor, limit) => props.client.call("workshop", {...input, ...(cursor === undefined ? {} : {cursor}), limit}),
    100,
);
const items = computed(() => list.state.value?.items ?? []);
</script>

<template>
    <div class="min-h-full" data-plot-page="workshop">
        <PageHead :title="text('editorPages.workshop.title')" :position="state.position" :planned="state.planned" wide @update:position="(value: string) => (state.position = value)" @update:planned="(value: boolean) => (state.planned = value)" />
        <div class="mx-auto max-w-[1100px] px-8 py-5 max-[480px]:px-4">
            <p v-if="props.reads.connection.value === 'no-project'" class="text-[length:var(--text-sm)] text-[var(--text-muted)]">{{ text("page.unbound") }}</p>
            <template v-else>
                <ReadFailure v-if="list.state.value?.error" class="mb-4" :failure="list.state.value.error" @retry="props.reads.retry()" />
                <p v-if="list.state.value === null || list.state.value.loading" role="status" aria-busy="true" class="text-[length:var(--text-sm)] text-[var(--text-muted)]">{{ text("page.loading") }}</p>
                <p v-else-if="items.length === 0" class="text-[length:var(--text-sm)] text-[var(--text-muted)]">{{ text("workshop.empty") }}</p>
                <ul v-else class="divide-y divide-[var(--divider)] border-y border-[var(--divider)] text-[length:var(--text-sm)]">
                    <li v-for="beat in items" :key="beat.id" class="flex items-center gap-3 py-2" :data-workshop-beat="beat.id">
                        <span class="min-w-0 flex-1 truncate text-[var(--text-main)]">{{ beat.text }}</span>
                    </li>
                </ul>
            </template>
        </div>
    </div>
</template>
