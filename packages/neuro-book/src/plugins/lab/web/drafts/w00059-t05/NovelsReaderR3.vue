<script setup lang="ts">
/**
 * w00059 t05 第 3 轮静态稿：沉浸阅读页精修 + 读者入口/切章/翻页动效 + 可选横排分页模式。
 *
 * 整站唯一视觉用力处（零字面 hex，全部消费 `nbook` 亮/暗配色与排版/动效 token）：
 * - 纸面书房感：4px 锐纸角、右底双层轻书叠影、顶部 `30px` 书眉与底部 `30px` 书脚、顶灯径向微光、
 *   停靠抽屉退至 `--bg-sidebar` 拉开“纸亮、器退”层级；正文消费 `--page-ink`、`--reading-measure`
 *   与中文两端对齐/标点挤压；去框化页边批注（淡墨数字 + 短底线，热区 >= 28×28）。
 * - 章扉双候选：`left`（左齐轻书扉，Fraunces 小号 `CH. 14`）vs `centered`（居中典籍章扉，Fraunces 大号 `14`）。
 * - 可选横排分页双候选：`scroll`（默认连续滚动）| `paged-single`（单页居中）| `paged-spread`（双页对开，
 *   左页批注在左页白、右页在右页白，开抽屉或 <1160px 自动退单页）。
 * - 动效（仅动 `transform` / `opacity`，消费 `--motion-*` / `--ease-layout`，尊重 `prefers-reduced-motion`）：
 *   详情 → 阅读展纸入场、滚动纵向切章、分页横向翻页 + 中缝折影脉冲。
 * - 零位移段评抽屉：`409 revision_outdated` 收进常驻 `44px` 底部状态轨，彻底消除 `v-if` 插拔位移。
 */

import {
    Badge,
    Button,
    EmptyState,
    IconButton,
    Popover,
    SegmentedControl,
    Tabs,
    Textarea,
} from "@notnotype/nb-ui/components";
import type {SegmentedControlOption, SegmentedControlValue, TabsItem} from "@notnotype/nb-ui/components";
import {computed, onBeforeUnmount, onMounted, ref, watch} from "vue";

import {
    FEATURED_VOLUMES,
    FEATURED_WORK,
    SAMPLE_CHAPTER_COMMENTS,
    SAMPLE_DETACHED_COMMENTS,
    formatWordCount,
    type SampleCommentThread,
} from "./samples";
import {
    READER_CHAPTERS_R3,
    paginateChapterParagraphs,
    type ReaderChapterR3,
    type ReaderPageSlice,
} from "./samples-r3";

const props = withDefaults(
    defineProps<{
        /** 初始视图："reader" 阅读页 | "detail" 精装作品详情入口（可点「继续阅读」实测展纸过渡）。 */
        initialView?: "reader" | "detail";
        /** 阅读模式："scroll" 连续滚动 | "paged-single" 单页居中 | "paged-spread" 双页对开。 */
        readingMode?: "scroll" | "paged-single" | "paged-spread";
        /** 章扉版式候选："left" 左齐轻书扉 | "centered" 居中典籍章扉。 */
        folioStyle?: "left" | "centered";
        /** 初始章节 id："ch-13" | "ch-14" | "ch-15"。 */
        initialChapterId?: string;
        /** 分页模式初始页码（0 基）。 */
        initialPageIndex?: number;
        /** 初始打开哪一段的段评抽屉；null 为安静阅读态。 */
        openParagraphKey?: string | null;
        /** 抽屉模式："paragraph" | "detached" | "toc"。 */
        drawerMode?: "paragraph" | "detached" | "toc";
        /** 是否开启段评气泡；false 为纯享阅读态。 */
        showBubbles?: boolean;
        /** 是否演示段评抽屉 `409 revision_outdated` 零位移固定状态槽。 */
        outdatedError?: boolean;
    }>(),
    {
        initialView: "reader",
        readingMode: "scroll",
        folioStyle: "left",
        initialChapterId: "ch-14",
        initialPageIndex: 0,
        openParagraphKey: null,
        drawerMode: "paragraph",
        showBubbles: true,
        outdatedError: false,
    },
);

const rootEl = ref<HTMLElement | null>(null);
const containerWidth = ref(1440);
let resizeObserver: ResizeObserver | null = null;

const currentView = ref<"reader" | "detail">(props.initialView);
const mode = ref<"scroll" | "paged-single" | "paged-spread">(props.readingMode);
const folio = ref<"left" | "centered">(props.folioStyle);
const bubblesOn = ref(props.showBubbles);
const fontSize = ref<number>(17);
const chapterIdx = ref(
    Math.max(
        0,
        READER_CHAPTERS_R3.findIndex((c) => c.id === props.initialChapterId),
    ),
);
const pageIndex = ref(props.initialPageIndex);
const turnDirection = ref<"forward" | "backward">("forward");
const creasePulse = ref(false);
let creaseTimer: ReturnType<typeof setTimeout> | null = null;

const activeParaKey = ref<string | null>(props.openParagraphKey);
const activeDrawerMode = ref<"paragraph" | "detached" | "toc">(props.drawerMode);
const mobileEmptyKey = ref<string | null>(null);
const endCommentTab = ref<string>("chapter");
const showOutdated = ref(props.outdatedError);
const drawerDraft = ref(
    props.outdatedError ? "这一处红铅笔批注其实早在第二章的账簿页边就埋过伏笔。" : "",
);
const chapterDraft = ref("");
const settingsOpen = ref(false);
const mobileSettingsOpen = ref(false);
const replayKey = ref(0);

const localThreads = ref<Record<string, SampleCommentThread[]>>(
    Object.fromEntries(
        READER_CHAPTERS_R3.flatMap((ch) => ch.paragraphs.map((p) => [p.key, [...p.threads]])),
    ),
);

const fontSizeOptions: SegmentedControlOption[] = [
    {value: 16, label: "16"},
    {value: 17, label: "17"},
    {value: 19, label: "19"},
    {value: 21, label: "21"},
];

const modeOptions: SegmentedControlOption[] = [
    {value: "scroll", label: "滚动"},
    {value: "paged-single", label: "单页"},
    {value: "paged-spread", label: "对开"},
];

const folioOptions: SegmentedControlOption[] = [
    {value: "left", label: "左齐"},
    {value: "centered", label: "居中"},
];

const currentChapter = computed<ReaderChapterR3>(
    () => READER_CHAPTERS_R3[chapterIdx.value] ?? READER_CHAPTERS_R3[1],
);
const prevChapter = computed<ReaderChapterR3 | null>(
    () => READER_CHAPTERS_R3[chapterIdx.value - 1] ?? null,
);
const nextChapter = computed<ReaderChapterR3 | null>(
    () => READER_CHAPTERS_R3[chapterIdx.value + 1] ?? null,
);

const drawerOpen = computed(
    () =>
        activeParaKey.value !== null ||
        activeDrawerMode.value === "toc" ||
        (activeDrawerMode.value === "detached" && props.openParagraphKey !== null),
);

// 宽屏对开态在打开段评抽屉或容器宽度 < 1160px 时自动优雅退回单页居中
const effectiveSpread = computed(
    () => mode.value === "paged-spread" && !drawerOpen.value && containerWidth.value >= 1160,
);
const isPaged = computed(() => mode.value === "paged-single" || mode.value === "paged-spread");

const pageLayout = computed(() => {
    const scale = 17 / fontSize.value;
    if (containerWidth.value <= 520) {
        return {capacity: Math.round(620 * scale), charsPerLine: Math.round(20 * scale)};
    }
    if (effectiveSpread.value) {
        return {capacity: Math.round(620 * scale), charsPerLine: Math.round(28 * scale)};
    }
    return {capacity: Math.round(635 * scale), charsPerLine: Math.round(35 * scale)};
});

const pages = computed<readonly ReaderPageSlice[]>(() =>
    paginateChapterParagraphs(
        currentChapter.value,
        pageLayout.value.capacity,
        pageLayout.value.charsPerLine,
    ),
);

const stepSize = computed(() => (effectiveSpread.value ? 2 : 1));
const clampedPageIndex = computed(() => {
    const maxStart = Math.max(0, pages.value.length - 1);
    const raw = Math.min(Math.max(0, pageIndex.value), maxStart);
    return effectiveSpread.value ? raw - (raw % 2) : raw;
});

const leftPage = computed<ReaderPageSlice>(() => pages.value[clampedPageIndex.value] ?? pages.value[0]);
const rightPage = computed<ReaderPageSlice | null>(() =>
    effectiveSpread.value ? (pages.value[clampedPageIndex.value + 1] ?? null) : null,
);

const pagedTransitionName = computed(() =>
    turnDirection.value === "forward" ? "nr3-turn-next" : "nr3-turn-prev",
);
const scrollChapterTransitionName = computed(() =>
    turnDirection.value === "forward" ? "nr3-ch-next" : "nr3-ch-prev",
);
const pagedRenderKey = computed(
    () => `${currentChapter.value.id}-p${clampedPageIndex.value}-${effectiveSpread.value ? "sp" : "sg"}`,
);

const progressPercent = computed(() => {
    if (!isPaged.value) {
        if (currentChapter.value.id === "ch-13") return 26;
        if (currentChapter.value.id === "ch-15") return 58;
        return 38;
    }
    const endPage = effectiveSpread.value && rightPage.value ? clampedPageIndex.value + 2 : clampedPageIndex.value + 1;
    return Math.min(100, Math.round((endPage / Math.max(1, pages.value.length)) * 100));
});

const pageLabel = computed(() => {
    const total = pages.value.length;
    if (effectiveSpread.value && rightPage.value) {
        return `${clampedPageIndex.value + 1}–${clampedPageIndex.value + 2} / ${total}`;
    }
    return `${clampedPageIndex.value + 1} / ${total}`;
});

const canGoPrevPage = computed(() => clampedPageIndex.value > 0 || prevChapter.value !== null);
const canGoNextPage = computed(
    () => clampedPageIndex.value + stepSize.value < pages.value.length || nextChapter.value !== null,
);

const currentParagraph = computed(
    () => currentChapter.value.paragraphs.find((p) => p.key === activeParaKey.value) ?? null,
);
const mobileSelectedParagraph = computed(
    () => currentChapter.value.paragraphs.find((p) => p.key === mobileEmptyKey.value) ?? null,
);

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

const activeThreads = computed<readonly SampleCommentThread[]>(() => {
    if (activeDrawerMode.value === "detached") return SAMPLE_DETACHED_COMMENTS;
    if (activeParaKey.value === null) return [];
    return localThreads.value[activeParaKey.value] ?? [];
});

watch(effectiveSpread, (isSp) => {
    if (isSp && pageIndex.value % 2 === 1) {
        pageIndex.value = Math.max(0, pageIndex.value - 1);
    }
});

function commentCountOf(key: string, fallback: number): number {
    const list = localThreads.value[key];
    if (!list) return fallback;
    const base = READER_CHAPTERS_R3.flatMap((c) => c.paragraphs).find((p) => p.key === key)?.commentCount ?? fallback;
    const initialLen = READER_CHAPTERS_R3.flatMap((c) => c.paragraphs).find((p) => p.key === key)?.threads.length ?? 0;
    return base + Math.max(0, list.length - initialLen);
}

