/**
 * 合同的值与 Spec 的表逐项一致（期望值照 Spec 手写），以及 schema 与 `./rules` 描述的是同一种形状：同一批样本两边的结论相同。
 */

import {describe, expect, it} from "bun:test";
import {Value} from "typebox/value";

import {
    ADMIN_FAILURE_CODES,
    AdminErrorBody,
    FEEDBACK_ADMIN_PATHS,
    FEEDBACK_API_PREFIX,
    FEEDBACK_PATHS,
    INGEST_FAILURE_CODES,
    IngestErrorBody,
    IssueBatchSchema,
    MessageSchema,
    PatchSurveyRequest,
    REPORT_EXPORT_LIMIT,
    ReportExportResponse,
    ResponseSchema,
    SurveyContentSchema,
    SurveySchema,
    issueBatchShape,
    issueReportIssues,
    messageIssues,
    responseIssues,
    surveyIssues,
    type Survey,
} from "./index";

describe("路径与码（照 Spec 手写）", () => {
    it("应用用的两个地址在写入口的 /feedback/v1/ 下（protocol 输入一节）", () => {
        expect(FEEDBACK_PATHS).toEqual({
            surveys: "/feedback/v1/surveys",
            responses: "/feedback/v1/responses",
            issues: "/feedback/v1/issues",
            messages: "/feedback/v1/messages",
        });
    });

    it("管理接口在 /api/feedback/v1/admin/ 下（site.feedback 输入一节）", () => {
        expect(FEEDBACK_API_PREFIX).toBe("/api/feedback/v1");
        expect(FEEDBACK_ADMIN_PATHS.reportsExport).toBe("/admin/reports/export");
        expect(REPORT_EXPORT_LIMIT).toBe(5000);
        expect(Object.values(FEEDBACK_ADMIN_PATHS).every((path) => /^\/admin\/(?:surveys|reports|messages|usage)/u.test(path))).toBe(true);
    });

    it("应用的失败码（protocol 失败表）", () => {
        expect([...INGEST_FAILURE_CODES].sort()).toEqual(
            ["invalid_batch", "invalid_message", "invalid_response", "payload_too_large", "rate_limited", "storage_full", "survey_closed", "survey_full", "survey_not_found", "unavailable"],
        );
    });

    it("管理接口的失败码（site.feedback 失败表）", () => {
        expect([...ADMIN_FAILURE_CODES].sort()).toEqual(
            ["forbidden", "forbidden_origin", "not_draft", "not_found", "not_published", "stale_revision", "too_many_published", "unauthenticated", "unavailable", "validation_failed"],
        );
    });
});

describe("错误体", () => {
    it("应用的：invalid_response、invalid_batch、invalid_message 带 field，可以为 null（protocol 输出 7、11、14、17）", () => {
        expect(Value.Check(IngestErrorBody, {code: "invalid_batch", field: "reports"})).toBe(true);
        expect(Value.Check(IngestErrorBody, {code: "invalid_message", field: null})).toBe(true);
        expect(Value.Check(IngestErrorBody, {code: "storage_full"})).toBe(true);
        expect(Value.Check(IngestErrorBody, {code: "storage_full", field: null})).toBe(false);
        expect(Value.Check(IngestErrorBody, {code: "invalid_response", field: "answers.q3"})).toBe(true);
        expect(Value.Check(IngestErrorBody, {code: "invalid_response", field: null})).toBe(true);
        expect(Value.Check(IngestErrorBody, {code: "survey_full"})).toBe(true);
        expect(Value.Check(IngestErrorBody, {code: "survey_full", field: null})).toBe(false);
        expect(Value.Check(IngestErrorBody, {code: "survey_full", message: "x"})).toBe(false);
    });

    it("管理接口的：同 site.admin，只有 validation_failed 带 fields", () => {
        expect(Value.Check(AdminErrorBody, {error: {code: "validation_failed", fields: ["questions.0.prompt"]}})).toBe(true);
        expect(Value.Check(AdminErrorBody, {error: {code: "stale_revision"}})).toBe(true);
        expect(Value.Check(AdminErrorBody, {error: {code: "stale_revision", fields: []}})).toBe(false);
    });

    it("PATCH 至少给一项", () => {
        expect(Value.Check(PatchSurveyRequest, {})).toBe(false);
        expect(Value.Check(PatchSurveyRequest, {maxResponses: 10})).toBe(true);
    });
});

