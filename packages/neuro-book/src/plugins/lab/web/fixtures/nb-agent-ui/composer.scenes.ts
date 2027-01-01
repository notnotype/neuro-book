import type {AgentConversationComposer} from "@notnotype/nb-agent-ui/lab";
import type {AgentContextInspector, AgentMessageEditor, AgentModelPicker, AgentModelRow, AgentRoleModelPicker, AgentSessionTree, AgentThinkingSky} from "@notnotype/nb-agent-ui/lab";
import type {AgentQueuedMessages} from "@notnotype/nb-agent-ui/lab";
import type {AgentConversationContext, ComposerView} from "@notnotype/nb-agent-ui";
import {conversationContext} from "./data";
import type {LabHandoff} from "./lab-handoff";
import {codexEffort, externalParts, READY_ENGINES, sampleEngine} from "./external-samples";
import type {SampleLocale} from "./external-samples";
import type {LabFixtureDefinition} from "../define";

type Scene = LabFixtureDefinition<typeof AgentConversationComposer>["scenes"][number];

/** 输入框只读 composer、interaction、availability、run；消息清空，数据 tab 里短一些。 */
function composerCtx(composer: Partial<ComposerView> = {}, patch: Partial<AgentConversationContext> = {}): AgentConversationContext {
    const base = conversationContext({messages: [], ...patch});
    return {...base, composer: {...base.composer, ...composer}};
}

const DRAFT_INLINE = "先读 [第三章 雨夜](chapter://c3)，再用 $reviewer 检查人物关系。";

const DRAFT = "先读 [第三章 雨夜](chapter://c3)，再用 $reviewer 对照 ![image #1](session://attachments/人物关系草图.png) 检查人物关系。";

const QUEUED: ComposerView["queued"] = [
    {id: "q1", text: "保留雨夜那段对话，别删。", delivery: "steer"},
    {id: "q2", text: "改完第三章顺便检查第五章的错别字。\n第二段有个“的地得”。", delivery: "followup"},
];

/** 暂停的待发消息：停止后留下的两条，加一条宿主（日程）发的、空闲时加的（docs/specs/agent/conversation.md 输出 48 的原因文案）。 */
const HELD: ComposerView["queued"] = [
    {id: "h1", text: "保留雨夜那段对话，别删。", delivery: "steer", held: {reason: "你停止了这一轮"}},
    {id: "h2", text: "改完第三章顺便检查第五章的错别字。", delivery: "followup", held: {reason: "你停止了这一轮"}},
    {id: "h3", text: "每天早上整理昨天的修改记录。", delivery: "followup", author: {label: "日程", icon: "i-lucide-calendar-clock"}, editable: false, held: {reason: "空闲时加的"}},
];

/** 宿主给的插件命令：说明是按语言给的两份。 */
const PLUGIN_COMMANDS: NonNullable<AgentConversationContext["interaction"]["slashCommands"]> = [
    {name: "outline", description: {"zh-CN": "按当前章节生成大纲", "en-US": "Outline the current chapter"}, argsHint: {"zh-CN": "章节名", "en-US": "chapter title"}},
    {name: "timeline", description: {"zh-CN": "整理人物的时间线并写进会话", "en-US": "Collect the characters' timeline into the conversation"}},
];

const NO_FILES = {interaction: {...conversationContext().interaction, canRegisterAttachments: false}};

const icon = (key: string, fallback: string) => ({kind: "key" as const, set: "provider" as const, key, fallback});
const roleIcon = (name: string) => ({kind: "class" as const, name});

/**
 * 整块画布与输入框共用的角色与模型样例：真实的对话视图，接了四家服务商（一家没填密钥，星标过的与最近用过的各有几个）。
 */
