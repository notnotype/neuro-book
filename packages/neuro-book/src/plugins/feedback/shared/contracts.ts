/**
 * `nbook.feedback` 两端共用的合同（docs/specs/feedback/surveys.md）：设置、服务端入口存的那一条记录、窗口调服务端的远程合同。
 *
 * 问卷与答卷的格式规则一律取合同包 `@notnotype/nb-site-feedback-contract`；这里会被窗口引到，所以只从它的 `./constants` 取
 * （`src/architecture.test.ts` 的 `PACKAGE_SIDES`），主入口的 TypeBox schema 不进来。记录与远程合同里问卷的 schema 只描述形状，
 * 合不合格由服务端入口取清单时用 `surveyIssues(…, "client")` 判过（`backend/fetcher.ts`）。
 */

import {Type} from "typebox";
import type {Static} from "typebox";

import {defineRemoteService} from "@notnotype/nb-runtime/remote";

import {defineSettings} from "nbook/shared/settings";
import {defineRecord} from "nbook/shared/storage";

export const FEEDBACK_PLUGIN = "nbook.feedback";

/** 设置窗口里“问卷”页的分区 id，与插件 id 相同（同遥测的“隐私”页）；页面由浏览器入口交付。 */
export const FEEDBACK_SECTION = FEEDBACK_PLUGIN;

/** 一个设置（surveys.md“输入与前置条件”）：只在用户层，标题走约定键 `settings.invites.title`。 */
export const feedbackSettings = defineSettings(FEEDBACK_PLUGIN, {
    invites: {
        schema: Type.Boolean(),
        default: true,
        layers: ["user"],
        section: FEEDBACK_SECTION,
    },
    /**
     * 发送设置“把 Agent 遇到的问题发给开发者”（issue-reports.md 输入一节）：`null` 是没问过，`auto`、`never` 是用户的回答。回答之后
     * 不能回到 `null`（设置页没有“恢复默认”）；报告格式升级时由服务端清回 `null`（输出 16）。询问页与设置页写同一个值。
     */
    issueReports: {
        schema: Type.Union([Type.Null(), Type.Literal("auto"), Type.Literal("never")]),
        default: null,
        title: {"zh-CN": "把 Agent 遇到的问题发给开发者", "en-US": "Send problems the agent runs into to the developers"},
        layers: ["user"],
        section: FEEDBACK_SECTION,
    },
});

// 问卷的形状（protocol 问卷格式）：只列应用认识的字段。存进记录之前已按这些字段重新组过（多余的字段丢掉），所以记录的大小只由
// 认识的字段决定。
const OptionSchema = Type.Object({id: Type.String(), label: Type.String()}, {additionalProperties: false});
const questionBase = {id: Type.String(), prompt: Type.String(), required: Type.Boolean()};
const QuestionSchema = Type.Union([
    Type.Object({...questionBase, kind: Type.Literal("single"), options: Type.Array(OptionSchema)}, {additionalProperties: false}),
    Type.Object({...questionBase, kind: Type.Literal("multi"), options: Type.Array(OptionSchema), maxChoices: Type.Integer()}, {additionalProperties: false}),
    Type.Object({...questionBase, kind: Type.Literal("rating"), lowLabel: Type.String(), highLabel: Type.String()}, {additionalProperties: false}),
    Type.Object({...questionBase, kind: Type.Literal("text"), maxLength: Type.Integer()}, {additionalProperties: false}),
]);
const AudienceSchema = Type.Object({
    appVersion: Type.Optional(Type.Object({min: Type.Optional(Type.String()), max: Type.Optional(Type.String())}, {additionalProperties: false})),
    os: Type.Optional(Type.Array(Type.String())),
    locale: Type.Optional(Type.Array(Type.String())),
    channel: Type.Optional(Type.Array(Type.String())),
    minInstallDays: Type.Optional(Type.Integer()),
}, {additionalProperties: false});
export const SurveyShape = Type.Object({
    id: Type.String(),
    title: Type.String(),
    intro: Type.String(),
    closesAt: Type.String(),
    audience: AudienceSchema,
    questions: Type.Array(QuestionSchema),
}, {additionalProperties: false});

/** 形状与合同包的 `Survey` 相同：存下的问卷直接交给合同包的规则（`responseIssues` 等），类型检查在那些调用处核对。 */
export type StoredSurvey = Static<typeof SurveyShape>;

/**
 * 一份问卷在本机记下的结局（surveys.md 状态表）：`invited` 邀请过；`submitted` 已交过；`ended` 已结束；`unconfirmed` 没能确认。
 * 没有记录的就是没邀请过；“待发送”看有没有待发的答卷，不在这里记：待发的答卷撤回（收满、取消、满 7 天没发出）后回到之前的状态，
 * 之前的状态就是这里没被改过的值。
 */
