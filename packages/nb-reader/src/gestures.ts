/**
 * 阅读器的手势与键位判定：纯函数，输入是已经量好的数字与事件摘要，输出是动作。
 * 渲染层负责量坐标、判断点到了什么、执行动作；规则只在这里，所以能脱离浏览器测试。
 * 行为合同见 `docs/specs/site/novels.md` 输出 14。
 */

import type {ReadingMode} from "./prefs";

/**
 * 手势参数。热区比例与滑动阈值没有现成的权威数值（参照 Apple Books、Readest 与 Kindle 的做法估出，标为“推断”），
 * 真机上手感不对时只改这里的常量。产品只用三等分一档：左三分之一上一页，右三分之一下一页，中间切换栏。
 */
export interface ReaderGestureConfig {
    /** 左侧热区的宽度占比（0 到 0.5）。 */
    readonly leftZoneRatio: number;
    /** 右侧热区的宽度占比（0 到 0.5），起点是 `1 - rightZoneRatio`。 */
    readonly rightZoneRatio: number;
    /** 位移不超过它才算轻点而不是拖动（px）。 */
    readonly tapSlopPx: number;
    /** 横向滑动翻页的最小水平位移（px）。 */
    readonly swipeMinDistancePx: number;
    /** 横向滑动翻页的最小水平速度（px/ms）；位移够长（1.8 倍最小位移）时不看速度。 */
    readonly swipeMinVelocityPxPerMs: number;
    /** 判为横向滑动的最大纵横比 `|dy| / |dx|`，防止斜着滚动时误翻页。 */
    readonly swipeMaxAxisRatio: number;
}

export const DEFAULT_GESTURE_CONFIG: ReaderGestureConfig = {
    leftZoneRatio: 1 / 3,
    rightZoneRatio: 1 / 3,
    tapSlopPx: 10,
    swipeMinDistancePx: 48,
    swipeMinVelocityPxPerMs: 0.35,
    swipeMaxAxisRatio: 0.6,
};

/** 点到的东西：正文空白，还是该由元素自己处理的气泡、链接、控件。 */
export type TapTargetKind = "prose-blank" | "comment-bubble" | "link" | "interactive" | "other";
export type TapAction = "toggle-bars" | "prev-page" | "next-page" | "close-bars" | "clear-selection" | "none";

export interface TapResolveInput {
    readonly mode: ReadingMode;
    /** 窄屏（720px 以下）的分页才有左右热区；桌面分页只有中部切栏，翻页走边缘箭头与键盘。 */
    readonly isMobile: boolean;
    /** 点击点在阅读区里的横坐标比例，0 到 1。 */
    readonly xRatio: number;
    readonly hasSelection: boolean;
    readonly targetKind: TapTargetKind;
    readonly barsOpen: boolean;
    readonly config?: Pick<ReaderGestureConfig, "leftZoneRatio" | "rightZoneRatio">;
}

interface TapRule {
    readonly id: string;
    readonly match: (input: NormalizedTap) => boolean;
    readonly action: (input: NormalizedTap) => TapAction;
}

type NormalizedTap = Omit<TapResolveInput, "config" | "xRatio"> & {
    readonly xRatio: number;
    readonly config: Pick<ReaderGestureConfig, "leftZoneRatio" | "rightZoneRatio">;
};

/**
 * 点击判定表，按优先级从高到低，命中第一条就返回。优先级固定为：选区、气泡与链接、热区。
 * 选区最高，是因为选中文字后的第一次点击只该取消选区，不该顺带翻页或收栏。
 */
export const TAP_RULES: readonly TapRule[] = [
    {id: "clear-selection", match: (t) => t.hasSelection, action: () => "clear-selection"},
    {id: "delegate-to-element", match: (t) => t.targetKind !== "prose-blank", action: () => "none"},
    {id: "scroll-toggle-bars", match: (t) => t.mode === "scroll", action: (t) => (t.barsOpen ? "close-bars" : "toggle-bars")},
    // 栏开着时点正文先收栏：避免读者想收起栏的一下点击同时翻掉一页。
    {id: "paged-mobile-close-bars-first", match: (t) => t.isMobile && t.barsOpen, action: () => "close-bars"},
    {
        id: "paged-desktop-center-only",
        match: (t) => !t.isMobile,
        action: (t) => {
            const inCenter = t.xRatio >= t.config.leftZoneRatio && t.xRatio <= 1 - t.config.rightZoneRatio;
            if (!inCenter) return "none";
            return t.barsOpen ? "close-bars" : "toggle-bars";
        },
    },
    {id: "paged-mobile-left-zone", match: (t) => t.xRatio < t.config.leftZoneRatio, action: () => "prev-page"},
    {id: "paged-mobile-right-zone", match: (t) => t.xRatio > 1 - t.config.rightZoneRatio, action: () => "next-page"},
    {id: "paged-mobile-center-zone", match: () => true, action: () => "toggle-bars"},
];