export const SHELL_ROLES = [
    {key: "role:tiny", name: "轻量", axis: "gradient" as const, description: "起标题、打标签这类小事", modelLabel: "Claude Haiku 4.5", icon: roleIcon("i-lucide-feather"), modelIcon: icon("anthropic", "Anthropic"), effort: "off"},
    {key: "role:fast", name: "快速", axis: "gradient" as const, description: "判断要不要问你、要快的后台任务", modelLabel: "DeepSeek V3.2", icon: roleIcon("i-lucide-zap"), modelIcon: icon("deepseek", "DeepSeek"), effort: "low"},
    {key: "role:main", name: "主力", axis: "gradient" as const, description: "聊天没指定模型时用它", isDefault: true, modelLabel: "Claude Sonnet 4.5", icon: roleIcon("i-lucide-star"), modelIcon: icon("anthropic", "Anthropic"), effort: "medium"},
    {key: "role:deep", name: "深度", axis: "gradient" as const, description: "需要想得深的任务", modelLabel: "Claude Opus 4.5", icon: roleIcon("i-lucide-telescope"), modelIcon: icon("anthropic", "Anthropic"), effort: "max"},
    {key: "role:compaction", name: "压缩", axis: "specialist" as const, description: "对话太长时写摘要", modelLabel: "DeepSeek V3.2", icon: roleIcon("i-lucide-fold-vertical"), modelIcon: icon("deepseek", "DeepSeek"), effort: "off"},
    {key: "role:lore", name: "设定考据", axis: "specialist" as const, description: "查年代、器物与地理", modelLabel: null, unavailable: "这个角色还没有绑定模型", icon: roleIcon("i-lucide-library")},
];
export const SHELL_GROUPS = [
    {id: "anthropic", name: "Anthropic", icon: icon("anthropic", "Anthropic")},
    {id: "deepseek", name: "DeepSeek", icon: icon("deepseek", "DeepSeek")},
    {id: "openrouter", name: "OpenRouter", icon: icon("openrouter", "OpenRouter")},
    {id: "google", name: "Google", icon: icon("google", "Google"), unavailable: "没填密钥"},
    {id: "custom", name: "我的本地服务", icon: icon("", "我的本地服务")},
];
export const SHELL_MODELS = [
    {key: "", label: "跟随默认", supportsImages: false},
    {key: "anthropic/claude-opus-4-5", label: "Claude Opus 4.5", supportsImages: true, group: "Anthropic", groupId: "anthropic", contextWindow: 200_000, reasoning: true, price: {input: 5, output: 25}},
    {key: "anthropic/claude-sonnet-4-5", label: "Claude Sonnet 4.5", supportsImages: true, group: "Anthropic", groupId: "anthropic", contextWindow: 1_000_000, reasoning: true, price: {input: 3, output: 15}},
    {key: "anthropic/claude-haiku-4-5", label: "Claude Haiku 4.5", supportsImages: true, group: "Anthropic", groupId: "anthropic", contextWindow: 200_000, reasoning: true, price: {input: 1, output: 5}},
    {key: "deepseek/deepseek-v3.2", label: "DeepSeek V3.2", supportsImages: false, group: "DeepSeek", groupId: "deepseek", contextWindow: 128_000, reasoning: false, price: {input: 0.28, output: 0.42}},
    {key: "deepseek/deepseek-chat", label: "DeepSeek Chat", supportsImages: false, group: "DeepSeek", groupId: "deepseek", contextWindow: 128_000, reasoning: false, price: {input: 0.27, output: 1.1}},
    {key: "openrouter/gpt-5.4", label: "GPT-5.4", supportsImages: true, group: "OpenRouter", groupId: "openrouter", contextWindow: 400_000, reasoning: true, price: {input: 2.5, output: 10}},
    {key: "google/gemini-3.1-pro", label: "Gemini 3.1 Pro", supportsImages: true, group: "Google", groupId: "google", contextWindow: 1_000_000, reasoning: true, price: {input: 2, output: 12}, unavailable: "没填密钥"},
    {key: "google/gemini-2.5-pro", label: "Gemini 2.5 Pro", supportsImages: true, group: "Google", groupId: "google", contextWindow: 1_000_000, reasoning: true, price: {input: 1.25, output: 10}, unavailable: "没填密钥"},
    {key: "custom/qwen3-8b", label: "qwen3:8b", supportsImages: false, group: "我的本地服务", groupId: "custom", contextWindow: 32_768, reasoning: true},
    {key: "custom/old", label: "glm-4-9b-chat", supportsImages: false, group: "我的本地服务", groupId: "custom", contextWindow: 8_192, reasoning: false, unavailable: "服务商已下线这个模型"},
];
export const SHELL_HANDY = {starred: ["anthropic/claude-opus-4-5"], recent: ["anthropic/claude-sonnet-4-5", "deepseek/deepseek-v3.2", "google/gemini-3.1-pro"]};
export const SHELL_APPROVAL: NonNullable<ComposerView["approval"]> = {
    options: [
        {key: "ask", label: "执行前先问", description: "改文件和运行命令之前等你批准", icon: "i-lucide-shield-question"},
        {key: "yolo", label: "都放手", description: "读写文件、运行命令都直接做", icon: "i-lucide-zap"},
    ],
    value: "ask",
};
export const shellEffortOf = (value: "off" | "low" | "medium" | "high" | "xhigh" | "max" = "low", roleName = "主力"): NonNullable<ComposerView["effort"]> => ({
    kind: "levels",
    levels: ["low", "medium", "high", "xhigh", "max"],
    canOff: true,
    verified: true,
    value,
    source: "role",
    follow: {source: "role", name: roleName, value},
});

