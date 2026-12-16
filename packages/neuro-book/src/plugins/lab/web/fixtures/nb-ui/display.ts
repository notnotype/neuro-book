/** nb-ui 展示类（`display/`）与导航类（`navigation/`）的场景。 */

import type {Badge, CodeBlock, EmptyState, Kbd, Link, Progress, Skeleton, Spinner, Table} from "@notnotype/nb-ui/components";
import {h} from "vue";

import {Button as NbButton} from "@notnotype/nb-ui/components";

import {defineLabFixture} from "../define";
import type {LabFixture} from "../define";
import {defineSubjectFixture} from "../subject-fixture";
import {nbUiSubject} from "./shared";
import {SAMPLE_COLUMNS, SAMPLE_LAST_PAGE, SAMPLE_PAGE_SIZE, SAMPLE_TOTAL, samplePage} from "./data-table-sample";
import type {SampleDataTable} from "./data-table-sample";

const CHAPTER_ROWS = [
    {title: "第一章 灯塔", words: 3182, status: "已定稿", updated: "10-02"},
    {title: "第二章 雾中城", words: 4410, status: "修改中", updated: "10-05"},
    {title: "第三章 巡夜人", words: 2876, status: "草稿", updated: "10-08"},
    {title: "第四章 一个非常长的章节标题，用来看单元格放不下时怎样截断或换行", words: 512, status: "草稿", updated: "10-10"},
];
type ChapterRow = (typeof CHAPTER_ROWS)[number];
/**
 * `Table` 是泛型组件（`generic="Row"`），场景的类型推导只认组件构造器：按章节行实例化它的 props，
 * 拼成同形状的构造器类型。props 仍取自组件本身，Table 改了签名这里一起变。
 */
type ChapterTable = new () => {$props: Parameters<typeof Table<ChapterRow>>[0]};
const CHAPTER_COLUMNS = [
    {key: "title" as const, label: "章节"},
    {key: "words" as const, label: "字数", width: "80px", align: "right" as const},
    {key: "status" as const, label: "状态", width: "80px"},
    {key: "updated" as const, label: "修改", width: "64px", align: "center" as const},
];

