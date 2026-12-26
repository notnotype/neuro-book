/**
 * 内置导出格式：TXT 纯文本（`nbook.export.txt`，docs/specs/export/export.md 输出 7）。
 *
 * 面向本地阅读器（如开源阅读 Legado、掌阅）与网文平台投稿习惯：
 * - 支持单文件合并（`.txt`）与按卷/章拆分打包（`.zip`）；
 * - 开启全角双空格缩进（`\u3000\u3000`）时自动清除段落原有的前导空白，避免二次叠加成四个空格；
 * - 标准卷章序号模式下自动识别原题是否已带“第…卷/章”或 `Volume` / `Chapter` 前缀，绝不重复拼出“第1章 第一章”。
 */

import {sanitizeExportFileName, sanitizePathSegment} from "../../shared/contracts";
import type {
    ExportArtifact,
    ExportChapterData,
    ExportFormatDeclaration,
    ExportFormatImplementation,
    ExportGenerateContext,
} from "../../shared/contracts";
import {packZip} from "../zip";
import type {ZipEntryInput} from "../zip";

export const TXT_FORMAT_ID = "nbook.export.txt";

export const txtFormatDeclaration: ExportFormatDeclaration = {
    title: {"zh-CN": "TXT 纯文本", "en-US": "Plain Text (TXT)"},
    summary: {"zh-CN": "适配网文阅读器与投稿，支持段首全角缩进、卷章标与分章打包", "en-US": "Optimized for web-novel readers and submissions with full-width indent and split ZIP"},
    extension: "txt",
    mime: "text/plain; charset=utf-8",
    icon: "i-lucide-file-text",
    order: 30,
    options: [
        {
            key: "packaging",
            kind: "choice",
            title: {"zh-CN": "打包方式", "en-US": "Packaging"},
            choices: [
                {value: "single", title: {"zh-CN": "整本合并单文件（.txt）", "en-US": "Single merged file (.txt)"}},
                {value: "split-zip", title: {"zh-CN": "按卷章拆分打包（.zip）", "en-US": "Split by volume & chapter (.zip)"}},
            ],
            default: "single",
        },
        {
            key: "indent",
            kind: "boolean",
            title: {"zh-CN": "段首缩进两格全角空格", "en-US": "Indent paragraphs with two full-width spaces"},
            default: true,
        },
        {
            key: "blankLine",
            kind: "boolean",
            title: {"zh-CN": "段间保留空行", "en-US": "Blank line between paragraphs"},
            default: true,
        },
        {
            key: "headingFormat",
            kind: "choice",
            title: {"zh-CN": "卷章标题样式", "en-US": "Heading format"},
            choices: [
                {value: "numbered", title: {"zh-CN": "标准卷章序号（第一卷 / 第1章）", "en-US": "Numbered (Volume 1 / Chapter 1)"}},
                {value: "plain", title: {"zh-CN": "原标题直出", "en-US": "Raw titles"}},
            ],
            default: "numbered",
        },
        {
            key: "titlePage",
            kind: "boolean",
            title: {"zh-CN": "附书名、作者与简介扉页", "en-US": "Include title, author & synopsis"},
            default: true,
        },
    ],
};

const encoder = new TextEncoder();
const IDEOGRAPHIC_INDENT = "\u3000\u3000";
const LEADING_SPACES = /^[\s\u3000]+/u;

const ALREADY_VOLUME_PREFIX = /^(?:第[零〇一二三四五六七八九十百千万两\d]+\s*[卷部篇集幕]|volume\s+\d+\b|vol\.?\s*\d+\b|book\s+\d+\b)/iu;
const ALREADY_CHAPTER_PREFIX = /^(?:第[零〇一二三四五六七八九十百千万两\d]+\s*[章节回话篇幕集]|楔子|序章|序言|引子|尾声|番外|后记|chapter\s+\d+\b|prologue\b|epilogue\b)/iu;

function formatVolumeHeading(rawTitle: string, volNumber: number, numbered: boolean, locale: "zh-CN" | "en-US"): string {
    const trimmed = rawTitle.trim();
    if (!numbered || ALREADY_VOLUME_PREFIX.test(trimmed)) return trimmed;
    return locale === "en-US" ? `Volume ${String(volNumber)}: ${trimmed}` : `第${String(volNumber)}卷 ${trimmed}`;
}

function formatChapterHeading(rawTitle: string, chapterIndex: number, numbered: boolean, locale: "zh-CN" | "en-US"): string {
    const trimmed = rawTitle.trim();
    if (!numbered || ALREADY_CHAPTER_PREFIX.test(trimmed)) return trimmed;
    return locale === "en-US" ? `Chapter ${String(chapterIndex)}: ${trimmed}` : `第${String(chapterIndex)}章 ${trimmed}`;
}

function formatParagraphs(paragraphs: readonly string[], indent: boolean, blankLine: boolean): string {
    if (paragraphs.length === 0) return "";
    const separator = blankLine ? "\n\n" : "\n";
    return paragraphs
        .map((para) => {
            const clean = para.replace(LEADING_SPACES, "").trimEnd();
            if (clean === "") return "";
            return indent ? `${IDEOGRAPHIC_INDENT}${clean}` : clean;
        })
        .filter((line) => line !== "")
        .join(separator);
}

