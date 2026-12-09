/**
 * 分页模式的状态机：量块高、装页、翻页、重排时找回阅读位置。装页本身是核心的 `paginateBlocks`，这里管时机。
 *
 * 几条不变量，改动前先看：
 * - 页面内容只反映“测完的一轮”：测量中间态不上报 `page-change` 与 `progress`，页码与页数也不变，
 *   宿主存阅读位置、e2e 读页数都不会读到半成品。
 * - 阅读位置是 `anchor`（首个可见块），重排后按它找回页，所以字号、列宽、字体加载完成都不会把读者丢回第一页。
 *   重排自己不改 `anchor`：每次重排都按“当前页首块”重取会让位置逐次向前漂。
 * - 对开页数为偶数时，翻页序列末尾多一个“章末对”（见核心的 `SpreadPair`），它不是正文页：对外上报的页下标、进度与阅读位置
 *   都按最后一对正文算（`reportedPageIndex`），所以宿主与阅读位置记录不会看到它；只有翻页与舞台自己的渲染知道它。
 * - 翻页序号 `pageTransitionSeq` 只在读者翻页或换章时加一。重排换了页内容但不加，翻页过渡的 key 不变，
 *   不会在字体加载完成后闪一帧空白。
 * - 块高、章扉与收尾区高度只取决于列宽与排版参数（收尾区还取决于章的作者的话），不取决于页高：只有页高变化（窗口高度变、评论抽屉开合）时直接用缓存的块高重新装页，不重新量。
 */

import {computed, onBeforeUnmount, ref, shallowRef} from "vue";
import type {Ref} from "vue";

import {buildSpreadPairs, findPageIndexForBlock, lastBodyPageIndex, lastStopPageIndex, pageIndexToProgress, paginateBlocks} from "../../pagination";
import type {MeasuredBlock, ReaderPageSheet, SpreadPair} from "../../pagination";
import type {ReaderPrefs} from "../../prefs";
import type {ReaderBlock, ReaderSource} from "../../source";
import {computeStageMetrics} from "./metrics";
import type {ReaderPageChangePayload, ReaderProgressPayload, StageAnchor} from "./types";
import {useBlockMeasurer} from "./use-block-measurer";
import type {MeasureLayerHandle} from "./use-block-measurer";

export interface StagePaginationOptions {
    readonly source: () => ReaderSource;
    readonly blocks: () => readonly ReaderBlock[];
    readonly chapterId: () => string | null;
    /** 章的作者的话：收尾区高度随它变，进缓存键。 */
    readonly authorNote: () => string | null;
    readonly prefs: () => ReaderPrefs;
    readonly isMobile: () => boolean;
    readonly isPaged: () => boolean;
    readonly isSpread: () => boolean;
    /** 有章、有内容、不在加载中才能测。 */
    readonly canMeasure: () => boolean;
    /** 分页体（没有时用舞台根）的内容区宽高，量不到时返回 `null`。 */
    readonly boxSize: () => {readonly width: number; readonly height: number} | null;
    readonly layer: Readonly<Ref<MeasureLayerHandle | null>>;
    readonly anchor: Ref<StageAnchor>;
    readonly onChange: (page: ReaderPageChangePayload, progress: ReaderProgressPayload) => void;
}

interface HeightCache {
    readonly source: ReaderSource;
    readonly key: string;
    readonly heights: readonly number[];
    readonly folioHeightPx: number;
    readonly tailHeightPx: number;
}

/** 还没量出结果时占位的单页：只有章扉，没有块。 */
const PLACEHOLDER_PAGE: ReaderPageSheet = {pageNumber: 1, hasFolio: true, items: [], overflowScroll: false, usedHeightPx: 0, remainingHeightPx: 0};
/** 容器量不到宽高时（没有真实布局）的缺省视口。 */
const FALLBACK_MOBILE = {width: 390, height: 844};
const FALLBACK_DESKTOP = {width: 1440, height: 852};

