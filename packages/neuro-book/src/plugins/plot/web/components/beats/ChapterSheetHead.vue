<script setup lang="ts">
/** 纸卡的头（同名 .md）：粗纲、节拍、稿子沿用 44px 单行头；细纲手稿纸页（`variant="script"`）采用主标题与淡墨计数紧邻左排、右端动作+提手、左右内缩 18px 细底线。 */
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
    /** `script` 为手稿清读纸页头：主标题 16px 与计数紧邻左排、内缩底线、右侧挂动作与提手。 */
    variant?: "default" | "script";
}>(), {chapter: null, count: null, dragHint: null, variant: "default"});
</script>

<template>
    <header class="csh cp-scope" :data-variant="props.variant" :title="props.dragHint ?? undefined" data-cheat-head>
        <div class="csh-main">
            <h2 class="csh-heading" data-cheat-heading>{{ props.heading }}</h2>
            <span v-if="props.variant === 'default' || props.chapter !== null" class="csh-chapter">
                <Transition name="cp-fade">
                    <span v-if="props.chapter !== null" :key="props.chapter" class="cp-head__chapter" :title="props.chapter" data-cheat-head-chapter>{{ props.chapter }}</span>
                </Transition>
            </span>
            <span class="csh-count" :title="props.count ?? undefined" data-cheat-sheet-count>
                <Transition name="cp-fade">
                    <span v-if="props.count !== null" :key="props.count" class="csh-count__text">{{ props.count }}</span>
                </Transition>
            </span>
        </div>
        <div v-if="$slots.actions !== undefined || props.dragHint !== null" class="csh-end">
            <span v-if="$slots.actions !== undefined" class="csh-actions" data-no-drag><slot name="actions" /></span>
            <span v-if="props.dragHint !== null" class="cp-grip i-lucide-grip-vertical" aria-hidden="true" />
        </div>
    </header>
</template>

<style scoped>
.csh {
    position: relative;
    display: flex;
    height: 44px;
    align-items: center;
    gap: 8px;
    padding: 0 12px 0 14px;
}

.csh-main {
    display: flex;
    min-width: 0;
    flex: 1;
    align-items: center;
    gap: 8px;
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

.csh-end {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: 2px;
    margin-inline-start: auto;
}

.csh-actions {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: 2px;
}

/* 手稿清读纸页头：保持 44px 跨页同高同基线，16px 衬线主标题与淡墨计数紧邻左排，左右各缩进 16px 的极淡底线与正文左缘齐平；浮窗态保留 [data-window-drag] 右端窗口按钮位。 */
.csh[data-variant="script"] {
    height: 44px;
    align-items: center;
    padding-inline-start: 16px;
}

.csh[data-variant="script"]:not([data-window-drag]) {
    padding-inline-end: 16px;
}

.csh[data-variant="script"]::after {
    position: absolute;
    right: 16px;
    bottom: 0;
    left: 16px;
    height: 1px;
    background: var(--cp-rule);
    content: "";
}

.csh[data-variant="script"] .csh-main {
    align-items: baseline;
    gap: 8px;
}

.csh[data-variant="script"] .csh-heading {
    font: 600 16px/21.6px var(--cp-serif);
}

.csh[data-variant="script"] .csh-chapter {
    flex: 0 4 auto;
}

.csh[data-variant="script"] .csh-count {
    color: var(--cp-faint);
    font-size: var(--text-xs);
}

.csh[data-variant="script"] .csh-count > .cp-fade-leave-active {
    right: auto;
    left: 0;
}

.csh[data-variant="script"] .csh-actions :deep(button) {
    color: var(--text-muted);
}

.csh[data-variant="script"] .csh-actions :deep(button:hover:not(:disabled)) {
    color: var(--text-main);
}

:where(.csh[data-variant="script"]) .cp-grip {
    color: var(--text-muted);
    opacity: 0.48;
}

.csh[data-variant="script"][data-scene-detach]:hover .cp-grip {
    opacity: 0.78;
}

@media (hover: none) {
    .csh[data-variant="script"][data-scene-detach] .cp-grip {
        opacity: 0.78;
    }
}

.csh[data-variant="script"][data-scene-detach]:active .cp-grip {
    color: var(--accent-text);
    opacity: 1;
}

@container chapter-plot (max-width: 280px) {
    .csh {
        gap: 6px;
        padding: 0 10px 0 12px;
    }

    .csh[data-variant="script"] {
        padding-inline-start: 11px;
    }

    .csh[data-variant="script"]:not([data-window-drag]) {
        padding-inline-end: 11px;
    }

    .csh[data-variant="script"]::after {
        right: 11px;
        left: 11px;
    }

    .csh-count {
        flex: none;
        font-size: 11px;
    }

    .csh[data-variant="script"] .csh-count {
        min-width: 0;
        flex: 0 1 auto;
    }
}
</style>
