/**
 * 作答对话框的纯逻辑（docs/specs/feedback/surveys.md 输出 7、8）：作答中的草稿、哪道题算答了、拦下“下一步”的问题、要交出去的答案。
 * 格式规则一律取合同包的 `./constants`（服务端入口核对原文、反馈模块收答卷用的是同一份），这里只做界面要的折算。
 */

import {answerIssues, codePointLength} from "@notnotype/nb-site-feedback-contract/constants";
import type {Answer, Environment, Question} from "@notnotype/nb-site-feedback-contract/constants";

import {composeResponse} from "../shared/compose";
import type {StoredSurvey} from "../shared/contracts";

/**
 * 作答中的草稿，按题 id：单选是选项 id，多选是选项 id 的数组（按题里选项的先后），评分是 1 到 5，文字题是输入框里的原样文字。
 * 没动过的题没有这一项。
 */
export type Draft = Readonly<Record<string, Answer | undefined>>;

/**
 * 这一题要交出去的答案；没答为 undefined。多选一个都没选、文字去掉首尾空白后是空的都算没答：protocol 不收空的多选与全空白的文字，
 * 这样的题不出现在原文里（必答题则被拦下）。文字本身原样交出，不修剪。
 */
export function answerOf(question: Question, value: Answer | undefined): Answer | undefined {
    if (value === undefined) return undefined;
    if (question.kind === "multi") return typeof value === "object" && value.length > 0 ? value : undefined;
    if (question.kind === "text") return typeof value === "string" && value.trim() !== "" ? value : undefined;
    return value;
}

/**
 * 一道题拦下“下一步”的原因：必答没答、文字超出字数上限（按码点，`over` 是超出几个）、文字里有 protocol 不收的字符（控制字符、
 * 单独的代理码点）。没有问题为 null。
 */
export type QuestionProblem = {readonly kind: "required"} | {readonly kind: "too-long"; readonly over: number} | {readonly kind: "bad-text"};

export function problemOf(question: Question, value: Answer | undefined): QuestionProblem | null {
    const answer = answerOf(question, value);
    if (answer === undefined) return question.required ? {kind: "required"} : null;
    if (question.kind === "text" && typeof answer === "string") {
        const over = codePointLength(answer) - question.maxLength;
        if (over > 0) return {kind: "too-long", over};
    }
    // 界面上的单选、多选、评分只能给出合格的值；剩下会出问题的只有文字（控制字符、单独的代理码点）。
    return answerIssues(question, answer).length === 0 ? null : {kind: "bad-text"};
}

/** 答了几道题（状态行的“已答 n”）。 */
export function answeredCount(survey: Pick<StoredSurvey, "questions">, draft: Draft): number {
    return survey.questions.filter((question) => answerOf(question, draft[question.id]) !== undefined).length;
}

/**
 * 状态行的原因：先说必答题还差几道，没有漏答时说第一道有文字问题的题（题号从 1 起）。都没有为 null。漏答与文字问题同时有时只说漏答：
 * 漏答的题都已标出，文字题下面也已原地写明。
 */
export type BlockReason = {readonly kind: "missing"; readonly count: number} | {readonly kind: "too-long" | "bad-text"; readonly index: number};

export function blockReason(survey: Pick<StoredSurvey, "questions">, draft: Draft): BlockReason | null {
    const problems = survey.questions.map((question) => problemOf(question, draft[question.id]));
    const missing = problems.filter((problem) => problem?.kind === "required").length;
    if (missing > 0) return {kind: "missing", count: missing};
    const index = problems.findIndex((problem) => problem !== null);
    const problem = problems[index];
    if (problem === undefined || problem === null || problem.kind === "required") return null;
    return {kind: problem.kind, index: index + 1};
}

/** 对话框显示、并原样交给 `submit` 的原文（`shared/compose.ts`）：没答的题不出现，不勾环境时 `environment` 为 null。 */
export function rawBodyOf(survey: Pick<StoredSurvey, "id" | "questions">, draft: Draft, environment: Environment | null): string {
    const answers: Record<string, Answer | undefined> = {};
    for (const question of survey.questions) answers[question.id] = answerOf(question, draft[question.id]);
    return composeResponse({survey, answers, environment});
}
