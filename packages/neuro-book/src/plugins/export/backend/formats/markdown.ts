/**
 * 内置导出格式：Markdown（`nbook.export.markdown`，docs/specs/export/export.md 输出 6）。
 *
 * 支持两种交付结构：
 * - `single`：整本合并为单个 `.md` 文件，可选带 YAML Frontmatter 与目录，卷章标题层级清晰且章内原有标题自动下移防撞；
 * - `split-zip`：按卷/章分层生成 `.zip` 归档，根目录附 `README.md` 目录索引页与相对链接。
 */

import {sanitizeExportFileName, sanitizePathSegment} from "../../shared/contracts";
import type {
    ExportArtifact,
    ExportFormatDeclaration,
    ExportFormatImplementation,
    ExportGenerateContext,
} from "../../shared/contracts";
import {renderBlocksToMarkdown} from "../sanitize";
import {packZip} from "../zip";
import type {ZipEntryInput} from "../zip";

export const MARKDOWN_FORMAT_ID = "nbook.export.markdown";

export const markdownFormatDeclaration: ExportFormatDeclaration = {
    title: {"zh-CN": "Markdown 文稿", "en-US": "Markdown Manuscript"},
    summary: {"zh-CN": "保留清晰标题层级与段落结构，支持单文件合集或分章目录包", "en-US": "Clean heading hierarchy and prose formatting as a single file or structured ZIP"},
    extension: "md",
    mime: "text/markdown; charset=utf-8",
    icon: "i-lucide-file-code-2",
    order: 20,
    options: [
        {
            key: "packaging",
            kind: "choice",
            title: {"zh-CN": "打包方式", "en-US": "Packaging"},
            choices: [
                {value: "single", title: {"zh-CN": "单文件合并（.md）", "en-US": "Single merged file (.md)"}},
                {value: "split-zip", title: {"zh-CN": "按卷章目录打包（.zip）", "en-US": "Folder archive (.zip)"}},
            ],
            default: "single",
        },
        {
            key: "headerStyle",
            kind: "choice",
            title: {"zh-CN": "头部与目录", "en-US": "Header & TOC"},
            choices: [
                {value: "frontmatter-toc", title: {"zh-CN": "YAML Frontmatter + 目录", "en-US": "YAML Frontmatter + TOC"}},
                {value: "frontmatter", title: {"zh-CN": "仅 YAML Frontmatter", "en-US": "YAML Frontmatter only"}},
                {value: "toc", title: {"zh-CN": "仅书名与目录", "en-US": "Title & TOC only"}},
                {value: "none", title: {"zh-CN": "仅章节正文", "en-US": "Chapters only"}},
            ],
            default: "frontmatter-toc",
        },
    ],
};

const encoder = new TextEncoder();

function buildYamlFrontmatter(context: ExportGenerateContext): string {
    const {book, chapters} = context;
    const totalWords = chapters.reduce((sum, ch) => sum + ch.words, 0);
    // JSON.stringify 产出合法的 YAML 1.2 双引号标量，安全转义换行、引号、冒号与 `#`。
    const lines: string[] = [
        "---",
        `title: ${JSON.stringify(book.title)}`,
    ];
    if (book.author !== "") {
        lines.push(`author: ${JSON.stringify(book.author)}`);
    }
    if (book.description.trim() !== "") {
        lines.push(`description: ${JSON.stringify(book.description.trim())}`);
    }
    lines.push(`chapters: ${String(chapters.length)}`);
    lines.push(`words: ${String(totalWords)}`);
    lines.push(`exportedAt: ${JSON.stringify(book.exportedAt)}`);
    lines.push("---");
    return lines.join("\n");
}

function encodeMarkdownPathLink(relPath: string): string {
    return relPath.split("/").map((segment) => encodeURIComponent(segment)).join("/");
}

function generateSingleMarkdown(context: ExportGenerateContext, headerStyle: string): ExportArtifact {
    const {book, volumes} = context;
    const withFrontmatter = headerStyle === "frontmatter-toc" || headerStyle === "frontmatter";
    const withToc = headerStyle === "frontmatter-toc" || headerStyle === "toc";
    const hasNamedVolumes = volumes.some((vol) => vol.title !== null);
    const chapterHeadingPrefix = hasNamedVolumes ? "###" : "##";
    const innerHeadingShift = hasNamedVolumes ? 3 : 2;

    const sections: string[] = [];

    if (withFrontmatter) {
        sections.push(buildYamlFrontmatter(context));
    }

    if (withToc) {
        const headerLines: string[] = [`# ${book.title}`];
        if (book.author !== "") {
            const byLabel = book.locale === "en-US" ? "Author" : "作者";
            headerLines.push("", `${byLabel}：${book.author}`);
        }
        if (book.description.trim() !== "") {
            const quoted = book.description
                .trim()
                .split(/\r?\n/u)
                .map((line) => (line.trim() === "" ? ">" : `> ${line.trim()}`))
                .join("\n");
            headerLines.push("", quoted);
        }

        const tocTitle = book.locale === "en-US" ? "## Table of Contents" : "## 目录";
        const tocLines: string[] = ["", tocTitle, ""];
        for (const group of volumes) {
            if (group.title !== null) {
                tocLines.push(`- **${group.title}**`);
                for (const ch of group.chapters) {
                    tocLines.push(`  - [${ch.title}](#chapter-${String(ch.index)})`);
                }
            } else {
                for (const ch of group.chapters) {
                    tocLines.push(`- [${ch.title}](#chapter-${String(ch.index)})`);
                }
            }
        }
        sections.push([...headerLines, ...tocLines].join("\n"));
    }

    for (const group of volumes) {
        context.signal.throwIfAborted();
        if (group.title !== null) {
            sections.push(`## ${group.title}`);
        }
        for (const chapter of group.chapters) {
            const anchor = withToc ? `<a id="chapter-${String(chapter.index)}"></a>\n` : "";
            const body = renderBlocksToMarkdown(chapter.blocks, innerHeadingShift);
            sections.push(body === "" ? `${anchor}${chapterHeadingPrefix} ${chapter.title}` : `${anchor}${chapterHeadingPrefix} ${chapter.title}\n\n${body}`);
        }
    }

    const content = `${sections.join("\n\n")}\n`;
    return {
        fileName: sanitizeExportFileName(`${book.title}.md`, "md"),
        mime: "text/markdown; charset=utf-8",
        bytes: encoder.encode(content),
    };
}

