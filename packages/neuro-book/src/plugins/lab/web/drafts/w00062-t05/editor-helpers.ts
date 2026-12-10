/**
 * 编辑器语言装配、虚拟定位锚点、主题色板解析与粘贴 HTML 清洗。
 * 不依赖 nbook 应用内部合同，便于后续平滑迁往 nb-site-novels-web 或共享包。
 */
import {onlyColor} from "@notnotype/nb-markdown-core";
import {builtinSyntaxes, coreSyntax, createMarkdownLanguage} from "@notnotype/nb-markdown/language";
import type {MarkdownLanguage} from "@notnotype/nb-markdown/language";
import {posToDOMRect} from "@tiptap/core";
import type {Editor} from "@tiptap/core";

import {isSiteAllowedHref, SITE_ALLOWED_DIALECTS} from "./model";
import type {PaletteSwatch} from "./model";

export interface VirtualAnchor {
    getBoundingClientRect: () => DOMRect;
    contextElement?: Element;
}

let sharedLanguage: MarkdownLanguage | null = null;

/** 站点章节语言单例：仅装配服务端净化器接受的 6 种方言与核心语法，关闭 YAML frontmatter。 */
export function getNovelsMarkdownLanguage(): MarkdownLanguage {
    if (sharedLanguage === null) {
        const selected = builtinSyntaxes()
            .filter((entry) => SITE_ALLOWED_DIALECTS.has(entry.name))
            .map((entry) => entry.syntax);
        sharedLanguage = createMarkdownLanguage([...selected, coreSyntax], {frontmatter: false});
    }
    return sharedLanguage;
}

const COMPACT_ANCHOR_MAX_WIDTH = 720;

/** 窄屏底条启用时预留底边安全间距，避免 AnchoredPopover / SuggestionMenu 被底部横滑工具条遮住。 */
function clampRectToCompactSafeArea(rect: DOMRect, contextElement: Element | null, bottomReservePx: number, centerX: boolean): DOMRect {
    if (contextElement === null) return rect;
    const container = contextElement.getBoundingClientRect();
    if (container.width <= 0 || container.width > COMPACT_ANCHOR_MAX_WIDTH) return rect;
    const safeTop = container.top + 8;
    const safeBottom = Math.max(safeTop + 24, container.bottom - bottomReservePx - 8);
    const clampedTop = Math.min(Math.max(rect.top, safeTop), safeBottom - Math.min(rect.height, 24));
    const clampedHeight = Math.max(1, Math.min(rect.height, safeBottom - clampedTop));
    if (centerX) {
        return new DOMRect(container.left + container.width / 2, clampedTop, 0, clampedHeight);
    }
    const left = Math.min(Math.max(rect.left, container.left + 12), Math.max(container.left + 12, container.right - 232));
    return new DOMRect(left, clampedTop, rect.width, clampedHeight);
}

export function createSelectionAnchor(editor: Editor, contextElement: Element | null, bottomReservePx = 0): VirtualAnchor {
    return {
        getBoundingClientRect: () => {
            const {from, to} = editor.state.selection;
            return clampRectToCompactSafeArea(posToDOMRect(editor.view, from, to), contextElement, bottomReservePx, true);
        },
        ...(contextElement === null ? {} : {contextElement}),
    };
}

export function createPosAnchor(editor: Editor, contextElement: Element | null, readPos: () => number, bottomReservePx = 0): VirtualAnchor {
    return {
        getBoundingClientRect: () => {
            const max = editor.state.doc.content.size;
            const clamped = Math.max(0, Math.min(readPos(), max));
            const rect = posToDOMRect(editor.view, clamped, clamped);
            return clampRectToCompactSafeArea(rect, contextElement, bottomReservePx, false);
        },
        ...(contextElement === null ? {} : {contextElement}),
    };
}

function leftOnLine(editor: Editor, from: number, to: number, midY: number, lineHeight: number): number | null {
    const {view} = editor;
    const max = view.state.doc.content.size;
    try {
        const start = view.domAtPos(Math.max(0, Math.min(from, max)));
        const end = view.domAtPos(Math.max(0, Math.min(to, max)));
        const range = document.createRange();
        range.setStart(start.node, start.offset);
        range.setEnd(end.node, end.offset);
        let left: number | null = null;
        for (const rect of Array.from(range.getClientRects())) {
            if (rect.width === 0 || rect.top > midY || rect.bottom < midY || rect.height > lineHeight * 1.8) continue;
            left = left === null ? rect.left : Math.min(left, rect.left);
        }
        return left;
    } catch {
        return null;
    }
}

