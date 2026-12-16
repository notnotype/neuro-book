/** nb-ui 展示类（`display/`）与导航类（`navigation/`）的场景。 */

import type {Badge, Breadcrumb, Chip, CodeBlock, CornerBadge, DescriptionList, DiffView, EmptyState, Kbd, Link, ListGroup, ListRow, Pagination, Progress, Skeleton, Spinner, Table, Tree} from "@notnotype/nb-ui/components";
import {h} from "vue";

import {Button as NbButton, Badge as NbBadge, IconButton as NbIconButton, ListRow as NbListRow} from "@notnotype/nb-ui/components";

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

const TREE_ITEMS = [
    {id: "outline", title: "大纲", iconClass: "i-lucide-list-tree", children: [
        {id: "act-1", title: "第一幕：雾港", children: [{id: "scene-1", title: "灯塔熄灭"}, {id: "scene-2", title: "巡夜人"}]},
        {id: "act-2", title: "第二幕：雪线", children: [{id: "scene-3", title: "渡口", disabled: true}]},
    ]},
    {id: "characters", title: "人物", iconClass: "i-lucide-users", children: [{id: "shen-yu", title: "沈屿"}, {id: "lin-wan", title: "林晚"}]},
];

const DIFF_PROSE = {
    before: "雨越下越大，巷子里只剩下卖炭人的独轮车还在吱呀作响。\n陈砚推开药铺的后门时，天刚擦黑，他没有回头，只是把那包从城外带回来的干草放在门槛上，先听了听屋里的动静。\n巷口的灯灭了。",
    after: "雨越下越大，巷子里只剩下卖炭人的独轮车还在吱呀作响。\n陈砚推开药铺的后门时，天刚擦黑，他回头看了一眼，又很快转回去，把那包从城外带回来的干草放在门槛上，先听了听屋里的动静。\n巷口的灯灭了。",
};
const DIFF_PADDING = "柜台后面没有人，算盘却摆在正中，珠子停在一个他看不懂的数上，他盯着看了很久。".repeat(8);
const DIFF_LINES = Array.from({length: 40}, (_, index) => `第 ${index + 1} 段：夜里的雨一直没停。`);

