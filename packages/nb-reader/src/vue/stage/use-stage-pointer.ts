/**
 * 舞台的点击与滑动接线：把指针与点击事件交给核心的 `resolveTap`、`resolveSwipe` 判定，再转成翻页或对宿主的事件。
 *
 * 点击优先级由核心固定为“选区 > 气泡与链接 > 热区”。选区要在按下时记一次：浏览器在 `click` 之前常已清掉选区，
 * 只看 `click` 时的选区会把“点一下取消选择”当成翻页。
 */

import {onBeforeUnmount} from "vue";
import type {Ref} from "vue";

import {resolveSwipe, resolveTap} from "../../gestures";
import type {ReaderGestureConfig, TapAction, TapTargetKind} from "../../gestures";
import type {ReadingMode} from "../../prefs";

export interface StagePointerOptions {
    readonly rootEl: Readonly<Ref<HTMLElement | null>>;
    readonly mode: () => ReadingMode;
    readonly isMobile: () => boolean;
    readonly barsOpen: () => boolean;
    readonly gestureConfig: () => ReaderGestureConfig;
    readonly onTap: (action: TapAction) => void;
    readonly onPrevPage: () => void;
    readonly onNextPage: () => void;
    readonly onLink: (payload: {readonly href: string; readonly text: string}) => void;
}

interface ActivePointer {
    readonly id: number;
    readonly type: string;
    readonly startX: number;
    readonly startY: number;
    readonly startTime: number;
    readonly hadSelection: boolean;
}

/** 滑动或拖动之后浏览器仍会补一次 `click`，这段时间内吞掉它。 */
const SUPPRESS_CLICK_MS = 360;

function isSelectionNonEmpty(): boolean {
    if (typeof window === "undefined" || typeof window.getSelection !== "function") return false;
    const selection = window.getSelection();
    return Boolean(selection && !selection.isCollapsed && selection.toString().trim().length > 0);
}

/** 目标元素到核心判定用的种类。气泡与链接要先于“正文空白”判，因为它们都在正文纸面里。 */
export function classifyTapTarget(target: EventTarget | null): TapTargetKind {
    if (!(target instanceof Element)) return "other";
    if (target.closest("[data-reader-comment-bubble]")) return "comment-bubble";
    if (target.closest("a[href]")) return "link";
    if (target.closest("button, input, select, textarea, [role='button'], [role='slider'], [role='switch'], [data-reader-interactive]")) return "interactive";
    if (target.closest("[data-reader-prose-surface]")) return "prose-blank";
    return "other";
}

export function useStagePointer(options: StagePointerOptions) {
    let activePointer: ActivePointer | null = null;
    let suppressNextClick = false;
    let suppressClickTimer: ReturnType<typeof setTimeout> | null = null;
    let lastDownHadSelection = false;

    function markSuppressNextClick(): void {
        suppressNextClick = true;
        if (suppressClickTimer !== null) clearTimeout(suppressClickTimer);
        suppressClickTimer = setTimeout(() => {
            suppressNextClick = false;
            suppressClickTimer = null;
        }, SUPPRESS_CLICK_MS);
    }

    function onPointerdown(event: PointerEvent): void {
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

    function onPointercancel(): void {
        activePointer = null;
    }

    function onPointerup(event: PointerEvent): void {
        if (!activePointer || activePointer.id !== event.pointerId) return;
        const info = activePointer;
        activePointer = null;
        lastDownHadSelection = info.hadSelection;

        const dx = event.clientX - info.startX;
        const dy = event.clientY - info.startY;
        const config = options.gestureConfig();
        // 鼠标拖动是在选字，不翻页。
        if (info.type !== "mouse" && options.mode() !== "scroll") {
            const swipe = resolveSwipe({mode: options.mode(), deltaX: dx, deltaY: dy, durationMs: performance.now() - info.startTime, barsOpen: options.barsOpen(), config});
            if (swipe !== "none") {
                markSuppressNextClick();
                if (swipe === "close-bars") options.onTap("close-bars");
                else if (swipe === "prev-page") options.onPrevPage();
                else options.onNextPage();
                return;
            }
        }
        if (Math.hypot(dx, dy) > config.tapSlopPx) markSuppressNextClick();
    }

    function onClick(event: MouseEvent): void {
        if (suppressNextClick) {
            suppressNextClick = false;
            return;
        }
        const targetKind = classifyTapTarget(event.target);
        if (targetKind === "link" && event.target instanceof Element) {
            const anchor = event.target.closest<HTMLAnchorElement>("a[href]");
            if (anchor) {
                event.preventDefault();
                options.onLink({href: anchor.getAttribute("href") ?? "", text: (anchor.textContent ?? "").trim()});
            }
        }

        const rect = options.rootEl.value?.getBoundingClientRect();
        const xRatio = rect && rect.width > 0 ? (event.clientX - rect.left) / rect.width : 0.5;
        const hasSelection = lastDownHadSelection || isSelectionNonEmpty();
        lastDownHadSelection = false;
        const action = resolveTap({
            mode: options.mode(),
            isMobile: options.isMobile(),
            xRatio,
            hasSelection,
            targetKind,
            barsOpen: options.barsOpen(),
            config: options.gestureConfig(),
        });

        if (action === "clear-selection") window.getSelection()?.removeAllRanges();
        else if (action === "prev-page") options.onPrevPage();
        else if (action === "next-page") options.onNextPage();
        options.onTap(action);
    }

    onBeforeUnmount(() => {
        if (suppressClickTimer !== null) clearTimeout(suppressClickTimer);
    });

    return {onPointerdown, onPointerup, onPointercancel, onClick};
}
