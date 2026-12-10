/**
 * 写作台工具条与浮层的纯类型、条目表与小函数（行为合同：`docs/specs/site/novels.md` 输出 26b）。
 *
 * 条目只存文案键与图标，不存中文：模块顶层拿不到翻译端口，显示文字由组件按键 `t()`。
 */

import type {NovelsTextKey} from "../../text";

export type AlignOption = "left" | "center" | "right" | "justify";
export type CalloutKind = "NOTE" | "TIP" | "IMPORTANT" | "WARNING" | "CAUTION";

/** 工具条要的编辑器状态：按选区与光标位置每次事务后重算，按钮的按下与禁用都读它。 */
export interface EditorToolbarSnapshot {
    readonly canUndo: boolean;
    readonly canRedo: boolean;
    readonly headingId: HeadingId;
    readonly bold: boolean;
    readonly italic: boolean;
    readonly strike: boolean;
    readonly code: boolean;
    readonly highlight: boolean;
    readonly superscript: boolean;
    readonly subscript: boolean;
    readonly bulletList: boolean;
    readonly orderedList: boolean;
    readonly taskList: boolean;
    readonly quote: boolean;
    readonly callout: boolean;
    readonly bilingual: boolean;
    readonly codeBlock: boolean;
    readonly align: AlignOption;
    readonly link: boolean;
    readonly ruby: boolean;
    readonly canComment: boolean;
    readonly canRuby: boolean;
    readonly canLink: boolean;
    readonly inComment: boolean;
    readonly textColor: string | null;
    readonly highlightColor: string | null;
}

export const EMPTY_SNAPSHOT: EditorToolbarSnapshot = {
    canUndo: false,
    canRedo: false,
    headingId: "paragraph",
    bold: false,
    italic: false,
    strike: false,
    code: false,
    highlight: false,
    superscript: false,
    subscript: false,
    bulletList: false,
    orderedList: false,
    taskList: false,
    quote: false,
    callout: false,
    bilingual: false,
    codeBlock: false,
    align: "left",
    link: false,
    ruby: false,
    canComment: false,
    canRuby: false,
    canLink: false,
    inComment: false,
    textColor: null,
    highlightColor: null,
};

/** 色板里的一色：`value` 是 6 位十六进制（`onlyColor` 只认字面色值），`labelKey` 是它的名字。 */
export interface PaletteSwatch {
    readonly id: string;
    readonly labelKey: NovelsTextKey;
    readonly value: string;
}

export type HeadingId = "paragraph" | "heading-1" | "heading-2" | "heading-3";

export const HEADING_ITEMS: ReadonlyArray<{readonly id: HeadingId; readonly labelKey: NovelsTextKey; readonly shortKey: NovelsTextKey; readonly iconClass: string; readonly shortcut: string}> = [
    {id: "paragraph", labelKey: "studio.editor.tools.heading.paragraph", shortKey: "studio.editor.tools.heading.short.paragraph", iconClass: "i-lucide-pilcrow", shortcut: "Ctrl+Alt+0"},
    {id: "heading-1", labelKey: "studio.editor.tools.heading.h1", shortKey: "studio.editor.tools.heading.short.h1", iconClass: "i-lucide-heading-1", shortcut: "Ctrl+Alt+1"},
    {id: "heading-2", labelKey: "studio.editor.tools.heading.h2", shortKey: "studio.editor.tools.heading.short.h2", iconClass: "i-lucide-heading-2", shortcut: "Ctrl+Alt+2"},
    {id: "heading-3", labelKey: "studio.editor.tools.heading.h3", shortKey: "studio.editor.tools.heading.short.h3", iconClass: "i-lucide-heading-3", shortcut: "Ctrl+Alt+3"},
];

export const ALIGN_ITEMS: ReadonlyArray<{readonly value: AlignOption; readonly labelKey: NovelsTextKey; readonly iconClass: string}> = [
    {value: "left", labelKey: "studio.editor.tools.align.left", iconClass: "i-lucide-align-left"},
    {value: "center", labelKey: "studio.editor.tools.align.center", iconClass: "i-lucide-align-center"},
    {value: "right", labelKey: "studio.editor.tools.align.right", iconClass: "i-lucide-align-right"},
    {value: "justify", labelKey: "studio.editor.tools.align.justify", iconClass: "i-lucide-align-justify"},
];

export const CALLOUT_KINDS: ReadonlyArray<{readonly value: CalloutKind; readonly labelKey: NovelsTextKey; readonly tone: "info" | "success" | "accent" | "warning" | "danger"}> = [
    {value: "NOTE", labelKey: "studio.editor.tools.calloutCard.kind.NOTE", tone: "info"},
    {value: "TIP", labelKey: "studio.editor.tools.calloutCard.kind.TIP", tone: "success"},
    {value: "IMPORTANT", labelKey: "studio.editor.tools.calloutCard.kind.IMPORTANT", tone: "accent"},
    {value: "WARNING", labelKey: "studio.editor.tools.calloutCard.kind.WARNING", tone: "warning"},
    {value: "CAUTION", labelKey: "studio.editor.tools.calloutCard.kind.CAUTION", tone: "danger"},
];

export type SlashGroupId = "basic" | "lists" | "blocks";