export const displayFixtures: LabFixture[] = [
    defineSubjectFixture<typeof CodeBlock>({
        component: "CodeBlock",
        class: "w-full",
        scenes: [
            {id: "content", label: "带行号的文件内容", input: {props: {label: "正文/第三章 雨夜.md", startLine: 12, lines: [{text: "钟声敲到第十二下，"}, {text: "雨还没有停。"}, {text: "她把信折好，塞回了外套内侧的口袋。"}]}}},
            {id: "diff", label: "diff", input: {props: {label: "正文/第三章 雨夜.md", lines: [{text: "@@ -12,2 +12,2 @@", tone: "muted"}, {text: "钟声敲到第十一下，", tone: "removed"}, {text: "钟声敲到第十二下，", tone: "added"}, {text: "雨还没有停。"}]}}},
            {id: "long", label: "长行与截断", input: {props: {lines: Array.from({length: 30}, (_, index) => ({text: `${String(index + 1).padStart(2, "0")} ${"港口的雾从傍晚开始漫上来，先是码头，再是灯塔的基座。".repeat(3)}`})), truncated: true}}},
            {id: "wrap", label: "长行折行", input: {props: {wrap: true, lines: [{text: "POST /api/nbook.feedback/messages 500 Internal Server Error"}, {text: "    at saveFile (editor/shared/files.ts:88:13)"}, {text: `trace=${"4f2a9c1e0b7d".repeat(12)}`}]}}},
            {id: "wrap-bare", label: "折行、去外框", input: {props: {wrap: true, bare: true, lines: [{text: "POST /api/nbook.feedback/messages 500 Internal Server Error"}, {text: `trace=${"4f2a9c1e0b7d".repeat(12)}`}]}}},
            {id: "empty", label: "空", input: {props: {lines: []}}},
        ],
        subject: nbUiSubject("CodeBlock"),
    }),
    defineSubjectFixture<typeof Badge>({
        component: "Badge",
        slotPresets: {default: () => "草稿"},
        scenes: [
            {id: "soft", label: "柔和", input: {props: {tone: "neutral", variant: "soft", size: "sm"}, slots: {default: true}}},
            {id: "accent", label: "强调、实心", input: {props: {tone: "accent", variant: "solid", size: "md"}, slots: {default: true}}},
            {id: "outline", label: "描边、带图标", input: {props: {tone: "success", variant: "outline", size: "sm", iconClass: "i-lucide-check"}, slots: {default: true}}},
            {id: "dot", label: "状态点", input: {props: {tone: "warning", variant: "soft", size: "sm", dot: true}, slots: {default: true}}},
            {id: "count", label: "计数", input: {props: {tone: "danger", variant: "solid", size: "sm", count: 128}, slots: {default: false}}},
            {id: "info", label: "信息色、柔和带状态点", input: {props: {tone: "info", variant: "soft", size: "sm", dot: true}, slots: {default: true}}},
            {id: "info-solid", label: "信息色、实心", input: {props: {tone: "info", variant: "solid", size: "sm"}, slots: {default: true}}},
            {id: "category-colors", label: "分类色（软底、字色按配方混深）", input: {props: {color: "#79519a", size: "sm"}, slots: {default: true}}},
            {id: "category-light", label: "分类色、浅色（金黄）", input: {props: {color: "#d9a520", size: "sm"}, slots: {default: true}}},
            {id: "category-solid", label: "分类色、实心", input: {props: {color: "#2f7d6d", variant: "solid", size: "sm"}, slots: {default: true}}},
            {id: "info-outline", label: "信息色、描边", input: {props: {tone: "info", variant: "outline", size: "sm"}, slots: {default: true}}},
        ],
        subject: nbUiSubject("Badge"),
    }),
    defineSubjectFixture<typeof EmptyState>({
        component: "EmptyState",
        class: "w-full",
        slotPresets: {action: () => h(NbButton, {variant: "primary", size: "sm", iconClass: "i-lucide-plus"}, () => "新建作品")},
        scenes: [
            {id: "default", label: "图标、标题与操作", input: {props: {iconClass: "i-lucide-book-open", title: "书架上还没有作品", description: "新建一部作品，或把已有的目录加入书架。"}, slots: {action: true}}},
            {id: "plain", label: "只有说明", input: {props: {description: "没有匹配的结果"}, slots: {action: false}}},
        ],
        subject: nbUiSubject("EmptyState"),
    }),
    defineSubjectFixture<typeof Kbd>({
        component: "Kbd",
        slotPresets: {default: () => "Ctrl+Shift+P"},
        scenes: [
            {id: "md", label: "默认", input: {props: {size: "md"}, slots: {default: true}}},
            {id: "sm", label: "小号", input: {props: {size: "sm"}, slots: {default: true}}},
            {id: "lg", label: "大号", input: {props: {size: "lg"}, slots: {default: true}}},
            {id: "family-ui", label: "界面字体（键名混中文词、整句本地化时用）", input: {props: {size: "sm", family: "ui"}, slots: {default: true}}},
            {id: "family-mono-sm", label: "等宽字体（缺省），小号，与上一个对比", input: {props: {size: "sm", family: "mono"}, slots: {default: true}}},
        ],
        subject: nbUiSubject("Kbd"),
    }),
    defineSubjectFixture<typeof Progress>({
        component: "Progress",
        class: "w-full max-w-[360px]",
        scenes: [
            {id: "accent", label: "进行中", input: {props: {modelValue: 42, max: 100, tone: "accent", size: "md"}}},
            {id: "success", label: "完成", input: {props: {modelValue: 3000, max: 3000, tone: "success", size: "sm"}}},
            {id: "danger", label: "超出（危险色）", input: {props: {modelValue: 96, max: 100, tone: "danger", size: "lg"}}},
            {id: "hairline", label: "发丝线（xs，2px，贴边的阅读进度）", input: {props: {modelValue: 42, max: 100, tone: "accent", size: "xs"}}},
            {id: "hairline-empty", label: "发丝线，0 与满", input: {props: {modelValue: 0, max: 100, tone: "accent", size: "xs"}}},
            {id: "hairline-full", label: "发丝线，满（胶囊端头）", input: {props: {modelValue: 100, max: 100, tone: "success", size: "xs"}}},
        ],
        subject: nbUiSubject("Progress"),
    }),
    defineSubjectFixture<typeof Skeleton>({
        component: "Skeleton",
        class: "w-full max-w-[360px]",
        scenes: [
            {id: "text", label: "一行文字", input: {props: {shape: "text", width: "80%"}}},
            {id: "block", label: "块", input: {props: {shape: "block", width: "100%", height: "120px"}}},
            {id: "circle", label: "圆", input: {props: {shape: "circle", width: "48px", height: "48px"}}},
        ],
        subject: nbUiSubject("Skeleton"),
    }),
    defineSubjectFixture<typeof Spinner>({
        component: "Spinner",
        scenes: [
            {id: "md", label: "默认", input: {props: {size: "md", label: "正在载入"}}},
            {id: "label", label: "显示文字", input: {props: {size: "sm", label: "正在载入章节", showLabel: true}}},
            {id: "lg", label: "大号", input: {props: {size: "lg", label: "正在载入"}}},
        ],
        subject: nbUiSubject("Spinner"),
    }),
    defineSubjectFixture<ChapterTable>({
        component: "Table",
        events: ["row-click"],
        class: "w-full",
        scenes: [
            {id: "default", label: "章节表", input: {props: {columns: CHAPTER_COLUMNS, rows: CHAPTER_ROWS, rowKey: "title", hoverable: true, density: "default"}}},
            {id: "compact", label: "紧凑", input: {props: {columns: CHAPTER_COLUMNS, rows: CHAPTER_ROWS, rowKey: "title", density: "compact"}}},
            {id: "loading", label: "加载中", input: {props: {columns: CHAPTER_COLUMNS, rows: [], loading: true}}},
            {id: "empty", label: "空表", input: {props: {columns: CHAPTER_COLUMNS, rows: [], emptyText: "这一卷还没有章节"}}},
        ],
        subject: nbUiSubject("Table"),
    }),
    // 夹具扮演使用方：翻页、重试时模拟一次取数，控制区切到各个状态；场景是各状态的起点。
    defineLabFixture<SampleDataTable>({
        component: "DataTable",
        scenes: [
            {id: "page", label: "正常一页", input: {props: {columns: SAMPLE_COLUMNS, rows: samplePage(1), rowKey: "id", total: SAMPLE_TOTAL, pageSize: SAMPLE_PAGE_SIZE}, model: {page: 1}}},
            {id: "last-page", label: "最后一页 6 行", input: {props: {columns: SAMPLE_COLUMNS, rows: samplePage(SAMPLE_LAST_PAGE), rowKey: "id", total: SAMPLE_TOTAL, pageSize: SAMPLE_PAGE_SIZE}, model: {page: SAMPLE_LAST_PAGE}}},
            {id: "empty", label: "空", input: {props: {columns: SAMPLE_COLUMNS, rows: [], rowKey: "id", total: 0, pageSize: SAMPLE_PAGE_SIZE, emptyText: "没有符合筛选的章节"}, model: {page: 1}}},
            {id: "initial-loading", label: "首次加载", input: {props: {columns: SAMPLE_COLUMNS, rows: [], rowKey: "id", total: null, pageSize: SAMPLE_PAGE_SIZE, loading: true}, model: {page: 1}}},
            {id: "page-loading", label: "翻页加载", input: {props: {columns: SAMPLE_COLUMNS, rows: samplePage(7), rowKey: "id", total: SAMPLE_TOTAL, pageSize: SAMPLE_PAGE_SIZE, loading: true}, model: {page: 8}}},
            {id: "error", label: "出错", input: {props: {columns: SAMPLE_COLUMNS, rows: samplePage(7), rowKey: "id", total: SAMPLE_TOTAL, pageSize: SAMPLE_PAGE_SIZE, error: "章节列表没有取回来，请稍后重试"}, model: {page: 7}}},
            {id: "page-in-row", label: "放进 flex 行", input: {props: {columns: SAMPLE_COLUMNS, rows: samplePage(1), rowKey: "id", total: SAMPLE_TOTAL, pageSize: SAMPLE_PAGE_SIZE}, model: {page: 1}}},
            {id: "error-short", label: "出错（矮容器）", input: {props: {columns: SAMPLE_COLUMNS, rows: samplePage(7), rowKey: "id", total: SAMPLE_TOTAL, pageSize: SAMPLE_PAGE_SIZE, error: "章节列表没有取回来，请稍后重试"}, model: {page: 7}}},
            {id: "page-english", label: "英文界面", input: {props: {columns: SAMPLE_COLUMNS, rows: samplePage(7), rowKey: "id", total: SAMPLE_TOTAL, pageSize: SAMPLE_PAGE_SIZE}, model: {page: 7}}},
        ],
        load: async () => (await import("./DataTableFixture.vue")).default,
    }),
    defineSubjectFixture<typeof Link>({
        component: "Link",
        slotPresets: {default: () => "用户协议"},
        scenes: [
            {id: "default", label: "悬停出下划线", input: {props: {href: "#"}, slots: {default: true}}},
            {id: "always", label: "常带下划线", input: {props: {href: "#", underline: "always"}, slots: {default: true}}},
            {id: "inherit", label: "字色随所在文字", input: {props: {href: "#", tone: "inherit"}, slots: {default: true}}},
            {id: "button", label: "按钮形态", input: {props: {as: "button", underline: "always"}, slots: {default: true}}},
        ],
        subject: nbUiSubject("Link"),
    }),
];
