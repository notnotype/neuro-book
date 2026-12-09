/**
 * 小说站阅读器第 2 轮纯 TS 核心模块（不依赖 Vue；仅 `blockSpeakableText` 在浏览器可用时优先调用 DOMParser）。
 *
 * 包含内容模型（`ReaderBlock`、`ReaderSource`）、对齐 Readium 词汇的偏好模型（`ReaderPrefs`）、
 * 集中管理的手势/热区常量、表驱动点击判定（`resolveTap`）、滑动与快捷键判定、
 * 按块测高分页（整块不切断、超高块独占一页页内滚动）、双页配对、进度换算与朗读纯文本提取。
 */

/**
 * 与服务端 `packages/nb-site-novels-contract/src/chapters.ts` 中 `RenderedBlock` 对齐的只读块合同。
 * 后端把 NeuroBook 方言 Markdown 净化为块数组，前端不直接解析源码。
 */
export interface ReaderBlock {
    readonly blockIndex: number;
    readonly paragraphKey: string | null;
    readonly commentable: boolean;
    readonly blockType: string;
    readonly renderedHtml: string;
}

/**
 * 阅读器内容源判别联合。
 * HTML 交互阅读、EPUB、MDX 将来作为新的 `kind` 加进来、各自带自己的翻页实现；
 * 当前版本只支持服务端净化后的块序列 `blocks`，不提前实现其余分支。
 */
export type ReaderSource = {
    readonly kind: "blocks";
    readonly blocks: readonly ReaderBlock[];
};

export type ReadingMode = "scroll" | "paged-single" | "paged-spread";
export type ReaderThemeMode = "follow" | "light" | "dark";
export type ReaderFontFamily = "serif" | "sans";
export type FolioStyle = "centered" | "left";
export type ReaderFontSize = 16 | 17 | 19 | 21;
export type ReaderLineHeight = 1.65 | 1.85 | 2.05 | 2.2;
export type ReaderParaSpacing = 0.6 | 0.92 | 1.35;
export type ReaderMeasure = 640 | 700 | 760;
export type ReaderDrawerKind = "closed" | "paragraph" | "chapter" | "toc" | "progress" | "settings";
export type ListenBarMode = "reserved" | "demo";

/**
 * 阅读偏好模型（字段名参考 Readium CSS / EpubPreferences 词汇，便于后续接入 EPUB 时直接映射）。
 * 作用域建议为站内全局偏好配一键“恢复默认”。
 */
export interface ReaderPrefs {
    readonly fontSize: ReaderFontSize;
    readonly lineHeight: ReaderLineHeight;
    /** 桌面端正文列宽（px）；窄屏铺满视口，不展示此项。 */
    readonly measure: ReaderMeasure;
    readonly theme: ReaderThemeMode;
    readonly mode: ReadingMode;
    /** 正文字族：宋体（`--font-display`）或黑体（`--font-ui`）。 */
    readonly fontFamily: ReaderFontFamily;
    /** 段间距倍数（相对 `fontSize`，即 `em` 系数）。 */
    readonly paraSpacing: ReaderParaSpacing;
    /** 章扉版式：居中典籍或左齐轻扉。 */
    readonly folio: FolioStyle;
    /** 是否显示段落右侧评论数气泡（关闭时保留轨道占位，章评仍可用）。 */
    readonly showParagraphComments: boolean;
}

export const DEFAULT_READER_PREFS: ReaderPrefs = {
    fontSize: 17,
    lineHeight: 1.85,
    measure: 700,
    theme: "follow",
    mode: "scroll",
    fontFamily: "serif",
    paraSpacing: 0.92,
    folio: "centered",
    showParagraphComments: true,
};

export function createDefaultReaderPrefs(overrides?: Partial<ReaderPrefs>): ReaderPrefs {
    return {...DEFAULT_READER_PREFS, ...overrides};
}

