<script setup lang="ts">
/**
 * 可复用阅读进度面板内容：支持章内滑块拖动跳转（分页按页、滚动按百分比）、上一章/下一章切换，
 * 以及预留固定高度槽位的“回到刚才的位置”按钮（显隐不改变面板高度）。
 */
import {Button, Slider} from "@notnotype/nb-ui/components";
import {computed} from "vue";

import {useReaderText} from "./text";
import type {ReaderJumpAnchor} from "./types";

const props = defineProps<{
    readonly chapterTitle: string;
    /** 分页模式按页码（1 到 N）调节，滚动模式按百分比（0 到 100）调节。 */
    readonly isPaged: boolean;
    /** 滚动进度，0 到 100。 */
    readonly progress: number;
    /** 当前页码，从 1 起。 */
    readonly currentPage: number;
    readonly totalPages: number;
    readonly hasPrevChapter: boolean;
    readonly hasNextChapter: boolean;
    /** 非空时在固定占位的槽里显示“回到刚才的位置”。 */
    readonly returnAnchor: ReaderJumpAnchor | null;
}>();

const emit = defineEmits<{
    /** 滚动模式拖动：目标百分比，0 到 100 的整数。 */
    (event: "seek-progress", percent: number): void;
    /** 分页模式拖动：目标页下标，从 0 起。 */
    (event: "seek-page", pageIndex: number): void;
    (event: "prev-chapter"): void;
    (event: "next-chapter"): void;
    (event: "return-to-anchor"): void;
}>();

const {t} = useReaderText();

const sliderMax = computed(() => (props.isPaged ? Math.max(1, props.totalPages) : 100));
const sliderMin = computed(() => (props.isPaged ? 1 : 0));
const sliderValue = computed(() => (props.isPaged ? Math.min(sliderMax.value, Math.max(1, props.currentPage)) : props.progress));
const readingLabel = computed(() =>
    props.isPaged ? t("common.pageOf", {page: props.currentPage, total: Math.max(1, props.totalPages)}) : `${props.progress}%`,
);
const returnLabel = computed(() => (props.returnAnchor ? t("progress.returnToPositionAt", {label: props.returnAnchor.label}) : t("progress.returnToPosition")));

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
    <div class="nbr-progress" data-reader-progress-panel>
        <div class="nbr-progress__head">
            <span class="nbr-progress__title nbr-truncate">{{ chapterTitle }}</span>
            <span class="nbr-progress__reading" data-reader-progress-value>{{ readingLabel }}</span>
        </div>

        <div class="nbr-progress__track-row">
            <Button
                variant="ghost"
                size="sm"
                icon-class="i-lucide-chevron-left"
                :disabled="!hasPrevChapter"
                data-reader-progress-action="prev-chapter"
                @click="emit('prev-chapter')"
            >
                {{ t("common.prevChapter") }}
            </Button>
            <div class="nbr-progress__slider">
                <Slider
                    :model-value="sliderValue"
                    :min="sliderMin"
                    :max="sliderMax"
                    :step="1"
                    size="md"
                    :disabled="isPaged && totalPages <= 1"
                    :aria-label="isPaged ? t('progress.sliderPage') : t('progress.sliderScroll')"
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
                {{ t("common.nextChapter") }}
                <span class="i-lucide-chevron-right nbr-trailing-icon" aria-hidden="true" />
            </Button>
        </div>

        <!-- 固定占位槽位，出现与消失仅过渡透明度，不撑高面板。 -->
        <div class="nbr-progress__return-slot" :class="{'is-visible': returnAnchor !== null}">
            <Button
                variant="subtle"
                size="sm"
                icon-class="i-lucide-undo-2"
                :tabindex="returnAnchor ? 0 : -1"
                :aria-hidden="!returnAnchor || undefined"
                data-reader-action="return-jump"
                @click="emit('return-to-anchor')"
            >
                {{ returnLabel }}
            </Button>
        </div>
    </div>
</template>

<style scoped>
.nbr-progress {
    user-select: none;
    display: flex;
    flex-direction: column;
    gap: var(--space-5);
    width: 100%;
}

.nbr-progress__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-4);
}

.nbr-progress__title {
    flex: 1 1 0;
    min-width: 0;
    font-size: var(--text-sm);
    font-weight: var(--weight-medium);
    line-height: 20px;
    color: var(--text-main);
}

.nbr-progress__reading {
    font-variant-numeric: tabular-nums;
    flex: none;
    min-width: 82px;
    text-align: right;
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    line-height: 18px;
    color: var(--text-muted);
}

.nbr-progress__track-row {
    display: flex;
    align-items: center;
    gap: var(--space-3);
}

.nbr-progress__slider {
    flex: 1 1 0;
    min-width: 0;
}

.nbr-trailing-icon {
    width: 14px;
    height: 14px;
    flex: none;
}

.nbr-progress__return-slot {
    display: flex;
    justify-content: center;
    min-height: var(--control-h-sm);
    opacity: 0;
    visibility: hidden;
    pointer-events: none;
    transition: opacity var(--motion-fast) var(--ease-layout), visibility var(--motion-fast) var(--ease-layout);
}

.nbr-progress__return-slot.is-visible {
    opacity: 1;
    visibility: visible;
    pointer-events: auto;
}

.nbr-truncate {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
</style>
