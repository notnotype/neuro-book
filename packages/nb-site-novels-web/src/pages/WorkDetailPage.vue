<script setup lang="ts">
import {Badge, Button, Collapsible, EmptyState, Tabs} from "@notnotype/nb-ui/components";
import type {BadgeTone, TabsItem} from "@notnotype/nb-ui/components";
import {
    novelsPagePath,
    type AiDisclosure,
    type CommentThreadItem,
    type SerialStatus,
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
import {consumePendingCommentDraft, readReadingPosition, savePendingCommentDraft} from "../host/storage";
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
const reversed = ref(false);
const openVolumes = ref<Record<string, boolean>>({});
const copiedLink = ref(false);
let copyTimer: ReturnType<typeof setTimeout> | null = null;

const comments = ref<CommentThreadItem[]>([]);
const commentsTotal = ref(0);
const commentsCursor = ref<string | null>(null);
const commentsLoading = ref(false);
const commentsLoadingMore = ref(false);
const commentDraft = ref("");
const commentSubmitting = ref(false);
const commentStatus = ref("");
const commentStatusTone = ref<"neutral" | "error">("neutral");
const commentsError = ref("");
const tocError = ref("");
let seq = 0;
let controller: AbortController | null = null;

interface VolumeGroup {
    readonly key: string;
    readonly title: string;
    readonly chapters: readonly TocChapterItem[];
}

const isAuthor = computed(() => ctx.user.value !== null && work.value !== null && ctx.user.value.id === work.value.author.id);

const publishedChapters = computed<TocChapterItem[]>(() =>
    (toc.value?.chapters ?? []).filter((c) => c.status === "published"),
);

const firstReadableChapter = computed(() => publishedChapters.value[0] ?? null);
const latestChapter = computed(() => publishedChapters.value[publishedChapters.value.length - 1] ?? null);
const resumeChapter = computed<TocChapterItem | null>(() => {
    if (!work.value) return null;
    const saved = readReadingPosition(ctx.storage, work.value.id);
    if (!saved) return null;
    return publishedChapters.value.find((c) => c.id === saved.chapterId) ?? null;
});

const canCopyShareLink = computed(() => {
    if (!work.value) return false;
    if (work.value.visibility === "unlisted") {
        return Boolean(work.value.unlistedSharePath);
    }
    return true;
});

const orderedVolumes = computed<VolumeGroup[]>(() => {
    const groups: VolumeGroup[] = [];
    const ungrouped = publishedChapters.value.filter((c) => c.volumeId === null);
    if (ungrouped.length > 0) {
        groups.push({
            key: "__ungrouped__",
            title: t("work.ungroupedVolume"),
            chapters: reversed.value ? [...ungrouped].reverse() : ungrouped,
        });
    }
    for (const vol of toc.value?.volumes ?? []) {
        const chs = publishedChapters.value.filter((c) => c.volumeId === vol.id);
        if (chs.length === 0) continue;
        groups.push({
            key: vol.id,
            title: vol.title,
            chapters: reversed.value ? [...chs].reverse() : chs,
        });
    }
    return reversed.value ? [...groups].reverse() : groups;
});

const allExpanded = computed(() =>
    orderedVolumes.value.length > 0 && orderedVolumes.value.every((g) => openVolumes.value[g.key] !== false),
);

const tabs = computed<TabsItem[]>(() => [
    {value: "toc", label: t("work.tabToc")},
    {value: "comments", label: t("work.tabComments", {count: commentsTotal.value})},
]);

function serialTone(status: SerialStatus): BadgeTone {
    if (status === "ongoing") return "accent";
    if (status === "completed") return "success";
    if (status === "hiatus") return "warning";
    return "neutral";
}

function aiIcon(ai: AiDisclosure): string {
    if (ai === "human") return "i-lucide-feather";
    if (ai === "ai_assisted") return "i-lucide-sparkles";
    return "i-lucide-bot";
}

function formatWordCount(count: number): string {
    if (count >= 10_000) return `${(count / 10_000).toFixed(1)} 万字`;
    return `${count.toLocaleString("zh-CN")} 字`;
}

function setVolumeOpen(key: string, open: boolean): void {
    openVolumes.value = {...openVolumes.value, [key]: open};
}

function toggleAllVolumes(): void {
    const target = !allExpanded.value;
    const next: Record<string, boolean> = {};
    for (const g of orderedVolumes.value) next[g.key] = target;
    openVolumes.value = next;
}

async function copyShareLink(): Promise<void> {
    if (typeof window === "undefined") return;
    const targetUrl =
        work.value?.visibility === "unlisted" && work.value.unlistedSharePath
            ? `${window.location.origin}${work.value.unlistedSharePath}`
            : window.location.href;
    try {
        await navigator.clipboard.writeText(targetUrl);
        copiedLink.value = true;
        if (copyTimer) clearTimeout(copyTimer);
        copyTimer = setTimeout(() => {
            copiedLink.value = false;
        }, 1800);
    } catch {
        // 无剪贴板权限时静默降级
    }
}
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
        if (workRes.failure.kind === "aborted") return;
        work.value = null;
        errorMsg.value = ctx.formatFailure(workRes.failure);
        return;
    }
    work.value = workRes.value;
    if (tocRes.ok) {
        toc.value = tocRes.value;
        tocError.value = "";
    } else if (tocRes.failure.kind !== "aborted") {
        tocError.value = ctx.formatFailure(tocRes.failure);
    }
    if (commentsRes.ok) {
        comments.value = [...commentsRes.value.items];
        commentsTotal.value = commentsRes.value.total;
        commentsCursor.value = commentsRes.value.nextCursor;
        commentsError.value = "";
    } else if (commentsRes.failure.kind !== "aborted") {
        commentsError.value = ctx.formatFailure(commentsRes.failure);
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
    if (!res.ok) {
        commentsError.value = ctx.formatFailure(res.failure);
        return;
    }
    commentsError.value = "";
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
    commentStatus.value = "";
    commentStatusTone.value = "neutral";
    await reloadComments(false);
}

