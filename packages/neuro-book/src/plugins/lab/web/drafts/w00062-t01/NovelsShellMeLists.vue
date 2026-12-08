<script setup lang="ts">
/**
 * 用户中心 `/me/shelf`、`/me/history`、`/me/comments` 统一列表分节（w00062-t01 r4）。
 * - 页标题落在卡片外侧内容列顶部（24px 宋体 500），计数与分节操作在同行右侧；
 * - 三节共享同一组定宽轨道：46px 小封面列（2:3 比例）、伸缩标题列、96px 右对齐等宽时间列、80px 行尾 ghost 动作列；
 * - 状态徽标只给例外（有更新 / 已完结 / 暂停），常态“连载中”写入元数据行；
 * - 评论引文使用楷体（`--font-emphasis`）与次要字色，不套灰框、不加左侧色条；
 * - 填充态纸面零实底按钮，行尾统一使用 `ghost` 按钮。
 */
import {Badge, Button, EmptyState, Progress} from "@notnotype/nb-ui/components";
import {computed} from "vue";

import NovelsShellSectionCard from "./NovelsShellSectionCard.vue";
import {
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
        /** 用于给历史与评论查作品信息。 */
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

function latestChapterLabel(work: SampleWork): string {
    const published = work.chapters.filter((ch) => ch.status === "published");
    const last = published[published.length - 1] ?? work.chapters[work.chapters.length - 1];
    const chapterText = last ? `更新至 ${last.title}` : "暂无已发布章节";
    if (work.serialStatus === "ongoing" && !work.hasUpdate) {
        return `${work.authorName} · 连载中 · ${chapterText}`;
    }
    return `${work.authorName} · ${chapterText}`;
}

function shelfExceptionBadge(work: SampleWork): {label: string; tone: "accent" | "success" | "warning"} | null {
    if (work.hasUpdate) return {label: "有更新", tone: "accent"};
    if (work.serialStatus === "completed") return {label: "已完结", tone: "success"};
    if (work.serialStatus === "hiatus") return {label: "暂停", tone: "warning"};
    return null;
}

function firstReadableChapterId(work: SampleWork): string {
    return work.chapters.find((ch) => ch.status === "published")?.id ?? work.chapters[0]?.id ?? "ch-1";
}

function coverShortTitle(title: string): string {
    return [...title].slice(0, 4).join("");
}

const workMap = computed(() => new Map(props.allWorks.map((work) => [work.id, work])));

function authorOfWork(workId: string): string {
    return workMap.value.get(workId)?.authorName ?? "";
}
</script>

<template>
    <!-- 书架 -->
    <div v-if="props.section === 'shelf'" class="ns-list-page">
        <header class="ns-list-page__head select-none">
            <h1 id="shell-me-shelf-heading" class="ns-list-page__title">书架</h1>
            <div class="ns-list-page__right">
                <span class="ns-list-page__count tabular-nums">{{ visibleShelf.length }} 本</span>
            </div>
        </header>

        <NovelsShellSectionCard
            id="shelf"
            aria-labelledby="shell-me-shelf-heading"
            :padding="visibleShelf.length > 0 ? 'list' : 'default'"
        >
            <div v-if="visibleShelf.length > 0" class="ns-me-list" data-shell-me-list="shelf">
                <article
                    v-for="work in visibleShelf"
                    :key="work.id"
                    class="ns-shelf-row"
                    data-shell-list-item="shelf"
                >
                    <a
                        :href="`/works/${work.id}`"
                        class="ns-mini-cover nb-ui-focus-ring select-none"
                        tabindex="-1"
                        aria-hidden="true"
                        @click.prevent="emit('open-work', work.id)"
                    >
                        <span class="ns-mini-cover__title">{{ coverShortTitle(work.title) }}</span>
                        <span class="ns-mini-cover__rule" />
                    </a>

                    <div class="ns-row-main">
                        <a
                            :href="`/works/${work.id}`"
                            class="ns-row-title-link nb-ui-focus-ring"
                            :data-shell-shelf-work="work.id"
                            @click.prevent="emit('open-work', work.id)"
                        >
                            {{ work.title }}
                        </a>
                        <span class="ns-row-sub select-none">{{ latestChapterLabel(work) }}</span>
                    </div>

                    <div class="ns-shelf-row__badge">
                        <Badge
                            v-if="shelfExceptionBadge(work) !== null"
                            :tone="shelfExceptionBadge(work)!.tone"
                            variant="soft"
                            size="md"
                        >
                            {{ shelfExceptionBadge(work)!.label }}
                        </Badge>
                    </div>

                    <span class="ns-row-date tabular-nums select-none">{{ work.updatedAt }}</span>

                    <div class="ns-row-action">
                        <Button
                            variant="ghost"
                            size="sm"
                            @click="emit('open-reader', {workId: work.id, chapterId: firstReadableChapterId(work)})"
                        >
                            阅读
                        </Button>
                    </div>
                </article>
            </div>

            <EmptyState
                v-else
                icon-class="i-lucide-bookmark"
                title="书架里还没有作品"
                description="在公开书库里收藏喜欢的长篇，更新后会出现在这里。"
                data-shell-me-empty="shelf"
            >
                <template #action>
                    <Button variant="secondary" size="md" @click="emit('browse-home')">浏览书库</Button>
                </template>
            </EmptyState>
        </NovelsShellSectionCard>
    </div>

    <!-- 阅读历史 -->
    <div v-else-if="props.section === 'history'" class="ns-list-page">
        <header class="ns-list-page__head select-none">
            <h1 id="shell-me-history-heading" class="ns-list-page__title">阅读历史</h1>
            <div class="ns-list-page__right">
                <span
                    class="ns-list-page__status"
                    :class="{'is-visible': props.historyStatus !== ''}"
                    role="status"
                    aria-live="polite"
                >
                    {{ props.historyStatus }}
                </span>
                <span class="ns-list-page__count tabular-nums">{{ visibleHistory.length }} 条</span>
                <Button
                    v-if="visibleHistory.length > 0"
                    variant="ghost"
                    size="sm"
                    class="ns-list-page__head-btn"
                    data-shell-action="clear-history"
                    @click="emit('clear-history')"
                >
                    清空
                </Button>
            </div>
        </header>

        <NovelsShellSectionCard
            id="history"
            aria-labelledby="shell-me-history-heading"
            :padding="visibleHistory.length > 0 ? 'list' : 'default'"
        >
            <div v-if="visibleHistory.length > 0" class="ns-me-list" data-shell-me-list="history">
                <article
                    v-for="item in visibleHistory"
                    :key="item.id"
                    class="ns-history-row"
                    data-shell-list-item="history"
                >
                    <a
                        :href="`/works/${item.workId}`"
                        class="ns-mini-cover nb-ui-focus-ring select-none"
                        tabindex="-1"
                        aria-hidden="true"
                        @click.prevent="emit('open-work', item.workId)"
                    >
                        <span class="ns-mini-cover__title">{{ coverShortTitle(item.workTitle) }}</span>
                        <span class="ns-mini-cover__rule" />
                    </a>

                    <div class="ns-row-main">
                        <a
                            :href="`/works/${item.workId}`"
                            class="ns-row-title-link nb-ui-focus-ring"
                            @click.prevent="emit('open-work', item.workId)"
                        >
                            {{ item.workTitle }}
                        </a>
                        <span class="ns-row-sub select-none">
                            {{ authorOfWork(item.workId) ? `${authorOfWork(item.workId)} · ` : "" }}{{ item.chapterTitle }}
                        </span>
                    </div>

                    <div class="ns-history-progress select-none">
                        <div class="ns-history-progress__head tabular-nums">
                            <span class="ns-history-progress__pct">{{ item.progress }}%</span>
                            <span v-if="item.progress >= 100" class="ns-history-progress__done">已读完</span>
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
                            variant="ghost"
                            size="sm"
                            @click="emit('open-reader', {workId: item.workId, chapterId: item.chapterId})"
                        >
                            继续阅读
                        </Button>
                    </div>
                </article>
            </div>

            <EmptyState
                v-else
                icon-class="i-lucide-history"
                title="还没有阅读记录"
                description="读过的章节与进度会自动留在这里。"
                data-shell-me-empty="history"
            >
                <template #action>
                    <Button variant="secondary" size="md" @click="emit('browse-home')">浏览书库</Button>
                </template>
            </EmptyState>
        </NovelsShellSectionCard>
    </div>

    <!-- 我的评论 -->
    <div v-else class="ns-list-page">
        <header class="ns-list-page__head select-none">
            <h1 id="shell-me-comments-heading" class="ns-list-page__title">我的评论</h1>
            <div class="ns-list-page__right">
                <span class="ns-list-page__count tabular-nums">{{ visibleComments.length }} 条</span>
            </div>
        </header>

        <NovelsShellSectionCard
            id="comments"
            aria-labelledby="shell-me-comments-heading"
            :padding="visibleComments.length > 0 ? 'list' : 'default'"
        >
            <div v-if="visibleComments.length > 0" class="ns-me-list" data-shell-me-list="comments">
                <article
                    v-for="item in visibleComments"
                    :key="item.id"
                    class="ns-comment-row"
                    data-shell-list-item="comments"
                >
                    <a
                        :href="`/works/${item.workId}`"
                        class="ns-mini-cover ns-comment-row__cover nb-ui-focus-ring select-none"
                        tabindex="-1"
                        aria-hidden="true"
                        @click.prevent="emit('open-work', item.workId)"
                    >
                        <span class="ns-mini-cover__title">{{ coverShortTitle(item.workTitle) }}</span>
                        <span class="ns-mini-cover__rule" />
                    </a>

                    <div class="ns-comment-row__body-col">
                        <div class="ns-comment-row__target">
                            <a
                                :href="`/works/${item.workId}`"
                                class="ns-row-title-link nb-ui-focus-ring"
                                @click.prevent="emit('open-work', item.workId)"
                            >
                                {{ item.workTitle }}
                            </a>
                            <span class="ns-comment-row__chapter select-none">{{ item.chapterTitle }}</span>
                        </div>

                        <p v-if="item.quote" class="ns-comment-row__quote select-text">
                            「{{ item.quote }}」
                        </p>

                        <p class="ns-comment-row__excerpt select-text">{{ item.excerpt }}</p>
                    </div>

                    <span class="ns-row-date ns-comment-row__date tabular-nums select-none">{{ item.createdAt }}</span>

                    <div class="ns-row-action ns-comment-row__action">
                        <Button
                            variant="ghost"
                            size="sm"
                            @click="emit('open-reader', {workId: item.workId, chapterId: item.chapterId})"
                        >
                            查看章节
                        </Button>
                    </div>
                </article>
            </div>

            <EmptyState
                v-else
                icon-class="i-lucide-message-square"
                title="还没有发表过评论"
                description="阅读时留下的章节想法与摘句评论会汇总在这里。"
                data-shell-me-empty="comments"
            >
                <template #action>
                    <Button variant="secondary" size="md" @click="emit('browse-home')">浏览书库</Button>
                </template>
            </EmptyState>
        </NovelsShellSectionCard>
    </div>
</template>

<style scoped>
.ns-list-page {
    display: flex;
    flex-direction: column;
    gap: 20px;
}

.ns-list-page__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    min-height: var(--control-h-md);
}

