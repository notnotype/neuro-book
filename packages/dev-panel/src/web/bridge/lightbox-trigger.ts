import type {ImageAgentMarksSnapshot} from "./agent-marks.js";
import type {LightboxImageItem, LightboxMark} from "./protocol.js";
import {buildElementSelector, isBridgeElement} from "./selector.js";

/**
 * 评审板页内图片放大触发器（t27 阶段 4）：
 * - 普通图片缺省可点、也可按键盘回车/空格放大；
 * - 绝不抢页面自己处理的点击：链接、按钮、选项、`onclick`、`data-nbdev-no-zoom` 的图片一律跳过；页面用事件委托处理点击时
 *   平台事先看不出来，所以点击后等一会儿再决定：页面调了 `preventDefault()`、打开了 `<dialog>`、换掉了这张图，
 *   或在图上盖了东西（自己的看图层），就让开；
 * - 页面自己的看图层里的图不再套一层平台的放大层；
 * - 自动识别 `data-nbdev-compare` 包住的两张对比图（如定稿与真机）并关联同伴索引；
 * - 收集整页可放大画廊（含每张图上的 Agent 标注）发给宿主弹出全窗 Lightbox，关闭后还焦点给原图。
 */

export type LightboxTriggerOptions = {
    getSubpage: () => string | null;
    isAnnotateMode: () => boolean;
    getMarksForImage: (img: HTMLImageElement) => ImageAgentMarksSnapshot | null;
    onOpen: (gallery: LightboxImageItem[], activeIndex: number) => void;
};

export type LightboxTriggerController = {
    init: () => void;
    refreshZoomableHints: () => void;
    restoreFocus: () => void;
};

const INTERACTIVE_ANCESTOR = 'a[href], button, label, summary, [role="button"], [role="link"], [onclick], [data-nbdev-option], [data-nbdev-no-zoom]';

const ZOOM_STYLE = `
img[data-nbdev-zoomable="true"] { cursor: zoom-in; }
img[data-nbdev-zoomable="true"]:focus-visible { outline: 2px solid #1d5fd1; outline-offset: 2px; border-radius: 4px; }
`;

/**
 * 点击到决定要不要开放大层之间的等待：页面的委托监听与它在同一次派发里同步跑完，这段时间另外留给放在下一帧渲染的页面。
 */
export const TAKEOVER_CHECK_MS = 50;

/**
 * `img` 是否在一层盖住整个视口、下面还压着别的内容的 `position: fixed` 浮层里（页面自己的看图层）。
 * 整页本身就是固定布局时，它下面没有别的内容，不算。
 */
function insidePageOverlay(img: HTMLImageElement): boolean {
    if (typeof document.elementsFromPoint !== "function") return false;
    const width = document.documentElement.clientWidth;
    const height = document.documentElement.clientHeight;
    for (let node = img.parentElement; node && node !== document.body && node !== document.documentElement; node = node.parentElement) {
        if (getComputedStyle(node).position !== "fixed") continue;
        const rect = node.getBoundingClientRect();
        if (rect.width < width * 0.9 || rect.height < height * 0.9 || width === 0) continue;
        const layer = node;
        const center = img.getBoundingClientRect();
        const below = document.elementsFromPoint(center.x + center.width / 2, center.y + center.height / 2);
        if (below.some((element) => element !== document.body && element !== document.documentElement && !layer.contains(element) && !isBridgeElement(element))) return true;
    }
    return false;
}

