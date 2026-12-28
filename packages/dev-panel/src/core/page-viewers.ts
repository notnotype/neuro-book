import type {DefaultTreeAdapterMap} from "parse5";
import {scanJsTokens} from "./references.js";

/**
 * 找页面自己做的看图层（t27、t29 第 3 批）：那种层平台接不管，开着时按返回键会直接离开评审页，发布时提示一句。
 *
 * 识别两类写法：
 * 1. 静态标记：点击处理名字像放大的图片（或外层元素），和带放大库 `data-*` 的元素；
 * 2. 脚本层：页面没有 `<dialog>` 且没有 `data-nbdev-no-zoom` 时，内联 `<script>` 或同页引用的 `.js`/`.mjs`
 *    同时包含点击监听与看图遮罩词（`lightbox`、`zoomModal`、`imageViewer` 等），指出具体文件与行号。
 * 页面里有 `<dialog>` 时不报：看图层多半就是它，而 `<dialog>` 返回键关得掉。
 * 所有 DOM 遍历使用显式栈，超深嵌套页面不会爆栈；脚本扫描复用 `references.ts` 的 `JsLexer`。
 */

type Node = DefaultTreeAdapterMap["node"];
type Element = DefaultTreeAdapterMap["element"];

export type CustomViewerImage = {line: number | null; src: string};
export type CustomViewerScriptHit = {file: string; line: number; keyword: string};

