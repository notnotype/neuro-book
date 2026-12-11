/**
 * 写作台编辑器的语言与粘贴清洗。
 *
 * 站点只开服务端净化器接受的方言子集加核心语法，不带 frontmatter；扩展组里的图片上传、表情与 frontmatter 由
 * `StudioEditor` 用开关关掉。语言的图片节点仍在（读入的 `![]()` 要原字节写回），所以粘贴进来的 `<img>` 在这里清洗。
 */

import {onlyColor} from "@notnotype/nb-markdown-core";
import {isAllowedHref} from "@notnotype/nb-markdown/editor";
import {builtinSyntaxes, coreSyntax, createMarkdownLanguage} from "@notnotype/nb-markdown/language";
import type {MarkdownLanguage} from "@notnotype/nb-markdown/language";

import {SITE_DIALECTS} from "./editor-model";

let shared: MarkdownLanguage | null = null;

/** 站点章节的语言（第一次用时建，之后共用）。 */
export function siteMarkdownLanguage(): MarkdownLanguage {
    shared ??= createMarkdownLanguage(
        [...builtinSyntaxes().filter((entry) => SITE_DIALECTS.has(entry.name)).map((entry) => entry.syntax), coreSyntax],
        {frontmatter: false},
    );
    return shared;
}

/**
 * 站点发布净化器只留 `http`、`https`、`mailto` 链接，别的在发布时变成纯文字，所以编辑时就不让它们成为链接：编辑器的扩展组
 * （`linkProtocols`）、链接卡与粘贴清洗用同一份名单与同一个判定（`isAllowedHref`）。
 */
export const SITE_LINK_PROTOCOLS: ReadonlyArray<string> = ["http", "https", "mailto"];

const DROP_TAGS = new Set(["script", "style", "meta", "link", "xml", "iframe", "object", "embed", "noscript", "head", "title"]);
const KEEP_TAGS = new Set([
    "p", "br", "h1", "h2", "h3", "h4", "h5", "h6",
    "strong", "b", "em", "i", "del", "s", "code", "pre",
    "ul", "ol", "li", "blockquote", "hr",
    "a", "span", "mark", "sup", "sub", "ruby", "rt",
    "div", "align", "comment",
]);

function singleStyleDeclaration(styleAttr: string, propName: string): string | null {
    for (const part of styleAttr.split(";")) {
        const at = part.indexOf(":");
        if (at === -1) continue;
        if (part.slice(0, at).trim().toLowerCase() !== propName) continue;
        const checked = onlyColor(`${propName}: ${part.slice(at + 1).trim()}`, propName);
        if (checked !== null) return checked;
    }
    return null;
}

function unwrap(element: Element): void {
    const parent = element.parentNode;
    if (parent === null) return;
    while (element.firstChild !== null) parent.insertBefore(element.firstChild, element);
    element.remove();
}

/**
 * 清洗从网页或 Word 粘贴进来的 HTML，让进入文档的只有站点支持的结构：去掉脚本、样式、mso 元数据与图片（有替代文字的留下文字），
 * 链接只留允许的协议，颜色只留 `onlyColor` 认的字面值。输出交给 ProseMirror 按 schema 再解析一遍，所以这里只管“不让什么进去”。
 */
export function sanitizePastedHtml(html: string): string {
    const doc = new DOMParser().parseFromString(html, "text/html");
    const walk = (root: ParentNode): void => {
        for (const child of Array.from(root.childNodes)) {
            if (child.nodeType === Node.COMMENT_NODE) {
                child.remove();
                continue;
            }
            if (child.nodeType !== Node.ELEMENT_NODE) continue;
            const element = child as Element;
            const tag = element.tagName.toLowerCase();
            if (DROP_TAGS.has(tag) || tag.includes(":")) {
                element.remove();
                continue;
            }
            if (tag === "img") {
                const alt = element.getAttribute("alt")?.trim() ?? "";
                if (alt === "") element.remove();
                else element.replaceWith(doc.createTextNode(alt));
                continue;
            }
            walk(element);
            if (!KEEP_TAGS.has(tag)) {
                unwrap(element);
                continue;
            }
            const style = element.getAttribute("style") ?? "";
            const kept = new Map<string, string>();
            if (tag === "a") {
                const href = element.getAttribute("href") ?? "";
                if (!isAllowedHref(href, SITE_LINK_PROTOCOLS)) {
                    unwrap(element);
                    continue;
                }
                kept.set("href", href.trim());
            } else if (tag === "span") {
                const color = singleStyleDeclaration(style, "color");
                if (color !== null) kept.set("style", `color: ${color}`);
                else if (element.classList.contains("nb-ruby-base")) kept.set("class", "nb-ruby-base");
                else {
                    unwrap(element);
                    continue;
                }
            } else if (tag === "mark") {
                const background = singleStyleDeclaration(style, "background-color");
                if (background !== null) kept.set("style", `background-color: ${background}`);
            } else if (tag === "align") {
                const value = element.getAttribute("value") ?? "";
                if (value === "left" || value === "center" || value === "right" || value === "justify") kept.set("value", value);
            } else if (tag === "div") {
                if (element.hasAttribute("data-callout")) {
                    kept.set("data-callout", element.getAttribute("data-callout") ?? "NOTE");
                    const title = element.getAttribute("data-callout-title");
                    if (title !== null) kept.set("data-callout-title", title);
                } else if (element.hasAttribute("data-bilingual-text")) {
                    kept.set("data-bilingual-text", element.getAttribute("data-bilingual-text") ?? "");
                } else {
                    // 网页与 Word 常用 div 包段落：里面已有块就解包，否则当一个段落。
                    const wrapsBlocks = Array.from(element.children).some((inner) => ["p", "div", "h1", "h2", "h3", "ul", "ol", "blockquote"].includes(inner.tagName.toLowerCase()));
                    if (wrapsBlocks) {
                        unwrap(element);
                        continue;
                    }
                    const paragraph = doc.createElement("p");
                    while (element.firstChild !== null) paragraph.append(element.firstChild);
                    element.replaceWith(paragraph);
                    continue;
                }
            } else if (tag === "comment") {
                const body = element.getAttribute("body") ?? "";
                if (body !== "") kept.set("body", body);
            } else if (tag === "ruby") {
                const text = element.getAttribute("text");
                if (text !== null) kept.set("text", text);
            } else if (tag === "ul" && element.getAttribute("data-type") === "taskList") {
                kept.set("data-type", "taskList");
            }
            for (const attribute of Array.from(element.attributes)) element.removeAttribute(attribute.name);
            for (const [name, value] of kept) element.setAttribute(name, value);
        }
    };
    walk(doc.body);
    return doc.body.innerHTML;
}
