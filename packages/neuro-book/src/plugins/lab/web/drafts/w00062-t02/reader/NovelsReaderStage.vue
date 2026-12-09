<script setup lang="ts">
/**
 * 可复用阅读舞台组件：仅通过 props 与 emit 通信，不感知 Lab、样本数据与路由，也不绘制顶底栏与抽屉。
 * 职责：
 * - 渲染纸面、章扉、按块排版的净化 HTML（委托给 NovelsReaderBlockHtml）与等轨段评气泡；
 * - 支持连续滚动、单页分页与宽屏双页对开，使用不可见测量层按真实块高分页（整块不切半，超高块独占一页页内滚动）；
 * - 统一走 `resolveTap` / `resolveSwipe` 处理轻点热区、选区优先清除与分页触控横向滑动（含 `pointercancel`）；
 * - 渲染移动端收栏时的极简无位移读数（滚动：贴底 2px 进度线；分页：右下角 12px 页码）与桌面分页边缘悬停翻页箭头；
 * - 当 `source.kind !== "blocks"` 时展示 `EmptyState`（“暂不支持这种内容”）。
 */
import {Button, EmptyState, IconButton, Progress, Skeleton, Tooltip} from "@notnotype/nb-ui/components";
import {computed, nextTick, onBeforeUnmount, onMounted, ref, watch} from "vue";

import NovelsReaderBlockHtml, {type QuoteStyle} from "./NovelsReaderBlockHtml.vue";
import {
    buildSpreadPairs,
    DEFAULT_GESTURE_CONFIG,
    findPageIndexForBlock,
    getBlockSpacingPx,
    pageIndexToProgress,
    paginateBlocks,
    progressToPageIndex,
    progressToScrollTop,
    resolveSwipe,
    resolveTap,
    scrollMetricsToProgress,
    type MeasuredBlock,
    type ReaderBlock,
    type ReaderChapterMeta,
    type ReaderGestureConfig,
    type ReaderPageSheet,
    type ReaderPrefs,
    type ReaderSource,
    type ReadingMode,
    type SpreadPair,
    type TapAction,
    type TapTargetKind,
} from "./reader-core";

export interface ReaderPageChangePayload {
    readonly pageIndex: number;
    readonly totalPages: number;
    readonly isSpread: boolean;
    readonly firstBlockIndex: number;
    readonly overflowScroll: boolean;
    readonly maxRemainingHeightPx: number;
}

export interface ReaderProgressPayload {
    readonly percent: number;
    readonly firstBlockIndex: number;
}

const props = withDefaults(
    defineProps<{
        readonly source: ReaderSource;
        readonly chapter: ReaderChapterMeta | null;
        readonly prefs: ReaderPrefs;
        readonly effectiveMode: ReadingMode;
        readonly isMobile: boolean;
        readonly barsOpen: boolean;
        readonly loading?: boolean;
        readonly animated?: boolean;
        readonly chapterTransitionKey?: number;
        readonly activeParagraphKey?: string | null;
        readonly paragraphCommentCounts?: Readonly<Record<string, number>>;
        readonly chapterCommentCount?: number;
        readonly gestureConfig?: ReaderGestureConfig;
        /** 首次渲染或指定场景定位的起始块下标。 */
        readonly initialBlockIndex?: number;
        readonly missingTitle?: string;
        readonly missingDescription?: string;
        /** 仅原型阶段透传引用与标注样式方向，实现时移除。 */
        readonly quoteStyle?: QuoteStyle;
    }>(),
    {
        loading: false,
        animated: true,
        chapterTransitionKey: 0,
        activeParagraphKey: null,
        paragraphCommentCounts: () => ({}),
        chapterCommentCount: 0,
        gestureConfig: () => DEFAULT_GESTURE_CONFIG,
        initialBlockIndex: 0,
        missingTitle: "未找到该章节",
        missingDescription: "该章节可能尚未发布或已被作者撤回。",
        quoteStyle: "a",
    },
);

const emit = defineEmits<{
    (event: "tap", action: TapAction): void;
    (event: "page-change", payload: ReaderPageChangePayload): void;
    (event: "progress", payload: ReaderProgressPayload): void;
    (event: "open-paragraph-comments", paragraphKey: string): void;
    (event: "open-chapter-comments"): void;
    (event: "prev-chapter"): void;
    (event: "next-chapter"): void;
    (event: "scroll-start"): void;
    (event: "link-click", payload: {readonly href: string; readonly text: string}): void;
    (event: "back-from-missing"): void;
}>();

const stageRef = ref<HTMLElement | null>(null);
const scrollBodyRef = ref<HTMLElement | null>(null);
const pagedBodyRef = ref<HTMLElement | null>(null);
const measureHostRef = ref<HTMLElement | null>(null);
const measureFolioRef = ref<HTMLElement | null>(null);

const currentPageIndex = ref(0);
const pageDirection = ref<"next" | "prev">("next");
const pageTransitionSeq = ref(0);
const scrollProgress = ref(0);
const measuredPages = ref<ReaderPageSheet[]>([
    {pageNumber: 1, hasFolio: true, items: [], overflowScroll: false, usedHeightPx: 0, remainingHeightPx: 0},
]);
const measureVersion = ref(0);

let resizeObserver: ResizeObserver | null = null;
let measureRaf: number | null = null;
let ignoreScrollUntil = 0;
let suppressNextClick = false;
let suppressClickTimer: ReturnType<typeof setTimeout> | null = null;
let lastDownHadSelection = false;
let initialAnchorApplied = false;

interface ActivePointer {
    readonly id: number;
    readonly type: string;
    readonly startX: number;
    readonly startY: number;
    readonly startTime: number;
    readonly hadSelection: boolean;
}
let activePointer: ActivePointer | null = null;

const isSupportedBlocks = computed(() => (props.source as {readonly kind: string}).kind === "blocks");
const blocks = computed<readonly ReaderBlock[]>(() => (isSupportedBlocks.value ? props.source.blocks : []));
const isPaged = computed(() => props.effectiveMode !== "scroll");
const isSpread = computed(() => props.effectiveMode === "paged-spread");

const spreadPairs = computed<readonly SpreadPair[]>(() => buildSpreadPairs(measuredPages.value));
const activeSpreadIndex = computed(() => {
    const count = Math.max(1, spreadPairs.value.length);
    return Math.min(count - 1, Math.max(0, Math.floor(currentPageIndex.value / 2)));
});
const activeSingleSheet = computed<ReaderPageSheet>(
    () =>
        measuredPages.value[Math.min(measuredPages.value.length - 1, Math.max(0, currentPageIndex.value))] ?? {
            pageNumber: 1,
            hasFolio: true,
            items: [],
            overflowScroll: false,
            usedHeightPx: 0,
            remainingHeightPx: 0,
        },
);
const activeSpreadPair = computed<SpreadPair>(() => spreadPairs.value[activeSpreadIndex.value] ?? {spreadIndex: 0, left: activeSingleSheet.value, right: null});
const totalPages = computed(() => Math.max(1, measuredPages.value.length));
const isAtFirstPage = computed(() => (isSpread.value ? activeSpreadIndex.value === 0 : currentPageIndex.value === 0));
const isAtLastPage = computed(() => (isSpread.value ? activeSpreadIndex.value >= spreadPairs.value.length - 1 : currentPageIndex.value >= totalPages.value - 1));
const canGoPrev = computed(() => !isAtFirstPage.value || Boolean(props.chapter?.prevChapterId));
const canGoNext = computed(() => !isAtLastPage.value || Boolean(props.chapter?.nextChapterId));

const pageIndicatorText = computed(() => {
    if (isSpread.value) {
        const pair = activeSpreadPair.value;
        const range = pair.right ? `${pair.left.pageNumber}–${pair.right.pageNumber}` : String(pair.left.pageNumber);
        return `第 ${range} / ${totalPages.value} 页`;
    }
    return `第 ${activeSingleSheet.value.pageNumber} / ${totalPages.value} 页`;
});

const maxRemainingHeightPx = computed(() => {
    const nonTerminal = measuredPages.value.slice(0, -1).filter((p) => !p.overflowScroll);
    const pool = nonTerminal.length > 0 ? nonTerminal : measuredPages.value.filter((p) => !p.overflowScroll);
    if (pool.length === 0) return 0;
    return Math.max(...pool.map((p) => p.remainingHeightPx));
});

