/**
 * w00053 t11 可交互原型的数据模型与纯函数状态机。
 * 合同依据：docs/specs/feedback/messages.md、docs/specs/feedback/issue-reports.md 与 docs/specs/feedback/protocol.md。
 * 所有变更函数均返回新状态，不修改入参、不依赖时钟或随机数，便于样本按写入序列构造并在界面“数据”面板原样展示。
 */
import type {Environment} from "@notnotype/nb-site-feedback-contract/constants";

export const MESSAGE_FORMAT_VERSION = 1 as const;
export const ISSUE_FORMAT_VERSION = 1 as const;

export const TITLE_MAX_CODE_POINTS = 100;
export const BODY_MAX_CODE_POINTS = 5000;
export const CONTACT_MAX_CODE_POINTS = 200;
export const ISSUE_TOOL_MAX_CODE_POINTS = 64;
export const ISSUE_BODY_MAX_CODE_POINTS = 500;

export const USER_DRAFT_CREATE_LIMIT = 20;
export const AGENT_SESSION_DRAFT_LIMIT = 3;
export const AGENT_TOTAL_DRAFT_LIMIT = 10;
export const PENDING_FEEDBACK_LIMIT = 5;
export const SENT_FEEDBACK_LIMIT = 50;
export const SENT_BODY_PREVIEW_MAX_CODE_POINTS = 200;
export const ISSUE_SESSION_LIMIT = 10;
export const ISSUE_TOTAL_LIMIT = 100;
export const ISSUE_BATCH_LIMIT = 16;

export const FEEDBACK_MESSAGE_PATH = "/feedback/v1/messages" as const;

export const FEEDBACK_CATEGORIES = ["problem", "suggestion", "other"] as const;
export type FeedbackCategory = (typeof FEEDBACK_CATEGORIES)[number];

export type DraftOwner = "user" | "agent";
export type NetworkPrerequisite = "ok" | "dev" | "env";
export type IssuePrerequisite = "ok" | "dev" | "env" | "telemetry-off" | "notice-unseen";
export type SendSimulationOutcome = "recorded" | "uncertain" | "invalid";
export type InvalidMessageCode = "invalid_message" | "payload_too_large";
export type IssueSendSimulationOutcome = "recorded" | "duplicate" | "invalid" | "deferred" | "uncertain";
export type IssueReportSetting = "unasked" | "auto" | "never";
export type IssueReportStatus = "pending" | "sent" | "disabled" | "rejected";
export type FeedbackTab = "compose" | "drafts" | "sent" | "issues";
export type FeedbackLocale = "zh-CN" | "en-US";

/** 一份尚未确认发送的反馈草稿（messages.md“副作用与数据”）。 */
export interface FeedbackDraft {
    readonly id: string;
    readonly owner: DraftOwner;
    readonly sourceSessionId: string | null;
    /** 会话已删除时为 null，界面显示“来自一次已删除的对话”。 */
    readonly sourceSessionTitle: string | null;
    readonly version: number;
    readonly category: FeedbackCategory;
    readonly title: string;
    readonly body: string;
    readonly contact: string;
    readonly includeEnvironment: boolean;
    readonly updatedAt: string;
    /** 被服务端判为不合格或过大退回草稿时记下原因码。 */
    readonly returnedReason: InvalidMessageCode | null;
}

/** 发送预览展示的请求体（除 messageId 外与 POST /feedback/v1/messages 逐字段相同）。 */
export interface PreviewMessagePayload {
    readonly format: typeof MESSAGE_FORMAT_VERSION;
    readonly category: FeedbackCategory;
    readonly title: string;
    readonly body: string;
    readonly contact?: string;
    readonly environment?: Environment;
}

/** 确认发送那一刻定下的请求体（protocol.md POST /feedback/v1/messages）。 */
export interface MessagePayload extends PreviewMessagePayload {
    readonly messageId: string;
}

/** 已确认但尚未得到服务端明确结果的待发反馈。 */
export interface PendingFeedback {
    readonly draftId: string;
    readonly messageId: string;
    readonly payload: MessagePayload;
    readonly requestSent: boolean;
    readonly nextRetryAt: string | null;
    readonly queuedAt: string;
}

/** 本机保留的已发送记录（最多 50 份）。 */
export interface SentFeedback {
    readonly draftId: string;
    readonly messageId: string;
    readonly title: string;
    readonly bodyPreview: string;
    readonly category: FeedbackCategory;
    readonly sentDate: string;
}

