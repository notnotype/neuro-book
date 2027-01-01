<script setup lang="ts">
/** 纸卡的头（同名 .md）：粗纲与细纲顶头是章名菜单与计数；节拍传 `heading` 时首行写标题与条数、次行是章名菜单与状态小标。 */
import {useTemplateRef} from "vue";

import {DropdownMenu} from "@notnotype/nb-ui/components";
import type {DropdownMenuItemData} from "@notnotype/nb-ui/components";

import {useWidthFollow} from "../../beats/pane-motion";
import "./chapter-plot.css";

defineOptions({name: "ChapterSheetHead"});

const props = withDefaults(defineProps<{
    chapterId: string;
    /** 纸卡自身的标题（如“节拍”）；给出时首行画标题与计数，章名菜单落到次行。 */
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
    /** 次行右侧的提醒小标（如“粗纲有改动”）；没有时不画。 */
    badge?: string | null;
    /** 按住能拿出去单独摆：露出提手，悬停写这一句。 */
    dragHint?: string | null;
}>(), {heading: null, line: null, count: null, badge: null, dragHint: null});
const emit = defineEmits<{pick: [id: string]}>();

const name = useTemplateRef<HTMLElement>("name");
useWidthFollow(() => props.chapterId, () => name.value);
</script>

<template>
    <header v-if="props.heading !== null" class="csh csh--titled cp-scope" :title="props.dragHint ?? undefined" data-cheat-head>
        <div class="csh-top">
            <h2 class="csh-heading" data-cheat-heading>{{ props.heading }}</h2>
            <span class="csh-count" data-cheat-sheet-count><Transition name="cp-fade"><span v-if="props.count !== null" :key="props.count">{{ props.count }}</span></Transition></span>
            <span v-if="props.dragHint !== null" class="cp-grip i-lucide-grip-vertical" aria-hidden="true" />
        </div>
        <div class="csh-sub">
            <DropdownMenu :items="[...props.items]" root-class="csh-pick" @select="(id: string) => emit('pick', id)">
                <button type="button" class="csh-pick__button csh-pick__button--sub nb-ui-focus-ring" :title="props.fullTitle" data-cheat-pick>
                    <span ref="name" class="csh-pick__name csh-pick__name--sub" data-cheat-label><Transition name="cp-swap"><span :key="props.chapterId" class="csh-pick__words"><span v-if="props.no !== null" class="csh-pick__no">{{ props.no }}</span><span class="csh-pick__title">{{ props.title }}</span></span></Transition></span>
                    <span v-if="props.line !== null" class="csh-pick__line csh-pick__line--sub" data-cheat-line>{{ props.line }}</span>
                    <span class="i-lucide-chevron-down" aria-hidden="true" />
                </button>
            </DropdownMenu>
            <Transition name="cp-pop"><span v-if="props.badge !== null" class="csh-badge" data-cheat-head-badge><i aria-hidden="true" />{{ props.badge }}</span></Transition>
        </div>
    </header>
    <header v-else class="csh cp-scope" :title="props.dragHint ?? undefined" data-cheat-head>
        <DropdownMenu :items="[...props.items]" root-class="csh-pick" @select="(id: string) => emit('pick', id)">
            <button type="button" class="csh-pick__button nb-ui-focus-ring" :title="props.fullTitle" data-cheat-pick>
                <h2 ref="name" class="csh-pick__name" data-cheat-label><Transition name="cp-swap"><span :key="props.chapterId" class="csh-pick__words"><span v-if="props.no !== null" class="csh-pick__no">{{ props.no }}</span><span class="csh-pick__title">{{ props.title }}</span></span></Transition></h2>
                <span v-if="props.line !== null" class="csh-pick__line" data-cheat-line>{{ props.line }}</span>
                <span class="i-lucide-chevron-down" aria-hidden="true" />
            </button>
        </DropdownMenu>
        <span class="csh-count" data-cheat-sheet-count><Transition name="cp-fade"><span v-if="props.count !== null" :key="props.count">{{ props.count }}</span></Transition></span>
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

.csh--titled {
    height: auto;
    flex-direction: column;
    align-items: stretch;
    gap: 2px;
    padding: 11px 12px 5px 14px;
}

.csh-top {
    display: flex;
    min-height: 22px;
    align-items: center;
    gap: 6px;
}

.csh-heading {
    flex: none;
    margin: 0;
    color: var(--text-main);
    font: 600 17px/1.15 var(--cp-serif);
    white-space: nowrap;
}

.csh-sub {
    display: flex;
    min-height: 22px;
    align-items: center;
    gap: 6px;
}

.csh > :deep(.csh-pick),
.csh-sub > :deep(.csh-pick) {
    min-width: 0;
    flex: 0 1 auto;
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
    height: 22px;
    gap: 4px;
    margin-inline-start: -5px;
    padding: 0 5px;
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
    font: 600 17px/1 var(--cp-serif);
}

.csh-pick__name--sub {
    color: var(--text-secondary);
    font: 500 12px/1 var(--font-ui);
}

.csh-pick__words {
    display: inline-flex;
    min-width: 0;
    align-items: baseline;
    gap: 6px;
}

.csh-pick__name--sub .csh-pick__words {
    gap: 4px;
}

.csh-pick__words.cp-swap-leave-active {
    top: auto;
    right: auto;
}

.csh-pick__no {
    flex: none;
    color: var(--text-secondary);
    font: 500 13px/1 var(--cp-serif);
    font-variant-numeric: tabular-nums;
}

.csh-pick__name--sub .csh-pick__no {
    color: var(--text-muted);
    font: 500 11.5px/1 var(--font-ui);
}

/* 行高 1 时下伸的笔画会被省略号那层裁掉，上下各让一点。 */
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
    font: 500 13px/20px var(--font-ui);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.csh-pick__line--sub {
    padding: 0 5px;
    border-radius: 5px;
    font-size: 11px;
    line-height: 17px;
}

.csh-pick__button > .i-lucide-chevron-down {
    width: 12.5px;
    height: 12.5px;
    flex: none;
    color: var(--text-muted);
}

.csh-pick__button--sub > .i-lucide-chevron-down {
    width: 11.5px;
    height: 11.5px;
}

.csh-count {
    position: relative;
    flex: none;
    margin-inline-start: auto;
    color: var(--text-muted);
    font-size: 11.5px;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
}

.csh-count > .cp-fade-leave-active {
    right: 0;
}

.csh-badge {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: 4px;
    margin-inline-start: auto;
    padding: 1px 6px;
    border-radius: 99px;
    background: color-mix(in srgb, var(--status-warning) 13%, transparent);
    color: var(--status-warning);
    font-size: 11px;
    font-weight: 500;
    line-height: 16px;
    white-space: nowrap;
}

.csh-badge i {
    width: 5.5px;
    height: 5.5px;
    border-radius: 50%;
    background: var(--status-warning);
}
</style>