export const agentConversationComposerScenes: Scene[] = [
    {id: "idle", label: "空闲", input: {props: {ctx: composerCtx()}}},
    {id: "draft", label: "带草稿", input: {props: {ctx: composerCtx({draft: {text: DRAFT, version: 1}})}}},
    {id: "running", label: "运行中（停止按钮）", input: {props: {ctx: composerCtx({}, {run: {status: "running", phase: "正在思考"}})}}},
    {id: "queued", label: "运行中，有待发消息", input: {props: {ctx: composerCtx({queued: QUEUED, draft: {text: "再补一句：钟声要写十二下。", version: 1}}, {run: {status: "running", phase: "正在思考"}})}}},
    {id: "held", label: "空闲，有暂停的待发消息（发送键是继续）", input: {props: {ctx: composerCtx({queued: HELD})}}},
    {id: "held-resume", label: "中断且有暂停的待发消息", input: {props: {ctx: composerCtx({queued: HELD.slice(0, 2), resume: "interrupted"})}}},
    {id: "resume-interrupted", label: "中断（占位与发送键是继续）", input: {props: {ctx: composerCtx({resume: "interrupted"})}}},
    {id: "resume-error", label: "上一轮出错", input: {props: {ctx: composerCtx({resume: "error"})}}},
    {id: "resume-error-fix", label: "上一轮出错，要先处理（占位写“处理后”）", input: {props: {ctx: composerCtx({resume: "error-fix"})}}},
    {id: "resume-error-wait", label: "上一轮出错，要稍等（占位写“稍等片刻”）", input: {props: {ctx: composerCtx({resume: "error-wait"})}}},
    {id: "resume-error-held", label: "出错且有暂停的待发消息（三档共用合起来的一句）", input: {props: {ctx: composerCtx({queued: HELD.slice(0, 2), resume: "error"})}}},
    {id: "resume-error-typed", label: "出错，写了字：发送键是发送", input: {props: {ctx: composerCtx({resume: "error", draft: {text: "换个写法，别用倒叙。", version: 1}})}}},
    {
        id: "stop-menu",
        label: "运行中，停止旁有“停止并清空待发消息”",
        input: {props: {ctx: composerCtx({queued: QUEUED}, {run: {status: "running", phase: "正在思考"}, interaction: {...conversationContext().interaction, canStop: true, stopClearing: {count: 2}}})}},
    },
    {
        id: "stopping",
        label: "停止中（继续与下拉不可用）",
        input: {props: {ctx: composerCtx({queued: HELD}, {run: {status: "stopping", phase: ""}, interaction: {...conversationContext().interaction, canStop: true, stopClearing: {count: 3}}})}},
    },
    {id: "plan-mode", label: "规划模式", input: {props: {ctx: composerCtx({mode: "plan"})}}},
    {id: "no-images", label: "模型不支持图片", input: {props: {ctx: composerCtx({modelKey: "deepseek-chat"})}}},
    // 插件的命令列在内置命令之后（ui/agent-conversation-view.md）：在输入框里打 `/` 看菜单。
    {id: "plugin-commands", label: "插件的命令（打 / 看菜单）", input: {props: {ctx: composerCtx({}, {interaction: {...conversationContext().interaction, commands: ["compact", "rename", "reload"], slashCommands: PLUGIN_COMMANDS}})}}},
    {id: "plain", label: "缺省实现（没有注入编辑器）", input: {props: {ctx: composerCtx({draft: {text: "/rename 雨夜", version: 1}})}}},
    // 单行版式没有附件条的位置：nb-story 这样不收附件的宿主才用它（收附件时退回两层）。
    {id: "inline", label: "单行版式", input: {props: {ctx: composerCtx({}, {...NO_FILES, usage: {...conversationContext().usage, contextTokens: 41_820, contextLimit: 200_000}}), layout: "inline"}}},
    {id: "inline-draft", label: "单行版式，正文多行", input: {props: {ctx: composerCtx({draft: {text: `${DRAFT_INLINE}\n第二行：再对照一下第五章。\n第三行。`, version: 1}}, {...NO_FILES, usage: {...conversationContext().usage, contextTokens: 150_000, contextLimit: 200_000}}), layout: "inline"}}},
    {id: "inline-full", label: "单行版式，上下文快满", input: {props: {ctx: composerCtx({draft: {text: "还剩多少？", version: 1}}, {...NO_FILES, usage: {...conversationContext().usage, contextTokens: 212_000, contextLimit: 200_000}}), layout: "inline"}}},
    {
        id: "fault-role-draft",
        label: "故障轻浮纸签（角色未选模型）：独立悬停框上、保留草稿，下方模型选择器原位状态点引导切换",
        input: {props: {ctx: composerCtx(
            {
                roles: SHELL_ROLES,
                models: SHELL_MODELS,
                groups: SHELL_GROUPS,
                handy: SHELL_HANDY,
                approval: SHELL_APPROVAL,
                modelKey: "role:lore",
                effectiveModel: null,
                draft: {text: "帮我查一下清末江南漕运的官职叫法，对照 [第三章 雨夜](chapter://c3)。", version: 1},
            },
            {
                availability: {
                    status: "profile-unavailable",
                    title: "“设定考据”还没选模型",
                    message: "主创默认用“设定考据”的模型对话。",
                    icon: "i-lucide-link-2-off",
                    actions: [{id: "bind-role", label: "去选模型"}],
                },
            },
        )}},
    },
    {
        id: "fault-key-rejected",
        label: "故障轻浮纸签（发话后密钥被拒 401）：草稿与图片附件完好保留，模型触发器联动危险圆点",
        input: {props: {ctx: composerCtx(
            {
                roles: SHELL_ROLES,
                models: SHELL_MODELS,
                groups: SHELL_GROUPS,
                handy: SHELL_HANDY,
                approval: SHELL_APPROVAL,
                effort: shellEffortOf("medium"),
                modelKey: "google/gemini-3.1-pro",
                effectiveModel: "Gemini 3.1 Pro",
                resume: "error-fix",
                draft: {text: DRAFT, version: 1},
                fault: {
                    tone: "danger",
                    title: "Google 密钥被拒（401）",
                    message: "换好密钥后点“已恢复，继续”，或在下方换用其他模型。",
                    icon: "i-lucide-key-round",
                    actions: [{id: "set-key", label: "去换密钥"}, {id: "dismiss-fault", label: "已恢复，继续"}],
                },
            },
        )}},
    },
    {
        id: "fault-quota",
        label: "故障轻浮纸签（额度用完）：提醒语调独立悬停 + 模型触发器琥珀圆点",
        input: {props: {ctx: composerCtx(
            {
                roles: SHELL_ROLES.map((role) => (role.key === "role:main" ? {...role, modelLabel: "DeepSeek Chat", modelIcon: icon("deepseek", "DeepSeek"), effort: "low"} : role)),
                models: SHELL_MODELS,
                groups: SHELL_GROUPS,
                handy: SHELL_HANDY,
                approval: SHELL_APPROVAL,
                effort: shellEffortOf("low"),
                modelKey: "role:main",
                effectiveModel: "DeepSeek Chat",
                resume: "error-fix",
                draft: {text: "把药铺掌柜的台词再压冷两分。", version: 1},
                fault: {
                    title: "DeepSeek 额度或余额已用完",
                    message: "充值后点“已恢复，继续”，或在下方换用其他模型。",
                    icon: "i-lucide-gauge",
                    actions: [{id: "check-provider", label: "去查看服务商"}, {id: "dismiss-fault", label: "已恢复，继续"}],
                },
            },
        )}},
    },
    {
        id: "fault-disabled",
        label: "故障轻浮纸签（模型已停用）：一步重新启用，无需进设置",
        input: {props: {ctx: composerCtx(
            {
                roles: SHELL_ROLES,
                models: SHELL_MODELS,
                groups: SHELL_GROUPS,
                handy: SHELL_HANDY,
                approval: SHELL_APPROVAL,
                effort: shellEffortOf("medium"),
                modelKey: "anthropic/claude-opus-4-5",
                effectiveModel: "Claude Opus 4.5",
                draft: {text: "继续梳理第四章的时间线。", version: 1},
            },
            {
                availability: {
                    status: "profile-unavailable",
                    title: "当前模型 Claude Opus 4.5 已停用",
                    message: "重新启用该模型，或在下方换用其他可用模型。",
                    icon: "i-lucide-ban",
                    actions: [{id: "enable-model", label: "重新启用"}],
                },
            },
        )}},
    },
    {
        id: "readonly",
        label: "只读（不能发送）",
        input: {props: {ctx: composerCtx({draft: {text: DRAFT, version: 1}}, {interaction: {...conversationContext().interaction, canSend: false, canChangeRuntime: false}})}},
    },
];

