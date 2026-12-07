<script setup lang="ts">
/**
 * w00059 t05 第 1 轮静态稿：小说站作品详情页（`/novels/:workId`）。
 * - 顶行固定 36px 导航轨：左端“返回书库”，右端预留状态槽仅在 `unlisted` 时显示“仅凭链接可见”，
 *   与 `public` 作品头区保持严格 0px 垂直位移。
 * - 头区视觉与空间双重解耦：AI 创作声明（中性细框 + 图标）紧跟作者署名；连载状态（柔光圆点）紧跟字数进度。
 * - 下部复用 nb-ui `Tabs` 切换“目录（默认，按卷去框化折叠 + 顶行最新章直达）”与“作品评论（严格两层回复 + 脱敏占位）”。
 */

import {Badge, Button, Collapsible, DropdownMenu, EmptyState, Tabs, Textarea} from "@notnotype/nb-ui/components";
import type {BadgeTone, DropdownMenuItemData, TabsItem} from "@notnotype/nb-ui/components";
import {computed, ref} from "vue";

import {
    AI_DISCLOSURE_LABEL,
    CHAPTER_KIND_LABEL,
    FEATURED_VOLUMES,
    FEATURED_WORK,
    formatWordCount,
    SAMPLE_WORK_COMMENTS,
    SERIAL_STATUS_LABEL,
    type AiDisclosure,
    type SampleCommentThread,
    type SerialStatus,
} from "./samples";

const props = withDefaults(
    defineProps<{
        /** 默认激活的底部标签页："toc" 目录 | "comments" 作品评论。 */
        tab?: "toc" | "comments";
        /** 可见性对比态："public" 公开作品 | "unlisted" 仅凭链接可见（零位移对照）。 */
        visibility?: "public" | "unlisted";
        /** 封面演示态："image" 有上传封面 | "none" 素纸缺省护封。 */
        coverMode?: "image" | "none";
        /** 是否有本地阅读进度（有则主按钮显示“继续阅读”）。 */
        hasProgress?: boolean;
        /** 作品是否允许评论。 */
        commentsEnabled?: boolean;
    }>(),
    {
        tab: "toc",
        visibility: "public",
        coverMode: "image",
        hasProgress: true,
        commentsEnabled: true,
    },
);

const activeTab = ref<string>(props.tab);
const reversed = ref(false);
const openVolumes = ref<Record<string, boolean>>({
    "__pre": true,
    "vol-1": false,
    "vol-2": true,
});
const lastReadChapterId = "ch-13";
const lastReadVolumeId = "vol-2";

const threads = ref<SampleCommentThread[]>([...SAMPLE_WORK_COMMENTS]);
const draftBody = ref("");
const copiedLink = ref(false);

const userMenuItems: DropdownMenuItemData[] = [
    {id: "studio", label: "创作中心", iconClass: "i-lucide-pen-line"},
    {id: "account", label: "账号中心", iconClass: "i-lucide-user"},
    {id: "sep", label: "", separator: true},
    {id: "sign-out", label: "退出登录", iconClass: "i-lucide-log-out"},
];

const work = computed(() => ({
    ...FEATURED_WORK,
    visibility: props.visibility,
    coverDataUrl: props.coverMode === "image" ? FEATURED_WORK.coverDataUrl : undefined,
    commentsEnabled: props.commentsEnabled,
}));

const visibleCommentTotal = computed(() =>
    threads.value.reduce((acc, thread) => {
        const selfCount = thread.placeholderReason === undefined ? 1 : 0;
        return acc + selfCount + thread.replies.length;
    }, 0),
);

const tabItems = computed<TabsItem[]>(() => [
    {value: "toc", label: "目录", count: work.value.publishedChapterCount},
    {value: "comments", label: "作品评论", count: visibleCommentTotal.value},
]);

const orderedVolumes = computed(() => {
    const mapped = FEATURED_VOLUMES.map((vol) => ({
        ...vol,
        key: vol.id ?? "__pre",
        chapters: reversed.value ? [...vol.chapters].reverse() : vol.chapters,
    }));
    return reversed.value ? [...mapped].reverse() : mapped;
});