export function isZoomableImage(img: HTMLImageElement): boolean {
    if (!img.isConnected) return false;
    const rawSrc = img.currentSrc || img.getAttribute("src")?.trim() || "";
    if (rawSrc === "") return false;
    if (isBridgeElement(img)) return false;
    if (img.onclick !== null || img.hasAttribute("onclick")) return false;
    if (img.closest(INTERACTIVE_ANCESTOR) !== null) return false;
    if (insidePageOverlay(img)) return false;

    const rect = img.getBoundingClientRect();
    const hasLayout = rect.width > 0 && rect.height > 0;
    if (hasLayout && (rect.width < 48 || rect.height < 48)) {
        // 跳过小图标/小头像，但保留尚未载入的较大图片或明确大图。
        if ((img.naturalWidth === 0 || img.naturalWidth < 64) && (img.naturalHeight === 0 || img.naturalHeight < 64)) {
            return false;
        }
    }
    const attrW = Number(img.getAttribute("width"));
    const attrH = Number(img.getAttribute("height"));
    if (Number.isFinite(attrW) && attrW > 0 && attrW < 40 && Number.isFinite(attrH) && attrH > 0 && attrH < 40) {
        return false;
    }
    return true;
}

function captionForImage(img: HTMLImageElement): string | null {
    const fig = img.closest("figure");
    const cap = fig?.querySelector("figcaption")?.textContent?.replace(/\s+/gu, " ").trim() ?? "";
    if (cap !== "") return cap.slice(0, 120);
    const alt = img.getAttribute("alt")?.replace(/\s+/gu, " ").trim() ?? "";
    if (alt !== "") return alt.slice(0, 120);
    return null;
}

function resolveImageSrc(img: HTMLImageElement): string {
    const raw = img.currentSrc || img.getAttribute("src") || "";
    try {
        return new URL(raw, document.baseURI).href;
    } catch {
        return raw;
    }
}

