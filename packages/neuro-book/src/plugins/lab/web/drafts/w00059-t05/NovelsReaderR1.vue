<script setup lang="ts">
/**
 * w00059 t05 第 1 轮静态稿：沉浸阅读页与段评抽屉（`/novels/:workId/chapters/:chapterId`）。
 * 整站唯一的视觉用力处：暖桌底（`--bg-main`）上浮起一块暖纸稿面（`--page-surface`），
 * 正文消费宋体 `--font-display`、楷体强调 `--font-emphasis` 与 34em 版心。
 *
 * 并排支持两套候选：
 * - `margin`（候选 2A）：页边批注 + 宽屏双栏让位 + 去顶栏极简浮钮（打开段评时暖纸同宽平滑左移，左右并读不重排）；
 * - `inline`（候选 2B）：段末角标 + 右侧磨砂覆盖抽屉 + 48px 常驻极简顶栏（打开段评时暖纸绝对 0px 位移）。
 * 390px 窄屏均落为满宽纸面 + 段末角标 + 0 评论段两段式底部轻确认条（防误触弹键盘）+ 底部抽屉。
 */

import {Badge, Button, EmptyState, IconButton, Popover, SegmentedControl, Tabs, Textarea} from "@notnotype/nb-ui/components";
import type {SegmentedControlOption, TabsItem} from "@notnotype/nb-ui/components";
import {computed, ref} from "vue";

import {
    FEATURED_VOLUMES,
    SAMPLE_CHAPTER,
    SAMPLE_CHAPTER_COMMENTS,
    SAMPLE_DETACHED_COMMENTS,
    SAMPLE_PARAGRAPHS,
    type SampleCommentThread,
} from "./samples";

const props = withDefaults(
    defineProps<{
        /** 候选形态："margin" 页边批注+双栏让位 | "inline" 段末角标+覆盖抽屉。 */
        variant?: "margin" | "inline";
        /** 初始打开哪一段的段评抽屉；null 为安静阅读态。 */
        openParagraphKey?: string | null;
        /** 抽屉初始模式："paragraph" 本段评论 | "detached" 改稿前的段评 | "toc" 快速目录。 */
        drawerMode?: "paragraph" | "detached" | "toc";
        /** 是否开启段评气泡；false 为纯享阅读态。 */
        showBubbles?: boolean;
        /** 是否模拟发段评遇到章节刚更新（409 revision_outdated 不丢草稿提示）。 */
        outdatedError?: boolean;
        /** 是否展示 390px 手机端轻点 0 评论段落后的底部两段式轻确认条。 */
        mobileSelectedEmptyKey?: string | null;
        /** 是否把章末作者的话、章末评论与改稿前的段评置顶演示（供静态截图直接观察章末区）。 */
        endFocus?: boolean;
        /** 章末评论区初始标签页："chapter" 章末评论 | "detached" 改稿前的段评。 */
        endTab?: "chapter" | "detached";
    }>(),
    {
        variant: "margin",
        openParagraphKey: null,
        drawerMode: "paragraph",
        showBubbles: true,
        outdatedError: false,
        mobileSelectedEmptyKey: null,
        endFocus: false,
        endTab: "chapter",
    },
);

const bubblesOn = ref(props.showBubbles);
const fontSize = ref<number>(17);
const activeParaKey = ref<string | null>(props.openParagraphKey);
const activeDrawerMode = ref<"paragraph" | "detached" | "toc">(props.drawerMode);
const mobileEmptyKey = ref<string | null>(props.mobileSelectedEmptyKey);
const endCommentTab = ref<string>(props.endTab);
const showOutdated = ref(props.outdatedError);
const drawerDraft = ref(props.outdatedError ? "这一处红铅笔批注其实早在第二章的账簿页边就埋过伏笔。" : "");
const chapterDraft = ref("");
const settingsOpen = ref(false);
const mobileSettingsOpen = ref(false);

const fontSizeOptions: SegmentedControlOption[] = [
    {value: 16, label: "16"},
    {value: 17, label: "17"},
    {value: 19, label: "19"},
    {value: 21, label: "21"},
];

const drawerOpen = computed(() => activeParaKey.value !== null || activeDrawerMode.value === "toc" || (activeDrawerMode.value === "detached" && props.openParagraphKey !== null));

const currentParagraph = computed(() => SAMPLE_PARAGRAPHS.find((p) => p.key === activeParaKey.value) ?? null);
const mobileSelectedParagraph = computed(() => SAMPLE_PARAGRAPHS.find((p) => p.key === mobileEmptyKey.value) ?? null);

const detachedCount = computed(() =>
    SAMPLE_DETACHED_COMMENTS.reduce((sum, t) => sum + (t.placeholderReason ? 0 : 1) + t.replies.length, 0),
);
const chapterCommentCount = computed(() =>
    SAMPLE_CHAPTER_COMMENTS.reduce((sum, t) => sum + (t.placeholderReason ? 0 : 1) + t.replies.length, 0),
);

const endTabs = computed<TabsItem[]>(() => {
    const items: TabsItem[] = [{value: "chapter", label: "章末评论", count: chapterCommentCount.value}];
    if (detachedCount.value > 0) {
        items.push({value: "detached", label: "改稿前的段评", count: detachedCount.value});
    }
    return items;
});

const localParagraphThreads = ref<Record<string, SampleCommentThread[]>>(
    Object.fromEntries(SAMPLE_PARAGRAPHS.map((p) => [p.key, [...p.threads]])),
);

const activeThreads = computed<readonly SampleCommentThread[]>(() => {
    if (activeDrawerMode.value === "detached") return SAMPLE_DETACHED_COMMENTS;
    if (activeParaKey.value === null) return [];
    return localParagraphThreads.value[activeParaKey.value] ?? [];
});

function openParagraph(key: string): void {
    mobileEmptyKey.value = null;
    activeParaKey.value = key;
    activeDrawerMode.value = "paragraph";
}

function openTocDrawer(): void {
    mobileEmptyKey.value = null;
    activeParaKey.value = null;
    activeDrawerMode.value = "toc";
}

function closeDrawer(): void {
    activeParaKey.value = null;
    activeDrawerMode.value = "paragraph";
}