export const displayFixtures: LabFixture[] = [
    defineSubjectFixture<typeof DiffView>({
        component: "DiffView",
        class: "w-full",
        writeBack: {"update:mode": {layer: "model", key: "mode"}},
        scenes: [
            {id: "prose", label: "一句话的改动", input: {model: {}, props: {label: "正文/第三章 雨夜.md", ...DIFF_PROSE}}},
            {id: "long", label: "没变的行收起", input: {model: {}, props: {label: "正文/第四章.md", before: DIFF_LINES.join("\n"), after: DIFF_LINES.map((line, index) => (index === 8 ? "第 9 段：雨停了。" : index === 30 ? `${line}他推开了门。` : line)).concat("新加的最后一段。").join("\n")}}},
            {id: "folded-chars", label: "一段之内折叠", input: {model: {}, props: {label: "正文/第五章.md", before: `${DIFF_PADDING}他没有回头。${DIFF_PADDING}`, after: `${DIFF_PADDING}他回头了。${DIFF_PADDING}`}}},
            {id: "split", label: "两栏（宽度不到 700 时退回行内）", input: {model: {mode: "split"}, props: {label: "正文/第三章 雨夜.md", before: DIFF_LINES.slice(0, 6).join("\n"), after: [DIFF_LINES[0]!, "新加的一段。", DIFF_LINES[1]!, "第 3 段：夜里的雨停了。", DIFF_LINES[3]!, DIFF_LINES[5]!].join("\n")}}},
            {id: "new-file", label: "新文件", input: {model: {}, props: {label: "设定/人物.md", before: "", after: "陈砚：药铺学徒。\n卖炭人：巷口的老人。"}}},
            {id: "unchanged", label: "没有改动", input: {model: {}, props: {before: "同一段文字。", after: "同一段文字。"}}},
            {id: "too-different", label: "太大的改动只标到行", input: {model: {}, props: {before: "甲乙丙丁".repeat(120), after: "子丑寅卯".repeat(120)}}},
        ],
        subject: nbUiSubject("DiffView"),
    }),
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
    defineSubjectFixture<typeof Chip>({
        component: "Chip",
        events: ["remove"],
        class: "p-2",
        slotPresets: {default: () => "玄幻"},
        scenes: [
            {id: "removable", label: "可移除（缺省 sm、中性）", input: {props: {removable: true, removeLabel: "移除 玄幻"}, slots: {default: true}}},
            {id: "xs", label: "最小号（24px，筛选摘要条用）", input: {props: {removable: true, removeLabel: "移除 玄幻", size: "xs"}, slots: {default: true}}},
            {id: "accent", label: "强调色", input: {props: {removable: true, removeLabel: "移除 玄幻", tone: "accent"}, slots: {default: true}}},
            {id: "accent-xs", label: "强调色、最小号", input: {props: {removable: true, removeLabel: "移除 玄幻", tone: "accent", size: "xs"}, slots: {default: true}}},
            {id: "pill", label: "胶囊形", input: {props: {removable: true, removeLabel: "移除 玄幻", shape: "pill"}, slots: {default: true}}},
            {id: "category", label: "分类色", input: {props: {removable: true, removeLabel: "移除 玄幻", color: "#79519a"}, slots: {default: true}}},
            {id: "category-pill", label: "分类色、胶囊形", input: {props: {removable: true, removeLabel: "移除 玄幻", color: "#d9a520", shape: "pill"}, slots: {default: true}}},
            {id: "static", label: "静态（不可移除，不是按钮）", input: {props: {}, slots: {default: true}}},
            {id: "english", label: "英文（读屏名称：Remove Fantasy）", input: {props: {removable: true, removeLabel: "Remove Fantasy", size: "xs"}, slots: {default: true}}},
        ],
        subject: nbUiSubject("Chip"),
    }),
    defineSubjectFixture<typeof CornerBadge>({
        component: "CornerBadge",
        class: "p-4",
        slotPresets: {
            default: () => h(NbButton, {size: "sm", variant: "secondary", iconClass: "i-lucide-panel-right"}, () => "侧栏"),
        },
        scenes: [
            {id: "count", label: "文字按钮角上一个计数", input: {props: {count: 1, tone: "danger"}, slots: {default: true}}},
            {id: "none", label: "没有计数：与按钮一样大", input: {props: {count: null}, slots: {default: true}}},
            {id: "overflow", label: "超过 99 写 99+", input: {props: {count: 128}, slots: {default: true}}},
            {id: "dot", label: "圆点", input: {props: {dot: true}, slots: {default: true}}},
        ],
        subject: nbUiSubject("CornerBadge"),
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
    defineSubjectFixture<typeof DescriptionList>({
        component: "DescriptionList",
        class: "w-full max-w-[480px]",
        slotPresets: {
            // 值插槽的示例：“状态”一行前加一个徽标，其余行照常画值。
            value: (_scene, {item}) => item.key === "status" ? h("span", {class: "inline-flex items-center gap-1.5"}, [h(NbBadge, {tone: "info", variant: "soft", size: "sm", dot: true}, () => "更新中"), item.value]) : item.value,
        },
        scenes: [
            {id: "default", label: "一列，值可折行", input: {props: {items: [{label: "类别", value: "功能建议"}, {label: "标题", value: "导出时能不能保留脚注"}, {label: "正文", value: "第一段。\n第二段写得很长很长很长，用来看值折成几行时键还停在第一行。"}, {label: "联系方式", value: "未留", empty: true}]}}},
            {id: "two-columns", label: "两列（容器窄于 360px 退成一列）", input: {props: {columns: 2, items: [{label: "系统", value: "Linux 6.12"}, {label: "版本", value: "1.4.2"}, {label: "语言", value: "zh-CN"}, {label: "窗口", value: "1440 × 900"}, {label: "主题", value: "nbook · 亮色"}]}}},
            {id: "label-width", label: "键列定宽", input: {props: {labelWidth: "72px", items: [{label: "类别", value: "功能建议"}, {label: "联系方式", value: "someone@example.com"}]}}},
            {id: "english-long", label: "英文长串（390 宽看折行）", input: {props: {items: [{label: "Category", value: "Feature request"}, {label: "Body", value: "Please keep footnotes when exporting a chapter to plain text, including those nested in blockquotes."}, {label: "Path", value: "/home/someone/Documents/novels/long-night/chapters/chapter-03-rain-on-the-harbour-draft-2.md"}]}}},
            {id: "empty", label: "空", input: {props: {items: []}}},
            {id: "value-slot", label: "值插槽：某一行的值前放徽标；两行键相同靠 key 区分", input: {props: {items: [{key: "version", label: "版本", value: "1.2.0"}, {key: "status", label: "状态", value: "1.2.1 下载完成"}, {key: "source-a", label: "来源", value: "官方市场"}, {key: "source-b", label: "来源", value: "https://example.com/plugin.nbpkg"}]}, slots: {value: true}}},
        ],
        subject: nbUiSubject("DescriptionList"),
    }),
    defineSubjectFixture<typeof ListRow>({
        component: "ListRow",
        class: "w-full max-w-[520px]",
        events: ["activate"],
        slotPresets: {
            default: () => "导出时能不能保留脚注（Keep footnotes when exporting a chapter to plain text）",
            subtitle: () => [h(NbBadge, {tone: "neutral", size: "sm"}, () => "功能建议"), h("span", "第三章 雨夜.md"), h("span", "已读 3 次")],
            meta: () => h("span", "12:30"),
            actions: () => h(NbIconButton, {size: "xs", title: "更多", ariaLabel: "更多"}, () => h("span", {class: "i-lucide-ellipsis h-4 w-4"})),
        },
        scenes: [
            {id: "plain", label: "只有标题", input: {props: {}, slots: {default: true}}},
            {id: "full", label: "标题、副行、右列、行末操作", input: {props: {}, slots: {default: true, subtitle: true, meta: true, actions: true}}},
            {id: "interactive", label: "整行可点、分隔线", input: {props: {interactive: true, divider: true}, slots: {default: true, subtitle: true, meta: true, actions: true}}},
            {id: "narrow-wrap", label: "中英混排的长标题（390 宽时右列落到第二行）", input: {props: {interactive: true}, slots: {default: true, subtitle: true, meta: true, actions: true}}},
        ],
        subject: nbUiSubject("ListRow"),
    }),
    defineSubjectFixture<typeof ListGroup>({
        component: "ListGroup",
        // 两侧留 8px：行的 bleed 悬停底色向外长出这一截，容器要给它不裁切的地方。
        class: "w-full max-w-[520px] px-2",
        slotPresets: {
            default: () => ["导出时能不能保留脚注", "夜间主题下滚动条太亮", "窗口缩得很窄时按钮溢出"].map((title, index) => h(NbListRow, {interactive: true, bleed: true, divider: true, key: title}, {default: () => title, subtitle: () => h("span", `第 ${String(index + 1)} 条`), meta: () => h("span", "12:3" + String(index))})),
            actions: () => h(NbButton, {size: "xs", variant: "ghost"}, () => "全部放弃"),
        },
        scenes: [
            {id: "default", label: "标题、数量、操作与三行", input: {props: {title: "正在发送", count: 3}, slots: {default: true, actions: true}}},
            {id: "title-only", label: "只有标题（空组）", input: {props: {title: "已发送"}}},
        ],
        subject: nbUiSubject("ListGroup"),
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
    defineSubjectFixture<typeof Breadcrumb>({
        component: "Breadcrumb",
        events: ["click"],
        scenes: [
            {id: "default", label: "三级", input: {props: {items: [{label: "长夜行", iconClass: "i-lucide-book"}, {label: "第二卷"}, {label: "第十七章 雪线", current: true}]}}},
            {id: "long", label: "很多级", input: {props: {items: ["manuscript", "第二卷", "上部", "雪线", "草稿", "第十七章 雪线（修订三）"].map((label, index, all) => ({label, current: index === all.length - 1}))}}},
        ],
        subject: nbUiSubject("Breadcrumb"),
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
    defineSubjectFixture<typeof Pagination>({
        component: "Pagination",
        scenes: [
            {id: "few", label: "5 页", input: {props: {pageCount: 5}, model: {modelValue: 2}}},
            {id: "many-first", label: "100 页的第 1 页", input: {props: {pageCount: 100}, model: {modelValue: 1}}},
            {id: "many-middle", label: "100 页的第 50 页", input: {props: {pageCount: 100}, model: {modelValue: 50}}},
            {id: "many-last", label: "100 页的第 100 页", input: {props: {pageCount: 100}, model: {modelValue: 100}}},
            {id: "single", label: "只有 1 页", input: {props: {pageCount: 1}, model: {modelValue: 1}}},
            {id: "disabled", label: "整条不可用", input: {props: {pageCount: 65, disabled: true}, model: {modelValue: 1}}},
        ],
        subject: nbUiSubject("Pagination"),
    }),
    defineSubjectFixture<typeof Tree>({
        component: "Tree",
        events: ["select"],
        class: "h-full w-full",
        scenes: [
            {id: "card", label: "卡片面", input: {props: {items: TREE_ITEMS, surface: "card"}, model: {modelValue: "scene-2", expanded: ["outline", "act-1"]}}},
            {id: "plain", label: "平面、多选", input: {props: {items: TREE_ITEMS, surface: "plain", multiple: true}, model: {modelValue: ["shen-yu", "lin-wan"], expanded: ["characters"]}}},
            {id: "disabled", label: "禁用", input: {props: {items: TREE_ITEMS, surface: "card", disabled: true}, model: {modelValue: "act-1", expanded: ["outline"]}}},
        ],
        subject: nbUiSubject("Tree"),
    }),
];
