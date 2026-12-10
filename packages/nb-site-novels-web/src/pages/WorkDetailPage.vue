<script setup lang="ts">
import {Badge, Button, Collapsible, CopyButton, EmptyState, SegmentedControl, Separator} from "@notnotype/nb-ui/components";
import type {BadgeTone, SegmentedControlOption, SegmentedControlValue} from "@notnotype/nb-ui/components";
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
import {authorPath} from "../author-path";
import CommentThreadList from "../components/CommentThreadList.vue";
import WorkCover from "../components/WorkCover.vue";
import {consumePendingCommentDraft, readReadingPosition, savePendingCommentDraft} from "../host/storage";
import {parseChapterOrdinal} from "../reader/chapter-ordinal";
import {useNovelsText} from "../text";

/** 不属于任何分卷的章节在目录里合成的一组，key 不会与后端的卷 id 冲突。 */
const UNGROUPED_KEY = "__ungrouped__";

const ctx = useAppContext();
const t = useNovelsText();
const route = useRoute();
const router = useRouter();

const workId = computed(() => String(route.params.workId ?? ""));
const work = ref<WorkDetail | null>(null);
const toc = ref<TocResponse | null>(null);
const loading = ref(true);
const errorMsg = ref("");

const reversed = ref(false);
/** 只有值为 true 的卷展开；目录载入时把最新卷设为展开，其余默认折叠。 */
const openVolumes = ref<Record<string, boolean>>({});
const commentsOpen = ref(false);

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

/** 本机存档里的章节不在已发布目录里（被撤回、隐藏）时当作没有存档。 */
const resumeChapter = computed<TocChapterItem | null>(() => {
    if (!work.value) return null;
    const saved = readReadingPosition(ctx.storage, work.value.id);
    if (!saved) return null;
    return publishedChapters.value.find((c) => c.id === saved.chapterId) ?? null;
});

/** 章序取自标题，与阅读器章扉同一个来源：序章、公告和标题不带章序的章，主按钮退回不带序号的“继续阅读”。 */
const resumeOrdinal = computed<string | null>(() => {
    const chapter = resumeChapter.value;
    return chapter === null || chapter.kind !== "chapter" ? null : parseChapterOrdinal(chapter.title);
});

const primaryReadLabel = computed(() => {
    if (resumeChapter.value === null) return t("work.startReading");
    return resumeOrdinal.value === null ? t("work.continueReading") : t("work.continueReadingAt", {n: resumeOrdinal.value});
});

const primaryReadTarget = computed(() => resumeChapter.value ?? firstReadableChapter.value);

const canCopyShareLink = computed(() => {
    if (!work.value) return false;
    if (work.value.visibility === "unlisted") {
        return Boolean(work.value.unlistedSharePath);
    }
    return true;
});

const shareUrl = computed(() => {
    if (typeof window === "undefined" || work.value === null) return "";
    if (work.value.visibility === "unlisted" && work.value.unlistedSharePath) {
        return `${window.location.origin}${work.value.unlistedSharePath}`;
    }
    return `${window.location.origin}${router.resolve(route.fullPath).href}`;
});