/** 一份 Agent 记下的问题报告（issue-reports.md“副作用与数据”）。 */
export interface IssueReport {
    readonly reportId: string;
    readonly recordedAt: string;
    readonly sourceSessionId: string;
    readonly tool: string;
    /** 已脱敏的简述原文；脱敏失败时不存原文，为空串。 */
    readonly issue: string;
    readonly profile: string;
    readonly environment: Environment;
    readonly status: IssueReportStatus;
    readonly requestSent: boolean;
    readonly disabledReason: "redact-failed" | null;
}

export interface MessagesRecord {
    readonly drafts: readonly FeedbackDraft[];
    readonly pending: readonly PendingFeedback[];
    readonly sent: readonly SentFeedback[];
}

export interface IssueReportsRecord {
    readonly reports: readonly IssueReport[];
    readonly setting: IssueReportSetting;
    readonly formatVersion: number;
    readonly consentedFormatVersion: number | null;
    readonly lastAskedAt: string | null;
    readonly nextRetryAt: string | null;
    readonly promptNoticeVisible: boolean;
}

export type PrototypeSurveyState = "open" | "pending" | "done" | "unconfirmed";

export interface PrototypeSurveyItem {
    readonly surveyId: string;
    readonly title: string;
    readonly questionCount: number | null;
    readonly closesMonth: number | null;
    readonly closesDay: number | null;
    readonly state: PrototypeSurveyState;
    readonly cancellable: boolean;
}

export interface FeedbackStoreState {
    readonly messages: MessagesRecord;
    readonly issueReports: IssueReportsRecord;
    readonly surveyInvites: boolean;
    readonly surveys: readonly PrototypeSurveyItem[];
    readonly environment: Environment;
    readonly nextSeq: number;
}

export type FieldValidationIssue = "required" | "too-long" | "control-chars" | "lone-surrogate";

export interface DraftValidationErrors {
    readonly title: FieldValidationIssue | null;
    readonly body: FieldValidationIssue | null;
    readonly contact: FieldValidationIssue | null;
}

export type DraftFieldName = keyof DraftValidationErrors;

export interface DraftValidationResult {
    readonly valid: boolean;
    readonly errors: DraftValidationErrors;
    readonly firstField: DraftFieldName | null;
    readonly firstIssue: FieldValidationIssue | null;
}

export type DraftPatch = Partial<Pick<FeedbackDraft, "category" | "title" | "body" | "contact" | "includeEnvironment">>;

export type StateOutcome<T> = {readonly state: FeedbackStoreState; readonly result: T};

export type DraftCardLookup =
    | {readonly status: "draft"; readonly draft: FeedbackDraft}
    | {readonly status: "pending"; readonly pending: PendingFeedback}
    | {readonly status: "sent"; readonly sent: SentFeedback}
    | {readonly status: "missing"};

const HEADER_CONTROL_PATTERN = /[\u0000-\u001F]/u;
const BODY_CONTROL_PATTERN = /[\u0000-\u0008\u000B-\u001F]/u;

export function countCodePoints(value: string): number {
    return Array.from(value).length;
}

export function hasLoneSurrogate(value: string): boolean {
    for (let index = 0; index < value.length; index += 1) {
        const code = value.charCodeAt(index);
        if (code >= 0xD800 && code <= 0xDBFF) {
            const next = value.charCodeAt(index + 1);
            if (!(next >= 0xDC00 && next <= 0xDFFF)) return true;
            index += 1;
        } else if (code >= 0xDC00 && code <= 0xDFFF) {
            return true;
        }
    }
    return false;
}

function validateTextField(raw: string, options: {required: boolean; max: number; allowMultiline: boolean}): FieldValidationIssue | null {
    if (hasLoneSurrogate(raw)) return "lone-surrogate";
    const trimmed = raw.trim();
    const length = countCodePoints(trimmed);
    if (options.required && length === 0) return "required";
    if (length > options.max) return "too-long";
    const pattern = options.allowMultiline ? BODY_CONTROL_PATTERN : HEADER_CONTROL_PATTERN;
    if (pattern.test(trimmed)) return "control-chars";
    return null;
}

export function validateDraftForNext(draft: Pick<FeedbackDraft, "title" | "body" | "contact">): DraftValidationResult {
    const errors: DraftValidationErrors = {
        title: validateTextField(draft.title, {required: true, max: TITLE_MAX_CODE_POINTS, allowMultiline: false}),
        body: validateTextField(draft.body, {required: true, max: BODY_MAX_CODE_POINTS, allowMultiline: true}),
        contact: validateTextField(draft.contact, {required: false, max: CONTACT_MAX_CODE_POINTS, allowMultiline: false}),
    };
    const order: readonly DraftFieldName[] = ["title", "body", "contact"];
    const firstField = order.find((field) => errors[field] !== null) ?? null;
    return {
        valid: firstField === null,
        errors,
        firstField,
        firstIssue: firstField === null ? null : errors[firstField],
    };
}