type PickerScene = LabFixtureDefinition<typeof AgentModelPicker>["scenes"][number];

const MODELS = [
    {key: "deepseek-chat", label: "DeepSeek Chat", supportsImages: false},
    {key: "claude-sonnet", label: "Claude Sonnet", supportsImages: true},
    {key: "very-long", label: "一个名字特别长的自定义本地模型 Q4_K_M", supportsImages: false},
];

type RolePickerScene = LabFixtureDefinition<typeof AgentRoleModelPicker>["scenes"][number];

const PICKER_ROLES = [
    {key: "role:tiny", name: "极轻量", axis: "gradient" as const, modelLabel: "DeepSeek Flash", icon: roleIcon("i-lucide-feather"), modelIcon: icon("deepseek", "DeepSeek")},
    {key: "role:fast", name: "快速", axis: "gradient" as const, modelLabel: "DeepSeek Flash", icon: roleIcon("i-lucide-zap"), modelIcon: icon("deepseek", "DeepSeek"), effort: "low"},
    {key: "role:main", name: "主力", axis: "gradient" as const, modelLabel: "DeepSeek V4", icon: roleIcon("i-lucide-star"), modelIcon: icon("deepseek", "DeepSeek"), effort: "high"},
    {key: "role:deep", name: "深度", axis: "gradient" as const, modelLabel: null, unavailable: "这个角色还没有绑定模型", icon: roleIcon("i-lucide-telescope")},
    {key: "role:compaction", name: "压缩", axis: "specialist" as const, modelLabel: "DeepSeek Flash", icon: roleIcon("i-lucide-fold-vertical"), modelIcon: icon("deepseek", "DeepSeek")},
    {key: "role:lore", name: "设定考据", axis: "specialist" as const, modelLabel: "GPT 6.1", icon: roleIcon("i-lucide-library"), modelIcon: icon("openai", "OpenAI"), effort: "medium"},
];
const PICKER_GROUPS = [
    {id: "deepseek", name: "DeepSeek", icon: icon("deepseek", "DeepSeek")},
    {id: "openai", name: "OpenAI", icon: icon("openai", "OpenAI")},
    {id: "openrouter", name: "OpenRouter", icon: icon("openrouter", "OpenRouter")},
    {id: "custom", name: "我的本地服务", icon: icon("", "我的本地服务")},
];
const PICKER_MODELS = [
    {key: "", label: "跟随默认", supportsImages: false},
    {key: "deepseek/v4", label: "DeepSeek V4", supportsImages: false, group: "DeepSeek", groupId: "deepseek", contextWindow: 1_000_000, reasoning: true, price: {input: 0.3, output: 1.2}},
    {key: "deepseek/flash", label: "DeepSeek Flash", supportsImages: false, group: "DeepSeek", groupId: "deepseek", contextWindow: 256_000, reasoning: false, price: {input: 0.05, output: 0.2}},
    {key: "openai/gpt", label: "GPT 6.1", supportsImages: true, group: "OpenAI", groupId: "openai", contextWindow: 400_000, reasoning: true, price: null},
    {key: "openai/broken", label: "没有密钥的模型", supportsImages: true, group: "OpenAI", groupId: "openai", unavailable: "这家服务商没有设密钥"},
    {key: "custom/qwen", label: "qwen3:8b", supportsImages: false, group: "我的本地服务", groupId: "custom", contextWindow: 32_768, reasoning: true},
];
/** OpenRouter 这样的大组：几百个模型，当前模型在中间。 */
const BIG_MODELS = Array.from({length: 587}, (_, index) => ({key: `openrouter/m-${String(index)}`, label: `vendor/model-${String(index)}`, supportsImages: index % 3 === 0, group: "OpenRouter", groupId: "openrouter", contextWindow: 128_000, reasoning: index % 2 === 0}));

const effort = (patch: Partial<NonNullable<ComposerView["effort"]>> = {}): NonNullable<ComposerView["effort"]> => ({kind: "levels", levels: ["low", "medium", "high", "xhigh"], canOff: true, verified: true, value: "high", source: "role", follow: {source: "role", name: "主力"}, ...patch});
const ENGLISH_ROLE_NAMES: Record<string, string> = {"role:tiny": "Tiny", "role:fast": "Fast", "role:main": "Main", "role:deep": "Deep", "role:compaction": "Compaction", "role:lore": "Lore research"};
const base = {roles: PICKER_ROLES, models: PICKER_MODELS, groups: PICKER_GROUPS, modelKey: "role:main", effectiveModel: "DeepSeek V4", thinkingLevels: [] as string[], thinking: null, canManage: true};
const shellEffort = (patch: Partial<NonNullable<ComposerView["effort"]>> = {}): NonNullable<ComposerView["effort"]> => effort({levels: ["low", "medium", "high", "xhigh", "max"], value: "medium", source: "role", follow: {source: "role", name: "主力", value: "medium"}, ...patch});
const shell = (patch: Partial<ComposerView> = {}, lab: {labOpen?: "models"; labWidth?: number; labFresh?: boolean; labLocale?: SampleLocale; labHandoff?: LabHandoff} = {}): RolePickerScene["input"] => ({props: {
    ...({labShell: true, ...lab} as object),
    roles: SHELL_ROLES, models: SHELL_MODELS, groups: SHELL_GROUPS, handy: SHELL_HANDY, modelKey: "", effectiveModel: "Claude Sonnet 4.5",
    thinkingLevels: [], thinking: null, thinkingStyle: "armillary", effort: shellEffort(), ...patch,
}});

