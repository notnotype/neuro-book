/** nb-ui 布局类（`layout/`）的场景。Splitter、拖放反馈在 nb-layout，见 `../nb-layout`。 */

import type {Collapsible, CollapsibleCard, CollapsibleRow, OverlayScrollbar, Separator} from "@notnotype/nb-ui/components";
import {h} from "vue";

import {Button as NbButton} from "@notnotype/nb-ui/components";

import {defineLabFixture} from "../define";
import type {LabFixture} from "../define";
import {defineSubjectFixture} from "../subject-fixture";
import {nbUiSubject} from "./shared";

const prose = (text: string) => () => h("p", {class: "text-sm leading-relaxed text-[var(--text-main)]"}, text);

export const layoutFixtures: LabFixture[] = [
    defineSubjectFixture<typeof CollapsibleCard>({
        component: "CollapsibleCard",
        class: "w-full max-w-[480px]",
        events: ["update:expanded"],
        writeBack: {"update:expanded": {layer: "model", key: "expanded"}},
        slotPresets: {default: prose("total 12\ndrwxr-xr-x  正文\ndrwxr-xr-x  设定"), actions: () => h(NbButton, {variant: "ghost", size: "sm", iconClass: "i-lucide-copy"}, () => "复制")},
        scenes: [
            {id: "collapsed", label: "可折叠，收起", input: {props: {icon: "i-lucide-terminal", title: "运行命令", subtitle: "ls -la 正文", status: "success"}, model: {expanded: false}, slots: {default: true}}},
            {id: "expanded", label: "展开，带操作", input: {props: {icon: "i-lucide-terminal", title: "运行命令", subtitle: "ls -la 正文", status: "success"}, model: {expanded: true}, slots: {default: true, actions: true}}},
            {id: "no-icon", label: "不带图标，可折叠", input: {props: {title: "发送给开发者的内容", subtitle: "2 条消息 · 1 条问题", status: "neutral"}, model: {expanded: false}, slots: {default: true}}},
            {id: "running", label: "运行中", input: {props: {icon: "i-lucide-workflow", title: "运行 Workflow", subtitle: "chapter-review", status: "running"}, model: {}, slots: {default: true}}},
            {id: "error", label: "出错", input: {props: {icon: "i-lucide-database", title: "执行 SQL", subtitle: "select * from subjects where name = '一个很长很长的名字，用来看摘要放不下时怎样省略'", status: "error"}, model: {expanded: true}, slots: {default: true}}},
            {id: "waiting", label: "等待", input: {props: {icon: "i-lucide-message-circle-question", title: "提问", subtitle: "第三章要不要保留雨夜那段？", status: "waiting"}, model: {}}},
        ],
        subject: nbUiSubject("CollapsibleCard"),
    }),
    defineSubjectFixture<typeof CollapsibleRow>({
        component: "CollapsibleRow",
        class: "w-full max-w-[480px]",
        events: ["update:expanded"],
        writeBack: {"update:expanded": {layer: "model", key: "expanded"}},
        slotPresets: {default: prose("钟声敲到第十二下，雨还没有停。")},
        scenes: [
            {id: "plain", label: "不可展开", input: {props: {icon: "i-lucide-file-text", label: "读取", detail: "正文/第三章 雨夜.md"}, model: {}}},
            {id: "stat", label: "增删行统计，可展开", input: {props: {icon: "i-lucide-file-pen", label: "编辑", detail: "正文/第三章 雨夜.md", stat: {added: 12, removed: 3}}, model: {expanded: false}, slots: {default: true}}},
            {id: "expanded", label: "展开", input: {props: {icon: "i-lucide-file-pen", label: "编辑", detail: "正文/第三章 雨夜.md", stat: {added: 12, removed: 0}}, model: {expanded: true}, slots: {default: true}}},
            {id: "running", label: "运行中", input: {props: {icon: "i-lucide-search", label: "搜索", detail: "雨夜 钟声", status: "running"}, model: {}}},
            {id: "error", label: "出错，名称过长", input: {props: {icon: "i-lucide-file-text", label: "读取", detail: "设定/人物/一个名字特别长的人物设定文件，用来看操作对象放不下时怎样截断.md", status: "error"}, model: {}}},
        ],
        subject: nbUiSubject("CollapsibleRow"),
    }),
    defineSubjectFixture<typeof Collapsible>({
        component: "Collapsible",
        class: "w-full max-w-[420px]",
        slotPresets: {trigger: () => h(NbButton, {variant: "ghost", size: "sm", iconClass: "i-lucide-chevrons-up-down"}, () => "修订说明"), default: prose("第三次修订：删掉了雾中城的两段环境描写，节奏更快。")},
        scenes: [
            {id: "open", label: "展开", input: {props: {}, model: {open: true}, slots: {trigger: true, default: true}}},
            {id: "closed", label: "收起", input: {props: {}, model: {open: false}, slots: {trigger: true, default: true}}},
            {id: "disabled", label: "禁用", input: {props: {disabled: true}, model: {open: false}, slots: {trigger: true, default: true}}},
            {id: "no-trigger", label: "没有触发器：只按 open 出现与消失（改 open 看过渡）", input: {props: {}, model: {open: true}, slots: {default: true}}},
        ],
        subject: nbUiSubject("Collapsible"),
    }),
    defineLabFixture<typeof OverlayScrollbar>({
        component: "OverlayScrollbar",
        scenes: [
            {id: "long", label: "内容溢出：鼠标移入时出现", input: {props: {target: null}}},
            {id: "short", label: "内容不溢出：不画", input: {props: {target: null}}},
        ],
        load: async () => (await import("./OverlayScrollbarFixture.vue")).default,
    }),
    defineSubjectFixture<typeof Separator>({
        component: "Separator",
        class: "w-full max-w-[360px]",
        scenes: [
            {id: "horizontal", label: "横向", input: {props: {orientation: "horizontal", decorative: true}}},
            {id: "vertical", label: "纵向", input: {props: {orientation: "vertical", decorative: false}}},
        ],
        subject: nbUiSubject("Separator"),
    }),
];
