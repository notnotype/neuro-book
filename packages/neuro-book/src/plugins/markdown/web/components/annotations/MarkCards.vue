<script setup lang="ts">
/** 一组带样例的单选卡：画法与配色都用它（同名 .md）。 */
import {IconButton} from "@notnotype/nb-ui/components";
import {RadioGroupItem, RadioGroupRoot} from "reka-ui";

import MarkedSample from "./MarkedSample.vue";

export interface MarkCard {
    readonly id: string;
    readonly title: string;
    /** 名字后面的几个字。小卡里没有样例时单占第二行。 */
    readonly note?: string;
    /** 名字下面的一句话；小卡不画。 */
    readonly description?: string;
    /** 一行一条，`MarkedSample` 的写法。 */
    readonly samples: ReadonlyArray<string>;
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
    /** 一行几张；不满一行时照样按这个宽，不拉宽。 */
    columns?: 2 | 4;
    disabled?: boolean;
    /** 纸色与字色：设置页的样张可以看另一种明暗。 */
    paper?: Readonly<Record<string, string>>;
}>(), {compact: false, columns: 2, disabled: false, paper: undefined});
const emit = defineEmits<{select: [id: string]; remove: [id: string]}>();
</script>

<template>
    <RadioGroupRoot :model-value="selected" :disabled="disabled" :aria-label="label" class="mark-cards" :class="{'mark-cards--compact': compact}" :style="{'--mark-cards-columns': columns}" @update:model-value="(id) => emit('select', id as string)">
        <div v-for="card in cards" :key="card.id" class="mark-cards__cell" :title="compact && card.samples.length > 0 ? card.title : undefined">
            <RadioGroupItem :value="card.id" :aria-label="card.title" class="mark-cards__card nb-ui-focus-ring" :style="paper" :data-mark-card="card.id">
                <template v-if="compact">
                    <span v-for="sample in card.samples" :key="sample" class="mark-cards__chip" :style="card.vars" aria-hidden="true"><MarkedSample :text="sample" /></span>
                    <span class="mark-cards__title" :class="{'mark-cards__title--named': card.samples.length === 0}">{{ card.title }}</span>
                    <span v-if="card.samples.length === 0 && card.note !== undefined" class="mark-cards__note">{{ card.note }}</span>
                </template>
                <template v-else>
                    <span class="mark-cards__head">
                        <span class="mark-cards__title">{{ card.title }}</span>
                        <span class="mark-cards__note">{{ card.note }}</span>
                        <span class="mark-cards__check" aria-hidden="true"><span class="i-lucide-check"></span></span>
                    </span>
                    <span v-if="card.description !== undefined" class="mark-cards__description">{{ card.description }}</span>
                    <span class="mark-cards__samples" :style="card.vars" aria-hidden="true"><span v-for="sample in card.samples" :key="sample"><MarkedSample :text="sample" /></span></span>
                </template>
            </RadioGroupItem>
            <IconButton v-if="card.removeLabel !== undefined" class="mark-cards__remove" size="sm" icon-class="i-lucide-trash-2" :aria-label="card.removeLabel" :title="card.removeLabel" :disabled="disabled" :data-mark-card-remove="card.id" @click="emit('remove', card.id)" />
        </div>
    </RadioGroupRoot>
</template>

<style scoped>
.mark-cards {
    display: grid;
    grid-template-columns: repeat(var(--mark-cards-columns), minmax(0, 1fr));
    gap: 10px;
}
.mark-cards__cell {
    position: relative;
    min-width: 0;
}
.mark-cards__card {
    --mark-card-text: var(--mark-paper-text, var(--text-main));
    --mark-card-quiet: color-mix(in srgb, var(--mark-card-text) 70%, var(--mark-paper, var(--panel-surface)));

    display: flex;
    flex-direction: column;
    gap: 6px;
    width: 100%;
    height: 100%;
    padding: 13px 15px;
    border-radius: 11px;
    background: var(--mark-paper, var(--panel-surface));
    color: var(--mark-card-text);
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--mark-card-text) 15%, transparent), 0 1px 2px color-mix(in srgb, var(--shadow-color) 5%, transparent);
    text-align: start;
    cursor: pointer;
    transition: box-shadow var(--motion-fast) var(--ease-layout);
}
.mark-cards__card[data-state="unchecked"]:hover:not([data-disabled]) { box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--mark-card-text) 34%, transparent); }
.mark-cards__card[data-state="checked"] { box-shadow: inset 0 0 0 1.8px var(--accent-main), 0 2px 8px color-mix(in srgb, var(--accent-main) 14%, transparent); }
.mark-cards__card[data-disabled] { cursor: not-allowed; }