function triggerCreasePulse(): void {
    if (!effectiveSpread.value) return;
    creasePulse.value = true;
    if (creaseTimer) clearTimeout(creaseTimer);
    creaseTimer = setTimeout(() => {
        creasePulse.value = false;
    }, 300);
}

function goPrevPage(): void {
    turnDirection.value = "backward";
    if (clampedPageIndex.value > 0) {
        pageIndex.value = Math.max(0, clampedPageIndex.value - stepSize.value);
        triggerCreasePulse();
        return;
    }
    if (prevChapter.value) {
        chapterIdx.value -= 1;
        const prevPages = paginateChapterParagraphs(
            READER_CHAPTERS_R3[chapterIdx.value],
            pageLayout.value.capacity,
            pageLayout.value.charsPerLine,
        );
        pageIndex.value = Math.max(0, prevPages.length - stepSize.value);
        closeDrawer();
        triggerCreasePulse();
    }
}

function goNextPage(): void {
    turnDirection.value = "forward";
    if (clampedPageIndex.value + stepSize.value < pages.value.length) {
        pageIndex.value = clampedPageIndex.value + stepSize.value;
        triggerCreasePulse();
        return;
    }
    if (nextChapter.value) {
        chapterIdx.value += 1;
        pageIndex.value = 0;
        closeDrawer();
        triggerCreasePulse();
    }
}

function switchChapter(targetIdx: number): void {
    if (targetIdx < 0 || targetIdx >= READER_CHAPTERS_R3.length) return;
    turnDirection.value = targetIdx >= chapterIdx.value ? "forward" : "backward";
    chapterIdx.value = targetIdx;
    pageIndex.value = 0;
    closeDrawer();
}

function enterReaderFromDetail(targetChapterId?: string): void {
    if (targetChapterId) {
        const found = READER_CHAPTERS_R3.findIndex((c) => c.id === targetChapterId);
        if (found >= 0) chapterIdx.value = found;
    }
    pageIndex.value = 0;
    currentView.value = "reader";
    replayKey.value += 1;
}

function backToDetail(): void {
    closeDrawer();
    currentView.value = "detail";
}

function replayEntryTransition(): void {
    settingsOpen.value = false;
    mobileSettingsOpen.value = false;
    currentView.value = "detail";
    setTimeout(() => {
        currentView.value = "reader";
        replayKey.value += 1;
    }, 240);
}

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
    if (containerWidth.value > 640) return;
    if (count > 0) {
        openParagraph(key);
        return;
    }
    mobileEmptyKey.value = mobileEmptyKey.value === key ? null : key;
}

function onModeUpdate(v: SegmentedControlValue): void {
    if (v === "scroll" || v === "paged-single" || v === "paged-spread") {
        mode.value = v;
    }
}

function onFolioUpdate(v: SegmentedControlValue): void {
    if (v === "left" || v === "centered") {
        folio.value = v;
    }
}

function onFontSizeUpdate(v: SegmentedControlValue): void {
    if (v === null) return;
    const n = Number(v);
    if (!Number.isNaN(n)) fontSize.value = n;
}

function onEndTabUpdate(v: string | number): void {
    endCommentTab.value = String(v);
}

function submitDrawerComment(): void {
    const text = drawerDraft.value.trim();
    if (!text || activeParaKey.value === null || showOutdated.value) return;
    const key = activeParaKey.value;
    const prev = localThreads.value[key] ?? [];
    localThreads.value = {
        ...localThreads.value,
        [key]: [
            ...prev,
            {
                id: `local-${Date.now()}`,
                authorName: "沈砚",
                isWorkAuthor: true,
                body: text,
                createdLabel: "刚刚",
                replies: [],
            },
        ],
    };
    drawerDraft.value = "";
}

function placeholderLabel(reason: "deleted" | "hidden" | "removed"): string {
    if (reason === "deleted") return "该评论已由发布者删除";
    if (reason === "hidden") return "该评论已由作者隐藏";
    return "该评论已由管理员移除";
}

function onKeydown(e: KeyboardEvent): void {
    if (currentView.value !== "reader" || !isPaged.value) return;
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === "TEXTAREA" || tag === "INPUT") return;
    if (e.key === "ArrowLeft") {
        e.preventDefault();
        goPrevPage();
    } else if (e.key === "ArrowRight") {
        e.preventDefault();
        goNextPage();
    }
}

onMounted(() => {
    if (rootEl.value) {
        containerWidth.value = rootEl.value.clientWidth || 1440;
        resizeObserver = new ResizeObserver((entries) => {
            const w = entries[0]?.contentRect.width;
            if (w) containerWidth.value = w;
        });
        resizeObserver.observe(rootEl.value);
    }
    window.addEventListener("keydown", onKeydown);
});

onBeforeUnmount(() => {
    resizeObserver?.disconnect();
    window.removeEventListener("keydown", onKeydown);
    if (creaseTimer) clearTimeout(creaseTimer);
});
</script>