const allExpanded = computed(() => orderedVolumes.value.every((vol) => openVolumes.value[vol.key] === true));

function toggleAllVolumes(): void {
    const next = !allExpanded.value;
    const updated: Record<string, boolean> = {};
    for (const vol of orderedVolumes.value) updated[vol.key] = next;
    openVolumes.value = updated;
}

function toggleOrder(): void {
    reversed.value = !reversed.value;
    if (reversed.value) openVolumes.value["vol-2"] = true;
}

function setVolumeOpen(key: string, open: boolean): void {
    openVolumes.value = {...openVolumes.value, [key]: open};
}

function copyShareLink(): void {
    copiedLink.value = true;
    setTimeout(() => {
        copiedLink.value = false;
    }, 1800);
}

function submitWorkComment(): void {
    const clean = draftBody.value.trim();
    if (clean === "") return;
    threads.value = [
        {
            id: `wc-new-${Date.now()}`,
            authorName: "沈砚",
            isWorkAuthor: true,
            body: clean,
            createdLabel: "刚刚",
            replies: [],
        },
        ...threads.value,
    ];
    draftBody.value = "";
}

function serialTone(status: SerialStatus): BadgeTone {
    switch (status) {
        case "ongoing":
            return "accent";
        case "completed":
            return "success";
        case "hiatus":
            return "warning";
        case "dropped":
            return "neutral";
    }
}

function aiIcon(ai: AiDisclosure): string {
    switch (ai) {
        case "human":
            return "i-lucide-feather";
        case "ai_assisted":
            return "i-lucide-sparkles";
        case "ai_generated":
            return "i-lucide-cpu";
    }
}

function placeholderText(reason: "deleted" | "hidden" | "removed"): string {
    switch (reason) {
        case "deleted":
            return "该评论已由发布者删除";
        case "hidden":
            return "该评论已由作品作者隐藏";
        case "removed":
            return "该评论已由管理员移除";
    }
}
</script>

