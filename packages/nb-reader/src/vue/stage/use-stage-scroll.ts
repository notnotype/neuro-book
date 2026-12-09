/** 连续滚动模式：滚动位置到进度的上报、按块或按进度跳转、整屏滚动。 */

import {ref} from "vue";
import type {Ref} from "vue";

import {progressToScrollTop, scrollMetricsToProgress} from "../../pagination";
import type {ReaderProgressPayload} from "./types";

export interface StageScrollOptions {
    readonly el: Readonly<Ref<HTMLElement | null>>;
    readonly isMobile: () => boolean;
    readonly barsOpen: () => boolean;
    readonly onProgress: (payload: ReaderProgressPayload) => void;
    /** 手机栏打开时用户开始滚动，宿主据此收栏。 */
    readonly onScrollStart: () => void;
}

/** 栏悬浮在正文上方，跳转后首块要落在栏下沿以下；栏收起时留一点呼吸。 */
const TOP_OFFSET_BARS_OPEN_MOBILE_PX = 68;
const TOP_OFFSET_BARS_OPEN_DESKTOP_PX = 72;
const TOP_OFFSET_BARS_CLOSED_PX = 28;
/** 程序化滚动触发的 scroll 事件不算用户滚动，窗口内忽略，免得误收栏。 */
const PROGRAMMATIC_JUMP_IGNORE_MS = 260;
const PROGRESS_JUMP_IGNORE_MS = 220;

export function useStageScroll(options: StageScrollOptions) {
    const scrollProgress = ref(0);
    let ignoreScrollUntil = 0;

    /** 首个底边落在可视区顶部以下的块，作为当前阅读位置。 */
    function getActiveFirstBlockIndex(): number {
        const container = options.el.value;
        if (!container) return 0;
        const topEdge = container.getBoundingClientRect().top + 24;
        for (const row of container.querySelectorAll<HTMLElement>("[data-block-index]")) {
            if (row.getBoundingClientRect().bottom >= topEdge) return Number(row.dataset.blockIndex ?? "0");
        }
        return 0;
    }

    function report(percent: number, firstBlockIndex: number): void {
        scrollProgress.value = percent;
        options.onProgress({percent, firstBlockIndex});
    }

    function handleScroll(): void {
        const container = options.el.value;
        if (!container) return;
        report(scrollMetricsToProgress(container.scrollTop, container.scrollHeight, container.clientHeight), getActiveFirstBlockIndex());
        if (performance.now() >= ignoreScrollUntil && options.barsOpen() && options.isMobile()) options.onScrollStart();
    }

    function jumpToBlock(blockIndex: number): void {
        const container = options.el.value;
        if (!container) return;
        const row = container.querySelector<HTMLElement>(`[data-block-index="${blockIndex}"]`);
        if (!row) return;
        ignoreScrollUntil = performance.now() + PROGRAMMATIC_JUMP_IGNORE_MS;
        const topOffset = options.barsOpen() ? (options.isMobile() ? TOP_OFFSET_BARS_OPEN_MOBILE_PX : TOP_OFFSET_BARS_OPEN_DESKTOP_PX) : TOP_OFFSET_BARS_CLOSED_PX;
        const delta = row.getBoundingClientRect().top - container.getBoundingClientRect().top;
        container.scrollTop = Math.max(0, container.scrollTop + delta - topOffset);
        report(scrollMetricsToProgress(container.scrollTop, container.scrollHeight, container.clientHeight), blockIndex);
    }

    function jumpToProgress(percent: number): void {
        const container = options.el.value;
        if (!container) return;
        const clamped = Math.min(100, Math.max(0, Math.round(percent)));
        ignoreScrollUntil = performance.now() + PROGRESS_JUMP_IGNORE_MS;
        container.scrollTop = progressToScrollTop(clamped, container.scrollHeight, container.clientHeight);
        report(clamped, getActiveFirstBlockIndex());
    }

    function scrollByStep(direction: "up" | "down"): void {
        const container = options.el.value;
        if (!container) return;
        const delta = Math.round(container.clientHeight * 0.82) * (direction === "down" ? 1 : -1);
        const reduced = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        container.scrollBy({top: delta, behavior: reduced ? "auto" : "smooth"});
    }

    function resetToTop(): void {
        scrollProgress.value = 0;
        const container = options.el.value;
        if (!container) return;
        ignoreScrollUntil = performance.now() + PROGRAMMATIC_JUMP_IGNORE_MS;
        container.scrollTop = 0;
    }

    return {scrollProgress, getActiveFirstBlockIndex, handleScroll, jumpToBlock, jumpToProgress, scrollByStep, resetToTop};
}
