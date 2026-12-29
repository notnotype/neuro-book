<script setup lang="ts">
/**
 * 人物卡记录“在主区打开”的宽表格（docs/specs/story/viewer.md 输出 10）：筛选与人物卡相同，多出“怎么知道的”一列。
 */
import {Badge, FilterBar, Input, IconButton} from "@notnotype/nb-ui/components";
import {nextTick, ref} from "vue";

import {useBook} from "../host/book";
import {useKnowledgeStateOptions} from "../host/knowledge-states";
import {usePagedQuery, useStoryQuery} from "../host/query";
import PagedList from "../parts/PagedList.vue";
import RecordTags from "../parts/RecordTags.vue";
import RefLink from "../parts/RefLink.vue";
import StateBadge from "../parts/StateBadge.vue";
import FoldedBar from "../parts/FoldedBar.vue";
import TierBadge from "../parts/TierBadge.vue";
import {FLAG_WORDS} from "../parts/tier-words";
import {useMinorCount, useShowMinorRecords} from "../host/show-minor";
import {MARK_WORDS} from "../host/revise";

const props = defineProps<{entity: string}>();
const book = useBook();
const kind = ref<"knowledge" | "statements">("knowledge");
const recordsControls = ref<HTMLElement | null>(null);
const state = ref("");
const text = ref("");
const card = useStoryQuery("entity.card", () => ({entity: props.entity}));
const knowledgeStateOptions = useKnowledgeStateOptions({
    active: () => kind.value === "knowledge",
    entity: () => props.entity,
    query: () => text.value,
    allTotal: () => card.data.value?.counts.knowledge,
});
function setKind(next: "knowledge" | "statements"): void {
    if (kind.value === next) return;
    kind.value = next;
    void nextTick(() => {
        const selector = next === "statements" ? "[data-record-layer-back]" : "[data-record-layer-enter='statements']";
        recordsControls.value?.querySelector<HTMLElement>(selector)?.focus({preventScroll: true});
    });
}
const knowledge = usePagedQuery("entity.knowledge", () => (kind.value === "knowledge" ? {entity: props.entity, ...(state.value ? {state: state.value as "knows"} : {}), ...(text.value.trim() ? {query: text.value.trim()} : {})} : null), 200);
/** 次要（3 级）说法与抽屉共用一个开关（viewer 输出 56）。 */
const showMinor = useShowMinorRecords();
const statements = usePagedQuery("entity.statements", () => (kind.value === "statements" ? {entity: props.entity, ...(text.value.trim() ? {query: text.value.trim()} : {}), ...(showMinor.value ? {} : {maxTier: 2 as const})} : null), 200);
const minor = useMinorCount(statements.extra, () => JSON.stringify([props.entity, text.value.trim(), book.at.value]), showMinor);
</script>

