<script setup lang="ts">
/**
 * 阅读舞台：纸面、章扉、块列表、段评气泡、滚动与分页。只经 props 与 emit 通信，不认识路由、接口与站点，
 * 也不画顶底栏与抽屉（栏是 `ReaderChrome`，抽屉由宿主放）。内容来源现在只有 `blocks`，其它来源显示“暂不支持”。
 *
 * 本文件只做装配：形态各自的画法在 `stage/` 下的子组件，测量与分页、滚动与进度、指针接线在 `stage/use-*.ts`。
 * 阅读位置（`anchor`，首个可见块）是装配层持有的唯一一份：滚动、翻页、重排都靠它找回位置，见 `stage/use-stage-pagination.ts`。
 */
import {computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch} from "vue";

import {DEFAULT_GESTURE_CONFIG} from "../gestures";
import type {ReaderGestureConfig, TapAction} from "../gestures";
import {progressToPageIndex} from "../pagination";
import type {ReaderPageSheet} from "../pagination";
import type {ReaderFontFamily, ReaderPrefs, ReadingMode} from "../prefs";
import type {ReaderBlock, ReaderSource} from "../source";
import StageMeasureLayer from "./stage/StageMeasureLayer.vue";
import StageMobileReadout from "./stage/StageMobileReadout.vue";
import StagePagedBody from "./stage/StagePagedBody.vue";
import StageScrollBody from "./stage/StageScrollBody.vue";
import StageState from "./stage/StageState.vue";
import type {ReaderPageChangePayload, ReaderProgressPayload, StageAnchor, StageBlockView} from "./stage/types";
import {useStagePagination} from "./stage/use-stage-pagination";
import {useStagePointer} from "./stage/use-stage-pointer";
import {useStageScroll} from "./stage/use-stage-scroll";
import {useReaderText} from "./text";
import type {ReaderChapterMeta} from "./types";

const props = withDefaults(
    defineProps<{
        readonly source: ReaderSource;
        /** 当前章元信息；`null` 时画“章节不存在”空态。 */
        readonly chapter: ReaderChapterMeta | null;
        readonly prefs: ReaderPrefs;
        /** 经视口与并栏抽屉降级后的实际阅读方式。 */
        readonly effectiveMode: ReadingMode;
        readonly isMobile: boolean;
        /** 悬浮栏是否展开：影响点击判定与手机极简读数的显隐。 */
        readonly barsOpen: boolean;
        readonly loading?: boolean;
        /** 容器让位过渡；首帧关掉，免得进页面时闪动。 */
        readonly animated?: boolean;
        /** 切章递增：归顶、重新装页、纸面淡入。 */
        readonly chapterTransitionKey?: number;
        /** 当前打开段评的块，高亮用。 */
        readonly activeParagraphKey?: string | null;
        /** 各段落键的评论条数。不传表示宿主没有评论能力，不画段评气泡；传空对象表示有但暂时都是 0。 */
        readonly paragraphCommentCounts?: Readonly<Record<string, number>>;
        readonly chapterCommentCount?: number;
        readonly gestureConfig?: ReaderGestureConfig;
        /** 首次内容就绪时定位到的块序号。 */
        readonly initialBlockIndex?: number;
        /** 章节不存在空态的文字；不传用目录里的默认文字。 */
        readonly missingTitle?: string;
        readonly missingDescription?: string;
    }>(),
    {
        loading: false,
        animated: true,
        chapterTransitionKey: 0,
        activeParagraphKey: null,
        paragraphCommentCounts: undefined,
        chapterCommentCount: 0,
        gestureConfig: () => DEFAULT_GESTURE_CONFIG,
        initialBlockIndex: 0,
        missingTitle: undefined,
        missingDescription: undefined,
    },
);

const emit = defineEmits<{
    /** 点击经 `resolveTap` 判定后的语义动作。翻页类动作舞台已自己执行，仍会发出供宿主同步栏状态。 */
    (event: "tap", action: TapAction): void;
    (event: "page-change", payload: ReaderPageChangePayload): void;
    (event: "progress", payload: ReaderProgressPayload): void;
    (event: "open-paragraph-comments", paragraphKey: string): void;
    (event: "open-chapter-comments"): void;
    (event: "prev-chapter"): void;
    (event: "next-chapter"): void;
    /** 手机栏打开时用户开始纵向滚动，宿主据此收栏。 */
    (event: "scroll-start"): void;
    (event: "link-click", payload: {readonly href: string; readonly text: string}): void;
    (event: "back-from-missing"): void;
}>();