/** 自己接的服务商与外部 Agent 两块并排：引擎各处在什么样子由 `engines` 定。 */
const both = (engines: Parameters<typeof externalParts>[0], patch: Partial<ComposerView> = {}, lab: Parameters<typeof shell>[1] = {}): RolePickerScene["input"] => {
    const parts = externalParts(engines, lab?.labLocale);
    return shell({
        groups: [...SHELL_GROUPS.slice(0, 2), ...parts.groups],
        models: [...SHELL_MODELS.filter((model) => model.groupId === undefined || model.groupId === "anthropic" || model.groupId === "deepseek"), ...parts.models],
        handy: {starred: ["anthropic/claude-opus-4-5", "external:codex/gpt-6-luna"], recent: ["external:antigravity/gemini-4-neon", "deepseek/deepseek-v3.2"]},
        ...patch,
    }, {labOpen: "models", labFresh: true, ...lab});
};
const CODEX_CHOSEN: Partial<ComposerView> = {modelKey: "external:codex/gpt-6-luna", effectiveModel: null, effort: codexEffort("high")};
const OPUS_CHOSEN: Partial<ComposerView> = {modelKey: "anthropic/claude-opus-4-5", effectiveModel: "Claude Opus 4.5"};
const DRAFTED: Partial<ComposerView> = {draft: {text: "接着写钟声响了之后，陈砚推门出去那一段。", version: 1}};
/** 聊到一半换到另一边：状态机是产品的（`model-handoff.ts`），只有服务端是假的。 */
const handoffScene = (id: string, label: string, side: "builtin" | "external", labHandoff: Partial<LabHandoff> = {}, lab: Parameters<typeof shell>[1] = {}): RolePickerScene => (
    {id: `handoff-${id}`, label: `整画布：换模型接着聊，${label}`, input: both(READY_ENGINES, {...(side === "builtin" ? OPUS_CHOSEN : CODEX_CHOSEN), ...DRAFTED}, {labFresh: false, labHandoff: {to: side === "builtin" ? "external:codex/gpt-6-luna" : "anthropic/claude-opus-4-5", ...labHandoff}, ...lab})}
);

