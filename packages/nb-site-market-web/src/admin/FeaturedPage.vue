<script setup lang="ts">
/**
 * 管理区：精选槽位板。四个槽位（含空位）：添加（候选来自公开目录搜索）、移出、拖动或上下移换序、改编辑语。
 * 拖动用 nb-layout 的 `SortableList`（含键盘路径），上下移按钮是不方便拖动时的替代。操作的排队与 `review_stale` 处理在 `featured-board.ts`。
 */
import "@notnotype/nb-layout/style.css";
import {SortableList} from "@notnotype/nb-layout/vue";
import {MARKET_LIMITS, type CatalogPlugin} from "@notnotype/nb-site-market-contract/constants";
import {Badge, Button, IconButton, Input, Skeleton} from "@notnotype/nb-ui/components";
import {computed, onBeforeUnmount, onMounted, ref} from "vue";

import {useAppContext} from "../app-context";
import PluginMark from "../components/PluginMark.vue";
import SectionHeading from "../console/SectionHeading.vue";
import WriteStatus from "../console/WriteStatus.vue";
import {useDocumentTitle} from "../document-title";
import {useMarketText} from "../text";
import {noteLength, useFeaturedBoard} from "./featured-board";

const ctx = useAppContext();
const t = useMarketText();
useDocumentTitle(() => t("admin.featured.title"));
const board = useFeaturedBoard();

onMounted(() => void board.load());
onBeforeUnmount(() => board.dispose());

const sections = computed(() => [{id: "featured", title: t("admin.featured.title"), keys: board.items.value.map((item) => item.pluginId)}]);
const itemOf = (id: string) => board.items.value.find((item) => item.pluginId === id)!;
const emptySlots = computed(() => Array.from({length: Math.max(0, MARKET_LIMITS.featuredMax - board.items.value.length)}, (_, index) => board.items.value.length + index));
const isFull = computed(() => board.items.value.length >= MARKET_LIMITS.featuredMax);

// 编辑语：输入时只改草稿，失焦或回车时提交；超过 40 个码位不提交。
const drafts = ref<Record<string, string>>({});
const noteValue = (id: string): string => drafts.value[id] ?? itemOf(id).note ?? "";
const noteTooLong = (id: string): boolean => noteLength(noteValue(id)) > MARKET_LIMITS.featuredNoteMax;
async function commitNote(id: string): Promise<void> {
    const draft = drafts.value[id];
    if (draft === undefined) return;
    if (noteTooLong(id)) return;
    if (draft.trim() === (itemOf(id).note ?? "")) {
        delete drafts.value[id];
        return;
    }
    // 草稿等提交成功才放掉：失败时输入框里还是用户写的字；等待期间又改过的不放。
    if ((await board.setNote(id, draft)) && drafts.value[id] === draft) delete drafts.value[id];
}

// 候选：公开目录的搜索结果（`PUT` 要求新加的插件公开可见）。
const term = ref("");
const results = ref<readonly CatalogPlugin[] | null>(null);
const searching = ref(false);
const searchFailure = ref<string | null>(null);
async function search(): Promise<void> {
    searching.value = true;
    const result = await ctx.api.listPlugins({q: term.value.trim(), pageSize: 8});
    searching.value = false;
    if (result.ok) {
        results.value = result.value.items;
        searchFailure.value = null;
        return;
    }
    if (result.failure.kind === "aborted") return;
    const {key, params} = ctx.failureText(result.failure);
    searchFailure.value = t(key, params);
}
const featuredIds = computed(() => new Set(board.items.value.map((item) => item.pluginId)));
</script>

