/**
 * 小说站作者工作台“写作”视图原型（w00062 t05）的纯类型、常量与辅助函数。
 */
import type {DropdownMenuItemData, SelectOption} from "@notnotype/nb-ui/components";

export type ShellVariant = "r1" | "r2";
export type CatalogPreset = "minimal" | "many";
export type ToolbarMode = "fixed" | "floating";
export type SaveState = "saved" | "dirty" | "saving" | "error" | "conflict" | "unwritable";
export type ChapterKind = "body" | "extra" | "note";
export type ContentPreset = "rich" | "empty" | "near-limit" | "over-limit";
export type AlignOption = "left" | "center" | "right" | "justify";
export type CalloutKind = "NOTE" | "TIP" | "IMPORTANT" | "WARNING" | "CAUTION";
export type DemoOverlayState = "none" | "selection" | "slash" | "comment" | "callout" | "bilingual" | "align" | "ruby" | "link";

export interface StudioChapter {
    readonly id: string;
    readonly volumeTitle: string;
    title: string;
    kind: ChapterKind;
    status: "published" | "draft";
    hasUnpublishedChanges?: boolean;
    draftVersion: number;
    publishedWordCount: number;
    contentMd: string;
    authorNote: string;
    updatedLabel: string;
}

export interface StudioVolumeGroup {
    readonly title: string;
    readonly chapters: readonly StudioChapter[];
}

export interface PaletteSwatch {
    readonly id: string;
    readonly label: string;
    readonly value: string;
}

export interface SlashCommandItem {
    readonly id: string;
    readonly group: "basic" | "lists" | "blocks";
    readonly label: string;
    readonly iconClass: string;
    readonly hint: string;
    readonly keywords: readonly string[];
}

export interface ActiveDialectBlock {
    readonly kind: "callout" | "bilingual" | "align";
    readonly pos: number;
    readonly calloutType?: CalloutKind;
    readonly calloutTitle?: string;
    readonly bilingualText?: string;
    readonly alignValue?: AlignOption;
}

/** 站点服务端接受的方言子集（对齐 docs/adr/0066 与 sanitizer.ts）。 */
export const SITE_ALLOWED_DIALECTS = new Set<string>([
    "comment",
    "callout",
    "align",
    "bilingual",
    "ruby",
    "text-marks",
]);

/** 章节正文码点上限，与 nb-site-novels-contract 的 chapterContentMax 保持一致。 */
export const CHAPTER_CONTENT_MAX = 100_000;
export const NEAR_LIMIT_RATIO = 0.8;
export const NEAR_LIMIT_THRESHOLD = CHAPTER_CONTENT_MAX * NEAR_LIMIT_RATIO;
export const AUTHOR_NOTE_MAX = 2000;
export const WRITE_DEBOUNCE_MS = 150;
export const AUTOSAVE_DEBOUNCE_MS = 1500;
export const MOCK_SAVE_DURATION_MS = 420;
export const READONLY_REASON = "作品已下架，只读状态不可编辑";

export const CHAPTER_KIND_OPTIONS: SelectOption[] = [
    {value: "body", label: "正文"},
    {value: "extra", label: "番外"},
    {value: "note", label: "感言"},
];

export const CALLOUT_KIND_OPTIONS: SelectOption[] = [
    {value: "NOTE", label: "注记", tone: "info"},
    {value: "TIP", label: "提示", tone: "success"},
    {value: "IMPORTANT", label: "重要", tone: "accent"},
    {value: "WARNING", label: "提醒", tone: "warning"},
    {value: "CAUTION", label: "警示", tone: "danger"},
];

export const CALLOUT_KIND_LABELS: Readonly<Record<string, string>> = {
    NOTE: "注记",
    TIP: "提示",
    IMPORTANT: "重要",
    WARNING: "提醒",
    CAUTION: "警示",
};

export const ALIGN_ITEMS: ReadonlyArray<{readonly value: AlignOption; readonly label: string; readonly iconClass: string}> = [
    {value: "left", label: "左对齐", iconClass: "i-lucide-align-left"},
    {value: "center", label: "居中对齐", iconClass: "i-lucide-align-center"},
    {value: "right", label: "右对齐", iconClass: "i-lucide-align-right"},
    {value: "justify", label: "两端对齐", iconClass: "i-lucide-align-justify"},
];

export const HEADING_ITEMS: ReadonlyArray<{readonly id: string; readonly label: string; readonly shortLabel: string; readonly iconClass: string; readonly shortcut: string}> = [
    {id: "paragraph", label: "正文", shortLabel: "正文", iconClass: "i-lucide-pilcrow", shortcut: "Ctrl+Alt+0"},
    {id: "heading-1", label: "一级标题", shortLabel: "标题 1", iconClass: "i-lucide-heading-1", shortcut: "Ctrl+Alt+1"},
    {id: "heading-2", label: "二级标题", shortLabel: "标题 2", iconClass: "i-lucide-heading-2", shortcut: "Ctrl+Alt+2"},
    {id: "heading-3", label: "三级标题", shortLabel: "标题 3", iconClass: "i-lucide-heading-3", shortcut: "Ctrl+Alt+3"},
];

export const SLASH_GROUP_LABELS: Readonly<Record<SlashCommandItem["group"], string>> = {
    basic: "基础",
    lists: "列表",
    blocks: "版式与方言",
};

