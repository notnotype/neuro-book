/**
 * nb-ui 表单类（`form/`）的场景。`DateInput` 的值是 `YYYY-MM-DD` 字符串，与别的字段一样受控。
 */

import type {
    CheckboxGroup,
    Checkbox,
    ChoiceGroup,
    DateInput,
    Field,
    Input,
    NumberInput,
    SearchSelect,
    Select,
    TagInput,
    Textarea,
    RadioGroup,
    Slider,
    SelectOption,
} from "@notnotype/nb-ui/components";
import {h} from "vue";

import {Button as NbButton, Input as NbInput} from "@notnotype/nb-ui/components";

import type {LabFixture} from "../define";
import {defineSubjectFixture} from "../subject-fixture";
import {nbUiSubject} from "./shared";

const GENRES = [
    {value: "mystery", label: "悬疑", description: "推理、犯罪与解谜"},
    {value: "fantasy", label: "奇幻", description: "架空世界与魔法体系"},
    {value: "romance", label: "言情"},
    {value: "scifi", label: "科幻", disabled: true},
];
const SELECT_OPTIONS = [
    {value: "zh-CN", label: "简体中文", iconClass: "i-lucide-languages"},
    {value: "en-US", label: "English"},
    {value: "ja-JP", label: "日本語", description: "尚未完整翻译", disabled: true},
];
/** 导出格式：长列表（超过五项时下拉按截半高度收起）与富选项（图标、说明、状态点、禁用项）。 */
/** 可搜索下拉的模型列表：带说明、有一项停用。 */
const MODEL_OPTIONS = [
    {value: "gpt", label: "GPT-5", description: "OpenAI"},
    {value: "claude-opus", label: "Claude Opus", description: "Anthropic"},
    {value: "claude-instant", label: "Claude Instant", description: "已下线", disabled: true},
    {value: "deepseek", label: "DeepSeek V4", description: "DeepSeek"},
    {value: "qwen", label: "Qwen 3 Max", description: "阿里云"},
];

const EXPORT_FORMATS = [
    {value: "docx", label: "Word 文档（.docx）", iconClass: "i-lucide-file-text", description: "保留标题层级与批注"},
    {value: "epub", label: "EPUB 电子书（.epub）", iconClass: "i-lucide-book-open", description: "按卷生成目录"},
    {value: "md", label: "Markdown（.md）", iconClass: "i-lucide-file-code"},
    {value: "txt", label: "纯文本（.txt）", iconClass: "i-lucide-file"},
    {value: "pdf", label: "PDF 文档（暂不可用）", iconClass: "i-lucide-file-x", disabled: true, description: "排版插件还没装"},
    {value: "html", label: "网页（.html）", iconClass: "i-lucide-globe"},
    {value: "odt", label: "OpenDocument（.odt）", iconClass: "i-lucide-file-text"},
    {value: "rtf", label: "富文本（.rtf）", iconClass: "i-lucide-file-type"},
    {value: "fb2", label: "FictionBook（.fb2）", iconClass: "i-lucide-book"},
    {value: "mobi", label: "Kindle（.mobi）", iconClass: "i-lucide-tablet"},
    {value: "json", label: "结构化数据（.json）", iconClass: "i-lucide-braces"},
    {value: "csv", label: "章节统计表（.csv）", iconClass: "i-lucide-table"},
    {value: "zip", label: "整本打包（.zip）", iconClass: "i-lucide-archive"},
    {value: "nbook", label: "NeuroBook 备份（.nbook）", iconClass: "i-lucide-save"},
];
const STATUS_OPTIONS: SelectOption[] = [
    {value: "draft", label: "草稿", tone: "warning", description: "还在写"},
    {value: "review", label: "待校对", tone: "info", description: "交给编辑"},
    {value: "done", label: "定稿", tone: "success", description: "不再改动"},
];


