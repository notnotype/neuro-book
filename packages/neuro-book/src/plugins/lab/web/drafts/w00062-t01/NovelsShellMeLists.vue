<script setup lang="ts">
/**
 * 用户中心 `/me/shelf`、`/me/history`、`/me/comments` 统一列表分节（w00062-t01 r3）。
 * 遵循 ui-development-spec 第 3 节第 4–6 条：
 * - 同一列表行高严格一致；
 * - 同种零件（小封面、状态徽标、进度条、日期、操作按钮）落入共用 grid 列；
 * - 书架与阅读历史复用首页 `NovelsShellBookCard` 的素纸文字护封语言（无字面颜色、无贴色条）；
 * - 三节均提供 `EmptyState` 空态与可产生内容的行动按钮。
 */
import {Badge, Button, EmptyState, Progress, Separator} from "@notnotype/nb-ui/components";
import {computed} from "vue";

import NovelsShellSectionCard from "./NovelsShellSectionCard.vue";
import {
    serialStatusTone,
    type SampleCommentEntry,
    type SampleHistoryEntry,
    type SampleWork,
} from "./samples";

const props = withDefaults(
    defineProps<{
        section: "shelf" | "history" | "comments";
        shelfWorks: readonly SampleWork[];
        historyItems: readonly SampleHistoryEntry[];
        commentItems: readonly SampleCommentEntry[];
        /** 用于给历史记录查作者名渲染小封面。 */
        allWorks: readonly SampleWork[];
        /** true 时强制展示各节空态。 */
        empty?: boolean;
        /** 历史清空后的轻量状态槽提示。 */
        historyStatus?: string;
    }>(),
    {
        empty: false,
        historyStatus: "",
    },
);

const emit = defineEmits<{
    (event: "open-work", workId: string): void;
    (event: "open-reader", payload: {workId: string; chapterId: string}): void;
    (event: "browse-home"): void;
    (event: "clear-history"): void;
}>();

const visibleShelf = computed(() => (props.empty ? [] : props.shelfWorks));
const visibleHistory = computed(() => (props.empty ? [] : props.historyItems));
const visibleComments = computed(() => (props.empty ? [] : props.commentItems));

const workMap = computed(() => new Map(props.allWorks.map((work) => [work.id, work])));

function latestChapterLabel(work: SampleWork): string {
    const published = work.chapters.filter((ch) => ch.status === "published");
    const last = published[published.length - 1] ?? work.chapters[work.chapters.length - 1];
    return last ? `更新至 ${last.title}` : "暂无已发布章节";
}

function firstReadableChapterId(work: SampleWork): string {
    return work.chapters.find((ch) => ch.status === "published")?.id ?? work.chapters[0]?.id ?? "ch-1";
}

function coverShortTitle(title: string): string {
    return [...title].slice(0, 4).join("");
}

function authorOfWork(workId: string): string {
    return workMap.value.get(workId)?.authorName ?? "";
}
</script>

