/**
 * 反馈与草稿的两端共用合同（docs/specs/feedback/messages.md）：两条用户层记录（草稿；待发与已发送）、窗口调服务端的远程合同。
 *
 * 记录拆成两条，是因为大小上界：一条装不下“35 份草稿加 5 份待发加 50 份已发送”的最坏情形（逐项算式在各记录的注释里）。代价是
 * 草稿与待发之间的搬动（确认、取消、退回）不能在一次写里完成：服务端按固定的先后写两条，并在启动时按编号对账，见 `backend/messages.ts`。
 *
 * 会被窗口引到，所以规则只从合同包的 `./constants` 取。
 */

import {Type} from "typebox";
import type {Static} from "typebox";

import {defineRemoteService} from "@notnotype/nb-runtime/remote";
import {MESSAGE_BODY, MESSAGE_CATEGORIES, MESSAGE_CONTACT, MESSAGE_TITLE} from "@notnotype/nb-site-feedback-contract/constants";

import {defineRecord} from "nbook/shared/storage";

/** 一条记录的大小上限（`MAX_RECORD_MAX_BYTES`，`shared/storage.ts`）。 */
const RECORD_MAX_BYTES = 1024 * 1024;

/** 工具 `feedback_draft` 的 id（`agent.tools` 的贡献 id，末段就是交给模型的名字）；对话里的卡片按它认（`agent.toolCards`）。 */
export const FEEDBACK_DRAFT_TOOL = "nbook.feedback.feedback_draft";

/** 草稿里存下的字数上限比发送的上限宽一成：输入框在上限之上仍能写、字数变成危险色（messages.md 输出 19），点“下一步”时才校验。 */
export const DRAFT_LIMITS = {
    title: Math.ceil(MESSAGE_TITLE.maxLength * 1.2),
    body: Math.ceil(MESSAGE_BODY.maxLength * 1.2),
    contact: Math.ceil(MESSAGE_CONTACT.maxLength * 1.2),
} as const;

export const MESSAGE_CATEGORY_VALUES = MESSAGE_CATEGORIES;
export type MessageCategory = (typeof MESSAGE_CATEGORIES)[number];
const CategorySchema = Type.Union([Type.Literal("problem"), Type.Literal("suggestion"), Type.Literal("other")]);

/**
 * 用户的草稿至多 20 份、Agent 的（还没被打开过的）至多 10 份、被退回或取消转进来的至多 5 份（messages.md 输入一节）。
 * `MAX_DRAFTS` 是三者之和：Agent 草稿被打开后转成用户的、不再占 Agent 的名额，所以名额各自的判断挡不住总数，
 * Agent 新建草稿时另按它判总数（`MessageService.agentDraft`）；用户新建只判 `MAX_USER_DRAFTS`。
 */
export const MAX_USER_DRAFTS = 20;
export const MAX_AGENT_DRAFTS = 10;
export const MAX_AGENT_DRAFTS_PER_SESSION = 3;
export const MAX_DRAFTS = MAX_USER_DRAFTS + MAX_AGENT_DRAFTS + 5;
export const MAX_PENDING_MESSAGES = 5;
export const MAX_SENT_MESSAGES = 50;
/** 已发送与摘要里正文留的码点数。 */
export const EXCERPT_LENGTH = 200;

/** 草稿被退回的原因（输出 11）：`invalid` 服务端判为不合格，`too-large` 超过大小上限。 */
export const RETURN_REASONS = ["invalid", "too-large"] as const;
export type ReturnReason = (typeof RETURN_REASONS)[number];
const ReturnReasonSchema = Type.Union([Type.Literal("invalid"), Type.Literal("too-large")]);

/**
 * 一份草稿：
 * - `origin`：谁起草的，只决定“AI 助手起草”标记，归用户之后仍留着。
 * - `owner`：现在归谁：`agent` 的还能被写它的会话改，用户打开或输入之后变 `user`（输出 6）。
 * - `sessionId`：写它的会话；用户的草稿为 null。
 * - `edited`：用户有没有编辑过（空白草稿复用的判据，输出 1）。
 * - `version`：每存一次加一（输出 3）。
 * - `returnedReason`：被退回的原因，只在再次确认与删除时清除，保存不清（输出 11）。
 */