function onParagraphClick(key: string, count: number): void {
    if (!bubblesOn.value) return;
    if (count > 0) {
        openParagraph(key);
        return;
    }
    mobileEmptyKey.value = mobileEmptyKey.value === key ? null : key;
}

function refreshAndKeepDraft(): void {
    showOutdated.value = false;
}

function submitDrawerComment(): void {
    const text = drawerDraft.value.trim();
    if (text === "" || activeParaKey.value === null || showOutdated.value) return;
    const key = activeParaKey.value;
    const prev = localParagraphThreads.value[key] ?? [];
    localParagraphThreads.value = {
        ...localParagraphThreads.value,
        [key]: [
            {
                id: `pc-new-${Date.now()}`,
                authorName: "沈砚",
                isWorkAuthor: true,
                body: text,
                createdLabel: "刚刚",
                replies: [],
            },
            ...prev,
        ],
    };
    drawerDraft.value = "";
}

function commentCountOf(key: string, base: number): number {
    const list = localParagraphThreads.value[key];
    if (!list) return base;
    const current = list.reduce((sum, t) => sum + (t.placeholderReason ? 0 : 1) + t.replies.length, 0);
    return Math.max(base, current);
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
    <div
        class="nr-page"
        :class="[`nr-page--${variant}`, {'is-drawer-open': drawerOpen, 'is-end-focus': endFocus}]"
        :style="{'--nr-reading-size': `${fontSize}px`}"
    >
        <div class="nr-scroll">
        <!-- 候选 B：常驻 48px 极简顶栏 + 底部 1.5px 进度线 -->
        <header v-if="variant === 'inline'" class="nr-topbar">
            <div class="nr-topbar__left">
                <a href="#work" class="nr-back" @click.prevent>
                    <span class="i-lucide-arrow-left nr-icon-sm" aria-hidden="true" />
                    <span class="nr-back__work">{{ SAMPLE_CHAPTER.workTitle }}</span>
                </a>
                <span class="nr-topbar__sep" aria-hidden="true">/</span>
                <span class="nr-topbar__chapter">{{ SAMPLE_CHAPTER.title }}</span>
            </div>

            <div class="nr-topbar__right">
                <Button variant="ghost" size="sm" icon-class="i-lucide-list" @click="openTocDrawer">目录</Button>
                <Button
                    :variant="bubblesOn ? 'secondary' : 'ghost'"
                    size="sm"
                    icon-class="i-lucide-message-square-text"
                    @click="bubblesOn = !bubblesOn"
                >
                    显示段评
                </Button>
                <Popover v-model:open="settingsOpen" align="end" label="阅读设置">
                    <template #trigger>
                        <Button variant="ghost" size="sm">Aa</Button>
                    </template>
                    <div class="nr-settings-pop">
                        <div class="nr-settings-pop__row">
                            <span class="nr-settings-pop__label">字号</span>
                            <SegmentedControl
                                v-model="fontSize"
                                :options="fontSizeOptions"
                                size="xs"
                                aria-label="正文字号"
                            />
                        </div>
                    </div>
                </Popover>
            </div>
            <div class="nr-progress-bar" aria-hidden="true"><span class="nr-progress-bar__fill" /></div>
        </header>

        <!-- 主舞台：候选 A 宽屏时纸面同宽左移与抽屉并读；候选 B 纸面绝对 0px 位移 -->
        <div class="nr-stage">
            <article class="nr-paper" :class="{'nr-paper--margin': variant === 'margin', 'nr-paper--inline': variant === 'inline'}">
                <!-- 候选 A 极简去顶栏时，稿面顶端留一行返回书名锚点；窄屏右侧兼作轻工具组避免右下浮条压字 -->
                <div v-if="variant === 'margin' && !endFocus" class="nr-paper-crumb">
                    <a href="#work" class="nr-paper-crumb__link" @click.prevent>
                        <span class="i-lucide-arrow-left nr-icon-xs" aria-hidden="true" />
                        <span>{{ SAMPLE_CHAPTER.workTitle }}</span>
                    </a>
                    <span class="nr-paper-crumb__vol">{{ SAMPLE_CHAPTER.volumeTitle }}</span>
                    <div class="nr-paper-crumb__tools" role="toolbar" aria-label="阅读工具">
                        <IconButton icon-class="i-lucide-list" size="sm" title="目录" aria-label="目录" @click="openTocDrawer" />
                        <IconButton
                            icon-class="i-lucide-message-square-text"
                            size="sm"
                            :variant="bubblesOn ? 'accent' : 'default'"
                            :title="bubblesOn ? '关闭段评' : '显示段评'"
                            :aria-label="bubblesOn ? '关闭段评' : '显示段评'"
                            @click="bubblesOn = !bubblesOn"
                        />
                        <Popover v-model:open="mobileSettingsOpen" align="end" label="阅读设置">
                            <template #trigger>
                                <Button variant="ghost" size="sm" class="nr-aa-btn">Aa</Button>
                            </template>
                            <div class="nr-settings-pop">
                                <div class="nr-settings-pop__row">
                                    <span class="nr-settings-pop__label">字号</span>
                                    <SegmentedControl
                                        v-model="fontSize"
                                        :options="fontSizeOptions"
                                        size="xs"
                                        aria-label="正文字号"
                                    />
                                </div>
                            </div>
                        </Popover>
                    </div>
                </div>

                <!-- 书扉章头 -->
                <header v-if="!endFocus" class="nr-ch-head">
                    <div
                        v-if="variant === 'inline' || variant === 'margin'"
                        class="nr-ch-head__vol"
                        :class="{'nr-ch-head__vol--mobile-only': variant === 'margin'}"
                    >
                        {{ SAMPLE_CHAPTER.volumeTitle }}
                    </div>
                    <h1 class="nr-ch-head__title">{{ SAMPLE_CHAPTER.title }}</h1>
                    <div class="nr-ch-head__rule" aria-hidden="true" />
                    <div class="nr-ch-head__meta">
                        <span>{{ SAMPLE_CHAPTER.wordCount.toLocaleString("zh-CN") }} 字</span>
                        <span aria-hidden="true">·</span>
                        <span>{{ SAMPLE_CHAPTER.publishedLabel }}</span>
                    </div>
                </header>

                <!-- 正文段落区 -->
                <div v-if="!endFocus" class="nr-prose">
                    <div
                        v-for="para in SAMPLE_PARAGRAPHS"
                        :key="para.key"
                        class="nr-para-wrap"
                        :class="{
                            'is-active': activeParaKey === para.key && activeDrawerMode === 'paragraph',
                            'is-mobile-picked': mobileEmptyKey === para.key,
                            'has-comments': commentCountOf(para.key, para.commentCount) > 0,
                        }"
                        @click="onParagraphClick(para.key, commentCountOf(para.key, para.commentCount))"
                    >
                        <div v-if="para.kind === 'callout'" class="nr-callout">
                            <div v-if="para.calloutTitle" class="nr-callout__title">{{ para.calloutTitle }}</div>
                            <p class="nr-p nr-p--callout">
                                <span v-html="para.html" />
                                <!-- 候选 B：段末行内角标 -->
                                <button
                                    v-if="variant === 'inline' && bubblesOn && commentCountOf(para.key, para.commentCount) > 0"
                                    type="button"
                                    class="nr-inline-bubble"
                                    :class="{'is-selected': activeParaKey === para.key}"
                                    :aria-label="`查看本段 ${commentCountOf(para.key, para.commentCount)} 条评论`"
                                    @click.stop="openParagraph(para.key)"
                                >
                                    {{ commentCountOf(para.key, para.commentCount) }}
                                </button>
                            </p>
                        </div>

                        <p v-else class="nr-p">
                            <span v-html="para.html" />
                            <!-- 候选 B（以及 390px 窄屏）：段末行内角标 -->
                            <button
                                v-if="bubblesOn && commentCountOf(para.key, para.commentCount) > 0"
                                type="button"
                                class="nr-inline-bubble"
                                :class="{
                                    'is-selected': activeParaKey === para.key,
                                    'nr-inline-bubble--mobile-only': variant === 'margin',
                                }"
                                :aria-label="`查看本段 ${commentCountOf(para.key, para.commentCount)} 条评论`"
                                @click.stop="openParagraph(para.key)"
                            >
                                {{ commentCountOf(para.key, para.commentCount) }}
                            </button>
                        </p>

                        <!-- 候选 A 桌面端：页边右缘批注列 -->
                        <div v-if="variant === 'margin' && bubblesOn" class="nr-margin-rail">
                            <button
                                v-if="commentCountOf(para.key, para.commentCount) > 0"
                                type="button"
                                class="nr-margin-bubble"
                                :class="{'is-selected': activeParaKey === para.key && activeDrawerMode === 'paragraph'}"
                                :aria-label="`查看本段 ${commentCountOf(para.key, para.commentCount)} 条评论`"
                                @click.stop="openParagraph(para.key)"
                            >
                                <span class="i-lucide-message-square nr-bubble-icon" aria-hidden="true" />
                                <span class="nr-bubble-num">{{ commentCountOf(para.key, para.commentCount) }}</span>
                            </button>
                            <button
                                v-else
                                type="button"
                                class="nr-margin-add"
                                title="写这一段的评论"
                                aria-label="写这一段的评论"
                                @click.stop="openParagraph(para.key)"
                            >
                                <span class="i-lucide-plus nr-bubble-icon" aria-hidden="true" />
                            </button>
                        </div>

                        <!-- 候选 B 桌面端 0 评论段：绝对定位在右页白，绝不撑高末行 -->
                        <button
                            v-if="variant === 'inline' && bubblesOn && commentCountOf(para.key, para.commentCount) === 0"
                            type="button"
                            class="nr-inline-add"
                            title="写这一段的评论"
                            aria-label="写这一段的评论"
                            @click.stop="openParagraph(para.key)"
                        >
                            <span class="i-lucide-plus nr-bubble-icon" aria-hidden="true" />
                        </button>
                    </div>
                </div>

                <!-- 章末：作者的话 + 上下章翻页 + 章末评论/改稿前的段评 -->
                <footer class="nr-ch-footer">
                    <aside class="nr-author-note" aria-label="作者的话">
                        <div class="nr-author-note__head">作者的话</div>
                        <p class="nr-author-note__body">{{ SAMPLE_CHAPTER.authorNote }}</p>
                    </aside>

                    <nav class="nr-pager" aria-label="章节翻页">
                        <a href="#prev" class="nr-pager__btn" @click.prevent>
                            <span class="i-lucide-arrow-left nr-icon-sm" aria-hidden="true" />
                            <span class="nr-pager__text">上一章</span>
                        </a>
                        <Button variant="ghost" size="sm" icon-class="i-lucide-list" @click="openTocDrawer">目录</Button>
                        <span class="nr-pager__btn is-disabled" aria-disabled="true">
                            <span class="nr-pager__text">已是最新章</span>
                        </span>
                    </nav>

                    <section class="nr-end-comments" aria-label="本章评论">
                        <div class="nr-end-tabs">
                            <Tabs v-model="endCommentTab" :items="endTabs" size="sm" aria-label="章末与历史段评" />
                        </div>

                        <div v-if="endCommentTab === 'chapter'" class="nr-end-panel">
                            <div class="nr-end-composer">
                                <Textarea
                                    v-model="chapterDraft"
                                    :rows="2"
                                    autosize
                                    :max-rows="5"
                                    placeholder="写下对这一章的想法"
                                />
                                <div class="nr-end-composer__foot">
                                    <Button variant="primary" size="sm" :disabled="chapterDraft.trim() === ''">发表评论</Button>
                                </div>
                            </div>

                            <div class="nr-threads">
                                <article v-for="thread in SAMPLE_CHAPTER_COMMENTS" :key="thread.id" class="nr-thread">
                                    <div v-if="thread.placeholderReason" class="nr-placeholder">
                                        {{ placeholderText(thread.placeholderReason) }}
                                    </div>
                                    <template v-else>
                                        <div class="nr-thread__head">
                                            <span class="nr-thread__author">{{ thread.authorName }}</span>
                                            <Badge v-if="thread.isWorkAuthor" size="sm" variant="outline" tone="neutral">作者</Badge>
                                            <Badge v-if="thread.pinned" size="sm" variant="soft" tone="accent">作者置顶</Badge>
                                            <span class="nr-thread__time">{{ thread.createdLabel }}</span>
                                        </div>
                                        <p class="nr-thread__body">{{ thread.body }}</p>
                                    </template>
                                    <div v-if="thread.replies.length > 0" class="nr-replies">
                                        <div v-for="reply in thread.replies" :key="reply.id" class="nr-reply">
                                            <div class="nr-thread__head">
                                                <span class="nr-thread__author">{{ reply.authorName }}</span>
                                                <Badge v-if="reply.isWorkAuthor" size="sm" variant="outline" tone="neutral">作者</Badge>
                                                <span class="nr-thread__time">{{ reply.createdLabel }}</span>
                                            </div>
                                            <p class="nr-thread__body">{{ reply.body }}</p>
                                        </div>
                                    </div>
                                </article>
                            </div>
                        </div>

                        <div v-else class="nr-end-panel">
                            <div class="nr-threads">
                                <article v-for="thread in SAMPLE_DETACHED_COMMENTS" :key="thread.id" class="nr-thread">
                                    <blockquote v-if="thread.anchorQuote" class="nr-quote-block">
                                        <p class="nr-quote-block__text">{{ thread.anchorQuote }}</p>
                                        <span v-if="thread.originVersionNo" class="nr-quote-block__ver">
                                            第 {{ thread.originVersionNo }} 版原文
                                        </span>
                                    </blockquote>
                                    <div class="nr-thread__head">
                                        <span class="nr-thread__author">{{ thread.authorName }}</span>
                                        <span class="nr-thread__time">{{ thread.createdLabel }}</span>
                                    </div>
                                    <p class="nr-thread__body">{{ thread.body }}</p>
                                    <div v-if="thread.replies.length > 0" class="nr-replies">
                                        <div v-for="reply in thread.replies" :key="reply.id" class="nr-reply">
                                            <div class="nr-thread__head">
                                                <span class="nr-thread__author">{{ reply.authorName }}</span>
                                                <Badge v-if="reply.isWorkAuthor" size="sm" variant="outline" tone="neutral">作者</Badge>
                                                <span class="nr-thread__time">{{ reply.createdLabel }}</span>
                                            </div>
                                            <p class="nr-thread__body">{{ reply.body }}</p>
                                        </div>
                                    </div>
                                </article>
                            </div>
                        </div>
                    </section>
                </footer>
            </article>

            <!-- 段评 / 目录面板：候选 A 宽屏并栏停靠；候选 B 磨砂覆右；390px 底部抽屉 -->
            <aside
                v-if="drawerOpen"
                class="nr-drawer nb-ui-popover-surface nb-ui-dialog-surface nb-ui-drawer-surface"
                :class="{'nr-drawer--docked': variant === 'margin', 'nr-drawer--overlay': variant === 'inline'}"
                role="dialog"
                aria-label="段落评论"
            >
                <div class="nr-drawer__head">
                    <div class="nr-drawer__title-group">
                        <template v-if="activeDrawerMode === 'toc'">
                            <span class="nr-drawer__title">目录</span>
                        </template>
                        <template v-else-if="activeDrawerMode === 'detached'">
                            <button
                                v-if="activeParaKey"
                                type="button"
                                class="nr-drawer__back"
                                @click="activeDrawerMode = 'paragraph'"
                            >
                                <span class="i-lucide-arrow-left nr-icon-xs" aria-hidden="true" />
                                <span>返回本段</span>
                            </button>
                            <span class="nr-drawer__title">改稿前的段评</span>
                            <span class="nr-drawer__count">{{ detachedCount }}</span>
                        </template>
                        <template v-else>
                            <span class="nr-drawer__title">段评</span>
                            <span v-if="currentParagraph" class="nr-drawer__count">
                                {{ commentCountOf(currentParagraph.key, currentParagraph.commentCount) }}
                            </span>
                        </template>
                    </div>

                    <div class="nr-drawer__head-right">
                        <button
                            v-if="activeDrawerMode === 'paragraph' && detachedCount > 0"
                            type="button"
                            class="nr-drawer__switch"
                            @click="activeDrawerMode = 'detached'"
                        >
                            改稿前 {{ detachedCount }}
                        </button>
                        <IconButton
                            icon-class="i-lucide-x"
                            size="sm"
                            aria-label="关闭面板"
                            @click="closeDrawer"
                        />
                    </div>
                </div>

                <!-- 快速目录 -->
                <div v-if="activeDrawerMode === 'toc'" class="nr-drawer__body">
                    <div v-for="vol in FEATURED_VOLUMES" :key="vol.id ?? '__pre'" class="nr-toc-group">
                        <div class="nr-toc-group__title">{{ vol.title }}</div>
                        <a
                            v-for="ch in vol.chapters"
                            :key="ch.id"
                            href="#chapter"
                            class="nr-toc-item"
                            :class="{'is-current': ch.id === SAMPLE_CHAPTER.id}"
                            @click.prevent="closeDrawer"
                        >
                            <span class="nr-toc-item__name">{{ ch.title }}</span>
                            <span class="nr-toc-item__words">{{ ch.wordCount }}</span>
                        </a>
                    </div>
                </div>

                <!-- 段落评论 / 改稿前段评流 -->
                <template v-else>
                    <div class="nr-drawer__body">
                        <blockquote
                            v-if="activeDrawerMode === 'paragraph' && currentParagraph"
                            class="nr-quote-block nr-quote-block--drawer"
                        >
                            <p class="nr-quote-block__text">{{ currentParagraph.plainQuote }}</p>
                        </blockquote>

                        <EmptyState
                            v-if="activeThreads.length === 0"
                            icon-class="i-lucide-message-square"
                            title="这一段还没有评论"
                        />

                        <div v-else class="nr-threads">
                            <article v-for="thread in activeThreads" :key="thread.id" class="nr-thread">
                                <blockquote
                                    v-if="activeDrawerMode === 'detached' && thread.anchorQuote"
                                    class="nr-quote-block"
                                >
                                    <p class="nr-quote-block__text">{{ thread.anchorQuote }}</p>
                                    <span v-if="thread.originVersionNo" class="nr-quote-block__ver">
                                        第 {{ thread.originVersionNo }} 版原文
                                    </span>
                                </blockquote>

                                <div v-if="thread.placeholderReason" class="nr-placeholder">
                                    {{ placeholderText(thread.placeholderReason) }}
                                </div>
                                <template v-else>
                                    <div class="nr-thread__head">
                                        <span class="nr-thread__author">{{ thread.authorName }}</span>
                                        <Badge v-if="thread.isWorkAuthor" size="sm" variant="outline" tone="neutral">作者</Badge>
                                        <Badge v-if="thread.pinned" size="sm" variant="soft" tone="accent">作者置顶</Badge>
                                        <span class="nr-thread__time">{{ thread.createdLabel }}</span>
                                    </div>
                                    <p class="nr-thread__body">{{ thread.body }}</p>
                                    <div class="nr-thread__actions">
                                        <Button variant="ghost" size="sm" class="nr-inline-btn">回复</Button>
                                    </div>
                                </template>

                                <div v-if="thread.replies.length > 0" class="nr-replies">
                                    <div v-for="reply in thread.replies" :key="reply.id" class="nr-reply">
                                        <div class="nr-thread__head">
                                            <span class="nr-thread__author">{{ reply.authorName }}</span>
                                            <Badge v-if="reply.isWorkAuthor" size="sm" variant="outline" tone="neutral">作者</Badge>
                                            <span v-if="reply.replyToName" class="nr-reply-to">回复 {{ reply.replyToName }}</span>
                                            <span class="nr-thread__time">{{ reply.createdLabel }}</span>
                                        </div>
                                        <p class="nr-thread__body">{{ reply.body }}</p>
                                    </div>
                                </div>
                            </article>
                        </div>
                    </div>

                    <!-- 底部发表栏（仅本段模式；预留 409 revision_outdated 原地提示槽，零丢草稿） -->
                    <div v-if="activeDrawerMode === 'paragraph'" class="nr-drawer__composer">
                        <div v-if="showOutdated" class="nr-outdated-row" role="alert">
                            <span class="nr-outdated-row__text">本章刚有更新，刷新正文后即可继续发表</span>
                            <Button variant="secondary" size="sm" @click="refreshAndKeepDraft">刷新并保留草稿</Button>
                        </div>
                        <Textarea
                            v-model="drawerDraft"
                            :rows="2"
                            autosize
                            :max-rows="5"
                            :maxlength="2000"
                            placeholder="写下对这一段的评论"
                        />
                        <div class="nr-drawer__composer-foot">
                            <span class="nr-drawer__ver-hint">第 {{ SAMPLE_CHAPTER.versionNo }} 版</span>
                            <Button
                                variant="primary"
                                size="sm"
                                :disabled="drawerDraft.trim() === '' || showOutdated"
                                @click="submitDrawerComment"
                            >
                                发表评论
                            </Button>
                        </div>
                    </div>
                </template>
            </aside>
        </div>
        </div>

        <!-- 候选 A 桌面端：右下角低饱和磨砂轻浮工具组（去顶栏，95% 视口归还稿面） -->
        <div
            v-if="variant === 'margin' && !drawerOpen && !mobileSelectedParagraph"
            class="nr-corner-tools"
            role="toolbar"
            aria-label="阅读工具"
        >
            <IconButton icon-class="i-lucide-list" size="sm" title="目录" aria-label="目录" @click="openTocDrawer" />
            <IconButton
                icon-class="i-lucide-message-square-text"
                size="sm"
                :variant="bubblesOn ? 'accent' : 'default'"
                :title="bubblesOn ? '关闭段评' : '显示段评'"
                :aria-label="bubblesOn ? '关闭段评' : '显示段评'"
                @click="bubblesOn = !bubblesOn"
            />
            <Popover v-model:open="settingsOpen" side="top" align="end" label="阅读设置">
                <template #trigger>
                    <Button variant="ghost" size="sm" class="nr-aa-btn">Aa</Button>
                </template>
                <div class="nr-settings-pop">
                    <div class="nr-settings-pop__row">
                        <span class="nr-settings-pop__label">字号</span>
                        <SegmentedControl
                            v-model="fontSize"
                            :options="fontSizeOptions"
                            size="xs"
                            aria-label="正文字号"
                        />
                    </div>
                </div>
            </Popover>
        </div>

        <!-- 390px 手机端轻点 0 评论段落：两段式底部 44px 磨砂轻确认条，杜绝误触弹键盘 -->
        <div
            v-if="mobileSelectedParagraph && !drawerOpen"
            class="nr-mobile-tap-bar"
            role="region"
            aria-label="段落快捷操作"
        >
            <span class="nr-mobile-tap-bar__quote">{{ mobileSelectedParagraph.plainQuote }}</span>
            <Button variant="primary" size="sm" @click="openParagraph(mobileSelectedParagraph.key)">写这一段的评论</Button>
            <IconButton icon-class="i-lucide-x" size="sm" aria-label="取消选择" @click="mobileEmptyKey = null" />
        </div>
    </div>
