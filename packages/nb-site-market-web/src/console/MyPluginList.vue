<script setup lang="ts">
/** 我登记的插件：一行一个，状态与各状态的版本数，点进插件页。 */
import type {PluginSummary} from "@notnotype/nb-site-market-contract/constants";
import {Badge, Button, EmptyState} from "@notnotype/nb-ui/components";
import {RouterLink} from "vue-router";

import PluginMark from "../components/PluginMark.vue";
import {pluginPath} from "../catalog/paths";
import {useMarketText} from "../text";
import {pluginStatusKind, STATUS_TONE} from "./status";
import SectionHeading from "./SectionHeading.vue";

defineProps<{readonly plugins: readonly PluginSummary[]}>();
const t = useMarketText();
</script>

<template>
    <section class="market-mine" data-console-block="plugins" :aria-label="t('console.mine.title')">
        <SectionHeading>{{ t("console.mine.title") }}</SectionHeading>
        <EmptyState v-if="plugins.length === 0" :title="t('console.mine.empty')" :description="t('console.mine.emptyHint')" icon-class="i-lucide-package" data-console-empty />
        <ul v-else class="market-mine__list">
            <li v-for="plugin in plugins" :key="plugin.id" class="market-mine__row" :data-my-plugin="plugin.id" :data-status="pluginStatusKind(plugin)">
                <PluginMark :id="plugin.id" size="md" />
                <div class="market-mine__main">
                    <code class="market-mine__id">{{ plugin.id }}</code>
                    <span class="market-mine__repo">{{ plugin.repository }}</span>
                </div>
                <div class="market-mine__counts">
                    <Badge :tone="STATUS_TONE[pluginStatusKind(plugin)]" variant="soft" size="sm">{{ t(`console.plugin.status.${pluginStatusKind(plugin)}`) }}</Badge>
                    <span v-if="plugin.versionCounts.included > 0">{{ t("console.mine.included", {count: plugin.versionCounts.included}) }}</span>
                    <span v-if="plugin.versionCounts.pending > 0">{{ t("console.mine.pending", {count: plugin.versionCounts.pending}) }}</span>
                    <span v-if="plugin.versionCounts.check_failed > 0">{{ t("console.mine.failed", {count: plugin.versionCounts.check_failed}) }}</span>
                    <span v-if="Object.values(plugin.versionCounts).every((count) => count === 0)">{{ t("console.mine.noVersions") }}</span>
                </div>
                <Button :as="RouterLink" :to="`/console${pluginPath(plugin.id)}`" variant="subtle" size="sm" data-my-plugin-open>{{ t("console.mine.open") }}</Button>
            </li>
        </ul>
    </section>
</template>

<style scoped>
.market-mine__list {
    margin: 0;
    padding: 0;
    list-style: none;
    border-top: 2px solid var(--text-main);
}

.market-mine__row {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto auto;
    align-items: center;
    gap: var(--space-4);
    min-height: 72px;
    padding: var(--space-3) 0;
    border-bottom: var(--border-w) solid var(--page-rule);
}

.market-mine__main {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
}

.market-mine__id {
    font-family: var(--font-mono);
    font-size: var(--text-sm);
}

.market-mine__repo {
    overflow: hidden;
    color: var(--text-muted);
    font-size: var(--text-xs);
    text-overflow: ellipsis;
    white-space: nowrap;
}

.market-mine__counts {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-3);
    color: var(--text-muted);
    font-size: var(--text-xs);
}

@media (max-width: 720px) {
    .market-mine__row {
        grid-template-columns: auto minmax(0, 1fr) auto;
    }

    .market-mine__counts {
        grid-column: 2 / -1;
        grid-row: 2;
    }
}
</style>
