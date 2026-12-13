<script setup lang="ts">
/** 分类目录页：按分类表的顺序列出序号、中文名、说明与个数（点线连接），点一个进入按它筛选的列表。 */
import {MARKET_CATEGORIES} from "@notnotype/nb-site-market-contract/constants";
import {Skeleton} from "@notnotype/nb-ui/components";
import {computed, onMounted} from "vue";
import {RouterLink} from "vue-router";

import {useAppContext} from "../app-context";
import {useCatalogBlock} from "../catalog/use-catalog-block";
import BlockError from "../components/BlockError.vue";
import PageTitle from "../components/PageTitle.vue";
import {useDocumentTitle} from "../document-title";
import {useMarketText} from "../text";

const ctx = useAppContext();
const t = useMarketText();
useDocumentTitle(() => t("categoriesPage.title"));

const categories = useCatalogBlock((signal) => ctx.api.categories(signal));
onMounted(() => void categories.run());
const counts = computed(() => new Map((categories.data.value?.items ?? []).map((item) => [item.id, item.count])));
</script>

<template>
    <div class="market-categories" data-market-page="categories">
        <PageTitle :title="t('categoriesPage.title')" />
        <div :data-block="'categories'" :data-state="categories.state.value">
            <BlockError v-if="categories.state.value === 'error'" block="categories" :failure="categories.failure.value" :retry-in="categories.retryIn.value" :title="t('catalog.loadFailed')" @retry="categories.run()" />
            <ol v-else class="market-categories__list">
                <li v-for="(category, index) in MARKET_CATEGORIES" :key="category.id" class="market-categories__row">
                    <RouterLink class="market-categories__link" :to="{path: '/plugins', query: {category: category.id}}" :data-category-row="category.id">
                        <span class="market-categories__no">{{ String(index + 1).padStart(2, "0") }}</span>
                        <span class="market-categories__text">
                            <span class="market-categories__name">{{ category.nameZh }}</span>
                            <span class="market-categories__summary">{{ category.summary }}</span>
                        </span>
                        <span class="market-categories__leader" aria-hidden="true" />
                        <Skeleton v-if="categories.state.value === 'loading'" width="2.5em" />
                        <span v-else class="market-categories__count">{{ t("categoriesPage.count", {count: counts.get(category.id) ?? 0}) }}</span>
                    </RouterLink>
                </li>
            </ol>
        </div>
    </div>
</template>

<style scoped>
.market-categories {
    box-sizing: border-box;
    width: 100%;
    max-width: var(--market-shell-width);
    margin-inline: auto;
    padding: var(--space-7) var(--market-shell-gutter) var(--space-8);
}

.market-categories__list {
    margin: 0;
    padding: 0;
    list-style: none;
}

.market-categories__row {
    border-bottom: var(--border-w) solid var(--page-rule);
}

.market-categories__link {
    display: flex;
    align-items: center;
    gap: var(--space-4);
    box-sizing: border-box;
    height: 72px;
    color: inherit;
    text-decoration: none;
}

.market-categories__link:hover .market-categories__name {
    text-decoration: underline;
    text-underline-offset: 3px;
}

.market-categories__link:focus-visible {
    outline: 2px solid var(--focus-outline);
    outline-offset: -2px;
}

.market-categories__no {
    flex: none;
    width: 2.2em;
    color: var(--text-muted);
    font-family: var(--font-display);
    font-size: var(--text-lg);
    font-variant-numeric: tabular-nums;
}

.market-categories__text {
    display: flex;
    flex: 0 1 auto;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
}

.market-categories__name {
    font-family: var(--font-display);
    font-size: var(--text-lg);
}

.market-categories__summary {
    overflow: hidden;
    color: var(--text-muted);
    font-size: var(--text-xs);
    text-overflow: ellipsis;
    white-space: nowrap;
}

/* 点线把名称与个数连起来，个数贴右端对齐。 */
.market-categories__leader {
    flex: 1 1 24px;
    align-self: flex-end;
    height: 1px;
    margin-bottom: 26px;
    border-bottom: 2px dotted var(--page-rule);
}

.market-categories__count {
    flex: none;
    min-width: 3em;
    color: var(--text-secondary);
    font-variant-numeric: tabular-nums;
    text-align: right;
}

@media (max-width: 720px) {
    .market-categories__summary {
        display: none;
    }
}
</style>
