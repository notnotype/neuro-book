/**
 * 问题报告的两端共用合同（docs/specs/feedback/issue-reports.md）：用户层的一条记录（报告、上一次询问的时刻、同意时的格式版本、
 * 限流给出的最早下一次时刻）与窗口调服务端的远程合同。
 *
 * 发送设置不在这条记录里：它是用户设置 `feedbackSettings.issueReports`（`shared/contracts.ts`），设置页与询问页写同一个值。
 *
 * 会被窗口引到，所以规则只从合同包的 `./constants` 取。
 */

import {Type} from "typebox";
import type {Static} from "typebox";

import {defineRemoteService} from "@notnotype/nb-runtime/remote";

import {defineRecord} from "nbook/shared/storage";

/** 一条记录的大小上限（`MAX_RECORD_MAX_BYTES`，`shared/storage.ts`）。 */
const RECORD_MAX_BYTES = 1024 * 1024;

/** 工具 `report_issue` 的 id（`agent.tools` 的贡献 id，末段就是交给模型的名字）；对话里的卡片按它认（`agent.toolCards`）。 */
export const FEEDBACK_REPORT_TOOL = "nbook.feedback.report_issue";

/** 应用现在的报告格式版本（协议的 `format`，输出 16）：高于同意时记下的版本时，自动发送回到没问过。 */
export const ISSUE_FORMAT_VERSION = 2;

/** 本机至多存几份报告（输出 6）、本机记录字节预算上限（小于 1 MiB 存储与 RPC 帧上限）、一个会话至多记几份（输出 2）、待发的报告存几天（输出 13）。 */
export const MAX_ISSUES = 100;
export const MAX_ISSUES_BYTES = 768 * 1024;
export const MAX_ISSUES_PER_SESSION = 10;
export const ISSUE_EXPIRY_MS = 7 * 24 * 60 * 60 * 1000;

/** 问题报告的领域分类（protocol 报告表）。 */
export const ISSUE_CATEGORIES = ["tool", "ui", "cli", "provider", "canon", "plot", "agent", "doc", "other"] as const;
export type IssueCategory = (typeof ISSUE_CATEGORIES)[number];
const CategorySchema = Type.Union([
    Type.Literal("tool"),
    Type.Literal("ui"),
    Type.Literal("cli"),
    Type.Literal("provider"),
    Type.Literal("canon"),
    Type.Literal("plot"),
    Type.Literal("agent"),
    Type.Literal("doc"),
    Type.Literal("other"),
]);

/** 本会话近期失败工具记录的一条摘要（不含参数、路径与正文）。 */
const IssueRecentErrorSchema = Type.Object({
    tool: Type.String(),
    code: Type.String(),
    ageSec: Type.Integer({minimum: 0}),
}, {additionalProperties: false});
export type IssueRecentError = Static<typeof IssueRecentErrorSchema>;

/** 报告的状态（输出 7 与“状态与转换”）：待发送、已发送、被拒、不发送。 */
export const ISSUE_STATUSES = ["pending", "sent", "rejected", "never"] as const;
export type IssueStatus = (typeof ISSUE_STATUSES)[number];
const StatusSchema = Type.Union([Type.Literal("pending"), Type.Literal("sent"), Type.Literal("rejected"), Type.Literal("never")]);

/**
 * 环境五项的取值同 protocol 的 `environment`（输出 4；取值表在合同包的 `limits.ts`：`CHANNELS`、`ENVIRONMENT_FORMS`、`ENVIRONMENT_OS`、
 * `AUDIENCE_LOCALES`）；`appVersion` 的长度由发送时的收件规则管，这里只是字符串。
 */
const IssueEnvironmentSchema = Type.Object({
    appVersion: Type.String(),
    channel: Type.Union([Type.Literal("canary"), Type.Literal("preview"), Type.Literal("stable")]),
    form: Type.Union([Type.Literal("desktop"), Type.Literal("cli")]),
    os: Type.Union([Type.Literal("windows"), Type.Literal("macos"), Type.Literal("linux"), Type.Literal("other")]),
    locale: Type.Union([Type.Literal("zh-CN"), Type.Literal("en-US"), Type.Literal("other")]),
}, {additionalProperties: false});
export type IssueEnvironment = Static<typeof IssueEnvironmentSchema>;

