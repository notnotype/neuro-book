/**
 * 包内测试用的样本：一份合格的草稿内容（四种题型各一道）、合格的答卷请求体。不含断言。
 */

import type {SurveyContent} from "@notnotype/nb-site-feedback-contract";

/** 测试的“此刻”：2026-12-01 00:00 UTC。 */
export const NOW = Date.parse("2026-12-01T00:00:00Z");
export const DAY = 86_400_000;

/** 到秒的 UTC 写法。 */
export function at(ms: number): string {
    return `${new Date(ms).toISOString().slice(0, 19)}Z`;
}

export function content(overrides: Partial<SurveyContent> = {}): SurveyContent {
    return {
        title: "冬季调查",
        intro: "",
        closesAt: at(NOW + 30 * DAY),
        audience: {},
        questions: [
            {id: "genre", kind: "single", prompt: "写什么？", required: true, options: [{id: "long", label: "长篇"}, {id: "short", label: "短篇"}]},
            {id: "features", kind: "multi", prompt: "用什么？", required: false, maxChoices: 2, options: [{id: "editor", label: "编辑"}, {id: "agent", label: "Agent"}, {id: "canon", label: "设定"}]},
            {id: "overall", kind: "rating", prompt: "怎么样？", required: true, lowLabel: "", highLabel: ""},
            {id: "wish", kind: "text", prompt: "说说看", required: false, maxLength: 100},
        ],
        ...overrides,
    };
}

let counter = 0;

/** 一个新的答卷编号（22 个字符）。 */
export function newResponseId(): string {
    counter += 1;
    return `r${String(counter).padStart(21, "0")}`;
}

export function answerBody(surveyId: string, responseId = newResponseId(), answers: Record<string, unknown> = {genre: "long", overall: 4}, environment?: Record<string, string>) {
    return {surveyId, responseId, answers, ...(environment === undefined ? {} : {environment})};
}