</template>

<style scoped>
.nr-page {
    container-type: size;
    position: relative;
    width: 100%;
    height: 100%;
    overflow: hidden;
    background: var(--bg-main);
    color: var(--text-main);
    font-family: var(--font-ui);
    font-size: var(--text-sm);
    line-height: var(--leading-ui);
}

.nr-scroll {
    width: 100%;
    height: 100%;
    overflow-y: auto;
}

/* ---- 候选 B 常驻 48px 极简顶栏 ---- */
.nr-topbar {
    position: sticky;
    top: 0;
    z-index: 20;
    height: 48px;
    padding: 0 20px;
    background: var(--toolbar-surface);
    backdrop-filter: var(--overlay-blur);
    border-bottom: 1px solid var(--divider);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
}

.nr-topbar__left {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
}

.nr-back {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    color: var(--text-secondary);
    text-decoration: none;
    white-space: nowrap;
    flex-shrink: 0;
}

.nr-back:hover {
    color: var(--text-main);
}

.nr-back__work {
    font-weight: 500;
}

.nr-topbar__sep {
    color: var(--text-muted);
}

.nr-topbar__chapter {
    font-size: var(--text-xs);
    color: var(--text-muted);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.nr-topbar__right {
    display: flex;
    align-items: center;
    gap: 4px;
    flex-shrink: 0;
}

.nr-progress-bar {
    position: absolute;
    left: 0;
    right: 0;
    bottom: -1px;
    height: 1.5px;
    background: transparent;
}

.nr-progress-bar__fill {
    display: block;
    width: 38%;
    height: 100%;
    background: var(--accent-main);
    opacity: 0.72;
}

.nr-icon-sm {
    width: 15px;
    height: 15px;
}

.nr-icon-xs {
    width: 14px;
    height: 14px;
}

/* ---- 阅读主舞台 ---- */
.nr-stage {
    position: relative;
    display: flex;
    justify-content: center;
    align-items: flex-start;
    padding: 28px 24px 64px;
    gap: 16px;
}

.nr-page--inline .nr-stage {
    padding-top: 24px;
}

/* 暖纸稿面：整站唯一用力处 */
.nr-paper {
    background: var(--page-surface, var(--bg-panel));
    border: 1px solid var(--border-color);
    border-radius: var(--radius-panel);
    box-shadow: var(--page-lift, var(--shell-card-shadow));
    color: var(--text-main);
    flex-shrink: 0;
    transition: transform var(--motion-layout) var(--ease-layout);
}

.nr-paper--margin {
    width: 760px;
    padding: 44px 96px 56px 86px;
}

.nr-paper--inline {
    width: 720px;
    padding: 44px 71px 56px;
}

.nr-paper-crumb {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    margin-bottom: 24px;
    font-size: var(--text-xs);
    color: var(--text-muted);
}

.nr-paper-crumb__link {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    color: var(--text-secondary);
    text-decoration: none;
    min-width: 0;
}

.nr-paper-crumb__link:hover {
    color: var(--text-main);
}

.nr-paper-crumb__tools {
    display: none;
    align-items: center;
    gap: 2px;
    flex-shrink: 0;
}

.nr-ch-head {
    margin-bottom: 32px;
}

.nr-ch-head__vol {
    font-size: var(--text-xs);
    color: var(--text-muted);
    margin-bottom: 6px;
}

.nr-ch-head__vol--mobile-only {
    display: none;
}
.nr-ch-head__title {
    margin: 0;
    font-family: var(--font-display);
    font-size: 26px;
    font-weight: 600;
    line-height: 1.38;
    color: var(--text-main);
}

.nr-ch-head__rule {
    width: 48px;
    height: 1px;
    background: var(--page-rule);
    margin: 16px 0 12px;
}

.nr-ch-head__meta {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: var(--text-xs);
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
}

/* ---- 正文排版 ---- */
.nr-prose {
    font-family: var(--font-display);
    font-size: var(--nr-reading-size, 17px);
    line-height: 1.9;
    color: var(--text-main);
}

.nr-para-wrap {
    position: relative;
    margin-bottom: 1.15em;
    border-radius: 4px;
    transition: background-color var(--motion-fast);
}

.nr-para-wrap.is-active::before {
    content: "";
    position: absolute;
    top: 4px;
    bottom: 4px;
    left: -14px;
    width: 2px;
    border-radius: 2px;
    background: var(--accent-main);
}

.nr-para-wrap.is-mobile-picked {
    background: var(--accent-bg);
    padding: 4px 10px;
    margin-inline: -10px;
}

.nr-p {
    margin: 0;
    text-indent: 2em;
}

.nr-p :deep(em) {
    font-style: normal;
    font-family: var(--font-emphasis);
}

.nr-p :deep(ruby rt) {
    font-family: var(--font-ui);
    font-size: 0.58em;
    color: var(--text-muted);
}

.nr-callout {
    margin: 1.25em 0;
    padding: 14px 18px;
    background: var(--bg-subtle);
    border-left: 2px solid var(--page-rule);
    border-radius: 0 6px 6px 0;
}

.nr-callout__title {
    font-family: var(--font-ui);
    font-size: var(--text-xs);
    color: var(--text-muted);
    margin-bottom: 6px;
}

.nr-p--callout {
    text-indent: 0;
    font-family: var(--font-emphasis);
    font-size: 0.96em;
    color: var(--text-secondary);
}

/* ---- 候选 A：页边批注气泡 ---- */
.nr-margin-rail {
    position: absolute;
    top: 3px;
    right: -72px;
    width: 54px;
    display: flex;
    justify-content: flex-start;
}

.nr-margin-bubble {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    height: 24px;
    padding: 0 7px;
    border: 1px solid var(--border-color);
    border-radius: var(--radius-control);
    background: var(--bg-subtle);
    color: var(--text-secondary);
    font-family: var(--font-ui);
    font-size: var(--text-2xs);
    font-variant-numeric: tabular-nums;
    cursor: pointer;
    transition: background-color var(--motion-fast), border-color var(--motion-fast), color var(--motion-fast);
}

.nr-margin-bubble:hover {
    border-color: var(--border-strong);
    color: var(--text-main);
    background: var(--bg-hover);
}

.nr-margin-bubble.is-selected {
    background: var(--accent-bg);
    border-color: var(--border-accent);
    color: var(--accent-text);
}

.nr-margin-add {
    width: 24px;
    height: 24px;
    border: 1px solid var(--border-color);
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--text-muted);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    opacity: 0;
    transition: opacity var(--motion-fast), background-color var(--motion-fast), color var(--motion-fast);
}

