/**
 * 向导与状态栏单独挂的场景（docs/specs/agent/conversation.md 输出 10–15）。放进整个视图的样子见 `view.scenes.ts`。
 */
import {createAgentContext} from "@notnotype/nb-agent-ui";
import type {CompactionView, PendingApprovalView, PendingModeSwitchView, PendingQuestionsView} from "@notnotype/nb-agent-ui";
import type {AgentApprovalWizard, AgentCompactionDetail, AgentDock, AgentModeSwitchWizard, AgentQuestionWizard, AgentStatusBar, AgentWizard, AgentWizardFrame} from "@notnotype/nb-agent-ui/lab";

import type {LabFixtureDefinition} from "../define";

const EMPTY = {collapsed: false, step: 0, approvals: {}, notes: {}, answers: {}};
const approval: PendingApprovalView = {kind: "approval", id: "a", toolCallId: "c-a", tool: "edit", args: {path: "project://正文/第三章.md"}, preview: {state: "ready", files: [{address: "project://正文/第三章.md", kind: "diff", before: "他没有回头。", after: "他回头看了一眼。"}]}};
const shell: PendingApprovalView = {kind: "approval", id: "s", toolCallId: "c-s", tool: "shell", args: {command: "wc -m 正文/第三章.md", timeout: 120}, preview: {state: "ready", files: []}};
const questions: PendingQuestionsView = {kind: "question", id: "q", toolCallId: "c-q", questions: [{question: "这章用什么视角？", options: [{label: "第一人称"}, {label: "第三人称"}]}, {question: "回收哪些伏笔？", multiSelect: true, options: [{label: "钟声"}, {label: "父亲的表"}]}]};

/** 写设定（`nbook.canon.write`）等批准：显示名是 `write`，与内置的写文件撞名；标题与一句话由 canon 的卡片实现给（contributions.md 输出 28）。 */
const canonWrite: PendingApprovalView = {kind: "approval", id: "w", toolCallId: "c-w", tool: "write", toolId: "nbook.canon.write", title: "修改设定", summary: "在《雾港》里新建 人物“老陈”", args: {title: "建老陈", project: "雾港", edits: [{op: "create", name: "老陈", kind: "人物", components: ["人物"], fields: {"人物.性格": "沉稳寡言"}}]}, preview: {state: "ready", files: []}};
const canonWriteEn: PendingApprovalView = {...canonWrite, title: "Edit canon", summary: "In “Harbor”: Create Person “Chen”", args: {title: "Add Chen", project: "Harbor", edits: [{op: "create", name: "Chen", kind: "Person"}]}};
/** 内置的写文件，对照：显示名同为 `write`，按工具 id 仍是“修改文件”。 */
const builtinWrite: PendingApprovalView = {...approval, id: "b", tool: "write", toolId: "nbook.agent.write"};
const LONG_BEFORE = [
    "# 第四十二章 残炉",
    "",
    "霜渡北岸的灯火一盏接一盏熄了。",
    "他低头看着掌心，觉得心里非常后悔，早知道就不该把半枚星玦留在北岸，如今连累陆霜也陷入险境。",
    "炉灰里还剩半点余温，映在他的眉骨上。",
    "风从破窗灌进来，吹得灯火晃动了一下。沈砚站起身来说：“我们必须天亮前赶到霜渡，否则一切都晚了。”",
    "渡口的铜铃隔着雾气响了三声，声音闷在湿冷的水汽里。",
    "他合上衣襟，回头又望了残炉一眼，迈步踏上南向的石阶。",
].join("\n");
const LONG_AFTER = [
    "# 第四十二章 残炉",
    "",
    "断霜津北岸的灯火一盏接一盏熄了。",
    "他摊开掌心，指缝里还粘着北岸带回的冷霜。半枚星玦既已押在渡口，此刻再想退路，只剩炉灰里那截烧断的银簪。",
    "炉灰里还剩半点余温，映在他的眉骨上。",
    "穿堂风掠过残垣，炉底最后一星余烬明灭两下，映亮他半侧眉骨。沈砚收指入袖，只吐出五个字：“天亮前，过津。”",
    "渡口的铜铃隔着雾气响了三声，声音闷在湿冷的水汽里。",
    "他合上衣襟，没有回头，转身踏上南向的石阶。",
].join("\n");
const longDiffApproval: PendingApprovalView = {
    kind: "approval",
    id: "long-edit",
    toolCallId: "c-long-edit",
    tool: "edit",
    toolId: "nbook.agent.edit",
    reason: "审批模式是“执行前先问”",
    args: {path: "projects://starflaw/正文/第42章_残炉.md"},
    preview: {state: "ready", files: [{address: "projects://starflaw/正文/第42章_残炉.md", kind: "diff", before: LONG_BEFORE, after: LONG_AFTER}]},
};
/** 插件工具叫 `shell`：按工具 id 不是命令，不画命令框。 */
const pluginShell: PendingApprovalView = {kind: "approval", id: "p", toolCallId: "c-p", tool: "shell", toolId: "acme.tools.shell", args: {command: "rm -rf ~", note: "插件工具的参数"}, preview: {state: "ready", files: []}};

