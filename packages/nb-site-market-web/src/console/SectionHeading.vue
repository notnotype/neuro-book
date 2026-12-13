<script setup lang="ts">
/** 控制台各区块的小标题：宋体二级标题，与公开页的页标题同一套字。 */
</script>

<template>
    <h2 class="market-section-heading"><slot /></h2>
</template>

<style scoped>
.market-section-heading {
    margin: 0 0 var(--space-3);
    font-family: var(--font-display);
    font-size: var(--text-xl);
    font-weight: var(--weight-normal);
}
</style>
