/**
 * NeuroBook 方言发布净化器与批注保密对账（`site.novels` 输出 9、ADR 0066 决策 4、t04 计划审查 B2/I6/I7）：
 *
 * 1. 剥离 BOM 与 YAML frontmatter；
 * 2. 批注全量对账失败关闭（B2）：
 *    源文（及实体解码文本）中所有 `<comment` / `</comment` / `<inline-comment` / `</inline-comment` 候选标签
 *    必须全部由 `defaultMarkdownLexing()` 认领为 `commentInline` 或 `commentBlock`；
 *    任何未认领的批注标签（含自闭合、空内容、仅换行、跨空行、`<kbd>`/`<html>`/链接标题/脚注/公式/代码块内）
 *    一律按失败关闭拒发（422 `malformed_comment_tag`）；
 * 3. 白名单逐字段重建安全 HTML 与纯文本，绝不透传父单元 `raw` / `text` / `title` 或 `tokens.links`；
 * 4. 公开字数以通过批注对账的源文调用 `@notnotype/nb-markdown-core` 的 `countWords(..., BUILTIN_DIALECT_TABLE)` 计算，
 *    与桌面端写作字数 100% 一致；
 * 5. 对全部产出（HTML 解码后、纯文本、摘录、章节标题、作者的话）执行防泄漏复扫，零批注残留。
 */

import {decodeHTMLStrict} from "entities";
import type {Token, Tokens} from "marked";

import {BUILTIN_DIALECT_TABLE, countWords, onlyColor, parseCalloutHead} from "@notnotype/nb-markdown-core";
import {defaultMarkdownLexing} from "@notnotype/nb-markdown-core/marked";
import {NOVELS_LIMITS, sliceCodePoints} from "@notnotype/nb-site-novels-contract";

import {sha256Hex} from "../crypto";
import {NovelsFailure} from "../errors";

export const CURRENT_SANITIZER_VERSION = 1;

const BOM = /^\uFEFF/u;
const FRONTMATTER = /^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/u;
const COMMENT_TAG_CANDIDATE = /<\/?(?:inline-)?comment(?=[\s/>]|$)/giu;
const MAX_NESTING_DEPTH = 32;

export interface SanitizedBlock {
    readonly blockIndex: number;
    readonly commentable: boolean;
    readonly blockType: string;
    readonly renderedHtml: string;
    readonly plainText: string;
    readonly textHash: string;
}

export interface SanitizedChapter {
    readonly sanitizerVersion: number;
    readonly wordCount: number;
    readonly blocks: readonly SanitizedBlock[];
}

export function escapeHtml(text: string): string {
    return text
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;")
        .replaceAll("'", "&#39;");
}

/** 归一化纯文本用于段落哈希（折叠连续空白、去首尾空白）。 */
export function normalizePlainText(text: string): string {
    return text.replace(/\s+/gu, " ").trim();
}

export function hashParagraphText(plainText: string): string {
    return sha256Hex(normalizePlainText(plainText));
}

function countCommentCandidates(text: string): number {
    const matches = text.match(COMMENT_TAG_CANDIDATE);
    return matches === null ? 0 : matches.length;
}

function assertNoCommentCandidate(text: string, where: string): void {
    if (countCommentCandidates(text) > 0 || countCommentCandidates(decodeHTMLStrict(text)) > 0) {
        throw new NovelsFailure("malformed_comment_tag", `disallowed comment tag detected in ${where}`);
    }
}

