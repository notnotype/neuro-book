<script setup lang="ts">
/**
 * 离屏测量层：把块按目标列宽排一遍，让舞台读出每块的真实高度。不可见、不接收指针、对读屏隐藏。
 *
 * 同一时刻只挂测量器给的那一批块（`from` 到 `to`），读完高度就换下一批，见 `use-block-measurer.ts`。
 * 块只能经 `ReaderBlockHtml` 渲染：测出的高度要和正文里的完全一致，样式分叉会让分页偏高或偏低。
 * 必须放在设置了排版变量（`--nb-reader-*`）的元素里面，否则量的是缺省字号。
 *
 * 末页收尾区也在这里量一份（与真实纸面共用 `StageLeafTail`）：它的高度取决于列宽、字号与章的作者的话，不取决于页高，
 * 所以和块高一起缓存。评论条数用位数多的占位值、下一章按钮总是画，按最宽的情况量，实际收尾区只会不高于它。
 */
import {computed, ref} from "vue";

import type {FolioStyle} from "../../prefs";
import type {ReaderBlock} from "../../source";
import ReaderBlockHtml from "../ReaderBlockHtml.vue";
import type {ReaderChapterMeta} from "../types";
import StageFolio from "./StageFolio.vue";
import StageLeafTail from "./StageLeafTail.vue";

const props = defineProps<{
    readonly chapter: ReaderChapterMeta;
    readonly blocks: readonly ReaderBlock[];
    readonly folioStyle: FolioStyle;
    readonly isMobile: boolean;
    /** 本批块在 `blocks` 里的范围，左闭右开。 */
    readonly from: number;
    readonly to: number;
    /** 块 HTML 的可用宽度。 */
    readonly widthPx: number;
}>();

const host = ref<HTMLElement | null>(null);
const folio = ref<HTMLElement | null>(null);
const tail = ref<HTMLElement | null>(null);

defineExpose({host, folio, tail});

/** 评论条数的占位：用到五位数，按钮文字不会比真实的窄。 */
const COMMENT_COUNT_PLACEHOLDER = 99999;
/** 没有下一章时也量带“下一章”按钮的版本：按钮行换行与否只会让收尾区更高，不会更矮。 */
const tailChapter = computed<ReaderChapterMeta>(() => ({...props.chapter, nextChapterId: props.chapter.nextChapterId ?? "measure"}));

const batch = computed(() => props.blocks.slice(props.from, props.to));
</script>

<template>
    <div ref="host" class="nbr-measure" :style="{width: `${widthPx}px`}" aria-hidden="true" data-reader-measure-layer>
        <div ref="folio" class="nbr-measure__folio">
            <StageFolio :chapter="chapter" :folio-style="folioStyle" :is-mobile="isMobile" variant="measure" />
        </div>
        <div ref="tail" class="nbr-measure__tail">
            <StageLeafTail :chapter="tailChapter" :is-mobile="isMobile" :chapter-comment-count="COMMENT_COUNT_PLACEHOLDER" :show-comments="true" measure />
        </div>
        <div v-for="(block, offset) in batch" :key="block.blockIndex" :data-measure-idx="from + offset">
            <ReaderBlockHtml :html="block.renderedHtml" />
        </div>
    </div>
</template>

<style scoped>
.nbr-measure {
    position: absolute;
    left: -99999px;
    top: 0;
    height: 0;
    overflow: hidden;
    visibility: hidden;
    pointer-events: none;
    contain: layout style;
}

/* 章扉自己的下边距为 0，高度含不含边距由测量器统一加；这里防止子元素的外边距折叠到容器外。
   收尾区自带上外边距，同样靠这里把它算进容器高度。 */
.nbr-measure__folio,
.nbr-measure__tail {
    display: flow-root;
}
</style>