<template>
    <div
        ref="rootEl"
        class="nr3-root"
        :class="{
            'is-paged': isPaged,
            'is-spread': effectiveSpread,
            'is-drawer-open': drawerOpen,
        }"
        :style="{'--nr3-size': `${fontSize}px`}"
    >
        <Transition name="nr3-entry" mode="out-in">
            <main v-if="currentView === 'detail'" key="detail" class="nr3-detail-view" aria-label="作品详情入口">
                <header class="nr3-site-bar">
                    <div class="nr3-site-bar__inner">
                        <div class="nr3-brand">
                            <span class="nr3-brand__mark">NeuroBook</span>
                            <span class="nr3-brand__sep" aria-hidden="true">/</span>
                            <span class="nr3-brand__sub">小说</span>
                        </div>
                        <span class="nr3-site-bar__hint">点击「继续阅读」或章节体验展纸入场过渡</span>
                    </div>
                </header>

                <div class="nr3-detail-body">
                    <section class="nr3-detail-card">
                        <div class="nr3-detail-cover-wrap">
                            <img
                                v-if="FEATURED_WORK.coverDataUrl"
                                :src="FEATURED_WORK.coverDataUrl"
                                :alt="`${FEATURED_WORK.title} 封面`"
                                class="nr3-detail-cover"
                            />
                        </div>
                        <div class="nr3-detail-meta">
                            <div class="nr3-detail-kicker">{{ FEATURED_WORK.authorName }} · 纯人类创作</div>
                            <h1 class="nr3-detail-title">{{ FEATURED_WORK.title }}</h1>
                            <p class="nr3-detail-subtitle">{{ FEATURED_WORK.subtitle }}</p>
                            <p class="nr3-detail-synopsis">{{ FEATURED_WORK.synopsis }}</p>
                            <div class="nr3-detail-stats">
                                <Badge size="sm" variant="soft" tone="accent" dot>连载中</Badge>
                                <span>62 章</span>
                                <span>18.6 万字</span>
                                <span>2 小时前更新</span>
                            </div>
                            <div class="nr3-detail-actions">
                                <Button
                                    variant="primary"
                                    size="md"
                                    icon-class="i-lucide-book-open"
                                    @click="enterReaderFromDetail('ch-14')"
                                >
                                    继续阅读 · 第十四章
                                </Button>
                                <SegmentedControl
                                    :model-value="mode"
                                    :options="modeOptions"
                                    size="sm"
                                    aria-label="进入阅读模式"
                                    @update:model-value="onModeUpdate"
                                />
                            </div>
                        </div>
                    </section>

                    <section class="nr3-detail-toc" aria-label="快速选章进入">
                        <div class="nr3-detail-toc__head">
                            <span>第二卷 失时货轮</span>
                            <span>选择任意章展纸进入</span>
                        </div>
                        <ul class="nr3-detail-toc__list">
                            <li v-for="ch in READER_CHAPTERS_R3" :key="ch.id">
                                <button
                                    type="button"
                                    class="nr3-detail-ch-btn"
                                    :class="{'is-current': ch.id === 'ch-14'}"
                                    @click="enterReaderFromDetail(ch.id)"
                                >
                                    <span class="nr3-detail-ch-btn__no">{{ ch.indexLabel }}</span>
                                    <span class="nr3-detail-ch-btn__title">{{ ch.shortTitle }}</span>
                                    <span class="nr3-detail-ch-btn__words">{{ formatWordCount(ch.wordCount) }}</span>
                                    <span class="i-lucide-arrow-right nr3-icon-xs nr3-detail-ch-btn__go" aria-hidden="true" />
                                </button>
                            </li>
                        </ul>
                    </section>
                </div>
            </main>

            <div v-else :key="`reader-${replayKey}`" class="nr3-viewport">
                <div class="nr3-lamp" aria-hidden="true" />

                <div class="nr3-stage" :class="{'nr3-stage--paged': isPaged, 'nr3-stage--scroll': !isPaged}">
                    <!-- ==================== 模式 A：连续滚动（默认） ==================== -->
                    <div v-if="!isPaged" class="nr3-scroll-area">
                        <Transition :name="scrollChapterTransitionName" mode="out-in">
                            <article :key="currentChapter.id" class="nr3-paper nr3-paper--scroll">
                                <!-- 书眉 Running Header -->
                                <header class="nr3-running-head">
                                    <button type="button" class="nr3-crumb-back" @click="backToDetail">
                                        <span class="i-lucide-arrow-left nr3-icon-xs" aria-hidden="true" />
                                        <span>{{ FEATURED_WORK.title }}</span>
                                    </button>
                                    <span class="nr3-running-head__vol">{{ currentChapter.volumeTitle }}</span>
                                    <div class="nr3-mobile-tools" role="toolbar" aria-label="阅读工具">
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
                                                <Button variant="ghost" size="sm" class="nr3-aa-btn">Aa</Button>
                                            </template>
                                            <div class="nr3-settings-pop">
                                                <div class="nr3-settings-row">
                                                    <span class="nr3-settings-label">模式</span>
                                                    <SegmentedControl :model-value="mode" :options="modeOptions" size="xs" aria-label="阅读模式" @update:model-value="onModeUpdate" />
                                                </div>
                                                <div class="nr3-settings-row">
                                                    <span class="nr3-settings-label">字号</span>
                                                    <SegmentedControl :model-value="fontSize" :options="fontSizeOptions" size="xs" aria-label="正文字号" @update:model-value="onFontSizeUpdate" />
                                                </div>
                                                <div class="nr3-settings-row">
                                                    <span class="nr3-settings-label">章扉</span>
                                                    <SegmentedControl :model-value="folio" :options="folioOptions" size="xs" aria-label="章扉版式" @update:model-value="onFolioUpdate" />
                                                </div>
                                                <Button variant="subtle" size="sm" icon-class="i-lucide-sparkles" block @click="replayEntryTransition">
                                                    重播入页过渡
                                                </Button>
                                            </div>
                                        </Popover>
                                    </div>
                                </header>

                                <!-- 双候选章扉：left 左齐轻书扉 | centered 居中典籍章扉 -->
                                <section class="nr3-folio" :class="`nr3-folio--${folio}`">
                                    <div v-if="folio === 'centered'" class="nr3-folio__num-band" aria-hidden="true">
                                        <span class="nr3-folio__band-line" />
                                        <span class="nr3-folio__num-big">{{ currentChapter.indexNumber }}</span>
                                        <span class="nr3-folio__band-line" />
                                    </div>
                                    <div v-else class="nr3-folio__kicker">{{ currentChapter.indexLabel }}</div>

                                    <h1 class="nr3-folio__title">{{ currentChapter.title }}</h1>

                                    <div v-if="folio === 'centered'" class="nr3-folio__orn" aria-hidden="true">
                                        <span class="nr3-folio__orn-line" />
                                        <span class="nr3-folio__diamond" />
                                        <span class="nr3-folio__orn-line" />
                                    </div>
                                    <div v-else class="nr3-folio__double-rule" aria-hidden="true">
                                        <span class="nr3-folio__rule-a" />
                                        <span class="nr3-folio__rule-b" />
                                    </div>

                                    <div class="nr3-folio__meta">
                                        <span>{{ currentChapter.wordCount.toLocaleString("zh-CN") }} 字</span>
                                        <span>{{ currentChapter.publishedLabel }}</span>
                                        <span>第 {{ currentChapter.versionNo }} 版</span>
                                    </div>
                                </section>

                                <!-- 正文段落 -->
                                <div class="nr3-prose">
                                    <template v-for="para in currentChapter.paragraphs" :key="para.key">
                                        <div v-if="para.kind === 'hr'" class="nr3-scene-break" aria-hidden="true">
                                            <span>*</span><span>*</span><span>*</span>
                                        </div>

                                        <div
                                            v-else
                                            class="nr3-para"
                                            :class="{
                                                'is-active': activeParaKey === para.key && activeDrawerMode === 'paragraph',
                                                'is-mobile-picked': mobileEmptyKey === para.key,
                                            }"
                                            @click="onParagraphClick(para.key, commentCountOf(para.key, para.commentCount))"
                                        >
                                            <blockquote v-if="para.kind === 'callout'" class="nr3-excerpt">
                                                <div v-if="para.calloutTitle" class="nr3-excerpt__head">{{ para.calloutTitle }}</div>
                                                <p class="nr3-p nr3-p--excerpt select-text">
                                                    <span v-html="para.html" />
                                                    <button
                                                        v-if="bubblesOn && commentCountOf(para.key, para.commentCount) > 0"
                                                        type="button"
                                                        class="nr3-inline-mark"
                                                        :class="{'is-selected': activeParaKey === para.key}"
                                                        :aria-label="`查看本段 ${commentCountOf(para.key, para.commentCount)} 条评论`"
                                                        @click.stop="openParagraph(para.key)"
                                                    >
                                                        {{ commentCountOf(para.key, para.commentCount) }}
                                                    </button>
                                                </p>
                                            </blockquote>

                                            <p v-else class="nr3-p select-text">
                                                <span v-html="para.html" />
                                                <button
                                                    v-if="bubblesOn && commentCountOf(para.key, para.commentCount) > 0"
                                                    type="button"
                                                    class="nr3-inline-mark"
                                                    :class="{'is-selected': activeParaKey === para.key}"
                                                    :aria-label="`查看本段 ${commentCountOf(para.key, para.commentCount)} 条评论`"
                                                    @click.stop="openParagraph(para.key)"
                                                >
                                                    {{ commentCountOf(para.key, para.commentCount) }}
                                                </button>
                                            </p>

                                            <!-- 去框化页边批注（常态淡墨数字 + 短底线，热区 28×28） -->
                                            <div v-if="bubblesOn" class="nr3-margin-rail nr3-margin-rail--right">
                                                <button
                                                    v-if="commentCountOf(para.key, para.commentCount) > 0"
                                                    type="button"
                                                    class="nr3-margin-num"
                                                    :class="{'is-selected': activeParaKey === para.key && activeDrawerMode === 'paragraph'}"
                                                    :aria-label="`查看本段 ${commentCountOf(para.key, para.commentCount)} 条评论`"
                                                    @click.stop="openParagraph(para.key)"
                                                >
                                                    <span>{{ commentCountOf(para.key, para.commentCount) }}</span>
                                                </button>
                                                <button
                                                    v-else
                                                    type="button"
                                                    class="nr3-margin-add"
                                                    title="写这一段的评论"
                                                    aria-label="写这一段的评论"
                                                    @click.stop="openParagraph(para.key)"
                                                >
                                                    <span class="i-lucide-plus nr3-icon-2xs" aria-hidden="true" />
                                                </button>
                                            </div>
                                        </div>
                                    </template>
                                </div>

                                <!-- 章末手笺 + 切章 + 章末评论 -->
                                <footer class="nr3-ch-footer">
                                    <aside class="nr3-note-card" aria-label="作者的话">
                                        <div class="nr3-note-card__head">作者的话</div>
                                        <p class="nr3-note-card__body select-text">{{ currentChapter.authorNote }}</p>
                                        <div class="nr3-note-card__sign">—— {{ currentChapter.authorSign }}</div>
                                    </aside>

                                    <nav class="nr3-ch-nav" aria-label="章节切换">
                                        <button
                                            type="button"
                                            class="nr3-ch-nav__btn"
                                            :disabled="!prevChapter"
                                            @click="switchChapter(chapterIdx - 1)"
                                        >
                                            <span class="i-lucide-arrow-left nr3-icon-xs" aria-hidden="true" />
                                            <span>{{ prevChapter ? `上一章 · ${prevChapter.title}` : "已是首章" }}</span>
                                        </button>
                                        <Button variant="ghost" size="sm" icon-class="i-lucide-list" @click="openTocDrawer">目录</Button>
                                        <button
                                            type="button"
                                            class="nr3-ch-nav__btn nr3-ch-nav__btn--right"
                                            :disabled="!nextChapter"
                                            @click="switchChapter(chapterIdx + 1)"
                                        >
                                            <span>{{ nextChapter ? `下一章 · ${nextChapter.title}` : "已是最新章" }}</span>
                                            <span class="i-lucide-arrow-right nr3-icon-xs" aria-hidden="true" />
                                        </button>
                                    </nav>

                                    <section class="nr3-end-comments" aria-label="章末评论">
                                        <Tabs :model-value="endCommentTab" :items="endTabs" size="sm" @update:model-value="onEndTabUpdate" />
                                        <div v-if="endCommentTab === 'chapter'" class="nr3-end-list">
                                            <div class="nr3-end-compose">
                                                <Textarea v-model="chapterDraft" :rows="2" placeholder="写下读完这一章的想法…" />
                                                <div class="nr3-end-compose__foot">
                                                    <Button variant="primary" size="sm" :disabled="!chapterDraft.trim()" @click="chapterDraft = ''">发表评论</Button>
                                                </div>
                                            </div>
                                            <div v-for="thread in SAMPLE_CHAPTER_COMMENTS" :key="thread.id" class="nr3-thread">
                                                <div v-if="thread.placeholderReason" class="nr3-thread__placeholder">
                                                    {{ placeholderLabel(thread.placeholderReason) }}
                                                </div>
                                                <template v-else>
                                                    <div class="nr3-thread__head">
                                                        <span class="nr3-thread__author">{{ thread.authorName }}</span>
                                                        <Badge v-if="thread.pinned" size="sm" variant="soft" tone="accent">置顶</Badge>
                                                        <span class="nr3-thread__time">{{ thread.createdLabel }}</span>
                                                    </div>
                                                    <p class="nr3-thread__body select-text">{{ thread.body }}</p>
                                                </template>
                                            </div>
                                        </div>
                                        <div v-else class="nr3-end-list">
                                            <div v-for="thread in SAMPLE_DETACHED_COMMENTS" :key="thread.id" class="nr3-thread">
                                                <blockquote v-if="thread.anchorQuote" class="nr3-quote-mini">
                                                    <span>{{ thread.anchorQuote }}</span>
                                                    <small>原第 {{ thread.originVersionNo }} 版</small>
                                                </blockquote>
                                                <div class="nr3-thread__head">
                                                    <span class="nr3-thread__author">{{ thread.authorName }}</span>
                                                    <span class="nr3-thread__time">{{ thread.createdLabel }}</span>
                                                </div>
                                                <p class="nr3-thread__body select-text">{{ thread.body }}</p>
                                            </div>
                                        </div>
                                    </section>
                                </footer>

                                <!-- 书脚 Running Footer -->
                                <footer class="nr3-running-foot">
                                    <span>{{ currentChapter.shortTitle }}</span>
                                    <div class="nr3-foot-progress">
                                        <span>{{ progressPercent }}%</span>
                                        <div class="nr3-progress-track" aria-hidden="true">
                                            <span class="nr3-progress-fill" :style="{width: `${progressPercent}%`}" />
                                        </div>
                                    </div>
                                </footer>
                            </article>
                        </Transition>
                    </div>

                    <!-- ==================== 模式 B：可选横排分页（单页居中 vs 双页对开） ==================== -->
                    <div v-else class="nr3-paged-shell">
                        <div class="nr3-book-frame" :class="{'nr3-book-frame--spread': effectiveSpread}">
                            <!-- 左缘隐形翻页热区 -->
                            <button
                                type="button"
                                class="nr3-edge-hit nr3-edge-hit--left"
                                :disabled="!canGoPrevPage"
                                aria-label="上一页"
                                title="上一页 (←)"
                                @click="goPrevPage"
                            >
                                <span class="nr3-edge-hit__badge">
                                    <span class="i-lucide-chevron-left nr3-icon-sm" aria-hidden="true" />
                                </span>
                            </button>

                            <Transition :name="pagedTransitionName" mode="out-in">
                                <article
                                    :key="pagedRenderKey"
                                    class="nr3-paper nr3-paper--paged"
                                    :class="{'nr3-paper--spread': effectiveSpread}"
                                >
                                    <!-- 书脊中缝折影（仅双页对开） -->
                                    <div
                                        v-if="effectiveSpread"
                                        class="nr3-crease"
                                        :class="{'is-pulsing': creasePulse}"
                                        aria-hidden="true"
                                    />

                                    <!-- 顶部书眉 -->
                                    <header class="nr3-running-head nr3-running-head--paged">
                                        <button type="button" class="nr3-crumb-back" @click="backToDetail">
                                            <span class="i-lucide-arrow-left nr3-icon-xs" aria-hidden="true" />
                                            <span>{{ FEATURED_WORK.title }}</span>
                                        </button>
                                        <span class="nr3-running-head__vol">
                                            {{ effectiveSpread ? currentChapter.shortTitle : currentChapter.volumeTitle }}
                                        </span>
                                        <div class="nr3-mobile-tools" role="toolbar" aria-label="阅读工具">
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
                                                    <Button variant="ghost" size="sm" class="nr3-aa-btn">Aa</Button>
                                                </template>
                                                <div class="nr3-settings-pop">
                                                    <div class="nr3-settings-row">
                                                        <span class="nr3-settings-label">模式</span>
                                                        <SegmentedControl :model-value="mode" :options="modeOptions" size="xs" aria-label="阅读模式" @update:model-value="onModeUpdate" />
                                                    </div>
                                                    <div class="nr3-settings-row">
                                                        <span class="nr3-settings-label">字号</span>
                                                        <SegmentedControl :model-value="fontSize" :options="fontSizeOptions" size="xs" aria-label="正文字号" @update:model-value="onFontSizeUpdate" />
                                                    </div>
                                                </div>
                                            </Popover>
                                        </div>
                                    </header>

                                    <!-- 纸面主体（单页 1 栏 / 对开 2 栏；左页批注放左页白，右页放右页白） -->
                                    <div class="nr3-paged-grid" :class="{'nr3-paged-grid--spread': effectiveSpread}">
                                        <!-- 左页（或单页） -->
                                        <section class="nr3-leaf" :class="{'nr3-leaf--left': effectiveSpread}">
                                            <div v-if="leftPage.showChapterHead" class="nr3-folio nr3-folio--compact" :class="`nr3-folio--${folio}`">
                                                <div v-if="folio === 'centered'" class="nr3-folio__num-band" aria-hidden="true">
                                                    <span class="nr3-folio__band-line" />
                                                    <span class="nr3-folio__num-big">{{ currentChapter.indexNumber }}</span>
                                                    <span class="nr3-folio__band-line" />
                                                </div>
                                                <div v-else class="nr3-folio__kicker">{{ currentChapter.indexLabel }}</div>
                                                <h1 class="nr3-folio__title nr3-folio__title--paged">{{ currentChapter.title }}</h1>
                                                <div v-if="folio === 'centered'" class="nr3-folio__orn" aria-hidden="true">
                                                    <span class="nr3-folio__orn-line" />
                                                    <span class="nr3-folio__diamond" />
                                                    <span class="nr3-folio__orn-line" />
                                                </div>
                                                <div v-else class="nr3-folio__double-rule" aria-hidden="true">
                                                    <span class="nr3-folio__rule-a" />
                                                    <span class="nr3-folio__rule-b" />
                                                </div>
                                                <div class="nr3-folio__meta">
                                                    <span>{{ currentChapter.wordCount.toLocaleString("zh-CN") }} 字</span>
                                                    <span>{{ currentChapter.publishedLabel }}</span>
                                                </div>
                                            </div>

                                            <div class="nr3-prose nr3-prose--paged">
                                                <template v-for="para in leftPage.paragraphs" :key="para.key">
                                                    <div v-if="para.kind === 'hr'" class="nr3-scene-break" aria-hidden="true">
                                                        <span>*</span><span>*</span><span>*</span>
                                                    </div>
                                                    <div
                                                        v-else
                                                        class="nr3-para"
                                                        :class="{'is-active': activeParaKey === para.key && activeDrawerMode === 'paragraph'}"
                                                        @click="onParagraphClick(para.key, commentCountOf(para.key, para.commentCount))"
                                                    >
                                                        <blockquote v-if="para.kind === 'callout'" class="nr3-excerpt">
                                                            <div v-if="para.calloutTitle" class="nr3-excerpt__head">{{ para.calloutTitle }}</div>
                                                            <p class="nr3-p nr3-p--excerpt select-text">
                                                                <span v-html="para.html" />
                                                                <button
                                                                    v-if="bubblesOn && commentCountOf(para.key, para.commentCount) > 0"
                                                                    type="button"
                                                                    class="nr3-inline-mark"
                                                                    @click.stop="openParagraph(para.key)"
                                                                >{{ commentCountOf(para.key, para.commentCount) }}</button>
                                                            </p>
                                                        </blockquote>
                                                        <p v-else class="nr3-p select-text">
                                                            <span v-html="para.html" />
                                                            <button
                                                                v-if="bubblesOn && commentCountOf(para.key, para.commentCount) > 0"
                                                                type="button"
                                                                class="nr3-inline-mark"
                                                                @click.stop="openParagraph(para.key)"
                                                            >{{ commentCountOf(para.key, para.commentCount) }}</button>
                                                        </p>
                                                        <div
                                                            v-if="bubblesOn"
                                                            class="nr3-margin-rail"
                                                            :class="effectiveSpread ? 'nr3-margin-rail--left' : 'nr3-margin-rail--right'"
                                                        >
                                                            <button
                                                                v-if="commentCountOf(para.key, para.commentCount) > 0"
                                                                type="button"
                                                                class="nr3-margin-num"
                                                                :class="{'is-selected': activeParaKey === para.key && activeDrawerMode === 'paragraph'}"
                                                                :aria-label="`查看本段 ${commentCountOf(para.key, para.commentCount)} 条评论`"
                                                                @click.stop="openParagraph(para.key)"
                                                            >
                                                                <span>{{ commentCountOf(para.key, para.commentCount) }}</span>
                                                            </button>
                                                            <button
                                                                v-else
                                                                type="button"
                                                                class="nr3-margin-add"
                                                                title="写这一段的评论"
                                                                aria-label="写这一段的评论"
                                                                @click.stop="openParagraph(para.key)"
                                                            >
                                                                <span class="i-lucide-plus nr3-icon-2xs" aria-hidden="true" />
                                                            </button>
                                                        </div>
                                                    </div>
                                                </template>
                                            </div>

                                            <aside v-if="leftPage.showChapterEnd" class="nr3-note-card nr3-note-card--compact" aria-label="作者的话">
                                                <div class="nr3-note-card__head">作者的话</div>
                                                <p class="nr3-note-card__body">{{ currentChapter.authorNote }}</p>
                                            </aside>
                                        </section>

                                        <!-- 右页（仅双页对开） -->
                                        <section v-if="effectiveSpread" class="nr3-leaf nr3-leaf--right">
                                            <template v-if="rightPage">
                                                <div class="nr3-prose nr3-prose--paged">
                                                    <template v-for="para in rightPage.paragraphs" :key="para.key">
                                                        <div v-if="para.kind === 'hr'" class="nr3-scene-break" aria-hidden="true">
                                                            <span>*</span><span>*</span><span>*</span>
                                                        </div>
                                                        <div
                                                            v-else
                                                            class="nr3-para"
                                                            :class="{'is-active': activeParaKey === para.key && activeDrawerMode === 'paragraph'}"
                                                        >
                                                            <blockquote v-if="para.kind === 'callout'" class="nr3-excerpt">
                                                                <div v-if="para.calloutTitle" class="nr3-excerpt__head">{{ para.calloutTitle }}</div>
                                                                <p class="nr3-p nr3-p--excerpt select-text"><span v-html="para.html" /></p>
                                                            </blockquote>
                                                            <p v-else class="nr3-p select-text"><span v-html="para.html" /></p>
                                                            <div v-if="bubblesOn" class="nr3-margin-rail nr3-margin-rail--right">
                                                                <button
                                                                    v-if="commentCountOf(para.key, para.commentCount) > 0"
                                                                    type="button"
                                                                    class="nr3-margin-num"
                                                                    :class="{'is-selected': activeParaKey === para.key && activeDrawerMode === 'paragraph'}"
                                                                    :aria-label="`查看本段 ${commentCountOf(para.key, para.commentCount)} 条评论`"
                                                                    @click.stop="openParagraph(para.key)"
                                                                >
                                                                    <span>{{ commentCountOf(para.key, para.commentCount) }}</span>
                                                                </button>
                                                                <button
                                                                    v-else
                                                                    type="button"
                                                                    class="nr3-margin-add"
                                                                    title="写这一段的评论"
                                                                    aria-label="写这一段的评论"
                                                                    @click.stop="openParagraph(para.key)"
                                                                >
                                                                    <span class="i-lucide-plus nr3-icon-2xs" aria-hidden="true" />
                                                                </button>
                                                            </div>
                                                        </div>
                                                    </template>
                                                </div>

                                                <aside v-if="rightPage.showChapterEnd" class="nr3-note-card nr3-note-card--compact" aria-label="作者的话">
                                                    <div class="nr3-note-card__head">作者的话</div>
                                                    <p class="nr3-note-card__body">{{ currentChapter.authorNote }}</p>
                                                    <div class="nr3-note-card__sign">—— {{ currentChapter.authorSign }}</div>
                                                </aside>
                                            </template>
                                            <div v-else class="nr3-colophon">
                                                <div class="nr3-colophon__orn" aria-hidden="true">◆</div>
                                                <p class="nr3-colophon__label">本章完 · 共 {{ currentChapter.wordCount.toLocaleString("zh-CN") }} 字</p>
                                                <Button
                                                    v-if="nextChapter"
                                                    variant="secondary"
                                                    size="sm"
                                                    icon-class="i-lucide-arrow-right"
                                                    @click="switchChapter(chapterIdx + 1)"
                                                >
                                                    翻至 {{ nextChapter.shortTitle }}
                                                </Button>
                                            </div>
                                        </section>
                                    </div>

                                    <!-- 书脚：页码 / 细进度线 / 轻翻页键 -->
                                    <footer class="nr3-running-foot nr3-running-foot--paged">
                                        <span class="nr3-page-num">第 {{ pageLabel }} 页</span>
                                        <div class="nr3-paged-controls">
                                            <button type="button" class="nr3-foot-btn" :disabled="!canGoPrevPage" @click="goPrevPage">
                                                <span class="i-lucide-chevron-left nr3-icon-xs" aria-hidden="true" />
                                                <span>{{ clampedPageIndex === 0 && prevChapter ? "上一章" : "上一页" }}</span>
                                            </button>
                                            <div class="nr3-progress-track nr3-progress-track--wide" aria-hidden="true">
                                                <span class="nr3-progress-fill" :style="{width: `${progressPercent}%`}" />
                                            </div>
                                            <button type="button" class="nr3-foot-btn" :disabled="!canGoNextPage" @click="goNextPage">
                                                <span>{{ clampedPageIndex + stepSize >= pages.length && nextChapter ? "下一章" : "下一页" }}</span>
                                                <span class="i-lucide-chevron-right nr3-icon-xs" aria-hidden="true" />
                                            </button>
                                        </div>
                                        <span class="nr3-page-num">{{ progressPercent }}%</span>
                                    </footer>
                                </article>
                            </Transition>

                            <!-- 右缘隐形翻页热区 -->
                            <button
                                type="button"
                                class="nr3-edge-hit nr3-edge-hit--right"
                                :disabled="!canGoNextPage"
                                aria-label="下一页"
                                title="下一页 (→)"
                                @click="goNextPage"
                            >
                                <span class="nr3-edge-hit__badge">
                                    <span class="i-lucide-chevron-right nr3-icon-sm" aria-hidden="true" />
                                </span>
                            </button>
                        </div>
                    </div>

                    <!-- ==================== 停靠段评 / 目录抽屉（底面退至 --bg-sidebar，零位移 409 底轨） ==================== -->
                    <aside
                        v-if="drawerOpen"
                        class="nr3-drawer"
                        :aria-label="activeDrawerMode === 'toc' ? '章节目录' : '段落评论'"
                    >
                        <header class="nr3-drawer__head">
                            <div class="nr3-drawer__title-group">
                                <span class="nr3-drawer__title">
                                    {{ activeDrawerMode === "toc" ? "目录" : activeDrawerMode === "detached" ? "改稿前的段评" : "段评" }}
                                </span>
                                <span v-if="activeDrawerMode === 'paragraph' && currentParagraph" class="nr3-drawer__count">
                                    {{ commentCountOf(currentParagraph.key, currentParagraph.commentCount) }}
                                </span>
                                <span v-else-if="activeDrawerMode === 'detached'" class="nr3-drawer__count">
                                    {{ detachedCount }}
                                </span>
                            </div>
                            <div class="nr3-drawer__head-right">
                                <button
                                    v-if="activeDrawerMode === 'paragraph' && detachedCount > 0"
                                    type="button"
                                    class="nr3-drawer__switch"
                                    @click="activeDrawerMode = 'detached'"
                                >
                                    改稿前 {{ detachedCount }}
                                </button>
                                <button
                                    v-else-if="activeDrawerMode === 'detached' && activeParaKey"
                                    type="button"
                                    class="nr3-drawer__switch"
                                    @click="activeDrawerMode = 'paragraph'"
                                >
                                    返回本段
                                </button>
                                <IconButton icon-class="i-lucide-x" size="sm" aria-label="关闭面板" title="关闭面板" @click="closeDrawer" />
                            </div>
                        </header>

                        <div class="nr3-drawer__body">
                            <template v-if="activeDrawerMode === 'toc'">
                                <div class="nr3-toc-group">
                                    <div class="nr3-toc-group__title">可切换演示章节</div>
                                    <button
                                        v-for="(ch, idx) in READER_CHAPTERS_R3"
                                        :key="ch.id"
                                        type="button"
                                        class="nr3-toc-item"
                                        :class="{'is-active': idx === chapterIdx}"
                                        @click="switchChapter(idx)"
                                    >
                                        <span>{{ ch.shortTitle }}</span>
                                        <span class="nr3-toc-item__words">{{ formatWordCount(ch.wordCount) }}</span>
                                    </button>
                                </div>
                                <div v-for="vol in FEATURED_VOLUMES" :key="vol.title" class="nr3-toc-group">
                                    <div class="nr3-toc-group__title">{{ vol.title }}</div>
                                    <div v-for="ch in vol.chapters" :key="ch.id" class="nr3-toc-item nr3-toc-item--muted">
                                        <span>{{ ch.title }}</span>
                                        <span class="nr3-toc-item__words">{{ formatWordCount(ch.wordCount) }}</span>
                                    </div>
                                </div>
                            </template>

                            <template v-else>
                                <blockquote v-if="activeDrawerMode === 'paragraph' && currentParagraph" class="nr3-quote-mini">
                                    <span>{{ currentParagraph.plainQuote }}</span>
                                </blockquote>

                                <EmptyState
                                    v-if="activeThreads.length === 0"
                                    icon-class="i-lucide-message-square-plus"
                                    title="这一段还没有评论"
                                    description="在下方写下第一条批注，与其他读者并读交流。"
                                />

                                <div v-else class="nr3-drawer-threads">
                                    <div v-for="thread in activeThreads" :key="thread.id" class="nr3-thread">
                                        <blockquote v-if="thread.anchorQuote" class="nr3-quote-mini">
                                            <span>{{ thread.anchorQuote }}</span>
                                            <small>原第 {{ thread.originVersionNo }} 版</small>
                                        </blockquote>
                                        <div v-if="thread.placeholderReason" class="nr3-thread__placeholder">
                                            {{ placeholderLabel(thread.placeholderReason) }}
                                        </div>
                                        <template v-else>
                                            <div class="nr3-thread__head">
                                                <span class="nr3-thread__author">{{ thread.authorName }}</span>
                                                <Badge v-if="thread.isWorkAuthor" size="sm" variant="outline" tone="accent">作者</Badge>
                                                <Badge v-if="thread.pinned" size="sm" variant="soft" tone="accent">置顶</Badge>
                                                <span class="nr3-thread__time">{{ thread.createdLabel }}</span>
                                            </div>
                                            <p class="nr3-thread__body select-text">{{ thread.body }}</p>
                                        </template>
                                        <div v-if="thread.replies.length > 0" class="nr3-replies">
                                            <div v-for="rep in thread.replies" :key="rep.id" class="nr3-reply">
                                                <div class="nr3-thread__head">
                                                    <span class="nr3-thread__author">{{ rep.authorName }}</span>
                                                    <Badge v-if="rep.isWorkAuthor" size="sm" variant="outline" tone="accent">作者</Badge>
                                                    <span v-if="rep.replyToName" class="nr3-reply-to">回复 {{ rep.replyToName }}</span>
                                                    <span class="nr3-thread__time">{{ rep.createdLabel }}</span>
                                                </div>
                                                <p class="nr3-thread__body select-text">{{ rep.body }}</p>
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            </template>
                        </div>

                        <!-- 发表区 + 常驻 44px 零位移状态底轨（常态 vs 409 revision_outdated 原位替换） -->
                        <footer v-if="activeDrawerMode === 'paragraph'" class="nr3-composer">
                            <div class="nr3-composer__input">
                                <Textarea
                                    v-model="drawerDraft"
                                    :rows="2"
                                    placeholder="写下对这一段的评论…"
                                />
                            </div>
                            <div
                                class="nr3-composer__foot"
                                :class="{'nr3-composer__foot--warning': showOutdated}"
                                :role="showOutdated ? 'alert' : 'status'"
                                aria-live="polite"
                            >
                                <template v-if="showOutdated">
                                    <span class="nr3-composer__warn">
                                        <span class="i-lucide-alert-triangle nr3-icon-xs" aria-hidden="true" />
                                        <span>章节刚更新 · 草稿已保留</span>
                                    </span>
                                    <Button variant="secondary" size="sm" class="nr3-compact-btn" @click="showOutdated = false">
                                        刷新并保留
                                    </Button>
                                </template>
                                <template v-else>
                                    <span class="nr3-composer__ver">第 {{ currentChapter.versionNo }} 版</span>
                                    <Button
                                        variant="primary"
                                        size="sm"
                                        :disabled="!drawerDraft.trim()"
                                        @click="submitDrawerComment"
                                    >
                                        发表评论
                                    </Button>
                                </template>
                            </div>
                        </footer>
                    </aside>
                </div>

                <!-- 桌面右下角克制轻工具组（唯一浮层玻璃，入场延迟 60ms 淡入） -->
                <div class="nr3-float-tools nb-ui-popover-surface" role="toolbar" aria-label="阅读工具">
                    <IconButton icon-class="i-lucide-list" size="sm" title="目录" aria-label="目录" @click="openTocDrawer" />
                    <IconButton
                        icon-class="i-lucide-message-square-text"
                        size="sm"
                        :variant="bubblesOn ? 'accent' : 'default'"
                        :title="bubblesOn ? '关闭段评' : '显示段评'"
                        :aria-label="bubblesOn ? '关闭段评' : '显示段评'"
                        @click="bubblesOn = !bubblesOn"
                    />
                    <IconButton
                        :icon-class="isPaged ? 'i-lucide-scroll-text' : 'i-lucide-book-open'"
                        size="sm"
                        :variant="isPaged ? 'accent' : 'default'"
                        :title="isPaged ? '切回连续滚动' : '切到横排翻页'"
                        :aria-label="isPaged ? '切回连续滚动' : '切到横排翻页'"
                        @click="mode = isPaged ? 'scroll' : 'paged-spread'"
                    />
                    <Popover v-model:open="settingsOpen" align="end" side="top" label="阅读设置">
                        <template #trigger>
                            <Button variant="ghost" size="sm" class="nr3-aa-btn">Aa</Button>
                        </template>
                        <div class="nr3-settings-pop">
                            <div class="nr3-settings-row">
                                <span class="nr3-settings-label">模式</span>
                                <SegmentedControl :model-value="mode" :options="modeOptions" size="xs" aria-label="阅读模式" @update:model-value="onModeUpdate" />
                            </div>
                            <div class="nr3-settings-row">
                                <span class="nr3-settings-label">字号</span>
                                <SegmentedControl :model-value="fontSize" :options="fontSizeOptions" size="xs" aria-label="正文字号" @update:model-value="onFontSizeUpdate" />
                            </div>
                            <div class="nr3-settings-row">
                                <span class="nr3-settings-label">章扉</span>
                                <SegmentedControl :model-value="folio" :options="folioOptions" size="xs" aria-label="章扉版式" @update:model-value="onFolioUpdate" />
                            </div>
                            <Button variant="subtle" size="sm" icon-class="i-lucide-sparkles" block @click="replayEntryTransition">
                                重播入页过渡
                            </Button>
                        </div>
                    </Popover>
                </div>

                <!-- 390px 手机端轻点 0 评论段底部两段式确认条 -->
                <div v-if="mobileSelectedParagraph" class="nr3-mobile-tapbar">
                    <span class="nr3-mobile-tapbar__quote">{{ mobileSelectedParagraph.plainQuote }}</span>
                    <Button variant="primary" size="sm" @click="openParagraph(mobileSelectedParagraph.key)">写段评</Button>
                    <IconButton icon-class="i-lucide-x" size="sm" aria-label="取消选中" title="取消选中" @click="mobileEmptyKey = null" />
                </div>
            </div>
        </Transition>
    </div>
