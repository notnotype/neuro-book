/**
 * IDE 全书剧情准全屏沉浸大画布浮层（F-1）的窗口级控制器。
 *
 * - 纯 TS 状态模块（不含 `.vue` 与 DOM 类型依赖），可在 `plot/web/plugin.ts`、后端类型检查与纯测试中直接引用；
 * - 管理浮层开关、当前模式（因果网 / 章节编排 / 双视图对照）、画布偏好，以及呼出前焦点的保存与无痛恢复；
 * - 切到“移至标签页 / 右分屏对照”时关闭浮层并抑制旧焦点恢复，避免和刚打开的目标编辑组抢焦点。
 */

import {nextTick, shallowRef} from "vue";
import type {ShallowRef} from "vue";

export type PlotCanvasMode = "causal-net" | "arrange" | "dual";

/** 最小可聚焦对象形状（避免在浏览器入口引用链上引入 DOM 类型）。 */
export interface FocusableTarget {
    readonly isConnected?: boolean;
    focus(options?: {readonly preventScroll?: boolean}): void;
    closest?(selector: string): unknown;
}

export interface OpenPlotCanvasOptions {
    readonly mode?: PlotCanvasMode;
    readonly returnFocus?: FocusableTarget | null;
}

export interface ClosePlotCanvasOptions {
    /** 是否把焦点交回呼出前的正文编辑器；缺省为 true。转为 Tab 或分屏时传 false。 */
    readonly restoreFocus?: boolean;
}

export interface PlotCanvasOverlayController {
    readonly open: Readonly<ShallowRef<boolean>>;
    readonly mode: Readonly<ShallowRef<PlotCanvasMode>>;
    readonly worldId: ShallowRef<string>;
    readonly netDirection: ShallowRef<"auto" | "horizontal" | "vertical">;
    readonly arrangeDirection: ShallowRef<"auto" | "horizontal" | "vertical">;
    readonly arrangeLayout: ShallowRef<"single" | "lanes">;
    /** 只看章节编排时的侧栏开合；null 是作者还没动过。双视图对照里总是先收着，不读也不写它。 */
    readonly arrangeSideOpen: ShallowRef<boolean | null>;

    openOverlay(options?: OpenPlotCanvasOptions): void;
    closeOverlay(options?: ClosePlotCanvasOptions): void;
    toggleOverlay(options?: OpenPlotCanvasOptions): void;
    setMode(mode: PlotCanvasMode): void;
}

function isFocusable(value: unknown): value is FocusableTarget {
    return typeof value === "object" && value !== null && typeof (value as {focus?: unknown}).focus === "function";
}

function readCurrentActiveElement(): FocusableTarget | null {
    const doc = (globalThis as {readonly document?: {readonly activeElement?: unknown; readonly body?: unknown}}).document;
    if (doc === undefined) return null;
    const active = doc.activeElement;
    if (!isFocusable(active) || active === doc.body) return null;
    return active;
}

export function createPlotCanvasOverlayController(options: {
    readonly onRestoreEditorFocus?: () => void;
} = {}): PlotCanvasOverlayController {
    const open = shallowRef(false);
    const mode = shallowRef<PlotCanvasMode>("causal-net");
    const worldId = shallowRef("");
    const netDirection = shallowRef<"auto" | "horizontal" | "vertical">("auto");
    const arrangeDirection = shallowRef<"auto" | "horizontal" | "vertical">("auto");
    const arrangeLayout = shallowRef<"single" | "lanes">("single");
    const arrangeSideOpen = shallowRef<boolean | null>(null);
    let savedFocus: FocusableTarget | null = null;

    function captureActiveElement(explicit?: FocusableTarget | null): void {
        if (explicit !== undefined) {
            savedFocus = explicit;
            return;
        }
        savedFocus = readCurrentActiveElement();
    }

    function restoreCapturedFocus(): void {
        const target = savedFocus;
        savedFocus = null;
        void nextTick(() => {
            if (target !== null && target.isConnected !== false && !(target.closest?.("[data-plot-canvas-overlay]") != null)) {
                target.focus({preventScroll: true});
                return;
            }
            options.onRestoreEditorFocus?.();
        });
    }

    function openOverlay(req: OpenPlotCanvasOptions = {}): void {
        if (!open.value) {
            captureActiveElement(req.returnFocus);
        }
        if (req.mode !== undefined) {
            mode.value = req.mode;
        }
        open.value = true;
    }

    function closeOverlay(req: ClosePlotCanvasOptions = {}): void {
        if (!open.value) return;
        open.value = false;
        if (req.restoreFocus !== false) {
            restoreCapturedFocus();
        } else {
            savedFocus = null;
        }
    }

    function toggleOverlay(req: OpenPlotCanvasOptions = {}): void {
        if (open.value) {
            if (req.mode !== undefined && req.mode !== mode.value) {
                mode.value = req.mode;
                return;
            }
            closeOverlay({restoreFocus: true});
        } else {
            openOverlay(req);
        }
    }

    function setMode(next: PlotCanvasMode): void {
        mode.value = next;
    }

    return {
        open,
        mode,
        worldId,
        netDirection,
        arrangeDirection,
        arrangeLayout,
        arrangeSideOpen,
        openOverlay,
        closeOverlay,
        toggleOverlay,
        setMode,
    };
}
