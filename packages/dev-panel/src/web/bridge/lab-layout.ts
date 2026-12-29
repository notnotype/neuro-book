/**
 * Component Lab 内嵌画布的宽度预设、容器适配缩放与坐标换算纯函数（w00022）：
 * - 零 DOM / Node 依赖，供 `lab-embed.ts` 与单测直接复用；
 * - 负责把超容器宽度的横屏桌面预设（如半栏 760px 中选 1440 / 1280）按真实比例等比缩放进容器，
 *   并在标注悬停探测（`nb-lab:probe`）与子组件框回显时保持视觉坐标 ↔ 逻辑坐标精确可逆。
 */

export type CanvasWidthPreset = "auto" | "1440" | "1280" | "1024" | "700" | "390" | "custom";
export type NamedCanvasWidthPreset = Exclude<CanvasWidthPreset, "custom">;
export type ToolbarDensity = "full" | "compact" | "tight";

export type CanvasPresetSpec = {
    id: NamedCanvasWidthPreset;
    label: string;
    title: string;
    width: number | null;
    /** 宽横屏预设在整页/大画布上的默认逻辑高度（仅当画布属于大画布且未手工拖高时生效）。 */
    landscapeHeight: number | null;
    /** 极窄容器（< 500px）下未激活时可折叠的次要档位，保证核心档位与动作按钮单行不溢出。 */
    secondaryOnTight?: boolean;
};

export const MIN_CANVAS_WIDTH = 280;
export const MAX_CANVAS_WIDTH = 2400;
export const MIN_CANVAS_HEIGHT = 160;
export const MAX_EMBED_HEIGHT = 2400;
/** 判定画布为“整页/大容器”的高度门槛：达到此高度或 displayMode === "fill" 时，宽横屏预设启用默认横屏高度。 */
export const LANDSCAPE_CANVAS_HEIGHT_THRESHOLD = 480;

export const CANVAS_WIDTH_PRESETS: ReadonlyArray<CanvasPresetSpec> = [
    {id: "auto", label: "自适应", title: "自适应（满宽）", width: null, landscapeHeight: null},
    {id: "1440", label: "1440", title: "1440 宽横屏（1440×820，窄栏自动等比缩放）", width: 1440, landscapeHeight: 820},
    {id: "1280", label: "1280", title: "1280 横屏桌面（1280×760，窄栏自动等比缩放）", width: 1280, landscapeHeight: 760},
    {id: "1024", label: "1024", title: "1024 桌面宽", width: 1024, landscapeHeight: null, secondaryOnTight: true},
    {id: "700", label: "700", title: "700 窄窗", width: 700, landscapeHeight: null, secondaryOnTight: true},
    {id: "390", label: "390", title: "390 手机", width: 390, landscapeHeight: null},
];

export type CanvasFitLayout = {
    scaled: boolean;
    scale: number;
    scalePercent: number;
    logicalWidth: number;
    logicalHeight: number;
    /** 缩放后的视觉内容宽（不含外壳边框）；自适应模式为 null。 */
    visualWidth: number | null;
    /** 缩放后的视觉内容高（不含外壳边框）。 */
    visualHeight: number;
};

export type SimpleClientRect = {
    left: number;
    top: number;
    width: number;
    height: number;
};

export function matchCanvasWidthPreset(width: number | null): CanvasWidthPreset {
    if (width === null) return "auto";
    if (width === 1440) return "1440";
    if (width === 1280) return "1280";
    if (width === 1024) return "1024";
    if (width === 700) return "700";
    if (width === 390) return "390";
    return "custom";
}

export function clampCanvasWidth(width: number): number {
    return Math.min(MAX_CANVAS_WIDTH, Math.max(MIN_CANVAS_WIDTH, Math.round(width)));
}

export function parseInitialCanvasDims(
    vp: string,
    explicitWidth: number | null = null,
): {width: number | null; height: number | null; preset: CanvasWidthPreset} {
    if (vp === "phone") return {width: 390, height: null, preset: "390"};
    if (vp === "tablet") return {width: 768, height: null, preset: "custom"};
    if (vp === "1440" || vp === "1280" || vp === "1024" || vp === "700" || vp === "390") {
        return {width: Number(vp), height: null, preset: vp};
    }
    const match = /^(\d{1,5})x(\d{1,5})$/u.exec(vp);
    if (match) {
        const w = Number(match[1]);
        const width = w > 0 ? clampCanvasWidth(w) : null;
        return {width, height: null, preset: matchCanvasWidthPreset(width)};
    }
    if (explicitWidth !== null && Number.isFinite(explicitWidth) && explicitWidth > 0) {
        const width = clampCanvasWidth(explicitWidth);
        return {width, height: null, preset: matchCanvasWidthPreset(width)};
    }
    return {width: null, height: null, preset: "auto"};
}