defineSlots<{
    /** 滚动模式章末导航下方的区域，宿主放章评列表。 */
    "chapter-end"?: () => unknown;
}>();

const {t} = useReaderText();

const stageRef = ref<HTMLElement | null>(null);
const scrollBodyRef = ref<InstanceType<typeof StageScrollBody> | null>(null);
const pagedBodyRef = ref<InstanceType<typeof StagePagedBody> | null>(null);
const measureLayerRef = ref<InstanceType<typeof StageMeasureLayer> | null>(null);
const scrollEl = computed(() => scrollBodyRef.value?.el ?? null);

const isSupportedBlocks = computed(() => (props.source as {readonly kind: string}).kind === "blocks");
const blocks = computed<readonly ReaderBlock[]>(() => (isSupportedBlocks.value ? props.source.blocks : []));
const isPaged = computed(() => props.effectiveMode !== "scroll");
const isSpread = computed(() => props.effectiveMode === "paged-spread");
/** 有章、有内容来源、不在加载中：此时才有东西可排。 */
const contentReady = computed(() => isSupportedBlocks.value && !props.loading && props.chapter !== null);

/** 最近一次的阅读位置（首个可见块）。装配层持有，滚动、翻页上报时更新，重排与模式切换时靠它找回位置。 */
const anchor = shallowRef<StageAnchor>({blockIndex: props.initialBlockIndex, paragraphKey: null});

const scroll = useStageScroll({
    el: scrollEl,
    isMobile: () => props.isMobile,
    barsOpen: () => props.barsOpen,
    onProgress: (payload) => {
        anchor.value = {blockIndex: payload.firstBlockIndex, paragraphKey: null};
        emit("progress", payload);
    },
    onScrollStart: () => emit("scroll-start"),
});

const pagination = useStagePagination({
    source: () => props.source,
    blocks: () => blocks.value,
    chapterId: () => props.chapter?.id ?? null,
    authorNote: () => props.chapter?.authorNote ?? null,
    prefs: () => props.prefs,
    isMobile: () => props.isMobile,
    isPaged: () => isPaged.value,
    isSpread: () => isSpread.value,
    canMeasure: () => contentReady.value && isPaged.value,
    boxSize: () => {
        const box = pagedBodyRef.value?.el ?? stageRef.value;
        return box ? {width: box.clientWidth, height: box.clientHeight} : null;
    },
    layer: computed(() => measureLayerRef.value),
    anchor,
    onChange: (page, progress) => {
        emit("page-change", page);
        emit("progress", progress);
    },
});

function goPrevPage(): void {
    if (!isPaged.value || !pagination.ready.value) return;
    if (pagination.stepPage("prev")) return;
    if (props.chapter?.prevChapterId) emit("prev-chapter");
}

function goNextPage(): void {
    if (!isPaged.value || !pagination.ready.value) return;
    if (pagination.stepPage("next")) return;
    if (props.chapter?.nextChapterId) emit("next-chapter");
}

const pointer = useStagePointer({
    rootEl: stageRef,
    mode: () => props.effectiveMode,
    isMobile: () => props.isMobile,
    barsOpen: () => props.barsOpen,
    gestureConfig: () => props.gestureConfig,
    onTap: (action) => emit("tap", action),
    onPrevPage: goPrevPage,
    onNextPage: goNextPage,
    onLink: (payload) => emit("link-click", payload),
});

const canGoPrev = computed(() => !pagination.isAtFirstPage.value || Boolean(props.chapter?.prevChapterId));
const canGoNext = computed(() => !pagination.isAtLastPage.value || Boolean(props.chapter?.nextChapterId));

const pageIndicator = computed(() => {
    const total = pagination.totalPages.value;
    if (isSpread.value) {
        const {left, right} = pagination.activeSpreadPair.value;
        // 章末对没有页：写最后一页的页码，与奇数页时停在收尾（右叶缺页）的写法一致。
        return t("common.pageOf", {page: left && right ? `${left.pageNumber}–${right.pageNumber}` : (left?.pageNumber ?? total), total});
    }
    return t("common.pageOf", {page: pagination.activeSingleSheet.value.pageNumber, total});
});

