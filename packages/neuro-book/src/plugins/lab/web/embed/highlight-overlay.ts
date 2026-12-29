/**
 * Lab 裸舞台嵌入视图内的聚光高亮叠层（`/lab?embed=1`，响应 `nb-lab:highlight`）：
 * - 独立 Shadow DOM 挂载在 `document.documentElement`（不进入 `document.body`，零干扰 `LabEmbedStage` 的高度测量与 Popper 观察器）；
 * - `pointer-events: none` 精致聚光层：轻柔半透明遮罩挖空 + 2px 强调色外框 + 微光晕 + 角标名称气泡；
 * - 仅在 iframe 内部滚动容器与本帧视口内轻柔滚入视野（不调 `element.scrollIntoView()`，绝不拉扯外层评审板滚条）；
 * - 兼容父帧 `transform: scale(...)` 等比缩放：几何坐标按子帧逻辑视口 1:1 锁定零漂移，线宽与角标按 `1 / scale` 反向补偿保持清晰可读；
 * - `prefers-reduced-motion: reduce` 下禁用呼吸动画与淡出过渡。
 */

const SVG_NS = "http://www.w3.org/2000/svg";
const PORTAL_SELECTOR = '[data-reka-popper-content-wrapper], [role="dialog"], [role="menu"], [role="listbox"]';

const HIGHLIGHT_SHADOW_STYLE = `
:host {
    all: initial;
    position: fixed;
    inset: 0;
    pointer-events: none;
    z-index: 2147483640;
    font: 500 11.5px/1.35 -apple-system, "SF Pro Text", "Segoe UI", "PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", system-ui, sans-serif;
}
* { box-sizing: border-box; }
.hl-stage {
    position: fixed;
    inset: 0;
    pointer-events: none;
    opacity: 0;
    transition: opacity 130ms ease-out;
}
.hl-stage[data-visible="true"] {
    opacity: 1;
}
.hl-veil {
    position: fixed;
    inset: 0;
    width: 100%;
    height: 100%;
    pointer-events: none;
}
.hl-veil path {
    fill: rgba(18, 22, 28, 0.085);
}
:host([data-theme="dark"]) .hl-veil path {
    fill: rgba(4, 6, 10, 0.24);
}
.hl-box {
    position: fixed;
    pointer-events: none;
    border-style: solid;
    border-color: #1a6ce0;
    background: rgba(26, 108, 224, 0.055);
}
:host([data-theme="dark"]) .hl-box {
    border-color: #5ea8ff;
    background: rgba(94, 168, 255, 0.08);
}
.hl-box[data-pinned="false"] {
    animation: nb-lab-hl-pulse 1.8s ease-in-out infinite;
}
.hl-badge {
    position: fixed;
    pointer-events: none;
    display: inline-flex;
    align-items: center;
    gap: 5px;
    max-width: 300px;
    padding: 3px 8px;
    border-radius: 6px;
    background: #175cc2;
    color: #ffffff;
    font-size: 11.5px;
    font-weight: 600;
    line-height: 1.3;
    letter-spacing: 0.01em;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    box-shadow: 0 3px 10px rgba(15, 23, 42, 0.22), 0 0 0 1px rgba(255, 255, 255, 0.22);
    transform-origin: 0 0;
}
:host([data-theme="dark"]) .hl-badge {
    background: #3b82f6;
    color: #ffffff;
    box-shadow: 0 4px 14px rgba(0, 0, 0, 0.45), 0 0 0 1px rgba(255, 255, 255, 0.24);
}
.hl-pin-dot {
    width: 5px;
    height: 5px;
    border-radius: 999px;
    background: #ffffff;
    flex: none;
}
@keyframes nb-lab-hl-pulse {
    0%, 100% { filter: brightness(1); }
    50% { filter: brightness(1.08); }
}
@media (prefers-reduced-motion: reduce) {
    .hl-stage { transition: none; }
    .hl-box[data-pinned="false"] { animation: none; }
}
`;