export const MARK_STATUSES = ["invited", "submitted", "ended", "unconfirmed"] as const;
export type MarkStatus = (typeof MARK_STATUSES)[number];

const MarkSchema = Type.Object({
    id: Type.String(),
    status: Type.Union([Type.Literal("invited"), Type.Literal("submitted"), Type.Literal("ended"), Type.Literal("unconfirmed")]),
    /**
     * 离开本机清单的时刻（本机时钟）；还在清单里时为 null。离开满 30 天后连这一项也去掉，只留 `id` 与状态（surveys.md“副作用与
     * 数据”）。
     */
    leftAt: Type.Optional(Type.Union([Type.Number(), Type.Null()])),
}, {additionalProperties: false});
export type SurveyMark = Static<typeof MarkSchema>;

/**
 * 待发的答卷（surveys.md 术语、输出 9、11、12；计划第 12 节第 8 条）：
 * - `body`：确认时定下的最终请求体（带编号的紧凑 JSON），之后的发送与重发原样用它，不重新组卷。
 * - `sentEver`：有没有一次请求可能已经到了服务端；只会从假变真。为真时不能取消，满 7 天时记为“没能确认”。
 * - `attempt`：这一次尝试正在途中（`fetch` 之前写下，有结果之后清掉）。启动时还为真的，说明上一次运行在途中退出，按发出过算。
 * - `retryAfter`：限流给出的最早下一次时刻（本机时钟），重启后照样等到那时；没有为 null。
 * - `title`：提交时问卷的标题。问卷可能在等待发送时离开清单（截止、收满、关闭），问卷入口仍要列出这一份、让用户能取消（输出 12）。
 */
const PendingSchema = Type.Object({
    surveyId: Type.String(),
    title: Type.String(),
    responseId: Type.String(),
    body: Type.String(),
    storedAt: Type.Number(),
    sentEver: Type.Boolean(),
    attempt: Type.Boolean(),
    retryAfter: Type.Union([Type.Number(), Type.Null()]),
}, {additionalProperties: false});
export type PendingResponse = Static<typeof PendingSchema>;

const ListSchema = Type.Object({
    /** 按服务端给的先后（发布时间从早到晚），至多 5 份。 */
    surveys: Type.Array(SurveyShape),
    /** 取到时服务端时间减本机时钟（毫秒）：判截止时用本机时钟加上它。 */
    skewMs: Type.Number(),
}, {additionalProperties: false});

/**
 * 服务端入口存的那一条记录（surveys.md“副作用与数据”）。每次改动经记录的 `update` 一次写完。
 *
 * 大小的上界（计划 3.6），按存储编码后的 UTF-8 字节算：
 * - 本机清单至多 5 份，每份按紧凑写法至多 64 KiB（protocol 问卷格式；取清单时已按认识的字段重新组过，只会更小）：320 KiB。
 * - 待发的答卷至多 5 份（surveys.md 已知限制）。`body` 至多 64 KiB（提交时核对），存成 JSON 字符串时 `"` 与 `\` 各多一个字节：
 *   文字答案合计至多 6000 个码点（protocol 的文字预算），其中每个 `"`、`\` 在原文里已是两个字节、再转义成四个，至多多出
 *   12000 字节；结构上的引号（两个编号、至多 20 个题 id、多选至多 20 × 10 个选项 id、环境 10 个字符串）约 480 对，多出不到
 *   1 KiB。标题至多 80 个码点，转义后不到 500 字节。每份不到 64 + 13 + 1 = 78 KiB，5 份不到 390 KiB。
 * - 问卷的记录：离开清单的至多 200 份（`state.ts` 的清理），加上清单里的 5 份；每份 `id` 至多 64 字节加状态与时刻，不到 150 字节：
 *   不到 31 KiB。
 * - 其余字段不到 1 KiB。
 * 合计不到 742 KiB，小于 1 MiB；`state.test.ts` 按这些上限造一份最大的状态经真实存储写一次。
 */