<template>
    <div class="nd-page">
        <header class="nd-topbar">
            <div class="nd-topbar__inner">
                <div class="nd-topbar__left">
                    <a href="#library" class="nd-brand" @click.prevent>
                        <span class="nd-brand__en">NeuroBook</span>
                        <span class="nd-brand__sep" aria-hidden="true">/</span>
                        <span class="nd-brand__cn">小说</span>
                    </a>
                    <nav class="nd-nav" aria-label="主导航">
                        <a href="#library" class="nd-nav__link" @click.prevent>书库</a>
                        <a href="#studio" class="nd-nav__link" @click.prevent>创作中心</a>
                    </nav>
                </div>

                <DropdownMenu :items="userMenuItems" align="end">
                    <Button variant="ghost" size="sm" class="nd-user-trigger">
                        <span class="nd-avatar" aria-hidden="true">沈</span>
                        <span class="nd-user-name">沈砚</span>
                        <span class="i-lucide-chevron-down nd-chevron" aria-hidden="true" />
                    </Button>
                </DropdownMenu>
            </div>
        </header>

        <main class="nd-main">
            <!-- 固定 36px 顶行导航轨：public 留空、unlisted 原地显示状态徽标，保证头区 0px 垂直位移 -->
            <div class="nd-subrail">
                <a href="#library" class="nd-back-link" @click.prevent>
                    <span class="i-lucide-arrow-left nd-back-icon" aria-hidden="true" />
                    <span>书库</span>
                </a>
                <div class="nd-subrail__slot">
                    <Badge
                        v-if="work.visibility === 'unlisted'"
                        size="sm"
                        variant="outline"
                        tone="warning"
                        icon-class="i-lucide-link-2"
                        title="未列入公开书库，仅凭分享链接可访问"
                    >
                        仅凭链接可见
                    </Badge>
                </div>
            </div>

            <!-- 作品头区 -->
            <section class="nd-hero" aria-label="作品信息">
                <div class="nd-cover">
                    <img v-if="work.coverDataUrl" :src="work.coverDataUrl" :alt="work.title" class="nd-cover__img" />
                    <div v-else class="nd-cover-paper" aria-hidden="true">
                        <div class="nd-cover-paper__frame">
                            <div class="nd-cover-paper__title">{{ work.title }}</div>
                            <div class="nd-cover-paper__rule" />
                            <div class="nd-cover-paper__author">{{ work.authorName }}</div>
                        </div>
                    </div>
                </div>

                <div class="nd-head-meta">
                    <div class="nd-title-group">
                        <h1 class="nd-title">{{ work.title }}</h1>
                        <p v-if="work.subtitle" class="nd-subtitle">{{ work.subtitle }}</p>
                    </div>

                    <!-- 署名行：作者 + 中性 AI 创作声明 -->
                    <div class="nd-byline">
                        <span class="nd-author-label">{{ work.authorName }}</span>
                        <Badge
                            size="sm"
                            variant="outline"
                            tone="neutral"
                            :icon-class="aiIcon(work.aiDisclosure)"
                        >
                            {{ AI_DISCLOSURE_LABEL[work.aiDisclosure] }}
                        </Badge>
                    </div>

                    <!-- 进度指标行：柔光连载状态圆点 + 等宽数字统计 -->
                    <div class="nd-stats">
                        <Badge size="sm" variant="soft" :tone="serialTone(work.serialStatus)" dot>
                            {{ SERIAL_STATUS_LABEL[work.serialStatus] }}
                        </Badge>
                        <span class="nd-stat">{{ work.publishedChapterCount }} 章</span>
                        <span class="nd-dot" aria-hidden="true">·</span>
                        <span class="nd-stat">{{ formatWordCount(work.wordCount) }}</span>
                        <span class="nd-dot" aria-hidden="true">·</span>
                        <span class="nd-stat">{{ work.updatedLabel }}更新</span>
                    </div>
                </div>

                <div class="nd-head-body">
                    <p class="nd-synopsis">{{ work.synopsis }}</p>

                    <div v-if="work.tags.length > 0" class="nd-tags" aria-label="标签">
                        <span v-for="tag in work.tags" :key="tag" class="nd-tag">{{ tag }}</span>
                    </div>

                    <div class="nd-actions">
                        <Button variant="primary" size="md" icon-class="i-lucide-book-open">
                            {{ hasProgress ? "继续阅读" : "开始阅读" }}
                        </Button>
                        <Button
                            variant="secondary"
                            size="md"
                            :icon-class="copiedLink ? 'i-lucide-check' : 'i-lucide-link-2'"
                            @click="copyShareLink"
                        >
                            {{ copiedLink ? "已复制链接" : "复制链接" }}
                        </Button>
                        <span v-if="hasProgress" class="nd-progress-hint">上次读到 第十三章</span>
                    </div>
                </div>
            </section>

            <!-- 下部内容面板：Tabs 切换目录与作品评论 -->
            <section class="nd-content-panel">
                <div class="nd-tabs-bar">
                    <Tabs v-model="activeTab" :items="tabItems" aria-label="作品目录与评论" />
                </div>

                <!-- 目录面板 -->
                <div v-if="activeTab === 'toc'" class="nd-toc" role="tabpanel">
                    <div class="nd-toc-toolbar">
                        <a href="#latest" class="nd-latest-link" @click.prevent>
                            <span class="nd-latest-tag">最新</span>
                            <span class="nd-latest-title">{{ work.latestChapterTitle }}</span>
                            <span class="nd-latest-time">{{ work.updatedLabel }}</span>
                        </a>

                        <div class="nd-toc-controls">
                            <Button
                                variant="ghost"
                                size="sm"
                                :icon-class="reversed ? 'i-lucide-arrow-up-narrow-wide' : 'i-lucide-arrow-down-narrow-wide'"
                                @click="toggleOrder"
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
                            <Collapsible :open="openVolumes[vol.key]" @update:open="setVolumeOpen(vol.key, $event)">
                                <template #trigger>
                                    <button type="button" class="nd-volume-head">
                                        <span
                                            class="i-lucide-chevron-right nd-volume-chevron"
                                            :class="{'is-open': openVolumes[vol.key]}"
                                            aria-hidden="true"
                                        />
                                        <span class="nd-volume-title">{{ vol.title }}</span>
                                        <span
                                            v-if="hasProgress && !openVolumes[vol.key] && vol.id === lastReadVolumeId"
                                            class="nd-read-dot"
                                            title="包含上次读到的章节"
                                        />
                                        <span class="nd-volume-meta">
                                            {{ vol.summary ?? `共 ${vol.chapters.length} 章` }}
                                        </span>
                                    </button>
                                </template>

                                <div class="nd-chapter-grid">
                                    <a
                                        v-for="ch in vol.chapters"
                                        :key="ch.id"
                                        href="#chapter"
                                        class="nd-chapter-row"
                                        :class="{'is-current': hasProgress && ch.id === lastReadChapterId}"
                                        @click.prevent
                                    >
                                        <span class="nd-chapter-left">
                                            <span
                                                v-if="hasProgress && ch.id === lastReadChapterId"
                                                class="nd-read-dot"
                                                title="上次读到"
                                            />
                                            <Badge
                                                v-if="ch.kind !== 'chapter'"
                                                size="sm"
                                                variant="outline"
                                                tone="neutral"
                                                class="nd-kind-badge"
                                            >
                                                {{ CHAPTER_KIND_LABEL[ch.kind] }}
                                            </Badge>
                                            <span class="nd-chapter-title">{{ ch.title }}</span>
                                        </span>
                                        <span class="nd-chapter-right">
                                            <span class="nd-chapter-words">{{ ch.wordCount.toLocaleString("zh-CN") }} 字</span>
                                            <span class="nd-chapter-date">{{ ch.publishedLabel }}</span>
                                        </span>
                                    </a>
                                </div>
                            </Collapsible>
                        </div>
                    </div>
                </div>

                <!-- 作品评论面板 -->
                <div v-else class="nd-comments" role="tabpanel">
                    <div v-if="work.commentsEnabled" class="nd-composer">
                        <Textarea
                            v-model="draftBody"
                            :rows="3"
                            autosize
                            :max-rows="6"
                            :maxlength="2000"
                            placeholder="写下对这部作品的想法"
                        />
                        <div class="nd-composer__foot">
                            <span class="nd-composer__count">
                                <template v-if="draftBody.length >= 1600">{{ draftBody.length }} / 2000</template>
                            </span>
                            <Button
                                variant="primary"
                                size="sm"
                                :disabled="draftBody.trim() === ''"
                                @click="submitWorkComment"
                            >
                                发表评论
                            </Button>
                        </div>
                    </div>
                    <div v-else class="nd-comments-closed" role="status">作者已关闭评论</div>

                    <EmptyState
                        v-if="threads.length === 0"
                        icon-class="i-lucide-message-square"
                        title="还没有评论"
                    />

                    <div v-else class="nd-thread-list">
                        <article v-for="thread in threads" :key="thread.id" class="nd-thread">
                            <div v-if="thread.placeholderReason" class="nd-placeholder">
                                {{ placeholderText(thread.placeholderReason) }}
                            </div>
                            <template v-else>
                                <div class="nd-thread__head">
                                    <span class="nd-thread__author">{{ thread.authorName }}</span>
                                    <Badge v-if="thread.isWorkAuthor" size="sm" variant="outline" tone="neutral">作者</Badge>
                                    <Badge v-if="thread.pinned" size="sm" variant="soft" tone="accent">作者置顶</Badge>
                                    <span class="nd-thread__time">{{ thread.createdLabel }}</span>
                                </div>
                                <p class="nd-thread__body">{{ thread.body }}</p>
                                <div class="nd-thread__actions">
                                    <Button variant="ghost" size="sm" class="nd-inline-btn">回复</Button>
                                </div>
                            </template>

                            <!-- 严格两层楼内回复 -->
                            <div v-if="thread.replies.length > 0" class="nd-replies">
                                <div v-for="reply in thread.replies" :key="reply.id" class="nd-reply">
                                    <div class="nd-thread__head">
                                        <span class="nd-thread__author">{{ reply.authorName }}</span>
                                        <Badge v-if="reply.isWorkAuthor" size="sm" variant="outline" tone="neutral">作者</Badge>
                                        <span v-if="reply.replyToName" class="nd-reply-to">回复 {{ reply.replyToName }}</span>
                                        <span class="nd-thread__time">{{ reply.createdLabel }}</span>
                                    </div>
                                    <p class="nd-thread__body">{{ reply.body }}</p>
                                </div>
                            </div>
                        </article>
                    </div>
                </div>
            </section>
        </main>
    </div>