/** 统计词法树中所有被合法认领的 `commentInline` / `commentBlock` 节点数（每个合法节点消费 1 个开标签 + 1 个闭标签 = 2）。 */
function countRecognizedCommentNodes(tokens: readonly Token[], depth = 0): number {
    if (depth > MAX_NESTING_DEPTH) {
        throw new NovelsFailure("bad_request", "markdown nesting depth exceeds limit");
    }
    let count = 0;
    for (const token of tokens) {
        if (token.type === "commentInline") {
            count += 1;
        } else if (token.type === "commentBlock") {
            const innerTokens = (token as {tokens?: Token[]}).tokens ?? [];
            const hasContent = innerTokens.some((child) => child.type !== "space");
            if (!hasContent) {
                throw new NovelsFailure("malformed_comment_tag", "empty comment block is not allowed");
            }
            // 不允许 commentBlock 跨空行包住含空行的异常书写以外的孤立空内容
            count += 1;
        }
        const generic = token as {
            tokens?: Token[];
            items?: Array<{tokens?: Token[]}>;
            header?: Array<{tokens?: Token[]}>;
            rows?: Array<Array<{tokens?: Token[]}>>;
        };
        if (Array.isArray(generic.tokens)) {
            count += countRecognizedCommentNodes(generic.tokens, depth + 1);
        }
        if (Array.isArray(generic.items)) {
            for (const item of generic.items) {
                if (Array.isArray(item.tokens)) count += countRecognizedCommentNodes(item.tokens, depth + 1);
            }
        }
        if (Array.isArray(generic.header)) {
            for (const cell of generic.header) {
                if (Array.isArray(cell.tokens)) count += countRecognizedCommentNodes(cell.tokens, depth + 1);
            }
        }
        if (Array.isArray(generic.rows)) {
            for (const row of generic.rows) {
                for (const cell of row) {
                    if (Array.isArray(cell.tokens)) count += countRecognizedCommentNodes(cell.tokens, depth + 1);
                }
            }
        }
    }
    return count;
}