export function createLightboxTrigger(options: LightboxTriggerOptions): LightboxTriggerController {
    let lastTriggerImg: HTMLImageElement | null = null;
    let openDialogsBeforeClick = 0;
    let initialized = false;

    function injectStyle(): void {
        if (document.querySelector("style[data-nbdev-zoom-style]")) return;
        const style = document.createElement("style");
        style.setAttribute("data-nbdev-zoom-style", "true");
        style.textContent = ZOOM_STYLE;
        (document.head ?? document.documentElement).append(style);
    }

    function refreshZoomableHints(): void {
        const images = [...document.querySelectorAll<HTMLImageElement>("img")];
        for (const img of images) {
            const zoomable = isZoomableImage(img);
            if (zoomable) {
                img.setAttribute("data-nbdev-zoomable", "true");
                if (!img.hasAttribute("tabindex")) img.tabIndex = 0;
                if (!img.hasAttribute("aria-haspopup")) img.setAttribute("aria-haspopup", "dialog");
            } else if (img.getAttribute("data-nbdev-zoomable") === "true") {
                img.removeAttribute("data-nbdev-zoomable");
                if (img.getAttribute("aria-haspopup") === "dialog") img.removeAttribute("aria-haspopup");
            }
        }
    }

    function buildGallery(clicked: HTMLImageElement): {gallery: LightboxImageItem[]; activeIndex: number} | null {
        const images = [...document.querySelectorAll<HTMLImageElement>("img")].filter(isZoomableImage);
        const activeIndex = images.indexOf(clicked);
        if (activeIndex < 0) return null;

        const indexOfImg = new Map<HTMLImageElement, number>();
        images.forEach((img, idx) => indexOfImg.set(img, idx));

        // 识别每个 `data-nbdev-compare` 容器内的前两张可放大图，建立左右同伴关系。
        const comparePairs = new Map<number, {partner: number; role: "left" | "right"}>();
        for (const container of document.querySelectorAll<HTMLElement>("[data-nbdev-compare]")) {
            const members = [...container.querySelectorAll<HTMLImageElement>("img")].filter((img) => indexOfImg.has(img));
            if (members.length < 2) continue;
            const leftIdx = indexOfImg.get(members[0]!)!;
            const rightIdx = indexOfImg.get(members[1]!)!;
            if (!comparePairs.has(leftIdx) && !comparePairs.has(rightIdx)) {
                comparePairs.set(leftIdx, {partner: rightIdx, role: "left"});
                comparePairs.set(rightIdx, {partner: leftIdx, role: "right"});
            }
        }

        const subpage = options.getSubpage();
        const gallery: LightboxImageItem[] = images.map((img, idx) => {
            const marksSnap = options.getMarksForImage(img);
            const agentMarks: LightboxMark[] = (marksSnap?.marks ?? []).map((m) => ({
                markId: m.markId,
                key: m.key,
                categoryId: m.category.id,
                color: m.color,
                box: m.box,
                label: m.label,
                reason: m.reason,
                suggestion: m.suggestion,
            }));
            const pair = comparePairs.get(idx) ?? null;
            return {
                src: resolveImageSrc(img),
                alt: img.getAttribute("alt") ?? "",
                caption: captionForImage(img),
                selector: buildElementSelector(img, document),
                page: subpage,
                naturalWidth: img.naturalWidth || Math.round(img.getBoundingClientRect().width) || 0,
                naturalHeight: img.naturalHeight || Math.round(img.getBoundingClientRect().height) || 0,
                agentMarks,
                hiddenCategories: marksSnap?.hiddenCategories ?? [],
                comparePartnerIndex: pair ? pair.partner : null,
                compareRole: pair ? pair.role : null,
            };
        });

        return {gallery, activeIndex};
    }

    function triggerFor(img: HTMLImageElement): void {
        const built = buildGallery(img);
        if (!built) return;
        lastTriggerImg = img;
        options.onOpen(built.gallery, built.activeIndex);
    }

    function init(): void {
        if (initialized) return;
        initialized = true;
        injectStyle();
        refreshZoomableHints();

        // 捕获阶段记下点击前的样子（页面的监听还没跑），过一会儿与点击后比。
        let before: {dialogs: number; hit: Element | null} = {dialogs: 0, hit: null};
        let pending: ReturnType<typeof setTimeout> | null = null;
        const hitAt = (x: number, y: number) => (typeof document.elementFromPoint === "function" ? document.elementFromPoint(x, y) : null);
        document.addEventListener("click", (event) => {
            before = {dialogs: document.querySelectorAll("dialog[open]").length, hit: hitAt(event.clientX, event.clientY)};
        }, true);

        document.addEventListener("click", (event) => {
            if (event.defaultPrevented || options.isAnnotateMode()) return;
            if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
            if (!(event.target instanceof HTMLImageElement)) return;
            const img = event.target;
            if (!isZoomableImage(img)) return;
            const {clientX, clientY} = event;
            const {dialogs, hit} = before;
            if (pending !== null) clearTimeout(pending);
            pending = setTimeout(() => {
                pending = null;
                // `stopPropagation` 挡不住这里，但 `preventDefault` 可能是排在后面的监听调的。
                if (event.defaultPrevented || options.isAnnotateMode() || !img.isConnected) return;
                if (document.querySelectorAll("dialog[open]").length > dialogs) return;
                if (hit === img && hitAt(clientX, clientY) !== img) return;
                triggerFor(img);
            }, TAKEOVER_CHECK_MS);
        }, false);

        document.addEventListener("keydown", (event) => {
            if (event.defaultPrevented || options.isAnnotateMode()) return;
            if (event.key !== "Enter" && event.key !== " ") return;
            if (!(event.target instanceof HTMLImageElement)) return;
            const img = event.target;
            if (!isZoomableImage(img)) return;
            event.preventDefault();
            triggerFor(img);
        }, false);

        if (typeof MutationObserver !== "undefined" && document.body) {
            const mo = new MutationObserver(() => refreshZoomableHints());
            mo.observe(document.body, {subtree: true, childList: true});
        }
    }

    return {
        init,
        refreshZoomableHints,
        restoreFocus() {
            if (lastTriggerImg?.isConnected) lastTriggerImg.focus({preventScroll: true});
        },
    };
}