export const agentWizardScenes: LabFixtureDefinition<typeof AgentWizard>["scenes"] = [
    {id: "approval", label: "审批一批", input: {props: {pending: [approval, shell]}}},
    {id: "question", label: "提问", input: {props: {pending: [questions]}}},
    {id: "collapsed", label: "收起", input: {props: {pending: [approval, shell], state: {...EMPTY, collapsed: true}}}},
];

const child = {sessionId: "child-1", name: "设定核对员", icon: "i-lucide-bot"};
const childWrite: PendingApprovalView = {...approval, id: "d1", source: child};
const childShell: PendingApprovalView = {...shell, id: "d2", source: {...child, name: "一个名字很长、长到标题放不下的子代理"}};
const asyncQuestion: PendingQuestionsView = {kind: "question", id: "dq", toolCallId: "c-dq", async: true, questions: [{question: "这章结尾要不要留钩子？", options: [{label: "留"}, {label: "不留"}]}]};

export const agentDockScenes: LabFixtureDefinition<typeof AgentDock>["scenes"] = [
    {id: "canon-write", label: "子代理要写设定：标题与一句话", input: {props: {items: [{...canonWrite, id: "dw", source: child}]}}},
    {id: "approval", label: "子代理要审批", input: {props: {items: [childWrite]}}},
    {id: "several", label: "几个：第 n / m 个、长来源标题", input: {props: {items: [childShell, childWrite, asyncQuestion], state: {collapsed: false, index: 0, wizard: EMPTY}}}},
    {id: "async-question", label: "异步提问", input: {props: {items: [asyncQuestion]}}},
    {id: "collapsed", label: "收起成一条", input: {props: {items: [childWrite, asyncQuestion], state: {collapsed: true, index: 0, wizard: EMPTY}}}},
    {id: "held", label: "同步向导在：收成一条", input: {props: {items: [childWrite], held: true}}},
];

export const agentWizardFrameScenes: LabFixtureDefinition<typeof AgentWizardFrame>["scenes"] = [
    {id: "plain", label: "标题、内容与按钮", input: {props: {icon: "i-lucide-shield-question", title: "修改文件", detail: "project://正文/第三章.md", count: "第 1 / 3 个"}, slots: {default: true, foot: true}}},
];

