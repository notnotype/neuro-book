<script setup lang="ts">
/**
 * 沉浸式章节阅读器原型（无站点外壳，顶栏自管）。
 * - 纸面：桌面约 960px 宽幅暖白书纸（`--page-surface`），承托可选 3 档正文列宽（640 / 700 / 760px）；
 *   手机（<= 720px）铺满 100% 无边。正文满行通过右侧独立段评气泡轨 + `max-width: 41.5em` 约束在 <= 42 汉字。
 * - 阅读方式：连续滚动、横向单页翻页、宽屏双页对开（仅视口 >= 1160px 且桌面抽屉关闭时启用）。
 * - 抽屉：桌面段评/章末评论采用右侧平滑并栏轨道（`--motion-layout` / `--ease-layout`），
 *   收窄纸面左右留白而不改正文列宽；目录在桌面也以平滑左侧/右侧面板或统一抽屉呈现（此处桌面右侧抽屉与目录统一，
 *   窄屏与目录复按触摸习惯用 nb-ui `Drawer`）。
 * - 移动端操作 A/B：
 *   - `bar`：顶部常驻细条（返回、目录、评论、设置），触控目标通过布局最小尺寸对齐 44px（组件本体尺寸受 nb-ui 约束）。
 *   - `immersive`：全屏正文，轻点正文中部 1/3 区域淡入滑出顶栏与底栏。
 */
import {applyColorwayVars} from "@notnotype/nb-ui";
import nbookTheme from "@notnotype/nb-ui/themes/nbook";
import {
    Badge,
    Button,
    Drawer,
    EmptyState,
    IconButton,
    Popover,
    Progress,
    SegmentedControl,
    Separator,
    Skeleton,
    Tabs,
    Textarea,
    Tooltip,
} from "@notnotype/nb-ui/components";
import type {SegmentedControlOption, SegmentedControlValue, TabsItem} from "@notnotype/nb-ui/components";
import {computed, nextTick, onBeforeUnmount, onMounted, ref, watch} from "vue";

import NovelsReadingComments from "./NovelsReadingComments.vue";
import NovelsReadingSettings from "./NovelsReadingSettings.vue";
import {
    buildSpreadPairs,
    buildVolumeGroups,
    DESKTOP_DOCK_WIDTH,
    extractChapterOrdinal,
    findPageIndexForParagraph,
    formatCount,
    formatWordCount,
    MOBILE_BREAKPOINT,
    paginateParagraphs,
    shouldHandleArrowKey,
    SPREAD_MIN_WIDTH,
    type MeasuredParagraph,
    type MobileBarMode,
    type PageParagraphSlice,
    type ReaderDrawerMode,
    type ReaderPageSheet,
    type ReaderPrefs,
    type ReaderRole,
    type ReadingMode,
    type SampleChapter,
    type SampleCommentThread,
    type SampleParagraph,
    type SampleWork,
} from "./model";

const props = withDefaults(
    defineProps<{
        readonly work: SampleWork;
        /** `null` 表示章节不存在或待补全态。 */
        readonly chapter: SampleChapter | null;
        readonly missingMessage?: string;
        readonly role: ReaderRole;
        readonly prefs: ReaderPrefs;
        readonly mobileBarMode: MobileBarMode;
        readonly initialImmersiveBarsOpen?: boolean;
        readonly loading?: boolean;
        readonly drawerMode: ReaderDrawerMode;
        readonly activeParagraphKey: string | null;
        readonly settingsOpen: boolean;
        readonly chapterComments: readonly SampleCommentThread[];
        readonly paragraphComments: Readonly<Record<string, readonly SampleCommentThread[]>>;
        readonly initialProgress?: number;
        /** 切章淡入键，由父级随实际切章递增。 */
        readonly chapterTransitionKey: number;
    }>(),
    {
        missingMessage: "",
        initialImmersiveBarsOpen: false,
        loading: false,
        initialProgress: 0,
    },
);

const emit = defineEmits<{
    (event: "back-to-work"): void;
    (event: "select-chapter", chapterId: string): void;
    (event: "update:prefs", next: ReaderPrefs): void;
    (event: "reset-prefs"): void;
    (event: "update:drawerMode", next: ReaderDrawerMode): void;
    (event: "update:activeParagraphKey", key: string | null): void;
    (event: "update:settingsOpen", open: boolean): void;
    (event: "submit-chapter-comment", body: string): void;
    (event: "reply-chapter-comment", payload: {readonly threadId: string; readonly replyToName?: string; readonly body: string}): void;
    (event: "submit-paragraph-comment", payload: {readonly paragraphKey: string; readonly body: string}): void;
    (event: "reply-paragraph-comment", payload: {readonly paragraphKey: string; readonly threadId: string; readonly replyToName?: string; readonly body: string}): void;
    (event: "require-login", reason: string): void;
    (event: "progress-change", percent: number): void;
    (event: "retry-load"): void;
}>();

const rootRef = ref<HTMLElement | null>(null);
const scrollBodyRef = ref<HTMLElement | null>(null);
const pagedViewportRef = ref<HTMLElement | null>(null);
const measureHostRef = ref<HTMLElement | null>(null);

const viewportWidth = ref(1440);
const viewportHeight = ref(900);
const scrollProgress = ref(props.initialProgress);
const immersiveBarsOpen = ref(props.initialImmersiveBarsOpen);
const tocReversed = ref(false);
/** 首次挂载时不播放桌面并栏抽屉入场过渡，保证截图与直达场景落于终态。 */
const animationsReady = ref(false);

const chapterEndDraft = ref("");
const drawerDraft = ref("");

const currentPageIndex = ref(0);
const pageDirection = ref<"next" | "prev">("next");
const measuredPages = ref<ReaderPageSheet[]>([{pageNumber: 1, hasFolio: true, items: []}]);
const pageTransitionSeq = ref(0);
let measureRaf: number | null = null;
let resizeObserver: ResizeObserver | null = null;

const isMobile = computed(() => viewportWidth.value <= MOBILE_BREAKPOINT);
const isCommentDrawerOpen = computed(() => props.drawerMode === "paragraph" || props.drawerMode === "chapter");
const isDesktopCommentDocked = computed(() => !isMobile.value && isCommentDrawerOpen.value);
const isTocOpen = computed(() => props.drawerMode === "toc");

/** 双页对开只在视口 >= 1160px 且桌面侧栏未展开时可用。 */
const canSpread = computed(() => viewportWidth.value >= SPREAD_MIN_WIDTH && !isDesktopCommentDocked.value);

const effectiveMode = computed<ReadingMode>(() =>
    props.prefs.mode === "paged-spread" && !canSpread.value ? "paged-single" : props.prefs.mode,
);

const isPaged = computed(() => effectiveMode.value !== "scroll");
const isSpread = computed(() => effectiveMode.value === "paged-spread");

let appliedThemeKeys: string[] = [];

function syncReaderThemeVars(): void {
    const el = rootRef.value;
    if (!el) return;
    if (props.prefs.theme === "follow") {
        for (const key of appliedThemeKeys) el.style.removeProperty(key);
        appliedThemeKeys = [];
        delete el.dataset.nbAppearance;
        return;
    }
    const vars = nbookTheme.colorways?.[props.prefs.theme === "dark" ? "nbook-dark" : "nbook-light"];
    if (!vars) return;
    el.dataset.nbAppearance = props.prefs.theme;
    applyColorwayVars(el, vars);
    appliedThemeKeys = Object.keys(vars);
}

const currentChapterIndex = computed(() => {
    if (!props.chapter) return -1;
    return props.work.chapters.findIndex((item) => item.id === props.chapter?.id);
});

const prevChapter = computed(() =>
    currentChapterIndex.value > 0 ? props.work.chapters[currentChapterIndex.value - 1] ?? null : null,
);
const nextChapter = computed(() =>
    currentChapterIndex.value >= 0 && currentChapterIndex.value < props.work.chapters.length - 1
        ? props.work.chapters[currentChapterIndex.value + 1] ?? null
        : null,
);

const currentVolumeTitle = computed(() => {
    if (!props.chapter) return "";
    return props.work.volumes.find((vol) => vol.id === props.chapter?.volumeId)?.title ?? "";
});

const chapterOrdinal = computed(() =>
    props.chapter ? extractChapterOrdinal(props.chapter.title, props.chapter.index) : "",
);

const chapterParagraphs = computed<readonly SampleParagraph[]>(() => props.chapter?.paragraphs ?? []);
const hasFullBody = computed(() => props.chapter !== null && chapterParagraphs.value.length > 0);
const isMissingState = computed(() => !props.loading && (props.chapter === null || !hasFullBody.value));

const totalParagraphCommentsCount = computed(() => {
    let total = 0;
    for (const list of Object.values(props.paragraphComments)) {
        total += list.length;
    }
    return total;
});

const activeParagraph = computed(() => {
    if (chapterParagraphs.value.length === 0) return null;
    if (props.activeParagraphKey) {
        const hit = chapterParagraphs.value.find((item) => item.key === props.activeParagraphKey);
        if (hit) return hit;
    }
    return chapterParagraphs.value[0] ?? null;
});

const activeParagraphIndex = computed(() => {
    if (!activeParagraph.value) return 0;
    return chapterParagraphs.value.findIndex((item) => item.key === activeParagraph.value?.key) + 1;
});

const activeParagraphThreads = computed<readonly SampleCommentThread[]>(() => {
    if (!activeParagraph.value) return [];
    return props.paragraphComments[activeParagraph.value.key] ?? [];
});

