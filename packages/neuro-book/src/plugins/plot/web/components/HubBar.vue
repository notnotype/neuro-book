<script setup lang="ts">
/** 因果景里一块的岛头：46px 一行，左边留给五个页签（`--hub-start-pad`），右边是这一块自己的工具（`HubBar.md`）。 */
const props = defineProps<{label: string}>();
</script>

<template>
    <header class="hub-bar" role="toolbar" :aria-label="props.label" data-hub-bar><slot name="toolbar" /></header>
</template>

<style scoped>
.hub-bar {
    position: relative;
    display: flex;
    flex: none;
    min-height: 46px;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: 6px 8px;
    padding: 6px var(--hub-end-pad, 12px) 6px var(--hub-start-pad, 12px);
}
.hub-bar::after {
    content: "";
    position: absolute;
    right: 14px;
    bottom: 0;
    left: 14px;
    border-bottom: var(--border-w) solid var(--divider);
}
</style>
