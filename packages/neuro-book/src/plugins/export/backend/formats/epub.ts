/**
 * 内置导出格式：EPUB 3 电子书（`nbook.export.epub`，docs/specs/export/export.md 输出 5）。
 *
 * 严格遵循 EPUB 3.3（OCF 3.3 + Packages 3.3 + Navigation 3.3）并附带 EPUB 2 `toc.ncx` 兼容目录：
 * - `mimetype` 为 ZIP 首条目、Store 无压缩、本地头 0 字节扩展字段；
 * - 全部 XML / XHTML 文档剥离 XML 1.0 非法控制字符，对文本与属性执行严格 XML 实体转义（不使用 `&nbsp;` 等未声明命名实体），
 *   空标签按 XHTML 语法自闭合，确保任意 `<script>`、`&`、`<` 等特殊正文在阅读器中零报错打开。
 */

import {sanitizeExportFileName} from "../../shared/contracts";
import type {
    ExportArtifact,
    ExportChapterData,
    ExportContentBlock,
    ExportFormatDeclaration,
    ExportFormatImplementation,
    ExportGenerateContext,
    ExportInlineSpan,
} from "../../shared/contracts";
import {packZip} from "../zip";
import type {ZipEntryInput} from "../zip";

export const EPUB_FORMAT_ID = "nbook.export.epub";

export const epubFormatDeclaration: ExportFormatDeclaration = {
    title: {"zh-CN": "EPUB 电子书", "en-US": "EPUB E-book"},
    summary: {"zh-CN": "含目录、封面与纸墨排版", "en-US": "EPUB 3 with TOC & cover"},
    extension: "epub",
    mime: "application/epub+zip",
    icon: "i-lucide-book-marked",
    order: 10,
    options: [
        {
            key: "includeCover",
            kind: "boolean",
            title: {"zh-CN": "嵌入作品封面", "en-US": "Embed book cover"},
            default: true,
            requires: "cover",
        },
        {
            key: "includeTitlePage",
            kind: "boolean",
            title: {"zh-CN": "生成书名与简介扉页", "en-US": "Include title & synopsis page"},
            default: true,
        },
        {
            key: "volumePages",
            kind: "boolean",
            title: {"zh-CN": "生成独立分卷扉页", "en-US": "Separate volume divider pages"},
            default: true,
        },
        {
            key: "paragraphIndent",
            kind: "boolean",
            title: {"zh-CN": "正文首行缩进两格", "en-US": "First-line paragraph indent (2em)"},
            default: true,
        },
    ],
};

const INVALID_XML_CHARS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/gu;

export function stripInvalidXmlChars(text: string): string {
    return text.replace(INVALID_XML_CHARS, "");
}

export function escapeXml(text: string): string {
    return stripInvalidXmlChars(text)
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;")
        .replaceAll("'", "&#39;");
}

function epubModifiedTimestamp(iso: string): string {
    const parsed = new Date(iso);
    const valid = Number.isNaN(parsed.getTime()) ? new Date("2026-01-01T00:00:00Z") : parsed;
    return valid.toISOString().replace(/\.\d+Z$/u, "Z");
}

function xhtmlDocument(options: {
    readonly title: string;
    readonly lang: string;
    readonly styleHref: string;
    readonly bodyClass?: string;
    readonly epubType?: string;
    readonly body: string;
}): string {
    const lang = escapeXml(options.lang);
    const bodyAttrs = [
        options.bodyClass !== undefined ? ` class="${escapeXml(options.bodyClass)}"` : "",
        options.epubType !== undefined ? ` epub:type="${escapeXml(options.epubType)}"` : "",
    ].join("");
    return [
        `<?xml version="1.0" encoding="UTF-8"?>`,
        `<!DOCTYPE html>`,
        `<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="${lang}" lang="${lang}">`,
        `<head>`,
        `  <meta charset="UTF-8"/>`,
        `  <title>${escapeXml(options.title)}</title>`,
        `  <link rel="stylesheet" type="text/css" href="${escapeXml(options.styleHref)}"/>`,
        `</head>`,
        `<body${bodyAttrs}>`,
        options.body,
        `</body>`,
        `</html>`,
        ``,
    ].join("\n");
}

