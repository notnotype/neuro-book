<script setup lang="ts">
/** 首页的分类入口：分类名与个数，点进按这个分类筛选的列表。 */
import {MARKET_CATEGORIES} from "@notnotype/nb-site-market-contract/constants";
import {computed} from "vue";
import {RouterLink} from "vue-router";

import {CATEGORY_ICON} from "../catalog/categories";

const props = defineProps<{readonly id: string; readonly count: number}>();
const entry = computed(() => MARKET_CATEGORIES.find((category) => category.id === props.id));
</script>

<template>
    <RouterLink v-if="entry" class="market-tile" :to="{path: '/plugins', query: {category: id}}" :data-category-tile="id">
        <span :class="CATEGORY_ICON[entry.id]" class="market-tile__icon" aria-hidden="true" />
        <span class="market-tile__name">{{ entry.nameZh }}</span>
        <span class="market-tile__count">{{ count }}</span>
    </RouterLink>
</template>

<style scoped>
.market-tile {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    box-sizing: border-box;
    height: 44px;
    padding: 0 var(--space-4);
    border: var(--border-w) solid var(--page-rule);
    border-radius: var(--radius-panel);
    background: var(--page-surface);
    color: var(--text-main);
    text-decoration: none;
    transition: border-color var(--motion-fast) var(--ease-layout), background-color var(--motion-fast) var(--ease-layout);
}

.market-tile:hover {
    border-color: color-mix(in srgb, var(--text-muted) 55%, var(--page-rule));
    background: color-mix(in srgb, var(--text-muted) 6%, var(--page-surface));
}

.market-tile:focus-visible {
    outline: 2px solid var(--focus-outline);
    outline-offset: 2px;
}

.market-tile__icon {
    flex: none;
    width: 16px;
    height: 16px;
    color: var(--text-muted);
}

.market-tile__name {
    flex: 1 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.market-tile__count {
    flex: none;
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
}
</style>
