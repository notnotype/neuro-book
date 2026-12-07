<script setup lang="ts">
import {Badge, Button, EmptyState, Tabs} from "@notnotype/nb-ui/components";
import type {TabsItem} from "@notnotype/nb-ui/components";
import {
    novelsPagePath,
    type CommentThreadItem,
    type TocChapterItem,
    type TocResponse,
    type WorkDetail,
} from "@notnotype/nb-site-novels-contract/constants";
import {computed, onBeforeUnmount, onMounted, ref, watch} from "vue";
import {useRoute, useRouter} from "vue-router";

import {useAppContext} from "../app-context";
import AppShell from "../components/AppShell.vue";
import CommentThreadList from "../components/CommentThreadList.vue";
import WorkCover from "../components/WorkCover.vue";
import {consumePendingCommentDraft, savePendingCommentDraft} from "../host/storage";
import {useNovelsText} from "../text";

const ctx = useAppContext();
const t = useNovelsText();
const route = useRoute();
const router = useRouter();

const workId = computed(() => String(route.params.workId ?? ""));
const work = ref<WorkDetail | null>(null);
const toc = ref<TocResponse | null>(null);
const loading = ref(true);
const errorMsg = ref("");

const activeTab = ref<string>("toc");
const collapsedVolumes = ref<Record<string, boolean>>({});

const comments = ref<CommentThreadItem[]>([]);
const commentsTotal = ref(0);
const commentsCursor = ref<string | null>(null);
const commentsLoading = ref(false);
const commentsLoadingMore = ref(false);
const commentDraft = ref("");
const commentSubmitting = ref(false);
const commentStatus = ref("");
const commentStatusTone = ref<"neutral" | "error">("neutral");

let seq = 0;
let controller: AbortController | null = null;

const isAuthor = computed(() => ctx.user.value !== null && work.value !== null && ctx.user.value.id === work.value.author.id);

const ungroupedChapters = computed<TocChapterItem[]>(() =>
    (toc.value?.chapters ?? []).filter((c) => c.volumeId === null && c.status === "published"),
);

function chaptersForVolume(volumeId: string): TocChapterItem[] {
    return (toc.value?.chapters ?? []).filter((c) => c.volumeId === volumeId && c.status === "published");
}

const publishedChapters = computed<TocChapterItem[]>(() =>
    (toc.value?.chapters ?? []).filter((c) => c.status === "published"),
);

const firstReadableChapter = computed(() => publishedChapters.value[0] ?? null);

const tabs = computed<TabsItem[]>(() => [
    {value: "toc", label: t("work.tabToc")},
    {value: "comments", label: t("work.tabComments", {count: commentsTotal.value})},
]);

async function loadWork(): Promise<void> {
    if (controller) controller.abort();
    const ac = new AbortController();
    controller = ac;
    const mySeq = ++seq;
    loading.value = true;
    errorMsg.value = "";

    const [workRes, tocRes, commentsRes] = await Promise.all([
        ctx.api.getWork(workId.value, ac.signal),
        ctx.api.getWorkToc(workId.value, false, ac.signal),
        ctx.api.listWorkComments(workId.value, undefined, ac.signal),
    ]);

    if (mySeq !== seq) return;
    loading.value = false;

    if (!workRes.ok) {
        work.value = null;
        errorMsg.value = ctx.formatFailure(workRes.failure);
        return;
    }
    work.value = workRes.value;
    if (tocRes.ok) toc.value = tocRes.value;
    if (commentsRes.ok) {
        comments.value = [...commentsRes.value.items];
        commentsTotal.value = commentsRes.value.total;
        commentsCursor.value = commentsRes.value.nextCursor;
    }

    const restored = consumePendingCommentDraft(ctx.sessionStorage, `work:${workId.value}`);
    if (restored !== null) {
        commentDraft.value = restored;
        activeTab.value = "comments";
    }
}

async function reloadComments(append = false): Promise<void> {
    if (append) commentsLoadingMore.value = true;
    else commentsLoading.value = true;
    const res = await ctx.api.listWorkComments(workId.value, append ? (commentsCursor.value ?? undefined) : undefined);
    commentsLoading.value = false;
    commentsLoadingMore.value = false;
    if (!res.ok) return;
    commentsTotal.value = res.value.total;
    commentsCursor.value = res.value.nextCursor;
    comments.value = append ? [...comments.value, ...res.value.items] : [...res.value.items];
}