export function isDefaultReaderPrefs(prefs: ReaderPrefs): boolean {
    return (
        prefs.fontSize === DEFAULT_READER_PREFS.fontSize &&
        prefs.lineHeight === DEFAULT_READER_PREFS.lineHeight &&
        prefs.measure === DEFAULT_READER_PREFS.measure &&
        prefs.theme === DEFAULT_READER_PREFS.theme &&
        prefs.mode === DEFAULT_READER_PREFS.mode &&
        prefs.fontFamily === DEFAULT_READER_PREFS.fontFamily &&
        prefs.paraSpacing === DEFAULT_READER_PREFS.paraSpacing &&
        prefs.folio === DEFAULT_READER_PREFS.folio &&
        prefs.showParagraphComments === DEFAULT_READER_PREFS.showParagraphComments
    );
}

export const FONT_SIZE_VALUES: readonly ReaderFontSize[] = [16, 17, 19, 21];

export const LINE_HEIGHT_OPTIONS: ReadonlyArray<{readonly value: ReaderLineHeight; readonly label: string}> = [
    {value: 1.65, label: "1.65"},
    {value: 1.85, label: "1.85"},
    {value: 2.05, label: "2.05"},
    {value: 2.2, label: "2.20"},
];

export const PARA_SPACING_OPTIONS: ReadonlyArray<{readonly value: ReaderParaSpacing; readonly label: string}> = [
    {value: 0.6, label: "紧凑"},
    {value: 0.92, label: "标准"},
    {value: 1.35, label: "宽松"},
];

export const MEASURE_OPTIONS: ReadonlyArray<{readonly value: ReaderMeasure; readonly label: string}> = [
    {value: 640, label: "640 窄"},
    {value: 700, label: "700 适中"},
    {value: 760, label: "760 宽"},
];

export const FONT_FAMILY_OPTIONS: ReadonlyArray<{readonly value: ReaderFontFamily; readonly label: string}> = [
    {value: "serif", label: "宋体"},
    {value: "sans", label: "黑体"},
];

export const FOLIO_OPTIONS: ReadonlyArray<{readonly value: FolioStyle; readonly label: string}> = [
    {value: "centered", label: "居中典籍"},
    {value: "left", label: "左齐轻扉"},
];

/** 布局断点与桌面端纸面/抽屉定宽常量（沿用第 1 轮已量尺寸）。 */
export const MOBILE_BREAKPOINT = 720;
export const SPREAD_MIN_WIDTH = 1160;
export const DESKTOP_PAPER_WIDTH = 960;
export const DESKTOP_SPREAD_WIDTH = 1260;
export const DESKTOP_DOCK_WIDTH = 380;
/** 拖动进度或目录跳章后，“回到刚才的位置”按钮自动消失时长（毫秒，参考 Readest 15 秒）。 */
export const JUMP_RETURN_TIMEOUT_MS = 15_000;

/**
 * 手势与热区参数（其中比例与阈值在调研第 4 节标为“推断”，集中于此并在原型 Lab 控制栏支持切换）。
 */
export interface ReaderGestureConfig {
    /** 左侧热区横坐标占比上界（0–0.5）。 */
    readonly leftZoneRatio: number;
    /** 右侧热区横坐标占比宽度（0–0.5），起点为 `1 - rightZoneRatio`。 */
    readonly rightZoneRatio: number;
    /** 为 true 时左右两侧边缘均执行下一页（参考 Apple Books Both Margins Advance）。 */
    readonly bothMarginsAdvance: boolean;
    /** 判定为轻点而非拖动的最大位移（px）。 */
    readonly tapSlopPx: number;
    /** 分页模式横向滑动翻页的最小水平位移（px）。 */
    readonly swipeMinDistancePx: number;
    /** 分页模式横向滑动翻页的最小水平速度（px/ms）。 */
    readonly swipeMinVelocityPxPerMs: number;
    /** 判定为横向滑动的最大纵横比 `|dy| / |dx|`，防止斜向滚动误翻页。 */
    readonly swipeMaxAxisRatio: number;
    /** 分页模式是否启用横向滑动翻页。 */
    readonly swipeEnabled: boolean;
    /** 滚动模式轻点正文空白处是否切换栏。 */
    readonly tapToToggleInScroll: boolean;
}

export type GestureZonePresetId = "balanced" | "wide-center" | "one-hand-right";

export const GESTURE_ZONE_PRESETS: Readonly<
    Record<GestureZonePresetId, {readonly label: string; readonly leftZoneRatio: number; readonly rightZoneRatio: number; readonly bothMarginsAdvance: boolean}>
