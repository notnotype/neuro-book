<script setup lang="ts">
/**
 * 阅读器评论面板的内容：段评（带发表框与改稿过期提示）、章评与改稿前历史段评。
 * 面板的开合、并栏与手机抽屉由 `nb-reader` 的外壳管，这里只按它给的范围画列表；取数与提交在 `use-reader-comments.ts`。
 */
import type {ReaderCommentsScope} from "@notnotype/nb-reader/vue";
import {Tabs, type TabsItem} from "@notnotype/nb-ui/components";
import {computed, ref} from "vue";

import {useAppContext} from "../app-context";
import CommentThreadList from "../components/CommentThreadList.vue";
import {useNovelsText} from "../text";
import type {OutdatedRecovery, ReaderComments} from "./use-reader-comments";

const props = defineProps<{
    readonly scope: ReaderCommentsScope;
    readonly comments: ReaderComments;
    readonly chapterId: string;
    readonly workAuthorId: number;
    readonly commentsEnabled: boolean;
    /** 登录后回到的地址。 */
    readonly returnPath: string;
    /** 服务端报告的改稿前段评条数，决定要不要画第二个页签。 */
    readonly detachedCount: number;
}>();
const emit = defineEmits<{
    (e: "recovered", result: OutdatedRecovery): void;
}>();

const ctx = useAppContext();
const t = useNovelsText();
const chapterTab = ref<string>("chapter");

const tabs = computed<TabsItem[]>(() => {
    const items: TabsItem[] = [{value: "chapter", label: t("reader.chapterCommentsTab"), count: props.comments.chapter.list.total.value}];
    if (props.detachedCount > 0) items.push({value: "detached", label: t("reader.detachedCommentsShort"), count: props.detachedCount});
    return items;
});

const paragraph = computed(() => props.comments.paragraph);
const chapter = computed(() => props.comments.chapter);

async function recover(): Promise<void> {
    emit("recovered", await props.comments.recoverFromOutdated());
}
</script>

<template>
    <div class="nrp-root" :data-comments-scope="scope.kind">
        <CommentThreadList
            v-if="scope.kind === 'paragraph'"
            v-model:draft-value="paragraph.draft.value"
            :threads="paragraph.list.threads.value"
            :total="paragraph.list.total.value"
            :next-cursor="paragraph.list.nextCursor.value"
            :loading="paragraph.list.loading.value"
            :loading-more="paragraph.list.loadingMore.value"
            :comments-enabled="commentsEnabled"
            :work-author-id="workAuthorId"
            :submitting="paragraph.submitting.value"
            :status-message="paragraph.status.value"
            :status-tone="paragraph.tone.value"
            :status-action-label="paragraph.outdated.value ? t('reader.revisionRefresh') : ''"
            :list-error="paragraph.list.error.value"
            :placeholder-text="t('reader.commentPlaceholder')"
            compact
            @submit-thread="comments.submitParagraph()"
            @submit-reply="comments.submitParagraphReply($event)"
            @load-more="paragraph.list.load(true)"
            @retry-list="paragraph.list.load(false)"
            @status-action="recover()"
            @delete-comment="(id) => comments.mutate('paragraph', () => ctx.api.deleteComment(id))"
            @toggle-pin="(p) => comments.mutate('paragraph', () => (p.pinned ? ctx.api.unpinComment(p.commentId) : ctx.api.pinComment(p.commentId)))"
            @hide-comment="(id) => comments.mutate('paragraph', () => ctx.api.hideComment(id))"
            @admin-remove="(id) => comments.mutate('paragraph', () => ctx.api.adminRemoveComment(id, {reason: t('reader.adminRemoveReason')}))"
            @login-with-draft="(draft) => comments.loginWithDraft(`para:${chapterId}:${scope.paragraphKey ?? ''}`, draft, returnPath)"
        />
        <template v-else>
            <Tabs v-if="tabs.length > 1" v-model="chapterTab" :items="tabs" size="sm" />
            <CommentThreadList
                v-if="chapterTab === 'chapter' || detachedCount === 0"
                v-model:draft-value="chapter.draft.value"
                :threads="chapter.list.threads.value"
                :total="chapter.list.total.value"
                :next-cursor="chapter.list.nextCursor.value"
                :loading="chapter.list.loading.value"
                :loading-more="chapter.list.loadingMore.value"
                :comments-enabled="commentsEnabled"
                :work-author-id="workAuthorId"
                :submitting="chapter.submitting.value"
                :status-message="chapter.status.value"
                :status-tone="chapter.tone.value"
                :list-error="chapter.list.error.value"
                :placeholder-text="t('reader.chapterCommentPlaceholder')"
                compact
                @submit-thread="comments.submitChapter()"
                @submit-reply="comments.submitChapterReply($event)"
                @load-more="chapter.list.load(true)"
                @retry-list="chapter.list.load(false)"
                @delete-comment="(id) => comments.mutate('chapter', () => ctx.api.deleteComment(id))"
                @toggle-pin="(p) => comments.mutate('chapter', () => (p.pinned ? ctx.api.unpinComment(p.commentId) : ctx.api.pinComment(p.commentId)))"
                @hide-comment="(id) => comments.mutate('chapter', () => ctx.api.hideComment(id))"
                @admin-remove="(id) => comments.mutate('chapter', () => ctx.api.adminRemoveComment(id, {reason: t('reader.adminRemoveReason')}))"
                @login-with-draft="(draft) => comments.loginWithDraft(`chapter:${chapterId}`, draft, returnPath)"
            />
            <CommentThreadList
                v-else
                :threads="comments.detached.threads.value"
                :total="comments.detached.total.value"
                :next-cursor="comments.detached.nextCursor.value"
                :loading="comments.detached.loading.value"
                :loading-more="comments.detached.loadingMore.value"
                :comments-enabled="false"
                :work-author-id="workAuthorId"
                :list-error="comments.detached.error.value"
                :show-composer="false"
                show-detached-quote
                :empty-title="t('reader.detachedEmpty')"
                compact
                @load-more="comments.detached.load(true)"
                @retry-list="comments.detached.load(false)"
                @delete-comment="(id) => comments.mutate('detached', () => ctx.api.deleteComment(id))"
                @hide-comment="(id) => comments.mutate('detached', () => ctx.api.hideComment(id))"
                @admin-remove="(id) => comments.mutate('detached', () => ctx.api.adminRemoveComment(id, {reason: t('reader.adminRemoveReason')}))"
            />
        </template>
    </div>
</template>

<style scoped>
.nrp-root {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    padding: var(--space-4);
}
</style>
