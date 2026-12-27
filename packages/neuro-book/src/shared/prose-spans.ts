/**
 * Markdown 可见散文跨度（Prose Text Spans，docs/specs/search/search.md 输出 6、docs/specs/workbench/editor.md 输出 81）：
 * 基于 `@notnotype/nb-markdown-core` 的块与行内方言判据，从原始 Markdown 文本中提取面向作者可见的文字块，并记录每个可见字符片段
 * 到原始文本 UTF-16 半开区间 `[rawStart, rawEnd)` 的双向映射。
 *
 * - 剥离 UTF-8 BOM 与开头的 YAML frontmatter；跳过代码块围栏信息行、链接与图片的目标地址/标题、引用定义、脚注定义与引用、
 *   行内数学公式、HTML 注释、原样 HTML 块以及声明为 `skip` 或未登记成对标签的内容（如 `<rt>` 拼音小字）。
 * - 行内格式定界符（成对的 `**`、`*`、`__`、`_`、`~~`、`==`、行内代码反引号、链接 `[` 与 `](...)`、已知方言开闭标签）不进入
 *   `visibleText`：跨越定界符的命中（如 `**苏**清寒`）在 `visibleText` 中可正常搜到，同时因横跨非相邻源码片段而自动标为
 *   `replaceable: false`（`crosses-markup`），避免批量替换破坏 Markdown 语法。
 * - 纯函数，不依赖 DOM、Node 或 Bun，项目实例与浏览器编辑器共用同一份映射口径。
 */

import {decodeHTMLStrict} from "entities";

import {
    ATTRIBUTES_SOURCE,
    BUILTIN_DIALECT_TABLE,
    CALLOUT_HEAD_SOURCE,
    FOOTNOTE_REF_SOURCE,
    HTML_EMBED_CLOSE_SOURCE,
    HTML_EMBED_OPEN_LINE,
    isPunctuation,
    leftFlanking,
    LONE_TAG,
    MATH_INLINE_SOURCE,
    OPENS_HTML_BLOCK,
    rightFlanking,
    VOID_HTML_TAGS,
} from "@notnotype/nb-markdown-core";
import type {DialectTable} from "@notnotype/nb-markdown-core";

export interface ProseSegment {
    readonly visibleStart: number;
    readonly visibleEnd: number;
    readonly rawStart: number;
    readonly rawEnd: number;
    /** 片段内每个可见 UTF-16 码元与源码对应位置 1:1 未转义等长对应时为 true。 */
    readonly literal: boolean;
}

export type ProseBlockKind = "paragraph" | "heading" | "callout-title" | "code";

export interface ProseBlock {
    readonly index: number;
    readonly kind: ProseBlockKind;
    readonly visibleText: string;
    readonly segments: ReadonlyArray<ProseSegment>;
    readonly rawStart: number;
    readonly rawEnd: number;
}

export interface ProseDocument {
    /** 剥离 BOM 与开头 YAML frontmatter 之后的正文起始 UTF-16 偏移。 */
    readonly bodyOffset: number;
    readonly blocks: ReadonlyArray<ProseBlock>;
}

export type ResolvedRawSpan =
    | {readonly rawStart: number; readonly rawEnd: number; readonly replaceable: true}
    | {readonly rawStart: number; readonly rawEnd: number; readonly replaceable: false; readonly nonReplaceableReason: "crosses-markup"};

