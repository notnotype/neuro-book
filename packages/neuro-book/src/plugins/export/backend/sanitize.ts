/**
 * 作品章节 Markdown 净化与结构化提取（docs/specs/export/export.md 输出 3）。
 *
 * 复用 `@notnotype/nb-markdown-core` 的词法与写作字数规则：
 * 1. 剥离 UTF-8 BOM 与合法头部 YAML frontmatter（不会把正文开头的 `---` 分割线误判为 frontmatter）；
 * 2. 解包行内与块级批注（`<comment>`、`<inline-comment>`），只提取包裹的正文，彻底丢弃 `body`、`id` 等私密创作便签属性；
 * 3. 剥离 HTML 注释 `<!-- … -->` 与引用链接定义块；
 * 4. 对非代码单元做残余 `<comment` / `<inline-comment` 复扫，畸形未闭合批注按 `PrivateNoteLeakError` 失败关闭，保证零私密泄漏。
 */

import {decodeHTMLStrict} from "entities";
import type {Token, Tokens} from "marked";
import {parse as parseYaml} from "yaml";

import {BUILTIN_DIALECT_TABLE, countWords, onlyColor, parseCalloutHead} from "@notnotype/nb-markdown-core";
import {closeInline, COMMENT_TAG_NAMES, defaultMarkdownLexing, openTagAt} from "@notnotype/nb-markdown-core/marked";

import type {ExportContentBlock, ExportInlineSpan} from "../shared/contracts";

export class PrivateNoteLeakError extends Error {
    readonly code = "private-note-leak" as const;

    constructor(detail: string) {
        super(detail);
        this.name = "PrivateNoteLeakError";
    }
}

