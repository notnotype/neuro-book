/**
 * 内置方言的纯 TS 词法模块（docs/specs/workspace/markdown-dialect.md 输出 11–16、23–24）：
 * `@notnotype/nb-markdown` 编辑器语法模块经展开 `...xxxLexing` 复用，官方小说站后端直接复用。
 *
 * 词法单元类型名与字段保持编辑器无关（不含 TipTap schema 名）：
 * - `commentLexing`: `commentInline`、`commentBlock`
 * - `alignLexing`: `align`
 * - `bilingualLexing`: `bilingual`
 * - `htmlEmbedLexing`: `htmlEmbed`
 * - `rubyLexing`: `ruby`（`RubyStyle` 为公开合同，记录原文写法 `attr` / `rt` / `bare`）
 * - `textMarksLexing`: `textMark`（携带 `tag: "span" | "mark" | "sup" | "sub"`）、`equalsHighlight`
 *
 * 注：`callout` 在 `blockquote` 读阶段经 `parseCalloutHead` 识别；`sticker` 依赖宿主表情表，留在 `@notnotype/nb-markdown`。
 *
 * **安全与保密边界**：本文件的词法规则面向无损编辑，认不出的写法会原样保留，且部分已识别父单元仍携带原文。
 * 词法树中不存在 `commentInline` / `commentBlock` 单元，**不代表**原文中不存在 `<comment>` / `<inline-comment>`；
 * 即使存在 `comment*` 子单元，父单元字段上也可能残留带 `body` 的原文，已知路径包括但不限于：
 * 1. 内容为空、仅含换行（含 `<br>`）与空白、跨空行、未闭合或自闭合的批注标签（落入 `rawHtmlInline` / `html`）；
 * 2. 被非方言成对 HTML 元素（如 `<kbd>`、`<div>`）或同行 HTML 注释包裹的批注，以及 `<html>…</html>` 嵌入块内部；
 * 3. 链接标题 `link.title`、引用定义 `def` 与定义表 `tokens.links`、表格溢出单元格的 `table.raw`；
 * 4. 父单元 `raw` / `text`（例如 `image.text`、`link.text` 在子单元已拆出 `commentInline` 时仍保留带 `body` 的整段原文）；
 * 5. `footnoteDef`、`mathBlock`、`mathInline`、`code`、`codespan`（代码内 `<comment>` 是否视为正文由发布净化器显式决策）。
 * 对外发布净化器**不得**仅靠跳过 `comment*` 或只扫原样 HTML 与 `htmlEmbed` 防泄漏：必须按白名单逐字段提取公开内容
 * （不信任父单元 `raw`/`text`/`title` 与 `tokens.links`），对未知单元和未知字段失败关闭，并对最终公开产物复扫 `<comment`。
 */

import {decodeHTMLStrict} from "entities";
import type {MarkedExtension, Token, Tokens} from "marked";

import {onlyColor} from "../color";
import {HTML_EMBED_OPEN_LINE} from "../dialect";
import {leftFlanking, rightFlanking} from "../flanking";
import {coreLexing} from "./core";
import {createLexing, type Lexing, type MarkdownLexing} from "./lexing";
import {blockStart, blockTagExtension, closeBlock, closeInline, lastMatch, nextMatch, openTagAt, openTagIndex, skipInline, type OpenTag} from "./tags";

// ---- comment ----

export const COMMENT_TAG_NAMES = ["comment", "inline-comment"] as const;

export interface CommentToken extends Tokens.Generic {
    readonly type: "commentInline";
    readonly id: string | null;
    /** 没有 `body` 属性（分截的后几截）为 null。 */
    readonly body: string | null;
    /** 写下的时刻（ISO），没有写为 null。 */
    readonly at: string | null;
    /** 标为已处理。 */
    readonly done: boolean;
    readonly tokens: Token[];
}

function emptyToNull(value: string | undefined): string | null {
    const trimmed = value?.trim() ?? "";
    return trimmed === "" ? null : trimmed;
}