/** 构造预览 JSON 对象；environment 置于末尾以便高亮新增行。 */
export function buildPreviewPayload(
    draft: Pick<FeedbackDraft, "category" | "title" | "body" | "contact" | "includeEnvironment">,
    environment: Environment,
): PreviewMessagePayload {
    const title = draft.title.trim();
    const body = draft.body.trim();
    const contact = draft.contact.trim();
    return {
        format: MESSAGE_FORMAT_VERSION,
        category: draft.category,
        title,
        body,
        ...(contact !== "" ? {contact} : {}),
        ...(draft.includeEnvironment ? {environment: {...environment}} : {}),
    };
}

export function formatPreviewJson(payload: PreviewMessagePayload): string {
    return JSON.stringify(payload, null, 2);
}

export function countDraftsByOwner(state: FeedbackStoreState): {readonly user: number; readonly agent: number} {
    let user = 0;
    let agent = 0;
    for (const draft of state.messages.drafts) {
        if (draft.owner === "user") user += 1;
        else agent += 1;
    }
    return {user, agent};
}

function formatSeqId(prefix: string, seq: number, pad: number): string {
    return `${prefix}${String(seq).padStart(pad, "0")}`;
}

function addSecondsIso(iso: string, seconds: number): string {
    const parsed = Date.parse(iso);
    if (Number.isNaN(parsed)) return iso;
    return new Date(parsed + seconds * 1000).toISOString().replace(/\.\d{3}Z$/u, "Z");
}

function datePart(iso: string): string {
    return iso.slice(0, 10);
}

export function createInitialState(environment: Environment, surveys: readonly PrototypeSurveyItem[] = []): FeedbackStoreState {
    return {
        messages: {drafts: [], pending: [], sent: []},
        issueReports: {
            reports: [],
            setting: "unasked",
            formatVersion: ISSUE_FORMAT_VERSION,
            consentedFormatVersion: null,
            lastAskedAt: null,
            nextRetryAt: null,
            promptNoticeVisible: false,
        },
        surveyInvites: true,
        surveys: [...surveys],
        environment: {...environment},
        nextSeq: 1,
    };
}

/** 新建一份用户的空白草稿；用户草稿已有 20 份时拒绝。 */
export function createUserDraft(
    state: FeedbackStoreState,
    now: string,
): StateOutcome<{readonly ok: true; readonly draft: FeedbackDraft} | {readonly ok: false; readonly code: "user-drafts-full"}> {
    if (countDraftsByOwner(state).user >= USER_DRAFT_CREATE_LIMIT) {
        return {state, result: {ok: false, code: "user-drafts-full"}};
    }
    const id = formatSeqId("d-", state.nextSeq, 4);
    const draft: FeedbackDraft = {
        id,
        owner: "user",
        sourceSessionId: null,
        sourceSessionTitle: null,
        version: 1,
        category: "problem",
        title: "",
        body: "",
        contact: "",
        includeEnvironment: false,
        updatedAt: now,
        returnedReason: null,
    };
    return {
        state: {
            ...state,
            nextSeq: state.nextSeq + 1,
            messages: {
                ...state.messages,
                drafts: [draft, ...state.messages.drafts],
            },
        },
        result: {ok: true, draft},
    };
}

export interface AgentDraftInput {
    readonly sessionId: string;
    readonly sessionTitle: string | null;
    readonly title: string;
    readonly body: string;
    readonly draftId?: string;
}

export type AgentDraftErrorCode = "invalid-draft" | "drafts-full" | "draft-not-found" | "draft-taken";

