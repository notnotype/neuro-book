/**
 * 管理接口的请求与响应（docs/specs/site/feedback.md 的接口表）。成功与失败的形状、分页参数与 `anchor` 的写法同
 * docs/specs/site/admin.md：失败是 `{"error":{"code","fields"?}}`，没有内容可回时回 `{}`。查询串里的值都是字符串，用 `pattern` 限写法；
 * 请求（含查询串）都拒收多余的键。
 *
 * 分页的写法本包另写一份，不导入账号合同包（模块之间只经各自的合同包，ADR 0059 决策 2）；形状的对齐由合同测试拿两个模块的列表接口
 * 跑同样的翻页用例兜底。
 */

import {Type} from "typebox";
import type {Static, TSchema} from "typebox";

import {ADMIN_FAILURE_CODES} from "./failure-codes";
import {ANCHOR_PATTERN, APP_VERSION_MAX_LENGTH, ISSUE_CATEGORIES, ISSUE_TOOL, MAX_RESPONSES, MESSAGE_CATEGORIES, MESSAGE_CONTACT, OPTIONS, SURVEY_STATES} from "./limits";
import {EnvironmentSchema, IssueCategorySchema, MessageSchema, RecentErrorSchema, ReportSchema, ReportV2Schema} from "./response";
import {codePointPattern, literalUnion, nullable, strictObject} from "./schema";
import {SurveyContentSchema, SurveyId, UtcSecond} from "./survey";

