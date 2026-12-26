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

import {BUILTIN_DIALECT_TABLE, countWords, onlyColor, parseCalloutHead} from "@notnotype/nb-markdown-core";
import { closeInline, COMMENT_TAG_NAMES, defaultMarkdownLexing, openTagAt } from "@notnotype/nb-markdown-core/marked";

import type {ExportContentBlock, ExportInlineSpan} from "../shared/contracts";

export class PrivateNoteLeakError extends Error {
    readonly code = "private-note-leak" as const;

    constructor(detail: string) {
        super(detail);
        this.name = "PrivateNoteLeakError";
    }
}

const BOM = /^\uFEFF/u;
const FRONTMATTER = /^---\r?\n((?:(?!(?:---)[ \t]*(?:\r?\n|$))[^\r\n]*\r?\n)*)---(?:\r?\n|$)/u;
const YAML_KEY_LINE = /^(?:[^\s:#"'{}\[\],&*!|>%@`][^:\r\n]*|"(?:\\.|[^"\r\n])+"|'(?:''|[^'\r\n])+')\s*:(?:\s|$)/u;
const COMMENT_CANDIDATE = /<\/?(?:inline-)?comment(?=[\s/>]|$)/iu;
const HTML_COMMENT = /^<!--[\s\S]*?-->$/u;
const MAX_NESTING_DEPTH = 48;

/**
 * 解包因内部为空或仅含 `<br>`/换行而未被 `commentInline` 认领、但语法完整闭合的合法批注标签；
 * 对未闭合或语法畸形的批注原样保留，交由 `assertNoResidualComment` 触发 `PrivateNoteLeakError` 失败关闭。
 */
function unwrapClosedEmptyComments(raw: string): string {
    if (!COMMENT_CANDIDATE.test(raw)) return raw;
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
                    out += unwrapClosedEmptyComments(inner);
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

export function stripBomAndFrontmatter(raw: string): string {
    const withoutBom = raw.replace(BOM, "");
    const match = FRONTMATTER.exec(withoutBom);
    if (match === null) return withoutBom;
    const body = match[1] ?? "";
    const rawLines = body.split(/\r?\n/u);
    const nonEmpty = rawLines.filter((line) => line.trim() !== "");
    // 空 frontmatter `---\n---` 视作合法空属性头剥离。
    if (nonEmpty.length === 0) return withoutBom.slice(match[0].length);
    const nonComment = nonEmpty.filter((line) => !line.trimStart().startsWith("#"));
    const hasOnlyComments = nonComment.length === 0;
    const hasKeyValue = nonComment.some((line) => YAML_KEY_LINE.test(line));
    const allYamlLike = nonComment.every((line) => YAML_KEY_LINE.test(line) || /^[ \t]+/u.test(line) || /^-\s+/u.test(line));
    if (!hasOnlyComments && (!hasKeyValue || !allYamlLike)) return withoutBom;
    return withoutBom.slice(match[0].length);
}

function assertNoResidualComment(text: string, location: string): void {
    if (COMMENT_CANDIDATE.test(text) || COMMENT_CANDIDATE.test(decodeHTMLStrict(text))) {
        throw new PrivateNoteLeakError(`Malformed private comment tag detected in ${location}`);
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

function escapeMarkdownText(text: string): string {
    return text.replace(/([\\`*_~[\]])/gu, "\\$1");
}

export function renderInlineMarkdown(spans: readonly ExportInlineSpan[]): string {
    let out = "";
    for (const span of spans) {
        switch (span.kind) {
            case "text":
                assertNoResidualComment(span.text, "inline.text");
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
                assertNoResidualComment(span.ruby, "inline.ruby");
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
                    assertNoResidualComment(t.text, "text");
                    const decoded = decodeHTMLStrict(t.text);
                    assertNoResidualComment(decoded, "text");
                    if (decoded !== "") out.push({kind: "text", text: decoded});
                }
                break;
            }
            case "escape": {
                const t = token as Tokens.Escape;
                const decoded = decodeHTMLStrict(t.text);
                assertNoResidualComment(decoded, "escape");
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
                const ruby = t.text ?? "";
                assertNoResidualComment(ruby, "ruby.text");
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
                    : [{kind: "text" as const, text: t.text ?? ""}];
                out.push({kind: "mark", color: null, children});
                break;
            }
            case "link": {
                const t = token as Tokens.Link;
                out.push({kind: "link", href: safeExportHref(t.href), children: convertInlineTokens(t.tokens ?? [], depth + 1)});
                break;
            }
            case "image": {
                const t = token as Tokens.Image & {tokens?: Token[]};
                const alt = Array.isArray(t.tokens) && t.tokens.length > 0
                    ? inlinePlainText(convertInlineTokens(t.tokens, depth + 1)).trim()
                    : decodeHTMLStrict(unwrapClosedEmptyComments(t.text ?? "")).trim();
                assertNoResidualComment(alt, "image.alt");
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
                assertNoResidualComment(raw, "footnoteRef");
                out.push({kind: "text", text: raw});
                break;
            }
            case "mathInline": {
                const raw = String((token as {raw?: string}).raw ?? "");
                assertNoResidualComment(raw, "mathInline");
                out.push({kind: "code", text: raw.replace(/^\$+|\$+$/gu, "")});
                break;
            }
            case "html":
            case "rawHtmlInline": {
                const raw = String((token as {text?: string; raw?: string}).text ?? (token as {raw?: string}).raw ?? "");
                if (HTML_COMMENT.test(raw.trim())) break;
                const unwrapped = unwrapClosedEmptyComments(raw);
                assertNoResidualComment(unwrapped, "rawHtmlInline");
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
                    const rawText = unwrapClosedEmptyComments(String(fallback.text ?? fallback.raw ?? ""));
                    assertNoResidualComment(rawText, `inline.${token.type}`);
                    const text = decodeHTMLStrict(rawText);
                    assertNoResidualComment(text, `inline.${token.type}`);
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
            case "def":
                break;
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
                        const title = unwrapClosedEmptyComments(head.title ?? "");
                        assertNoResidualComment(title, "callout.title");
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
                const t = token as Tokens.Code;
                const lang = typeof t.lang === "string" && /^[a-zA-Z0-9_+-]{1,32}$/u.test(t.lang.trim()) ? t.lang.trim() : null;
                out.push({kind: "code", lang, code: t.text});
                break;
            }
            case "table": {
                const t = token as Tokens.Table;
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
                const translation = unwrapClosedEmptyComments(t.open?.attributes?.get("text") ?? "");
                assertNoResidualComment(translation, "bilingual.text");
                out.push({kind: "bilingual", translation, blocks: convertBlockTokens(t.tokens ?? [], depth + 1)});
                break;
            }
            case "htmlEmbed": {
                const rawHtml = String((token as {html?: string; raw?: string}).html ?? (token as {raw?: string}).raw ?? "");
                const withoutHtmlComments = unwrapClosedEmptyComments(rawHtml.replace(/<!--[\s\S]*?-->/gu, "")).trim();
                assertNoResidualComment(withoutHtmlComments, "htmlEmbed");
                if (withoutHtmlComments !== "") {
                    out.push({kind: "paragraph", inlines: [{kind: "text", text: withoutHtmlComments}], text: withoutHtmlComments});
                }
                break;
            }
            case "html":
            case "htmlBlock": {
                const raw = String((token as {text?: string; raw?: string}).text ?? (token as {raw?: string}).raw ?? "");
                if (HTML_COMMENT.test(raw.trim())) break;
                const withoutHtmlComments = unwrapClosedEmptyComments(raw.replace(/<!--[\s\S]*?-->/gu, "")).trim();
                assertNoResidualComment(withoutHtmlComments, "htmlBlock");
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
                    const raw = unwrapClosedEmptyComments(String(fallback.text ?? fallback.raw ?? "").replace(/<!--[\s\S]*?-->/gu, "")).trim();
                    assertNoResidualComment(raw, `block.${token.type}`);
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
                const head = `> [!${block.calloutType.toUpperCase()}]${block.title.trim() !== "" ? ` ${block.title.trim()}` : ""}`;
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
                if (block.translation.trim() !== "") parts.push(`> ${block.translation.trim()}`);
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
                assertNoResidualComment(trimmed, "plainParagraph");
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
    const words = countWords(rawSource, BUILTIN_DIALECT_TABLE);
    const body = stripBomAndFrontmatter(rawSource);
    if (body.trim() === "") {
        return {markdown: "", paragraphs: [], blocks: [], words: 0};
    }
    const tokens = defaultMarkdownLexing().lexer().lex(body);
    const blocks = convertBlockTokens(tokens, 0);
    const markdown = renderBlocksToMarkdown(blocks, 0);
    const paragraphs = extractPlainParagraphs(blocks);
    return {markdown, paragraphs, blocks, words};
}