</template>

<style scoped>
.nd-page {
    container-type: inline-size;
    min-height: 100%;
    background: var(--bg-main);
    color: var(--text-main);
    font-family: var(--font-ui);
    font-size: var(--text-sm);
    line-height: var(--leading-ui);
}

.nd-topbar {
    position: sticky;
    top: 0;
    z-index: 10;
    background: var(--toolbar-surface);
    backdrop-filter: var(--overlay-blur);
    border-bottom: 1px solid var(--divider);
}

.nd-topbar__inner {
    max-width: 920px;
    margin: 0 auto;
    height: 52px;
    padding: 0 24px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
}

.nd-topbar__left {
    display: flex;
    align-items: center;
    gap: 24px;
    min-width: 0;
}

.nd-brand {
    display: inline-flex;
    align-items: baseline;
    gap: 6px;
    text-decoration: none;
    color: var(--text-main);
    white-space: nowrap;
}

.nd-brand__en {
    font-family: var(--font-display);
    font-size: 17px;
    font-weight: 600;
}

.nd-brand__sep {
    color: var(--text-muted);
    font-size: var(--text-xs);
}

.nd-brand__cn {
    color: var(--text-secondary);
    font-weight: 500;
}

.nd-nav {
    display: flex;
    align-items: center;
    gap: 4px;
}