/**
 * 计算目标逻辑尺寸在给定容器内宽下的最终呈现布局：
 * - 容器未测量（`containerInnerWidth <= 0`，如 jsdom 或隐藏容器）或容器足够宽时，按 1:1 无缩放展示；
 * - 目标逻辑宽大于容器可用内宽时，按 `containerInnerWidth / logicalWidth` 等比缩放适配进容器。
 */
export function computeCanvasFitLayout(params: {
    logicalWidth: number | null;
    logicalHeight: number;
    containerInnerWidth: number;
}): CanvasFitLayout {
    const safeHeight = Math.max(0, Math.round(params.logicalHeight));
    const availW = params.containerInnerWidth > 0 ? Math.floor(params.containerInnerWidth) : 0;

    if (params.logicalWidth === null) {
        return {
            scaled: false,
            scale: 1,
            scalePercent: 100,
            logicalWidth: availW,
            logicalHeight: safeHeight,
            visualWidth: null,
            visualHeight: safeHeight,
        };
    }

    const logicalW = Math.max(MIN_CANVAS_WIDTH, Math.round(params.logicalWidth));
    if (availW > 0 && logicalW > availW) {
        const scale = availW / logicalW;
        if (scale < 0.995) {
            const visualWidth = Math.max(1, Math.min(availW, Math.floor(logicalW * scale)));
            const visualHeight = Math.max(1, Math.round(safeHeight * scale));
            return {
                scaled: true,
                scale,
                scalePercent: Math.max(1, Math.round(scale * 100)),
                logicalWidth: logicalW,
                logicalHeight: safeHeight,
                visualWidth,
                visualHeight,
            };
        }
    }

    return {
        scaled: false,
        scale: 1,
        scalePercent: 100,
        logicalWidth: logicalW,
        logicalHeight: safeHeight,
        visualWidth: logicalW,
        visualHeight: safeHeight,
    };
}

export function classifyToolbarDensity(stageWidth: number): ToolbarDensity {
    if (!Number.isFinite(stageWidth) || stageWidth <= 0 || stageWidth >= 700) return "full";
    if (stageWidth >= 500) return "compact";
    return "tight";
}

export function formatCanvasDimsLabel(width: number, height: number, scale: number): string {
    if (width <= 0 || height <= 0) return "";
    if (scale > 0 && scale < 0.995) {
        return `${width}×${height} (${Math.max(1, Math.round(scale * 100))}%)`;
    }
    return `${width}×${height}`;
}

export function formatCanvasSizeBubble(width: number, height: number, scale: number): string {
    if (scale > 0 && scale < 0.995) {
        return `${width} × ${height} px (${Math.max(1, Math.round(scale * 100))}%)`;
    }
    return `${width} × ${height} px`;
}

/** 将父页视口指针坐标换算为缩放后 iframe 内部的逻辑坐标；越界返回 null。 */
export function clientPointToIframeLogical(
    clientX: number,
    clientY: number,
    iframeRect: SimpleClientRect,
    scale: number,
): {x: number; y: number} | null {
    if (iframeRect.width <= 0 || iframeRect.height <= 0) return null;
    const visX = clientX - iframeRect.left;
    const visY = clientY - iframeRect.top;
    if (visX < 0 || visY < 0 || visX > iframeRect.width || visY > iframeRect.height) return null;
    const safeScale = scale > 0 && Number.isFinite(scale) ? scale : 1;
    return {
        x: visX / safeScale,
        y: visY / safeScale,
    };
}

/** 将 iframe 内部逻辑矩形换算为父页视口矩形，并与 iframe 可见视口裁剪；无有效交集返回 null。 */
export function iframeLogicalRectToClientRect(
    logicalRect: SimpleClientRect,
    iframeRect: SimpleClientRect,
    scale: number,
): SimpleClientRect | null {
    if (iframeRect.width <= 0 || iframeRect.height <= 0) return null;
    const safeScale = scale > 0 && Number.isFinite(scale) ? scale : 1;
    const rawLeft = iframeRect.left + logicalRect.left * safeScale;
    const rawTop = iframeRect.top + logicalRect.top * safeScale;
    const rawRight = iframeRect.left + (logicalRect.left + logicalRect.width) * safeScale;
    const rawBottom = iframeRect.top + (logicalRect.top + logicalRect.height) * safeScale;
    const iframeRight = iframeRect.left + iframeRect.width;
    const iframeBottom = iframeRect.top + iframeRect.height;

    const left = Math.max(iframeRect.left, rawLeft);
    const top = Math.max(iframeRect.top, rawTop);
    const right = Math.min(iframeRight, rawRight);
    const bottom = Math.min(iframeBottom, rawBottom);
    if (right <= left || bottom <= top || right - left < 2 || bottom - top < 2) return null;
    return {
        left,
        top,
        width: Math.min(iframeRight - left, Math.max(4, right - left)),
        height: Math.min(iframeBottom - top, Math.max(4, bottom - top)),
    };
}
