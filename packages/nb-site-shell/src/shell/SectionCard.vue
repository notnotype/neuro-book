<script setup lang="ts">
import {useId} from "vue";
import type {HTMLAttributes} from "vue";

const props = withDefaults(defineProps<{title?: string; padding?: "default" | "list"} & /* @vue-ignore */ HTMLAttributes>(), {title: undefined, padding: "default"});
const titleId = useId();
</script>

<template>
    <section class="nb-site-card" :class="`nb-site-card--${props.padding}`" :aria-labelledby="props.title ? titleId : undefined">
        <h2 v-if="props.title" :id="titleId" class="nb-site-card__title">{{ props.title }}</h2>
        <slot />
        <div v-if="$slots.actions" class="nb-site-card__foot">
            <slot name="actions" />
        </div>
    </section>
</template>

<style scoped>
.nb-site-card {
    border-radius: var(--radius-panel);
    background-color: var(--panel-surface);
}

.nb-site-card--default {
    padding: 28px 32px;
}

.nb-site-card--list {
    padding: 8px 32px;
}

.nb-site-card--list:has(.nb-site-card__foot) {
    padding-bottom: 24px;
}

.nb-site-card__title {
    margin: 0 0 20px;
    padding-bottom: 16px;
    border-bottom: var(--border-w) solid var(--divider);
    font-family: var(--font-display);
    font-size: var(--text-lg);
    font-weight: var(--weight-medium);
    line-height: var(--leading-tight);
    user-select: none;
}

/* 整卡内边距上下收窄时，卡头自己留出与卡顶的距离。 */
.nb-site-card--list > .nb-site-card__title {
    margin-block: 16px 0;
}

.nb-site-card__foot {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 12px;
    margin-top: 24px;
    padding-top: 20px;
    border-top: var(--border-w) solid var(--divider);
}

@media (max-width: 720px) {
    .nb-site-card--default {
        padding: 20px;
    }

    .nb-site-card--list {
        padding: 4px 20px;
    }

    .nb-site-card--list:has(.nb-site-card__foot) {
        padding-bottom: 18px;
    }
}
</style>