.nd-nav__link {
    display: inline-flex;
    align-items: center;
    height: 32px;
    padding: 0 10px;
    border-radius: var(--radius-control);
    color: var(--text-secondary);
    text-decoration: none;
    white-space: nowrap;
    transition: background-color var(--motion-fast), color var(--motion-fast);
}

.nd-nav__link:hover {
    background: var(--overlay-item-active);
    color: var(--text-main);
}

.nd-user-trigger {
    gap: 6px;
    padding-inline: 8px;
}

.nd-avatar {
    width: 22px;
    height: 22px;
    border-radius: var(--radius-pill);
    background: var(--accent-bg);
    color: var(--accent-text);
    font-size: var(--text-2xs);
    font-weight: 600;
    display: inline-flex;
    align-items: center;
    justify-content: center;
}

.nd-chevron {
    width: 14px;
    height: 14px;
    color: var(--text-muted);
}

.nd-main {
    max-width: 920px;
    margin: 0 auto;
    padding: 12px 24px 56px;
}

/* 固定高顶行导航轨：unlisted 零位移标位 */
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
    transition: color var(--motion-fast), background-color var(--motion-fast);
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

/* ---- 作品头区 ---- */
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

.nd-cover {
    grid-column: 1;
    grid-row: 1 / span 2;
    width: 156px;
    height: 234px;
    border-radius: 6px;
    overflow: hidden;
    background: var(--bg-subtle);
    border: 1px solid var(--border-color);
    box-shadow: var(--elevation-raised);
}

.nd-cover__img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: cover;
}

.nd-cover-paper {
    width: 100%;
    height: 100%;
    padding: 12px;
    background: var(--bg-subtle);
    display: flex;
}

.nd-cover-paper__frame {
    flex: 1;
    border: 1px solid var(--page-rule);
    padding: 14px 12px 10px;
    display: flex;
    flex-direction: column;
    min-width: 0;
}