/** 选项框的样本：问卷作答里常见的短选项（w00053 t04）。 */
const TILE_OPTIONS = [
    {value: "editor", label: "正文编辑"},
    {value: "agent", label: "Agent 对话"},
    {value: "canon", label: "设定与世界"},
    {value: "plot", label: "剧情与伏笔"},
    {value: "stats", label: "字数统计"},
];

const TILE_OPTIONS_EN = [
    {value: "editor", label: "Manuscript editing"},
    {value: "agent", label: "Agent conversations"},
    {value: "canon", label: "Setting and world"},
    {value: "plot", label: "Plot and foreshadowing"},
];

const CHOICE_APPEARANCE = [
    {value: "light", label: "浅色", iconClass: "i-lucide-sun"},
    {value: "dark", label: "深色", iconClass: "i-lucide-moon"},
    {value: "system", label: "跟随系统", iconClass: "i-lucide-monitor"},
];
const CHOICE_FONTS = [
    {value: "theme", label: "跟随主题"},
    {value: "serif", label: "宋体"},
    {value: "kai", label: "楷体"},
    {value: "sans", label: "黑体"},
];
const CHOICE_APPEARANCE_EN = [
    {value: "light", label: "Light", iconClass: "i-lucide-sun"},
    {value: "dark", label: "Dark", iconClass: "i-lucide-moon"},
    {value: "system", label: "Follow system", iconClass: "i-lucide-monitor"},
];