const stageVars = computed<Record<string, string>>(() => ({
    "--nr2-measure": `${props.prefs.measure}px`,
    "--nr2-font-size": `${props.prefs.fontSize}px`,
    "--nr2-line-height": String(props.prefs.lineHeight),
    "--nr2-para-spacing": String(props.prefs.paraSpacing),
    "--nr2-font-family": props.prefs.fontFamily === "sans" ? "var(--font-ui)" : "var(--font-display)",
    "--nr2-text-align": props.isMobile ? "left" : "justify",
}));

const showMobileScrollLine = computed(() => props.isMobile && !isPaged.value && !props.loading && isSupportedBlocks.value && props.chapter !== null);
const showMobilePageFolio = computed(() => props.isMobile && isPaged.value && !props.loading && isSupportedBlocks.value && props.chapter !== null);

function blockGapStyle(list: readonly ReaderBlock[], idx: number): Record<string, string> {
    if (idx === 0) return {};
    const prev = list[idx - 1]!;
    const curr = list[idx]!;
    const px = getBlockSpacingPx(prev.blockType, curr.blockType, props.prefs.fontSize, props.prefs.paraSpacing);
    return {marginTop: `${px}px`};
}

function commentCountFor(block: ReaderBlock): number {
    if (!block.commentable || !block.paragraphKey) return 0;
    return props.paragraphCommentCounts[block.paragraphKey] ?? 0;
}

function formatWords(count: number): string {
    if (count >= 10_000) return `${(count / 10_000).toFixed(1)} 万字`;
    return `${count.toLocaleString("zh-CN")} 字`;
}

function isSelectionNonEmpty(): boolean {
    if (typeof window === "undefined") return false;
    const sel = window.getSelection();
    return Boolean(sel && !sel.isCollapsed && sel.toString().trim().length > 0);
}

function classifyTapTarget(target: EventTarget | null): TapTargetKind {
    if (!(target instanceof Element)) return "other";
    if (target.closest("[data-reader-comment-bubble]")) return "comment-bubble";
    if (target.closest("a[href]")) return "link";
    if (target.closest("button, input, select, textarea, [role='button'], [role='slider'], [role='switch'], [data-reader-interactive]")) {
        return "interactive";
    }
    if (target.closest("[data-reader-prose-surface]")) return "prose-blank";
    return "other";
}

function getActiveFirstBlockIndex(): number {
    if (isPaged.value) {
        const sheet = isSpread.value ? activeSpreadPair.value.left : activeSingleSheet.value;
        return sheet.items[0]?.blockIndex ?? 0;
    }
    const container = scrollBodyRef.value;
    if (!container) return 0;
    const topEdge = container.getBoundingClientRect().top + 24;
    const rows = container.querySelectorAll<HTMLElement>("[data-block-index]");
    for (const row of rows) {
        if (row.getBoundingClientRect().bottom >= topEdge) {
            return Number(row.dataset.blockIndex ?? "0");
        }
    }
    return 0;
}

function emitPageState(): void {
    const firstBlockIndex = (isSpread.value ? activeSpreadPair.value.left : activeSingleSheet.value).items[0]?.blockIndex ?? 0;
    const percent = pageIndexToProgress(currentPageIndex.value, totalPages.value, isSpread.value);
    emit("page-change", {
        pageIndex: currentPageIndex.value,
        totalPages: totalPages.value,
        isSpread: isSpread.value,
        firstBlockIndex,
        overflowScroll: isSpread.value
            ? activeSpreadPair.value.left.overflowScroll || Boolean(activeSpreadPair.value.right?.overflowScroll)
            : activeSingleSheet.value.overflowScroll,
        maxRemainingHeightPx: maxRemainingHeightPx.value,
    });
    emit("progress", {percent, firstBlockIndex});
}

function computeMeasureMetrics(): {textWidth: number; pageHeight: number} {
    const gutter = props.isMobile ? 28 : 44;
    const maxEmWidth = props.prefs.fontSize * 41;
    const box = pagedBodyRef.value ?? stageRef.value;
    const stageW = box?.clientWidth || (props.isMobile ? 390 : 1440);
    const stageH = box?.clientHeight || (props.isMobile ? 844 : 852);

    if (isSpread.value) {
        const paperW = Math.min(1260, Math.max(880, stageW - 112));
        const halfInner = Math.floor((paperW - 3) / 2) - 88 - gutter;
        const textWidth = Math.max(240, Math.min(maxEmWidth, halfInner));
        const paperH = Math.min(760, Math.max(320, stageH - 76));
        // 扣除单叶上下内边距（36 + 22）、页眉（28 + 16）与页脚（30）以及 8px 冗余防末行擦边。
        const pageHeight = Math.max(220, paperH - 140);
        return {textWidth, pageHeight};
    }

    if (props.isMobile) {
        // 手机纸面左右内边距 18 + 12 = 30px。
        const textWidth = Math.max(220, stageW - 30 - gutter);
        // 扣除纸面顶部安全留白（26px）与底部极简页码预留（40px）及 8px 冗余。
        const pageHeight = Math.max(240, stageH - 74);
        return {textWidth, pageHeight};
    }

    const paperShellAvail = Math.max(360, stageW - 112);
    const trackWidth = Math.min(props.prefs.measure, paperShellAvail - 18);
    const textWidth = Math.max(240, Math.min(maxEmWidth, trackWidth - gutter));
    const paperH = Math.min(760, Math.max(320, stageH - 76));
    // 扣除单页纸面上下内边距（38 + 24）、页眉（28 + 16）与页末呼吸（26）及 8px 冗余。
    const pageHeight = Math.max(220, paperH - 140);
    return {textWidth, pageHeight};
}

function runPaginationMeasure(anchor: {readonly paragraphKey?: string | null; readonly blockIndex?: number | null} | null): void {
    const host = measureHostRef.value;
    if (!host || !isPaged.value || !isSupportedBlocks.value || !props.chapter || props.loading) return;

    const metrics = computeMeasureMetrics();
    host.style.width = `${metrics.textWidth}px`;
    const folioEl = measureFolioRef.value;
    const folioHeight = folioEl ? Math.ceil(folioEl.getBoundingClientRect().height) + 24 : 120;

    const nodes = host.querySelectorAll<HTMLElement>("[data-measure-idx]");
    const measured: MeasuredBlock[] = [];
    nodes.forEach((node) => {
        const idx = Number(node.dataset.measureIdx ?? "-1");
        const block = blocks.value[idx];
        if (!block) return;
        measured.push({
            block,
            heightPx: Math.ceil(node.getBoundingClientRect().height),
        });
    });

    const nextPages = paginateBlocks(measured, {
        pageHeightPx: metrics.pageHeight,
        folioHeightPx: folioHeight,
        fontSize: props.prefs.fontSize,
        paraSpacing: props.prefs.paraSpacing,
    });
    measuredPages.value = nextPages;
    measureVersion.value += 1;

    if (anchor) {
        const target = findPageIndexForBlock(nextPages, anchor);
        currentPageIndex.value = isSpread.value ? Math.floor(target / 2) * 2 : target;
    } else if (currentPageIndex.value >= nextPages.length) {
        currentPageIndex.value = Math.max(0, isSpread.value ? Math.floor((nextPages.length - 1) / 2) * 2 : nextPages.length - 1);
    } else if (isSpread.value) {
        currentPageIndex.value = Math.floor(currentPageIndex.value / 2) * 2;
    }
    emitPageState();
}

function scheduleMeasure(anchor: {readonly paragraphKey?: string | null; readonly blockIndex?: number | null} | null = null): void {
    if (!isPaged.value) return;
    if (measureRaf !== null) cancelAnimationFrame(measureRaf);
    measureRaf = requestAnimationFrame(() => {
        measureRaf = null;
        runPaginationMeasure(anchor);
    });
}

function goPrevPage(): void {
    if (!isPaged.value) return;
    const step = isSpread.value ? 2 : 1;
    if (currentPageIndex.value > 0) {
        pageDirection.value = "prev";
        currentPageIndex.value = Math.max(0, currentPageIndex.value - step);
        pageTransitionSeq.value += 1;
        emitPageState();
        return;
    }
    if (props.chapter?.prevChapterId) {
        emit("prev-chapter");
    }
}

