<script setup lang="ts">
/**
 * 插件列表的主体：筛选条、摘要行、两列卡片行与分页；插件列表页与作者主页共用，差别只在 `load` 读哪个接口。
 *
 * 条件只在地址的查询串里（`catalog/list-query.ts`）；搜索与标签是提交式（回车或点按钮），分类与排序选了就生效。
 * 地址一变就重读：取消在途的请求，只显示最后一次的结果；失败（含 `rate_limited`）时旧结果保留在原位，上面多一行带重试的错误。
 */
import {CATALOG_SORTS, MARKET_CATEGORIES, type CatalogListResponse} from "@notnotype/nb-site-market-contract/constants";
import {DiscoverSummaryRow, type DiscoverChip} from "@notnotype/nb-site-shell/discover";
import {SitePagination} from "@notnotype/nb-site-shell/shell";
import {Button, EmptyState, Input, Select} from "@notnotype/nb-ui/components";
import {computed, ref, watch} from "vue";
import {useRoute, useRouter} from "vue-router";

import {defaultSort, listQueryToRequest, listQueryToRoute, parseListQuery, type ListQuery} from "../catalog/list-query";
import {useCatalogBlock} from "../catalog/use-catalog-block";
import type {ApiResult, CatalogQuery, MarketApiFailure} from "../http/api";
import {useMarketText, type MarketTextKey} from "../text";
import BlockError from "./BlockError.vue";
import PluginCard from "./PluginCard.vue";

const PAGE_SIZE = 24;
const SKELETON_COUNT = 6;
const ALL = "__all__";
type ChipId = "category" | "tag" | "sort";

const props = defineProps<{readonly load: (query: CatalogQuery, signal: AbortSignal) => Promise<ApiResult<CatalogListResponse>>}>();
const emit = defineEmits<{
    (event: "loaded", response: CatalogListResponse): void;
    (event: "failed", failure: MarketApiFailure): void;
}>();

const t = useMarketText();
const route = useRoute();
const router = useRouter();

const query = computed<ListQuery>(() => parseListQuery(route.query));
const block = useCatalogBlock((signal) => props.load(listQueryToRequest(query.value, PAGE_SIZE), signal), (data) => data.items.length === 0);

// 触发源是请求本身的序列化：`query` 每次求值都是新对象，路由参数一变就会白读一次；而离开本页（路由名变了）时
// 地址上的查询串会换成别的页的，这时不能再读（会多发一条缺省条件的目录请求）。
const hostRoute = route.name;
watch(
    () => (route.name === hostRoute ? JSON.stringify(listQueryToRequest(query.value, PAGE_SIZE)) : null),
    (key) => {
        if (key !== null) void block.run();
    },
    {immediate: true, flush: "sync"},
);
watch(block.data, (data) => {
    if (data !== null) emit("loaded", data);
});
watch(block.failure, (failure) => {
    if (failure !== null) emit("failed", failure);
});

// ---- 提交式的搜索与标签：输入框里是草稿，回车或点按钮才写进地址；地址变了（后退、清除筛选）草稿跟着地址走。
const qDraft = ref(query.value.q);
const tagDraft = ref(query.value.tag);
watch(() => query.value.q, (next) => (qDraft.value = next));
watch(() => query.value.tag, (next) => (tagDraft.value = next));

function go(next: Partial<ListQuery>): void {
    // 条件变了回第一页；只翻页时 `page` 由调用方给。
    const merged: ListQuery = {...query.value, page: 1, ...next};
    void router.push({path: route.path, query: listQueryToRoute(merged)});
}

function submit(): void {
    const q = qDraft.value.trim();
    go({q, tag: tagDraft.value.trim(), sort: query.value.sort === defaultSort(query.value.q) ? defaultSort(q) : query.value.sort});
}

const SORT_KEY: Record<(typeof CATALOG_SORTS)[number], MarketTextKey> = {
    relevance: "list.sortRelevance",
    updated: "list.sortUpdated",
    "first-included": "list.sortFirstIncluded",
    name: "list.sortName",
};
const sortOptions = computed(() => CATALOG_SORTS.map((value) => ({value, label: t(SORT_KEY[value])})));
const categoryOptions = computed(() => [{value: ALL, label: t("list.allCategories")}, ...MARKET_CATEGORIES.map((category) => ({value: category.id, label: category.nameZh}))]);

const filtered = computed(() => query.value.q !== "" || query.value.category !== "" || query.value.tag !== "" || query.value.sort !== defaultSort(query.value.q));

const chips = computed<DiscoverChip<ChipId>[]>(() => {
    const list: DiscoverChip<ChipId>[] = [];
    const q = query.value;
    if (q.category !== "") {
        const name = MARKET_CATEGORIES.find((category) => category.id === q.category)?.nameZh ?? q.category;
        list.push({id: "category", label: name, removeLabel: t("list.removeCategory", {name})});
    }
    if (q.tag !== "") list.push({id: "tag", label: q.tag, removeLabel: t("list.removeTag", {name: q.tag})});
    if (q.sort !== defaultSort(q.q)) list.push({id: "sort", label: t(SORT_KEY[q.sort]), removeLabel: t("list.removeSort")});
    return list;
});

