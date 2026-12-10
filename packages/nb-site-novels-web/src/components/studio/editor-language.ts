/**
 * 写作台编辑器的语言与粘贴清洗。
 *
 * 站点只开服务端净化器接受的方言子集加核心语法，不带 frontmatter；`createMarkdownEditorExtensions` 无条件带图片与贴图的扩展，
 * 裁不掉，所以图片与链接协议在宿主这一层拦（粘贴清洗、链接扩展的 `isAllowedUri`），不去改 nb-markdown。
 * frontmatter 的输入规则同样裁不掉：语言的 `frontmatter: false` 只管读入，所以由 `restrictLinks` 把那个扩展滤掉。
 */

import {onlyColor} from "@notnotype/nb-markdown-core";
import {builtinSyntaxes, coreSyntax, createMarkdownLanguage} from "@notnotype/nb-markdown/language";
import type {MarkdownLanguage} from "@notnotype/nb-markdown/language";
import {Extension} from "@tiptap/core";
import type {AnyExtension} from "@tiptap/core";
import type {Mark} from "@tiptap/pm/model";
import {Plugin, PluginKey} from "@tiptap/pm/state";
import type {Transaction} from "@tiptap/pm/state";
import {AddMarkStep, ReplaceAroundStep, ReplaceStep} from "@tiptap/pm/transform";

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

/** 站点发布净化器只留 `http`、`https`、`mailto` 链接，别的在发布时变成纯文字，所以编辑时就不让它们成为链接。 */
export function isSiteAllowedHref(raw: string): boolean {
    // 浏览器解析协议时会忽略控制字符与空白（`java\nscript:`），这里同样先去掉再判。
    const cleaned = raw.replace(/[\u0000- ]+/gu, "");
    if (cleaned === "") return false;
    try {
        const {protocol} = new URL(cleaned);
        return protocol === "http:" || protocol === "https:" || protocol === "mailto:";
    } catch {
        return false;
    }
}

/** 宿主自己的事务（读入、回填写法）带这个标记：它们搬的是已有的文字，不算作者新设的链接，`siteLinkGuard` 放行。 */
export const HOST_TRANSACTION_META = "nbSiteHostTransaction";

/** 事务里有没有“新设上”不允许的链接标记：加标记的步骤，或带着这种标记的内容被插入（粘贴、插入链接文字）。 */
function addsDisallowedLink(tr: Transaction): boolean {
    const bad = (marks: readonly Mark[]): boolean => marks.some((mark) => mark.type.name === "link" && !isSiteAllowedHref(String(mark.attrs.href ?? "")));
    return tr.steps.some((step) => {
        if (step instanceof AddMarkStep) return bad([step.mark]);
        if (!(step instanceof ReplaceStep || step instanceof ReplaceAroundStep)) return false;
        let found = false;
        step.slice.content.descendants((node) => {
            if (bad(node.marks)) found = true;
        });
        return found;
    });
}

/**
 * 站点链接守卫：作者的编辑事务不能给文档设上不在 `http`、`https`、`mailto` 里的链接。
 *
 * 只配 Tiptap 链接扩展的 `isAllowedUri` 拦不住 nb-markdown 自己的 `link` 编辑动作（`setLinkHref` 直接 `addMark`），所以在事务上再守一道。
 * 放行三类事务：宿主自己的（`HOST_TRANSACTION_META`，读入换稿与回填写法）、撤销与重做（把作者删掉的旧链接还回去，不是新设）。
 * 读入的文档不经事务（`codec.read` 直接建节点），读进来的旧链接照样原字节写回。
 */
const siteLinkGuard = Extension.create({
    name: "siteLinkGuard",
    addProseMirrorPlugins: () => [
        new Plugin({
            key: new PluginKey("siteLinkGuard"),
            filterTransaction: (tr) => tr.getMeta(HOST_TRANSACTION_META) === true || tr.getMeta("history$") !== undefined || !addsDisallowedLink(tr),
        }),
    ],
});

/**
 * 把语言的扩展组里的链接扩展收紧到站点允许的协议，并加上事务一层的守卫。核心语法的链接扩展还放行引用小块用的 `paragraph://` 之类，
 * 站点没有引用小块。
 *
 * 同时去掉 nb-markdown 的 frontmatter 扩展：它的输入规则抢在分割线规则之前把第一块的 `---` 变成文档属性，章节草稿就被写进
 * frontmatter，作者拿 `---` 当场景分隔时会撞上（输出 26a“不带 frontmatter”）。去掉后 `---` 回到分割线规则。
 * 站点不用编辑动作 `properties`（它读这个扩展的 storage），所以去掉不会让别处取不到。
 */
export function restrictLinks(extensions: readonly AnyExtension[]): AnyExtension[] {
    return [...extensions.filter((extension) => extension.name !== "frontmatter").map((extension) => (extension.name === "link" ? extension.configure({isAllowedUri: (url: string) => isSiteAllowedHref(url)}) : extension)), siteLinkGuard];
}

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
                if (!isSiteAllowedHref(href)) {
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

/** HTML 去掉标签与空白后剩下的文字。 */
function htmlText(html: string): string {
    return html.replace(/<!--[\s\S]*?-->/gu, "").replace(/<(?:style|script|head)[\s\S]*?<\/(?:style|script|head)>/giu, "").replace(/<[^>]*>/gu, "").replace(/&nbsp;|&#160;/giu, " ").replace(/\s+/gu, "");
}

/**
 * 剪贴板（或拖放）里是不是“只是一张图”：有图片文件，HTML 里没有文字，纯文字要么没有、要么每行只是某个文件的名字、路径或
 * `file://` 地址（从文件管理器复制文件）。带实质文字的（图文混排）不算，放行后由 `sanitizePastedHtml` 去掉 `<img>`。
 */
export function isImageOnly(data: Pick<DataTransfer, "files" | "getData">): boolean {
    const files = Array.from(data.files).filter((file) => file.type.startsWith("image/"));
    if (files.length === 0) return false;
    if (htmlText(data.getData("text/html")) !== "") return false;
    const names = new Set(files.map((file) => file.name));
    const lines = data.getData("text/plain").split(/\r?\n/u).map((line) => line.trim()).filter((line) => line !== "");
    return lines.every((line) => names.has(line) || /^file:\/\//iu.test(line) || names.has(line.split(/[\\/]/u).at(-1) ?? ""));
}