export function createCommentLineAnchor(
    editor: Editor,
    contextElement: Element | null,
    readPos: () => number,
    readRanges: () => ReadonlyArray<{readonly from: number; readonly to: number}>,
    bottomReservePx = 0,
): VirtualAnchor {
    return {
        getBoundingClientRect: () => {
            const max = editor.state.doc.content.size;
            const at = Math.max(0, Math.min(readPos(), max));
            const caret = posToDOMRect(editor.view, at, at);
            const middle = (caret.top + caret.bottom) / 2;
            let left = caret.left;
            for (const range of readRanges()) {
                const edge = leftOnLine(editor, range.from, range.to, middle, caret.height);
                if (edge !== null) left = Math.min(left, edge);
            }
            return clampRectToCompactSafeArea(new DOMRect(left, caret.top, Math.max(caret.width, 4), caret.height), contextElement, bottomReservePx, true);
        },
        ...(contextElement === null ? {} : {contextElement}),
    };
}

export function createNodeTopAnchor(editor: Editor, contextElement: Element | null, readPos: () => number, bottomReservePx = 0): VirtualAnchor {
    return {
        getBoundingClientRect: () => {
            const dom = editor.view.nodeDOM(readPos());
            if (!(dom instanceof Element)) return new DOMRect(0, 0, 0, 0);
            const rect = dom.getBoundingClientRect();
            return clampRectToCompactSafeArea(new DOMRect(rect.left, rect.top, rect.width, 1), contextElement, bottomReservePx, true);
        },
        ...(contextElement === null ? {} : {contextElement}),
    };
}

const HASH_PREFIX = String.fromCharCode(35);

function toHexByte(channel: number): string {
    return Math.max(0, Math.min(255, Math.round(channel))).toString(16).padStart(2, "0");
}

/**
 * 将主题 CSS 颜色表达式经由探针节点与 1×1 画布采样为 6 位十六进制串，
 * 既不引入字面颜色，又满足 nb-markdown-core 的 onlyColor() 白名单（不支持 CSS 变量或感知色彩函数）。
 */
function sampleCssColorToHex(host: HTMLElement, cssExpr: string): string | null {
    const probe = document.createElement("span");
    probe.style.position = "absolute";
    probe.style.visibility = "hidden";
    probe.style.pointerEvents = "none";
    probe.style.color = cssExpr;
    host.append(probe);
    const resolved = getComputedStyle(probe).color;
    probe.remove();
    if (!resolved) return null;
    const canvas = document.createElement("canvas");
    canvas.width = 1;
    canvas.height = 1;
    const ctx = canvas.getContext("2d", {willReadFrequently: true});
    if (ctx === null) return null;
    ctx.clearRect(0, 0, 1, 1);
    ctx.fillStyle = resolved;
    ctx.fillRect(0, 0, 1, 1);
    const data = ctx.getImageData(0, 0, 1, 1).data;
    const r = data[0] ?? 0;
    const g = data[1] ?? 0;
    const b = data[2] ?? 0;
    return `${HASH_PREFIX}${toHexByte(r)}${toHexByte(g)}${toHexByte(b)}`;
}

const TEXT_PALETTE_SPECS: ReadonlyArray<{readonly id: string; readonly label: string; readonly expr: string}> = [
    {id: "muted", label: "淡墨", expr: "var(--text-muted)"},
    {id: "accent", label: "靛蓝", expr: "var(--accent-text)"},
    {id: "info", label: "青黛", expr: "color-mix(in srgb, var(--status-info) 78%, var(--page-ink))"},
    {id: "success", label: "松烟", expr: "color-mix(in srgb, var(--status-success) 76%, var(--page-ink))"},
    {id: "warning", label: "赭黄", expr: "color-mix(in srgb, var(--status-warning) 80%, var(--page-ink))"},
    {id: "danger", label: "朱砂", expr: "color-mix(in srgb, var(--status-danger) 82%, var(--page-ink))"},
];

const HIGHLIGHT_PALETTE_SPECS: ReadonlyArray<{readonly id: string; readonly label: string; readonly expr: string}> = [
    {id: "paper", label: "素灰", expr: "color-mix(in srgb, var(--text-main) 10%, var(--page-surface))"},
    {id: "warning", label: "杏黄", expr: "color-mix(in srgb, var(--status-warning) 26%, var(--page-surface))"},
    {id: "success", label: "竹青", expr: "color-mix(in srgb, var(--status-success) 22%, var(--page-surface))"},
    {id: "info", label: "天缥", expr: "color-mix(in srgb, var(--status-info) 22%, var(--page-surface))"},
    {id: "accent", label: "月白", expr: "color-mix(in srgb, var(--accent-main) 20%, var(--page-surface))"},
    {id: "danger", label: "藕红", expr: "color-mix(in srgb, var(--status-danger) 20%, var(--page-surface))"},
];

export function resolveThemePalettes(host: HTMLElement): {readonly text: PaletteSwatch[]; readonly highlight: PaletteSwatch[]} {
    const collect = (specs: typeof TEXT_PALETTE_SPECS): PaletteSwatch[] => {
        const list: PaletteSwatch[] = [];
        for (const spec of specs) {
            const hex = sampleCssColorToHex(host, spec.expr);
            if (hex !== null) list.push({id: spec.id, label: spec.label, value: hex});
        }
        return list;
    };
    return {
        text: collect(TEXT_PALETTE_SPECS),
        highlight: collect(HIGHLIGHT_PALETTE_SPECS),
    };
}

