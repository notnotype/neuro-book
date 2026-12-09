<script setup lang="ts">
/**
 * 分页模式的正文体：单页或对开的纸，桌面另有左右边缘翻页箭头与底部页码行。
 * 页的装配在核心与舞台里完成，这里只画“当前这一页（对）”，翻页动作发出事件交回舞台。
 */
import {Button} from "@notnotype/nb-ui/components";
import {computed, ref} from "vue";

import type {FolioStyle} from "../../prefs";
import type {ReaderPageSheet, SpreadPair} from "../../pagination";
import {useReaderText} from "../text";
import type {ReaderChapterMeta} from "../types";
import StageEdgeArrow from "./StageEdgeArrow.vue";
import StageSinglePaper from "./StageSinglePaper.vue";
import StageSpreadPaper from "./StageSpreadPaper.vue";
import type {StageBlockView} from "./types";

const props = defineProps<{
    readonly chapter: ReaderChapterMeta;
    readonly isMobile: boolean;
    readonly isSpread: boolean;
    readonly sheet: ReaderPageSheet;
    readonly pair: SpreadPair;
    readonly folioStyle: FolioStyle;
    readonly view: StageBlockView;
    readonly isAtFirstPage: boolean;
    readonly isAtLastPage: boolean;
    readonly canGoPrev: boolean;
    readonly canGoNext: boolean;
    /** 页码行里的读数，例如“第 3 / 8 页”。 */
    readonly pageIndicator: string;
    readonly chapterCommentCount: number;
    readonly direction: "next" | "prev";
    readonly flipKey: number;
}>();

const emit = defineEmits<{
    (event: "prev-page"): void;
    (event: "next-page"): void;
    (event: "open-paragraph-comments", paragraphKey: string): void;
    (event: "open-chapter-comments"): void;
    (event: "next-chapter"): void;
}>();

const {t} = useReaderText();
const el = ref<HTMLElement | null>(null);

defineExpose({el});

const prevLabel = computed(() => (props.isAtFirstPage && props.chapter.prevChapterId !== null ? t("common.prevChapter") : t("common.prevPage")));
const nextLabel = computed(() => (props.isAtLastPage && props.chapter.nextChapterId !== null ? t("common.nextChapter") : t("common.nextPage")));
/** 到头时悬停提示说明为什么不能再翻；没到头时与按钮名称相同。 */
const prevTooltip = computed(() => (props.isAtFirstPage && props.chapter.prevChapterId === null ? t("stage.firstPageOfBook") : prevLabel.value));
const nextTooltip = computed(() => (props.isAtLastPage && props.chapter.nextChapterId === null ? t("stage.lastPageOfBook") : nextLabel.value));
</script>

<template>
    <div ref="el" class="nbr-paged-body" :class="{'nbr-paged-body--mobile': isMobile}" data-reader-paged-body data-reader-prose-surface>
        <StageEdgeArrow v-if="!isMobile" side="prev" :disabled="!canGoPrev" :label="prevLabel" :tooltip="prevTooltip" @activate="emit('prev-page')" />

        <StageSpreadPaper
            v-if="isSpread"
            :chapter="chapter"
            :pair="pair"
            :folio-style="folioStyle"
            :view="view"
            :chapter-comment-count="chapterCommentCount"
            :direction="direction"
            :flip-key="flipKey"
            @open-paragraph-comments="(key) => emit('open-paragraph-comments', key)"
            @open-chapter-comments="emit('open-chapter-comments')"
            @next-chapter="emit('next-chapter')"
        />
        <StageSinglePaper
            v-else
            :chapter="chapter"
            :sheet="sheet"
            :folio-style="folioStyle"
            :view="view"
            :is-mobile="isMobile"
            :is-at-last-page="isAtLastPage"
            :chapter-comment-count="chapterCommentCount"
            :direction="direction"
            :flip-key="flipKey"
            @open-paragraph-comments="(key) => emit('open-paragraph-comments', key)"
            @open-chapter-comments="emit('open-chapter-comments')"
            @next-chapter="emit('next-chapter')"
        />

        <StageEdgeArrow v-if="!isMobile" side="next" :disabled="!canGoNext" :label="nextLabel" :tooltip="nextTooltip" @activate="emit('next-page')" />

        <div v-if="!isMobile" class="nbr-pager-bar" data-reader-interactive>
            <Button variant="ghost" size="sm" icon-class="i-lucide-chevron-left" :disabled="!canGoPrev" data-reader-pager="prev" @click="emit('prev-page')">{{ prevLabel }}</Button>
            <span class="nbr-pager-bar__indicator" data-reader-page-indicator>{{ pageIndicator }}</span>
            <Button variant="ghost" size="sm" :disabled="!canGoNext" data-reader-pager="next" @click="emit('next-page')">
                {{ nextLabel }}
                <span class="i-lucide-chevron-right nbr-pager-bar__icon" aria-hidden="true" />
            </Button>
        </div>
    </div>
</template>

<style scoped>
/* 仅保留浏览器纵向滚动（供超高块页内滚动），横向手势交给指针事件判断。 */
.nbr-paged-body {
    position: relative;
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: var(--space-5);
    flex: 1 1 0;
    width: 100%;
    min-height: 0;
    padding: 18px 56px 14px;
    overflow: hidden;
}

.nbr-paged-body--mobile {
    padding: 0;
    gap: 0;
}

.nbr-pager-bar {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: var(--space-7);
    flex: none;
    height: 32px;
    user-select: none;
}

.nbr-pager-bar__indicator {
    min-width: 112px;
    text-align: center;
    font-family: var(--font-ui);
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    font-variant-numeric: tabular-nums;
    color: var(--text-muted);
}

.nbr-pager-bar__icon {
    width: 14px;
    height: 14px;
    flex: none;
}
</style>