const blockView = computed<StageBlockView>(() => ({
    fontSize: props.prefs.fontSize,
    paraSpacing: props.prefs.paraSpacing,
    showBubbles: props.prefs.showParagraphComments,
    activeParagraphKey: props.activeParagraphKey,
    commentCounts: props.paragraphCommentCounts ?? null,
}));

/**
 * 三种正文字体的取字顺序。宋体与楷体的族名是 `fonts.css` 引入的上游 CSS 声明的名字，宿主没引时（或字体片加载失败时）
 * 逐级回退到系统字体，所以每一项都以宿主主题的 `--font-display`、`--font-ui` 收尾。
 * 楷体的回退链先试各平台自带的楷体，再落到宋体，避免楷体字片没到时整段换成黑体或宋体再跳回来。
 */
const FONT_STACKS: Readonly<Record<ReaderFontFamily, string>> = {
    serif: `"Noto Serif SC", var(--font-display)`,
    kai: `"LXGW WenKai GB Screen", KaiTi, STKaiti, "Kaiti SC", var(--font-display)`,
    sans: "var(--font-ui)",
};

/**
 * 排版参数经 CSS 变量交给 `ReaderBlockHtml`（它只认 `--nb-reader-*`）。`color-scheme`：方言块里作者指定的颜色用 `light-dark()` 选值，
 * 读者在阅读器里单独选了浅色或深色时，纸面必须带与它一致的 `color-scheme`，否则作者颜色会选到另一侧；
 * 选“跟随”时沿用宿主主题给的 `--color-scheme`（nb-ui 的色板约定），没给就跟系统。
 */
const stageStyle = computed<Record<string, string>>(() => ({
    "--nbr-measure": `${props.prefs.measure}px`,
    "--nb-reader-font-size": `${props.prefs.fontSize}px`,
    "--nb-reader-line-height": String(props.prefs.lineHeight),
    "--nb-reader-para-spacing": String(props.prefs.paraSpacing),
    "--nb-reader-font-family": FONT_STACKS[props.prefs.fontFamily],
    // 楷体只有常规字重：加粗处不让浏览器合成粗体（合成的粗体笔画糊在一起），保留颜色上的区别；宋体有 700，加粗取真粗体。
    "--nb-reader-strong-weight": props.prefs.fontFamily === "serif" ? "700" : props.prefs.fontFamily === "kai" ? "400" : "var(--weight-medium)",
    "font-synthesis-weight": props.prefs.fontFamily === "kai" ? "none" : "auto",
    "--nb-reader-text-align": props.isMobile ? "left" : "justify",
    "color-scheme": props.prefs.theme === "follow" ? "var(--color-scheme, light dark)" : props.prefs.theme,
}));

const showMobileReadout = computed(() => props.isMobile && contentReady.value);
const measureState = computed(() => (pagination.ready.value && !pagination.measuring.value ? "ready" : "measuring"));
const currentSheet = computed<ReaderPageSheet>(() => pagination.activeSingleSheet.value);

// ---- 对宿主暴露的命令 ----

function jumpToBlock(blockIndex: number): void {
    if (isPaged.value) pagination.whenReady(() => pagination.jumpToBlock(blockIndex));
    else scroll.jumpToBlock(blockIndex);
}

function jumpToPage(index: number): void {
    pagination.whenReady(() => pagination.jumpToPage(index));
}

/** 分页模式落到末页（对开时是最后一对的左页）；滚动模式没有页，什么都不做。 */
function jumpToLastPage(): void {
    if (isPaged.value) pagination.whenReady(() => pagination.jumpToPage(pagination.totalPages.value - 1));
}

function jumpToProgress(percent: number): void {
    if (!isPaged.value) {
        scroll.jumpToProgress(percent);
        return;
    }
    pagination.whenReady(() => {
        const target = progressToPageIndex(Math.min(100, Math.max(0, Math.round(percent))), pagination.totalPages.value, isSpread.value);
        if (target !== pagination.currentPageIndex.value) pagination.jumpToPage(target);
    });
}

function resetToTop(): void {
    anchor.value = {blockIndex: 0, paragraphKey: null};
    pagination.resetToFirstPage();
    scroll.resetToTop();
}

