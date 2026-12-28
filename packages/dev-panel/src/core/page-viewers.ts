import type {DefaultTreeAdapterMap} from "parse5";

/**
 * 找页面自己做的看图层（t27、t29 第 3 批）：那种层平台接不管，开着时按返回键会直接离开评审页，发布时提示一句。
 *
 * 识别两类写法：
 * 1. 静态标记：点击处理名字像放大的图片（或外层元素），和带放大库 `data-*` 的元素；
 * 2. 脚本层：页面没有 `<dialog>` 且没有 `data-nbdev-no-zoom` 时，内联 `<script>` 或同页引用的 `.js`/`.mjs`
 *    同时包含点击监听与看图遮罩词（`lightbox`、`zoomModal`、`imageViewer` 等），指出具体文件与行号。
 * 页面里有 `<dialog>` 时不报：看图层多半就是它，而 `<dialog>` 返回键关得掉。
 */

type Node = DefaultTreeAdapterMap["node"];
type Element = DefaultTreeAdapterMap["element"];

export type CustomViewerImage = {line: number | null; src: string};
export type CustomViewerScriptHit = {file: string; line: number; keyword: string};

const ZOOM_HANDLER = /lightbox|zoom|enlarge|magnif|viewer|(?:open|show|view|preview)_?(?:img|image|pic|photo|shot)|放大|大图|看图/iu;
const SOURCE_ATTRIBUTES = ["data-zoom-src", "data-zoom-image", "data-lightbox-src", "data-full-src", "data-large-src"];
const LIBRARY_ATTRIBUTES = ["data-lightbox", "data-fancybox"];
const IMAGE_SOURCE = /^data:image\/|\.(?:png|jpe?g|webp|gif|avif|svg)(?:[?#].*)?$/iu;

const SCRIPT_CLICK_PATTERN = /addEventListener\s*\(\s*["']click["']|\.onclick\s*=/u;
const SCRIPT_VIEWER_PATTERN = /\b(?:lightbox|zoomModal|imageViewer|imgViewer|photoViewer|openLightbox|showLightbox|openImageModal|closeLightbox|zoomShot)\b/iu;

function isElement(node: Node): node is Element {
    return "tagName" in node;
}

function attribute(element: Element, name: string): string | null {
    return element.attrs.find((entry) => entry.name === name)?.value ?? null;
}

function firstImageSource(element: Element): string | null {
    if (element.tagName === "img") return attribute(element, "src");
    for (const child of element.childNodes) {
        const found = isElement(child) ? firstImageSource(child) : null;
        if (found) return found;
    }
    return null;
}

/** 去掉 JS 单行与块注释但保留全部换行，让正则不命中注释且行号与原文件严格一致。 */
function stripJsCommentsPreserveLines(text: string): string {
    let out = "";
    let i = 0;
    const len = text.length;
    while (i < len) {
        const ch = text[i]!;
        const next = text[i + 1] ?? "";
        if (ch === "/" && next === "/") {
            i += 2;
            while (i < len && text[i] !== "\n") i += 1;
            continue;
        }
        if (ch === "/" && next === "*") {
            i += 2;
            while (i < len && !(text[i] === "*" && text[i + 1] === "/")) {
                if (text[i] === "\n") out += "\n";
                i += 1;
            }
            i += 2;
            continue;
        }
        if (ch === '"' || ch === "'" || ch === "`") {
            const quote = ch;
            out += ch;
            i += 1;
            while (i < len) {
                const c = text[i]!;
                out += c;
                i += 1;
                if (c === "\\" && i < len) {
                    out += text[i]!;
                    i += 1;
                    continue;
                }
                if (c === quote) break;
            }
            continue;
        }
        out += ch;
        i += 1;
    }
    return out;
}

/** 扫描脚本正文是否同时有点击监听与看图遮罩词；命中时返回首个看图遮罩词所在文件的 1 基行号。 */
export function findCustomViewerScriptHit(text: string, file: string, baseLine = 1): CustomViewerScriptHit | null {
    const cleaned = stripJsCommentsPreserveLines(text);
    if (!SCRIPT_CLICK_PATTERN.test(cleaned)) return null;
    const match = SCRIPT_VIEWER_PATTERN.exec(cleaned);
    if (!match || match.index === undefined) return null;
    let lineOffset = 0;
    for (let i = 0; i < match.index; i += 1) {
        if (cleaned[i] === "\n") lineOffset += 1;
    }
    return {file, line: baseLine + lineOffset, keyword: match[0]};
}

export function pageViewerFlags(document: Node): {hasDialog: boolean; hasNoZoom: boolean} {
    let hasDialog = false;
    let hasNoZoom = false;
    const walk = (node: Node) => {
        if (isElement(node)) {
            if (node.tagName === "dialog") hasDialog = true;
            if (attribute(node, "data-nbdev-no-zoom") !== null) hasNoZoom = true;
        }
        if ("childNodes" in node) for (const child of node.childNodes) walk(child);
    };
    walk(document);
    return {hasDialog, hasNoZoom};
}

export function findCustomViewerImages(document: Node): CustomViewerImage[] {
    const found = new Map<string, CustomViewerImage>();
    let hasDialog = false;
    const add = (element: Element, src: string | null) => {
        if (!src || found.has(src)) return;
        found.set(src, {line: element.sourceCodeLocation?.startLine ?? null, src: src.startsWith("data:") ? `${src.slice(0, 32)}…` : src});
    };
    const walk = (node: Node, zoomHandled: boolean) => {
        let handled = zoomHandled;
        if (isElement(node)) {
            if (node.tagName === "dialog") hasDialog = true;
            if (attribute(node, "data-nbdev-no-zoom") !== null) return;
            handled ||= ZOOM_HANDLER.test(attribute(node, "onclick") ?? "");
            if (handled && node.tagName === "img") add(node, attribute(node, "src"));
            const source = SOURCE_ATTRIBUTES.map((name) => attribute(node, name)).find((value) => value !== null && IMAGE_SOURCE.test(value));
            if (source) add(node, source);
            else if (LIBRARY_ATTRIBUTES.some((name) => attribute(node, name) !== null)) add(node, firstImageSource(node) ?? attribute(node, "href"));
        }
        if ("childNodes" in node) for (const child of node.childNodes) walk(child, handled);
    };
    walk(document, false);
    return hasDialog ? [] : [...found.values()];
}