/** 模拟工具 feedback_draft 新建或替换 Agent 草稿（messages.md 输出 4、5）。 */
export function writeAgentDraft(
    state: FeedbackStoreState,
    input: AgentDraftInput,
    now: string,
): StateOutcome<{readonly ok: true; readonly draft: FeedbackDraft} | {readonly ok: false; readonly code: AgentDraftErrorCode}> {
    const titleIssue = validateTextField(input.title, {required: true, max: TITLE_MAX_CODE_POINTS, allowMultiline: false});
    const bodyIssue = validateTextField(input.body, {required: true, max: BODY_MAX_CODE_POINTS, allowMultiline: true});
    if (titleIssue !== null || bodyIssue !== null) {
        return {state, result: {ok: false, code: "invalid-draft"}};
    }

    if (input.draftId !== undefined) {
        const index = state.messages.drafts.findIndex((item) => item.id === input.draftId);
        if (index < 0) return {state, result: {ok: false, code: "draft-not-found"}};
        const target = state.messages.drafts[index]!;
        if (target.sourceSessionId !== input.sessionId) {
            return {state, result: {ok: false, code: "draft-not-found"}};
        }
        if (target.owner !== "agent") {
            return {state, result: {ok: false, code: "draft-taken"}};
        }
        const updated: FeedbackDraft = {
            ...target,
            sourceSessionTitle: input.sessionTitle,
            title: input.title.trim(),
            body: input.body.trim(),
            version: target.version + 1,
            updatedAt: now,
        };
        const drafts = [...state.messages.drafts];
        drafts[index] = updated;
        return {
            state: {...state, messages: {...state.messages, drafts}},
            result: {ok: true, draft: updated},
        };
    }

    const agentDrafts = state.messages.drafts.filter((item) => item.owner === "agent");
    const sessionCount = agentDrafts.filter((item) => item.sourceSessionId === input.sessionId).length;
    if (sessionCount >= AGENT_SESSION_DRAFT_LIMIT || agentDrafts.length >= AGENT_TOTAL_DRAFT_LIMIT) {
        return {state, result: {ok: false, code: "drafts-full"}};
    }

    const draft: FeedbackDraft = {
        id: formatSeqId("d-", state.nextSeq, 4),
        owner: "agent",
        sourceSessionId: input.sessionId,
        sourceSessionTitle: input.sessionTitle,
        version: 1,
        category: "other",
        title: input.title.trim(),
        body: input.body.trim(),
        contact: "",
        includeEnvironment: false,
        updatedAt: now,
        returnedReason: null,
    };
    return {
        state: {
            ...state,
            nextSeq: state.nextSeq + 1,
            messages: {
                ...state.messages,
                drafts: [draft, ...state.messages.drafts],
            },
        },
        result: {ok: true, draft},
    };
}

/** 模拟来源会话被删除后标题清空。 */
export function markDraftSessionDeleted(state: FeedbackStoreState, sessionId: string): FeedbackStoreState {
    return {
        ...state,
        messages: {
            ...state.messages,
            drafts: state.messages.drafts.map((draft) =>
                draft.sourceSessionId === sessionId ? {...draft, sourceSessionTitle: null} : draft,
            ),
        },
    };
}

/**
 * 用户亲手打开一份草稿（点列表项、点卡片“审阅”、或在上面输入）：
 * 若原属 Agent 则立即归用户（不受 20 份新建上限约束）；自动选中时不得调用本函数。
 */
export function openDraftByUser(
    state: FeedbackStoreState,
    draftId: string,
): StateOutcome<{readonly ok: true; readonly draft: FeedbackDraft; readonly claimed: boolean} | {readonly ok: false; readonly code: "draft-not-found"}> {
    const index = state.messages.drafts.findIndex((item) => item.id === draftId);
    if (index < 0) return {state, result: {ok: false, code: "draft-not-found"}};
    const current = state.messages.drafts[index]!;
    if (current.owner === "user") {
        return {state, result: {ok: true, draft: current, claimed: false}};
    }
    const claimedDraft: FeedbackDraft = {...current, owner: "user"};
    const drafts = [...state.messages.drafts];
    drafts[index] = claimedDraft;
    return {
        state: {...state, messages: {...state.messages, drafts}},
        result: {ok: true, draft: claimedDraft, claimed: true},
    };
}

/** 自动保存用户对草稿的改动；版本号不匹配时不覆盖，返回 version-conflict。 */
export function editDraft(
    state: FeedbackStoreState,
    draftId: string,
    patch: DraftPatch,
    expectedVersion: number,
    now: string,
): StateOutcome<
    | {readonly ok: true; readonly draft: FeedbackDraft; readonly changed: boolean}
    | {readonly ok: false; readonly code: "draft-not-found"}
    | {readonly ok: false; readonly code: "version-conflict"; readonly current: FeedbackDraft}