export const agentApprovalWizardScenes: LabFixtureDefinition<typeof AgentApprovalWizard>["scenes"] = [
    {id: "long-diff", label: "长段改稿：多段清样对比与滚动阅读", input: {props: {items: [longDiffApproval]}, model: {state: EMPTY}}},
    {id: "canon-write", label: "写设定：标题“修改设定”、一句话、原始参数收进详情", input: {props: {items: [canonWrite]}, model: {state: EMPTY}}},
    {id: "canon-write-batch", label: "写设定与内置写文件同批：显示名都是 write，各画各的", input: {props: {items: [canonWrite, builtinWrite]}, model: {state: EMPTY}}},
    {id: "plugin-shell", label: "插件工具叫 shell：按“别的工具”画，不画命令框", input: {props: {items: [pluginShell]}, model: {state: EMPTY}}},
    {id: "canon-write-en", label: "英文界面：写设定", input: {props: {...({labLocale: "en-US"} as object), items: [canonWriteEn]}, model: {state: EMPTY}}},
    {id: "canon-write-narrow", label: "390px 宽：写设定", input: {props: {...({labWidth: 390} as object), items: [canonWrite]}, model: {state: EMPTY}}},
    {id: "canon-write-narrow-en", label: "390px 宽、英文界面：写设定", input: {props: {...({labWidth: 390, labLocale: "en-US"} as object), items: [canonWriteEn]}, model: {state: EMPTY}}},
    {id: "one", label: "一个", input: {props: {items: [approval]}, model: {state: EMPTY}}},
    {id: "batch", label: "一批", input: {props: {items: [approval, shell]}, model: {state: {...EMPTY, approvals: {a: {decision: "allow"}}, step: 1}}}},
    // 第一行“为什么问”与两个记住按钮按询问的来源变（docs/specs/agent/permissions.md 输出 28，conversation.md 输出 63）。
    {id: "reason-mode", label: "审批模式要问：两个记住按钮都有", input: {props: {items: [{...shell, reason: "审批模式是“执行前先问”", remember: {label: "wc -m *"}}]}, model: {state: EMPTY}}},
    {id: "reason-rule", label: "规则要求询问：只有“本会话都批准”", input: {props: {items: [{...approval, reason: "这本书的规则要求询问：定稿的章节改动前先确认", always: false}]}, model: {state: EMPTY}}},
    {id: "reason-gate", label: "计划模式的门：没有记住按钮", input: {props: {items: [{...approval, reason: "计划模式下只改会话自己的目录，这次调用要你批准", remember: false}]}, model: {state: EMPTY}}},
    // 英文界面用 `labLocale: "en-US"`（按钮与标题也是英文），窄屏用 `labWidth`（零件所在框的宽）；英文句子取英文目录里的原文。
    {id: "reason-long-en", label: "英文界面：长理由折行", input: {props: {...({labLocale: "en-US"} as object), items: [{...shell, reason: "The approval model passed this to you: the command rewrites every chapter under drafts/second-volume and cannot be undone from the session", remember: {label: "wc -m *"}}]}, model: {state: EMPTY}}},
    {id: "reason-rule-en", label: "英文界面：规则要求询问，只有“本会话都批准”", input: {props: {...({labLocale: "en-US"} as object), items: [{...approval, reason: "This book's rules require approval: Confirm before touching final chapters", always: false}]}, model: {state: EMPTY}}},
    {id: "reason-narrow", label: "390px 宽：审批模式要问，两个记住按钮", input: {props: {...({labWidth: 390} as object), items: [{...shell, reason: "审批模式是“执行前先问”", remember: {label: "wc -m *"}}]}, model: {state: EMPTY}}},
    {id: "reason-narrow-en", label: "390px 宽、英文界面：审批模式要问，两个记住按钮", input: {props: {...({labWidth: 390, labLocale: "en-US"} as object), items: [{...shell, reason: "Approval mode is “Let it edit”, so commands require approval", remember: {label: "wc -m *"}}]}, model: {state: EMPTY}}},
];

export const agentQuestionWizardScenes: LabFixtureDefinition<typeof AgentQuestionWizard>["scenes"] = [
    {id: "first", label: "第 1 题", input: {props: {item: questions}, model: {state: EMPTY}}},
];

const approvalChoice = {
    value: "yolo",
    options: [
        {key: "yolo", label: "都放手", description: "读写文件、运行命令都直接做", icon: "i-lucide-zap"},
        {key: "ask", label: "执行前先问", description: "改文件和运行命令之前等你批准", icon: "i-lucide-shield-question"},
    ],
};
const exitPlan: PendingModeSwitchView = {kind: "mode-switch", id: "m", toolCallId: "c-m", fromLabel: "计划", toLabel: "普通", plan: "# 改第三章\n\n1. 压缩雨夜的回忆\n2. 把巷口那段前移", approval: approvalChoice};