export const agentRoleModelPickerScenes: RolePickerScene[] = [
    {id: "external-ready", label: "整画布：自己接的与外部 Agent 两块，都能选", input: both(READY_ENGINES)},
    {id: "external-chosen", label: "整画布：选着 Codex 的模型，思考档共用一条滑杆", input: both(READY_ENGINES, CODEX_CHOSEN)},
    {id: "external-star-river", label: "整画布：两块，Max，星轨聚能", input: both(READY_ENGINES, {thinkingStyle: "star-river", effort: shellEffort({value: "max", source: "session"})})},
    {id: "external-eclipse", label: "整画布：两块，Max，日冕望渊", input: both(READY_ENGINES, {thinkingStyle: "eclipse", effort: shellEffort({value: "max", source: "session"})})},
    {id: "lush-off", label: "整画布：Max，华丽漫溢关（缺省）", input: both(READY_ENGINES, {effort: shellEffort({value: "max", source: "session"})})},
    {id: "lush-on", label: "整画布：Max，华丽漫溢开，星渊天仪", input: both(READY_ENGINES, {thinkingLush: true, effort: shellEffort({value: "max", source: "session"})})},
    {id: "lush-star-river", label: "整画布：Max，华丽漫溢开，星轨聚能", input: both(READY_ENGINES, {thinkingLush: true, thinkingStyle: "star-river", effort: shellEffort({value: "max", source: "session"})})},
    {id: "lush-eclipse", label: "整画布：Max，华丽漫溢开，日冕望渊", input: both(READY_ENGINES, {thinkingLush: true, thinkingStyle: "eclipse", effort: shellEffort({value: "max", source: "session"})})},
    {id: "external-setup", label: "整画布：一家没装、一家没登录，组头留在原位给一步", input: both([sampleEngine("codex", "not-installed"), sampleEngine("antigravity", "antigravity-logged-out")])},
    {id: "external-used-up", label: "整画布：一家额度用完、一家清单没取到", input: both([sampleEngine("codex", "full"), sampleEngine("antigravity", null)])},
    {id: "external-loading", label: "整画布：一家正在取、一家正在登录", input: both([sampleEngine("codex", null, {loading: true}), sampleEngine("antigravity", null, {loggingIn: true})])},
    handoffScene("to-external", "自己接的 → Codex，确认", "builtin"),
    handoffScene("to-builtin", "Codex → 自己接的，确认", "external"),
    handoffScene("bot", "Bot 的对话，守在原地的是它", "builtin", {bot: true}),
    handoffScene("running", "正在回复，三选一（选停下会真的等它收口）", "builtin", {bot: true, talk: "running"}),
    handoffScene("approval", "有等批准的，三选一（先去处理会带到审批那里）", "builtin", {bot: true, talk: "approval"}),
    handoffScene("queued", "定了等说完再换，输入框上方一条能取消", "builtin", {bot: true, talk: "running", choose: "wait"}),
    handoffScene("moving", "交接中，停在整理前情", "builtin", {bot: true, outcome: "hold", choose: "confirm"}),
    handoffScene("failed-login", "没换成：没登录，给一步修复", "builtin", {outcome: "login", choose: "confirm"}),
    handoffScene("failed-write", "没换成：写不进磁盘", "external", {outcome: "write", choose: "confirm"}),
    handoffScene("trace", "已经换过去，消息流里一道轻痕，能换回", "builtin", {bot: true, landed: true}),
    handoffScene("trace-builtin", "已经换回自己接的，前面几道轻痕没有“换回”", "external", {landed: true}),
    handoffScene("narrow", "380 宽，确认", "builtin", {bot: true}, {labWidth: 380}),
    handoffScene("narrow-running", "380 宽，正在回复", "builtin", {bot: true, talk: "running"}, {labWidth: 380}),
    handoffScene("narrow-failed", "380 宽，没登录", "builtin", {outcome: "login", choose: "confirm"}, {labWidth: 380}),
    handoffScene("english", "英文，380 宽，有等批准的", "builtin", {bot: true, talk: "approval"}, {labWidth: 380, labLocale: "en-US"}),
    {id: "external-narrow", label: "整画布：380 宽，两块", input: both(READY_ENGINES, {}, {labWidth: 380})},
    {id: "external-setup-narrow", label: "整画布：380 宽，没装与没登录", input: both([sampleEngine("codex", "not-installed"), sampleEngine("antigravity", "antigravity-logged-out")], {}, {labWidth: 380})},
    {id: "roles-f2", label: "整画布：按角色，思考是星渊天仪（缺省样式），六档", input: shell()},
    {id: "all-models", label: "整画布：全部模型，常用、没填密钥与下线的留在原位", input: shell({modelKey: "anthropic/claude-opus-4-5", effectiveModel: "Claude Opus 4.5", effort: shellEffort({value: "high", source: "session", follow: {source: "model", value: "medium"}})}, {labOpen: "models"})},
    {id: "tab-switch", label: "整画布：按角色 ↔ 全部模型丝滑切页（顶栏浮纸滑移，外框 0px 零跳变）", input: shell({modelKey: "role:main", effectiveModel: "Claude Sonnet 4.5"})},
    {id: "theme-f1", label: "整画布：思考样式是星轨聚能", input: shell({thinkingStyle: "star-river", effort: shellEffort({value: "xhigh", source: "session"})})},
    {id: "theme-f3", label: "整画布：思考样式是日冕望渊", input: shell({thinkingStyle: "eclipse", effort: shellEffort({value: "xhigh", source: "session"})})},
    {id: "no-thinking", label: "整画布：模型不支持思考，整块收起、外框不变", input: shell({modelKey: "role:fast", effectiveModel: "DeepSeek V3.2", effort: {kind: "none", levels: [], canOff: false, verified: true, value: null, source: null, follow: null}})},
    {id: "narrow-320", label: "整画布：对话只有 320 宽", input: shell({}, {labWidth: 320})},
    {id: "role", label: "选了角色，思考档跟随主力的默认", input: {props: {...base, effort: effort()}}},
    {id: "role-session", label: "会话里明确选了档：有“还原”", input: {props: {...base, effort: effort({value: "medium", source: "session"}), thinking: "medium"}}},
    {id: "lowest", label: "只能降到最低档的模型：没有“关”这一格", input: {props: {...base, effort: effort({canOff: false, levels: ["low", "high", "max"], value: "low", source: "session"})}}},
    {id: "model-default", label: "选了模型，用模型自己的默认（协议默认就不思考）", input: {props: {...base, modelKey: "custom/qwen", effectiveModel: "qwen3:8b", effort: effort({value: "off", source: "model", follow: {source: "model"}})}}},
    {id: "seven", label: "七档", input: {props: {...base, effort: effort({levels: ["minimal", "low", "medium", "high", "xhigh", "max"], value: "xhigh", source: "session"})}}},
    {id: "unverified", label: "没写支持哪几档：通用档位，右边有问号", input: {props: {...base, effort: effort({verified: false, value: null, source: null, follow: null})}}},
    {id: "fixed", label: "会思考但不能调档：只写一行原因", input: {props: {...base, effort: {kind: "fixed", levels: [], canOff: false, verified: true, value: null, source: null, follow: null}}}},
    {id: "none", label: "选了模型，模型不支持思考", input: {props: {...base, modelKey: "deepseek/flash", effectiveModel: "DeepSeek Flash", effort: {kind: "none", levels: [], canOff: false, verified: true, value: null, source: null, follow: null}}}},
    {id: "unbound", label: "选的角色没绑定", input: {props: {...base, modelKey: "role:deep", effectiveModel: null, effort: {kind: "none", levels: [], canOff: false, verified: true, value: null, source: null, follow: null}}}},
    {id: "big-group", label: "OpenRouter 587 个模型，当前模型在中间（全部模型页：只出它附近的 6 行）", input: {props: {...({labOpen: "models"} as object), ...base, models: [...PICKER_MODELS, ...BIG_MODELS], modelKey: "openrouter/m-300", effectiveModel: "vendor/model-300", effort: effort({value: null, source: null, follow: null})}}},
    {id: "narrow", label: "窄面板（340px）：没有横向溢出", input: {props: {...({labWidth: 340} as object), ...base, effort: effort({levels: ["minimal", "low", "medium", "high"], value: "medium", source: "session"})}}},
    {id: "narrow-long-names", label: "窄面板（340px），角色名与模型名都很长：触发器省略前两段，档位留着", input: {props: {...({labWidth: 340} as object), ...base, roles: PICKER_ROLES.map((role) => (role.key === "role:main" ? {...role, name: "主力（写长篇正文时专用的那一个）", modelLabel: "vendor/an-extremely-long-model-name-q4_k_m"} : role)), effectiveModel: "vendor/an-extremely-long-model-name-q4_k_m", effort: effort({value: "high", source: "session"})}}},
    {id: "wide", label: "锚框比面板宽（520px）：面板右缘对齐", input: {props: {...({labWidth: 520, labOpen: "roles"} as object), ...base, effort: effort({levels: ["low", "medium", "high", "xhigh"], value: "medium", source: "session"})}}},
    {id: "english", label: "英文界面（420px）", input: {props: {...({labWidth: 420, labLocale: "en-US", labOpen: "roles"} as object), ...base, roles: PICKER_ROLES.map((role) => ({...role, name: ENGLISH_ROLE_NAMES[role.key] ?? role.name})), effort: effort({value: "high", source: "session", follow: {source: "role", name: "Main"}})}}},
    {id: "english-narrow-seven", label: "英文界面、七档、340px", input: {props: {...({labWidth: 340, labLocale: "en-US"} as object), ...base, roles: PICKER_ROLES.map((role) => ({...role, name: ENGLISH_ROLE_NAMES[role.key] ?? role.name})), effort: effort({levels: ["minimal", "low", "medium", "high", "xhigh", "max"], value: "xhigh", source: "session", follow: {source: "role", name: "Main"}})}}},
    {id: "legacy", label: "旧宿主：只给档位列表（兼容）", input: {props: {roles: PICKER_ROLES, models: PICKER_MODELS, modelKey: "role:main", effectiveModel: "DeepSeek V4", thinkingLevels: ["off", "low", "medium", "high"], thinking: "high", canManage: true}}},
];

