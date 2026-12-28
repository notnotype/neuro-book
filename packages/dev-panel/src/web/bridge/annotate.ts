import type {AnswerAnnotation} from "../../core/annotations.js";
import type {BridgeAnnotationInput} from "./protocol.js";
import {anchorFromDragRect, buildElementSelector, collectKeyboardTargets, extractElementExcerpt, isBridgeElement, rectToPercentBox, resolveAnnotationRect, type SimpleRect} from "./selector.js";

/**
 * 页内标注覆盖层（t27）：
 * - 在独立 Shadow DOM 里绘制已有草稿标注的框与编号徽标，随滚动、窗口改宽、换看法与 DOM 变更实时跟踪；
 * - 开启标注模式时，悬停描出真实页面元素，单击框选元素，拖拽框选任意区域，随后在旁弹出单句输入框；
 * - 支持全键盘走完：Tab / 方向键遍历元素，Enter 选中写字，Enter 保存，Esc 逐层退出并归还焦点；
 * - 元素消失时向宿主上报 `missingIds`，侧栏保留该条并写明“原来的位置没了”。
 */

export type AnnotateOverlayCallbacks = {
    onAdd: (annotation: BridgeAnnotationInput) => void;
    onUpdate: (id: string, note: string) => void;
    onRemove: (id: string) => void;
    onMissingChange: (missingIds: string[]) => void;
    onExitMode: () => void;
    /** 写标注的输入框开了或关了。 */
    onComposerChange?: () => void;
    /** 标注模式下为 Lab 嵌入画布提供跨帧子组件探针与精确拾取（可选）。 */
    labProbe?: {
        onPointerMove: (el: Element | null, clientX: number, clientY: number) => void;
        resolveSubTarget: (el: Element) => {rect: SimpleRect; excerpt: string; tag: string} | null;
        clear: () => void;
    };
};

type PendingDraft = {
    target: BridgeAnnotationInput["target"];
    rect: SimpleRect;
    editId?: string;
    initialNote?: string;
};

const DRAG_THRESHOLD_PX = 6;

