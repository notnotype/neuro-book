<script setup lang="ts">
/**
 * 会话枢纽里的一段（同名 .md）：衬线小标题吸在滚动区顶上，点它收起这一段，右端是这一段自己的操作。纯受控。
 */
import {computed, useId} from "vue";
import {Collapsible} from "@notnotype/nb-ui/components";

const props = defineProps<{title: string; count?: number | null; open: boolean}>();
const emit = defineEmits<{"update:open": [open: boolean]}>();
defineSlots<{default?(): unknown; tools?(): unknown}>();

const bodyId = `acv-section-${useId()}`;
const shownCount = computed(() => (props.count ?? 0) > 0);
</script>

<template>
    <section class="acv-section" :data-open="props.open ? '' : undefined">
        <div class="acv-section__head">
            <h3 class="acv-section__title">
                <button type="button" class="acv-section__toggle nb-ui-focus-ring-inset" :aria-expanded="props.open" :aria-controls="bodyId" data-section-toggle @click="emit('update:open', !props.open)">
                    <span class="i-lucide-chevron-right acv-section__turn" aria-hidden="true" />
                    <span>{{ props.title }}</span>
                    <span v-if="shownCount" class="acv-section__count">{{ props.count }}</span>
                </button>
            </h3>
            <span class="acv-section__tools"><slot name="tools" /></span>
        </div>
        <Collapsible :id="bodyId" :open="props.open"><div class="acv-section__body"><slot /></div></Collapsible>
    </section>
</template>

<style scoped>
.acv-section__head {
    position: sticky;
    top: 0;
    z-index: 2;
    display: flex;
    align-items: center;
    height: 30px;
    padding-inline: 8px 6px;
    background: var(--panel-surface, var(--bg-panel));
}

.acv-section__title {
    flex: 1;
    min-width: 0;
    margin: 0;
    font: inherit;
}

.acv-section__toggle {
    display: flex;
    align-items: baseline;
    gap: 5px;
    width: 100%;
    height: 26px;
    padding: 0 4px 0 5px;
    border: 0;
    border-radius: var(--radius-control);
    background: none;
    color: var(--text-main);
    font-family: var(--font-display, var(--font-prose, serif));
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
    line-height: 26px;
    text-align: start;
    white-space: nowrap;
    cursor: pointer;
}

.acv-section__turn {
    align-self: center;
    flex-shrink: 0;
    width: 12px;
    height: 12px;
    color: var(--text-muted);
    transition: transform var(--motion-move) var(--ease-layout);
}

[aria-expanded="true"] > .acv-section__turn {
    transform: rotate(90deg);
}

.acv-section__count {
    margin-inline-start: 2px;
    color: var(--text-muted);
    font-family: var(--font-ui);
    font-size: var(--text-2xs);
    font-variant-numeric: tabular-nums;
    font-weight: var(--weight-normal);
}

.acv-section__tools {
    display: inline-flex;
    flex-shrink: 0;
    align-items: center;
    gap: 2px;
}

.acv-section__body {
    padding: 0 8px 10px;
}
</style>