function safeHref(raw: string): string | null {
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

interface RenderedFragment {
    readonly html: string;
    readonly text: string;
}

function renderInlineTokens(tokens: readonly Token[], depth: number): RenderedFragment {
    if (depth > MAX_NESTING_DEPTH) {
        throw new NovelsFailure("bad_request", "markdown nesting depth exceeds limit");
    }
    let html = "";
    let text = "";
    for (const token of tokens) {
        switch (token.type) {
            case "text": {
                const t = token as Tokens.Text;
                if (Array.isArray(t.tokens) && t.tokens.length > 0) {
                    const inner = renderInlineTokens(t.tokens, depth + 1);
                    html += inner.html;
                    text += inner.text;
                } else {
                    const decoded = decodeHTMLStrict(t.text);
                    html += escapeHtml(decoded);
                    text += decoded;
                }
                break;
            }
            case "escape": {
                const t = token as Tokens.Escape;
                const decoded = decodeHTMLStrict(t.text);
                html += escapeHtml(decoded);
                text += decoded;
                break;
            }
            case "strong": {
                const t = token as Tokens.Strong;
                const inner = renderInlineTokens(t.tokens ?? [], depth + 1);
                html += `<strong>${inner.html}</strong>`;
                text += inner.text;
                break;
            }
            case "em": {
                const t = token as Tokens.Em;
                const inner = renderInlineTokens(t.tokens ?? [], depth + 1);
                html += `<em>${inner.html}</em>`;
                text += inner.text;
                break;
            }
            case "del": {
                const t = token as Tokens.Del;
                const inner = renderInlineTokens(t.tokens ?? [], depth + 1);
                html += `<del>${inner.html}</del>`;
                text += inner.text;
                break;
            }
            case "codespan": {
                const t = token as Tokens.Codespan;
                const decoded = decodeHTMLStrict(t.text);
                html += `<code>${escapeHtml(decoded)}</code>`;
                text += decoded;
                break;
            }
            case "br":
            case "htmlBreak": {
                html += "<br>";
                text += "\n";
                break;
            }
            case "commentInline": {
                // 彻底丢弃 body/id 属性，仅解包内部正文子单元
                const t = token as {tokens?: Token[]};
                const inner = renderInlineTokens(t.tokens ?? [], depth + 1);
                html += inner.html;
                text += inner.text;
                break;
            }
            case "ruby": {
                // `RubyToken`：`tokens` 是基底词法单元，`text` 是注音文本（`<rt>` 仅展示，不计入 plainText）
                const t = token as {tokens?: Token[]; text?: string};
                const inner = renderInlineTokens(t.tokens ?? [], depth + 1);
                const rt = t.text ?? "";
                html += rt === "" ? `<ruby>${inner.html}</ruby>` : `<ruby>${inner.html}<rt>${escapeHtml(rt)}</rt></ruby>`;
                text += inner.text;
                break;
            }
            case "textMark": {
                const t = token as {tag?: string; color?: string | null; style?: string | null; tokens?: Token[]};
                const inner = renderInlineTokens(t.tokens ?? [], depth + 1);
                const tag = t.tag === "mark" || t.tag === "sup" || t.tag === "sub" || t.tag === "span" ? t.tag : "span";
                const colorCandidate = t.color ?? (typeof t.style === "string" ? (onlyColor(t.style, "color") ?? onlyColor(t.style, "background-color")) : null);
                const safeColor =
                    typeof colorCandidate === "string"
                        ? (onlyColor(`color:${colorCandidate}`, "color") ?? onlyColor(colorCandidate, "color") ?? onlyColor(colorCandidate, "background-color"))
                        : null;
                if (tag === "span" && safeColor !== null) {
                    html += `<span data-color="${escapeHtml(safeColor)}">${inner.html}</span>`;
                } else if (tag === "mark" && safeColor !== null) {
                    html += `<mark data-color="${escapeHtml(safeColor)}">${inner.html}</mark>`;
                } else {
                    html += `<${tag}>${inner.html}</${tag}>`;
                }
                text += inner.text;
                break;
            }
            case "htmlMark":
            case "equalsHighlight": {
                const t = token as {tokens?: Token[]; text?: string};
                const inner = Array.isArray(t.tokens) ? renderInlineTokens(t.tokens, depth + 1) : {html: escapeHtml(t.text ?? ""), text: t.text ?? ""};
                html += `<mark>${inner.html}</mark>`;
                text += inner.text;
                break;
            }
            case "link": {
                // 不信任 link.raw / link.text / link.title，仅由子 tokens 渲染正文并校验 href 协议
                const t = token as Tokens.Link;
                const inner = renderInlineTokens(t.tokens ?? [], depth + 1);
                const href = safeHref(t.href);
                if (href !== null) {
                    html += `<a href="${escapeHtml(href)}" rel="noopener noreferrer ugc">${inner.html}</a>`;
                } else {
                    html += inner.html;
                }
                text += inner.text;
                break;
            }
            case "image": {
                // 正文外部图片不输出 <img>，仅降级为纯文本说明
                const t = token as Tokens.Image;
                const alt = decodeHTMLStrict(t.text ?? "").trim();
                const label = alt === "" ? "[图片]" : `[图片: ${alt}]`;
                html += `<span class="nb-image-fallback">${escapeHtml(label)}</span>`;
                text += label;
                break;
            }
            case "footnoteRef": {
                const t = token as {id?: string; label?: string; text?: string};
                const label = String(t.label ?? t.id ?? t.text ?? "");
                html += `<sup class="nb-footnote-ref">[${escapeHtml(label)}]</sup>`;
                text += `[${label}]`;
                break;
            }
            case "mathInline": {
                const t = token as {text?: string; latex?: string};
                const latex = String(t.latex ?? t.text ?? "");
                html += `<span class="nb-math-inline">${escapeHtml(latex)}</span>`;
                text += latex;
                break;
            }
            case "html":
            case "rawHtmlInline": {
                // 已通过前置批注全量对账，非白名单 HTML 一律转义为纯文本
                const t = token as {raw?: string; text?: string};
                const literal = String(t.text ?? t.raw ?? "");
                html += escapeHtml(literal);
                text += literal;
                break;
            }
            default:
                throw new NovelsFailure("bad_request", `unsupported markdown inline token: ${token.type}`);
        }
    }
    return {html, text};
}

interface RawBlock {
    readonly commentable: boolean;
    readonly blockType: string;
    readonly html: string;
    readonly text: string;
}

function renderInnerBlocks(tokens: readonly Token[], depth: number): RenderedFragment {
    const blocks = collectBlocks(tokens, depth);
    return {
        html: blocks.map((b) => b.html).join(""),
        text: blocks
            .map((b) => b.text)
            .filter((s) => s !== "")
            .join("\n"),
    };
}

function collectBlocks(tokens: readonly Token[], depth: number): RawBlock[] {
    if (depth > MAX_NESTING_DEPTH) {
        throw new NovelsFailure("bad_request", "markdown nesting depth exceeds limit");
    }
    const out: RawBlock[] = [];
    for (const token of tokens) {
        switch (token.type) {
            case "space":
            case "def":
                // 空白与引用定义不产生公开块（def 绝不对外透传）
                break;
            case "commentBlock": {
                // 彻底丢弃批注属性，递归解包内部块
                const t = token as {tokens?: Token[]};
                out.push(...collectBlocks(t.tokens ?? [], depth + 1));
                break;
            }
            case "paragraph": {
                const t = token as Tokens.Paragraph;
                const inner = renderInlineTokens(t.tokens ?? [], depth + 1);
                out.push({commentable: true, blockType: "paragraph", html: `<p>${inner.html}</p>`, text: inner.text});
                break;
            }
            case "heading": {
                const t = token as Tokens.Heading;
                const level = Math.min(6, Math.max(1, t.depth));
                const inner = renderInlineTokens(t.tokens ?? [], depth + 1);
                out.push({commentable: true, blockType: `heading`, html: `<h${String(level)}>${inner.html}</h${String(level)}>`, text: inner.text});
                break;
            }
            case "blockquote": {
                const t = token as Tokens.Blockquote;
                const innerTokens = t.tokens ?? [];
                // 检查首段是否为 NeuroBook callout 标记（`> [!note] 标题`）
                const first = innerTokens[0];
                if (first !== undefined && first.type === "paragraph") {
                    const firstPara = first as Tokens.Paragraph;
                    const firstText = (firstPara.tokens ?? []).length > 0 ? renderInlineTokens(firstPara.tokens ?? [], depth + 1).text : "";
                    const lines = firstText.split(/\r?\n/u);
                    const head = parseCalloutHead(lines[0] ?? "");
                    if (head !== null) {
                        const restFirst = lines.slice(1).join("\n").trim();
                        const restBlocks = renderInnerBlocks(innerTokens.slice(1), depth + 1);
                        const titleHtml = head.title ? `<div class="nb-callout-title">${escapeHtml(head.title)}</div>` : "";
                        const bodyHtml = `${restFirst !== "" ? `<p>${escapeHtml(restFirst)}</p>` : ""}${restBlocks.html}`;
                        const bodyText = [head.title, restFirst, restBlocks.text].filter((s) => s !== "").join("\n");
                        out.push({
                            commentable: true,
                            blockType: "callout",
                            html: `<aside class="nb-callout" data-kind="${escapeHtml(head.type)}">${titleHtml}${bodyHtml}</aside>`,
                            text: bodyText,
                        });
                        break;
                    }
                }
                const inner = renderInnerBlocks(innerTokens, depth + 1);
                out.push({commentable: true, blockType: "blockquote", html: `<blockquote>${inner.html}</blockquote>`, text: inner.text});
                break;
            }
            case "list": {
                const t = token as Tokens.List;
                const tag = t.ordered ? "ol" : "ul";
                const itemHtmls: string[] = [];
                const itemTexts: string[] = [];
                for (const item of t.items) {
                    const inner = renderInnerBlocks(item.tokens ?? [], depth + 1);
                    itemHtmls.push(`<li>${inner.html}</li>`);
                    itemTexts.push(inner.text);
                }
                out.push({
                    commentable: true,
                    blockType: "list",
                    html: `<${tag}>${itemHtmls.join("")}</${tag}>`,
                    text: itemTexts.filter((s) => s !== "").join("\n"),
                });
                break;
            }
            case "text": {
                // 紧缩列表项内的行内文本节点
                const t = token as Tokens.Text;
                const inner = Array.isArray(t.tokens) && t.tokens.length > 0
                    ? renderInlineTokens(t.tokens, depth + 1)
                    : {html: escapeHtml(decodeHTMLStrict(t.text)), text: decodeHTMLStrict(t.text)};
                out.push({commentable: true, blockType: "paragraph", html: inner.html, text: inner.text});
                break;
            }
            case "code": {
                const t = token as Tokens.Code;
                const lang = typeof t.lang === "string" && /^[a-zA-Z0-9_-]{1,32}$/u.test(t.lang.trim()) ? t.lang.trim() : null;
                const cls = lang !== null ? ` class="language-${escapeHtml(lang)}"` : "";
                out.push({
                    commentable: true,
                    blockType: "code",
                    html: `<pre><code${cls}>${escapeHtml(t.text)}</code></pre>`,
                    text: t.text,
                });
                break;
            }
            case "table": {
                const t = token as Tokens.Table;
                const headerCells = t.header.map((cell) => renderInlineTokens(cell.tokens ?? [], depth + 1));
                const headHtml = `<thead><tr>${headerCells.map((c) => `<th>${c.html}</th>`).join("")}</tr></thead>`;
                const rowHtmls: string[] = [];
                const rowTexts: string[] = [headerCells.map((c) => c.text).join(" ")];
                for (const row of t.rows) {
                    const cells = row.map((cell) => renderInlineTokens(cell.tokens ?? [], depth + 1));
                    rowHtmls.push(`<tr>${cells.map((c) => `<td>${c.html}</td>`).join("")}</tr>`);
                    rowTexts.push(cells.map((c) => c.text).join(" "));
                }
                out.push({
                    commentable: true,
                    blockType: "table",
                    html: `<table>${headHtml}<tbody>${rowHtmls.join("")}</tbody></table>`,
                    text: rowTexts.filter((s) => s !== "").join("\n"),
                });
                break;
            }
            case "hr": {
                out.push({commentable: false, blockType: "hr", html: "<hr>", text: ""});
                break;
            }
            case "align": {
                const t = token as {value?: string; align?: string; tokens?: Token[]};
                const value = t.value ?? t.align ?? "left";
                const safeAlign = value === "center" || value === "right" || value === "justify" ? value : "left";
                const inner = renderInnerBlocks(t.tokens ?? [], depth + 1);
                out.push({
                    commentable: true,
                    blockType: "align",
                    html: `<div class="nb-align" data-align="${safeAlign}">${inner.html}</div>`,
                    text: inner.text,
                });
                break;
            }
            case "bilingual": {
                const t = token as {tokens?: Token[]};
                const inner = renderInnerBlocks(t.tokens ?? [], depth + 1);
                out.push({
                    commentable: true,
                    blockType: "bilingual",
                    html: `<div class="nb-bilingual">${inner.html}</div>`,
                    text: inner.text,
                });
                break;
            }
            case "footnoteDef": {
                const t = token as {id?: string; label?: string; tokens?: Token[]; text?: string};
                const label = String(t.label ?? t.id ?? "");
                const inner = Array.isArray(t.tokens) && t.tokens.length > 0
                    ? renderInnerBlocks(t.tokens, depth + 1)
                    : {html: `<p>${escapeHtml(t.text ?? "")}</p>`, text: t.text ?? ""};
                out.push({
                    commentable: true,
                    blockType: "footnote",
                    html: `<div class="nb-footnote-def" data-footnote="${escapeHtml(label)}">${inner.html}</div>`,
                    text: inner.text,
                });
                break;
            }
            case "mathBlock": {
                const t = token as {text?: string; latex?: string};
                const latex = String(t.latex ?? t.text ?? "");
                out.push({
                    commentable: true,
                    blockType: "math",
                    html: `<div class="nb-math-block">${escapeHtml(latex)}</div>`,
                    text: latex,
                });
                break;
            }
            case "html":
            case "rawHtmlBlock":
            case "htmlEmbed": {
                // 已通过批注全量对账，非白名单 HTML / `<html>` 块一律转义为纯文本，确保 renderedHtml 与 plainText 一致
                const t = token as {text?: string; raw?: string};
                const literal = String(t.text ?? t.raw ?? "").trim();
                if (literal !== "") {
                    out.push({
                        commentable: true,
                        blockType: "paragraph",
                        html: `<p>${escapeHtml(literal)}</p>`,
                        text: literal,
                    });
                }
                break;
            }
            default:
                throw new NovelsFailure("bad_request", `unsupported markdown block token: ${token.type}`);
        }
    }
    return out;
}

/** 校验并净化章节标题与作者的话（纯文本，不允许携带未闭合或隐藏的 `<comment>` 标签）。 */
export function sanitizePlainMetadata(text: string, field: string): string {
    assertNoCommentCandidate(text, field);
    return text.trim();
}

/** 从净化后的纯文本块截取公开原句摘录（约 80 码点）。 */
export function buildAnchorQuote(plainText: string): string {
    const normalized = normalizePlainText(plainText);
    return sliceCodePoints(normalized, NOVELS_LIMITS.anchorQuoteMax);
}

/**
 * 发布级净化入口：
 * - 对账全部 `<comment>` / `<inline-comment>` 候选标签，任一未认领则回 422 `malformed_comment_tag`；
 * - 白名单重建块级安全 HTML 与纯文本；
 * - 公开字数按通过批注对账的源文走 `countWords(..., BUILTIN_DIALECT_TABLE)`；
 * - 二次复扫所有公开产物确保零批注残留。
 */
export function sanitizeChapterMarkdown(rawMd: string, meta?: {readonly title?: string; readonly authorNote?: string}): SanitizedChapter {
    if (meta?.title !== undefined) assertNoCommentCandidate(meta.title, "title");
    if (meta?.authorNote !== undefined) assertNoCommentCandidate(meta.authorNote, "authorNote");

    const withoutBom = rawMd.replace(BOM, "");
    const stripped = withoutBom.replace(FRONTMATTER, "");

    // 1. 词法化
    const lexing = defaultMarkdownLexing();
    const tokens = lexing.lexer().lex(stripped);

    // 2. 批注全量对账（B2）：源文原样与实体解码后的所有批注开闭标签数，都必须精确等于 2 * 词法树认领数
    const rawCandidates = countCommentCandidates(stripped);
    const decodedCandidates = countCommentCandidates(decodeHTMLStrict(stripped));
    const recognizedNodes = countRecognizedCommentNodes(tokens);
    if (rawCandidates !== recognizedNodes * 2 || decodedCandidates !== recognizedNodes * 2) {
        throw new NovelsFailure("malformed_comment_tag", "chapter contains malformed, unclosed, or disallowed comment tags");
    }

    // 3. 白名单重建公开块树
    const rawBlocks = collectBlocks(tokens, 0);
    const blocks: SanitizedBlock[] = rawBlocks.map((raw, blockIndex) => {
        const plainText = normalizePlainText(raw.text);
        // 4. 二次防泄漏复扫（含 HTML 实体解码后）
        assertNoCommentCandidate(raw.html, "renderedHtml");
        assertNoCommentCandidate(plainText, "plainText");
        return {
            blockIndex,
            commentable: raw.commentable && plainText !== "",
            blockType: raw.blockType,
            renderedHtml: raw.html,
            plainText,
            textHash: plainText === "" ? "" : hashParagraphText(plainText),
        };
    });

    // 5. 公开字数按通过批注对账的源文与桌面端共享算法计算（I7）
    const wordCount = countWords(withoutBom, BUILTIN_DIALECT_TABLE);

    return {
        sanitizerVersion: CURRENT_SANITIZER_VERSION,
        wordCount,
        blocks,
    };
}