function getPageMetricsSnapshot(): {readonly pages: readonly ReaderPageSheet[]; readonly currentPageIndex: number; readonly maxRemainingHeightPx: number} {
    return {pages: pagination.pages.value, currentPageIndex: pagination.reportedPageIndex.value, maxRemainingHeightPx: pagination.maxRemainingHeightPx.value};
}

defineExpose({goPrevPage, goNextPage, jumpToPage, jumpToLastPage, jumpToBlock, jumpToProgress, scrollByStep: scroll.scrollByStep, resetToTop, getPageMetricsSnapshot});

// ---- 重排与位置 ----

/** 内容首次就绪时的起始定位只做一次；滚动模式靠跳转，分页模式在装完页时按 `anchor` 找回。 */
let initialApplied = false;
let wasPaged = isPaged.value;

// 换章：旧章的页作废。首次从“没有章”到有章不算换章，那时 `anchor` 还是起始块序号，不能清掉。
watch(
    () => props.chapter?.id ?? null,
    (next, previous) => {
        pagination.resetContent();
        if (previous !== null && next !== previous) anchor.value = {blockIndex: 0, paragraphKey: null};
    },
);

watch(
    () => [
        contentReady.value,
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
    ],
    async () => {
        const modeChanged = wasPaged !== isPaged.value;
        wasPaged = isPaged.value;
        await nextTick();
        if (!contentReady.value) return;
        if (isPaged.value) {
            initialApplied = true;
            pagination.schedule();
            return;
        }
        // 滚动模式：排版参数变了、换了内容或刚从分页切回来，浏览器保持的是旧的滚动偏移，按阅读位置重新对齐。
        if (!initialApplied) {
            initialApplied = true;
            if (anchor.value.blockIndex > 0) scroll.jumpToBlock(anchor.value.blockIndex);
            else emit("progress", {percent: 0, firstBlockIndex: 0});
        } else if (modeChanged || anchor.value.blockIndex > 0) {
            scroll.jumpToBlock(anchor.value.blockIndex);
        }
    },
    {immediate: true},
);

// 切章：必须晚于上面的 watch 声明，两者同一轮触发时由它定下“回到章首”。
watch(
    () => props.chapterTransitionKey,
    async () => {
        resetToTop();
        pagination.bumpTransition();
        await nextTick();
        if (isPaged.value) pagination.schedule();
        else emit("progress", {percent: 0, firstBlockIndex: 0});
    },
);

// ---- 容器尺寸与字体 ----

let resizeObserver: ResizeObserver | null = null;
let fontSet: FontFaceSet | null = null;
const onFontsLoaded = (): void => pagination.notifyFontsChanged();

onMounted(() => {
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
            // 只变高度或抽屉开合时块高仍在缓存里，装页很快；列宽变了才会重新量。
            pagination.schedule();
        });
        resizeObserver.observe(stageRef.value);
    }
    // 字体还在加载时量出的高度会偏：加载完成后重排。已加载完就不白排一遍。
    if (typeof document !== "undefined" && "fonts" in document) {
        fontSet = document.fonts;
        if (fontSet.status === "loading") void fontSet.ready.then(onFontsLoaded);
        fontSet.addEventListener("loadingdone", onFontsLoaded);
    }
});

onBeforeUnmount(() => {
    resizeObserver?.disconnect();
    fontSet?.removeEventListener("loadingdone", onFontsLoaded);
});
</script>