const drawerTabs = computed<TabsItem[]>(() => [
    {
        value: "paragraph",
        label: `段评 ${activeParagraphThreads.value.length}`,
        id: "nr-drawer-tab-paragraph",
        controls: "nr-drawer-panel-body",
        attrs: {"data-drawer-tab": "paragraph"},
    },
    {
        value: "chapter",
        label: `章末评 ${props.chapterComments.length}`,
        id: "nr-drawer-tab-chapter",
        controls: "nr-drawer-panel-body",
        attrs: {"data-drawer-tab": "chapter"},
    },
]);

const tocSortOptions: SegmentedControlOption[] = [
    {value: "asc", label: "正序", testId: "reader-toc-sort-asc"},
    {value: "desc", label: "倒序", testId: "reader-toc-sort-desc"},
];

const volumeGroups = computed(() => buildVolumeGroups(props.work, tocReversed.value));

const spreadPairs = computed(() => buildSpreadPairs(measuredPages.value));
const totalPages = computed(() => Math.max(1, measuredPages.value.length));
const totalSpreads = computed(() => Math.max(1, spreadPairs.value.length));

const activeSpreadIndex = computed(() => Math.min(totalSpreads.value - 1, Math.floor(currentPageIndex.value / 2)));
const activeSingleSheet = computed<ReaderPageSheet>(
    () => measuredPages.value[Math.min(totalPages.value - 1, currentPageIndex.value)] ?? {pageNumber: 1, hasFolio: true, items: []},
);
const activeSpreadPair = computed(
    () => spreadPairs.value[activeSpreadIndex.value] ?? {spreadIndex: 0, left: activeSingleSheet.value, right: null},
);

const pageIndicatorText = computed(() => {
    if (isSpread.value) {
        const pair = activeSpreadPair.value;
        const leftNo = pair.left.pageNumber;
        const rightNo = pair.right?.pageNumber;
        return rightNo ? `第 ${leftNo}–${rightNo} / ${totalPages.value} 页` : `第 ${leftNo} / ${totalPages.value} 页`;
    }
    return `第 ${Math.min(totalPages.value, currentPageIndex.value + 1)} / ${totalPages.value} 页`;
});

const displayProgress = computed(() => {
    if (!hasFullBody.value) return 0;
    if (!isPaged.value) return scrollProgress.value;
    if (isSpread.value) {
        const pair = activeSpreadPair.value;
        const reached = pair.right ? pair.right.pageNumber : pair.left.pageNumber;
        return Math.round((reached / totalPages.value) * 100);
    }
    return Math.round(((currentPageIndex.value + 1) / totalPages.value) * 100);
});

const isAtChapterEndSheet = computed(() => {
    if (isSpread.value) return activeSpreadIndex.value >= totalSpreads.value - 1;
    return currentPageIndex.value >= totalPages.value - 1;
});

const topBarVisible = computed(() => {
    if (!isMobile.value) return true;
    if (props.mobileBarMode === "bar") return true;
    return immersiveBarsOpen.value || props.settingsOpen || props.drawerMode !== "closed";
});

const bottomBarVisible = computed(() => {
    if (!isMobile.value || props.mobileBarMode !== "immersive") return false;
    return immersiveBarsOpen.value && !props.settingsOpen && props.drawerMode === "closed";
});

const paperStyleVars = computed(() => ({
    "--nr-measure": `${props.prefs.measure}px`,
    "--nr-font-size": `${props.prefs.fontSize}px`,
    "--nr-line-height": String(props.prefs.lineHeight),
    "--nr-dock-w": `${DESKTOP_DOCK_WIDTH}px`,
}));

const activeDrawerTabValue = computed({
    get: () => (props.drawerMode === "chapter" ? "chapter" : "paragraph"),
    set: (val: string) => {
        if (val === "paragraph" || val === "chapter") {
            emit("update:drawerMode", val);
        }
    },
});

const canSubmitDrawerDraft = computed(() => props.role === "guest" || drawerDraft.value.trim().length > 0);

/** 计算分页测量的栏宽与可用高度，严格扣除纸面外边距、边框、翻页条与天头地脚避免末行裁切。 */
function getMeasureMetrics(): {textWidth: number; pageHeight: number; folioHeight: number; blockGap: number; lineHeightPx: number} {
    const lineHeightPx = props.prefs.fontSize * props.prefs.lineHeight;
    const blockGap = Math.round(props.prefs.fontSize * 0.92);
    const maxEmWidth = props.prefs.fontSize * 41;
    const gutter = isMobile.value ? 28 : 44;
    const stageW = pagedViewportRef.value?.clientWidth || viewportWidth.value;
    const stageH = pagedViewportRef.value?.clientHeight || Math.max(480, viewportHeight.value - 52);

    if (isSpread.value) {
        const paperW = Math.min(1260, Math.max(880, stageW - 48));
        const halfInner = Math.floor((paperW - 3) / 2) - 96 - gutter;
        const textWidth = Math.max(260, Math.min(maxEmWidth, halfInner));
        const paperH = Math.min(760, Math.max(360, stageH - 84));
        const pageHeight = Math.max(240, paperH - 148);
        const folioHeight = props.prefs.folio === "centered" ? 132 : 112;
        return {textWidth, pageHeight, folioHeight, blockGap, lineHeightPx};
    }

    const availableContainer = isMobile.value
        ? stageW - 34
        : Math.max(360, stageW - 80);
    const trackWidth = isMobile.value ? availableContainer : Math.min(props.prefs.measure, availableContainer);
    const textWidth = Math.max(240, Math.min(maxEmWidth, trackWidth - gutter));
    const paperH = isMobile.value
        ? Math.max(360, stageH - 48)
        : Math.min(760, Math.max(360, stageH - 84));
    const verticalChrome = isMobile.value ? 104 : 164;
    const pageHeight = Math.max(240, paperH - verticalChrome);
    const folioHeight = props.prefs.folio === "centered" ? 132 : 112;
    return {textWidth, pageHeight, folioHeight, blockGap, lineHeightPx};
}

function runPaginationMeasure(anchorParagraphKey: string | null): void {
    const host = measureHostRef.value;
    if (!host || !isPaged.value || chapterParagraphs.value.length === 0) return;

    const metrics = getMeasureMetrics();
    host.style.width = `${metrics.textWidth}px`;
    const nodes = host.querySelectorAll<HTMLElement>("[data-measure-p]");
    const measured: MeasuredParagraph[] = [];
    nodes.forEach((node, index) => {
        const paragraph = chapterParagraphs.value[index];
        if (!paragraph) return;
        measured.push({
            paragraph,
            paragraphIndex: index + 1,
            heightPx: Math.ceil(node.getBoundingClientRect().height),
        });
    });

    const nextPages = paginateParagraphs(measured, {
        pageHeightPx: metrics.pageHeight,
        folioHeightPx: metrics.folioHeight,
        blockGapPx: metrics.blockGap,
        lineHeightPx: metrics.lineHeightPx,
    });
    measuredPages.value = nextPages;

    if (anchorParagraphKey) {
        const target = findPageIndexForParagraph(nextPages, anchorParagraphKey);
        currentPageIndex.value = isSpread.value ? Math.floor(target / 2) * 2 : target;
    } else if (currentPageIndex.value >= nextPages.length) {
        currentPageIndex.value = Math.max(0, nextPages.length - 1);
    }
    emit("progress-change", displayProgress.value);
}

function scheduleMeasure(anchorParagraphKey: string | null = null): void {
    if (!isPaged.value) return;
    if (measureRaf !== null) cancelAnimationFrame(measureRaf);
    measureRaf = requestAnimationFrame(() => {
        measureRaf = null;
        runPaginationMeasure(anchorParagraphKey);
    });
}

function getCurrentAnchorParagraphKey(): string | null {
    if (isPaged.value) {
        return activeSingleSheet.value.items[0]?.paragraphKey ?? null;
    }
    return props.activeParagraphKey;
}

function updateViewportFromRoot(): void {
    const el = rootRef.value;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width > 0) viewportWidth.value = Math.round(rect.width);
    if (rect.height > 0) viewportHeight.value = Math.round(rect.height);
}

function handleScroll(): void {
    const el = scrollBodyRef.value;
    if (!el || !hasFullBody.value || isPaged.value) return;
    const maxScroll = el.scrollHeight - el.clientHeight;
    if (maxScroll <= 0) {
        scrollProgress.value = 100;
    } else {
        scrollProgress.value = Math.max(0, Math.min(100, Math.round((el.scrollTop / maxScroll) * 100)));
    }
    emit("progress-change", scrollProgress.value);
}

function resetScrollToTop(): void {
    const el = scrollBodyRef.value;
    if (el) el.scrollTop = 0;
    scrollProgress.value = 0;
}

function goPrevPage(): void {
    const step = isSpread.value ? 2 : 1;
    if (currentPageIndex.value - step >= 0) {
        pageDirection.value = "prev";
        currentPageIndex.value -= step;
        pageTransitionSeq.value += 1;
        emit("progress-change", displayProgress.value);
        return;
    }
    if (prevChapter.value) {
        emit("select-chapter", prevChapter.value.id);
    }
}

function goNextPage(): void {
    const step = isSpread.value ? 2 : 1;
    const nextIdx = currentPageIndex.value + step;
    if (nextIdx < totalPages.value) {
        pageDirection.value = "next";
        currentPageIndex.value = nextIdx;
        pageTransitionSeq.value += 1;
        emit("progress-change", displayProgress.value);
        return;
    }
    if (nextChapter.value) {
        emit("select-chapter", nextChapter.value.id);
    }
}

