/**
 * nb-agent-ui 其余内部零件的 Lab 场景登记：
 * - `AgentModelHandoff`、`AgentModelSwitchTrace` 经 `@notnotype/nb-agent-ui/lab` 挂载；
 * - 其余内部零件经 `@notnotype/nb-agent-ui/lab-sources` 的 `nbAgentUiComponentModules` 按相对路径懒加载并套上 `withAgentHost`，
 *   不修改 `nb-agent-ui` 包的公开或内部导出。
 */
import type {
    AgentConversationContext,
    AgentHostView,
    AgentSessionListItem,
    ComposerThinkingStyle,
    ComposerView,
    ErrorDetailView,
    FileChangeView,
    MessagesLooseChat,
    Text,
} from "@notnotype/nb-agent-ui";
import type {AgentModelHandoff, AgentModelSwitchTrace, TurnMetrics} from "@notnotype/nb-agent-ui/lab";
import {nbAgentUiComponentModules} from "@notnotype/nb-agent-ui/lab-sources";
import type {DropdownMenuItemData} from "@notnotype/nb-ui/components";
import {defineComponent, h, ref, type Component} from "vue";

import {defineLabFixture, type LabFixture} from "../define";
import {createSubjectFixture, defineSubjectFixture} from "../subject-fixture";
import {conversationContext} from "./data";

type PartComponent<P extends Record<string, unknown>, S extends Record<string, unknown> = Record<never, never>> = abstract new () => {
    $props: P;
    $slots: S;
};

type SubjectName = Parameters<typeof import("./host")["agentSubject"]>[0];

function agentSubject(name: SubjectName): () => Promise<{default: Component}> {
    return async () => (await import("./host")).agentSubject(name);
}

function loadNbAgentUiSource(relPath: string): () => Promise<{default: Component}> {
    return async () => {
        const loader = nbAgentUiComponentModules[relPath];
        if (loader === undefined) throw new Error(`nb-agent-ui/lab-sources 缺少 ${relPath}`);
        const [mod, {withAgentHost}] = await Promise.all([loader(), import("./host")]);
        const component = (mod as {default: Component}).default;
        return {default: withAgentHost(component, {frame: true})};
    };
}

const HOST_NEUROBOOK: AgentHostView = {key: "neurobook", label: "NeuroBook 托管", icon: {kind: "class", name: "i-lucide-book-open"}};
const HOST_CODEX: AgentHostView = {key: "codex", label: "Codex 托管", icon: {kind: "class", name: "i-lucide-terminal"}};
const NOW = Date.UTC(2026, 11, 24, 14, 30, 0);

const SAMPLE_COMPOSER: ComposerView = {
    ...conversationContext().composer,
    models: [
        {key: "deepseek/deepseek-reasoner", label: "DeepSeek R1", supportsImages: false, group: "DeepSeek", reasoning: true},
    ],
    modelKey: "deepseek/deepseek-reasoner",
    thinking: "medium",
    thinkingStyle: "armillary",
};

const SAMPLE_USAGE = {input: 18420, output: 2150, cacheRead: 42600, cacheWrite: 3200} as const;