> = {
    balanced: {label: "三等分", leftZoneRatio: 1 / 3, rightZoneRatio: 1 / 3, bothMarginsAdvance: false},
    "wide-center": {label: "宽中区", leftZoneRatio: 0.25, rightZoneRatio: 0.25, bothMarginsAdvance: false},
    "one-hand-right": {label: "单手", leftZoneRatio: 0.2, rightZoneRatio: 0.55, bothMarginsAdvance: true},
};

export const DEFAULT_GESTURE_CONFIG: ReaderGestureConfig = {
    leftZoneRatio: GESTURE_ZONE_PRESETS.balanced.leftZoneRatio,
    rightZoneRatio: GESTURE_ZONE_PRESETS.balanced.rightZoneRatio,
    bothMarginsAdvance: GESTURE_ZONE_PRESETS.balanced.bothMarginsAdvance,
    tapSlopPx: 10,
    swipeMinDistancePx: 48,
    swipeMinVelocityPxPerMs: 0.35,
    swipeMaxAxisRatio: 0.6,
    swipeEnabled: true,
    tapToToggleInScroll: true,
};

export type TapTargetKind = "prose-blank" | "comment-bubble" | "link" | "interactive" | "other";
export type TapAction = "toggle-bars" | "prev-page" | "next-page" | "close-bars" | "clear-selection" | "none";

export interface TapResolveInput {
    readonly mode: ReadingMode;
    /** 移动端（<= 720px）在分页模式下启用三分热区；桌面端仅保留中部切栏，左右改用边缘悬停箭头。 */
    readonly isMobile?: boolean;
    /** 点击点在阅读区容器内的横坐标比例，取值区间 [0, 1]。 */
    readonly xRatio: number;
    readonly hasSelection: boolean;
    readonly targetKind: TapTargetKind;
    readonly barsOpen: boolean;
    readonly config?: Pick<ReaderGestureConfig, "leftZoneRatio" | "rightZoneRatio" | "bothMarginsAdvance" | "tapToToggleInScroll">;
}

interface TapDecisionRule {
    readonly id: string;
    readonly match: (ctx: Required<TapResolveInput>) => boolean;
    readonly action: (ctx: Required<TapResolveInput>) => TapAction;
}

/**
 * 表驱动点击判定规则（按优先级从高到低匹配，命中第一条即返回）：
 * 1. 非空选区优先清除选区；
 * 2. 命中段评气泡、链接、交互控件或非正文空白时交还元素自身；
 * 3. 滚动模式不分左右热区，点正文空白切换栏（已开则先收栏）；
 * 4. 分页模式在栏打开时点正文先收栏、不翻页；
 * 5. 桌面端分页只响应中部切栏（左右由边缘悬停箭头与键盘负责）；
 * 6. 移动端分页按左右热区占比执行翻页或切栏。
 */
export const TAP_DECISION_RULES: readonly TapDecisionRule[] = [
    {
        id: "clear-selection",
        match: (ctx) => ctx.hasSelection,
        action: () => "clear-selection",
    },
    {
        id: "delegate-non-blank",
        match: (ctx) => ctx.targetKind !== "prose-blank",
        action: () => "none",
    },
    {
        id: "scroll-disabled",
        match: (ctx) => ctx.mode === "scroll" && !ctx.config.tapToToggleInScroll,
        action: () => "none",
    },
    {
        id: "scroll-toggle-bars",
        match: (ctx) => ctx.mode === "scroll",
        action: (ctx) => (ctx.barsOpen ? "close-bars" : "toggle-bars"),
    },
    {
        id: "paged-mobile-close-bars-first",
        match: (ctx) => ctx.isMobile && ctx.barsOpen,
        action: () => "close-bars",
    },
    {
        id: "paged-desktop-center-only",
        match: (ctx) => !ctx.isMobile,
        action: (ctx) => {
            const inCenter = ctx.xRatio >= ctx.config.leftZoneRatio && ctx.xRatio <= 1 - ctx.config.rightZoneRatio;
            if (!inCenter) return "none";
            return ctx.barsOpen ? "close-bars" : "toggle-bars";
        },
    },
    {
        id: "paged-mobile-left-zone",
        match: (ctx) => ctx.xRatio < ctx.config.leftZoneRatio,
        action: (ctx) => (ctx.config.bothMarginsAdvance ? "next-page" : "prev-page"),
    },
    {
        id: "paged-mobile-right-zone",
        match: (ctx) => ctx.xRatio > 1 - ctx.config.rightZoneRatio,
        action: () => "next-page",
    },
    {
        id: "paged-mobile-center-zone",
        match: () => true,
        action: () => "toggle-bars",
    },
];