.nd-cover-paper__title {
    font-family: var(--font-display);
    font-size: 18px;
    font-weight: 600;
    line-height: 1.4;
    color: var(--text-main);
    display: -webkit-box;
    -webkit-line-clamp: 3;
    -webkit-box-orient: vertical;
    overflow: hidden;
}

.nd-cover-paper__rule {
    width: 24px;
    height: 1px;
    margin-top: 12px;
    background: var(--page-rule);
}

.nd-cover-paper__author {
    margin-top: auto;
    font-size: var(--text-xs);
    color: var(--text-muted);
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
}

.nd-actions {
    margin-top: 18px;
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 10px;
}

.nd-progress-hint {
    font-size: var(--text-xs);
    color: var(--text-muted);
}

/* ---- 下部目录与评论面板 ---- */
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
    transition: color var(--motion-fast);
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

/* 去框化卷头：静止态无边框无填色 */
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
    transition: background-color var(--motion-fast);
}

.nd-volume-head:hover {
    background: var(--bg-hover);
}

.nd-volume-chevron {
    width: 15px;
    height: 15px;
    color: var(--text-muted);
    transition: transform var(--motion-fast);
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

.nd-read-dot {
    width: 6px;
    height: 6px;
    border-radius: var(--radius-pill);
    background: var(--accent-main);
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
    transition: background-color var(--motion-fast);
}

.nd-chapter-row:hover {
    background: var(--bg-hover);
}

.nd-chapter-row.is-current .nd-chapter-title {
    color: var(--accent-text);
    font-weight: 500;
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
    width: 64px;
    text-align: right;
}

.nd-chapter-date {
    width: 56px;
    text-align: right;
}

/* ---- 作品评论 ---- */
.nd-comments {
    padding: 20px;
}

.nd-composer {
    padding-bottom: 20px;
    border-bottom: 1px solid var(--divider);
}

.nd-composer__foot {
    margin-top: 10px;
    display: flex;
    align-items: center;
    justify-content: space-between;
}

.nd-composer__count {
    font-size: var(--text-xs);
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
}

.nd-comments-closed {
    padding: 12px 0 16px;
    border-bottom: 1px solid var(--divider);
    font-size: var(--text-xs);
    color: var(--text-muted);
}

.nd-thread-list {
    display: flex;
    flex-direction: column;
}

.nd-thread {
    padding: 16px 0;
}

.nd-thread + .nd-thread {
    border-top: 1px solid var(--divider);
}

.nd-thread__head {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
    font-size: var(--text-xs);
}

.nd-thread__author {
    font-weight: 500;
    color: var(--text-main);
}

.nd-reply-to {
    color: var(--text-muted);
}

.nd-thread__time {
    margin-left: auto;
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
}

.nd-thread__body {
    margin: 6px 0 0;
    max-width: 46em;
    color: var(--text-main);
    font-size: var(--text-sm);
    line-height: 1.65;
}

.nd-thread__actions {
    margin-top: 4px;
    margin-left: -8px;
}

.nd-inline-btn {
    color: var(--text-muted);
    height: 26px;
    font-size: var(--text-xs);
}

.nd-placeholder {
    font-size: var(--text-xs);
    color: var(--text-muted);
    padding: 4px 0;
}

.nd-replies {
    margin-top: 10px;
    margin-left: 16px;
    padding-left: 16px;
    border-left: 1px solid var(--divider);
    display: flex;
    flex-direction: column;
    gap: 12px;
}

/* ---- 窄屏（390px 手机） ---- */
@container (max-width: 720px) {
    .nd-topbar__inner {
        padding: 0 16px;
    }

    .nd-topbar__left {
        gap: 12px;
    }

    .nd-user-name {
        display: none;
    }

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

    .nd-cover {
        grid-column: 1;
        grid-row: 1;
        width: 88px;
        height: 132px;
    }

    .nd-cover-paper {
        padding: 7px;
    }

    .nd-cover-paper__frame {
        padding: 8px 7px 6px;
    }

    .nd-cover-paper__title {
        font-size: 13px;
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