const BOM = /^\uFEFF/u;
const FRONTMATTER = /^---[ \t]*\r?\n((?:(?!(?:---|\.\.\.)[ \t]*(?:\r?\n|$))[^\r\n]*\r?\n)*)(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/u;
const COMMENT_RAW_TAG = /<\/?(?:inline-)?comment(?=[\s/>]|$)/iu;
const UNESCAPED_MARKDOWN_COMMENT_TAG = /(?<!\\)(?:\\\\)*<\/?(?:inline-)?comment(?=[\s/>]|$)/iu;
const ESCAPED_LITERAL_COMMENT = /(?:\\<\/?(?:inline-)?comment(?=[\s/>]|$)|(?:&lt;|&#0*60;|&#x0*3c;)\/?(?:inline-)?comment(?=[\s/&;>]|$))/iu;
const FENCE_LINE_PREFIX = /^(?:[ \t]*>)*[ \t]{0,3}/u;
const FENCE_OPEN = /^(`{3,}(?=[^`]*$)|~{3,})/u;
const ASCII_PUNCTUATION = /^[!-/:-@[-`{-~]$/u;
const MAX_NESTING_DEPTH = 48;

export function stripBomAndFrontmatter(raw: string): string {
    const withoutBom = raw.replace(BOM, "");
    const match = FRONTMATTER.exec(withoutBom);
    if (match === null) return withoutBom;
    const body = match[1] ?? "";
    const nonEmpty = body.split(/\r?\n/u).filter((line) => line.trim() !== "");
    // 空 frontmatter `---\n---` 或纯 `#` 注释头部直接剥离。
    if (nonEmpty.length === 0 || nonEmpty.every((line) => line.trimStart().startsWith("#"))) {
        return withoutBom.slice(match[0].length);
    }
    // 使用真实 YAML 解析器校验是否为键值映射对象：既兼容尾随空白、流式多行数组/块标量与 `...` 闭合符，
    // 又不会误删正文开头用两条 `---` 包裹的场景分割段落（解析为字符串而非对象）。
    let parsed: unknown;
    try {
        parsed = parseYaml(body);
    } catch {
        return withoutBom;
    }
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
        return withoutBom;
    }
    return withoutBom.slice(match[0].length);
}

/** 剥离原样 HTML 片段中的全部闭合注释与未闭合 `<!--` 尾部备忘，保留注释外的公开文本。 */
function stripHtmlCommentsInFragment(raw: string): string {
    const withoutClosed = raw.replace(/<!--[\s\S]*?-->/gu, "");
    const unclosedAt = withoutClosed.indexOf("<!--");
    return unclosedAt >= 0 ? withoutClosed.slice(0, unclosedAt) : withoutClosed;
}

/**
 * 在词法分析前剥离围栏代码块与行内反引号代码之外的全部 HTML 注释（`<!-- … -->` 及未闭合的 `<!--` 到文末）：
 * - 同一行多条注释夹着的公开正文（`<!-- 注1 --> 正文 <!-- 注2 -->`）与行内标签包裹的注释（`<span><!-- 注 -->正文</span>`）
 *   只删注释本身，完整保留公开正文与 Markdown 行内格式；
 * - 未闭合 `<!--` 按 CommonMark HTML 注释块语义截断至文末，杜绝草稿末尾备忘外泄；
 * - 围栏代码块、行内代码与反斜杠转义 `\<!--` 原样保留。
 */
export function stripHtmlCommentsFromMarkdown(source: string): string {
    if (!source.includes("<!--")) return source;
    const out: string[] = [];
    let pos = 0;
    let atLineStart = true;
    let activeFence: {readonly char: string; readonly length: number} | null = null;

    while (pos < source.length) {
        if (atLineStart) {
            const nl = source.indexOf("\n", pos);
            const lineEnd = nl < 0 ? source.length : nl;
            const rawLine = source.slice(pos, lineEnd).replace(/\r$/u, "");
            const strippedLine = rawLine.replace(FENCE_LINE_PREFIX, "");

            if (activeFence !== null) {
                const closeRe = new RegExp(`^${activeFence.char}{${String(activeFence.length)},}[ \\t]*$`, "u");
                if (closeRe.test(strippedLine)) {
                    activeFence = null;
                }
                const nextPos = nl < 0 ? source.length : nl + 1;
                out.push(source.slice(pos, nextPos));
                pos = nextPos;
                atLineStart = true;
                continue;
            }

            const opened = FENCE_OPEN.exec(strippedLine);
            if (opened !== null) {
                const marker = opened[1]!;
                activeFence = {char: marker[0]!, length: marker.length};
                const nextPos = nl < 0 ? source.length : nl + 1;
                out.push(source.slice(pos, nextPos));
                pos = nextPos;
                atLineStart = true;
                continue;
            }
        }

        const ch = source[pos]!;
        if (ch === "\n") {
            out.push("\n");
            pos += 1;
            atLineStart = true;
            continue;
        }
        atLineStart = false;

        if (ch === "\\" && ASCII_PUNCTUATION.test(source[pos + 1] ?? "")) {
            out.push(source.slice(pos, pos + 2));
            pos += 2;
            continue;
        }

        if (ch === "`") {
            let runLen = 1;
            while (source[pos + runLen] === "`") runLen += 1;
            // 行内代码不跨空行：只在当前段落范围内配对等长反引号串。
            const blankMatch = /\r?\n[ \t]*\r?\n/u.exec(source.slice(pos + runLen));
            const searchLimit = blankMatch === null ? source.length : pos + runLen + blankMatch.index;
            let scan = pos + runLen;
            let matchedEnd = -1;
            while (scan < searchLimit) {
                const tickIdx = source.indexOf("`", scan);
                if (tickIdx < 0 || tickIdx >= searchLimit) break;
                let closeLen = 1;
                while (source[tickIdx + closeLen] === "`") closeLen += 1;
                if (closeLen === runLen) {
                    matchedEnd = tickIdx + closeLen;
                    break;
                }
                scan = tickIdx + closeLen;
            }
            const end = matchedEnd >= 0 ? matchedEnd : pos + runLen;
            out.push(source.slice(pos, end));
            atLineStart = source[end - 1] === "\n";
            pos = end;
            continue;
        }

        if (ch === "<" && source.startsWith("<!--", pos)) {
            const closeIdx = source.indexOf("-->", pos + 4);
            if (closeIdx < 0) {
                // 未闭合 `<!--`：丢弃从此处至文末的草稿注释，绝不外泄。
                break;
            }
            pos = closeIdx + 3;
            continue;
        }

        out.push(ch);
        pos += 1;
    }

    return out.join("");
}

/**
 * 解包因内部为空、仅含 `<br>`/换行、处于非方言成对 HTML 内或位于缩进段落内而未被 `commentInline` 认领、
 * 但语法完整闭合的合法批注标签（彻底丢弃 `body`/`id` 属性）；
 * 对未闭合或语法畸形的批注原样保留，交由 `assertNoRawCommentTag` 触发 `PrivateNoteLeakError` 失败关闭。
 */
function unwrapClosedComments(raw: string): string {
    if (!COMMENT_RAW_TAG.test(raw)) return raw;
    let out = "";
    let index = 0;
    while (index < raw.length) {
        if (raw[index] === "<") {
            const slice = raw.slice(index);
            const open = openTagAt(slice, COMMENT_TAG_NAMES);
            if (open !== null) {
                const closed = closeInline(slice, open.name, open.length);
                if (closed !== null) {
                    const inner = slice.slice(open.length, closed.start);
                    out += unwrapClosedComments(inner);
                    index += closed.end;
                    continue;
                }
            }
        }
        out += raw[index]!;
        index += 1;
    }
    return out;
}

/**
 * 在尚未把 `Tokens.Escape`（`\<`）或 HTML 实体（`&lt;`）解码成显示文本的原始词法字段上，
 * 拦截任何未被认领/未闭合的原始 `<comment`、`<inline-comment` 及其闭合标签。
 */
function assertNoRawCommentTag(rawText: string, location: string): void {
    if (COMMENT_RAW_TAG.test(rawText)) {
        throw new PrivateNoteLeakError(`Malformed or disallowed private comment tag detected in ${location}`);
    }
}

function safeExportHref(raw: string | undefined): string | null {
    if (typeof raw !== "string") return null;
    const trimmed = raw.trim();
    if (trimmed === "") return null;
    try {
        const parsed = new URL(trimmed);
        if (parsed.protocol === "http:" || parsed.protocol === "https:" || parsed.protocol === "mailto:") {
            return parsed.href;
        }
    } catch {
        return null;
    }
    return null;
}

function inlinePlainText(spans: readonly ExportInlineSpan[]): string {
    let out = "";
    for (const span of spans) {
        switch (span.kind) {
            case "text":
            case "code":
                out += span.text;
                break;
            case "br":
                out += "\n";
                break;
            case "image":
                out += span.alt === "" ? "" : `[${span.alt}]`;
                break;
            case "ruby":
                out += inlinePlainText(span.base);
                break;
            case "strong":
            case "em":
            case "del":
            case "mark":
            case "color":
            case "sup":
            case "sub":
            case "link":
                out += inlinePlainText(span.children);
                break;
        }
    }
    return out;
}

function assertNoUnescapedCommentTag(rawMarkdown: string, location: string): void {
    if (UNESCAPED_MARKDOWN_COMMENT_TAG.test(rawMarkdown)) {
        throw new PrivateNoteLeakError(`Malformed or disallowed private comment tag detected in ${location}`);
    }
}

function escapeMarkdownText(text: string): string {
    return text.replace(/([\\`*_~[\]<])/gu, "\\$1");
}

export function renderInlineMarkdown(spans: readonly ExportInlineSpan[]): string {
    let out = "";
    for (const span of spans) {
        switch (span.kind) {
            case "text":
                out += escapeMarkdownText(span.text);
                break;
            case "strong":
                out += `**${renderInlineMarkdown(span.children)}**`;
                break;
            case "em":
                out += `*${renderInlineMarkdown(span.children)}*`;
                break;
            case "del":
                out += `~~${renderInlineMarkdown(span.children)}~~`;
                break;
            case "code": {
                assertNoRawCommentTag(span.text, "inline.code");
                const tickRuns = span.text.match(/`+/gu) ?? [];
                const maxTicks = tickRuns.reduce((max, run) => Math.max(max, run.length), 0);
                const fence = "`".repeat(maxTicks + 1);
                const pad = span.text.startsWith("`") || span.text.endsWith("`") ? " " : "";
                out += `${fence}${pad}${span.text}${pad}${fence}`;
                break;
            }
            case "br":
                out += "  \n";
                break;
            case "ruby": {
                const base = inlinePlainText(span.base);
                out += span.ruby === "" ? base : `<ruby>${escapeHtmlLite(base)}<rt>${escapeHtmlLite(span.ruby)}</rt></ruby>`;
                break;
            }
            case "mark":
                out += `<mark>${renderInlineMarkdown(span.children)}</mark>`;
                break;
            case "color":
                out += renderInlineMarkdown(span.children);
                break;
            case "sup":
                out += `<sup>${renderInlineMarkdown(span.children)}</sup>`;
                break;
            case "sub":
                out += `<sub>${renderInlineMarkdown(span.children)}</sub>`;
                break;
            case "link": {
                const inner = renderInlineMarkdown(span.children);
                out += span.href !== null ? `[${inner}](${span.href})` : inner;
                break;
            }
            case "image":
                out += span.alt === "" ? "" : `![${escapeMarkdownText(span.alt)}]()`;
                break;
        }
    }
    return out;
}