</template>

<style scoped>
.nr3-root {
    container-type: size;
    position: relative;
    width: 100%;
    height: 100%;
    background: var(--bg-main);
    color: var(--text-main);
    font-family: var(--font-ui);
    user-select: none;
    overflow: hidden;
}

/* ---- 详情 → 阅读 展纸入场过渡 ---- */
.nr3-entry-enter-active {
    transition:
        opacity var(--motion-enter) var(--ease-layout),
        transform var(--motion-enter) var(--ease-layout);
}
.nr3-entry-leave-active {
    transition:
        opacity var(--motion-base) var(--ease-dialog-leave),
        transform var(--motion-base) var(--ease-dialog-leave);
}
.nr3-entry-enter-from {
    opacity: 0;
    transform: translateY(18px) scale(0.988);
}
.nr3-entry-leave-to {
    opacity: 0;
    transform: scale(0.985);
}

/* ---- 连续滚动切章纵向过渡 ---- */
.nr3-ch-next-enter-active,
.nr3-ch-prev-enter-active {
    transition:
        opacity var(--motion-enter) var(--ease-layout),
        transform var(--motion-enter) var(--ease-layout);
}
.nr3-ch-next-leave-active,
.nr3-ch-prev-leave-active {
    transition:
        opacity var(--motion-base) var(--ease-dialog-leave),
        transform var(--motion-base) var(--ease-dialog-leave);
}
.nr3-ch-next-enter-from {
    opacity: 0;
    transform: translateY(18px);
}
.nr3-ch-next-leave-to {
    opacity: 0;
    transform: translateY(-14px);
}
.nr3-ch-prev-enter-from {
    opacity: 0;
    transform: translateY(-18px);
}
.nr3-ch-prev-leave-to {
    opacity: 0;
    transform: translateY(14px);
}

