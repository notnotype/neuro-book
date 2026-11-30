/**
 * 出题页上不合规则的项写在哪、写什么（计划 3.4“发布”）：规则由合同包的 `surveyIssues` 判，这里把每处问题（点分路径与原因）
 * 归到页面上预留的一行（“格”），再挑那一行的文字。一格只写它的第一处问题；页头的“还有 n 处要改”数的是有问题的格，
 * 与页面上看得到的原因一样多。纯函数，`tests/surveys.test.ts` 覆盖。
 */

import {INTRO, MIN_INSTALL_DAYS, OPTION_LABEL, OPTIONS, PROMPT, QUESTIONS, RATING_LABEL, TEXT_BUDGET, TEXT_MAX_LENGTH, TITLE, CLOSES_WITHIN_DAYS} from "@notnotype/nb-site-feedback-contract/constants";
import type {Issue, SurveyContent} from "@notnotype/nb-site-feedback-contract/constants";
import type {TextParams, TextRef} from "@notnotype/nb-ui/text";

import {adminRef} from "../text-ref";
import type {AdminTextKey} from "../text-ref";

/**
 * 页面上预留的格：标题、说明、截止各一格，邀请条件一格（卡片底下），题目列表的表头一格（题数、文字题合计、整份太大），
 * 每道题的卡片底栏一格（`questions.<下标>`）。
 */
export type IssueSlot = "title" | "intro" | "closesAt" | "audience" | "questions" | `questions.${number}`;

const QUESTION_PATH = /^questions\.(\d+)(?:\.|$)/u;

export function slotOf(path: string): IssueSlot {
    if (path === "title" || path === "intro" || path === "closesAt") return path;
    if (path === "audience" || path.startsWith("audience.")) return "audience";
    const question = QUESTION_PATH.exec(path);
    if (question !== null) return `questions.${Number(question[1])}`;
    // 题目列表本身（题数、文字题合计）、整份的问题（太大）与别的路径（`id` 这类页面不让改的）都写在题目的表头。
    return "questions";
}

/** 每格的第一处问题，按问题出现的先后。 */
export function issueSlots(issues: readonly Issue[]): ReadonlyMap<IssueSlot, Issue> {
    const slots = new Map<IssueSlot, Issue>();
    for (const issue of issues) {
        const slot = slotOf(issue.path);
        if (!slots.has(slot)) slots.set(slot, issue);
    }
    return slots;
}

const ref = (key: AdminTextKey, params?: TextParams): TextRef => adminRef(key, params);

/**
 * 一处问题的说明。`content` 是被校验的草稿（题数、选项数要从它读）；`formatNumber` 把上限写成界面语言的数字（“6,000”）。
 * 认不出的组合写“这一项不合规则”：规则以后多了原因，页面照样有字可写。
 */
export function issueText(issue: Issue, content: Pick<SurveyContent, "questions">, formatNumber: (value: number) => string): TextRef {
    const {path, reason} = issue;
    const tooLong = (max: number): TextRef => ref("admin.surveys.issues.tooLong", {max: formatNumber(max)});
    if (reason === "ill_formed") return ref("admin.surveys.issues.illFormed");
    if (path === "title") return reason === "too_long" ? tooLong(TITLE.maxLength) : reason === "too_short" || reason === "missing" ? ref("admin.surveys.issues.titleMissing") : other();
    if (path === "intro") return reason === "too_long" ? tooLong(INTRO.maxLength) : other();
    if (path === "closesAt") {
        if (reason === "missing") return ref("admin.surveys.issues.closesAtMissing");
        if (reason === "out_of_range") return ref("admin.surveys.issues.closesAtRange", {days: CLOSES_WITHIN_DAYS});
        return ref("admin.surveys.issues.closesAtPattern");
    }
    if (path === "audience.appVersion.min" || path === "audience.appVersion.max") return reason === "pattern" || reason === "type" ? ref("admin.surveys.issues.version") : other();
    if (path === "audience.minInstallDays") {
        if (reason === "type") return ref("admin.surveys.issues.integer");
        return reason === "out_of_range" ? ref("admin.surveys.issues.installDays", {min: MIN_INSTALL_DAYS.min, max: MIN_INSTALL_DAYS.max}) : other();
    }
    if (path === "questions") {
        if (reason === "text_budget") return ref("admin.surveys.issues.textBudget", {max: formatNumber(TEXT_BUDGET)});
        if (reason === "out_of_range") return content.questions.length < QUESTIONS.min ? ref("admin.surveys.issues.noQuestions") : ref("admin.surveys.issues.tooManyQuestions", {max: QUESTIONS.max});
        return other();
    }
    if (path === "" && reason === "too_large") return ref("admin.surveys.issues.tooLarge");

    const question = /^questions\.(\d+)\.(.+)$/u.exec(path);
    if (question === null) return other();
    const field = question[2]!;
    if (field === "prompt") return reason === "too_long" ? tooLong(PROMPT.maxLength) : reason === "too_short" || reason === "missing" ? ref("admin.surveys.issues.promptMissing") : other();
    if (field === "options") return reason === "out_of_range" ? ref("admin.surveys.issues.options", {min: OPTIONS.min, max: OPTIONS.max}) : other();
    const option = /^options\.(\d+)\.label$/u.exec(field);
    if (option !== null) {
        const index = Number(option[1]) + 1;
        if (reason === "too_short" || reason === "missing") return ref("admin.surveys.issues.optionMissing", {index});
        return reason === "too_long" ? ref("admin.surveys.issues.optionTooLong", {index, max: OPTION_LABEL.maxLength}) : other();
    }
    if (field === "maxChoices") {
        if (reason === "type") return ref("admin.surveys.issues.integer");
        const target = content.questions[Number(question[1])];
        const options = target !== undefined && (target.kind === "single" || target.kind === "multi") ? target.options.length : OPTIONS.max;
        return ref("admin.surveys.issues.maxChoices", {max: Math.max(1, Math.min(options, OPTIONS.max))});
    }
    if (field === "lowLabel" || field === "highLabel") return reason === "too_long" ? ref("admin.surveys.issues.ratingLabel", {max: RATING_LABEL.maxLength}) : other();
    if (field === "maxLength") {
        if (reason === "type") return ref("admin.surveys.issues.integer");
        return ref("admin.surveys.issues.maxLength", {min: TEXT_MAX_LENGTH.min, max: formatNumber(TEXT_MAX_LENGTH.max)});
    }
    return other();
}

function other(): TextRef {
    return ref("admin.surveys.issues.other");
}
