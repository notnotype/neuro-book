<script setup lang="ts">
import {Collapsible} from "@notnotype/nb-ui/components";
import {ref} from "vue";

/** “此刻”里能收起的一节（同名 .md）。 */
withDefaults(defineProps<{title: string; count?: number}>(), {count: 0});
const open = ref(true);
</script>

<template>
    <Collapsible v-model:open="open" class="rp-section">
        <template #trigger>
            <button type="button" class="rp-section__head nb-ui-focus-ring">
                <span class="rp-section__title">{{ title }}</span><span v-if="count > 0" class="rp-section__count">{{ count }}</span>
                <span class="rp-section__arrow i-lucide-chevron-down" :class="{'is-closed': !open}" aria-hidden="true" />
            </button>
        </template>
        <div class="rp-section__body"><slot /></div>
    </Collapsible>
</template>

<style scoped>
.rp-section {
    padding-top: 14px;
    border-top: var(--border-w) solid var(--divider);
    font-size: var(--text-sm);
}

.rp-section__head {
    display: flex;
    align-items: baseline;
    gap: 6px;
    width: 100%;
    min-height: 28px;
    border-radius: var(--radius-inline);
    text-align: left;
}

.rp-section__title {
    font-family: var(--rp-font-prose);
    font-size: 15px;
    font-weight: 600;
}

.rp-section__count {
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    color: var(--text-muted);
}

.rp-section__arrow {
    align-self: center;
    width: 14px;
    height: 14px;
    margin-left: auto;
    color: var(--text-muted);
    transition: transform var(--motion-fast) var(--ease-layout);
}

.rp-section__arrow.is-closed {
    transform: rotate(-90deg);
}

.rp-section__body {
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 6px 0 4px;
}
</style>
