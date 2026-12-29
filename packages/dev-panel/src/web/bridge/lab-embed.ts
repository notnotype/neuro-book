import {isDraftComponentName, posterRelPathForLabEmbed} from "../../core/poster-key.js";
import {
    CANVAS_WIDTH_PRESETS,
    LANDSCAPE_CANVAS_HEIGHT_THRESHOLD,
    MAX_CANVAS_WIDTH,
    MAX_EMBED_HEIGHT,
    MIN_CANVAS_HEIGHT,
    MIN_CANVAS_WIDTH,
    clampCanvasWidth,
    classifyToolbarDensity,
    clientPointToIframeLogical,
    computeCanvasFitLayout,
    formatCanvasDimsLabel,
    formatCanvasSizeBubble,
    iframeLogicalRectToClientRect,
    matchCanvasWidthPreset,
    parseInitialCanvasDims,
    type CanvasWidthPreset,
    type NamedCanvasWidthPreset,
} from "./lab-layout.js";
import type {LabEmbedHandle, LabEmbedOptions, LabStatusMessage, PageMessage} from "./protocol.js";
import {
    isCanvasHostVisible,
    matchesCanvasHostScope,
    type CanvasHighlightDispatchSummary,
    type CanvasHighlightRequest,
} from "./ref-highlight.js";

/**
 * 评审板页面内直嵌真实 Component Lab 画布的客户端控制器（w00022/t30 Phase 1）：
 * - 自动扫描 `[data-nbdev-lab]`，通过 `IntersectionObserver`（`rootMargin: "600px 0px"`）与并发队列按需唤醒；
 * - 自动在容器上标记 `data-nbdev-no-select`，避免在选卡内点击组件误触外层选项；
 * - 提供右上角单行轻量悬浮工具胶囊（`自适应 / 1440 / 1280 / 1024 / 700 / 390`、逻辑尺寸与缩放比、复原、多场景快切、重载、全屏、`在 Lab 打开 ↗`），无灰底槽、无左边框、无中文斜体；
 * - 当选中的横屏桌面预设（如 `1440` / `1280`）超出当前宿主容器宽度时，保持 iframe 真实逻辑尺寸并平滑等比缩放适配进容器，同步换算拖拽与标注坐标；
 * - 跟随宿主亮暗切换向 `data-cw="auto"` 子帧发 `nb-lab:set-state`，响应 `nb-lab:resize` 平滑托底防浮层裁切；
 * - 响应 `nbdev:annotate-mode` 同步切换 `.nbdev-lab-annotate-shield` 透明捕获护罩，使框选标注与真机交互零冲突；
 * - 精准识别远程 SSH 未转发端口、`mem_low`、`missing_checkout` 与 `failed` 状态并展示可操作提示卡。
 */

const MAX_CONCURRENT_INIT = 3;
const DEFAULT_TIGHT_MIN_HEIGHT = 220;
const DEFAULT_FILL_MIN_HEIGHT = 520;
const LAB_STYLE_ATTR = "data-nbdev-lab-style";
/** 受限托盘左右内边距（14px × 2）与外壳左右边框（1px × 2）合计。 */
const CONSTRAINED_CHROME_INSET_X = 30;

type ResizeAxis = "e" | "s" | "se";

type LabProbeNode = {
    componentName: string;
    hostComponentName?: string;
    selector: string;
    tag: string;
    text?: string;
    rect: {left: number; top: number; width: number; height: number};
};

type LabChildEvent =
    | {
        type: "nb-lab:ready";
        embedId: string;
        component: string;
        scene: string;
        scenes: Array<{id: string; label: string}>;
        displayMode: "tight" | "fill";
        height: number;
    }
    | {
        type: "nb-lab:resize";
        embedId: string;
        contentHeight: number;
        hasOpenOverlay: boolean;
        requiredHeight: number;
    }
    | {
        type: "nb-lab:error";
        embedId: string;
        kind: string;
        message: string;
    }
    | {
        type: "nb-lab:escape";
        embedId: string;
    }
    | {
        type: "nb-lab:probe-result";
        embedId: string;
        node: LabProbeNode | null;
    }
    | {
        type: "nb-lab:highlight-result";
        embedId: string;
        requestId?: string;
        matchedCount: number;
    };

export type LabResolvedSubTarget = {
    rect: {left: number; top: number; width: number; height: number};
    excerpt: string;
    tag: string;
};

export type LabEmbedControllerOptions = {
    postToHost: (message: PageMessage) => void;
    getTheme: () => "light" | "dark";
    isInFrame: () => boolean;
    getDevUrls: () => string[];
    onProbeChange?: (el: HTMLElement) => void;
    onHighlightResult?: (payload: {embedId: string; requestId?: string; matchedCount: number}) => void;
    onCanvasReady?: () => void;
    onChildEscape?: () => void;
};

export type LabEmbedController = {
    scanAndMount: () => void;
    embedLab: (targetEl: HTMLElement, options: LabEmbedOptions) => LabEmbedHandle;
    handleLabStatus: (message: LabStatusMessage) => void;
    setTheme: (theme: "light" | "dark") => void;
    setAnnotateMode: (active: boolean) => void;
    probeAt: (el: Element | null, clientX: number, clientY: number) => void;
    resolveSubTarget: (el: Element) => LabResolvedSubTarget | null;
    clearProbes: () => void;
    highlight: (req: CanvasHighlightRequest) => CanvasHighlightDispatchSummary;
    clearHighlight: () => void;
};

type InstanceConfig = {
    component: string;
    scene: string;
    checkout: string | null;
    vp: string;
    theme: string;
    cw: string;
    backdrop: string;
    explicitWidth: number | null;
    fixedHeight: string | null;
    explicitMinHeight: number | null;
    controls: "auto" | "none";
    poster: string | null;
};

type LabInstance = {
    embedId: string;
    requestId: string;
    el: HTMLElement;
    config: InstanceConfig;
    stageWrap: HTMLElement;
    canvasShell: HTMLElement;
    bodyWrap: HTMLElement;
    sizeBubble: HTMLElement;
    handles: HTMLElement[];
    controlsBar: HTMLElement | null;
    presetButtons: Map<NamedCanvasWidthPreset, HTMLButtonElement>;
    dimsLabel: HTMLElement | null;
    resetBtn: HTMLButtonElement | null;
    sceneSelect: HTMLSelectElement | null;
    openLink: HTMLAnchorElement | null;
    shield: HTMLElement;
    iframe: HTMLIFrameElement | null;
    baseUrl: string | null;
    checkoutKey: string;
    currentScene: string;
    scenes: Array<{id: string; label: string}>;
    displayMode: "tight" | "fill";
    activePreset: CanvasWidthPreset;
    customWidth: number | null;
    customHeight: number | null;
    presetHeight: number | null;
    overlayHeightOverride: number | null;
    currentScale: number;
    lastAutoHeight: number;
    draggingResize: boolean;
    cleanupDrag: (() => void) | null;
    resizeObserver: ResizeObserver | null;
    initialized: boolean;
    ready: boolean;
    queued: boolean;
    initializing: boolean;
    destroyed: boolean;
    probeToken: number;
    probeActive: boolean;
    lastProbe: LabProbeNode | null;
    pendingProbe: {x: number; y: number} | null;
    probeFrame: number | null;
    activeHighlight: {selector: string; label: string; pinned: boolean} | null;
};