function escapeHtmlLite(text: string): string {
    return text
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;");
}

function convertInlineTokens(tokens: readonly Token[], depth: number): ExportInlineSpan[] {
    if (depth > MAX_NESTING_DEPTH) return [];
    const out: ExportInlineSpan[] = [];

    for (const token of tokens) {
        switch (token.type) {
            case "text": {
                const t = token as Tokens.Text;
                if (Array.isArray(t.tokens) && t.tokens.length > 0) {
                    out.push(...convertInlineTokens(t.tokens, depth + 1));
                } else {
                    // 在实体解码前校验原始文本不含未转义 `<comment`；合法的 `&lt;comment&gt;` 允许解码为普通字面文本。
                    assertNoUnescapedCommentTag(t.text, "text");
                    const decoded = decodeHTMLStrict(t.text);
                    if (decoded !== "") out.push({kind: "text", text: decoded});
                }
                break;
            }
            case "escape": {
                // `\<` 等反斜杠转义由作者或编辑器显式写出，解码为字面字符。
                const t = token as Tokens.Escape;
                const decoded = decodeHTMLStrict(t.text);
                if (decoded !== "") out.push({kind: "text", text: decoded});
                break;
            }
            case "strong": {
                const t = token as Tokens.Strong;
                out.push({kind: "strong", children: convertInlineTokens(t.tokens ?? [], depth + 1)});
                break;
            }
            case "em": {
                const t = token as Tokens.Em;
                out.push({kind: "em", children: convertInlineTokens(t.tokens ?? [], depth + 1)});
                break;
            }
            case "del": {
                const t = token as Tokens.Del;
                out.push({kind: "del", children: convertInlineTokens(t.tokens ?? [], depth + 1)});
                break;
            }
            case "codespan": {
                const t = token as Tokens.Codespan;
                // 代码片段内反斜杠不是转义符，出现任何 `<comment` / `<inline-comment` 一律按失败关闭拦截。
                assertNoRawCommentTag(t.text, "codespan");
                out.push({kind: "code", text: decodeHTMLStrict(t.text)});
                break;
            }
            case "br":
            case "htmlBreak": {
                out.push({kind: "br"});
                break;
            }
            case "commentInline": {
                // 只解包被批注的正文子单元，彻底丢弃 body/id 私密便签属性。
                const t = token as {tokens?: Token[]};
                out.push(...convertInlineTokens(t.tokens ?? [], depth + 1));
                break;
            }
            case "ruby": {
                const t = token as {tokens?: Token[]; text?: string};
                const ruby = unwrapClosedComments(t.text ?? "");
                assertNoUnescapedCommentTag(ruby, "ruby.text");
                out.push({kind: "ruby", base: convertInlineTokens(t.tokens ?? [], depth + 1), ruby});
                break;
            }
            case "textMark": {
                const t = token as {tag?: string; color?: string | null; style?: string | null; tokens?: Token[]};
                const children = convertInlineTokens(t.tokens ?? [], depth + 1);
                const colorCandidate = t.color ?? (typeof t.style === "string" ? (onlyColor(t.style, "color") ?? onlyColor(t.style, "background-color")) : null);
                const safeColor = typeof colorCandidate === "string"
                    ? (onlyColor(`color:${colorCandidate}`, "color") ?? onlyColor(colorCandidate, "color") ?? onlyColor(colorCandidate, "background-color"))
                    : null;
                if (t.tag === "sup") out.push({kind: "sup", children});
                else if (t.tag === "sub") out.push({kind: "sub", children});
                else if (t.tag === "mark") out.push({kind: "mark", color: safeColor, children});
                else if (safeColor !== null) out.push({kind: "color", color: safeColor, children});
                else out.push(...children);
                break;
            }
            case "htmlMark": {
                const t = token as {tag?: string; tokens?: Token[]};
                const children = convertInlineTokens(t.tokens ?? [], depth + 1);
                if (t.tag === "strong" || t.tag === "b") out.push({kind: "strong", children});
                else if (t.tag === "em" || t.tag === "i") out.push({kind: "em", children});
                else if (t.tag === "del" || t.tag === "s") out.push({kind: "del", children});
                else out.push(...children);
                break;
            }
            case "equalsHighlight": {
                const t = token as {tokens?: Token[]; text?: string};
                const children = Array.isArray(t.tokens)
                    ? convertInlineTokens(t.tokens, depth + 1)
                    : convertInlineTokens([{type: "text", raw: t.text ?? "", text: t.text ?? ""} as Tokens.Text], depth + 1);
                out.push({kind: "mark", color: null, children});
                break;
            }
            case "link": {
                const t = token as Tokens.Link;
                if (typeof t.title === "string" && t.title !== "") {
                    assertNoUnescapedCommentTag(unwrapClosedComments(t.title), "link.title");
                }
                if (typeof t.href === "string" && t.href !== "") {
                    assertNoUnescapedCommentTag(t.href, "link.href");
                }
                out.push({kind: "link", href: safeExportHref(t.href), children: convertInlineTokens(t.tokens ?? [], depth + 1)});
                break;
            }
            case "image": {
                const t = token as Tokens.Image & {tokens?: Token[]};
                if (typeof t.title === "string" && t.title !== "") {
                    assertNoUnescapedCommentTag(unwrapClosedComments(t.title), "image.title");
                }
                if (typeof t.href === "string" && t.href !== "") {
                    assertNoUnescapedCommentTag(t.href, "image.href");
                }
                let alt = "";
                if (Array.isArray(t.tokens) && t.tokens.length > 0) {
                    alt = inlinePlainText(convertInlineTokens(t.tokens, depth + 1)).trim();
                } else {
                    const unwrappedAlt = unwrapClosedComments(t.text ?? "");
                    assertNoUnescapedCommentTag(unwrappedAlt, "image.alt");
                    alt = decodeHTMLStrict(unwrappedAlt).trim();
                }
                out.push({kind: "image", alt});
                break;
            }
            case "checkbox": {
                const t = token as {checked?: boolean};
                out.push({kind: "text", text: t.checked === true ? "[x] " : "[ ] "});
                break;
            }
            case "footnoteRef": {
                const raw = String((token as {raw?: string}).raw ?? "");
                assertNoUnescapedCommentTag(raw, "footnoteRef");
                out.push({kind: "text", text: raw});
                break;
            }
            case "mathInline": {
                const raw = String((token as {raw?: string}).raw ?? "");
                assertNoRawCommentTag(raw, "mathInline");
                out.push({kind: "code", text: raw.replace(/^\$+|\$+$/gu, "")});
                break;
            }
            case "html":
            case "rawHtmlInline": {
                const raw = String((token as {text?: string; raw?: string}).text ?? (token as {raw?: string}).raw ?? "");
                const withoutComments = stripHtmlCommentsInFragment(raw);
                const unwrapped = unwrapClosedComments(withoutComments);
                assertNoUnescapedCommentTag(unwrapped, "rawHtmlInline");
                if (/^<br\s*\/?>$/iu.test(unwrapped.trim())) {
                    out.push({kind: "br"});
                    break;
                }
                if (unwrapped !== "") out.push({kind: "text", text: unwrapped});
                break;
            }
            default: {
                const fallback = token as {tokens?: Token[]; text?: string; raw?: string};
                if (Array.isArray(fallback.tokens)) {
                    out.push(...convertInlineTokens(fallback.tokens, depth + 1));
                } else {
                    const rawText = unwrapClosedComments(stripHtmlCommentsInFragment(String(fallback.text ?? fallback.raw ?? "")));
                    assertNoUnescapedCommentTag(rawText, `inline.${token.type}`);
                    const text = decodeHTMLStrict(rawText);
                    if (text !== "") out.push({kind: "text", text});
                }
                break;
            }
        }
    }
    return out;
}