/** 浮层里的两个零件单独看：一行模型、一条思考滑杆。整块的样子看上面的 `AgentRoleModelPicker`。 */
const rowOf = (key: string) => {
    const model = SHELL_MODELS.find((item) => item.key === key)!;
    return {model, group: SHELL_GROUPS.find((group) => group.id === model.groupId) ?? null, facts: "200K · $5 / $25", reason: model.unavailable ?? null, active: false, starred: false, canStar: true, showImageSupport: true};
};
export const agentModelRowScenes: LabFixtureDefinition<typeof AgentModelRow>["scenes"] = [
    {id: "active", label: "标了星，正在用", input: {props: {...rowOf("anthropic/claude-opus-4-5"), active: true, starred: true}}},
    {id: "plain", label: "平常的一行", input: {props: rowOf("deepseek/deepseek-chat")}},
    {id: "card", label: "常用与最近里的一个", input: {props: {...rowOf("anthropic/claude-sonnet-4-5"), card: true}}},
    {id: "unavailable", label: "服务商下线了它：不能点，右边写原因", input: {props: rowOf("custom/old")}},
];

const SKY_LEVELS = ["off", "low", "medium", "high", "xhigh", "max"];
export const agentThinkingSkyScenes: LabFixtureDefinition<typeof AgentThinkingSky>["scenes"] = [
    {id: "inherited", label: "星渊天仪：跟随默认", input: {props: {levels: SKY_LEVELS, value: "medium", home: "medium", inherited: true}}},
    {id: "own", label: "星渊天仪：自己改过，默认那一档留空心星", input: {props: {levels: SKY_LEVELS, value: "xhigh", home: "medium"}}},
    {id: "star-river", label: "星轨聚能", input: {props: {levels: SKY_LEVELS, value: "xhigh", home: "medium", skyStyle: "star-river"}}},
    {id: "eclipse", label: "日冕望渊：最高档", input: {props: {levels: SKY_LEVELS, value: "max", home: "medium", skyStyle: "eclipse"}}},
    {id: "provider", label: "交给服务商：哪一档都不标成选中", input: {props: {levels: SKY_LEVELS, value: null}}},
];

type InspectorScene = LabFixtureDefinition<typeof AgentContextInspector>["scenes"][number];

const INSPECTOR_USAGE = {contextTokens: 16_300, contextLimit: 128_000, totalTokens: 516_400, input: 96_000, output: 12_000, cacheRead: 412_000, cacheWrite: 8_400, cacheHitRate: 0.81, lastCacheHitRate: 0.94, cost: 0.42, currency: "USD" as const};

export const agentContextInspectorScenes: InspectorScene[] = [
    {id: "ready", label: "有数据", input: {props: {usage: INSPECTOR_USAGE, systemPrompt: null, inspection: {
        state: "ready", estimated: 54_000, window: 128_000, threshold: 108_000,
        areas: [{key: "system", tokens: 4_200}, {key: "tools", tokens: 3_100}, {key: "opening", tokens: 2_600}, {key: "history", tokens: 41_800}, {key: "turn", tokens: 2_300}],
        slots: [{name: "rules", extension: "nbook.agent", tokens: 2_100, placed: true}, {name: "memory", extension: "lab.memory", tokens: 0, placed: false}],
        diagnostics: [{id: "d", level: "warning", message: "the slot of lab.memory failed"}],
    }}}},
    {id: "loading", label: "正在计算", input: {props: {usage: INSPECTOR_USAGE, systemPrompt: null, inspection: {state: "loading"}}}},
    {id: "no-cache", label: "服务商不报缓存", input: {props: {usage: {...INSPECTOR_USAGE, cacheRead: 0, cacheWrite: 0, cacheHitRate: null, lastCacheHitRate: null}, systemPrompt: null, inspection: {state: "ready", estimated: 3_000, window: 32_000, threshold: 16_000, areas: [{key: "system", tokens: 500}, {key: "tools", tokens: 2_300}, {key: "opening", tokens: 0}, {key: "history", tokens: 200}, {key: "turn", tokens: 0}], slots: [], diagnostics: []}}}},
    {id: "unavailable", label: "算不出", input: {props: {usage: INSPECTOR_USAGE, systemPrompt: null, inspection: {state: "unavailable", reason: "现在算不出下一次请求：这个会话的模型用不了。"}}}},
];

export const agentMessageEditorScenes: LabFixtureDefinition<typeof AgentMessageEditor>["scenes"] = [
    {id: "default", label: "编辑", input: {props: {text: "把第三章的结尾改得更克制一点", loading: false}}},
    {id: "loading", label: "原文加载中", input: {props: {text: "", loading: true}}},
];