const commentMarked: MarkedExtension = {
    extensions: [
        {
            name: "commentInline",
            level: "inline",
            start: (src: string) => openTagIndex(src, COMMENT_TAG_NAMES),
            tokenizer(src: string): CommentToken | undefined {
                const open = openTagAt(src, COMMENT_TAG_NAMES);
                if (open === null) return undefined;
                const close = closeInline(src, open.name, open.length);
                // 里面是空的、或只有换行与空白时不认领：硬换行身上的批注写不出来，读成原样片段保住原文与意见。只有空格的照常认领
                // （空格是文字）。
                const inner = close === null ? "" : src.slice(open.length, close.start);
                if (close === null || inner === "" || (/^(?:\s|<br\s*\/?>)*$/iu.test(inner) && /[\r\n]|<br/iu.test(inner))) return undefined;
                return {
                    type: "commentInline",
                    raw: src.slice(0, close.end),
                    id: emptyToNull(open.attributes.get("id")),
                    body: open.attributes.get("body") ?? null,
                    at: emptyToNull(open.attributes.get("at")),
                    done: open.attributes.get("done") === "true",
                    tokens: this.lexer.inlineTokens(src.slice(open.length, close.start)),
                };
            },
        },
        blockTagExtension("commentBlock", "comment", () => true),
    ],
};

/** 批注词法模块（输出 11）。 */
export const commentLexing: MarkdownLexing = {
    name: "comment",
    marked: [commentMarked],
    blockOpens: {comment: () => true},
    inlineTags: COMMENT_TAG_NAMES,
};

// ---- align ----

export const ALIGN_VALUES = ["left", "center", "right", "justify"] as const;
export type AlignValue = (typeof ALIGN_VALUES)[number];

const ALIGN_ALLOWED: Readonly<Record<string, true>> = Object.fromEntries(ALIGN_VALUES.map((value) => [value, true]));
const acceptsAlign = (open: OpenTag): boolean => ALIGN_ALLOWED[open.attributes.get("value") ?? ""] === true;

const alignMarked: MarkedExtension = {
    extensions: [blockTagExtension("align", "align", acceptsAlign, true)],
};

/** 对齐词法模块（输出 14）。 */
export const alignLexing: MarkdownLexing = {
    name: "align",
    marked: [alignMarked],
    blockOpens: {align: acceptsAlign},
};

// ---- bilingual ----

const acceptsBilingual = (): boolean => true;

const bilingualMarked: MarkedExtension = {
    extensions: [blockTagExtension("bilingual", "bilingual", acceptsBilingual)],
};

/** 双语对照词法模块（输出 13）。 */
export const bilingualLexing: MarkdownLexing = {
    name: "bilingual",
    marked: [bilingualMarked],
    blockOpens: {bilingual: acceptsBilingual},
};

// ---- html-embed ----

const htmlEmbedMarked: MarkedExtension = {
    extensions: [
        {
            name: "htmlEmbed",
            level: "block",
            start: (src: string) => blockStart(src, "html", (line) => HTML_EMBED_OPEN_LINE.test(line)),
            tokenizer(src: string) {
                const lineEnd = src.indexOf("\n");
                const first = src.slice(0, lineEnd < 0 ? src.length : lineEnd);
                if (!HTML_EMBED_OPEN_LINE.test(first)) return undefined;
                const closed = closeBlock(src, "html", first.length, () => false, false);
                return closed === null ? undefined : {type: "htmlEmbed", raw: closed.raw, html: closed.inner};
            },
        },
    ],
};

/** 可渲染 HTML 嵌入块词法模块（输出 16）。 */
export const htmlEmbedLexing: MarkdownLexing = {
    name: "html-embed",
    marked: [htmlEmbedMarked],
    // 只认不带属性的 `<html>`（与分词规则的 `HTML_EMBED_OPEN_LINE` 一致）。
    blockOpens: {html: (open) => /^<html>$/iu.test(open.raw)},
};

// ---- ruby ----

/**
 * 注音原文写法（公开合同）：`attr` 是 `text` 属性（记开标签原文与它表示的注音），`rt` 是 `<rt>` 子标签，
 * `bare` 是没有注音。`rt` 与 `bare` 记开闭标签的原文（与 `<rt>` 的标签名），写回时大小写不变。
 */
