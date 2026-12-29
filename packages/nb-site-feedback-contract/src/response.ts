/**
 * 答卷与应用用的两个地址的 schema（docs/specs/feedback/protocol.md 的答卷表、输出 1 到 11）。判断在 `./rules` 的
 * `responseIdentity`、`responseIssues`；这里描述同一种形状，给合同测试与应用核对回应用。
 */

import {Type} from "typebox";
import type {Static} from "typebox";

import {INGEST_FAILURE_CODES} from "./failure-codes";
import {
    AUDIENCE_LOCALES,
    CHANNELS,
    ENVIRONMENT_FORMS,
    ENVIRONMENT_OS,
    FORMAT_VERSION,
    ISSUE_BATCH,
    ISSUE_BATCH_V2,
    ISSUE_CATEGORIES,
    ISSUE_ERROR_CODE,
    ISSUE_EXPECTED,
    ISSUE_PROFILE,
    ISSUE_RECENT_ERRORS,
    ISSUE_RECENT_ERROR_AGE,
    ISSUE_RECENT_ERROR_CODE,
    ISSUE_RESULT_STATUSES,
    ISSUE_STEPS,
    ISSUE_TEXT,
    ISSUE_TEXT_V2,
    ISSUE_TOOL,
    MESSAGE_BODY,
    MESSAGE_CATEGORIES,
    MESSAGE_CONTACT,
    MESSAGE_TITLE,
    RESPONSE_ID,
} from "./limits";
import {codePointPattern, literalUnion, nullable, strictObject} from "./schema";
import {SurveyId, UtcSecond} from "./survey";

/** 带 `field` 的码是 `INGEST_FAILURE_CODES` 的前三个，其余不带（用解构取元组，`literalUnion` 要元组）。 */
const [CODE_RESPONSE, CODE_BATCH, CODE_MESSAGE, ...INGEST_FAILURE_CODES_WITHOUT_FIELD] = INGEST_FAILURE_CODES;

export const EnvironmentSchema = strictObject({
    appVersion: Type.String({pattern: "^(?=.{1,32}$)(0|[1-9]\\d*)\\.(0|[1-9]\\d*)\\.(0|[1-9]\\d*)(?:-[0-9A-Za-z.-]+)?(?:\\+[0-9A-Za-z.-]+)?$"}),
    channel: literalUnion(CHANNELS),
    form: literalUnion(ENVIRONMENT_FORMS),
    os: literalUnion(ENVIRONMENT_OS),
    locale: literalUnion(AUDIENCE_LOCALES),
});

const AnswerSchema = Type.Union([Type.String(), Type.Array(Type.String()), Type.Integer()]);

export const ResponseSchema = strictObject({
    surveyId: SurveyId,
    responseId: Type.String({pattern: RESPONSE_ID.pattern}),
    answers: Type.Record(Type.String(), AnswerSchema),
    environment: Type.Optional(EnvironmentSchema),
});

/**
 * `GET /feedback/v1/surveys` 的回应（输出 1）。问卷逐份按 `./rules` 的 `surveyIssues(…, "client")` 判，不合格的只跳过那一份，
 * 所以这里不把每一项写死成问卷的 schema。
 */
export const SurveyListBody = strictObject({serverTime: UtcSecond, surveys: Type.Array(Type.Unknown())});

/** 记入或重发的回应（输出 2、3）。 */
export const ResponseAccepted = strictObject({duplicate: Type.Boolean()});

/** `format: 2` 报告里的分类（protocol 报告表）。 */
export const IssueCategorySchema = literalUnion(ISSUE_CATEGORIES);

/** 本会话近期失败工具的一条摘要（protocol 报告表：严禁参数、路径与正文）。 */
export const RecentErrorSchema = strictObject({
    tool: Type.String({pattern: codePointPattern(ISSUE_TOOL.minLength, ISSUE_TOOL.maxLength)}),
    code: Type.String({pattern: codePointPattern(ISSUE_RECENT_ERROR_CODE.minLength, ISSUE_RECENT_ERROR_CODE.maxLength)}),
    ageSec: Type.Integer({minimum: ISSUE_RECENT_ERROR_AGE.min, maximum: ISSUE_RECENT_ERROR_AGE.max}),
});

/** `format: 1` 报告（protocol 报告表）。 */
export const ReportSchema = strictObject({
    reportId: Type.String({pattern: RESPONSE_ID.pattern}),
    tool: Type.String({pattern: codePointPattern(ISSUE_TOOL.minLength, ISSUE_TOOL.maxLength)}),
    issue: Type.String({pattern: codePointPattern(ISSUE_TEXT.minLength, ISSUE_TEXT.maxLength)}),
    profile: Type.String({pattern: ISSUE_PROFILE.pattern}),
    environment: EnvironmentSchema,
});