type AgentHostMarkType = PartComponent<{host: AgentHostView}>;
type AgentListSearchType = PartComponent<{modelValue: string; "onUpdate:modelValue"?: (v: string) => void; placeholder: string; label: string}>;
type AgentListToolsType = PartComponent<{query: string; "onUpdate:query"?: (v: string) => void; placeholder: string; label: string}>;
type AgentPanelFilterType = PartComponent<{items: readonly DropdownMenuItemData[]; active: number}>;
type AgentSessionLampType = PartComponent<{status?: AgentSessionListItem["status"]; unread?: boolean; unreadLabel?: string; count?: number}>;
type AgentSessionRowType = PartComponent<{title: string; time: string; icon?: string; host?: AgentHostView | null; status?: AgentSessionListItem["status"]; summary?: string; unread?: boolean; count?: number; current?: boolean; archived?: boolean}>;
type AgentSlipCardType = PartComponent<{tone?: "accent" | "warning" | "danger"; icon?: string | null; title?: string; tag?: string; message?: string; actions?: readonly {readonly id: string; readonly label: string; readonly look: "primary" | "secondary" | "danger" | "quiet"; readonly main?: boolean; readonly disabled?: boolean}[]}>;
type AgentThinkingMarkType = PartComponent<{inherited?: boolean; skyStyle?: ComposerThinkingStyle; size?: number}>;
type AgentUsageTriggerType = PartComponent<{ctx: AgentConversationContext; label: string}>;
type AgentMessagesChatRowType = PartComponent<{chat: MessagesLooseChat; selected?: boolean; now: number}>;
type AgentErrorBubbleType = PartComponent<{message: Text; detail?: ErrorDetailView | null; ctx: AgentConversationContext; latest?: boolean}>;
type AgentModelPlateType = PartComponent<{model: string; effort?: string | null; composer: ComposerView}>;
type AgentTurnFootType = PartComponent<{files: readonly FileChangeView[]; metrics: TurnMetrics; currency: "USD" | "CNY"}>;
type AgentUsageCardType = PartComponent<{title: string; usage: {readonly input: number; readonly output: number; readonly cacheRead: number; readonly cacheWrite: number}; cost: number | null; currency: "USD" | "CNY"; bare?: boolean}>;