> {
    const index = state.messages.drafts.findIndex((item) => item.id === draftId);
    if (index < 0) return {state, result: {ok: false, code: "draft-not-found"}};
    const current = state.messages.drafts[index]!;
    if (current.version !== expectedVersion) {
        return {state, result: {ok: false, code: "version-conflict", current}};
    }
    const nextCategory = patch.category ?? current.category;
    const nextTitle = patch.title ?? current.title;
    const nextBody = patch.body ?? current.body;
    const nextContact = patch.contact ?? current.contact;
    const nextIncludeEnv = patch.includeEnvironment ?? current.includeEnvironment;
    const contentChanged =
        nextCategory !== current.category ||
        nextTitle !== current.title ||
        nextBody !== current.body ||
        nextContact !== current.contact ||
        nextIncludeEnv !== current.includeEnvironment;
    if (!contentChanged && current.owner === "user") {
        return {state, result: {ok: true, draft: current, changed: false}};
    }
    const updated: FeedbackDraft = {
        ...current,
        // 在未认领的 Agent 草稿上直接输入也视为亲手打开，立即归用户（messages.md 输出 6）。
        owner: "user",
        category: nextCategory,
        title: nextTitle,
        body: nextBody,
        contact: nextContact,
        includeEnvironment: nextIncludeEnv,
        version: contentChanged ? current.version + 1 : current.version,
        updatedAt: contentChanged ? now : current.updatedAt,
        returnedReason: contentChanged ? null : current.returnedReason,
    };
    const drafts = [...state.messages.drafts];
    drafts[index] = updated;
    return {
        state: {...state, messages: {...state.messages, drafts}},
        result: {ok: true, draft: updated, changed: contentChanged || current.owner !== updated.owner},
    };
}

/** 模拟另一窗口或并发写入改了草稿正文并递增版本，用于验证输出 3 与输出 10。 */
export function bumpDraftExternally(
    state: FeedbackStoreState,
    draftId: string,
    appendedLine: string,
    now: string,
): StateOutcome<FeedbackDraft | null> {
    const index = state.messages.drafts.findIndex((item) => item.id === draftId);
    if (index < 0) return {state, result: null};
    const current = state.messages.drafts[index]!;
    const body = current.body.trim() === "" ? appendedLine : `${current.body}\n${appendedLine}`;
    const updated: FeedbackDraft = {
        ...current,
        body,
        version: current.version + 1,
        updatedAt: now,
    };
    const drafts = [...state.messages.drafts];
    drafts[index] = updated;
    return {state: {...state, messages: {...state.messages, drafts}}, result: updated};
}

/** 删除草稿。 */
export function deleteDraft(state: FeedbackStoreState, draftId: string): FeedbackStoreState {
    return {
        ...state,
        messages: {
            ...state.messages,
            drafts: state.messages.drafts.filter((item) => item.id !== draftId),
        },
    };
}

/** 进入“下一步”预览：校验字段并锁住预览快照对应的草稿版本。 */
export function prepareNextStep(
    state: FeedbackStoreState,
    draftId: string,
):
    | {readonly ok: true; readonly draftVersion: number; readonly payload: PreviewMessagePayload}
    | {readonly ok: false; readonly code: "draft-not-found"}
    | {readonly ok: false; readonly code: "validation-failed"; readonly validation: DraftValidationResult} {
    const draft = state.messages.drafts.find((item) => item.id === draftId);
    if (draft === undefined) return {ok: false, code: "draft-not-found"};
    const validation = validateDraftForNext(draft);
    if (!validation.valid) return {ok: false, code: "validation-failed", validation};
    return {
        ok: true,
        draftVersion: draft.version,
        payload: buildPreviewPayload(draft, state.environment),
    };
}

export type ConfirmDraftError =
    | {readonly ok: false; readonly code: "network-blocked"; readonly reason: Exclude<NetworkPrerequisite, "ok">}
    | {readonly ok: false; readonly code: "pending-full"}
    | {readonly ok: false; readonly code: "already-pending"; readonly pending: PendingFeedback}
    | {readonly ok: false; readonly code: "draft-not-found"}
    | {readonly ok: false; readonly code: "version-changed"; readonly current: FeedbackDraft}
    | {readonly ok: false; readonly code: "validation-failed"; readonly validation: DraftValidationResult};

/**
 * 确认即定下（messages.md 输出 10）：
 * 核对联网前提、待发上限与预览版本；通过后生成反馈编号，写入待发送并删掉原草稿。
 */