.mark-cards__head {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 21px;
}
.mark-cards__title {
    overflow: hidden;
    flex: 0 1 auto;
    font-family: var(--font-prose);
    font-size: 14.5px;
    font-weight: 600;
    line-height: 21px;
    text-overflow: ellipsis;
    white-space: nowrap;
}
.mark-cards__note,
.mark-cards__description {
    color: var(--mark-card-quiet);
    font-size: 12px;
    line-height: 18px;
}
.mark-cards__note {
    overflow: hidden;
    min-width: 0;
    flex: 1 1 0;
    text-overflow: ellipsis;
    white-space: nowrap;
}
/* 没选中时也占着位：换一张，标题与旁边的字不挪。 */
.mark-cards__check {
    display: grid;
    width: 18px;
    height: 18px;
    flex: none;
    place-items: center;
    border-radius: 50%;
    background: var(--accent-main);
    color: var(--text-inverse);
    font-size: 12px;
    opacity: 0;
    transform: scale(0.8);
    transition: opacity var(--motion-fast) var(--ease-layout), transform var(--motion-fast) var(--ease-layout);
}
.mark-cards__card[data-state="checked"] .mark-cards__check {
    opacity: 1;
    transform: none;
}
.mark-cards__samples {
    --nb-mark-focus: 1;
    display: grid;
    margin-top: 2px;
    font-family: var(--font-prose);
    font-size: 13.5px;
    line-height: 1.85;
}
.mark-cards__samples > span {
    overflow: hidden;
    white-space: nowrap;
}
/* 两行的是配色卡：末一行下面有小字，留出它的位置。 */
.mark-cards__samples:has(> :nth-child(2)) { line-height: 2.05; }
.mark-cards__samples > :nth-child(2) { padding-bottom: 11px; }

/* 删除只在指针或键盘到了这一张时出现，让开右上角的对勾。 */
.mark-cards__remove {
    position: absolute;
    top: 10px;
    right: 40px;
    width: 24px;
    height: 24px;
    color: color-mix(in srgb, var(--mark-paper-text, var(--text-main)) 66%, transparent);
    opacity: 0;
    transition: opacity var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}
.mark-cards__cell:is(:hover, :focus-within) .mark-cards__remove { opacity: 1; }
.mark-cards__remove:hover { color: var(--status-danger); }
@media (hover: none) { .mark-cards__remove { opacity: 1; } }

.mark-cards--compact { gap: 6px; }
.mark-cards--compact .mark-cards__card {
    gap: 1px;
    padding: 7px 9px;
    border-radius: 9px;
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--mark-card-text) 15%, transparent);
}
.mark-cards--compact .mark-cards__card[data-state="unchecked"]:hover:not([data-disabled]) { box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--mark-card-text) 34%, transparent); }
.mark-cards--compact .mark-cards__card[data-state="checked"] { box-shadow: inset 0 0 0 1.6px var(--accent-main), 0 1px 3px color-mix(in srgb, var(--accent-main) 14%, transparent); }
.mark-cards--compact .mark-cards__card:has(.mark-cards__chip) {
    gap: 4px;
    padding: 6px 6px 5px;
}
.mark-cards--compact .mark-cards__title {
    font-family: inherit;
    font-size: 11.5px;
    font-weight: 500;
    line-height: 17px;
}
.mark-cards--compact .mark-cards__title--named {
    font-size: 12px;
    font-weight: 600;
    line-height: 18px;
}
.mark-cards--compact .mark-cards__card[data-state="checked"] .mark-cards__title {
    color: var(--accent-text);
    font-weight: 600;
}
.mark-cards--compact .mark-cards__note {
    flex: none;
    font-size: 11px;
    line-height: 16.5px;
}
.mark-cards__chip {
    --nb-mark-focus: 1;
    overflow: hidden;
    font-family: var(--font-prose);
    font-size: 11.5px;
    font-weight: 500;
    line-height: 19px;
    text-align: center;
    white-space: nowrap;
}
/* 小色片这么小，对话的底铺满整片才看得出颜色；字上原来那一层撤掉，免得叠成两层。 */
.mark-cards__chip:has(.nb-mark-speech) {
    /* 末尾的全角引号右边空着半格，左边补上差不多的一截，字才在正中。 */
    padding-inline-start: 0.4em;
    border-radius: 4px;
    background: color-mix(in srgb, var(--nb-mark-speech-fill) var(--nb-mark-speech-amount), transparent);
}
.mark-cards__chip :deep(.nb-mark-speech) {
    background: none;
    border-image: none;
}

/* 卡片是在别人的尺寸容器里：窄了一列一张。 */
@container (max-width: 460px) {
    .mark-cards:not(.mark-cards--compact) { grid-template-columns: minmax(0, 1fr); }
}
</style>