function goNextPage(): void {
    if (!isPaged.value) return;
    const step = isSpread.value ? 2 : 1;
    const maxStart = isSpread.value ? Math.floor((totalPages.value - 1) / 2) * 2 : totalPages.value - 1;
    if (currentPageIndex.value < maxStart) {
        pageDirection.value = "next";
        currentPageIndex.value = Math.min(maxStart, currentPageIndex.value + step);
        pageTransitionSeq.value += 1;
        emitPageState();
        return;
    }
    if (props.chapter?.nextChapterId) {
        emit("next-chapter");
    }
}

function jumpToPage(index: number): void {
    const safeMax = isSpread.value ? Math.floor((totalPages.value - 1) / 2) * 2 : totalPages.value - 1;
    const aligned = isSpread.value ? Math.floor(index / 2) * 2 : index;
    const target = Math.min(Math.max(0, safeMax), Math.max(0, aligned));
    pageDirection.value = target >= currentPageIndex.value ? "next" : "prev";
    currentPageIndex.value = target;
    pageTransitionSeq.value += 1;
    emitPageState();
}

function jumpToBlock(blockIndex: number): void {
    if (isPaged.value) {
        const targetPage = findPageIndexForBlock(measuredPages.value, {blockIndex});
        jumpToPage(targetPage);
        return;
    }
    const container = scrollBodyRef.value;
    if (!container) return;
    const row = container.querySelector<HTMLElement>(`[data-block-index="${blockIndex}"]`);
    if (!row) return;
    ignoreScrollUntil = performance.now() + 260;
    const topOffset = props.barsOpen ? (props.isMobile ? 68 : 72) : 28;
    const delta = row.getBoundingClientRect().top - container.getBoundingClientRect().top;
    const top = Math.max(0, container.scrollTop + delta - topOffset);
    container.scrollTop = top;
    const percent = scrollMetricsToProgress(container.scrollTop, container.scrollHeight, container.clientHeight);
    scrollProgress.value = percent;
    emit("progress", {percent, firstBlockIndex: blockIndex});
}

function jumpToProgress(percent: number): void {
    const clamped = Math.min(100, Math.max(0, Math.round(percent)));
    if (isPaged.value) {
        const targetIdx = progressToPageIndex(clamped, totalPages.value, isSpread.value);
        if (targetIdx !== currentPageIndex.value) {
            jumpToPage(targetIdx);
        }
        return;
    }
    const container = scrollBodyRef.value;
    if (!container) return;
    ignoreScrollUntil = performance.now() + 220;
    container.scrollTop = progressToScrollTop(clamped, container.scrollHeight, container.clientHeight);
    scrollProgress.value = clamped;
    emit("progress", {percent: clamped, firstBlockIndex: getActiveFirstBlockIndex()});
}

function scrollByStep(direction: "up" | "down"): void {
    const container = scrollBodyRef.value;
    if (!container) return;
    const delta = Math.round(container.clientHeight * 0.82) * (direction === "down" ? 1 : -1);
    const reduced = typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    container.scrollBy({top: delta, behavior: reduced ? "auto" : "smooth"});
}

function resetToTop(): void {
    currentPageIndex.value = 0;
    scrollProgress.value = 0;
    if (scrollBodyRef.value) {
        ignoreScrollUntil = performance.now() + 260;
        scrollBodyRef.value.scrollTop = 0;
    }
}

function markSuppressNextClick(): void {
    suppressNextClick = true;
    if (suppressClickTimer !== null) clearTimeout(suppressClickTimer);
    suppressClickTimer = setTimeout(() => {
        suppressNextClick = false;
        suppressClickTimer = null;
    }, 360);
}

function handlePointerDown(event: PointerEvent): void {
    if (event.button !== 0 && event.pointerType === "mouse") return;
    activePointer = {
        id: event.pointerId,
        type: event.pointerType,
        startX: event.clientX,
        startY: event.clientY,
        startTime: performance.now(),
        hadSelection: isSelectionNonEmpty(),
    };
}

function handlePointerCancel(): void {
    activePointer = null;
}

function handlePointerUp(event: PointerEvent): void {
    if (!activePointer || activePointer.id !== event.pointerId) return;
    const info = activePointer;
    activePointer = null;
    lastDownHadSelection = info.hadSelection;

    const dx = event.clientX - info.startX;
    const dy = event.clientY - info.startY;
    const dt = performance.now() - info.startTime;

    if (info.type !== "mouse" && isPaged.value) {
        const swipe = resolveSwipe({
            mode: props.effectiveMode,
            deltaX: dx,
            deltaY: dy,
            durationMs: dt,
            barsOpen: props.barsOpen,
            config: props.gestureConfig,
        });
        if (swipe !== "none") {
            markSuppressNextClick();
            if (swipe === "close-bars") emit("tap", "close-bars");
            else if (swipe === "prev-page") goPrevPage();
            else goNextPage();
            return;
        }
    }

    if (Math.hypot(dx, dy) > props.gestureConfig.tapSlopPx) {
        markSuppressNextClick();
    }
}

function handleSurfaceClick(event: MouseEvent): void {
    if (suppressNextClick) {
        suppressNextClick = false;
        return;
    }
    const targetKind = classifyTapTarget(event.target);
    if (targetKind === "link" && event.target instanceof Element) {
        const anchor = event.target.closest<HTMLAnchorElement>("a[href]");
        if (anchor) {
            event.preventDefault();
            const href = anchor.getAttribute("href") ?? "";
            emit("link-click", {href, text: (anchor.textContent ?? "").trim()});
        }
    }

    const surface = stageRef.value;
    const rect = surface?.getBoundingClientRect();
    const xRatio = rect && rect.width > 0 ? (event.clientX - rect.left) / rect.width : 0.5;
    const hasSelection = lastDownHadSelection || isSelectionNonEmpty();
    lastDownHadSelection = false;
    const action = resolveTap({
        mode: props.effectiveMode,
        isMobile: props.isMobile,
        xRatio,
        hasSelection,
        targetKind,
        barsOpen: props.barsOpen,
        config: props.gestureConfig,
    });

    if (action === "clear-selection") {
        window.getSelection()?.removeAllRanges();
        emit("tap", "clear-selection");
        return;
    }
    if (action === "prev-page") {
        goPrevPage();
        emit("tap", "prev-page");
        return;
    }
    if (action === "next-page") {
        goNextPage();
        emit("tap", "next-page");
        return;
    }
    emit("tap", action);
}

function handleScroll(): void {
    const container = scrollBodyRef.value;
    if (!container || isPaged.value) return;
    const percent = scrollMetricsToProgress(container.scrollTop, container.scrollHeight, container.clientHeight);
    scrollProgress.value = percent;
    emit("progress", {percent, firstBlockIndex: getActiveFirstBlockIndex()});
    if (performance.now() >= ignoreScrollUntil && props.barsOpen && props.isMobile) {
        emit("scroll-start");
    }
}

function getPageMetricsSnapshot(): {
    readonly pages: readonly ReaderPageSheet[];
    readonly currentPageIndex: number;
    readonly maxRemainingHeightPx: number;
} {
    return {
        pages: measuredPages.value,
        currentPageIndex: currentPageIndex.value,
        maxRemainingHeightPx: maxRemainingHeightPx.value,
    };
}

defineExpose({
    goPrevPage,
    goNextPage,
    jumpToPage,
    jumpToBlock,
    jumpToProgress,
    scrollByStep,
    resetToTop,
    getPageMetricsSnapshot,
});

watch(
    () => props.chapterTransitionKey,
    async () => {
        resetToTop();
        pageTransitionSeq.value += 1;
        await nextTick();
        if (isPaged.value) {
            runPaginationMeasure({blockIndex: 0});
        } else {
            emit("progress", {percent: 0, firstBlockIndex: 0});
        }
    },
);

watch(
    () => [
        props.chapter?.id,
        props.source,
        props.prefs.fontSize,
        props.prefs.lineHeight,
        props.prefs.paraSpacing,
        props.prefs.fontFamily,
        props.prefs.measure,
        props.prefs.folio,
        props.effectiveMode,
        props.isMobile,
        props.loading,
        props.quoteStyle,
    ],
    async () => {
        const anchorIndex = initialAnchorApplied ? getActiveFirstBlockIndex() : props.initialBlockIndex;
        await nextTick();
        if (isPaged.value) {
            scheduleMeasure({blockIndex: anchorIndex});
        }
    },
);