const LAB_STYLE = `
.nbdev-lab-host {
    position: relative;
    display: block;
    width: 100%;
    box-sizing: border-box;
    border-radius: 10px;
    border: 1px solid var(--divider, rgba(120, 114, 102, 0.22));
    background: var(--bg-panel, #faf9f6);
    overflow: hidden;
    font-family: -apple-system, "SF Pro Text", "Segoe UI", "PingFang SC", "Noto Sans CJK SC", system-ui, sans-serif;
}
:root[data-nb-appearance="dark"] .nbdev-lab-host {
    color-scheme: dark;
    border-color: var(--divider, rgba(255, 255, 255, 0.12));
    background: var(--bg-panel, #222326);
}
.nbdev-lab-stage-wrap {
    position: relative;
    width: 100%;
    min-height: 220px;
    box-sizing: border-box;
    transition: background-color 140ms ease, padding 140ms ease;
}
.nbdev-lab-stage-wrap[data-constrained="true"] {
    padding: 42px 14px 16px;
    background-color: var(--bg-subtle, rgba(120, 114, 102, 0.055));
    background-image: radial-gradient(color-mix(in srgb, var(--text-muted, #6f6a60) 24%, transparent) 1px, transparent 1px);
    background-size: 16px 16px;
}
:root[data-nb-appearance="dark"] .nbdev-lab-stage-wrap[data-constrained="true"] {
    background-color: var(--bg-subtle, rgba(0, 0, 0, 0.22));
    background-image: radial-gradient(color-mix(in srgb, var(--text-muted, #a6a198) 18%, transparent) 1px, transparent 1px);
}
.nbdev-lab-canvas-shell {
    position: relative;
    width: 100%;
    max-width: 100%;
    margin-inline: auto;
    box-sizing: border-box;
    transition: width 160ms ease;
}
.nbdev-lab-stage-wrap[data-constrained="true"] .nbdev-lab-canvas-shell {
    box-sizing: content-box;
    border-radius: 8px;
    border: 1px solid var(--divider, rgba(120, 114, 102, 0.24));
    background: var(--bg-panel, #faf9f6);
    box-shadow: 0 4px 16px color-mix(in srgb, var(--text-main, #181612) 7%, transparent);
}
:root[data-nb-appearance="dark"] .nbdev-lab-stage-wrap[data-constrained="true"] .nbdev-lab-canvas-shell {
    border-color: var(--divider, rgba(255, 255, 255, 0.14));
    background: var(--bg-panel, #222326);
    box-shadow: 0 6px 20px rgba(0, 0, 0, 0.28);
}
.nbdev-lab-canvas-shell[data-resizing="true"],
.nbdev-lab-stage-wrap[data-scaled="true"] .nbdev-lab-canvas-shell {
    transition: none;
}
.nbdev-lab-canvas-shell[data-resizing="true"] .nbdev-lab-iframe {
    pointer-events: none;
    transition: none;
}
.nbdev-lab-body {
    position: relative;
    width: 100%;
    border-radius: inherit;
    overflow: hidden;
}
.nbdev-lab-iframe {
    display: block;
    width: 100%;
    border: 0;
    background: transparent;
    transition: height 140ms ease;
}
/* 缩放横屏态：覆盖评审板可能自带的 iframe { max-width: 100% }，确保逻辑宽按真实像素渲染再等比缩放。 */
.nbdev-lab-stage-wrap[data-scaled="true"] .nbdev-lab-iframe {
    max-width: none;
    transition: none;
}
@media (prefers-reduced-motion: reduce) {
    .nbdev-lab-iframe,
    .nbdev-lab-canvas-shell,
    .nbdev-lab-stage-wrap { transition: none; }
}
.nbdev-lab-handle {
    position: absolute;
    z-index: 13;
    opacity: 0;
    transition: opacity 120ms ease;
    touch-action: none;
    user-select: none;
}
.nbdev-lab-host:hover .nbdev-lab-handle,
.nbdev-lab-canvas-shell[data-resizing="true"] .nbdev-lab-handle,
.nbdev-lab-handle:focus-visible {
    opacity: 1;
}
.nbdev-lab-handle[hidden] {
    display: none;
}
.nbdev-lab-handle--e {
    top: 16px;
    bottom: 16px;
    right: -5px;
    width: 10px;
    cursor: ew-resize;
    display: flex;
    align-items: center;
    justify-content: center;
}
.nbdev-lab-handle--e::after {
    content: "";
    width: 3px;
    height: 32px;
    border-radius: 999px;
    background: rgba(120, 114, 102, 0.42);
    transition: background-color 100ms ease, height 100ms ease;
}
.nbdev-lab-handle--e:hover::after,
.nbdev-lab-canvas-shell[data-resizing="true"] .nbdev-lab-handle--e::after {
    height: 44px;
    background: var(--accent-main, #2b5f7e);
}
.nbdev-lab-handle--s {
    left: 16px;
    right: 16px;
    bottom: -5px;
    height: 10px;
    cursor: ns-resize;
    display: flex;
    align-items: center;
    justify-content: center;
}
.nbdev-lab-handle--s::after {
    content: "";
    height: 3px;
    width: 36px;
    border-radius: 999px;
    background: rgba(120, 114, 102, 0.42);
    transition: background-color 100ms ease, width 100ms ease;
}
.nbdev-lab-handle--s:hover::after,
.nbdev-lab-canvas-shell[data-resizing="true"] .nbdev-lab-handle--s::after {
    width: 48px;
    background: var(--accent-main, #2b5f7e);
}
.nbdev-lab-handle--se {
    right: -3px;
    bottom: -3px;
    width: 14px;
    height: 14px;
    cursor: nwse-resize;
    display: flex;
    align-items: center;
    justify-content: center;
}
.nbdev-lab-handle--se::after {
    content: "";
    width: 7px;
    height: 7px;
    border-right: 2px solid rgba(120, 114, 102, 0.5);
    border-bottom: 2px solid rgba(120, 114, 102, 0.5);
    border-bottom-right-radius: 2px;
    transition: border-color 100ms ease;
}
.nbdev-lab-handle--se:hover::after,
.nbdev-lab-canvas-shell[data-resizing="true"] .nbdev-lab-handle--se::after {
    border-color: var(--accent-main, #2b5f7e);
}
.nbdev-lab-size-bubble {
    position: absolute;
    right: 12px;
    bottom: 12px;
    z-index: 16;
    pointer-events: none;
    padding: 3px 8px;
    border-radius: 6px;
    background: rgba(29, 27, 23, 0.86);
    color: #f7f5f0;
    font-size: 11.5px;
    font-variant-numeric: tabular-nums;
    font-weight: 500;
    line-height: 1.4;
    white-space: nowrap;
}
.nbdev-lab-size-bubble[hidden] {
    display: none;
}
/* 作者规则里的 display: flex / inline-flex 会覆盖浏览器 UA 的 [hidden] 规则，统一收口以免隐藏控件仍占布局或拦截点击。 */
.nbdev-lab-host [hidden] {
    display: none !important;
}
.nbdev-lab-controls {
    position: absolute;
    top: 6px;
    right: 8px;
    z-index: 14;
    display: inline-flex;
    flex-wrap: nowrap;
    align-items: center;
    gap: 2px;
    max-width: calc(100% - 16px);
    height: 28px;
    padding: 0 6px;
    box-sizing: border-box;
    border-radius: 999px;
    border: 1px solid var(--divider, rgba(120, 114, 102, 0.24));
    background: color-mix(in srgb, var(--bg-panel, #ffffff) 90%, transparent);
    backdrop-filter: blur(10px);
    -webkit-backdrop-filter: blur(10px);
    color: var(--text-main, #2b2924);
    font-size: 11.5px;
    line-height: 1.4;
    opacity: 0.82;
    overflow: hidden;
    transition: opacity 120ms ease;
}
.nbdev-lab-host:hover .nbdev-lab-controls,
.nbdev-lab-controls:focus-within,
.nbdev-lab-stage-wrap[data-constrained="true"] .nbdev-lab-controls {
    opacity: 1;
}
.nbdev-lab-stage-wrap[data-highlighting="true"][data-constrained="false"]:not(:hover):not(:focus-within) .nbdev-lab-controls {
    opacity: 0;
    pointer-events: none;
}
:root[data-nb-appearance="dark"] .nbdev-lab-controls {
    border-color: var(--divider, rgba(255, 255, 255, 0.16));
    background: color-mix(in srgb, var(--bg-panel, #222326) 90%, transparent);
    color: var(--text-main, #eceae4);
}
.nbdev-lab-preset-group {
    display: inline-flex;
    align-items: center;
    gap: 1px;
    flex: none;
}
.nbdev-lab-ctrl-sep {
    width: 1px;
    height: 12px;
    margin: 0 2px;
    background: var(--divider, rgba(120, 114, 102, 0.25));
    flex: none;
}
:root[data-nb-appearance="dark"] .nbdev-lab-ctrl-sep {
    background: var(--divider, rgba(255, 255, 255, 0.16));
}
.nbdev-lab-dim-label {
    padding: 0 4px;
    font-variant-numeric: tabular-nums;
    font-size: 11px;
    color: var(--text-muted, #6f6a60);
    white-space: nowrap;
    flex: none;
}
:root[data-nb-appearance="dark"] .nbdev-lab-dim-label {
    color: var(--text-muted, #a6a198);
}
.nbdev-lab-ctrl-select {
    max-width: 128px;
    min-width: 0;
    height: 22px;
    padding: 0 6px;
    border-radius: 999px;
    border: 1px solid var(--divider, rgba(120, 114, 102, 0.25));
    background: transparent;
    color: inherit;
    font: inherit;
    cursor: pointer;
    flex: 0 1 auto;
}
.nbdev-lab-ctrl-btn,
.nbdev-lab-ctrl-link {
    display: inline-flex;
    align-items: center;
    gap: 2px;
    height: 22px;
    padding: 0 6px;
    border: 0;
    border-radius: 999px;
    background: transparent;
    color: inherit;
    font: inherit;
    text-decoration: none;
    cursor: pointer;
    white-space: nowrap;
    flex: none;
}
.nbdev-lab-ctrl-btn[aria-pressed="true"] {
    background: var(--accent-bg, rgba(43, 95, 126, 0.14));
    color: var(--accent-text, var(--accent-main, #235370));
    font-weight: 500;
}
:root[data-nb-appearance="dark"] .nbdev-lab-ctrl-btn[aria-pressed="true"] {
    background: var(--accent-bg, rgba(109, 164, 196, 0.22));
    color: var(--accent-text, #85bad8);
}
.nbdev-lab-ctrl-btn:hover,
.nbdev-lab-ctrl-link:hover {
    background: var(--bg-hover, rgba(120, 114, 102, 0.14));
}
:root[data-nb-appearance="dark"] .nbdev-lab-ctrl-btn:hover,
:root[data-nb-appearance="dark"] .nbdev-lab-ctrl-link:hover {
    background: var(--bg-hover, rgba(255, 255, 255, 0.12));
}
/* 半栏与窄容器密度分层：单行不换行、不压盖右侧动作按钮。 */
.nbdev-lab-stage-wrap[data-toolbar-wide="false"] .nbdev-lab-open-long {
    display: none;
}
.nbdev-lab-stage-wrap[data-toolbar-density="compact"] .nbdev-lab-controls {
    gap: 1px;
    padding: 0 5px;
    font-size: 11px;
}
.nbdev-lab-stage-wrap[data-toolbar-density="compact"] .nbdev-lab-ctrl-btn,
.nbdev-lab-stage-wrap[data-toolbar-density="compact"] .nbdev-lab-ctrl-link {
    padding: 0 5px;
}
.nbdev-lab-stage-wrap[data-toolbar-density="compact"] .nbdev-lab-dim-label {
    padding: 0 3px;
    font-size: 10.5px;
}
.nbdev-lab-stage-wrap[data-toolbar-density="compact"] .nbdev-lab-ctrl-select {
    max-width: 92px;
}
.nbdev-lab-stage-wrap[data-toolbar-density="tight"] .nbdev-lab-controls {
    gap: 1px;
    padding: 0 4px;
    font-size: 11px;
}
.nbdev-lab-stage-wrap[data-toolbar-density="tight"] .nbdev-lab-ctrl-btn,
.nbdev-lab-stage-wrap[data-toolbar-density="tight"] .nbdev-lab-ctrl-link {
    padding: 0 4px;
}
.nbdev-lab-stage-wrap[data-toolbar-density="tight"] [data-nbdev-lab-preset-secondary="true"]:not([aria-pressed="true"]) {
    display: none;
}
.nbdev-lab-stage-wrap[data-toolbar-density="tight"] .nbdev-lab-open-long,
.nbdev-lab-stage-wrap[data-toolbar-density="tight"] .nbdev-lab-open-short {
    display: none;
}
.nbdev-lab-stage-wrap[data-toolbar-density="tight"] .nbdev-lab-dim-label {
    display: none;
}
.nbdev-lab-stage-wrap[data-toolbar-density="tight"] .nbdev-lab-ctrl-select {
    max-width: 72px;
}
.nbdev-lab-annotate-shield {
    position: absolute;
    inset: 0;
    z-index: 15;
    pointer-events: none;
    background: transparent;
}
.nbdev-lab-annotate-shield[data-active="true"] {
    pointer-events: auto;
    cursor: crosshair;
}
.nbdev-lab-status-card {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    justify-content: center;
    gap: 8px;
    min-height: 200px;
    padding: 20px 22px;
    color: var(--text-main, #1d1b17);
    font-size: 13px;
    line-height: 1.55;
}
:root[data-nb-appearance="dark"] .nbdev-lab-status-card {
    color: var(--text-main, #eceae4);
}
.nbdev-lab-status-title {
    margin: 0;
    font-size: 13.5px;
    font-weight: 600;
}
.nbdev-lab-status-desc {
    margin: 0;
    color: var(--text-secondary, #5c574e);
    font-size: 12.5px;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
}
:root[data-nb-appearance="dark"] .nbdev-lab-status-desc {
    color: var(--text-secondary, #a29d93);
}
.nbdev-lab-status-code {
    margin: 0;
    padding: 6px 10px;
    border-radius: 6px;
    background: rgba(120, 114, 102, 0.1);
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 12px;
    user-select: all;
}
.nbdev-lab-status-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin-top: 2px;
}
.nbdev-lab-action-btn {
    height: 28px;
    padding: 0 12px;
    border-radius: 6px;
    border: 1px solid rgba(120, 114, 102, 0.32);
    background: transparent;
    color: inherit;
    font-family: inherit;
    font-size: 12.5px;
    font-weight: 500;
    line-height: 1;
    cursor: pointer;
}
.nbdev-lab-action-btn:hover {
    background: rgba(120, 114, 102, 0.12);
}
.nbdev-lab-action-btn--primary {
    border-color: transparent;
    background: var(--accent-main, #1d5fd1);
    color: #fff;
}
.nbdev-lab-action-btn--primary:hover {
    filter: brightness(1.08);
}
.nbdev-lab-skeleton {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 8px;
    min-height: 200px;
    padding: 24px;
    color: var(--text-muted, #6f6a60);
    font-size: 12.5px;
}
:root[data-nb-appearance="dark"] .nbdev-lab-skeleton {
    color: var(--text-muted, #9a958b);
}
.nbdev-lab-pulse {
    width: 28px;
    height: 28px;
    border-radius: 999px;
    border: 2px solid rgba(120, 114, 102, 0.22);
    border-top-color: var(--accent-main, #1d5fd1);
    animation: nbdev-lab-spin 0.9s linear infinite;
}
.nbdev-lab-poster-wrap {
    position: relative;
    width: 100%;
    background: var(--bg-panel, #faf9f6);
}
:root[data-nb-appearance="dark"] .nbdev-lab-poster-wrap {
    background: var(--bg-panel, #222326);
}
.nbdev-lab-poster-img {
    display: block;
    width: 100%;
    height: auto;
}
.nbdev-lab-poster-badge {
    position: absolute;
    top: 8px;
    right: 8px;
    z-index: 14;
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    max-width: calc(100% - 16px);
    padding: 4px 9px;
    border-radius: 999px;
    border: 1px solid rgba(120, 114, 102, 0.24);
    background: rgba(255, 255, 255, 0.9);
    backdrop-filter: blur(10px);
    -webkit-backdrop-filter: blur(10px);
    color: #4d4942;
    font-size: 11.5px;
    line-height: 1.4;
}
:root[data-nb-appearance="dark"] .nbdev-lab-poster-badge {
    border-color: rgba(255, 255, 255, 0.16);
    background: rgba(34, 35, 38, 0.9);
    color: #c2bab0;
}
.nbdev-lab-poster-wake {
    height: 22px;
    padding: 0 8px;
    border-radius: 999px;
    border: 1px solid rgba(43, 95, 126, 0.34);
    background: rgba(43, 95, 126, 0.1);
    color: #235370;
    font: inherit;
    font-weight: 500;
    cursor: pointer;
}
.nbdev-lab-poster-wake:hover {
    background: rgba(43, 95, 126, 0.18);
}
:root[data-nb-appearance="dark"] .nbdev-lab-poster-wake {
    border-color: rgba(109, 164, 196, 0.4);
    background: rgba(109, 164, 196, 0.18);
    color: #85bad8;
}
@keyframes nbdev-lab-spin {
    to { transform: rotate(360deg); }
}
@media (prefers-reduced-motion: reduce) {
    .nbdev-lab-pulse { animation: none; }
}
`;