/* ---- 分页模式横向翻页过渡 ---- */
.nr3-turn-next-enter-active,
.nr3-turn-prev-enter-active {
    transition:
        opacity var(--motion-move) var(--ease-layout),
        transform var(--motion-move) var(--ease-layout);
}
.nr3-turn-next-leave-active,
.nr3-turn-prev-leave-active {
    transition:
        opacity var(--motion-fast) var(--ease-dialog-leave),
        transform var(--motion-fast) var(--ease-dialog-leave);
}
.nr3-turn-next-enter-from {
    opacity: 0;
    transform: translateX(28px) scale(0.992);
}
.nr3-turn-next-leave-to {
    opacity: 0;
    transform: translateX(-22px) scale(0.994);
}
.nr3-turn-prev-enter-from {
    opacity: 0;
    transform: translateX(-28px) scale(0.992);
}
.nr3-turn-prev-leave-to {
    opacity: 0;
    transform: translateX(22px) scale(0.994);
}

/* ---- 作品详情扉页入口 ---- */
.nr3-detail-view {
    height: 100%;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
}

.nr3-site-bar {
    height: 52px;
    border-bottom: 1px solid var(--divider);
    background: var(--bg-panel);
    flex-shrink: 0;
}

.nr3-site-bar__inner {
    width: min(920px, 100% - 40px);
    height: 100%;
    margin: 0 auto;
    display: flex;
    align-items: center;
    justify-content: space-between;
}