function removeChip(id: ChipId): void {
    if (id === "category") go({category: ""});
    else if (id === "tag") go({tag: ""});
    else go({sort: defaultSort(query.value.q)});
}

function clearFilters(): void {
    void router.push({path: route.path});
}

const summary = computed(() => {
    const data = block.data.value;
    if (data === null) return t("list.loading");
    return t(query.value.q === "" ? "list.total" : "list.found", {total: data.total});
});

const pageCount = computed(() => Math.max(1, Math.ceil((block.data.value?.total ?? 0) / PAGE_SIZE)));
const outOfRange = computed(() => block.state.value === "empty" && query.value.page > 1 && (block.data.value?.total ?? 0) > 0);
const empty = computed(() => block.state.value === "empty");
/** 旧内容在场而新的在读：卡片变淡并标 `aria-busy`，不换成骨架（骨架会让列表高度跳）。 */
const stale = computed(() => block.pending.value && block.data.value !== null);
</script>

<template>
    <div class="market-list" data-block="plugins" :data-state="block.state.value" :data-retry-after="block.retryIn.value > 0 ? block.retryIn.value : undefined">
        <form class="market-list__filters" role="search" @submit.prevent="submit">
            <Input v-model="qDraft" type="search" class="market-list__q" icon-class="i-lucide-search" :placeholder="t('list.searchPlaceholder')" :aria-label="t('list.searchLabel')" data-filter="q" />
            <Select
                :model-value="query.category === '' ? ALL : query.category"
                :options="categoryOptions"
                class="market-list__select"
                :aria-label="t('list.category')"
                data-filter="category"
                @update:model-value="(value: string) => go({category: value === ALL ? '' : value})"
            />
            <Input v-model="tagDraft" class="market-list__tag" :placeholder="t('list.tag')" :aria-label="t('list.tag')" data-filter="tag" />
            <Select :model-value="query.sort" :options="sortOptions" class="market-list__select" :aria-label="t('list.sort')" data-filter="sort" @update:model-value="(value: string) => go({sort: value as (typeof CATALOG_SORTS)[number]})" />
            <Button type="submit" variant="subtle" data-filter-submit>{{ t("list.submit") }}</Button>
        </form>

        <DiscoverSummaryRow :summary="summary" :chips="chips" :clearable="filtered" :chips-label="t('list.activeFilters')" :clear-label="t('catalog.clearFilters')" @remove="removeChip" @clear="clearFilters" />

        <BlockError v-if="block.state.value === 'error'" block="plugins" :failure="block.failure.value" :retry-in="block.retryIn.value" :title="t('catalog.loadFailed')" @retry="block.run()" />

        <div v-if="block.data.value === null && block.state.value !== 'error'" class="market-list__grid" aria-busy="true">
            <PluginCard v-for="index in SKELETON_COUNT" :key="index" skeleton />
        </div>
        <EmptyState v-else-if="empty" class="market-list__empty" :title="t('catalog.empty')" icon-class="i-lucide-package-search" data-market-empty>
            <template #action>
                <Button v-if="outOfRange" variant="subtle" data-market-first-page @click="go({page: 1})">{{ t("catalog.backToFirst") }}</Button>
                <Button v-else-if="filtered" variant="subtle" data-market-clear @click="clearFilters">{{ t("catalog.clearFilters") }}</Button>
            </template>
        </EmptyState>
        <div v-else-if="block.data.value !== null" class="market-list__grid" :class="{'market-list__grid--stale': stale}" :aria-busy="stale">
            <PluginCard v-for="plugin in block.data.value.items" :key="plugin.id" :plugin="plugin" />
        </div>

        <SitePagination
            v-if="pageCount > 1"
            class="market-list__pager"
            :model-value="query.page"
            :page-count="pageCount"
            :nav-label="t('list.pagination')"
            data-market-pager
            @update:model-value="(page: number) => go({page})"
        />
    </div>
</template>

<style scoped>
.market-list__filters {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 170px 140px 140px auto;
    gap: var(--space-3);
    align-items: center;
}

.market-list__grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    column-gap: var(--space-8);
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.market-list__grid--stale {
    opacity: 0.55;
}

.market-list__empty {
    min-height: 280px;
}

.market-list__pager {
    justify-content: center;
    margin-top: var(--space-6);
}

@media (max-width: 960px) {
    .market-list__filters {
        grid-template-columns: repeat(3, minmax(0, 1fr));
    }

    .market-list__q {
        grid-column: 1 / -1;
    }
}

@media (max-width: 720px) {
    .market-list__filters {
        grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    }

    .market-list__grid {
        grid-template-columns: minmax(0, 1fr);
    }
}
</style>