onMounted(async () => {
    if (stageRef.value && typeof ResizeObserver !== "undefined") {
        let lastW = stageRef.value.clientWidth;
        let lastH = stageRef.value.clientHeight;
        resizeObserver = new ResizeObserver((entries) => {
            const rect = entries[0]?.contentRect;
            if (!rect) return;
            const nextW = Math.round(rect.width);
            const nextH = Math.round(rect.height);
            if (Math.abs(nextW - lastW) <= 1 && Math.abs(nextH - lastH) <= 1) return;
            lastW = nextW;
            lastH = nextH;
            if (isPaged.value) {
                scheduleMeasure({blockIndex: getActiveFirstBlockIndex()});
            }
        });
        resizeObserver.observe(stageRef.value);
    }

    await nextTick();
    if (isPaged.value) {
        runPaginationMeasure({blockIndex: props.initialBlockIndex});
        if (typeof document !== "undefined" && "fonts" in document) {
            void document.fonts.ready.then(() => {
                if (isPaged.value) {
                    scheduleMeasure({blockIndex: initialAnchorApplied ? getActiveFirstBlockIndex() : props.initialBlockIndex});
                }
            });
        }
    } else if (props.initialBlockIndex > 0) {
        jumpToBlock(props.initialBlockIndex);
    } else {
        emit("progress", {percent: 0, firstBlockIndex: 0});
    }
    initialAnchorApplied = true;
});

onBeforeUnmount(() => {
    resizeObserver?.disconnect();
    if (measureRaf !== null) cancelAnimationFrame(measureRaf);
    if (suppressClickTimer !== null) clearTimeout(suppressClickTimer);
});
</script>