/** 同一批样本：形状上合格的与不合格的各几份。规则另有的跨字段判断（重复的 id、文字合计、大小）不在这里比。 */
const SURVEY = {
    id: "k3v9w2-winter",
    title: "冬季调查",
    intro: "",
    closesAt: "2026-12-31T16:00:00Z",
    audience: {os: ["windows"], appVersion: {min: "0.16.0"}},
    questions: [
        {id: "genre", kind: "single", prompt: "写什么？", required: true, options: [{id: "long", label: "长篇"}, {id: "short", label: "短篇"}]},
        {id: "overall", kind: "rating", prompt: "怎么样？", required: false, lowLabel: "", highLabel: ""},
    ],
};

const SURVEY_SAMPLES: [string, unknown][] = [
    ["合格", SURVEY],
    ["标题 81 个码点", {...SURVEY, title: "𝄞".repeat(81)}],
    ["标题 80 个四字节码点", {...SURVEY, title: "𝄞".repeat(80)}],
    ["多余的键", {...SURVEY, extra: 1}],
    ["没有截止时刻", {...SURVEY, closesAt: null}],
    ["截止带小数秒", {...SURVEY, closesAt: "2026-12-31T16:00:00.000Z"}],
    ["0 道题", {...SURVEY, questions: []}],
    ["单选 1 个选项", {...SURVEY, questions: [{...SURVEY.questions[0], options: [{id: "long", label: "长篇"}]}]}],
    ["不认识的题型", {...SURVEY, questions: [{...SURVEY.questions[1], kind: "ranking"}]}],
    ["列表空", {...SURVEY, audience: {os: []}}],
    ["版本两段", {...SURVEY, audience: {appVersion: {min: "0.16"}}}],
];

describe("schema 与规则对齐", () => {
    it("发布出去的问卷：SurveySchema 与 publish 口径的结论一致", () => {
        const now = Date.parse("2026-12-01T00:00:00Z");
        for (const [name, sample] of SURVEY_SAMPLES) {
            expect({name, schema: Value.Check(SurveySchema, sample)}).toEqual({name, schema: surveyIssues(sample, "publish", now).length === 0});
        }
    });

    it("草稿内容：SurveyContentSchema 与 draft 口径的结论一致", () => {
        for (const [name, sample] of SURVEY_SAMPLES) {
            const {id: _id, ...content} = sample as Record<string, unknown>;
            const complete = {title: "", intro: "", closesAt: null, audience: {}, questions: [], ...content};
            expect({name, schema: Value.Check(SurveyContentSchema, complete)}).toEqual({name, schema: surveyIssues(complete, "draft").length === 0});
        }
    });

    it("答卷：ResponseSchema 认的形状都过得了规则的形状检查", () => {
        const survey = SURVEY as unknown as Survey;
        const samples: [string, unknown][] = [
            ["合格", {surveyId: SURVEY.id, responseId: "r".repeat(22), answers: {genre: "long"}}],
            ["带环境", {surveyId: SURVEY.id, responseId: "r".repeat(22), answers: {genre: "long"}, environment: {appVersion: "0.19.0", channel: "stable", form: "cli", os: "linux", locale: "en-US"}}],
            ["编号太短", {surveyId: SURVEY.id, responseId: "r", answers: {genre: "long"}}],
            ["多余的键", {surveyId: SURVEY.id, responseId: "r".repeat(22), answers: {genre: "long"}, extra: 1}],
            ["环境缺一项", {surveyId: SURVEY.id, responseId: "r".repeat(22), answers: {genre: "long"}, environment: {appVersion: "0.19.0", channel: "stable", form: "cli", os: "linux"}}],
        ];
        for (const [name, sample] of samples) {
            expect({name, schema: Value.Check(ResponseSchema, sample)}).toEqual({name, schema: responseIssues(survey, sample).length === 0});
        }
    });
});

const ENVIRONMENT = {appVersion: "0.19.0", channel: "stable", form: "desktop", os: "linux", locale: "zh-CN"};
const REPORT = {reportId: "r".repeat(22), tool: "canon_read", issue: "返回的版本与说明对不上", profile: "nbook.main", environment: ENVIRONMENT};
const REPORT_V2 = {
    ...REPORT,
    category: "canon",
    errorCode: "version-mismatch",
    expected: "返回最新版本",
    steps: "1. 读取\n2. 对比",
    recentErrors: [{tool: "canon.chapters", code: "not-found", ageSec: 5}],
};
const MESSAGE = {format: 1, messageId: "m".repeat(22), category: "problem", title: "标题", body: "正文", contact: "a@b.cc", environment: ENVIRONMENT};