export const formFixtures: LabFixture[] = [
    defineSubjectFixture<typeof Input>({
        component: "Input",
        events: ["clear", "focus"],
        class: "w-full max-w-[360px]",
        slotPresets: {prefix: () => h("span", {class: "i-lucide-book-open shrink-0 text-[var(--text-muted)]", "aria-hidden": "true"})},
        scenes: [
            {id: "default", label: "默认", input: {props: {placeholder: "书名", size: "md"}, model: {modelValue: ""}}},
            {id: "search", label: "搜索、可清空", input: {props: {type: "search", placeholder: "搜组件名", iconClass: "i-lucide-search", clearable: true, size: "sm"}, model: {modelValue: "Tree"}}},
            {id: "touch", label: "触控档（44px，可清空）", input: {props: {placeholder: "书名", size: "touch", clearable: true}, model: {modelValue: "长夜行"}}},
            {id: "password", label: "密码", input: {props: {type: "password", placeholder: "API Key"}, model: {modelValue: "sk-test"}}},
            {id: "readonly", label: "只读", input: {props: {readonly: true}, model: {modelValue: "/home/writer/works/长夜行"}}},
            {id: "disabled", label: "禁用", input: {props: {disabled: true, placeholder: "不可用"}, model: {modelValue: ""}}},
            {id: "invalid", label: "出错", input: {props: {invalid: true, placeholder: "接口地址"}, model: {modelValue: "ftp://example.com"}}},
            {id: "prefix", label: "前缀插槽", input: {props: {placeholder: "书名"}, model: {modelValue: "长夜行"}, slots: {prefix: true}}},
            {id: "bare", label: "无外框（卡片里原地编辑）", input: {props: {variant: "bare", size: "sm", placeholder: "注音"}, model: {modelValue: "lín xī"}}},
            {id: "inline", label: "像正文：悬停显淡底，聚焦才是字段", input: {props: {variant: "inline", placeholder: "场景标题"}, model: {modelValue: "深夜对质"}}},
            {id: "inline-invalid", label: "像正文、出错：平时也描红边", input: {props: {variant: "inline", invalid: true, placeholder: "场景标题"}, model: {modelValue: ""}}},
        ],
        frame: "w-full px-4",
        subject: nbUiSubject("Input"),
    }),
    defineSubjectFixture<typeof DateInput>({
        component: "DateInput",
        scenes: [
            {id: "default", label: "章节的故事时间", input: {props: {}, model: {modelValue: "2025-12-21"}}},
            {id: "empty", label: "没有日期", input: {props: {}, model: {modelValue: null}}},
            {id: "bare", label: "无外框（卡片里原地编辑）", input: {props: {variant: "bare", size: "sm"}, model: {modelValue: "2025-12-21"}}},
            {id: "readonly", label: "只读", input: {props: {readonly: true}, model: {modelValue: "2025-12-21"}}},
            {id: "disabled", label: "禁用", input: {props: {disabled: true}, model: {modelValue: "2025-12-21"}}},
            {id: "invalid", label: "出错", input: {props: {invalid: true}, model: {modelValue: "2025-12-21"}}},
        ],
        subject: nbUiSubject("DateInput"),
    }),
    defineSubjectFixture<typeof TagInput>({
        component: "TagInput",
        class: "w-full max-w-[360px]",
        scenes: [
            {id: "default", label: "这一章的地点", input: {props: {}, model: {modelValue: ["青石镇", "北山"]}}},
            {id: "item-colors", label: "项按分类上色", input: {props: {itemColors: {"林雪": "#79519a", "沈舟": "#2f7d6d", "老周": "#d9a520"}}, model: {modelValue: ["林雪", "沈舟", "老周", "路人"]}}},
            {id: "empty", label: "没有项：占位", input: {props: {placeholder: "地点"}, model: {modelValue: []}}},
            {id: "wrap", label: "项多换行", input: {props: {}, model: {modelValue: ["青石镇", "北山", "渡口", "客栈二楼", "井台", "林家老宅", "沈舟的船"]}}},
            {id: "bare", label: "无外框（卡片里原地编辑）", input: {props: {variant: "bare", size: "sm"}, model: {modelValue: ["林雪", "沈舟"]}}},
            {id: "suggestions", label: "从已有人物里挑（候选）", input: {props: {suggestions: ["林雪", "沈舟", "沈母", "老周", "林家老三", "渡口的船夫"], placeholder: "参与者"}, model: {modelValue: ["林雪"]}}},
            {id: "suggestions-sm", label: "候选，小号", input: {props: {size: "sm", suggestions: ["林雪", "沈舟", "沈母", "老周"]}, model: {modelValue: ["沈舟"]}}},
            {id: "readonly", label: "只读", input: {props: {readonly: true}, model: {modelValue: ["青石镇", "北山"]}}},
            {id: "disabled", label: "禁用", input: {props: {disabled: true}, model: {modelValue: ["青石镇", "北山"]}}},
        ],
        subject: nbUiSubject("TagInput"),
    }),
    defineSubjectFixture<typeof NumberInput>({
        component: "NumberInput",
        events: ["submit"],
        class: "w-full max-w-[200px]",
        scenes: [
            {id: "default", label: "字数目标", input: {props: {min: "0", max: "20000", step: "500", title: "每日字数目标"}, model: {modelValue: "3000"}}},
            {id: "small", label: "小号", input: {props: {size: "sm", min: "1", max: "10"}, model: {modelValue: "3"}}},
            {id: "disabled", label: "禁用", input: {props: {disabled: true}, model: {modelValue: "12"}}},
            {id: "invalid", label: "出错", input: {props: {invalid: true, min: "1", max: "10"}, model: {modelValue: "99"}}},
        ],
        subject: nbUiSubject("NumberInput"),
    }),
    defineSubjectFixture<typeof Textarea>({
        component: "Textarea",
        class: "w-full max-w-[420px]",
        scenes: [
            {id: "default", label: "简介", input: {props: {placeholder: "一句话简介", rows: 4, maxlength: 200}, model: {modelValue: "港口城市终年大雾。巡夜人沈屿在灯塔熄灭的那一夜，捡到一封写给自己的信。"}}},
            {id: "empty", label: "空", input: {props: {placeholder: "一句话简介", rows: 3}, model: {modelValue: ""}}},
            {id: "small", label: "小号", input: {props: {size: "sm", rows: 3}, model: {modelValue: "港口城市终年大雾。巡夜人沈屿在灯塔熄灭的那一夜，捡到一封写给自己的信。"}}},
            {id: "touch", label: "触控档：单行 44px，随内容长高", input: {props: {size: "touch", rows: 1, autosize: true, placeholder: "写批注"}, model: {modelValue: ""}}},
            {id: "readonly", label: "只读", input: {props: {readonly: true, rows: 2}, model: {modelValue: "只读的长文本。"}}},
            {id: "invalid", label: "出错", input: {props: {invalid: true, rows: 3}, model: {modelValue: "{\n  \"broken\": \n}"}}},
            {id: "bare", label: "bare：放在已有外框的容器里原地编辑（批注卡片）", input: {props: {variant: "bare", rows: 2}, model: {modelValue: "这里节奏太快：读者还不知道两人的过去。"}}},
            {id: "bare-loose", label: "bare 松行高：lineHeight 1.7（写正文）", input: {props: {variant: "bare", rows: 3, lineHeight: "1.7"}, model: {modelValue: "客厅只开了一盏灶台灯，星瑾把蒙着灰的旧魔偶轻轻摆在两人中间，没先发火。他只是看着哥哥，等他先开口。"}}},
            {id: "autosize", label: "autosize：高度随内容增减，至多 maxRows 行再滚动", input: {props: {variant: "bare", autosize: true, rows: 1, maxRows: 4}, model: {modelValue: "第一行\n第二行\n第三行\n第四行\n第五行\n第六行"}}},
            {id: "autosize-min", label: "autosize 带框：至少 4 行，随内容长到 10 行，可拖高", input: {props: {autosize: true, minRows: 4, maxRows: 10}, model: {modelValue: "客厅只开了一盏灶台灯，星瑾把蒙着灰的旧魔偶轻轻摆在两人中间，没先发火。"}}},
            {id: "inline", label: "像正文：一句话随内容长高，聚焦才是字段", input: {props: {variant: "inline", autosize: true, rows: 1, placeholder: "一句话"}, model: {modelValue: "旧魔偶停摆后，星瑾把白车、晚饭与旧部下的疑点摊上餐桌，逼哥哥说出真相。"}}},
        ],
        frame: "w-full px-4",
        subject: nbUiSubject("Textarea"),
    }),
    defineSubjectFixture<typeof Select>({
        component: "Select",
        events: ["focus"],
        class: "w-full max-w-[280px]",
        scenes: [
            {id: "default", label: "界面语言", input: {props: {options: SELECT_OPTIONS, placeholder: "选择语言"}, model: {modelValue: "zh-CN"}}},
            {id: "touch", label: "触控档（触发器与选项都是 44px）", input: {props: {options: SELECT_OPTIONS, placeholder: "选择语言", size: "touch"}, model: {modelValue: "zh-CN"}}},
            {id: "placeholder", label: "未选择", input: {props: {options: SELECT_OPTIONS, placeholder: "选择语言", size: "sm"}, model: {modelValue: ""}}},
            {id: "width", label: "定宽 92px（不撑满）", input: {props: {options: SELECT_OPTIONS, width: 92}, model: {modelValue: "zh-CN"}}},
            {id: "up", label: "向上展开", input: {props: {options: SELECT_OPTIONS, dropdownDirection: "up"}, model: {modelValue: "en-US"}}},
            {id: "disabled", label: "禁用", input: {props: {options: SELECT_OPTIONS, disabled: true}, model: {modelValue: "zh-CN"}}},
            {id: "readonly", label: "只读", input: {props: {options: SELECT_OPTIONS, readonly: true}, model: {modelValue: "zh-CN"}}},
            {id: "invalid", label: "出错", input: {props: {options: SELECT_OPTIONS, invalid: true, placeholder: "选择语言"}, model: {modelValue: ""}}},
            {id: "long", label: "长列表（14 项，截半收起）", input: {props: {options: EXPORT_FORMATS, placeholder: "导出格式", dropdownDirection: "down"}, model: {modelValue: "docx"}}},
            {id: "rich", label: "富选项：状态点与说明", input: {props: {options: STATUS_OPTIONS, placeholder: "章节状态"}, model: {modelValue: "review"}}},
            {id: "empty-option", label: "值为空的选项：“不限”显示它自己的名称", input: {props: {options: [{label: "不限", value: ""}, {label: "第 1 章 · 旧魔偶停摆", value: "ch-1"}, {label: "第 2 章 · 白车", value: "ch-2"}], placeholder: "起始章"}, model: {modelValue: ""}}},
            {id: "inline", label: "行内外观：没有外框，嵌进别的字段里", input: {props: {options: SELECT_OPTIONS, variant: "inline"}, model: {modelValue: "zh-CN"}}},
        ],
        subject: nbUiSubject("Select"),
    }),
    defineSubjectFixture<typeof Checkbox>({
        component: "Checkbox",
        events: ["focus"],
        scenes: [
            {id: "checked", label: "已勾选", input: {props: {label: "显示清单文件", description: "内容文件夹里的 _manifest.json"}, model: {modelValue: true}}},
            {id: "unchecked", label: "未勾选", input: {props: {label: "显示隐藏文件"}, model: {modelValue: false}}},
            {id: "indeterminate", label: "部分", input: {props: {label: "全选本卷章节", indeterminate: true}, model: {modelValue: "indeterminate"}}},
            {id: "disabled", label: "禁用", input: {props: {label: "同步到云端", disabled: true}, model: {modelValue: false}}},
            {id: "small", label: "小号（紧凑的行里）", input: {props: {label: "日常", size: "sm"}, model: {modelValue: true}}},
            {id: "readonly", label: "只读", input: {props: {label: "同步到云端", readonly: true}, model: {modelValue: true}}},
            {id: "invalid", label: "出错", input: {props: {label: "同意条款", invalid: true}, model: {modelValue: false}}},
            {id: "checked-invalid", label: "已勾选、出错", input: {props: {label: "同意条款", invalid: true}, model: {modelValue: true}}},
            {id: "no-label", label: "没有标签：只画方框", input: {props: {ariaLabel: "选中这一行"}, model: {modelValue: true}}},
        ],
        subject: nbUiSubject("Checkbox"),
    }),
    defineSubjectFixture<typeof SearchSelect>({
        component: "SearchSelect",
        class: "w-full max-w-[360px]",
        scenes: [
            {id: "default", label: "默认", input: {props: {options: MODEL_OPTIONS, placeholder: "选择模型"}, model: {modelValue: "claude-opus"}}},
            {id: "empty", label: "未选", input: {props: {options: MODEL_OPTIONS, placeholder: "选择模型", size: "sm"}, model: {modelValue: ""}}},
            {id: "long", label: "长列表（14 项）", input: {props: {options: EXPORT_FORMATS, placeholder: "导出格式"}, model: {modelValue: "docx"}}},
            {id: "readonly", label: "只读", input: {props: {options: MODEL_OPTIONS, readonly: true}, model: {modelValue: "gpt"}}},
            {id: "disabled", label: "禁用", input: {props: {options: MODEL_OPTIONS, disabled: true}, model: {modelValue: "gpt"}}},
            {id: "invalid", label: "出错", input: {props: {options: MODEL_OPTIONS, invalid: true, placeholder: "选择模型"}, model: {modelValue: ""}}},
            {id: "clearable", label: "可清空", input: {props: {options: MODEL_OPTIONS, clearable: true}, model: {modelValue: "claude-opus"}}},
            {
                id: "remote",
                label: "远程模式：当前值不在这一批结果里",
                input: {props: {filter: false, options: [{value: "e2", label: "星瑾", description: "人物"}, {value: "e3", label: "星辰议会", description: "组织"}], selectedLabel: "星瑕", clearable: true, placeholder: "找一个条目"}, model: {modelValue: "e1"}},
            },
        ],
        subject: nbUiSubject("SearchSelect"),
    }),
    defineSubjectFixture<typeof Field>({
        component: "Field",
        class: "w-full max-w-[360px]",
        slotPresets: {
            default: () => h(NbInput, {modelValue: "长夜行", placeholder: "书名"}),
            "label-extra": () => h(NbButton, {size: "sm", variant: "ghost", iconClass: "i-lucide-plus"}, () => "添加"),
        },
        scenes: [
            {id: "default", label: "标签与说明", input: {props: {label: "书名", description: "显示在书架与标题栏", required: true}, slots: {default: true}}},
            {id: "error", label: "错误", input: {props: {label: "作品目录", description: "作品文件放在这里", error: "目录不存在或没有写入权限"}, slots: {default: true}}},
            // 没有说明的一对：控件是最后一个子元素，出错与否要量出同样的版面（`e2e/lab-nb-ui.e2e.ts`）。
            {id: "plain", label: "只有标签", input: {props: {label: "书名"}, slots: {default: true}}},
            {id: "plain-error", label: "只有标签、出错", input: {props: {label: "书名", error: "已有同名的书"}, slots: {default: true}}},
            {id: "label-extra", label: "标签行右侧一个操作", input: {props: {label: "别名"}, slots: {default: true, "label-extra": true}}},
            {id: "small", label: "小号标签：12px、次要色，离控件近", input: {props: {label: "故事时间", size: "sm"}, slots: {default: true}}},
            {id: "hide-label", label: "标签只给读屏（必填照常）", input: {props: {label: "书名", required: true, hideLabel: true}, slots: {default: true}}},
            {id: "inline", label: "标签在左，定宽一列", input: {props: {label: "视角", size: "sm", layout: "inline", labelWidth: "40px"}, slots: {default: true}}},
        ],
        subject: nbUiSubject("Field"),
    }),
    defineSubjectFixture<typeof CheckboxGroup>({
        component: "CheckboxGroup",
        scenes: [
            {id: "vertical", label: "纵向", input: {props: {options: GENRES, orientation: "vertical"}, model: {modelValue: ["mystery"]}}},
            {id: "horizontal", label: "横向", input: {props: {options: GENRES, orientation: "horizontal"}, model: {modelValue: ["mystery", "romance"]}}},
            {id: "disabled", label: "禁用", input: {props: {options: GENRES, disabled: true}, model: {modelValue: ["fantasy"]}}},
            {id: "readonly", label: "只读", input: {props: {options: GENRES, readonly: true}, model: {modelValue: ["mystery"]}}},
            {id: "invalid", label: "出错（含已勾选）", input: {props: {options: GENRES, invalid: true}, model: {modelValue: ["fantasy"]}}},
            {id: "tile", label: "选项框", input: {props: {options: TILE_OPTIONS, variant: "tile"}, model: {modelValue: ["editor", "agent"]}}},
            {id: "tile-two", label: "选项框、两列", input: {props: {options: TILE_OPTIONS, variant: "tile", columns: 2}, model: {modelValue: ["editor"]}}},
            {id: "tile-invalid", label: "选项框出错（不描红，只写 aria-invalid）", input: {props: {options: TILE_OPTIONS, variant: "tile", columns: 2, invalid: true}, model: {modelValue: []}}},
            {id: "tile-en", label: "选项框、英文", input: {props: {options: TILE_OPTIONS_EN, variant: "tile", columns: 2}, model: {modelValue: ["editor"]}}},
        ],
        subject: nbUiSubject("CheckboxGroup"),
    }),
    defineSubjectFixture<typeof RadioGroup>({
        component: "RadioGroup",
        scenes: [
            {id: "vertical", label: "纵向、带说明", input: {props: {options: GENRES, orientation: "vertical", size: "md"}, model: {modelValue: "fantasy"}}},
            {id: "horizontal", label: "横向小号", input: {props: {options: GENRES, orientation: "horizontal", size: "sm"}, model: {modelValue: "mystery"}}},
            {id: "disabled", label: "禁用", input: {props: {options: GENRES, disabled: true}, model: {modelValue: "romance"}}},
            {id: "readonly", label: "只读", input: {props: {options: GENRES, orientation: "horizontal", size: "sm", readonly: true}, model: {modelValue: "mystery"}}},
            {id: "invalid", label: "出错", input: {props: {options: GENRES, orientation: "horizontal", size: "sm", invalid: true}, model: {modelValue: ""}}},
            {id: "tile", label: "选项框", input: {props: {options: TILE_OPTIONS, variant: "tile"}, model: {modelValue: "agent"}}},
            {id: "tile-two", label: "选项框、两列", input: {props: {options: TILE_OPTIONS.slice(0, 4), variant: "tile", columns: 2}, model: {modelValue: "editor"}}},
            {id: "tile-disabled", label: "选项框、停用一项", input: {props: {options: TILE_OPTIONS.map((option, index) => ({...option, disabled: index === 1})), variant: "tile", columns: 2}, model: {modelValue: "editor"}}},
            {id: "tile-en", label: "选项框、英文", input: {props: {options: TILE_OPTIONS_EN, variant: "tile", columns: 2}, model: {modelValue: "canon"}}},
        ],
        subject: nbUiSubject("RadioGroup"),
    }),
    defineSubjectFixture<typeof ChoiceGroup>({
        component: "ChoiceGroup",
        scenes: [
            {id: "default", label: "带图标三项（默认 md）", input: {props: {options: CHOICE_APPEARANCE, ariaLabel: "外观明暗"}, model: {modelValue: "light"}}},
            {id: "text-only", label: "纯文字四项（自然换行）", input: {props: {options: CHOICE_FONTS, ariaLabel: "正文字体"}, model: {modelValue: "serif"}}},
            {id: "small", label: "小号（sm）", input: {props: {options: CHOICE_APPEARANCE, ariaLabel: "外观明暗", size: "sm"}, model: {modelValue: "dark"}}},
            {id: "touch", label: "触控档（44px）", input: {props: {options: CHOICE_APPEARANCE, ariaLabel: "外观明暗", size: "touch"}, model: {modelValue: "system"}}},
            {id: "full-width", label: "撑满等分", input: {props: {options: CHOICE_APPEARANCE, ariaLabel: "外观明暗", fullWidth: true}, model: {modelValue: "light"}}},
            {id: "item-disabled", label: "单项停用", input: {props: {options: [{value: "all", label: "全书"}, {value: "custom", label: "自选章节"}, {value: "current", label: "当前章", disabled: true}], ariaLabel: "导出范围"}, model: {modelValue: "all"}}},
            {id: "empty", label: "未选（安全空态）", input: {props: {options: CHOICE_APPEARANCE, ariaLabel: "外观明暗"}, model: {modelValue: null}}},
            {id: "readonly", label: "只读", input: {props: {options: CHOICE_APPEARANCE, ariaLabel: "外观明暗", readonly: true}, model: {modelValue: "system"}}},
            {id: "disabled", label: "整组停用", input: {props: {options: CHOICE_APPEARANCE, ariaLabel: "外观明暗", disabled: true}, model: {modelValue: "dark"}}},
            {id: "invalid", label: "出错（描红）", input: {props: {options: CHOICE_APPEARANCE, ariaLabel: "外观明暗", invalid: true}, model: {modelValue: null}}},
            {id: "english", label: "英文选项", input: {props: {options: CHOICE_APPEARANCE_EN, ariaLabel: "Appearance"}, model: {modelValue: "system"}}},
        ],
        subject: nbUiSubject("ChoiceGroup"),
    }),
    defineSubjectFixture<typeof Slider>({
        component: "Slider",
        events: ["valueCommit"],
        class: "w-full max-w-[320px]",
        scenes: [
            {id: "single", label: "单值", input: {props: {min: 0, max: 100, step: 1, ariaLabel: "缩放", size: "md"}, model: {modelValue: 60}}},
            {id: "range", label: "区间", input: {props: {min: 0, max: 50, step: 1, ariaLabel: "章节范围"}, model: {modelValue: [8, 24]}}},
            {id: "disabled", label: "禁用", input: {props: {disabled: true, size: "sm"}, model: {modelValue: 30}}},
        ],
        subject: nbUiSubject("Slider"),
    }),
];