export const FeedbackStateSchema = Type.Object({
    /** 安装日（本机日 `YYYY-MM-DD`），第一次激活时记下。 */
    installDay: Type.String(),
    /** 本机清单；还没成功取到过为 null。 */
    list: Type.Union([ListSchema, Type.Null()]),
    /** 上一次成功取到清单的时刻（本机时钟）。 */
    lastSuccessAt: Type.Union([Type.Number(), Type.Null()]),
    /** 取清单被限流时 `Retry-After` 给出的最早下一次时刻。 */
    fetchNotBefore: Type.Union([Type.Number(), Type.Null()]),
    /** 上一次自动取清单的本机日。 */
    lastAutoFetchDay: Type.Union([Type.String(), Type.Null()]),
    /** 上一次邀请（任何一份问卷）的时刻。 */
    lastInviteAt: Type.Union([Type.Number(), Type.Null()]),
    marks: Type.Array(MarkSchema),
    pending: Type.Array(PendingSchema),
});
export type FeedbackState = Static<typeof FeedbackStateSchema>;

export const FEEDBACK_STATE_MAX_BYTES = 1024 * 1024;

export const FEEDBACK_STATE = defineRecord({key: "feedback.state", scope: "user", locality: "shared", version: 1, schema: FeedbackStateSchema, maxBytes: FEEDBACK_STATE_MAX_BYTES});

/**
 * 联网的前提（surveys.md“输入与前置条件”）此刻成不成立：`ok`；`dev` 非发行构建或没有收件地址（“此构建不取问卷”）；`env` 环境变量
 * 关掉了（“已关闭（环境变量）”）。
 */
export const NETWORK_STATES = ["ok", "dev", "env"] as const;
export type NetworkState = (typeof NETWORK_STATES)[number];

/**
 * 问卷入口里一份问卷的样子（surveys.md 输出 6、11、12；计划第 8 节的 `data-state`）：`open` 可以作答（没邀请过或邀请过）；`pending`
 * 有待发的答卷；`done` 已交过；`unconfirmed` 没能确认。已结束的不列出。
 */
export const ENTRY_STATES = ["open", "pending", "done", "unconfirmed"] as const;
export type EntryState = (typeof ENTRY_STATES)[number];

const EntrySchema = Type.Object({
    surveyId: Type.String(),
    title: Type.String(),
    /** 本机清单里的那份问卷；只有待发的答卷还在、问卷已经离开清单时为 null（这时只能看与取消，不能作答）。 */
    survey: Type.Union([SurveyShape, Type.Null()]),
    state: Type.Union([Type.Literal("open"), Type.Literal("pending"), Type.Literal("done"), Type.Literal("unconfirmed")]),
    /** 有待发的答卷、还没有请求发出过、此刻没有尝试在途：可以取消发送（输出 12）。 */
    cancellable: Type.Boolean(),
}, {additionalProperties: false});
export type FeedbackEntry = Static<typeof EntrySchema>;

/** 窗口要画的整份状态：`state()` 的回应与 `changed` 的载荷。 */
export const FeedbackViewSchema = Type.Object({
    network: Type.Union([Type.Literal("ok"), Type.Literal("dev"), Type.Literal("env")]),
    /** 这次运行里最近一次取清单失败了（输出 3 的“暂时取不到新的问卷”）；之后成功一次就清掉。 */
    stale: Type.Boolean(),
    /** 合适的问卷，按本机清单的先后。 */
    entries: Type.Array(EntrySchema),
}, {additionalProperties: false});
export type FeedbackView = Static<typeof FeedbackViewSchema>;

/**
 * 提交的结果（surveys.md 输出 9、10）：`submitted` 已提交；`pending` 已保存、稍后自动发送（包括别的窗口已经提交过、正在发送）；
 * `ended` 问卷已经结束；`full` 已经收满；`failed` 提交失败（原文不合格、待发已满 5 份、存不下、答卷被服务端判为不合格或过大）。
 */
export const SUBMIT_OUTCOMES = ["submitted", "pending", "ended", "full", "failed"] as const;
export type SubmitOutcome = (typeof SUBMIT_OUTCOMES)[number];

/** 取消发送的结果（输出 12）：`cancelled` 删掉了；`not-cancellable` 已经有请求发出过、正在发送，或没有待发的答卷。 */
export const CANCEL_OUTCOMES = ["cancelled", "not-cancellable"] as const;
export type CancelOutcome = (typeof CANCEL_OUTCOMES)[number];

/** 窗口的前台报告（计划 3.6 的 `invite.ts`）：此刻页面在不在前台；上一次报告以来有没有过真实的用户输入。 */
export const PresenceSchema = Type.Object({foreground: Type.Boolean(), input: Type.Boolean()}, {additionalProperties: false});
export type PresenceReport = Static<typeof PresenceSchema>;

/** 交给一个窗口的邀请（输出 5）：通知的标题是问卷标题，正文写题目数量。 */
export const InviteSchema = Type.Object({surveyId: Type.String(), title: Type.String(), questions: Type.Integer({minimum: 1})}, {additionalProperties: false});
export type Invite = Static<typeof InviteSchema>;