function renderInlinesXhtml(spans: readonly ExportInlineSpan[]): string {
    let out = "";
    for (const span of spans) {
        switch (span.kind) {
            case "text":
                out += escapeXml(span.text).replace(/\r?\n/gu, "<br/>");
                break;
            case "strong":
                out += `<strong>${renderInlinesXhtml(span.children)}</strong>`;
                break;
            case "em":
                out += `<em class="nb-emphasis">${renderInlinesXhtml(span.children)}</em>`;
                break;
            case "del":
                out += `<del>${renderInlinesXhtml(span.children)}</del>`;
                break;
            case "code":
                out += `<code>${escapeXml(span.text)}</code>`;
                break;
            case "br":
                out += `<br/>`;
                break;
            case "ruby": {
                const base = renderInlinesXhtml(span.base);
                out += span.ruby === "" ? `<ruby>${base}</ruby>` : `<ruby>${base}<rt>${escapeXml(span.ruby)}</rt></ruby>`;
                break;
            }
            case "mark": {
                const style = span.color !== null ? ` style="background-color: ${escapeXml(span.color)};"` : "";
                out += `<mark${style}>${renderInlinesXhtml(span.children)}</mark>`;
                break;
            }
            case "color":
                out += `<span style="color: ${escapeXml(span.color)};">${renderInlinesXhtml(span.children)}</span>`;
                break;
            case "sup":
                out += `<sup>${renderInlinesXhtml(span.children)}</sup>`;
                break;
            case "sub":
                out += `<sub>${renderInlinesXhtml(span.children)}</sub>`;
                break;
            case "link": {
                const inner = renderInlinesXhtml(span.children);
                out += span.href !== null ? `<a href="${escapeXml(span.href)}">${inner}</a>` : inner;
                break;
            }
            case "image":
                if (span.alt !== "") {
                    out += `<span class="image-caption">[${escapeXml(span.alt)}]</span>`;
                }
                break;
        }
    }
    return out;
}

function renderBlocksXhtml(blocks: readonly ExportContentBlock[]): string {
    const out: string[] = [];
    for (const block of blocks) {
        switch (block.kind) {
            case "paragraph": {
                const inner = renderInlinesXhtml(block.inlines);
                if (inner !== "") out.push(`    <p>${inner}</p>`);
                break;
            }
            case "heading": {
                const tag = `h${String(Math.min(6, Math.max(2, block.level + 1)))}`;
                out.push(`    <${tag} class="section-heading">${renderInlinesXhtml(block.inlines)}</${tag}>`);
                break;
            }
            case "blockquote": {
                const inner = renderBlocksXhtml(block.blocks);
                if (inner !== "") out.push(`    <blockquote class="book-quote">\n${inner}\n    </blockquote>`);
                break;
            }
            case "callout": {
                const titleHtml = block.title.trim() !== ""
                    ? `      <p class="callout-title no-indent"><strong>${escapeXml(block.title.trim())}</strong></p>\n`
                    : "";
                const inner = renderBlocksXhtml(block.blocks);
                out.push(`    <aside class="book-callout" data-kind="${escapeXml(block.calloutType)}">\n${titleHtml}${inner}\n    </aside>`);
                break;
            }
            case "list": {
                const tag = block.ordered ? "ol" : "ul";
                const items = block.items.map((itemBlocks) => `      <li>\n${renderBlocksXhtml(itemBlocks)}\n      </li>`).join("\n");
                out.push(`    <${tag}>\n${items}\n    </${tag}>`);
                break;
            }
            case "code": {
                const cls = block.lang !== null ? ` class="language-${escapeXml(block.lang)}"` : "";
                out.push(`    <pre class="code-block"><code${cls}>${escapeXml(block.code)}</code></pre>`);
                break;
            }
            case "table": {
                const ths = block.header.map((cell) => `<th>${renderInlinesXhtml(cell)}</th>`).join("");
                const trs = block.rows.map((row) => `        <tr>${row.map((cell) => `<td>${renderInlinesXhtml(cell)}</td>`).join("")}</tr>`).join("\n");
                out.push([
                    `    <table class="book-table">`,
                    `      <thead><tr>${ths}</tr></thead>`,
                    `      <tbody>`,
                    trs,
                    `      </tbody>`,
                    `    </table>`,
                ].join("\n"));
                break;
            }
            case "hr":
                out.push(`    <hr class="scene-break"/>`);
                break;
            case "align": {
                const inner = renderBlocksXhtml(block.blocks);
                if (inner !== "") out.push(`    <div class="align-${block.align}">\n${inner}\n    </div>`);
                break;
            }
            case "bilingual": {
                const trans = block.translation.trim() !== ""
                    ? `      <p class="bilingual-translation no-indent">${escapeXml(block.translation.trim())}</p>\n`
                    : "";
                const inner = renderBlocksXhtml(block.blocks);
                out.push(`    <div class="bilingual-block">\n${trans}${inner}\n    </div>`);
                break;
            }
        }
    }
    return out.join("\n");
}

