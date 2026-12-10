<script setup lang="ts">
/**
 * `/me/comments` 我的评论：自己发的、现在仍可见的评论与回复，按发表时间倒序分页。只读：删除评论在评论发表处。
 * 行点进对应章，章级以外的评论（作品评论）进作品页；回复在行上标出。
 * 段评的引文（`anchorQuote`，发表时存下的原文快照）用楷体与次要色，不套框。
 */
import type {MyCommentItem} from "@notnotype/nb-site-novels-contract/constants";
import {novelsPagePath} from "@notnotype/nb-site-novels-contract/constants";
import {Badge, Button, EmptyState} from "@notnotype/nb-ui/components";
import {computed, onMounted} from "vue";
import {useRouter} from "vue-router";

import {useAppContext} from "../../app-context";
import WorkCover from "../../components/WorkCover.vue";
import {useNovelsText} from "../../text";
import {ageText, isoToMs} from "./format";
import MeListFrame from "./MeListFrame.vue";
import {usePagedList} from "./use-paged-list";

const PAGE_SIZE = 20;

const ctx = useAppContext();
const t = useNovelsText();
const router = useRouter();

const list = usePagedList<MyCommentItem>({
    fetch: (cursor, signal) => ctx.api.listMyComments({...(cursor === null ? {} : {cursor}), limit: PAGE_SIZE}, signal),
    key: (item) => item.id,
});

const failureText = computed(() => (list.failure.value === null ? "" : ctx.formatFailure(list.failure.value)));
const moreFailureText = computed(() => (list.moreFailure.value === null ? "" : `${t("me.list.moreFailed")}${ctx.formatFailure(list.moreFailure.value)}`));
const isEmpty = computed(() => list.phase.value === "ready" && list.items.value.length === 0);

const targetOf = (item: MyCommentItem): string =>
    item.chapterId === null ? novelsPagePath.work(item.workId) : novelsPagePath.chapter(item.workId, item.chapterId);

onMounted(() => {
    void list.load();
});
</script>

<template>
    <MeListFrame
        section="comments"
        :title="t('me.nav.comments')"
        :phase="list.phase.value"
        :failure-title="t('me.comments.loadFailed')"
        :failure-text="failureText"
        :count-text="list.phase.value === 'ready' ? t('me.comments.count', {count: list.total.value}) : ''"
        :is-empty="isEmpty"
        :has-more="list.hasMore.value"
        :loading-more="list.loadingMore.value"
        :more-failure-text="moreFailureText"
        @retry="list.load()"
        @more="list.loadMore()"
    >
        <article v-for="item in list.items.value" :key="item.id" class="mc-row" data-me-row :data-me-comment="item.id" :data-me-reply="item.parentId === null ? undefined : ''">
            <WorkCover class="mc-row__cover" :title="item.workTitle" author-name="" :cover-url="null" :theme-color="null" size="xs" aria-hidden="true" />
            <div class="mc-row__body">
                <div class="mc-row__target">
                    <RouterLink :to="targetOf(item)" class="mc-row__title nb-ui-focus-ring" data-me-row-link>{{ item.workTitle }}</RouterLink>
                    <span class="mc-row__chapter">{{ item.chapterTitle ?? t("me.comments.onWork") }}</span>
                    <Badge v-if="item.parentId !== null" tone="neutral" variant="soft" size="sm" data-me-reply-badge>{{ t("me.comments.reply") }}</Badge>
                </div>
                <p v-if="item.anchorQuote !== null && item.anchorQuote !== ''" class="mc-row__quote" data-me-quote>「{{ item.anchorQuote }}」</p>
                <p class="mc-row__text" data-me-text>{{ item.body }}</p>
            </div>
            <span class="mc-row__date tabular-nums">{{ ageText(t, isoToMs(item.createdAt)) }}</span>
        </article>

        <template #empty>
            <EmptyState icon-class="i-lucide-message-square" :title="t('me.comments.emptyTitle')" :description="t('me.comments.emptyDesc')" data-me-empty>
                <template #action>
                    <Button variant="secondary" data-me-browse @click="router.push('/')">{{ t("me.browse") }}</Button>
                </template>
            </EmptyState>
        </template>
    </MeListFrame>
</template>

<style scoped>
.mc-row {
    position: relative;
    display: grid;
    grid-template-columns: 48px minmax(0, 1fr) 88px;
    align-items: start;
    gap: 20px;
    padding-block: 22px;
}

.mc-row + .mc-row {
    border-top: var(--border-w) solid var(--divider);
}

.mc-row__cover {
    margin-top: 2px;
}

.mc-row__body {
    display: flex;
    flex-direction: column;
    gap: 8px;
    min-width: 0;
}

.mc-row__target {
    display: flex;
    align-items: baseline;
    gap: 10px;
    min-width: 0;
}

.mc-row__title {
    flex: none;
    max-width: 60%;
    overflow: hidden;
    border-radius: 3px;
    color: var(--text-main);
    font-family: var(--font-display);
    font-size: var(--text-lg);
    font-weight: var(--weight-medium);
    line-height: var(--leading-tight);
    text-decoration: none;
    text-overflow: ellipsis;
    white-space: nowrap;
    transition: color var(--motion-fast) var(--ease-layout);
}

/* 铺满整行的点击面，整行点进对应章。 */
.mc-row__title::after {
    content: "";
    position: absolute;
    inset: 0;
}

.mc-row__title:hover {
    color: var(--accent-text);
}

.mc-row__chapter {
    flex: 1 1 0;
    min-width: 0;
    overflow: hidden;
    color: var(--text-muted);
    font-size: var(--text-xs);
    text-overflow: ellipsis;
    white-space: nowrap;
}

.mc-row__quote {
    margin: 0;
    color: var(--text-secondary);
    font-family: var(--font-emphasis);
    overflow-wrap: anywhere;
}

.mc-row__text {
    display: -webkit-box;
    margin: 0;
    overflow: hidden;
    color: var(--text-main);
    overflow-wrap: anywhere;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 3;
    line-clamp: 3;
    white-space: pre-line;
}

.mc-row__date {
    padding-top: 4px;
    color: var(--text-muted);
    font-size: var(--text-xs);
    text-align: right;
    white-space: nowrap;
}

@container me-list (max-width: 560px) {
    .mc-row {
        grid-template-columns: minmax(0, 1fr);
        gap: 12px;
        padding-block: 18px;
    }

    .mc-row__cover,
    .mc-row__date {
        display: none;
    }
}
</style>