.nr-para-wrap:hover .nr-margin-add,
.nr-margin-add:focus-visible {
    opacity: 1;
}

.nr-margin-add:hover {
    background: var(--bg-hover);
    color: var(--text-main);
}

.nr-bubble-icon {
    width: 12px;
    height: 12px;
}

/* ---- 候选 B：段末行内角标 ---- */
.nr-inline-bubble {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    vertical-align: middle;
    min-width: 24px;
    height: 24px;
    margin-left: 6px;
    padding: 0 7px;
    text-indent: 0;
    border: 1px solid var(--border-color);
    border-radius: var(--radius-control);
    background: var(--bg-subtle);
    color: var(--text-secondary);
    font-family: var(--font-ui);
    font-size: var(--text-2xs);
    font-variant-numeric: tabular-nums;
    line-height: 1;
    cursor: pointer;
    transition: background-color var(--motion-fast), border-color var(--motion-fast), color var(--motion-fast);
}

.nr-inline-bubble:hover {
    border-color: var(--border-strong);
    color: var(--text-main);
}

.nr-inline-bubble.is-selected {
    background: var(--accent-bg);
    border-color: var(--border-accent);
    color: var(--accent-text);
}

.nr-inline-bubble--mobile-only {
    display: none;
}

/* 候选 B 0 评论段悬停入口：绝对定位右页白，严禁撑高末行 */
.nr-inline-add {
    position: absolute;
    right: -40px;
    bottom: 4px;
    width: 24px;
    height: 24px;
    border: 1px solid var(--border-color);
    border-radius: var(--radius-control);
    background: var(--bg-subtle);
    color: var(--text-muted);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    opacity: 0;
    transition: opacity var(--motion-fast), color var(--motion-fast);
}

