/**
 * `nbook.agent` 的设置项，都只在用户层：它们跟着人走，不跟着书走。
 *
 * - 按 Profile 增减工具、设模型缺省：显示在“Profile”页里（docs/specs/agent/profile-settings.md）。
 * - 新对话的审批模式：显示在“Bot”页的“聊天与派活”里；审批规则没有专门的页面，列在“高级”的“其它”（docs/specs/agent/permissions.md）。
 * - 运行保护（docs/specs/agent/run-guards.md）：花费、重试与压缩在“服务商与模型”页，`nbook.models` 的两个超时也指向那个分区；
 *   继续的方式与派活的上限在“Bot”页；重复调用的阈值和模型请求记录一起，在“高级”页。
 * - 模型请求记录（docs/specs/agent/request-trace.md 的设置表）：自己画页面，记录关着时下面几项停用。
 * - 外部 Agent 的总开关：自己一个分区，单独占左栏一页。
 */

import {Type} from "typebox";
import type {Static} from "typebox";

import {defineSettings} from "nbook/shared/settings";
import {SETTINGS_SECTIONS_POINT} from "nbook/plugins/settings/shared/contracts";
import type {WrittenSettingsPageDeclaration, WrittenSettingsSectionDeclaration} from "nbook/plugins/settings/shared/sections";

import {RulesSchema} from "./permissions";
import {agentText} from "./text";

const ToolBindingSchema = Type.Object({
    added: Type.Array(Type.String({minLength: 1})),
    removed: Type.Array(Type.String({minLength: 1})),
}, {additionalProperties: false});

/** 工具绑定另有按全局对象加、减的（profile-settings.md 输出 29）；可派的子代理、Skill、表情包的绑定没有。 */
const ProfileToolBindingSchema = Type.Object({
    added: Type.Array(Type.String({minLength: 1})),
    removed: Type.Array(Type.String({minLength: 1})),
    objects: Type.Optional(ToolBindingSchema),
}, {additionalProperties: false});

const ApprovalModeSchema = Type.Union([Type.Literal("yolo"), Type.Literal("ask"), Type.Literal("allow-writes"), Type.Literal("auto")]);
export type ApprovalMode = Static<typeof ApprovalModeSchema>;

const ProfileSettingSchema = Type.Object({
    /** `<服务商>/<模型>`；与 `role` 都写时它优先（docs/specs/models/service.md 输出 8）。 */
    model: Type.Optional(Type.String({minLength: 1})),
    role: Type.Optional(Type.String({minLength: 1})),
    /** 已不生效：新对话的审批模式只看 `approvalMode` 一项。留在形状里是为了旧文件照样读得了，下次写这个 Profile 时去掉。 */
    approvalMode: Type.Optional(ApprovalModeSchema),
    /** 可派的子代理在 Profile 声明之外加、减的（profile-settings.md 输出 25）；形状与规则同工具绑定。 */
    agents: Type.Optional(ToolBindingSchema),
    /** 可用的 Skill 在 Profile 声明之外加、减的（profile-settings.md 输出 26）；形状与规则同工具绑定。 */
    skills: Type.Optional(ToolBindingSchema),
    /** 提示词里列的表情包在 Profile 声明之外加、减的（profile-settings.md 输出 27）；形状与规则同工具绑定。 */
    stickers: Type.Optional(ToolBindingSchema),
}, {additionalProperties: false});

export const ToolBindingsSchema = Type.Record(Type.String({minLength: 1}), ProfileToolBindingSchema);
export const ProfileSettingsSchema = Type.Record(Type.String({minLength: 1}), ProfileSettingSchema);

export type ToolBinding = Static<typeof ToolBindingSchema>;
export type ProfileToolBinding = Static<typeof ProfileToolBindingSchema>;
export type ProfileSetting = Static<typeof ProfileSettingSchema>;

