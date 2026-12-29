import type {AnnotationTarget, PercentBox} from "../../core/annotations.js";

/**
 * 标注定位引擎（t27）：把页面元素或拖拽框转换成跨滚动、改窗宽、换看法与刷新后仍能找回的稳定锚点，
 * 并在页面变动后重新解析出实时视口矩形。全部是纯 DOM 函数，可在 jsdom 下直接单测。
 */

const STABLE_ATTRS = [
    "data-nbdev-question",
    "data-nbdev-option",
    "data-nbdev-marks",
    "data-nbdev-lab",
    "data-testid",
    "data-nav",
    "data-action",
    "data-open-delegate",
    "data-bot",
    "data-k",
    "name",
] as const;

const OVERLAY_ATTR = "data-nbdev-overlay-host";
const ANSWER_ATTR = "data-nbdev-answer";

export type SimpleRect = {left: number; top: number; width: number; height: number};

/** 兼容 jsdom 与旧环境的 CSS 标识符转义。 */
export function escapeCssIdent(value: string): string {
    if (typeof CSS !== "undefined" && typeof CSS.escape === "function") return CSS.escape(value);
    return value.replace(/([^\w-])/gu, "\\$1").replace(/^(\d)/u, "\\3$1 ");
}

function escapeAttrValue(value: string): string {
    return value.replace(/\\/gu, "\\\\").replace(/"/gu, '\\"');
}

function isUniqueSelector(doc: Document, selector: string, target: Element): boolean {
    try {
        const list = doc.querySelectorAll(selector);
        return list.length === 1 && list[0] === target;
    } catch {
        return false;
    }
}

export function isBridgeElement(el: Element | null): boolean {
    if (!el) return false;
    return el.closest(`[${OVERLAY_ATTR}], [${ANSWER_ATTR}], [data-nbdev-highlight-host], [data-nbdev-ref-tooltip], [data-nbdev-marks-popover], [data-nbdev-opt-ui], [data-nbdev-lab-controls], .nbdev-mk-overlay`) !== null;
}

/**
 * 为元素生成稳定 CSS 选择器：
 * 1. 优先唯一 `#id`；
 * 2. 其次唯一稳定属性（`data-nbdev-*`、`data-testid`、`data-nav`、`img[src]` 等）；
 * 3. 再沿祖先生成到最近唯一锚点或 `body` 的 `tag:nth-of-type(n)` 路径。
 */
export function buildElementSelector(el: Element, doc: Document = el.ownerDocument): string {
    const tag = el.tagName.toLowerCase();
    if (tag === "body") return "body";
    if (tag === "html") return "html";

    const id = el.getAttribute("id")?.trim() ?? "";
    if (id !== "" && !id.startsWith("nbdev-")) {
        const sel = `#${escapeCssIdent(id)}`;
        if (isUniqueSelector(doc, sel, el)) return sel;
    }

    for (const attr of STABLE_ATTRS) {
        const val = el.getAttribute(attr);
        if (val === null || val.trim() === "" || val.length > 120) continue;
        const sel = `${tag}[${attr}="${escapeAttrValue(val)}"]`;
        if (isUniqueSelector(doc, sel, el)) return sel;
    }

    if (tag === "img") {
        const src = el.getAttribute("src")?.trim() ?? "";
        if (src !== "" && !src.startsWith("data:") && src.length <= 200) {
            const sel = `img[src="${escapeAttrValue(src)}"]`;
            if (isUniqueSelector(doc, sel, el)) return sel;
        }
    }

    const parts: string[] = [];
    let current: Element | null = el;
    while (current && current.tagName.toLowerCase() !== "html") {
        const curTag = current.tagName.toLowerCase();
        if (curTag === "body") {
            parts.unshift("body");
            break;
        }
        const curId = current.getAttribute("id")?.trim() ?? "";
        if (curId !== "" && !curId.startsWith("nbdev-")) {
            const anchor = `#${escapeCssIdent(curId)}`;
            if (isUniqueSelector(doc, anchor, current)) {
                parts.unshift(anchor);
                const candidate = parts.join(" > ");
                if (isUniqueSelector(doc, candidate, el)) return candidate;
            }
        }
        let foundUniqueAttr = false;
        if (current !== el) {
            for (const attr of STABLE_ATTRS) {
                const val = current.getAttribute(attr);
                if (val === null || val.trim() === "" || val.length > 120) continue;
                const anchor = `${curTag}[${attr}="${escapeAttrValue(val)}"]`;
                if (isUniqueSelector(doc, anchor, current)) {
                    parts.unshift(anchor);
                    foundUniqueAttr = true;
                    break;
                }
            }
            if (foundUniqueAttr) {
                const candidate = parts.join(" > ");
                if (isUniqueSelector(doc, candidate, el)) return candidate;
                break;
            }
        }

        const parent: Element | null = current.parentElement;
        if (!parent) {
            parts.unshift(curTag);
            break;
        }
        const sameTagSiblings = [...parent.children].filter((child) => child.tagName === current!.tagName && !isBridgeElement(child));
        const index = sameTagSiblings.indexOf(current);
        const segment = sameTagSiblings.length <= 1 || index < 0 ? curTag : `${curTag}:nth-of-type(${index + 1})`;
        parts.unshift(segment);
        const candidate = parts.join(" > ");
        if (isUniqueSelector(doc, candidate, el)) return candidate;
        current = parent;
    }

    const selector = parts.join(" > ");
    return selector.length <= 480 ? selector : parts.slice(-8).join(" > ").slice(0, 480);
}

function collapseSpaces(text: string): string {
    return text.replace(/\s+/gu, " ").trim();
}

function fileBaseName(url: string): string {
    const clean = url.replace(/[?#].*$/u, "");
    const seg = clean.split("/").at(-1) ?? clean;
    try {
        return decodeURIComponent(seg);
    } catch {
        return seg;
    }
}

/** 提取元素的简短代表文字（供列表与 `nbdev answers` 直接给人/Agent 读，最多 80 字）。 */
export function extractElementExcerpt(el: Element): string {
    const labEl = el.hasAttribute("data-nbdev-lab") ? el : el.closest("[data-nbdev-lab]");
    if (labEl && (el === labEl || el.hasAttribute("data-nbdev-lab-shield"))) {
        const comp = collapseSpaces(labEl.getAttribute("data-nbdev-lab") ?? "");
        const scene = collapseSpaces(labEl.getAttribute("data-scene") ?? "");
        if (comp !== "") return (scene !== "" ? `Lab: ${comp} (${scene})` : `Lab: ${comp}`).slice(0, 80);
    }
    const tag = el.tagName.toLowerCase();
    if (tag === "img") {
        const alt = collapseSpaces(el.getAttribute("alt") ?? "");
        if (alt !== "") return alt.slice(0, 80);
        const caption = collapseSpaces(el.closest("figure")?.querySelector("figcaption")?.textContent ?? "");
        if (caption !== "") return caption.slice(0, 80);
        const src = el.getAttribute("src")?.trim() ?? "";
        if (src !== "" && !src.startsWith("data:")) return fileBaseName(src).slice(0, 80);
        return "图片";
    }
    if (tag === "figure") {
        const caption = collapseSpaces(el.querySelector("figcaption")?.textContent ?? "");
        if (caption !== "") return caption.slice(0, 80);
        const img = el.querySelector("img");
        if (img) return extractElementExcerpt(img);
    }
    const aria = collapseSpaces(el.getAttribute("aria-label") ?? "");
    if (aria !== "") return aria.slice(0, 80);

    // 收集文本时跳过注入的答题控件与标注覆盖层。
    const cloneText = (node: Node): string => {
        if (node.nodeType === 3) return node.nodeValue ?? "";
        if (node.nodeType !== 1) return "";
        const element = node as Element;
        const name = element.tagName.toLowerCase();
        if (name === "script" || name === "style" || name === "noscript" || element.hasAttribute(OVERLAY_ATTR) || element.hasAttribute(ANSWER_ATTR) || element.hasAttribute("data-nbdev-opt-ui")) return "";
        let out = "";
        for (const child of element.childNodes) {
            out += cloneText(child);
            if (out.length > 240) break;
        }
        return `${out} `;
    };
    const text = collapseSpaces(cloneText(el));
    if (text !== "") return text.length > 80 ? `${text.slice(0, 79)}…` : text;
    const title = collapseSpaces(el.getAttribute("title") ?? "");
    if (title !== "") return title.slice(0, 80);
    return tag;
}

function round2(value: number): number {
    return Math.round(value * 100) / 100;
}

function clamp(value: number, min: number, max: number): number {
    return Math.min(max, Math.max(min, value));
}

function intersectionArea(a: SimpleRect, b: SimpleRect): number {
    const left = Math.max(a.left, b.left);
    const top = Math.max(a.top, b.top);
    const right = Math.min(a.left + a.width, b.left + b.width);
    const bottom = Math.min(a.top + a.height, b.top + b.height);
    if (right <= left || bottom <= top) return 0;
    return (right - left) * (bottom - top);
}

/** 把拖拽矩形换算成相对锚点矩形的 0..100 百分比盒。 */
export function rectToPercentBox(selection: SimpleRect, anchor: SimpleRect): PercentBox {
    if (anchor.width <= 0 || anchor.height <= 0) return {x: 0, y: 0, w: 100, h: 100};
    const x1 = clamp(((selection.left - anchor.left) / anchor.width) * 100, 0, 99.5);
    const y1 = clamp(((selection.top - anchor.top) / anchor.height) * 100, 0, 99.5);
    const x2 = clamp(((selection.left + selection.width - anchor.left) / anchor.width) * 100, x1 + 0.5, 100);
    const y2 = clamp(((selection.top + selection.height - anchor.top) / anchor.height) * 100, y1 + 0.5, 100);
    return {x: round2(x1), y: round2(y1), w: round2(x2 - x1), h: round2(y2 - y1)};
}

function lowestCommonAncestor(elements: readonly Element[], fallback: Element): Element {
    if (elements.length === 0) return fallback;
    const ancestors = (el: Element): Element[] => {
        const chain: Element[] = [];
        let cur: Element | null = el;
        while (cur) {
            chain.unshift(cur);
            cur = cur.parentElement;
        }
        return chain;
    };
    let common = ancestors(elements[0]!);
    for (let i = 1; i < elements.length; i += 1) {
        const next = ancestors(elements[i]!);
        let k = 0;
        while (k < common.length && k < next.length && common[k] === next[k]) k += 1;
        common = common.slice(0, k);
        if (common.length === 0) return fallback;
    }
    const chosen = common.at(-1) ?? fallback;
    return chosen.tagName.toLowerCase() === "html" ? fallback : chosen;
}

/**
 * 为拖拽框选的任意区域选择最佳锚点元素并计算相对百分比位置：
 * - 若拖拽主要落在某张 `<img>` 内，直接锚到这张图（缩放、改宽、放大看图完全共用同一套百分比框）；
 * - 否则找包住选区各采样点的最近公共祖先元素（退回 `body`），记录相对它的百分比框。
 */
export function anchorFromDragRect(
    selection: SimpleRect,
    doc: Document,
    ignore: (el: Element) => boolean = isBridgeElement,
): {selector: string; tag: string; excerpt: string; box: PercentBox} {
    const selArea = Math.max(1, selection.width * selection.height);
    const cx = selection.left + selection.width / 2;
    const cy = selection.top + selection.height / 2;

    // 1. 优先检查图片：图上框选直接锚定到 <img>，放大看图时零偏差对齐。
    let bestImg: {el: Element; rect: SimpleRect; ratio: number} | null = null;
    for (const img of doc.querySelectorAll("img")) {
        if (ignore(img)) continue;
        const r = img.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) continue;
        const area = intersectionArea(selection, r);
        const ratio = area / selArea;
        const centerInside = cx >= r.left && cx <= r.left + r.width && cy >= r.top && cy <= r.top + r.height;
        if ((ratio >= 0.5 || (centerInside && ratio >= 0.25)) && (!bestImg || ratio > bestImg.ratio)) {
            bestImg = {el: img, rect: r, ratio};
        }
    }
    if (bestImg) {
        return {
            selector: buildElementSelector(bestImg.el, doc),
            tag: "img",
            excerpt: extractElementExcerpt(bestImg.el),
            box: rectToPercentBox(selection, bestImg.rect),
        };
    }

    // 1.5 优先检查 Lab 真机画布：在标注护罩上拖拽框选直接锚定到 `[data-nbdev-lab]`，记录精确相对百分比框。
    let bestLab: {el: Element; rect: SimpleRect; ratio: number} | null = null;
    for (const lab of doc.querySelectorAll("[data-nbdev-lab]")) {
        if (ignore(lab)) continue;
        const r = lab.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) continue;
        const area = intersectionArea(selection, r);
        const ratio = area / selArea;
        const centerInside = cx >= r.left && cx <= r.left + r.width && cy >= r.top && cy <= r.top + r.height;
        if ((ratio >= 0.5 || (centerInside && ratio >= 0.25)) && (!bestLab || ratio > bestLab.ratio)) {
            bestLab = {el: lab, rect: r, ratio};
        }
    }
    if (bestLab) {
        return {
            selector: buildElementSelector(bestLab.el, doc),
            tag: bestLab.el.tagName.toLowerCase(),
            excerpt: extractElementExcerpt(bestLab.el),
            box: rectToPercentBox(selection, bestLab.rect),
        };
    }

    // 2. 非图片区域：取四角与中心落到的最深非覆盖层元素，求最近公共祖先。
    const points: Array<[number, number]> = [
        [selection.left + 2, selection.top + 2],
        [selection.left + selection.width - 2, selection.top + 2],
        [selection.left + 2, selection.top + selection.height - 2],
        [selection.left + selection.width - 2, selection.top + selection.height - 2],
        [cx, cy],
    ];
    const sampled: Element[] = [];
    if (typeof doc.elementsFromPoint === "function") {
        for (const [px, py] of points) {
            const hit = doc.elementsFromPoint(px, py).find((candidate) => !ignore(candidate) && candidate.tagName.toLowerCase() !== "html");
            if (hit) sampled.push(hit);
        }
    }
    let anchor = lowestCommonAncestor(sampled, doc.body);
    // 确保锚点元素本身具有有效尺寸并基本包住选区；否则往上爬一层。
    while (anchor !== doc.body && anchor.parentElement && anchor.parentElement.tagName.toLowerCase() !== "html") {
        const r = anchor.getBoundingClientRect();
        if (r.width >= 8 && r.height >= 8 && intersectionArea(selection, r) / selArea >= 0.75) break;
        anchor = anchor.parentElement;
    }
    const anchorRect = anchor.getBoundingClientRect();
    const validAnchorRect = anchorRect.width > 0 && anchorRect.height > 0 ? anchorRect : {left: 0, top: 0, width: Math.max(1, doc.documentElement.clientWidth), height: Math.max(1, doc.documentElement.clientHeight)};
    const box = rectToPercentBox(selection, validAnchorRect);
    const sampleText = sampled.map(extractElementExcerpt).find((text) => text !== "" && text !== "div" && text !== "body");
    const excerpt = sampleText ?? extractElementExcerpt(anchor);
    return {
        selector: buildElementSelector(anchor, doc),
        tag: anchor.tagName.toLowerCase(),
        excerpt,
        box,
    };
}

/** 把标注目标解析成当前视口里的实时矩形；元素已被删掉或隐藏时返回 null。 */
export function resolveAnnotationRect(target: Pick<AnnotationTarget, "selector" | "box">, doc: Document): {element: Element; rect: SimpleRect} | null {
    if (!target.selector) return null;
    let element: Element | null = null;
    try {
        element = doc.querySelector(target.selector);
    } catch {
        return null;
    }
    if (!element || !element.isConnected) return null;
    const base = element.getBoundingClientRect();
    if (base.width <= 0 && base.height <= 0) return null;
    if (!target.box) {
        return {element, rect: {left: base.left, top: base.top, width: base.width, height: base.height}};
    }
    const {x, y, w, h} = target.box;
    return {
        element,
        rect: {
            left: base.left + (x / 100) * base.width,
            top: base.top + (y / 100) * base.height,
            width: Math.max(4, (w / 100) * base.width),
            height: Math.max(4, (h / 100) * base.height),
        },
    };
}

const KEYBOARD_TARGET_SELECTOR = [
    "h1", "h2", "h3", "h4", "figure", "img", "button", "a[href]", "section", "article",
    "header", "nav", "aside", "p", "li", "tr", "[data-nbdev-question]", "[data-nbdev-option]", "[data-action]",
].join(",");

/** 收集页面里可用键盘逐步选中的可见元素（按文档顺序，跳过覆盖层与零尺寸节点）。 */
export function collectKeyboardTargets(doc: Document, ignore: (el: Element) => boolean = isBridgeElement): Element[] {
    const view = doc.defaultView;
    const out: Element[] = [];
    for (const el of doc.querySelectorAll(KEYBOARD_TARGET_SELECTOR)) {
        if (ignore(el)) continue;
        if (view && typeof view.getComputedStyle === "function") {
            const style = view.getComputedStyle(el);
            if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") continue;
        }
        const rect = el.getBoundingClientRect();
        if (rect.width < 12 || rect.height < 12) continue;
        out.push(el);
    }
    return out;
}