.nr-para-wrap:hover .nr-inline-add,
.nr-inline-add:focus-visible {
    opacity: 1;
}

.nr-inline-add:hover {
    color: var(--text-main);
}

/* ---- 章末作者的话 + 翻页 + 章末评论 ---- */
.nr-ch-footer {
    margin-top: 40px;
}

.is-end-focus .nr-ch-footer {
    margin-top: 0;
}

.nr-author-note {
    padding: 16px 0;
    border-top: 1px solid var(--page-rule);
    border-bottom: 1px solid var(--page-rule);
}

.nr-author-note__head {
    font-family: var(--font-ui);
    font-size: var(--text-xs);
    color: var(--text-muted);
    margin-bottom: 6px;
}

.nr-author-note__body {
    margin: 0;
    font-family: var(--font-emphasis);
    font-size: 15px;
    line-height: 1.75;
    color: var(--text-secondary);
}

.nr-pager {
    margin: 24px 0 32px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
}

.nr-pager__btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 34px;
    padding: 0 12px;
    border-radius: var(--radius-control);
    border: 1px solid var(--border-color);
    background: var(--bg-subtle);
    color: var(--text-main);
    text-decoration: none;
    font-size: var(--text-sm);
    transition: background-color var(--motion-fast);
}

.nr-pager__btn:hover:not(.is-disabled) {
    background: var(--bg-hover);
}