const DraftSchema = Type.Object({
    id: Type.String(),
    origin: Type.Union([Type.Literal("user"), Type.Literal("agent")]),
    owner: Type.Union([Type.Literal("user"), Type.Literal("agent")]),
    sessionId: Type.Union([Type.String(), Type.Null()]),
    category: CategorySchema,
    title: Type.String(),
    body: Type.String(),
    contact: Type.String(),
    includeEnvironment: Type.Boolean(),
    edited: Type.Boolean(),
    version: Type.Integer({minimum: 1}),
    updatedAt: Type.Number(),
    returnedReason: Type.Union([ReturnReasonSchema, Type.Null()]),
}, {additionalProperties: false});
export type Draft = Static<typeof DraftSchema>;

/**
 * 草稿记录。大小上界：一份最坏是标题、正文、联系方式按各自的存储上限（`DRAFT_LIMITS`：120、6000、240 个码点）每码点 4 字节
 * 约 25 KB，加编号、会话编号与其余字段约 1 KB；Agent 新建时守住 `MAX_DRAFTS`（35）份的总数，合计约 910 KB，小于 1 MiB；
 * 被退回、取消转进来的不受这道判断（至多再加待发的 5 份），且每个码点都按 4 字节算已是上界，实际远小于此。
 */
export const DraftsStateSchema = Type.Object({drafts: Type.Array(DraftSchema)}, {additionalProperties: false});
export type DraftsState = Static<typeof DraftsStateSchema>;
export const FEEDBACK_DRAFTS = defineRecord({key: "feedback.drafts", scope: "user", locality: "shared", version: 1, schema: DraftsStateSchema, maxBytes: RECORD_MAX_BYTES});

/**
 * 待发的反馈（输出 10、12、13；同 `feedback.state` 的待发答卷）：`body` 是确认时定下的最终请求体，之后的发送与重发原样用它；
 * `sentEver` 有没有一次请求可能已经到了服务端（只会从假变真）；`attempt` 这一次尝试正在途中；`retryAfter` 限流给出的最早下一次时刻。
 * `draftId` 是它来自的那份草稿的编号，卡片与退回草稿时沿用。`sessionId`、`origin` 随草稿带过来，退回时还原。
 */
const PendingMessageSchema = Type.Object({
    draftId: Type.String(),
    messageId: Type.String(),
    body: Type.String(),
    title: Type.String(),
    category: CategorySchema,
    origin: Type.Union([Type.Literal("user"), Type.Literal("agent")]),
    sessionId: Type.Union([Type.String(), Type.Null()]),
    storedAt: Type.Number(),
    sentEver: Type.Boolean(),
    attempt: Type.Boolean(),
    retryAfter: Type.Union([Type.Number(), Type.Null()]),
}, {additionalProperties: false});
export type PendingMessage = Static<typeof PendingMessageSchema>;

/** 已发送的一行（输出 22）：只留列表要显示的，正文只留前 `EXCERPT_LENGTH` 个码点。 */
const SentMessageSchema = Type.Object({
    draftId: Type.String(),
    messageId: Type.String(),
    title: Type.String(),
    category: CategorySchema,
    excerpt: Type.String(),
    sentAt: Type.Number(),
}, {additionalProperties: false});
export type SentMessage = Static<typeof SentMessageSchema>;

/**
 * 待发与已发送的记录。大小上界：待发至多 5 份，请求体至多 64 KiB 中实际由标题 100、正文 5000、联系方式 200 个码点（每码点至多 4
 * 字节）与环境约 200 字节组成，存成 JSON 字符串时 `"` 与 `\` 各多一个字节，约 44 KB 一份，加标题等约 1 KB，合计约 225 KB；已发送至多 50 份，
 * 每份标题 100 加摘要 200 个码点约 1.5 KB，合计约 75 KB；总共约 300 KB，小于 1 MiB。
 */