async function submitWorkReply(payload: {
    parentId: string;
    replyToCommentId?: string;
    body: string;
    onSuccess: () => void;
    onSettled?: () => void;
}): Promise<void> {
    try {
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
    } finally {
        payload.onSettled?.();
    }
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
    else {
        commentStatus.value = ctx.formatFailure(res.failure);
        commentStatusTone.value = "error";
    }
}

function handleLoginWithDraft(draft: string): void {
    savePendingCommentDraft(ctx.sessionStorage, `work:${workId.value}`, draft);
    ctx.navigateExternal(ctx.loginUrl(route.fullPath));
}

watch(workId, () => {
    void loadWork();
});

onMounted(() => {
    void loadWork();
});

onBeforeUnmount(() => {
    if (controller) controller.abort();
    if (copyTimer) clearTimeout(copyTimer);
});
</script>

<template>
    <AppShell>
        <section class="nd-main">
            <!-- 固定 36px 顶行导航轨：public 留空、unlisted 原地显示徽标，0px 垂直位移 -->
            <div class="nd-subrail">
                <RouterLink to="/" class="nd-back-link">
                    <span class="i-lucide-arrow-left nd-back-icon" aria-hidden="true" />
                    <span>{{ t("brand.library") }}</span>
                </RouterLink>
                <div class="nd-subrail__slot">
                    <Badge
                        v-if="work?.visibility === 'unlisted'"
                        size="sm"
                        variant="outline"
                        tone="warning"
                        icon-class="i-lucide-link-2"
                        :title="t('work.unlistedBanner')"
                    >
                        仅凭链接可见
                    </Badge>
                    <Badge
                        v-else-if="work && work.visibility !== 'public'"
                        size="sm"
                        variant="outline"
                        :tone="work.visibility === 'removed' ? 'danger' : 'neutral'"
                    >
                        {{ t(`visibility.${work.visibility}` as const) }}
                    </Badge>
                </div>
            </div>

            <div v-if="loading" class="nd-state-panel">
                <span class="nd-loading-text">{{ t("common.loading") }}</span>
            </div>

            <div v-else-if="errorMsg || !work" class="nd-state-panel">
                <EmptyState
                    icon-class="i-lucide-book-x"
                    :title="errorMsg || t('errors.not_found')"
                    description="该作品可能未公开、已删除或分享链接已重置。"
                >
                    <template #action>
                        <Button variant="primary" size="sm" @click="router.push('/')">{{ t("brand.library") }}</Button>
                    </template>
                </EmptyState>
            </div>

            <template v-else>
                <!-- 作品头区（对齐 t05 R1：桌面左封右双行网格，390px 左封右元信息横排 + 下满宽简介动作） -->
                <header class="nd-hero" aria-label="作品信息">
                    <div class="nd-cover-slot">
                        <WorkCover
                            :title="work.title"
                            :author-name="work.author.displayName"
                            :cover-url="work.coverUrl"
                            :theme-color="work.themeColor"
                            size="lg"
                            class="nd-cover"
                        />
                    </div>

                    <div class="nd-head-meta">
                        <div class="nd-title-group">
                            <h1 class="nd-title">{{ work.title }}</h1>
                            <p v-if="work.subtitle" class="nd-subtitle">{{ work.subtitle }}</p>
                        </div>

                        <div class="nd-byline">
                            <span class="nd-author-label">{{ work.author.displayName }}</span>
                            <Badge
                                size="sm"
                                variant="outline"
                                tone="neutral"
                                :icon-class="aiIcon(work.aiDisclosure)"
                            >
                                {{ t(`aiDisclosure.${work.aiDisclosure}` as const) }}
                            </Badge>
                        </div>

                        <div class="nd-stats">
                            <Badge size="sm" variant="soft" :tone="serialTone(work.serialStatus)" dot>
                                {{ t(`serialStatus.${work.serialStatus}` as const) }}
                            </Badge>
                            <span class="nd-stat">{{ work.publishedChapterCount }} 章</span>
                            <span class="nd-dot" aria-hidden="true">·</span>
                            <span class="nd-stat">{{ formatWordCount(work.wordCount) }}</span>
                            <span class="nd-dot" aria-hidden="true">·</span>
                            <span class="nd-stat">{{ work.updatedAt.slice(0, 10) }} 更新</span>
                        </div>
                    </div>

                    <div class="nd-head-body">
                        <p class="nd-synopsis">{{ work.synopsis || t("work.synopsisEmpty") }}</p>

                        <div v-if="work.tags.length > 0" class="nd-tags" aria-label="标签">
                            <RouterLink
                                v-for="tag in work.tags"
                                :key="tag"
                                :to="{path: '/', query: {tag}}"
                                class="nd-tag"
                            >
                                {{ tag }}
                            </RouterLink>
                        </div>

                        <div class="nd-actions">
                            <Button
                                v-if="resumeChapter || firstReadableChapter"
                                variant="primary"
                                size="md"
                                icon-class="i-lucide-book-open"
                                data-work-start-reading
                                @click="router.push(novelsPagePath.chapter(work.id, (resumeChapter ?? firstReadableChapter)!.id))"
                            >
                                {{ resumeChapter ? t("work.continueReading") : t("work.startReading") }}
                            </Button>
                            <Button
                                v-if="canCopyShareLink"
                                variant="secondary"
                                size="md"
                                :icon-class="copiedLink ? 'i-lucide-check' : 'i-lucide-link-2'"
                                @click="copyShareLink"
                            >
                                {{ copiedLink ? "已复制链接" : "复制链接" }}
                            </Button>
                            <Button
                                v-if="isAuthor"
                                variant="ghost"
                                size="md"
                                icon-class="i-lucide-pen-line"
                                @click="router.push(`/studio/works/${encodeURIComponent(work.id)}`)"
                            >
                                {{ t("work.enterStudio") }}
                            </Button>
                        </div>
                    </div>
                </header>

                <!-- 下部内容面板：Tabs 切换目录与作品评论 -->
                <section class="nd-content-panel">
                    <div class="nd-tabs-bar">
                        <Tabs v-model="activeTab" :items="tabs" aria-label="作品目录与评论" />
                    </div>

                    <!-- 目录面板 -->
                    <div v-if="activeTab === 'toc'" class="nd-toc" role="tabpanel">
                        <div v-if="tocError && publishedChapters.length === 0" class="nd-toc-empty">
                            <EmptyState icon-class="i-lucide-circle-alert" title="目录加载失败" :description="tocError">
                                <template #action>
                                    <Button variant="secondary" size="sm" @click="loadWork">
                                        {{ t("common.retry") }}
                                    </Button>
                                </template>
                            </EmptyState>
                        </div>
                        <div v-else-if="publishedChapters.length === 0" class="nd-toc-empty">
                            <EmptyState icon-class="i-lucide-book-open" :title="t('work.noChapters')" />
                        </div>

                        <template v-else>
                            <div class="nd-toc-toolbar">
                                <RouterLink
                                    v-if="latestChapter"
                                    :to="novelsPagePath.chapter(work.id, latestChapter.id)"
                                    class="nd-latest-link"
                                >
                                    <span class="nd-latest-tag">最新</span>
                                    <span class="nd-latest-title">{{ latestChapter.title }}</span>
                                    <span v-if="latestChapter.publishedAt" class="nd-latest-time">
                                        {{ latestChapter.publishedAt.slice(0, 10) }}
                                    </span>
                                </RouterLink>

                                <div class="nd-toc-controls">
                                    <Button
                                        variant="ghost"
                                        size="sm"
                                        :icon-class="reversed ? 'i-lucide-arrow-up-narrow-wide' : 'i-lucide-arrow-down-narrow-wide'"
                                        @click="reversed = !reversed"
                                    >
                                        {{ reversed ? "倒序" : "正序" }}
                                    </Button>
                                    <Button
                                        v-if="orderedVolumes.length >= 2"
                                        variant="ghost"
                                        size="sm"
                                        @click="toggleAllVolumes"
                                    >
                                        {{ allExpanded ? "全部收起" : "全部展开" }}
                                    </Button>
                                </div>
                            </div>

                            <div class="nd-volumes">
                                <div v-for="vol in orderedVolumes" :key="vol.key" class="nd-volume">
                                    <Collapsible
                                        :open="openVolumes[vol.key] !== false"
                                        @update:open="setVolumeOpen(vol.key, $event)"
                                    >
                                        <template #trigger>
                                            <button type="button" class="nd-volume-head">
                                                <span
                                                    class="i-lucide-chevron-right nd-volume-chevron"
                                                    :class="{'is-open': openVolumes[vol.key] !== false}"
                                                    aria-hidden="true"
                                                />
                                                <span class="nd-volume-title">{{ vol.title }}</span>
                                                <span class="nd-volume-meta">共 {{ vol.chapters.length }} 章</span>
                                            </button>
                                        </template>

                                        <div class="nd-chapter-grid">
                                            <RouterLink
                                                v-for="ch in vol.chapters"
                                                :key="ch.id"
                                                :to="novelsPagePath.chapter(work.id, ch.id)"
                                                class="nd-chapter-row"
                                            >
                                                <span class="nd-chapter-left">
                                                    <Badge
                                                        v-if="ch.kind !== 'chapter'"
                                                        size="sm"
                                                        variant="outline"
                                                        tone="neutral"
                                                        class="nd-kind-badge"
                                                    >
                                                        {{ t(`chapterKind.${ch.kind}` as const) }}
                                                    </Badge>
                                                    <span class="nd-chapter-title">{{ ch.title }}</span>
                                                </span>
                                                <span class="nd-chapter-right">
                                                    <span class="nd-chapter-words">{{ ch.wordCount.toLocaleString("zh-CN") }} 字</span>
                                                    <span v-if="ch.publishedAt" class="nd-chapter-date">
                                                        {{ ch.publishedAt.slice(5, 10) }}
                                                    </span>
                                                </span>
                                            </RouterLink>
                                        </div>
                                    </Collapsible>
                                </div>
                            </div>
                        </template>
                    </div>

                    <!-- 作品评论面板 -->
                    <div v-else class="nd-comments" role="tabpanel">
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
                            :list-error="commentsError"
                            @submit-thread="submitWorkComment"
                            @submit-reply="submitWorkReply"
                            @load-more="reloadComments(true)"
                            @retry-list="reloadComments(false)"
                            @delete-comment="handleDeleteComment"
                            @toggle-pin="handleTogglePin"
                            @hide-comment="handleHideComment"
                            @admin-remove="handleAdminRemove"
                            @login-with-draft="handleLoginWithDraft"
                        />
                    </div>
                </section>
            </template>
        </section>
    </AppShell>