/** 管理接口里的时刻：到毫秒的 UTC，与 `Date.prototype.toISOString()` 同形（同账号合同包的 `IsoTimestamp`）。 */
export const IsoTimestamp = Type.String({pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$"});

/** 服务端日（`site.feedback` 输出 6、8）：`YYYY-MM-DD`，UTC。 */
export const ServerDay = Type.String({pattern: "^\\d{4}-\\d{2}-\\d{2}$"});

export const Anchor = Type.String({pattern: ANCHOR_PATTERN});

const Count = Type.Integer({minimum: 0});
const Revision = Type.Integer({minimum: 1});

export const PageQuery = strictObject({
    page: Type.Optional(Type.String({pattern: "^[1-9][0-9]{0,15}$"})),
    pageSize: Type.Optional(Type.String({pattern: "^(?:[1-9][0-9]?|100)$"})),
    anchor: Type.Optional(Anchor),
});

function pageProperties<Item extends TSchema>(item: Item) {
    return {
        items: Type.Array(item),
        total: Count,
        page: Type.Integer({minimum: 1}),
        pageSize: Type.Integer({minimum: 1, maximum: 100}),
        anchor: Anchor,
    };
}

/** 不带 `fields` 的码（第一个是 `validation_failed`，用解构取元组）。 */
const [, ...CODES_WITHOUT_FIELDS] = ADMIN_FAILURE_CODES;

export const AdminErrorBody = Type.Union([
    strictObject({error: strictObject({code: Type.Literal("validation_failed"), fields: Type.Array(Type.String())})}),
    strictObject({error: strictObject({code: literalUnion(CODES_WITHOUT_FIELDS)})}),
]);

export const SurveyState = literalUnion(SURVEY_STATES);

/** 列表里的一份问卷（接口表 `GET surveys`）。 */
export const AdminSurveyItem = strictObject({
    id: SurveyId,
    title: Type.String({pattern: codePointPattern(0, 80)}),
    state: SurveyState,
    createdAt: IsoTimestamp,
    publishedAt: nullable(IsoTimestamp),
    closesAt: nullable(UtcSecond),
    endedAt: nullable(IsoTimestamp),
    responseCount: Count,
    maxResponses: Type.Integer({minimum: MAX_RESPONSES.min, maximum: MAX_RESPONSES.max}),
});

/** `GET surveys` 的回应：分页，另带 `counts.publishedActive`（已发布且没结束的份数）。 */
export const SurveyListResponse = strictObject({...pageProperties(AdminSurveyItem), counts: strictObject({publishedActive: Count})});

/**
 * `GET surveys/:id` 的回应：问卷的内容（草稿时可能还不合完整格式）、状态、几个时间、份数与上限、`revision`、`publishedActive`，
 * 以及逐份答卷的删除时刻与预计的删除时刻（接口表）。
 */
export const SurveyDetail = strictObject({
    ...SurveyContentSchema.properties,
    id: SurveyId,
    state: SurveyState,
    revision: Revision,
    createdAt: IsoTimestamp,
    publishedAt: nullable(IsoTimestamp),
    endedAt: nullable(IsoTimestamp),
    responseCount: Count,
    maxResponses: Type.Integer({minimum: MAX_RESPONSES.min, maximum: MAX_RESPONSES.max}),
    publishedActive: Count,
    responsesDeletedAt: nullable(IsoTimestamp),
    responsesRetainUntil: nullable(IsoTimestamp),
});

/**
 * `POST surveys` 的请求体：草稿内容，键都可以省（可以不带请求体）。形状只限类型；草稿的规则由 `./rules` 的
 * `surveyIssues(…, "draft")` 判，出问题的字段全部写进 `fields`。
 */
export const CreateSurveyRequest = Type.Partial(SurveyContentSchema);
export const CreateSurveyResponse = strictObject({id: SurveyId});

/** `PUT surveys/:id`：整份替换，另带读到的 `revision`；回新的 `revision`。 */
export const ReplaceSurveyRequest = strictObject({...Type.Partial(SurveyContentSchema).properties, revision: Revision});
export const ReplaceSurveyResponse = strictObject({revision: Revision});

export const PublishSurveyRequest = strictObject({revision: Revision});

/** `PATCH surveys/:id`：至少给一项。 */
export const PatchSurveyRequest = strictObject(
    {
        closesAt: Type.Optional(UtcSecond),
        maxResponses: Type.Optional(Type.Integer({minimum: MAX_RESPONSES.min, maximum: MAX_RESPONSES.max})),
    },
    {minProperties: 1},
);

/**
 * `GET surveys/:id/results`：整份的份数，每道题按问卷里的顺序给作答的份数与各取值的次数（单选、多选是选项 id，评分是 `"1"` 到
 * `"5"`，文字题没有 `counts` 的键；`site.feedback` 术语“汇总”）。
 */
export const SurveyResults = strictObject({
    responseCount: Count,
    questions: Type.Array(strictObject({id: Type.String(), answered: Count, counts: Type.Record(Type.String(), Count, {maxProperties: OPTIONS.max})})),
});

/** 逐份答卷里的一份（接口表 `GET surveys/:id/responses`）。 */
export const AdminResponseItem = strictObject({
    responseId: Type.String(),
    day: ServerDay,
    answers: Type.Record(Type.String(), Type.Union([Type.String(), Type.Array(Type.String()), Type.Integer()])),
    environment: nullable(EnvironmentSchema),
});

/** 逐份答卷的分页回应；答卷已按保留天数删除时 `items` 为空，`responsesDeletedAt` 写明时刻（输出 9）。 */
export const ResponseListResponse = strictObject({...pageProperties(AdminResponseItem), responsesDeletedAt: nullable(IsoTimestamp)});

// ---- 报告与反馈（site.feedback 接口表、输出 19 到 25） ----

/** 报告筛选的五项（`GET reports`、`GET reports/summary`、`POST reports/delete` 共用）：查询串里都是字符串。 */
const reportFilterProperties = {
    tool: Type.Optional(Type.String({pattern: codePointPattern(ISSUE_TOOL.minLength, ISSUE_TOOL.maxLength)})),
    category: Type.Optional(literalUnion(ISSUE_CATEGORIES)),
    appVersion: Type.Optional(Type.String({pattern: codePointPattern(1, APP_VERSION_MAX_LENGTH)})),
    from: Type.Optional(ServerDay),
    to: Type.Optional(ServerDay),
};

export const ReportQuery = strictObject({...PageQuery.properties, ...reportFilterProperties});

/** `GET reports/summary`：筛选同上，不分页。 */
export const ReportSummaryQuery = strictObject(reportFilterProperties);

/**
 * 列表里的一份报告（接口表 `GET reports`）。
 * `format` 与 `format: 2` 新增字段在 schema 上标为可选以兼容既有的老夹具；真实服务端始终返回它们（老记录 `format: 1`，其余为 null）。
 */
export const AdminReportItem = strictObject({
    reportId: ReportSchema.properties.reportId,
    day: ServerDay,
    tool: ReportSchema.properties.tool,
    issue: ReportV2Schema.properties.issue,
    profile: ReportSchema.properties.profile,
    environment: EnvironmentSchema,
    format: Type.Optional(Type.Union([Type.Literal(1), Type.Literal(2)])),
    category: Type.Optional(nullable(IssueCategorySchema)),
    errorCode: Type.Optional(nullable(Type.String())),
    expected: Type.Optional(nullable(Type.String())),
    steps: Type.Optional(nullable(Type.String())),
    recentErrors: Type.Optional(nullable(Type.Array(RecentErrorSchema))),
});

export const ReportListResponse = strictObject(pageProperties(AdminReportItem));

/** `GET reports/summary`：按工具汇总的份数，按份数倒序。 */
export const ReportSummary = strictObject({tools: Type.Array(strictObject({tool: ReportSchema.properties.tool, count: Count}))});

/** `GET reports/export`：按筛选条件导出的报告（受服务端单次上限截断；筛选参数同 `ReportSummaryQuery`）。 */
export const ReportExportResponse = strictObject({
    items: Type.Array(AdminReportItem),
    total: Count,
    truncated: Type.Boolean(),
    limit: Type.Integer({minimum: 1}),
});

/** `POST reports/delete`：筛选项至少给一项（没有时回 `validation_failed`，输出 22）。 */
export const DeleteReportsRequest = strictObject(
    {
        tool: reportFilterProperties.tool,
        category: reportFilterProperties.category,
        appVersion: reportFilterProperties.appVersion,
        from: reportFilterProperties.from,
        to: reportFilterProperties.to,
    },
    {minProperties: 1},
);
export const DeleteReportsResponse = strictObject({deleted: Count});

export const MessageQuery = strictObject({
    ...PageQuery.properties,
    category: Type.Optional(literalUnion(MESSAGE_CATEGORIES)),
    from: Type.Optional(ServerDay),
    to: Type.Optional(ServerDay),
    contact: Type.Optional(Type.String({pattern: codePointPattern(1, MESSAGE_CONTACT.maxLength)})),
    unread: Type.Optional(Type.Literal("true")),
});

/** 列表里的一份反馈（接口表 `GET messages`）。 */
export const AdminMessageItem = strictObject({
    messageId: MessageSchema.properties.messageId,
    day: ServerDay,
    category: MessageSchema.properties.category,
    title: MessageSchema.properties.title,
    body: MessageSchema.properties.body,
    contact: nullable(Type.String()),
    environment: nullable(EnvironmentSchema),
    read: Type.Boolean(),
});
export const MessageListResponse = strictObject(pageProperties(AdminMessageItem));
export const PatchMessageRequest = strictObject({read: Type.Boolean()});

const TableUsage = strictObject({rows: Count, bytes: Count, maxRows: Count, maxBytes: Count});
/** `GET usage`：报告与反馈两张表各自的份数与字节数、上限。 */
export const UsageResponse = strictObject({issues: TableUsage, messages: TableUsage});

/** 没有内容可回的成功：`{}`。 */
export const EmptyResponse = strictObject({});

export type AdminErrorBody = Static<typeof AdminErrorBody>;
export type AdminSurveyItem = Static<typeof AdminSurveyItem>;
export type SurveyListResponse = Static<typeof SurveyListResponse>;
export type SurveyDetail = Static<typeof SurveyDetail>;
export type CreateSurveyRequest = Static<typeof CreateSurveyRequest>;
export type ReplaceSurveyRequest = Static<typeof ReplaceSurveyRequest>;
export type PatchSurveyRequest = Static<typeof PatchSurveyRequest>;
export type SurveyResults = Static<typeof SurveyResults>;
export type AdminResponseItem = Static<typeof AdminResponseItem>;
export type ResponseListResponse = Static<typeof ResponseListResponse>;
export type PageQuery = Static<typeof PageQuery>;
export type EmptyResponse = Static<typeof EmptyResponse>;
export type ReportQuery = Static<typeof ReportQuery>;
export type AdminReportItem = Static<typeof AdminReportItem>;
export type ReportListResponse = Static<typeof ReportListResponse>;
export type ReportSummary = Static<typeof ReportSummary>;
export type ReportExportResponse = Static<typeof ReportExportResponse>;
export type DeleteReportsRequest = Static<typeof DeleteReportsRequest>;
export type DeleteReportsResponse = Static<typeof DeleteReportsResponse>;
export type MessageQuery = Static<typeof MessageQuery>;
export type AdminMessageItem = Static<typeof AdminMessageItem>;
export type MessageListResponse = Static<typeof MessageListResponse>;
export type PatchMessageRequest = Static<typeof PatchMessageRequest>;
export type UsageResponse = Static<typeof UsageResponse>;