export type LabHighlightRequest = {
    selector: string | null;
    label?: string;
    pinned?: boolean;
    scrollIntoView?: boolean;
    scale?: number;
};

export type LabHighlightOverlayOptions = {
    getStageRoot: () => HTMLElement | null;
    getOverlayRoot: () => HTMLElement | null;
};

export type LabHighlightOverlay = {
    highlight: (req: LabHighlightRequest) => number;
    clear: () => void;
    reapply: () => void;
    syncAppearance: () => void;
    destroy: () => void;
};

function roundedHolePath(x: number, y: number, w: number, h: number, r: number): string {
    const rad = Math.max(0, Math.min(r, w / 2, h / 2));
    return `M ${x + rad} ${y} H ${x + w - rad} Q ${x + w} ${y} ${x + w} ${y + rad} V ${y + h - rad} Q ${x + w} ${y + h} ${x + w - rad} ${y + h} H ${x + rad} Q ${x} ${y + h} ${x} ${y + h - rad} V ${y + rad} Q ${x} ${y} ${x + rad} ${y} Z`;
}

function isReducedMotion(): boolean {
    return typeof window !== "undefined"
        && typeof window.matchMedia === "function"
        && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function currentAppearance(): "light" | "dark" {
    if (typeof document === "undefined") return "light";
    return document.documentElement.dataset.nbAppearance === "dark" ? "dark" : "light";
}

/** 仅滚动 iframe 内部的滚动容器与子帧自身窗口，不调用会冒泡滚动外层父页面的 `element.scrollIntoView()`。 */
function scrollIntoIframeViewOnly(target: Element): void {
    if (typeof window === "undefined" || typeof document === "undefined") return;
    const behavior: ScrollBehavior = isReducedMotion() ? "auto" : "smooth";

    let cur: HTMLElement | null = target.parentElement;
    while (cur && cur !== document.body && cur !== document.documentElement) {
        if (typeof getComputedStyle === "function") {
            const cs = getComputedStyle(cur);
            const canScrollY = (cs.overflowY === "auto" || cs.overflowY === "scroll" || cs.overflowY === "overlay") && cur.scrollHeight > cur.clientHeight + 2;
            const canScrollX = (cs.overflowX === "auto" || cs.overflowX === "scroll" || cs.overflowX === "overlay") && cur.scrollWidth > cur.clientWidth + 2;
            if (canScrollY || canScrollX) {
                const tr = target.getBoundingClientRect();
                const sr = cur.getBoundingClientRect();
                let dy = 0;
                let dx = 0;
                if (canScrollY && sr.height > 0) {
                    const padY = Math.min(28, Math.round(sr.height * 0.14));
                    if (tr.top < sr.top + padY) dy = tr.top - (sr.top + padY);
                    else if (tr.bottom > sr.bottom - padY) dy = Math.min(tr.top - (sr.top + padY), tr.bottom - (sr.bottom - padY));
                }
                if (canScrollX && sr.width > 0) {
                    const padX = Math.min(28, Math.round(sr.width * 0.14));
                    if (tr.left < sr.left + padX) dx = tr.left - (sr.left + padX);
                    else if (tr.right > sr.right - padX) dx = Math.min(tr.left - (sr.left + padX), tr.right - (sr.right - padX));
                }
                if (dy !== 0 || dx !== 0) {
                    if (typeof cur.scrollBy === "function") cur.scrollBy({top: dy, left: dx, behavior});
                    else {
                        cur.scrollTop += dy;
                        cur.scrollLeft += dx;
                    }
                }
            }
        }
        cur = cur.parentElement;
    }

    const vh = window.innerHeight || document.documentElement.clientHeight || 0;
    const scroller = document.scrollingElement ?? document.documentElement;
    if (vh > 0 && scroller && scroller.scrollHeight > vh + 2) {
        const tr = target.getBoundingClientRect();
        const padY = Math.min(36, Math.round(vh * 0.15));
        let dy = 0;
        if (tr.top < padY) dy = tr.top - padY;
        else if (tr.bottom > vh - padY) dy = Math.min(tr.top - padY, tr.bottom - (vh - padY));
        if (dy !== 0) {
            if (typeof window.scrollBy === "function") window.scrollBy({top: dy, behavior});
            else scroller.scrollTop += dy;
        }
    }
}

export function createLabHighlightOverlay(options: LabHighlightOverlayOptions): LabHighlightOverlay {
    let host: HTMLDivElement | null = null;
    let stageEl: HTMLDivElement | null = null;
    let veilPath: SVGPathElement | null = null;
    let boxesWrap: HTMLDivElement | null = null;
    let badgeEl: HTMLDivElement | null = null;

    let activeSpec: {selector: string; label: string; pinned: boolean; invScale: number} | null = null;
    let activeElements: Element[] = [];
    let rafId: number | null = null;
    let hideTimer: ReturnType<typeof setTimeout> | null = null;
    let resizeObserver: ResizeObserver | null = null;
    let listenersBound = false;

    function ensureMounted(): void {
        if (typeof document === "undefined") return;
        if (host && host.isConnected) {
            host.dataset.theme = currentAppearance();
            return;
        }
        host = document.createElement("div");
        host.setAttribute("data-nbdev-highlight-host", "true");
        host.dataset.theme = currentAppearance();
        const shadow = host.attachShadow({mode: "open"});

        const style = document.createElement("style");
        style.textContent = HIGHLIGHT_SHADOW_STYLE;

        stageEl = document.createElement("div");
        stageEl.className = "hl-stage";
        stageEl.setAttribute("data-visible", "false");

        const veilSvg = document.createElementNS(SVG_NS, "svg");
        veilSvg.setAttribute("class", "hl-veil");
        veilSvg.setAttribute("aria-hidden", "true");
        veilPath = document.createElementNS(SVG_NS, "path");
        veilPath.setAttribute("fill-rule", "evenodd");
        veilSvg.append(veilPath);

        boxesWrap = document.createElement("div");
        badgeEl = document.createElement("div");
        badgeEl.className = "hl-badge";
        badgeEl.hidden = true;

        stageEl.append(veilSvg, boxesWrap, badgeEl);
        shadow.append(style, stageEl);
        (document.documentElement ?? document.body).append(host);

        if (!listenersBound && typeof window !== "undefined") {
            listenersBound = true;
            window.addEventListener("scroll", scheduleRender, {capture: true, passive: true});
            window.addEventListener("resize", scheduleRender, {passive: true});
        }
    }

    function isEligibleTarget(el: Element): boolean {
        if (el.closest("[data-nbdev-highlight-host], [data-lab-embed-error], [data-lab-embed-loading]")) return false;
        const stageRoot = options.getStageRoot();
        const overlayRoot = options.getOverlayRoot();
        const inStage = stageRoot !== null && stageRoot.contains(el) && el !== stageRoot;
        const inOverlay = overlayRoot !== null && overlayRoot.contains(el) && el !== overlayRoot;
        const inPortal = el.closest(PORTAL_SELECTOR) !== null;
        if (!inStage && !inOverlay && !inPortal) return false;

        if (el instanceof HTMLElement && el.hidden) return false;
        if (typeof getComputedStyle === "function") {
            const cs = getComputedStyle(el);
            if (cs.display === "none" || cs.visibility === "hidden" || cs.visibility === "collapse" || Number.parseFloat(cs.opacity) === 0) {
                return false;
            }
        }
        const rect = el.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0;
    }

    function queryTargets(selector: string): Element[] {
        if (typeof document === "undefined") return [];
        try {
            return [...document.querySelectorAll(selector)].filter(isEligibleTarget);
        } catch {
            return [];
        }
    }

    function boxShadowFor(invScale: number, dark: boolean): string {
        const keyline = `${(1 * invScale).toFixed(2)}px`;
        const halo = `${(4 * invScale).toFixed(2)}px`;
        if (dark) {
            return `inset 0 0 0 ${keyline} rgba(12, 16, 22, 0.88), 0 0 0 ${halo} rgba(94, 168, 255, 0.24), 0 8px 22px rgba(0, 0, 0, 0.42)`;
        }
        return `inset 0 0 0 ${keyline} rgba(255, 255, 255, 0.82), 0 0 0 ${halo} rgba(26, 108, 224, 0.2), 0 6px 18px rgba(26, 108, 224, 0.16)`;
    }

    function renderNow(): void {
        rafId = null;
        if (!stageEl || !veilPath || !boxesWrap || !badgeEl || !host || !activeSpec) return;

        const live = activeElements.filter((el) => el.isConnected && isEligibleTarget(el));
        if (live.length === 0) {
            stageEl.setAttribute("data-visible", "false");
            return;
        }

        const dark = currentAppearance() === "dark";
        host.dataset.theme = dark ? "dark" : "light";
        const inv = activeSpec.invScale;
        const vw = Math.max(1, (typeof window !== "undefined" ? window.innerWidth : 0) || document.documentElement.clientWidth || 1024);
        const vh = Math.max(1, (typeof window !== "undefined" ? window.innerHeight : 0) || document.documentElement.clientHeight || 768);
        const pad = 3 * inv;
        const borderW = `${(2 * inv).toFixed(2)}px`;
        const borderR = `${(7 * inv).toFixed(2)}px`;
        const shadowCss = boxShadowFor(inv, dark);

        let d = `M 0 0 H ${vw} V ${vh} H 0 Z`;
        boxesWrap.replaceChildren();
        const rects: Array<{left: number; top: number; width: number; height: number}> = [];

        for (const el of live.slice(0, 12)) {
            const r = el.getBoundingClientRect();
            const bx = r.left - pad;
            const by = r.top - pad;
            const bw = r.width + pad * 2;
            const bh = r.height + pad * 2;
            rects.push({left: bx, top: by, width: bw, height: bh});
            d += ` ${roundedHolePath(bx, by, bw, bh, 7 * inv)}`;

            const box = document.createElement("div");
            box.className = "hl-box";
            box.setAttribute("data-lab-highlight-box", "true");
            box.setAttribute("data-pinned", activeSpec.pinned ? "true" : "false");
            box.style.left = `${bx}px`;
            box.style.top = `${by}px`;
            box.style.width = `${bw}px`;
            box.style.height = `${bh}px`;
            box.style.borderWidth = borderW;
            box.style.borderRadius = borderR;
            box.style.boxShadow = shadowCss;
            boxesWrap.append(box);
        }
        veilPath.setAttribute("d", d);

        const primary = rects[0]!;
        const text = activeSpec.label !== ""
            ? (live.length > 1 ? `${activeSpec.label} · ${live.length} 处` : activeSpec.label)
            : (live.length > 1 ? `${live.length} 处匹配` : "");

        if (text !== "") {
            badgeEl.replaceChildren();
            if (activeSpec.pinned) {
                const dot = document.createElement("span");
                dot.className = "hl-pin-dot";
                badgeEl.append(dot);
            }
            const span = document.createElement("span");
            span.textContent = text;
            badgeEl.append(span);
            badgeEl.hidden = false;
            badgeEl.style.transform = inv === 1 ? "" : `scale(${inv})`;

            const rawW = badgeEl.offsetWidth || Math.min(260, text.length * 12 + 20);
            const rawH = badgeEl.offsetHeight || 22;
            const scaledW = rawW * inv;
            const scaledH = rawH * inv;
            const gap = 6 * inv;
            const edge = 6 * inv;

            let top = primary.top - scaledH - gap;
            if (top < edge) {
                top = primary.top + primary.height + gap;
                if (top + scaledH > vh - edge) {
                    top = Math.max(edge, primary.top + edge);
                }
            }
            const left = Math.min(Math.max(edge, primary.left), Math.max(edge, vw - scaledW - edge));
            badgeEl.style.left = `${left}px`;
            badgeEl.style.top = `${top}px`;
        } else {
            badgeEl.hidden = true;
        }

        stageEl.setAttribute("data-visible", "true");
    }

    function scheduleRender(): void {
        if (activeElements.length === 0 || rafId !== null) return;
        if (typeof requestAnimationFrame === "function") {
            rafId = requestAnimationFrame(renderNow);
        } else {
            renderNow();
        }
    }

    function clear(): void {
        activeSpec = null;
        activeElements = [];
        resizeObserver?.disconnect();
        if (rafId !== null && typeof cancelAnimationFrame === "function") {
            cancelAnimationFrame(rafId);
            rafId = null;
        }
        if (!stageEl) return;
        stageEl.setAttribute("data-visible", "false");
        if (hideTimer !== null) clearTimeout(hideTimer);
        const resetDom = () => {
            hideTimer = null;
            if (activeElements.length === 0) {
                boxesWrap?.replaceChildren();
                if (badgeEl) badgeEl.hidden = true;
                veilPath?.setAttribute("d", "");
            }
        };
        if (isReducedMotion()) resetDom();
        else hideTimer = setTimeout(resetDom, 140);
    }

    function highlight(req: LabHighlightRequest): number {
        const selector = typeof req.selector === "string" ? req.selector.trim() : "";
        if (selector === "") {
            clear();
            return 0;
        }
        if (hideTimer !== null) {
            clearTimeout(hideTimer);
            hideTimer = null;
        }
        const matched = queryTargets(selector);
        if (matched.length === 0) {
            clear();
            return 0;
        }

        const rawScale = typeof req.scale === "number" && Number.isFinite(req.scale) && req.scale > 0 ? req.scale : 1;
        const invScale = rawScale < 0.995 ? Math.min(2.6, 1 / rawScale) : 1;
        activeSpec = {
            selector,
            label: typeof req.label === "string" ? req.label.trim() : "",
            pinned: req.pinned === true,
            invScale,
        };
        activeElements = matched;

        ensureMounted();
        if (req.scrollIntoView !== false) {
            scrollIntoIframeViewOnly(matched[0]!);
        }
        resizeObserver?.disconnect();
        if (typeof ResizeObserver === "function") {
            resizeObserver = new ResizeObserver(scheduleRender);
            for (const el of matched.slice(0, 12)) resizeObserver.observe(el);
        }
        renderNow();
        return matched.length;
    }

    function reapply(): void {
        if (!activeSpec) return;
        const matched = queryTargets(activeSpec.selector);
        if (matched.length === 0) {
            clear();
            return;
        }
        activeElements = matched;
        resizeObserver?.disconnect();
        if (typeof ResizeObserver === "function") {
            resizeObserver = new ResizeObserver(scheduleRender);
            for (const el of matched.slice(0, 12)) resizeObserver.observe(el);
        }
        renderNow();
    }

    return {
        highlight,
        clear,
        reapply,
        syncAppearance() {
            if (host) host.dataset.theme = currentAppearance();
            if (activeElements.length > 0) renderNow();
        },
        destroy() {
            if (hideTimer !== null) {
                clearTimeout(hideTimer);
                hideTimer = null;
            }
            if (rafId !== null && typeof cancelAnimationFrame === "function") {
                cancelAnimationFrame(rafId);
                rafId = null;
            }
            if (listenersBound && typeof window !== "undefined") {
                listenersBound = false;
                window.removeEventListener("scroll", scheduleRender, {capture: true});
                window.removeEventListener("resize", scheduleRender);
            }
            resizeObserver?.disconnect();
            resizeObserver = null;
            activeSpec = null;
            activeElements = [];
            host?.remove();
            host = null;
            stageEl = null;
            veilPath = null;
            boxesWrap = null;
            badgeEl = null;
        },
    };
}