<template>
    <!-- 书架 -->
    <NovelsShellSectionCard v-if="props.section === 'shelf'" id="shelf" title="书架">
        <template #header-extra>
            <span class="ns-me-list-count tabular-nums select-none">{{ visibleShelf.length }} 本</span>
        </template>

        <div v-if="visibleShelf.length > 0" class="ns-me-list" data-shell-me-list="shelf">
            <template v-for="(work, index) in visibleShelf" :key="work.id">
                <Separator v-if="index > 0" />
                <article class="ns-shelf-row" data-shell-list-item="shelf">
                    <div class="ns-mini-cover select-none" aria-hidden="true">
                        <span class="ns-mini-cover__title">{{ coverShortTitle(work.title) }}</span>
                        <span class="ns-mini-cover__rule" />
                        <span class="ns-mini-cover__author">{{ work.authorName }}</span>
                    </div>

                    <div class="ns-row-main">
                        <div class="ns-row-title-line">
                            <Button
                                variant="ghost"
                                size="sm"
                                class="ns-row-title-btn"
                                :data-shell-shelf-work="work.id"
                                @click="emit('open-work', work.id)"
                            >
                                <span class="ns-row-title-text">{{ work.title }}</span>
                            </Button>
                            <span class="ns-row-author select-none">{{ work.authorName }}</span>
                        </div>
                        <span class="ns-row-sub select-none">{{ latestChapterLabel(work) }}</span>
                    </div>

                    <div class="ns-shelf-row__badge">
                        <Badge :tone="serialStatusTone(work.serialStatus)" variant="soft" size="sm">
                            {{ work.serialLabel }}
                        </Badge>
                    </div>

                    <span class="ns-row-date tabular-nums select-none">{{ work.updatedAt }}</span>

                    <div class="ns-row-action">
                        <Button
                            variant="secondary"
                            size="sm"
                            @click="emit('open-reader', {workId: work.id, chapterId: firstReadableChapterId(work)})"
                        >
                            阅读
                        </Button>
                    </div>
                </article>
            </template>
        </div>

        <EmptyState
            v-else
            icon-class="i-lucide-bookmark"
            title="书架里还没有作品"
            data-shell-me-empty="shelf"
        >
            <template #action>
                <Button variant="secondary" size="md" @click="emit('browse-home')">浏览书库</Button>
            </template>
        </EmptyState>
    </NovelsShellSectionCard>

    <!-- 阅读历史 -->
    <NovelsShellSectionCard
        v-else-if="props.section === 'history'"
        id="history"
        title="阅读历史"
        :status-text="props.historyStatus"
        status-tone="neutral"
    >
        <template #header-extra>
            <span class="ns-me-list-count tabular-nums select-none">{{ visibleHistory.length }} 条</span>
            <Button
                v-if="visibleHistory.length > 0"
                variant="ghost"
                size="sm"
                data-shell-action="clear-history"
                @click="emit('clear-history')"
            >
                清空
            </Button>
        </template>

        <div v-if="visibleHistory.length > 0" class="ns-me-list" data-shell-me-list="history">
            <template v-for="(item, index) in visibleHistory" :key="item.id">
                <Separator v-if="index > 0" />
                <article class="ns-history-row" data-shell-list-item="history">
                    <div class="ns-mini-cover select-none" aria-hidden="true">
                        <span class="ns-mini-cover__title">{{ coverShortTitle(item.workTitle) }}</span>
                        <span class="ns-mini-cover__rule" />
                        <span class="ns-mini-cover__author">{{ authorOfWork(item.workId) }}</span>
                    </div>

                    <div class="ns-row-main">
                        <div class="ns-row-title-line">
                            <Button
                                variant="ghost"
                                size="sm"
                                class="ns-row-title-btn"
                                @click="emit('open-work', item.workId)"
                            >
                                <span class="ns-row-title-text">{{ item.workTitle }}</span>
                            </Button>
                        </div>
                        <span class="ns-row-sub select-none">{{ item.chapterTitle }}</span>
                    </div>

                    <div class="ns-history-progress select-none">
                        <div class="ns-history-progress__head tabular-nums">
                            <span class="ns-history-progress__pct">{{ item.progress }}%</span>
                            <span class="ns-history-progress__tag" :class="{'is-done': item.progress >= 100}">
                                {{ item.progress >= 100 ? "已读完" : "在读" }}
                            </span>
                        </div>
                        <Progress
                            :model-value="item.progress"
                            :max="100"
                            size="sm"
                            :tone="item.progress >= 100 ? 'success' : 'accent'"
                        />
                    </div>

                    <span class="ns-row-date tabular-nums select-none">{{ item.readAt }}</span>

                    <div class="ns-row-action">
                        <Button
                            variant="secondary"
                            size="sm"
                            @click="emit('open-reader', {workId: item.workId, chapterId: item.chapterId})"
                        >
                            继续阅读
                        </Button>
                    </div>
                </article>
            </template>
        </div>

        <EmptyState
            v-else
            icon-class="i-lucide-history"
            title="还没有阅读记录"
            data-shell-me-empty="history"
        >
            <template #action>
                <Button variant="secondary" size="md" @click="emit('browse-home')">浏览书库</Button>
            </template>
        </EmptyState>
    </NovelsShellSectionCard>

    <!-- 我的评论 -->
    <NovelsShellSectionCard v-else id="comments" title="我的评论">
        <template #header-extra>
            <span class="ns-me-list-count tabular-nums select-none">{{ visibleComments.length }} 条</span>
        </template>

        <div v-if="visibleComments.length > 0" class="ns-me-list" data-shell-me-list="comments">
            <template v-for="(item, index) in visibleComments" :key="item.id">
                <Separator v-if="index > 0" />
                <article class="ns-comment-item" data-shell-list-item="comments">
                    <div class="ns-comment-item__head">
                        <div class="ns-comment-item__target">
                            <Button
                                variant="ghost"
                                size="sm"
                                class="ns-row-title-btn"
                                @click="emit('open-work', item.workId)"
                            >
                                <span class="ns-row-title-text">{{ item.workTitle }}</span>
                            </Button>
                            <span class="ns-comment-item__chapter select-none">{{ item.chapterTitle }}</span>
                        </div>
                        <span class="ns-row-date tabular-nums select-none">{{ item.createdAt }}</span>
                        <div class="ns-row-action">
                            <Button
                                variant="ghost"
                                size="sm"
                                @click="emit('open-reader', {workId: item.workId, chapterId: item.chapterId})"
                            >
                                查看章节
                            </Button>
                        </div>
                    </div>

                    <div class="ns-comment-item__quote">
                        <span class="i-lucide-quote ns-comment-item__quote-icon select-none" aria-hidden="true" />
                        <span class="ns-comment-item__quote-text select-text">
                            {{ item.quote || "章节评论" }}
                        </span>
                    </div>

                    <p class="ns-comment-item__body select-text">{{ item.excerpt }}</p>
                </article>
            </template>
        </div>

        <EmptyState
            v-else
            icon-class="i-lucide-message-square"
            title="还没有发表过评论"
            data-shell-me-empty="comments"
        >
            <template #action>
                <Button variant="secondary" size="md" @click="emit('browse-home')">浏览书库</Button>
            </template>
        </EmptyState>
    </NovelsShellSectionCard>