function stripFirstLineFromInlineTokens(tokens: readonly Token[]): Token[] {
    for (let i = 0; i < tokens.length; i += 1) {
        const tok = tokens[i]!;
        if (tok.type === "br" || tok.type === "htmlBreak") {
            return tokens.slice(i + 1);
        }
        if (tok.type === "text") {
            const t = tok as Tokens.Text;
            if (Array.isArray(t.tokens) && t.tokens.length > 0) {
                const sub = stripFirstLineFromInlineTokens(t.tokens);
                if (sub.length > 0 || t.text.includes("\n")) {
                    return [...sub, ...tokens.slice(i + 1)];
                }
            } else {
                const nl = t.text.indexOf("\n");
                if (nl >= 0) {
                    const rest = t.text.slice(nl + 1);
                    const head: Token[] = rest === "" ? [] : [{type: "text", raw: rest, text: rest} as Tokens.Text];
                    return [...head, ...tokens.slice(i + 1)];
                }
            }
        }
    }
    return [];
}

function convertBlockTokens(tokens: readonly Token[], depth: number): ExportContentBlock[] {
    if (depth > MAX_NESTING_DEPTH) return [];
    const out: ExportContentBlock[] = [];

    for (const token of tokens) {
        switch (token.type) {
            case "space":
                break;
            case "def": {
                const rawDef = String((token as {raw?: string}).raw ?? "");
                assertNoUnescapedCommentTag(unwrapClosedComments(rawDef), "def");
                break;
            }
            case "commentBlock": {
                // 块级批注同样彻底丢弃 body/id 属性，只解包内部正文块。
                const t = token as {tokens?: Token[]};
                out.push(...convertBlockTokens(t.tokens ?? [], depth + 1));
                break;
            }
            case "paragraph": {
                const t = token as Tokens.Paragraph;
                const inlines = convertInlineTokens(t.tokens ?? [], depth + 1);
                const text = inlinePlainText(inlines);
                if (inlines.length > 0 || text.trim() !== "") {
                    out.push({kind: "paragraph", inlines, text});
                }
                break;
            }
            case "heading": {
                const t = token as Tokens.Heading;
                const level = Math.min(6, Math.max(1, t.depth)) as 1 | 2 | 3 | 4 | 5 | 6;
                const inlines = convertInlineTokens(t.tokens ?? [], depth + 1);
                out.push({kind: "heading", level, inlines, text: inlinePlainText(inlines)});
                break;
            }
            case "blockquote": {
                const t = token as Tokens.Blockquote;
                const inner = t.tokens ?? [];
                const first = inner[0];
                if (first !== undefined && first.type === "paragraph") {
                    const firstPara = first as Tokens.Paragraph;
                    const firstInlines = convertInlineTokens(firstPara.tokens ?? [], depth + 1);
                    const firstLines = inlinePlainText(firstInlines).split(/\r?\n/u);
                    const head = parseCalloutHead(firstLines[0] ?? "");
                    if (head !== null) {
                        const title = head.title ?? "";
                        const restInlineTokens = stripFirstLineFromInlineTokens(firstPara.tokens ?? []);
                        const restFirstInlines = convertInlineTokens(restInlineTokens, depth + 1);
                        const restFirstText = inlinePlainText(restFirstInlines);
                        const childBlocks: ExportContentBlock[] = [];
                        if (restFirstText.trim() !== "") {
                            childBlocks.push({kind: "paragraph", inlines: restFirstInlines, text: restFirstText});
                        }
                        childBlocks.push(...convertBlockTokens(inner.slice(1), depth + 1));
                        out.push({kind: "callout", calloutType: head.type, title, blocks: childBlocks});
                        break;
                    }
                }
                out.push({kind: "blockquote", blocks: convertBlockTokens(inner, depth + 1)});
                break;
            }
            case "list": {
                const t = token as Tokens.List;
                const items = t.items.map((item) => convertBlockTokens(item.tokens ?? [], depth + 1));
                out.push({kind: "list", ordered: t.ordered === true, items});
                break;
            }
            case "text": {
                const t = token as Tokens.Text;
                const inlines = Array.isArray(t.tokens) && t.tokens.length > 0
                    ? convertInlineTokens(t.tokens, depth + 1)
                    : convertInlineTokens([{type: "text", raw: t.text, text: t.text} as Tokens.Text], depth + 1);
                out.push({kind: "paragraph", inlines, text: inlinePlainText(inlines)});
                break;
            }
            case "code": {
                const t = token as Tokens.Code & {codeBlockStyle?: string};
                if (t.codeBlockStyle === "indented" && COMMENT_RAW_TAG.test(t.text)) {
                    // 中文作者常在段首按 Tab 或 4 空格缩进正文段落：解包其中完整闭合的批注并转为普通段落，
                    // 任何未闭合或残缺的批注标签立即触发 PrivateNoteLeakError 失败关闭。
                    const unwrapped = unwrapClosedComments(stripHtmlCommentsInFragment(t.text));
                    assertNoRawCommentTag(unwrapped, "code.indented");
                    for (const paraChunk of unwrapped.split(/\r?\n[ \t]*\r?\n/u)) {
                        const trimmed = paraChunk.trim();
                        if (trimmed === "") continue;
                        const lexing = defaultMarkdownLexing();
                        const inlineToks = lexing.inlineTokens(lexing.lexer(), trimmed);
                        const inlines = convertInlineTokens(inlineToks, depth + 1);
                        const text = inlinePlainText(inlines);
                        if (inlines.length > 0 || text.trim() !== "") {
                            out.push({kind: "paragraph", inlines, text});
                        }
                    }
                    break;
                }
                // 围栏代码块（或不含合法闭合批注的代码块）中出现任何 `<comment` / `<inline-comment` 一律失败关闭。
                assertNoRawCommentTag(t.text, "code");
                const lang = typeof t.lang === "string" && /^[a-zA-Z0-9_+-]{1,32}$/u.test(t.lang.trim()) ? t.lang.trim() : null;
                out.push({kind: "code", lang, code: t.text});
                break;
            }
            case "table": {
                const t = token as Tokens.Table;
                assertNoUnescapedCommentTag(unwrapClosedComments(t.raw), "table.raw");
                const header = t.header.map((cell) => convertInlineTokens(cell.tokens ?? [], depth + 1));
                const rows = t.rows.map((row) => row.map((cell) => convertInlineTokens(cell.tokens ?? [], depth + 1)));
                out.push({kind: "table", header, rows});
                break;
            }
            case "hr": {
                out.push({kind: "hr"});
                break;
            }
            case "align": {
                const t = token as {
                    open?: {attributes?: ReadonlyMap<string, string>};
                    value?: string;
                    align?: string;
                    tokens?: Token[];
                };
                const rawAlign = t.open?.attributes?.get("value") ?? t.value ?? t.align ?? "left";
                const align = rawAlign === "center" || rawAlign === "right" || rawAlign === "justify" ? rawAlign : "left";
                out.push({kind: "align", align, blocks: convertBlockTokens(t.tokens ?? [], depth + 1)});
                break;
            }
            case "bilingual": {
                const t = token as {
                    open?: {attributes?: ReadonlyMap<string, string>};
                    tokens?: Token[];
                };
                const translation = unwrapClosedComments(t.open?.attributes?.get("text") ?? "");
                assertNoUnescapedCommentTag(translation, "bilingual.text");
                out.push({kind: "bilingual", translation, blocks: convertBlockTokens(t.tokens ?? [], depth + 1)});
                break;
            }
            case "htmlEmbed": {
                const rawHtml = String((token as {html?: string; raw?: string}).html ?? (token as {raw?: string}).raw ?? "");
                const withoutHtmlComments = unwrapClosedComments(stripHtmlCommentsInFragment(rawHtml)).trim();
                assertNoUnescapedCommentTag(withoutHtmlComments, "htmlEmbed");
                if (withoutHtmlComments !== "") {
                    out.push({kind: "paragraph", inlines: [{kind: "text", text: withoutHtmlComments}], text: withoutHtmlComments});
                }
                break;
            }
            case "html":
            case "htmlBlock": {
                const raw = String((token as {text?: string; raw?: string}).text ?? (token as {raw?: string}).raw ?? "");
                const withoutHtmlComments = unwrapClosedComments(stripHtmlCommentsInFragment(raw)).trim();
                assertNoUnescapedCommentTag(withoutHtmlComments, "htmlBlock");
                if (withoutHtmlComments !== "") {
                    out.push({kind: "paragraph", inlines: [{kind: "text", text: withoutHtmlComments}], text: withoutHtmlComments});
                }
                break;
            }
            default: {
                const fallback = token as {tokens?: Token[]; text?: string; raw?: string};
                if (Array.isArray(fallback.tokens)) {
                    out.push(...convertBlockTokens(fallback.tokens, depth + 1));
                } else {
                    const raw = unwrapClosedComments(stripHtmlCommentsInFragment(String(fallback.text ?? fallback.raw ?? ""))).trim();
                    assertNoUnescapedCommentTag(raw, `block.${token.type}`);
                    if (raw !== "") {
                        out.push({kind: "paragraph", inlines: [{kind: "text", text: raw}], text: raw});
                    }
                }
                break;
            }
        }
    }
    return out;
}