export function resolveTap(input: TapResolveInput): TapAction {
    const normalized: Required<TapResolveInput> = {
        mode: input.mode,
        isMobile: input.isMobile ?? true,
        xRatio: Number.isFinite(input.xRatio) ? Math.min(1, Math.max(0, input.xRatio)) : 0.5,
        hasSelection: input.hasSelection,
        targetKind: input.targetKind,
        barsOpen: input.barsOpen,
        config: input.config ?? DEFAULT_GESTURE_CONFIG,
    };
    for (const rule of TAP_DECISION_RULES) {
        if (rule.match(normalized)) {
            return rule.action(normalized);
        }
    }
    return "none";
}

export interface SwipeResolveInput {
    readonly mode: ReadingMode;
    readonly deltaX: number;
    readonly deltaY: number;
    readonly durationMs: number;
    readonly barsOpen: boolean;
    readonly config?: Pick<ReaderGestureConfig, "swipeEnabled" | "swipeMinDistancePx" | "swipeMinVelocityPxPerMs" | "swipeMaxAxisRatio">;
}

export type SwipeAction = "prev-page" | "next-page" | "close-bars" | "none";

/** 判定分页模式下的横向轻扫动作；滚动模式绝不接管横向手势。 */
export function resolveSwipe(input: SwipeResolveInput): SwipeAction {
    const cfg = input.config ?? DEFAULT_GESTURE_CONFIG;
    if (input.mode === "scroll" || !cfg.swipeEnabled) return "none";
    const absX = Math.abs(input.deltaX);
    const absY = Math.abs(input.deltaY);
    if (absX < cfg.swipeMinDistancePx) return "none";
    if (absX === 0 || absY / absX > cfg.swipeMaxAxisRatio) return "none";
    const elapsed = Math.max(1, input.durationMs);
    const velocity = absX / elapsed;
    if (velocity < cfg.swipeMinVelocityPxPerMs && absX < cfg.swipeMinDistancePx * 1.8) {
        return "none";
    }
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
    readonly isEditableTarget: boolean;
}
export interface KeyCommandContext {
    readonly mode: ReadingMode;
    readonly overlayOpen: boolean;
    readonly listenBarOpen: boolean;
    readonly barsOpen: boolean;
}

export type ReaderKeyCommand =
    | "prev-page"
    | "next-page"
    | "scroll-up"
    | "scroll-down"
    | "prev-chapter"
    | "next-chapter"
    | "close-overlay"
    | "show-bars"
    | "none";

export function resolveReaderKeyCommand(event: KeyEventLike, ctx: KeyCommandContext): ReaderKeyCommand {
    if (event.defaultPrevented || event.isComposing) return "none";
    if (event.key === "Escape") {
        if (ctx.overlayOpen || ctx.listenBarOpen) return "close-overlay";
        if (!ctx.barsOpen) return "show-bars";
        return "none";
    }
    if (event.isEditableTarget || ctx.overlayOpen) return "none";
    if (event.ctrlKey || event.metaKey) return "none";

    if (event.altKey && !event.shiftKey) {
        if (event.key === "ArrowLeft") return "prev-chapter";
        if (event.key === "ArrowRight") return "next-chapter";
        return "none";
    }
    if (event.altKey) return "none";

    const isSpace = event.key === " " || event.code === "Space";
    if (ctx.mode !== "scroll") {
        if (event.key === "ArrowLeft" || event.key === "PageUp" || (isSpace && event.shiftKey)) return "prev-page";
        if (event.key === "ArrowRight" || event.key === "PageDown" || (isSpace && !event.shiftKey)) return "next-page";
        return "none";
    }

    if (event.key === "ArrowUp" || event.key === "PageUp" || (isSpace && event.shiftKey)) return "scroll-up";
    if (event.key === "ArrowDown" || event.key === "PageDown" || (isSpace && !event.shiftKey)) return "scroll-down";
    return "none";
}