<template>
    <main
        ref="stageRef"
        class="nr2-stage"
        :class="{
            'nr2-stage--mobile': isMobile,
            'nr2-stage--paged': isPaged,
            'nr2-stage--spread': isSpread,
            'nr2-stage--animated': animated,
        }"
        :style="stageVars"
        data-reader-stage
        :data-stage-mode="effectiveMode"
        :data-page-count="isPaged ? totalPages : undefined"
        :data-current-page="isPaged ? currentPageIndex + 1 : undefined"
        :data-page-overflow="isPaged ? String(activeSingleSheet.overflowScroll) : undefined"
        :data-max-remaining-px="isPaged ? maxRemainingHeightPx : undefined"
        :data-measure-version="measureVersion"
        @pointerdown="handlePointerDown"
        @pointerup="handlePointerUp"
        @pointercancel="handlePointerCancel"
        @click="handleSurfaceClick"
    >
        <!-- 不支持的内容源分支 -->
        <div v-if="!isSupportedBlocks" class="nr2-state-center" data-reader-state="unsupported">
            <EmptyState
                icon-class="i-lucide-file-warning"
                title="暂不支持这种内容"
                description="当前阅读器仅支持章节排版块内容。"
            >
                <template #action>
                    <Button variant="secondary" size="md" data-reader-interactive @click="emit('back-from-missing')">
                        返回当前章节
                    </Button>
                </template>
            </EmptyState>
        </div>

        <!-- 加载中骨架态 -->
        <div
            v-else-if="loading"
            class="nr2-scroll-body"
            role="status"
            aria-busy="true"
            aria-live="polite"
            aria-label="正在加载章节"
            data-reader-state="loading"
        >
            <div class="nr2-paper-shell">
                <article class="nr2-paper">
                    <div class="nr2-track nr2-skeleton-stack">
                        <span class="sr-only">正在加载章节</span>
                        <Skeleton shape="text" width="32%" height="14px" />
                        <Skeleton shape="text" width="58%" height="28px" />
                        <Skeleton shape="text" width="40%" height="12px" />
                        <div class="nr2-skeleton-gap" />
                        <Skeleton shape="text" width="100%" height="16px" />
                        <Skeleton shape="text" width="96%" height="16px" />
                        <Skeleton shape="text" width="92%" height="16px" />
                        <Skeleton shape="text" width="78%" height="16px" />
                        <div class="nr2-skeleton-gap" />
                        <Skeleton shape="text" width="100%" height="16px" />
                        <Skeleton shape="text" width="94%" height="16px" />
                        <Skeleton shape="text" width="88%" height="16px" />
                        <div class="nr2-skeleton-gap" />
                        <Skeleton shape="block" width="100%" height="88px" />
                    </div>
                </article>
            </div>
        </div>

        <!-- 章节不存在 -->
        <div v-else-if="!chapter" class="nr2-state-center" data-reader-state="missing">
            <EmptyState
                icon-class="i-lucide-book-x"
                :title="missingTitle"
                :description="missingDescription"
            >
                <template #action>
                    <Button variant="secondary" size="md" data-reader-interactive @click="emit('back-from-missing')">
                        回到目录
                    </Button>
                </template>
            </EmptyState>
        </div>

        <!-- 连续滚动模式 -->
        <div
            v-else-if="!isPaged"
            ref="scrollBodyRef"
            class="nr2-scroll-body"
            data-reader-scroll-body
            data-reader-prose-surface
            @scroll.passive="handleScroll"
        >
            <div class="nr2-paper-shell" data-reader-prose-surface>
                <Transition name="nr2-chapter-fade" mode="out-in">
                    <article :key="`${chapter.id}-${chapterTransitionKey}`" class="nr2-paper" data-reader-paper data-reader-prose-surface>
                        <div class="nr2-track" data-reader-track data-reader-prose-surface>
                            <header class="nr2-folio" :class="`nr2-folio--${prefs.folio}`">
                                <p v-if="chapter.volumeTitle" class="nr2-folio__kicker">
                                    <span>{{ chapter.volumeTitle }}</span>
                                    <span aria-hidden="true">·</span>
                                    <span>{{ chapter.ordinal }}</span>
                                </p>
                                <h1 class="nr2-folio__title">{{ chapter.title }}</h1>
                                <p class="nr2-folio__meta tabular-nums">
                                    <span>{{ formatWords(chapter.wordCount) }}</span>
                                    <span aria-hidden="true">·</span>
                                    <span>{{ chapter.updatedAt }}</span>
                                </p>
                                <span class="nr2-folio__rule" aria-hidden="true" />
                            </header>

                            <div class="nr2-blocks" data-reader-blocks>
                                <div
                                    v-for="(block, idx) in blocks"
                                    :key="`${block.blockIndex}-${block.paragraphKey ?? block.blockType}`"
                                    class="nr2-block-row"
                                    :class="{'is-active': block.paragraphKey !== null && activeParagraphKey === block.paragraphKey}"
                                    :style="blockGapStyle(blocks, idx)"
                                    :data-block-index="block.blockIndex"
                                    :data-block-type="block.blockType"
                                    :data-paragraph-key="block.paragraphKey ?? undefined"
                                    :data-commentable="String(block.commentable)"
                                >
                                    <div class="nr2-block-body" data-reader-block-body>
                                        <NovelsReaderBlockHtml :html="block.renderedHtml" :quote-style="props.quoteStyle" />
                                    </div>
                                    <div
                                        class="nr2-block-gutter select-none"
                                        :class="{
                                            'has-count': commentCountFor(block) > 0,
                                            'is-suppressed': !prefs.showParagraphComments,
                                        }"
                                        :aria-hidden="!block.commentable || !prefs.showParagraphComments || undefined"
                                    >
                                        <Button
                                            v-if="block.commentable && block.paragraphKey"
                                            variant="ghost"
                                            size="sm"
                                            focus-ring="inset"
                                            class="nr2-bubble-btn"
                                            :tabindex="prefs.showParagraphComments ? 0 : -1"
                                            :aria-label="commentCountFor(block) > 0 ? `查看该段 ${commentCountFor(block)} 条评论` : '发表段评'"
                                            data-reader-comment-bubble
                                            :data-bubble-key="block.paragraphKey"
                                            @click.stop="emit('open-paragraph-comments', block.paragraphKey)"
                                        >
                                            <span v-if="commentCountFor(block) > 0" class="nr2-bubble-num tabular-nums">
                                                {{ commentCountFor(block) }}
                                            </span>
                                            <span v-else class="i-lucide-message-square-plus nr2-bubble-icon" aria-hidden="true" />
                                        </Button>
                                    </div>
                                </div>
                            </div>

                            <aside v-if="chapter.authorNote" class="nr2-author-note" data-reader-author-note>
                                <p class="nr2-author-note__label select-none">作者的话</p>
                                <p class="nr2-author-note__body select-text">{{ chapter.authorNote }}</p>
                            </aside>

                            <nav class="nr2-chapter-nav select-none" aria-label="章节切换" data-reader-interactive>
                                <Button
                                    variant="secondary"
                                    size="md"
                                    icon-class="i-lucide-arrow-left"
                                    :disabled="!chapter.prevChapterId"
                                    data-reader-nav="prev-chapter"
                                    @click="emit('prev-chapter')"
                                >
                                    上一章
                                </Button>
                                <Button
                                    variant="secondary"
                                    size="md"
                                    :disabled="!chapter.nextChapterId"
                                    data-reader-nav="next-chapter"
                                    @click="emit('next-chapter')"
                                >
                                    下一章
                                    <span class="i-lucide-arrow-right nr2-trailing-icon" aria-hidden="true" />
                                </Button>
                            </nav>

                            <div v-if="$slots['chapter-end']" class="nr2-chapter-end" data-reader-interactive>
                                <slot name="chapter-end" />
                            </div>
                        </div>
                    </article>
                </Transition>
            </div>
        </div>

        <!-- 分页模式（单页与双页对开） -->
        <div
            v-else
            ref="pagedBodyRef"
            class="nr2-paged-body"
            data-reader-paged-body
            data-reader-prose-surface
        >
            <!-- 桌面左侧边缘悬停翻页箭头 -->
            <div v-if="!isMobile" class="nr2-edge-zone nr2-edge-zone--left select-none" data-reader-interactive>
                <Tooltip :text="isAtFirstPage ? (chapter.prevChapterId ? '上一章' : '已是第一章第一页') : '上一页'" side="right">
                    <span class="nr2-edge-wrap">
                        <IconButton
                            icon-class="i-lucide-chevron-left"
                            variant="secondary"
                            size="lg"
                            :disabled="!canGoPrev"
                            :aria-label="isAtFirstPage ? '上一章' : '上一页'"
                            data-reader-edge="prev"
                            @click.stop="goPrevPage"
                        />
                    </span>
                </Tooltip>
            </div>

            <!-- 单页纸面 -->
            <article v-if="!isSpread" class="nr2-paper nr2-paper--paged-single" data-reader-paper data-reader-prose-surface>
                <div v-if="!isMobile" class="nr2-running-head select-none nr2-truncate">
                    {{ activeSingleSheet.hasFolio ? chapter.volumeTitle : chapter.title }}
                </div>
                <Transition :name="pageDirection === 'next' ? 'nr2-flip-next' : 'nr2-flip-prev'" mode="out-in">
                    <div
                        :key="`${chapter.id}-s-${pageTransitionSeq}`"
                        class="nr2-leaf-body"
                        :class="{'is-scrollable': activeSingleSheet.overflowScroll}"
                        data-reader-leaf="single"
                        :data-leaf-overflow="String(activeSingleSheet.overflowScroll)"
                    >
                        <div class="nr2-track" data-reader-track>
                            <header v-if="activeSingleSheet.hasFolio" class="nr2-folio nr2-folio--compact" :class="`nr2-folio--${prefs.folio}`">
                                <p v-if="chapter.volumeTitle" class="nr2-folio__kicker">
                                    <span>{{ chapter.volumeTitle }}</span>
                                    <span aria-hidden="true">·</span>
                                    <span>{{ chapter.ordinal }}</span>
                                </p>
                                <h1 class="nr2-folio__title">{{ chapter.title }}</h1>
                                <p class="nr2-folio__meta tabular-nums">
                                    <span>{{ formatWords(chapter.wordCount) }}</span>
                                    <span aria-hidden="true">·</span>
                                    <span>{{ chapter.updatedAt }}</span>
                                </p>
                                <span class="nr2-folio__rule" aria-hidden="true" />
                            </header>

                            <div class="nr2-blocks" data-reader-blocks>
                                <div
                                    v-for="(block, idx) in activeSingleSheet.items"
                                    :key="`${block.blockIndex}-${block.paragraphKey ?? block.blockType}`"
                                    class="nr2-block-row"
                                    :class="{'is-active': block.paragraphKey !== null && activeParagraphKey === block.paragraphKey}"
                                    :style="blockGapStyle(activeSingleSheet.items, idx)"
                                    :data-block-index="block.blockIndex"
                                    :data-block-type="block.blockType"
                                    :data-paragraph-key="block.paragraphKey ?? undefined"
                                    :data-commentable="String(block.commentable)"
                                >
                                    <div class="nr2-block-body" data-reader-block-body>
                                        <NovelsReaderBlockHtml :html="block.renderedHtml" :quote-style="props.quoteStyle" />
                                    </div>
                                    <div
                                        class="nr2-block-gutter select-none"
                                        :class="{
                                            'has-count': commentCountFor(block) > 0,
                                            'is-suppressed': !prefs.showParagraphComments,
                                        }"
                                        :aria-hidden="!block.commentable || !prefs.showParagraphComments || undefined"
                                    >
                                        <Button
                                            v-if="block.commentable && block.paragraphKey"
                                            variant="ghost"
                                            size="sm"
                                            focus-ring="inset"
                                            class="nr2-bubble-btn"
                                            :tabindex="prefs.showParagraphComments ? 0 : -1"
                                            :aria-label="commentCountFor(block) > 0 ? `查看该段 ${commentCountFor(block)} 条评论` : '发表段评'"
                                            data-reader-comment-bubble
                                            :data-bubble-key="block.paragraphKey"
                                            @click.stop="emit('open-paragraph-comments', block.paragraphKey)"
                                        >
                                            <span v-if="commentCountFor(block) > 0" class="nr2-bubble-num tabular-nums">
                                                {{ commentCountFor(block) }}
                                            </span>
                                            <span v-else class="i-lucide-message-square-plus nr2-bubble-icon" aria-hidden="true" />
                                        </Button>
                                    </div>
                                </div>
                            </div>

                            <div v-if="isAtLastPage" class="nr2-leaf-tail" data-reader-interactive>
                                <aside v-if="chapter.authorNote" class="nr2-author-note nr2-author-note--compact" data-reader-author-note>
                                    <p class="nr2-author-note__label select-none">作者的话</p>
                                    <p class="nr2-author-note__body select-text">{{ chapter.authorNote }}</p>
                                </aside>
                                <div class="nr2-leaf-tail-actions select-none">
                                    <Button variant="ghost" size="sm" icon-class="i-lucide-message-square" @click="emit('open-chapter-comments')">
                                        本章评论（{{ chapterCommentCount }}）
                                    </Button>
                                    <Button v-if="chapter.nextChapterId" variant="secondary" size="sm" @click="emit('next-chapter')">
                                        下一章
                                        <span class="i-lucide-arrow-right nr2-trailing-icon" aria-hidden="true" />
                                    </Button>
                                </div>
                            </div>
                        </div>
                    </div>
                </Transition>
            </article>

            <!-- 宽屏双页对开纸面 -->
            <article v-else class="nr2-paper nr2-paper--spread" data-reader-paper data-reader-prose-surface>
                <Transition :name="pageDirection === 'next' ? 'nr2-flip-next' : 'nr2-flip-prev'" mode="out-in">
                    <div
                        :key="`${chapter.id}-sp-${pageTransitionSeq}`"
                        class="nr2-spread-grid"
                    >
                        <section class="nr2-spread-leaf" data-reader-leaf="left" :data-leaf-overflow="String(activeSpreadPair.left.overflowScroll)">
                            <div class="nr2-running-head select-none nr2-truncate">
                                {{ activeSpreadPair.left.hasFolio ? chapter.volumeTitle : chapter.title }}
                            </div>
                            <div class="nr2-leaf-body" :class="{'is-scrollable': activeSpreadPair.left.overflowScroll}">
                                <header v-if="activeSpreadPair.left.hasFolio" class="nr2-folio nr2-folio--compact" :class="`nr2-folio--${prefs.folio}`">
                                    <p v-if="chapter.volumeTitle" class="nr2-folio__kicker">
                                        <span>{{ chapter.volumeTitle }}</span>
                                        <span aria-hidden="true">·</span>
                                        <span>{{ chapter.ordinal }}</span>
                                    </p>
                                    <h1 class="nr2-folio__title">{{ chapter.title }}</h1>
                                    <p class="nr2-folio__meta tabular-nums">
                                        <span>{{ formatWords(chapter.wordCount) }}</span>
                                        <span aria-hidden="true">·</span>
                                        <span>{{ chapter.updatedAt }}</span>
                                    </p>
                                    <span class="nr2-folio__rule" aria-hidden="true" />
                                </header>
                                <div class="nr2-blocks">
                                    <div
                                        v-for="(block, idx) in activeSpreadPair.left.items"
                                        :key="`${block.blockIndex}-${block.paragraphKey ?? block.blockType}`"
                                        class="nr2-block-row"
                                        :class="{'is-active': block.paragraphKey !== null && activeParagraphKey === block.paragraphKey}"
                                        :style="blockGapStyle(activeSpreadPair.left.items, idx)"
                                        :data-block-index="block.blockIndex"
                                        :data-block-type="block.blockType"
                                        :data-paragraph-key="block.paragraphKey ?? undefined"
                                        :data-commentable="String(block.commentable)"
                                    >
                                        <div class="nr2-block-body" data-reader-block-body>
                                            <NovelsReaderBlockHtml :html="block.renderedHtml" :quote-style="props.quoteStyle" />
                                        </div>
                                        <div
                                            class="nr2-block-gutter select-none"
                                            :class="{
                                                'has-count': commentCountFor(block) > 0,
                                                'is-suppressed': !prefs.showParagraphComments,
                                            }"
                                            :aria-hidden="!block.commentable || !prefs.showParagraphComments || undefined"
                                        >
                                            <Button
                                                v-if="block.commentable && block.paragraphKey"
                                                variant="ghost"
                                                size="sm"
                                                focus-ring="inset"
                                                class="nr2-bubble-btn"
                                                :tabindex="prefs.showParagraphComments ? 0 : -1"
                                                :aria-label="commentCountFor(block) > 0 ? `查看该段 ${commentCountFor(block)} 条评论` : '发表段评'"
                                                data-reader-comment-bubble
                                                :data-bubble-key="block.paragraphKey"
                                                @click.stop="emit('open-paragraph-comments', block.paragraphKey)"
                                            >
                                                <span v-if="commentCountFor(block) > 0" class="nr2-bubble-num tabular-nums">
                                                    {{ commentCountFor(block) }}
                                                </span>
                                                <span v-else class="i-lucide-message-square-plus nr2-bubble-icon" aria-hidden="true" />
                                            </Button>
                                        </div>
                                    </div>
                                </div>
                            </div>
                            <footer class="nr2-leaf-foot select-none tabular-nums">{{ activeSpreadPair.left.pageNumber }}</footer>
                        </section>

                        <section
                            class="nr2-spread-leaf"
                            data-reader-leaf="right"
                            :data-leaf-overflow="String(Boolean(activeSpreadPair.right?.overflowScroll))"
                        >
                            <div class="nr2-running-head select-none nr2-truncate">{{ chapter.title }}</div>
                            <div
                                v-if="activeSpreadPair.right"
                                class="nr2-leaf-body"
                                :class="{'is-scrollable': activeSpreadPair.right.overflowScroll}"
                            >
                                <div class="nr2-blocks">
                                    <div
                                        v-for="(block, idx) in activeSpreadPair.right.items"
                                        :key="`${block.blockIndex}-${block.paragraphKey ?? block.blockType}`"
                                        class="nr2-block-row"
                                        :class="{'is-active': block.paragraphKey !== null && activeParagraphKey === block.paragraphKey}"
                                        :style="blockGapStyle(activeSpreadPair.right.items, idx)"
                                        :data-block-index="block.blockIndex"
                                        :data-block-type="block.blockType"
                                        :data-paragraph-key="block.paragraphKey ?? undefined"
                                        :data-commentable="String(block.commentable)"
                                    >
                                        <div class="nr2-block-body" data-reader-block-body>
                                            <NovelsReaderBlockHtml :html="block.renderedHtml" :quote-style="props.quoteStyle" />
                                        </div>
                                        <div
                                            class="nr2-block-gutter select-none"
                                            :class="{
                                                'has-count': commentCountFor(block) > 0,
                                                'is-suppressed': !prefs.showParagraphComments,
                                            }"
                                            :aria-hidden="!block.commentable || !prefs.showParagraphComments || undefined"
                                        >
                                            <Button
                                                v-if="block.commentable && block.paragraphKey"
                                                variant="ghost"
                                                size="sm"
                                                focus-ring="inset"
                                                class="nr2-bubble-btn"
                                                :tabindex="prefs.showParagraphComments ? 0 : -1"
                                                :aria-label="commentCountFor(block) > 0 ? `查看该段 ${commentCountFor(block)} 条评论` : '发表段评'"
                                                data-reader-comment-bubble
                                                :data-bubble-key="block.paragraphKey"
                                                @click.stop="emit('open-paragraph-comments', block.paragraphKey)"
                                            >
                                                <span v-if="commentCountFor(block) > 0" class="nr2-bubble-num tabular-nums">
                                                    {{ commentCountFor(block) }}
                                                </span>
                                                <span v-else class="i-lucide-message-square-plus nr2-bubble-icon" aria-hidden="true" />
                                            </Button>
                                        </div>
                                    </div>
                                </div>
                            </div>
                            <div v-else class="nr2-leaf-end select-none" data-reader-interactive>
                                <span class="nr2-leaf-end__mark">本章完</span>
                                <aside v-if="chapter.authorNote" class="nr2-author-note nr2-author-note--spread">
                                    <p class="nr2-author-note__label">作者的话</p>
                                    <p class="nr2-author-note__body select-text">{{ chapter.authorNote }}</p>
                                </aside>
                                <div class="nr2-leaf-tail-actions">
                                    <Button variant="ghost" size="sm" icon-class="i-lucide-message-square" @click="emit('open-chapter-comments')">
                                        本章评论（{{ chapterCommentCount }}）
                                    </Button>
                                    <Button v-if="chapter.nextChapterId" variant="secondary" size="sm" @click="emit('next-chapter')">
                                        下一章
                                        <span class="i-lucide-arrow-right nr2-trailing-icon" aria-hidden="true" />
                                    </Button>
                                </div>
                            </div>
                            <footer class="nr2-leaf-foot select-none tabular-nums">
                                {{ activeSpreadPair.right ? activeSpreadPair.right.pageNumber : "" }}
                            </footer>
                        </section>
                    </div>
                </Transition>
            </article>

            <!-- 桌面右侧边缘悬停翻页箭头 -->
            <div v-if="!isMobile" class="nr2-edge-zone nr2-edge-zone--right select-none" data-reader-interactive>
                <Tooltip :text="isAtLastPage ? (chapter.nextChapterId ? '下一章' : '已是最后一章最后一页') : '下一页'" side="left">
                    <span class="nr2-edge-wrap">
                        <IconButton
                            icon-class="i-lucide-chevron-right"
                            variant="secondary"
                            size="lg"
                            :disabled="!canGoNext"
                            :aria-label="isAtLastPage ? '下一章' : '下一页'"
                            data-reader-edge="next"
                            @click.stop="goNextPage"
                        />
                    </span>
                </Tooltip>
            </div>

            <!-- 桌面底部页码指示与前后翻页行 -->
            <div v-if="!isMobile" class="nr2-pager-bar select-none" data-reader-interactive>
                <Button variant="ghost" size="sm" icon-class="i-lucide-chevron-left" :disabled="!canGoPrev" data-reader-pager="prev" @click="goPrevPage">
                    {{ isAtFirstPage && chapter.prevChapterId ? "上一章" : "上一页" }}
                </Button>
                <span class="nr2-pager-bar__indicator tabular-nums" data-reader-page-indicator>{{ pageIndicatorText }}</span>
                <Button variant="ghost" size="sm" :disabled="!canGoNext" data-reader-pager="next" @click="goNextPage">
                    {{ isAtLastPage && chapter.nextChapterId ? "下一章" : "下一页" }}
                    <span class="i-lucide-chevron-right nr2-trailing-icon" aria-hidden="true" />
                </Button>
            </div>
        </div>

        <!-- 移动端栏收起时的极简读数：绝对定位不推动正文，栏展开时淡出 -->
        <div
            v-if="showMobileScrollLine"
            class="nr2-mobile-hairline"
            :class="{'is-hidden': barsOpen}"
            aria-hidden="true"
            data-reader-mobile-progress-line
        >
            <Progress size="sm" :model-value="scrollProgress" />
        </div>
        <div
            v-if="showMobilePageFolio"
            class="nr2-mobile-folio select-none tabular-nums"
            :class="{'is-hidden': barsOpen}"
            :aria-hidden="barsOpen || undefined"
            data-reader-mobile-page-indicator
        >
            {{ pageIndicatorText }}
        </div>

        <!-- 不可见块高测量层：不携带 id、role 或语义标题标签，避免干扰可访问性树与选择器查询 -->
        <div v-if="isPaged && isSupportedBlocks && chapter" ref="measureHostRef" class="nr2-measure-host" aria-hidden="true">
            <div ref="measureFolioRef" class="nr2-folio nr2-folio--compact nr2-measure-folio" :class="`nr2-folio--${prefs.folio}`">
                <div v-if="chapter.volumeTitle" class="nr2-folio__kicker">
                    <span>{{ chapter.volumeTitle }}</span>
                    <span>·</span>
                    <span>{{ chapter.ordinal }}</span>
                </div>
                <div class="nr2-folio__title">{{ chapter.title }}</div>
                <div class="nr2-folio__meta">
                    <span>{{ formatWords(chapter.wordCount) }}</span>
                    <span>·</span>
                    <span>{{ chapter.updatedAt }}</span>
                </div>
                <span class="nr2-folio__rule" />
            </div>
            <div v-for="(block, idx) in blocks" :key="`m-${block.blockIndex}`" :data-measure-idx="idx">
                <NovelsReaderBlockHtml :html="block.renderedHtml" :quote-style="props.quoteStyle" />
            </div>
        </div>
    </main>
