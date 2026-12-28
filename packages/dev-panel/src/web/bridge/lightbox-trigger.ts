import type {CardLightboxMeta, ImageAgentMarksSnapshot} from "./agent-marks.js";
import type {LightboxImageItem, LightboxMark} from "./protocol.js";
import {buildElementSelector, isBridgeElement} from "./selector.js";

/**
 * 评审板页内图片放大触发器（t27 阶段 4、t29 第 2 批）：
 * - 普通图片与局部裁切视口（`data-nbdev-crop`、`data-nbdev-marks-view="cards"`）缺省可点、也可按回车/空格直开整屏原图；
 * - 绝不抢页面自己处理的点击：链接、按钮、选项、`onclick`、`data-nbdev-no-zoom` 的图片一律跳过；页面用事件委托处理点击时
 *   平台事先看不出来，所以点击后等一会儿再决定：页面调了 `preventDefault()`、打开了 `<dialog>`、换掉了这张图，
 *   或在图上盖了东西（自己的看图层），就让开；
 * - 页面自己的看图层里的图不再套一层平台的放大层；
 * - 自动识别 `data-nbdev-compare` 包住的两张对比图（含直配局部大图卡）并关联同伴索引，同时附带所属 `[data-nbdev-question]` 题号；
 * - 收集整页去重后的整屏画廊（含每张图上的 Agent 标注）发给宿主弹出全窗 Lightbox，关闭后还焦点给原触发元素。
 */

export type LightboxTriggerOptions = {
    getSubpage: () => string | null;
    isAnnotateMode: () => boolean;
    getMarksForImage: (img: HTMLImageElement) => ImageAgentMarksSnapshot | null;
    getCardLightboxMeta?: (img: HTMLImageElement) => CardLightboxMeta | null;
    onOpen: (gallery: LightboxImageItem[], activeIndex: number) => void;
};

export type LightboxTriggerController = {
    init: () => void;
    refreshZoomableHints: () => void;
    restoreFocus: () => void;
};

const INTERACTIVE_ANCESTOR = 'a[href], button, label, summary, [role="button"], [role="link"], [onclick], [data-nbdev-no-zoom]';

/**
 * 经典行内选项卡片（`[data-nbdev-option]`）整块可点选，不能被点开放大抢走点击；
 * 单行题条（`data-nbdev-layout="ribbon"`）里未被绑成行内单选/多选卡片的视觉选项容器只用来承接展示图，放行点开放大。
 */
function isBlockedByInteractiveOption(node: Element): boolean {
    const optionEl = node.closest<HTMLElement>("[data-nbdev-option]");
    if (!optionEl) return false;
    if (optionEl.hasAttribute("data-nbdev-opt-mode")) return true;
    const questionEl = optionEl.closest<HTMLElement>("[data-nbdev-question]");
    const layout = questionEl?.closest<HTMLElement>("[data-nbdev-layout]")?.getAttribute("data-nbdev-layout");
    return layout !== "ribbon";
}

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
    // 局部裁图视口自带 role="button" 以便键盘触发，不应被 INTERACTIVE_ANCESTOR 排除。
    const cropViewport = img.closest<HTMLElement>("[data-nbdev-crop-viewport]");
    if (cropViewport) {
        if (cropViewport.closest(INTERACTIVE_ANCESTOR) !== null && cropViewport.closest(INTERACTIVE_ANCESTOR) !== cropViewport) return false;
        const parentCheck = cropViewport.parentElement?.closest(INTERACTIVE_ANCESTOR);
        if (parentCheck !== null) return false;
        if (isBlockedByInteractiveOption(cropViewport)) return false;
        return !insidePageOverlay(img);
    }
    if (img.getAttribute("data-nbdev-marks-source") === "cards" || img.closest('[data-nbdev-marks-source="cards"]') !== null) return false;
    if (img.closest(INTERACTIVE_ANCESTOR) !== null) return false;
    if (isBlockedByInteractiveOption(img)) return false;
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