/** `format: 2` 报告（protocol 报告表）。 */
export const ReportV2Schema = strictObject({
    reportId: Type.String({pattern: RESPONSE_ID.pattern}),
    tool: Type.String({pattern: codePointPattern(ISSUE_TOOL.minLength, ISSUE_TOOL.maxLength)}),
    issue: Type.String({pattern: codePointPattern(ISSUE_TEXT_V2.minLength, ISSUE_TEXT_V2.maxLength)}),
    category: IssueCategorySchema,
    errorCode: Type.Optional(Type.String({pattern: codePointPattern(ISSUE_ERROR_CODE.minLength, ISSUE_ERROR_CODE.maxLength)})),
    expected: Type.Optional(Type.String({pattern: codePointPattern(ISSUE_EXPECTED.minLength, ISSUE_EXPECTED.maxLength)})),
    steps: Type.Optional(Type.String({pattern: codePointPattern(ISSUE_STEPS.minLength, ISSUE_STEPS.maxLength)})),
    recentErrors: Type.Optional(Type.Array(RecentErrorSchema, {minItems: ISSUE_RECENT_ERRORS.min, maxItems: ISSUE_RECENT_ERRORS.max})),
    profile: Type.String({pattern: ISSUE_PROFILE.pattern}),
    environment: EnvironmentSchema,
});

/** `POST /feedback/v1/issues` 的请求体（输出 13、14）：同时支持 `format: 1` 与 `format: 2`。 */
export const IssueBatchV1Schema = strictObject({
    format: Type.Literal(1),
    reports: Type.Array(ReportSchema, {minItems: ISSUE_BATCH.min, maxItems: ISSUE_BATCH.max}),
});
export const IssueBatchV2Schema = strictObject({
    format: Type.Literal(2),
    reports: Type.Array(ReportV2Schema, {minItems: ISSUE_BATCH_V2.min, maxItems: ISSUE_BATCH_V2.max}),
});
export const IssueBatchSchema = Type.Union([IssueBatchV1Schema, IssueBatchV2Schema]);

/** 一批报告的回应（输出 13）：`results` 与 `reports` 一一对应；`retryAfter` 是有 `deferred` 时再试前要等的秒数。 */
export const IssueBatchResult = strictObject({
    results: Type.Array(strictObject({reportId: Type.String(), status: literalUnion(ISSUE_RESULT_STATUSES), field: Type.Optional(Type.String())})),
    retryAfter: Type.Optional(Type.Integer({minimum: 1})),
});

/** `POST /feedback/v1/messages` 的请求体（protocol 反馈表）。记入或重发的回应用 `ResponseAccepted`（输出 16）。 */
export const MessageSchema = strictObject({
    format: Type.Literal(FORMAT_VERSION),
    messageId: Type.String({pattern: RESPONSE_ID.pattern}),
    category: literalUnion(MESSAGE_CATEGORIES),
    title: Type.String({pattern: codePointPattern(MESSAGE_TITLE.minLength, MESSAGE_TITLE.maxLength)}),
    body: Type.String({pattern: codePointPattern(MESSAGE_BODY.minLength, MESSAGE_BODY.maxLength)}),
    contact: Type.Optional(Type.String({pattern: codePointPattern(MESSAGE_CONTACT.minLength, MESSAGE_CONTACT.maxLength)})),
    environment: Type.Optional(EnvironmentSchema),
});

/** 失败的回应体（输出 11、17、21）：只有 `code`；`invalid_response`、`invalid_batch`、`invalid_message` 另带 `field`（请求体读不成对象时为 null）。 */
export const IngestErrorBody = Type.Union([
    strictObject({code: literalUnion([CODE_RESPONSE, CODE_BATCH, CODE_MESSAGE] as const), field: nullable(Type.String())}),
    strictObject({code: literalUnion(INGEST_FAILURE_CODES_WITHOUT_FIELD)}),
]);

export type EnvironmentSchema = Static<typeof EnvironmentSchema>;
export type ResponseSchema = Static<typeof ResponseSchema>;
export type SurveyListBody = Static<typeof SurveyListBody>;
export type ResponseAccepted = Static<typeof ResponseAccepted>;
export type IngestErrorBody = Static<typeof IngestErrorBody>;
export type IssueCategory = Static<typeof IssueCategorySchema>;
export type IssueFormat = 1 | 2;
export type RecentErrorSchema = Static<typeof RecentErrorSchema>;
export type ReportSchema = Static<typeof ReportSchema>;
export type ReportV2Schema = Static<typeof ReportV2Schema>;
export type IssueBatchV1Schema = Static<typeof IssueBatchV1Schema>;
export type IssueBatchV2Schema = Static<typeof IssueBatchV2Schema>;
export type IssueBatchSchema = Static<typeof IssueBatchSchema>;
export type IssueBatchResult = Static<typeof IssueBatchResult>;
export type MessageSchema = Static<typeof MessageSchema>;