function buildTxtTitlePage(context: ExportGenerateContext, indent: boolean): string {
    const {book} = context;
    const lines: string[] = [
        book.locale === "en-US" ? book.title : `《${book.title}》`,
    ];
    if (book.author !== "") {
        lines.push(book.locale === "en-US" ? `Author: ${book.author}` : `作者：${book.author}`);
    }
    if (book.description.trim() !== "") {
        const synopsisLabel = book.locale === "en-US" ? "Synopsis:" : "作品简介：";
        lines.push("", synopsisLabel);
        for (const rawLine of book.description.split(/\r?\n/u)) {
            const clean = rawLine.replace(LEADING_SPACES, "").trim();
            if (clean !== "") {
                lines.push(indent ? `${IDEOGRAPHIC_INDENT}${clean}` : clean);
            }
        }
    }
    return lines.join("\n");
}

function generateSingleTxt(
    context: ExportGenerateContext,
    opts: {readonly indent: boolean; readonly blankLine: boolean; readonly numbered: boolean; readonly titlePage: boolean},
): ExportArtifact {
    const {book, volumes} = context;
    const chunks: string[] = [];

    if (opts.titlePage) {
        chunks.push(buildTxtTitlePage(context, opts.indent));
    }

    let volSeq = 0;
    for (const group of volumes) {
        context.signal.throwIfAborted();
        if (group.title !== null) {
            volSeq += 1;
            chunks.push(formatVolumeHeading(group.title, volSeq, opts.numbered, book.locale));
        }
        for (const chapter of group.chapters) {
            const heading = formatChapterHeading(chapter.title, chapter.index, opts.numbered, book.locale);
            const body = formatParagraphs(chapter.paragraphs, opts.indent, opts.blankLine);
            chunks.push(body === "" ? heading : `${heading}\n\n${body}`);
        }
    }

    const output = `${chunks.join("\n\n\n")}\n`;
    return {
        fileName: sanitizeExportFileName(`${book.title}.txt`, "txt"),
        mime: "text/plain; charset=utf-8",
        bytes: encoder.encode(output),
    };
}

function generateSplitTxtZip(
    context: ExportGenerateContext,
    opts: {readonly indent: boolean; readonly blankLine: boolean; readonly numbered: boolean; readonly titlePage: boolean},
): ExportArtifact {
    const {book, volumes} = context;
    const hasNamedVolumes = volumes.some((vol) => vol.title !== null);
    const entries: ZipEntryInput[] = [];
    const usedPaths = new Set<string>();

    if (opts.titlePage) {
        const infoFile = book.locale === "en-US" ? "00-book-info.txt" : "00-书籍信息.txt";
        usedPaths.add(infoFile);
        entries.push({path: infoFile, data: `${buildTxtTitlePage(context, opts.indent)}\n`});
    }

    let volSeq = 0;
    const writeChapterFile = (chapter: ExportChapterData, dirPrefix: string): void => {
        const chNum = String(chapter.index).padStart(3, "0");
        const heading = formatChapterHeading(chapter.title, chapter.index, opts.numbered, book.locale);
        const safeName = sanitizePathSegment(heading, `chapter-${chNum}`);
        let relPath = `${dirPrefix}${chNum}-${safeName}.txt`;
        let suffix = 2;
        while (usedPaths.has(relPath)) {
            relPath = `${dirPrefix}${chNum}-${safeName}-${String(suffix)}.txt`;
            suffix += 1;
        }
        usedPaths.add(relPath);

        const body = formatParagraphs(chapter.paragraphs, opts.indent, opts.blankLine);
        const text = body === "" ? `${heading}\n` : `${heading}\n\n${body}\n`;
        entries.push({path: relPath, data: text});
    };

    for (const group of volumes) {
        context.signal.throwIfAborted();
        let dirPrefix = "";
        if (hasNamedVolumes && group.title !== null) {
            volSeq += 1;
            const volHeading = formatVolumeHeading(group.title, volSeq, opts.numbered, book.locale);
            dirPrefix = `${String(volSeq).padStart(2, "0")}-${sanitizePathSegment(volHeading, `volume-${String(volSeq)}`)}/`;
        }
        for (const chapter of group.chapters) {
            writeChapterFile(chapter, dirPrefix);
        }
    }

    const mtime = Number.isNaN(new Date(book.exportedAt).getTime()) ? new Date("2026-01-01T00:00:00Z") : new Date(book.exportedAt);
    const bytes = packZip(entries, {mtime});
    return {
        fileName: sanitizeExportFileName(`${book.title}-txt.zip`, "zip"),
        mime: "application/zip",
        bytes,
    };
}

export function generateTxtExport(context: ExportGenerateContext): ExportArtifact {
    const packaging = context.options.packaging === "split-zip" ? "split-zip" : "single";
    const opts = {
        indent: context.options.indent !== false,
        blankLine: context.options.blankLine !== false,
        numbered: context.options.headingFormat !== "plain",
        titlePage: context.options.titlePage !== false,
    };
    return packaging === "split-zip" ? generateSplitTxtZip(context, opts) : generateSingleTxt(context, opts);
}

export const txtFormatImplementation: ExportFormatImplementation = {
    generate: generateTxtExport,
};
