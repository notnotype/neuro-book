/**
 * 问卷的 schema（docs/specs/feedback/protocol.md 的问卷格式）。规则的判断在 `./rules`（不带 TypeBox，四方共用）；这里描述同一种
 * 形状，给合同测试核对响应、给管理接口的响应 schema 拼装用。两边由 `contract.test.ts` 用同一批样本对齐。
 *
 * 两份：`SurveySchema` 是发布出去的问卷（完整格式，拒收多余的键）；`SurveyContentSchema` 是管理接口里的草稿内容（没有 `id`，
 * 只限上界：草稿可以存着空的标题、少于两个的选项，site.feedback 输入一节）。
 */

import {Type} from "typebox";
import type {Static, TSchema} from "typebox";

import {
    AUDIENCE_LOCALES,
    AUDIENCE_OS,
    CHANNELS,
    INTRO,
    MIN_INSTALL_DAYS,
    OPTION_LABEL,
    OPTIONS,
    PROMPT,
    QUESTION_ID,
    QUESTIONS,
    RATING_LABEL,
    SURVEY_ID,
    TEXT_MAX_LENGTH,
    TITLE,
    UTC_SECOND_PATTERN,
} from "./limits";
import {codePointPattern, literalUnion, nullable, strictObject} from "./schema";

export const SurveyId = Type.String({pattern: SURVEY_ID.pattern});
export const UtcSecond = Type.String({pattern: UTC_SECOND_PATTERN});
const Id = Type.String({pattern: QUESTION_ID.pattern});
const CoreVersion = Type.String({pattern: "^(0|[1-9]\\d*)\\.(0|[1-9]\\d*)\\.(0|[1-9]\\d*)$"});

function list<Item extends TSchema>(item: Item) {
    return Type.Array(item, {minItems: 1, uniqueItems: true});
}

export const AudienceSchema = strictObject({
    appVersion: Type.Optional(strictObject({min: Type.Optional(CoreVersion), max: Type.Optional(CoreVersion)})),
    os: Type.Optional(list(literalUnion(AUDIENCE_OS))),
    locale: Type.Optional(list(literalUnion(AUDIENCE_LOCALES))),
    channel: Type.Optional(list(literalUnion(CHANNELS))),
    minInstallDays: Type.Optional(Type.Integer({minimum: MIN_INSTALL_DAYS.min, maximum: MIN_INSTALL_DAYS.max})),
});

/** `lenient` 时只限上界（草稿）。 */
function questionSchema(lenient: boolean) {
    const text = (min: number, max: number) => Type.String({pattern: codePointPattern(lenient ? 0 : min, max)});
    const base = {id: Id, prompt: text(PROMPT.minLength, PROMPT.maxLength), required: Type.Boolean()};
    const options = Type.Array(strictObject({id: Id, label: text(OPTION_LABEL.minLength, OPTION_LABEL.maxLength)}), {
        minItems: lenient ? 0 : OPTIONS.min,
        maxItems: OPTIONS.max,
    });
    return Type.Union([
        strictObject({...base, kind: Type.Literal("single"), options}),
        strictObject({...base, kind: Type.Literal("multi"), options, maxChoices: Type.Integer({minimum: 1, maximum: OPTIONS.max})}),
        strictObject({
            ...base,
            kind: Type.Literal("rating"),
            lowLabel: text(RATING_LABEL.minLength, RATING_LABEL.maxLength),
            highLabel: text(RATING_LABEL.minLength, RATING_LABEL.maxLength),
        }),
        strictObject({...base, kind: Type.Literal("text"), maxLength: Type.Integer({minimum: TEXT_MAX_LENGTH.min, maximum: TEXT_MAX_LENGTH.max})}),
    ]);
}

export const QuestionSchema = questionSchema(false);

export const SurveySchema = strictObject({
    id: SurveyId,
    title: Type.String({pattern: codePointPattern(TITLE.minLength, TITLE.maxLength)}),
    intro: Type.String({pattern: codePointPattern(INTRO.minLength, INTRO.maxLength)}),
    closesAt: UtcSecond,
    audience: AudienceSchema,
    questions: Type.Array(QuestionSchema, {minItems: QUESTIONS.min, maxItems: QUESTIONS.max}),
});

export const SurveyContentSchema = strictObject({
    title: Type.String({pattern: codePointPattern(0, TITLE.maxLength)}),
    intro: Type.String({pattern: codePointPattern(0, INTRO.maxLength)}),
    closesAt: nullable(UtcSecond),
    audience: AudienceSchema,
    questions: Type.Array(questionSchema(true), {maxItems: QUESTIONS.max}),
});

export type SurveySchema = Static<typeof SurveySchema>;
export type SurveyContentSchema = Static<typeof SurveyContentSchema>;