.nr-pager__btn.is-disabled {
    color: var(--text-muted);
    opacity: 0.65;
    cursor: default;
}

.nr-end-comments {
    border-top: 1px solid var(--divider);
    padding-top: 12px;
}

.nr-end-panel {
    padding-top: 16px;
}

.nr-end-composer {
    padding-bottom: 16px;
    border-bottom: 1px solid var(--divider);
}

.nr-end-composer__foot {
    margin-top: 8px;
    display: flex;
    justify-content: flex-end;
}

/* ---- 段评 / 目录面板 ---- */
.nr-drawer {
    width: 400px;
    flex-shrink: 0;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    border-radius: var(--radius-panel);
}

/* 候选 A：宽屏停靠纸面右侧并读（使用极轻停靠影） */
.nr-drawer--docked {
    position: sticky;
    top: 28px;
    height: calc(100cqh - 56px);
    max-height: calc(100cqh - 56px);
    background-color: var(--bg-panel);
    backdrop-filter: none;
    box-shadow: var(--shell-card-shadow);
    border: 1px solid var(--border-color);
}

/* 候选 B：贴视口右缘磨砂覆盖，暖纸绝对 0px 位移 */
.nr-drawer--overlay {
    position: fixed;
    top: 56px;
    right: 12px;
    bottom: 12px;
    z-index: 30;
}

