<script setup lang="ts">
/**
 * 管理区列表的外框：读取失败的错误行（带重试）、第一次读取的骨架、空态、总数与翻页。行由页面用默认插槽画。
 * 块根的 `data-state` 与公开页的块一致（`loading`、`ready`、`empty`、`error`）。
 */
import {SitePagination} from "@notnotype/nb-site-shell/shell";
import {Skeleton, EmptyState} from "@notnotype/nb-ui/components";
import {computed} from "vue";

import BlockError from "../components/BlockError.vue";
import type {BlockState} from "../catalog/use-catalog-block";
import type {MarketApiFailure} from "../http/api";
import {useMarketText} from "../text";

const props = defineProps<{
    readonly name: string;
    readonly state: BlockState;
    readonly hasData: boolean;
    readonly failure: MarketApiFailure | null;
    readonly retryIn: number;
    readonly emptyText: string;
    readonly total: number;
    readonly page: number;
    readonly pageSize: number;
}>();
const emit = defineEmits<{(event: "retry"): void; (event: "page", page: number): void}>();
const t = useMarketText();
const pageCount = computed(() => Math.max(1, Math.ceil(props.total / Math.max(1, props.pageSize))));
</script>

<template>
    <section class="market-admin-list" :data-block="name" :data-state="state">
        <BlockError v-if="state === 'error'" :block="name" :failure="failure" :retry-in="retryIn" :title="t('admin.list.loadFailed')" @retry="emit('retry')" />
        <div v-if="!hasData && state !== 'error'" class="market-admin-list__skeleton" aria-busy="true">
            <Skeleton shape="block" height="64px" />
            <Skeleton shape="block" height="64px" />
            <Skeleton shape="block" height="64px" />
        </div>
        <EmptyState v-else-if="hasData && state === 'empty'" :title="emptyText" icon-class="i-lucide-inbox" data-admin-empty />
        <template v-else-if="hasData">
            <p class="market-admin-list__total" data-admin-total>{{ t("admin.list.total", {total}) }}</p>
            <slot />
            <SitePagination v-if="pageCount > 1" :model-value="page" :page-count="pageCount" :nav-label="t('admin.list.pagination')" data-admin-pager @update:model-value="(value: number) => emit('page', value)" />
        </template>
    </section>
</template>

<style scoped>
.market-admin-list {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
}

.market-admin-list__skeleton {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
}

.market-admin-list__total {
    margin: 0;
    color: var(--text-muted);
    font-size: var(--text-xs);
}
</style>
