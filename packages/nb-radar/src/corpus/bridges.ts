/**
 * 面向 `nb-reader` 沉浸阅读器与 `nb-story` 剧情图谱拆书的安全生态桥接纯函数
 * （docs/specs/radar/content-comments-and-corpus.md 输出 10、11）。
 *
 * 1. `projectChapterToReaderBlocks`：对不可信正文与作话强制执行完整 HTML 实体转义（`& < > " '`），
 *    从服务端源头封死 `nb-reader` `v-html` XSS 注入；作话块固定 `commentable: false`；
 * 2. `prepareStoryIngestBridge`：派生稳定 `radar_${platform}_${platformWorkId}` 图谱书 ID，
 *    跳过 `isAuthorNoteOnly` 请假单章，规范化非标章标题为 `第X章 `，强制校验从第 1 章起的连续可读前缀，
 *    并提供 `+1` 段落偏移对齐表。
 */

import type {ChapterParagraph, FetchedChapterPayload, PlatformId} from "../contracts";

/** 与 `@notnotype/nb-reader` 的 `ReaderBlock` 结构 100% 对齐，保持 `nb-radar` 零前端依赖。 */
export interface RadarReaderBlock {
    readonly blockIndex: number;
    readonly paragraphKey: string | null;
    readonly commentable: boolean;
    readonly blockType: "paragraph" | "author-note";
    readonly renderedHtml: string;
}

/** `nb-story` 将章标题行计为第 1 段，Radar `paraIndex` 为不含章标题的 0-based 正文段号（radar.corpus 输出 11）。 */
export const STORY_BLOCK_PARAGRAPH_OFFSET = 1 as const;

const HTML_ESCAPE_MAP: Readonly<Record<string, string>> = {
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    "\"": "&quot;",
    "'": "&#39;",
};