.nr3-brand {
    display: flex;
    align-items: baseline;
    gap: 8px;
}

.nr3-brand__mark {
    font-family: var(--font-display);
    font-size: 16px;
    font-weight: 600;
    color: var(--text-main);
}

.nr3-brand__sep,
.nr3-brand__sub,
.nr3-site-bar__hint {
    font-size: var(--text-xs);
    color: var(--text-muted);
}

.nr3-detail-body {
    width: min(880px, 100% - 40px);
    margin: 36px auto 56px;
    display: flex;
    flex-direction: column;
    gap: 20px;
}

.nr3-detail-card {
    background: var(--page-surface, var(--bg-panel));
    border: 1px solid color-mix(in srgb, var(--page-ink, var(--text-main)) 10%, transparent);
    border-radius: 6px;
    box-shadow: var(--page-lift, var(--shell-card-shadow));
    padding: 32px 36px;
    display: grid;
    grid-template-columns: 156px minmax(0, 1fr);
    gap: 32px;
    align-items: center;
}

.nr3-detail-cover-wrap {
    width: 156px;
    height: 234px;
    border-radius: 4px;
    overflow: hidden;
    box-shadow:
        2px 2px 0 0 color-mix(in srgb, var(--page-ink, var(--text-main)) 14%, transparent),
        0 10px 24px -8px color-mix(in srgb, var(--shadow-color) 32%, transparent);
}

.nr3-detail-cover {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
}

.nr3-detail-meta {
    display: flex;
    flex-direction: column;
    gap: 10px;
    min-width: 0;
}

.nr3-detail-kicker {
    font-size: var(--text-xs);
    color: var(--text-muted);
    letter-spacing: 0.04em;
}

.nr3-detail-title {
    margin: 0;
    font-family: var(--font-display);
    font-size: 30px;
    font-weight: 600;
    line-height: 1.25;
    color: var(--page-ink, var(--text-main));
}

.nr3-detail-subtitle {
    margin: 0;
    font-family: var(--font-emphasis);
    font-size: 15px;
    color: var(--text-secondary);
}

.nr3-detail-synopsis {
    margin: 4px 0 0;
    font-size: var(--text-sm);
    line-height: 1.75;
    color: var(--text-secondary);
}

.nr3-detail-stats {
    display: flex;
    align-items: center;
    gap: 14px;
    font-size: var(--text-xs);
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
}

.nr3-detail-actions {
    margin-top: 8px;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 12px;
}

.nr3-detail-toc {
    background: var(--bg-panel);
    border: 1px solid var(--border-color);
    border-radius: var(--radius-panel);
    overflow: hidden;
}

.nr3-detail-toc__head {
    height: 40px;
    padding: 0 20px;
    border-bottom: 1px solid var(--divider);
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: var(--text-xs);
    color: var(--text-muted);
}

.nr3-detail-toc__list {
    list-style: none;
    margin: 0;
    padding: 6px;
    display: flex;
    flex-direction: column;
    gap: 2px;
}

.nr3-detail-ch-btn {
    width: 100%;
    height: 44px;
    padding: 0 14px;
    border: 0;
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--text-main);
    font-family: inherit;
    display: flex;
    align-items: center;
    gap: 14px;
    cursor: pointer;
    text-align: left;
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.nr3-detail-ch-btn:hover {
    background: var(--bg-hover);
}

.nr3-detail-ch-btn.is-current {
    background: var(--accent-bg);
    color: var(--accent-text);
}

.nr3-detail-ch-btn__no {
    width: 52px;
    font-family: var(--font-display);
    font-size: 12px;
    letter-spacing: 0.08em;
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
    flex-shrink: 0;
}

.nr3-detail-ch-btn__title {
    flex: 1;
    font-size: var(--text-sm);
    font-weight: 500;
}

.nr3-detail-ch-btn__words {
    font-size: var(--text-xs);
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
}

.nr3-detail-ch-btn__go {
    color: var(--text-muted);
    opacity: 0.65;
}

/* ---- 阅读主视口与书房顶灯微光 ---- */
.nr3-viewport {
    position: relative;
    width: 100%;
    height: 100%;
    display: flex;
    flex-direction: column;
    overflow: hidden;
}

.nr3-lamp {
    position: absolute;
    inset: 0;
    pointer-events: none;
    background: radial-gradient(
        ellipse 66% 52% at 50% 0%,
        color-mix(in srgb, var(--page-surface, var(--bg-panel)) 42%, transparent),
        transparent 72%
    );
}

.nr3-stage {
    position: relative;
    flex: 1;
    min-height: 0;
    display: flex;
    justify-content: center;
    align-items: stretch;
    gap: 20px;
    overflow: hidden;
}

.nr3-stage--scroll {
    overflow-y: auto;
    align-items: flex-start;
    padding: 24px 28px 56px;
    scrollbar-gutter: stable;
}

.nr3-stage--paged {
    padding: 20px 28px 24px;
    align-items: center;
}

.nr3-scroll-area {
    display: flex;
    justify-content: center;
    flex-shrink: 0;
}

/* ---- 暖纸稿面：锐纸角 4px + 右底双层轻书叠影 + 顶部微高光 ---- */
.nr3-paper {
    position: relative;
    background: var(--page-surface, var(--bg-panel));
    color: var(--page-ink, var(--text-main));
    border: 1px solid color-mix(in srgb, var(--page-ink, var(--text-main)) 10%, transparent);
    border-radius: 4px;
    box-shadow:
        inset 0 1px 0 color-mix(in srgb, var(--page-ink, var(--text-main)) 8%, transparent),
        3px 3px 0 -1px var(--page-surface, var(--bg-panel)),
        3px 3px 0 0 color-mix(in srgb, var(--page-ink, var(--text-main)) 13%, transparent),
        6px 6px 0 -2px var(--page-surface, var(--bg-panel)),
        6px 6px 0 -1px color-mix(in srgb, var(--page-ink, var(--text-main)) 8%, transparent),
        var(--page-lift, var(--shell-card-shadow));
}

.nr3-paper--scroll {
    width: 760px;
    padding: 28px 88px 34px 80px;
}

/* ---- 书眉 / 书脚 ---- */
.nr3-running-head {
    height: 30px;
    padding-bottom: 8px;
    margin-bottom: 34px;
    border-bottom: 1px solid var(--page-rule);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    font-size: var(--text-2xs);
    color: var(--text-muted);
    letter-spacing: 0.04em;
    flex-shrink: 0;
}

.nr3-running-head--paged {
    margin-bottom: 18px;
}

.nr3-crumb-back {
    border: 0;
    background: transparent;
    padding: 0 4px 0 0;
    min-height: 24px;
    display: inline-flex;
    align-items: center;
    gap: 5px;
    color: var(--text-secondary);
    font-family: inherit;
    font-size: var(--text-2xs);
    letter-spacing: 0.03em;
    cursor: pointer;
    transition: color var(--motion-fast) var(--ease-layout);
}

.nr3-crumb-back:hover {
    color: var(--page-ink, var(--text-main));
}