.nr-drawer__head {
    height: 48px;
    padding: 0 12px 0 16px;
    border-bottom: 1px solid var(--divider);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-shrink: 0;
}

.nr-drawer__title-group {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
}

.nr-drawer__title {
    font-size: var(--text-sm);
    font-weight: 600;
    color: var(--text-main);
}

.nr-drawer__count {
    font-size: var(--text-xs);
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
}

.nr-drawer__back {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    height: 26px;
    padding: 0 6px;
    border: 0;
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--text-secondary);
    font-family: var(--font-ui);
    font-size: var(--text-xs);
    cursor: pointer;
}

.nr-drawer__back:hover {
    background: var(--overlay-item-active);
    color: var(--text-main);
}

.nr-drawer__head-right {
    display: flex;
    align-items: center;
    gap: 4px;
}

.nr-drawer__switch {
    height: 26px;
    padding: 0 8px;
    border: 0;
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--text-muted);
    font-family: var(--font-ui);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    cursor: pointer;
}

.nr-drawer__switch:hover {
    background: var(--overlay-item-active);
    color: var(--text-main);
}

.nr-drawer__body {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 14px 16px;
}

.nr-quote-block {
    margin: 0 0 12px;
    padding: 8px 12px;
    border-left: 2px solid var(--page-rule);
    background: var(--bg-subtle);
    border-radius: 0 6px 6px 0;
}

.nr-quote-block--drawer {
    margin-bottom: 14px;
}

.nr-quote-block__text {
    margin: 0;
    font-family: var(--font-emphasis);
    font-size: 13px;
    line-height: 1.65;
    color: var(--text-secondary);
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
}

.nr-quote-block__ver {
    display: inline-block;
    margin-top: 4px;
    font-family: var(--font-ui);
    font-size: var(--text-2xs);
    color: var(--text-muted);
}

.nr-threads {
    display: flex;
    flex-direction: column;
}

.nr-thread {
    padding: 12px 0;
}

.nr-thread + .nr-thread {
    border-top: 1px solid var(--divider);
}

.nr-thread__head {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 6px;
    font-size: var(--text-xs);
}

.nr-thread__author {
    font-weight: 500;
    color: var(--text-main);
}