describe("报告与反馈：schema 与规则对齐", () => {
    it("一批报告：IssueBatchSchema 与外壳加逐份规则的结论一致", () => {
        const samples: [string, unknown][] = [
            ["format 1 合格", {format: 1, reports: [REPORT]}],
            ["format 1 16 份", {format: 1, reports: Array.from({length: 16}, () => REPORT)}],
            ["format 1 17 份", {format: 1, reports: Array.from({length: 17}, () => REPORT)}],
            ["0 份", {format: 1, reports: []}],
            ["format 2 合格", {format: 2, reports: [REPORT_V2]}],
            ["format 2 6 份", {format: 2, reports: Array.from({length: 6}, () => REPORT_V2)}],
            ["format 2 7 份", {format: 2, reports: Array.from({length: 7}, () => REPORT_V2)}],
            ["format 2 缺 category", {format: 2, reports: [REPORT]}],
            ["format 2 简述 2000 个四字节码点", {format: 2, reports: [{...REPORT_V2, issue: "𝄞".repeat(2000)}]}],
            ["format 2 简述 2001 个四字节码点", {format: 2, reports: [{...REPORT_V2, issue: "𝄞".repeat(2001)}]}],
            ["format 是 3", {format: 3, reports: [REPORT]}],
            ["外壳多一个键", {format: 1, reports: [REPORT], extra: 1}],
            ["format 1 简述 501 个四字节码点", {format: 1, reports: [{...REPORT, issue: "𝄞".repeat(501)}]}],
            ["format 1 简述 500 个四字节码点", {format: 1, reports: [{...REPORT, issue: "𝄞".repeat(500)}]}],
            ["profile 含大写", {format: 1, reports: [{...REPORT, profile: "User.Main"}]}],
            ["缺环境", {format: 1, reports: [{...REPORT, environment: undefined}]}],
            ["报告多一个键", {format: 1, reports: [{...REPORT, extra: 1}]}],
        ];
        for (const [name, sample] of samples) {
            const shape = issueBatchShape(sample);
            const format = (sample as {format?: number}).format === 2 ? 2 : 1;
            const reports = (sample as {reports?: unknown[]}).reports ?? [];
            const reportProblems = shape === null ? reports.flatMap((report, index) => issueReportIssues(report, `reports.${index}`, format)) : [];
            expect({name, schema: Value.Check(IssueBatchSchema, sample)}).toEqual({name, schema: shape === null && reportProblems.length === 0});
        }
    });

    it("一份反馈：MessageSchema 与 messageIssues 的结论一致", () => {
        const samples: [string, unknown][] = [
            ["合格", MESSAGE],
            ["不留联系方式也不附环境", {format: 1, messageId: "m".repeat(22), category: "other", title: "t", body: "b"}],
            ["类别不认识", {...MESSAGE, category: "praise"}],
            ["标题 101 个码点", {...MESSAGE, title: "x".repeat(101)}],
            ["正文 5000 个四字节码点", {...MESSAGE, body: "𝄞".repeat(5000)}],
            ["正文 5001 个码点", {...MESSAGE, body: "x".repeat(5001)}],
            ["联系方式 201 个码点", {...MESSAGE, contact: "x".repeat(201)}],
            ["联系方式是空串", {...MESSAGE, contact: ""}],
            ["多一个键", {...MESSAGE, extra: 1}],
            ["format 缺", {...MESSAGE, format: undefined}],
        ];
        for (const [name, sample] of samples) {
            expect({name, schema: Value.Check(MessageSchema, sample)}).toEqual({name, schema: messageIssues(sample).length === 0});
        }
    });

    it("报告导出响应的形状（GET reports/export）", () => {
        const item = {...REPORT, day: "2026-11-20"};
        expect(Value.Check(ReportExportResponse, {items: [item], total: 1, truncated: false, limit: 5000})).toBe(true);
        expect(Value.Check(ReportExportResponse, {items: [], total: 0, truncated: false, limit: 5000})).toBe(true);
        expect(Value.Check(ReportExportResponse, {items: [item], total: 5001, truncated: true, limit: 5000})).toBe(true);
        expect(Value.Check(ReportExportResponse, {items: [item], total: 1, truncated: false, limit: 0})).toBe(false);
        expect(Value.Check(ReportExportResponse, {items: [item], total: 1, truncated: false, limit: 5000, extra: true})).toBe(false);
    });
});
