/**
 * 文字标记（docs/specs/workspace/markdown-dialect.md 输出 15、24）：文字颜色 `<span style="color: …">`、高亮 `<mark>` 与
 * `==文本==`、上标 `<sup>`、下标 `<sub>`。
 *
 * 标签与属性不合规定时（`style` 里有别的属性、颜色不合法、不带颜色的 `<span>`、上下标带属性）这里不认领，由原样语法读成原样片段。
 *
 * 写法属性 `markdown`：HTML 形式记开闭标签的原文与它表示的颜色（`{open, close, color}`），颜色没变时按原文写回（标签大小写、
 * 引号与空白不变）；高亮的 `==` 形式记 `"=="`。新建的颜色由界面写成 `#rrggbb`，这里按原样写出。
 */

import {Mark, mergeAttributes} from "@tiptap/core";
import type {Mark as PMMark} from "@tiptap/pm/model";
import type {Token, Tokens} from "marked";

import {escapeAttribute, onlyColor} from "@notnotype/nb-markdown-core";
import {textMarksLexing, type TextMarkTag, type TextMarkToken} from "@notnotype/nb-markdown-core/marked";

import type {MarkdownSyntax, MarkWriter, TokenReader, WriteContext} from "../types";

const style = {default: null, rendered: false, keepOnSplit: false};

export const MarkdownTextColor = Mark.create({
    name: "markdownTextColor",
    priority: 760,
    addAttributes() {
        return {color: {default: null, renderHTML: (attributes: {color?: string | null}) => (attributes.color ? {style: `color: ${attributes.color}`} : {})}, markdown: style};
    },
    parseHTML() {
        return [{tag: "span[style]", getAttrs: (dom) => ({color: onlyColor((dom as HTMLElement).getAttribute("style") ?? undefined, "color")})}];
    },
    renderHTML({HTMLAttributes}) {
        return ["span", mergeAttributes(HTMLAttributes), 0];
    },
});

export const MarkdownHighlight = Mark.create({
    name: "markdownHighlight",
    priority: 755,
    inclusive: false,
    addAttributes() {
        return {color: {default: null, renderHTML: (attributes: {color?: string | null}) => (attributes.color ? {style: `background-color: ${attributes.color}`} : {})}, markdown: style};
    },
    parseHTML() {
        return [{tag: "mark", getAttrs: (dom) => ({color: onlyColor((dom as HTMLElement).getAttribute("style") ?? undefined, "background-color")})}];
    },
    renderHTML({HTMLAttributes}) {
        return ["mark", mergeAttributes(HTMLAttributes), 0];
    },
});

export const MarkdownSuperscript = Mark.create({
    name: "markdownSuperscript",
    priority: 750,
    // 写了 `excludes` 就不再默认与同类互斥，自己也要列上。
    excludes: "markdownSubscript markdownSuperscript",
    addAttributes() {
        return {markdown: style};
    },
    parseHTML() {
        return [{tag: "sup"}];
    },
    renderHTML({HTMLAttributes}) {
        return ["sup", mergeAttributes(HTMLAttributes), 0];
    },
});

export const MarkdownSubscript = Mark.create({
    name: "markdownSubscript",
    priority: 750,
    excludes: "markdownSuperscript markdownSubscript",
    addAttributes() {
        return {markdown: style};
    },
    parseHTML() {
        return [{tag: "sub"}];
    },
    renderHTML({HTMLAttributes}) {
        return ["sub", mergeAttributes(HTMLAttributes), 0];
    },
});

/** 标签名 → TipTap 标记类型（留在编辑器包内，不泄漏进 `nb-markdown-core`）。 */
const TAG_MARKS: Readonly<Record<TextMarkTag, string>> = {
    span: "markdownTextColor",
    mark: "markdownHighlight",
    sup: "markdownSuperscript",
    sub: "markdownSubscript",
};

const readInline: Readonly<Record<string, TokenReader>> = {
    textMark: (token, context) => {
        const value = token as TextMarkToken;
        const mark = TAG_MARKS[value.tag];
        const attrs: Record<string, unknown> = {markdown: {open: value.open, close: value.close, color: value.color}};
        if (value.tag === "span" || value.tag === "mark") attrs.color = value.color;
        return context.mark(mark, context.inline(value.tokens), attrs);
    },
    equalsHighlight: (token, context) => context.mark("markdownHighlight", context.inline((token as Tokens.Generic & {tokens: Token[]}).tokens), {color: null, markdown: "=="}),
};

interface HtmlStyle {
    readonly open: string;
    readonly close: string;
    readonly color: string | null;
}

/** HTML 形式的标记：按原文的开闭标签写（颜色没变时），否则写规范的标签。 */
function htmlMark(tag: string, canonicalOpen: (mark: PMMark) => string): MarkWriter {
    const kept = (mark: PMMark, context: WriteContext): HtmlStyle | null => {
        const value = context.style<HtmlStyle | string>(mark);
        if (value === null || typeof value === "string") return null;
        return (value.color ?? null) === ((mark.attrs.color as string | null | undefined) ?? null) ? value : null;
    };
    return {
        open: (mark, context) => kept(mark, context)?.open ?? canonicalOpen(mark),
        close: (mark, context) => kept(mark, context)?.close ?? `</${tag}>`,
    };
}

const highlightHtml = htmlMark("mark", (mark) => (mark.attrs.color === null || mark.attrs.color === undefined ? "<mark>" : `<mark style="background-color: ${escapeAttribute(String(mark.attrs.color))}">`));

const writeMark: Readonly<Record<string, MarkWriter>> = {
    markdownTextColor: htmlMark("span", (mark) => `<span style="color: ${escapeAttribute(String(mark.attrs.color ?? ""))}">`),
    markdownHighlight: {
        // `==` 两端的空白会让它开不了、闭不了：与强调一样把空白移到外面（HTML 形式不受影响，比较时两边一样处理）。
        emphasis: true,
        open: (mark, context, run) => (context.style(mark) === "==" && mark.attrs.color === null ? "==" : highlightHtml.open(mark, context, run)),
        close: (mark, context, run) => (context.style(mark) === "==" && mark.attrs.color === null ? "==" : highlightHtml.close(mark, context, run)),
    },
    markdownSuperscript: htmlMark("sup", () => "<sup>"),
    markdownSubscript: htmlMark("sub", () => "<sub>"),
};

export const textMarksSyntax: MarkdownSyntax = {
    ...textMarksLexing,
    extensions: [MarkdownTextColor, MarkdownHighlight, MarkdownSuperscript, MarkdownSubscript],
    readInline,
    writeMark,
};
