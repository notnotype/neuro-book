import type {DefaultTreeAdapterMap} from "parse5";

/**
 * 找页面自己做的看图层（t27）：那种层平台接不管，开着时按返回键会直接离开评审页，发布时提示一句。
 *
 * 只认静态标记里指得出是哪张图的两种写法：点击处理的名字像放大的图片（或它外面的元素），和带放大库那类 `data-*` 的元素。
 * 页面里有 `<dialog>` 时不报：看图层多半就是它，而 `<dialog>` 返回键关得掉。脚本里用 `addEventListener` 接的认不出，
 * 宁可不提示。
 */

type Node = DefaultTreeAdapterMap["node"];
type Element = DefaultTreeAdapterMap["element"];

export type CustomViewerImage = {line: number | null; src: string};

const ZOOM_HANDLER = /lightbox|zoom|enlarge|magnif|viewer|(?:open|show|view|preview)_?(?:img|image|pic|photo|shot)|放大|大图|看图/iu;
const SOURCE_ATTRIBUTES = ["data-zoom-src", "data-zoom-image", "data-lightbox-src", "data-full-src", "data-large-src"];
const LIBRARY_ATTRIBUTES = ["data-lightbox", "data-fancybox"];
const IMAGE_SOURCE = /^data:image\/|\.(?:png|jpe?g|webp|gif|avif|svg)(?:[?#].*)?$/iu;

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