<template>
    <div class="story-page story-scroll-y" data-testid="records-table">
        <div class="story-page-body max-w-none">
            <div class="mb-2 flex flex-wrap items-center gap-2">
                <IconButton size="xs" icon-class="i-lucide-arrow-left" aria-label="回到页面" @click="book.wideRecords.value = null" />
                <h1 class="story-page-title mb-0">{{ card.data.value?.label ?? "" }} 的记录 <span class="sub">截至{{ book.atLabel.value }}</span></h1>
            </div>
            <div ref="recordsControls" class="mb-2 flex flex-col gap-2" data-testid="records-controls">
                <div class="story-layer-head" data-testid="records-layer-head">
                    <template v-if="kind === 'knowledge'">
                        <span class="story-layer-current">
                            <span class="i-lucide-eye size-3.5 shrink-0 text-[var(--accent-main)]" aria-hidden="true" />
                            <span>他知道的</span>
                            <span v-if="card.data.value" class="story-layer-count tabular-nums" data-testid="records-knowledge-count">{{ card.data.value.counts.knowledge }}</span>
                        </span>
                        <button
                            type="button"
                            class="story-layer-entry nb-ui-focus-ring-offset"
                            data-record-layer-enter="statements"
                            data-testid="records-enter-statements"
                            @click="setKind('statements')"
                        >
                            <span>关于他的</span>
                            <span v-if="card.data.value" class="story-layer-count tabular-nums">{{ card.data.value.counts.statements }}</span>
                            <span class="i-lucide-chevron-right size-3.5 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
                        </button>
                    </template>
                    <template v-else>
                        <button
                            type="button"
                            class="story-layer-back nb-ui-focus-ring-offset"
                            data-record-layer-back
                            data-testid="records-back-knowledge"
                            @click="setKind('knowledge')"
                        >
                            <span class="i-lucide-arrow-left size-3.5 shrink-0" aria-hidden="true" />
                            <span>他知道的</span>
                            <span v-if="card.data.value" class="story-layer-count tabular-nums">{{ card.data.value.counts.knowledge }}</span>
                        </button>
                        <span class="text-[var(--text-muted)]" aria-hidden="true">/</span>
                        <span class="story-layer-current">
                            <span>关于他的</span>
                            <span v-if="card.data.value" class="story-layer-count tabular-nums" data-testid="records-statements-count">{{ card.data.value.counts.statements }}</span>
                        </span>
                    </template>
                </div>
                <div class="flex flex-wrap items-center gap-2">
                    <div v-if="kind === 'knowledge'" class="min-w-0 flex-1 basis-64">
                        <FilterBar
                            size="sm"
                            hide-empty
                            :model-value="state"
                            :options="knowledgeStateOptions"
                            aria-label="按状态筛"
                            data-testid="knowledge-state-filter"
                            @update:model-value="value => (state = String(value ?? ''))"
                        />
                    </div>
                    <div class="w-44 max-w-full shrink-0"><Input v-model="text" size="sm" icon-class="i-lucide-search" placeholder="按字搜" /></div>
                </div>
            </div>
            <FoldedBar v-if="kind === 'statements' && minor.visible.value" v-model:open="showMinor" :count="minor.count.value" class="mb-1" data-testid="toggle-minor-records" />
            <table class="story-table w-full">
                <thead>
                    <tr v-if="kind === 'knowledge'"><th>章</th><th>状态</th><th>知道了什么</th><th>怎么知道的</th><th>标记</th><th>出处</th></tr>
                    <tr v-else><th>章</th><th>说法</th><th>标记</th><th>出处</th></tr>
                </thead>
                <tbody v-if="kind === 'knowledge'">
                    <tr v-for="item in knowledge.items.value" :key="item.id" data-testid="wide-record">
                        <td>{{ item.chapter }}</td><td><StateBadge :state="item.state" /></td><td>{{ item.text }}</td><td>{{ item.how ?? "" }}</td>
                        <td><RecordTags :tags="item.tags" /></td><td><RefLink v-for="ref in item.refs" :key="ref" :ref-text="ref" class="mr-1" /></td>
                    </tr>
                </tbody>
                <tbody v-else>
                    <tr v-for="item in statements.items.value" :key="item.id" data-testid="wide-record" :data-tier="item.tier" :class="item.tier === 3 ? 'text-[var(--text-secondary)]' : ''">
                        <td>{{ item.chapter }}</td><td><TierBadge :tier="item.tier" :flag="item.tierFlag" :explain="item.id" :family="item.family" />{{ item.text }}</td>
                        <td><RecordTags :tags="item.tags" /><Badge v-if="item.tierFlag" size="sm" variant="soft" tone="neutral" class="ml-1">{{ FLAG_WORDS[item.tierFlag] }}</Badge><Badge v-if="item.mark" size="sm" variant="soft" :tone="item.mark === 'candidate' ? 'warning' : 'success'" class="ml-1">{{ MARK_WORDS[item.mark] }}</Badge></td><td><RefLink v-for="ref in item.refs" :key="ref" :ref-text="ref" class="mr-1" /></td>
                    </tr>
                </tbody>
            </table>
            <PagedList v-if="kind === 'knowledge'" :items="[]" :total="knowledge.total.value" :loading="knowledge.loading.value" :has-more="knowledge.hasMore.value" :error="knowledge.error.value?.text ?? null" @more="knowledge.more()" @retry="knowledge.reload()"><template #item /></PagedList>
            <PagedList v-else :items="[]" :total="statements.total.value" :loading="statements.loading.value" :has-more="statements.hasMore.value" :error="statements.error.value?.text ?? null" @more="statements.more()" @retry="statements.reload()"><template #item /></PagedList>
        </div>
    </div>
</template>