function injectLabStyle(): void {
    if (document.querySelector(`style[${LAB_STYLE_ATTR}]`)) return;
    const style = document.createElement("style");
    style.setAttribute(LAB_STYLE_ATTR, "true");
    style.textContent = LAB_STYLE;
    (document.head ?? document.documentElement).append(style);
}

function parsePositiveInt(raw: string | number | null | undefined): number | null {
    if (typeof raw === "number") return Number.isFinite(raw) && raw > 0 ? Math.round(raw) : null;
    if (typeof raw !== "string") return null;
    const trimmed = raw.trim();
    if (!/^\d+$/u.test(trimmed)) return null;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function normalizeFixedHeight(raw: string | number | null | undefined): string | null {
    if (raw === null || raw === undefined) return null;
    if (typeof raw === "number") return Number.isFinite(raw) && raw > 0 ? `${Math.round(raw)}px` : null;
    const trimmed = raw.trim();
    if (trimmed === "" || trimmed.toLowerCase() === "auto") return null;
    if (/^\d+(?:\.\d+)?$/u.test(trimmed)) return `${trimmed}px`;
    return trimmed;
}

function parsePxNumber(raw: string | null | undefined): number | null {
    if (!raw) return null;
    const match = /^(\d+(?:\.\d+)?)px$/iu.exec(raw.trim());
    if (!match) return null;
    const parsed = Number(match[1]);
    return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed) : null;
}

function readConfigFromElement(el: HTMLElement): InstanceConfig {
    const component = (el.getAttribute("data-nbdev-lab") ?? "").trim();
    const scene = (el.getAttribute("data-scene") ?? "").trim();
    const rawCheckout = el.getAttribute("data-checkout")?.trim() ?? "";
    const vp = (el.getAttribute("data-vp") ?? "free").trim() || "free";
    const theme = (el.getAttribute("data-theme") ?? "nbook").trim() || "nbook";
    const cw = (el.getAttribute("data-cw") ?? "auto").trim() || "auto";
    const backdrop = (el.getAttribute("data-backdrop") ?? "panel").trim() || "panel";
    const explicitWidth = parsePositiveInt(el.getAttribute("data-width"));
    const fixedHeight = normalizeFixedHeight(el.getAttribute("data-height"));
    const explicitMinHeight = parsePositiveInt(el.getAttribute("data-min-height"));
    const controls = el.getAttribute("data-controls")?.trim() === "none" ? "none" : "auto";
    const rawPoster = el.getAttribute("data-poster")?.trim() ?? "";
    return {
        component,
        scene,
        checkout: rawCheckout === "" ? null : rawCheckout,
        vp,
        theme,
        cw,
        backdrop,
        explicitWidth,
        fixedHeight,
        explicitMinHeight,
        controls,
        poster: rawPoster === "" ? null : rawPoster,
    };
}

function configFromOptions(options: LabEmbedOptions): InstanceConfig {
    const rawPoster = options.poster?.trim() ?? "";
    return {
        component: options.component.trim(),
        scene: (options.scene ?? "").trim(),
        checkout: options.checkout && options.checkout.trim() !== "" ? options.checkout.trim() : null,
        vp: (options.vp ?? "free").trim() || "free",
        theme: (options.theme ?? "nbook").trim() || "nbook",
        cw: (options.cw ?? "auto").trim() || "auto",
        backdrop: (options.backdrop ?? "panel").trim() || "panel",
        explicitWidth: parsePositiveInt(options.width),
        fixedHeight: normalizeFixedHeight(options.height),
        explicitMinHeight: parsePositiveInt(options.minHeight),
        controls: options.controls === "none" ? "none" : "auto",
        poster: rawPoster === "" ? null : rawPoster,
    };
}

function isLoopbackHttpUrl(raw: string): boolean {
    try {
        const u = new URL(raw);
        return u.protocol === "http:" && (u.hostname === "127.0.0.1" || u.hostname === "localhost");
    } catch {
        return false;
    }
}

