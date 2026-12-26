/**
 * 章节正文清洗、作者的话物理剥离与确定性段落锚点切分（radar.corpus 输出 1–3、失败码 5）。
 *
 * 硬约束：
 * 1. 严禁将直角引号「」『』与弯引号“”‘’互转，严禁强加段首缩进或跨自然段合并；
 * 2. `author_ps_text` 与 `body_text` 物理分离；
 * 3. 每个段落满足 `bodyText.slice(charStart, charEnd) === text` 的 UTF-16 精确切片不变量。
 */

import {createHash} from "node:crypto";

import type {ChapterParagraph, FetchedChapterPayload} from "../contracts";
import {RadarError} from "../errors";

export const MAX_CHAPTER_BODY_BYTES = 512 * 1024;

const NAMED_HTML_ENTITIES: Readonly<Record<string, string>> = {
    nbsp: " ",
    amp: "&",
    lt: "<",
    gt: ">",
    quot: "\"",
    apos: "'",
    ldquo: "“",
    rdquo: "”",
    lsquo: "‘",
    rsquo: "’",
    hellip: "……",
    mdash: "——",
    ndash: "–",
    middot: "·",
};

const AUTHOR_NOTE_TITLE_RE = /(?:请假|假条|感言|上架|通知|公告|致谢|完结感言|单章|推迟更新|停更|延更)/u;
const DIALOGUE_QUOTE_RE = /(?:“[^”\n]+”|「[^」\n]+」|『[^』\n]+』|"[^"\n]+")/u;

