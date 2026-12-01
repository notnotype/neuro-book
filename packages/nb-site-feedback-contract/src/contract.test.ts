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
    PatchSurveyRequest,
    ResponseSchema,
    SurveyContentSchema,
    SurveySchema,
    responseIssues,
    surveyIssues,
    type Survey,
} from "./index";

describe("路径与码（照 Spec 手写）", () => {
    it("应用用的两个地址在写入口的 /feedback/v1/ 下（protocol 输入一节）", () => {
        expect(FEEDBACK_PATHS).toEqual({surveys: "/feedback/v1/surveys", responses: "/feedback/v1/responses"});
    });

    it("管理接口在 /api/feedback/v1/admin/ 下（site.feedback 输入一节）", () => {
        expect(FEEDBACK_API_PREFIX).toBe("/api/feedback/v1");
        expect(Object.values(FEEDBACK_ADMIN_PATHS).every((path) => path.startsWith("/admin/surveys"))).toBe(true);
    });

    it("应用的失败码（protocol 失败表）", () => {
        expect([...INGEST_FAILURE_CODES].sort()).toEqual(
            ["invalid_response", "payload_too_large", "rate_limited", "survey_closed", "survey_full", "survey_not_found", "unavailable"],
        );
    });

    it("管理接口的失败码（site.feedback 失败表）", () => {
        expect([...ADMIN_FAILURE_CODES].sort()).toEqual(
            ["forbidden", "forbidden_origin", "not_draft", "not_found", "not_published", "stale_revision", "too_many_published", "unauthenticated", "unavailable", "validation_failed"],
        );
    });
});

describe("错误体", () => {
    it("应用的：只有 invalid_response 带 field，可以为 null（protocol 输出 7、11）", () => {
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