export type RubyStyle =
    | {readonly form: "attr"; readonly open: string; readonly text: string}
    | {readonly form: "rt"; readonly open: string; readonly close: string; readonly rt: string}
    | {readonly form: "bare"; readonly open: string; readonly close: string};

export interface RubyToken extends Tokens.Generic {
    readonly type: "ruby";
    readonly text: string;
    readonly style: RubyStyle;
    readonly tokens: Token[];
}

const RT = /^([\s\S]*?)<(rt)>([^<]*)<\/rt>$/iu;

/** 纯文字：只有文字与转义，没有换行。 */
const isPlainInline = (tokens: ReadonlyArray<Token>): boolean =>
    tokens.every((token) => (token.type === "text" && ((token as Tokens.Text).tokens?.length ?? 0) === 0 && !token.raw.includes("\n")) || token.type === "escape");

const rubyMarked: MarkedExtension = {
    extensions: [
        {
            name: "ruby",
            level: "inline",
            start: (src: string) => openTagIndex(src, ["ruby"]),
            tokenizer(src: string): RubyToken | undefined {
                const open = openTagAt(src, ["ruby"]);
                if (open === null || [...open.attributes.keys()].some((name) => name !== "text")) return undefined;
                const close = closeInline(src, "ruby", open.length);
                if (close === null) return undefined;
                const inner = src.slice(open.length, close.start);
                const closing = src.slice(close.start, close.end);
                let base = inner;
                let text = open.attributes.get("text");
                let style: RubyStyle;
                if (text !== undefined) {
                    style = {form: "attr", open: open.raw, text};
                } else {
                    const rt = RT.exec(inner);
                    if (rt !== null) {
                        base = rt[1] as string;
                        text = decodeHTMLStrict(rt[3] as string);
                        style = {form: "rt", open: open.raw, close: closing, rt: rt[2] as string};
                    } else {
                        text = "";
                        style = {form: "bare", open: open.raw, close: closing};
                    }
                }
                const tokens = this.lexer.inlineTokens(base);
                if (base === "" || !isPlainInline(tokens)) return undefined;
                return {type: "ruby", raw: src.slice(0, close.end), text, style, tokens};
            },
        },
    ],
};

/** 注音词法模块（输出 12）。 */
export const rubyLexing: MarkdownLexing = {
    name: "ruby",
    marked: [rubyMarked],
    inlineTags: ["ruby"],
};

// ---- text-marks ----

export const TEXT_MARK_TAGS = ["span", "mark", "sup", "sub"] as const;
export type TextMarkTag = (typeof TEXT_MARK_TAGS)[number];

export interface TextMarkToken extends Tokens.Generic {
    readonly type: "textMark";
    readonly tag: TextMarkTag;
    readonly color: string | null;
    readonly open: string;
    readonly close: string;
    readonly tokens: Token[];
}

/** 开标签的属性合不合规定：返回颜色（没有颜色为 null），不合规定为 undefined。 */
function textMarkAttributesOf(tag: TextMarkTag, attributes: ReadonlyMap<string, string>): string | null | undefined {
    const names = [...attributes.keys()];
    switch (tag) {
        case "span": {
            if (names.length !== 1 || names[0] !== "style") return undefined;
            return onlyColor(attributes.get("style"), "color") ?? undefined;
        }
        case "mark": {
            if (names.length === 0) return null;
            if (names.length !== 1 || names[0] !== "style") return undefined;
            return onlyColor(attributes.get("style"), "background-color") ?? undefined;
        }
        default:
            return names.length === 0 ? null : undefined;
    }
}

/** 已分出的行内单元的最后一个字符（`==` 开不开要看前一个字符）。 */
function previousChar(tokens: ReadonlyArray<Token>): string {
    const last = tokens.at(-1);
    return last === undefined ? "" : (last.raw.at(-1) ?? "");
}