export interface ReaderChapterMeta {
    readonly id: string;
    readonly title: string;
    readonly volumeTitle: string;
    readonly ordinal: string;
    readonly wordCount: number;
    readonly updatedAt: string;
    readonly authorNote: string;
    readonly prevChapterId: string | null;
    readonly nextChapterId: string | null;
}

export interface ReaderChapterSummary {
    readonly id: string;
    readonly title: string;
    readonly wordCount: number;
    readonly updatedAt: string;
}

export interface ReaderVolumeGroup {
    readonly id: string;
    readonly title: string;
    readonly chapters: readonly ReaderChapterSummary[];
}

export interface ReaderJumpAnchor {
    readonly chapterId: string;
    readonly chapterTitle: string;
    readonly mode: ReadingMode;
    readonly progress: number;
    readonly pageIndex: number;
    readonly totalPages: number;
    readonly blockIndex: number;
    readonly label: string;
}

export interface MeasuredBlock {
    readonly block: ReaderBlock;
    readonly heightPx: number;
}

export interface ReaderPageSheet {
    readonly pageNumber: number;
    readonly hasFolio: boolean;
    readonly items: readonly ReaderBlock[];
    /** 单块高度超过整页可用高度时独占此页，渲染层在页内纵向滚动而不裁切文字。 */
    readonly overflowScroll: boolean;
    /** 估算已占像素高度（含章扉与块间距），用于布局诊断与留白统计。 */
    readonly usedHeightPx: number;
    /** 页尾剩余空白像素高度；超高块独占页记为 0。 */
    readonly remainingHeightPx: number;
}

export interface SpreadPair {
    readonly spreadIndex: number;
    readonly left: ReaderPageSheet;
    readonly right: ReaderPageSheet | null;
}

const BREATHING_BLOCK_TYPES: Readonly<Record<string, true>> = {
    callout: true,
    bilingual: true,
    blockquote: true,
    align: true,
    hr: true,
    list: true,
    table: true,
    math: true,
    code: true,
};

/**
 * 连续滚动与分页共用的块间间距规则：由相邻块类型决定，同类块之间保持一致。
 * `prevType === null` 表示首块之前，返回 0。
 */
export function getBlockSpacingPx(
    prevType: string | null,
    nextType: string,
    fontSize: number,
    paraSpacing: ReaderParaSpacing,
): number {
    if (prevType === null) return 0;
    const base = Math.round(fontSize * paraSpacing);
    if (nextType === "heading") return Math.round(base * 1.55);
    if (prevType === "heading") return Math.round(base * 0.72);
    if (nextType === "footnote" && prevType === "footnote") return Math.round(base * 0.55);
    if (nextType === "footnote") return Math.round(base * 1.35);
    if (prevType === "hr" || nextType === "hr") return Math.round(base * 1.15);
    if (BREATHING_BLOCK_TYPES[prevType] || BREATHING_BLOCK_TYPES[nextType]) {
        return Math.round(base * 1.25);
    }
    return base;
}

/**
 * 按块真实测高分页：
 * - 任何块都不被切成两半，放不下时整块移到下一页；
 * - 单块高度超过整页可用高度时，先结束当前非空页（含仅有章扉的首页），让该块独占一页并置 `overflowScroll = true`；
 * - 首页预留真实章扉高度 `folioHeightPx`；若首个块与章扉叠加后仍超出整页高度，则保留在首页并开启页内滚动以避免空扉页。
 */