export function escapeHtmlEntities(raw: string): string {
    return raw.replace(/[&<>"']/gu, (ch) => HTML_ESCAPE_MAP[ch] ?? ch);
}

/**
 * 将已采章节与自然段投影为 `nb-reader` 块序列（radar.corpus 输出 10）：
 * - 正文段 `blockType: "paragraph"`，`paragraphKey: paraId`，仅在段评可见性非 `unavailable` 时 `commentable: true`；
 * - 独立作话 `blockType: "author-note"`，`paragraphKey: null`，固定 `commentable: false`。
 */
export function projectChapterToReaderBlocks(
    chapter: Pick<FetchedChapterPayload, "bodyText" | "authorPsText" | "visibility">,
    paragraphs?: readonly ChapterParagraph[],
): readonly RadarReaderBlock[] {
    const paraList = paragraphs ?? ("paragraphs" in chapter ? (chapter as FetchedChapterPayload).paragraphs : []);
    const paraCommentable = chapter.visibility !== undefined
        ? chapter.visibility.paraCounts.status !== "unavailable"
        : true;

    const blocks: RadarReaderBlock[] = [];
    for (const para of paraList) {
        const sliceText = para.text ?? chapter.bodyText.slice(para.charStart, para.charEnd);
        blocks.push({
            blockIndex: blocks.length,
            paragraphKey: para.paraId,
            commentable: paraCommentable,
            blockType: "paragraph",
            renderedHtml: `<p>${escapeHtmlEntities(sliceText)}</p>`,
        });
    }

    if (chapter.authorPsText !== null && chapter.authorPsText !== undefined && chapter.authorPsText.trim() !== "") {
        blocks.push({
            blockIndex: blocks.length,
            paragraphKey: null,
            commentable: false,
            blockType: "author-note",
            renderedHtml: `<aside class="nb-radar-author-note">${escapeHtmlEntities(chapter.authorPsText.trim())}</aside>`,
        });
    }

    return blocks;
}

const STORY_STANDARD_HEADING_1_RE = /^(?:第[\s0-9０-９零〇一二三四五六七八九十百千万两]+卷(?:\s+[^\s]{1,20})?\s+)?第[\s0-9０-９零〇一二三四五六七八九十百千万两]+(?:章|回(?!合)|节(?:$|[\s：:、·—-]))/u;
const STORY_STANDARD_HEADING_2_RE = /^(?:序章|序言|楔子|引子|尾声|后记|番外)(?:$|[\s：:、·—-])/u;
const STORY_FORBIDDEN_HEADING_END_RE = /[。.”」』]$/u;

export function isStandardStoryHeading(line: string): boolean {
    const trimmed = line.trim();
    if (trimmed === "") return false;
    const len = Array.from(trimmed).length;
    if (len > 40) return false;
    if (STORY_FORBIDDEN_HEADING_END_RE.test(trimmed)) return false;
    return STORY_STANDARD_HEADING_1_RE.test(trimmed) || STORY_STANDARD_HEADING_2_RE.test(trimmed);
}

export function normalizeStoryChapterHeading(chapterIndex: number, rawTitle: string): string {
    const singleLine = rawTitle.replace(/\s+/gu, " ").trim().replace(/[。.”」』]+$/u, "").trim();
    if (isStandardStoryHeading(singleLine)) {
        return singleLine;
    }
    const strippedLeadingNum = singleLine.replace(/^[0-9０-９]{1,5}(?:[.\s、：:—-]+|$)/u, "").trim();
    const prefix = `第${String(chapterIndex)}章`;
    const suffix = strippedLeadingNum !== "" ? ` ${strippedLeadingNum}` : "";
    const candidate = `${prefix}${suffix}`;
    const cps = Array.from(candidate);
    if (cps.length <= 40) return candidate;
    return cps.slice(0, 40).join("").replace(/[。.”」』]+$/u, "");
}

export function deriveStoryBookId(platform: PlatformId, platformWorkId: string): string {
    const safeWorkId = platformWorkId.replace(/[^A-Za-z0-9_-]/gu, "_");
    return `radar_${platform}_${safeWorkId}`;
}

export interface StoryParagraphAlignmentItem {
    readonly chapterId: string;
    readonly chapterIndex: number;
    readonly storyChapterNumber: number;
    readonly contentSha256: string;
    readonly paraIndex: number;
    readonly storyParagraphNumber: number;
    readonly paraId: string;
}

export interface StoryIngestBridgeResult {
    readonly storyBookId: string;
    readonly storyParagraphOffset: typeof STORY_BLOCK_PARAGRAPH_OFFSET;
    /** 仅当从第 1 章起构成无断档完整可读且 `modelAllowed` 的连续前缀时为 `true`。 */
    readonly canAppendToStory: boolean;
    readonly isContiguousFromStart: boolean;
    readonly discretePreviewOnly: boolean;
    readonly gapAtChapterIndex: number | null;
    readonly includedChapterIds: readonly string[];
    readonly skippedAuthorNoteChapterIds: readonly string[];
    readonly excludedChapterIds: readonly string[];
    /** 可安全送入 `nbstory ingest` 的连续前缀 UTF-8 文本（不含 `authorPsText` 与任何读者评论）。 */
    readonly contiguousIngestText: string;
    /** 含离散跳章时仅供单次独立片段阅读预览的文本（严禁送入 `nbstory ingest` 追加管线）。 */
    readonly discretePreviewText: string | null;
    readonly paragraphAlignments: readonly StoryParagraphAlignmentItem[];
}

export function prepareStoryIngestBridge(input: {
    readonly platform: PlatformId;
    readonly platformWorkId: string;
    readonly chapters: readonly FetchedChapterPayload[];
}): StoryIngestBridgeResult {
    const storyBookId = deriveStoryBookId(input.platform, input.platformWorkId);
    const sorted = [...input.chapters].sort((a, b) => a.chapterIndex - b.chapterIndex || a.chapterId.localeCompare(b.chapterId));

    const skippedAuthorNoteChapterIds: string[] = [];
    const excludedChapterIds: string[] = [];
    const contiguousChapters: FetchedChapterPayload[] = [];
    const discreteEligibleChapters: FetchedChapterPayload[] = [];

    let expectedChapterIndex = 1;
    let gapAtChapterIndex: number | null = null;

    for (const ch of sorted) {
        const bodyComplete = ch.visibility === undefined || ch.visibility.body.status === "complete";
        const modelAllowed = ch.usageScope === undefined || ch.usageScope.modelAllowed;

        if (!bodyComplete || !modelAllowed || ch.bodyText.trim() === "") {
            excludedChapterIds.push(ch.chapterId);
            if (gapAtChapterIndex === null && ch.chapterIndex === expectedChapterIndex) {
                gapAtChapterIndex = expectedChapterIndex;
            }
            continue;
        }

        if (ch.isAuthorNoteOnly) {
            skippedAuthorNoteChapterIds.push(ch.chapterId);
            if (gapAtChapterIndex === null && ch.chapterIndex === expectedChapterIndex) {
                expectedChapterIndex += 1;
            }
            continue;
        }

        discreteEligibleChapters.push(ch);

        if (gapAtChapterIndex === null) {
            if (ch.chapterIndex === expectedChapterIndex) {
                contiguousChapters.push(ch);
                expectedChapterIndex += 1;
            } else if (ch.chapterIndex > expectedChapterIndex) {
                gapAtChapterIndex = expectedChapterIndex;
            }
        }
    }

    const renderChapters = (list: readonly FetchedChapterPayload[]) => {
        const sections: string[] = [];
        const alignments: StoryParagraphAlignmentItem[] = [];
        let storyChapterNumber = 1;
        for (const ch of list) {
            const heading = normalizeStoryChapterHeading(ch.chapterIndex, ch.chapterTitle);
            const paraLines: string[] = [];
            for (const para of ch.paragraphs) {
                const text = (para.text ?? ch.bodyText.slice(para.charStart, para.charEnd)).replace(/\s*\n+\s*/gu, " ").trim();
                if (text === "") continue;
                paraLines.push(text);
                alignments.push({
                    chapterId: ch.chapterId,
                    chapterIndex: ch.chapterIndex,
                    storyChapterNumber,
                    contentSha256: ch.contentSha256,
                    paraIndex: para.paraIndex,
                    storyParagraphNumber: para.paraIndex + STORY_BLOCK_PARAGRAPH_OFFSET,
                    paraId: para.paraId,
                });
            }
            if (paraLines.length > 0) {
                sections.push(`${heading}\n\n${paraLines.join("\n\n")}`);
                storyChapterNumber += 1;
            }
        }
        return {
            text: sections.length > 0 ? `${sections.join("\n\n\n")}\n` : "",
            alignments,
        };
    };

    const contiguousRendered = renderChapters(contiguousChapters);
    const hasDiscreteTail = gapAtChapterIndex !== null && discreteEligibleChapters.length > contiguousChapters.length;
    const isContiguousFromStart = gapAtChapterIndex === null && contiguousChapters.length > 0;
    const discreteRendered = hasDiscreteTail ? renderChapters(discreteEligibleChapters) : null;

    return {
        storyBookId,
        storyParagraphOffset: STORY_BLOCK_PARAGRAPH_OFFSET,
        canAppendToStory: isContiguousFromStart,
        isContiguousFromStart,
        discretePreviewOnly: !isContiguousFromStart && discreteEligibleChapters.length > 0,
        gapAtChapterIndex,
        includedChapterIds: contiguousChapters.map((c) => c.chapterId),
        skippedAuthorNoteChapterIds,
        excludedChapterIds,
        contiguousIngestText: isContiguousFromStart ? contiguousRendered.text : "",
        discretePreviewText: discreteRendered?.text ?? (!isContiguousFromStart && contiguousRendered.text !== "" ? contiguousRendered.text : null),
        paragraphAlignments: contiguousRendered.alignments,
    };
}
