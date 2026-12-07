<script setup lang="ts">
/**
 * 待定与约束页占位壳（S4 接入统一侧栏入口；S5 替换为完整可写 DecisionsPage + DecisionPopover）。
 */
import {computed} from "vue";

import {Badge, SegmentedControl} from "@notnotype/nb-ui/components";

import type {CanonReads} from "nbook/plugins/canon/shared/reads";

import type {AuthorDecisionSegment} from "../../core/author/decisions";
import type {AuthorOutputs, PlotAuthorClient} from "../author";
import type {DecisionsPageState} from "../pages";
import {usePlotText} from "../text";
import ReadFailure from "./ReadFailure.vue";

const props = defineProps<{
    reads: CanonReads;
    client: PlotAuthorClient;
    state: DecisionsPageState;
    open: (id: string) => void;
}>();

const text = usePlotText();
const state = props.state;
const PageHead = props.reads.PageHead;
type Page = AuthorOutputs["decisions"];
const list = props.reads.useExternalList<{readonly segment: AuthorDecisionSegment}, Page>(
    "decisions",
    () => ({segment: state.segment}),
    (input, cursor, limit) => props.client.call("decisions", {...input, ...(cursor === undefined ? {} : {cursor}), limit}),
    100,
);
const data = computed(() => list.state.value?.data);
const SEGMENTS = {pending: "decisions.segments.pending", decided: "decisions.segments.decided", closed: "decisions.segments.closed", all: "decisions.segments.all"} as const;
const segments = computed(() => (["pending", "decided", "closed", "all"] as const).map((value) => ({value, label: text(SEGMENTS[value]), count: data.value?.counts[value] ?? 0})));
</script>

<template>
    <div class="min-h-full" data-plot-page="decisions">
        <PageHead :title="text('editorPages.decisions.title')" :position="state.position" :planned="state.planned" wide @update:position="(value: string) => (state.position = value)" @update:planned="(value: boolean) => (state.planned = value)" />
        <div class="mx-auto max-w-[1100px] px-8 py-5 max-[480px]:px-4">
            <p v-if="props.reads.connection.value === 'no-project'" class="text-[length:var(--text-sm)] text-[var(--text-muted)]">{{ text("page.unbound") }}</p>
            <template v-else>
                <ReadFailure v-if="list.state.value?.error" class="mb-4" :failure="list.state.value.error" @retry="props.reads.retry()" />
                <p v-if="list.state.value === null || list.state.value.loading" role="status" aria-busy="true" class="text-[length:var(--text-sm)] text-[var(--text-muted)]">{{ text("page.loading") }}</p>
                <template v-else-if="list.state.value.data !== undefined">
                    <SegmentedControl class="mb-4" size="sm" wrap :aria-label="text('decisions.segments.label')" :options="segments" :model-value="state.segment" @update:model-value="(value) => (state.segment = value as AuthorDecisionSegment)" />
                    <p v-if="list.state.value.items.length === 0" class="text-[length:var(--text-sm)] text-[var(--text-muted)]">{{ text("decisions.empty") }}</p>
                    <ul v-else class="divide-y divide-[var(--divider)] border-y border-[var(--divider)] text-[length:var(--text-sm)]">
                        <li v-for="item in list.state.value.items" :key="item.id" class="flex items-center gap-3 py-2.5" :data-decision-row="item.id">
                            <Badge size="sm" :tone="item.status === 'pending' ? (item.overdue ? 'danger' : 'warning') : item.status === 'decided' ? 'success' : 'neutral'">{{ item.status }}</Badge>
                            <span class="min-w-0 flex-1 truncate text-[var(--text-main)]">{{ item.text }}</span>
                            <span v-if="item.conclusion" class="truncate text-[length:var(--text-xs)] text-[var(--text-secondary)]">{{ item.conclusion }}</span>
                        </li>
                    </ul>
                </template>
            </template>
        </div>
    </div>
</template>