<template>
    <div
        ref="stageRef"
        class="nbr-stage"
        :class="{
            'nbr-stage--mobile': isMobile,
            'nbr-stage--paged': isPaged,
            'nbr-stage--animated': animated,
        }"
        :style="stageStyle"
        data-reader-stage
        :data-stage-mode="effectiveMode"
        :data-reader-theme="prefs.theme"
        :data-page-count="contentReady && isPaged ? pagination.totalPages.value : undefined"
        :data-current-page="contentReady && isPaged ? pagination.reportedPageIndex.value + 1 : undefined"
        :data-page-overflow="contentReady && isPaged ? String(currentSheet.overflowScroll) : undefined"
        :data-max-remaining-px="contentReady && isPaged ? pagination.maxRemainingHeightPx.value : undefined"
        :data-measure-version="pagination.measureVersion.value"
        :data-measure-state="contentReady && isPaged ? measureState : undefined"
        @pointerdown="pointer.onPointerdown"
        @pointerup="pointer.onPointerup"
        @pointercancel="pointer.onPointercancel"
        @click="pointer.onClick"
    >
        <StageState v-if="!isSupportedBlocks" kind="unsupported" @back="emit('back-from-missing')" />

        <StageScrollBody
            v-else-if="loading"
            :chapter="null"
            :blocks="[]"
            :folio-style="prefs.folio"
            :view="blockView"
            :is-mobile="isMobile"
            loading
            :transition-key="chapterTransitionKey"
        />

        <StageState v-else-if="chapter === null" kind="missing" :title="missingTitle" :description="missingDescription" @back="emit('back-from-missing')" />

        <StageScrollBody
            v-else-if="!isPaged"
            ref="scrollBodyRef"
            :chapter="chapter"
            :blocks="blocks"
            :folio-style="prefs.folio"
            :view="blockView"
            :is-mobile="isMobile"
            :loading="false"
            :transition-key="chapterTransitionKey"
            @scroll="scroll.handleScroll"
            @open-paragraph-comments="(key) => emit('open-paragraph-comments', key)"
            @prev-chapter="emit('prev-chapter')"
            @next-chapter="emit('next-chapter')"
        >
            <template v-if="$slots['chapter-end']" #chapter-end><slot name="chapter-end" /></template>
        </StageScrollBody>

        <StagePagedBody
            v-else
            ref="pagedBodyRef"
            :chapter="chapter"
            :is-mobile="isMobile"
            :is-spread="isSpread"
            :sheet="pagination.activeSingleSheet.value"
            :pair="pagination.activeSpreadPair.value"
            :folio-style="prefs.folio"
            :view="blockView"
            :is-at-first-page="pagination.isAtFirstPage.value"
            :is-at-last-page="pagination.isAtLastPage.value"
            :can-go-prev="canGoPrev"
            :can-go-next="canGoNext"
            :page-indicator="pageIndicator"
            :chapter-comment-count="chapterCommentCount"
            :direction="pagination.pageDirection.value"
            :flip-key="pagination.pageTransitionSeq.value"
            @prev-page="goPrevPage"
            @next-page="goNextPage"
            @open-paragraph-comments="(key) => emit('open-paragraph-comments', key)"
            @open-chapter-comments="emit('open-chapter-comments')"
            @next-chapter="emit('next-chapter')"
        />

        <StageMobileReadout v-if="showMobileReadout" :mode="isPaged ? 'paged' : 'scroll'" :progress="scroll.scrollProgress.value" :page-indicator="pageIndicator" :bars-open="barsOpen" />

        <StageMeasureLayer
            v-if="isPaged && contentReady && chapter !== null"
            ref="measureLayerRef"
            :chapter="chapter"
            :blocks="blocks"
            :folio-style="prefs.folio"
            :is-mobile="isMobile"
            :from="pagination.renderedFrom.value"
            :to="pagination.renderedTo.value"
            :width-px="pagination.measureWidthPx.value"
        />
    </div>
</template>

<style scoped>
.nbr-stage {
    --nbr-paper-w: 960px;
    --nbr-gutter-w: 44px;
    position: relative;
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    flex: 1 1 0;
    width: 100%;
    height: 100%;
    min-height: 0;
    /* 栏悬浮在舞台上方：桌面栏高由 ReaderChrome 所在的外壳经 `--nbr-bar-h` 给，手机栏不推正文。 */
    padding-top: var(--nbr-bar-h, 48px);
    touch-action: manipulation;
}

.nbr-stage--mobile {
    --nbr-gutter-w: 28px;
    padding-top: 0;
}

.nbr-stage--mobile.nbr-stage--paged {
    touch-action: pan-y;
}

/*
 * 评论并栏开合时由宿主改右内边距，滚动模式让它过渡。分页模式不过渡：正文列宽每帧都在变，
 * 每帧都会触发重新装页甚至重新量块，主线程被测量占满；瞬时切换只重排一次。
 */
.nbr-stage--animated:not(.nbr-stage--paged) {
    transition: padding-right var(--motion-layout) var(--ease-layout);
}

@media (prefers-reduced-motion: reduce) {
    .nbr-stage--animated {
        transition: none;
    }
}
</style>
