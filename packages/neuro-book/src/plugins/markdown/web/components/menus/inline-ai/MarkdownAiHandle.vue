<script setup lang="ts">
/** 编辑区底边正中的半圆小拉手（同名 .md）：打开与收起底部的行内编辑器，打开后贴在框的顶边正中。 */
import {computed} from "vue";

import {usePluginText} from "nbook/shared/use-plugin-text";

import type zhCN from "../../../../locales/zh-CN.json";

const props = withDefaults(defineProps<{
    /** 底部的行内编辑器正升起着。 */
    open: boolean;
    /** 底部框里的输入框正聚焦（用于把拉手描边与底框高亮外圈对齐成一整块）。 */
    focused?: boolean;
    /** 本章还没处理的批注条数：收着、又没有挂起的改稿时轻轻显示。 */
    comments?: number;
    /** 收起来、还没定完的改稿处数。 */
    pending?: number;
    /** 收起来的改稿正在写。 */
    busy?: boolean;
    /** 快捷键写法，放进提示。 */
    shortcut: string;
}>(), {focused: false, comments: 0, pending: 0, busy: false});

const emit = defineEmits<{(event: "toggle"): void}>();
const text = usePluginText<typeof zhCN>("nbook.markdown");

const showPending = computed(() => !props.open && props.pending > 0);
const showComments = computed(() => !props.open && props.pending === 0 && props.comments > 0);
const countLabel = computed(() => (props.comments > 99 ? "99+" : String(props.comments)));

const ariaLabel = computed(() => {
    if (props.open) return text("ai.handle.close");
    if (props.pending > 0) return text("ai.handle.resume", {count: props.pending});
    if (props.comments > 0) return text("ai.handle.openComments", {count: props.comments});
    return text("ai.handle.open");
});

const title = computed(() => (props.open ? `${text("ai.handle.close")} (Esc)` : `${ariaLabel.value} (${props.shortcut})`));
</script>

<template>
    <button
        type="button"
        class="markdown-ai-handle nb-ui-focus-ring"
        :aria-expanded="props.open"
        :aria-label="ariaLabel"
        :title="title"
        :data-open="props.open ? '' : undefined"
        :data-focused="props.open && props.focused ? '' : undefined"
        :data-has-comments="showComments ? '' : undefined"
        :data-pending="showPending ? '' : undefined"
        data-inline-ai-handle
        @mousedown.prevent
        @click="emit('toggle')"
    >
        <span class="markdown-ai-handle__chevron i-lucide-chevron-up" aria-hidden="true" />
        <span v-if="showPending" class="markdown-ai-handle__dot" :data-busy="props.busy ? '' : undefined" aria-hidden="true" />
        <span v-if="showComments" class="markdown-ai-handle__badge" data-inline-ai-handle-count>
            <span class="markdown-ai-handle__note-dot" aria-hidden="true" />
            <span>{{ countLabel }}</span>
        </span>
    </button>
</template>

<style scoped>
/*
 * 贴底半圆拉手：高 24px（满足 24×24 可点目标下限），上两角取满半径形成拱形半圆，底边齐平。
 * 打开后贴在底部改写框顶边正中，面色、1px 描边（含聚焦高亮）与底框完全一致；`::after` 只盖住两脚之间的底框顶边线，上下浑然一体。
 */
.markdown-ai-handle {
    position: relative;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
    min-width: 52px;
    height: 24px;
    padding: 0 14px;
    border: 1px solid color-mix(in srgb, var(--text-main) 14%, transparent);
    border-bottom: 0;
    border-radius: 999px 999px 0 0;
    background-color: var(--bg-panel);
    box-shadow: 0 -2px 10px color-mix(in srgb, var(--text-main) 7%, transparent);
    color: var(--text-muted);
    font-family: var(--font-ui);
    font-size: 11px;
    font-weight: 600;
    line-height: 1;
    cursor: pointer;
    user-select: none;
    transition:
        background-color var(--motion-fast) var(--ease-layout),
        border-color var(--motion-fast) var(--ease-layout),
        color var(--motion-fast) var(--ease-layout),
        box-shadow var(--motion-fast) var(--ease-layout);
}

.markdown-ai-handle:hover,
.markdown-ai-handle:focus-visible {
    border-color: color-mix(in srgb, var(--text-main) 24%, transparent);
    background-color: var(--bg-panel);
    color: var(--text-main);
}

.markdown-ai-handle[data-open] {
    min-width: 50px;
    padding: 0 14px;
    border-color: color-mix(in srgb, var(--text-main) 13%, transparent);
    background-color: var(--bg-panel);
    box-shadow: 0 -4px 14px color-mix(in srgb, var(--text-main) 8%, transparent);
    color: var(--text-secondary);
}

.markdown-ai-handle[data-open][data-focused] {
    border-color: color-mix(in srgb, var(--accent-main) 46%, var(--border-strong));
}

.markdown-ai-handle[data-open]:hover,
.markdown-ai-handle[data-open]:focus-visible {
    background-color: var(--bg-panel);
    color: var(--text-main);
}

/* 贴在改写框顶边时盖住两脚之间的 1px 外描边，左右 1px 描边脚正好与底框顶边线无缝相接。 */
.markdown-ai-handle[data-open]::after {
    position: absolute;
    right: 0;
    bottom: -2px;
    left: 0;
    height: 3px;
    background-color: var(--bg-panel);
    content: "";
    pointer-events: none;
}

.markdown-ai-handle__chevron {
    width: 13px;
    height: 13px;
    flex-shrink: 0;
    transition: transform var(--motion-move) var(--ease-layout);
}

.markdown-ai-handle:not([data-open]):hover .markdown-ai-handle__chevron {
    transform: translateY(-1px);
}

.markdown-ai-handle[data-open] .markdown-ai-handle__chevron {
    transform: rotate(180deg);
}

.markdown-ai-handle[data-has-comments] {
    min-width: 66px;
    padding: 0 13px 0 12px;
    color: var(--text-secondary);
}

.markdown-ai-handle__badge {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    color: var(--accent-text);
    font-size: 11px;
    font-variant-numeric: tabular-nums;
    font-weight: 600;
    line-height: 1;
}

.markdown-ai-handle__note-dot {
    width: 5px;
    height: 5px;
    border-radius: 50%;
    background: var(--status-warning);
}

.markdown-ai-handle__dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--status-success);
}

.markdown-ai-handle__dot[data-busy] {
    animation: markdown-ai-handle-busy calc(var(--motion-layout) * 2.5) var(--ease-loop) infinite alternate;
}

@keyframes markdown-ai-handle-busy {
    to {
        opacity: 0.35;
    }
}

@media (prefers-reduced-motion: reduce) {
    .markdown-ai-handle__chevron,
    .markdown-ai-handle__dot[data-busy] {
        animation: none;
        transition: none;
    }
}
</style>
