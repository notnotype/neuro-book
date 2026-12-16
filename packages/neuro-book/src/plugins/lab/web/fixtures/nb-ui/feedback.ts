/** nb-ui 反馈与浮层类（`feedback/`）的场景。`NotificationStack` 由夹具自建一份队列传给它，不碰模块级的缺省队列。 */

import {h} from "vue";

import {Button as NbButton, DropdownMenu as NbDropdownMenu, Input as NbInput, Textarea as NbTextarea, Tooltip as NbTooltip} from "@notnotype/nb-ui/components";
import type {AlertDialog, AnchoredPopover, Banner, ContextMenu, DetailDialog, ModalDialog, Drawer, FloatingWindow, ImagePreviewDialog, InfoTip, InlineNotice, Notification, NotificationStack, ObjectHeader, Popover, QuickPick, SidePanel, SuggestionMenu, SuggestionMenuGroup, Tooltip} from "@notnotype/nb-ui/components";

import {defineLabFixture} from "../define";
import type {LabFixture} from "../define";
import {defineSubjectFixture} from "../subject-fixture";
import {nbUiSubject} from "./shared";

const trigger = (label: string) => () => h(NbButton, {variant: "secondary", size: "sm"}, () => label);
const paragraph = (text: string) => () => h("p", {class: "max-w-[280px] text-sm leading-relaxed"}, text);