export const OutboxStateSchema = Type.Object({pending: Type.Array(PendingMessageSchema), sent: Type.Array(SentMessageSchema)}, {additionalProperties: false});
export type OutboxState = Static<typeof OutboxStateSchema>;
export const FEEDBACK_OUTBOX = defineRecord({key: "feedback.outbox", scope: "user", locality: "shared", version: 1, schema: OutboxStateSchema, maxBytes: RECORD_MAX_BYTES});

// ---- 窗口看到的摘要（不含全文：整份状态最坏接近 RPC 帧上限，也会让每次自动保存都给每个窗口推数百 KB） ----

const DraftSummarySchema = Type.Object({
    id: Type.String(),
    origin: Type.Union([Type.Literal("user"), Type.Literal("agent")]),
    owner: Type.Union([Type.Literal("user"), Type.Literal("agent")]),
    sessionId: Type.Union([Type.String(), Type.Null()]),
    category: CategorySchema,
    title: Type.String(),
    excerpt: Type.String(),
    updatedAt: Type.Number(),
    returnedReason: Type.Union([ReturnReasonSchema, Type.Null()]),
    edited: Type.Boolean(),
    /** 窗口靠它认出自己保存引起的回声、与别处的改动（界面不显示）。 */
    version: Type.Integer({minimum: 1}),
}, {additionalProperties: false});
export type DraftSummary = Static<typeof DraftSummarySchema>;

const PendingSummarySchema = Type.Object({
    draftId: Type.String(),
    title: Type.String(),
    category: CategorySchema,
    storedAt: Type.Number(),
    sentEver: Type.Boolean(),
    /** 还没有请求发出过、此刻没有尝试在途：可以取消发送（输出 13）。 */
    cancellable: Type.Boolean(),
}, {additionalProperties: false});
export type PendingSummary = Static<typeof PendingSummarySchema>;

const OutboxViewSchema = Type.Object({pending: Type.Array(PendingSummarySchema), sent: Type.Array(SentMessageSchema)}, {additionalProperties: false});
export type OutboxView = Static<typeof OutboxViewSchema>;

const MessageIndexSchema = Type.Object({
    drafts: Type.Array(DraftSummarySchema),
    outbox: OutboxViewSchema,
    /** 联网的前提（同问卷）；不是 `ok` 时“发送”不可用（输出 14）。 */
    network: Type.Union([Type.Literal("ok"), Type.Literal("dev"), Type.Literal("env")]),
}, {additionalProperties: false});
export type MessageIndex = Static<typeof MessageIndexSchema>;

const DraftFullSchema = DraftSchema;
const NetworkEnvironmentSchema = Type.Object({
    appVersion: Type.String(),
    channel: Type.String(),
    form: Type.String(),
    os: Type.String(),
    locale: Type.String(),
}, {additionalProperties: false});
export type MessageEnvironment = Static<typeof NetworkEnvironmentSchema>;

const DraftPatchSchema = Type.Object({
    category: Type.Optional(CategorySchema),
    title: Type.Optional(Type.String()),
    body: Type.Optional(Type.String()),
    contact: Type.Optional(Type.String()),
    includeEnvironment: Type.Optional(Type.Boolean()),
}, {additionalProperties: false});
export type DraftPatch = Static<typeof DraftPatchSchema>;

/** 确认的结局（输出 10、11、21）：`recorded` 记入；`uncertain` 已保存稍后重发；`returned` 被判不合格退回草稿。其余是没有定下。 */
const ConfirmOutcomeSchema = Type.Union([
    Type.Literal("recorded"),
    Type.Literal("uncertain"),
    Type.Literal("returned"),
    Type.Literal("stale"),
    Type.Literal("invalid"),
    Type.Literal("full"),
    Type.Literal("failed"),
    Type.Literal("missing"),
]);
export type ConfirmOutcome = Static<typeof ConfirmOutcomeSchema>;

const NoInput = Type.Object({}, {additionalProperties: false});
const DraftId = Type.Object({id: Type.String()}, {additionalProperties: false});