const OVERLAY_STYLE = `
:host { all: initial; position: fixed; inset: 0; pointer-events: none; z-index: 2147483600; font: 13px/1.5 -apple-system, "SF Pro Text", "Segoe UI", "PingFang SC", "Noto Sans CJK SC", system-ui, sans-serif; color: var(--nb-ink); }
:host { --nb-accent: #1d5fd1; --nb-accent-soft: rgba(29, 95, 209, 0.14); --nb-surface: #ffffff; --nb-surface-2: #f6f4ef; --nb-border: #d8d2c6; --nb-ink: #1f1d19; --nb-muted: #645e53; --nb-danger: #c22b3e; --nb-shadow: 0 8px 28px rgba(18, 16, 12, 0.16), 0 1px 3px rgba(18, 16, 12, 0.1); }
:host([data-theme="dark"]) { --nb-accent: #5b9bff; --nb-accent-soft: rgba(91, 155, 255, 0.18); --nb-surface: #222326; --nb-surface-2: #2b2d31; --nb-border: #3d4046; --nb-ink: #eceae4; --nb-muted: #a29d93; --nb-danger: #ff6b7d; --nb-shadow: 0 10px 32px rgba(0, 0, 0, 0.45), 0 0 0 1px rgba(255, 255, 255, 0.06); }
* { box-sizing: border-box; }
.layer { position: fixed; inset: 0; pointer-events: none; }
.kb-trap { position: fixed; top: 0; left: 0; width: 1px; height: 1px; opacity: 0; pointer-events: none; }
.sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
.hover-box { position: fixed; border: 2px solid var(--nb-accent); background: var(--nb-accent-soft); border-radius: 4px; pointer-events: none; display: none; }
.hover-chip { position: fixed; max-width: 280px; padding: 2px 7px; border-radius: 4px; background: var(--nb-accent); color: #fff; font-size: 11px; font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; pointer-events: none; display: none; }
.drag-box { position: fixed; border: 2px dashed var(--nb-accent); background: var(--nb-accent-soft); border-radius: 4px; pointer-events: none; display: none; }
.ann-box { position: fixed; border: 2px solid var(--nb-accent); background: rgba(29, 95, 209, 0.06); border-radius: 4px; pointer-events: none; transition: background-color 120ms ease, box-shadow 120ms ease; }
.ann-box.flash { background: var(--nb-accent-soft); box-shadow: 0 0 0 4px rgba(29, 95, 209, 0.32); }
.ann-box.readonly { border-style: dashed; opacity: 0.72; }
.ann-pill { position: fixed; pointer-events: auto; display: inline-flex; align-items: center; gap: 4px; min-width: 24px; height: 22px; padding: 0 7px; border: 0; border-radius: 999px; background: var(--nb-accent); color: #fff; font-family: inherit; font-size: 11px; font-weight: 600; line-height: 1; font-variant-numeric: tabular-nums; cursor: pointer; box-shadow: 0 2px 6px rgba(0,0,0,0.2); white-space: nowrap; }
.ann-pill:hover { filter: brightness(1.08); }
.ann-pill:focus-visible { outline: 2px solid #fff; outline-offset: 1px; box-shadow: 0 0 0 4px var(--nb-accent); }
.popover { position: fixed; pointer-events: auto; width: min(300px, calc(100vw - 16px)); padding: 10px 12px; border-radius: 10px; border: 1px solid var(--nb-border); background: var(--nb-surface); color: var(--nb-ink); box-shadow: var(--nb-shadow); display: none; flex-direction: column; gap: 8px; }
.popover.open { display: flex; }
.pop-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.pop-excerpt { font-size: 12px; font-weight: 600; color: var(--nb-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.pop-textarea { width: 100%; min-height: 60px; padding: 6px 8px; border: 1px solid var(--nb-border); border-radius: 6px; background: var(--nb-surface-2); color: var(--nb-ink); font: inherit; resize: vertical; }
.pop-textarea:focus { outline: 2px solid var(--nb-accent); outline-offset: -1px; border-color: var(--nb-accent); }
.pop-actions { display: flex; align-items: center; justify-content: flex-end; gap: 6px; }
.btn { height: 28px; padding: 0 10px; border-radius: 6px; border: 1px solid var(--nb-border); background: var(--nb-surface); color: var(--nb-ink); font-family: inherit; font-size: 12px; font-weight: 500; line-height: 1; cursor: pointer; }
.btn:hover { background: var(--nb-surface-2); }
.btn-primary { border-color: transparent; background: var(--nb-accent); color: #fff; }
.btn-primary:hover { filter: brightness(1.08); }
.btn-primary:disabled { opacity: 0.45; cursor: not-allowed; }
.btn-danger { border-color: transparent; color: var(--nb-danger); background: transparent; margin-right: auto; }
.btn-danger:hover { background: rgba(194, 43, 62, 0.1); }
.mode-hint { position: fixed; bottom: 12px; left: 50%; transform: translateX(-50%); pointer-events: none; padding: 4px 12px; border-radius: 999px; background: var(--nb-surface); border: 1px solid var(--nb-border); color: var(--nb-ink); font-size: 12px; box-shadow: var(--nb-shadow); display: none; white-space: nowrap; }
.mode-hint.active { display: block; }
`;

export type AnnotateController = {
    setMode: (active: boolean, focus?: boolean, silent?: boolean) => void;
    isModeActive: () => boolean;
    setAnnotations: (draft: readonly AnswerAnnotation[], submitted: readonly AnswerAnnotation[], canAnnotate: boolean) => void;
    setTheme: (theme: "light" | "dark") => void;
    isComposerOpen: () => boolean;
    closeComposer: () => void;
    reveal: (id: string) => boolean;
    refresh: () => void;
    /** 供 Stage 3 Agent 标注点击后在指定框旁弹出快捷回复气泡时使用。 */
    openComposerAt: (target: BridgeAnnotationInput["target"], rect: SimpleRect, options?: {editId?: string; initialNote?: string}) => void;
    /** Lab 嵌入画布返回异步探针结果时，同步刷新当前悬停高亮框。 */
    refreshHoverFor: (el: Element) => void;
};

const CURSOR_STYLE = `html[data-nbdev-annotating="true"], html[data-nbdev-annotating="true"] *:not([data-nbdev-overlay-host]) { cursor: crosshair !important; }`;

