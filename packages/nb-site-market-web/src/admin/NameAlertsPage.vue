<script setup lang="ts">
/** 管理区：名字提醒（只读）。新占的发布者名与已有的名字太像时记一条，给管理员留意仿冒。 */
import {computed, onMounted} from "vue";

import {useAppContext} from "../app-context";
import {fullDate} from "../catalog/format";
import {useCatalogBlock} from "../catalog/use-catalog-block";
import BlockError from "../components/BlockError.vue";
import SectionHeading from "../console/SectionHeading.vue";
import {useDocumentTitle} from "../document-title";
import {useMarketText} from "../text";

const ctx = useAppContext();
const t = useMarketText();
useDocumentTitle(() => t("admin.nameAlerts.title"));

const block = useCatalogBlock((signal) => ctx.api.adminNameAlerts(signal), (data) => data.items.length === 0);
onMounted(() => void block.run());
const items = computed(() => block.data.value?.items ?? []);
</script>

<template>
    <section data-block="name-alerts" :data-state="block.state.value">
        <SectionHeading>{{ t("admin.nameAlerts.title") }}</SectionHeading>
        <BlockError v-if="block.state.value === 'error'" block="name-alerts" :failure="block.failure.value" :retry-in="block.retryIn.value" :title="t('admin.list.loadFailed')" @retry="block.run()" />
        <p v-else-if="block.state.value === 'empty'" class="market-alerts__empty" data-admin-empty>{{ t("admin.nameAlerts.empty") }}</p>
        <ul v-else class="market-alerts__list">
            <li v-for="item in items" :key="`${item.publisher}-${item.similarTo}`" class="market-alerts__row" :data-alert-row="item.publisher">
                <code>{{ item.publisher }}</code>
                <span>{{ t(`admin.nameAlerts.${item.rule}`, {other: item.similarTo}) }}</span>
                <span class="market-alerts__time">{{ fullDate(item.createdAt) }}</span>
            </li>
        </ul>
    </section>
</template>

<style scoped>
.market-alerts__list {
    margin: 0;
    padding: 0;
    list-style: none;
    border-top: 2px solid var(--text-main);
}

.market-alerts__row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-3);
    min-height: 48px;
    border-bottom: var(--border-w) solid var(--page-rule);
}

.market-alerts__time,
.market-alerts__empty {
    color: var(--text-muted);
    font-size: var(--text-sm);
}
</style>