function handleSurfaceTap(event: MouseEvent): void {
    const target = event.target;
    if (target instanceof HTMLElement && target.closest("button, a, textarea, input, [data-comment-bubble]")) {
        return;
    }
    const selection = window.getSelection();
    if (selection && selection.toString().length > 0) return;

    const container = event.currentTarget;
    if (!(container instanceof HTMLElement)) return;
    const rect = container.getBoundingClientRect();
    const ratioX = rect.width > 0 ? (event.clientX - rect.left) / rect.width : 0.5;

    if (isMobile.value && props.mobileBarMode === "immersive") {
        if (isPaged.value) {
            if (ratioX < 0.3) {
                goPrevPage();
                return;
            }
            if (ratioX > 0.7) {
                goNextPage();
                return;
            }
        }
        immersiveBarsOpen.value = !immersiveBarsOpen.value;
        return;
    }

    if (isPaged.value) {
        if (ratioX < 0.26) goPrevPage();
        else if (ratioX > 0.74) goNextPage();
    }
}

function openParagraphThread(paragraphKey: string): void {
    if (props.drawerMode === "paragraph" && props.activeParagraphKey === paragraphKey) {
        emit("update:drawerMode", "closed");
        return;
    }
    emit("update:settingsOpen", false);
    emit("update:activeParagraphKey", paragraphKey);
    emit("update:drawerMode", "paragraph");
}

function toggleCommentsDrawer(): void {
    if (isCommentDrawerOpen.value) {
        emit("update:drawerMode", "closed");
        return;
    }
    emit("update:settingsOpen", false);
    if (!props.activeParagraphKey && chapterParagraphs.value[0]) {
        emit("update:activeParagraphKey", chapterParagraphs.value[0].key);
    }
    emit("update:drawerMode", "chapter");
}

function toggleTocDrawer(): void {
    emit("update:settingsOpen", false);
    emit("update:drawerMode", isTocOpen.value ? "closed" : "toc");
}

function toggleSettings(): void {
    if (props.settingsOpen) {
        emit("update:settingsOpen", false);
        return;
    }
    if (isMobile.value) {
        emit("update:drawerMode", "closed");
    }
    emit("update:settingsOpen", true);
}

function handleDrawerSubmit(): void {
    if (props.role === "guest") {
        emit("require-login", activeDrawerTabValue.value === "paragraph" ? "登录后即可发表段评" : "登录后即可发表章评");
        return;
    }
    const text = drawerDraft.value.trim();
    if (text.length === 0) return;
    if (activeDrawerTabValue.value === "paragraph" && activeParagraph.value) {
        emit("submit-paragraph-comment", {paragraphKey: activeParagraph.value.key, body: text});
    } else {
        emit("submit-chapter-comment", text);
    }
    drawerDraft.value = "";
}

function handleDrawerReply(payload: {readonly threadId: string; readonly replyToName?: string; readonly body: string}): void {
    if (activeDrawerTabValue.value === "paragraph" && activeParagraph.value) {
        emit("reply-paragraph-comment", {paragraphKey: activeParagraph.value.key, ...payload});
        return;
    }
    emit("reply-chapter-comment", payload);
}

function handleTocSelect(chapterId: string): void {
    emit("update:drawerMode", "closed");
    if (chapterId !== props.chapter?.id) {
        emit("select-chapter", chapterId);
    }
}

function updateTocSort(val: SegmentedControlValue): void {
    if (val === "asc" || val === "desc") {
        tocReversed.value = val === "desc";
    }
}

function paragraphCommentCount(paragraphKey: string): number {
    return props.paragraphComments[paragraphKey]?.length ?? 0;
}

function handleKeydown(event: KeyboardEvent): void {
    if (!isPaged.value) return;
    const overlayOpen = isTocOpen.value || props.settingsOpen;
    if (!shouldHandleArrowKey(event, overlayOpen)) return;
    event.preventDefault();
    if (event.key === "ArrowLeft") goPrevPage();
    else goNextPage();
}

function sliceClasses(slice: PageParagraphSlice): Record<string, boolean> {
    return {
        "nr-para__text--cont": slice.isContinuation,
        "is-active": isCommentDrawerOpen.value && props.drawerMode === "paragraph" && activeParagraph.value?.key === slice.paragraphKey,
    };
}

watch(
    () => props.chapterTransitionKey,
    async () => {
        currentPageIndex.value = 0;
        pageTransitionSeq.value += 1;
        await nextTick();
        resetScrollToTop();
        scheduleMeasure(null);
    },
);

watch(
    () => [
        props.chapter?.id,
        props.prefs.fontSize,
        props.prefs.lineHeight,
        props.prefs.measure,
        props.prefs.folio,
        effectiveMode.value,
        viewportWidth.value,
        viewportHeight.value,
        isDesktopCommentDocked.value,
        props.loading,
    ],
    async () => {
        const anchor = getCurrentAnchorParagraphKey();
        await nextTick();
        scheduleMeasure(anchor);
    },
);

watch(
    () => props.mobileBarMode,
    () => {
        immersiveBarsOpen.value = props.initialImmersiveBarsOpen;
    },
);

onMounted(async () => {
    updateViewportFromRoot();
    if (rootRef.value && typeof ResizeObserver !== "undefined") {
        resizeObserver = new ResizeObserver(() => {
            updateViewportFromRoot();
        });
        resizeObserver.observe(rootRef.value);
    }
    syncReaderThemeVars();
    window.addEventListener("keydown", handleKeydown);
    await nextTick();
    if (isPaged.value) {
        runPaginationMeasure(props.activeParagraphKey);
    }
    requestAnimationFrame(() => {
        animationsReady.value = true;
    });
});

watch(
    () => props.prefs.theme,
    () => {
        syncReaderThemeVars();
    },
);

onBeforeUnmount(() => {
    resizeObserver?.disconnect();
    window.removeEventListener("keydown", handleKeydown);
    if (measureRaf !== null) cancelAnimationFrame(measureRaf);
});
</script>