const ZOOM_HANDLER = /lightbox|zoom|enlarge|magnif|viewer|(?:open|show|view|preview)_?(?:img|image|pic|photo|shot)|放大|大图|看图/iu;
const SOURCE_ATTRIBUTES = ["data-zoom-src", "data-zoom-image", "data-lightbox-src", "data-full-src", "data-large-src"];
const LIBRARY_ATTRIBUTES = ["data-lightbox", "data-fancybox"];
const IMAGE_SOURCE = /^data:image\/|\.(?:png|jpe?g|webp|gif|avif|svg)(?:[?#].*)?$/iu;

const SCRIPT_VIEWER_PATTERN = /\b(?:lightbox|zoomModal|imageViewer|imgViewer|photoViewer|openLightbox|showLightbox|openImageModal|closeLightbox|zoomShot)\b/iu;

function isElement(node: Node): node is Element {
    return "tagName" in node;
}

function attribute(element: Element, name: string): string | null {
    return element.attrs.find((entry) => entry.name === name)?.value ?? null;
}

function firstImageSource(root: Element): string | null {
    const stack: Node[] = [root];
    while (stack.length > 0) {
        const node = stack.pop()!;
        if (!isElement(node)) continue;
        if (node.tagName === "img") {
            const src = attribute(node, "src");
            if (src) return src;
        }
        for (let i = node.childNodes.length - 1; i >= 0; i -= 1) {
            stack.push(node.childNodes[i]!);
        }
    }
    return null;
}

/** 扫描脚本正文是否同时有点击监听与看图遮罩词；命中时返回首个看图遮罩词所在文件的 1 基行号。 */
export function findCustomViewerScriptHit(text: string, file: string, baseLine = 1): CustomViewerScriptHit | null {
    let hasClick = false;
    let viewerHit: {line: number; keyword: string} | null = null;
    // addEventListener("click" 状态：0=初始，1=刚见到 addEventListener，2=刚见到 "("
    let addListenerStep = 0;
    // .onclick = 状态：0=初始，1=刚见到 "."，2=刚见到 "onclick"，3=刚见到 "="（下一记号不是 "=" 即确认赋值）
    let onclickStep = 0;

    scanJsTokens(text, (token) => {
        if (onclickStep === 3) {
            if (!(token.kind === "punct" && token.value === "=")) hasClick = true;
            onclickStep = 0;
        }
        if (!hasClick) {
            if (addListenerStep === 2 && (token.kind === "string" || token.kind === "template") && token.value === "click") {
                hasClick = true;
                addListenerStep = 0;
            } else if (addListenerStep === 1 && token.kind === "punct" && token.value === "(") {
                addListenerStep = 2;
            } else {
                addListenerStep = token.kind === "word" && token.value === "addEventListener" ? 1 : 0;
            }

            if (onclickStep === 2 && token.kind === "punct" && token.value === "=") {
                onclickStep = 3;
            } else if (onclickStep === 1 && token.kind === "word" && token.value === "onclick") {
                onclickStep = 2;
            } else {
                onclickStep = token.kind === "punct" && token.value === "." ? 1 : 0;
            }
        }

        if (viewerHit === null) {
            const tokenText = token.kind === "word" || token.kind === "string" || token.kind === "template" ? token.value : null;
            if (tokenText !== null) {
                const match = SCRIPT_VIEWER_PATTERN.exec(tokenText);
                if (match && match.index !== undefined) {
                    let extraLines = 0;
                    if (token.kind === "template") {
                        for (let i = 0; i < match.index; i += 1) {
                            if (tokenText[i] === "\n") extraLines += 1;
                        }
                    }
                    viewerHit = {line: baseLine + token.line + extraLines, keyword: match[0]};
                }
            }
        }

        return !(hasClick && viewerHit !== null);
    });

    if (onclickStep === 3) hasClick = true;
    if (!hasClick || viewerHit === null) return null;
    const hit: {line: number; keyword: string} = viewerHit;
    return {file, line: hit.line, keyword: hit.keyword};
}

export function pageViewerFlags(document: Node): {hasDialog: boolean; hasNoZoom: boolean} {
    let hasDialog = false;
    let hasNoZoom = false;
    const stack: Node[] = [document];
    while (stack.length > 0) {
        const node = stack.pop()!;
        if (isElement(node)) {
            if (node.tagName === "dialog") hasDialog = true;
            if (attribute(node, "data-nbdev-no-zoom") !== null) hasNoZoom = true;
            if (hasDialog && hasNoZoom) break;
        }
        if ("childNodes" in node) {
            for (let i = node.childNodes.length - 1; i >= 0; i -= 1) {
                stack.push(node.childNodes[i]!);
            }
        }
    }
    return {hasDialog, hasNoZoom};
}

export function findCustomViewerImages(document: Node): CustomViewerImage[] {
    const found = new Map<string, CustomViewerImage>();
    let hasDialog = false;
    const add = (element: Element, src: string | null) => {
        if (!src || found.has(src)) return;
        found.set(src, {line: element.sourceCodeLocation?.startLine ?? null, src: src.startsWith("data:") ? `${src.slice(0, 32)}…` : src});
    };
    const stack: Array<{node: Node; zoomHandled: boolean}> = [{node: document, zoomHandled: false}];
    while (stack.length > 0) {
        const {node, zoomHandled} = stack.pop()!;
        let handled = zoomHandled;
        if (isElement(node)) {
            if (node.tagName === "dialog") hasDialog = true;
            if (attribute(node, "data-nbdev-no-zoom") !== null) continue;
            handled ||= ZOOM_HANDLER.test(attribute(node, "onclick") ?? "");
            if (handled && node.tagName === "img") add(node, attribute(node, "src"));
            const source = SOURCE_ATTRIBUTES.map((name) => attribute(node, name)).find((value) => value !== null && IMAGE_SOURCE.test(value));
            if (source) add(node, source);
            else if (LIBRARY_ATTRIBUTES.some((name) => attribute(node, name) !== null)) add(node, firstImageSource(node) ?? attribute(node, "href"));
        }
        if ("childNodes" in node) {
            for (let i = node.childNodes.length - 1; i >= 0; i -= 1) {
                stack.push({node: node.childNodes[i]!, zoomHandled: handled});
            }
        }
    }
    return hasDialog ? [] : [...found.values()];
}