.nr3-running-head__vol {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.nr3-mobile-tools {
    display: none;
    align-items: center;
    gap: 2px;
    flex-shrink: 0;
}

.nr3-running-foot {
    height: 30px;
    padding-top: 10px;
    margin-top: 32px;
    border-top: 1px solid var(--page-rule);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    font-size: var(--text-2xs);
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
    flex-shrink: 0;
}

.nr3-running-foot--paged {
    margin-top: 12px;
}

.nr3-foot-progress {
    display: flex;
    align-items: center;
    gap: 10px;
}

.nr3-progress-track {
    width: 88px;
    height: 1.5px;
    background: var(--page-rule);
    border-radius: var(--radius-pill);
    overflow: hidden;
}

.nr3-progress-track--wide {
    width: 140px;
}

.nr3-progress-fill {
    display: block;
    height: 100%;
    background: var(--accent-main);
    opacity: 0.78;
    transition: width var(--motion-move) var(--ease-layout);
}

/* ---- 双候选章扉：left 左齐轻书扉 vs centered 居中典籍章扉 ---- */
.nr3-folio {
    margin-bottom: 34px;
}

.nr3-folio--compact {
    margin-bottom: 20px;
}

.nr3-folio--left {
    text-align: left;
}

.nr3-folio--centered {
    text-align: center;
    padding-top: 4px;
}

.nr3-folio__kicker {
    font-family: var(--font-display);
    font-variation-settings: "opsz" 72, "SOFT" 60;
    font-size: 13px;
    font-weight: 500;
    letter-spacing: 0.16em;
    color: var(--page-ink, var(--text-main));
    opacity: 0.36;
    margin-bottom: 8px;
    font-variant-numeric: tabular-nums;
}

.nr3-folio__num-band {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 16px;
    margin-bottom: 8px;
}

.nr3-folio__band-line {
    width: 36px;
    height: 1px;
    background: var(--page-rule);
}

.nr3-folio__num-big {
    font-family: var(--font-display);
    font-variation-settings: "opsz" 96, "SOFT" 70;
    font-size: 38px;
    font-weight: 400;
    line-height: 1;
    color: var(--page-ink, var(--text-main));
    opacity: 0.24;
    font-variant-numeric: tabular-nums;
}

.nr3-folio__title {
    margin: 0;
    font-family: var(--font-display);
    font-size: 28px;
    font-weight: 600;
    line-height: 1.36;
    letter-spacing: 0.02em;
    color: var(--page-ink, var(--text-main));
}

.nr3-folio__title--paged {
    font-size: 23px;
}

.nr3-folio__double-rule {
    display: flex;
    flex-direction: column;
    gap: 3px;
    margin: 16px 0 12px;
}

.nr3-folio__rule-a {
    width: 52px;
    height: 1px;
    background: color-mix(in srgb, var(--page-ink, var(--text-main)) 28%, transparent);
}

.nr3-folio__rule-b {
    width: 24px;
    height: 1px;
    background: var(--page-rule);
}

.nr3-folio__orn {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 10px;
    margin: 16px 0 12px;
}

.nr3-folio__orn-line {
    width: 48px;
    height: 1px;
    background: var(--page-rule);
}

.nr3-folio__diamond {
    width: 5px;
    height: 5px;
    transform: rotate(45deg);
    background: color-mix(in srgb, var(--page-ink, var(--text-main)) 30%, transparent);
}

.nr3-folio__meta {
    display: flex;
    align-items: center;
    gap: 16px;
    font-size: var(--text-2xs);
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
}

.nr3-folio--centered .nr3-folio__meta {
    justify-content: center;
}

/* ---- 正文排版韵律 ---- */
.nr3-prose {
    font-family: var(--font-display);
    font-size: var(--nr3-size, 17px);
    line-height: 1.9;
    color: var(--page-ink, var(--text-main));
    max-width: var(--reading-measure, 34em);
}

.nr3-prose--paged {
    font-size: calc(var(--nr3-size, 17px) - 0.5px);
    line-height: 1.84;
    max-width: none;
}

.nr3-para {
    position: relative;
    margin-bottom: 0.9em;
    border-radius: 3px;
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.nr3-para.is-active {
    background: color-mix(in srgb, var(--accent-main) 5%, transparent);
}

.nr3-para.is-active::before {
    content: "";
    position: absolute;
    top: 4px;
    bottom: 4px;
    left: -14px;
    width: 2px;
    border-radius: var(--radius-pill);
    background: color-mix(in srgb, var(--accent-main) 72%, transparent);
}

.nr3-p {
    margin: 0;
    text-indent: 2em;
    text-align: justify;
    text-justify: inter-ideograph;
    line-break: strict;
    hanging-punctuation: allow-end;
}

.nr3-p :deep(em) {
    font-style: normal;
    font-family: var(--font-emphasis);
    color: color-mix(in srgb, var(--page-ink, var(--text-main)) 92%, var(--accent-main));
}

.nr3-p :deep(ruby) {
    ruby-position: over;
}

.nr3-p :deep(rt) {
    font-family: var(--font-ui);
    font-size: 0.56em;
    color: var(--text-muted);
    line-height: 1;
}

/* 去灰框摘录：双端缩进 + 左 2px 墨线 + 楷体 */
.nr3-excerpt {
    margin: 1.15em 1.1em;
    padding: 2px 0 2px 16px;
    border-left: 2px solid var(--page-rule);
}

.nr3-excerpt__head {
    font-family: var(--font-ui);
    font-size: var(--text-2xs);
    letter-spacing: 0.06em;
    color: var(--text-muted);
    margin-bottom: 4px;
}

.nr3-p--excerpt {
    text-indent: 0;
    font-family: var(--font-emphasis);
    font-size: 0.96em;
    line-height: 1.82;
    color: var(--text-secondary);
}

/* 场景分隔星饰 */
.nr3-scene-break {
    margin: 1.35em 0;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 18px;
    font-family: var(--font-display);
    font-size: 13px;
    color: var(--page-ink, var(--text-main));
    opacity: 0.34;
}

/* ---- 去框化页边批注（常态淡墨数字 + 短底线，热区 28×28） ---- */
.nr3-margin-rail {
    position: absolute;
    top: 2px;
    width: 36px;
    display: flex;
    align-items: center;
}

.nr3-margin-rail--right {
    right: -54px;
    justify-content: flex-start;
}

.nr3-margin-rail--left {
    left: -54px;
    justify-content: flex-end;
}

.nr3-margin-num,
.nr3-margin-add {
    min-width: 28px;
    min-height: 28px;
    padding: 0 6px;
    border: 0;
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--page-ink, var(--text-main));
    font-family: var(--font-ui);
    font-size: 11px;
    font-variant-numeric: tabular-nums;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    transition:
        opacity var(--motion-fast) var(--ease-layout),
        background-color var(--motion-fast) var(--ease-layout),
        color var(--motion-fast) var(--ease-layout);
}

.nr3-margin-num {
    opacity: 0.56;
}

.nr3-margin-num span {
    padding-bottom: 1px;
    border-bottom: 1px solid var(--page-rule);
    line-height: 1.15;
}

.nr3-margin-num:hover {
    opacity: 1;
    background: var(--bg-hover);
}

.nr3-margin-num.is-selected {
    opacity: 1;
    background: var(--accent-bg);
    color: var(--accent-text);
    font-weight: 600;
}

.nr3-margin-num.is-selected span {
    border-bottom-color: currentColor;
}

.nr3-margin-add {
    opacity: 0;
    color: var(--text-muted);
}

.nr3-para:hover .nr3-margin-add,
.nr3-margin-add:focus-visible {
    opacity: 0.72;
}

.nr3-margin-add:hover {
    opacity: 1;
    background: var(--bg-hover);
    color: var(--text-main);
}

.nr3-inline-mark {
    display: none;
    margin-left: 6px;
    min-width: 24px;
    min-height: 24px;
    padding: 0 5px;
    border: 0;
    border-bottom: 1px solid var(--page-rule);
    border-radius: 4px;
    background: color-mix(in srgb, var(--bg-subtle) 70%, transparent);
    color: var(--text-secondary);
    font-family: var(--font-ui);
    font-size: 11px;
    font-variant-numeric: tabular-nums;
    vertical-align: middle;
    cursor: pointer;
}

.nr3-inline-mark.is-selected {
    background: var(--accent-bg);
    color: var(--accent-text);
    border-bottom-color: transparent;
}

/* ---- 作者的话手笺 ---- */
.nr3-ch-footer {
    margin-top: 38px;
    display: flex;
    flex-direction: column;
    gap: 24px;
}

.nr3-note-card {
    padding: 16px 22px;
    border-top: 3px double var(--page-rule);
    border-bottom: 1px solid var(--page-rule);
    background: color-mix(in srgb, var(--bg-subtle) 52%, var(--page-surface, var(--bg-panel)));
}

.nr3-note-card--compact {
    margin-top: auto;
    padding: 12px 16px;
}

.nr3-note-card__head {
    font-size: var(--text-2xs);
    letter-spacing: 0.08em;
    color: var(--text-muted);
    margin-bottom: 6px;
}

.nr3-note-card__body {
    margin: 0;
    font-family: var(--font-emphasis);
    font-size: 14px;
    line-height: 1.75;
    color: var(--text-secondary);
}

.nr3-note-card__sign {
    margin-top: 6px;
    text-align: right;
    font-family: var(--font-emphasis);
    font-size: 12.5px;
    color: var(--text-muted);
}

.nr3-ch-nav {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
    align-items: center;
    gap: 8px;
}

.nr3-ch-nav__btn {
    min-height: 36px;
    padding: 0 10px;
    border: 1px solid var(--page-rule);
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--text-secondary);
    font-family: inherit;
    font-size: var(--text-xs);
    display: inline-flex;
    align-items: center;
    gap: 6px;
    cursor: pointer;
    min-width: 0;
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}

.nr3-ch-nav__btn span {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.nr3-ch-nav__btn--right {
    justify-content: flex-end;
}

.nr3-ch-nav__btn:hover:not(:disabled) {
    background: var(--bg-hover);
    color: var(--text-main);
}

.nr3-ch-nav__btn:disabled {
    opacity: 0.4;
    cursor: default;
}

/* ---- 横排分页（单页居中 vs 双页对开） ---- */
.nr3-paged-shell {
    flex: 1;
    min-width: 0;
    height: 100%;
    display: flex;
    align-items: center;
    justify-content: center;
}

.nr3-book-frame {
    position: relative;
    width: min(760px, 100%);
    height: min(820px, 100%);
    display: flex;
    align-items: stretch;
    justify-content: center;
}

.nr3-book-frame--spread {
    width: min(1180px, 100%);
}

.nr3-paper--paged {
    width: 100%;
    height: 100%;
    padding: 22px 76px 18px 68px;
    display: flex;
    flex-direction: column;
    overflow: hidden;
}

.nr3-paper--spread {
    padding: 22px 72px 18px 72px;
}

/* 双页书脊中缝折影（仅线性渐变 + 翻页时 opacity 脉冲） */
.nr3-crease {
    position: absolute;
    top: 0;
    bottom: 0;
    left: 50%;
    width: 56px;
    transform: translateX(-50%);
    pointer-events: none;
    background: linear-gradient(
        90deg,
        transparent 0%,
        color-mix(in srgb, var(--shadow-color) 6%, transparent) 38%,
        color-mix(in srgb, var(--shadow-color) 14%, transparent) 50%,
        color-mix(in srgb, var(--shadow-color) 5%, transparent) 64%,
        transparent 100%
    );
    opacity: 0.82;
    transition: opacity var(--motion-move) var(--ease-layout);
}

.nr3-crease::after {
    content: "";
    position: absolute;
    top: 12px;
    bottom: 12px;
    left: 50%;
    width: 1px;
    background: var(--page-rule);
    opacity: 0.6;
}

.nr3-crease.is-pulsing {
    opacity: 1;
}

.nr3-paged-grid {
    flex: 1;
    min-height: 0;
    display: grid;
    grid-template-columns: minmax(0, 1fr);
}

.nr3-paged-grid--spread {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 88px;
}

.nr3-leaf {
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
    overflow-x: visible;
    overflow-y: clip;
    padding-top: 4px;
}

.nr3-colophon {
    margin: auto;
    text-align: center;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 12px;
}

.nr3-colophon__orn {
    font-size: 12px;
    color: var(--page-ink, var(--text-main));
    opacity: 0.28;
}

.nr3-colophon__label {
    margin: 0;
    font-family: var(--font-display);
    font-size: 13px;
    color: var(--text-muted);
}

.nr3-paged-controls {
    display: flex;
    align-items: center;
    gap: 12px;
}

.nr3-foot-btn {
    min-height: 24px;
    padding: 0 6px;
    border: 0;
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--text-secondary);
    font-family: inherit;
    font-size: var(--text-2xs);
    white-space: nowrap;
    flex-shrink: 0;
    display: inline-flex;
    align-items: center;
    gap: 2px;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}
.nr3-foot-btn:hover:not(:disabled) {
    background: var(--bg-hover);
    color: var(--text-main);
}

.nr3-foot-btn:disabled {
    opacity: 0.35;
    cursor: default;
}

.nr3-page-num {
    min-width: 72px;
    font-variant-numeric: tabular-nums;
}

.nr3-page-num:last-child {
    text-align: right;
}

