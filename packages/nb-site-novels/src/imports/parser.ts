/**
 * 两步 `.txt`/`.md` 导入编码探测与自动拆章解析器（`site.novels` 输出 10）：
 * - 优先 UTF-8 / UTF-16LE / UTF-16BE BOM；无 BOM 严格 UTF-8 解码，失败回退 `gb18030`；
 * - 多文件模式按中文自然排序，仅收 `.txt`/`.md`；
 * - 单文件 `.txt` 拆章防误判（拒绝“第三回合”“第一节课”“第X次/天/步”与带句末标点的正文行），
 *   绝不静默丢弃首章前文本（归入显式 `isPreface: true` 预览项）；
 * - 标出 `empty_chapter` 与 `has_comments` 告警。
 */

import {BUILTIN_DIALECT_TABLE, countWords} from "@notnotype/nb-markdown-core";
import {NOVELS_LIMITS, sliceCodePoints, type ImportWarning} from "@notnotype/nb-site-novels-contract";

import {NovelsFailure} from "../errors";
import {compareNaturalNames} from "./names";

export interface DecodedText {
    readonly text: string;
    readonly encoding: string;
    readonly encodingWarning: boolean;
}

export interface ParsedImportChapter {
    readonly seq: number;
    readonly title: string;
    readonly sourceName: string;
    readonly sourceRange: string;
    readonly isPreface: boolean;
    readonly contentMd: string;
    readonly wordCount: number;
    readonly excerpt: string;
    readonly warnings: readonly ImportWarning[];
}

const COMMENT_HINT = /<\/?(?:inline-)?comment\b/iu;

export function decodeUploadedText(bytes: Uint8Array): DecodedText {
    // UTF-8 BOM: EF BB BF
    if (bytes.byteLength >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
        const text = new TextDecoder("utf-8", {fatal: false}).decode(bytes.subarray(3));
        return {text, encoding: "utf-8-bom", encodingWarning: text.includes("\uFFFD")};
    }
    // UTF-16LE BOM: FF FE
    if (bytes.byteLength >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
        const text = new TextDecoder("utf-16le" as never, {fatal: false}).decode(bytes.subarray(2));
        return {text, encoding: "utf-16le", encodingWarning: text.includes("\uFFFD")};
    }
    // UTF-16BE BOM: FE FF
    if (bytes.byteLength >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
        const text = new TextDecoder("utf-16be" as never, {fatal: false}).decode(bytes.subarray(2));
        return {text, encoding: "utf-16be", encodingWarning: text.includes("\uFFFD")};
    }
    // 严格 UTF-8
    try {
        const text = new TextDecoder("utf-8", {fatal: true}).decode(bytes);
        return {text, encoding: "utf-8", encodingWarning: false};
    } catch {
        // 回退 GB18030
        const text = new TextDecoder("gb18030" as never, {fatal: false}).decode(bytes);
        return {text, encoding: "gb18030", encodingWarning: text.includes("\uFFFD")};
    }
}

const SENTENCE_END = /[。！？!?；;，,：:]$/u;
const FALSE_POSITIVE_PREFIX = /^第[零〇一二两三四五六七八九十百千万0-9]+(?:回合|节课|次|天|步|名|年|月|日|个|种|位|排|组|队|层|楼|页|行|遍|阵|拳|剑|枪|招|声|眼|口|下)/u;
const CHAPTER_HEADING =
    /^(?:第[零〇一二两三四五六七八九十百千万0-9]{1,8}[章节回卷集篇幕话](?:[ \t:：·—-].{0,60})?|(?:Chapter|CHAPTER|Ch\.)\s*\d{1,5}(?:[ \t:：.-].{0,60})?|(?:序章|楔子|引子|前言|尾声|终章|后记|番外(?:\s*[零〇一二两三四五六七八九十百千万0-9]*)?)(?:[ \t:：·—-].{0,60})?)$/u;

export function isChapterHeadingLine(rawLine: string): boolean {
    const trimmed = rawLine.trim();
    if (trimmed === "" || trimmed.length > 80) return false;
    if (SENTENCE_END.test(trimmed)) return false;
    if (FALSE_POSITIVE_PREFIX.test(trimmed)) return false;
    return CHAPTER_HEADING.test(trimmed);
}

function buildExcerpt(contentMd: string): string {
    const collapsed = contentMd.replace(/\s+/gu, " ").trim();
    return sliceCodePoints(collapsed, NOVELS_LIMITS.importExcerptMax);
}

function stripExt(name: string): string {
    return name.replace(/\.(?:txt|md)$/iu, "").trim() || "未命名章节";
}

function makeItem(
    seq: number,
    title: string,
    sourceName: string,
    sourceRange: string,
    isPreface: boolean,
    contentMd: string,
    encodingWarning: boolean,
): ParsedImportChapter {
    const normalizedTitle = sliceCodePoints(title.trim() || `第${String(seq)}章`, NOVELS_LIMITS.chapterTitleMax);
    const trimmedBody = contentMd.replace(/^\r?\n+|\r?\n+$/gu, "");
    const wordCount = countWords(trimmedBody, BUILTIN_DIALECT_TABLE);
    const warnings: ImportWarning[] = [];
    if (wordCount === 0 && trimmedBody.trim() === "") warnings.push("empty_chapter");
    if (COMMENT_HINT.test(trimmedBody)) warnings.push("has_comments");
    if (encodingWarning) warnings.push("encoding_warning");
    return {
        seq,
        title: normalizedTitle,
        sourceName,
        sourceRange,
        isPreface,
        contentMd: trimmedBody,
        wordCount,
        excerpt: buildExcerpt(trimmedBody),
        warnings,
    };
}