/** 候选 B 斜杠菜单项：仅暴露站点净化器支持的块，不含图片、HTML 嵌入与表情。 */
export const SLASH_COMMANDS: readonly SlashCommandItem[] = [
    {id: "paragraph", group: "basic", label: "正文", iconClass: "i-lucide-pilcrow", hint: "段落", keywords: ["p", "text", "zw", "duanluo", "zhengwen"]},
    {id: "heading-1", group: "basic", label: "一级标题", iconClass: "i-lucide-heading-1", hint: "#", keywords: ["h1", "bt", "biaoti", "heading"]},
    {id: "heading-2", group: "basic", label: "二级标题", iconClass: "i-lucide-heading-2", hint: "##", keywords: ["h2", "bt", "biaoti", "heading"]},
    {id: "heading-3", group: "basic", label: "三级标题", iconClass: "i-lucide-heading-3", hint: "###", keywords: ["h3", "bt", "biaoti", "heading"]},
    {id: "bullet-list", group: "lists", label: "无序列表", iconClass: "i-lucide-list", hint: "-", keywords: ["ul", "list", "wx", "liebiao"]},
    {id: "ordered-list", group: "lists", label: "有序列表", iconClass: "i-lucide-list-ordered", hint: "1.", keywords: ["ol", "list", "yx", "liebiao"]},
    {id: "task-list", group: "lists", label: "任务列表", iconClass: "i-lucide-list-todo", hint: "- [ ]", keywords: ["todo", "task", "rw", "renwu"]},
    {id: "quote", group: "blocks", label: "引用", iconClass: "i-lucide-quote", hint: ">", keywords: ["quote", "blockquote", "yy", "yinyong"]},
    {id: "callout", group: "blocks", label: "提示块", iconClass: "i-lucide-panel-top", hint: "", keywords: ["callout", "note", "tip", "ts", "tishi", "zhuji"]},
    {id: "bilingual", group: "blocks", label: "双语对照", iconClass: "i-lucide-languages", hint: "", keywords: ["bilingual", "translate", "sy", "shuangyu", "duizhao"]},
    {id: "align:center", group: "blocks", label: "居中对齐", iconClass: "i-lucide-align-center", hint: "", keywords: ["align", "center", "jz", "juzhong", "duiqi"]},
    {id: "align:right", group: "blocks", label: "右对齐", iconClass: "i-lucide-align-right", hint: "", keywords: ["align", "right", "ydq", "youduiqi", "duiqi"]},
    {id: "align:justify", group: "blocks", label: "两端对齐", iconClass: "i-lucide-align-justify", hint: "", keywords: ["align", "justify", "ld", "liangduan", "duiqi"]},
    {id: "align:left", group: "blocks", label: "左对齐", iconClass: "i-lucide-align-left", hint: "", keywords: ["align", "left", "zdq", "zuoduiqi", "duiqi"]},
    {id: "divider", group: "blocks", label: "分隔线", iconClass: "i-lucide-minus", hint: "---", keywords: ["hr", "divider", "line", "fgx", "fengexian"]},
    {id: "code-block", group: "blocks", label: "代码块", iconClass: "i-lucide-square-code", hint: "```", keywords: ["code", "pre", "dm", "daima"]},
];

export const WORK_OVERFLOW_ITEMS: DropdownMenuItemData[] = [
    {id: "preview", label: "预览本章", iconClass: "i-lucide-book-open"},
    {id: "toc", label: "目录总表", iconClass: "i-lucide-list-tree"},
    {id: "settings", label: "作品设置", iconClass: "i-lucide-settings"},
];

export function groupChaptersByVolume(chapters: readonly StudioChapter[]): StudioVolumeGroup[] {
    const groups: Array<{readonly title: string; readonly chapters: StudioChapter[]}> = [];
    const byTitle = new Map<string, {readonly title: string; readonly chapters: StudioChapter[]}>();
    for (const chapter of chapters) {
        let bucket = byTitle.get(chapter.volumeTitle);
        if (bucket === undefined) {
            bucket = {title: chapter.volumeTitle, chapters: []};
            byTitle.set(chapter.volumeTitle, bucket);
            groups.push(bucket);
        }
        bucket.chapters.push(chapter);
    }
    return groups;
}

export function filterSlashCommands(query: string): SlashCommandItem[] {
    const normalized = query.trim().toLowerCase();
    if (normalized === "") return [...SLASH_COMMANDS];
    return SLASH_COMMANDS.filter(
        (item) =>
            item.label.toLowerCase().includes(normalized) ||
            item.hint.toLowerCase().includes(normalized) ||
            item.keywords.some((kw) => kw.includes(normalized)),
    );
}

/** 按 Unicode 码点统计正文长度，与服务端 assertChapterContentLength 口径一致。 */
export function countCodePoints(text: string): number {
    let count = 0;
    for (const _ of text) count += 1;
    return count;
}

/** 站点发布净化器仅允许 http、https 与 mailto 协议，其余链接在发布时会被降级成纯文字。 */
export function isSiteAllowedHref(raw: string): boolean {
    const cleaned = raw.replace(/[\u0000-\u0020]+/gu, "");
    if (cleaned === "") return false;
    try {
        const parsed = new URL(cleaned);
        return parsed.protocol === "http:" || parsed.protocol === "https:" || parsed.protocol === "mailto:";
    } catch {
        return false;
    }
}

export function normalizeCalloutKind(raw: unknown): CalloutKind {
    const upper = String(raw ?? "NOTE").toUpperCase();
    if (upper === "TIP" || upper === "IMPORTANT" || upper === "WARNING" || upper === "CAUTION") return upper;
    return "NOTE";
}

export function normalizeAlignOption(raw: unknown): AlignOption {
    if (raw === "center" || raw === "right" || raw === "justify") return raw;
    return "left";
}

export function formatStamp(date: Date): string {
    const pad = (value: number): string => String(value).padStart(2, "0");
    return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