const TREE_NODES = [
    {id: "01KQ00CREATED", parent: null, type: "sessionCreated"},
    {id: "01KQ00RUN", parent: "01KQ00CREATED", type: "runStarted"},
    {id: "01KQ01USER", parent: "01KQ00RUN", type: "input", label: "把第三章的结尾改得更克制一点"},
    {id: "01KQ01MODEL", parent: "01KQ01USER", type: "modelStarted"},
    {id: "01KQ02ASSIST", parent: "01KQ01MODEL", type: "assistant", label: "好，我先读第三章。"},
    {id: "01KQ03TOOL", parent: "01KQ02ASSIST", type: "toolStarted", label: "read 正文/第三章.md"},
    {id: "01KQ03RESULT", parent: "01KQ03TOOL", type: "toolResult"},
    {id: "01KQ04ASSIST", parent: "01KQ03RESULT", type: "assistant", label: "结尾这段可以这样收：他没有回头，巷口的灯灭了。"},
    {id: "01KQ05USER", parent: "01KQ04ASSIST", type: "input", label: "再冷一点，去掉灯"},
    {id: "01KQ06ASSIST", parent: "01KQ05USER", type: "assistant", label: "他没有回头。雨还在下。"},
    {id: "01KQ07USER", parent: "01KQ04ASSIST", type: "input", label: "换成他回头看了一眼"},
    {id: "01KQ08ASSIST", parent: "01KQ07USER", type: "assistant", label: "他在巷口停了一下，回头看了一眼。"},
    {id: "01KQ09USER", parent: "01KQ08ASSIST", type: "input", label: "再往后写一段"},
    {id: "01KQ10ASSIST", parent: "01KQ09USER", type: "assistant", label: "巷子深处有人在咳嗽。"},
    {id: "01KQ11ASSIST", parent: "01KQ04ASSIST", type: "assistant", label: "雨越下越大。他走进巷子。"},
];
/** 每一层都分叉：主干一路往下，每层多一条支线。 */
const DEEP_TREE = Array.from({length: 12}, (_, depth) => [
    {id: `t${String(depth)}`, parent: depth === 0 ? null : `t${String(depth - 1)}`, type: "input", label: `第 ${String(depth + 1)} 层的主干`},
    ...(depth === 0 ? [] : [{id: `b${String(depth)}`, parent: `t${String(depth - 1)}`, type: "assistant", label: `第 ${String(depth + 1)} 层的支线`}]),
]).flat();
const TREE_PATH = ["01KQ00CREATED", "01KQ00RUN", "01KQ01USER", "01KQ01MODEL", "01KQ02ASSIST", "01KQ03TOOL", "01KQ03RESULT", "01KQ04ASSIST", "01KQ05USER", "01KQ06ASSIST"];

export const agentSessionTreeScenes: LabFixtureDefinition<typeof AgentSessionTree>["scenes"] = [
    {id: "ready", label: "有分叉", input: {props: {canActivate: true, tree: {state: "ready", nodes: TREE_NODES, activePath: TREE_PATH}}}},
    {id: "deep", label: "分叉很多层", input: {props: {canActivate: true, tree: {state: "ready", nodes: DEEP_TREE, activePath: DEEP_TREE.filter((node) => node.id.startsWith("t")).map((node) => node.id)}}}},
    {id: "loading", label: "读取中", input: {props: {canActivate: true, tree: {state: "loading", loaded: 2000}}}},
    {id: "unavailable", label: "读不到", input: {props: {canActivate: true, tree: {state: "unavailable", reason: "这步没做成（session-closed）。对话没动。"}}}},
    {id: "running", label: "运行中不能切换", input: {props: {canActivate: false, tree: {state: "ready", nodes: TREE_NODES, activePath: TREE_PATH}}}},
];

export const agentModelPickerScenes: PickerScene[] = [
    {id: "default", label: "模型与思考档位", input: {props: {models: MODELS, modelKey: "claude-sonnet", thinkingLevels: ["off", "low", "medium", "high"], thinking: "low"}}},
    {id: "no-thinking", label: "没有思考档位", input: {props: {models: MODELS, modelKey: "deepseek-chat", thinkingLevels: [], thinking: null}}},
    {id: "long-name", label: "模型名过长", input: {props: {models: MODELS, modelKey: "very-long", thinkingLevels: ["off", "high", "turbo"], thinking: "turbo"}}},
    {id: "none", label: "未选择模型", input: {props: {models: [], modelKey: null, thinkingLevels: [], thinking: null}}},
    {id: "disabled", label: "禁用", input: {props: {models: MODELS, modelKey: "claude-sonnet", thinkingLevels: ["low"], thinking: "low", disabled: true}}},
    {
        id: "groups",
        label: "分组、用不了的模型与“管理模型…”",
        input: {
            props: {
                models: [
                    {key: "openrouter/anthropic/claude-sonnet-5", label: "Claude Sonnet 5", supportsImages: true, group: "OpenRouter"},
                    {key: "anthropic/claude-sonnet-5", label: "Claude Sonnet 5", supportsImages: true, group: "Anthropic", unavailable: "ANTHROPIC_API_KEY 没有值"},
                    {key: "deepseek/deepseek-flash", label: "DeepSeek Flash", supportsImages: false, group: "DeepSeek"},
                ],
                modelKey: "openrouter/anthropic/claude-sonnet-5", thinkingLevels: ["low", "medium", "high"], thinking: "medium", showImageSupport: false, canManage: true,
            },
        },
    },
];

type QueuedScene = LabFixtureDefinition<typeof AgentQueuedMessages>["scenes"][number];

export const agentQueuedMessagesScenes: QueuedScene[] = [
    {id: "two", label: "补充说明与稍后发送", input: {props: {queued: QUEUED}}},
    {id: "compact", label: "紧凑：放在别的框里，有暂停的", input: {props: {queued: [...HELD.slice(0, 1), ...QUEUED], compact: true}}},
    {
        id: "many",
        label: "超过 3 条",
        input: {props: {queued: [...QUEUED, {id: "q3", text: "第三条。", delivery: "followup"}, {id: "q4", text: "第四条。", delivery: "followup"}, {id: "q5", text: "第五条。", delivery: "steer"}]}},
    },
    {id: "held", label: "暂停的待发消息（原因不止一种）", input: {props: {queued: [...HELD, ...QUEUED]}}},
    {id: "held-disabled", label: "暂停的待发消息，继续不可用", input: {props: {queued: HELD.slice(0, 2), continueDisabled: "正在停止"}}},
    {
        id: "held-narrow-en",
        label: "暂停的待发消息：390px 宽、英文界面，原因先截断、“Continue”留全",
        input: {props: {...({labWidth: 390, labLocale: "en-US"} as object), queued: [
            {id: "h1", text: "Keep the rainy-night dialogue, do not delete it.", delivery: "steer", held: {reason: "You stopped this turn"}},
            {id: "h2", text: "After chapter 3, also proofread chapter 5.", delivery: "followup", held: {reason: "You stopped this turn"}},
            {id: "h3", text: "Every morning, summarise yesterday's edits.", delivery: "followup", author: {label: "Schedule", icon: "i-lucide-calendar-clock"}, editable: false, held: {reason: "Added while idle"}},
        ]}},
    },
];