/**
 * 窗口调服务端。草稿与待发的反馈都在服务端插件里，窗口只是显示与编辑（输出 “时序与寿命”）：
 * - `index()`：三部分的摘要；窗口先订阅事件再读，断开重连后重读。
 * - `newDraft()`：新建一份用户的草稿；已有一份没编辑过的空白用户草稿时回它（`reused`）；用户的草稿满 20 份回 `full`。
 * - `readDraft`：一份草稿的全文（打开编辑时取）。
 * - `saveDraft`：带读到的 `version`；本机的版本不是它时不覆盖，回 `stale`。有改动时草稿归用户、记为编辑过。
 * - `openDraft`：用户亲手打开：Agent 的草稿归用户。
 * - `deleteDraft`、`cancel`、`abandon`、`deleteSent`：见 messages.md 输出 13、16。
 * - `confirm`：以窗口预览时的 `version` 为准；`environment` 是预览显示的那份（null 表示不附）。等这次发送有结果或最多 8 秒再回应。
 * - 事件：`draftChanged` 一份草稿的摘要变了（新建、保存、归属、退回）；`draftRemoved`；`outboxChanged` 待发与已发送变了（至多 55 项）。
 */
export const messagesContract = defineRemoteService({
    id: "nbook.feedback/messages",
    version: 1,
    provider: "server",
    callers: ["browser"],
    methods: {
        index: {input: NoInput, output: MessageIndexSchema, effect: "read"},
        newDraft: {
            input: NoInput,
            output: Type.Union([
                Type.Object({outcome: Type.Union([Type.Literal("created"), Type.Literal("reused")]), id: Type.String()}, {additionalProperties: false}),
                Type.Object({outcome: Type.Literal("full")}, {additionalProperties: false}),
                Type.Object({outcome: Type.Literal("failed")}, {additionalProperties: false}),
            ]),
            effect: "write",
        },
        readDraft: {input: DraftId, output: Type.Object({draft: Type.Union([DraftFullSchema, Type.Null()])}, {additionalProperties: false}), effect: "read"},
        saveDraft: {
            input: Type.Object({id: Type.String(), version: Type.Integer(), patch: DraftPatchSchema}, {additionalProperties: false}),
            output: Type.Union([
                Type.Object({outcome: Type.Literal("saved"), version: Type.Integer(), summary: DraftSummarySchema}, {additionalProperties: false}),
                Type.Object({outcome: Type.Union([Type.Literal("stale"), Type.Literal("missing"), Type.Literal("too-long"), Type.Literal("failed")])}, {additionalProperties: false}),
            ]),
            effect: "write",
        },
        openDraft: {input: DraftId, output: Type.Object({opened: Type.Boolean()}, {additionalProperties: false}), effect: "write"},
        deleteDraft: {input: DraftId, output: Type.Object({deleted: Type.Boolean()}, {additionalProperties: false}), effect: "write"},
        confirm: {
            input: Type.Object({id: Type.String(), version: Type.Integer(), environment: Type.Union([NetworkEnvironmentSchema, Type.Null()])}, {additionalProperties: false}),
            output: Type.Object({outcome: ConfirmOutcomeSchema, field: Type.Optional(Type.String())}, {additionalProperties: false}),
            effect: "write",
        },
        cancel: {input: DraftId, output: Type.Object({outcome: Type.Union([Type.Literal("cancelled"), Type.Literal("not-cancellable")])}, {additionalProperties: false}), effect: "write"},
        abandon: {input: DraftId, output: Type.Object({outcome: Type.Union([Type.Literal("abandoned"), Type.Literal("missing")])}, {additionalProperties: false}), effect: "write"},
        deleteSent: {input: DraftId, output: Type.Object({deleted: Type.Boolean()}, {additionalProperties: false}), effect: "write"},
    },
    events: {
        draftChanged: {filter: NoInput, payload: DraftSummarySchema},
        draftRemoved: {filter: NoInput, payload: DraftId},
        outboxChanged: {filter: NoInput, payload: OutboxViewSchema},
    },
});