.ns-list-page__title {
    margin: 0;
    color: var(--text-main);
    font-family: var(--font-display);
    font-size: calc(var(--text-xl) * 1.2);
    font-weight: var(--weight-medium);
    line-height: var(--leading-tight);
}

.ns-list-page__right {
    display: flex;
    align-items: center;
    gap: 12px;
}

.ns-list-page__status {
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    line-height: var(--leading-ui);
    opacity: 0;
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.ns-list-page__status.is-visible {
    opacity: 1;
}

.ns-list-page__count {
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    line-height: var(--leading-ui);
}

.ns-list-page__head-btn {
    margin-right: -10px;
}

.ns-me-list {
    display: flex;
    flex-direction: column;
}

/* ---- 素纸小封面（46×69，严格 2:3 比例，与首页护封同源：带书脊压痕与墨线，无 11px 缩字） ---- */

.ns-mini-cover {
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    width: 46px;
    height: 69px;
    padding: 7px 6px 8px 8px;
    border-radius: 3px var(--radius-control) var(--radius-control) 3px;
    background-color: var(--bg-sidebar);
    box-shadow:
        inset 3px 0 0 color-mix(in srgb, var(--text-main) 7%, transparent),
        inset 0 0 0 1px var(--divider),
        0 1px 2px color-mix(in srgb, var(--shadow-color) 8%, transparent);
    color: var(--text-main);
    font-family: var(--font-display);
    text-decoration: none;
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.ns-mini-cover:hover {
    background-color: var(--bg-hover);
}

.ns-mini-cover__title {
    display: -webkit-box;
    overflow: hidden;
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    line-height: 1.28;
    letter-spacing: 0.02em;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow-wrap: anywhere;
}

.ns-mini-cover__rule {
    width: 14px;
    height: var(--border-w);
    background-color: var(--page-rule);
}

/* ---- 共用列表列排版 ---- */

.ns-row-main {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    justify-content: center;
    gap: 5px;
    min-width: 0;
}

.ns-row-title-link {
    max-width: 100%;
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

.ns-row-title-link:hover {
    color: var(--accent-text);
}

.ns-row-sub {
    max-width: 100%;
    overflow: hidden;
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    line-height: var(--leading-ui);
    text-overflow: ellipsis;
    white-space: nowrap;
}

.ns-row-date {
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    line-height: var(--leading-ui);
    text-align: right;
    white-space: nowrap;
}

.ns-row-action {
    display: flex;
    justify-content: flex-end;
    margin-right: -10px;
}

/* ---- 书架行（等高 100px，状态列仅例外出现徽标） ---- */

.ns-shelf-row {
    display: grid;
    grid-template-columns: 46px minmax(0, 1fr) 76px 96px 80px;
    align-items: center;
    gap: 20px;
    height: 100px;
}

.ns-shelf-row + .ns-shelf-row,
.ns-history-row + .ns-history-row,
.ns-comment-row + .ns-comment-row {
    border-top: var(--border-w) solid var(--divider);
}

.ns-shelf-row__badge {
    display: flex;
    justify-content: flex-start;
    align-items: center;
}

/* ---- 阅读历史行（同书架等高 100px，左封面/标题/时间/动作列同轴） ---- */

.ns-history-row {
    display: grid;
    grid-template-columns: 46px minmax(0, 1fr) 116px 96px 80px;
    align-items: center;
    gap: 20px;
    height: 100px;
}

.ns-history-progress {
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-width: 0;
}

.ns-history-progress__head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 6px;
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    line-height: 1.25;
}

.ns-history-progress__pct {
    color: var(--text-secondary);
}

.ns-history-progress__done {
    color: var(--status-success);
}

/* ---- 我的评论行（共用 46px 封面 / 伸缩正文 / 96px 时间 / 80px 动作列；楷体引文无框无色条） ---- */

.ns-comment-row {
    display: grid;
    grid-template-columns: 46px minmax(0, 1fr) 96px 80px;
    align-items: start;
    gap: 20px;
    padding-block: 22px;
}

.ns-comment-row__cover {
    margin-top: 2px;
}

.ns-comment-row__body-col {
    display: flex;
    flex-direction: column;
    gap: 8px;
    min-width: 0;
}

.ns-comment-row__target {
    display: flex;
    flex-wrap: nowrap;
    align-items: baseline;
    gap: 10px;
    min-width: 0;
}

.ns-comment-row__chapter {
    flex: 1 1 0;
    min-width: 0;
    overflow: hidden;
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    line-height: var(--leading-ui);
    text-overflow: ellipsis;
    white-space: nowrap;
}

.ns-comment-row__quote {
    margin: 0;
    color: var(--text-secondary);
    font-family: var(--font-emphasis);
    font-size: var(--text-sm);
    font-weight: var(--weight-normal);
    line-height: var(--leading-ui);
    overflow-wrap: anywhere;
}

.ns-comment-row__excerpt {
    display: -webkit-box;
    margin: 0;
    overflow: hidden;
    color: var(--text-main);
    font-family: var(--font-ui);
    font-size: var(--text-sm);
    font-weight: var(--weight-normal);
    line-height: var(--leading-ui);
    -webkit-line-clamp: 3;
    -webkit-box-orient: vertical;
}

.ns-comment-row__date {
    padding-top: 4px;
}

.ns-comment-row__action {
    margin-top: -3px;
}

/* ---- 窄容器响应式（按卡片宽度） ---- */

@container (max-width: 580px) {
    .ns-shelf-row {
        grid-template-columns: 46px minmax(0, 1fr) auto;
        gap: 14px;
        height: 96px;
    }

    .ns-shelf-row__badge,
    .ns-shelf-row .ns-row-date {
        display: none;
    }

    .ns-history-row {
        grid-template-columns: 46px minmax(0, 1fr) auto;
        grid-template-rows: auto auto;
        gap: 6px 14px;
        height: auto;
        min-height: 96px;
        padding-block: 14px;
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
        gap: 4px;
    }

    .ns-history-row .ns-row-date {
        display: none;
    }

    .ns-comment-row {
        grid-template-columns: minmax(0, 1fr) auto;
        gap: 12px;
        padding-block: 18px;
    }

    .ns-comment-row__cover,
    .ns-comment-row__date {
        display: none;
    }
}
</style>
