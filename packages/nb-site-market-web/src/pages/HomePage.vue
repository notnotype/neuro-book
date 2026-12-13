<script setup lang="ts">
/**
 * 首页：精选跨页、分类入口、最近更新。
 *
 * 精选与分类两个响应都落定（成功、空、失败）之前，首屏只有一个定高的骨架，落定后一起淡入；精选失败按空处理（不画错误行：
 * 错误行会把下面的内容顶下去），分类失败画一行带重试的错误。最近更新单独读、画在首屏后面，所以它不会被首屏的落定推动。
 */
import {MARKET_CATEGORIES} from "@notnotype/nb-site-market-contract/constants";
import {Button, EmptyState, Skeleton} from "@notnotype/nb-ui/components";
import {computed, onMounted} from "vue";
import {RouterLink} from "vue-router";

import {useAppContext} from "../app-context";
import {useCatalogBlock} from "../catalog/use-catalog-block";
import BlockError from "../components/BlockError.vue";
import CategoryTile from "../components/CategoryTile.vue";
import FeaturedSpread from "../components/FeaturedSpread.vue";
import PageTitle from "../components/PageTitle.vue";
import PluginCard from "../components/PluginCard.vue";
import {useDocumentTitle} from "../document-title";
import {useMarketText} from "../text";

const RECENT_COUNT = 8;
const ctx = useAppContext();
const t = useMarketText();
useDocumentTitle(() => t("home.title"));

const featured = useCatalogBlock((signal) => ctx.api.featured(signal), (data) => data.items.length === 0);
const categories = useCatalogBlock((signal) => ctx.api.categories(signal));
const recent = useCatalogBlock((signal) => ctx.api.listPlugins({pageSize: RECENT_COUNT}, signal), (data) => data.items.length === 0);

onMounted(() => {
    void featured.run();
    void categories.run();
    void recent.run();
});

const settled = computed(() => featured.state.value !== "loading" && categories.state.value !== "loading");
/** 精选失败与为空一样整块不画。 */
const featuredItems = computed(() => (featured.state.value === "ready" ? (featured.data.value?.items ?? []) : []));
const counts = computed(() => new Map((categories.data.value?.items ?? []).map((item) => [item.id, item.count])));
const total = computed(() => recent.data.value?.total ?? 0);
</script>

<template>
    <div class="market-home" data-market-page="home">
        <PageTitle :title="t('home.title')" />

        <div v-if="!settled" class="market-home__skeleton" role="status" :aria-label="t('home.loadingLabel')" data-block="hero" data-state="loading">
            <Skeleton shape="block" height="260px" />
            <Skeleton shape="block" height="140px" />
        </div>

        <div v-else class="market-home__hero" data-block="hero" data-state="ready">
            <section v-if="featuredItems.length > 0" class="market-home__section" data-block="featured" data-state="ready" :aria-label="t('home.featured')">
                <h2 class="market-home__heading">{{ t("home.featured") }}</h2>
                <FeaturedSpread :items="featuredItems" />
            </section>
            <span v-else data-block="featured" data-state="empty" hidden />

            <section class="market-home__section" :data-block="'categories'" :data-state="categories.state.value" :aria-label="t('home.categories')">
                <h2 class="market-home__heading">{{ t("home.categories") }}</h2>
                <BlockError v-if="categories.state.value === 'error'" block="categories" :failure="categories.failure.value" :retry-in="categories.retryIn.value" :title="t('catalog.loadFailed')" @retry="categories.run()" />
                <div v-else class="market-home__tiles">
                    <CategoryTile v-for="category in MARKET_CATEGORIES" :key="category.id" :id="category.id" :count="counts.get(category.id) ?? 0" />
                </div>
            </section>
        </div>

        <section v-if="settled" class="market-home__section" data-block="recent" :data-state="recent.state.value" :aria-label="t('home.recent')">
            <div class="market-home__recent-head">
                <h2 class="market-home__heading">{{ t("home.recent") }}</h2>
                <Button v-if="total > 0" :as="RouterLink" to="/plugins" variant="ghost" size="sm" icon-class="i-lucide-arrow-right" data-market-all>{{ t("home.allPlugins", {count: total}) }}</Button>
            </div>
            <BlockError v-if="recent.state.value === 'error'" block="recent" :failure="recent.failure.value" :retry-in="recent.retryIn.value" :title="t('catalog.loadFailed')" @retry="recent.run()" />
            <div v-else-if="recent.state.value === 'loading'" class="market-home__grid" aria-busy="true">
                <PluginCard v-for="index in RECENT_COUNT" :key="index" skeleton />
            </div>
            <EmptyState v-else-if="recent.state.value === 'empty'" :title="t('home.recentEmpty')" icon-class="i-lucide-package" data-market-recent-empty>
                <template #action><Button :as="RouterLink" to="/console" variant="subtle" size="sm" data-market-register>{{ t("home.register") }}</Button></template>
            </EmptyState>
            <div v-else class="market-home__grid">
                <PluginCard v-for="(plugin, index) in recent.data.value?.items ?? []" :key="plugin.id" :plugin="plugin" :enter-step="index" />
            </div>
        </section>
    </div>
</template>

<style scoped>
.market-home {
    box-sizing: border-box;
    width: 100%;
    max-width: var(--market-shell-width);
    margin-inline: auto;
    padding: var(--space-7) var(--market-shell-gutter) var(--space-8);
}

/* 骨架的高度取精选加分类入口的典型高度，落定后整块淡入。 */
.market-home__skeleton {
    display: flex;
    flex-direction: column;
    gap: var(--space-7);
}

.market-home__hero {
    display: flex;
    flex-direction: column;
    gap: var(--space-8);
    animation: market-home-in var(--motion-enter) var(--ease-layout) both;
}

@keyframes market-home-in {
    from {
        opacity: 0;
    }

    to {
        opacity: 1;
    }
}

.market-home__section {
    margin-top: var(--space-8);
}

.market-home__hero .market-home__section {
    margin-top: 0;
}

.market-home__heading {
    margin: 0 0 var(--space-4);
    font-family: var(--font-display);
    font-size: var(--text-xl);
    font-weight: var(--weight-normal);
}

.market-home__tiles {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
    gap: var(--space-3);
}

.market-home__recent-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--space-4);
}

.market-home__grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    column-gap: var(--space-8);
}

@media (max-width: 720px) {
    .market-home__grid {
        grid-template-columns: minmax(0, 1fr);
    }

    .market-home__hero {
        gap: var(--space-7);
    }
}
</style>