function buildBookCss(paragraphIndent: boolean): string {
    return [
        `@charset "UTF-8";`,
        `body {`,
        `  margin: 0;`,
        `  padding: 4% 5%;`,
        `  font-family: "Songti SC", "STSong", "Source Han Serif SC", "Noto Serif CJK SC", Georgia, serif;`,
        `  line-height: 1.85;`,
        `  color: #1c1b18;`,
        `  text-align: justify;`,
        `  overflow-wrap: break-word;`,
        `}`,
        `h1, h2, h3, h4, h5, h6 {`,
        `  font-family: "Songti SC", "STSong", "Source Han Serif SC", "Noto Serif CJK SC", Georgia, serif;`,
        `  line-height: 1.35;`,
        `  text-align: left;`,
        `  text-indent: 0;`,
        `  page-break-after: avoid;`,
        `}`,
        `.chapter-header {`,
        `  margin: 1.6em 0 2em;`,
        `  padding-bottom: 0.8em;`,
        `  border-bottom: 1px solid #d8d3c8;`,
        `}`,
        `.chapter-volume-kicker {`,
        `  margin: 0 0 0.4em;`,
        `  font-size: 0.82em;`,
        `  color: #6f6a60;`,
        `  text-indent: 0;`,
        `}`,
        `.chapter-title {`,
        `  margin: 0;`,
        `  font-size: 1.45em;`,
        `  font-weight: 700;`,
        `}`,
        `p {`,
        `  margin: ${paragraphIndent ? "0 0 0.75em" : "0 0 1em"};`,
        `  text-indent: ${paragraphIndent ? "2em" : "0"};`,
        `}`,
        `p.no-indent, blockquote p, aside p, li p, td p, th p {`,
        `  text-indent: 0;`,
        `}`,
        `.nb-emphasis {`,
        `  font-style: normal;`,
        `  font-family: "Kaiti SC", "STKaiti", "KaiTi", "Noto Serif CJK SC", serif;`,
        `}`,
        `.cover-page {`,
        `  text-align: center;`,
        `  padding: 0;`,
        `  margin: 0;`,
        `}`,
        `.cover-figure {`,
        `  margin: 0;`,
        `  padding: 0;`,
        `  text-align: center;`,
        `}`,
        `.cover-figure img {`,
        `  max-width: 100%;`,
        `  max-height: 95vh;`,
        `  object-fit: contain;`,
        `}`,
        `.title-page {`,
        `  margin-top: 14%;`,
        `  text-align: center;`,
        `}`,
        `.book-main-title {`,
        `  margin: 0 0 0.5em;`,
        `  font-size: 2em;`,
        `  text-align: center;`,
        `}`,
        `.book-author {`,
        `  margin: 0 0 2em;`,
        `  font-size: 1em;`,
        `  color: #57534a;`,
        `  text-align: center;`,
        `  text-indent: 0;`,
        `}`,
        `.book-synopsis {`,
        `  margin: 2em auto 0;`,
        `  padding-top: 1.4em;`,
        `  max-width: 34em;`,
        `  border-top: 1px solid #d8d3c8;`,
        `  text-align: left;`,
        `  color: #3d3a34;`,
        `}`,
        `.volume-page {`,
        `  margin-top: 28%;`,
        `  text-align: center;`,
        `}`,
        `.volume-title {`,
        `  margin: 0;`,
        `  font-size: 1.65em;`,
        `  text-align: center;`,
        `}`,
        `.book-quote, .book-callout {`,
        `  margin: 1.2em 0;`,
        `  padding: 0.75em 1em;`,
        `  border: 1px solid #dedad0;`,
        `  border-radius: 6px;`,
        `  background-color: #f7f5f0;`,
        `  color: #1c1b18;`,
        `}`,
        `.callout-title {`,
        `  margin: 0 0 0.4em;`,
        `}`,
        `.code-block {`,
        `  margin: 1em 0;`,
        `  padding: 0.8em 1em;`,
        `  overflow-x: auto;`,
        `  border: 1px solid #dedad0;`,
        `  border-radius: 4px;`,
        `  background-color: #f6f5f2;`,
        `  color: #1c1b18;`,
        `  font-family: "SFMono-Regular", Consolas, "Liberation Mono", Menlo, monospace;`,
        `  font-size: 0.88em;`,
        `  line-height: 1.55;`,
        `  white-space: pre-wrap;`,
        `}`,
        `.book-table {`,
        `  width: 100%;`,
        `  margin: 1em 0;`,
        `  border-collapse: collapse;`,
        `  font-size: 0.92em;`,
        `}`,
        `.book-table th, .book-table td {`,
        `  padding: 0.45em 0.65em;`,
        `  border: 1px solid #d5d0c5;`,
        `  text-align: left;`,
        `}`,
        `.scene-break {`,
        `  width: 32%;`,
        `  margin: 1.8em auto;`,
        `  border: 0;`,
        `  border-top: 1px solid #ccc6ba;`,
        `}`,
        `.align-center p { text-align: center; text-indent: 0; }`,
        `.align-right p { text-align: right; text-indent: 0; }`,
        `.align-justify p { text-align: justify; }`,
        `.bilingual-translation { font-size: 0.9em; color: #666157; margin-bottom: 0.25em; }`,
        `nav#toc ol { list-style: none; padding-left: 1.1em; }`,
        `nav#toc > ol { padding-left: 0; }`,
        `nav#toc li { margin: 0.45em 0; }`,
        `nav#toc a { color: inherit; text-decoration: none; }`,
        ``,
    ].join("\n");
}

