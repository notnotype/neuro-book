<script setup lang="ts">
/** 一组带样例的单选卡：画法与配色都用它（同名 .md）。 */
import {IconButton} from "@notnotype/nb-ui/components";
import {RadioGroupItem, RadioGroupRoot} from "reka-ui";

import MarkedSample from "./MarkedSample.vue";

export interface MarkCard {
    readonly id: string;
    readonly title: string;
    readonly sample: string;
    /** 这一张按哪套颜色画（`markVars`）。 */
    readonly vars: Readonly<Record<string, string>>;
    /** 给了它这一张能删，值是删除按钮的名字。 */
    readonly removeLabel?: string;
}

withDefaults(defineProps<{
    cards: ReadonlyArray<MarkCard>;
    /** 选着哪一张；没有一张是时为空。 */
    selected: string;
    label: string;
    /** 弹层里小一档。 */
    compact?: boolean;
    disabled?: boolean;
    /** 纸色与字色：设置页的样张可以看另一种明暗。 */
    paper?: Readonly<Record<string, string>>;
}>(), {compact: false, disabled: false, paper: undefined});
const emit = defineEmits<{select: [id: string]; remove: [id: string]}>();
</script>

<template>
    <RadioGroupRoot :model-value="selected" :disabled="disabled" :aria-label="label" class="mark-cards" :class="{'mark-cards--compact': compact}" @update:model-value="(id) => emit('select', id as string)">
        <div v-for="card in cards" :key="card.id" class="mark-cards__cell">
            <RadioGroupItem :value="card.id" :aria-label="card.title" class="mark-cards__card nb-ui-focus-ring" :style="paper" :data-mark-card="card.id">
                <span class="mark-cards__sample" :style="card.vars" aria-hidden="true"><MarkedSample :text="card.sample" /></span>
                <span class="mark-cards__title">{{ card.title }}</span>
            </RadioGroupItem>
            <IconButton v-if="card.removeLabel !== undefined" class="mark-cards__remove" size="sm" icon-class="i-lucide-trash-2" :aria-label="card.removeLabel" :title="card.removeLabel" :disabled="disabled" :data-mark-card-remove="card.id" @click="emit('remove', card.id)" />
        </div>
    </RadioGroupRoot>
</template>

<style scoped>
.mark-cards {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px;
}
.mark-cards__cell {
    position: relative;
    min-width: 0;
}
.mark-cards__card {
    display: grid;
    gap: 8px;
    width: 100%;
    padding: 14px 16px 12px;
    border-radius: 12px;
    background: var(--mark-paper, transparent);
    color: var(--mark-paper-text, var(--text-main));
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--mark-paper-text, var(--text-main)) 11%, transparent);
    text-align: start;
    cursor: pointer;
    transition: box-shadow var(--motion-fast) var(--ease-layout);
}
.mark-cards__card[data-state="unchecked"]:hover:not([data-disabled]) { box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--mark-paper-text, var(--text-main)) 24%, transparent); }
.mark-cards__card[data-state="checked"] { box-shadow: inset 0 0 0 2px var(--accent-main); }
.mark-cards__card[data-disabled] { cursor: not-allowed; }
.mark-cards__sample {
    --nb-mark-focus: 1;
    overflow: hidden;
    font-family: var(--font-prose);
    font-size: 16px;
    line-height: 1.75;
    white-space: nowrap;
    mask-image: linear-gradient(to left, transparent, black 1.5em);
}
.mark-cards__title {
    overflow: hidden;
    color: color-mix(in srgb, var(--mark-paper-text, var(--text-main)) 72%, transparent);
    font-size: 12.5px;
    text-overflow: ellipsis;
    white-space: nowrap;
}
.mark-cards__card[data-state="checked"] .mark-cards__title { color: inherit; }
.mark-cards__cell:has(.mark-cards__remove) .mark-cards__title { padding-inline-end: 24px; }
.mark-cards__remove {
    position: absolute;
    right: 8px;
    bottom: 6px;
    color: color-mix(in srgb, var(--mark-paper-text, var(--text-main)) 60%, transparent);
}

.mark-cards--compact { gap: 6px; }
.mark-cards--compact .mark-cards__card {
    gap: 2px;
    padding: 6px 10px 7px;
    border-radius: 9px;
}
.mark-cards--compact .mark-cards__sample { font-size: 14px; }
.mark-cards--compact .mark-cards__title { font-size: 12px; }
</style>