</template>

<style scoped>
.ns-me-list-count {
    color: var(--text-muted);
    font-size: var(--text-xs);
    line-height: var(--leading-ui);
}

.ns-me-list {
    display: flex;
    flex-direction: column;
}

/* ---- 素纸小文字封面（与首页 NovelsShellBookCard 同源，无字面颜色、无贴色条） ---- */

.ns-mini-cover {
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    width: 40px;
    height: 56px;
    padding: 5px 4px;
    border: var(--border-w) solid var(--divider);
    border-radius: var(--radius-control);
    background-color: var(--bg-main);
    color: var(--text-main);
    font-family: var(--font-display);
}

.ns-mini-cover__title {
    display: -webkit-box;
    overflow: hidden;
    font-size: var(--text-2xs);
    font-weight: var(--weight-strong);
    line-height: 1.15;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
}

.ns-mini-cover__rule {
    width: 10px;
    height: var(--border-w);
    background-color: var(--border-strong);
}

.ns-mini-cover__author {
    overflow: hidden;
    color: var(--text-muted);
    font-family: var(--font-ui);
    font-size: var(--text-2xs);
    line-height: 1;
    text-overflow: ellipsis;
    white-space: nowrap;
    transform-origin: left bottom;
    transform: scale(0.82);
}

/* ---- 共用列表列排版 ---- */

.ns-row-main {
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: var(--space-1);
    min-width: 0;
}

.ns-row-title-line {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    min-width: 0;
}

.ns-row-title-btn {
    flex: 0 1 auto;
    max-width: 100%;
    min-width: 0;
    height: 24px;
    padding-inline: var(--space-2);
    margin-left: calc(var(--space-2) * -1);
    font-family: var(--font-display);
    font-weight: var(--weight-strong);
    justify-content: flex-start;
}