export const nbAgentUiExtraFixtures: LabFixture[] = [
    defineSubjectFixture<typeof AgentModelHandoff>({
        component: "AgentModelHandoff",
        subject: agentSubject("AgentModelHandoff"),
        events: ["choose", "dismiss"],
        class: "w-full max-w-[520px]",
        scenes: [
            {
                id: "confirm",
                label: "确认换模型接着聊",
                input: {
                    props: {
                        handoff: {
                            to: {name: "Claude Sonnet 4.6", icon: {kind: "key", set: "provider", key: "anthropic"}},
                            tag: "换到 Anthropic",
                            note: "保留当前上下文与最近 6 轮对话，切换后继续写作。",
                            step: {kind: "confirm"},
                        },
                    },
                },
            },
            {
                id: "moving",
                label: "正在切换",
                input: {
                    props: {
                        handoff: {
                            to: {name: "Claude Sonnet 4.6"},
                            tag: "换到 Anthropic",
                            note: "正在整理上下文摘要。",
                            step: {kind: "moving", text: "正在建立新会话…"},
                        },
                    },
                },
            },
        ],
    }),
    defineSubjectFixture<typeof AgentModelSwitchTrace>({
        component: "AgentModelSwitchTrace",
        subject: agentSubject("AgentModelSwitchTrace"),
        events: ["back"],
        class: "w-full max-w-[520px]",
        scenes: [
            {
                id: "switched",
                label: "改用新模型并可换回",
                input: {
                    props: {
                        trace: {
                            model: "Claude Sonnet 4.6",
                            icon: {kind: "key", set: "provider", key: "anthropic"},
                            note: "已带入前 4 轮摘要",
                            back: {modelKey: "deepseek/deepseek-reasoner", label: "DeepSeek R1"},
                        },
                    },
                },
            },
        ],
    }),
    defineSubjectFixture<AgentHostMarkType>({
        component: "AgentHostMark",
        subject: loadNbAgentUiSource("AgentHostMark.vue"),
        scenes: [
            {id: "neurobook", label: "NeuroBook 托管", input: {props: {host: HOST_NEUROBOOK}}},
            {id: "codex", label: "Codex 托管", input: {props: {host: HOST_CODEX}}},
        ],
    }),
    defineSubjectFixture<AgentListSearchType>({
        component: "AgentListSearch",
        subject: loadNbAgentUiSource("AgentListSearch.vue"),
        class: "w-[260px]",
        scenes: [
            {id: "empty", label: "空搜索框", input: {props: {placeholder: "搜索会话", label: "搜索会话"}, model: {modelValue: ""}}},
            {id: "filled", label: "已输入关键词", input: {props: {placeholder: "搜索会话", label: "搜索会话"}, model: {modelValue: "第三章"}}},
        ],
    }),
    defineLabFixture<AgentListToolsType>({
        component: "AgentListTools",
        scenes: [
            {id: "default", label: "标题行搜索按钮", input: {props: {placeholder: "搜索会话", label: "搜索会话"}, model: {query: ""}}},
            {id: "query", label: "带查询词展开", input: {props: {placeholder: "搜索会话", label: "搜索会话"}, model: {query: "雨夜"}}},
        ],
        load: async () => {
            const {default: inner} = await loadNbAgentUiSource("AgentListTools.vue")();
            const Wrapper = defineComponent({
                name: "AgentListToolsLabHost",
                inheritAttrs: false,
                setup(_props, {attrs}) {
                    const target = ref<HTMLElement | null>(null);
                    return () => h("div", {class: "flex w-[320px] flex-col gap-2"}, [
                        h("div", {ref: target, class: "flex h-8 items-center justify-end gap-1 rounded border border-[var(--border-color)] px-2"}),
                        target.value === null ? null : h(inner, {...attrs, target: target.value}),
                    ]);
                },
            });
            return createSubjectFixture<AgentListToolsType>(Wrapper, {});
        },
    }),
    defineSubjectFixture<AgentPanelFilterType>({
        component: "AgentPanelFilter",
        subject: loadNbAgentUiSource("AgentPanelFilter.vue"),
        scenes: [
            {
                id: "default",
                label: "无激活筛选",
                input: {
                    props: {
                        active: 0,
                        items: [
                            {id: "all", label: "全部会话"},
                            {id: "archived", label: "显示已归档"},
                        ],
                    },
                },
            },
            {
                id: "active",
                label: "已激活 2 项筛选",
                input: {
                    props: {
                        active: 2,
                        items: [
                            {id: "all", label: "全部会话"},
                            {id: "archived", label: "显示已归档"},
                        ],
                    },
                },
            },
        ],
    }),
    defineSubjectFixture<AgentSessionLampType>({
        component: "AgentSessionLamp",
        subject: loadNbAgentUiSource("AgentSessionLamp.vue"),
        scenes: [
            {id: "running", label: "运行中", input: {props: {status: "running"}}},
            {id: "waiting", label: "等你处理", input: {props: {status: "waiting"}}},
            {id: "unread", label: "未读计数", input: {props: {status: "idle", unread: true, count: 3, unreadLabel: "3 条未读"}}},
        ],
    }),
    defineSubjectFixture<AgentSessionRowType>({
        component: "AgentSessionRow",
        subject: loadNbAgentUiSource("AgentSessionRow.vue"),
        class: "w-[280px]",
        scenes: [
            {id: "default", label: "当前选中行", input: {props: {title: "第三章雨夜改稿", time: "2 分钟前", host: HOST_NEUROBOOK, current: true}}},
            {id: "waiting", label: "等你确认（带外部托管标识）", input: {props: {title: "伏笔核对", time: "刚刚", host: HOST_CODEX, status: "waiting", unread: true, count: 2}}},
        ],
    }),
    defineSubjectFixture<AgentSlipCardType>({
        component: "AgentSlipCard",
        subject: loadNbAgentUiSource("composer/AgentSlipCard.vue"),
        class: "w-full max-w-[480px]",
        scenes: [
            {
                id: "accent",
                label: "强调色浮签",
                input: {
                    props: {
                        tone: "accent",
                        title: "准备切换模型",
                        tag: "换到 Claude",
                        message: "当前轮结束后自动切换到新模型继续。",
                        actions: [
                            {id: "confirm", label: "确认切换", look: "primary", main: true},
                            {id: "cancel", label: "先不换", look: "secondary"},
                        ],
                    },
                },
            },
            {
                id: "danger",
                label: "危险色故障浮签",
                input: {
                    props: {
                        tone: "danger",
                        icon: "i-lucide-circle-alert",
                        title: "模型鉴权失败",
                        message: "密钥无效或已过期，请检查服务商设置。",
                        actions: [{id: "fix", label: "去设置", look: "primary", main: true}],
                    },
                },
            },
        ],
    }),
    defineSubjectFixture<AgentThinkingMarkType>({
        component: "AgentThinkingMark",
        subject: loadNbAgentUiSource("composer/AgentThinkingMark.vue"),
        scenes: [
            {id: "own", label: "自选思考档（实心星）", input: {props: {inherited: false, skyStyle: "armillary", size: 16}}},
            {id: "inherited", label: "跟随默认（空心星）", input: {props: {inherited: true, skyStyle: "armillary", size: 16}}},
        ],
    }),
    defineSubjectFixture<AgentUsageTriggerType>({
        component: "AgentUsageTrigger",
        subject: loadNbAgentUiSource("composer/AgentUsageTrigger.vue"),
        scenes: [
            {id: "default", label: "状态栏用量触发器", input: {props: {ctx: conversationContext(), label: "66.4k"}}},
        ],
    }),
    defineSubjectFixture<AgentMessagesChatRowType>({
        component: "AgentMessagesChatRow",
        subject: loadNbAgentUiSource("messages/AgentMessagesChatRow.vue"),
        class: "w-[280px]",
        scenes: [
            {
                id: "default",
                label: "旧外部对话行",
                input: {
                    props: {
                        now: NOW,
                        chat: {
                            id: "ext-1",
                            title: "早期设定讨论",
                            icon: "i-lucide-terminal",
                            source: "Codex",
                            host: HOST_CODEX,
                            at: NOW - 600_000,
                            activity: "idle",
                            unread: true,
                            deletable: true,
                        },
                    },
                },
            },
        ],
    }),
    defineSubjectFixture<AgentErrorBubbleType>({
        component: "AgentErrorBubble",
        subject: loadNbAgentUiSource("stream/AgentErrorBubble.vue"),
        class: "w-full max-w-[520px]",
        scenes: [
            {
                id: "latest",
                label: "最新一轮出错气泡（含详情）",
                input: {
                    props: {
                        ctx: conversationContext(),
                        latest: true,
                        message: "请求被服务商拒绝，请检查额度或切换模型。",
                        detail: {status: 429, code: "rate_limit_exceeded", message: "Too many requests", request: 4},
                    },
                },
            },
        ],
    }),
    defineSubjectFixture<AgentModelPlateType>({
        component: "AgentModelPlate",
        subject: loadNbAgentUiSource("stream/AgentModelPlate.vue"),
        scenes: [
            {id: "with-effort", label: "模型与思考档", input: {props: {model: "DeepSeek R1", effort: "high", composer: SAMPLE_COMPOSER}}},
            {id: "model-only", label: "仅模型名", input: {props: {model: "DeepSeek R1", effort: null, composer: SAMPLE_COMPOSER}}},
        ],
    }),
    defineSubjectFixture<AgentTurnFootType>({
        component: "AgentTurnFoot",
        subject: loadNbAgentUiSource("stream/AgentTurnFoot.vue"),
        class: "w-full max-w-[520px]",
        scenes: [
            {
                id: "default",
                label: "带文件改动与用量汇总",
                input: {
                    props: {
                        files: [{path: "chapters/03.md", added: 18, removed: 6}],
                        metrics: {durationMs: 4200, steps: 2, requests: 1, failed: 0, filesRead: 1, filesChanged: 1, phrases: [], tokens: 66370, usage: SAMPLE_USAGE, cost: 0.042},
                        currency: "USD",
                    },
                },
            },
        ],
    }),
    defineSubjectFixture<AgentUsageCardType>({
        component: "AgentUsageCard",
        subject: loadNbAgentUiSource("stream/AgentUsageCard.vue"),
        class: "w-[320px]",
        scenes: [
            {id: "full", label: "完整用量明细", input: {props: {title: "本轮用量", usage: SAMPLE_USAGE, cost: 0.042, currency: "USD"}}},
            {id: "bare", label: "抽屉内嵌无外框", input: {props: {title: "累计用量", usage: SAMPLE_USAGE, cost: null, currency: "CNY", bare: true}}},
        ],
    }),
];