interface ManifestItem {
    readonly id: string;
    readonly href: string;
    readonly mediaType: string;
    readonly properties?: string;
}

interface TocChapterItem {
    readonly id: string;
    readonly title: string;
    readonly href: string;
}

interface TocVolumeGroup {
    readonly title: string | null;
    readonly volumeHref: string | null;
    readonly chapters: readonly TocChapterItem[];
}

export function generateEpubArchive(context: ExportGenerateContext): ExportArtifact {
    const {book, volumes, options} = context;
    const paragraphIndent = options.paragraphIndent !== false;
    const includeCover = options.includeCover !== false && book.cover !== null;
    const includeTitlePage = options.includeTitlePage !== false;
    const hasNamedVolumes = volumes.some((vol) => vol.title !== null);
    const volumePages = options.volumePages !== false && hasNamedVolumes;

    const lang = book.locale;
    const tocLabel = lang === "en-US" ? "Table of Contents" : "目录";
    const coverLabel = lang === "en-US" ? "Cover" : "封面";
    const titlePageLabel = lang === "en-US" ? "Title Page" : "扉页";

    const entries: ZipEntryInput[] = [
        // OCF 3.3 硬性规则：mimetype 必须为第 1 个条目且采用 Store 无压缩。
        {path: "mimetype", data: "application/epub+zip", compression: "store"},
        {
            path: "META-INF/container.xml",
            data: [
                `<?xml version="1.0" encoding="UTF-8"?>`,
                `<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">`,
                `  <rootfiles>`,
                `    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>`,
                `  </rootfiles>`,
                `</container>`,
                ``,
            ].join("\n"),
        },
        {
            path: "OEBPS/styles/book.css",
            data: buildBookCss(paragraphIndent),
        },
    ];

    const manifest: ManifestItem[] = [
        {id: "style-book", href: "styles/book.css", mediaType: "text/css"},
        {id: "nav", href: "nav.xhtml", mediaType: "application/xhtml+xml", properties: "nav"},
        {id: "ncx", href: "toc.ncx", mediaType: "application/x-dtbncx+xml"},
    ];
    const spineIds: string[] = [];

    if (includeCover && book.cover !== null) {
        const imageHref = `images/cover.${book.cover.extension}`;
        entries.push({path: `OEBPS/${imageHref}`, data: book.cover.bytes, compression: "store"});
        manifest.push({id: "cover-image", href: imageHref, mediaType: book.cover.mediaType, properties: "cover-image"});

        const coverXhtml = xhtmlDocument({
            title: coverLabel,
            lang,
            styleHref: "../styles/book.css",
            bodyClass: "cover-page",
            epubType: "cover",
            body: `  <figure class="cover-figure"><img src="../${escapeXml(imageHref)}" alt="${escapeXml(book.title)}"/></figure>`,
        });
        entries.push({path: "OEBPS/text/cover.xhtml", data: coverXhtml});
        manifest.push({id: "page-cover", href: "text/cover.xhtml", mediaType: "application/xhtml+xml"});
        spineIds.push("page-cover");
    }

    if (includeTitlePage) {
        const descParagraphs = book.description
            .split(/\r?\n/u)
            .map((line) => line.trim())
            .filter((line) => line !== "")
            .map((line) => `      <p class="no-indent">${escapeXml(line)}</p>`)
            .join("\n");
        const authorLine = book.author !== ""
            ? `    <p class="book-author">${escapeXml(book.author)}</p>\n`
            : "";
        const synopsisBlock = descParagraphs !== ""
            ? `    <div class="book-synopsis">\n${descParagraphs}\n    </div>\n`
            : "";
        const titlePageXhtml = xhtmlDocument({
            title: book.title,
            lang,
            styleHref: "../styles/book.css",
            epubType: "frontmatter",
            body: [
                `  <section class="title-page" epub:type="titlepage">`,
                `    <h1 class="book-main-title">${escapeXml(book.title)}</h1>`,
                authorLine + synopsisBlock + `  </section>`,
            ].join("\n"),
        });
        entries.push({path: "OEBPS/text/titlepage.xhtml", data: titlePageXhtml});
        manifest.push({id: "page-title", href: "text/titlepage.xhtml", mediaType: "application/xhtml+xml"});
        spineIds.push("page-title");
    }

    const tocGroups: TocVolumeGroup[] = [];
    let volSeq = 0;

    const renderChapterEntry = (chapter: ExportChapterData, volumeTitle: string | null): TocChapterItem => {
        const chSlug = String(chapter.index).padStart(4, "0");
        const itemId = `ch-${chSlug}`;
        const href = `text/ch-${chSlug}.xhtml`;
        const kicker = volumeTitle !== null && !volumePages
            ? `      <p class="chapter-volume-kicker">${escapeXml(volumeTitle)}</p>\n`
            : "";
        const renderedBody = renderBlocksXhtml(chapter.blocks);
        const chapterXhtml = xhtmlDocument({
            title: chapter.title,
            lang,
            styleHref: "../styles/book.css",
            epubType: "bodymatter",
            body: [
                `  <article epub:type="chapter">`,
                `    <header class="chapter-header">`,
                kicker + `      <h1 class="chapter-title">${escapeXml(chapter.title)}</h1>`,
                `    </header>`,
                renderedBody,
                `  </article>`,
            ].filter((part) => part !== "").join("\n"),
        });
        entries.push({path: `OEBPS/${href}`, data: chapterXhtml});
        manifest.push({id: itemId, href, mediaType: "application/xhtml+xml"});
        spineIds.push(itemId);
        return {id: itemId, title: chapter.title, href};
    };

    for (const group of volumes) {
        context.signal.throwIfAborted();
        let volumeHref: string | null = null;
        if (group.title !== null && volumePages) {
            volSeq += 1;
            const volSlug = String(volSeq).padStart(2, "0");
            const volId = `vol-${volSlug}`;
            volumeHref = `text/vol-${volSlug}.xhtml`;
            const volXhtml = xhtmlDocument({
                title: group.title,
                lang,
                styleHref: "../styles/book.css",
                epubType: "bodymatter",
                body: [
                    `  <section class="volume-page" epub:type="part">`,
                    `    <h1 class="volume-title">${escapeXml(group.title)}</h1>`,
                    `  </section>`,
                ].join("\n"),
            });
            entries.push({path: `OEBPS/${volumeHref}`, data: volXhtml});
            manifest.push({id: volId, href: volumeHref, mediaType: "application/xhtml+xml"});
            spineIds.push(volId);
        }

        const chapterItems = group.chapters.map((chapter) => renderChapterEntry(chapter, group.title));
        tocGroups.push({
            title: group.title,
            volumeHref,
            chapters: chapterItems,
        });
    }

    // EPUB 3 Navigation Document (`OEBPS/nav.xhtml`)
    const navListItems: string[] = [];
    if (includeTitlePage) {
        navListItems.push(`      <li><a href="text/titlepage.xhtml">${escapeXml(titlePageLabel)}</a></li>`);
    }
    for (const group of tocGroups) {
        if (group.title === null) {
            for (const ch of group.chapters) {
                navListItems.push(`      <li><a href="${escapeXml(ch.href)}">${escapeXml(ch.title)}</a></li>`);
            }
        } else {
            const headHtml = group.volumeHref !== null
                ? `<a href="${escapeXml(group.volumeHref)}">${escapeXml(group.title)}</a>`
                : `<span>${escapeXml(group.title)}</span>`;
            const subItems = group.chapters
                .map((ch) => `          <li><a href="${escapeXml(ch.href)}">${escapeXml(ch.title)}</a></li>`)
                .join("\n");
            navListItems.push([
                `      <li>`,
                `        ${headHtml}`,
                `        <ol>`,
                subItems,
                `        </ol>`,
                `      </li>`,
            ].join("\n"));
        }
    }

    const navXhtml = xhtmlDocument({
        title: tocLabel,
        lang,
        styleHref: "styles/book.css",
        body: [
            `  <nav epub:type="toc" id="toc">`,
            `    <h1>${escapeXml(tocLabel)}</h1>`,
            `    <ol>`,
            navListItems.join("\n"),
            `    </ol>`,
            `  </nav>`,
        ].join("\n"),
    });
    entries.push({path: "OEBPS/nav.xhtml", data: navXhtml});

    // EPUB 2 兼容目录 (`OEBPS/toc.ncx`)
    const pubUid = `urn:uuid:${book.id}`;
    let playOrder = 0;
    const nextPlayOrder = (): string => {
        playOrder += 1;
        return String(playOrder);
    };
    const ncxPoints: string[] = [];
    if (includeTitlePage) {
        ncxPoints.push([
            `    <navPoint id="navpoint-title" playOrder="${nextPlayOrder()}">`,
            `      <navLabel><text>${escapeXml(titlePageLabel)}</text></navLabel>`,
            `      <content src="text/titlepage.xhtml"/>`,
            `    </navPoint>`,
        ].join("\n"));
    }
    let ncxVolIdx = 0;
    for (const group of tocGroups) {
        if (group.title === null) {
            for (const ch of group.chapters) {
                ncxPoints.push([
                    `    <navPoint id="navpoint-${escapeXml(ch.id)}" playOrder="${nextPlayOrder()}">`,
                    `      <navLabel><text>${escapeXml(ch.title)}</text></navLabel>`,
                    `      <content src="${escapeXml(ch.href)}"/>`,
                    `    </navPoint>`,
                ].join("\n"));
            }
        } else {
            ncxVolIdx += 1;
            const volTarget = group.volumeHref ?? group.chapters[0]?.href ?? "nav.xhtml";
            const volOrder = nextPlayOrder();
            const sharesFirstChapterTarget = group.volumeHref === null && group.chapters.length > 0;
            const childPoints = group.chapters.map((ch, chIdx) => {
                // 无独立分卷扉页时，分卷节点与该卷首章指向同一 XHTML 目标，按 NCX 规范复用同一 playOrder。
                const chOrder = sharesFirstChapterTarget && chIdx === 0 ? volOrder : nextPlayOrder();
                return [
                    `      <navPoint id="navpoint-${escapeXml(ch.id)}" playOrder="${chOrder}">`,
                    `        <navLabel><text>${escapeXml(ch.title)}</text></navLabel>`,
                    `        <content src="${escapeXml(ch.href)}"/>`,
                    `      </navPoint>`,
                ].join("\n");
            }).join("\n");
            ncxPoints.push([
                `    <navPoint id="navpoint-vol-${String(ncxVolIdx)}" playOrder="${volOrder}">`,
                `      <navLabel><text>${escapeXml(group.title)}</text></navLabel>`,
                `      <content src="${escapeXml(volTarget)}"/>`,
                childPoints,
                `    </navPoint>`,
            ].join("\n"));
        }
    }

    const ncxDepth = hasNamedVolumes ? "2" : "1";
    const tocNcx = [
        `<?xml version="1.0" encoding="UTF-8"?>`,
        `<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">`,
        `  <head>`,
        `    <meta name="dtb:uid" content="${escapeXml(pubUid)}"/>`,
        `    <meta name="dtb:depth" content="${ncxDepth}"/>`,
        `    <meta name="dtb:totalPageCount" content="0"/>`,
        `    <meta name="dtb:maxPageNumber" content="0"/>`,
        `  </head>`,
        `  <docTitle><text>${escapeXml(book.title)}</text></docTitle>`,
        ...(book.author !== "" ? [`  <docAuthor><text>${escapeXml(book.author)}</text></docAuthor>`] : []),
        `  <navMap>`,
        ncxPoints.join("\n"),
        `  </navMap>`,
        `</ncx>`,
        ``,
    ].join("\n");
    entries.push({path: "OEBPS/toc.ncx", data: tocNcx});

    // EPUB 3 Package Document (`OEBPS/content.opf`)
    const manifestLines = manifest.map((item) => {
        const propsAttr = item.properties !== undefined ? ` properties="${escapeXml(item.properties)}"` : "";
        return `    <item id="${escapeXml(item.id)}" href="${escapeXml(item.href)}" media-type="${escapeXml(item.mediaType)}"${propsAttr}/>`;
    }).join("\n");
    const spineLines = spineIds.map((id) => `    <itemref idref="${escapeXml(id)}"/>`).join("\n");

    const contentOpf = [
        `<?xml version="1.0" encoding="UTF-8"?>`,
        `<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="pub-id" xml:lang="${escapeXml(lang)}">`,
        `  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">`,
        `    <dc:identifier id="pub-id">${escapeXml(pubUid)}</dc:identifier>`,
        `    <dc:title>${escapeXml(book.title)}</dc:title>`,
        `    <dc:language>${escapeXml(lang)}</dc:language>`,
        ...(book.author !== "" ? [`    <dc:creator>${escapeXml(book.author)}</dc:creator>`] : []),
        ...(book.description.trim() !== "" ? [`    <dc:description>${escapeXml(book.description.trim())}</dc:description>`] : []),
        `    <meta property="dcterms:modified">${epubModifiedTimestamp(book.exportedAt)}</meta>`,
        ...(includeCover ? [`    <meta name="cover" content="cover-image"/>`] : []),
        `  </metadata>`,
        `  <manifest>`,
        manifestLines,
        `  </manifest>`,
        `  <spine toc="ncx">`,
        spineLines,
        `  </spine>`,
        `</package>`,
        ``,
    ].join("\n");
    entries.push({path: "OEBPS/content.opf", data: contentOpf});

    const mtime = new Date(epubModifiedTimestamp(book.exportedAt));
    const bytes = packZip(entries, {mtime});

    return {
        fileName: sanitizeExportFileName(`${book.title}.epub`, "epub"),
        mime: "application/epub+zip",
        bytes,
    };
}

export const epubFormatImplementation: ExportFormatImplementation = {
    generate: generateEpubArchive,
};