<template>
    <section class="market-featured" data-block="featured" :data-state="board.loaded.value ? 'ready' : board.loadFailed.value ? 'error' : 'loading'" :data-revision="board.revision.value">
        <SectionHeading>{{ t("admin.featured.title") }}</SectionHeading>
        <Skeleton v-if="!board.loaded.value && !board.loadFailed.value" shape="block" height="240px" />
        <div v-else-if="board.loadFailed.value" class="market-featured__failed" role="alert" data-block-error="featured">
            {{ t("admin.list.loadFailed") }}
            <Button variant="subtle" size="sm" data-retry="featured" @click="board.load()">{{ t("common.retry") }}</Button>
        </div>
        <template v-else>
            <p class="market-featured__status" role="status" data-featured-status>
                <template v-if="board.stale.value"><span data-featured-stale>{{ t("admin.featured.stale") }}</span> <Button variant="ghost" size="sm" @click="board.dismissStale()">{{ t("common.close") }}</Button></template>
                <template v-else-if="board.queued.value > 0">{{ t("admin.featured.saving") }}</template>
            </p>

            <SortableList
                v-if="board.items.value.length > 0"
                class="market-featured__list"
                :sections="sections"
                :label="(key: string) => itemOf(key).displayName ?? key"
                @move="(move: {key: string; to: {index: number}}) => board.move(move.key, move.to.index)"
            >
                <template #head><span /></template>
                <template #item="{itemKey}">
                    <div class="market-featured__item" :data-featured-slot="board.items.value.findIndex((item) => item.pluginId === itemKey)" :data-featured-id="itemKey" :data-invalid="itemOf(itemKey).visible ? undefined : 'true'">
                        <PluginMark :id="itemKey" :display-name="itemOf(itemKey).displayName" size="sm" />
                        <div class="market-featured__main">
                            <span class="market-featured__name">{{ itemOf(itemKey).displayName ?? itemKey }}</span>
                            <code class="market-featured__id">{{ itemKey }}</code>
                            <Badge v-if="!itemOf(itemKey).visible" tone="warning" variant="soft" size="sm" data-featured-invalid>{{ t("admin.featured.invalid") }}</Badge>
                        </div>
                        <div class="market-featured__note">
                            <Input
                                :model-value="noteValue(itemKey)"
                                size="sm"
                                :placeholder="t('admin.featured.notePlaceholder')"
                                :aria-label="t('admin.featured.note')"
                                :invalid="noteTooLong(itemKey)"
                                data-featured-note
                                @update:model-value="(value: string) => (drafts[itemKey] = value)"
                                @blur="commitNote(itemKey)"
                                @keydown.enter.prevent="commitNote(itemKey)"
                            />
                            <span class="market-featured__count" :class="{'market-featured__count--over': noteTooLong(itemKey)}" data-featured-count>{{ t("admin.featured.noteCount", {count: noteLength(noteValue(itemKey)), max: MARKET_LIMITS.featuredNoteMax}) }}</span>
                        </div>
                        <div class="market-featured__ops">
                            <IconButton icon-class="i-lucide-chevron-up" :title="t('admin.featured.moveUp')" :aria-label="t('admin.featured.moveUp')" :disabled="board.items.value[0]?.pluginId === itemKey" data-featured-up @click="board.shift(itemKey, -1)" />
                            <IconButton icon-class="i-lucide-chevron-down" :title="t('admin.featured.moveDown')" :aria-label="t('admin.featured.moveDown')" :disabled="board.items.value[board.items.value.length - 1]?.pluginId === itemKey" data-featured-down @click="board.shift(itemKey, 1)" />
                            <IconButton icon-class="i-lucide-x" :title="t('admin.featured.remove')" :aria-label="t('admin.featured.remove')" data-featured-remove @click="board.remove(itemKey)" />
                        </div>
                    </div>
                </template>
            </SortableList>
            <ul class="market-featured__empties">
                <li v-for="index in emptySlots" :key="index" class="market-featured__empty" :data-featured-slot="index" data-empty>{{ t("admin.featured.slot", {index: index + 1}) }} · {{ t("admin.featured.empty") }}</li>
            </ul>
            <WriteStatus :write="board.write" />

            <form class="market-featured__search" role="search" @submit.prevent="search">
                <Input v-model="term" type="search" icon-class="i-lucide-search" :placeholder="t('admin.featured.searchPlaceholder')" :aria-label="t('admin.featured.searchLabel')" data-featured-search />
                <Button type="submit" variant="subtle" :disabled="searching" data-featured-search-submit>{{ t("admin.featured.searchSubmit") }}</Button>
            </form>
            <p v-if="isFull" class="market-featured__full" data-featured-full>{{ t("admin.featured.full", {max: MARKET_LIMITS.featuredMax}) }}</p>
            <p v-if="searchFailure !== null" class="market-featured__full" role="alert" data-featured-search-error>{{ searchFailure }}</p>
            <p v-else-if="results !== null && results.length === 0" class="market-featured__full">{{ t("admin.featured.noResults") }}</p>
            <ul v-if="results !== null && results.length > 0" class="market-featured__results">
                <li v-for="plugin in results" :key="plugin.id" class="market-featured__candidate" :data-featured-candidate="plugin.id">
                    <PluginMark :id="plugin.id" :display-name="plugin.displayName" size="sm" />
                    <span class="market-featured__name">{{ plugin.displayName ?? plugin.id }}</span>
                    <code class="market-featured__id">{{ plugin.id }}</code>
                    <Button variant="subtle" size="sm" :disabled="isFull || featuredIds.has(plugin.id)" :data-featured-add="plugin.id" @click="board.add(plugin.id)">
                        {{ featuredIds.has(plugin.id) ? t("admin.featured.added") : t("admin.featured.add") }}
                    </Button>
                </li>
            </ul>
        </template>
    </section>
</template>

<style scoped>
.market-featured {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
}

.market-featured__status {
    min-height: 24px;
    margin: 0;
    color: var(--text-muted);
    font-size: var(--text-xs);
}

.market-featured__item,
.market-featured__candidate {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) minmax(0, 1.2fr) auto;
    align-items: center;
    gap: var(--space-3);
    min-height: 56px;
}

.market-featured__candidate {
    grid-template-columns: auto auto minmax(0, 1fr) auto;
    padding: var(--space-2) 0;
    border-bottom: var(--border-w) solid var(--page-rule);
}

.market-featured__main {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
    min-width: 0;
}

.market-featured__name {
    font-weight: var(--weight-medium);
}

.market-featured__id {
    color: var(--text-muted);
    font-family: var(--font-mono);
    font-size: var(--text-xs);
}

.market-featured__note {
    display: flex;
    align-items: center;
    gap: var(--space-2);
}

.market-featured__count {
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
}

.market-featured__count--over {
    color: var(--status-danger);
}

.market-featured__ops {
    display: flex;
}

.market-featured__empties,
.market-featured__results {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    margin: 0;
    padding: 0;
    list-style: none;
}

.market-featured__empty {
    display: flex;
    align-items: center;
    min-height: 56px;
    padding-inline: var(--space-4);
    border: var(--border-w) dashed var(--page-rule);
    border-radius: var(--radius-panel);
    color: var(--text-muted);
}

.market-featured__search {
    display: flex;
    gap: var(--space-2);
}

.market-featured__full {
    margin: 0;
    color: var(--text-muted);
    font-size: var(--text-sm);
}

.market-featured__failed {
    display: flex;
    align-items: center;
    gap: var(--space-3);
}

@media (max-width: 720px) {
    .market-featured__item {
        grid-template-columns: auto minmax(0, 1fr) auto;
    }

    .market-featured__note {
        grid-column: 2 / -1;
        grid-row: 2;
    }
}
</style>
