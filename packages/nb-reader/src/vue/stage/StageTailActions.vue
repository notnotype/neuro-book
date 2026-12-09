<script setup lang="ts">
/** 分页末页与对开“本章完”页的操作行：本章评论、下一章。 */
import {Button} from "@notnotype/nb-ui/components";

import {useReaderText} from "../text";

withDefaults(
    defineProps<{
        readonly chapterCommentCount: number;
        readonly hasNextChapter: boolean;
        /** 宿主没有评论能力时给 false，本章评论按钮不画。 */
        readonly showComments?: boolean;
        /** 离屏测量用：不带定位属性，免得页面上出现两份同名定位点。 */
        readonly measure?: boolean;
    }>(),
    {showComments: true, measure: false},
);

const emit = defineEmits<{
    (event: "open-chapter-comments"): void;
    (event: "next-chapter"): void;
}>();

const {t} = useReaderText();
</script>

<template>
    <div class="nbr-tail-actions">
        <Button v-if="showComments" variant="ghost" size="sm" icon-class="i-lucide-message-square" :data-paged-chapter-comments="measure ? undefined : ''" @click="emit('open-chapter-comments')">
            {{ t("stage.chapterComments", {total: chapterCommentCount}) }}
        </Button>
        <Button v-if="hasNextChapter" variant="secondary" size="sm" :data-reader-nav="measure ? undefined : 'next-chapter'" @click="emit('next-chapter')">
            {{ t("common.nextChapter") }}
            <span class="i-lucide-arrow-right nbr-tail-actions__icon" aria-hidden="true" />
        </Button>
    </div>
</template>

<style scoped>
.nbr-tail-actions {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: var(--space-4);
    flex-wrap: wrap;
    user-select: none;
}

.nbr-tail-actions__icon {
    width: 14px;
    height: 14px;
    flex: none;
}
</style>