/**
 * `==文本==`（输出 24）：两个等号，开闭按 CJK 友好的侧翼规则（与 `~~` 相同）；三个以上的等号不是高亮。闭合找第一个能闭的
 * `==`，跳过行内代码与转义。
 */
function matchEqualsHighlight(src: string, tokens: ReadonlyArray<Token>): {raw: string; text: string} | null {
    if (!src.startsWith("==") || src[2] === "=") return null;
    if (!leftFlanking(previousChar(tokens), src[2] ?? "")) return null;
    // 后面没有前面不是空白的 `==`（能闭的必要条件）时直接返回。
    if (lastMatch(src, /[^\s=]==(?!=)/gu) < 2) return null;
    // 只停在可能有用的字符上（转义、行内代码、标签、等号），中间的一段用原生搜索跳过：一段里很多闭不上的 `==` 时，每个都逐字
    // 扫到段末会是平方级。
    const interesting = /[\\`<=]/gu;
    for (let index = 2; index < src.length; index += 1) {
        interesting.lastIndex = index;
        const next = interesting.exec(src);
        if (next === null) return null;
        index = next.index;
        const skipped = skipInline(src, index);
        if (skipped !== index) {
            index = skipped - 1;
            continue;
        }
        const char = src[index];
        if (char !== "=" || src[index + 1] !== "=" || src[index - 1] === "=" || src[index + 2] === "=") continue;
        if (index === 2 || !rightFlanking(src[index - 1] as string, src[index + 2] ?? "")) continue;
        return {raw: src.slice(0, index + 2), text: src.slice(2, index)};
    }
    return null;
}

const textMarksMarked: MarkedExtension = {
    extensions: [
        {
            name: "textMark",
            level: "inline",
            start: (src: string) => openTagIndex(src, TEXT_MARK_TAGS),
            tokenizer(src: string): TextMarkToken | undefined {
                const open = openTagAt(src, TEXT_MARK_TAGS);
                if (open === null) return undefined;
                const tag = open.name as TextMarkTag;
                const color = textMarkAttributesOf(tag, open.attributes);
                if (color === undefined) return undefined;
                const close = closeInline(src, open.name, open.length);
                // 里面是空的不认领：没有文字可以带这个标记，读成原样片段保住原文。
                if (close === null || close.start === open.length) return undefined;
                return {
                    type: "textMark",
                    raw: src.slice(0, close.end),
                    tag,
                    color,
                    open: open.raw,
                    close: src.slice(close.start, close.end),
                    tokens: this.lexer.inlineTokens(src.slice(open.length, close.start)),
                };
            },
        },
        {
            name: "equalsHighlight",
            level: "inline",
            start: (src: string) => nextMatch(src, /==/gu),
            tokenizer(src: string, tokens: Token[]) {
                const matched = matchEqualsHighlight(src, tokens);
                return matched === null ? undefined : {type: "equalsHighlight", raw: matched.raw, tokens: this.lexer.inlineTokens(matched.text)};
            },
        },
    ],
};

/** 文字标记词法模块（输出 15、24）。 */
export const textMarksLexing: MarkdownLexing = {
    name: "text-marks",
    marked: [textMarksMarked],
    inlineTags: TEXT_MARK_TAGS,
};

// ---- default assembled lexing ----

let sharedDefault: Lexing | null = null;

/**
 * 组装好的默认词法（按内置 `order` 排好，末尾附 `coreLexing`）：
 * `comment` → `align` → `bilingual` → `html-embed` → `ruby` → `text-marks` → `core`。
 *
 * 注：不含 `sticker`（依赖宿主表情表，仅在 `@notnotype/nb-markdown` 提供）；`callout` 无独立分词规则，
 * 消费方在 `blockquote` 节点上调用 `parseCalloutHead` 识别。
 * 对外发布场景另需按文件头说明对原样 HTML 与 `htmlEmbed` 做批注失败关闭检查。
 */
export function defaultMarkdownLexing(): Lexing {
    sharedDefault ??= createLexing([commentLexing, alignLexing, bilingualLexing, htmlEmbedLexing, rubyLexing, textMarksLexing, coreLexing]);
    return sharedDefault;
}
