<script setup lang="ts">
/**
 * 离屏测量层：把块按目标列宽排一遍，让舞台读出每块的真实高度。不可见、不接收指针、对读屏隐藏。
 *
 * 同一时刻只挂测量器给的那一批块（`from` 到 `to`），读完高度就换下一批，见 `use-block-measurer.ts`。
 * 块只能经 `ReaderBlockHtml` 渲染：测出的高度要和正文里的完全一致，样式分叉会让分页偏高或偏低。
 * 必须放在设置了排版变量（`--nb-reader-*`）的元素里面，否则量的是缺省字号。
 */
import {computed, ref} from "vue";

import type {FolioStyle} from "../../prefs";
import type {ReaderBlock} from "../../source";
import ReaderBlockHtml from "../ReaderBlockHtml.vue";
import type {ReaderChapterMeta} from "../types";
import StageFolio from "./StageFolio.vue";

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

defineExpose({host, folio});

const batch = computed(() => props.blocks.slice(props.from, props.to));
</script>

<template>
    <div ref="host" class="nbr-measure" :style="{width: `${widthPx}px`}" aria-hidden="true" data-reader-measure-layer>
        <div ref="folio" class="nbr-measure__folio">
            <StageFolio :chapter="chapter" :folio-style="folioStyle" :is-mobile="isMobile" variant="measure" />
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

/* 章扉自己的下边距为 0，高度含不含边距由测量器统一加；这里防止子元素的外边距折叠到容器外。 */
.nbr-measure__folio {
    display: flow-root;
}
</style>