/**
 * 将结构化块渲染回干净的标准 Markdown，`headingShift` 用于单文件合集模式下将章内标题整体下移，
 * 避免与书名/卷名/章名标题冲突。
 */
export function renderBlocksToMarkdown(blocks: readonly ExportContentBlock[], headingShift = 0): string {
    const chunks: string[] = [];
    for (const block of blocks) {
        switch (block.kind) {
            case "paragraph": {
                const line = renderInlineMarkdown(block.inlines).trim();
                if (line !== "") chunks.push(line);
                break;
            }
            case "heading": {
                const shifted = Math.min(6, Math.max(1, block.level + headingShift));
                chunks.push(`${"#".repeat(shifted)} ${renderInlineMarkdown(block.inlines).trim()}`);
                break;
            }
            case "blockquote": {
                const inner = renderBlocksToMarkdown(block.blocks, headingShift);
                if (inner !== "") {
                    chunks.push(inner.split("\n").map((line) => (line === "" ? ">" : `> ${line}`)).join("\n"));
                }
                break;
            }
            case "callout": {
                const cleanTitle = escapeMarkdownText(block.title.trim());
                const head = `> [!${block.calloutType.toUpperCase()}]${cleanTitle !== "" ? ` ${cleanTitle}` : ""}`;
                const inner = renderBlocksToMarkdown(block.blocks, headingShift);
                const quoted = inner === "" ? "" : `\n${inner.split("\n").map((line) => (line === "" ? ">" : `> ${line}`)).join("\n")}`;
                chunks.push(`${head}${quoted}`);
                break;
            }
            case "list": {
                const lines: string[] = [];
                block.items.forEach((itemBlocks, idx) => {
                    const bullet = block.ordered ? `${String(idx + 1)}. ` : "- ";
                    const inner = renderBlocksToMarkdown(itemBlocks, headingShift);
                    const itemLines = inner.split("\n");
                    if (itemLines.length > 0) {
                        lines.push(`${bullet}${itemLines[0] ?? ""}`);
                        for (const rest of itemLines.slice(1)) {
                            lines.push(rest === "" ? "" : `   ${rest}`);
                        }
                    }
                });
                if (lines.length > 0) chunks.push(lines.join("\n"));
                break;
            }
            case "code": {
                assertNoRawCommentTag(block.code, "render.code");
                const fenceRuns = block.code.match(/`{3,}/gu) ?? [];
                const maxRun = fenceRuns.reduce((max, run) => Math.max(max, run.length), 2);
                const fence = "`".repeat(maxRun + 1);
                chunks.push(`${fence}${block.lang ?? ""}\n${block.code.replace(/\n$/u, "")}\n${fence}`);
                break;
            }
            case "table": {
                const escapeCell = (spans: readonly ExportInlineSpan[]): string =>
                    renderInlineMarkdown(spans).replaceAll("|", "\\|").replace(/\r?\n/gu, "<br>");
                const headCells = block.header.map(escapeCell);
                const sepCells = block.header.map(() => "---");
                const rowLines = block.rows.map((row) => `| ${row.map(escapeCell).join(" | ")} |`);
                chunks.push([`| ${headCells.join(" | ")} |`, `| ${sepCells.join(" | ")} |`, ...rowLines].join("\n"));
                break;
            }
            case "hr": {
                chunks.push("---");
                break;
            }
            case "align": {
                const inner = renderBlocksToMarkdown(block.blocks, headingShift);
                if (inner !== "") chunks.push(inner);
                break;
            }
            case "bilingual": {
                const parts: string[] = [];
                if (block.translation.trim() !== "") parts.push(`> ${escapeMarkdownText(block.translation.trim())}`);
                const inner = renderBlocksToMarkdown(block.blocks, headingShift);
                if (inner !== "") parts.push(inner);
                if (parts.length > 0) chunks.push(parts.join("\n\n"));
                break;
            }
        }
    }
    return chunks.join("\n\n");
}

/** 提取纯文本段落列表（供 TXT 与纯文本衍生格式使用）。 */
export function extractPlainParagraphs(blocks: readonly ExportContentBlock[]): string[] {
    const paragraphs: string[] = [];

    const pushLines = (raw: string): void => {
        for (const line of raw.split(/\r?\n/u)) {
            const trimmed = line.trim();
            if (trimmed !== "") {
                paragraphs.push(trimmed);
            }
        }
    };

    const walk = (list: readonly ExportContentBlock[]): void => {
        for (const block of list) {
            switch (block.kind) {
                case "paragraph":
                case "heading":
                    pushLines(block.text);
                    break;
                case "blockquote":
                case "align":
                    walk(block.blocks);
                    break;
                case "callout":
                    if (block.title.trim() !== "") pushLines(block.title);
                    walk(block.blocks);
                    break;
                case "bilingual":
                    if (block.translation.trim() !== "") pushLines(block.translation);
                    walk(block.blocks);
                    break;
                case "list":
                    block.items.forEach((itemBlocks, idx) => {
                        const sub = extractPlainParagraphs(itemBlocks);
                        sub.forEach((line, subIdx) => {
                            const prefix = subIdx === 0 ? (block.ordered ? `${String(idx + 1)}. ` : "• ") : "";
                            paragraphs.push(`${prefix}${line}`);
                        });
                    });
                    break;
                case "code":
                    assertNoRawCommentTag(block.code, "plainParagraph.code");
                    for (const line of block.code.split(/\r?\n/u)) {
                        if (line.trim() !== "") paragraphs.push(line);
                    }
                    break;
                case "table": {
                    const head = block.header.map(inlinePlainText).join("    ").trim();
                    if (head !== "") paragraphs.push(head);
                    for (const row of block.rows) {
                        const line = row.map(inlinePlainText).join("    ").trim();
                        if (line !== "") paragraphs.push(line);
                    }
                    break;
                }
                case "hr":
                    paragraphs.push("* * *");
                    break;
            }
        }
    };

    walk(blocks);
    return paragraphs;
}

export interface SanitizedChapterContent {
    readonly markdown: string;
    readonly paragraphs: readonly string[];
    readonly blocks: readonly ExportContentBlock[];
    readonly words: number;
}

export function sanitizeChapterMarkdown(rawSource: string): SanitizedChapterContent {
    const withoutFrontmatter = stripBomAndFrontmatter(rawSource);
    const cleanBody = stripHtmlCommentsFromMarkdown(withoutFrontmatter);
    const words = countWords(cleanBody, BUILTIN_DIALECT_TABLE);
    if (cleanBody.trim() === "") {
        return {markdown: "", paragraphs: [], blocks: [], words: 0};
    }
    const hasEscapedLiteralComment = ESCAPED_LITERAL_COMMENT.test(cleanBody);
    const tokens = defaultMarkdownLexing().lexer().lex(cleanBody);
    const blocks = convertBlockTokens(tokens, 0);
    const markdown = renderBlocksToMarkdown(blocks, 0);
    const paragraphs = extractPlainParagraphs(blocks);

    // 最终产物统一复扫关卡：Markdown 输出中绝不能存在未转义的 `<comment` / `<inline-comment`；
    // 当源文不含显式转义字面量（`\<comment` / `&lt;comment`）时，纯文本段落中同样零 `<comment` 出现。
    assertNoUnescapedCommentTag(markdown, "output.markdown");
    if (!hasEscapedLiteralComment) {
        for (const paragraph of paragraphs) {
            assertNoRawCommentTag(paragraph, "output.paragraphs");
        }
    }

    return {markdown, paragraphs, blocks, words};
}