export function paginateBlocks(
    measured: readonly MeasuredBlock[],
    options: {
        readonly pageHeightPx: number;
        readonly folioHeightPx: number;
        readonly fontSize: number;
        readonly paraSpacing: ReaderParaSpacing;
    },
): ReaderPageSheet[] {
    const safePageHeight = Math.max(200, Math.floor(options.pageHeightPx));
    const safeFolioHeight = Math.max(0, Math.min(Math.ceil(options.folioHeightPx), Math.floor(safePageHeight * 0.72)));

    if (measured.length === 0) {
        return [
            {
                pageNumber: 1,
                hasFolio: true,
                items: [],
                overflowScroll: false,
                usedHeightPx: safeFolioHeight,
                remainingHeightPx: Math.max(0, safePageHeight - safeFolioHeight),
            },
        ];
    }

    const pages: Array<{hasFolio: boolean; items: ReaderBlock[]; overflowScroll: boolean; usedHeightPx: number}> = [
        {hasFolio: true, items: [], overflowScroll: false, usedHeightPx: safeFolioHeight},
    ];

    const startNewPage = () => {
        pages.push({hasFolio: false, items: [], overflowScroll: false, usedHeightPx: 0});
    };

    for (const entry of measured) {
        const blockHeight = Math.max(1, Math.ceil(entry.heightPx));
        let current = pages[pages.length - 1]!;

        // 超高块：独占一页，渲染层启用页内纵向滚动而不裁切。
        if (blockHeight > safePageHeight) {
            if (current.items.length > 0) {
                startNewPage();
                current = pages[pages.length - 1]!;
            } else if (current.hasFolio && safeFolioHeight + blockHeight > safePageHeight) {
                // 避免首块就是超高块时出现完全空白的章扉页：若首页无其它块且章扉叠加后超高，直接合在首页内滚动。
                current.overflowScroll = true;
                current.items.push(entry.block);
                current.usedHeightPx = safeFolioHeight + blockHeight;
                startNewPage();
                continue;
            }
            current.items.push(entry.block);
            current.overflowScroll = true;
            current.usedHeightPx = blockHeight;
            continue;
        }

        // 若上一页是超高块独占页，后续块必须从下一页起排。
        if (current.overflowScroll) {
            startNewPage();
            current = pages[pages.length - 1]!;
        }

        const prevType = current.items.length > 0 ? current.items[current.items.length - 1]!.blockType : null;
        const gap = getBlockSpacingPx(prevType, entry.block.blockType, options.fontSize, options.paraSpacing);
        const needed = gap + blockHeight;
        const remaining = safePageHeight - current.usedHeightPx;

        if (needed <= remaining) {
            current.items.push(entry.block);
            current.usedHeightPx += needed;
            continue;
        }

        // 首页章扉后若连第一块也放不下（且第一块本身不超过整页高度），令第一块仍随章扉留在首页并开页内滚动，避免孤立空扉页。
        if (current.hasFolio && current.items.length === 0) {
            current.items.push(entry.block);
            current.overflowScroll = true;
            current.usedHeightPx = safeFolioHeight + blockHeight;
            continue;
        }

        startNewPage();
        const next = pages[pages.length - 1]!;
        next.items.push(entry.block);
        next.usedHeightPx = blockHeight;
    }

    // 清理超高块尾随产生的空页。
    while (pages.length > 1 && pages[pages.length - 1]!.items.length === 0) {
        pages.pop();
    }

    return pages.map((page, index) => ({
        pageNumber: index + 1,
        hasFolio: page.hasFolio,
        items: page.items,
        overflowScroll: page.overflowScroll,
        usedHeightPx: page.usedHeightPx,
        remainingHeightPx: page.overflowScroll ? 0 : Math.max(0, safePageHeight - page.usedHeightPx),
    }));
}

/** 将单页数组两两配对为双页对开。 */
export function buildSpreadPairs(pages: readonly ReaderPageSheet[]): SpreadPair[] {
    const pairs: SpreadPair[] = [];
    for (let i = 0; i < pages.length; i += 2) {
        pairs.push({
            spreadIndex: pairs.length,
            left: pages[i]!,
            right: pages[i + 1] ?? null,
        });
    }
    return pairs;
}

/** 根据 `paragraphKey` 或 `blockIndex` 反查所在页码下标，找不到时回退 0。 */
export function findPageIndexForBlock(
    pages: readonly ReaderPageSheet[],
    target: {readonly paragraphKey?: string | null; readonly blockIndex?: number | null},
): number {
    if (target.paragraphKey) {
        const byKey = pages.findIndex((sheet) => sheet.items.some((item) => item.paragraphKey === target.paragraphKey));
        if (byKey >= 0) return byKey;
    }
    if (typeof target.blockIndex === "number" && target.blockIndex >= 0) {
        const byIndex = pages.findIndex((sheet) => sheet.items.some((item) => item.blockIndex === target.blockIndex));
        if (byIndex >= 0) return byIndex;
    }
    return 0;
}