export function confirmDraftToPending(
    state: FeedbackStoreState,
    draftId: string,
    previewVersion: number,
    network: NetworkPrerequisite,
    now: string,
): StateOutcome<{readonly ok: true; readonly pending: PendingFeedback} | ConfirmDraftError> {
    if (network !== "ok") {
        return {state, result: {ok: false, code: "network-blocked", reason: network}};
    }
    const existingPending = state.messages.pending.find((item) => item.draftId === draftId);
    if (existingPending !== undefined) {
        return {state, result: {ok: false, code: "already-pending", pending: existingPending}};
    }
    if (state.messages.pending.length >= PENDING_FEEDBACK_LIMIT) {
        return {state, result: {ok: false, code: "pending-full"}};
    }
    const draft = state.messages.drafts.find((item) => item.id === draftId);
    if (draft === undefined) {
        return {state, result: {ok: false, code: "draft-not-found"}};
    }
    if (draft.version !== previewVersion) {
        return {state, result: {ok: false, code: "version-changed", current: draft}};
    }
    const validation = validateDraftForNext(draft);
    if (!validation.valid) {
        return {state, result: {ok: false, code: "validation-failed", validation}};
    }
    // protocol.md 要求 messageId 为 22 到 64 个字母数字或 _、-。
    const messageId = `msg_20261209_demo_${String(state.nextSeq).padStart(6, "0")}`;
    const preview = buildPreviewPayload(draft, state.environment);
    const payload: MessagePayload = {
        format: preview.format,
        messageId,
        category: preview.category,
        title: preview.title,
        body: preview.body,
        ...(preview.contact !== undefined ? {contact: preview.contact} : {}),
        ...(preview.environment !== undefined ? {environment: preview.environment} : {}),
    };
    const pending: PendingFeedback = {
        draftId: draft.id,
        messageId,
        payload,
        requestSent: false,
        nextRetryAt: null,
        queuedAt: now,
    };
    return {
        state: {
            ...state,
            nextSeq: state.nextSeq + 1,
            messages: {
                ...state.messages,
                drafts: state.messages.drafts.filter((item) => item.id !== draftId),
                pending: [pending, ...state.messages.pending],
            },
        },
        result: {ok: true, pending},
    };
}

function draftFromPending(pending: PendingFeedback, now: string, returnedReason: InvalidMessageCode | null): FeedbackDraft {
    return {
        id: pending.draftId,
        owner: "user",
        sourceSessionId: null,
        sourceSessionTitle: null,
        version: 1,
        category: pending.payload.category,
        title: pending.payload.title,
        body: pending.payload.body,
        contact: pending.payload.contact ?? "",
        includeEnvironment: pending.payload.environment !== undefined,
        updatedAt: now,
        returnedReason,
    };
}

export type SettlePendingResult =
    | {readonly ok: true; readonly outcome: "recorded"; readonly sent: SentFeedback}
    | {readonly ok: true; readonly outcome: "uncertain"; readonly pending: PendingFeedback}
    | {readonly ok: true; readonly outcome: "invalid"; readonly draft: FeedbackDraft}
    | {readonly ok: false; readonly code: "pending-not-found"};

/** 结算一次待发送反馈的模拟结果（messages.md 输出 11）。 */
export function settlePendingFeedback(
    state: FeedbackStoreState,
    messageId: string,
    outcome: SendSimulationOutcome,
    now: string,
    options?: {readonly requestReachedNetwork?: boolean; readonly invalidCode?: InvalidMessageCode; readonly retryAfterSeconds?: number},
): StateOutcome<SettlePendingResult> {
    const index = state.messages.pending.findIndex((item) => item.messageId === messageId);
    if (index < 0) return {state, result: {ok: false, code: "pending-not-found"}};
    const current = state.messages.pending[index]!;

    if (outcome === "recorded") {
        const sentItem: SentFeedback = {
            draftId: current.draftId,
            messageId: current.messageId,
            title: current.payload.title,
            bodyPreview: Array.from(current.payload.body).slice(0, SENT_BODY_PREVIEW_MAX_CODE_POINTS).join(""),
            category: current.payload.category,
            sentDate: datePart(now),
        };
        const sent = [sentItem, ...state.messages.sent].slice(0, SENT_FEEDBACK_LIMIT);
        return {
            state: {
                ...state,
                messages: {
                    ...state.messages,
                    pending: state.messages.pending.filter((item) => item.messageId !== messageId),
                    sent,
                },
            },
            result: {ok: true, outcome: "recorded", sent: sentItem},
        };
    }

    if (outcome === "invalid") {
        const draft = draftFromPending(current, now, options?.invalidCode ?? "invalid_message");
        return {
            state: {
                ...state,
                messages: {
                    ...state.messages,
                    pending: state.messages.pending.filter((item) => item.messageId !== messageId),
                    drafts: [draft, ...state.messages.drafts],
                },
            },
            result: {ok: true, outcome: "invalid", draft},
        };
    }

    const updatedPending: PendingFeedback = {
        ...current,
        requestSent: current.requestSent || (options?.requestReachedNetwork ?? true),
        nextRetryAt: addSecondsIso(now, options?.retryAfterSeconds ?? 60),
    };
    const pending = [...state.messages.pending];
    pending[index] = updatedPending;
    return {
        state: {...state, messages: {...state.messages, pending}},
        result: {ok: true, outcome: "uncertain", pending: updatedPending},
    };
}