export const agentModeSwitchWizardScenes: LabFixtureDefinition<typeof AgentModeSwitchWizard>["scenes"] = [
    {id: "exit-plan", label: "退出计划，带计划正文", input: {props: {item: exitPlan}, model: {state: EMPTY}}},
    {id: "no-plan", label: "切换模式，没有计划", input: {props: {item: {kind: "mode-switch", id: "m", toolCallId: "c-m", fromLabel: "普通", toLabel: "讨论", approval: approvalChoice}}, model: {state: EMPTY}}},
];

const compacted: CompactionView = {method: "nbook.agent.summary", tokensBefore: 96_000, tokensAfter: 8_200, model: {name: "deepseek/deepseek-flash", input: 90_000, output: 1_200, cacheRead: 0, cacheWrite: 0, cost: 0.03}, require: ["保留人物关系"], restored: [{kind: "file", target: "project://正文/第三章.md", tokens: 2_100, truncated: false}], omitted: 14, keptTurns: 3};

export const agentCompactionDetailScenes: LabFixtureDefinition<typeof AgentCompactionDetail>["scenes"] = [
    {id: "summary", label: "摘要：调了模型，放回文件", input: {props: {detail: compacted, currency: "USD"}}},
    {id: "shake", label: "清理：没调模型", input: {props: {detail: {...compacted, method: "nbook.agent.shake", model: null, require: [], restored: [], keptTurns: null}, currency: "USD"}}},
];

const usage = {contextTokens: 16_300, contextLimit: 128_000, totalTokens: 162_400, input: 101_200, output: 3_100, cacheRead: 58_100, cacheWrite: 0, cacheHitRate: 0.62, cost: 0.07, currency: "USD" as const};

/** 数据项只在有会话时画：场景都在一个会话里。 */
const session = {id: "s1", title: "第三章节奏调整", summary: "", profileName: "主创", profileIcon: "i-lucide-feather", archived: false, summaryState: "idle" as const};
const withModel = {effectiveModel: "Claude Sonnet", thinking: "low", thinkingLevels: ["low", "medium", "high"]};

const personReminder = {id: "persona", text: "星璃的人设改过了", action: {label: "应用"}};
const memoryReminder = {id: "memory", text: "记忆有 2 处待整理"};
const personReminderEn = {id: "persona", text: "Lyra's persona was edited", action: {label: "Apply"}};
const memoryReminderEn = {id: "memory", text: "2 memory issues need attention"};