const DROP_TAGS = new Set(["script", "style", "meta", "link", "xml", "iframe", "object", "embed", "noscript", "head", "title"]);
const KEEP_TAGS = new Set([
    "p", "br", "h1", "h2", "h3", "h4", "h5", "h6",
    "strong", "b", "em", "i", "del", "s", "code", "pre",
    "ul", "ol", "li", "blockquote", "hr",
    "a", "span", "mark", "sup", "sub", "ruby", "rt",
    "div", "align", "comment",
]);

function extractSingleStyleDeclaration(styleAttr: string, propName: string): string | null {
    for (const part of styleAttr.split(";")) {
        const idx = part.indexOf(":");
        if (idx === -1) continue;
        const key = part.slice(0, idx).trim().toLowerCase();
        if (key !== propName) continue;
        const val = part.slice(idx + 1).trim();
        const checked = onlyColor(`${propName}: ${val}`, propName);
        if (checked !== null) return checked;
    }
    return null;
}

function unwrapElement(el: Element): void {
    const parent = el.parentNode;
    if (parent === null) return;
    while (el.firstChild !== null) parent.insertBefore(el.firstChild, el);
    el.remove();
}

/**
 * 清洗从网页或 Word 粘贴进来的 HTML：
 * 去除脚本、样式、mso 元数据与图片（保留 alt 文字），收紧链接协议至 http/https/mailto，
 * 仅放行通过 onlyColor() 校验的前景色与背景色，避免站点不支持的结构混入草稿。
 */
export function sanitizePastedHtml(html: string): string {
    const parser = new DOMParser();
    const doc = parser.parseFromString(html, "text/html");
    const walk = (root: ParentNode): void => {
        for (const child of Array.from(root.childNodes)) {
            if (child.nodeType === Node.COMMENT_NODE) {
                child.remove();
                continue;
            }
            if (child.nodeType !== Node.ELEMENT_NODE) continue;
            const el = child as Element;
            const tag = el.tagName.toLowerCase();
            if (DROP_TAGS.has(tag) || tag.includes(":")) {
                el.remove();
                continue;
            }
            if (tag === "img") {
                const alt = el.getAttribute("alt")?.trim() ?? "";
                if (alt !== "") el.replaceWith(doc.createTextNode(alt));
                else el.remove();
                continue;
            }
            walk(el);
            if (!KEEP_TAGS.has(tag)) {
                unwrapElement(el);
                continue;
            }
            const rawStyle = el.getAttribute("style") ?? "";
            const kept = new Map<string, string>();
            if (tag === "a") {
                const href = el.getAttribute("href") ?? "";
                if (!isSiteAllowedHref(href)) {
                    unwrapElement(el);
                    continue;
                }
                kept.set("href", href.trim());
            } else if (tag === "span") {
                const color = extractSingleStyleDeclaration(rawStyle, "color");
                if (color === null) {
                    if (el.classList.contains("nb-ruby-base")) {
                        kept.set("class", "nb-ruby-base");
                    } else {
                        unwrapElement(el);
                        continue;
                    }
                } else {
                    kept.set("style", `color: ${color}`);
                }
            } else if (tag === "mark") {
                const bg = extractSingleStyleDeclaration(rawStyle, "background-color");
                if (bg !== null) kept.set("style", `background-color: ${bg}`);
            } else if (tag === "align") {
                const val = el.getAttribute("value") ?? "";
                if (val === "left" || val === "center" || val === "right" || val === "justify") kept.set("value", val);
            } else if (tag === "div") {
                if (el.hasAttribute("data-callout")) {
                    kept.set("data-callout", el.getAttribute("data-callout") ?? "NOTE");
                    const title = el.getAttribute("data-callout-title");
                    if (title !== null) kept.set("data-callout-title", title);
                } else if (el.hasAttribute("data-bilingual-text")) {
                    kept.set("data-bilingual-text", el.getAttribute("data-bilingual-text") ?? "");
                } else {
                    // 普通 div 在 Word/网页中常包段落，保留为 p 或解包。
                    const hasBlockChild = Array.from(el.children).some((c) => ["p", "div", "h1", "h2", "h3", "ul", "ol", "blockquote"].includes(c.tagName.toLowerCase()));
                    if (hasBlockChild) {
                        unwrapElement(el);
                        continue;
                    }
                    const p = doc.createElement("p");
                    while (el.firstChild !== null) p.append(el.firstChild);
                    el.replaceWith(p);
                    continue;
                }
            } else if (tag === "comment") {
                const body = el.getAttribute("body") ?? "";
                if (body !== "") kept.set("body", body);
            } else if (tag === "ruby") {
                const rt = el.getAttribute("text");
                if (rt !== null) kept.set("text", rt);
            } else if (tag === "ul" && el.getAttribute("data-type") === "taskList") {
                kept.set("data-type", "taskList");
            }
            for (const attr of Array.from(el.attributes)) el.removeAttribute(attr.name);
            for (const [k, v] of kept) el.setAttribute(k, v);
        }
    };
    walk(doc.body);
    return doc.body.innerHTML;
}