async function submitWorkComment(): Promise<void> {
    if (commentDraft.value.trim() === "") return;
    commentSubmitting.value = true;
    commentStatus.value = "";
    const res = await ctx.api.postWorkComment(workId.value, {body: commentDraft.value.trim()});
    commentSubmitting.value = false;
    if (!res.ok) {
        commentStatus.value = ctx.formatFailure(res.failure);
        commentStatusTone.value = "error";
        return;
    }
    commentDraft.value = "";
    commentStatus.value = "评论已发布";
    commentStatusTone.value = "neutral";
    await reloadComments(false);
}

async function submitWorkReply(payload: {parentId: string; replyToCommentId?: string; body: string; onSuccess: () => void}): Promise<void> {
    const res = await ctx.api.postWorkComment(workId.value, {
        body: payload.body,
        parentId: payload.parentId,
        replyToCommentId: payload.replyToCommentId ?? null,
    });
    if (!res.ok) {
        commentStatus.value = ctx.formatFailure(res.failure);
        commentStatusTone.value = "error";
        return;
    }
    payload.onSuccess();
    await reloadComments(false);
}

async function handleDeleteComment(commentId: string): Promise<void> {
    const res = await ctx.api.deleteComment(commentId);
    if (res.ok) await reloadComments(false);
    else {
        commentStatus.value = ctx.formatFailure(res.failure);
        commentStatusTone.value = "error";
    }
}

async function handleTogglePin(payload: {commentId: string; pinned: boolean}): Promise<void> {
    const res = payload.pinned ? await ctx.api.unpinComment(payload.commentId) : await ctx.api.pinComment(payload.commentId);
    if (res.ok) await reloadComments(false);
    else {
        commentStatus.value = ctx.formatFailure(res.failure);
        commentStatusTone.value = "error";
    }
}

async function handleHideComment(commentId: string): Promise<void> {
    const res = await ctx.api.hideComment(commentId);
    if (res.ok) await reloadComments(false);
    else {
        commentStatus.value = ctx.formatFailure(res.failure);
        commentStatusTone.value = "error";
    }
}
async function handleAdminRemove(commentId: string): Promise<void> {
    const res = await ctx.api.adminRemoveComment(commentId, {reason: "作品页行内治理下架"});
    if (res.ok) await reloadComments(false);
}

function handleLoginWithDraft(draft: string): void {
    savePendingCommentDraft(ctx.sessionStorage, `work:${workId.value}`, draft);
    ctx.navigateExternal(ctx.loginUrl(route.fullPath));
}

function toggleVolume(volumeId: string): void {
    collapsedVolumes.value = {...collapsedVolumes.value, [volumeId]: !collapsedVolumes.value[volumeId]};
}

watch(workId, () => {
    void loadWork();
});

onMounted(() => {
    void loadWork();
});

onBeforeUnmount(() => {
    if (controller) controller.abort();
});
</script>