</template>

<style scoped>
.nr2-stage {
    --nr2-paper-w: 960px;
    --nr2-gutter-w: 44px;
    position: relative;
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    flex: 1 1 0;
    width: 100%;
    height: 100%;
    min-height: 0;
    padding-top: var(--nr2-bar-h, 48px);
    touch-action: manipulation;
}

.nr2-stage--mobile {
    --nr2-gutter-w: 28px;
    padding-top: 0;
}

/* 分页模式仅保留浏览器纵向滚动（供超高块页内滚动），横向手势交由指针事件判断。 */
.nr2-stage--mobile.nr2-stage--paged {
    touch-action: pan-y;
}

.nr2-stage--animated {
    transition: padding-right var(--motion-layout) var(--ease-layout);
}

.nr2-state-center {
    display: flex;
    align-items: center;
    justify-content: center;
    flex: 1 1 0;
    width: 100%;
    height: 100%;
    min-height: 0;
    padding: var(--space-7);
    box-sizing: border-box;
}

/* ---- 连续滚动 ---- */
.nr2-scroll-body {
    flex: 1 1 0;
    width: 100%;
    min-height: 0;
    overflow-y: auto;
    overflow-x: hidden;
    -webkit-overflow-scrolling: touch;
    scroll-padding-top: calc(var(--nr2-bar-h, 52px) + env(safe-area-inset-top) + 12px);
    scroll-padding-bottom: calc(64px + env(safe-area-inset-bottom) + 12px);
}