</template>

<style scoped>
.nd-main {
    max-width: 920px;
    width: 100%;
    margin: 0 auto;
    padding: 12px 24px 56px;
}

.nd-subrail {
    height: 36px;
    margin-bottom: 12px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
}

.nd-back-link {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 28px;
    padding: 0 6px 0 2px;
    border-radius: var(--radius-control);
    color: var(--text-secondary);
    text-decoration: none;
    font-size: var(--text-sm);
    transition: color var(--motion-fast) var(--ease-layout), background-color var(--motion-fast) var(--ease-layout);
}

.nd-back-link:hover {
    color: var(--text-main);
    background: var(--bg-hover);
}

.nd-back-icon {
    width: 15px;
    height: 15px;
}

.nd-subrail__slot {
    display: flex;
    align-items: center;
    min-height: 24px;
}

.nd-state-panel {
    background: var(--bg-panel);
    border: 1px solid var(--border-color);
    border-radius: var(--radius-panel);
    box-shadow: var(--shell-card-shadow);
    min-height: 280px;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 24px;
}

.nd-loading-text {
    font-size: var(--text-xs);
    color: var(--text-muted);
}

/* 作品头区 */
.nd-hero {
    background: var(--bg-panel);
    border: 1px solid var(--border-color);
    border-radius: var(--radius-panel);
    box-shadow: var(--shell-card-shadow);
    padding: 24px;
    display: grid;
    grid-template-columns: 156px minmax(0, 1fr);
    grid-template-rows: auto 1fr;
    column-gap: 28px;
    align-items: start;
}