.ns-row-title-text {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

/* 同行两段文字：作者名 / 章节名先收完，不挤占书名。 */
.ns-row-author,
.ns-comment-item__chapter {
    flex: 1 1 0;
    min-width: 0;
    overflow: hidden;
    color: var(--text-muted);
    font-size: var(--text-xs);
    line-height: var(--leading-ui);
    text-overflow: ellipsis;
    white-space: nowrap;
}

.ns-row-sub {
    overflow: hidden;
    color: var(--text-muted);
    font-size: var(--text-xs);
    line-height: var(--leading-ui);
    text-overflow: ellipsis;
    white-space: nowrap;
}

.ns-row-date {
    color: var(--text-muted);
    font-size: var(--text-xs);
    line-height: var(--leading-ui);
    text-align: right;
    white-space: nowrap;
}

.ns-row-action {
    display: flex;
    justify-content: flex-end;
}

/* ---- 书架行（等高 76px，同列对齐） ---- */

.ns-shelf-row {
    display: grid;
    grid-template-columns: 40px minmax(0, 1fr) 64px 76px 60px;
    align-items: center;
    gap: var(--space-5);
    height: 76px;
}

.ns-shelf-row__badge {
    display: flex;
    justify-content: flex-start;
}

/* ---- 阅读历史行（同书架等高 76px，左封面列对齐） ---- */

.ns-history-row {
    display: grid;
    grid-template-columns: 40px minmax(0, 1fr) 96px 72px 84px;
    align-items: center;
    gap: var(--space-5);
    height: 76px;
}

.ns-history-progress {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    min-width: 0;
}

.ns-history-progress__head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--space-1);
    font-size: var(--text-2xs);
    line-height: 1.2;
}

.ns-history-progress__pct {
    color: var(--text-main);
    font-weight: var(--weight-medium);
}

.ns-history-progress__tag {
    color: var(--text-muted);
}

.ns-history-progress__tag.is-done {
    color: var(--status-success);
}

/* ---- 我的评论行（定高头 + 定高原文引文 + 最多两行评论正文） ---- */

.ns-comment-item {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    padding-block: var(--space-5);
}

.ns-comment-item__head {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 76px 76px;
    align-items: center;
    gap: var(--space-4);
    height: var(--control-h-sm);
}

.ns-comment-item__target {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    min-width: 0;
}

.ns-comment-item__quote {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    height: 32px;
    padding: 0 var(--space-4);
    border: var(--border-w) solid var(--divider);
    border-radius: var(--radius-control);
    background-color: var(--bg-main);
    min-width: 0;
}

.ns-comment-item__quote-icon {
    flex: none;
    width: 12px;
    height: 12px;
    color: var(--text-muted);
}

.ns-comment-item__quote-text {
    overflow: hidden;
    color: var(--text-secondary);
    font-family: var(--font-display);
    font-size: var(--text-xs);
    line-height: var(--leading-ui);
    text-overflow: ellipsis;
    white-space: nowrap;
}

.ns-comment-item__body {
    display: -webkit-box;
    margin: 0;
    overflow: hidden;
    color: var(--text-main);
    font-size: var(--text-sm);
    line-height: var(--leading-ui);
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
}

/* ---- 窄容器响应式（按卡片宽度，仍保持同列表严格等高） ---- */

@container (max-width: 500px) {
    .ns-shelf-row {
        grid-template-columns: 40px minmax(0, 1fr) auto;
        gap: var(--space-4);
        height: 76px;
    }

    .ns-shelf-row__badge,
    .ns-shelf-row .ns-row-date {
        display: none;
    }

    .ns-history-row {
        grid-template-columns: 40px minmax(0, 1fr) auto;
        grid-template-rows: auto auto;
        gap: var(--space-2) var(--space-4);
        height: 88px;
        padding-block: var(--space-3);
    }

    .ns-history-row .ns-mini-cover {
        grid-row: 1 / 3;
    }

    .ns-history-row .ns-row-action {
        grid-column: 3;
        grid-row: 1 / 3;
    }

    .ns-history-progress {
        grid-column: 2;
        grid-row: 2;
        gap: var(--space-1);
    }

    .ns-history-row .ns-row-date {
        display: none;
    }

    .ns-comment-item__head {
        grid-template-columns: minmax(0, 1fr) auto;
        gap: var(--space-3);
    }

    .ns-comment-item__head .ns-row-date {
        display: none;
    }
}
</style>