/** 取消发送：仅在尚未有请求发出过时可用，内容以原草稿编号回到用户草稿。 */
export function cancelPendingFeedback(
    state: FeedbackStoreState,
    messageId: string,
    now: string,
): StateOutcome<
    | {readonly ok: true; readonly draft: FeedbackDraft}
    | {readonly ok: false; readonly code: "pending-not-found" | "request-already-sent"}
> {
    const current = state.messages.pending.find((item) => item.messageId === messageId);
    if (current === undefined) return {state, result: {ok: false, code: "pending-not-found"}};
    if (current.requestSent) return {state, result: {ok: false, code: "request-already-sent"}};
    const draft = draftFromPending(current, now, null);
    return {
        state: {
            ...state,
            messages: {
                ...state.messages,
                pending: state.messages.pending.filter((item) => item.messageId !== messageId),
                drafts: [draft, ...state.messages.drafts],
            },
        },
        result: {ok: true, draft},
    };
}

/** 放弃发送：直接删除待发记录，不再重发、不回到草稿。 */
export function abandonPendingFeedback(state: FeedbackStoreState, messageId: string): FeedbackStoreState {
    return {
        ...state,
        messages: {
            ...state.messages,
            pending: state.messages.pending.filter((item) => item.messageId !== messageId),
        },
    };
}

/** 只删除本机“已发送”列表里的这一行，不影响服务端。 */
export function deleteSentFeedback(state: FeedbackStoreState, messageId: string): FeedbackStoreState {
    return {
        ...state,
        messages: {
            ...state.messages,
            sent: state.messages.sent.filter((item) => item.messageId !== messageId),
        },
    };
}

export interface RecordIssueInput {
    readonly sessionId: string;
    readonly tool: string;
    readonly issue: string;
    readonly profile: string;
    readonly environment?: Environment;
    readonly redactFailed?: boolean;
}

function pruneIssueReports(reports: readonly IssueReport[]): readonly IssueReport[] {
    if (reports.length <= ISSUE_TOTAL_LIMIT) return reports;
    const list = [...reports];
    // 列表按最新在前排列：超出 100 份时优先删末尾最旧的非待发报告（issue-reports.md 输出 6）。
    while (list.length > ISSUE_TOTAL_LIMIT) {
        let removeIndex = -1;
        for (let index = list.length - 1; index >= 0; index -= 1) {
            if (list[index]!.status !== "pending") {
                removeIndex = index;
                break;
            }
        }
        list.splice(removeIndex >= 0 ? removeIndex : list.length - 1, 1);
    }
    return list;
}

/** 记下一份 Agent 遇到的问题报告（issue-reports.md 输出 1、2、6）。 */
export function recordIssueReport(
    state: FeedbackStoreState,
    input: RecordIssueInput,
    now: string,
): StateOutcome<
    | {readonly ok: true; readonly report: IssueReport | null; readonly deduplicated: boolean}
    | {readonly ok: false; readonly code: "invalid-report" | "session-limit"}
> {
    const toolTrimmed = input.tool.trim();
    const issueTrimmed = input.redactFailed === true ? "" : input.issue.trim();
    if (toolTrimmed === "" || countCodePoints(toolTrimmed) > ISSUE_TOOL_MAX_CODE_POINTS) {
        return {state, result: {ok: false, code: "invalid-report"}};
    }
    if (input.redactFailed !== true && (issueTrimmed === "" || countCodePoints(issueTrimmed) > ISSUE_BODY_MAX_CODE_POINTS)) {
        return {state, result: {ok: false, code: "invalid-report"}};
    }
    const sameSession = state.issueReports.reports.filter((item) => item.sourceSessionId === input.sessionId);
    if (input.redactFailed !== true && sameSession.some((item) => item.issue === issueTrimmed)) {
        return {state, result: {ok: true, report: null, deduplicated: true}};
    }
    if (sameSession.length >= ISSUE_SESSION_LIMIT) {
        return {state, result: {ok: false, code: "session-limit"}};
    }
    const status: IssueReportStatus =
        input.redactFailed === true || state.issueReports.setting === "never" ? "disabled" : "pending";
    const report: IssueReport = {
        reportId: `rep_20261209_demo_${String(state.nextSeq).padStart(6, "0")}`,
        recordedAt: now,
        sourceSessionId: input.sessionId,
        tool: toolTrimmed,
        issue: issueTrimmed,
        profile: input.profile,
        environment: {...(input.environment ?? state.environment)},
        status,
        requestSent: false,
        disabledReason: input.redactFailed === true ? "redact-failed" : null,
    };
    return {
        state: {
            ...state,
            nextSeq: state.nextSeq + 1,
            issueReports: {
                ...state.issueReports,
                reports: pruneIssueReports([report, ...state.issueReports.reports]),
            },
        },
        result: {ok: true, report, deduplicated: false},
    };
}