export function splitSingleTextFile(fileName: string, bytes: Uint8Array): {
    readonly encoding: string;
    readonly encodingWarning: boolean;
    readonly items: readonly ParsedImportChapter[];
} {
    const decoded = decodeUploadedText(bytes);
    const lines = decoded.text.replace(/\r\n?/gu, "\n").split("\n");
    const headings: Array<{readonly lineIdx: number; readonly title: string}> = [];
    for (let i = 0; i < lines.length; i += 1) {
        if (isChapterHeadingLine(lines[i]!)) {
            headings.push({lineIdx: i, title: lines[i]!.trim()});
        }
    }

    const items: ParsedImportChapter[] = [];
    if (headings.length === 0) {
        items.push(makeItem(1, stripExt(fileName), fileName, `L1-L${String(lines.length)}`, false, lines.join("\n"), decoded.encodingWarning));
        return {encoding: decoded.encoding, encodingWarning: decoded.encodingWarning, items};
    }

    // 首章之前存在非空文本：绝不静默丢弃，保留为显式前言项
    if (headings[0]!.lineIdx > 0) {
        const prefaceText = lines.slice(0, headings[0]!.lineIdx).join("\n").trim();
        if (prefaceText !== "") {
            items.push(
                makeItem(
                    items.length + 1,
                    "前言",
                    fileName,
                    `L1-L${String(headings[0]!.lineIdx)}`,
                    true,
                    prefaceText,
                    decoded.encodingWarning,
                ),
            );
        }
    }

    for (let h = 0; h < headings.length; h += 1) {
        const startLine = headings[h]!.lineIdx;
        const endLine = h + 1 < headings.length ? headings[h + 1]!.lineIdx : lines.length;
        const body = lines.slice(startLine + 1, endLine).join("\n");
        items.push(
            makeItem(
                items.length + 1,
                headings[h]!.title,
                fileName,
                `L${String(startLine + 1)}-L${String(endLine)}`,
                false,
                body,
                decoded.encodingWarning,
            ),
        );
        if (items.length > NOVELS_LIMITS.importMaxChapters) {
            throw new NovelsFailure("payload_too_large", `import exceeds max chapter limit (${String(NOVELS_LIMITS.importMaxChapters)})`);
        }
    }

    return {encoding: decoded.encoding, encodingWarning: decoded.encodingWarning, items};
}

export function parseUploadedFiles(files: ReadonlyArray<{readonly name: string; readonly bytes: Uint8Array}>): {
    readonly mode: "single" | "multi";
    readonly encoding: string;
    readonly encodingWarning: boolean;
    readonly items: readonly ParsedImportChapter[];
} {
    if (files.length === 0) throw new NovelsFailure("bad_request", "at least one .txt or .md file is required");
    if (files.length > NOVELS_LIMITS.importMaxFiles) {
        throw new NovelsFailure("payload_too_large", `import exceeds max file limit (${String(NOVELS_LIMITS.importMaxFiles)})`);
    }
    for (const file of files) {
        const lower = file.name.toLowerCase();
        if (!lower.endsWith(".txt") && !lower.endsWith(".md")) {
            throw new NovelsFailure("unsupported_media_type", "only .txt and .md files are supported");
        }
    }

    // 单文件且为 .txt 时执行自动拆章；单文件 .md 直接作为单章导入
    if (files.length === 1 && files[0]!.name.toLowerCase().endsWith(".txt")) {
        const res = splitSingleTextFile(files[0]!.name, files[0]!.bytes);
        return {mode: "single", ...res};
    }

    const sorted = [...files].sort((a, b) => compareNaturalNames(a.name, b.name));
    let anyWarning = false;
    let firstEncoding = "utf-8";
    const items: ParsedImportChapter[] = [];
    for (let i = 0; i < sorted.length; i += 1) {
        const file = sorted[i]!;
        const decoded = decodeUploadedText(file.bytes);
        if (i === 0) firstEncoding = decoded.encoding;
        if (decoded.encodingWarning) anyWarning = true;
        const text = decoded.text.replace(/\r\n?/gu, "\n");
        const lineCount = text.split("\n").length;
        // 若 .md 第一行是 `# 标题` 则提取作标题，否则用去扩展名文件名
        let title = stripExt(file.name);
        let body = text;
        const firstHeading = /^#\s+(.+)$/u.exec(text.split("\n", 1)[0] ?? "");
        if (firstHeading !== null && firstHeading[1]!.trim() !== "") {
            title = firstHeading[1]!.trim();
            body = text.slice(text.indexOf("\n") + 1);
        }
        items.push(makeItem(i + 1, title, file.name, `L1-L${String(lineCount)}`, false, body, decoded.encodingWarning));
    }
    return {mode: files.length === 1 ? "single" : "multi", encoding: firstEncoding, encodingWarning: anyWarning, items};
}
