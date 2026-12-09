<script setup lang="ts">
import BrandMark from "./BrandMark.vue";

const props = defineProps<{suffix?: string}>();
</script>

<template>
    <span class="nb-site-lockup" data-nb-site-brand>
        <BrandMark />
        <span class="nb-site-lockup__name">NeuroBook</span>
        <template v-if="props.suffix">
            <span class="nb-site-lockup__slash" aria-hidden="true">/</span>
            <span class="nb-site-lockup__suffix">{{ props.suffix }}</span>
        </template>
    </span>
</template>

<style scoped>
.nb-site-lockup {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: 10px;
    color: var(--text-main);
    white-space: nowrap;
    user-select: none;
}

.nb-site-lockup__name {
    font-family: var(--font-display);
    font-size: var(--text-lg);
    font-weight: var(--weight-medium);
    letter-spacing: var(--tracking-ui);
}

.nb-site-lockup__slash {
    color: var(--border-strong);
    font-size: var(--text-sm);
}

.nb-site-lockup__suffix {
    color: var(--text-secondary);
    font-size: var(--text-sm);
}
</style>
