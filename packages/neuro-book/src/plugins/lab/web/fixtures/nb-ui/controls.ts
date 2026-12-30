/** nb-ui 控件类（`controls/`）的场景。 */

import {h} from "vue";

import {Button as NbButton} from "@notnotype/nb-ui/components";
import type {
    Button,
    CopyButton,
    DropdownMenu,
    FilterBar,
    IconButton,
    Menubar,
    Switch,
    Tabs,
    ViewSwitch,
} from "@notnotype/nb-ui/components";

import type {LabFixture} from "../define";
import {defineSubjectFixture} from "../subject-fixture";
import {nbUiSubject} from "./shared";

/** 带第二行说明的项：继续阅读下拉那种“书名加章节进度”；中间一项没有说明，混排时行高各按各的。 */
const DROPDOWN_DESCRIBED_ITEMS = [
    {label: "星夏纪事", id: "book-1", iconClass: "i-lucide-book-open", description: "第 12 章 · 读到 38%"},
    {label: "雾港的灯", id: "book-2", iconClass: "i-lucide-book-open"},
    {label: "一本名字特别特别长长到放不下的书，看名称怎样截断", id: "book-3", iconClass: "i-lucide-book-open", description: "第 3 章 · 昨天读过，说明也特别特别长长到放不下，看单行省略"},
    {label: "停更的书", id: "book-4", iconClass: "i-lucide-book-open", description: "第 90 章 · 已读完", disabled: true},
];
const DROPDOWN_DESCRIBED_ITEMS_EN = [
    {label: "Starsummer Chronicles", id: "book-1", iconClass: "i-lucide-book-open", description: "Chapter 12 · 38% read"},
    {label: "The Lamp of Fogport", id: "book-2", iconClass: "i-lucide-book-open", description: "Chapter 3 · Read yesterday, a long caption that has to be truncated on one line"},
];

const DROPDOWN_ITEMS = [
    {label: "重命名", id: "rename", iconClass: "i-lucide-pencil", shortcut: "F2"},
    {label: "复制路径", id: "copy-path", iconClass: "i-lucide-copy"},
    {label: "移到回收站", id: "trash", iconClass: "i-lucide-archive", disabled: true, title: "根目录不能移到回收站"},
    {label: "", id: "sep-1", separator: true},
    {label: "排序方式", id: "sort", iconClass: "i-lucide-arrow-down-wide-narrow", children: [
        {label: "按名称", id: "sort-name", type: "radio" as const, checked: true, group: "sort"},
        {label: "按修改时间", id: "sort-mtime", type: "radio" as const, checked: false, group: "sort"},
    ]},
    {label: "显示隐藏文件", id: "hidden", type: "checkbox" as const, checked: false},
    {label: "", id: "sep-2", separator: true},
    {label: "删除", id: "delete", iconClass: "i-lucide-trash-2", tone: "danger" as const},
];

/** 勾选项也带快捷键：左侧勾选列与右侧快捷键同时出现。 */
const DROPDOWN_CHECKED_ITEMS = [
    {label: "自动换行", id: "wrap", type: "checkbox" as const, checked: true, shortcut: "Alt+Z"},
    {label: "显示行号", id: "line-numbers", type: "checkbox" as const, checked: false},
    {label: "", id: "sep-1", separator: true},
    {label: "浅色", id: "light", type: "radio" as const, checked: false, group: "theme"},
    {label: "深色", id: "dark", type: "radio" as const, checked: true, group: "theme"},
    {label: "跟随系统", id: "system", type: "radio" as const, checked: false, group: "theme"},
];

