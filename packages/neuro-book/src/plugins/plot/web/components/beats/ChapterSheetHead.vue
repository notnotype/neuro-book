<script setup lang="ts">
/** 纸卡的头（同名 .md）：粗纲与节拍单行 44px 同高、标题同基线；节拍传 `heading` 时在行首写“节拍”并跟次级章名下拉与条数。 */
import {useTemplateRef} from "vue";

import {DropdownMenu} from "@notnotype/nb-ui/components";
import type {DropdownMenuItemData} from "@notnotype/nb-ui/components";

import {useWidthFollow} from "../../beats/pane-motion";
import "./chapter-plot.css";

defineOptions({name: "ChapterSheetHead"});

const props = withDefaults(defineProps<{
    chapterId: string;
    /** 纸卡自身的标题（如“节拍”）；给出时排在行首、章名菜单紧随其后。 */
    heading?: string | null;
    /** 两位的章号；章没有名字时为 null，`title` 就是“第 N 章”。 */
    no: string | null;
    title: string;
    /** 悬停写全名。 */
    fullTitle: string;
    /** 看的不是主线时写哪条线。 */
    line?: string | null;
    items: readonly DropdownMenuItemData[];
    /** 这张纸上有多少条、多少字；没有时不写。 */
    count?: string | null;
    /** 按住能拿出去单独摆：露出提手，悬停写这一句。 */
    dragHint?: string | null;
}>(), {heading: null, line: null, count: null, dragHint: null});
const emit = defineEmits<{pick: [id: string]}>();

const name = useTemplateRef<HTMLElement>("name");
useWidthFollow(() => props.chapterId, () => name.value);
</script>

<template>
    <header class="csh cp-scope" :data-titled="props.heading !== null ? '' : undefined" :title="props.dragHint ?? undefined" data-cheat-head>
        <template v-if="props.heading !== null">
            <h2 class="csh-heading" data-cheat-heading>{{ props.heading }}</h2>
            <span class="csh-sep" aria-hidden="true">·</span>
        </template>
        <DropdownMenu :items="[...props.items]" root-class="csh-pick" @select="(id: string) => emit('pick', id)">
            <button type="button" class="csh-pick__button nb-ui-focus-ring" :class="{'csh-pick__button--sub': props.heading !== null}" :title="props.fullTitle" data-cheat-pick>
                <component :is="props.heading === null ? 'h2' : 'span'" ref="name" class="csh-pick__name" :class="{'csh-pick__name--sub': props.heading !== null}" data-cheat-label><Transition name="cp-swap"><span :key="props.chapterId" class="csh-pick__words"><span v-if="props.no !== null" class="csh-pick__no">{{ props.no }}</span><span class="csh-pick__title">{{ props.title }}</span></span></Transition></component>
                <span v-if="props.line !== null" class="csh-pick__line" :class="{'csh-pick__line--sub': props.heading !== null}" data-cheat-line>{{ props.line }}</span>
                <span class="i-lucide-chevron-down" aria-hidden="true" />
            </button>
        </DropdownMenu>
        <span class="csh-count" :title="props.count ?? undefined" data-cheat-sheet-count><Transition name="cp-fade"><span v-if="props.count !== null" :key="props.count" class="csh-count__text">{{ props.count }}</span></Transition></span>
        <span v-if="props.dragHint !== null" class="cp-grip i-lucide-grip-vertical" aria-hidden="true" />
    </header>
</template>

<style scoped>
.csh {
    display: flex;
    height: 44px;
    align-items: center;
    gap: 6px;
    padding: 0 12px 0 14px;
}

.csh[data-titled] {
    gap: 5px;
}

.csh-heading {
    flex: none;
    margin: 0;
    color: var(--text-main);
    font: 600 15.5px/22px var(--cp-serif);
    white-space: nowrap;
}

.csh-sep {
    flex: none;
    color: var(--text-muted);
    font-size: 12px;
    line-height: 1;
    opacity: 0.55;
    user-select: none;
}

.csh > :deep(.csh-pick) {
    min-width: 0;
    flex: 0 1 auto;
}

.csh[data-titled] > :deep(.csh-pick) {
    min-width: 36px;
}

.csh-pick__button {
    display: inline-flex;
    max-width: 100%;
    height: 30px;
    align-items: center;
    gap: 5px;
    margin-inline-start: -6px;
    padding: 0 6px;
    border-radius: 8px;
    transition: background-color var(--motion-fast);
}

.csh-pick__button--sub {
    height: 24px;
    gap: 3px;
    margin-inline-start: -3px;
    padding: 0 4px;
    border-radius: 6px;
}

.csh-pick__button:hover,
.csh-pick__button[data-state="open"] {
    background: var(--cp-press);
}

.csh-pick__name {
    /* 换名字的那一下不跟着外面纸卡的方向挪，在原处换。 */
    --cp-dx: 0;
    --cp-dy: 0;
    --cp-scrolled: 0;
    position: relative;
    display: inline-flex;
    min-width: 0;
    align-items: baseline;
    margin: 0;
    font: 600 15.5px/22px var(--cp-serif);
}

.csh-pick__name--sub {
    color: var(--text-secondary);
    font: 500 12px/18px var(--font-ui);
}

.csh-pick__words {
    display: inline-flex;
    min-width: 0;
    align-items: baseline;
    gap: 6px;
}

.csh-pick__name--sub .csh-pick__words {
    gap: 3px;
}

.csh-pick__words.cp-swap-leave-active {
    top: auto;
    right: auto;
}

.csh-pick__no {
    flex: none;
    color: var(--text-secondary);
    font: 500 12.5px/1 var(--cp-serif);
    font-variant-numeric: tabular-nums;
}

.csh-pick__name--sub .csh-pick__no {
    color: var(--text-muted);
    font: 500 11.5px/1 var(--font-ui);
}

/* 行高较紧时下伸的笔画会被省略号那层裁掉，上下各让一点。 */
.csh-pick__title {
    min-width: 0;
    margin-block: -4px;
    padding-block: 4px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.csh-pick__line {
    max-width: 132px;
    flex: 0 1 auto;
    padding: 0 6px;
    border-radius: 6px;
    background: var(--cp-wash);
    color: var(--text-secondary);
    font: 500 12px/19px var(--font-ui);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.csh-pick__line--sub {
    max-width: 72px;
    padding: 0 4px;
    border-radius: 5px;
    font-size: 10.5px;
    line-height: 16px;
}

.csh-pick__button > .i-lucide-chevron-down {
    width: 12.5px;
    height: 12.5px;
    flex: none;
    color: var(--text-muted);
}

.csh-pick__button--sub > .i-lucide-chevron-down {
    width: 11px;
    height: 11px;
}

.csh-count {
    position: relative;
    display: inline-flex;
    min-width: 0;
    flex: 0 1 auto;
    align-items: center;
    margin-inline-start: auto;
    color: var(--text-muted);
    font-size: 11.5px;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
}

.csh-count__text {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.csh-count > .cp-fade-leave-active {
    right: 0;
}

@container chapter-plot (max-width: 280px) {
    .csh {
        gap: 4px;
        padding: 0 10px 0 12px;
    }

    .csh[data-titled] > :deep(.csh-pick) {
        min-width: 28px;
    }

    .csh-count {
        flex: none;
        font-size: 11px;
    }
}
</style>
