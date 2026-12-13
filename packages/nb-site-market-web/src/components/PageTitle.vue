<script setup lang="ts">
/** 公开页的页标题：宋体大标题，右侧放一行统计，下面是粗细两道分隔线（评审定稿的“宋体标题与粗分隔线”）。 */
defineProps<{readonly title: string}>();
</script>

<template>
    <header class="market-title">
        <div class="market-title__row">
            <h1 class="market-title__text" data-market-title>{{ title }}</h1>
            <div class="market-title__aside"><slot name="aside" /></div>
        </div>
        <div class="market-title__rule" aria-hidden="true" />
    </header>
</template>

<style scoped>
.market-title {
    margin-bottom: var(--space-6);
}

.market-title__row {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    justify-content: space-between;
    gap: var(--space-2) var(--space-5);
    padding-bottom: var(--space-3);
}

/* 标题字重不超过 500：没有 CJK 宋体的设备上回退字体偏粗，再加粗会糊。 */
.market-title__text {
    margin: 0;
    font-family: var(--font-display);
    font-size: 40px;
    font-weight: var(--weight-normal);
    line-height: 1.15;
}

.market-title__aside {
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
}

.market-title__rule {
    height: 4px;
    border-top: 2px solid var(--text-main);
    border-bottom: var(--border-w) solid var(--text-main);
}

@media (max-width: 720px) {
    .market-title__text {
        font-size: 30px;
    }
}
</style>