.nd-cover-slot {
    grid-column: 1;
    grid-row: 1 / span 2;
}

.nd-head-meta {
    grid-column: 2;
    grid-row: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
}

.nd-head-body {
    grid-column: 2;
    grid-row: 2;
    min-width: 0;
    display: flex;
    flex-direction: column;
}

.nd-title {
    margin: 0;
    font-family: var(--font-display);
    font-size: 24px;
    font-weight: 600;
    line-height: 1.35;
    color: var(--text-main);
}

.nd-subtitle {
    margin: 4px 0 0;
    font-size: var(--text-sm);
    color: var(--text-secondary);
}

.nd-byline {
    margin-top: 12px;
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 10px;
}

.nd-author-label {
    font-size: var(--text-sm);
    font-weight: 500;
    color: var(--text-main);
}

.nd-stats {
    margin-top: 10px;
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
    font-size: var(--text-xs);
    color: var(--text-secondary);
}

.nd-stat {
    font-variant-numeric: tabular-nums;
}

.nd-dot {
    color: var(--text-muted);
}

.nd-synopsis {
    margin: 14px 0 0;
    max-width: 38em;
    font-size: var(--text-sm);
    line-height: 1.75;
    color: var(--text-secondary);
    white-space: pre-wrap;
}

.nd-tags {
    margin-top: 12px;
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
}