/**
 * 一份报告（输出 1 到 6）：
 * - `reportId`：记下时生成的随机串，协议里的 `reportId`，只用于重发去重。
 * - `at`：记下的时刻；过期（输出 13）与列表的先后都按它。
 * - `sessionId`：来源会话，只在本机，用于会话限额与去重，不发送。
 * - `format`：这份报告的协议格式版本（缺省按 1，兼容升级前留在本机的 v1 历史记录）。
 * - `tool`：已按输出 3 归类的工具/模块字段。
 * - `category`：`format: 2` 问题域分类。
 * - `issue`：脱敏之后的简述，存下的就是将要发送的全文；`redactionFailed` 为真时它是空串，原文没有存。
 * - `errorCode`、`expected`、`steps`：`format: 2` 可选结构化诊断字段，均已过脱敏。
 * - `recentErrors`：`format: 2` 自动快照的本会话近期至多 5 条失败工具记录（`{tool, code, ageSec}`）。
 * - `profile`：会话的 Profile key，内置的照写，其余是 `custom`。
 * - `sentEver`、`attempt`：同待发的反馈（有没有一次请求可能已经到了服务端；此刻有一次尝试在途），由发送队列写。
 * - `solo`：整批被收件端按外壳不合或过大拒收（输出 12）之后标上，之后这一份单独成批发；落进记录，重启后仍记得。缺省按假：
 *   记下时不写它，更早写下的记录也不用补。
 */
const IssueReportSchema = Type.Object({
    reportId: Type.String(),
    at: Type.Number(),
    sessionId: Type.String(),
    format: Type.Optional(Type.Union([Type.Literal(1), Type.Literal(2)])),
    tool: Type.String(),
    category: Type.Optional(CategorySchema),
    issue: Type.String(),
    errorCode: Type.Optional(Type.String()),
    expected: Type.Optional(Type.String()),
    steps: Type.Optional(Type.String()),
    recentErrors: Type.Optional(Type.Array(IssueRecentErrorSchema)),
    environment: IssueEnvironmentSchema,
    profile: Type.String(),
    status: StatusSchema,
    redactionFailed: Type.Boolean(),
    sentEver: Type.Boolean(),
    attempt: Type.Boolean(),
    solo: Type.Optional(Type.Boolean()),
}, {additionalProperties: false});
export type IssueReport = Static<typeof IssueReportSchema>;

/**
 * 报告的记录。大小上界：一份最坏的 `format: 2` 报告（简述 2000 码点、预期 500、步骤 800、错误码 64、5 条近期失败）按紧凑 JSON
 * 约 13–17 KB；本机保留至多 `MAX_ISSUES`（100）份，同时在写入时按 `MAX_ISSUES_BYTES`（768 KiB）修剪最旧记录，确保总体积始终
 * 远小于 1 MiB 存储与 RPC 帧上限。
 */
export const IssuesStateSchema = Type.Object({
    reports: Type.Array(IssueReportSchema),
    /** 上一次询问（把询问通知交给窗口）的时刻；没问过为 null（输出 11）。 */
    lastInquiryAt: Type.Union([Type.Number(), Type.Null()]),
    /** 同意（选自动发送）时的报告格式版本；没同意过为 null（输出 16）。 */
    consentFormat: Type.Union([Type.Integer(), Type.Null()]),
    /** 限流给出的最早下一次发送时刻；没有为 null（输出 12）。 */
    nextRetryAt: Type.Union([Type.Number(), Type.Null()]),
}, {additionalProperties: false});
export type IssuesState = Static<typeof IssuesStateSchema>;
export const FEEDBACK_ISSUES = defineRecord({key: "feedback.issues", scope: "user", locality: "shared", version: 1, schema: IssuesStateSchema, maxBytes: RECORD_MAX_BYTES});

export function emptyIssues(): IssuesState {
    return {reports: [], lastInquiryAt: null, consentFormat: null, nextRetryAt: null};
}

// ---- 窗口看到的列表（输出 7）：不含来源会话；全文最坏约 400 KB，小于 RPC 帧上限（1 MiB），所以整份列表直接放进事件 ----

