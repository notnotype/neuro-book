<script setup lang="ts">
/** 可以展开的一行（同名 .md）：名字与状态在同一行、右端一个动作，展开的内容在它下面。写前简报与章节体检共用。 */
import {useId} from "vue";

import {Collapsible} from "@notnotype/nb-ui/components";

defineOptions({name: "ChapterLoopRow"});

const props = defineProps<{
    label: string;
    status: string;
    tone: "muted" | "warning" | "success" | "info";
    busy: boolean;
    open: boolean;
    /** 没有内容可展开时整行不能点，也不画箭头。 */
    expandable: boolean;
}>();
const emit = defineEmits<{(event: "update:open", open: boolean): void}>();
defineSlots<{action?(): unknown; default(): unknown}>();
const id = useId();
</script>

<template>
    <section class="clr" :data-busy="props.busy ? '' : undefined" :data-open="props.open && props.expandable ? '' : undefined">
        <div class="clr-row">
            <button
                type="button"
                class="clr-head nb-ui-focus-ring"
                :disabled="!props.expandable"
                :aria-expanded="props.expandable ? props.open : undefined"
                :aria-controls="props.expandable && props.open ? id : undefined"
                data-loop-toggle
                @click="emit('update:open', !props.open)"
            >
                <span class="clr-label">{{ props.label }}<span v-if="props.expandable" class="clr-chevron i-lucide-chevron-right" aria-hidden="true" /></span>
            </button>
            <p class="clr-status" role="status" :data-tone="props.tone" data-loop-status><span v-if="props.busy" class="clr-spinner i-lucide-loader-circle" aria-hidden="true" />{{ props.status }}</p>
            <span v-if="$slots.action" class="clr-action"><slot name="action" /></span>
        </div>
        <Collapsible :open="props.open && props.expandable">
            <div :id="id" class="clr-body"><slot /></div>
        </Collapsible>
    </section>
</template>

<style scoped>
.clr-row {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    align-items: center;
    column-gap: 10px;
    padding-block: 5px;
}
.clr-head {
    min-height: 24px;
    border-radius: var(--radius-control);
    color: var(--text-secondary);
    font-size: var(--text-xs);
    font-weight: var(--weight-strong);
    text-align: start;
}
.clr-head:disabled {
    cursor: default;
}
.clr-label {
    display: inline-flex;
    align-items: center;
    gap: 4px;
}
.clr-chevron {
    width: 13px;
    height: 13px;
    color: var(--text-muted);
    transition: transform var(--motion-move) var(--ease-layout);
}
.clr[data-open] .clr-chevron {
    transform: rotate(90deg);
}
.clr-action {
    display: inline-flex;
    grid-column: 3;
    margin-inline-end: -8px;
}
.clr-status {
    display: flex;
    align-items: center;
    gap: 5px;
    margin: 0;
    color: var(--text-muted);
    font-size: calc(var(--text-xs) - 0.5px);
    font-variant-numeric: tabular-nums;
    line-height: 18px;
    transition: color var(--motion-fast) var(--ease-layout);
}
.clr-status[data-tone="warning"] {
    color: color-mix(in srgb, var(--status-warning) 72%, var(--text-main));
}
.clr-status[data-tone="success"] {
    color: color-mix(in srgb, var(--status-success) 72%, var(--text-main));
}
.clr-status[data-tone="info"] {
    color: color-mix(in srgb, var(--status-info) 72%, var(--text-main));
}
.clr-spinner {
    width: 12px;
    height: 12px;
    flex: none;
    animation: clr-spin 1s linear infinite;
}
.clr-body {
    padding: 2px 0 14px;
}
@keyframes clr-spin {
    to {
        transform: rotate(1turn);
    }
}
@media (prefers-reduced-motion: reduce) {
    .clr-spinner {
        animation-duration: 4s;
    }
}
</style>