.nr-reply-to {
    color: var(--text-muted);
}

.nr-thread__time {
    margin-left: auto;
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
}

.nr-thread__body {
    margin: 5px 0 0;
    font-size: var(--text-sm);
    line-height: 1.6;
    color: var(--text-main);
}

.nr-thread__actions {
    margin-top: 4px;
    margin-left: -8px;
}

.nr-inline-btn {
    height: 24px;
    font-size: var(--text-xs);
    color: var(--text-muted);
}

.nr-placeholder {
    font-size: var(--text-xs);
    color: var(--text-muted);
    padding: 2px 0;
}

.nr-replies {
    margin-top: 8px;
    margin-left: 12px;
    padding-left: 12px;
    border-left: 1px solid var(--divider);
    display: flex;
    flex-direction: column;
    gap: 10px;
}

.nr-drawer__composer {
    padding: 12px 16px 14px;
    border-top: 1px solid var(--divider);
    background: var(--bg-panel);
    flex-shrink: 0;
}

.nr-outdated-row {
    margin-bottom: 10px;
    padding: 8px 10px;
    border-radius: var(--radius-control);
    background: var(--status-warning-bg);
    border: 1px solid var(--status-warning-border);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
}

.nr-outdated-row__text {
    font-size: var(--text-xs);
    color: var(--text-main);
    line-height: 1.45;
}

.nr-drawer__composer-foot {
    margin-top: 8px;
    display: flex;
    align-items: center;
    justify-content: space-between;
}

.nr-drawer__ver-hint {
    font-size: var(--text-2xs);
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
}

/* ---- 快速目录抽屉 ---- */
.nr-toc-group + .nr-toc-group {
    margin-top: 14px;
    padding-top: 12px;
    border-top: 1px solid var(--divider);
}

.nr-toc-group__title {
    font-size: var(--text-xs);
    font-weight: 500;
    color: var(--text-muted);
    margin-bottom: 6px;
}

.nr-toc-item {
    height: 34px;
    padding: 0 8px;
    border-radius: var(--radius-control);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    text-decoration: none;
    color: var(--text-main);
    font-size: var(--text-xs);
}

.nr-toc-item:hover {
    background: var(--overlay-item-active);
}

.nr-toc-item.is-current {
    background: var(--accent-bg);
    color: var(--accent-text);
    font-weight: 500;
}

.nr-toc-item__name {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.nr-toc-item__words {
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
    flex-shrink: 0;
}

/* ---- 候选 A 右下角低饱和磨砂轻浮组 ---- */
.nr-corner-tools {
    position: absolute;
    right: 24px;
    bottom: 24px;
    z-index: 25;
    padding: 4px;
    border-radius: var(--radius-panel);
    border: 1px solid var(--border-color);
    background: var(--overlay-surface);
    backdrop-filter: var(--overlay-blur);
    box-shadow: 0 1px 2px color-mix(in srgb, var(--shadow-color) 12%, transparent);
    display: flex;
    align-items: center;
    gap: 2px;
}

.nr-aa-btn {
    height: 26px;
    padding: 0 8px;
    font-family: var(--font-display);
}

.nr-settings-pop {
    min-width: 220px;
}

.nr-settings-pop__row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
}

.nr-settings-pop__label {
    font-size: var(--text-xs);
    color: var(--text-secondary);
}

/* ---- 390px 手机端底部轻确认条 ---- */
.nr-mobile-tap-bar {
    position: absolute;
    left: 12px;
    right: 12px;
    bottom: 12px;
    z-index: 35;
    height: 46px;
    padding: 0 8px 0 12px;
    border-radius: var(--radius-panel);
    border: 1px solid var(--border-color);
    background: var(--overlay-surface);
    backdrop-filter: var(--overlay-blur);
    box-shadow: var(--elevation-popover);
    display: flex;
    align-items: center;
    gap: 8px;
}

.nr-mobile-tap-bar__quote {
    flex: 1;
    min-width: 0;
    font-size: var(--text-xs);
    color: var(--text-secondary);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

/* ---- 中屏（769px–1179px）：候选 A 抽屉自动退化为右侧覆盖 ---- */
@container (max-width: 1179px) {
    .nr-drawer--docked {
        position: fixed;
        top: 12px;
        right: 12px;
        bottom: 12px;
        max-height: none;
        z-index: 30;
        background-color: var(--overlay-surface);
        backdrop-filter: var(--overlay-blur);
        box-shadow: var(--elevation-dialog);
    }
}

/* ---- 390px 手机端 ---- */
@container (max-width: 720px) {
    .nr-topbar {
        padding: 0 12px;
    }

    .nr-topbar__sep,
    .nr-topbar__chapter {
        display: none;
    }

    .nr-stage {
        padding: 0 0 76px;
    }

    .nr-page--inline .nr-stage {
        padding-top: 0;
    }

    .nr-paper--margin,
    .nr-paper--inline {
        width: 100%;
        border: 0;
        border-radius: 0;
        box-shadow: none;
        padding: 14px 18px 40px;
    }

    .nr-paper-crumb {
        margin-bottom: 16px;
    }

    .nr-paper-crumb__vol {
        display: none;
    }

    .nr-paper-crumb__tools {
        display: flex;
    }

    .nr-ch-head__vol--mobile-only {
        display: block;
    }

    .nr-ch-head__title {
        font-size: 22px;
    }

    .nr-margin-rail,
    .nr-inline-add {
        display: none;
    }

    .nr-inline-bubble--mobile-only {
        display: inline-flex;
    }

    .nr-drawer--docked,
    .nr-drawer--overlay {
        position: fixed;
        top: auto;
        left: 0;
        right: 0;
        bottom: 0;
        width: 100%;
        max-height: 76%;
        border-radius: var(--radius-dialog) var(--radius-dialog) 0 0;
        border-left: 0;
        border-right: 0;
        border-bottom: 0;
        background-color: var(--bg-panel);
        backdrop-filter: none;
        box-shadow: var(--elevation-dialog);
        z-index: 35;
    }

    .nr-corner-tools {
        display: none;
    }

    .nr-outdated-row {
        flex-direction: column;
        align-items: flex-start;
    }
}
</style>