.nd-tag {
    display: inline-flex;
    align-items: center;
    height: 22px;
    padding: 0 8px;
    border-radius: var(--radius-control);
    background: var(--bg-subtle);
    color: var(--text-secondary);
    font-size: var(--text-xs);
    text-decoration: none;
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}

.nd-tag:hover {
    background: var(--bg-hover);
    color: var(--text-main);
}

.nd-actions {
    margin-top: 18px;
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 10px;
}

/* 下部目录与评论面板 */
.nd-content-panel {
    margin-top: 16px;
    background: var(--bg-panel);
    border: 1px solid var(--border-color);
    border-radius: var(--radius-panel);
    box-shadow: var(--shell-card-shadow);
    overflow: hidden;
}

.nd-tabs-bar {
    padding: 4px 20px 0;
}

.nd-toc-empty {
    padding: 40px 20px;
}

.nd-toc-toolbar {
    min-height: 44px;
    padding: 6px 20px;
    border-bottom: 1px solid var(--divider);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
}

.nd-latest-link {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    text-decoration: none;
    color: var(--text-main);
    font-size: var(--text-xs);
}

.nd-latest-link:hover .nd-latest-title {
    color: var(--accent-text);
}

.nd-latest-tag {
    color: var(--text-muted);
    flex-shrink: 0;
}