export function resolveTap(input: TapResolveInput): TapAction {
    const normalized: NormalizedTap = {
        ...input,
        xRatio: Number.isFinite(input.xRatio) ? Math.min(1, Math.max(0, input.xRatio)) : 0.5,
        config: input.config ?? DEFAULT_GESTURE_CONFIG,
    };
    return (TAP_RULES.find((rule) => rule.match(normalized)) ?? TAP_RULES[TAP_RULES.length - 1]!).action(normalized);
}

export interface SwipeResolveInput {
    readonly mode: ReadingMode;
    readonly deltaX: number;
    readonly deltaY: number;
    readonly durationMs: number;
    readonly barsOpen: boolean;
    readonly config?: Pick<ReaderGestureConfig, "swipeMinDistancePx" | "swipeMinVelocityPxPerMs" | "swipeMaxAxisRatio">;
}

export type SwipeAction = "prev-page" | "next-page" | "close-bars" | "none";

/** 分页模式下的横向滑动；滚动模式不接管横向手势，留给浏览器。 */
export function resolveSwipe(input: SwipeResolveInput): SwipeAction {
    if (input.mode === "scroll") return "none";
    const config = input.config ?? DEFAULT_GESTURE_CONFIG;
    const absX = Math.abs(input.deltaX);
    const absY = Math.abs(input.deltaY);
    if (absX < config.swipeMinDistancePx || absY / absX > config.swipeMaxAxisRatio) return "none";
    const velocity = absX / Math.max(1, input.durationMs);
    if (velocity < config.swipeMinVelocityPxPerMs && absX < config.swipeMinDistancePx * 1.8) return "none";
    if (input.barsOpen) return "close-bars";
    return input.deltaX < 0 ? "next-page" : "prev-page";
}

export interface KeyEventLike {
    readonly key: string;
    readonly code?: string;
    readonly altKey: boolean;
    readonly ctrlKey: boolean;
    readonly metaKey: boolean;
    readonly shiftKey: boolean;
    readonly isComposing?: boolean;
    readonly defaultPrevented?: boolean;
    /** 焦点在输入框、文本域、可编辑区或单选组、滑块这类自己吃方向键的控件里。 */
    readonly isEditableTarget: boolean;
}

export interface KeyCommandContext {
    readonly mode: ReadingMode;
    /** 目录、设置、评论这类浮层开着。 */
    readonly overlayOpen: boolean;
    readonly listenBarOpen: boolean;
    readonly barsOpen: boolean;
}

export type ReaderKeyCommand = "prev-page" | "next-page" | "scroll-up" | "scroll-down" | "prev-chapter" | "next-chapter" | "close-overlay" | "show-bars" | "none";

/**
 * 键位：左右方向键、空格、PageUp、PageDown 翻页或滚动，Alt+左右方向键切章，Esc 关浮层或唤出栏。
 * 不用单字母键：它们会和评论输入框、中文输入法的候选键冲突。
 * 输入控件里、输入法组字时、浮层开着时一律不响应（Esc 例外：浮层里按 Esc 就是关它）。
 */
export function resolveReaderKeyCommand(event: KeyEventLike, ctx: KeyCommandContext): ReaderKeyCommand {
    if (event.defaultPrevented || event.isComposing) return "none";
    if (event.key === "Escape") {
        if (ctx.overlayOpen || ctx.listenBarOpen) return "close-overlay";
        return ctx.barsOpen ? "none" : "show-bars";
    }
    if (event.isEditableTarget || ctx.overlayOpen) return "none";
    if (event.ctrlKey || event.metaKey) return "none";

    if (event.altKey) {
        if (event.shiftKey) return "none";
        if (event.key === "ArrowLeft") return "prev-chapter";
        if (event.key === "ArrowRight") return "next-chapter";
        return "none";
    }

    const isSpace = event.key === " " || event.code === "Space";
    const backward = event.key === "PageUp" || (isSpace && event.shiftKey);
    const forward = event.key === "PageDown" || (isSpace && !event.shiftKey);
    if (ctx.mode !== "scroll") {
        if (event.key === "ArrowLeft" || backward) return "prev-page";
        if (event.key === "ArrowRight" || forward) return "next-page";
        return "none";
    }
    if (event.key === "ArrowUp" || backward) return "scroll-up";
    if (event.key === "ArrowDown" || forward) return "scroll-down";
    return "none";
}