<template>
    <div
        ref="rootRef"
        class="nr-reader"
        :class="{
            'nr-reader--paged': isPaged,
            'nr-reader--spread': isSpread,
            'nr-reader--docked': isDesktopCommentDocked,
            'nr-reader--animated': animationsReady,
            'nr-reader--mobile-immersive': isMobile && mobileBarMode === 'immersive',
        }"
        :style="paperStyleVars"
        :data-reader-theme="prefs.theme"
        data-reader-root
        :data-reader-mode="effectiveMode"
        :data-reader-folio="prefs.folio"
        :data-reader-measure="prefs.measure"
        :data-reader-mobile-mode="mobileBarMode"
        :data-reader-drawer="drawerMode"
    >
        <!-- 顶栏（桌面常驻；手机 A 常驻；手机 B 随点击正文中部滑入滑出） -->
        <header
            class="nr-reader-bar select-none"
            :class="{'is-hidden': !topBarVisible}"
            :aria-hidden="!topBarVisible"
            data-reader-topbar
        >
            <div class="nr-reader-bar__left">
                <span class="nr-touch-slot">
                    <Button
                        variant="ghost"
                        :size="isMobile ? 'md' : 'sm'"
                        icon-class="i-lucide-arrow-left"
                        :aria-label="isMobile ? '返回作品详情' : undefined"
                        data-reader-action="back"
                        @click="emit('back-to-work')"
                    >
                        <span v-if="!isMobile">{{ work.title }}</span>
                    </Button>
                </span>
                <span v-if="!isMobile && chapter" class="nr-reader-bar__sep" aria-hidden="true">/</span>
                <span v-if="!isMobile && chapter" class="nr-reader-bar__chapter nr-truncate" data-reader-topbar-title>
                    {{ chapter.title }}
                </span>
            </div>

            <div class="nr-reader-bar__right">
                <span v-if="isMobile && chapter" class="nr-reader-bar__mobile-title nr-truncate" data-reader-topbar-title>
                    {{ chapter.title }}
                </span>

                <span class="nr-touch-slot">
                    <IconButton
                        v-if="isMobile"
                        :variant="isTocOpen ? 'accent' : 'default'"
                        size="lg"
                        icon-class="i-lucide-list"
                        aria-label="目录"
                        data-reader-action="toc"
                        @click="toggleTocDrawer"
                    />
                    <Button
                        v-else
                        variant="ghost"
                        size="sm"
                        icon-class="i-lucide-list"
                        :aria-pressed="isTocOpen"
                        data-reader-action="toc"
                        @click="toggleTocDrawer"
                    >
                        目录
                    </Button>
                </span>

                <span class="nr-touch-slot">
                    <IconButton
                        v-if="isMobile"
                        :variant="isCommentDrawerOpen ? 'accent' : 'default'"
                        size="lg"
                        icon-class="i-lucide-message-square-text"
                        aria-label="评论"
                        data-reader-action="comments"
                        @click="toggleCommentsDrawer"
                    />
                    <Button
                        v-else
                        :variant="isCommentDrawerOpen ? 'subtle' : 'ghost'"
                        size="sm"
                        icon-class="i-lucide-message-square-text"
                        :aria-pressed="isCommentDrawerOpen"
                        data-reader-action="comments"
                        @click="toggleCommentsDrawer"
                    >
                        <span>评论</span>
                        <span
                            v-if="work.commentsEnabled && chapterComments.length + totalParagraphCommentsCount > 0"
                            class="nr-bar-count tabular-nums"
                        >
                            {{ chapterComments.length + totalParagraphCommentsCount }}
                        </span>
                    </Button>
                </span>

                <!-- 桌面：Popover 设置浮层；手机：点图标打开底部 Drawer -->
                <Popover
                    v-if="!isMobile"
                    :open="settingsOpen"
                    side="bottom"
                    align="end"
                    :side-offset="8"
                    label="阅读设置"
                    content-class="nr-settings-popover"
                    @update:open="emit('update:settingsOpen', $event)"
                >
                    <template #trigger>
                        <Button
                            :variant="settingsOpen ? 'subtle' : 'ghost'"
                            size="sm"
                            :aria-pressed="settingsOpen"
                            data-reader-action="settings"
                        >
                            Aa
                        </Button>
                    </template>
                    <NovelsReadingSettings
                        :prefs="prefs"
                        :can-spread="canSpread"
                        @update:prefs="emit('update:prefs', $event)"
                        @reset="emit('reset-prefs')"
                    />
                </Popover>
                <span v-else class="nr-touch-slot">
                    <IconButton
                        :variant="settingsOpen ? 'accent' : 'default'"
                        size="lg"
                        icon-class="i-lucide-a-large-small"
                        aria-label="阅读设置"
                        data-reader-action="settings"
                        @click="toggleSettings"
                    />
                </span>
            </div>

            <!-- 连续滚动模式顶部细进度条 -->
            <div v-if="!isPaged" class="nr-reader-bar__progress" data-reader-progress-bar :data-progress-value="displayProgress">
                <Progress :model-value="displayProgress" :max="100" size="sm" tone="accent" aria-label="阅读进度" />
            </div>
        </header>

        <!-- 主阅读舞台：桌面开段评抽屉时通过 padding-right 平滑平移，正文列宽保持锁定 -->
        <div class="nr-stage" data-reader-stage>
            <!-- 连续滚动模式 -->
            <main
                v-if="!isPaged"
                ref="scrollBodyRef"
                class="nr-scroll-body"
                data-reader-scroll-container
                @scroll.passive="handleScroll"
                @click="handleSurfaceTap"
            >
                <div class="nr-paper-shell">
                    <article class="nr-paper" data-reader-paper>
                        <!-- 加载骨架 -->
                        <div v-if="loading" class="nr-track nr-skeleton-stack" data-reader-loading aria-busy="true" aria-label="正在加载章节">
                            <div class="nr-skeleton-folio" :class="`nr-folio--${prefs.folio}`">
                                <Skeleton width="96px" height="12px" />
                                <Skeleton width="58%" height="32px" />
                                <Skeleton width="220px" height="12px" />
                            </div>
                            <Separator />
                            <Skeleton v-for="line in 10" :key="line" :width="line % 3 === 0 ? '76%' : '100%'" height="18px" />
                        </div>

                        <!-- 章节缺失 / 无正文 -->
                        <div v-else-if="isMissingState" class="nr-track nr-missing-wrap" data-reader-missing>
                            <EmptyState
                                icon-class="i-lucide-file-warning"
                                :title="chapter ? `${chapter.title}（正文待载入）` : '未找到该章节'"
                                :description="
                                    missingMessage ||
                                    (chapter
                                        ? '该章在原型样本中仅提供目录元数据；可切换至第一章或第三十八章体验完整阅读与分页。'
                                        : '该章节可能已被作者撤回或链接地址有误。')
                                "
                            >
                                <template #action>
                                    <div class="nr-missing-actions">
                                        <Button variant="primary" size="md" data-missing-action="back" @click="emit('back-to-work')">
                                            返回目录
                                        </Button>
                                        <Button
                                            v-if="work.id === 'qingdeng-lu'"
                                            variant="secondary"
                                            size="md"
                                            data-missing-action="open-sample"
                                            @click="emit('select-chapter', 'ch-38')"
                                        >
                                            读第三十八章完整样本
                                        </Button>
                                    </div>
                                </template>
                            </EmptyState>
                        </div>

                        <!-- 完整正文 -->
                        <Transition v-else name="nr-chapter-fade" mode="out-in">
                            <div :key="chapterTransitionKey" class="nr-track nr-chapter-flow" data-reader-chapter-content>
                                <!-- 章扉 -->
                                <header class="nr-folio" :class="`nr-folio--${prefs.folio}`" data-reader-folio-head>
                                    <p class="nr-folio__kicker select-none">
                                        <span>{{ currentVolumeTitle }}</span>
                                        <span aria-hidden="true">·</span>
                                        <span class="tabular-nums">第{{ chapterOrdinal }}章</span>
                                    </p>
                                    <h1 class="nr-folio__title select-text">{{ chapter!.title }}</h1>
                                    <p class="nr-folio__meta tabular-nums select-none">
                                        <span>{{ formatWordCount(chapter!.wordCount) }}</span>
                                        <span aria-hidden="true">·</span>
                                        <span>{{ chapter!.publishedAt }}</span>
                                        <span aria-hidden="true">·</span>
                                        <span>v{{ chapter!.versionNo }}</span>
                                    </p>
                                    <span class="nr-folio__rule" aria-hidden="true" />
                                </header>

                                <!-- 正文段落与右侧独立段评气泡轨 -->
                                <div class="nr-prose" data-reader-prose>
                                    <div
                                        v-for="(para, pIndex) in chapterParagraphs"
                                        :key="para.key"
                                        class="nr-para-row"
                                        :data-paragraph-key="para.key"
                                    >
                                        <p
                                            class="nr-para__text select-text"
                                            :class="{
                                                'is-active':
                                                    isCommentDrawerOpen &&
                                                    drawerMode === 'paragraph' &&
                                                    activeParagraph?.key === para.key,
                                            }"
                                            :data-paragraph-text="para.key"
                                        >
                                            {{ para.text }}
                                        </p>
                                        <div
                                            v-if="work.commentsEnabled"
                                            class="nr-para__gutter select-none"
                                            :class="{'has-count': paragraphCommentCount(para.key) > 0}"
                                        >
                                            <Button
                                                :variant="
                                                    isCommentDrawerOpen &&
                                                    drawerMode === 'paragraph' &&
                                                    activeParagraph?.key === para.key
                                                        ? 'subtle'
                                                        : 'ghost'
                                                "
                                                size="sm"
                                                class="nr-bubble-btn"
                                                :data-comment-bubble="para.key"
                                                :aria-label="
                                                    paragraphCommentCount(para.key) > 0
                                                        ? `第 ${pIndex + 1} 段，${paragraphCommentCount(para.key)} 条段评`
                                                        : `给第 ${pIndex + 1} 段写段评`
                                                "
                                                @click.stop="openParagraphThread(para.key)"
                                            >
                                                <span
                                                    v-if="paragraphCommentCount(para.key) > 0"
                                                    class="nr-bubble-num tabular-nums"
                                                >
                                                    {{ paragraphCommentCount(para.key) }}
                                                </span>
                                                <span v-else class="i-lucide-message-square-plus nr-bubble-icon" aria-hidden="true" />
                                            </Button>
                                        </div>
                                    </div>
                                </div>

                                <!-- 作者的话 -->
                                <aside v-if="chapter!.authorNote" class="nr-author-note">
                                    <p class="nr-author-note__label select-none">作者的话</p>
                                    <p class="nr-author-note__body select-text">{{ chapter!.authorNote }}</p>
                                </aside>

                                <!-- 章末上下章导航 -->
                                <nav class="nr-chapter-nav select-none" aria-label="章节导航" data-reader-chapter-nav>
                                    <Tooltip text="已是第一章" :disabled="prevChapter !== null">
                                        <span class="nr-nav-slot">
                                            <Button
                                                variant="secondary"
                                                size="md"
                                                block
                                                icon-class="i-lucide-chevron-left"
                                                :disabled="prevChapter === null"
                                                data-reader-nav="prev"
                                                @click="prevChapter && emit('select-chapter', prevChapter.id)"
                                            >
                                                上一章
                                            </Button>
                                        </span>
                                    </Tooltip>
                                    <Button
                                        variant="ghost"
                                        size="md"
                                        block
                                        icon-class="i-lucide-list"
                                        data-reader-nav="toc"
                                        @click="toggleTocDrawer"
                                    >
                                        目录
                                    </Button>
                                    <Tooltip text="已是最新一章" :disabled="nextChapter !== null">
                                        <span class="nr-nav-slot">
                                            <Button
                                                variant="secondary"
                                                size="md"
                                                block
                                                :disabled="nextChapter === null"
                                                data-reader-nav="next"
                                                @click="nextChapter && emit('select-chapter', nextChapter.id)"
                                            >
                                                <span>下一章</span>
                                                <span class="i-lucide-chevron-right nr-trailing-icon" aria-hidden="true" />
                                            </Button>
                                        </span>
                                    </Tooltip>
                                </nav>

                                <!-- 章末评论区 -->
                                <section class="nr-chapter-comments" aria-label="章末评论" data-reader-chapter-comments>
                                    <Separator />
                                    <div class="nr-chapter-comments__head select-none">
                                        <h2 class="nr-chapter-comments__title">章末评论</h2>
                                        <Badge v-if="work.commentsEnabled" tone="neutral" variant="soft" size="sm">
                                            <span class="tabular-nums">{{ chapterComments.length }}</span>
                                        </Badge>
                                    </div>
                                    <NovelsReadingComments
                                        v-model:draft="chapterEndDraft"
                                        scope="chapter"
                                        :threads="chapterComments"
                                        :comments-enabled="work.commentsEnabled"
                                        :role="role"
                                        placeholder="写下这一章的想法…"
                                        @submit="emit('submit-chapter-comment', $event)"
                                        @reply="emit('reply-chapter-comment', $event)"
                                        @require-login="emit('require-login', $event)"
                                    />
                                </section>
                            </div>
                        </Transition>
                    </article>
                </div>
            </main>

            <!-- 横向分页 / 宽屏双页模式 -->
            <main v-else ref="pagedViewportRef" class="nr-paged-body" data-reader-paged-stage @click="handleSurfaceTap">
                <div v-if="loading" class="nr-paper nr-paper--paged-single">
                    <div class="nr-track nr-skeleton-stack" data-reader-loading aria-busy="true">
                        <div class="nr-skeleton-folio" :class="`nr-folio--${prefs.folio}`">
                            <Skeleton width="96px" height="12px" />
                            <Skeleton width="58%" height="30px" />
                            <Skeleton width="200px" height="12px" />
                        </div>
                        <Skeleton v-for="line in 8" :key="line" :width="line % 3 === 0 ? '72%' : '100%'" height="18px" />
                    </div>
                </div>

                <div v-else-if="isMissingState" class="nr-paper nr-paper--paged-single">
                    <div class="nr-track nr-missing-wrap" data-reader-missing>
                        <EmptyState
                            icon-class="i-lucide-file-warning"
                            :title="chapter ? `${chapter.title}（正文待载入）` : '未找到该章节'"
                            description="该章在原型样本中仅提供目录元数据；可切换至第一章或第三十八章体验分页阅读。"
                        >
                            <template #action>
                                <Button variant="primary" size="md" data-missing-action="back" @click="emit('back-to-work')">
                                    返回目录
                                </Button>
                            </template>
                        </EmptyState>
                    </div>
                </div>

                <Transition v-else :name="pageDirection === 'next' ? 'nr-flip-next' : 'nr-flip-prev'" mode="out-in">
                    <!-- 双页对开书纸 -->
                    <div
                        v-if="isSpread"
                        :key="`spread-${chapterTransitionKey}-${activeSpreadIndex}-${pageTransitionSeq}`"
                        class="nr-paper nr-paper--spread"
                        data-reader-paper
                        data-reader-spread-sheet
                    >
                        <section
                            v-for="sheet in [activeSpreadPair.left, activeSpreadPair.right]"
                            :key="sheet ? sheet.pageNumber : 'blank-verso'"
                            class="nr-spread-leaf"
                        >
                            <template v-if="sheet">
                                <header v-if="sheet.hasFolio" class="nr-folio nr-folio--compact" :class="`nr-folio--${prefs.folio}`">
                                    <p class="nr-folio__kicker select-none">
                                        <span>{{ currentVolumeTitle }}</span>
                                        <span aria-hidden="true">·</span>
                                        <span class="tabular-nums">第{{ chapterOrdinal }}章</span>
                                    </p>
                                    <h1 class="nr-folio__title select-text">{{ chapter!.title }}</h1>
                                    <p class="nr-folio__meta tabular-nums select-none">
                                        <span>{{ formatWordCount(chapter!.wordCount) }}</span>
                                        <span aria-hidden="true">·</span>
                                        <span>{{ chapter!.publishedAt }}</span>
                                        <span aria-hidden="true">·</span>
                                        <span>v{{ chapter!.versionNo }}</span>
                                    </p>
                                    <span class="nr-folio__rule" aria-hidden="true" />
                                </header>
                                <div v-else class="nr-running-head select-none">
                                    <span>{{ sheet.pageNumber % 2 === 0 ? work.title : chapter!.title }}</span>
                                </div>

                                <div class="nr-prose">
                                    <div
                                        v-for="slice in sheet.items"
                                        :key="slice.sliceId"
                                        class="nr-para-row"
                                        :data-paragraph-key="slice.paragraphKey"
                                    >
                                        <p class="nr-para__text select-text" :class="sliceClasses(slice)" :data-paragraph-text="slice.paragraphKey">
                                            {{ slice.text }}
                                        </p>
                                        <div
                                            v-if="work.commentsEnabled && slice.isFirstSlice"
                                            class="nr-para__gutter select-none"
                                            :class="{'has-count': paragraphCommentCount(slice.paragraphKey) > 0}"
                                        >
                                            <Button
                                                variant="ghost"
                                                size="sm"
                                                class="nr-bubble-btn"
                                                :data-comment-bubble="slice.paragraphKey"
                                                :aria-label="`第 ${slice.paragraphIndex} 段段评`"
                                                @click.stop="openParagraphThread(slice.paragraphKey)"
                                            >
                                                <span v-if="paragraphCommentCount(slice.paragraphKey) > 0" class="nr-bubble-num tabular-nums">
                                                    {{ paragraphCommentCount(slice.paragraphKey) }}
                                                </span>
                                                <span v-else class="i-lucide-message-square-plus nr-bubble-icon" aria-hidden="true" />
                                            </Button>
                                        </div>
                                    </div>
                                </div>

                                <footer class="nr-leaf-foot tabular-nums select-none">{{ sheet.pageNumber }}</footer>
                            </template>
                            <div v-else class="nr-leaf-end select-none">
                                <span class="nr-leaf-end__mark">{{ chapter!.title }} · 终</span>
                                <Button
                                    v-if="work.commentsEnabled"
                                    variant="ghost"
                                    size="sm"
                                    icon-class="i-lucide-message-square-text"
                                    @click.stop="toggleCommentsDrawer"
                                >
                                    查看章末评论（{{ chapterComments.length }}）
                                </Button>
                            </div>
                        </section>
                    </div>

                    <!-- 单页分页书纸 -->
                    <article
                        v-else
                        :key="`single-${chapterTransitionKey}-${currentPageIndex}-${pageTransitionSeq}`"
                        class="nr-paper nr-paper--paged-single"
                        data-reader-paper
                        data-reader-single-sheet
                    >
                        <div class="nr-track nr-single-leaf">
                            <header v-if="activeSingleSheet.hasFolio" class="nr-folio nr-folio--compact" :class="`nr-folio--${prefs.folio}`">
                                <p class="nr-folio__kicker select-none">
                                    <span>{{ currentVolumeTitle }}</span>
                                    <span aria-hidden="true">·</span>
                                    <span class="tabular-nums">第{{ chapterOrdinal }}章</span>
                                </p>
                                <h1 class="nr-folio__title select-text">{{ chapter!.title }}</h1>
                                <p class="nr-folio__meta tabular-nums select-none">
                                    <span>{{ formatWordCount(chapter!.wordCount) }}</span>
                                    <span aria-hidden="true">·</span>
                                    <span>{{ chapter!.publishedAt }}</span>
                                    <span aria-hidden="true">·</span>
                                    <span>v{{ chapter!.versionNo }}</span>
                                </p>
                                <span class="nr-folio__rule" aria-hidden="true" />
                            </header>
                            <div v-else class="nr-running-head select-none">
                                <span>{{ chapter!.title }}</span>
                            </div>

                            <div class="nr-prose">
                                <div
                                    v-for="slice in activeSingleSheet.items"
                                    :key="slice.sliceId"
                                    class="nr-para-row"
                                    :data-paragraph-key="slice.paragraphKey"
                                >
                                    <p class="nr-para__text select-text" :class="sliceClasses(slice)" :data-paragraph-text="slice.paragraphKey">
                                        {{ slice.text }}
                                    </p>
                                    <div
                                        v-if="work.commentsEnabled && slice.isFirstSlice"
                                        class="nr-para__gutter select-none"
                                        :class="{'has-count': paragraphCommentCount(slice.paragraphKey) > 0}"
                                    >
                                        <Button
                                            :variant="
                                                isCommentDrawerOpen &&
                                                drawerMode === 'paragraph' &&
                                                activeParagraph?.key === slice.paragraphKey
                                                    ? 'subtle'
                                                    : 'ghost'
                                            "
                                            size="sm"
                                            class="nr-bubble-btn"
                                            :data-comment-bubble="slice.paragraphKey"
                                            :aria-label="`第 ${slice.paragraphIndex} 段段评`"
                                            @click.stop="openParagraphThread(slice.paragraphKey)"
                                        >
                                            <span v-if="paragraphCommentCount(slice.paragraphKey) > 0" class="nr-bubble-num tabular-nums">
                                                {{ paragraphCommentCount(slice.paragraphKey) }}
                                            </span>
                                            <span v-else class="i-lucide-message-square-plus nr-bubble-icon" aria-hidden="true" />
                                        </Button>
                                    </div>
                                </div>
                            </div>

                            <div v-if="isAtChapterEndSheet && work.commentsEnabled" class="nr-single-end-comment select-none">
                                <Button
                                    variant="ghost"
                                    size="sm"
                                    icon-class="i-lucide-message-square-text"
                                    @click.stop="toggleCommentsDrawer"
                                >
                                    章末评论（{{ chapterComments.length }}）
                                </Button>
                            </div>
                        </div>
                    </article>
                </Transition>

                <!-- 分页底部翻页控制条 -->
                <footer v-if="hasFullBody && !loading" class="nr-pager-bar select-none" data-reader-pager @click.stop>
                    <Button
                        variant="ghost"
                        size="sm"
                        icon-class="i-lucide-chevron-left"
                        :disabled="currentPageIndex === 0 && prevChapter === null"
                        data-reader-page="prev"
                        @click="goPrevPage"
                    >
                        {{ currentPageIndex === 0 ? "上一章" : "上一页" }}
                    </Button>
                    <span class="nr-pager-bar__indicator tabular-nums" data-reader-page-indicator>
                        {{ pageIndicatorText }}
                    </span>
                    <Button
                        variant="ghost"
                        size="sm"
                        :disabled="isAtChapterEndSheet && nextChapter === null"
                        data-reader-page="next"
                        @click="goNextPage"
                    >
                        <span>{{ isAtChapterEndSheet ? "下一章" : "下一页" }}</span>
                        <span class="i-lucide-chevron-right nr-trailing-icon" aria-hidden="true" />
                    </Button>
                </footer>

                <!-- 隐藏真实测高容器（仅在分页模式下同步字体与列宽） -->
                <div ref="measureHostRef" class="nr-measure-host" aria-hidden="true">
                    <p v-for="para in chapterParagraphs" :key="para.key" class="nr-para__text" :data-measure-p="para.key">
                        {{ para.text }}
                    </p>
                </div>
            </main>
        </div>

        <!-- 手机沉浸态（模式 B）底部快捷栏 -->
        <nav
            v-if="isMobile && mobileBarMode === 'immersive'"
            class="nr-mobile-bottom select-none"
            :class="{'is-hidden': !bottomBarVisible}"
            :aria-hidden="!bottomBarVisible"
            aria-label="章节快捷栏"
            data-reader-mobile-bottombar
        >
            <span class="nr-touch-slot">
                <Button
                    variant="ghost"
                    size="md"
                    icon-class="i-lucide-chevron-left"
                    :disabled="prevChapter === null"
                    data-reader-mobile-nav="prev"
                    @click="prevChapter && emit('select-chapter', prevChapter.id)"
                >
                    上一章
                </Button>
            </span>
            <span class="nr-mobile-bottom__meta tabular-nums">
                {{ isPaged ? pageIndicatorText : `${displayProgress}%` }}
            </span>
            <span class="nr-touch-slot">
                <Button
                    variant="ghost"
                    size="md"
                    :disabled="nextChapter === null"
                    data-reader-mobile-nav="next"
                    @click="nextChapter && emit('select-chapter', nextChapter.id)"
                >
                    <span>下一章</span>
                    <span class="i-lucide-chevron-right nr-trailing-icon" aria-hidden="true" />
                </Button>
            </span>
        </nav>

        <!-- 桌面右侧并栏评论抽屉（平滑 transform + opacity，与主舞台 padding-right 同步） -->
        <aside
            v-if="!isMobile"
            class="nr-dock"
            :class="{'is-open': isDesktopCommentDocked}"
            :aria-hidden="!isDesktopCommentDocked"
            aria-label="章节与段落评论"
            data-reader-comment-dock
        >
            <div class="nr-dock__head select-none">
                <Tabs v-model="activeDrawerTabValue" :items="drawerTabs" aria-label="评论分类" />
                <IconButton
                    size="sm"
                    icon-class="i-lucide-x"
                    aria-label="关闭评论面板"
                    data-reader-drawer-close
                    @click="emit('update:drawerMode', 'closed')"
                />
            </div>

            <div v-if="activeDrawerTabValue === 'paragraph' && activeParagraph" class="nr-dock__quote">
                <span class="nr-dock__quote-label select-none tabular-nums">第 {{ activeParagraphIndex }} 段</span>
                <p class="nr-dock__quote-text select-text">{{ activeParagraph.text }}</p>
            </div>

            <div id="nr-drawer-panel-body" class="nr-dock__body">
                <NovelsReadingComments
                    :scope="activeDrawerTabValue === 'paragraph' ? 'paragraph' : 'chapter-dock'"
                    :threads="activeDrawerTabValue === 'paragraph' ? activeParagraphThreads : chapterComments"
                    :comments-enabled="work.commentsEnabled"
                    :role="role"
                    :show-composer="false"
                    compact
                    :empty-title="activeDrawerTabValue === 'paragraph' ? '这一段还没有评论' : '这一章还没有评论'"
                    empty-description="写下读到此处的第一条眉批。"
                    @reply="handleDrawerReply"
                    @require-login="emit('require-login', $event)"
                />
            </div>

            <div class="nr-dock__foot">
                <div v-if="!work.commentsEnabled" class="nr-dock__closed">
                    <span class="i-lucide-message-square-off" aria-hidden="true" />
                    <span>作者已关闭本作品评论</span>
                </div>
                <template v-else>
                    <Textarea
                        v-model="drawerDraft"
                        :rows="2"
                        :maxlength="500"
                        autosize
                        :max-rows="4"
                        :placeholder="activeDrawerTabValue === 'paragraph' ? '写一条段评…' : '写一条章末评…'"
                        aria-label="发表评论"
                        data-comment-input="drawer"
                    />
                    <div class="nr-dock__foot-bar select-none">
                        <span class="nr-dock__count tabular-nums">{{ drawerDraft.length }} / 500</span>
                        <Button
                            variant="primary"
                            size="sm"
                            :disabled="!canSubmitDrawerDraft"
                            data-comment-submit="drawer"
                            @click="handleDrawerSubmit"
                        >
                            发表
                        </Button>
                    </div>
                </template>
            </div>
        </aside>

        <!-- 移动端底部评论抽屉 -->
        <Drawer
            :open="isMobile && isCommentDrawerOpen"
            direction="bottom"
            title="评论"
            content-class="nr-drawer-sheet"
            @update:open="(open) => !open && emit('update:drawerMode', 'closed')"
        >
            <div class="nr-mobile-drawer-body" data-reader-comment-drawer-mobile>
                <Tabs v-model="activeDrawerTabValue" :items="drawerTabs" aria-label="评论分类" />
                <div v-if="activeDrawerTabValue === 'paragraph' && activeParagraph" class="nr-dock__quote nr-dock__quote--inline">
                    <span class="nr-dock__quote-label select-none tabular-nums">第 {{ activeParagraphIndex }} 段</span>
                    <p class="nr-dock__quote-text select-text">{{ activeParagraph.text }}</p>
                </div>
                <NovelsReadingComments
                    v-model:draft="drawerDraft"
                    scope="drawer-mobile"
                    :threads="activeDrawerTabValue === 'paragraph' ? activeParagraphThreads : chapterComments"
                    :comments-enabled="work.commentsEnabled"
                    :role="role"
                    compact
                    :placeholder="activeDrawerTabValue === 'paragraph' ? '写一条段评…' : '写一条章末评…'"
                    @submit="
                        (body) => {
                            if (activeDrawerTabValue === 'paragraph' && activeParagraph) {
                                emit('submit-paragraph-comment', {paragraphKey: activeParagraph.key, body});
                            } else {
                                emit('submit-chapter-comment', body);
                            }
                        }
                    "
                    @reply="handleDrawerReply"
                    @require-login="emit('require-login', $event)"
                />
            </div>
        </Drawer>

        <!-- 目录抽屉（桌面从左侧滑出、手机从底部滑出） -->
        <Drawer
            :open="isTocOpen"
            :direction="isMobile ? 'bottom' : 'left'"
            :title="`${work.title} · 目录`"
            :description="`共 ${work.chapters.length} 章`"
            :content-class="isMobile ? 'nr-drawer-sheet' : undefined"
            @update:open="(open) => !open && emit('update:drawerMode', 'closed')"
        >
            <div class="nr-toc-drawer" data-reader-toc-drawer>
                <div class="nr-toc-drawer__head select-none">
                    <span class="nr-toc-drawer__meta tabular-nums">{{ work.volumes.length }} 卷 · {{ work.chapters.length }} 章</span>
                    <SegmentedControl
                        :model-value="tocReversed ? 'desc' : 'asc'"
                        :options="tocSortOptions"
                        variant="raised"
                        size="xs"
                        aria-label="目录排序"
                        @update:model-value="updateTocSort"
                    />
                </div>

                <div class="nr-toc-drawer__groups">
                    <section v-for="group in volumeGroups" :key="group.id" class="nr-toc-drawer__group">
                        <h3 class="nr-toc-drawer__vol select-none">
                            <span>{{ group.title }}</span>
                            <span class="tabular-nums">{{ group.totalCount }} 章</span>
                        </h3>
                        <div class="nr-toc-drawer__list">
                            <Button
                                v-for="item in group.chapters"
                                :key="item.id"
                                :variant="chapter?.id === item.id ? 'subtle' : 'ghost'"
                                size="md"
                                block
                                focus-ring="inset"
                                class="nr-toc-drawer__item"
                                :class="{'is-current': chapter?.id === item.id}"
                                :data-reader-toc-item="item.id"
                                @click="handleTocSelect(item.id)"
                            >
                                <span class="nr-toc-drawer__item-row">
                                    <span class="nr-truncate">{{ item.title }}</span>
                                    <span class="nr-toc-drawer__words tabular-nums">{{ formatCount(item.wordCount) }}</span>
                                </span>
                            </Button>
                        </div>
                    </section>
                </div>
            </div>
        </Drawer>

        <!-- 移动端底部设置抽屉 -->
        <Drawer
            :open="isMobile && settingsOpen"
            direction="bottom"
            title="阅读设置"
            content-class="nr-drawer-sheet"
            @update:open="emit('update:settingsOpen', $event)"
        >
            <NovelsReadingSettings
                :prefs="prefs"
                :can-spread="false"
                hide-measure
                @update:prefs="emit('update:prefs', $event)"
                @reset="emit('reset-prefs')"
            />
        </Drawer>
    </div>