export interface SlashCommandItem {
    /** 编辑动作的名字（`markdownEditingActions` 的键），`align:` 前缀的是对齐的四个值。 */
    readonly id: string;
    readonly group: SlashGroupId;
    readonly labelKey: NovelsTextKey;
    readonly iconClass: string;
    /** 右侧的提示：Markdown 的起手写法，不是内部词；没有就空。`hintKey` 优先（要翻译的那一项）。 */
    readonly hint: string;
    readonly hintKey?: NovelsTextKey;
    /** 搜索别名：拼音首字母、英文名；不显示。 */
    readonly keywords: readonly string[];
}

export const SLASH_GROUPS: ReadonlyArray<{readonly id: SlashGroupId; readonly labelKey: NovelsTextKey}> = [
    {id: "basic", labelKey: "studio.editor.tools.slash.groupBasic"},
    {id: "lists", labelKey: "studio.editor.tools.slash.groupLists"},
    {id: "blocks", labelKey: "studio.editor.tools.slash.groupBlocks"},
];

/** 斜杠菜单的块：只列站点发布净化器认的块，不含图片、HTML 嵌入与表情。 */
export const SLASH_COMMANDS: readonly SlashCommandItem[] = [
    {id: "paragraph", group: "basic", labelKey: "studio.editor.tools.heading.paragraph", iconClass: "i-lucide-pilcrow", hint: "", hintKey: "studio.editor.tools.slash.paragraphHint", keywords: ["p", "text", "zw", "duanluo", "zhengwen"]},
    {id: "heading-1", group: "basic", labelKey: "studio.editor.tools.heading.h1", iconClass: "i-lucide-heading-1", hint: "#", keywords: ["h1", "bt", "biaoti", "heading"]},
    {id: "heading-2", group: "basic", labelKey: "studio.editor.tools.heading.h2", iconClass: "i-lucide-heading-2", hint: "##", keywords: ["h2", "bt", "biaoti", "heading"]},
    {id: "heading-3", group: "basic", labelKey: "studio.editor.tools.heading.h3", iconClass: "i-lucide-heading-3", hint: "###", keywords: ["h3", "bt", "biaoti", "heading"]},
    {id: "bullet-list", group: "lists", labelKey: "studio.editor.tools.bulletList", iconClass: "i-lucide-list", hint: "-", keywords: ["ul", "list", "wx", "liebiao"]},
    {id: "ordered-list", group: "lists", labelKey: "studio.editor.tools.orderedList", iconClass: "i-lucide-list-ordered", hint: "1.", keywords: ["ol", "list", "yx", "liebiao"]},
    {id: "task-list", group: "lists", labelKey: "studio.editor.tools.more.taskList", iconClass: "i-lucide-list-todo", hint: "- [ ]", keywords: ["todo", "task", "rw", "renwu"]},
    {id: "quote", group: "blocks", labelKey: "studio.editor.tools.quote", iconClass: "i-lucide-quote", hint: ">", keywords: ["quote", "blockquote", "yy", "yinyong"]},
    {id: "callout", group: "blocks", labelKey: "studio.editor.tools.callout", iconClass: "i-lucide-panel-top", hint: "", keywords: ["callout", "note", "tip", "ts", "tishi", "zhuji"]},
    {id: "bilingual", group: "blocks", labelKey: "studio.editor.tools.more.bilingual", iconClass: "i-lucide-languages", hint: "", keywords: ["bilingual", "translate", "sy", "shuangyu", "duizhao"]},
    {id: "align:center", group: "blocks", labelKey: "studio.editor.tools.align.center", iconClass: "i-lucide-align-center", hint: "", keywords: ["align", "center", "jz", "juzhong", "duiqi"]},
    {id: "align:right", group: "blocks", labelKey: "studio.editor.tools.align.right", iconClass: "i-lucide-align-right", hint: "", keywords: ["align", "right", "ydq", "youduiqi", "duiqi"]},
    {id: "align:justify", group: "blocks", labelKey: "studio.editor.tools.align.justify", iconClass: "i-lucide-align-justify", hint: "", keywords: ["align", "justify", "ld", "liangduan", "duiqi"]},
    {id: "align:left", group: "blocks", labelKey: "studio.editor.tools.align.left", iconClass: "i-lucide-align-left", hint: "", keywords: ["align", "left", "zdq", "zuoduiqi", "duiqi"]},
    {id: "divider", group: "blocks", labelKey: "studio.editor.tools.more.divider", iconClass: "i-lucide-minus", hint: "---", keywords: ["hr", "divider", "line", "fgx", "fengexian"]},
    {id: "code-block", group: "blocks", labelKey: "studio.editor.tools.more.codeBlock", iconClass: "i-lucide-square-code", hint: "```", keywords: ["code", "pre", "dm", "daima"]},
];

/** 按查询过滤斜杠菜单：显示名、提示与别名里任一处包含查询（不分大小写）；查询为空时全列。 */
export function filterSlashCommands(query: string, labelOf: (item: SlashCommandItem) => string): SlashCommandItem[] {
    const normalized = query.trim().toLowerCase();
    if (normalized === "") return [...SLASH_COMMANDS];
    return SLASH_COMMANDS.filter(
        (item) => labelOf(item).toLowerCase().includes(normalized) || item.hint.toLowerCase().includes(normalized) || item.keywords.some((keyword) => keyword.includes(normalized)),
    );
}

/** 光标所在的方言块：提示块、双语对照与对齐块各有一条编辑微条。`pos` 是块在文档里的位置。 */
export interface ActiveDialectBlock {
    readonly kind: "callout" | "bilingual" | "align";
    readonly pos: number;
    readonly calloutType?: CalloutKind;
    readonly calloutTitle?: string;
    readonly bilingualText?: string;
    readonly alignValue?: AlignOption;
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