export function createAnnotateOverlay(callbacks: AnnotateOverlayCallbacks): AnnotateController {
    let host: HTMLDivElement | null = null;
    let root: ShadowRoot | null = null;
    let boxesLayer: HTMLDivElement | null = null;
    let hoverBox: HTMLDivElement | null = null;
    let hoverChip: HTMLDivElement | null = null;
    let dragBox: HTMLDivElement | null = null;
    let popoverEl: HTMLFormElement | null = null;
    let popExcerptEl: HTMLSpanElement | null = null;
    let popTextarea: HTMLTextAreaElement | null = null;
    let popSaveBtn: HTMLButtonElement | null = null;
    let popDeleteBtn: HTMLButtonElement | null = null;
    let modeHintEl: HTMLDivElement | null = null;
    let kbTrapEl: HTMLDivElement | null = null;
    let srLiveEl: HTMLSpanElement | null = null;

    let active = false;
    let canAnnotate = true;
    let theme: "light" | "dark" = "light";
    let draftAnnotations: AnswerAnnotation[] = [];
    let submittedAnnotations: AnswerAnnotation[] = [];
    let pending: PendingDraft | null = null;
    let hoveredEl: Element | null = null;
    let kbTargets: Element[] = [];
    let kbIndex = -1;
    let dragStart: {x: number; y: number; targetEl: Element | null} | null = null;
    let dragging = false;
    let suppressNextClick = false;
    let suppressTimer: ReturnType<typeof setTimeout> | null = null;
    let rafId: number | null = null;
    let lastMissingKey = "";
    let flashedId: string | null = null;
    let flashTimer: ReturnType<typeof setTimeout> | null = null;
    let globalListenersBound = false;

    function ensureMounted(): void {
        if (host && host.isConnected) return;
        if (!document.querySelector("style[data-nbdev-annotate-cursor]")) {
            const cursorStyle = document.createElement("style");
            cursorStyle.setAttribute("data-nbdev-annotate-cursor", "true");
            cursorStyle.textContent = CURSOR_STYLE;
            (document.head ?? document.documentElement).append(cursorStyle);
        }
        host = document.createElement("div");
        host.setAttribute("data-nbdev-overlay-host", "true");
        host.dataset.theme = theme;
        root = host.attachShadow({mode: "open"});

        const style = document.createElement("style");
        style.textContent = OVERLAY_STYLE;

        boxesLayer = document.createElement("div");
        boxesLayer.className = "layer";

        hoverBox = document.createElement("div");
        hoverBox.className = "hover-box";
        hoverChip = document.createElement("div");
        hoverChip.className = "hover-chip";

        dragBox = document.createElement("div");
        dragBox.className = "drag-box";

        modeHintEl = document.createElement("div");
        modeHintEl.className = "mode-hint";
        modeHintEl.textContent = "单击框选元素，拖动框选区域，方向键选元素，Esc 退出";

        kbTrapEl = document.createElement("div");
        kbTrapEl.className = "kb-trap";
        kbTrapEl.tabIndex = -1;
        kbTrapEl.setAttribute("role", "application");
        kbTrapEl.setAttribute("aria-label", "标注模式：按方向键或 Tab 选择元素，回车框选写字，Esc 退出");

        srLiveEl = document.createElement("span");
        srLiveEl.className = "sr";
        srLiveEl.setAttribute("aria-live", "polite");

        popoverEl = document.createElement("form");
        popoverEl.className = "popover";
        popoverEl.setAttribute("role", "dialog");
        popoverEl.setAttribute("aria-label", "写标注");

        const popHead = document.createElement("div");
        popHead.className = "pop-head";
        popExcerptEl = document.createElement("span");
        popExcerptEl.className = "pop-excerpt";
        popHead.append(popExcerptEl);

        popTextarea = document.createElement("textarea");
        popTextarea.className = "pop-textarea";
        popTextarea.placeholder = "写一句标注…（Enter 保存，Shift+Enter 换行）";
        popTextarea.maxLength = 2000;
        popTextarea.setAttribute("aria-label", "标注内容");

        const popActions = document.createElement("div");
        popActions.className = "pop-actions";

        popDeleteBtn = document.createElement("button");
        popDeleteBtn.type = "button";
        popDeleteBtn.className = "btn btn-danger";
        popDeleteBtn.textContent = "删除";
        popDeleteBtn.hidden = true;

        const cancelBtn = document.createElement("button");
        cancelBtn.type = "button";
        cancelBtn.className = "btn";
        cancelBtn.textContent = "取消";

        popSaveBtn = document.createElement("button");
        popSaveBtn.type = "submit";
        popSaveBtn.className = "btn btn-primary";
        popSaveBtn.textContent = "保存";

        popActions.append(popDeleteBtn, cancelBtn, popSaveBtn);
        popoverEl.append(popHead, popTextarea, popActions);
        root.append(style, boxesLayer, hoverBox, hoverChip, dragBox, modeHintEl, kbTrapEl, srLiveEl, popoverEl);
        (document.documentElement ?? document.body).append(host);

        bindEvents(cancelBtn);
    }

    function setHoverVisual(el: Element | null): void {
        hoveredEl = el;
        if (!hoverBox || !hoverChip) return;
        if (!el || !active || dragging || pending) {
            hoverBox.style.display = "none";
            hoverChip.style.display = "none";
            return;
        }
        const sub = callbacks.labProbe?.resolveSubTarget(el) ?? null;
        const rect = sub ? sub.rect : el.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) {
            hoverBox.style.display = "none";
            hoverChip.style.display = "none";
            return;
        }
        hoverBox.style.display = "block";
        hoverBox.style.left = `${rect.left}px`;
        hoverBox.style.top = `${rect.top}px`;
        hoverBox.style.width = `${rect.width}px`;
        hoverBox.style.height = `${rect.height}px`;

        hoverChip.textContent = sub ? sub.excerpt : `${el.tagName.toLowerCase()} · ${extractElementExcerpt(el)}`;
        hoverChip.style.display = "block";
        const chipTop = rect.top >= 26 ? rect.top - 24 : Math.min(window.innerHeight - 24, rect.top + rect.height + 4);
        const chipLeft = Math.min(Math.max(4, rect.left), Math.max(4, window.innerWidth - 284));
        hoverChip.style.left = `${chipLeft}px`;
        hoverChip.style.top = `${chipTop}px`;
    }

    function pickElementUnder(clientX: number, clientY: number): Element | null {
        if (typeof document.elementsFromPoint !== "function") return null;
        const hits = document.elementsFromPoint(clientX, clientY);
        const hit = hits.find((el) => !isBridgeElement(el) && el.tagName.toLowerCase() !== "html") ?? null;
        if (hit && hit.hasAttribute("data-nbdev-lab-shield")) {
            return hit.closest("[data-nbdev-lab]") ?? hit;
        }
        return hit;
    }

    function isInsideOverlay(event: Event): boolean {
        return host !== null && event.composedPath().includes(host);
    }

    function isEmbeddedIframe(el: Element | null): boolean {
        return el !== null && el.tagName.toLowerCase() === "iframe" && el.closest("[data-nbdev-embed]") !== null;
    }

    function positionPopover(rect: SimpleRect): void {
        if (!popoverEl) return;
        const vw = window.innerWidth || 1024;
        const vh = window.innerHeight || 768;
        const popW = Math.min(300, vw - 16);
        const popH = 156;
        let left = rect.left;
        if (left + popW > vw - 8) left = vw - popW - 8;
        if (left < 8) left = 8;
        let top = rect.top + rect.height + 8;
        if (top + popH > vh - 8) top = rect.top - popH - 8;
        if (top < 8) top = Math.max(8, Math.min(vh - popH - 8, rect.top + 8));
        popoverEl.style.left = `${Math.round(left)}px`;
        popoverEl.style.top = `${Math.round(top)}px`;
    }

    function openComposer(draft: PendingDraft): void {
        ensureMounted();
        pending = draft;
        setHoverVisual(null);
        if (dragBox) dragBox.style.display = "none";
        if (!popoverEl || !popExcerptEl || !popTextarea || !popSaveBtn || !popDeleteBtn) return;
        const title = draft.target.mark
            ? `${draft.target.mark}${draft.target.excerpt ? ` · ${draft.target.excerpt}` : ""}`
            : draft.target.excerpt || draft.target.tag || "框选区域";
        popExcerptEl.textContent = title;
        popTextarea.value = draft.initialNote ?? "";
        popSaveBtn.disabled = popTextarea.value.trim() === "";
        popDeleteBtn.hidden = !draft.editId;
        popoverEl.classList.add("open");
        callbacks.onComposerChange?.();
        positionPopover(draft.rect);
        // 选中区域保持蓝框可见，写完再交。
        if (hoverBox) {
            hoverBox.style.display = "block";
            hoverBox.style.left = `${draft.rect.left}px`;
            hoverBox.style.top = `${draft.rect.top}px`;
            hoverBox.style.width = `${draft.rect.width}px`;
            hoverBox.style.height = `${draft.rect.height}px`;
        }
        popTextarea.focus();
    }

    function closeComposer(): void {
        pending = null;
        if (popoverEl) popoverEl.classList.remove("open");
        callbacks.onComposerChange?.();
        if (hoverBox) hoverBox.style.display = "none";
        if (active) kbTrapEl?.focus({preventScroll: true});
    }

    function submitComposer(): void {
        if (!pending || !popTextarea) return;
        const note = popTextarea.value.trim();
        if (note === "") return;
        const current = pending;
        closeComposer();
        if (current.editId) {
            callbacks.onUpdate(current.editId, note);
        } else {
            callbacks.onAdd({target: current.target, note});
        }
    }

    function selectElement(el: Element): void {
        const sub = callbacks.labProbe?.resolveSubTarget(el) ?? null;
        const baseRect = el.getBoundingClientRect();
        if (sub) {
            const target: BridgeAnnotationInput["target"] = {
                selector: buildElementSelector(el, document),
                tag: sub.tag,
                excerpt: sub.excerpt,
                box: rectToPercentBox(sub.rect, baseRect),
            };
            openComposer({target, rect: sub.rect});
            return;
        }
        const target: BridgeAnnotationInput["target"] = {
            selector: buildElementSelector(el, document),
            tag: el.tagName.toLowerCase(),
            excerpt: extractElementExcerpt(el),
            box: null,
        };
        openComposer({target, rect: {left: baseRect.left, top: baseRect.top, width: baseRect.width, height: baseRect.height}});
    }

    function moveKeyboardFocus(delta: number): void {
        kbTargets = collectKeyboardTargets(document);
        if (kbTargets.length === 0) return;
        kbIndex = kbIndex < 0 ? (delta > 0 ? 0 : kbTargets.length - 1) : (kbIndex + delta + kbTargets.length) % kbTargets.length;
        const el = kbTargets[kbIndex]!;
        if (typeof el.scrollIntoView === "function") el.scrollIntoView({block: "nearest", inline: "nearest"});
        setHoverVisual(el);
        if (srLiveEl) srLiveEl.textContent = `已指向 ${el.tagName.toLowerCase()}：${extractElementExcerpt(el)}（按回车框选）`;
    }

    function bindEvents(cancelBtn: HTMLButtonElement): void {
        popoverEl?.addEventListener("submit", (event) => {
            event.preventDefault();
            submitComposer();
        });

        popTextarea?.addEventListener("input", () => {
            if (popSaveBtn && popTextarea) popSaveBtn.disabled = popTextarea.value.trim() === "";
        });

        popTextarea?.addEventListener("keydown", (event) => {
            if (event.key === "Escape") {
                event.preventDefault();
                event.stopPropagation();
                closeComposer();
                return;
            }
            if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
                event.preventDefault();
                submitComposer();
            }
        });

        cancelBtn.addEventListener("click", () => closeComposer());
        popDeleteBtn?.addEventListener("click", () => {
            if (!pending?.editId) return;
            const id = pending.editId;
            closeComposer();
            callbacks.onRemove(id);
        });

        if (globalListenersBound) return;
        globalListenersBound = true;

        // 用 document 捕获阶段事件代替整屏遮罩：普通元素点击被安全拦下，同时指针可以直接穿进内嵌原型 iframe 标注内部元素。
        document.addEventListener("pointermove", (event) => {
            if (!active || pending) return;
            if (isInsideOverlay(event)) return;
            if (dragStart) {
                const dx = event.clientX - dragStart.x;
                const dy = event.clientY - dragStart.y;
                if (!dragging && Math.hypot(dx, dy) >= DRAG_THRESHOLD_PX) {
                    dragging = true;
                    callbacks.labProbe?.clear();
                    setHoverVisual(null);
                }
                if (dragging && dragBox) {
                    const left = Math.min(dragStart.x, event.clientX);
                    const top = Math.min(dragStart.y, event.clientY);
                    const width = Math.abs(dx);
                    const height = Math.abs(dy);
                    dragBox.style.display = "block";
                    dragBox.style.left = `${left}px`;
                    dragBox.style.top = `${top}px`;
                    dragBox.style.width = `${width}px`;
                    dragBox.style.height = `${height}px`;
                }
                return;
            }
            const target = pickElementUnder(event.clientX, event.clientY);
            if (isEmbeddedIframe(target)) {
                callbacks.labProbe?.clear();
                setHoverVisual(null);
                return;
            }
            callbacks.labProbe?.onPointerMove(target, event.clientX, event.clientY);
            setHoverVisual(target);
        }, true);

        document.addEventListener("pointerdown", (event) => {
            if (!active || event.button !== 0) return;
            if (isInsideOverlay(event)) return;
            if (pending) {
                event.preventDefault();
                event.stopImmediatePropagation();
                closeComposer();
                return;
            }
            const targetEl = pickElementUnder(event.clientX, event.clientY);
            if (isEmbeddedIframe(targetEl)) return;
            event.preventDefault();
            event.stopImmediatePropagation();
            dragStart = {x: event.clientX, y: event.clientY, targetEl};
            dragging = false;
        }, true);

        document.addEventListener("pointerup", (event) => {
            if (!active || !dragStart) return;
            event.preventDefault();
            event.stopImmediatePropagation();
            suppressNextClick = true;
            if (suppressTimer) clearTimeout(suppressTimer);
            suppressTimer = setTimeout(() => { suppressNextClick = false; }, 100);

            const start = dragStart;
            const wasDragging = dragging;
            dragStart = null;
            dragging = false;
            if (dragBox) dragBox.style.display = "none";

            if (wasDragging) {
                const rect: SimpleRect = {
                    left: Math.min(start.x, event.clientX),
                    top: Math.min(start.y, event.clientY),
                    width: Math.abs(event.clientX - start.x),
                    height: Math.abs(event.clientY - start.y),
                };
                if (rect.width >= 6 && rect.height >= 6) {
                    const anchored = anchorFromDragRect(rect, document);
                    openComposer({target: anchored, rect});
                }
                return;
            }
            const targetEl = start.targetEl ?? pickElementUnder(event.clientX, event.clientY);
            if (targetEl && !isEmbeddedIframe(targetEl)) selectElement(targetEl);
        }, true);

        document.addEventListener("click", (event) => {
            if (!active && !suppressNextClick) return;
            if (isInsideOverlay(event)) return;
            if (event.target instanceof Element && isEmbeddedIframe(event.target)) return;
            suppressNextClick = false;
            event.preventDefault();
            event.stopImmediatePropagation();
        }, true);

        window.addEventListener("blur", () => {
            if (active && !pending && !dragging) setHoverVisual(null);
        });

        window.addEventListener("keydown", (event) => {
            if (event.key === "Escape") {
                if (pending) {
                    event.preventDefault();
                    closeComposer();
                    return;
                }
                if (active) {
                    event.preventDefault();
                    setMode(false);
                    callbacks.onExitMode();
                }
                return;
            }
            if (!active || pending) return;
            if (event.key === "Tab" || event.key === "ArrowDown" || event.key === "ArrowRight") {
                event.preventDefault();
                moveKeyboardFocus(event.shiftKey && event.key === "Tab" ? -1 : 1);
            } else if (event.key === "ArrowUp" || event.key === "ArrowLeft") {
                event.preventDefault();
                moveKeyboardFocus(-1);
            } else if ((event.key === "Enter" || event.key === " ") && hoveredEl) {
                event.preventDefault();
                selectElement(hoveredEl);
            }
        });

        // 跟踪任何滚动（含内层滚动容器）、窗口缩放与 DOM/布局变动。
        window.addEventListener("scroll", scheduleRender, {capture: true, passive: true});
        window.addEventListener("resize", scheduleRender, {passive: true});
        if (typeof ResizeObserver !== "undefined") {
            const ro = new ResizeObserver(scheduleRender);
            if (document.documentElement) ro.observe(document.documentElement);
            if (document.body) ro.observe(document.body);
        }
        if (typeof MutationObserver !== "undefined" && document.body) {
            const mo = new MutationObserver((records) => {
                // 忽略覆盖层自己的改动。
                const external = records.some((rec) => !(rec.target instanceof Element && isBridgeElement(rec.target)));
                if (external) scheduleRender();
            });
            mo.observe(document.body, {subtree: true, childList: true, attributes: true, attributeFilter: ["class", "style", "hidden", "open"]});
        }
    }

    function render(): void {
        rafId = null;
        if (draftAnnotations.length === 0 && submittedAnnotations.length === 0 && !active && !pending) {
            if (boxesLayer) boxesLayer.replaceChildren();
            reportMissing([]);
            return;
        }
        ensureMounted();
        if (!boxesLayer) return;

        const missing: string[] = [];
        const nodes: HTMLElement[] = [];

        const vw = window.innerWidth || document.documentElement?.clientWidth || 1024;
        const vh = window.innerHeight || document.documentElement?.clientHeight || 768;

        // 收集当前贴在视口顶部的 sticky/fixed 导航条，避免元素滚进导航条后面时编号贴在导航上。
        const topBars: Array<{el: Element; bottom: number}> = [];
        if (typeof window.getComputedStyle === "function" && document.body) {
            for (const candidate of document.querySelectorAll("nav, header, [data-sticky], body > *")) {
                if (isBridgeElement(candidate)) continue;
                const pos = window.getComputedStyle(candidate).position;
                if (pos !== "sticky" && pos !== "fixed") continue;
                const r = candidate.getBoundingClientRect();
                if (r.top <= 2 && r.bottom > 0 && r.bottom <= 120 && r.width >= vw * 0.5) {
                    topBars.push({el: candidate, bottom: r.bottom});
                }
            }
        }

        const visibleBoundsFor = (element: Element): {left: number; top: number; right: number; bottom: number} => {
            let left = 0;
            let top = 0;
            let right = vw;
            let bottom = vh;
            if (typeof window.getComputedStyle === "function") {
                let ancestor: Element | null = element.parentElement;
                while (ancestor && ancestor !== document.body && ancestor !== document.documentElement) {
                    const cs = window.getComputedStyle(ancestor);
                    const clipsX = cs.overflowX === "hidden" || cs.overflowX === "auto" || cs.overflowX === "scroll" || cs.overflowX === "clip";
                    const clipsY = cs.overflowY === "hidden" || cs.overflowY === "auto" || cs.overflowY === "scroll" || cs.overflowY === "clip";
                    if (clipsX || clipsY) {
                        const ar = ancestor.getBoundingClientRect();
                        if (ar.width > 0 || ar.height > 0) {
                            if (clipsX) {
                                left = Math.max(left, ar.left);
                                right = Math.min(right, ar.right);
                            }
                            if (clipsY) {
                                top = Math.max(top, ar.top);
                                bottom = Math.min(bottom, ar.bottom);
                            }
                        }
                    }
                    ancestor = ancestor.parentElement;
                }
            }
            for (const bar of topBars) {
                if (bar.el === element || bar.el.contains(element) || element.contains(bar.el)) continue;
                top = Math.max(top, bar.bottom);
            }
            return {left, top, right, bottom};
        };

        const draw = (ann: AnswerAnnotation, index: number, readonly: boolean) => {
            // 回复 Agent 标注的条目已由 `agent-marks` 在图上标出“已回复”状态；平时不重复叠蓝框，只在侧栏点定位闪烁时高亮。
            if (ann.target.markId !== null && flashedId !== ann.id) {
                const escaped = ann.target.markId.replace(/\\/gu, "\\\\").replace(/"/gu, '\\"');
                if (document.querySelector(`[data-nbdev-mark-id="${escaped}"]`) !== null) return;
            }
            const resolved = resolveAnnotationRect(ann.target, document);
            if (!resolved) {
                if (!readonly) missing.push(ann.id);
                return;
            }
            const {rect, element} = resolved;
            const clip = visibleBoundsFor(element);
            const visLeft = Math.max(rect.left, clip.left);
            const visTop = Math.max(rect.top, clip.top);
            const visRight = Math.min(rect.left + rect.width, clip.right);
            const visBottom = Math.min(rect.top + rect.height, clip.bottom);
            // 元素滚出视口或被顶部固定导航遮住时，框与编号均不画（但不算缺失元素）。
            if (visRight - visLeft < 2 || visBottom - visTop < 2) return;

            const boxEl = document.createElement("div");
            boxEl.className = `ann-box${readonly ? " readonly" : ""}${flashedId === ann.id ? " flash" : ""}`;
            boxEl.dataset.annId = ann.id;
            boxEl.style.left = `${visLeft}px`;
            boxEl.style.top = `${visTop}px`;
            boxEl.style.width = `${visRight - visLeft}px`;
            boxEl.style.height = `${visBottom - visTop}px`;
            nodes.push(boxEl);

            if (!readonly || flashedId === ann.id) {
                const pill = document.createElement("button");
                pill.type = "button";
                pill.className = "ann-pill";
                pill.textContent = ann.target.mark ?? String(index + 1);
                pill.title = `${ann.target.mark ?? `#${index + 1}`}：${ann.note}`;
                pill.setAttribute("aria-label", `标注 ${ann.target.mark ?? index + 1}：${ann.note}`);
                const rawPillTop = rect.top >= clip.top + 24 ? rect.top - 22 : visTop + 2;
                const pillTop = Math.max(clip.top + 2, Math.min(rawPillTop, Math.max(clip.top + 2, clip.bottom - 24)));
                const pillLeft = Math.min(Math.max(clip.left + 2, visLeft), Math.max(clip.left + 2, clip.right - 48));
                pill.style.left = `${pillLeft}px`;
                pill.style.top = `${pillTop}px`;
                if (!readonly && canAnnotate) {
                    pill.addEventListener("click", (event) => {
                        event.stopPropagation();
                        openComposer({target: ann.target, rect, editId: ann.id, initialNote: ann.note});
                    });
                }
                nodes.push(pill);
            }
        };

        for (let i = 0; i < draftAnnotations.length; i += 1) draw(draftAnnotations[i]!, i, false);
        for (let i = 0; i < submittedAnnotations.length; i += 1) {
            const ann = submittedAnnotations[i]!;
            if (flashedId === ann.id) draw(ann, i, true);
        }

        boxesLayer.replaceChildren(...nodes);
        reportMissing(missing);

        if (active && hoveredEl && !pending) {
            if (hoveredEl.isConnected) setHoverVisual(hoveredEl);
            else setHoverVisual(null);
        }
    }

    function reportMissing(missingIds: string[]): void {
        const key = missingIds.join(",");
        if (key === lastMissingKey) return;
        lastMissingKey = key;
        callbacks.onMissingChange(missingIds);
    }

    function scheduleRender(): void {
        if (rafId !== null) return;
        if (typeof requestAnimationFrame === "function") {
            rafId = requestAnimationFrame(render);
        } else {
            render();
        }
    }

    function setMode(nextActive: boolean, focus = false, silent = false): void {
        active = nextActive && canAnnotate;
        if (active) ensureMounted();
        if (active) document.documentElement.setAttribute("data-nbdev-annotating", "true");
        else document.documentElement.removeAttribute("data-nbdev-annotating");
        if (modeHintEl) modeHintEl.classList.toggle("active", active && !silent);
        if (!active) {
            dragStart = null;
            dragging = false;
            kbIndex = -1;
            callbacks.labProbe?.clear();
            setHoverVisual(null);
            if (dragBox) dragBox.style.display = "none";
            if (pending) closeComposer();
        } else if (!silent) {
            kbTrapEl?.focus({preventScroll: true});
            if (focus) moveKeyboardFocus(1);
        }
        render();
    }

    function reveal(id: string): boolean {
        const target = draftAnnotations.find((ann) => ann.id === id) ?? submittedAnnotations.find((ann) => ann.id === id);
        if (!target) return false;
        const resolved = resolveAnnotationRect(target.target, document);
        if (!resolved) return false;
        if (typeof resolved.element.scrollIntoView === "function") {
            resolved.element.scrollIntoView({block: "center", behavior: "smooth"});
        }
        flashedId = id;
        if (flashTimer) clearTimeout(flashTimer);
        flashTimer = setTimeout(() => {
            flashedId = null;
            scheduleRender();
        }, 1800);
        render();
        return true;
    }

    return {
        setMode,
        isModeActive: () => active,
        isComposerOpen: () => pending !== null,
        closeComposer,
        setAnnotations(draft, submitted, allowed) {
            draftAnnotations = [...draft];
            submittedAnnotations = [...submitted];
            canAnnotate = allowed;
            if (!allowed && active) setMode(false);
            render();
        },
        setTheme(nextTheme) {
            theme = nextTheme;
            if (host) host.dataset.theme = nextTheme;
        },
        reveal,
        refresh: render,
        openComposerAt(target, rect, options) {
            if (!canAnnotate) return;
            openComposer({target, rect, editId: options?.editId, initialNote: options?.initialNote});
        },
        refreshHoverFor(el) {
            if (active && !dragging && !pending && hoveredEl === el) {
                setHoverVisual(el);
            }
        },
    };
}