</template>

<style scoped>
.nr-reader {
    --nr-bar-h: 48px;
    --nr-paper-w: 960px;
    --nr-gutter-w: 44px;
    position: relative;
    display: flex;
    flex-direction: column;
    width: 100%;
    height: 100%;
    min-height: 100%;
    background-color: var(--bg-main);
    color: var(--page-ink);
    font-family: var(--font-ui);
    overflow: clip;
}

/* ---- 顶栏 ---- */
.nr-reader-bar {
    position: absolute;
    inset: 0 0 auto 0;
    z-index: 20;
    box-sizing: border-box;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-4);
    height: var(--nr-bar-h);
    padding: 0 var(--space-6);
    background-color: color-mix(in srgb, var(--bg-main) 88%, transparent);
    backdrop-filter: var(--overlay-blur);
    border-bottom: var(--border-w) solid var(--divider);
    transform: translateY(0);
    opacity: 1;
    transition:
        transform var(--motion-move) var(--ease-layout),
        opacity var(--motion-move) var(--ease-layout);
}

.nr-reader-bar.is-hidden {
    transform: translateY(-100%);
    opacity: 0;
    pointer-events: none;
}

.nr-reader-bar__left {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    min-width: 0;
    flex: 1 1 0;
}

.nr-reader-bar__sep {
    color: var(--text-muted);
    font-size: var(--text-xs);
}