const MENUBAR_MENUS = [
    {id: "file", label: "文件", items: [
        {label: "新建章节", id: "new-chapter", shortcut: "Ctrl+N", iconClass: "i-lucide-file-plus"},
        {label: "打开项目…", id: "open-project", shortcut: "Ctrl+O"},
        {label: "", id: "sep", separator: true},
        {label: "导出", id: "export", children: [
            {label: "Markdown", id: "export-md"},
            {label: "EPUB", id: "export-epub", disabled: true},
        ]},
    ]},
    {id: "edit", label: "编辑", items: [
        {label: "撤销", id: "undo", shortcut: "Ctrl+Z"},
        {label: "重做", id: "redo", shortcut: "Ctrl+Shift+Z", disabled: true, title: "没有可以重做的操作"},
        {label: "查找", id: "find", shortcut: "Ctrl+F"},
    ]},
    {id: "view", label: "视图", items: [
        {label: "显示侧栏", id: "sidebar", type: "checkbox" as const, checked: true},
        {label: "显示面板", id: "panel", type: "checkbox" as const, checked: false},
    ]},
    {id: "help", label: "帮助", disabled: true, items: []},
];

const TABS = [
    {value: "doc", label: "文档"},
    {value: "element", label: "元素"},
    {value: "events", label: "事件", count: 12},
    {value: "data", label: "数据"},
    {value: "disabled", label: "不可用", disabled: true},
];

/** 换看法（ViewSwitch）的样本：设定侧栏看法与图谱排布。 */
const VIEW_MODES = [
    {value: "tree", label: "目录树", iconClass: "i-lucide-folder-tree"},
    {value: "kind", label: "按分类", iconClass: "i-lucide-layers"},
];
const VIEW_MODES_THREE = [
    {value: "list", label: "列表", iconClass: "i-lucide-list", count: 12},
    {value: "grid", label: "图鉴", iconClass: "i-lucide-layout-grid", count: 48},
    {value: "timeline", label: "时间线", iconClass: "i-lucide-clock", disabled: true},
];
const VIEW_MODES_EN = [
    {value: "tree", label: "Directory tree", iconClass: "i-lucide-folder-tree"},
    {value: "kind", label: "By category", iconClass: "i-lucide-layers"},
];

/** 单行筛选（FilterBar）的样本：对标定稿原稿《星瑕》10 有值类 + 2 零值类，便于检验溢出收纳、选中回显与 0 条隐藏。 */
const FILTER_KINDS = [
    {value: null, label: "全部", iconClass: "i-lucide-layout-grid", count: 51},
    {value: "人物", label: "人物", iconClass: "i-lucide-user-round", count: 18},
    {value: "势力", label: "势力", iconClass: "i-lucide-shield", count: 9},
    {value: "地点", label: "地点", iconClass: "i-lucide-map-pin", count: 7},
    {value: "物品", label: "物品", iconClass: "i-lucide-package", count: 5},
    {value: "法则", label: "法则", iconClass: "i-lucide-scale", count: 3},
    {value: "境界", label: "境界", iconClass: "i-lucide-sparkles", count: 4},
    {value: "物种", label: "物种", iconClass: "i-lucide-paw-print", count: 3},
    {value: "事件", label: "事件", iconClass: "i-lucide-flame", count: 2},
    {value: "称谓", label: "称谓", iconClass: "i-lucide-tag", count: 1},
    {value: "未分类", label: "未分类", iconClass: "i-lucide-bookmark", count: 1},
    {value: "民俗", label: "民俗", iconClass: "i-lucide-landmark", count: 0},
    {value: "典籍", label: "典籍", iconClass: "i-lucide-book-open", count: 0},
];
const FILTER_KINDS_EN = [
    {value: null, label: "All", iconClass: "i-lucide-layout-grid", count: 36},
    {value: "character", label: "Characters", iconClass: "i-lucide-user-round", count: 14},
    {value: "organization", label: "Organizations", iconClass: "i-lucide-building-2", count: 8},
    {value: "place", label: "Locations", iconClass: "i-lucide-map-pin", count: 7},
    {value: "item", label: "Artifacts", iconClass: "i-lucide-package", count: 5},
    {value: "species", label: "Species", iconClass: "i-lucide-paw-print", count: 2},
];

