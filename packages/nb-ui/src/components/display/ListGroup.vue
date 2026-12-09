<script setup lang="ts">
import {useId} from "vue";

const props = defineProps<{
    title: string;
    count?: number;
}>();

defineSlots<{
    default?: () => unknown;
    actions?: () => unknown;
}>();

const headingId = useId();
</script>

<template>
    <section class="nb-list-group">
        <header class="nb-list-group__header">
            <h3 :id="headingId" class="nb-list-group__title">{{ props.title }}</h3>
            <span v-if="props.count !== undefined" class="nb-list-group__count">{{ props.count }}</span>
            <span v-if="$slots.actions" class="nb-list-group__actions"><slot name="actions" /></span>
        </header>
        <div v-if="$slots.default" role="list" :aria-labelledby="headingId">
            <slot />
        </div>
    </section>
</template>

<style scoped>
/* 组与组之间隔得比标题与本组的行远：标题贴着自己的组（设计语言“分组与层次”）。 */
.nb-list-group + .nb-list-group {
    margin-top: var(--space-7);
}

.nb-list-group__header {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    min-height: 24px;
    margin-bottom: var(--space-2);
}

.nb-list-group__title {
    margin: 0;
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
}

.nb-list-group__count {
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
}

.nb-list-group__actions {
    display: flex;
    align-items: center;
    margin-left: auto;
}
</style>
