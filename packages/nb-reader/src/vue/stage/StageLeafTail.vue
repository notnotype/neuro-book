<script setup lang="ts">
/**
 * 单页分页末页的收尾区：作者的话加章末操作。真实纸面与离屏测量层共用这一份，测出的高度才和真实一致，
 * 分页据此给末页留位置（见核心 `paginateBlocks` 的 `tailHeightPx`）。改这里的外边距、内边距与边框会改变收尾区高度，
 * 测量层会随之重量，不需要另外同步数字。
 */
import type {ReaderChapterMeta} from "../types";
import StageAuthorNote from "./StageAuthorNote.vue";
import StageTailActions from "./StageTailActions.vue";

defineProps<{
    readonly chapter: ReaderChapterMeta;
    readonly isMobile: boolean;
    readonly chapterCommentCount: number;
    /** 宿主没有评论能力时给 false，本章评论按钮不画。 */
    readonly showComments: boolean;
    /** 离屏测量用：不带定位属性与点击标记，页面上只有真实那一份。 */
    readonly measure?: boolean;
}>();

const emit = defineEmits<{
    (event: "open-chapter-comments"): void;
    (event: "next-chapter"): void;
}>();
</script>

<template>
    <div class="nbr-leaf-tail" :data-reader-interactive="measure ? undefined : ''">
        <StageAuthorNote v-if="chapter.authorNote" :note="chapter.authorNote" variant="compact" :is-mobile="isMobile" :measure="measure" />
        <StageTailActions :chapter-comment-count="chapterCommentCount" :show-comments="showComments" :has-next-chapter="chapter.nextChapterId !== null" :measure="measure" @open-chapter-comments="emit('open-chapter-comments')" @next-chapter="emit('next-chapter')" />
    </div>
</template>

<style scoped>
.nbr-leaf-tail {
    margin-top: var(--space-6);
    padding-top: var(--space-5);
    border-top: var(--border-w) solid var(--page-rule);
}
</style>