.nd-latest-title {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    transition: color var(--motion-fast) var(--ease-layout);
}

.nd-latest-time {
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
    flex-shrink: 0;
}

.nd-toc-controls {
    display: flex;
    align-items: center;
    gap: 4px;
    flex-shrink: 0;
}

.nd-volume + .nd-volume {
    border-top: 1px solid var(--divider);
}

.nd-volume-head {
    width: 100%;
    height: 44px;
    padding: 0 20px;
    border: 0;
    background: transparent;
    color: var(--text-main);
    font-family: var(--font-ui);
    font-size: var(--text-sm);
    font-weight: 500;
    display: flex;
    align-items: center;
    gap: 8px;
    cursor: pointer;
    text-align: left;
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.nd-volume-head:hover {
    background: var(--bg-hover);
}

.nd-volume-chevron {
    width: 15px;
    height: 15px;
    color: var(--text-muted);
    transition: transform var(--motion-fast) var(--ease-layout);
    flex-shrink: 0;
}

.nd-volume-chevron.is-open {
    transform: rotate(90deg);
}

.nd-volume-title {
    min-width: 0;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.nd-volume-meta {
    margin-left: auto;
    font-size: var(--text-xs);
    font-weight: 400;
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
    flex-shrink: 0;
}

.nd-chapter-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    padding: 0 12px 12px;
    gap: 2px 12px;
}

.nd-chapter-row {
    height: 40px;
    padding: 0 10px;
    border-radius: var(--radius-control);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    text-decoration: none;
    color: var(--text-main);
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.nd-chapter-row:hover {
    background: var(--bg-hover);
}

.nd-chapter-left {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
}

.nd-kind-badge {
    flex-shrink: 0;
}

.nd-chapter-title {
    font-size: var(--text-sm);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.nd-chapter-right {
    display: flex;
    align-items: center;
    gap: 10px;
    flex-shrink: 0;
    font-size: var(--text-xs);
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
}

.nd-chapter-words {
    width: 68px;
    text-align: right;
}

.nd-chapter-date {
    width: 48px;
    text-align: right;
}

.nd-comments {
    padding: 20px;
}

/* 窄屏（390px 手机） */
@media (max-width: 720px) {
    .nd-main {
        padding: 10px 16px 40px;
    }

    .nd-hero {
        grid-template-columns: 88px minmax(0, 1fr);
        grid-template-rows: auto auto;
        column-gap: 14px;
        row-gap: 14px;
        padding: 16px;
    }

    .nd-cover-slot {
        grid-column: 1;
        grid-row: 1;
    }

    .nd-cover {
        width: 88px;
        height: 132px;
        border-radius: 4px;
    }

    .nd-head-meta {
        grid-column: 2;
        grid-row: 1;
    }

    .nd-head-body {
        grid-column: 1 / -1;
        grid-row: 2;
    }

    .nd-title {
        font-size: 19px;
        line-height: 1.3;
    }

    .nd-subtitle {
        font-size: var(--text-xs);
    }

    .nd-byline {
        margin-top: 8px;
        gap: 6px;
    }

    .nd-stats {
        margin-top: 8px;
        gap: 6px;
    }

    .nd-synopsis {
        margin-top: 0;
    }

    .nd-toc-toolbar {
        flex-direction: column;
        align-items: flex-start;
        padding: 10px 16px;
        gap: 6px;
    }

    .nd-latest-link {
        width: 100%;
    }

    .nd-toc-controls {
        margin-left: -8px;
    }

    .nd-volume-head {
        padding: 0 16px;
    }

    .nd-chapter-grid {
        grid-template-columns: minmax(0, 1fr);
        padding: 0 8px 10px;
    }

    .nd-chapter-date {
        display: none;
    }

    .nd-tabs-bar {
        padding: 4px 12px 0;
    }

    .nd-comments {
        padding: 16px;
    }
}
</style>