/** Button 按钮上的字：英文场景（id 以 `-english` 结尾）换一句英文，看 390 宽下单行不折、不溢出。其余场景按 id 取各自的字。 */
const BUTTON_LABELS: Record<string, string> = {
    "touch": "开始阅读",
    "touch-english": "Continue reading from chapter 112",
    "danger-ghost": "删除",
    "danger-ghost-disabled": "下架",
    "danger-ghost-english": "Take down",
    "as": "返回书架",
    "as-disabled": "返回书架",
    "as-english": "Back to the library",
};

export const controlsFixtures: LabFixture[] = [
    defineSubjectFixture<typeof Button>({
        component: "Button",
        slotPresets: {default: (scene) => BUTTON_LABELS[scene] ?? "保存草稿"},
        // `as` 为 a 时才需要链接目标；按钮上的 href 是无意义的 attribute，不影响外观。点击不跳走，免得 Lab 页面被带离。
        runtimeProps: async () => ({href: "/lab-link-target", onClick: (event: Event) => event.preventDefault()}),
        scenes: [
            {id: "primary", label: "主要", input: {props: {variant: "primary", size: "md"}, slots: {default: true}}},
            {id: "secondary", label: "次要", input: {props: {variant: "secondary", size: "md", iconClass: "i-lucide-download"}, slots: {default: true}}},
            {id: "subtle", label: "柔和", input: {props: {variant: "subtle", size: "sm"}, slots: {default: true}}},
            {id: "danger", label: "危险", input: {props: {variant: "danger", size: "md", iconClass: "i-lucide-trash-2"}, slots: {default: true}}},
            {id: "ghost", label: "幽灵", input: {props: {variant: "ghost", size: "md"}, slots: {default: true}}},
            {id: "loading", label: "加载中", input: {props: {variant: "primary", size: "md", loading: true}, slots: {default: true}}},
            {id: "loading-icon", label: "带图标加载中", input: {props: {variant: "secondary", size: "md", iconClass: "i-lucide-download", loading: true}, slots: {default: true}}},
            {id: "disabled", label: "禁用", input: {props: {variant: "primary", size: "md", disabled: true}, slots: {default: true}}},
            {id: "disabled-danger", label: "禁用的危险按钮（和禁用的次按钮一个样）", input: {props: {variant: "danger", size: "md", disabled: true, iconClass: "i-lucide-trash-2"}, slots: {default: true}}},
            {id: "disabled-secondary", label: "禁用的次按钮（悬停不变）", input: {props: {variant: "secondary", size: "md", disabled: true}, slots: {default: true}}},
            {id: "disabled-loading", label: "同时加载与禁用：保持淡化的主色", input: {props: {variant: "primary", size: "md", disabled: true, loading: true}, slots: {default: true}}},
            {id: "kbd", label: "带按键提示的主按钮", input: {props: {variant: "primary", size: "md", kbd: "↵"}, slots: {default: true}}},
            {id: "kbd-secondary", label: "带按键提示的次按钮", input: {props: {variant: "secondary", size: "md", kbd: "Esc"}, slots: {default: true}}},
            {id: "block", label: "撑满宽度", input: {props: {variant: "secondary", size: "lg", block: true}, slots: {default: true}}},
            {id: "xs", label: "最小号（24px）", input: {props: {variant: "secondary", size: "xs"}, slots: {default: true}}},
            {id: "accent", label: "强调色文字按钮", input: {props: {variant: "accent", size: "xs", iconClass: "i-lucide-plus"}, slots: {default: true}}},
            {id: "touch", label: "触控档（44px）", input: {props: {variant: "primary", size: "touch", iconClass: "i-lucide-book-open"}, slots: {default: true}}},
            {id: "touch-english", label: "触控档、英文、撑满宽度（390 宽看单行）", input: {props: {variant: "secondary", size: "touch", block: true, iconClass: "i-lucide-book-open"}, slots: {default: true}}},
            {id: "danger-ghost", label: "危险色文字按钮（透明底）", input: {props: {variant: "danger-ghost", size: "xs", iconClass: "i-lucide-trash-2"}, slots: {default: true}}},
            {id: "danger-ghost-disabled", label: "危险色文字按钮禁用（悬停不铺底）", input: {props: {variant: "danger-ghost", size: "xs", disabled: true}, slots: {default: true}}},
            {id: "danger-ghost-english", label: "危险色文字按钮、英文", input: {props: {variant: "danger-ghost", size: "sm", iconClass: "i-lucide-ban"}, slots: {default: true}}},
            {id: "as", label: "渲染成链接（as=a）", input: {props: {as: "a", variant: "ghost", size: "sm", iconClass: "i-lucide-arrow-left"}, slots: {default: true}}},
            {id: "as-disabled", label: "禁用的链接（aria-disabled，点不到）", input: {props: {as: "a", variant: "secondary", size: "sm", disabled: true, iconClass: "i-lucide-arrow-left"}, slots: {default: true}}},
            {id: "as-english", label: "触控档的链接、英文、撑满宽度（390 宽）", input: {props: {as: "a", variant: "primary", size: "touch", block: true, iconClass: "i-lucide-arrow-left"}, slots: {default: true}}},
        ],
        subject: nbUiSubject("Button"),
    }),
    defineSubjectFixture<typeof CopyButton>({
        component: "CopyButton",
        scenes: [
            {id: "default", label: "复制一段原文（点一下看回执）", input: {props: {text: "EditorSaveError: EACCES: permission denied\n    trace: 4f2a9c1e"}}},
            {id: "label", label: "自定义按钮文字", input: {props: {text: "4f2a9c1e", label: "复制追踪号"}}},
        ],
        subject: nbUiSubject("CopyButton"),
    }),
    defineSubjectFixture<typeof IconButton>({
        component: "IconButton",
        scenes: [
            {id: "default", label: "默认", input: {props: {title: "刷新", iconClass: "i-lucide-refresh-cw", size: "md", variant: "default"}}},
            {id: "accent", label: "强调", input: {props: {title: "新建", iconClass: "i-lucide-plus", size: "md", variant: "accent"}}},
            {id: "danger", label: "危险", input: {props: {title: "删除", iconClass: "i-lucide-trash-2", size: "md", variant: "danger"}}},
            {id: "xs", label: "最小号（24px）", input: {props: {title: "关闭", iconClass: "i-lucide-x", size: "xs", variant: "secondary"}}},
            {id: "small", label: "紧凑", input: {props: {title: "关闭", iconClass: "i-lucide-x", size: "sm", variant: "secondary"}}},
            {id: "primary", label: "主色（窄处只剩图标的主操作）", input: {props: {title: "新建", iconClass: "i-lucide-plus", size: "sm", variant: "primary"}}},
            {id: "primary-disabled", label: "主色禁用", input: {props: {title: "新建", iconClass: "i-lucide-plus", size: "sm", variant: "primary", disabled: true}}},
            {id: "disabled", label: "禁用", input: {props: {title: "上移", iconClass: "i-lucide-arrow-up", size: "md", disabled: true}}},
            {id: "touch", label: "触控档（44×44）", input: {props: {title: "Back to the library", iconClass: "i-lucide-arrow-left", size: "touch", variant: "default"}}},
            {id: "as", label: "渲染成链接（as=a）", input: {props: {as: "a", title: "书架", iconClass: "i-lucide-library", size: "sm", variant: "default"}}},
            {id: "as-disabled", label: "禁用的链接（aria-disabled，点不到）", input: {props: {as: "a", title: "书架", iconClass: "i-lucide-library", size: "touch", variant: "secondary", disabled: true}}},
        ],
        runtimeProps: async () => ({href: "/lab-link-target", onClick: (event: Event) => event.preventDefault()}),
        subject: nbUiSubject("IconButton"),
    }),
    defineSubjectFixture<typeof DropdownMenu>({
        component: "DropdownMenu",
        events: ["select"],
        slotPresets: {default: () => h(NbButton, {variant: "secondary", size: "sm", iconClass: "i-lucide-ellipsis"}, () => "更多操作")},
        scenes: [
            {id: "default", label: "图标、快捷键、子菜单与危险项", input: {props: {items: DROPDOWN_ITEMS, align: "start", side: "bottom"}, model: {open: false}, slots: {default: true}}},
            {id: "checked", label: "勾选项与快捷键", input: {props: {items: DROPDOWN_CHECKED_ITEMS, align: "start", side: "bottom"}, model: {open: false}, slots: {default: true}}},
            {id: "long", label: "很多项时内部滚动", input: {props: {items: Array.from({length: 40}, (_, index) => ({label: `第 ${String(index + 1)} 章`, id: `chapter-${String(index + 1)}`})), align: "start", side: "bottom"}, model: {open: false}, slots: {default: true}}},
            {id: "disabled", label: "禁用", input: {props: {items: DROPDOWN_ITEMS, disabled: true, align: "start", side: "bottom"}, model: {open: false}, slots: {default: true}}},
            {id: "described", label: "第二行说明（有说明的项自动两行，没有的保持一档行高；一行放不下就省略）", input: {props: {items: DROPDOWN_DESCRIBED_ITEMS, align: "start", side: "bottom"}, model: {open: true}, slots: {default: true}}},
            {id: "described-english", label: "第二行说明，英文", input: {props: {items: DROPDOWN_DESCRIBED_ITEMS_EN, align: "start", side: "bottom"}, model: {open: true}, slots: {default: true}}},
            {id: "wrap", label: "长文字换行", input: {props: {items: [{label: "未保存的文档：未保存 3 个（第一章.md、第二章.md、第三章.md）", id: "unsaved"}, {label: "字数：12,345 字", id: "words", disabled: true}, ...DROPDOWN_ITEMS.slice(0, 2)], wrap: true, align: "start", side: "bottom"}, model: {open: false}, slots: {default: true}}},
        ],
        subject: nbUiSubject("DropdownMenu"),
    }),
    defineSubjectFixture<typeof Menubar>({
        component: "Menubar",
        events: ["select"],
        class: "w-full",
        scenes: [
            {id: "default", label: "文件、编辑、视图、帮助", input: {props: {menus: MENUBAR_MENUS, size: "sm"}, model: {modelValue: ""}}},
            {id: "medium", label: "中号", input: {props: {menus: MENUBAR_MENUS, size: "md"}, model: {modelValue: ""}}},
            {id: "flat", label: "嵌进标题栏（flat）", input: {props: {menus: MENUBAR_MENUS, size: "sm", variant: "flat"}, model: {modelValue: ""}}},
        ],
        subject: nbUiSubject("Menubar"),
    }),
    defineSubjectFixture<typeof Switch>({
        component: "Switch",
        scenes: [
            {id: "on", label: "开", input: {props: {ariaLabel: "自动保存", size: "md"}, model: {modelValue: true}}},
            {id: "off", label: "关", input: {props: {ariaLabel: "自动保存", size: "md"}, model: {modelValue: false}}},
            {id: "small", label: "小号", input: {props: {ariaLabel: "自动保存", size: "sm"}, model: {modelValue: true}}},
            {id: "disabled", label: "禁用", input: {props: {ariaLabel: "自动保存", size: "md", disabled: true}, model: {modelValue: true}}},
            {id: "readonly", label: "只读", input: {props: {ariaLabel: "自动保存", size: "md", readonly: true}, model: {modelValue: true}}},
            {id: "invalid", label: "出错", input: {props: {ariaLabel: "自动保存", size: "md", invalid: true}, model: {modelValue: false}}},
            {id: "label", label: "带文字（文字在后，点文字也切换）", input: {props: {label: "埋下伏笔", size: "sm"}, model: {modelValue: true}}},
            {id: "label-start", label: "带文字（文字在前）", input: {props: {label: "暗拍", labelPosition: "start", size: "sm"}, model: {modelValue: false}}},
            {id: "description", label: "文字加说明（两行，开关对着整块居中）", input: {props: {label: "允许读者发表评论与段评", description: "关闭后已有评论保留只读，隐藏发表入口", size: "md"}, model: {modelValue: true}}},
            {id: "description-start", label: "文字加说明、文字在前", input: {props: {label: "允许读者发表评论与段评", description: "关闭后已有评论保留只读，隐藏发表入口", labelPosition: "start", size: "md"}, model: {modelValue: false}}},
            {id: "description-english", label: "文字加说明，英文长说明", input: {props: {label: "Allow readers to comment", description: "When off, existing comments stay read-only and the composer is hidden.", labelPosition: "start", size: "md"}, model: {modelValue: true}}},
            {id: "description-disabled", label: "文字加说明、禁用", input: {props: {label: "允许读者发表评论与段评", description: "关闭后已有评论保留只读", size: "md", disabled: true}, model: {modelValue: true}}},
            {id: "label-disabled", label: "带文字、禁用", input: {props: {label: "暗拍", labelPosition: "start", size: "sm", disabled: true}, model: {modelValue: false}}},
        ],
        subject: nbUiSubject("Switch"),
    }),
    defineSubjectFixture<typeof Tabs>({
        component: "Tabs",
        class: "w-full",
        scenes: [
            {id: "default", label: "带计数与不可用项", input: {props: {items: TABS, ariaLabel: "检视", size: "md"}, model: {modelValue: "doc"}}},
            {id: "small", label: "小号", input: {props: {items: TABS, ariaLabel: "检视", size: "sm"}, model: {modelValue: "events"}}},
            {id: "flush-plain-count", label: "贴边、计数只是数字", input: {props: {items: TABS, ariaLabel: "检视", size: "sm", flush: true, plainCount: true}, model: {modelValue: "doc"}}},
            {id: "overflow", label: "放不下时横向滚动", input: {props: {items: Array.from({length: 16}, (_, index) => ({value: `ch-${String(index)}`, label: `第 ${String(index + 1)} 章`, iconClass: "i-lucide-file-text"})), ariaLabel: "章节", size: "sm"}, model: {modelValue: "ch-0"}}},
            // 拖画布宽度看四档：完整、截断到 96px、只留图标、收进“更多”。
            {id: "adapt", label: "放不下时逐级让位", input: {props: {items: [
                {value: "terminal", label: "终端", iconClass: "i-lucide-terminal"},
                {value: "output", label: "输出：一个很长的面板标题", iconClass: "i-lucide-scroll-text"},
                {value: "problems", label: "问题", iconClass: "i-lucide-circle-alert", count: 3},
                {value: "history", label: "历史记录", iconClass: "i-lucide-history"},
            ], ariaLabel: "面板", size: "sm", overflow: "adapt"}, model: {modelValue: "problems"}}},
            // 标签上的菜单与附注：带菜单的标签都留箭头格、选中的显出；附注写在标题后。点选中的那个发 menu（菜单由消费方画）。
            {id: "menu", label: "标签上的菜单与附注", input: {props: {items: [
                {value: "person", label: "人物", iconClass: "i-lucide-user-round", menu: {open: false}, note: "AI视图"},
                {value: "look", label: "形象", iconClass: "i-lucide-shirt", menu: {open: false}},
                {value: "text", label: "文字", iconClass: "i-lucide-file-text"},
            ], ariaLabel: "条目的分页", size: "sm"}, model: {modelValue: "person"}}},
        ],
        subject: nbUiSubject("Tabs"),
    }),
    defineSubjectFixture<typeof ViewSwitch>({
        component: "ViewSwitch",
        scenes: [
            {id: "default", label: "两项带图标（默认 sm）", input: {props: {options: VIEW_MODES, ariaLabel: "设定怎么排", size: "sm"}, model: {modelValue: "tree"}}},
            {id: "xs", label: "最小号（24px，侧栏头用）", input: {props: {options: VIEW_MODES, ariaLabel: "设定怎么排", size: "xs"}, model: {modelValue: "kind"}}},
            {id: "md", label: "中号、带计数与禁用项", input: {props: {options: VIEW_MODES_THREE, ariaLabel: "视图方式", size: "md"}, model: {modelValue: "grid"}}},
            {id: "icon-only", label: "仅图标", input: {props: {options: [{value: "text", iconClass: "i-lucide-file-text", title: "文本"}, {value: "tree", iconClass: "i-lucide-folder-tree", title: "树形"}, {value: "table", iconClass: "i-lucide-table", title: "表格"}], ariaLabel: "查看方式", size: "sm"}, model: {modelValue: "tree"}}},
            {id: "full-width", label: "撑满等分", input: {props: {options: VIEW_MODES, ariaLabel: "设定怎么排", size: "sm", fullWidth: true}, model: {modelValue: "tree"}}},
            {id: "touch", label: "触控档（44px）", input: {props: {options: VIEW_MODES, ariaLabel: "设定怎么排", size: "touch"}, model: {modelValue: "kind"}}},
            {id: "readonly", label: "只读（可聚焦、不改值）", input: {props: {options: VIEW_MODES, ariaLabel: "设定怎么排", size: "sm", readonly: true}, model: {modelValue: "tree"}}},
            {id: "disabled", label: "整组停用", input: {props: {options: VIEW_MODES, ariaLabel: "设定怎么排", size: "sm", disabled: true}, model: {modelValue: "tree"}}},
            {id: "english", label: "英文长标签", input: {props: {options: VIEW_MODES_EN, ariaLabel: "Arrange settings", size: "sm"}, model: {modelValue: "tree"}}},
        ],
        subject: nbUiSubject("ViewSwitch"),
    }),
    defineSubjectFixture<typeof FilterBar>({
        component: "FilterBar",
        class: "w-full",
        scenes: [
            {id: "default", label: "多类单行筛选（0 条隐藏、超出收进更多）", input: {props: {options: FILTER_KINDS, ariaLabel: "按种类筛选", size: "sm", hideEmpty: true}, model: {modelValue: null}}},
            {id: "active-hidden", label: "选中被收进“更多”的项（原地显影、前排不挪位）", input: {props: {options: FILTER_KINDS, ariaLabel: "按种类筛选", size: "sm", hideEmpty: true}, model: {modelValue: "事件"}}},
            {id: "md", label: "中号（34px）", input: {props: {options: FILTER_KINDS, ariaLabel: "按种类筛选", size: "md", hideEmpty: true}, model: {modelValue: "人物"}}},
            {id: "compact", label: "三项状态筛选（全部放下、无更多）", input: {props: {options: [{value: null, label: "全部", iconClass: "i-lucide-layout-grid"}, {value: true, label: "已出场", iconClass: "i-lucide-eye"}, {value: false, label: "未出场", iconClass: "i-lucide-eye-off"}], ariaLabel: "出场状态", size: "sm"}, model: {modelValue: true}}},
            {id: "show-empty", label: "不隐藏 0 条项", input: {props: {options: FILTER_KINDS.slice(0, 5).concat(FILTER_KINDS.slice(-2)), ariaLabel: "按种类筛选", size: "sm", hideEmpty: false}, model: {modelValue: null}}},
            {id: "touch", label: "触控档（44px）", input: {props: {options: FILTER_KINDS, ariaLabel: "按种类筛选", size: "touch", hideEmpty: true}, model: {modelValue: null}}},
            {id: "readonly", label: "只读", input: {props: {options: FILTER_KINDS, ariaLabel: "按种类筛选", size: "sm", hideEmpty: true, readonly: true}, model: {modelValue: "人物"}}},
            {id: "disabled", label: "整组停用", input: {props: {options: FILTER_KINDS, ariaLabel: "按种类筛选", size: "sm", hideEmpty: true, disabled: true}, model: {modelValue: "人物"}}},
            {id: "english", label: "英文筛选（窄屏测截断与更多）", input: {props: {options: FILTER_KINDS_EN, ariaLabel: "Filter by kind", size: "sm", hideEmpty: true}, model: {modelValue: "character"}}},
        ],
        subject: nbUiSubject("FilterBar"),
    }),
];
