/**
 * 答卷与应用用的两个地址的 schema（docs/specs/feedback/protocol.md 的答卷表、输出 1 到 11）。判断在 `./rules` 的
 * `responseIdentity`、`responseIssues`；这里描述同一种形状，给合同测试与应用核对回应用。
 */

import {Type} from "typebox";
import type {Static} from "typebox";

import {INGEST_FAILURE_CODES} from "./failure-codes";
import {AUDIENCE_LOCALES, CHANNELS, ENVIRONMENT_FORMS, ENVIRONMENT_OS, RESPONSE_ID} from "./limits";
import {literalUnion, nullable, strictObject} from "./schema";
import {SurveyId, UtcSecond} from "./survey";

/** 不带 `field` 的码：`INGEST_FAILURE_CODES` 的第一个是 `invalid_response`，其余都是（用解构取元组，`literalUnion` 要元组）。 */
const [, ...INGEST_FAILURE_CODES_WITHOUT_FIELD] = INGEST_FAILURE_CODES;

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

/** 失败的回应体（输出 11）：只有 `code`；`invalid_response` 另带 `field`（请求体读不成对象时为 null）。 */
export const IngestErrorBody = Type.Union([
    strictObject({code: Type.Literal("invalid_response"), field: nullable(Type.String())}),
    strictObject({code: literalUnion(INGEST_FAILURE_CODES_WITHOUT_FIELD)}),
]);

export type EnvironmentSchema = Static<typeof EnvironmentSchema>;
export type ResponseSchema = Static<typeof ResponseSchema>;
export type SurveyListBody = Static<typeof SurveyListBody>;
export type ResponseAccepted = Static<typeof ResponseAccepted>;
export type IngestErrorBody = Static<typeof IngestErrorBody>;
