<script setup lang="ts">
/**
 * 可复用阅读进度面板内容：支持章内滑块拖动跳转（分页按页、滚动按百分比）、上一章/下一章切换，
 * 以及预留固定高度槽位的“回到刚才的位置”按钮（显隐不改变面板高度）。
 */
import {Button, Slider} from "@notnotype/nb-ui/components";
import {computed} from "vue";

import type {ReaderJumpAnchor} from "./reader-core";

const props = defineProps<{
    readonly chapterTitle: string;
    readonly isPaged: boolean;
    readonly progress: number;
    readonly currentPage: number;
    readonly totalPages: number;
    readonly hasPrevChapter: boolean;
    readonly hasNextChapter: boolean;
    readonly returnAnchor: ReaderJumpAnchor | null;
}>();

const emit = defineEmits<{
    (event: "seek-progress", percent: number): void;
    (event: "seek-page", pageIndex: number): void;
    (event: "prev-chapter"): void;
    (event: "next-chapter"): void;
    (event: "return-to-anchor"): void;
}>();

const sliderMax = computed(() => (props.isPaged ? Math.max(1, props.totalPages) : 100));
const sliderMin = computed(() => (props.isPaged ? 1 : 0));
const sliderValue = computed(() => (props.isPaged ? Math.min(sliderMax.value, Math.max(1, props.currentPage)) : props.progress));
const readingLabel = computed(() =>
    props.isPaged ? `第 ${props.currentPage} / ${Math.max(1, props.totalPages)} 页` : `${props.progress}%`,
);

function handleSliderUpdate(val: number | number[]): void {
    const num = Array.isArray(val) ? (val[0] ?? 0) : val;
    if (props.isPaged) {
        emit("seek-page", Math.max(0, Math.round(num) - 1));
    } else {
        emit("seek-progress", Math.min(100, Math.max(0, Math.round(num))));
    }
}
</script>

<template>
    <div class="nr2-progress select-none" data-reader-progress-panel>
        <div class="nr2-progress__head">
            <span class="nr2-progress__title nr2-truncate">{{ chapterTitle }}</span>
            <span class="nr2-progress__reading tabular-nums" data-reader-progress-value>{{ readingLabel }}</span>
        </div>

        <div class="nr2-progress__track-row">
            <Button
                variant="ghost"
                size="sm"
                icon-class="i-lucide-chevron-left"
                :disabled="!hasPrevChapter"
                data-reader-progress-action="prev-chapter"
                @click="emit('prev-chapter')"
            >
                上一章
            </Button>
            <div class="nr2-progress__slider">
                <Slider
                    :model-value="sliderValue"
                    :min="sliderMin"
                    :max="sliderMax"
                    :step="1"
                    size="md"
                    :disabled="isPaged && totalPages <= 1"
                    :aria-label="isPaged ? '切换页码' : '调节章内阅读进度'"
                    data-reader-progress-slider
                    @update:model-value="handleSliderUpdate"
                />
            </div>
            <Button
                variant="ghost"
                size="sm"
                :disabled="!hasNextChapter"
                data-reader-progress-action="next-chapter"
                @click="emit('next-chapter')"
            >
                下一章
                <span class="i-lucide-chevron-right nr2-trailing-icon" aria-hidden="true" />
            </Button>
        </div>

        <!-- 固定占位槽位，出现与消失仅过渡透明度，不撑高面板。 -->
        <div class="nr2-progress__return-slot" :class="{'is-visible': returnAnchor !== null}">
            <Button
                variant="subtle"
                size="sm"
                icon-class="i-lucide-undo-2"
                :tabindex="returnAnchor ? 0 : -1"
                :aria-hidden="!returnAnchor || undefined"
                data-reader-action="return-jump"
                @click="emit('return-to-anchor')"
            >
                {{ returnAnchor ? `回到刚才的位置（${returnAnchor.label}）` : "回到刚才的位置" }}
            </Button>
        </div>
    </div>
</template>

<style scoped>
.nr2-progress {
    display: flex;
    flex-direction: column;
    gap: var(--space-5);
    width: 100%;
}

.nr2-progress__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-4);
}

.nr2-progress__title {
    flex: 1 1 0;
    min-width: 0;
    font-size: var(--text-sm);
    font-weight: var(--weight-medium);
    line-height: 20px;
    color: var(--text-main);
}

.nr2-progress__reading {
    flex: none;
    min-width: 82px;
    text-align: right;
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    line-height: 18px;
    color: var(--text-muted);
}

.nr2-progress__track-row {
    display: flex;
    align-items: center;
    gap: var(--space-3);
}

.nr2-progress__slider {
    flex: 1 1 0;
    min-width: 0;
}

.nr2-trailing-icon {
    width: 14px;
    height: 14px;
    flex: none;
}

.nr2-progress__return-slot {
    display: flex;
    justify-content: center;
    min-height: var(--control-h-sm);
    opacity: 0;
    visibility: hidden;
    pointer-events: none;
    transition: opacity var(--motion-fast) var(--ease-layout), visibility var(--motion-fast) var(--ease-layout);
}

.nr2-progress__return-slot.is-visible {
    opacity: 1;
    visibility: visible;
    pointer-events: auto;
}

.nr2-truncate {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
</style>