export function pageIndexToProgress(pageIndex: number, totalPages: number, isSpread: boolean): number {
    const safeTotal = Math.max(1, totalPages);
    if (safeTotal <= 1) return 100;
    if (isSpread) {
        const maxLeft = Math.floor((safeTotal - 1) / 2) * 2;
        if (maxLeft <= 0) return 100;
        const aligned = Math.min(maxLeft, Math.max(0, Math.floor(pageIndex / 2) * 2));
        return Math.round((aligned / maxLeft) * 100);
    }
    const clamped = Math.min(safeTotal - 1, Math.max(0, pageIndex));
    return Math.round((clamped / (safeTotal - 1)) * 100);
}

export function progressToPageIndex(percent: number, totalPages: number, isSpread: boolean): number {
    const safeTotal = Math.max(1, totalPages);
    const ratio = Math.min(1, Math.max(0, percent / 100));
    if (isSpread) {
        const spreadCount = Math.ceil(safeTotal / 2);
        const spreadIdx = Math.round(ratio * Math.max(0, spreadCount - 1));
        return spreadIdx * 2;
    }
    return Math.round(ratio * (safeTotal - 1));
}

export function scrollMetricsToProgress(scrollTop: number, scrollHeight: number, clientHeight: number): number {
    const maxScroll = scrollHeight - clientHeight;
    if (maxScroll <= 1) return 100;
    return Math.min(100, Math.max(0, Math.round((scrollTop / maxScroll) * 100)));
}

export function progressToScrollTop(percent: number, scrollHeight: number, clientHeight: number): number {
    const maxScroll = Math.max(0, scrollHeight - clientHeight);
    const ratio = Math.min(1, Math.max(0, percent / 100));
    return Math.round(maxScroll * ratio);
}

export function stepFontSize(current: ReaderFontSize, delta: -1 | 1): ReaderFontSize {
    const idx = FONT_SIZE_VALUES.indexOf(current);
    if (idx < 0) return DEFAULT_READER_PREFS.fontSize;
    const nextIdx = Math.min(FONT_SIZE_VALUES.length - 1, Math.max(0, idx + delta));
    return FONT_SIZE_VALUES[nextIdx]!;
}

export function nextThemeMode(current: ReaderThemeMode): ReaderThemeMode {
    if (current === "follow") return "light";
    if (current === "light") return "dark";
    return "follow";
}

export function themeModeLabel(mode: ReaderThemeMode): string {
    if (mode === "light") return "浅色";
    if (mode === "dark") return "深色";
    return "跟随";
}

export function themeModeIcon(mode: ReaderThemeMode): string {
    if (mode === "light") return "i-lucide-sun";
    if (mode === "dark") return "i-lucide-moon";
    return "i-lucide-contrast";
}

/**
 * 预留给未来 TTS 朗读的纯文本提取：直接从服务端净化后的 `renderedHtml` 取可见文字，
 * 跳过 `<rt>` 注音（以及 `<rp>` 括号占位），不回读 Markdown 源码。
 * 说明：双语对照块中的 `.nb-bilingual__translation` 在净化器 DOM 中位于原文之前；
 * 当前默认保留译文并由浏览器文本流输出，正式接入 TTS 时需与产品确认是否按朗读语言跳过译文节点。
 */
export function blockSpeakableText(block: ReaderBlock): string {
    if (block.blockType === "hr" || block.renderedHtml.trim() === "") return "";
    if (typeof DOMParser !== "undefined") {
        const doc = new DOMParser().parseFromString(`<div>${block.renderedHtml}</div>`, "text/html");
        const container = doc.body.firstElementChild;
        if (!container) return "";
        for (const el of container.querySelectorAll("rt, rp")) {
            el.remove();
        }
        return (container.textContent ?? "").replace(/\s+/gu, " ").trim();
    }
    return block.renderedHtml
        .replace(/<r[tp][^>]*>[\s\S]*?<\/r[tp]>/giu, "")
        .replace(/<[^>]+>/gu, " ")
        .replace(/&lt;/gu, "<")
        .replace(/&gt;/gu, ">")
        .replace(/&amp;/gu, "&")
        .replace(/&quot;/gu, '"')
        .replace(/&#39;/gu, "'")
        .replace(/\s+/gu, " ")
        .trim();
}
