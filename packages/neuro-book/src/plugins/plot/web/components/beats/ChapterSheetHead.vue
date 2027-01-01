<script setup lang="ts">
/** 纸卡的头（同名 .md）：粗纲、节拍、细纲三张同高 44px、同字体同基线，只写这一页叫什么和有多少。 */
import "./chapter-plot.css";

defineOptions({name: "ChapterSheetHead"});

const props = withDefaults(defineProps<{
    /** 这张纸叫什么：粗纲、节拍、细纲。 */
    heading: string;
    /** 分屏开着两章时写在页名后面，分得清说的是哪一章；平时为 null。只是字，不能点。 */
    chapter?: string | null;
    /** 这张纸上有多少条、多少字；没有时不写。 */
    count?: string | null;
    /** 按住能拿出去单独摆：露出提手，悬停写这一句。 */
    dragHint?: string | null;
}>(), {chapter: null, count: null, dragHint: null});
</script>

<template>
    <header class="csh cp-scope" :title="props.dragHint ?? undefined" data-cheat-head>
        <h2 class="csh-heading" data-cheat-heading>{{ props.heading }}</h2>
        <span class="csh-chapter"><Transition name="cp-fade"><span v-if="props.chapter !== null" :key="props.chapter" class="cp-head__chapter" :title="props.chapter" data-cheat-head-chapter>{{ props.chapter }}</span></Transition></span>
        <span class="csh-count" :title="props.count ?? undefined" data-cheat-sheet-count><Transition name="cp-fade"><span v-if="props.count !== null" :key="props.count" class="csh-count__text">{{ props.count }}</span></Transition></span>
        <span v-if="props.dragHint !== null" class="cp-grip i-lucide-grip-vertical" aria-hidden="true" />
    </header>
</template>

<style scoped>
.csh {
    display: flex;
    height: 44px;
    align-items: center;
    gap: 8px;
    padding: 0 12px 0 14px;
}

.csh-heading {
    flex: none;
    margin: 0;
    color: var(--text-main);
    font: 600 15.5px/22px var(--cp-serif);
    white-space: nowrap;
}

/* 窄的时候先让章名，再让条数。 */
.csh-chapter {
    position: relative;
    display: inline-flex;
    min-width: 0;
    flex: 1 4 0;
}

.csh-count {
    position: relative;
    display: inline-flex;
    min-width: 0;
    flex: 0 1 auto;
    align-items: center;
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
        gap: 6px;
        padding: 0 10px 0 12px;
    }

    .csh-count {
        flex: none;
        font-size: 11px;
    }
}
</style>