const IssueViewSchema = Type.Object({
    reportId: Type.String(),
    at: Type.Number(),
    format: Type.Optional(Type.Union([Type.Literal(1), Type.Literal(2)])),
    tool: Type.String(),
    category: Type.Optional(CategorySchema),
    issue: Type.String(),
    errorCode: Type.Optional(Type.String()),
    expected: Type.Optional(Type.String()),
    steps: Type.Optional(Type.String()),
    recentErrors: Type.Optional(Type.Array(IssueRecentErrorSchema)),
    environment: IssueEnvironmentSchema,
    profile: Type.String(),
    status: StatusSchema,
    redactionFailed: Type.Boolean(),
}, {additionalProperties: false});
export type IssueView = Static<typeof IssueViewSchema>;

const IssueListSchema = Type.Object({reports: Type.Array(IssueViewSchema)}, {additionalProperties: false});
export type IssueList = Static<typeof IssueListSchema>;

const NoInput = Type.Object({}, {additionalProperties: false});

/**
 * 发送设置的取值与“前提不成立的原因”（输出 7、8）：`blocked` 为 null 表示前提成立；`dev` 此构建不发送（非发行构建或没有收件地址）、
 * `env` 已关闭（环境变量）、`basic-off` 基础统计已关、`no-notice` 还没看过发送说明（告知记录在这次运行之前还没写下）。
 * 先后同这个顺序：同时不成立时报排在前面的。
 */
export const ISSUE_BLOCKED = ["dev", "env", "basic-off", "no-notice"] as const;
export type IssueBlocked = (typeof ISSUE_BLOCKED)[number];
const SettingSchema = Type.Union([Type.Null(), Type.Literal("auto"), Type.Literal("never")]);
const IssueStatusSchema = Type.Object({
    setting: SettingSchema,
    blocked: Type.Union([Type.Null(), Type.Literal("dev"), Type.Literal("env"), Type.Literal("basic-off"), Type.Literal("no-notice")]),
}, {additionalProperties: false});
export type IssueSettingStatus = Static<typeof IssueStatusSchema>;

/**
 * 窗口调服务端。报告与它们的状态都在服务端插件里，窗口只是显示与删除：
 * - `list()`：全部报告，按记下的先后从新到旧；窗口先订阅事件再读，断开重连后重读。
 * - `remove`：删一份（输出 7 “删除”）；没有这一份时 `removed` 为假。
 * - `clear()`：全部清空（“全部清空”），交回删掉了几份。
 * - `status()`：发送设置的取值与前提不成立的原因（`IssueSettingStatus`）。报告记录打不开时照样回。
 * - `answerIssueSetting`：询问页的两个按钮（输出 10）：写发送设置（选自动发送时连同当时的报告格式版本），交回有没有写下。
 *   在设置页改设置不经过它：服务端监听设置的变化，来源不分（`backend/plugin.ts`），所以同样算回答。
 * - 事件 `changed`：报告列表变了（记下、状态变、删除、过期），带整份新列表；发送设置或前提变了时也推（窗口收到后重读 `status()`）。
 */
export const issuesContract = defineRemoteService({
    id: "nbook.feedback/issues",
    version: 1,
    provider: "server",
    callers: ["browser"],
    methods: {
        list: {input: NoInput, output: IssueListSchema, effect: "read"},
        remove: {input: Type.Object({id: Type.String()}, {additionalProperties: false}), output: Type.Object({removed: Type.Boolean()}, {additionalProperties: false}), effect: "write"},
        clear: {input: NoInput, output: Type.Object({removed: Type.Integer({minimum: 0})}, {additionalProperties: false}), effect: "write"},
        status: {input: NoInput, output: IssueStatusSchema, effect: "read"},
        answerIssueSetting: {
            input: Type.Object({value: Type.Union([Type.Literal("auto"), Type.Literal("never")])}, {additionalProperties: false}),
            output: Type.Object({written: Type.Boolean()}, {additionalProperties: false}),
            effect: "write",
        },
    },
    events: {
        changed: {filter: NoInput, payload: IssueListSchema},
    },
});
