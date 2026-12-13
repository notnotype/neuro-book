<script setup lang="ts">
/** 插件列表页 `/plugins`：筛选条件都在查询串里（`components/PluginListView.vue`）。 */
import {computed} from "vue";
import {useRoute} from "vue-router";

import {useAppContext} from "../app-context";
import {parseListQuery} from "../catalog/list-query";
import PageTitle from "../components/PageTitle.vue";
import PluginListView from "../components/PluginListView.vue";
import {useDocumentTitle} from "../document-title";
import {useMarketText} from "../text";

const ctx = useAppContext();
const t = useMarketText();
const route = useRoute();
const q = computed(() => parseListQuery(route.query).q);
const title = computed(() => (q.value === "" ? t("list.title") : t("list.queryTitle", {q: q.value})));
useDocumentTitle(() => title.value);
</script>

<template>
    <div class="market-plugins" data-market-page="plugins">
        <PageTitle :title="title" />
        <PluginListView :load="(query, signal) => ctx.api.listPlugins(query, signal)" />
    </div>
</template>

<style scoped>
.market-plugins {
    box-sizing: border-box;
    width: 100%;
    max-width: var(--market-shell-width);
    margin-inline: auto;
    padding: var(--space-7) var(--market-shell-gutter) var(--space-8);
}
</style>
