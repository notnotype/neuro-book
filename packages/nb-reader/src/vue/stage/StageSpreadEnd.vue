<script setup lang="ts">
/**
 * 对开的“本章完”屏：本章完字样、作者的话与章末操作。画在这一章第一个没有页的叶上，
 * 位置规则见核心 `SpreadPair`；本组件只管画，不关心自己在左叶还是右叶。
 */
import {useReaderText} from "../text";
import type {ReaderChapterMeta} from "../types";
import StageAuthorNote from "./StageAuthorNote.vue";
import StageTailActions from "./StageTailActions.vue";

defineProps<{
    readonly chapter: ReaderChapterMeta;
    readonly chapterCommentCount: number;
    /** 宿主没有评论能力时给 false，本章评论按钮不画。 */
    readonly showComments: boolean;
}>();

const emit = defineEmits<{
    (event: "open-chapter-comments"): void;
    (event: "next-chapter"): void;
}>();

const {t} = useReaderText();
</script>

<template>
    <div class="nbr-leaf-end" data-reader-interactive>
        <span class="nbr-leaf-end__mark">{{ t("stage.chapterEnd") }}</span>
        <StageAuthorNote v-if="chapter.authorNote" :note="chapter.authorNote" variant="spread" :is-mobile="false" />
        <StageTailActions :chapter-comment-count="chapterCommentCount" :show-comments="showComments" :has-next-chapter="chapter.nextChapterId !== null" @open-chapter-comments="emit('open-chapter-comments')" @next-chapter="emit('next-chapter')" />
    </div>
</template>

<style scoped>
.nbr-leaf-end {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: var(--space-6);
    flex: 1 1 0;
    color: var(--text-muted);
    user-select: none;
}

.nbr-leaf-end__mark {
    font-family: var(--font-display);
    font-size: var(--text-sm);
    font-weight: var(--weight-normal);
    letter-spacing: 0.12em;
}
</style>