/** 花费、重试与时限：和模型一起放在“服务商与模型”页（run-guards.md）；`nbook.models` 的两个时限等也按这个 id 指过来。 */
export const RUN_GUARDS_SECTION = "nbook.agent.reliability";
export const RUN_GUARDS_SECTION_DECLARATION: WrittenSettingsSectionDeclaration = {
    description: agentText("settingsSections.reliability.description"),
    icon: "i-lucide-shield-check",
    category: "ai",
    place: "models",
    order: 30,
    groups: [{id: "guards"}, {id: "requests"}],
    keywords: [
        agentText("settingsSections.reliability.keywords.guards"),
        agentText("settingsSections.reliability.keywords.requests"),
        agentText("settingsSections.reliability.keywords.timeouts"),
    ],
};

/** 对话怎么继续、子代理与后台任务的上限：放在“Bot”页。 */
export const CONVERSATIONS_SECTION = "nbook.agent.conversations";
export const CONVERSATIONS_SECTION_DECLARATION: WrittenSettingsSectionDeclaration = {
    description: agentText("settingsSections.conversations.description"),
    icon: "i-lucide-messages-square",
    category: "ai",
    place: "bots",
    order: 50,
    groups: [{id: "resume"}, {id: "subagents"}],
    keywords: [
        agentText("settingsSections.conversations.keywords.approval"),
        agentText("settingsSections.conversations.keywords.resume"),
        agentText("settingsSections.conversations.keywords.subagents"),
        agentText("settingsSections.conversations.keywords.jobs"),
        agentText("settingsSections.conversations.keywords.thinkingStyle"),
    ],
};

/** 外部 Agent 的双家真实额度总览与空闲换用推荐：“外部 Agent”页常驻左栏第一项与右区工作台宿主（`ExternalUsagePage.vue`）。 */
export const EXTERNAL_USAGE_SECTION = "nbook.agent.external-usage";
export const EXTERNAL_USAGE_SECTION_DECLARATION: WrittenSettingsPageDeclaration = {
    description: agentText("settingsPages.external-usage.description"),
    icon: "i-lucide-gauge",
    category: "ai",
    place: "external",
    order: 0,
    layout: "column",
    layers: ["user"],
    ownHeadings: true,
    keywords: [
        agentText("settingsPages.external-usage.keywords.usage"),
        agentText("settingsPages.external-usage.keywords.standby"),
    ],
};

/** 后台运行、桌面托盘常驻、终端 `nbook` 命令、外部 Agent 读写权限与全站已放行规则：在“外部 Agent → 读写作品”上半段（`ExternalAccessPage.vue`）。 */
export const EXTERNAL_SECTION = "nbook.agent.external";
export const EXTERNAL_SECTION_DECLARATION: WrittenSettingsPageDeclaration = {
    description: agentText("settingsPages.external.description"),
    icon: "i-lucide-square-terminal",
    category: "ai",
    place: "external",
    order: 1,
    layers: ["user"],
    ownHeadings: true,
    settingRows: true,
    keywords: [agentText("settingsPages.external.keywords.calls")],
};

/** 能不能用、账号、默认模型与额度：“外部 Agent”页最上面一段，页面自己画（`CodexPage.vue`）。 */
export const CODEX_SECTION = "nbook.agent.codex";
export const CODEX_SECTION_DECLARATION: WrittenSettingsPageDeclaration = {
    description: agentText("settingsPages.codex.description"),
    icon: "i-lucide-square-terminal",
    category: "ai",
    place: "external",
    order: 5,
    layers: ["user"],
    ownHeadings: true,
    settingRows: true,
    keywords: [agentText("settingsPages.codex.keywords.usage"), agentText("settingsPages.codex.keywords.model"), agentText("settingsPages.codex.keywords.account")],
};

/** Antigravity（ACP）能不能用、账号、默认模型与额度：紧挨在 Codex 一段下面，同样由 `CodexPage.vue` 按引擎画。 */
export const ANTIGRAVITY_SECTION = "nbook.agent.antigravity";
export const ANTIGRAVITY_SECTION_DECLARATION: WrittenSettingsPageDeclaration = {
    description: agentText("settingsPages.antigravity.description"),
    icon: "i-lucide-rocket",
    category: "ai",
    place: "external",
    order: 6,
    layers: ["user"],
    ownHeadings: true,
    settingRows: true,
    keywords: [agentText("settingsPages.antigravity.keywords.usage"), agentText("settingsPages.antigravity.keywords.model"), agentText("settingsPages.antigravity.keywords.account")],
};