.nr-reader-bar__chapter {
    font-size: var(--text-sm);
    font-weight: var(--weight-medium);
    color: var(--text-secondary);
}

.nr-reader-bar__right {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    flex: none;
}

.nr-reader-bar__mobile-title {
    display: none;
}

.nr-bar-count {
    margin-left: var(--space-1);
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    color: var(--text-muted);
}

.nr-reader-bar__progress {
    position: absolute;
    inset: auto 0 0 0;
    height: 2px;
    overflow: hidden;
    line-height: 0;
    pointer-events: none;
}

.nr-touch-slot {
    display: inline-flex;
    align-items: center;
    justify-content: center;
}

/* ---- 主舞台与桌面并栏平移 ---- */
.nr-stage {
    position: relative;
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    flex: 1 1 0;
    min-height: 0;
    padding-top: var(--nr-bar-h);
    padding-right: 0;
}

.nr-reader--mobile-immersive .nr-stage {
    padding-top: 0;
}

.nr-reader--animated .nr-stage {
    transition: padding-right var(--motion-layout) var(--ease-layout);
}

.nr-reader--docked .nr-stage {
    padding-right: var(--nr-dock-w);
}

/* ---- 滚动阅读纸面 ---- */
.nr-scroll-body {
    flex: 1 1 0;
    min-height: 0;
    overflow-y: auto;
    overflow-x: hidden;
    -webkit-overflow-scrolling: touch;
}