function questionIdForNode(node: Element): string | null {
    const q = node.closest<HTMLElement>("[data-nbdev-question]")?.getAttribute("data-nbdev-question")?.trim() ?? "";
    return q !== "" ? q : null;
}

export function createLightboxTrigger(options: LightboxTriggerOptions): LightboxTriggerController {
    let lastTriggerEl: HTMLElement | null = null;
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
            if (img.closest("[data-nbdev-crop-viewport]")) continue;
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
        const allImages = [...document.querySelectorAll<HTMLImageElement>("img")].filter(isZoomableImage);
        if (!allImages.includes(clicked)) return null;

        type SourceEntry = {
            img: HTMLImageElement;
            caption: string | null;
            marks: LightboxMark[];
            hiddenCategories: string[];
            questionId: string | null;
            partnerImg: HTMLImageElement | null;
            partnerRole: "left" | "right" | null;
        };

        const sources: SourceEntry[] = [];
        const indexOfSourceImg = new Map<HTMLImageElement, number>();
        const clickedCardMeta = options.getCardLightboxMeta?.(clicked) ?? null;
        const targetSourceImg = clickedCardMeta ? clickedCardMeta.sourceImg : clicked;

        const addSource = (entry: SourceEntry): number => {
            const existing = indexOfSourceImg.get(entry.img);
            if (existing !== undefined) return existing;
            const idx = sources.length;
            indexOfSourceImg.set(entry.img, idx);
            sources.push(entry);
            return idx;
        };

        const mapMarks = (marks: readonly {markId: string; key: string; category: {id: string}; color: string; box: LightboxMark["box"]; label: string; reason: string | null; suggestion: string | null}[]): LightboxMark[] =>
            marks.map((m) => ({
                markId: m.markId,
                key: m.key,
                categoryId: m.category.id,
                color: m.color,
                box: m.box,
                label: m.label,
                reason: m.reason,
                suggestion: m.suggestion,
            }));

        for (const img of allImages) {
            const cardMeta = options.getCardLightboxMeta?.(img) ?? null;
            if (cardMeta) {
                addSource({
                    img: cardMeta.sourceImg,
                    caption: cardMeta.caption,
                    marks: mapMarks(cardMeta.marks),
                    hiddenCategories: cardMeta.hiddenCategories,
                    questionId: questionIdForNode(cardMeta.sourceImg) ?? questionIdForNode(img),
                    partnerImg: cardMeta.partnerImg,
                    partnerRole: cardMeta.partnerRole,
                });
                continue;
            }
            const marksSnap = options.getMarksForImage(img);
            addSource({
                img,
                caption: captionForImage(img),
                marks: mapMarks(marksSnap?.marks ?? []),
                hiddenCategories: marksSnap?.hiddenCategories ?? [],
                questionId: questionIdForNode(img),
                partnerImg: null,
                partnerRole: null,
            });
        }

        const activeIndex = indexOfSourceImg.get(targetSourceImg) ?? -1;
        if (activeIndex < 0) return null;

        // 识别每个 `data-nbdev-compare` 容器内的前两张可放大原图，建立左右同伴关系；卡片视图已自带配对则直接复用。
        const comparePairs = new Map<number, {partner: number; role: "left" | "right"}>();
        for (let idx = 0; idx < sources.length; idx += 1) {
            const src = sources[idx]!;
            if (src.partnerImg && src.partnerRole) {
                const partnerIdx = indexOfSourceImg.get(src.partnerImg);
                if (partnerIdx !== undefined && partnerIdx !== idx) {
                    comparePairs.set(idx, {partner: partnerIdx, role: src.partnerRole});
                }
            }
        }
        for (const container of document.querySelectorAll<HTMLElement>("[data-nbdev-compare]")) {
            const members = [...container.querySelectorAll<HTMLImageElement>("img")]
                .map((img) => {
                    const meta = options.getCardLightboxMeta?.(img);
                    return meta ? meta.sourceImg : img;
                })
                .filter((img, i, arr) => indexOfSourceImg.has(img) && arr.indexOf(img) === i);
            if (members.length < 2) continue;
            const leftIdx = indexOfSourceImg.get(members[0]!)!;
            const rightIdx = indexOfSourceImg.get(members[1]!)!;
            if (!comparePairs.has(leftIdx) && !comparePairs.has(rightIdx)) {
                comparePairs.set(leftIdx, {partner: rightIdx, role: "left"});
                comparePairs.set(rightIdx, {partner: leftIdx, role: "right"});
            }
        }

        const subpage = options.getSubpage();
        const gallery: LightboxImageItem[] = sources.map((entry, idx) => {
            const img = entry.img;
            const pair = comparePairs.get(idx) ?? null;
            return {
                src: resolveImageSrc(img),
                alt: img.getAttribute("alt") ?? "",
                caption: entry.caption,
                selector: buildElementSelector(img, document),
                page: subpage,
                naturalWidth: img.naturalWidth || Math.round(img.getBoundingClientRect().width) || 0,
                naturalHeight: img.naturalHeight || Math.round(img.getBoundingClientRect().height) || 0,
                agentMarks: entry.marks,
                hiddenCategories: entry.hiddenCategories,
                comparePartnerIndex: pair ? pair.partner : null,
                compareRole: pair ? pair.role : null,
                questionId: entry.questionId,
                ...(idx === activeIndex && clickedCardMeta ? {initialMarkId: clickedCardMeta.focusMarkId} : {}),
            };
        });

        return {gallery, activeIndex};
    }

    function resolveTargetImage(target: EventTarget | null): {img: HTMLImageElement; focusEl: HTMLElement} | null {
        if (target instanceof HTMLImageElement) {
            const viewport = target.closest<HTMLElement>("[data-nbdev-crop-viewport]");
            return {img: target, focusEl: viewport ?? target};
        }
        if (target instanceof HTMLElement) {
            const viewport = target.closest<HTMLElement>("[data-nbdev-crop-viewport]");
            if (viewport) {
                const img = viewport.querySelector<HTMLImageElement>("img");
                if (img) return {img, focusEl: viewport};
            }
        }
        return null;
    }

    function triggerFor(img: HTMLImageElement, focusEl: HTMLElement = img): void {
        const built = buildGallery(img);
        if (!built) return;
        lastTriggerEl = focusEl;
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
            const resolved = resolveTargetImage(event.target);
            if (!resolved) return;
            const {img, focusEl} = resolved;
            if (!isZoomableImage(img)) return;
            const {clientX, clientY} = event;
            const {dialogs, hit} = before;
            if (pending !== null) clearTimeout(pending);
            pending = setTimeout(() => {
                pending = null;
                // `stopPropagation` 挡不住这里，但 `preventDefault` 可能是排在后面的监听调的。
                if (event.defaultPrevented || options.isAnnotateMode() || !img.isConnected) return;
                if (document.querySelectorAll("dialog[open]").length > dialogs) return;
                if ((hit === img || hit === focusEl) && hitAt(clientX, clientY) !== hit) return;
                triggerFor(img, focusEl);
            }, TAKEOVER_CHECK_MS);
        }, false);

        document.addEventListener("keydown", (event) => {
            if (event.defaultPrevented || options.isAnnotateMode()) return;
            if (event.key !== "Enter" && event.key !== " ") return;
            const resolved = resolveTargetImage(event.target);
            if (!resolved) return;
            const {img, focusEl} = resolved;
            if (!isZoomableImage(img)) return;
            event.preventDefault();
            triggerFor(img, focusEl);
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
            if (lastTriggerEl?.isConnected) lastTriggerEl.focus({preventScroll: true});
        },
    };
}