export function useStagePagination(options: StagePaginationOptions) {
    const measurer = useBlockMeasurer(options.layer);
    const pages = shallowRef<readonly ReaderPageSheet[]>([PLACEHOLDER_PAGE]);
    const currentPageIndex = ref(0);
    const pageDirection = ref<"next" | "prev">("next");
    const pageTransitionSeq = ref(0);
    /** 每装完一轮页加一，供测试与 e2e 等“重排完成”。 */
    const measureVersion = ref(0);
    const measuring = ref(false);
    /** 当前章至少完整装过一轮页；换章后回到 `false`。翻页只在它为真时响应，免得占位页被当成“最后一页”触发翻章。 */
    const ready = ref(false);

    let cache: HeightCache | null = null;
    /** 字体加载完成会改变字形宽度，块高缓存因此作废；用它参与缓存键。 */
    let fontsEpoch = 0;
    let runId = 0;
    let frameId: number | null = null;
    /** 还没装完页时宿主发来的跳转（例如换章后恢复阅读位置）：等第一轮装完再执行，不丢弃。 */
    let pendingJump: (() => void) | null = null;

    const totalPages = computed(() => Math.max(1, pages.value.length));
    const spreadPairs = computed<readonly SpreadPair[]>(() => buildSpreadPairs(pages.value));
    const activeSpreadIndex = computed(() => Math.min(Math.max(1, spreadPairs.value.length) - 1, Math.max(0, Math.floor(currentPageIndex.value / 2))));
    const activeSingleSheet = computed<ReaderPageSheet>(() => pages.value[Math.min(pages.value.length - 1, Math.max(0, currentPageIndex.value))] ?? PLACEHOLDER_PAGE);
    const activeSpreadPair = computed<SpreadPair>(() => spreadPairs.value[activeSpreadIndex.value] ?? {spreadIndex: 0, left: activeSingleSheet.value, right: null});
    /** 对外上报的页下标：停在章末对时按最后一对正文算，其余与 `currentPageIndex` 相同。 */
    const reportedPageIndex = computed(() => Math.min(currentPageIndex.value, lastBodyPageIndex(totalPages.value, options.isSpread())));
    const isAtFirstPage = computed(() => (options.isSpread() ? activeSpreadIndex.value === 0 : currentPageIndex.value === 0));
    const isAtLastPage = computed(() => (options.isSpread() ? activeSpreadIndex.value >= spreadPairs.value.length - 1 : currentPageIndex.value >= totalPages.value - 1));
    /** 页尾剩余空白的最大值：只看非末页、非超高页，末页天然留白不算。 */
    const maxRemainingHeightPx = computed(() => {
        const nonTerminal = pages.value.slice(0, -1).filter((page) => !page.overflowScroll);
        const pool = nonTerminal.length > 0 ? nonTerminal : pages.value.filter((page) => !page.overflowScroll);
        return pool.length === 0 ? 0 : Math.max(...pool.map((page) => page.remainingHeightPx));
    });

    function alignToSpread(index: number): number {
        return options.isSpread() ? Math.floor(index / 2) * 2 : index;
    }


    /** 上报当前页。`moveAnchor` 为真时把阅读位置更新到当前页首块（读者翻页）；重排后的上报不动它。 */
    function publish(moveAnchor: boolean): void {
        const sheet = pages.value[reportedPageIndex.value] ?? PLACEHOLDER_PAGE;
        const first = sheet.items[0];
        if (moveAnchor && first) options.anchor.value = {blockIndex: first.blockIndex, paragraphKey: first.paragraphKey};
        const firstBlockIndex = first?.blockIndex ?? 0;
        options.onChange(
            {
                pageIndex: reportedPageIndex.value,
                totalPages: totalPages.value,
                isSpread: options.isSpread(),
                firstBlockIndex,
                overflowScroll: sheet.overflowScroll || (options.isSpread() && Boolean(pages.value[reportedPageIndex.value + 1]?.overflowScroll)),
                maxRemainingHeightPx: maxRemainingHeightPx.value,
            },
            {percent: pageIndexToProgress(reportedPageIndex.value, totalPages.value, options.isSpread()), firstBlockIndex},
        );
    }

    function moveTo(target: number, direction: "next" | "prev"): void {
        pageDirection.value = direction;
        currentPageIndex.value = target;
        pageTransitionSeq.value += 1;
        publish(true);
    }

    /** 返回是否翻了页；在首页再往前、末页再往后返回 `false`，由调用方决定要不要翻章。 */
    function stepPage(direction: "next" | "prev"): boolean {
        if (!ready.value || !options.isPaged()) return false;
        const step = options.isSpread() ? 2 : 1;
        if (direction === "prev") {
            if (currentPageIndex.value <= 0) return false;
            moveTo(Math.max(0, currentPageIndex.value - step), "prev");
            return true;
        }
        const lastStop = lastStopPageIndex(totalPages.value, options.isSpread());
        if (currentPageIndex.value >= lastStop) return false;
        moveTo(Math.min(lastStop, currentPageIndex.value + step), "next");
        return true;
    }

    function jumpToPage(index: number): void {
        if (!ready.value) return;
        // 只用于跳到正文页（进度条、锚点、上一章落末页）：章末对只靠翻页到达。
        const target = Math.min(lastBodyPageIndex(totalPages.value, options.isSpread()), Math.max(0, alignToSpread(index)));
        moveTo(target, target >= currentPageIndex.value ? "next" : "prev");
    }

    function jumpToBlock(blockIndex: number): void {
        jumpToPage(findPageIndexForBlock(pages.value, {blockIndex}));
    }

    function cacheKey(textWidth: number): string {
        const prefs = options.prefs();
        return [textWidth, prefs.fontSize, prefs.lineHeight, prefs.paraSpacing, prefs.fontFamily, prefs.folio, options.isMobile(), options.chapterId(), options.authorNote(), fontsEpoch].join("|");
    }

    function apply(heights: readonly number[], folioHeightPx: number, tailHeightPx: number, pageHeightPx: number): void {
        const blocks = options.blocks();
        const prefs = options.prefs();
        const measured: MeasuredBlock[] = blocks.map((block, index) => ({block, heightPx: heights[index] ?? 0}));
        // 收尾区只有单页末页挨着正文；对开的收尾区在没有块的“本章完”页上，不会压住末页的块，不为它留高度。
        const next = paginateBlocks(measured, {pageHeightPx, folioHeightPx, fontSize: prefs.fontSize, paraSpacing: prefs.paraSpacing, tailHeightPx: options.isSpread() ? 0 : tailHeightPx});
        // 停在章末对时重排后仍停在章末对（若重排后还有）：重排不该把读者从“本章完”挤回上一对。
        const wasOnTail = ready.value && options.isSpread() && activeSpreadPair.value.left === null;
        pages.value = next;
        measureVersion.value += 1;
        ready.value = true;
        measuring.value = false;
        // 取测完这一刻的阅读位置：测量期间读者若翻了页，位置以他翻到的为准。
        currentPageIndex.value = alignToSpread(findPageIndexForBlock(next, options.anchor.value));
        if (wasOnTail && spreadPairs.value[spreadPairs.value.length - 1]?.left === null) currentPageIndex.value = lastStopPageIndex(next.length, true);
        publish(false);
        const job = pendingJump;
        pendingJump = null;
        job?.();
    }

    /** 已装好页就立即执行，否则等第一轮装完；多次排队只保留最后一个。 */
    function whenReady(action: () => void): void {
        if (ready.value) action();
        else pendingJump = action;
    }

    /** 换章的翻页过渡：序号加一让纸面重新挂载。 */
    function bumpTransition(): void {
        pageTransitionSeq.value += 1;
    }

    async function run(): Promise<void> {
        if (!options.canMeasure()) return;
        const mine = ++runId;
        const prefs = options.prefs();
        const fallback = options.isMobile() ? FALLBACK_MOBILE : FALLBACK_DESKTOP;
        const box = options.boxSize();
        const metrics = computeStageMetrics({
            isMobile: options.isMobile(),
            isSpread: options.isSpread(),
            fontSize: prefs.fontSize,
            measure: prefs.measure,
            boxWidth: box?.width || fallback.width,
            boxHeight: box?.height || fallback.height,
        });
        const source = options.source();
        const key = cacheKey(metrics.textWidth);
        if (cache !== null && cache.source === source && cache.key === key) {
            // 上一轮若还在量，让它作废，免得它在后面继续往测量层里挂块。
            measurer.cancel();
            apply(cache.heights, cache.folioHeightPx, cache.tailHeightPx, metrics.pageHeight);
            return;
        }
        measuring.value = true;
        const result = await measurer.measure(options.blocks(), metrics.textWidth);
        // 被新的一轮或换章打断：打断者负责收尾，这里什么都不改。
        if (result === null || mine !== runId) return;
        cache = {source, key, heights: result.heights, folioHeightPx: result.folioHeightPx, tailHeightPx: result.tailHeightPx};
        apply(result.heights, result.folioHeightPx, result.tailHeightPx, metrics.pageHeight);
    }

    /** 下一帧重排；同一帧内多次请求合并成一次。 */
    function schedule(): void {
        if (!options.isPaged() || frameId !== null) return;
        frameId = requestAnimationFrame(() => {
            frameId = null;
            void run();
        });
    }

    function stop(): void {
        runId += 1;
        measurer.cancel();
        measuring.value = false;
        if (frameId !== null) {
            cancelAnimationFrame(frameId);
            frameId = null;
        }
    }

    /** 换章：旧章的页作废，回到只有章扉的占位页，等新章测完。 */
    function resetContent(): void {
        stop();
        cache = null;
        pages.value = [PLACEHOLDER_PAGE];
        currentPageIndex.value = 0;
        ready.value = false;
    }

    function resetToFirstPage(): void {
        currentPageIndex.value = 0;
    }

    /** 字体加载完成：字形宽度变了，缓存的块高不再可信。 */
    function notifyFontsChanged(): void {
        fontsEpoch += 1;
        schedule();
    }

    onBeforeUnmount(() => {
        stop();
        pendingJump = null;
    });

    return {
        pages,
        currentPageIndex,
        pageDirection,
        pageTransitionSeq,
        measureVersion,
        measuring,
        ready,
        totalPages,
        reportedPageIndex,
        spreadPairs,
        activeSpreadIndex,
        activeSingleSheet,
        activeSpreadPair,
        isAtFirstPage,
        isAtLastPage,
        maxRemainingHeightPx,
        measureWidthPx: measurer.widthPx,
        renderedFrom: measurer.renderedFrom,
        renderedTo: measurer.renderedTo,
        stepPage,
        jumpToPage,
        jumpToBlock,
        schedule,
        stop,
        resetContent,
        resetToFirstPage,
        notifyFontsChanged,
        whenReady,
        bumpTransition,
        publish,
    };
}