<template>
    <AppShell>
        <section class="work-page">
            <!-- 固定 36px 导航轨 -->
            <div class="work-rail">
                <RouterLink to="/" class="work-rail__back">← {{ t("brand.library") }}</RouterLink>
                <span v-if="work?.visibility === 'unlisted'" class="work-rail__hint">
                    {{ t("work.unlistedBanner") }}
                </span>
            </div>

            <p v-if="loading" class="work-state">{{ t("common.loading") }}</p>

            <EmptyState
                v-else-if="errorMsg || !work"
                :title="errorMsg || t('errors.not_found')"
                description="该作品可能未公开、已删除或分享链接已重置。"
            >
                <template #action>
                    <Button variant="primary" size="sm" @click="router.push('/')">{{ t("brand.library") }}</Button>
                </template>
            </EmptyState>

            <template v-else>
                <header class="work-hero">
                    <WorkCover
                        :title="work.title"
                        :author-name="work.author.displayName"
                        :cover-url="work.coverUrl"
                        :theme-color="work.themeColor"
                        size="lg"
                    />
                    <div class="work-hero__info">
                        <div class="work-hero__title-row">
                            <h1 class="work-hero__title">{{ work.title }}</h1>
                            <Badge :tone="work.aiDisclosure === 'human' ? 'neutral' : 'accent'" size="sm">
                                {{ t(`aiDisclosure.${work.aiDisclosure}` as const) }}
                            </Badge>
                            <Badge v-if="work.visibility !== 'public'" tone="warning" size="sm">
                                {{ t(`visibility.${work.visibility}` as const) }}
                            </Badge>
                        </div>

                        <p v-if="work.subtitle" class="work-hero__subtitle">{{ work.subtitle }}</p>

                        <div class="work-hero__meta">
                            <span>{{ work.author.displayName }}</span>
                            <span>·</span>
                            <span>{{ t(`serialStatus.${work.serialStatus}` as const) }}</span>
                            <span>·</span>
                            <span class="tabular-nums">{{ t("common.wordsUnit", {count: work.wordCount}) }}</span>
                            <span>·</span>
                            <span class="tabular-nums">{{ t("common.chaptersUnit", {count: work.publishedChapterCount}) }}</span>
                        </div>

                        <p class="work-hero__synopsis">{{ work.synopsis || t("work.synopsisEmpty") }}</p>

                        <div v-if="work.tags.length > 0" class="work-hero__tags">
                            <Badge v-for="tag in work.tags" :key="tag" tone="neutral" size="sm">#{{ tag }}</Badge>
                        </div>

                        <div class="work-hero__actions">
                            <Button
                                v-if="firstReadableChapter"
                                variant="primary"
                                data-work-start-reading
                                @click="router.push(novelsPagePath.chapter(work.id, firstReadableChapter.id))"
                            >
                                {{ t("work.startReading") }}
                            </Button>
                            <Button
                                v-if="isAuthor"
                                variant="secondary"
                                @click="router.push(`/studio/works/${encodeURIComponent(work.id)}`)"
                            >
                                {{ t("work.enterStudio") }}
                            </Button>
                        </div>
                    </div>
                </header>

                <div class="work-tabs">
                    <Tabs v-model="activeTab" :items="tabs" />
                </div>

                <!-- 目录 Tab（默认，按卷折叠） -->
                <div v-if="activeTab === 'toc'" class="work-toc">
                    <EmptyState
                        v-if="publishedChapters.length === 0"
                        :title="t('work.noChapters')"
                    />
                    <template v-else-if="toc">
                        <div v-if="ungroupedChapters.length > 0" class="toc-volume">
                            <div class="toc-volume__header">
                                <span class="toc-volume__title">{{ t("work.ungroupedVolume") }}</span>
                                <span class="toc-volume__count tabular-nums">{{ ungroupedChapters.length }} 章</span>
                            </div>
                            <ul class="toc-chapters">
                                <li v-for="ch in ungroupedChapters" :key="ch.id">
                                    <RouterLink :to="novelsPagePath.chapter(work.id, ch.id)" class="toc-chapter-link">
                                        <span class="toc-chapter-link__title">{{ ch.title }}</span>
                                        <span class="toc-chapter-link__meta tabular-nums">{{ ch.wordCount }} 字</span>
                                    </RouterLink>
                                </li>
                            </ul>
                        </div>

                        <div v-for="vol in toc.volumes" :key="vol.id" class="toc-volume">
                            <button
                                type="button"
                                class="toc-volume__header toc-volume__toggle"
                                :aria-expanded="!collapsedVolumes[vol.id]"
                                @click="toggleVolume(vol.id)"
                            >
                                <span class="toc-volume__title">
                                    {{ collapsedVolumes[vol.id] ? "▸" : "▾" }} {{ vol.title }}
                                </span>
                                <span class="toc-volume__count tabular-nums">{{ chaptersForVolume(vol.id).length }} 章</span>
                            </button>
                            <ul v-if="!collapsedVolumes[vol.id]" class="toc-chapters">
                                <li v-for="ch in chaptersForVolume(vol.id)" :key="ch.id">
                                    <RouterLink :to="novelsPagePath.chapter(work.id, ch.id)" class="toc-chapter-link">
                                        <span class="toc-chapter-link__title">{{ ch.title }}</span>
                                        <span class="toc-chapter-link__meta tabular-nums">{{ ch.wordCount }} 字</span>
                                    </RouterLink>
                                </li>
                            </ul>
                        </div>
                    </template>
                </div>

                <!-- 作品评论 Tab -->
                <div v-else class="work-comments">
                    <CommentThreadList
                        v-model:draft-value="commentDraft"
                        :threads="comments"
                        :total="commentsTotal"
                        :next-cursor="commentsCursor"
                        :loading="commentsLoading"
                        :loading-more="commentsLoadingMore"
                        :comments-enabled="work.commentsEnabled"
                        :work-author-id="work.author.id"
                        :submitting="commentSubmitting"
                        :status-message="commentStatus"
                        :status-tone="commentStatusTone"
                        @submit-thread="submitWorkComment"
                        @submit-reply="submitWorkReply"
                        @load-more="reloadComments(true)"
                        @delete-comment="handleDeleteComment"
                        @toggle-pin="handleTogglePin"
                        @hide-comment="handleHideComment"
                        @admin-remove="handleAdminRemove"
                        @login-with-draft="handleLoginWithDraft"
                    />
                </div>
            </template>
        </section>
    </AppShell>