export function createLabEmbedController(controllerOptions: LabEmbedControllerOptions): LabEmbedController {
    let seq = 0;
    const scopeId = Math.random().toString(36).slice(2, 8);
    let annotateMode = false;
    const instances = new Map<string, LabInstance>();
    const byRequestId = new Map<string, LabInstance>();
    const byElement = new WeakMap<HTMLElement, LabInstance>();

    // 懒挂载并发队列：首个 iframe 先单独完成 Vite 冷启动预热，之后再并发 2 路。
    const initQueue: LabInstance[] = [];
    let activeInits = 0;
    let warmedUp = false;
    let observer: IntersectionObserver | null = null;

    function effectiveCw(config: InstanceConfig): string {
        return config.cw === "auto" ? controllerOptions.getTheme() : config.cw;
    }

    function minHeightFor(instance: LabInstance): number {
        if (instance.config.explicitMinHeight !== null) return instance.config.explicitMinHeight;
        return instance.displayMode === "fill" ? DEFAULT_FILL_MIN_HEIGHT : DEFAULT_TIGHT_MIN_HEIGHT;
    }

    function isLandscapeCanvas(instance: LabInstance): boolean {
        if (instance.displayMode === "fill") return true;
        if (instance.config.fixedHeight !== null) return true;
        if ((instance.config.explicitMinHeight ?? 0) >= LANDSCAPE_CANVAS_HEIGHT_THRESHOLD) return true;
        return instance.lastAutoHeight >= LANDSCAPE_CANVAS_HEIGHT_THRESHOLD;
    }

    function effectiveTargetHeight(instance: LabInstance): number | null {
        return instance.customHeight ?? instance.presetHeight;
    }

    function effectiveLogicalHeight(instance: LabInstance): number {
        if (instance.overlayHeightOverride !== null) return instance.overlayHeightOverride;
        const explicit = effectiveTargetHeight(instance);
        if (explicit !== null) return explicit;
        const fixedPx = parsePxNumber(instance.config.fixedHeight);
        if (fixedPx !== null) return fixedPx;
        const iframeStylePx = parsePxNumber(instance.iframe?.style.height);
        if (iframeStylePx !== null) return iframeStylePx;
        if (instance.iframe) {
            const rectH = instance.iframe.getBoundingClientRect().height;
            if (rectH > 0) {
                const safeScale = instance.currentScale > 0 ? instance.currentScale : 1;
                return Math.round(rectH / safeScale);
            }
        }
        return instance.lastAutoHeight || minHeightFor(instance);
    }

    function effectiveVpParam(instance: LabInstance, opts: {forFullscreen?: boolean} = {}): string {
        if (opts.forFullscreen) {
            // 进入全屏舞台时若当前已是宽横屏预设（1440 / 1280），沿用宽度并放开高度铺满全屏；
            // 窄预设或自适应一律放开为 free，确保全屏不会退化成窄框。
            if (instance.customWidth !== null && instance.customWidth >= 1280) {
                return `${instance.customWidth}x0`;
            }
            return "free";
        }
        const targetH = effectiveTargetHeight(instance);
        if (instance.customWidth === null && targetH === null) {
            return instance.config.vp && instance.config.vp !== "free" ? instance.config.vp : "free";
        }
        const w = instance.customWidth ?? 0;
        const h = targetH ?? 0;
        return w === 0 && h === 0 ? "free" : `${w}x${h}`;
    }

    function measureStageWidth(instance: LabInstance): number {
        const rectW = instance.stageWrap.getBoundingClientRect().width;
        return Math.round(rectW || instance.stageWrap.clientWidth || 0);
    }

    function updateCanvasChrome(instance: LabInstance): void {
        const constrained = instance.customWidth !== null;
        const stageW = measureStageWidth(instance);
        const containerInnerW = stageW > 0 ? Math.max(MIN_CANVAS_WIDTH, stageW - CONSTRAINED_CHROME_INSET_X) : 0;
        const logicalH = effectiveLogicalHeight(instance);
        const layout = computeCanvasFitLayout({
            logicalWidth: instance.customWidth,
            logicalHeight: logicalH,
            containerInnerWidth: containerInnerW,
        });

        const prevScale = instance.currentScale;
        instance.currentScale = layout.scale;
        instance.stageWrap.setAttribute("data-constrained", constrained ? "true" : "false");
        instance.stageWrap.setAttribute("data-scaled", layout.scaled ? "true" : "false");
        instance.stageWrap.setAttribute("data-toolbar-density", classifyToolbarDensity(stageW));
        instance.stageWrap.setAttribute("data-toolbar-wide", stageW <= 0 || stageW >= 820 ? "true" : "false");

        if (layout.scaled && layout.visualWidth !== null) {
            // 受限态外壳为 content-box：width 直接等于内容区视觉宽，1px 边框向外扩，不吞掉 iframe 逻辑宽。
            instance.canvasShell.style.width = `${layout.visualWidth}px`;
            instance.bodyWrap.style.width = `${layout.visualWidth}px`;
            instance.bodyWrap.style.height = `${layout.visualHeight}px`;
            // 缩放后视觉高度小于原始 fixedHeight 时放开 stageWrap 的最小高度，避免底部出现大片空托盘。
            instance.stageWrap.style.minHeight = "";
            if (instance.iframe) {
                instance.iframe.style.width = `${layout.logicalWidth}px`;
                instance.iframe.style.height = `${layout.logicalHeight}px`;
                instance.iframe.style.transform = `scale(${layout.scale})`;
                instance.iframe.style.transformOrigin = "0 0";
            }
        } else {
            instance.canvasShell.style.width = constrained ? `${instance.customWidth}px` : "100%";
            instance.bodyWrap.style.width = "";
            instance.bodyWrap.style.height = "";
            instance.stageWrap.style.minHeight = instance.config.fixedHeight ?? `${minHeightFor(instance)}px`;
            if (instance.iframe) {
                instance.iframe.style.width = "100%";
                instance.iframe.style.transform = "";
                instance.iframe.style.transformOrigin = "";
                const targetH = instance.overlayHeightOverride ?? effectiveTargetHeight(instance);
                if (targetH !== null) {
                    instance.iframe.style.height = `${targetH}px`;
                }
            }
        }

        const showHandles = Boolean(instance.iframe && instance.iframe.isConnected) && !annotateMode;
        for (const handle of instance.handles) {
            handle.hidden = !showHandles;
        }

        const shellRect = instance.canvasShell.getBoundingClientRect();
        const displayW = instance.customWidth ?? Math.round(shellRect.width || stageW || 0);
        const displayH = logicalH;

        if (instance.dimsLabel) {
            const label = formatCanvasDimsLabel(displayW, displayH, layout.scale);
            instance.dimsLabel.textContent = label;
            instance.dimsLabel.title = layout.scaled ? `逻辑尺寸 ${displayW}×${displayH}，当前等比缩放 ${layout.scalePercent}% 适配容器` : `${displayW}×${displayH}`;
            instance.dimsLabel.hidden = label === "";
        }
        if (instance.sizeBubble) {
            instance.sizeBubble.textContent = formatCanvasSizeBubble(displayW, displayH, layout.scale);
            instance.sizeBubble.hidden = !instance.draggingResize;
        }
        for (const [presetId, btn] of instance.presetButtons) {
            btn.setAttribute("aria-pressed", instance.activePreset === presetId ? "true" : "false");
        }
        if (instance.resetBtn) {
            instance.resetBtn.hidden = instance.customWidth === null && instance.customHeight === null && instance.presetHeight === null;
        }
        if (instance.activeHighlight && instance.ready && instance.iframe?.contentWindow && Math.abs(prevScale - layout.scale) > 0.001) {
            instance.iframe.contentWindow.postMessage({
                type: "nb-lab:highlight",
                embedId: instance.embedId,
                selector: instance.activeHighlight.selector,
                label: instance.activeHighlight.label,
                pinned: instance.activeHighlight.pinned,
                scrollIntoView: false,
                scale: layout.scale,
            }, "*");
        }
    }

    function notifyIframeViewport(instance: LabInstance): void {
        if (!instance.iframe?.contentWindow) return;
        const w = instance.customWidth ?? 0;
        const h = effectiveTargetHeight(instance) ?? 0;
        const vp = w === 0 && h === 0 ? "free" : `${w}x${h}`;
        instance.iframe.contentWindow.postMessage({
            type: "nb-lab:set-state",
            embedId: instance.embedId,
            vp,
        }, "*");
        if (instance.activeHighlight && instance.ready) {
            instance.iframe.contentWindow.postMessage({
                type: "nb-lab:highlight",
                embedId: instance.embedId,
                selector: instance.activeHighlight.selector,
                label: instance.activeHighlight.label,
                pinned: instance.activeHighlight.pinned,
                scrollIntoView: false,
                scale: instance.currentScale,
            }, "*");
        }
    }

    function applyCanvasPreset(instance: LabInstance, preset: NamedCanvasWidthPreset): void {
        const spec = CANVAS_WIDTH_PRESETS.find((item) => item.id === preset);
        if (!spec) return;
        instance.activePreset = preset;
        instance.customWidth = spec.width;
        instance.overlayHeightOverride = null;
        if (spec.landscapeHeight !== null && instance.customHeight === null && isLandscapeCanvas(instance)) {
            instance.presetHeight = spec.landscapeHeight;
        } else {
            instance.presetHeight = null;
            if (instance.iframe && instance.customHeight === null) {
                const restored = instance.config.fixedHeight ?? `${Math.min(MAX_EMBED_HEIGHT, Math.max(minHeightFor(instance), instance.lastAutoHeight))}px`;
                instance.iframe.style.height = restored;
            }
        }
        updateCanvasChrome(instance);
        notifyIframeViewport(instance);
        updateSceneControls(instance);
    }

    function resetCanvasSize(instance: LabInstance): void {
        instance.activePreset = "auto";
        instance.customWidth = null;
        instance.customHeight = null;
        instance.presetHeight = null;
        instance.overlayHeightOverride = null;
        if (instance.iframe) {
            if (instance.config.fixedHeight) {
                instance.iframe.style.height = instance.config.fixedHeight;
            } else {
                const restored = Math.min(MAX_EMBED_HEIGHT, Math.max(minHeightFor(instance), instance.lastAutoHeight));
                instance.iframe.style.height = `${restored}px`;
            }
        }
        updateCanvasChrome(instance);
        notifyIframeViewport(instance);
        updateSceneControls(instance);
    }

    function startResizeDrag(instance: LabInstance, axis: ResizeAxis, downEvent: MouseEvent): void {
        if (downEvent.button !== 0 || instance.destroyed || !instance.iframe) return;
        downEvent.preventDefault();
        downEvent.stopPropagation();

        instance.cleanupDrag?.();
        const shellRect = instance.canvasShell.getBoundingClientRect();
        const stageRect = instance.stageWrap.getBoundingClientRect();
        const startX = downEvent.clientX;
        const startY = downEvent.clientY;
        const startScale = instance.currentScale > 0 ? instance.currentScale : 1;
        const startWidth = instance.customWidth ?? Math.max(MIN_CANVAS_WIDTH, Math.round(shellRect.width || stageRect.width || 800));
        const startHeight = Math.max(MIN_CANVAS_HEIGHT, effectiveLogicalHeight(instance));
        const maxUnscaledWidth = Math.max(MIN_CANVAS_WIDTH, Math.round((stageRect.width || startWidth) - 28));
        const maxDragWidth = startScale < 0.995 ? MAX_CANVAS_WIDTH : Math.min(MAX_CANVAS_WIDTH, maxUnscaledWidth);

        instance.draggingResize = true;
        instance.canvasShell.setAttribute("data-resizing", "true");
        instance.iframe.style.pointerEvents = "none";
        const prevUserSelect = document.body.style.userSelect;
        document.body.style.userSelect = "none";
        updateCanvasChrome(instance);

        const onMove = (moveEvent: MouseEvent) => {
            if (instance.destroyed) return;
            const dx = moveEvent.clientX - startX;
            const dy = moveEvent.clientY - startY;
            if (axis === "e" || axis === "se") {
                // 画布水平居中：右缘移动 dx，总宽变化 2 * dx / startScale，使视觉右缘严格跟手。
                const rawWidth = startWidth + (dx * 2) / startScale;
                const clampedWidth = Math.min(maxDragWidth, clampCanvasWidth(rawWidth));
                instance.customWidth = clampedWidth;
                instance.activePreset = matchCanvasWidthPreset(clampedWidth);
            }
            if (axis === "s" || axis === "se") {
                const rawHeight = startHeight + dy / startScale;
                instance.presetHeight = null;
                instance.overlayHeightOverride = null;
                instance.customHeight = Math.min(MAX_EMBED_HEIGHT, Math.max(MIN_CANVAS_HEIGHT, Math.round(rawHeight)));
            }
            updateCanvasChrome(instance);
        };

        const finish = () => {
            if (!instance.draggingResize) return;
            instance.draggingResize = false;
            instance.canvasShell.removeAttribute("data-resizing");
            if (instance.iframe) instance.iframe.style.pointerEvents = "";
            document.body.style.userSelect = prevUserSelect;
            window.removeEventListener("mousemove", onMove);
            window.removeEventListener("mouseup", finish);
            window.removeEventListener("blur", finish);
            instance.cleanupDrag = null;
            updateCanvasChrome(instance);
            notifyIframeViewport(instance);
            updateSceneControls(instance);
        };

        instance.cleanupDrag = finish;
        window.addEventListener("mousemove", onMove);
        window.addEventListener("mouseup", finish);
        window.addEventListener("blur", finish);
    }

    function buildLabUrl(instance: LabInstance, embed: boolean, opts: {forFullscreen?: boolean} = {}): string {
        const base = (instance.baseUrl ?? "").replace(/\/+$/u, "");
        const params = new URLSearchParams();
        if (embed) params.set("embed", "1");
        params.set("c", instance.config.component);
        const scene = instance.currentScene || instance.config.scene;
        if (scene) params.set("s", scene);
        const vp = effectiveVpParam(instance, opts);
        if (vp && vp !== "free") params.set("vp", vp);
        if (instance.config.theme) params.set("theme", instance.config.theme);
        params.set("cw", effectiveCw(instance.config));
        if (embed) {
            if (instance.config.backdrop) params.set("bg", instance.config.backdrop);
            params.set("embedId", instance.embedId);
        }
        return `${base}/lab?${params.toString()}`;
    }

    function releaseInitSlot(instance: LabInstance): void {
        if (!instance.initializing) return;
        instance.initializing = false;
        activeInits = Math.max(0, activeInits - 1);
        drainQueue();
    }

    function drainQueue(): void {
        const limit = warmedUp ? MAX_CONCURRENT_INIT : 1;
        while (activeInits < limit && initQueue.length > 0) {
            const next = initQueue.shift()!;
            next.queued = false;
            if (next.destroyed || next.initialized) continue;
            startInstance(next);
        }
    }

    function enqueueInit(instance: LabInstance): void {
        if (instance.destroyed || instance.initialized || instance.queued) return;
        instance.queued = true;
        initQueue.push(instance);
        drainQueue();
    }

    function renderSkeleton(instance: LabInstance, text: string): void {
        const wrap = document.createElement("div");
        wrap.className = "nbdev-lab-skeleton";
        wrap.setAttribute("role", "status");
        const pulse = document.createElement("div");
        pulse.className = "nbdev-lab-pulse";
        pulse.setAttribute("aria-hidden", "true");
        const label = document.createElement("span");
        label.textContent = text;
        wrap.append(pulse, label);
        instance.bodyWrap.replaceChildren(wrap);
    }

    function renderStatusCard(
        instance: LabInstance,
        title: string,
        description: string,
        opts: {codeText?: string; actions?: Array<{label: string; primary?: boolean; onClick: () => void}>} = {},
    ): void {
        const card = document.createElement("div");
        card.className = "nbdev-lab-status-card";
        card.setAttribute("role", "status");
        const heading = document.createElement("p");
        heading.className = "nbdev-lab-status-title";
        heading.textContent = title;
        const desc = document.createElement("p");
        desc.className = "nbdev-lab-status-desc";
        desc.textContent = description;
        card.append(heading, desc);
        if (opts.codeText) {
            const code = document.createElement("code");
            code.className = "nbdev-lab-status-code";
            code.textContent = opts.codeText;
            card.append(code);
        }
        if (opts.actions && opts.actions.length > 0) {
            const row = document.createElement("div");
            row.className = "nbdev-lab-status-actions";
            for (const act of opts.actions) {
                const btn = document.createElement("button");
                btn.type = "button";
                btn.className = act.primary ? "nbdev-lab-action-btn nbdev-lab-action-btn--primary" : "nbdev-lab-action-btn";
                btn.textContent = act.label;
                btn.addEventListener("click", act.onClick);
                row.append(btn);
            }
            card.append(row);
        }
        instance.bodyWrap.replaceChildren(card);
    }

    function resolvePosterUrl(instance: LabInstance): string {
        const rel = instance.config.poster ?? posterRelPathForLabEmbed({
            component: instance.config.component,
            scene: instance.config.scene,
            checkout: instance.config.checkout,
            vp: instance.config.vp,
            theme: instance.config.theme,
            cw: instance.config.cw,
            backdrop: instance.config.backdrop,
        });
        try {
            return new URL(rel, document.baseURI).href;
        } catch {
            return rel;
        }
    }

    function canWakeMainFormalComponent(instance: LabInstance, missingCheckoutKey: string): boolean {
        if (isDraftComponentName(instance.config.component)) return false;
        const key = (missingCheckoutKey || instance.config.checkout || "").trim();
        return key !== "" && key !== "main";
    }

    function wakeOnMain(instance: LabInstance): void {
        if (instance.destroyed) return;
        instance.config = {...instance.config, checkout: "main"};
        if (instance.controlsBar) instance.controlsBar.hidden = false;
        requestEnsure(instance, {retry: true});
    }

    function renderArchivePoster(instance: LabInstance, posterUrl: string, missingCheckoutKey: string): void {
        if (instance.destroyed) return;
        instance.iframe = null;
        instance.ready = false;
        if (instance.controlsBar) instance.controlsBar.hidden = true;

        const wrap = document.createElement("div");
        wrap.className = "nbdev-lab-poster-wrap";
        wrap.setAttribute("data-nbdev-lab-poster", "true");

        const img = document.createElement("img");
        img.className = "nbdev-lab-poster-img";
        img.src = posterUrl;
        img.alt = `${instance.config.component}${instance.currentScene ? ` (${instance.currentScene})` : ""} 已归档快照`;
        wrap.append(img);

        const badge = document.createElement("div");
        badge.className = "nbdev-lab-poster-badge";
        badge.setAttribute("data-nbdev-skip", "");
        const text = document.createElement("span");
        text.textContent = "已归档快照 · 原分支已清理";
        badge.append(text);

        if (canWakeMainFormalComponent(instance, missingCheckoutKey)) {
            const wakeBtn = document.createElement("button");
            wakeBtn.type = "button";
            wakeBtn.className = "nbdev-lab-poster-wake";
            wakeBtn.setAttribute("data-nbdev-lab-wake-main", "true");
            wakeBtn.textContent = "在 main 唤醒现行真机组件";
            wakeBtn.addEventListener("click", () => wakeOnMain(instance));
            badge.append(wakeBtn);
        }

        wrap.append(badge);
        instance.bodyWrap.replaceChildren(wrap);
        updateCanvasChrome(instance);
    }

    function renderMissingCheckoutFallback(instance: LabInstance, message: LabStatusMessage): void {
        const missingKey = message.checkoutKey || instance.config.checkout || "";
        const posterUrl = resolvePosterUrl(instance);

        const showPlainMissingCard = () => {
            if (instance.destroyed) return;
            const actions: Array<{label: string; primary?: boolean; onClick: () => void}> = [];
            if (canWakeMainFormalComponent(instance, missingKey)) {
                actions.push({
                    label: "在 main 唤醒现行真机组件",
                    primary: true,
                    onClick: () => wakeOnMain(instance),
                });
            }
            renderStatusCard(
                instance,
                `找不到分支工作区「${missingKey}」`,
                message.message ?? "该开发分支可能已合入并清理，无法唤醒对应的 Lab 服务。",
                actions.length > 0 ? {actions} : {},
            );
        };

        // 显式声明 data-poster 时直接展示归档海报；否则探测同源 `_posters/<sha12>.webp` 是否存在。
        if (instance.config.poster) {
            renderArchivePoster(instance, posterUrl, missingKey);
            return;
        }
        if (typeof window.fetch === "function") {
            const token = ++instance.probeToken;
            void window.fetch(posterUrl, {method: "HEAD", cache: "no-store"})
                .then((res) => {
                    if (instance.destroyed || token !== instance.probeToken) return;
                    if (res.ok) renderArchivePoster(instance, posterUrl, missingKey);
                    else showPlainMissingCard();
                })
                .catch(() => {
                    if (instance.destroyed || token !== instance.probeToken) return;
                    showPlainMissingCard();
                });
            return;
        }
        showPlainMissingCard();
    }

    function requestEnsure(instance: LabInstance, opts: {forceLowMem?: boolean; retry?: boolean} = {}): void {
        if (instance.destroyed) return;
        const label = instance.config.checkout ? `「${instance.config.checkout}」` : "当前分支";
        renderSkeleton(instance, `正在唤醒 ${label} 真机画布…`);
        if (!controllerOptions.isInFrame()) {
            const fallbackBase = controllerOptions.getDevUrls()[0] ?? null;
            if (fallbackBase && isLoopbackHttpUrl(fallbackBase)) {
                mountIframe(instance, fallbackBase, instance.config.checkout ?? "main");
            } else {
                renderStatusCard(instance, "未连接到 nbdev 面板", "单独打开评审板时无法自动唤醒开发服务，请在 nbdev 面板内查看。");
                releaseInitSlot(instance);
            }
            return;
        }
        controllerOptions.postToHost({
            type: "nbdev:lab-ensure",
            requestId: instance.requestId,
            checkout: instance.config.checkout,
            ...(opts.forceLowMem ? {forceLowMem: true} : {}),
            ...(opts.retry ? {retry: true} : {}),
        });
    }

    function startInstance(instance: LabInstance): void {
        instance.initialized = true;
        instance.initializing = true;
        activeInits += 1;
        requestEnsure(instance);
    }

    function updateSceneControls(instance: LabInstance): void {
        if (!instance.controlsBar) return;
        if (instance.openLink && instance.baseUrl) {
            instance.openLink.href = buildLabUrl(instance, false);
            instance.openLink.hidden = false;
        }
        if (instance.sceneSelect) {
            if (instance.scenes.length > 1) {
                instance.sceneSelect.replaceChildren();
                for (const item of instance.scenes) {
                    const opt = document.createElement("option");
                    opt.value = item.id;
                    opt.textContent = item.label || item.id;
                    if (item.id === instance.currentScene) opt.selected = true;
                    instance.sceneSelect.append(opt);
                }
                instance.sceneSelect.hidden = false;
            } else {
                instance.sceneSelect.hidden = true;
            }
        }
    }

    function mountIframe(instance: LabInstance, baseUrl: string, checkoutKey: string): void {
        if (instance.destroyed) return;
        instance.baseUrl = baseUrl;
        instance.checkoutKey = checkoutKey;
        const src = buildLabUrl(instance, true);
        if (instance.iframe && instance.iframe.isConnected && instance.iframe.src === src) {
            updateSceneControls(instance);
            return;
        }
        instance.ready = false;
        clearInstanceProbe(instance);
        const iframe = document.createElement("iframe");
        iframe.className = "nbdev-lab-iframe";
        iframe.src = src;
        iframe.title = `${instance.config.component}${instance.currentScene ? ` (${instance.currentScene})` : ""} 真机画布`;
        iframe.setAttribute("referrerpolicy", "no-referrer");
        const initialTargetH = effectiveTargetHeight(instance);
        iframe.style.height = initialTargetH !== null
            ? `${initialTargetH}px`
            : (instance.config.fixedHeight ?? `${minHeightFor(instance)}px`);
        instance.iframe = iframe;
        instance.bodyWrap.replaceChildren(iframe);
        updateCanvasChrome(instance);
        updateSceneControls(instance);

        // 后台异步探测端口连通性：若服务端已报 ready，但浏览器本机无法连上（常见于 SSH 远程访问未转发该端口），提示完整转发命令。
        const token = ++instance.probeToken;
        if (typeof window.fetch === "function") {
            const probeUrl = `${baseUrl.replace(/\/+$/u, "")}/`;
            void window.fetch(probeUrl, {mode: "no-cors", cache: "no-store"}).catch(() => {
                if (instance.destroyed || token !== instance.probeToken || instance.ready) return;
                let port = "4217";
                try {
                    port = new URL(baseUrl).port || "4217";
                } catch {
                    // ignore
                }
                const cmd = `ssh -L ${port}:127.0.0.1:${port} <远程主机>`;
                renderStatusCard(
                    instance,
                    `本机无法连接开发服务端口 :${port}`,
                    "服务端报告开发服务已就绪，但当前浏览器无法直连该回环端口。若你正通过 SSH 远程访问面板，请补充端口转发后重试：",
                    {
                        codeText: cmd,
                        actions: [{
                            label: "重新连接",
                            primary: true,
                            onClick: () => mountIframe(instance, baseUrl, checkoutKey),
                        }],
                    },
                );
                releaseInitSlot(instance);
            });
        }
    }

    function buildControlsBar(instance: LabInstance): HTMLElement {
        const bar = document.createElement("div");
        bar.className = "nbdev-lab-controls";
        bar.setAttribute("data-nbdev-lab-controls", "true");
        bar.setAttribute("data-nbdev-skip", "");

        const presetGroup = document.createElement("div");
        presetGroup.className = "nbdev-lab-preset-group";
        presetGroup.setAttribute("role", "group");
        presetGroup.setAttribute("aria-label", "画布宽度预设");
        for (const spec of CANVAS_WIDTH_PRESETS) {
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = "nbdev-lab-ctrl-btn";
            btn.textContent = spec.label;
            btn.title = spec.title;
            btn.setAttribute("data-nbdev-lab-preset", spec.id);
            if (spec.secondaryOnTight) btn.setAttribute("data-nbdev-lab-preset-secondary", "true");
            btn.setAttribute("aria-pressed", instance.activePreset === spec.id ? "true" : "false");
            btn.addEventListener("click", () => applyCanvasPreset(instance, spec.id));
            instance.presetButtons.set(spec.id, btn);
            presetGroup.append(btn);
        }

        const dimsLabel = document.createElement("span");
        dimsLabel.className = "nbdev-lab-dim-label";
        dimsLabel.setAttribute("data-nbdev-lab-dims", "true");
        dimsLabel.hidden = true;
        instance.dimsLabel = dimsLabel;

        const resetBtn = document.createElement("button");
        resetBtn.type = "button";
        resetBtn.className = "nbdev-lab-ctrl-btn";
        resetBtn.textContent = "复原";
        resetBtn.title = "恢复自适应画布尺寸";
        resetBtn.setAttribute("data-nbdev-lab-reset", "true");
        resetBtn.hidden = instance.customWidth === null && instance.customHeight === null;
        resetBtn.addEventListener("click", () => resetCanvasSize(instance));
        instance.resetBtn = resetBtn;

        const sep = document.createElement("span");
        sep.className = "nbdev-lab-ctrl-sep";
        sep.setAttribute("aria-hidden", "true");

        const sceneSelect = document.createElement("select");
        sceneSelect.className = "nbdev-lab-ctrl-select";
        sceneSelect.setAttribute("aria-label", "切换 Lab 场景");
        sceneSelect.hidden = true;
        sceneSelect.addEventListener("change", () => {
            const nextScene = sceneSelect.value;
            instance.currentScene = nextScene;
            clearInstanceProbe(instance);
            instance.el.setAttribute("data-scene", nextScene);
            instance.iframe?.contentWindow?.postMessage({
                type: "nb-lab:set-state",
                embedId: instance.embedId,
                scene: nextScene,
            }, "*");
            updateSceneControls(instance);
        });
        instance.sceneSelect = sceneSelect;

        const reloadBtn = document.createElement("button");
        reloadBtn.type = "button";
        reloadBtn.className = "nbdev-lab-ctrl-btn";
        reloadBtn.textContent = "重载";
        reloadBtn.title = "重载组件场景";
        reloadBtn.addEventListener("click", () => {
            clearInstanceProbe(instance);
            if (instance.iframe?.contentWindow && instance.ready) {
                instance.iframe.contentWindow.postMessage({
                    type: "nb-lab:reload",
                    embedId: instance.embedId,
                }, "*");
            } else {
                requestEnsure(instance, {retry: true});
            }
        });

        const fullscreenBtn = document.createElement("button");
        fullscreenBtn.type = "button";
        fullscreenBtn.className = "nbdev-lab-ctrl-btn";
        fullscreenBtn.textContent = "全屏";
        fullscreenBtn.title = "在全屏舞台中交互体验";
        fullscreenBtn.addEventListener("click", () => {
            if (!instance.baseUrl) return;
            controllerOptions.postToHost({
                type: "nbdev:lab-fullscreen",
                url: buildLabUrl(instance, true, {forFullscreen: true}),
                title: `${instance.config.component}${instance.currentScene ? ` · ${instance.currentScene}` : ""}`,
                openExternalUrl: buildLabUrl(instance, false),
                followTheme: instance.config.cw === "auto",
            });
        });

        const openLink = document.createElement("a");
        openLink.className = "nbdev-lab-ctrl-link";
        openLink.target = "_blank";
        openLink.rel = "noopener noreferrer";
        openLink.title = "在 Lab 打开";
        openLink.setAttribute("aria-label", "在 Lab 打开");
        const openPrefix = document.createElement("span");
        openPrefix.className = "nbdev-lab-open-long";
        openPrefix.textContent = "在 ";
        const openMid = document.createElement("span");
        openMid.className = "nbdev-lab-open-short";
        openMid.textContent = "Lab";
        const openSuffix = document.createElement("span");
        openSuffix.className = "nbdev-lab-open-long";
        openSuffix.textContent = " 打开";
        const openArrow = document.createElement("span");
        openArrow.setAttribute("aria-hidden", "true");
        openArrow.textContent = " ↗";
        openLink.append(openPrefix, openMid, openSuffix, openArrow);
        openLink.hidden = true;
        instance.openLink = openLink;

        bar.append(presetGroup, dimsLabel, resetBtn, sep, sceneSelect, reloadBtn, fullscreenBtn, openLink);
        return bar;
    }

    function createResizeHandle(instance: LabInstance, axis: ResizeAxis, label: string): HTMLElement {
        const handle = document.createElement("div");
        handle.className = `nbdev-lab-handle nbdev-lab-handle--${axis}`;
        handle.setAttribute("data-nbdev-lab-resize", axis);
        handle.setAttribute("data-nbdev-skip", "");
        handle.setAttribute("role", "separator");
        handle.setAttribute("aria-label", label);
        handle.title = `${label}（双击复原）`;
        handle.hidden = true;
        handle.addEventListener("mousedown", (event) => startResizeDrag(instance, axis, event));
        handle.addEventListener("dblclick", (event) => {
            event.preventDefault();
            resetCanvasSize(instance);
        });
        return handle;
    }

    function createInstance(el: HTMLElement, config: InstanceConfig): LabInstance {
        injectLabStyle();
        const existing = byElement.get(el);
        if (existing && !existing.destroyed) return existing;

        seq += 1;
        const embedId = `lab-emb-${scopeId}-${seq}`;
        const requestId = `lab-req-${scopeId}-${seq}`;
        const initDims = parseInitialCanvasDims(config.vp, config.explicitWidth);

        el.setAttribute("data-nbdev-lab-mounted", "true");
        el.setAttribute("data-nbdev-no-select", "");
        if (!el.getAttribute("data-nbdev-lab")) el.setAttribute("data-nbdev-lab", config.component);
        if (config.scene && !el.getAttribute("data-scene")) el.setAttribute("data-scene", config.scene);
        el.classList.add("nbdev-lab-host");

        const stageWrap = document.createElement("div");
        stageWrap.className = "nbdev-lab-stage-wrap";
        stageWrap.style.minHeight = config.fixedHeight ?? `${config.explicitMinHeight ?? DEFAULT_TIGHT_MIN_HEIGHT}px`;

        const canvasShell = document.createElement("div");
        canvasShell.className = "nbdev-lab-canvas-shell";
        canvasShell.setAttribute("data-nbdev-lab-canvas", "true");

        const bodyWrap = document.createElement("div");
        bodyWrap.className = "nbdev-lab-body";

        const sizeBubble = document.createElement("div");
        sizeBubble.className = "nbdev-lab-size-bubble";
        sizeBubble.setAttribute("data-nbdev-lab-size-bubble", "true");
        sizeBubble.setAttribute("data-nbdev-skip", "");
        sizeBubble.hidden = true;

        const shield = document.createElement("div");
        shield.className = "nbdev-lab-annotate-shield";
        shield.setAttribute("data-nbdev-lab-shield", "true");
        shield.setAttribute("data-active", annotateMode ? "true" : "false");

        const instance: LabInstance = {
            embedId,
            requestId,
            el,
            config,
            stageWrap,
            canvasShell,
            bodyWrap,
            sizeBubble,
            handles: [],
            controlsBar: null,
            presetButtons: new Map(),
            dimsLabel: null,
            resetBtn: null,
            sceneSelect: null,
            openLink: null,
            shield,
            iframe: null,
            baseUrl: null,
            checkoutKey: config.checkout ?? "",
            currentScene: config.scene,
            scenes: [],
            displayMode: "tight",
            activePreset: initDims.preset,
            customWidth: initDims.width,
            customHeight: initDims.height,
            presetHeight: null,
            overlayHeightOverride: null,
            currentScale: 1,
            lastAutoHeight: config.explicitMinHeight ?? DEFAULT_TIGHT_MIN_HEIGHT,
            draggingResize: false,
            cleanupDrag: null,
            resizeObserver: null,
            initialized: false,
            ready: false,
            queued: false,
            initializing: false,
            destroyed: false,
            probeToken: 0,
            probeActive: false,
            lastProbe: null,
            pendingProbe: null,
            probeFrame: null,
            activeHighlight: null,
        };

        const handleE = createResizeHandle(instance, "e", "拖拽调整画布宽度");
        const handleS = createResizeHandle(instance, "s", "拖拽调整画布高度");
        const handleSE = createResizeHandle(instance, "se", "拖拽调整画布宽与高");
        instance.handles = [handleE, handleS, handleSE];

        canvasShell.append(bodyWrap, handleE, handleS, handleSE, sizeBubble);
        stageWrap.append(canvasShell);
        if (config.controls !== "none") {
            instance.controlsBar = buildControlsBar(instance);
            stageWrap.append(instance.controlsBar);
        }
        stageWrap.append(shield);
        el.replaceChildren(stageWrap);

        if (typeof ResizeObserver === "function") {
            // 观察外层容器 stageWrap 而非 canvasShell：修改 canvasShell 缩放宽度时不会反向触发 ResizeObserver 循环。
            const ro = new ResizeObserver(() => {
                if (!instance.destroyed) updateCanvasChrome(instance);
            });
            ro.observe(stageWrap);
            instance.resizeObserver = ro;
        }

        renderSkeleton(instance, `等待载入 ${config.component}…`);
        updateCanvasChrome(instance);
        instances.set(embedId, instance);
        byRequestId.set(requestId, instance);
        byElement.set(el, instance);
        return instance;
    }

    function ensureObserver(): IntersectionObserver | null {
        if (observer !== null) return observer;
        if (typeof IntersectionObserver !== "function") return null;
        observer = new IntersectionObserver((entries) => {
            for (const entry of entries) {
                if (!entry.isIntersecting) continue;
                const inst = byElement.get(entry.target as HTMLElement);
                if (inst) {
                    observer?.unobserve(entry.target);
                    enqueueInit(inst);
                }
            }
        }, {rootMargin: "600px 0px"});
        return observer;
    }

    function observeOrInit(instance: LabInstance): void {
        const io = ensureObserver();
        if (io) {
            io.observe(instance.el);
        } else {
            enqueueInit(instance);
        }
    }

    function handleChildMessage(event: MessageEvent): void {
        const data = event.data as LabChildEvent | null;
        if (typeof data !== "object" || data === null || typeof data.type !== "string" || !data.type.startsWith("nb-lab:")) return;
        const embedId = typeof data.embedId === "string" ? data.embedId : "";
        const instance = instances.get(embedId);
        if (!instance || instance.destroyed) return;
        if (!instance.iframe || event.source !== instance.iframe.contentWindow) return;

        if (data.type === "nb-lab:ready") {
            instance.ready = true;
            instance.currentScene = data.scene;
            instance.scenes = Array.isArray(data.scenes) ? data.scenes : [];
            instance.displayMode = data.displayMode === "fill" ? "fill" : "tight";
            if (data.scene) instance.el.setAttribute("data-scene", data.scene);
            const autoH = Math.min(MAX_EMBED_HEIGHT, Math.max(minHeightFor(instance), Math.ceil(Number(data.height) || 0)));
            instance.lastAutoHeight = autoH;
            if (!instance.config.fixedHeight && effectiveTargetHeight(instance) === null && instance.iframe) {
                instance.iframe.style.height = `${autoH}px`;
            }
            updateCanvasChrome(instance);
            updateSceneControls(instance);
            warmedUp = true;
            releaseInitSlot(instance);
            controllerOptions.onCanvasReady?.();
            return;
        }

        if (data.type === "nb-lab:resize") {
            const required = Math.ceil(Number(data.requiredHeight) || Number(data.contentHeight) || 0);
            const nextAutoH = Math.min(MAX_EMBED_HEIGHT, Math.max(minHeightFor(instance), required));
            instance.lastAutoHeight = nextAutoH;
            const targetH = effectiveTargetHeight(instance);
            if (!instance.config.fixedHeight && instance.iframe) {
                if (targetH === null) {
                    instance.overlayHeightOverride = null;
                    instance.iframe.style.height = `${nextAutoH}px`;
                } else if (data.hasOpenOverlay && required > targetH) {
                    instance.overlayHeightOverride = Math.min(MAX_EMBED_HEIGHT, required);
                    instance.iframe.style.height = `${instance.overlayHeightOverride}px`;
                } else {
                    instance.overlayHeightOverride = null;
                    instance.iframe.style.height = `${targetH}px`;
                }
            } else if (instance.config.fixedHeight && instance.iframe) {
                const baseH = targetH ?? parsePxNumber(instance.config.fixedHeight);
                if (data.hasOpenOverlay && baseH !== null && required > baseH) {
                    instance.overlayHeightOverride = Math.min(MAX_EMBED_HEIGHT, required);
                    instance.iframe.style.height = `${instance.overlayHeightOverride}px`;
                } else if (instance.overlayHeightOverride !== null) {
                    instance.overlayHeightOverride = null;
                    instance.iframe.style.height = targetH !== null ? `${targetH}px` : instance.config.fixedHeight;
                }
            }
            updateCanvasChrome(instance);
            return;
        }

        if (data.type === "nb-lab:error") {
            clearInstanceProbe(instance);
            warmedUp = true;
            releaseInitSlot(instance);
            return;
        }

        if (data.type === "nb-lab:escape") {
            controllerOptions.onChildEscape?.();
            return;
        }

        if (data.type === "nb-lab:highlight-result") {
            controllerOptions.onHighlightResult?.({
                embedId,
                ...(typeof data.requestId === "string" ? {requestId: data.requestId} : {}),
                matchedCount: typeof data.matchedCount === "number" && Number.isFinite(data.matchedCount) ? data.matchedCount : 0,
            });
            return;
        }

        if (data.type === "nb-lab:probe-result") {
            // 退出标注、已清空探针（拖拽/移出/切场景/重载）后到达的迟到回包一律丢弃，防异步竞态回填。
            if (!annotateMode || !instance.probeActive) return;
            const raw = data.node as Partial<Record<keyof LabProbeNode, unknown>> | null;
            const rect = raw !== null && typeof raw === "object" ? (raw.rect as Partial<LabProbeNode["rect"]> | null | undefined) : null;
            if (
                raw !== null &&
                typeof raw === "object" &&
                rect !== null &&
                typeof rect === "object" &&
                typeof rect.left === "number" &&
                typeof rect.top === "number" &&
                typeof rect.width === "number" &&
                typeof rect.height === "number" &&
                Number.isFinite(rect.left) &&
                Number.isFinite(rect.top) &&
                Number.isFinite(rect.width) &&
                Number.isFinite(rect.height) &&
                rect.width > 0 &&
                rect.height > 0
            ) {
                instance.lastProbe = {
                    componentName: typeof raw.componentName === "string" ? raw.componentName : "",
                    ...(typeof raw.hostComponentName === "string" ? {hostComponentName: raw.hostComponentName} : {}),
                    selector: typeof raw.selector === "string" ? raw.selector : "",
                    tag: typeof raw.tag === "string" ? raw.tag : "",
                    ...(typeof raw.text === "string" ? {text: raw.text} : {}),
                    rect: {
                        left: rect.left,
                        top: rect.top,
                        width: rect.width,
                        height: rect.height,
                    },
                };
            } else {
                instance.lastProbe = null;
            }
            controllerOptions.onProbeChange?.(instance.el);
        }
    }

    window.addEventListener("message", handleChildMessage);

    function handleLabStatus(message: LabStatusMessage): void {
        const instance = byRequestId.get(message.requestId);
        if (!instance || instance.destroyed) return;

        if (message.status === "ready" && message.baseUrl && isLoopbackHttpUrl(message.baseUrl)) {
            mountIframe(instance, message.baseUrl, message.checkoutKey);
            return;
        }

        if (message.status === "starting") {
            const label = message.checkoutKey || instance.config.checkout || "当前分支";
            renderSkeleton(instance, `正在唤醒「${label}」真机画布…`);
            return;
        }

        if (message.status === "mem_low") {
            const gib = typeof message.availableMiB === "number" ? (message.availableMiB / 1024).toFixed(1) : "偏低";
            renderStatusCard(
                instance,
                "宿主机可用内存偏低，已暂缓自动拉起",
                message.message ?? `当前剩余可用内存约 ${gib} GiB。可先关闭占用较高的后台任务，或手动强制启动。`,
                {
                    actions: [{
                        label: "仍要启动",
                        primary: true,
                        onClick: () => requestEnsure(instance, {forceLowMem: true}),
                    }],
                },
            );
            releaseInitSlot(instance);
            return;
        }

        if (message.status === "missing_checkout") {
            renderMissingCheckoutFallback(instance, message);
            releaseInitSlot(instance);
            return;
        }

        renderStatusCard(
            instance,
            `无法唤醒「${message.checkoutKey || instance.config.checkout || "开发服务"}」`,
            message.message ?? "开发服务启动失败，请查看面板日志。",
            {
                actions: [{
                    label: "重试",
                    primary: true,
                    onClick: () => requestEnsure(instance, {retry: true}),
                }],
            },
        );
        releaseInitSlot(instance);
    }

    function setTheme(theme: "light" | "dark"): void {
        for (const instance of instances.values()) {
            if (instance.destroyed || instance.config.cw !== "auto") continue;
            instance.iframe?.contentWindow?.postMessage({
                type: "nb-lab:set-state",
                embedId: instance.embedId,
                cw: theme,
            }, "*");
            updateSceneControls(instance);
        }
    }

    function clearInstanceProbe(instance: LabInstance): void {
        instance.probeActive = false;
        instance.pendingProbe = null;
        if (instance.probeFrame !== null && typeof cancelAnimationFrame === "function") {
            cancelAnimationFrame(instance.probeFrame);
            instance.probeFrame = null;
        }
        instance.lastProbe = null;
    }

    function clearProbes(): void {
        for (const instance of instances.values()) {
            clearInstanceProbe(instance);
        }
    }

    function formatProbeExcerpt(instance: LabInstance, node: LabProbeNode): string {
        const comp = instance.config.component;
        const scene = instance.currentScene || instance.config.scene;
        const head = scene ? `Lab: ${comp}#${scene}` : `Lab: ${comp}`;
        const label = node.componentName || node.hostComponentName || node.tag || "element";
        const cleanText = (typeof node.text === "string" ? node.text : "").replace(/\s+/gu, " ").trim();
        const textPart = cleanText !== ""
            ? ` ("${cleanText.length > 20 ? `${cleanText.slice(0, 20)}…` : cleanText}")`
            : "";
        return `${head} › ${label}${textPart}`.slice(0, 80);
    }

    function probeAt(el: Element | null, clientX: number, clientY: number): void {
        const hostEl = el instanceof HTMLElement
            ? (el.hasAttribute("data-nbdev-lab") ? el : el.closest<HTMLElement>("[data-nbdev-lab]"))
            : null;
        const targetInstance = hostEl ? byElement.get(hostEl) ?? null : null;
        for (const instance of instances.values()) {
            if (instance !== targetInstance && (instance.probeActive || instance.lastProbe !== null)) {
                clearInstanceProbe(instance);
            }
        }
        if (!annotateMode || !targetInstance || targetInstance.destroyed || !targetInstance.ready || !targetInstance.iframe?.contentWindow) {
            return;
        }
        const iframeRect = targetInstance.iframe.getBoundingClientRect();
        const logicalPoint = clientPointToIframeLogical(clientX, clientY, iframeRect, targetInstance.currentScale);
        if (!logicalPoint) {
            clearInstanceProbe(targetInstance);
            return;
        }
        targetInstance.probeActive = true;
        targetInstance.pendingProbe = logicalPoint;
        const flush = () => {
            targetInstance.probeFrame = null;
            const coords = targetInstance.pendingProbe;
            targetInstance.pendingProbe = null;
            if (!coords || !annotateMode || !targetInstance.probeActive || targetInstance.destroyed || !targetInstance.ready || !targetInstance.iframe?.contentWindow) return;
            targetInstance.iframe.contentWindow.postMessage({
                type: "nb-lab:probe",
                embedId: targetInstance.embedId,
                x: coords.x,
                y: coords.y,
            }, "*");
        };
        if (targetInstance.probeFrame !== null) return;
        if (typeof requestAnimationFrame === "function") {
            targetInstance.probeFrame = requestAnimationFrame(flush);
        } else {
            flush();
        }
    }

    function resolveSubTarget(el: Element): LabResolvedSubTarget | null {
        const hostEl = el instanceof HTMLElement
            ? (el.hasAttribute("data-nbdev-lab") ? el : el.closest<HTMLElement>("[data-nbdev-lab]"))
            : null;
        if (!hostEl) return null;
        const instance = byElement.get(hostEl);
        if (!instance || instance.destroyed || !instance.ready || !instance.iframe || !instance.probeActive || !instance.lastProbe) return null;
        const iframeRect = instance.iframe.getBoundingClientRect();
        const mapped = iframeLogicalRectToClientRect(instance.lastProbe.rect, iframeRect, instance.currentScale);
        if (!mapped) return null;
        return {
            rect: mapped,
            excerpt: formatProbeExcerpt(instance, instance.lastProbe),
            tag: instance.lastProbe.tag || "div",
        };
    }

    function setAnnotateMode(active: boolean): void {
        annotateMode = active;
        for (const instance of instances.values()) {
            if (instance.destroyed) continue;
            instance.shield.setAttribute("data-active", active ? "true" : "false");
            if (!active) clearInstanceProbe(instance);
            updateCanvasChrome(instance);
        }
    }

    function embedLab(targetEl: HTMLElement, options: LabEmbedOptions): LabEmbedHandle {
        const config = configFromOptions(options);
        const instance = createInstance(targetEl, config);
        enqueueInit(instance);
        return {
            reload() {
                if (instance.destroyed) return;
                clearInstanceProbe(instance);
                if (instance.iframe?.contentWindow && instance.ready) {
                    instance.iframe.contentWindow.postMessage({type: "nb-lab:reload", embedId: instance.embedId}, "*");
                } else {
                    requestEnsure(instance, {retry: true});
                }
            },
            destroy() {
                if (instance.destroyed) return;
                instance.destroyed = true;
                instance.cleanupDrag?.();
                instance.resizeObserver?.disconnect();
                instance.resizeObserver = null;
                clearInstanceProbe(instance);
                observer?.unobserve(instance.el);
                releaseInitSlot(instance);
                instances.delete(instance.embedId);
                byRequestId.delete(instance.requestId);
                byElement.delete(instance.el);
                instance.el.replaceChildren();
            },
        };
    }

    function scanAndMount(): void {
        const nodes = document.querySelectorAll<HTMLElement>("[data-nbdev-lab]");
        for (const node of nodes) {
            if (node.getAttribute("data-nbdev-lab-mounted") === "true") continue;
            const config = readConfigFromElement(node);
            if (!config.component) continue;
            const instance = createInstance(node, config);
            observeOrInit(instance);
        }
    }

    function clearInstanceHighlight(instance: LabInstance): void {
        instance.stageWrap.removeAttribute("data-highlighting");
        if (!instance.activeHighlight) return;
        instance.activeHighlight = null;
        if (instance.ready && instance.iframe?.contentWindow) {
            instance.iframe.contentWindow.postMessage({
                type: "nb-lab:clear-highlight",
                embedId: instance.embedId,
            }, "*");
        }
    }

    function clearHighlight(): void {
        for (const instance of instances.values()) {
            clearInstanceHighlight(instance);
        }
    }

    function highlight(req: CanvasHighlightRequest): CanvasHighlightDispatchSummary {
        const matched: LabInstance[] = [];
        for (const instance of instances.values()) {
            if (instance.destroyed || !instance.el.isConnected) continue;
            if (req.scope === null || matchesCanvasHostScope(instance.el, req.scope)) {
                matched.push(instance);
            }
        }
        const visible = matched.filter((inst) => isCanvasHostVisible(inst.el));
        const visibleSet = new Set(visible);
        for (const instance of instances.values()) {
            if (!visibleSet.has(instance)) {
                clearInstanceHighlight(instance);
            }
        }

        let sentCount = 0;
        let loadingCount = 0;
        for (const instance of visible) {
            if (!instance.initialized && !instance.queued) {
                enqueueInit(instance);
            }
            if (instance.ready && instance.iframe?.contentWindow) {
                instance.stageWrap.setAttribute("data-highlighting", "true");
                instance.activeHighlight = {
                    selector: req.selector,
                    label: req.label,
                    pinned: req.pinned,
                };
                instance.iframe.contentWindow.postMessage({
                    type: "nb-lab:highlight",
                    embedId: instance.embedId,
                    requestId: req.requestId,
                    selector: req.selector,
                    label: req.label,
                    pinned: req.pinned,
                    scrollIntoView: req.scrollIntoView,
                    scale: instance.currentScale,
                }, "*");
                sentCount += 1;
            } else {
                loadingCount += 1;
            }
        }

        return {
            sentCount,
            loadingCount,
            totalMatched: matched.length,
        };
    }

    return {
        scanAndMount,
        embedLab,
        handleLabStatus,
        setTheme,
        setAnnotateMode,
        probeAt,
        resolveSubTarget,
        clearProbes,
        highlight,
        clearHighlight,
    };
}