.nr2-paper-shell {
    box-sizing: border-box;
    display: flex;
    justify-content: center;
    width: 100%;
    padding: 28px var(--space-6) 64px;
}

.nr2-paper {
    box-sizing: border-box;
    width: min(var(--nr2-paper-w), 100%);
    background-color: var(--page-surface);
    border: var(--border-w) solid var(--page-rule);
    border-radius: var(--radius-panel);
    box-shadow: var(--shell-card-shadow);
    /* 按包含块宽度动态扣留水平内边距，确保桌面并栏抽屉开合过渡每一帧都不挤压正文列宽。 */
    padding: 56px clamp(8px, calc((100% - var(--nr2-measure) - var(--border-w) * 2) / 2), 48px) 64px;
    color: var(--page-ink);
}

.nr2-track {
    width: min(var(--nr2-measure), 100%);
    margin: 0 auto;
}

/* ---- 分页与双页对开 ---- */
.nr2-paged-body {
    position: relative;
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: var(--space-5);
    flex: 1 1 0;
    width: 100%;
    min-height: 0;
    padding: 18px 56px 14px;
    overflow: hidden;
}

.nr2-paper--paged-single {
    display: flex;
    flex-direction: column;
    flex: 1 1 0;
    min-height: 0;
    max-height: 760px;
    padding: 38px clamp(8px, calc((100% - var(--nr2-measure) - var(--border-w) * 2) / 2), 48px) 24px;
    overflow: hidden;
}

.nr2-paper--spread {
    display: flex;
    width: min(1260px, 100%);
    flex: 1 1 0;
    min-height: 0;
    max-height: 760px;
    padding: 0;
    overflow: hidden;
}

.nr2-spread-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    width: 100%;
    height: 100%;
    min-height: 0;
}

.nr2-spread-leaf {
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
    padding: 36px 40px 22px 48px;
}

.nr2-spread-leaf + .nr2-spread-leaf {
    border-left: var(--border-w) solid var(--page-rule);
    padding: 36px 48px 22px 40px;
}

.nr2-leaf-body {
    display: flex;
    flex-direction: column;
    flex: 1 1 0;
    min-height: 0;
    overflow: hidden;
}

.nr2-leaf-body.is-scrollable {
    overflow-y: auto;
    overscroll-behavior: contain;
    -webkit-overflow-scrolling: touch;
}

.nr2-running-head {
    flex: none;
    height: 28px;
    margin-bottom: var(--space-6);
    font-family: var(--font-ui);
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    line-height: 20px;
    color: var(--text-muted);
    letter-spacing: 0.04em;
}

.nr2-paper--paged-single .nr2-running-head {
    width: min(var(--nr2-measure), 100%);
    margin-inline: auto;
}

.nr2-leaf-foot {
    flex: none;
    height: 22px;
    padding-top: var(--space-4);
    text-align: center;
    font-family: var(--font-ui);
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    color: var(--text-muted);
}

.nr2-leaf-tail {
    margin-top: var(--space-6);
    padding-top: var(--space-5);
    border-top: var(--border-w) solid var(--page-rule);
}

.nr2-leaf-tail-actions {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: var(--space-4);
    flex-wrap: wrap;
}

.nr2-leaf-end {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: var(--space-6);
    flex: 1 1 0;
    color: var(--text-muted);
}

.nr2-leaf-end__mark {
    font-family: var(--font-display);
    font-size: var(--text-sm);
    font-weight: var(--weight-normal);
    letter-spacing: 0.12em;
}