const FRONTMATTER = /^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/u;
const CONTAINER = /^(?:[ \t]*>|[ \t]*(?:[-*+]|\d{1,9}[.)])(?=[ \t]|$))*[ \t]*/u;
const FENCE = /^(`{3,}(?=[^`]*$)|~{3,})/u;
const HEADING_OPEN = /^(#{1,6})(?:[ \t]+|$)/u;
const HEADING_CLOSE = /[ \t]+#+[ \t]*$/u;
const EMBED_OPEN = HTML_EMBED_OPEN_LINE;
const EMBED_CLOSE = new RegExp(`^${HTML_EMBED_CLOSE_SOURCE}$`, "iu");
const EMBED_GLUED = /<html>[ \t]*$/iu;
const MATH_FENCE = /^\$\$[ \t]*$/u;
const MATH_LINE = /^\$\$.*\$\$[ \t]*$/u;
const FOOTNOTE_DEF = /^\[\^[^\]\s]+\]:/u;
const DEFINITION_LABEL = /^\[(?!\^)(?:\\.|[^[\]\\])+\]:[ \t]*/u;
const DEFINITION_DESTINATION = /^(?:<[^<>\n]*>|\S+)/u;
const CALLOUT = new RegExp(`^((?:[ \\t]*>)+[ \\t]*)${CALLOUT_HEAD_SOURCE}(?=[ \\t]|$)`, "u");
const TASK = /^((?:[ \t]*>)*[ \t]*[-*+][ \t]+)\[[ xX]\](?=[ \t]|$)/u;
const OPEN_TAG_AT_START = /^<([A-Za-z][\w-]*)(?=[\s/>]|$)/u;
const INLINE_SPECIAL = /[`\\<$[!&*_~=]/u;
const ASCII_PUNCTUATION = /^[!-/:-@[-`{-~]$/u;
const AUTOLINK = /<([A-Za-z][A-Za-z0-9+.-]{1,31}:[^\s<>]*|[\w.!#$%&'*+/=?^`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*)>/uy;
const COMMENT_END = "-->";
const MATH_INLINE = new RegExp(MATH_INLINE_SOURCE, "uy");
const FOOTNOTE_REF = new RegExp(FOOTNOTE_REF_SOURCE, "uy");
const ENTITY = /&(?:#[0-9]{1,7}|#[xX][0-9a-fA-F]{1,6}|[A-Za-z][A-Za-z0-9]{1,31});/uy;
const TAG = new RegExp(`<(/?)([A-Za-z][\\w-]*)(?=[\\s/>])(${ATTRIBUTES_SOURCE})>`, "uy");

const HTML_BLOCK_ENDS: ReadonlyArray<readonly [RegExp, RegExp]> = [
    [/^<(?:script|pre|style|textarea)(?:\s|>|$)/iu, /<\/(?:script|pre|style|textarea)>/iu],
    [/^<!--/u, /-->/u],
    [/^<\?/u, /\?>/u],
    [/^<![A-Za-z]/u, />/u],
    [/^<!\[CDATA\[/u, /\]\]>/u],
];

interface RawLine {
    readonly text: string;
    readonly rawStart: number;
    readonly rawEnd: number;
}

interface InlineRun {
    readonly inlineStart: number;
    readonly inlineEnd: number;
    readonly rawStart: number;
    readonly rawEnd: number;
    readonly literal: boolean;
}

interface RawSlice {
    readonly text: string;
    readonly rawStart: number;
    readonly rawEnd: number;
}

/** 剥离 UTF-8 BOM 与开头的完整 YAML frontmatter，返回正文在原始文本中的起始 UTF-16 偏移。 */
export function markdownBodyOffset(rawText: string): number {
    let offset = rawText.charCodeAt(0) === 0xfeff ? 1 : 0;
    const matched = FRONTMATTER.exec(rawText.slice(offset));
    if (matched !== null) offset += matched[0].length;
    return offset;
}

function splitLinesWithOffsets(rawText: string, startOffset: number): RawLine[] {
    const lines: RawLine[] = [];
    let lineStart = startOffset;
    let index = startOffset;
    const length = rawText.length;
    while (index < length) {
        const code = rawText.charCodeAt(index);
        if (code === 0x0a) {
            lines.push({text: rawText.slice(lineStart, index), rawStart: lineStart, rawEnd: index});
            index += 1;
            lineStart = index;
        } else if (code === 0x0d) {
            lines.push({text: rawText.slice(lineStart, index), rawStart: lineStart, rawEnd: index});
            index += rawText.charCodeAt(index + 1) === 0x0a ? 2 : 1;
            lineStart = index;
        } else {
            index += 1;
        }
    }
    if (lineStart <= length && (lines.length === 0 || lineStart < length || rawText.endsWith("\n") || rawText.endsWith("\r"))) {
        if (lineStart < length || lines.length === 0) {
            lines.push({text: rawText.slice(lineStart, length), rawStart: lineStart, rawEnd: length});
        }
    }
    return lines;
}

export function extractProseDocument(rawText: string, table: DialectTable = BUILTIN_DIALECT_TABLE): ProseDocument {
    const bodyOffset = markdownBodyOffset(rawText);
    if (bodyOffset >= rawText.length) return {bodyOffset, blocks: []};
    const lines = splitLinesWithOffsets(rawText, bodyOffset);
    const hasAngleBracket = rawText.indexOf("<", bodyOffset) !== -1;
    const joinedForHtml = hasAngleBracket ? buildJoinedForHtml(lines) : null;

    const tables = new Map<RegExp, number[]>();
    const nextLine = (pattern: RegExp, from: number): number => {
        let matched = tables.get(pattern);
        if (matched === undefined) {
            matched = [];
            lines.forEach((line, at) => {
                if (pattern.test(line.text.replace(CONTAINER, "").trimStart())) (matched as number[]).push(at);
            });
            tables.set(pattern, matched);
        }
        let low = 0;
        let high = matched.length;
        while (low < high) {
            const middle = (low + high) >> 1;
            if ((matched[middle] as number) < from) low = middle + 1;
            else high = middle;
        }
        return matched[low] ?? -1;
    };

    const blocks: ProseBlock[] = [];
    let paragraph: RawSlice[] = [];

    const pushInlineBlock = (kind: ProseBlockKind, slices: ReadonlyArray<RawSlice>, literalOnly = false): void => {
        if (slices.length === 0) return;
        if (slices.length === 1) {
            const only = slices[0]!;
            if (only.text.length === 0) return;
            if (literalOnly || !INLINE_SPECIAL.test(only.text)) {
                blocks.push({
                    index: blocks.length,
                    kind,
                    visibleText: only.text,
                    segments: [{visibleStart: 0, visibleEnd: only.text.length, rawStart: only.rawStart, rawEnd: only.rawEnd, literal: true}],
                    rawStart: only.rawStart,
                    rawEnd: only.rawEnd,
                });
                return;
            }
        }
        const built = buildInlineBuffer(rawText, slices);
        if (built.text.length === 0) return;
        if (literalOnly || !INLINE_SPECIAL.test(built.text)) {
            const segments = runsToSegments(built.runs);
            if (segments.length === 0) return;
            blocks.push({
                index: blocks.length,
                kind,
                visibleText: built.text,
                segments,
                rawStart: segments[0]!.rawStart,
                rawEnd: segments[segments.length - 1]!.rawEnd,
            });
            return;
        }
        const extracted = extractInlineSegments(built.text, built.runs, table);
        if (extracted.visibleText.length === 0 || extracted.segments.length === 0) return;
        blocks.push({
            index: blocks.length,
            kind,
            visibleText: extracted.visibleText,
            segments: extracted.segments,
            rawStart: extracted.segments[0]!.rawStart,
            rawEnd: extracted.segments[extracted.segments.length - 1]!.rawEnd,
        });
    };

    const flush = (): void => {
        if (paragraph.length > 0) {
            pushInlineBlock("paragraph", paragraph);
            paragraph = [];
        }
    };

    let blockStart = true;
    let index = 0;
    while (index < lines.length) {
        const line = lines[index]!;
        const prefixMatch = CONTAINER.exec(line.text);
        const prefixLen = prefixMatch?.[0].length ?? 0;
        const content = prefixLen === 0 ? line.text : line.text.slice(prefixLen);
        const contentRawStart = line.rawStart + prefixLen;

        const skipTo = (last: number): void => {
            flush();
            index = last + 1;
            blockStart = true;
        };

        if (content.trim() === "") {
            flush();
            blockStart = true;
            index += 1;
            continue;
        }

        const fence = FENCE.exec(content);
        if (fence !== null) {
            const mark = fence[1]!;
            const closing = new RegExp(`^${mark[0] === "`" ? "`" : "~"}{${mark.length},}[ \\t]*$`, "u");
            let last = index + 1;
            while (last < lines.length && !closing.test(lines[last]!.text.replace(CONTAINER, ""))) last += 1;
            flush();
            const codeSlices: RawSlice[] = [];
            for (let at = index + 1; at < last && at < lines.length; at += 1) {
                const codeLine = lines[at]!;
                codeSlices.push({text: codeLine.text, rawStart: codeLine.rawStart, rawEnd: codeLine.rawEnd});
            }
            pushInlineBlock("code", codeSlices, true);
            index = last + 1;
            blockStart = true;
            continue;
        }

        if (hasAngleBracket) {
            const embedAt = EMBED_OPEN.test(content) ? 0 : content.search(EMBED_GLUED);
            if (embedAt >= 0) {
                const last = nextLine(EMBED_CLOSE, index + 1);
                if (last >= 0) {
                    if (embedAt > 0) {
                        paragraph.push({
                            text: content.slice(0, embedAt),
                            rawStart: contentRawStart,
                            rawEnd: contentRawStart + embedAt,
                        });
                    }
                    skipTo(last);
                    continue;
                }
            }
        }

        if (content.includes("$")) {
            if (MATH_LINE.test(content) && content.trim().length > 4) {
                skipTo(index);
                continue;
            }
            if (MATH_FENCE.test(content)) {
                const last = nextLine(MATH_FENCE, index + 1);
                if (last >= 0) {
                    skipTo(last);
                    continue;
                }
            }
        }

        if (content.charCodeAt(0) === 0x5b) {
            if (FOOTNOTE_DEF.test(content)) {
                let last = index;
                for (let next = index + 1; next < lines.length; next += 1) {
                    const text = lines[next]!.text;
                    if (/^[ \t]+\S/u.test(text)) last = next;
                    else if (text.trim() !== "") break;
                }
                skipTo(last);
                continue;
            }
            const definition = blockStart ? definitionEnd(lines, index) : -1;
            if (definition >= 0) {
                skipTo(definition);
                continue;
            }
        }

        if (joinedForHtml !== null && content.charCodeAt(0) === 0x3c) {
            const html = htmlBlockEnd(joinedForHtml, lines, index, content, blockStart, table);
            if (html >= 0) {
                skipTo(html);
                continue;
            }
        }

        const headingOpen = HEADING_OPEN.exec(content);
        if (headingOpen !== null) {
            flush();
            let headingBody = content.slice(headingOpen[0].length);
            const headingStart = contentRawStart + headingOpen[0].length;
            const trailing = HEADING_CLOSE.exec(headingBody);
            if (trailing !== null) headingBody = headingBody.slice(0, trailing.index);
            else if (/^#+[ \t]*$/u.test(headingBody)) headingBody = "";
            if (headingBody.length > 0) {
                pushInlineBlock("heading", [{text: headingBody, rawStart: headingStart, rawEnd: headingStart + headingBody.length}]);
            }
            index += 1;
            blockStart = true;
            continue;
        }

        const quoteStart = index === 0 || !/^[ \t]*>/u.test(lines[index - 1]!.text);
        const callout = quoteStart ? CALLOUT.exec(line.text) : null;
        if (callout !== null) {
            flush();
            const titleText = line.text.slice(callout[0].length);
            if (titleText.length > 0) {
                const titleStart = line.rawStart + callout[0].length;
                pushInlineBlock("callout-title", [{text: titleText, rawStart: titleStart, rawEnd: line.rawEnd}], true);
            }
            index += 1;
            blockStart = true;
            continue;
        }

        const task = TASK.exec(line.text);
        if (task !== null) {
            const afterCheckboxOffset = task[0].length;
            const bodyStart = line.rawStart + afterCheckboxOffset;
            paragraph.push({text: line.text.slice(afterCheckboxOffset), rawStart: bodyStart, rawEnd: line.rawEnd});
        } else {
            paragraph.push({text: content, rawStart: contentRawStart, rawEnd: line.rawEnd});
        }
        blockStart = false;
        index += 1;
    }
    flush();
    return {bodyOffset, blocks};
}

/** 将块内可见区间 `[visibleStart, visibleEnd)` 解析回原始文本半开区间，并判定是否可安全直接替换。 */
export function resolveVisibleSpanToRaw(rawText: string, block: ProseBlock, visibleStart: number, visibleEnd: number): ResolvedRawSpan {
    const segments = block.segments;
    if (segments.length === 0 || visibleStart >= visibleEnd || visibleStart < 0 || visibleEnd > block.visibleText.length) {
        return {rawStart: block.rawStart, rawEnd: block.rawStart, replaceable: false, nonReplaceableReason: "crosses-markup"};
    }
    const firstIdx = findSegmentAt(segments, visibleStart);
    const lastIdx = findSegmentAt(segments, visibleEnd - 1);
    const first = segments[firstIdx]!;
    const last = segments[lastIdx]!;
    const rawStart = first.literal ? first.rawStart + (visibleStart - first.visibleStart) : first.rawStart;
    const rawEnd = last.literal ? last.rawStart + (visibleEnd - last.visibleStart) : last.rawEnd;
    if (firstIdx !== lastIdx || !first.literal || splitsSurrogatePair(rawText, rawStart) || splitsSurrogatePair(rawText, rawEnd)) {
        return {rawStart, rawEnd, replaceable: false, nonReplaceableReason: "crosses-markup"};
    }
    return {rawStart, rawEnd, replaceable: true};
}

/** 判定给定偏移是否恰好切在 UTF-16 高低代理项中间。 */
export function splitsSurrogatePair(text: string, offset: number): boolean {
    if (offset <= 0 || offset >= text.length) return false;
    const prev = text.charCodeAt(offset - 1);
    const curr = text.charCodeAt(offset);
    return prev >= 0xd800 && prev <= 0xdbff && curr >= 0xdc00 && curr <= 0xdfff;
}

/**
 * 供富文本编辑器（`MarkdownControl`）把源码偏移 `[rawStart, rawEnd)` 还原为可见散文流中的锚点信息：
 * 返回命中的实际可见切片与它之前在全章可见散文里出现过多少次同字面文本，以及累计可见字符偏移（兜底近似定位）。
 */
export function describeRawHitInProse(
    rawText: string,
    rawStart: number,
    rawEnd: number,
    matchedText?: string,
    matchCase = true,
    table: DialectTable = BUILTIN_DIALECT_TABLE,
): {readonly needle: string; readonly occurrenceIndex: number; readonly cumulativeVisibleOffset: number} {
    const doc = extractProseDocument(rawText, table);
    let derivedText = matchedText ?? "";
    let targetBlockIndex = -1;
    let targetVisibleStart = 0;
    let cumulativeBeforeTarget = 0;
    let runningVisible = 0;

    for (const block of doc.blocks) {
        if (targetBlockIndex === -1 && block.rawEnd >= rawStart && block.rawStart <= Math.max(rawStart, rawEnd)) {
            targetBlockIndex = block.index;
            let mappedStart = 0;
            let mappedEnd = block.visibleText.length;
            for (const seg of block.segments) {
                if (rawStart >= seg.rawStart && rawStart <= seg.rawEnd) {
                    mappedStart = seg.literal ? seg.visibleStart + Math.min(seg.visibleEnd - seg.visibleStart, rawStart - seg.rawStart) : seg.visibleStart;
                    break;
                }
                if (rawStart < seg.rawStart) {
                    mappedStart = seg.visibleStart;
                    break;
                }
                mappedStart = seg.visibleEnd;
            }
            for (const seg of block.segments) {
                if (rawEnd >= seg.rawStart && rawEnd <= seg.rawEnd) {
                    mappedEnd = seg.literal ? seg.visibleStart + Math.min(seg.visibleEnd - seg.visibleStart, rawEnd - seg.rawStart) : seg.visibleEnd;
                    break;
                }
                if (rawEnd < seg.rawStart) {
                    mappedEnd = seg.visibleStart;
                    break;
                }
                mappedEnd = seg.visibleEnd;
            }
            targetVisibleStart = Math.min(mappedStart, block.visibleText.length);
            if (derivedText === "" && mappedEnd > targetVisibleStart) {
                derivedText = block.visibleText.slice(targetVisibleStart, mappedEnd);
            }
            cumulativeBeforeTarget = runningVisible + targetVisibleStart;
        }
        runningVisible += block.visibleText.length + 1;
    }

    if (targetBlockIndex === -1) {
        const clamped = rawStart <= doc.bodyOffset ? 0 : runningVisible;
        return {needle: derivedText, occurrenceIndex: 0, cumulativeVisibleOffset: clamped};
    }
    if (derivedText === "") {
        return {needle: "", occurrenceIndex: 0, cumulativeVisibleOffset: cumulativeBeforeTarget};
    }

    const fold = (value: string): string => (matchCase ? value : [...value].map((ch) => {
        const lower = ch.toLowerCase();
        return lower.length === ch.length ? lower : ch;
    }).join(""));
    const foldedNeedle = fold(derivedText);
    let occurrenceIndex = 0;
    for (const block of doc.blocks) {
        if (block.index > targetBlockIndex) break;
        const limit = block.index === targetBlockIndex ? targetVisibleStart : block.visibleText.length;
        const hay = fold(block.visibleText.slice(0, limit));
        for (let at = hay.indexOf(foldedNeedle); at !== -1; at = hay.indexOf(foldedNeedle, at + foldedNeedle.length)) {
            occurrenceIndex += 1;
        }
    }
    return {needle: derivedText, occurrenceIndex, cumulativeVisibleOffset: cumulativeBeforeTarget};
}

function findSegmentAt(segments: ReadonlyArray<ProseSegment>, visibleOffset: number): number {
    let low = 0;
    let high = segments.length - 1;
    while (low < high) {
        const mid = (low + high) >> 1;
        if (segments[mid]!.visibleEnd <= visibleOffset) low = mid + 1;
        else high = mid;
    }
    return low;
}

function buildInlineBuffer(rawText: string, slices: ReadonlyArray<RawSlice>): {readonly text: string; readonly runs: ReadonlyArray<InlineRun>} {
    const parts: string[] = [];
    const runs: InlineRun[] = [];
    let inlineOffset = 0;
    for (let i = 0; i < slices.length; i += 1) {
        if (i > 0) {
            const prev = slices[i - 1]!;
            const curr = slices[i]!;
            const literalNewline = curr.rawStart === prev.rawEnd + 1 && rawText.charCodeAt(prev.rawEnd) === 0x0a;
            parts.push("\n");
            runs.push({inlineStart: inlineOffset, inlineEnd: inlineOffset + 1, rawStart: prev.rawEnd, rawEnd: curr.rawStart, literal: literalNewline});
            inlineOffset += 1;
        }
        const slice = slices[i]!;
        if (slice.text.length > 0) {
            parts.push(slice.text);
            runs.push({inlineStart: inlineOffset, inlineEnd: inlineOffset + slice.text.length, rawStart: slice.rawStart, rawEnd: slice.rawEnd, literal: true});
            inlineOffset += slice.text.length;
        }
    }
    return {text: parts.join(""), runs};
}

function runsToSegments(runs: ReadonlyArray<InlineRun>): ProseSegment[] {
    const out: ProseSegment[] = [];
    for (const run of runs) {
        appendSegment(out, run.inlineEnd - run.inlineStart, run.rawStart, run.rawEnd, run.literal);
    }
    return out;
}

function appendSegment(target: ProseSegment[], visibleLength: number, rawStart: number, rawEnd: number, literal: boolean): void {
    if (visibleLength <= 0) return;
    const prev = target[target.length - 1];
    const visibleStart = prev === undefined ? 0 : prev.visibleEnd;
    const visibleEnd = visibleStart + visibleLength;
    if (literal && prev !== undefined && prev.literal && prev.rawEnd === rawStart && rawEnd - rawStart === visibleLength) {
        target[target.length - 1] = {
            visibleStart: prev.visibleStart,
            visibleEnd,
            rawStart: prev.rawStart,
            rawEnd,
            literal: true,
        };
        return;
    }
    target.push({visibleStart, visibleEnd, rawStart, rawEnd, literal: literal && rawEnd - rawStart === visibleLength});
}

function appendInlineSlice(target: ProseSegment[], runs: ReadonlyArray<InlineRun>, inlineStart: number, inlineEnd: number): void {
    if (inlineStart >= inlineEnd) return;
    for (const run of runs) {
        if (run.inlineEnd <= inlineStart) continue;
        if (run.inlineStart >= inlineEnd) break;
        const subStart = Math.max(inlineStart, run.inlineStart);
        const subEnd = Math.min(inlineEnd, run.inlineEnd);
        const len = subEnd - subStart;
        if (run.literal) {
            const rStart = run.rawStart + (subStart - run.inlineStart);
            appendSegment(target, len, rStart, rStart + len, true);
        } else {
            appendSegment(target, len, run.rawStart, run.rawEnd, false);
        }
    }
}

function inlineSpanToRaw(runs: ReadonlyArray<InlineRun>, inlineStart: number, inlineEnd: number): {readonly rawStart: number; readonly rawEnd: number} {
    let rawStart = runs[0]?.rawStart ?? 0;
    let rawEnd = rawStart;
    let foundStart = false;
    for (const run of runs) {
        if (!foundStart && inlineStart < run.inlineEnd) {
            rawStart = run.literal ? run.rawStart + Math.max(0, inlineStart - run.inlineStart) : run.rawStart;
            rawEnd = rawStart;
            foundStart = true;
        }
        if (foundStart) {
            if (inlineEnd <= run.inlineEnd) {
                rawEnd = run.literal ? run.rawStart + Math.max(0, inlineEnd - run.inlineStart) : run.rawEnd;
                break;
            }
            rawEnd = run.rawEnd;
        }
    }
    return {rawStart, rawEnd};
}

interface ScannedHtml {
    readonly text: string;
    readonly lower: string;
    readonly lastClose: number;
    readonly pairs: Map<string, Map<number, number>>;
}

interface JoinedHtml extends ScannedHtml {
    readonly offsets: ReadonlyArray<number>;
}

function createScannedHtml(text: string): ScannedHtml {
    return {text, lower: text.toLowerCase(), lastClose: text.lastIndexOf(">"), pairs: new Map()};
}

function buildJoinedForHtml(lines: ReadonlyArray<RawLine>): JoinedHtml {
    const offsets: number[] = [];
    let offset = 0;
    const parts: string[] = [];
    for (const line of lines) {
        offsets.push(offset);
        parts.push(line.text);
        offset += line.text.length + 1;
    }
    const text = parts.join("\n");
    return {...createScannedHtml(text), offsets};
}

function pairedEnd(source: ScannedHtml, start: number, name: string): number {
    let pairs = source.pairs.get(name);
    if (pairs === undefined) {
        pairs = new Map();
        const open: number[] = [];
        if (source.lower.includes(`</${name}`)) {
            const pattern = new RegExp(`<(/?)${name}(?=[\\s/>])((?:"[^"]*"|'[^']*'|[^>"'])*)>`, "giu");
            for (const matched of source.text.matchAll(pattern)) {
                if ((matched[2] ?? "").endsWith("/")) continue;
                if (matched[1] !== "/") open.push(matched.index);
                else if (open.length > 0) pairs.set(open.pop() as number, matched.index + matched[0].length);
            }
        }
        source.pairs.set(name, pairs);
    }
    return pairs.get(start) ?? -1;
}

function completeElementEnd(source: ScannedHtml, start: number, name: string): number {
    const {text} = source;
    if (start > source.lastClose) return -1;
    TAG.lastIndex = start;
    const open = TAG.exec(text);
    if (open === null || open[1] === "/") return -1;
    const end = start + open[0].length;
    if (VOID_HTML_TAGS.has(name) || (open[3] as string).endsWith("/")) return end;
    return pairedEnd(source, start, name);
}

function definitionEnd(lines: ReadonlyArray<RawLine>, index: number): number {
    const content = (at: number): string | undefined => lines[at]?.text.replace(CONTAINER, "");
    const first = content(index)!;
    const label = DEFINITION_LABEL.exec(first);
    if (label === null) return -1;
    let line = index;
    let rest = first.slice(label[0].length).trim();
    if (rest === "") {
        line += 1;
        rest = content(line)?.trim() ?? "";
        if (rest === "") return -1;
    }
    const destination = DEFINITION_DESTINATION.exec(rest);
    if (destination === null) return -1;
    const after = rest.slice(destination[0].length);
    if (after.trim() !== "") return /^[ \t]+["'(]/u.test(after) ? titleEnd(lines, line, after.trimStart()) : -1;
    const next = content(line + 1)?.trimStart() ?? "";
    if (!/^["'(]/u.test(next)) return line;
    const end = titleEnd(lines, line + 1, next);
    return end < 0 ? line : end;
}

function titleEnd(lines: ReadonlyArray<RawLine>, line: number, text: string): number {
    const close = text[0] === "(" ? ")" : text[0]!;
    let rest = text.slice(1);
    for (let at = line; ; ) {
        for (let index = 0; index < rest.length; index += 1) {
            if (rest[index] === "\\") index += 1;
            else if (rest[index] === close) return rest.slice(index + 1).trim() === "" ? at : -1;
        }
        at += 1;
        const next = lines[at]?.text.replace(CONTAINER, "");
        if (next === undefined || next.trim() === "") return -1;
        rest = next;
    }
}

function findLine(lines: ReadonlyArray<RawLine>, from: number, test: (line: string) => boolean): number {
    for (let index = from; index < lines.length; index += 1) if (test(lines[index]!.text)) return index;
    return -1;
}

function lineOfOffset(offsets: ReadonlyArray<number>, at: number): number {
    let low = 0;
    let high = offsets.length - 1;
    while (low < high) {
        const middle = (low + high + 1) >> 1;
        if (offsets[middle]! <= at) low = middle;
        else high = middle - 1;
    }
    return low;
}

function htmlBlockEnd(joined: JoinedHtml, lines: ReadonlyArray<RawLine>, index: number, content: string, blockStart: boolean, table: DialectTable): number {
    const name = OPEN_TAG_AT_START.exec(content)?.[1]?.toLowerCase();
    if (name !== undefined && !table.known.has(name)) {
        const start = joined.offsets[index]! + lines[index]!.text.length - content.length;
        const end = completeElementEnd(joined, start, name);
        if (end >= 0) {
            const lineEnd = joined.text.indexOf("\n", end);
            if (/^[ \t]*$/u.test(joined.text.slice(end, lineEnd < 0 ? joined.text.length : lineEnd))) return lineOfOffset(joined.offsets, end - 1);
        }
    }
    for (const [opens, ends] of HTML_BLOCK_ENDS) {
        if (!opens.test(content)) continue;
        const last = findLine(lines, index, (line) => ends.test(line));
        return last < 0 ? lines.length - 1 : last;
    }
    const lone = name === undefined || !table.blockTags.has(name);
    if (OPENS_HTML_BLOCK.test(content) || (blockStart && lone && LONE_TAG.test(content.trimEnd()))) {
        const blank = findLine(lines, index + 1, (line) => line.trim() === "");
        return blank < 0 ? lines.length - 1 : blank - 1;
    }
    return -1;
}

function backtickRuns(text: string): Map<number, number[]> {
    const runs = new Map<number, number[]>();
    for (const matched of text.matchAll(/`+/gu)) {
        const starts = runs.get(matched[0].length) ?? [];
        starts.push(matched.index);
        runs.set(matched[0].length, starts);
    }
    return runs;
}

/** 解析从 `openBracket`（`[` 的下标）开始的 Markdown 链接或图片：`[label](dest)` 或 `[label][ref]`。 */
function parseBracketLink(text: string, openBracket: number, limit: number): {readonly labelStart: number; readonly labelEnd: number; readonly totalEnd: number} | null {
    let depth = 1;
    let index = openBracket + 1;
    while (index < limit && depth > 0) {
        const ch = text.charCodeAt(index);
        if (ch === 0x5c) {
            index += 2;
            continue;
        }
        if (ch === 0x60) {
            let ticks = 1;
            while (index + ticks < limit && text.charCodeAt(index + ticks) === 0x60) ticks += 1;
            const closeTicks = text.indexOf("`".repeat(ticks), index + ticks);
            if (closeTicks !== -1 && closeTicks < limit) {
                index = closeTicks + ticks;
                continue;
            }
            index += ticks;
            continue;
        }
        if (ch === 0x5b) depth += 1;
        else if (ch === 0x5d) {
            depth -= 1;
            if (depth === 0) break;
        }
        index += 1;
    }
    if (depth !== 0) return null;
    const closeBracket = index;
    const next = text.charCodeAt(closeBracket + 1);
    if (closeBracket + 1 >= limit) return null;

    if (next === 0x28) {
        // `(destination "optional title")`
        let at = closeBracket + 2;
        while (at < limit && (text.charCodeAt(at) === 0x20 || text.charCodeAt(at) === 0x09 || text.charCodeAt(at) === 0x0a)) at += 1;
        if (at < limit && text.charCodeAt(at) === 0x3c) {
            at += 1;
            while (at < limit && text.charCodeAt(at) !== 0x3e && text.charCodeAt(at) !== 0x0a) {
                if (text.charCodeAt(at) === 0x5c) at += 2;
                else at += 1;
            }
            if (at >= limit || text.charCodeAt(at) !== 0x3e) return null;
            at += 1;
        } else {
            let parens = 0;
            while (at < limit) {
                const c = text.charCodeAt(at);
                if (c === 0x5c) {
                    at += 2;
                    continue;
                }
                if (c === 0x20 || c === 0x09 || c === 0x0a) break;
                if (c === 0x28) parens += 1;
                else if (c === 0x29) {
                    if (parens === 0) return {labelStart: openBracket + 1, labelEnd: closeBracket, totalEnd: at + 1};
                    parens -= 1;
                }
                at += 1;
            }
        }
        while (at < limit && (text.charCodeAt(at) === 0x20 || text.charCodeAt(at) === 0x09 || text.charCodeAt(at) === 0x0a)) at += 1;
        if (at < limit && text.charCodeAt(at) === 0x29) {
            return {labelStart: openBracket + 1, labelEnd: closeBracket, totalEnd: at + 1};
        }
        const quote = text.charCodeAt(at);
        if (quote === 0x22 || quote === 0x27 || quote === 0x28) {
            const closeQuote = quote === 0x28 ? 0x29 : quote;
            at += 1;
            while (at < limit && text.charCodeAt(at) !== closeQuote) {
                if (text.charCodeAt(at) === 0x5c) at += 2;
                else at += 1;
            }
            if (at >= limit || text.charCodeAt(at) !== closeQuote) return null;
            at += 1;
            while (at < limit && (text.charCodeAt(at) === 0x20 || text.charCodeAt(at) === 0x09 || text.charCodeAt(at) === 0x0a)) at += 1;
            if (at < limit && text.charCodeAt(at) === 0x29) {
                return {labelStart: openBracket + 1, labelEnd: closeBracket, totalEnd: at + 1};
            }
        }
        return null;
    }

    if (next === 0x5b) {
        let at = closeBracket + 2;
        while (at < limit && text.charCodeAt(at) !== 0x5d && text.charCodeAt(at) !== 0x0a) {
            if (text.charCodeAt(at) === 0x5c) at += 2;
            else at += 1;
        }
        if (at < limit && text.charCodeAt(at) === 0x5d) {
            return {labelStart: openBracket + 1, labelEnd: closeBracket, totalEnd: at + 1};
        }
    }
    return null;
}

type InlineToken =
    | {readonly kind: "plain"; readonly start: number; readonly end: number}
    | {readonly kind: "skip"; readonly start: number; readonly end: number}
    | {readonly kind: "synthetic"; readonly start: number; readonly end: number; readonly value: string}
    | {readonly kind: "code"; readonly start: number; readonly end: number};

/** 找出普通文字片段内成对闭合的 `*`、`_`、`~~`、`==` 格式定界符位置集合。 */
function findPairedEmphasisMask(text: string, plainSpans: ReadonlyArray<{readonly start: number; readonly end: number}>): Uint8Array | null {
    interface DelimRun {
        readonly char: string;
        readonly start: number;
        length: number;
        readonly origLength: number;
        readonly canOpen: boolean;
        readonly canClose: boolean;
    }
    const delims: DelimRun[] = [];
    for (const span of plainSpans) {
        let at = span.start;
        while (at < span.end) {
            const ch = text[at]!;
            if (ch !== "*" && ch !== "_" && ch !== "~" && ch !== "=") {
                at += 1;
                continue;
            }
            let len = 1;
            while (at + len < span.end && text[at + len] === ch) len += 1;
            if ((ch === "~" || ch === "=") && len !== 2) {
                at += len;
                continue;
            }
            const beforeChar = at > 0 ? (Array.from(text.slice(Math.max(0, at - 2), at)).at(-1) ?? " ") : " ";
            const afterChar = at + len < text.length ? (Array.from(text.slice(at + len, Math.min(text.length, at + len + 2)))[0] ?? " ") : " ";
            const left = leftFlanking(beforeChar, afterChar);
            const right = rightFlanking(beforeChar, afterChar);
            let canOpen = left;
            let canClose = right;
            if (ch === "_") {
                canOpen = left && (!right || isPunctuation(beforeChar));
                canClose = right && (!left || isPunctuation(afterChar));
            }
            if (canOpen || canClose) {
                delims.push({char: ch, start: at, length: len, origLength: len, canOpen, canClose});
            }
            at += len;
        }
    }
    if (delims.length < 2) return null;

    const skipped = new Uint8Array(text.length);
    let matchedAny = false;
    for (let closerIdx = 0; closerIdx < delims.length; closerIdx += 1) {
        const closer = delims[closerIdx]!;
        if (!closer.canClose) continue;
        while (closer.length > 0) {
            let openerIdx = closerIdx - 1;
            let found = -1;
            while (openerIdx >= 0) {
                const opener = delims[openerIdx]!;
                if (opener.char === closer.char && opener.canOpen && opener.length > 0) {
                    const oddSumRule = (opener.canClose || closer.canOpen)
                        && (opener.origLength + closer.origLength) % 3 === 0
                        && (opener.origLength % 3 !== 0 || closer.origLength % 3 !== 0);
                    if (!oddSumRule) {
                        found = openerIdx;
                        break;
                    }
                }
                openerIdx -= 1;
            }
            if (found === -1) break;
            const opener = delims[found]!;
            const use = (closer.char === "~" || closer.char === "=")
                ? (opener.length >= 2 && closer.length >= 2 ? 2 : 0)
                : (opener.length >= 2 && closer.length >= 2 ? 2 : 1);
            if (use === 0) break;
            const openConsumeStart = opener.start + opener.length - use;
            for (let k = 0; k < use; k += 1) skipped[openConsumeStart + k] = 1;
            const closeConsumeStart = closer.start + (closer.origLength - closer.length);
            for (let k = 0; k < use; k += 1) skipped[closeConsumeStart + k] = 1;
            opener.length -= use;
            closer.length -= use;
            matchedAny = true;
            for (let between = found + 1; between < closerIdx; between += 1) {
                delims[between]!.length = 0;
            }
        }
    }
    return matchedAny ? skipped : null;
}

function extractInlineSegments(
    text: string,
    runs: ReadonlyArray<InlineRun>,
    table: DialectTable,
): {readonly visibleText: string; readonly segments: ReadonlyArray<ProseSegment>} {
    const htmlSource = text.includes("<") ? createScannedHtml(text) : null;
    const tickRuns = text.includes("`") ? backtickRuns(text) : null;
    const tickCursors = new Map<number, number>();

    const tokens: InlineToken[] = [];
    const pushPlain = (start: number, end: number): void => {
        if (start < end) tokens.push({kind: "plain", start, end});
    };

    const tokenizeRange = (rangeStart: number, rangeEnd: number): void => {
        let copied = rangeStart;
        let at = rangeStart;
        while (at < rangeEnd) {
            const code = text.charCodeAt(at);
            // `\`
            if (code === 0x5c && at + 1 < rangeEnd && ASCII_PUNCTUATION.test(text[at + 1]!)) {
                pushPlain(copied, at);
                tokens.push({kind: "synthetic", start: at, end: at + 2, value: text[at + 1]!});
                at += 2;
                copied = at;
                continue;
            }
            // `` ` ``
            if (code === 0x60 && tickRuns !== null) {
                let len = 1;
                while (at + len < rangeEnd && text.charCodeAt(at + len) === 0x60) len += 1;
                const starts = tickRuns.get(len) ?? [];
                let cursor = tickCursors.get(len) ?? 0;
                while (cursor < starts.length && starts[cursor]! <= at) cursor += 1;
                const close = starts[cursor];
                if (close !== undefined && close + len <= rangeEnd) {
                    tickCursors.set(len, cursor + 1);
                    pushPlain(copied, at);
                    tokens.push({kind: "skip", start: at, end: at + len});
                    if (at + len < close) tokens.push({kind: "code", start: at + len, end: close});
                    tokens.push({kind: "skip", start: close, end: close + len});
                    at = close + len;
                    copied = at;
                    continue;
                }
                at += len;
                continue;
            }
            // `![alt](url)`
            if (code === 0x21 && at + 1 < rangeEnd && text.charCodeAt(at + 1) === 0x5b) {
                const parsed = parseBracketLink(text, at + 1, rangeEnd);
                if (parsed !== null) {
                    pushPlain(copied, at);
                    tokens.push({kind: "skip", start: at, end: parsed.totalEnd});
                    at = parsed.totalEnd;
                    copied = at;
                    continue;
                }
            }
            // `[^ref]` or `[label](url)`
            if (code === 0x5b) {
                FOOTNOTE_REF.lastIndex = at;
                if (FOOTNOTE_REF.test(text) && FOOTNOTE_REF.lastIndex <= rangeEnd) {
                    pushPlain(copied, at);
                    tokens.push({kind: "skip", start: at, end: FOOTNOTE_REF.lastIndex});
                    at = FOOTNOTE_REF.lastIndex;
                    copied = at;
                    continue;
                }
                const parsed = parseBracketLink(text, at, rangeEnd);
                if (parsed !== null) {
                    pushPlain(copied, at);
                    tokens.push({kind: "skip", start: at, end: at + 1});
                    tokenizeRange(parsed.labelStart, parsed.labelEnd);
                    tokens.push({kind: "skip", start: parsed.labelEnd, end: parsed.totalEnd});
                    at = parsed.totalEnd;
                    copied = at;
                    continue;
                }
            }
            // `<...>`
            if (code === 0x3c && htmlSource !== null && at <= htmlSource.lastClose) {
                if (text.startsWith("<!--", at)) {
                    const end = text.indexOf(COMMENT_END, at + 4);
                    if (end >= 0 && end + COMMENT_END.length <= rangeEnd) {
                        pushPlain(copied, at);
                        tokens.push({kind: "skip", start: at, end: end + COMMENT_END.length});
                        at = end + COMMENT_END.length;
                        copied = at;
                        continue;
                    }
                }
                AUTOLINK.lastIndex = at;
                const autolink = AUTOLINK.exec(text);
                if (autolink !== null && at + autolink[0].length <= rangeEnd) {
                    pushPlain(copied, at);
                    tokens.push({kind: "skip", start: at, end: at + 1});
                    tokens.push({kind: "code", start: at + 1, end: at + autolink[0].length - 1});
                    tokens.push({kind: "skip", start: at + autolink[0].length - 1, end: at + autolink[0].length});
                    at += autolink[0].length;
                    copied = at;
                    continue;
                }
                TAG.lastIndex = at;
                const tag = TAG.exec(text);
                if (tag !== null && at + tag[0].length <= rangeEnd) {
                    const name = tag[2]!.toLowerCase();
                    const tagEnd = at + tag[0].length;
                    pushPlain(copied, at);
                    if (name === "br") {
                        tokens.push({kind: "synthetic", start: at, end: tagEnd, value: " "});
                        at = tagEnd;
                        copied = at;
                        continue;
                    }
                    if (tag[1] === "/" || table.known.has(name)) {
                        tokens.push({kind: "skip", start: at, end: tagEnd});
                        at = tagEnd;
                        copied = at;
                        continue;
                    }
                    const elemEnd = completeElementEnd(htmlSource, at, name);
                    const skipEnd = elemEnd >= 0 && elemEnd <= rangeEnd ? elemEnd : tagEnd;
                    tokens.push({kind: "skip", start: at, end: skipEnd});
                    at = skipEnd;
                    copied = at;
                    continue;
                }
            }
            // `$math$`
            if (code === 0x24) {
                MATH_INLINE.lastIndex = at;
                if (MATH_INLINE.test(text) && MATH_INLINE.lastIndex <= rangeEnd) {
                    pushPlain(copied, at);
                    tokens.push({kind: "skip", start: at, end: MATH_INLINE.lastIndex});
                    at = MATH_INLINE.lastIndex;
                    copied = at;
                    continue;
                }
            }
            // `&entity;`
            if (code === 0x26) {
                ENTITY.lastIndex = at;
                const entity = ENTITY.exec(text)?.[0];
                if (entity !== undefined && at + entity.length <= rangeEnd) {
                    const decoded = decodeHTMLStrict(entity);
                    if (decoded !== entity) {
                        pushPlain(copied, at);
                        tokens.push({kind: "synthetic", start: at, end: at + entity.length, value: decoded});
                        at += entity.length;
                        copied = at;
                        continue;
                    }
                }
            }
            at += 1;
        }
        pushPlain(copied, rangeEnd);
    };

    tokenizeRange(0, text.length);

    const plainSpans = tokens.filter((t): t is Extract<InlineToken, {readonly kind: "plain"}> => t.kind === "plain");
    const emphasisMask = findPairedEmphasisMask(text, plainSpans);

    const outParts: string[] = [];
    const segments: ProseSegment[] = [];

    for (const token of tokens) {
        if (token.kind === "skip") continue;
        if (token.kind === "code") {
            outParts.push(text.slice(token.start, token.end));
            appendInlineSlice(segments, runs, token.start, token.end);
            continue;
        }
        if (token.kind === "synthetic") {
            if (token.value.length > 0) {
                outParts.push(token.value);
                const raw = inlineSpanToRaw(runs, token.start, token.end);
                appendSegment(segments, token.value.length, raw.rawStart, raw.rawEnd, false);
            }
            continue;
        }
        if (emphasisMask === null) {
            outParts.push(text.slice(token.start, token.end));
            appendInlineSlice(segments, runs, token.start, token.end);
            continue;
        }
        let chunkStart = token.start;
        for (let pos = token.start; pos < token.end; pos += 1) {
            if (emphasisMask[pos] === 1) {
                if (chunkStart < pos) {
                    outParts.push(text.slice(chunkStart, pos));
                    appendInlineSlice(segments, runs, chunkStart, pos);
                }
                chunkStart = pos + 1;
            }
        }
        if (chunkStart < token.end) {
            outParts.push(text.slice(chunkStart, token.end));
            appendInlineSlice(segments, runs, chunkStart, token.end);
        }
    }

    return {visibleText: outParts.join(""), segments};
}
