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

/** 完成态样本：短书，产物体积与完成提示里的 10.0 KB 相称。 */
export const LAB_EXPORT_BOOK_COMPLETED: ExportBookSummary = {
    ...LAB_EXPORT_BOOK,
    totalChapters: 6,
    totalWords: 440,
};

export const LAB_EXPORT_VOLUMES_COMPLETED: ReadonlyArray<ExportVolumeOutline> = [
    {
        key: "root",
        title: null,
        chapters: [{id: "1", bookIndex: 1, title: "序幕 裂天之夜", words: 70, hasFile: true}],
    },
    {
        key: "vol:0",
        title: "第一卷 起风破晓",
        chapters: [
            {id: "2", bookIndex: 2, title: "第一章 灰烬铜灯", words: 93, hasFile: true},
            {id: "3", bookIndex: 3, title: "第二章 观星台残历", words: 75, hasFile: true},
            {id: "4", bookIndex: 4, title: "第三章 北境雪线", words: 69, hasFile: true},
        ],
    },
    {
        key: "vol:1",
        title: "第二卷 远岸潮声",
        chapters: [
            {id: "5", bookIndex: 5, title: "第四章 碎星灯塔", words: 73, hasFile: true},
            {id: "6", bookIndex: 6, title: "第五章 旧港归帆", words: 60, hasFile: true},
        ],
    },
];

export const LAB_EXPORT_FORMATS: ReadonlyArray<ExportFormatInfo> = [
    {
        id: "nbook.export.epub",
        title: {"zh-CN": "EPUB 电子书", "en-US": "EPUB E-book"},
        summary: {"zh-CN": "含目录、封面与纸墨排版", "en-US": "EPUB 3 with TOC & cover"},
        extension: "epub",
        mime: "application/epub+zip",
        icon: "i-lucide-book-marked",
        order: 10,
        options: [
            {key: "paragraphIndent", kind: "boolean", title: {"zh-CN": "正文首行缩进两格", "en-US": "First-line paragraph indent (2em)"}, default: true},
            {key: "includeCover", kind: "boolean", title: {"zh-CN": "嵌入作品封面", "en-US": "Embed book cover"}, default: true, requires: "cover"},
            {key: "includeTitlePage", kind: "boolean", title: {"zh-CN": "生成书名与简介扉页", "en-US": "Include title & synopsis page"}, default: true},
            {key: "volumePages", kind: "boolean", title: {"zh-CN": "生成独立分卷扉页", "en-US": "Separate volume divider pages"}, default: true},
        ],
    },
    {
        id: "nbook.export.markdown",
        title: {"zh-CN": "Markdown 文稿", "en-US": "Markdown Manuscript"},
        summary: {"zh-CN": "单文件合集或分章目录包", "en-US": "Single file or chapter ZIP"},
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
                when: {key: "packaging", equals: "single"},
            },
        ],
    },
    {
        id: "nbook.export.txt",
        title: {"zh-CN": "TXT 纯文本", "en-US": "Plain Text (TXT)"},
        summary: {"zh-CN": "全角缩进、卷章标与分章包", "en-US": "Web-novel indent & split ZIP"},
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
            {key: "indent", kind: "boolean", title: {"zh-CN": "段首缩进两格全角空格", "en-US": "Indent paragraphs with two full-width spaces"}, default: true},
            {key: "blankLine", kind: "boolean", title: {"zh-CN": "段间保留空行", "en-US": "Blank line between paragraphs"}, default: true},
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
            {key: "titlePage", kind: "boolean", title: {"zh-CN": "附书名、作者与简介扉页", "en-US": "Include title, author & synopsis"}, default: true},
        ],
    },
];

export const LAB_EXPORT_EXTENDED_FORMATS: ReadonlyArray<ExportFormatInfo> = [
    ...LAB_EXPORT_FORMATS,
    {
        id: "acme.print.pdf",
        title: {"zh-CN": "PDF 排印稿", "en-US": "PDF Typeset"},
        summary: {"zh-CN": "书本开本、页眉与装订留白", "en-US": "Book trim size & running headers"},
        extension: "pdf",
        mime: "application/pdf",
        icon: "i-lucide-printer",
        order: 40,
        options: [
            {
                key: "paperSize",
                kind: "choice",
                title: {"zh-CN": "版面开本", "en-US": "Trim size"},
                choices: [
                    {value: "a5", title: {"zh-CN": "A5 书本", "en-US": "A5 Book"}},
                    {value: "a4", title: {"zh-CN": "A4 审校", "en-US": "A4 Proof"}},
                ],
                default: "a5",
            },
            {key: "runningHeader", kind: "boolean", title: {"zh-CN": "页眉与页码", "en-US": "Running header & page numbers"}, default: true},
            {key: "bindingMargin", kind: "boolean", title: {"zh-CN": "装订内侧留白", "en-US": "Gutter binding margin"}, default: true},
        ],
    },
    {
        id: "acme.office.docx",
        title: {"zh-CN": "DOCX 审稿稿", "en-US": "DOCX Manuscript"},
        summary: {"zh-CN": "Word 审校版式与分章分页", "en-US": "Publisher review layout"},
        extension: "docx",
        mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        icon: "i-lucide-file-type",
        order: 50,
        options: [
            {key: "lineSpacing", kind: "boolean", title: {"zh-CN": "1.5 倍审校行距", "en-US": "1.5x review line spacing"}, default: true},
            {key: "pageBreak", kind: "boolean", title: {"zh-CN": "每章自动换页", "en-US": "Page break before each chapter"}, default: true},
        ],
    },
    {
        id: "acme.web.html",
        title: {"zh-CN": "HTML 单页版", "en-US": "HTML Offline Book"},
        summary: {"zh-CN": "内嵌纸墨样式的离线阅读页", "en-US": "Self-contained offline HTML book"},
        extension: "html",
        mime: "text/html; charset=utf-8",
        icon: "i-lucide-globe",
        order: 60,
        options: [
            {key: "embedPaperStyle", kind: "boolean", title: {"zh-CN": "内嵌宣纸与纸墨样式", "en-US": "Embed warm paper stylesheet"}, default: true},
            {key: "sidebarToc", kind: "boolean", title: {"zh-CN": "悬浮目录导航", "en-US": "Floating TOC sidebar"}, default: true},
        ],
    },
];