/* 桌面左右边缘悬停翻页箭头：常驻占位透明，移入边缘区或键盘聚焦时淡入。 */
.nr2-edge-zone {
    position: absolute;
    top: 0;
    bottom: 48px;
    z-index: 6;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 68px;
    opacity: 0;
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.nr2-edge-zone--left {
    left: 0;
}

.nr2-edge-zone--right {
    right: 0;
}

.nr2-edge-zone:hover,
.nr2-edge-zone:focus-within {
    opacity: 1;
}

.nr2-edge-wrap {
    display: inline-flex;
}

.nr2-pager-bar {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: var(--space-7);
    flex: none;
    height: 32px;
}

.nr2-pager-bar__indicator {
    min-width: 112px;
    text-align: center;
    font-family: var(--font-ui);
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    color: var(--text-muted);
}

/* ---- 移动端栏收起极简读数（不推正文） ---- */
.nr2-mobile-hairline {
    position: absolute;
    inset: auto 0 0 0;
    z-index: 5;
    display: flex;
    align-items: center;
    height: 2px;
    overflow: hidden;
    pointer-events: none;
    opacity: 0.72;
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.nr2-mobile-hairline.is-hidden {
    opacity: 0;
}

.nr2-mobile-folio {
    position: absolute;
    right: calc(18px + env(safe-area-inset-right));
    bottom: calc(10px + env(safe-area-inset-bottom));
    z-index: 5;
    font-family: var(--font-ui);
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    line-height: 16px;
    color: var(--text-muted);
    pointer-events: none;
    opacity: 1;
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.nr2-mobile-folio.is-hidden {
    opacity: 0;
}

/* ---- 章扉 ---- */
.nr2-folio {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
    margin-bottom: var(--space-8);
    padding-right: var(--nr2-gutter-w);
}

.nr2-folio--compact {
    gap: var(--space-3);
    margin-bottom: 24px;
}

.nr2-folio--centered {
    align-items: center;
    text-align: center;
}

.nr2-folio--left {
    align-items: flex-start;
    text-align: left;
}

.nr2-folio__kicker {
    display: inline-flex;
    align-items: center;
    gap: var(--space-3);
    margin: 0;
    font-family: var(--font-ui);
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    line-height: 18px;
    letter-spacing: 0.08em;
    color: var(--text-muted);
}

.nr2-folio__title {
    margin: 0;
    font-family: var(--font-display);
    font-size: 28px;
    font-weight: var(--weight-medium);
    line-height: var(--leading-tight);
    letter-spacing: 0.02em;
    color: var(--page-ink);
}

.nr2-folio__meta {
    display: inline-flex;
    align-items: center;
    gap: var(--space-3);
    margin: 0;
    font-family: var(--font-ui);
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    line-height: 18px;
    color: var(--text-muted);
}

.nr2-folio__rule {
    width: 40px;
    height: var(--border-w);
    margin-top: var(--space-3);
    background-color: var(--page-rule);
}

.nr2-folio--left .nr2-folio__rule {
    width: 100%;
}

/* ---- 块行与固定段评气泡轨道 ---- */
.nr2-blocks {
    display: flex;
    flex-direction: column;
}

.nr2-block-row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) var(--nr2-gutter-w);
    align-items: start;
    border-radius: var(--radius-control);
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.nr2-block-row.is-active {
    background-color: color-mix(in srgb, var(--bg-subtle) 72%, transparent);
}

.nr2-block-body {
    font-size: var(--nr2-font-size);
    max-width: 41em;
    min-width: 0;
}

.nr2-block-gutter {
    display: flex;
    justify-content: flex-end;
    padding-top: var(--space-1);
    padding-left: var(--space-2);
    opacity: 0;
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.nr2-block-gutter.has-count,
.nr2-block-row:hover .nr2-block-gutter,
.nr2-block-row:focus-within .nr2-block-gutter {
    opacity: 1;
}

/* 关闭段评显示时保持轨道宽度，不推动左侧正文。 */
.nr2-block-gutter.is-suppressed,
.nr2-block-row:hover .nr2-block-gutter.is-suppressed,
.nr2-block-row:focus-within .nr2-block-gutter.is-suppressed {
    opacity: 0;
    visibility: hidden;
    pointer-events: none;
}

.nr2-bubble-btn {
    min-width: 28px;
    padding-inline: var(--space-2);
}

.nr2-bubble-num {
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    color: var(--text-muted);
}

.nr2-bubble-icon {
    width: 14px;
    height: 14px;
    color: var(--text-muted);
}

/* ---- 作者的话与章末区 ---- */
.nr2-author-note {
    margin: 40px var(--nr2-gutter-w) 0 0;
    padding: var(--space-5) 0 0;
    border: 0;
    background-color: transparent;
    background-image: linear-gradient(to right, color-mix(in srgb, var(--page-ink) 34%, transparent), var(--page-rule));
    background-size: 3.5em var(--border-w);
    background-position: left top;
    background-repeat: no-repeat;
}

.nr2-author-note--compact {
    margin: 0 0 var(--space-5);
    padding: var(--space-4) 0 0;
}

.nr2-author-note--spread {
    margin: 0;
    max-width: 32em;
}

.nr2-author-note__label {
    margin: 0 0 var(--space-2);
    font-family: var(--font-ui);
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    line-height: var(--leading-ui);
    letter-spacing: 0.06em;
    color: color-mix(in srgb, var(--page-ink) 74%, var(--page-surface));
}

.nr2-author-note__body {
    margin: 0;
    font-family: var(--font-ui);
    font-size: var(--text-sm);
    font-weight: var(--weight-normal);
    line-height: var(--leading-reading);
    color: var(--text-secondary);
}

.nr2-chapter-nav {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-5);
    margin: var(--space-8) var(--nr2-gutter-w) 0 0;
    padding-top: var(--space-7);
    border-top: var(--border-w) solid var(--page-rule);
}

.nr2-chapter-end {
    margin: var(--space-8) var(--nr2-gutter-w) 0 0;
    padding-top: var(--space-7);
    border-top: var(--border-w) solid var(--page-rule);
}

.nr2-trailing-icon {
    width: 14px;
    height: 14px;
    flex: none;
}

/* ---- 骨架占位 ---- */
.nr2-skeleton-stack {
    display: flex;
    flex-direction: column;
    gap: var(--space-5);
}

.nr2-skeleton-gap {
    height: var(--space-4);
}

/* ---- 不可见测量层 ---- */
.nr2-measure-host {
    position: absolute;
    left: -99999px;
    top: 0;
    height: 0;
    overflow: hidden;
    visibility: hidden;
    pointer-events: none;
    contain: layout style;
}

.nr2-measure-folio {
    padding-right: 0;
    margin-bottom: 0;
}

.nr2-truncate {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

/* ---- 移动端铺满无边纸面（沿安全区留边） ---- */
.nr2-stage--mobile .nr2-paper-shell {
    padding: 0;
}

.nr2-stage--mobile .nr2-paper {
    width: 100%;
    border: 0;
    border-radius: 0;
    box-shadow: none;
    padding: calc(26px + env(safe-area-inset-top)) calc(12px + env(safe-area-inset-right)) calc(52px + env(safe-area-inset-bottom)) calc(18px + env(safe-area-inset-left));
}

.nr2-stage--mobile .nr2-paged-body {
    padding: 0;
    gap: 0;
}

.nr2-stage--mobile .nr2-paper--paged-single {
    width: 100%;
    height: 100%;
    max-height: none;
    border: 0;
    border-radius: 0;
    box-shadow: none;
    padding: calc(26px + env(safe-area-inset-top)) calc(12px + env(safe-area-inset-right)) calc(40px + env(safe-area-inset-bottom)) calc(18px + env(safe-area-inset-left));
}

.nr2-stage--mobile .nr2-folio {
    margin-bottom: 24px;
    padding-right: var(--nr2-gutter-w);
}

.nr2-stage--mobile .nr2-folio__title {
    font-size: 24px;
}

.nr2-stage--mobile .nr2-block-gutter {
    padding-left: var(--space-1);
}

.nr2-stage--mobile .nr2-bubble-btn {
    min-width: 24px;
    padding-inline: var(--space-1);
}

.nr2-stage--mobile .nr2-author-note,
.nr2-stage--mobile .nr2-chapter-nav,
.nr2-stage--mobile .nr2-chapter-end {
    margin-right: 0;
}

/* ---- 过渡（仅 transform 与 opacity，消费令牌） ---- */
.nr2-chapter-fade-enter-active {
    transition: opacity var(--motion-base) var(--ease-layout);
}

.nr2-chapter-fade-leave-active {
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.nr2-chapter-fade-enter-from,
.nr2-chapter-fade-leave-to {
    opacity: 0;
}

.nr2-flip-next-enter-active,
.nr2-flip-prev-enter-active {
    transition:
        transform var(--motion-move) var(--ease-layout),
        opacity var(--motion-move) var(--ease-layout);
}

.nr2-flip-next-leave-active,
.nr2-flip-prev-leave-active {
    transition:
        transform var(--motion-fast) var(--ease-dialog-leave),
        opacity var(--motion-fast) var(--ease-dialog-leave);
}

.nr2-flip-next-enter-from {
    opacity: 0;
    transform: translateX(16px);
}

.nr2-flip-next-leave-to {
    opacity: 0;
    transform: translateX(-16px);
}

.nr2-flip-prev-enter-from {
    opacity: 0;
    transform: translateX(-16px);
}

.nr2-flip-prev-leave-to {
    opacity: 0;
    transform: translateX(16px);
}

@media (prefers-reduced-motion: reduce) {
    .nr2-stage--animated,
    .nr2-flip-next-enter-active,
    .nr2-flip-next-leave-active,
    .nr2-flip-prev-enter-active,
    .nr2-flip-prev-leave-active {
        transition: opacity var(--motion-fast) var(--ease-layout);
    }

    .nr2-flip-next-enter-from,
    .nr2-flip-next-leave-to,
    .nr2-flip-prev-enter-from,
    .nr2-flip-prev-leave-to {
        transform: none;
    }
}
</style>