/** 交给一个窗口的草稿提醒（messages.md 输出 8）：窗口里的动作是打开草稿页。 */
export const ReminderSchema = Type.Object({draft: Type.String()}, {additionalProperties: false});
export type Reminder = Static<typeof ReminderSchema>;

/**
 * 交给一个窗口的询问（issue-reports.md 输出 9）：要不要把 Agent 遇到的问题发给开发者。`count` 是此刻待发的报告数；动作“查看”
 * 打开“Agent 遇到的问题”，回答经 `issuesContract` 的 `answerIssueSetting`，或在设置页改发送设置。
 */
export const InquirySchema = Type.Object({count: Type.Integer({minimum: 1})}, {additionalProperties: false});
export type Inquiry = Static<typeof InquirySchema>;
/** 询问被撤回的事件没有载荷。 */
export type InquiryWithdrawn = Static<typeof NoInput>;

/** 窗口回告它显示的哪一类通知被移除了（issue-reports.md 输出 15）。 */
export const NoticeKindSchema = Type.Union([Type.Literal("invite"), Type.Literal("reminder"), Type.Literal("inquiry")]);

const NoInput = Type.Object({}, {additionalProperties: false});

/**
 * 窗口调服务端（surveys.md“时序与寿命”：显示、作答、提交、取消在窗口里，取清单与发送在服务端入口里）：
 * - `state()`：整份状态。
 * - `submit(surveyId, rawBody)`：`rawBody` 是对话框显示的原文（`shared/compose.ts` 组出，不带编号）；服务端入口核对、补编号、存下、
 *   发一次，等到这一次有结果（或不发）再回应。
 * - `cancel(surveyId)`：取消发送。
 * - `refresh()`：问卷入口打开时的手动取清单（输出 2）：距上一次成功不到 1 小时、联网的前提不满足、被限流时不取；回应取完之后的状态。
 * - `reportPresence(report)`：前台报告；服务端按收到的时刻与调用的窗口记。
 * - `noticeSettled(kind)`：这个窗口里那一类常驻通知被移除了（点了动作、关掉、被通知中心挤出），服务端据此交下一条。
 * - 事件 `changed`：状态变了推给所有订阅的窗口。窗口先订阅再读，断开重连后重读。
 * - 事件 `invited`：只推给被选中的那一个窗口（服务端入口按调用方实例各给一份事件源）。没有订阅它的窗口不会被选中。
 * - 事件 `reminded`：草稿提醒，同样只推给被选中的窗口；窗口要两个事件都订阅才收得到提醒。
 * - 事件 `inquired`：问题报告的询问（issue-reports.md 输出 9），同样只推给被选中的窗口；窗口要订阅 `invited`、`reminded`、`inquired`
 *   三个才可能被选中。
 * - 事件 `inquiryWithdrawn`：交出去的询问被撤回（发送设置有了回答，来源不分，输出 10）；只推给显示着询问的那个窗口，窗口撤掉通知。
 */
export const feedbackContract = defineRemoteService({
    id: "nbook.feedback/surveys",
    version: 1,
    provider: "server",
    callers: ["browser"],
    methods: {
        state: {input: NoInput, output: FeedbackViewSchema, effect: "read"},
        submit: {
            input: Type.Object({surveyId: Type.String(), rawBody: Type.String()}, {additionalProperties: false}),
            output: Type.Object({outcome: Type.Union([Type.Literal("submitted"), Type.Literal("pending"), Type.Literal("ended"), Type.Literal("full"), Type.Literal("failed")])}, {additionalProperties: false}),
            effect: "write",
        },
        cancel: {
            input: Type.Object({surveyId: Type.String()}, {additionalProperties: false}),
            output: Type.Object({outcome: Type.Union([Type.Literal("cancelled"), Type.Literal("not-cancellable")])}, {additionalProperties: false}),
            effect: "write",
        },
        refresh: {input: NoInput, output: FeedbackViewSchema, effect: "write"},
        reportPresence: {input: PresenceSchema, output: Type.Null(), effect: "write"},
        noticeSettled: {input: Type.Object({kind: NoticeKindSchema}, {additionalProperties: false}), output: Type.Null(), effect: "write"},
    },
    events: {
        changed: {filter: NoInput, payload: FeedbackViewSchema},
        invited: {filter: NoInput, payload: InviteSchema},
        reminded: {filter: NoInput, payload: ReminderSchema},
        inquired: {filter: NoInput, payload: InquirySchema},
        inquiryWithdrawn: {filter: NoInput, payload: NoInput},
    },
});