/** 模型请求记录与重复调用的阈值：页面自己画（`RequestTracePage.vue`），放在“高级”页。 */
export const REQUESTS_SECTION = "nbook.agent.requests";
export const REQUESTS_SECTION_DECLARATION: WrittenSettingsPageDeclaration = {
    description: agentText("settingsPages.requests.description"),
    icon: "i-lucide-activity",
    category: "ai",
    place: "advanced",
    order: 10,
    layers: ["user"],
    ownHeadings: true,
    settingRows: true,
    keywords: [
        agentText("settingsPages.requests.keywords.trace"),
        agentText("settingsPages.requests.keywords.payload"),
        agentText("settingsPages.requests.keywords.loops"),
    ],
};

export const AGENT_SECTION_CONTRIBUTIONS = [
    {capability: SETTINGS_SECTIONS_POINT, id: RUN_GUARDS_SECTION, declaration: RUN_GUARDS_SECTION_DECLARATION},
    {capability: SETTINGS_SECTIONS_POINT, id: CONVERSATIONS_SECTION, declaration: CONVERSATIONS_SECTION_DECLARATION},
];

/** “Profile”页（profile-settings.md）：这两项由页面画，不进“其它”。 */
export const PROFILES_SECTION = "nbook.agent.profiles";

/** “Skill”页（skills.md 输出 25）：只有页面，没有配置项。 */
export const SKILLS_SECTION = "nbook.agent.skills";

/** “状态栏”页（conversation.md 输出 46）：`statusLine` 由页面画，不进“其它”。 */
export const STATUS_LINE_SECTION = "nbook.agent.status-line";

/** 单个外部 Agent 模型的用户层偏好：是否启用，以及该模型自己的默认思考档位。 */
export const ExternalModelSettingSchema = Type.Object({
    enabled: Type.Optional(Type.Boolean()),
    defaultEffort: Type.Optional(Type.String({maxLength: 200})),
}, {additionalProperties: false});
export const ExternalModelsMapSchema = Type.Record(Type.String({minLength: 1, maxLength: 200}), ExternalModelSettingSchema);
export type ExternalModelSetting = Static<typeof ExternalModelSettingSchema>;
export type ExternalModelsMap = Static<typeof ExternalModelsMapSchema>;

/** 状态栏的设置（conversation.md 输出 45）：只记改过的次序、显隐与边；形状同 nb-agent-ui 的 `StatusLineSetting`。 */
export const StatusLineSchema = Type.Object({
    order: Type.Optional(Type.Array(Type.String({minLength: 1}), {maxItems: 64})),
    visible: Type.Optional(Type.Record(Type.String({minLength: 1}), Type.Boolean())),
    side: Type.Optional(Type.Record(Type.String({minLength: 1}), Type.Union([Type.Literal("left"), Type.Literal("right")]))),
}, {additionalProperties: false});