const orderedVolumes = computed<VolumeGroup[]>(() => {
    const groups: VolumeGroup[] = [];
    const ungrouped = publishedChapters.value.filter((c) => c.volumeId === null);
    if (ungrouped.length > 0) {
        groups.push({
            key: UNGROUPED_KEY,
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
    orderedVolumes.value.length > 0 && orderedVolumes.value.every((g) => openVolumes.value[g.key] === true),
);

const sortOptions = computed<SegmentedControlOption[]>(() => [
    {value: "asc", label: t("work.tocSortAsc"), testId: "toc-sort-asc"},
    {value: "desc", label: t("work.tocSortDesc"), testId: "toc-sort-desc"},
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
    if (count >= 10_000) return t("work.wordsWan", {count: (count / 10_000).toFixed(1)});
    return t("common.wordsUnit", {count: count.toLocaleString("zh-CN")});
}

/** 目录载入后只展开最新卷：最新章所在的卷，章节不属于任何卷时是合成的未分卷组。 */
function openLatestVolumeOnly(): void {
    const latest = latestChapter.value;
    openVolumes.value = latest === null ? {} : {[latest.volumeId ?? UNGROUPED_KEY]: true};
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

function updateSort(value: SegmentedControlValue): void {
    if (value === "asc" || value === "desc") reversed.value = value === "desc";
}

function readChapter(chapterId: string): void {
    if (work.value) void router.push(novelsPagePath.chapter(work.value.id, chapterId));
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
    commentsOpen.value = false;
    reversed.value = false;
    if (tocRes.ok) {
        toc.value = tocRes.value;
        tocError.value = "";
        openLatestVolumeOnly();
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
        commentsOpen.value = true;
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

/**
 * 书架状态：`null` 是还没取到（按钮占位不跳，也不响应点击），登录用户进页后取一次。
 * 点击乐观切换，失败回滚并在按钮下提示；同一时刻只放一个请求，连点不会让两次请求的先后决定最终状态。
 */
const shelfState = ref<boolean | null>(null);
const shelfBusy = ref(false);
const shelfStatus = ref("");
let shelfSeq = 0;
/** 游客也画按钮（点击去登录）；封禁、待确认条款与服务不可达时书架写不了，不画。 */
const shelfVisible = computed(() => ["authenticated", "anonymous", "loading"].includes(ctx.sessionState.value));

async function loadShelfState(): Promise<void> {
    const mySeq = ++shelfSeq;
    shelfState.value = null;
    shelfStatus.value = "";
    if (ctx.sessionState.value !== "authenticated") return;
    const res = await ctx.api.getBookshelfState(workId.value);
    if (mySeq !== shelfSeq) return;
    // 取状态失败时按钮保持占位：此时写入会撞上同样的故障，状态也无从知道。
    if (res.ok) shelfState.value = res.value.inBookshelf;
}

async function toggleShelf(): Promise<void> {
    if (ctx.sessionState.value === "anonymous") {
        ctx.navigateExternal(ctx.loginUrl(route.fullPath));
        return;
    }
    if (shelfState.value === null || shelfBusy.value) return;
    const target = !shelfState.value;
    const mySeq = ++shelfSeq;
    shelfBusy.value = true;
    shelfState.value = target;
    shelfStatus.value = "";
    const res = target ? await ctx.api.addToBookshelf(workId.value) : await ctx.api.removeFromBookshelf(workId.value);
    shelfBusy.value = false;
    // 期间换了作品：这次结果不属于现在的页面。
    if (mySeq !== shelfSeq) return;
    if (res.ok) {
        shelfStatus.value = t(target ? "work.shelfAdded" : "work.shelfRemoved");
    } else {
        shelfState.value = !target;
        shelfStatus.value = t("work.shelfFailed", {reason: ctx.formatFailure(res.failure)});
    }
}

watch([workId, () => ctx.sessionState.value], () => void loadShelfState(), {immediate: true});

onMounted(() => {
    void loadWork();
});

onBeforeUnmount(() => {
    if (controller) controller.abort();
});
</script>

<template>
    <section class="nd-main" data-work-root>
        <!-- 固定 36px 顶行导航轨：public 留空、unlisted 原地显示徽标，0px 垂直位移 -->
        <div class="nd-subrail">
            <RouterLink to="/" class="nd-back-link nb-ui-focus-ring-inset">
                <span class="i-lucide-arrow-left nd-back-icon" aria-hidden="true" />
                <span>{{ t("brand.home") }}</span>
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
                    {{ t("work.unlistedBadge") }}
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
                :description="t('work.missingDescription')"
            >
                <template #action>
                    <Button variant="primary" size="sm" @click="router.push('/')">{{ t("brand.home") }}</Button>
                </template>
            </EmptyState>
        </div>

        <div v-else class="nd-page">
            <!-- 头区：封面与身份在左，简介、标签、动作随后；全书数据安静地放在右列，窄屏落到下面 -->
            <header class="nd-hero" :aria-label="t('work.heroLabel')">
                <div class="nd-hero__body">
                    <div class="nd-identity">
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
                                <RouterLink :to="authorPath(work.author.username)" class="nd-author-label nb-ui-focus-ring" data-work-author-link>{{ work.author.displayName }}</RouterLink>
                                <Badge size="sm" variant="outline" tone="neutral" :icon-class="aiIcon(work.aiDisclosure)">
                                    {{ t(`aiDisclosure.${work.aiDisclosure}` as const) }}
                                </Badge>
                                <Badge size="sm" variant="soft" :tone="serialTone(work.serialStatus)" dot>
                                    {{ t(`serialStatus.${work.serialStatus}` as const) }}
                                </Badge>
                            </div>
                        </div>

                        <div class="nd-head-body">
                            <p class="nd-synopsis">{{ work.synopsis || t("work.synopsisEmpty") }}</p>

                            <div v-if="work.tags.length > 0" class="nd-tags" :aria-label="t('work.tagsLabel')">
                                <RouterLink
                                    v-for="tag in work.tags"
                                    :key="tag"
                                    :to="{path: '/', query: {tag}}"
                                    class="nd-tag nb-ui-focus-ring-inset"
                                >
                                    {{ tag }}
                                </RouterLink>
                            </div>

                            <!-- 触控目标 44px 依赖 w00063 t20，先用 nb-ui 现有最大档（lg） -->
                            <div class="nd-actions">
                                <Button
                                    v-if="primaryReadTarget"
                                    variant="primary"
                                    size="lg"
                                    icon-class="i-lucide-book-open"
                                    data-work-start-reading
                                    data-work-action="primary-read"
                                    @click="readChapter(primaryReadTarget.id)"
                                >
                                    {{ primaryReadLabel }}
                                </Button>
                                <Button
                                    v-if="shelfVisible"
                                    variant="secondary"
                                    size="lg"
                                    :icon-class="shelfState === true ? 'i-lucide-bookmark-check' : 'i-lucide-bookmark-plus'"
                                    :disabled="ctx.sessionState.value !== 'anonymous' && (shelfState === null || shelfBusy)"
                                    :aria-pressed="shelfState === true"
                                    data-work-action="shelf"
                                    :data-work-shelf="shelfState === null ? 'unknown' : shelfState ? 'in' : 'out'"
                                    @click="toggleShelf"
                                >
                                    {{ shelfState === true ? t("work.inShelf") : t("work.addToShelf") }}
                                </Button>
                                <CopyButton
                                    v-if="canCopyShareLink"
                                    :text="shareUrl"
                                    :label="t('work.copyLink')"
                                    data-work-action="copy-link"
                                />
                                <Button
                                    v-if="isAuthor"
                                    variant="ghost"
                                    size="lg"
                                    icon-class="i-lucide-pen-line"
                                    data-work-action="enter-studio"
                                    @click="router.push(`/studio/works/${encodeURIComponent(work.id)}`)"
                                >
                                    {{ t("work.enterStudio") }}
                                </Button>
                                <span v-if="shelfStatus !== ''" class="nd-shelf-status" role="status" data-work-shelf-status>{{ shelfStatus }}</span>
                            </div>
                        </div>
                    </div>

                    <Separator orientation="vertical" class="nd-hero__vline" />

                    <dl class="nd-facts">
                        <div class="nd-fact">
                            <dt class="nd-fact__label">{{ t("work.factWords") }}</dt>
                            <dd class="nd-fact__value">{{ formatWordCount(work.wordCount) }}</dd>
                        </div>
                        <div class="nd-fact">
                            <dt class="nd-fact__label">{{ t("work.factChapters") }}</dt>
                            <dd class="nd-fact__value">{{ t("common.chaptersUnit", {count: work.publishedChapterCount}) }}</dd>
                        </div>
                        <div class="nd-fact">
                            <dt class="nd-fact__label">{{ t("work.factUpdated") }}</dt>
                            <dd class="nd-fact__value">{{ work.updatedAt.slice(0, 10) }}</dd>
                        </div>
                    </dl>
                </div>
            </header>

            <!-- 目录：铺满整行，默认只展开最新卷 -->
            <section class="nd-panel nd-toc" :aria-label="t('work.tocTitle')" data-work-toc>
                <div class="nd-section-head">
                    <div class="nd-section-head__title">
                        <h2 class="nd-section-title">{{ t("work.tocTitle") }}</h2>
                        <span class="nd-section-count">{{ t("work.tocTotal", {count: publishedChapters.length}) }}</span>
                    </div>
                    <div v-if="publishedChapters.length > 0" class="nd-section-head__tools">
                        <SegmentedControl
                            :model-value="reversed ? 'desc' : 'asc'"
                            :options="sortOptions"
                            variant="raised"
                            size="xs"
                            :aria-label="t('work.tocSortLabel')"
                            data-work-toc-sort
                            @update:model-value="updateSort"
                        />
                        <Button
                            v-if="orderedVolumes.length >= 2"
                            variant="ghost"
                            size="sm"
                            data-work-action="toggle-all-volumes"
                            @click="toggleAllVolumes"
                        >
                            {{ allExpanded ? t("work.tocCollapseAll") : t("work.tocExpandAll") }}
                        </Button>
                    </div>
                </div>
                <Separator />

                <div v-if="tocError && publishedChapters.length === 0" class="nd-toc-empty">
                    <EmptyState icon-class="i-lucide-circle-alert" :title="t('work.tocLoadFailed')" :description="tocError">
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

                <div v-else class="nd-toc-body">
                    <div v-if="latestChapter" class="nd-latest">
                        <span class="nd-latest__tag">{{ t("work.tocLatest") }}</span>
                        <RouterLink
                            :to="novelsPagePath.chapter(work.id, latestChapter.id)"
                            class="nd-latest__link nb-ui-focus-ring-inset"
                            :data-toc-latest="latestChapter.id"
                        >
                            {{ latestChapter.title }}
                        </RouterLink>
                        <span v-if="latestChapter.publishedAt" class="nd-latest__time">
                            {{ latestChapter.publishedAt.slice(0, 10) }}
                        </span>
                    </div>

                    <template v-for="(vol, index) in orderedVolumes" :key="vol.key">
                        <Separator v-if="index > 0" />
                        <Collapsible
                            :open="openVolumes[vol.key] === true"
                            :data-volume-id="vol.key"
                            @update:open="setVolumeOpen(vol.key, $event)"
                        >
                            <template #trigger>
                                <Button variant="ghost" size="md" block focus-ring="inset" class="nd-volume-head">
                                    <span class="nd-volume-head__left">
                                        <span
                                            class="i-lucide-chevron-right nd-chevron"
                                            :class="{'is-open': openVolumes[vol.key] === true}"
                                            aria-hidden="true"
                                        />
                                        <span class="nd-volume-title">{{ vol.title }}</span>
                                    </span>
                                    <span class="nd-volume-meta">{{ t("work.tocTotal", {count: vol.chapters.length}) }}</span>
                                </Button>
                            </template>

                            <div class="nd-chapter-grid">
                                <RouterLink
                                    v-for="ch in vol.chapters"
                                    :key="ch.id"
                                    :to="novelsPagePath.chapter(work.id, ch.id)"
                                    class="nd-chapter-row nb-ui-focus-ring-inset"
                                    :class="{'is-current': resumeChapter?.id === ch.id}"
                                    :aria-current="resumeChapter?.id === ch.id ? 'true' : undefined"
                                    :data-toc-chapter="ch.id"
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
                                    <span class="nd-chapter-words">
                                        {{ t("common.wordsUnit", {count: ch.wordCount.toLocaleString("zh-CN")}) }}
                                    </span>
                                    <span v-if="ch.publishedAt" class="nd-chapter-date">{{ ch.publishedAt.slice(5, 10) }}</span>
                                </RouterLink>
                            </div>
                        </Collapsible>
                    </template>
                </div>
            </section>

            <!-- 作品评论：放在目录下面，默认收起，标题带条数 -->
            <section class="nd-panel nd-comments-card" :aria-label="t('work.commentsTitle')" data-work-comments>
                <Collapsible v-model:open="commentsOpen">
                    <template #trigger>
                        <Button variant="ghost" size="lg" block focus-ring="inset" class="nd-comments-trigger" data-work-comments-toggle>
                            <span class="nd-section-head__title">
                                <span class="nd-section-title">{{ t("work.commentsTitle") }}</span>
                                <Badge v-if="work.commentsEnabled" tone="neutral" variant="soft" size="sm">
                                    <span class="nd-count">{{ commentsTotal }}</span>
                                </Badge>
                                <Badge v-else tone="neutral" variant="soft" size="sm">{{ t("work.commentsOff") }}</Badge>
                            </span>
                            <span class="nd-comments-toggle">
                                <span>{{ commentsOpen ? t("work.commentsCollapse") : t("work.commentsExpand") }}</span>
                                <span class="i-lucide-chevron-right nd-chevron" :class="{'is-open': commentsOpen}" aria-hidden="true" />
                            </span>
                        </Button>
                    </template>

                    <Separator />
                    <div class="nd-comments">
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
                </Collapsible>
            </section>
        </div>
    </section>
</template>

<style scoped>
.nd-main {
    max-width: var(--novels-shell-width);
    width: 100%;
    margin: 0 auto;
    padding: 12px var(--novels-shell-gutter) 56px;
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
    background: var(--panel-surface);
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

.nd-page {
    display: flex;
    flex-direction: column;
    gap: 20px;
    min-width: 0;
}

.nd-panel,
.nd-hero {
    min-width: 0;
    background: var(--panel-surface);
    border-radius: var(--radius-panel);
    box-shadow: var(--shell-card-shadow);
}

/* 头区 */
.nd-hero {
    padding: 28px;
}

.nd-hero__body {
    display: flex;
    align-items: stretch;
    gap: 28px;
    min-width: 0;
}

.nd-identity {
    flex: 1 1 0;
    min-width: 0;
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    column-gap: 24px;
    row-gap: 12px;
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
    gap: 10px;
}

.nd-head-body {
    grid-column: 2;
    grid-row: 2;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 12px;
}

.nd-title {
    margin: 0;
    font-family: var(--font-display);
    font-size: 28px;
    font-weight: var(--weight-medium);
    line-height: 1.25;
    color: var(--page-ink, var(--text-main));
}

.nd-subtitle {
    margin: 4px 0 0;
    font-size: var(--text-sm);
    color: var(--text-muted);
}

.nd-byline {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: var(--space-4);
}

.nd-author-label {
    border-radius: 3px;
    font-size: var(--text-sm);
    font-weight: var(--weight-medium);
    color: var(--text-main);
    text-decoration: none;
}

.nd-author-label:hover {
    text-decoration: underline;
}

.nd-synopsis {
    margin: 2px 0 0;
    max-width: 38em;
    font-size: var(--text-sm);
    line-height: 1.7;
    color: var(--text-secondary);
    white-space: pre-wrap;
}

.nd-tags {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-3);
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
    position: relative;
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: var(--space-5);
    padding-top: var(--space-3);
}

/* 书架操作的结果浮在按钮行下面，出现与消失都不推开下方的内容。 */
.nd-shelf-status {
    position: absolute;
    top: 100%;
    left: 0;
    color: var(--text-muted);
    font-size: var(--text-xs);
    line-height: 1.4;
}

.nd-hero__vline {
    align-self: stretch;
    height: auto;
    margin: var(--space-2) 0;
}

.nd-facts {
    flex: none;
    width: 200px;
    margin: 0;
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: 10px;
    font-variant-numeric: tabular-nums;
}

.nd-fact {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--space-4);
    line-height: 20px;
}

.nd-fact__label {
    font-size: var(--text-xs);
    color: var(--text-muted);
    white-space: nowrap;
}

.nd-fact__value {
    margin: 0;
    font-size: var(--text-sm);
    font-weight: var(--weight-medium);
    color: var(--text-main);
    white-space: nowrap;
}

/* 目录与评论卡的标题行 */
.nd-section-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-4);
    padding: 16px 28px;
}

.nd-section-head__title {
    display: flex;
    align-items: center;
    gap: var(--space-4);
}

.nd-section-title {
    margin: 0;
    font-family: var(--font-display);
    font-size: var(--text-lg);
    font-weight: var(--weight-medium);
    line-height: 24px;
    color: var(--page-ink, var(--text-main));
}

.nd-section-count {
    font-size: var(--text-xs);
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
}

.nd-section-head__tools {
    display: flex;
    align-items: center;
    gap: var(--space-4);
    flex: none;
}

.nd-count {
    font-variant-numeric: tabular-nums;
}

/* 目录 */
.nd-toc-empty {
    padding: 40px 20px;
}

.nd-toc-body {
    display: flex;
    flex-direction: column;
    padding: 8px 20px 20px;
}

.nd-latest {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    min-width: 0;
    padding: var(--space-3) var(--space-4) var(--space-5);
    font-size: var(--text-xs);
}

.nd-latest__tag {
    flex: none;
    font-weight: var(--weight-medium);
    color: var(--accent-text);
}

.nd-latest__link {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    border-radius: var(--radius-control);
    color: var(--text-main);
    text-decoration: none;
    transition: color var(--motion-fast) var(--ease-layout);
}

.nd-latest__link:hover {
    color: var(--accent-text);
}

.nd-latest__time {
    flex: none;
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
}

.nd-volume-head {
    justify-content: space-between;
    min-height: 44px;
    padding-inline: var(--space-4);
}

.nd-volume-head__left {
    display: inline-flex;
    align-items: center;
    gap: var(--space-4);
    min-width: 0;
}

.nd-volume-title {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: var(--text-sm);
    font-weight: var(--weight-medium);
    color: var(--text-main);
}

.nd-volume-meta {
    flex: none;
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
}

.nd-chevron {
    flex: none;
    width: 15px;
    height: 15px;
    color: var(--text-muted);
    transition: transform var(--motion-move) var(--ease-layout);
}

.nd-chevron.is-open {
    transform: rotate(90deg);
}

.nd-chapter-grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: var(--space-2) var(--space-5);
    padding: var(--space-2) 0 var(--space-5);
}

.nd-chapter-row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto 42px;
    align-items: center;
    gap: var(--space-4);
    min-height: 40px;
    padding-inline: var(--space-4);
    border-radius: var(--radius-control);
    color: var(--text-main);
    text-decoration: none;
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.nd-chapter-row:hover {
    background: var(--bg-hover);
}

.nd-chapter-row.is-current .nd-chapter-title {
    font-weight: var(--weight-medium);
    color: var(--accent-text);
}

.nd-chapter-left {
    display: flex;
    align-items: center;
    gap: var(--space-4);
    min-width: 0;
}

.nd-kind-badge {
    flex: none;
}

.nd-chapter-title {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: var(--text-sm);
}

.nd-chapter-words,
.nd-chapter-date {
    font-size: var(--text-xs);
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
    text-align: right;
    white-space: nowrap;
}

/* 作品评论折叠卡 */
.nd-comments-card {
    padding: var(--space-3) var(--space-4);
}

.nd-comments-trigger {
    justify-content: space-between;
    min-height: 44px;
    padding-inline: var(--space-5);
}

.nd-comments-toggle {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    color: var(--text-muted);
}

.nd-comments {
    padding: 20px var(--space-5) var(--space-5);
}

@media (max-width: 960px) {
    .nd-hero__body {
        flex-direction: column;
        gap: 20px;
    }

    .nd-hero__vline {
        display: none;
    }

    .nd-facts {
        width: 100%;
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: var(--space-5);
    }

    .nd-fact {
        flex-direction: column;
        gap: 2px;
    }

    .nd-chapter-grid {
        grid-template-columns: repeat(2, minmax(0, 1fr));
    }
}

/* 手机：目录单列，主按钮通栏 */
@media (max-width: 720px) {
    .nd-main {
        padding-bottom: 40px;
    }

    .nd-page {
        gap: var(--space-6);
    }

    .nd-hero {
        padding: var(--space-6);
    }

    .nd-identity {
        column-gap: 14px;
        row-gap: 14px;
    }

    .nd-cover-slot {
        grid-row: 1;
    }

    .nd-cover {
        width: 88px;
        height: 132px;
        border-radius: 4px;
    }

    .nd-head-body {
        grid-column: 1 / -1;
        grid-row: 2;
    }

    .nd-title {
        font-size: 22px;
    }

    .nd-actions {
        gap: var(--space-4);
    }

    .nd-actions > :first-child {
        width: 100%;
    }

    .nd-section-head {
        padding: var(--space-5) var(--space-6);
    }

    .nd-toc-body {
        padding: var(--space-3) var(--space-3) var(--space-5);
    }

    .nd-latest__time,
    .nd-chapter-date {
        display: none;
    }

    .nd-chapter-grid {
        grid-template-columns: minmax(0, 1fr);
    }

    .nd-chapter-row {
        grid-template-columns: minmax(0, 1fr) auto;
        min-height: 44px;
    }

    .nd-comments-card {
        padding: var(--space-2);
    }

    .nd-comments-trigger {
        padding-inline: var(--space-4);
    }
}

@media (prefers-reduced-motion: reduce) {
    .nd-chevron {
        transition-duration: 0ms;
    }
}
</style>