/* 纸外左右缘隐形翻页热区 */
.nr3-edge-hit {
    position: absolute;
    top: 56px;
    bottom: 52px;
    width: 48px;
    border: 0;
    background: transparent;
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    z-index: 4;
    color: var(--text-muted);
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.nr3-edge-hit--left {
    left: -52px;
}

.nr3-edge-hit--right {
    right: -52px;
}

.nr3-edge-hit__badge {
    width: 30px;
    height: 30px;
    border-radius: var(--radius-pill);
    background: var(--bg-panel);
    border: 1px solid var(--border-color);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    opacity: 0.42;
    transition: opacity var(--motion-fast) var(--ease-layout), background-color var(--motion-fast) var(--ease-layout);
}

.nr3-edge-hit:hover:not(:disabled) .nr3-edge-hit__badge {
    opacity: 1;
    background: var(--bg-hover);
    color: var(--text-main);
}

.nr3-edge-hit:disabled {
    opacity: 0;
    pointer-events: none;
}

/* ---- 停靠段评抽屉（退至 --bg-sidebar，拉开“纸亮、器退”层级） ---- */
.nr3-drawer {
    position: sticky;
    top: 0;
    width: 388px;
    height: calc(100cqh - 48px);
    max-height: 820px;
    flex-shrink: 0;
    background: var(--bg-sidebar);
    border: 1px solid var(--border-color);
    border-radius: var(--radius-panel);
    display: flex;
    flex-direction: column;
    overflow: hidden;
    box-shadow: var(--shell-card-shadow);
}

.nr3-drawer__head {
    height: 46px;
    padding: 0 10px 0 16px;
    border-bottom: 1px solid var(--divider);
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-shrink: 0;
}

.nr3-drawer__title-group {
    display: flex;
    align-items: center;
    gap: 8px;
}

.nr3-drawer__title {
    font-size: var(--text-sm);
    font-weight: 600;
    color: var(--text-main);
}

.nr3-drawer__count {
    font-size: var(--text-xs);
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
}

.nr3-drawer__head-right {
    display: flex;
    align-items: center;
    gap: 4px;
}

.nr3-drawer__switch {
    min-height: 26px;
    padding: 0 8px;
    border: 0;
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--text-muted);
    font-family: inherit;
    font-size: var(--text-2xs);
    font-variant-numeric: tabular-nums;
    cursor: pointer;
}

.nr3-drawer__switch:hover {
    background: var(--bg-hover);
    color: var(--text-main);
}

.nr3-drawer__body {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 14px 16px;
    scrollbar-gutter: stable;
}

.nr3-quote-mini {
    margin: 0 0 12px;
    padding: 8px 12px;
    border-left: 2px solid var(--page-rule);
    background: color-mix(in srgb, var(--page-surface, var(--bg-panel)) 72%, transparent);
    font-family: var(--font-emphasis);
    font-size: 13px;
    line-height: 1.62;
    color: var(--text-secondary);
    display: flex;
    flex-direction: column;
    gap: 4px;
}

.nr3-quote-mini small {
    font-family: var(--font-ui);
    font-size: 10px;
    color: var(--text-muted);
}

.nr3-end-comments {
    border-top: 1px solid var(--page-rule);
    padding-top: 12px;
}

.nr3-end-list {
    padding-top: 12px;
}

.nr3-end-compose {
    padding-bottom: 14px;
    border-bottom: 1px solid var(--divider);
}

.nr3-end-compose__foot {
    margin-top: 8px;
    display: flex;
    justify-content: flex-end;
}

.nr3-thread {
    padding: 11px 0;
    border-bottom: 1px solid var(--divider);
}

.nr3-thread:last-child {
    border-bottom: 0;
}

.nr3-thread__head {
    display: flex;
    align-items: center;
    gap: 6px;
    margin-bottom: 4px;
    font-size: var(--text-xs);
}

.nr3-thread__author {
    font-weight: 500;
    color: var(--text-main);
}

.nr3-reply-to {
    font-size: var(--text-2xs);
    color: var(--text-muted);
}

.nr3-thread__time {
    margin-left: auto;
    font-size: 11px;
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
}

.nr3-thread__body {
    margin: 0;
    font-size: 13px;
    line-height: 1.66;
    color: var(--text-secondary);
}

.nr3-thread__placeholder {
    font-size: var(--text-xs);
    color: var(--text-muted);
    font-style: italic;
}

.nr3-replies {
    margin: 8px 0 0 12px;
    padding-left: 12px;
    border-left: 1px solid var(--divider);
    display: flex;
    flex-direction: column;
    gap: 8px;
}

.nr3-toc-group {
    margin-bottom: 14px;
}

.nr3-toc-group__title {
    font-size: var(--text-2xs);
    font-weight: 600;
    color: var(--text-muted);
    padding: 4px 8px;
}

.nr3-toc-item {
    width: 100%;
    min-height: 32px;
    padding: 4px 8px;
    border: 0;
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--text-main);
    font-family: inherit;
    font-size: var(--text-xs);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    cursor: pointer;
    text-align: left;
}

.nr3-toc-item:hover {
    background: var(--bg-hover);
}

.nr3-toc-item.is-active {
    background: var(--accent-bg);
    color: var(--accent-text);
    font-weight: 500;
}

.nr3-toc-item--muted {
    color: var(--text-secondary);
    cursor: default;
}

.nr3-toc-item__words {
    font-size: var(--text-2xs);
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
}

/* 发表区 + 常驻 44px 零位移状态底轨（替代原 v-if nr-outdated-row） */
.nr3-composer {
    border-top: 1px solid var(--divider);
    background: var(--bg-panel);
    flex-shrink: 0;
}

.nr3-composer__input {
    padding: 10px 14px 8px;
}

.nr3-composer__foot {
    height: 44px;
    padding: 0 14px;
    border-top: 1px solid var(--divider);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    transition:
        background-color var(--motion-fast) var(--ease-layout),
        border-color var(--motion-fast) var(--ease-layout),
        box-shadow var(--motion-fast) var(--ease-layout);
}

.nr3-composer__foot--warning {
    background: var(--status-warning-bg);
    border-top-color: var(--status-warning-border);
    box-shadow: inset 3px 0 0 var(--status-warning);
}

.nr3-composer__ver {
    font-size: var(--text-2xs);
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
}

.nr3-composer__warn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: var(--text-2xs);
    font-weight: 500;
    color: var(--status-warning);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.nr3-compact-btn {
    height: 26px;
    padding-inline: 8px;
    font-size: var(--text-2xs);
    flex-shrink: 0;
}

/* ---- 桌面右下角极简轻浮工具组 ---- */
.nr3-float-tools {
    position: absolute;
    right: 22px;
    bottom: 20px;
    z-index: 12;
    padding: 4px;
    border-radius: var(--radius-panel);
    display: flex;
    align-items: center;
    gap: 2px;
}

.nr3-entry-enter-active .nr3-float-tools {
    transition:
        opacity var(--motion-enter) var(--ease-layout) 60ms,
        transform var(--motion-enter) var(--ease-layout) 60ms;
}

.nr3-entry-enter-from .nr3-float-tools {
    opacity: 0;
    transform: translateY(8px);
}

.nr3-root.is-drawer-open .nr3-float-tools {
    display: none;
}

.nr3-aa-btn {
    font-family: var(--font-display);
    font-weight: 600;
    min-width: 30px;
    padding-inline: 6px;
}

.nr3-settings-pop {
    width: 248px;
    padding: 4px 2px;
    display: flex;
    flex-direction: column;
    gap: 10px;
}

.nr3-settings-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
}

.nr3-settings-label {
    font-size: var(--text-xs);
    color: var(--text-secondary);
    flex-shrink: 0;
}

.nr3-mobile-tapbar {
    position: absolute;
    left: 12px;
    right: 12px;
    bottom: 12px;
    z-index: 24;
    padding: 8px 10px 8px 14px;
    background: var(--bg-panel);
    border: 1px solid var(--border-color);
    border-radius: var(--radius-panel);
    box-shadow: var(--elevation-popover);
    display: flex;
    align-items: center;
    gap: 8px;
}

.nr3-mobile-tapbar__quote {
    flex: 1;
    min-width: 0;
    font-size: var(--text-xs);
    color: var(--text-secondary);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.nr3-icon-sm {
    width: 15px;
    height: 15px;
}

.nr3-icon-xs {
    width: 13px;
    height: 13px;
}

.nr3-icon-2xs {
    width: 11px;
    height: 11px;
}

/* ---- 中窄屏抽屉退为右侧覆盖 ---- */
@container (max-width: 1180px) {
    .nr3-drawer {
        position: absolute;
        top: 12px;
        right: 12px;
        bottom: 12px;
        height: auto;
        max-height: none;
        z-index: 20;
        box-shadow: var(--elevation-popover);
    }

    .nr3-edge-hit--left {
        left: 6px;
    }

    .nr3-edge-hit--right {
        right: 6px;
    }
}

/* ---- 390px 手机端满宽纸面 + 顶行工具 + 底部抽屉 ---- */
@container (max-width: 640px) {
    .nr3-stage--scroll,
    .nr3-stage--paged {
        padding: 0;
    }

    .nr3-scroll-area {
        width: 100%;
    }

    .nr3-book-frame {
        width: 100%;
        height: 100%;
    }

    .nr3-paper,
    .nr3-paper--scroll,
    .nr3-paper--paged {
        width: 100%;
        border: 0;
        border-radius: 0;
        box-shadow: none;
        padding: 14px 20px 28px;
    }

    .nr3-running-head__vol {
        display: none;
    }

    .nr3-mobile-tools {
        display: flex;
    }

    .nr3-float-tools,
    .nr3-margin-rail,
    .nr3-edge-hit {
        display: none;
    }

    .nr3-inline-mark {
        display: inline-flex;
        align-items: center;
        justify-content: center;
    }

    .nr3-folio__title {
        font-size: 22px;
    }

    .nr3-ch-nav {
        grid-template-columns: 1fr auto 1fr;
    }

    .nr3-drawer {
        left: 0;
        right: 0;
        top: auto;
        bottom: 0;
        width: 100%;
        height: 68cqh;
        border-radius: var(--radius-panel) var(--radius-panel) 0 0;
    }
    .nr3-site-bar__hint {
        display: none;
    }

    .nr3-paged-controls {
        gap: 8px;
    }

    .nr3-progress-track--wide {
        width: 56px;
    }

    .nr3-page-num {
        min-width: auto;
        white-space: nowrap;
    }

    .nr3-page-num:last-child {
        display: none;
    }

    .nr3-detail-ch-btn__title {
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
    }

    .nr3-detail-card {
        grid-template-columns: minmax(0, 1fr);
        padding: 20px;
        gap: 18px;
    }

    .nr3-detail-cover-wrap {
        width: 112px;
        height: 168px;
    }
}

@media (prefers-reduced-motion: reduce) {
    .nr3-entry-enter-active,
    .nr3-entry-leave-active,
    .nr3-ch-next-enter-active,
    .nr3-ch-next-leave-active,
    .nr3-ch-prev-enter-active,
    .nr3-ch-prev-leave-active,
    .nr3-turn-next-enter-active,
    .nr3-turn-next-leave-active,
    .nr3-turn-prev-enter-active,
    .nr3-turn-prev-leave-active,
    .nr3-crease,
    .nr3-progress-fill {
        transition: none;
    }

    .nr3-entry-enter-active .nr3-float-tools {
        transition: none;
    }
}
</style>