export const agentSettings = defineSettings("nbook.agent", {
    statusLine: {
        schema: StatusLineSchema,
        default: {},
        title: agentText("settings.statusLine.title"),
        description: agentText("settings.statusLine.description"),
        layers: ["user"],
        section: STATUS_LINE_SECTION,
    },
    /**
     * 新会话审批模式的初值（permissions.md 输出 22）；会话建好之后各改各的。界面只给两档；存着的旧值 `allow-writes`、`auto` 照旧按原来的
     * 含义判，它们跑命令时仍会问，所以显示成“执行前先问”。
     */
    approvalMode: {
        schema: ApprovalModeSchema,
        default: "yolo",
        title: agentText("settings.approvalMode.title"),
        description: agentText("settings.approvalMode.description"),
        layers: ["user"],
        section: CONVERSATIONS_SECTION,
        group: "resume",
        order: 10,
        choices: [{value: "yolo"}, {value: "ask"}, ...["allow-writes", "auto"].map((value) => ({value: value as "allow-writes" | "auto", title: agentText("settings.approvalMode.choices.ask.title"), replacedBy: "ask" as const}))],
    },
    /** 对话里选“以后都允许”记下的规则，与手写进设置文件的规则（permissions.md 输出 5、23）。没有专门的页面，列在“其它”。 */
    permissionRules: {
        schema: RulesSchema,
        default: [],
        title: agentText("settings.permissionRules.title"),
        description: agentText("settings.permissionRules.description"),
        layers: ["user"],
        order: 20,
    },
    modeWriteAction: {
        schema: Type.Union([Type.Literal("deny"), Type.Literal("ask")]),
        default: "deny",
        title: agentText("settings.modeWriteAction.title"),
        layers: ["user"],
        order: 30,
        choices: [{value: "deny"}, {value: "ask"}],
    },
    toolBindings: {
        schema: ToolBindingsSchema,
        default: {},
        title: agentText("settings.toolBindings.title"),
        description: agentText("settings.toolBindings.description"),
        layers: ["user"],
        section: PROFILES_SECTION,
    },
    profileSettings: {
        schema: ProfileSettingsSchema,
        default: {},
        title: agentText("settings.profileSettings.title"),
        description: agentText("settings.profileSettings.description"),
        layers: ["user"],
        section: PROFILES_SECTION,
    },
    modelRetries: {
        schema: Type.Integer({minimum: 0, maximum: 20}),
        // 5 次：抖动超过十几秒就停下等用户点继续（harness/runtime.md 输出 117 的出错即关门）；原来是 10。
        default: 5,
        title: agentText("settings.modelRetries.title"),
        description: agentText("settings.modelRetries.description"),
        ui: {unit: agentText("settings.modelRetries.unit")},
        layers: ["user"],
        section: RUN_GUARDS_SECTION,
        group: "requests",
        order: 10,
    },
    /** 有留着的话时继续怎么发（docs/specs/agent/conversation.md 输出 47）；界面点继续时现读。 */
    resumeMode: {
        schema: Type.Union([Type.Literal("merge"), Type.Literal("keep"), Type.Literal("followups")]),
        default: "merge",
        title: agentText("settings.resumeMode.title"),
        layers: ["user"],
        section: CONVERSATIONS_SECTION,
        group: "resume",
        order: 10,
        choices: [{value: "merge"}, {value: "keep"}, {value: "followups"}],
    },
    /** 选模型浮层里思考滑杆背后的动画；三套只是样子不同，档位与操作一样。 */
    thinkingStyle: {
        schema: Type.Union([Type.Literal("armillary"), Type.Literal("star-river"), Type.Literal("eclipse")]),
        default: "armillary",
        title: agentText("settings.thinkingStyle.title"),
        description: agentText("settings.thinkingStyle.description"),
        layers: ["user"],
        section: CONVERSATIONS_SECTION,
        group: "resume",
        order: 20,
        choices: [{value: "armillary"}, {value: "star-river"}, {value: "eclipse"}],
    },
    /** 高、极高与最高档的星辉漫过整个选模型浮层；关着时收在滑杆与四缘，列表文字更清楚。 */
    thinkingAuraLush: {
        schema: Type.Boolean(),
        default: false,
        title: agentText("settings.thinkingAuraLush.title"),
        description: agentText("settings.thinkingAuraLush.description"),
        layers: ["user"],
        section: CONVERSATIONS_SECTION,
        group: "resume",
        order: 21,
    },
    warnCost: {
        schema: Type.Number({minimum: 0}),
        default: 0,
        title: agentText("settings.warnCost.title"),
        description: agentText("settings.warnCost.description"),
        ui: {unit: agentText("settings.warnCost.unit")},
        layers: ["user"],
        section: RUN_GUARDS_SECTION,
        group: "guards",
        order: 10,
    },
    maxCost: {
        schema: Type.Number({minimum: 0}),
        default: 0,
        title: agentText("settings.maxCost.title"),
        description: agentText("settings.maxCost.description"),
        ui: {unit: agentText("settings.maxCost.unit")},
        layers: ["user"],
        section: RUN_GUARDS_SECTION,
        group: "guards",
        order: 20,
    },
    toolLoopThreshold: {
        schema: Type.Integer({minimum: 0, maximum: 100}),
        default: 5,
        title: agentText("settings.toolLoopThreshold.title"),
        description: agentText("settings.toolLoopThreshold.description"),
        ui: {unit: agentText("settings.toolLoopThreshold.unit")},
        layers: ["user"],
        section: REQUESTS_SECTION,
        order: 50,
    },
    /** 是否启用本机的 Codex 外部 Agent：停用后从选模型与状态栏额度入口收起，不删除程序路径与历史会话。 */
    codexEnabled: {
        schema: Type.Boolean(),
        default: true,
        title: agentText("settings.codexEnabled.title"),
        description: agentText("settings.codexEnabled.description"),
        layers: ["user"],
        section: CODEX_SECTION,
        order: 5,
    },
    /** 外部对话用的 Codex（external-sessions.md“输入与前置条件”）；空时在 `PATH` 里找。 */
    codexPath: {
        schema: Type.String({maxLength: 4096}),
        default: "",
        title: agentText("settings.codexPath.title"),
        description: agentText("settings.codexPath.description"),
        layers: ["user"],
        section: CODEX_SECTION,
        order: 10,
    },
    /** 新对话默认用的模型与思考等级（external-sessions.md 输出 6）：值是 Codex 清单里的名字，空串是没有定。 */
    codexModel: {
        schema: Type.String({maxLength: 200}),
        default: "",
        title: agentText("settings.codexModel.title"),
        layers: ["user"],
        section: CODEX_SECTION,
        order: 20,
    },
    codexEffort: {
        schema: Type.String({maxLength: 200}),
        default: "",
        title: agentText("settings.codexEffort.title"),
        layers: ["user"],
        section: CODEX_SECTION,
        order: 30,
    },
    /** Codex 模型清单中逐模型的启用开关与默认思考档覆盖。 */
    codexModels: {
        schema: ExternalModelsMapSchema,
        default: {},
        title: agentText("settings.codexModels.title"),
        description: agentText("settings.codexModels.description"),
        layers: ["user"],
        section: CODEX_SECTION,
        order: 40,
    },
    /** 是否启用本机的 Antigravity 外部 Agent：停用后从选模型与状态栏额度入口收起。 */
    antigravityEnabled: {
        schema: Type.Boolean(),
        default: true,
        title: agentText("settings.antigravityEnabled.title"),
        description: agentText("settings.antigravityEnabled.description"),
        layers: ["user"],
        section: ANTIGRAVITY_SECTION,
        order: 5,
    },
    /** 外部对话用的 Antigravity CLI（`agy`）（external-sessions.md“输入与前置条件”）；空时在 `PATH` 里找。 */
    antigravityPath: {
        schema: Type.String({maxLength: 4096}),
        default: "",
        title: agentText("settings.antigravityPath.title"),
        description: agentText("settings.antigravityPath.description"),
        layers: ["user"],
        section: ANTIGRAVITY_SECTION,
        order: 10,
    },
    /** Antigravity 新对话默认用的模型与思考等级（external-sessions.md 输出 6）：空串是没有定。 */
    antigravityModel: {
        schema: Type.String({maxLength: 200}),
        default: "",
        title: agentText("settings.antigravityModel.title"),
        layers: ["user"],
        section: ANTIGRAVITY_SECTION,
        order: 20,
    },
    antigravityEffort: {
        schema: Type.String({maxLength: 200}),
        default: "",
        title: agentText("settings.antigravityEffort.title"),
        layers: ["user"],
        section: ANTIGRAVITY_SECTION,
        order: 30,
    },
    /** Antigravity 模型清单中逐模型的启用开关与默认思考档覆盖。 */
    antigravityModels: {
        schema: ExternalModelsMapSchema,
        default: {},
        title: agentText("settings.antigravityModels.title"),
        description: agentText("settings.antigravityModels.description"),
        layers: ["user"],
        section: ANTIGRAVITY_SECTION,
        order: 40,
    },
    // 子代理与任务中心的上限（subagents.md、jobs.md）：缺省值与硬上限是 t14 第 27 条定的。
    subagentDepth: {
        schema: Type.Integer({minimum: 1, maximum: 5}),
        default: 3,
        title: agentText("settings.subagentDepth.title"),
        ui: {unit: agentText("settings.subagentDepth.unit")},
        layers: ["user"],
        section: CONVERSATIONS_SECTION,
        group: "subagents",
        order: 10,
    },
    subagentsPerSession: {
        schema: Type.Integer({minimum: 1, maximum: 16}),
        default: 8,
        title: agentText("settings.subagentsPerSession.title"),
        ui: {unit: agentText("settings.subagentsPerSession.unit")},
        layers: ["user"],
        section: CONVERSATIONS_SECTION,
        group: "subagents",
        order: 20,
    },
    backgroundJobs: {
        schema: Type.Integer({minimum: 1, maximum: 32}),
        default: 16,
        title: agentText("settings.backgroundJobs.title"),
        description: agentText("settings.backgroundJobs.description"),
        ui: {unit: agentText("settings.backgroundJobs.unit")},
        layers: ["user"],
        section: CONVERSATIONS_SECTION,
        group: "subagents",
        order: 30,
    },
    // 前台的 shell 跑过这么多秒还没结束就转后台（builtin-tools.md），0 为不转（t22 决定 2）。
    shellAutoBackground: {
        schema: Type.Integer({minimum: 0, maximum: 3600}),
        default: 60,
        title: agentText("settings.shellAutoBackground.title"),
        description: agentText("settings.shellAutoBackground.description"),
        ui: {unit: agentText("settings.shellAutoBackground.unit")},
        layers: ["user"],
        section: CONVERSATIONS_SECTION,
        group: "subagents",
        order: 40,
    },
    // 总开关：关掉后外部 Agent 经命令行与 MCP 的工具调用一律得 `external-disabled`（nbook.agent/external 的 `call`）。
    externalCalls: {
        schema: Type.Boolean(),
        default: true,
        title: agentText("settings.externalCalls.title"),
        description: agentText("settings.externalCalls.description"),
        layers: ["user"],
        section: EXTERNAL_SECTION,
        order: 10,
    },
    // 外部 Agent 调用 NeuroBook 工具时的审批模式（permissions.md 输出 31）：没有用户亲手打的字可判，所以没有 `auto`；`allow-writes` 是旧值。
    externalApprovalMode: {
        schema: Type.Union([Type.Literal("yolo"), Type.Literal("ask"), Type.Literal("allow-writes")]),
        default: "yolo",
        title: agentText("settings.externalApprovalMode.title"),
        description: agentText("settings.externalApprovalMode.description"),
        layers: ["user"],
        section: EXTERNAL_SECTION,
        order: 20,
        choices: [{value: "yolo"}, {value: "ask"}, {value: "allow-writes", title: agentText("settings.externalApprovalMode.choices.ask.title"), replacedBy: "ask"}],
    },
    // 模型请求记录：缺省开着并存原始请求体、留 14 天、不记请求头（t30 决定 8 到 10）。
    requestTrace: {
        schema: Type.Boolean(),
        default: true,
        title: agentText("settings.requestTrace.title"),
        description: agentText("settings.requestTrace.description"),
        layers: ["user"],
        section: REQUESTS_SECTION,
        order: 10,
    },
    requestTracePayload: {
        schema: Type.Boolean(),
        default: true,
        title: agentText("settings.requestTracePayload.title"),
        description: agentText("settings.requestTracePayload.description"),
        layers: ["user"],
        section: REQUESTS_SECTION,
        order: 20,
    },
    requestTraceDays: {
        schema: Type.Integer({minimum: 1, maximum: 365}),
        default: 14,
        title: agentText("settings.requestTraceDays.title"),
        ui: {unit: agentText("settings.requestTraceDays.unit")},
        layers: ["user"],
        section: REQUESTS_SECTION,
        order: 30,
    },
    requestTraceHeaders: {
        schema: Type.Boolean(),
        default: false,
        title: agentText("settings.requestTraceHeaders.title"),
        description: agentText("settings.requestTraceHeaders.description"),
        layers: ["user"],
        section: REQUESTS_SECTION,
        order: 40,
    },
});