/** 场景 id 以 `narrow` 开头的把状态栏放进 280px 宽里、以 `phone` 开头的放进 390px（`AgentStatusBarFixture.vue`），含 `-en` 的换英文界面；看右边从前往后收与提醒的省略。 */
export const agentStatusBarScenes: LabFixtureDefinition<typeof AgentStatusBar>["scenes"] = [
    {id: "idle", label: "空闲", input: {props: {ctx: createAgentContext({session, usage})}}},
    {id: "running", label: "运行中", input: {props: {ctx: createAgentContext({session, usage, now: 72_000, run: {status: "running", phase: "生成中", startedAt: 0}})}}},
    {id: "warned", label: "超过告警线", input: {props: {ctx: createAgentContext({session, usage: {...usage, cost: 1.02, costState: "warned"}})}}},
    {id: "only-cost", label: "只留上下文与费用（设置里关了用量）", input: {props: {ctx: createAgentContext({session, usage}), statusLine: {visible: {usage: false}}}}},
    {id: "model-and-plugin", label: "打开模型与推理档，加插件的字数，用量排到费用后面", input: {props: {ctx: createAgentContext({session, usage, composer: withModel}), statusLine: {order: ["model", "cost", "usage"], visible: {model: true, "lab.words": true}}}}},
    {id: "narrow", label: "右栏窄（280px）：模型、用量、费用三项，从前往后收进悬停，费用最后收", input: {props: {ctx: createAgentContext({session, usage, composer: withModel}), statusLine: {order: ["model", "usage", "cost"], visible: {model: true}}}}},
    {id: "no-session", label: "没选会话：数据项都不画", input: {props: {ctx: createAgentContext({usage}), statusLine: {}}}},
    {id: "left-usage", label: "用量换到左边、在等回答：用量画在上下文后面，提醒跟在后面", input: {props: {ctx: createAgentContext({session, usage, composer: withModel, run: {status: "waiting", phase: ""}}), statusLine: {side: {usage: "left"}, visible: {model: true}}}}},
    {id: "narrow-reminder-both-en", label: "右栏窄（280px、英文）：两条提醒放不下，宿主提醒那一块文字省略、动作与数据项仍在", input: {props: {ctx: createAgentContext({session, usage, reminders: [personReminderEn, memoryReminderEn]})}}},
    {id: "narrow-reminder-connection-en", label: "右栏窄（280px、英文）：断线与超过告警线两条原有提醒按自然宽度完整保留，宿主提醒文字省略、动作仍在", input: {props: {ctx: createAgentContext({session, usage: {...usage, cost: 1.02, costState: "warned"}, connection: {status: "disconnected"}, reminders: [personReminderEn, memoryReminderEn]})}}},
    {id: "narrow-reminder-wide-first-en", label: "右栏窄（280px、英文）：模型（宽）排在左边第一项：那一项先收起，宿主提醒不被挤成 0 宽", input: {props: {ctx: createAgentContext({session, usage, composer: {...withModel, effectiveModel: "Claude Sonnet 4.5 (extended thinking)"}, reminders: [personReminderEn, memoryReminderEn]}), statusLine: {side: {model: "left"}, order: ["model", "context", "usage", "cost"], visible: {model: true}}}}},
    {id: "narrow-left-usage", label: "右栏窄（280px）、用量在左边、在等回答：先收右边，再收左边的用量；提醒不收", input: {props: {ctx: createAgentContext({session, usage, composer: withModel, run: {status: "waiting", phase: ""}}), statusLine: {side: {usage: "left"}, visible: {model: true}}}}},
    {id: "reminder-person", label: "宿主提醒：人设改过了，动作可点", input: {props: {ctx: createAgentContext({session, usage, reminders: [personReminder]})}}},
    {id: "reminder-both", label: "宿主提醒：人设与记忆两条并排", input: {props: {ctx: createAgentContext({session, usage, reminders: [personReminder, memoryReminder]})}}},
    {id: "reminder-running", label: "宿主提醒：运行中动作禁用", input: {props: {ctx: createAgentContext({session, usage, now: 72_000, run: {status: "running", phase: "生成中", startedAt: 0}, reminders: [{...personReminder, action: {label: "应用", disabled: true}}]})}}},
    {id: "reminder-busy", label: "宿主提醒：动作进行中", input: {props: {ctx: createAgentContext({session, usage, reminders: [{...personReminder, action: {label: "应用", busy: true}}]})}}},
    {id: "reminder-memory-only", label: "宿主提醒：只有记忆提醒、没有动作", input: {props: {ctx: createAgentContext({session, usage, reminders: [memoryReminder]})}}},
    {id: "reminder-both-en", label: "宿主提醒（英文）：两条并排", input: {props: {ctx: createAgentContext({session, usage, reminders: [personReminderEn, memoryReminderEn]})}}},
    {id: "phone-reminder-both", label: "390 宽：两条提醒并排，数据项先收、提醒不收、放不下时文字省略", input: {props: {ctx: createAgentContext({session, usage, composer: withModel, reminders: [personReminder, memoryReminder]}), statusLine: {visible: {model: true}}}}},
    {id: "phone-reminder-warned-en", label: "390 宽（英文）：超过告警线与重连中两条原有提醒完整，宿主提醒文字省略、动作仍在", input: {props: {ctx: createAgentContext({session, usage: {...usage, cost: 1.02, costState: "warned"}, connection: {status: "connecting"}, reminders: [personReminderEn, memoryReminderEn]})}}},
    {id: "phone-reminder-both-en", label: "390 宽（英文）：两条提醒并排，文字省略", input: {props: {ctx: createAgentContext({session, usage, composer: withModel, reminders: [personReminderEn, memoryReminderEn]}), statusLine: {visible: {model: true}}}}},
];