.nr-paper-shell {
    box-sizing: border-box;
    display: flex;
    justify-content: center;
    width: 100%;
    padding: 28px 16px 64px;
}

.nr-paper {
    box-sizing: border-box;
    width: min(var(--nr-paper-w), 100%);
    background-color: var(--page-surface);
    border: var(--border-w) solid var(--page-rule);
    border-radius: var(--radius-panel);
    box-shadow: var(--shell-card-shadow);
    /* 始终按当前包含块宽度动态扣留纸面内边距，确保桌面并栏抽屉开关过渡的每一帧都不挤压 --nr-measure。 */
    padding: 56px clamp(8px, calc((100% - var(--nr-measure) - var(--border-w) * 2) / 2), 48px) 64px;
    color: var(--page-ink);
}

.nr-track {
    width: min(var(--nr-measure), 100%);
    margin: 0 auto;
}

/* ---- 分页与双页纸面 ---- */
.nr-paged-body {
    position: relative;
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 12px;
    flex: 1 1 0;
    min-height: 0;
    padding: 20px 24px 16px;
    overflow: hidden;
}

.nr-paper--paged-single {
    display: flex;
    flex-direction: column;
    flex: 1 1 0;
    min-height: 0;
    max-height: 760px;
    padding: 40px clamp(8px, calc((100% - var(--nr-measure) - var(--border-w) * 2) / 2), 40px) 28px;
    overflow: hidden;
}

.nr-single-leaf {
    display: flex;
    flex-direction: column;
    flex: 1 1 0;
    min-height: 0;
}

.nr-single-end-comment {
    display: flex;
    justify-content: center;
    margin-top: auto;
    padding-top: var(--space-5);
}

.nr-paper--spread {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    width: min(1260px, 100%);
    flex: 1 1 0;
    min-height: 0;
    max-height: 760px;
    padding: 0;
    overflow: hidden;
}

.nr-spread-leaf {
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
    padding: 36px 44px 24px 52px;
}

.nr-spread-leaf + .nr-spread-leaf {
    border-left: var(--border-w) solid var(--page-rule);
    padding: 36px 52px 24px 44px;
}

.nr-running-head {
    flex: none;
    height: 28px;
    margin-bottom: var(--space-5);
    font-family: var(--font-ui);
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    color: var(--text-muted);
    letter-spacing: 0.04em;
}

.nr-leaf-foot {
    flex: none;
    margin-top: auto;
    padding-top: var(--space-4);
    text-align: center;
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    color: var(--text-muted);
}

.nr-leaf-end {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: var(--space-5);
    flex: 1 1 0;
    color: var(--text-muted);
}

.nr-leaf-end__mark {
    font-family: var(--font-display);
    font-size: var(--text-sm);
    font-weight: var(--weight-normal);
    letter-spacing: 0.08em;
}

.nr-pager-bar {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 24px;
    flex: none;
    height: 36px;
}

.nr-pager-bar__indicator {
    min-width: 112px;
    text-align: center;
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    color: var(--text-muted);
}

/* 隐藏真实测量层 */
.nr-measure-host {
    position: absolute;
    left: -99999px;
    top: 0;
    visibility: hidden;
    pointer-events: none;
    contain: layout style;
}

/* ---- 章扉 ---- */
.nr-folio {
    display: flex;
    flex-direction: column;
    gap: 10px;
    margin-bottom: 36px;
    padding-right: var(--nr-gutter-w);
}

.nr-folio--compact {
    gap: 8px;
    margin-bottom: 24px;
}

.nr-folio--centered {
    align-items: center;
    text-align: center;
}

.nr-folio--left {
    align-items: flex-start;
    text-align: left;
}

.nr-folio__kicker {
    display: inline-flex;
    align-items: center;
    gap: var(--space-3);
    margin: 0;
    font-family: var(--font-ui);
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    letter-spacing: 0.1em;
    color: var(--text-muted);
}

.nr-folio__title {
    margin: 0;
    font-family: var(--font-display);
    font-size: 28px;
    font-weight: var(--weight-medium);
    line-height: 1.3;
    letter-spacing: 0.02em;
    color: var(--page-ink);
}

.nr-folio--compact .nr-folio__title {
    font-size: 28px;
}

.nr-folio__meta {
    display: inline-flex;
    align-items: center;
    gap: var(--space-3);
    margin: 0;
    font-family: var(--font-ui);
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    color: var(--text-muted);
}

.nr-folio__rule {
    width: 40px;
    height: var(--border-w);
    margin-top: 8px;
    background-color: var(--page-rule);
}

.nr-folio--left .nr-folio__rule {
    width: 100%;
}

/* ---- 正文排印与段评气泡轨道 ---- */
.nr-prose {
    display: flex;
    flex-direction: column;
    gap: calc(var(--nr-font-size) * 0.92);
}

.nr-para-row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) var(--nr-gutter-w);
    align-items: start;
}

.nr-para__text {
    margin: 0;
    /* 硬约束单行不超过 42 个汉字，同时保留 640 / 700 / 760 三档视觉行宽阶梯。 */
    max-width: 41em;
    font-family: var(--font-display);
    font-size: var(--nr-font-size);
    font-weight: var(--weight-normal);
    line-height: var(--nr-line-height);
    text-indent: 2em;
    text-align: justify;
    text-justify: inter-ideograph;
    color: var(--page-ink);
    border-radius: var(--radius-control);
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.nr-para__text--cont {
    text-indent: 0;
}

.nr-para__text.is-active {
    background-color: var(--bg-subtle);
}

.nr-para__gutter {
    display: flex;
    justify-content: flex-end;
    padding-top: 3px;
    padding-left: var(--space-3);
    opacity: 0;
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.nr-para__gutter.has-count,
.nr-para-row:hover .nr-para__gutter,
.nr-para-row:focus-within .nr-para__gutter {
    opacity: 1;
}

.nr-bubble-btn {
    min-width: 28px;
    padding-inline: var(--space-2);
}

.nr-bubble-num {
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    color: var(--text-muted);
}

.nr-bubble-icon {
    width: 14px;
    height: 14px;
    color: var(--text-muted);
}

/* ---- 作者的话 / 章节导航 / 章末评论 ---- */
.nr-author-note {
    margin: 40px var(--nr-gutter-w) 0 0;
    padding: 16px 20px;
    border-left: 2px solid var(--page-rule);
    background-color: var(--bg-subtle);
    border-radius: var(--radius-control);
}

.nr-author-note__label {
    margin: 0 0 6px;
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    color: var(--text-muted);
}

.nr-author-note__body {
    margin: 0;
    font-family: var(--font-display);
    font-size: var(--text-sm);
    font-weight: var(--weight-normal);
    line-height: 1.75;
    color: var(--text-secondary);
}

.nr-chapter-nav {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: var(--space-5);
    margin: 44px var(--nr-gutter-w) 0 0;
}

.nr-nav-slot {
    display: flex;
}

.nr-chapter-comments {
    display: flex;
    flex-direction: column;
    gap: 20px;
    margin: 44px var(--nr-gutter-w) 0 0;
}

.nr-chapter-comments__head {
    display: flex;
    align-items: center;
    gap: var(--space-4);
    padding-top: var(--space-2);
}

.nr-chapter-comments__title {
    margin: 0;
    font-family: var(--font-display);
    font-size: var(--text-lg);
    font-weight: var(--weight-medium);
    color: var(--page-ink);
}

/* ---- 骨架与缺失 ---- */
.nr-skeleton-stack {
    display: flex;
    flex-direction: column;
    gap: 18px;
    padding-right: var(--nr-gutter-w);
}

.nr-skeleton-folio {
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding-bottom: 12px;
}

.nr-missing-wrap {
    padding: 48px 0;
}

.nr-missing-actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: var(--space-4);
}

/* ---- 桌面右侧并栏评论面板 ---- */
.nr-dock {
    position: absolute;
    inset: var(--nr-bar-h) 0 0 auto;
    z-index: 15;
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    width: var(--nr-dock-w);
    background-color: var(--panel-surface);
    border-left: var(--border-w) solid var(--divider);
    transform: translateX(100%);
    opacity: 0;
    pointer-events: none;
}

.nr-reader--animated .nr-dock {
    transition:
        transform var(--motion-layout) var(--ease-layout),
        opacity var(--motion-base) var(--ease-layout);
}

.nr-dock.is-open {
    transform: translateX(0);
    opacity: 1;
    pointer-events: auto;
}

.nr-dock__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    padding: var(--space-3) var(--space-5) 0 var(--space-6);
    flex: none;
}