function generateSplitMarkdownZip(context: ExportGenerateContext, headerStyle: string): ExportArtifact {
    const {book, volumes} = context;
    const withFrontmatter = headerStyle === "frontmatter-toc" || headerStyle === "frontmatter";
    const hasNamedVolumes = volumes.some((vol) => vol.title !== null);
    const entries: ZipEntryInput[] = [];
    const usedPaths = new Set<string>(["README.md"]);

    const readmeParts: string[] = [];
    if (withFrontmatter) {
        readmeParts.push(buildYamlFrontmatter(context));
    }
    readmeParts.push(`# ${book.title}`);
    if (book.author !== "") {
        const byLabel = book.locale === "en-US" ? "Author" : "作者";
        readmeParts.push(`${byLabel}：${book.author}`);
    }
    if (book.description.trim() !== "") {
        readmeParts.push(
            book.description
                .trim()
                .split(/\r?\n/u)
                .map((line) => (line.trim() === "" ? ">" : `> ${line.trim()}`))
                .join("\n"),
        );
    }

    const tocHeading = book.locale === "en-US" ? "## Table of Contents" : "## 目录";
    const tocLines: string[] = [tocHeading, ""];

    let volCounter = 0;
    for (const group of volumes) {
        context.signal.throwIfAborted();
        let dirPrefix = "";
        if (hasNamedVolumes && group.title !== null) {
            volCounter += 1;
            dirPrefix = `${String(volCounter).padStart(2, "0")}-${sanitizePathSegment(group.title, `volume-${String(volCounter)}`)}/`;
            tocLines.push(`### ${group.title}`, "");
        } else if (hasNamedVolumes && tocLines.at(-1) !== "") {
            tocLines.push("");
        }

        for (const chapter of group.chapters) {
            const chNum = String(chapter.index).padStart(3, "0");
            const safeTitle = sanitizePathSegment(chapter.title, `chapter-${chNum}`);
            let relPath = `${dirPrefix}${chNum}-${safeTitle}.md`;
            let suffix = 2;
            while (usedPaths.has(relPath)) {
                relPath = `${dirPrefix}${chNum}-${safeTitle}-${String(suffix)}.md`;
                suffix += 1;
            }
            usedPaths.add(relPath);

            const body = renderBlocksToMarkdown(chapter.blocks, 1);
            const chapterHeader = withFrontmatter
                ? `---\ntitle: ${JSON.stringify(chapter.title)}\norder: ${String(chapter.index)}\n---\n\n`
                : "";
            const chapterDoc = body === ""
                ? `${chapterHeader}# ${chapter.title}\n`
                : `${chapterHeader}# ${chapter.title}\n\n${body}\n`;

            entries.push({path: relPath, data: chapterDoc});
            tocLines.push(`- [${chapter.title}](./${encodeMarkdownPathLink(relPath)})`);
        }
        tocLines.push("");
    }

    readmeParts.push(tocLines.join("\n").trimEnd());
    const readmeContent = `${readmeParts.join("\n\n")}\n`;
    const mtime = Number.isNaN(new Date(book.exportedAt).getTime()) ? new Date("2026-01-01T00:00:00Z") : new Date(book.exportedAt);
    const bytes = packZip([{path: "README.md", data: readmeContent}, ...entries], {mtime});

    return {
        fileName: sanitizeExportFileName(`${book.title}-markdown.zip`, "zip"),
        mime: "application/zip",
        bytes,
    };
}

export function generateMarkdownExport(context: ExportGenerateContext): ExportArtifact {
    const packaging = context.options.packaging === "split-zip" ? "split-zip" : "single";
    const headerStyle = typeof context.options.headerStyle === "string" ? context.options.headerStyle : "frontmatter-toc";
    return packaging === "split-zip"
        ? generateSplitMarkdownZip(context, headerStyle)
        : generateSingleMarkdown(context, headerStyle);
}

export const markdownFormatImplementation: ExportFormatImplementation = {
    generate: generateMarkdownExport,
};
