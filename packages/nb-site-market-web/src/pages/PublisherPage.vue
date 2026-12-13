<script setup lang="ts">
/** 作者主页 `/publishers/:name`：发布者名与占名时刻，名下公开可见的插件用与列表相同的卡片、筛选与分页。 */
import {computed, ref, watch} from "vue";
import {useRoute} from "vue-router";

import {useAppContext} from "../app-context";
import {fullDate} from "../catalog/format";
import NotFoundView from "../components/NotFoundView.vue";
import PageTitle from "../components/PageTitle.vue";
import PluginListView from "../components/PluginListView.vue";
import {useDocumentTitle} from "../document-title";
import type {MarketApiFailure} from "../http/api";
import {useMarketText} from "../text";

const ctx = useAppContext();
const t = useMarketText();
const route = useRoute();
// 路由参数 `name` 在离开本页时会变成别的页的（例如详情页的插件名）：只在本页还是当前路由时跟着变。
const hostRoute = route.name;
const name = ref(String(route.params.name));
watch(
    () => (route.name === hostRoute ? String(route.params.name) : null),
    (next) => {
        if (next !== null) name.value = next;
    },
);
useDocumentTitle(() => name.value);

const since = ref<string | null>(null);
const total = ref<number | null>(null);
const missing = ref(false);
// 同一个页面组件换了发布者：上一位的统计与“没找到”都不再适用（列表主体按名字重建，见模板的 `key`）。
watch(name, () => {
    since.value = null;
    total.value = null;
    missing.value = false;
});

function onLoaded(response: {readonly total: number; readonly publisher?: {readonly since: string}}): void {
    total.value = response.total;
    since.value = response.publisher?.since ?? null;
}

function onFailed(failure: MarketApiFailure): void {
    missing.value = failure.kind === "code" && failure.code === "not_found";
}
</script>

<template>
    <NotFoundView v-if="missing" title="catalog.publisherNotFound" />
    <div v-else class="market-publisher" data-market-page="publisher">
        <PageTitle :title="name">
            <template #aside>
                <span v-if="since !== null" data-market-publisher-since>{{ t("publisherPage.since", {date: fullDate(since)}) }} · {{ t("publisherPage.pluginsCount", {count: total ?? 0}) }}</span>
            </template>
        </PageTitle>
        <PluginListView :key="name" :load="(query, signal) => ctx.api.getPublisher(name, query, signal)" @loaded="onLoaded" @failed="onFailed" />
    </div>
</template>

<style scoped>
.market-publisher {
    box-sizing: border-box;
    width: 100%;
    max-width: var(--market-shell-width);
    margin-inline: auto;
    padding: var(--space-7) var(--market-shell-gutter) var(--space-8);
}
</style>
