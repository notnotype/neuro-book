import type {ExportBookSummary, ExportFormatInfo, ExportVolumeOutline} from "nbook/plugins/export/shared/contracts";

export const LAB_EXPORT_BOOK: ExportBookSummary = {
    id: "xingxia",
    name: "xingxia",
    title: "星瑕",
    description: "天幕裂开一道细纹那年，少年守灯人在北境雪线捡到了失忆的观星者。",
    color: "#2f63a8",
    hasCover: true,
    totalChapters: 5,
    totalWords: 16_420,
};

export const LAB_EXPORT_BOOK_NO_COVER: ExportBookSummary = {
    ...LAB_EXPORT_BOOK,
    title: "北方以北（无封面草稿）",
    hasCover: false,
};

export const LAB_EXPORT_BOOK_EMPTY: ExportBookSummary = {
    ...LAB_EXPORT_BOOK,
    title: "尚未落笔的新书",
    totalChapters: 0,
    totalWords: 0,
};

export const LAB_EXPORT_VOLUMES: ReadonlyArray<ExportVolumeOutline> = [
    {
        key: "vol:0",
        title: "第一卷 起风于微末",
        chapters: [
            {id: "1", bookIndex: 1, title: "第一章 好哥哥真难当", words: 3_480, hasFile: true},
            {id: "2", bookIndex: 2, title: "第二章 碎星灯塔", words: 4_120, hasFile: true},
            {id: "3", bookIndex: 3, title: "第三章 雪线来客", words: 3_960, hasFile: true},
        ],
    },
    {
        key: "vol:1",
        title: "第二卷 远岸观潮",
        chapters: [
            {id: "4", bookIndex: 4, title: "第四章 旧历残页", words: 4_860, hasFile: true},
            {id: "5", bookIndex: 5, title: "第五章 待定章纲", words: 0, hasFile: false},
        ],
    },
];

export const LAB_EXPORT_FORMATS: ReadonlyArray<ExportFormatInfo> = [
    {
        id: "nbook.export.epub",
        title: {"zh-CN": "EPUB 3 电子书", "en-US": "EPUB 3 E-Book"},
        summary: {"zh-CN": "标准电子书归档，含目录、封面与阅读器排版", "en-US": "Standard EPUB 3 archive with TOC, cover and book typography"},
        extension: "epub",
        mime: "application/epub+zip",
        icon: "i-lucide-book-open",
        order: 10,
        options: [
            {key: "paragraphIndent", kind: "boolean", title: {"zh-CN": "正文首行缩进两格", "en-US": "First-line paragraph indent"}, default: true},
            {key: "includeCover", kind: "boolean", title: {"zh-CN": "包含作品封面", "en-US": "Include book cover"}, default: true, requires: "cover"},
            {key: "includeTitlePage", kind: "boolean", title: {"zh-CN": "包含书名与简介扉页", "en-US": "Include title and synopsis page"}, default: true},
            {key: "volumePages", kind: "boolean", title: {"zh-CN": "独立分卷扉页", "en-US": "Dedicated volume divider pages"}, default: true},
        ],
    },
    {
        id: "nbook.export.markdown",
        title: {"zh-CN": "Markdown", "en-US": "Markdown"},
        summary: {"zh-CN": "保留标题层级与段落结构，可单文件或分卷目录打包", "en-US": "Clean Markdown prose as a single file or structured ZIP folder"},
        extension: "md",
        mime: "text/markdown; charset=utf-8",
        icon: "i-lucide-file-code",
        order: 20,
        options: [
            {
                key: "packaging",
                kind: "choice",
                title: {"zh-CN": "打包方式", "en-US": "Packaging"},
                choices: [
                    {value: "single", title: {"zh-CN": "整本合并单文件（.md）", "en-US": "Single merged file (.md)"}},
                    {value: "split-zip", title: {"zh-CN": "按卷章目录打包（.zip，含 README 索引）", "en-US": "Split volume/chapter folders (.zip with README)"}},
                ],
                default: "single",
            },
            {
                key: "headerStyle",
                kind: "choice",
                title: {"zh-CN": "文件头部与目录", "en-US": "Header and table of contents"},
                choices: [
                    {value: "frontmatter-toc", title: {"zh-CN": "YAML Frontmatter + 章节目录", "en-US": "YAML Frontmatter + Table of Contents"}},
                    {value: "frontmatter", title: {"zh-CN": "仅 YAML Frontmatter", "en-US": "YAML Frontmatter only"}},
                    {value: "toc", title: {"zh-CN": "仅书名与章节目录", "en-US": "Title and Table of Contents only"}},
                    {value: "none", title: {"zh-CN": "仅章节正文", "en-US": "Chapters only"}},
                ],
                default: "frontmatter-toc",
                when: {key: "packaging", equals: "single"},
            },
        ],
    },
    {
        id: "nbook.export.txt",
        title: {"zh-CN": "纯文本 TXT", "en-US": "Plain Text (TXT)"},
        summary: {"zh-CN": "适配网文投稿与纯文本阅读器，支持全角缩进与分章打包", "en-US": "Plain UTF-8 prose optimized for web-novel submission and readers"},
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
                    {value: "split-zip", title: {"zh-CN": "按卷章拆分打包（.zip）", "en-US": "Split volume/chapter archive (.zip)"}},
                ],
                default: "single",
            },
            {key: "indent", kind: "boolean", title: {"zh-CN": "段首缩进两格全角空格", "en-US": "Indent paragraphs with two full-width spaces"}, default: true},
            {key: "blankLine", kind: "boolean", title: {"zh-CN": "段落之间保留空行", "en-US": "Blank line between paragraphs"}, default: true},
            {
                key: "headingFormat",
                kind: "choice",
                title: {"zh-CN": "卷章标题格式", "en-US": "Volume and chapter headings"},
                choices: [
                    {value: "numbered", title: {"zh-CN": "标准卷章序号（自动补齐第 N 卷/章）", "en-US": "Standard numbered headings"}},
                    {value: "plain", title: {"zh-CN": "原标题直出", "en-US": "Original titles as written"}},
                ],
                default: "numbered",
            },
            {key: "titlePage", kind: "boolean", title: {"zh-CN": "附书名、作者与简介扉页", "en-US": "Include book title, author and synopsis"}, default: true},
        ],
    },
];
