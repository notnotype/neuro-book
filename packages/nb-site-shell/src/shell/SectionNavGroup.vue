<script setup lang="ts">
import type {HTMLAttributes} from "vue";

const props = withDefaults(defineProps<{label: string; showTitle?: boolean} & /* @vue-ignore */ HTMLAttributes>(), {showTitle: false});
</script>

<template>
    <div class="nb-site-nav-group" role="group" :aria-label="props.label">
        <div v-if="props.showTitle" class="nb-site-nav-group__title" aria-hidden="true" data-nb-site-nav-group-title>{{ props.label }}</div>
        <slot />
    </div>
</template>

<style scoped>
.nb-site-nav-group {
    display: flex;
    flex-direction: column;
    gap: 2px;
}

.nb-site-nav-group__title {
    padding: 0 10px 6px;
    color: var(--text-muted);
    font-size: var(--text-xs);
}

@media (max-width: 720px) {
    .nb-site-nav-group {
        flex-direction: row;
        align-items: center;
    }

    .nb-site-nav-group + .nb-site-nav-group {
        margin-left: 6px;
        padding-left: 8px;
        border-left: var(--border-w) solid var(--divider);
    }

    .nb-site-nav-group__title {
        display: none;
    }
}
</style>
