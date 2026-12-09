<script setup lang="ts">
import type {HTMLAttributes} from "vue";

const props = defineProps<{title: string; titleId?: string; titleAttrs?: Readonly<Record<string, string>>} & /* @vue-ignore */ HTMLAttributes>();
</script>

<template>
    <header class="nb-site-page-header">
        <h1 v-bind="props.titleAttrs" :id="props.titleId" class="nb-site-page-header__title">{{ props.title }}</h1>
        <div v-if="$slots.meta" class="nb-site-page-header__meta">
            <slot name="meta" />
        </div>
        <div v-if="$slots.actions" class="nb-site-page-header__actions">
            <slot name="actions" />
        </div>
    </header>
</template>

<style scoped>
.nb-site-page-header {
    display: flex;
    align-items: center;
    gap: 16px;
    min-height: var(--control-h-md);
}

.nb-site-page-header__title {
    flex: none;
    margin: 0;
    color: var(--text-main);
    font-family: var(--font-display);
    font-size: calc(var(--text-xl) * 1.2);
    font-weight: var(--weight-medium);
    line-height: var(--leading-tight);
    user-select: none;
}

.nb-site-page-header__meta {
    flex: 1;
    min-width: 0;
    color: var(--text-muted);
    font-size: var(--text-xs);
}

.nb-site-page-header__actions {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-left: auto;
}
</style>