</template>

<style scoped>
.work-page {
    max-width: 960px;
    width: 100%;
    margin: 0 auto;
    padding: 12px 20px 40px;
    display: flex;
    flex-direction: column;
    gap: 20px;
}

.work-rail {
    height: 36px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    font-size: var(--text-xs);
    color: var(--text-secondary);
}

.work-rail__back {
    color: var(--text-secondary);
    text-decoration: none;
}

.work-rail__back:hover {
    color: var(--text-main);
}

.work-state {
    color: var(--text-secondary);
}

.work-hero {
    display: flex;
    gap: 24px;
    padding: 20px;
    border: var(--border-w) solid var(--border-color);
    border-radius: var(--radius-card, 8px);
    background: var(--bg-panel);
}

@media (max-width: 640px) {
    .work-hero {
        flex-direction: column;
        align-items: flex-start;
    }
}

.work-hero__info {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 10px;
}

.work-hero__title-row {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
}

.work-hero__title {
    margin: 0;
    font-size: 22px;
    font-weight: 700;
    line-height: 1.3;
}

.work-hero__subtitle {
    margin: 0;
    color: var(--text-secondary);
    font-size: var(--text-sm);
}

.work-hero__meta {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
    font-size: var(--text-xs);
    color: var(--text-secondary);
}

.work-hero__synopsis {
    margin: 0;
    white-space: pre-wrap;
    line-height: 1.7;
    color: var(--text-main);
}

.work-hero__tags {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
}

.work-hero__actions {
    margin-top: 6px;
    display: flex;
    align-items: center;
    gap: 10px;
    flex-wrap: wrap;
}

.toc-volume {
    border: var(--border-w) solid var(--border-color);
    border-radius: var(--radius-control);
    background: var(--bg-panel);
    overflow: hidden;
    margin-bottom: 12px;
}

.toc-volume__header {
    width: 100%;
    padding: 10px 14px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    background: var(--bg-surface, var(--bg-main));
    font-weight: 600;
    font-size: var(--text-sm);
    color: var(--text-main);
}

.toc-volume__toggle {
    border: 0;
    cursor: pointer;
    text-align: left;
}

.toc-volume__count {
    font-weight: 400;
    font-size: var(--text-xs);
    color: var(--text-secondary);
}

.toc-chapters {
    list-style: none;
    margin: 0;
    padding: 0;
}

.toc-chapter-link {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 10px 14px;
    border-top: var(--border-w) solid var(--border-color);
    text-decoration: none;
    color: var(--text-main);
}

.toc-chapter-link:hover {
    background: var(--bg-surface, var(--bg-main));
}

.toc-chapter-link__meta {
    font-size: var(--text-xs);
    color: var(--text-muted);
    flex-shrink: 0;
}

.tabular-nums {
    font-variant-numeric: tabular-nums;
}
</style>