.nr-dock__quote {
    flex: none;
    display: flex;
    flex-direction: column;
    gap: 4px;
    margin: var(--space-5) var(--space-6) 0;
    padding: var(--space-4) var(--space-5);
    border-left: 2px solid var(--page-rule);
    background-color: var(--bg-subtle);
    border-radius: var(--radius-control);
}

.nr-dock__quote--inline {
    margin: 0;
}

.nr-dock__quote-label {
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    color: var(--text-muted);
}

.nr-dock__quote-text {
    margin: 0;
    font-family: var(--font-display);
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    line-height: 1.65;
    color: var(--text-secondary);
    display: -webkit-box;
    -webkit-line-clamp: 3;
    -webkit-box-orient: vertical;
    overflow: hidden;
}

.nr-dock__body {
    flex: 1 1 0;
    min-height: 0;
    overflow-y: auto;
    padding: var(--space-6);
}

.nr-dock__foot {
    flex: none;
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
    padding: var(--space-5) var(--space-6);
    border-top: var(--border-w) solid var(--divider);
    background-color: var(--panel-surface);
}

.nr-dock__foot-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-4);
}

.nr-dock__count {
    font-size: var(--text-xs);
    color: var(--text-muted);
}

.nr-dock__closed {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    font-size: var(--text-xs);
    color: var(--text-muted);
}

/* ---- 目录与移动抽屉内部排版 ---- */
.nr-mobile-drawer-body {
    display: flex;
    flex-direction: column;
    gap: var(--space-5);
}

.nr-toc-drawer {
    display: flex;
    flex-direction: column;
    gap: var(--space-5);
}

.nr-toc-drawer__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-4);
}

.nr-toc-drawer__meta {
    font-size: var(--text-xs);
    color: var(--text-muted);
}

.nr-toc-drawer__groups {
    display: flex;
    flex-direction: column;
    gap: var(--space-6);
}

.nr-toc-drawer__group {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
}

.nr-toc-drawer__vol {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin: 0;
    padding: var(--space-2) var(--space-3);
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    color: var(--text-muted);
}

.nr-toc-drawer__list {
    display: flex;
    flex-direction: column;
    gap: 2px;
}

.nr-toc-drawer__item {
    justify-content: flex-start;
}

.nr-toc-drawer__item-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-4);
    width: 100%;
    min-width: 0;
}

.nr-toc-drawer__item.is-current {
    color: var(--accent-text);
}

.nr-toc-drawer__words {
    flex: none;
    font-size: var(--text-xs);
    color: var(--text-muted);
}

/* ---- 手机沉浸底栏 ---- */
.nr-mobile-bottom {
    position: absolute;
    inset: auto 0 0 0;
    z-index: 20;
    box-sizing: border-box;
    display: flex;
    align-items: center;
    justify-content: space-between;
    height: 52px;
    padding: 0 var(--space-4);
    background-color: color-mix(in srgb, var(--bg-main) 92%, transparent);
    backdrop-filter: var(--overlay-blur);
    border-top: var(--border-w) solid var(--divider);
    transform: translateY(0);
    opacity: 1;
    transition:
        transform var(--motion-move) var(--ease-layout),
        opacity var(--motion-move) var(--ease-layout);
}

.nr-mobile-bottom.is-hidden {
    transform: translateY(100%);
    opacity: 0;
    pointer-events: none;
}

.nr-mobile-bottom__meta {
    font-size: var(--text-xs);
    color: var(--text-muted);
}

/* ---- 切章淡入与翻页纯 transform / opacity 动效 ---- */
.nr-chapter-fade-enter-active {
    transition: opacity var(--motion-base) var(--ease-layout);
}

.nr-chapter-fade-leave-active {
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.nr-chapter-fade-enter-from,
.nr-chapter-fade-leave-to {
    opacity: 0;
}

.nr-flip-next-enter-active,
.nr-flip-prev-enter-active {
    transition:
        transform var(--motion-move) var(--ease-layout),
        opacity var(--motion-move) var(--ease-layout);
}

.nr-flip-next-leave-active,
.nr-flip-prev-leave-active {
    transition:
        transform var(--motion-fast) var(--ease-layout),
        opacity var(--motion-fast) var(--ease-layout);
}

.nr-flip-next-enter-from {
    opacity: 0;
    transform: translateX(18px);
}

.nr-flip-next-leave-to {
    opacity: 0;
    transform: translateX(-18px);
}

.nr-flip-prev-enter-from {
    opacity: 0;
    transform: translateX(-18px);
}

.nr-flip-prev-leave-to {
    opacity: 0;
    transform: translateX(18px);
}

.nr-truncate {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

/* ---- 移动端铺满无边纸面（<= 720px） ---- */
@container ns-shell (max-width: 720px) {
    .nr-reader {
        --nr-bar-h: 52px;
        --nr-gutter-w: 28px;
        background-color: var(--page-surface);
    }

    .nr-reader-bar {
        padding: 0 var(--space-2);
    }

    .nr-reader-bar__left {
        flex: 0 0 auto;
    }

    .nr-reader-bar__right {
        flex: 1 1 0;
        min-width: 0;
        justify-content: flex-end;
        gap: 0;
    }

    .nr-reader-bar__mobile-title {
        display: block;
        flex: 1 1 0;
        min-width: 0;
        margin-right: var(--space-2);
        font-size: var(--text-sm);
        font-weight: var(--weight-medium);
        color: var(--text-main);
    }

    .nr-touch-slot {
        min-width: 44px;
        min-height: 44px;
    }

    .nr-paper-shell {
        padding: 0;
    }

    .nr-paper,
    .nr-reader--docked .nr-paper {
        width: 100%;
        border: none;
        border-radius: 0;
        box-shadow: none;
        padding: 28px 16px 48px 18px;
    }

    .nr-paged-body {
        padding: 0;
        gap: 0;
    }

    .nr-paper--paged-single {
        width: 100%;
        max-height: none;
        border: none;
        border-radius: 0;
        box-shadow: none;
        padding: 20px 16px 8px 18px;
    }

    .nr-pager-bar {
        width: 100%;
        height: 48px;
        padding: 0 var(--space-4);
        justify-content: space-between;
        border-top: var(--border-w) solid var(--divider);
        background-color: var(--page-surface);
    }

    .nr-folio {
        margin-bottom: 24px;
        padding-right: 0;
    }

    .nr-folio__title {
        font-size: 24px;
    }

    .nr-para__text {
        text-align: left;
    }

    .nr-para__gutter {
        padding-left: var(--space-1);
    }

    .nr-bubble-btn {
        min-width: 24px;
    }

    .nr-author-note,
    .nr-chapter-nav,
    .nr-chapter-comments,
    .nr-skeleton-stack {
        margin-right: 0;
        padding-right: 0;
    }

    .nr-chapter-nav {
        gap: var(--space-3);
        margin-top: 32px;
    }

}
.nr-trailing-icon {
    width: 14px;
    height: 14px;
    flex: none;
}

@media (prefers-reduced-motion: reduce) {
    .nr-reader-bar,
    .nr-mobile-bottom,
    .nr-stage,
    .nr-dock,
    .nr-flip-next-enter-active,
    .nr-flip-next-leave-active,
    .nr-flip-prev-enter-active,
    .nr-flip-prev-leave-active {
        transition-property: opacity;
        transition-duration: var(--motion-fast);
    }

    .nr-flip-next-enter-from,
    .nr-flip-next-leave-to,
    .nr-flip-prev-enter-from,
    .nr-flip-prev-leave-to {
        transform: none;
    }
}
</style>

<style>
.nr-settings-popover {
    width: 344px;
    padding: var(--space-6);
}

.nr-drawer-sheet {
    max-height: 78dvh;
}
</style>