/** 预览用的占位图（SVG），宽高写在图里，浏览器读得到原始尺寸。 */
function placeholderImage(width: number, height: number, color: string, label: string): string {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${String(width)}" height="${String(height)}"><rect width="100%" height="100%" rx="12" fill="${color}"/><text x="50%" y="55%" font-size="${String(Math.round(height / 6))}" text-anchor="middle" fill="white">${label}</text></svg>`;
    return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

const CONTEXT_ITEMS = [
    {label: "打开", iconClass: "i-lucide-file-text", shortcut: "Enter"},
    {label: "在新组打开", iconClass: "i-lucide-columns-2"},
    {separator: true},
    {label: "移动到", iconClass: "i-lucide-folder-input", children: [{label: "第一卷"}, {label: "第二卷"}, {label: "归档", disabled: true}]},
    {label: "重命名", iconClass: "i-lucide-pencil", shortcut: "F2"},
    {separator: true},
    {label: "删除", iconClass: "i-lucide-trash-2", tone: "danger" as const, shortcut: "Del"},
];

const SUGGESTION_GROUPS: SuggestionMenuGroup[] = [
    {id: "chapters", label: "正文", items: [
        {id: "c1", label: "第一章 渡口", iconClass: "i-lucide-file-text", hint: "正文/第一章.md"},
        {id: "c2", label: "第二章 旧钟", iconClass: "i-lucide-file-text", hint: "正文/第二章.md"},
        {id: "c20", label: "第二十章 回信", iconClass: "i-lucide-file-text", hint: "正文/第二十章.md"},
    ]},
    {id: "settings", label: "设定", items: [
        {id: "s1", label: "钟表铺", iconClass: "i-lucide-map-pin", hint: "设定/地点/钟表铺.md"},
        {id: "s2", label: "林雪", iconClass: "i-lucide-user", hint: "设定/人物/林雪.md"},
        {id: "s3", label: "旧档案（只读）", iconClass: "i-lucide-lock", disabled: true},
    ]},
];
/** `$` 菜单的样子：未初始化的 Skill 画警告色的下载图标，正在初始化的转圈；每行都留出状态列。 */
const SUGGESTION_STATUS: SuggestionMenuGroup[] = [
    {id: "recent", label: "最近用过", items: [{id: "style-guide", label: "style-guide", iconClass: "i-lucide-sparkles", hint: "按本书的文风规则改写一段：人称、时态、对白格式与禁用词"}]},
    {id: "all", label: "全部", items: [
        {id: "chapter-summary", label: "chapter-summary", iconClass: "i-lucide-sparkles", hint: "给一章写三五句提要"},
        {id: "epub-export", label: "epub-export", iconClass: "i-lucide-sparkles", hint: "把选中的章节导成 EPUB，带目录、封面与脚注", status: {label: "未初始化", iconClass: "i-lucide-download", tone: "warning"}},
        {id: "tts-preview", label: "tts-preview", iconClass: "i-lucide-sparkles", hint: "用本机的语音合成朗读选中的一段", status: {label: "正在初始化", busy: true}},
        {id: "voice-check", label: "voice-check", iconClass: "i-lucide-sparkles", hint: "逐段检查叙述视角有没有串"},
    ]},
];
/** 时间栏的候选行：第二行说明，当前行行尾画回车键帽。 */
const SUGGESTION_TIME: SuggestionMenuGroup[] = [
    {id: "relative", label: "相对某一拍", items: [
        {id: "after", label: "之后", description: "第 3 章 · 星瑾回到家", activeHint: "↵"},
        {id: "before", label: "之前", description: "第 2 章 · 旧魔偶停摆", activeHint: "↵"},
        {id: "same-day", label: "同一天", description: "与前一拍同日", activeHint: "↵"},
        {id: "none", label: "没有可参照的拍", description: "这一场还没有别的拍", disabled: true},
    ]},
];
const SUGGESTION_LONG: SuggestionMenuGroup[] = [{id: "chapters", items: Array.from({length: 30}, (_, index) => ({id: `ch-${String(index + 1)}`, label: `第 ${String(index + 1)} 章`, iconClass: "i-lucide-file-text", hint: `正文/第${String(index + 1)}章.md`}))}];
const SUGGESTION_BASE = {label: "引用候选", loadingText: "正在查找…", emptyText: "没有匹配的文件"};

const QUICK_ITEMS = [
    {id: "open-project", label: "打开项目", category: "项目", iconClass: "i-lucide-folder-open", shortcut: "Ctrl+O", labelMatches: [[0, 2]] as const},
    {id: "new-chapter", label: "新建章节", category: "文件", iconClass: "i-lucide-file-plus", shortcut: "Ctrl+N"},
    {id: "toggle-panel", label: "显示或隐藏面板", category: "视图", description: "底部面板", shortcut: "Ctrl+J"},
    {id: "export", label: "导出为 EPUB", category: "文件", disabled: true, description: "还没有导出插件"},
];

const CHAPTER_ITEMS = Array.from({length: 60}, (_, index) => ({
    id: `chapter-${String(index + 1)}`,
    label: `第 ${String(index + 1)} 章`,
    category: index < 30 ? "第一卷 雾港" : "第二卷 雪线",
    iconClass: "i-lucide-file-text",
}));

/** 诊断原文样例（w00028 t04）：一行很长，看横向滚动；长版本看块内纵向滚动与截断说明。 */
const DIAGNOSTIC = [
    "EditorSaveError: EACCES: permission denied, open '/books/长夜行/第三章.md'",
    "    code: workspace.file-write-denied",
    "    at saveFile (editor/shared/files.ts:88:13)",
    "    at runCommand (commands/shared/registry.ts:353:9)",
    "    request: PUT /api/nbook.files/raw/%E9%95%BF%E5%A4%9C%E8%A1%8C/%E7%AC%AC%E4%B8%89%E7%AB%A0.md?revision=4f2a9c1e0b7d -> 500 Internal Server Error",
    "    trace: 4f2a9c1e",
].join("\n");
const LONG_DIAGNOSTIC = [DIAGNOSTIC, ...Array.from({length: 60}, (_, index) => `    at frame${String(index + 1)} (plugins/example/web/module-${String(index + 1)}.ts:${String(10 + index)}:5)`)].join("\n");

export const feedbackFixtures: LabFixture[] = [
    defineLabFixture<typeof ModalDialog>({
        component: "ModalDialog",
        slots: ["default", "header-extra", "footer", "footer-leading"],
        scenes: [
            {id: "default", label: "确认与取消", input: {props: {title: "从书架移除", size: "default", showFooter: true, showCancel: true, confirmLabel: "移除", cancelLabel: "取消", closable: true, closeOnEsc: true, closeOnOverlay: true}, model: {open: true}, slots: {default: true, "header-extra": true}}},
            {id: "busy", label: "提交中", input: {props: {title: "正在移除", size: "default", showFooter: true, busy: true, confirmLabel: "移除"}, model: {open: true}, slots: {default: true}}},
            {id: "large", label: "大号、不带页脚", input: {props: {title: "导入素材", size: "lg", showFooter: false, overlayType: "blur"}, model: {open: true}, slots: {default: true}}},
            {id: "with-select", label: "里面放下拉（下拉要在对话框之上）", input: {props: {title: "新建作品", size: "md", showFooter: true, showCancel: true}, model: {open: true}, slots: {default: true}}},
            {id: "stacked", label: "叠一层（后开的在上面）", input: {props: {title: "新建作品", size: "md", showFooter: true, showCancel: true}, model: {open: true}, slots: {default: true}}},
            {id: "custom-footer", label: "自定义页脚", input: {props: {title: "新建作品", size: "md"}, model: {open: true}, slots: {default: true, footer: true}}},
            {id: "status-wide", label: "页脚状态行：宽的框（错误带动作）", input: {props: {title: "发送反馈", size: "md", showFooter: true, showCancel: true, confirmLabel: "发送", status: "正在发送的已满 20 条，先放弃一条再发", statusAction: "查看正在发送"}, model: {open: true}, slots: {default: true}}},
            {id: "status-narrow", label: "页脚状态行：窄的框（有错误时在按钮上方长出一行）", input: {props: {title: "发送反馈", size: "sm", showFooter: true, showCancel: true, confirmLabel: "发送", status: "正在发送的已满 20 条，先放弃一条再发", statusAction: "查看正在发送"}, model: {open: true}, slots: {default: true}}},
            {id: "status-narrow-english", label: "页脚状态行：窄的框、英文（390 宽）", input: {props: {title: "Send feedback", size: "default", showFooter: true, showCancel: true, cancelLabel: "Cancel", confirmLabel: "Send", status: "You already have 20 messages waiting to send. Discard one before sending another.", statusAction: "View pending"}, model: {open: true}, slots: {default: true}}},
            {id: "footer-leading", label: "页脚左缘放按钮（上一步）", input: {props: {title: "新建作品", size: "md", showFooter: true, showCancel: true, confirmLabel: "下一步", status: ""}, model: {open: true}, slots: {default: true, "footer-leading": true}}},
            {id: "footer-leading-narrow", label: "页脚左缘按钮、窄框、英文按钮与错误（390 宽）", input: {props: {title: "New work", size: "sm", showFooter: true, showCancel: true, cancelLabel: "Cancel", confirmLabel: "Continue", status: "That name is already taken. Choose another one.", statusAction: "Show"}, model: {open: true}, slots: {default: true, "footer-leading": true}}},
            {id: "closed", label: "关闭（用控制区打开）", input: {props: {title: "从书架移除", size: "sm", showFooter: true}, model: {open: false}, slots: {default: true}}},
        ],
        load: async () => (await import("./ModalDialogFixture.vue")).default,
    }),
    defineSubjectFixture<typeof DetailDialog>({
        component: "DetailDialog",
        writeBack: {"update:open": {layer: "model", key: "open"}},
        scenes: [
            {id: "default", label: "保存失败的诊断原文", input: {props: {title: "文件没有保存：详情", detail: DIAGNOSTIC}, model: {open: true}}},
            {id: "long", label: "很长、被截断的原文（块内滚动）", input: {props: {title: "布局没有保存：详情", detail: LONG_DIAGNOSTIC, truncated: true}, model: {open: true}}},
            {id: "untitled", label: "通知没有标题时", input: {props: {title: "详情", detail: "SyntaxError: Unexpected token '}' in settings.json at line 12"}, model: {open: true}}},
        ],
        subject: nbUiSubject("DetailDialog"),
    }),
    defineSubjectFixture<typeof ImagePreviewDialog>({
        component: "ImagePreviewDialog",
        writeBack: {"update:open": {layer: "model", key: "open"}},
        scenes: [
            {id: "default", label: "一张大图：按原尺寸，放不下就缩小", input: {props: {src: placeholderImage(1600, 1000, "#1e66f5", "1600 × 1000"), alt: "第十七章 雪线 · 插图.png", downloadName: "插图.png"}, model: {open: true}}},
            {id: "small-enlarged", label: "128 像素的表情放大到 320，带复制写法", input: {props: {src: placeholderImage(128, 128, "#40a02b", "开心"), alt: "开心 · 星璃", minSize: 320, copyText: ":lyra/开心:", copyLabel: "复制写法"}, model: {open: true}}},
            {id: "failed", label: "读不出来：原因与重试", input: {props: {src: "data:image/png;base64,AAAA", alt: "坏掉的图片.png"}, model: {open: true}}},
            {id: "long-english", label: "长英文标题与复制按钮，标题截断", input: {props: {src: placeholderImage(96, 96, "#ea76cb", "Shy"), alt: "Shy · A very long sticker pack display name that has to be truncated", minSize: 320, copyText: ":lyra-long/shy:", copyLabel: "Copy code"}, model: {open: true}}},
        ],
        subject: nbUiSubject("ImagePreviewDialog"),
    }),
    defineLabFixture<typeof FloatingWindow>({
        component: "FloatingWindow",
        slots: ["default", "footer"],
        scenes: [
            {id: "default", label: "可拖动，点外面不关", input: {props: {title: "新建作品", closable: true}, model: {open: true, width: 560}, slots: {default: true, footer: true}}},
            {id: "headerless", label: "没有标题栏，关闭按钮在右上角，留白可拖", input: {props: {title: "素材", closable: true, showHeader: false, showFooter: false}, model: {open: true, width: 480}, slots: {default: true}}},
            {id: "resizable", label: "可缩放", input: {props: {title: "素材预览", closable: true, showFooter: false, resizable: true, minWidth: 360, minHeight: 240}, model: {open: true, width: 640, height: 420}, slots: {default: true}}},
            {id: "flush", label: "编辑器型：正文贴满窗宽，属性带铺底；保存先禁用", input: {props: {title: "编辑场景", closable: true, flush: true, showCancel: true, confirmLabel: "保存", confirmDisabled: true}, model: {open: true, width: 640}, slots: {default: true}}},
            {id: "object", label: "对象窗口的抬头：种类、名字、一句话，属性带里的色板带名字", input: {props: {title: "编辑剧情线", kind: "剧情线", closable: true, flush: true, showCancel: true, confirmLabel: "保存", dirty: false}, model: {open: true, width: 580}, slots: {default: true}}},
            {id: "object-plain", label: "对象窗口，不贴满窗宽：抬头不自带留白，用面板的内边距", input: {props: {title: "编辑剧情线", kind: "剧情线", closable: true, showCancel: true, confirmLabel: "保存", dirty: false}, model: {open: true, width: 520}, slots: {default: true}}},
            {id: "object-narrow", label: "对象窗口，窄：留白退回一档，按钮平分整行", input: {props: {title: "编辑剧情线", kind: "剧情线", closable: true, flush: true, showCancel: true, confirmLabel: "保存", dirty: false}, model: {open: true, width: 400}, slots: {default: true}}},
        ],
        load: async () => (await import("./FloatingWindowFixture.vue")).default,
    }),
    defineLabFixture<typeof AlertDialog>({
        component: "AlertDialog",
        scenes: [
            {id: "danger", label: "危险操作", input: {props: {title: "删除「第十七章 雪线」？", description: "文件会移到系统回收站，编辑器里未保存的修改一并丢弃。", confirmLabel: "删除", tone: "danger"}, model: {open: true}}},
            {id: "neutral", label: "普通确认", input: {props: {title: "外部修改", description: "磁盘上的文件已被其它程序改动，覆盖会丢掉那些改动。", confirmLabel: "覆盖", cancelLabel: "重新载入", tone: "neutral"}, model: {open: true}}},
            {id: "alternate", label: "第三个出口", input: {props: {title: "关闭前存储「第十七章 雪线」？", description: "不存储的话，这次的修改会丢掉。", confirmLabel: "存储", cancelLabel: "取消", alternateLabel: "不存储", tone: "neutral"}, model: {open: true}}},
            {id: "run", label: "在框里等结果", input: {props: {title: "吊销这个密钥？", description: "用它的客户端会立刻连不上。", confirmLabel: "吊销"}, model: {open: true}}},
            {id: "run-fails", label: "失败留着，原因写在正文里", input: {props: {title: "删除「第十七章 雪线」？", description: "文件会移到系统回收站。", confirmLabel: "删除"}, model: {open: true}}},
            {id: "wide", label: "宽档（480px）：带版本的属性行，按钮仍平分整行", input: {props: {title: "更新“星桥”？", description: "新版本会在下次启动时生效；更新期间插件的页面暂不可用。", confirmLabel: "更新", tone: "neutral", size: "wide"}, model: {open: true}}},
            {id: "long-english", label: "长英文按钮（390 宽看换行）", input: {props: {title: "Discard the unsaved changes in “Chapter Seventeen”?", description: "Your edits since the last save will be lost.", confirmLabel: "Discard changes", cancelLabel: "Keep editing", alternateLabel: "Save a copy"}, model: {open: true}}},
        ],
        load: async () => (await import("./AlertDialogFixture.vue")).default,
    }),
    defineLabFixture<typeof ContextMenu>({
        component: "ContextMenu",
        scenes: [
            {id: "default", label: "图标、快捷键、子菜单与危险项", input: {props: {x: 0, y: 0, items: CONTEXT_ITEMS}, model: {open: false}}},
            {id: "open", label: "一打开就显示", input: {props: {x: 240, y: 180, items: CONTEXT_ITEMS}, model: {open: true}}},
        ],
        load: async () => (await import("./ContextMenuFixture.vue")).default,
    }),
    defineSubjectFixture<typeof Drawer>({
        component: "Drawer",
        rootless: true,
        slotPresets: {trigger: trigger("打开抽屉"), default: paragraph("抽屉里的内容：章节的修订历史、批注或素材。"), header: paragraph("第一卷 · 共 12 章")},
        scenes: [
            {id: "right", label: "右侧", input: {props: {direction: "right", title: "修订历史", description: "最近 20 次保存", handle: false}, model: {open: false}, slots: {trigger: true, default: true}}},
            {id: "bottom", label: "底部（带把手）", input: {props: {direction: "bottom", title: "批注", handle: true}, model: {open: true}, slots: {trigger: true, default: true}}},
            {id: "touch", label: "触控关闭按钮、自定义标题区", input: {props: {direction: "left", title: "目录", closeSize: "touch"}, model: {open: true}, slots: {trigger: true, default: true, header: true}}},
        ],
        subject: nbUiSubject("Drawer"),
    }),
    defineSubjectFixture<typeof SidePanel>({
        component: "SidePanel",
        rootless: true,
        slotPresets: {
            trigger: trigger("和星璃聊"),
            // 长文字与输入框：在真实浏览器里拖选文字、在输入框里拖动，面板不动。
            default: () => h("div", {class: "flex h-full flex-col gap-3 p-4 text-sm leading-relaxed select-text"}, [
                h("p", "雪线以北的驿站里，一个守灯人等一封永远不会来的信。他把灯放低一些，雪落在灯罩上，化成一圈细细的水痕。"),
                h("p", "远处的狗叫了两声，又安静下来。火车没有停，只是慢了下来。"),
                h("textarea", {class: "mt-auto min-h-[72px] rounded border border-[var(--divider)] bg-transparent p-2", placeholder: "输入消息"}),
            ]),
        },
        scenes: [
            {id: "closed", label: "关着（点按钮打开）", input: {props: {label: "星璃", width: "420px"}, model: {open: false}, slots: {trigger: true, default: true}}},
            {id: "open", label: "开着", input: {props: {label: "星璃", width: "420px"}, model: {open: true}, slots: {trigger: true, default: true}}},
        ],
        subject: nbUiSubject("SidePanel"),
    }),
    defineSubjectFixture<typeof Popover>({
        component: "Popover",
        // `tooltip` 场景把提示直接夹在触发器与按钮之间（nb-ui Tooltip 同名 .md 的“放在别的触发器里”）。
        slotPresets: {
            trigger: (scene) => (scene === "tooltip" ? h(NbTooltip, {text: "今天还差 1760 字"}, trigger("字数目标")) : trigger("字数目标")()),
            default: (scene) => scene === "nested-menu"
                ? h(NbDropdownMenu, {items: [{id: "a", label: "放到第一卷"}, {id: "b", label: "放到第二卷"}]}, {default: () => h(NbButton, {size: "sm"}, () => "选一卷")})
                : paragraph("今天的目标：3000 字。已写 1240 字。")(),
            "header-extra": () => "2 拍",
            "footer-leading": () => h(NbButton, {variant: "ghost", size: "sm"}, () => "不再提示"),
            footer: () => [h(NbButton, {variant: "secondary", size: "sm"}, () => "取消"), h(NbButton, {variant: "primary", size: "sm"}, () => "合成")],
        },
        scenes: [
            {id: "default", label: "点击打开", input: {props: {side: "bottom", align: "start", arrow: true, modal: false}, model: {open: false}, slots: {trigger: true, default: true}}},
            {id: "open", label: "已打开（上方）", input: {props: {side: "top", align: "center", arrow: false}, model: {open: true}, slots: {trigger: true, default: true}}},
            {id: "tooltip", label: "触发按钮带悬停提示", input: {props: {side: "bottom", align: "start", arrow: false}, model: {open: false}, slots: {trigger: true, default: true}}},
            {id: "structured", label: "头、身、脚：标题与概况、脚左次要入口、脚右按钮", input: {props: {side: "bottom", align: "start", title: "合成一场", arrow: false}, model: {open: true}, slots: {trigger: true, default: true, "header-extra": true, "footer-leading": true, footer: true}}},
            {id: "structured-footer-only", label: "只有脚：没有标题与概况", input: {props: {side: "bottom", align: "start", arrow: false}, model: {open: true}, slots: {trigger: true, default: true, footer: true}}},
            {id: "arrow-bottom", label: "小尖验证：下方", input: {props: {side: "bottom", align: "center", arrow: true}, model: {open: true}, slots: {trigger: true, default: true}}},
            {id: "nested-menu", label: "气泡里嵌下拉菜单：选中一项后立即按 Esc，气泡也要关掉", input: {props: {side: "bottom", align: "start", arrow: false}, model: {open: false}, slots: {trigger: true, default: true}}},
            {id: "arrow-right", label: "小尖验证：右侧", input: {props: {side: "right", align: "center", arrow: true}, model: {open: true}, slots: {trigger: true, default: true}}},
        ],
        subject: nbUiSubject("Popover"),
    }),
    defineSubjectFixture<typeof Tooltip>({
        component: "Tooltip",
        slotPresets: {default: trigger("悬停看提示")},
        scenes: [
            {id: "top", label: "上方", input: {props: {text: "保存（Ctrl+S）", side: "top", delay: 300}, slots: {default: true}}},
            {id: "right", label: "右侧、长文字", input: {props: {text: "这一条提示故意写得比较长，用来看提示框的最大宽度与换行。", side: "right", delay: 0}, slots: {default: true}}},
            {id: "disabled", label: "禁用", input: {props: {text: "不会出现", side: "top", disabled: true}, slots: {default: true}}},
        ],
        subject: nbUiSubject("Tooltip"),
    }),
    defineSubjectFixture<typeof InfoTip>({
        component: "InfoTip",
        scenes: [
            {id: "default", label: "字段说明", input: {props: {text: "目录不存在会在新建时一并创建。", side: "top"}}},
            {id: "long", label: "长说明、右侧", input: {props: {text: "作品色只落在封面上：作者指定了就用它，没有时按作品在八档色相里取一档，卡片本身不带色条。", label: "主题色说明", side: "right"}}},
        ],
        subject: nbUiSubject("InfoTip"),
    }),
    defineSubjectFixture<typeof Notification>({
        component: "Notification",
        events: ["action", "dismiss", "detail"],
        class: "w-full max-w-[420px]",
        scenes: [
            {id: "info", label: "信息", input: {props: {tone: "info", title: "已切换到项目「长夜行」", message: "上次的标签与展开的目录已恢复。", dismissible: true, closeLabel: "关闭"}}},
            {id: "success", label: "成功", input: {props: {tone: "success", title: "已保存", message: "第十七章 雪线", dismissible: true}}},
            {id: "warning", label: "警告与操作", input: {props: {tone: "warning", title: "布局没保存上", message: "存储暂时不可用，修改只在这个窗口里。", actionLabel: "重试", dismissible: true}}},
            {id: "error", label: "错误", input: {props: {tone: "danger", title: "保存失败", message: "磁盘已满（ENOSPC）。", actionLabel: "重试", dismissible: false}}},
            {id: "detail", label: "错误、重试与详情", input: {props: {tone: "danger", title: "文件没有保存", message: "没有写入权限，第三章仍是上次保存的内容。", actionLabel: "重试", hasDetail: true, dismissible: true}}},
            {id: "detail-only", label: "只有详情、长正文", input: {props: {tone: "warning", title: "没能移动 3 个文件", message: "目标目录里已有同名文件：第一章.md、第二章.md、设定/人物.md；其余文件已移动。", hasDetail: true, dismissible: true}}},
            {id: "progress", label: "确定进度", input: {props: {tone: "info", title: "正在统计字数", message: "已统计 2 部，共 6 部", progress: 33, dismissible: true}}},
            {id: "indeterminate", label: "不确定进度", input: {props: {tone: "info", title: "正在连接", message: "等待服务端回应…", progress: null, dismissible: true}}},
            {id: "neutral", label: "中性：一件请用户做的事", input: {props: {tone: "neutral", title: "2026 冬季写作体验调查", message: "5 道题，不包含账号、设备或安装标识。", actionLabel: "参加", dismissible: true}}},
            {id: "neutral-en", label: "中性，英文", input: {props: {tone: "neutral", title: "Winter 2026 writing survey", message: "5 questions. No account, device or install identifier is included.", actionLabel: "Take part", dismissible: true}}},
        ],
        subject: nbUiSubject("Notification"),
    }),
    defineLabFixture<typeof NotificationStack>({
        component: "NotificationStack",
        scenes: [
            {id: "bottom-right", label: "右下", input: {props: {position: "bottom-right"}}},
            {id: "bottom-center", label: "底部居中", input: {props: {position: "bottom-center"}}},
            {id: "top-right", label: "右上", input: {props: {position: "top-right"}}},
            {id: "detail", label: "带详情（点“详情”开对话框）", input: {props: {position: "bottom-right"}}},
            {id: "six", label: "六条：只显示最新 4 条，其余折叠", input: {props: {position: "bottom-right"}}},
            {id: "top-right-six", label: "右上、六条（折叠小条仍在列顶）", input: {props: {position: "top-right"}}},
        ],
        load: async () => (await import("./NotificationStackFixture.vue")).default,
    }),
    defineSubjectFixture<typeof InlineNotice>({
        component: "InlineNotice",
        class: "w-full max-w-[320px] p-2",
        slotPresets: {
            default: (scene) => scene === "truncated" ? "这个名字已被另一个剧情线占用，换一个再保存，或者先到剧情线列表里把旧的那条改名"
                : scene === "english" ? "This name is already used by another storyline, pick a different one" : "名字已被另一个剧情线占用",
        },
        scenes: [
            {id: "warning", label: "缺省：警告", input: {props: {}, slots: {default: true}}},
            {id: "danger", label: "错误", input: {props: {tone: "danger"}, slots: {default: true}}},
            {id: "success", label: "成功", input: {props: {tone: "success"}, slots: {default: true}}},
            {id: "info", label: "信息", input: {props: {tone: "info"}, slots: {default: true}}},
            {id: "hidden", label: "预留位置：看不见但占着这一行", input: {props: {visible: false}, slots: {default: true}}},
            {id: "truncated", label: "超出一行：截断，悬停给全文", input: {props: {tone: "danger"}, slots: {default: true}}},
            {id: "english", label: "英文", input: {props: {tone: "danger"}, slots: {default: true}}},
        ],
        subject: nbUiSubject("InlineNotice"),
    }),
    defineSubjectFixture<typeof ObjectHeader>({
        component: "ObjectHeader",
        class: "w-full max-w-[520px] rounded-[var(--radius-panel)] border-[length:var(--border-w)] border-[var(--border-color)] bg-[var(--bg-panel)]",
        slotPresets: {
            "header-extra": () => h(NbButton, {size: "sm", variant: "secondary"}, () => "日常"),
            heading: () => h(NbInput, {variant: "inline", modelValue: "钟表铺的雨夜", "aria-label": "名字"}),
            subheading: () => h(NbTextarea, {variant: "inline", autosize: true, modelValue: "林雪第一次发现钟停在三点十分。", "aria-label": "一句话"}),
        },
        scenes: [
            {id: "default", label: "种类、名字、一句话，带关闭，自带留白", input: {props: {kind: "剧情线", closable: true, inset: true}, slots: {"header-extra": true, heading: true, subheading: true}}},
            {id: "plain", label: "不自带留白（外面的容器给）", input: {props: {kind: "场景", closable: true}, slots: {heading: true}}},
            {id: "close-disabled", label: "保存中：关闭键禁用", input: {props: {kind: "剧情线", closable: true, closeDisabled: true, inset: true}, slots: {heading: true}}},
            {id: "kind-only", label: "只有种类", input: {props: {kind: "视角", inset: true}}},
            {id: "english", label: "英文：长名字截断", input: {props: {kind: "Storyline with a very long kind label that does not fit in one line", closable: true, inset: true}, slots: {"header-extra": true, heading: true}}},
        ],
        subject: nbUiSubject("ObjectHeader"),
    }),
    defineSubjectFixture<typeof Banner>({
        component: "Banner",
        events: ["dismiss"],
        class: "w-full max-w-[640px]",
        slotPresets: {actions: () => [h(NbButton, {variant: "secondary", size: "sm"}, () => "重新载入"), h(NbButton, {variant: "secondary", size: "sm"}, () => "用我的覆盖")]},
        scenes: [
            {id: "warning", label: "已断开", input: {props: {tone: "warning", title: "已与服务端断开", message: "正在重新连接，未保存的修改留在这个窗口里。"}}},
            {id: "actions", label: "带两个动作", input: {props: {tone: "danger", message: "磁盘上的文件已被修改，和你没保存的修改冲突。"}, slots: {actions: true}}},
            {id: "info", label: "可关闭", input: {props: {tone: "info", title: "NeuroBook 已更新", message: "刷新页面后使用新版本。", dismissible: true}}},
            {id: "icon", label: "自定图标", input: {props: {tone: "info", iconClass: "i-lucide-refresh-cw", message: "后端代码已改动，重启服务后生效。"}}},
            {id: "success", label: "成功", input: {props: {tone: "success", message: "已重新连接。", dismissible: true}}},
        ],
        subject: nbUiSubject("Banner"),
    }),
    defineLabFixture<typeof AnchoredPopover>({
        component: "AnchoredPopover",
        scenes: [
            {id: "top", label: "在锚点上方", input: {props: {open: true, side: "top", anchor: null}}},
            {id: "boundary", label: "碰撞边界内（上方放不下时翻到下方）", input: {props: {open: true, side: "top", anchor: null}}},
        ],
        load: async () => (await import("./AnchoredPopoverFixture.vue")).default,
    }),
    defineLabFixture<typeof SuggestionMenu>({
        component: "SuggestionMenu",
        scenes: [
            {id: "caret", label: "贴光标（下方放得下）", input: {props: {...SUGGESTION_BASE, groups: SUGGESTION_GROUPS, activeId: "c2"}}},
            {id: "caret-bottom", label: "贴光标（下方不够时往上翻）", input: {props: {...SUGGESTION_BASE, groups: SUGGESTION_GROUPS, activeId: "c2"}}},
            {id: "caret-boundary", label: "贴光标（夹在虚线框里）", input: {props: {...SUGGESTION_BASE, groups: SUGGESTION_GROUPS, activeId: "c2"}}},
            {id: "match-width", label: "与输入框同宽", input: {props: {...SUGGESTION_BASE, groups: SUGGESTION_GROUPS, activeId: "s1"}}},
            {id: "loading", label: "加载中（已有项照常显示）", input: {props: {...SUGGESTION_BASE, groups: SUGGESTION_GROUPS.slice(0, 1), activeId: "c1", loading: true}}},
            {id: "empty", label: "没有结果", input: {props: {...SUGGESTION_BASE, groups: [], activeId: null}}},
            {id: "long", label: "长列表", input: {props: {...SUGGESTION_BASE, groups: SUGGESTION_LONG, activeId: "ch-1"}}},
            {id: "status", label: "行尾的状态图标", input: {props: {...SUGGESTION_BASE, groups: SUGGESTION_STATUS, activeId: "style-guide"}}},
            {id: "time-rows", label: "第二行说明与当前行的回车键帽", input: {props: {...SUGGESTION_BASE, groups: SUGGESTION_TIME, activeId: "after"}}},
        ],
        load: async () => (await import("./SuggestionMenuFixture.vue")).default,
    }),
    defineLabFixture<typeof QuickPick>({
        component: "QuickPick",
        scenes: [
            {id: "default", label: "命令列表", input: {props: {items: QUICK_ITEMS, title: "命令", placeholder: "输入命令名称", emptyText: "没有匹配的命令"}, model: {open: true, query: "", activeId: "open-project"}}},
            {id: "empty", label: "没有匹配", input: {props: {items: [], title: "命令", placeholder: "输入命令名称", emptyText: "没有匹配的命令"}, model: {open: true, query: "导出 PDF", activeId: null}}},
            {id: "loading", label: "加载中", input: {props: {items: [], title: "打开项目", placeholder: "输入项目名称或路径", emptyText: "没有项目", loading: true, message: "正在列出已登记的项目…"}, model: {open: true, query: "", activeId: null}}},
            {id: "long-list", label: "长列表", input: {props: {items: CHAPTER_ITEMS, title: "跳到章节", placeholder: "输入章节名", emptyText: "没有匹配的章节"}, model: {open: true, query: "", activeId: "chapter-1"}}},
        ],
        load: async () => (await import("./QuickPickFixture.vue")).default,
    }),
];