/** 标记询问常驻通知已投递。 */
export function markIssuePromptShown(state: FeedbackStoreState, now: string): FeedbackStoreState {
    return {
        ...state,
        issueReports: {
            ...state.issueReports,
            lastAskedAt: now,
            promptNoticeVisible: true,
        },
    };
}

/** 回答“把 Agent 遇到的问题发给开发者”（issue-reports.md 输出 10、14）。 */
export function answerIssueReportsSetting(state: FeedbackStoreState, choice: "auto" | "never"): FeedbackStoreState {
    const reports =
        choice === "never"
            ? state.issueReports.reports.map((report) => (report.status === "pending" ? {...report, status: "disabled" as const} : report))
            : state.issueReports.reports;
    return {
        ...state,
        issueReports: {
            ...state.issueReports,
            setting: choice,
            consentedFormatVersion: choice === "auto" ? state.issueReports.formatVersion : state.issueReports.consentedFormatVersion,
            promptNoticeVisible: false,
            reports,
        },
    };
}

/** 推进单份待发报告的模拟投递结果。 */
export function settleIssueReport(
    state: FeedbackStoreState,
    reportId: string,
    outcome: IssueSendSimulationOutcome,
    now: string,
): FeedbackStoreState {
    const reports = state.issueReports.reports.map((report): IssueReport => {
        if (report.reportId !== reportId || report.status !== "pending") return report;
        if (outcome === "recorded" || outcome === "duplicate") {
            return {...report, status: "sent", requestSent: true};
        }
        if (outcome === "invalid") {
            return {...report, status: "rejected", requestSent: true};
        }
        return {...report, requestSent: true};
    });
    const nextRetryAt = outcome === "deferred" || outcome === "uncertain" ? addSecondsIso(now, 120) : state.issueReports.nextRetryAt;
    return {
        ...state,
        issueReports: {...state.issueReports, reports, nextRetryAt},
    };
}

/** 将最多 16 份待发报告按给定模拟结果批量发送。 */
export function flushPendingIssueReports(
    state: FeedbackStoreState,
    prerequisite: IssuePrerequisite,
    outcome: SendSimulationOutcome,
    now: string,
): FeedbackStoreState {
    if (prerequisite !== "ok" || state.issueReports.setting !== "auto") return state;
    const mapped: IssueSendSimulationOutcome = outcome === "recorded" ? "recorded" : outcome === "invalid" ? "invalid" : "uncertain";
    const pendingIds = state.issueReports.reports
        .filter((report) => report.status === "pending")
        .slice(-ISSUE_BATCH_LIMIT)
        .map((report) => report.reportId);
    let next = state;
    for (const id of pendingIds) {
        next = settleIssueReport(next, id, mapped, now);
    }
    return next;
}

export function deleteIssueReport(state: FeedbackStoreState, reportId: string): FeedbackStoreState {
    return {
        ...state,
        issueReports: {
            ...state.issueReports,
            reports: state.issueReports.reports.filter((report) => report.reportId !== reportId),
        },
    };
}

export function clearIssueReports(state: FeedbackStoreState): FeedbackStoreState {
    return {
        ...state,
        issueReports: {
            ...state.issueReports,
            reports: [],
        },
    };
}

export function cancelPrototypeSurvey(state: FeedbackStoreState, surveyId: string): FeedbackStoreState {
    return {
        ...state,
        surveys: state.surveys.map((survey) =>
            survey.surveyId === surveyId && survey.state === "pending" && survey.cancellable
                ? {...survey, state: "open", cancellable: false}
                : survey,
        ),
    };
}

/** 对话里的 feedback_draft 卡片按草稿编号查询当前状态（messages.md 输出 7）。 */
export function lookupDraftCardState(state: FeedbackStoreState, draftId: string): DraftCardLookup {
    const draft = state.messages.drafts.find((item) => item.id === draftId);
    if (draft !== undefined) return {status: "draft", draft};
    const pending = state.messages.pending.find((item) => item.draftId === draftId);
    if (pending !== undefined) return {status: "pending", pending};
    const sent = state.messages.sent.find((item) => item.draftId === draftId);
    if (sent !== undefined) return {status: "sent", sent};
    return {status: "missing"};
}