export function decodeHtmlEntitiesPreservingQuotes(raw: string): string {
    return raw.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/gu, (full, entity: string) => {
        if (entity.startsWith("#x") || entity.startsWith("#X")) {
            const cp = Number.parseInt(entity.slice(2), 16);
            return Number.isInteger(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : full;
        }
        if (entity.startsWith("#")) {
            const cp = Number.parseInt(entity.slice(1), 10);
            return Number.isInteger(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : full;
        }
        return NAMED_HTML_ENTITIES[entity] ?? full;
    });
}

/**
 * 将章节 HTML 片段清洗为纯文本，仅剥离脚本、样式、注释、HTML 标签与首尾空行，
 * 100% 保留源文本的自然段换行与原始引号字符。
 */
export function cleanChapterHtmlToText(html: string): string {
    const withoutNoise = html
        .replace(/<!--[\s\S]*?-->/gu, "")
        .replace(/<script\b[^>]*>[\s\S]*?<\/script>/giu, "")
        .replace(/<style\b[^>]*>[\s\S]*?<\/style>/giu, "")
        .replace(/<br\s*\/?>/giu, "\n")
        .replace(/<\/(?:p|div|li|section|article|h[1-6])>/giu, "\n")
        .replace(/<(?:p|div)\b[^>]*>/giu, "\n")
        .replace(/<[^>]+>/gu, "");

    const decoded = decodeHtmlEntitiesPreservingQuotes(withoutNoise).replace(/\r\n?/gu, "\n");
    const lines = decoded.split("\n");

    let start = 0;
    while (start < lines.length && lines[start]!.trim() === "") start += 1;
    let end = lines.length - 1;
    while (end >= start && lines[end]!.trim() === "") end -= 1;

    const kept: string[] = [];
    let consecutiveBlank = 0;
    for (let i = start; i <= end; i += 1) {
        const line = lines[i]!;
        if (line.trim() === "") {
            consecutiveBlank += 1;
            if (consecutiveBlank <= 1) kept.push("");
        } else {
            consecutiveBlank = 0;
            kept.push(line);
        }
    }
    return kept.join("\n");
}

export function assertChapterBodySizeWithinLimit(bodyText: string): void {
    const bytes = Buffer.byteLength(bodyText, "utf8");
    if (bytes > MAX_CHAPTER_BODY_BYTES) {
        throw new RadarError(
            "content-too-large",
            `chapter body size (${String(bytes)} bytes) exceeds safety limit (${String(MAX_CHAPTER_BODY_BYTES)} bytes)`,
        );
    }
}

export function detectAuthorNoteOnly(input: {
    readonly chapterTitle: string;
    readonly bodyText: string;
    readonly authorPsText?: string | null;
}): boolean {
    const trimmedBody = input.bodyText.trim();
    if (trimmedBody.length === 0) return true;
    const bodyCodepoints = Array.from(trimmedBody).length;
    if (bodyCodepoints < 300 && AUTHOR_NOTE_TITLE_RE.test(input.chapterTitle)) {
        return true;
    }
    return false;
}

/**
 * 在不改动 `bodyText` 任何字符的前提下切分自然段，计算 UTF-16 `[charStart, charEnd)` 偏移、
 * Unicode 码点字数 `paraCharLen`、UTF-8 `paraSha256`、稳定锚点 `paraId` 与对话标记 `isDialogue`。
 */
export function splitChapterParagraphs(
    bodyText: string,
    nativeParaIds?: Readonly<Record<number, string>> | readonly (string | null | undefined)[],
): readonly ChapterParagraph[] {
    assertChapterBodySizeWithinLimit(bodyText);
    const paragraphs: ChapterParagraph[] = [];
    const totalLen = bodyText.length;
    let cursor = 0;
    let paraIndex = 0;

    while (cursor < totalLen) {
        let lineEnd = bodyText.indexOf("\n", cursor);
        if (lineEnd < 0) lineEnd = totalLen;

        let start = cursor;
        let end = lineEnd;
        // 去掉行尾 `\r`，并收缩首尾纯空白使段落切片不含多余换行，同时保持 `bodyText.slice(start, end) === text`。
        while (start < end && isParagraphTrimWhitespace(bodyText.charCodeAt(start))) {
            start += 1;
        }
        while (end > start && isParagraphTrimWhitespace(bodyText.charCodeAt(end - 1))) {
            end -= 1;
        }

        if (end > start) {
            const text = bodyText.slice(start, end);
            const paraSha256 = createHash("sha256").update(text, "utf8").digest("hex");
            const rawNativeId = Array.isArray(nativeParaIds)
                ? nativeParaIds[paraIndex]
                : (nativeParaIds as Readonly<Record<number, string>> | undefined)?.[paraIndex];
            const cleanNativeId = typeof rawNativeId === "string" ? rawNativeId.trim().slice(0, 96) : "";
            const paraId = cleanNativeId !== "" ? cleanNativeId : `p_${String(paraIndex)}_${paraSha256.slice(0, 8)}`;

            paragraphs.push({
                paraIndex,
                paraId,
                charStart: start,
                charEnd: end,
                paraCharLen: Array.from(text).length,
                text,
                paraSha256,
                isDialogue: DIALOGUE_QUOTE_RE.test(text),
            });
            paraIndex += 1;
        }

        cursor = lineEnd + 1;
    }

    return paragraphs;
}

function isParagraphTrimWhitespace(code: number): boolean {
    return code === 0x20 || code === 0x09 || code === 0x0d || code === 0x3000 || code === 0xfeff;
}

export function buildFetchedChapterPayload(input: {
    readonly workUid: string;
    readonly chapterId: string;
    readonly chapterIndex: number;
    readonly volumeName?: string | null;
    readonly chapterTitle: string;
    readonly isVip: boolean;
    readonly publishedAt?: string | null;
    readonly bodyText: string;
    readonly authorPsText?: string | null;
    readonly isAuthorNoteOnly?: boolean;
    readonly chapterCommentCount?: number | null;
    readonly nativeParaIds?: Readonly<Record<number, string>> | readonly (string | null | undefined)[];
}): FetchedChapterPayload {
    const normalizedBody = input.bodyText.replace(/\r\n?/gu, "\n");
    assertChapterBodySizeWithinLimit(normalizedBody);
    const normalizedPs = input.authorPsText !== undefined && input.authorPsText !== null && input.authorPsText.trim() !== ""
        ? input.authorPsText.replace(/\r\n?/gu, "\n").trim()
        : null;
    const paragraphs = splitChapterParagraphs(normalizedBody, input.nativeParaIds);
    const charCount = paragraphs.reduce((sum, p) => sum + p.paraCharLen, 0);
    const contentSha256 = createHash("sha256").update(normalizedBody, "utf8").digest("hex");
    const isAuthorNoteOnly = input.isAuthorNoteOnly ?? detectAuthorNoteOnly({
        chapterTitle: input.chapterTitle,
        bodyText: normalizedBody,
        authorPsText: normalizedPs,
    });

    return {
        workUid: input.workUid,
        chapterId: input.chapterId,
        chapterIndex: input.chapterIndex,
        volumeName: input.volumeName ?? null,
        chapterTitle: input.chapterTitle.trim() || `第${String(input.chapterIndex)}章`,
        isVip: input.isVip,
        publishedAt: input.publishedAt ?? null,
        bodyText: normalizedBody,
        authorPsText: normalizedPs,
        isAuthorNoteOnly,
        charCount,
        contentSha256,
        chapterCommentCount: input.chapterCommentCount ?? null,
        paragraphs: [...paragraphs],
    };
}
