/**
 * 出题页的草稿模型（w00053 t04 计划 3.4“出题页”；问卷格式见 docs/specs/feedback/protocol.md）：题与选项的编号、增删与上下移、换题型、
 * 截止时刻在本地写法与协议写法之间的换算、邀请条件的读写。都是纯函数，草稿内容一律整份换新（不就地改），页面据此判断“改过了”。
 * `tests/surveys.test.ts` 覆盖。
 */

import {AUDIENCE_LOCALES, AUDIENCE_OS, CHANNELS, OPTIONS} from "@notnotype/nb-site-feedback-contract/constants";
import type {Audience, ChoiceOption, Question, QuestionKind, SurveyContent} from "@notnotype/nb-site-feedback-contract/constants";

/** 新加的文字题的字数上限。三道就到文字题合计的上限（6000），所以不取更大的数。 */
export const NEW_TEXT_MAX_LENGTH = 500;

/**
 * 题与选项的编号（计划 3.4“编号”）：题是 `q<n>`、选项是 `o<n>`，n 取这次编辑里见过的最大号加一。“见过”包括读出时草稿里有的
 * 与这一页发出过的号：删掉号最大的那道题再加一道，新题也不会拿回旧号。选项的号在整份草稿里不重复（换题型、搬选项都不会撞）。
 * 不认识写法的 id（别处建的草稿）不参与取号，也不会被改掉。
 */
export interface IdCounter {
    next(prefix: "q" | "o"): string;
}

const NUMBERED = /^([qo])([1-9][0-9]{0,8})$/u;

export function createIdCounter(content: Pick<SurveyContent, "questions">): IdCounter {
    const highest = {q: 0, o: 0};
    const see = (id: string): void => {
        const match = NUMBERED.exec(id);
        if (match === null) return;
        const prefix = match[1] as "q" | "o";
        highest[prefix] = Math.max(highest[prefix], Number(match[2]));
    };
    for (const question of content.questions) {
        see(question.id);
        if (question.kind === "single" || question.kind === "multi") for (const option of question.options) see(option.id);
    }
    return {
        next(prefix) {
            highest[prefix] += 1;
            return `${prefix}${highest[prefix]}`;
        },
    };
}

function blankOptions(ids: IdCounter, count: number): ChoiceOption[] {
    return Array.from({length: count}, () => ({id: ids.next("o"), label: ""}));
}

/** 新加的一题：单选、两个空选项、必答。 */
export function blankQuestion(ids: IdCounter): Question {
    return {id: ids.next("q"), kind: "single", prompt: "", required: true, options: blankOptions(ids, OPTIONS.min)};
}

/**
 * 换题型：题干、必答与 id 留着；单选与多选之间留着选项，多选的上限取选项数（至多选项数的上限）；换成选择题时没有选项的给两个空的；
 * 评分两端的说明空着；文字题的上限取 `NEW_TEXT_MAX_LENGTH`。
 */
export function changeKind(question: Question, kind: QuestionKind, ids: IdCounter): Question {
    if (question.kind === kind) return question;
    const base = {id: question.id, prompt: question.prompt, required: question.required};
    const options = question.kind === "single" || question.kind === "multi" ? question.options : blankOptions(ids, OPTIONS.min);
    switch (kind) {
        case "single":
            return {...base, kind, options};
        case "multi":
            return {...base, kind, options, maxChoices: Math.max(1, Math.min(options.length, OPTIONS.max))};
        case "rating":
            return {...base, kind, lowLabel: "", highLabel: ""};
        case "text":
            return {...base, kind, maxLength: NEW_TEXT_MAX_LENGTH};
    }
}

/** 把第 `index` 题往前（-1）或往后（1）挪一格；挪不动时原样返回。id 不变。 */
export function moveQuestion(questions: readonly Question[], index: number, delta: -1 | 1): readonly Question[] {
    const target = index + delta;
    if (index < 0 || index >= questions.length || target < 0 || target >= questions.length) return questions;
    const next = [...questions];
    [next[index], next[target]] = [next[target]!, next[index]!];
    return next;
}

export function replaceAt<Item>(items: readonly Item[], index: number, item: Item): readonly Item[] {
    return items.map((current, at) => (at === index ? item : current));
}

export function removeAt<Item>(items: readonly Item[], index: number): readonly Item[] {
    return items.filter((_, at) => at !== index);
}

/** 文字题的 `maxLength` 合计（页面上的“文字题上限合计”）。不是数的上限不计。 */
export function textBudget(questions: readonly Question[]): number {
    return questions.reduce((sum, question) => sum + (question.kind === "text" && Number.isFinite(question.maxLength) ? question.maxLength : 0), 0);
}

/**
 * 数字输入框里的字变成要存的数：整数照存（越界的也存，由格式规则报出来）；空的或不是整数时是 `NaN`，规则判为类型不对，
 * 草稿不发出去（出题页“不合规则的草稿不保存”）。
 */
export function integerOf(text: string): number {
    const trimmed = text.trim();
    return /^-?[0-9]{1,9}$/u.test(trimmed) ? Number(trimmed) : Number.NaN;
}

const pad = (value: number): string => String(value).padStart(2, "0");

/** 截止时刻（协议的到秒的 UTC）按浏览器的时区拆成日期 `YYYY-MM-DD` 与时刻 `HH:MM`（计划第 2 节）。 */
export function localParts(utc: string): {readonly day: string; readonly time: string} {
    const date = new Date(utc);
    return {day: `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`, time: `${pad(date.getHours())}:${pad(date.getMinutes())}`};
}

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/u;
const TIME = /^([01]?[0-9]|2[0-3]):([0-5][0-9])$/u;

/** “时:分”的写法对不对（24 小时制，小时可以只写一位）。 */
export function isLocalTime(time: string): boolean {
    return TIME.test(time.trim());
}

/** 本地的日期与时刻合成协议的写法（`2026-12-31T15:59:00Z`）。时刻的写法不对时是 `undefined`。 */
export function utcFromLocal(day: string, time: string): string | undefined {
    const dayMatch = DAY.exec(day);
    const timeMatch = TIME.exec(time.trim());
    if (dayMatch === null || timeMatch === null) return undefined;
    const date = new Date(Number(dayMatch[1]), Number(dayMatch[2]) - 1, Number(dayMatch[3]), Number(timeMatch[1]), Number(timeMatch[2]), 0, 0);
    return `${date.toISOString().slice(0, 19)}Z`;
}

/** 截止时刻按本地时区写到分钟，概览与确认框里用：`2026-12-31 23:59`。 */
export function localMinute(iso: string): string {
    const {day, time} = localParts(iso);
    return `${day} ${time}`;
}

/** 本地日期 `YYYY-MM-DD`。 */
export function localDay(iso: string): string {
    return localParts(iso).day;
}

/** 只选了日期、还没写时刻时用的时刻：那一天的最后一分钟。 */
export const DEFAULT_CLOSING_TIME = "23:59";

export type AudienceList = "os" | "locale" | "channel";

/** 三份列表各自的取值表，按协议的先后。 */
export const AUDIENCE_VALUES: Readonly<Record<AudienceList, readonly string[]>> = {os: AUDIENCE_OS, locale: AUDIENCE_LOCALES, channel: CHANNELS};

/**
 * 改邀请条件里的一项。列表空了、版本两端都空了、天数没填时去掉这个键：协议里没有的键就是“不限”，空列表反倒是不合规则的
 * （protocol `audience` 表）。列表按取值表的先后排，同样的选择存出同样的草稿。
 */
export function withAudience(audience: Audience, change: {readonly key: AudienceList; readonly values: readonly string[]} | {readonly key: "versionMin" | "versionMax"; readonly value: string} | {readonly key: "minInstallDays"; readonly value: number | undefined}): Audience {
    const next: {-readonly [Key in keyof Audience]: Audience[Key]} = {...audience};
    if ("values" in change) {
        const order = AUDIENCE_VALUES[change.key];
        const values = order.filter((value) => change.values.includes(value));
        // 读出来的草稿里可能有取值表以外的值（别处写的）：留在后面，不悄悄丢掉，由格式规则报出来。
        const unknown = change.values.filter((value) => !order.includes(value));
        if (values.length + unknown.length === 0) delete next[change.key];
        else next[change.key] = [...values, ...unknown];
    } else if (change.key === "minInstallDays") {
        if (change.value === undefined) delete next.minInstallDays;
        else next.minInstallDays = change.value;
    } else {
        const end = change.key === "versionMin" ? "min" : "max";
        const range = {...audience.appVersion, [end]: change.value.trim()};
        if (range[end] === "") delete range[end];
        if (range.min === undefined && range.max === undefined) delete next.appVersion;
        else next.appVersion = range;
    }
    return next;
}

/** 合成发布时要校验的问卷：草稿内容加上 `id`（`surveyIssues(…, "publish")` 收这个形状）。 */
export function surveyOf(id: string, content: SurveyContent): SurveyContent & {readonly id: string} {
    return {id, ...content};
}

/** 读出的草稿里只取内容那几项（详情里还有状态、份数等，`PUT` 不收）。 */
export function contentOf(detail: SurveyContent): SurveyContent {
    return {title: detail.title, intro: detail.intro, closesAt: detail.closesAt, audience: detail.audience, questions: detail.questions};
}

/**
 * 两份草稿内容是不是同一份：按 JSON 的值比，不看键的先后（服务端存回来的键序可以与页面发出的不同）。保存的回应丢了之后，
 * 拿服务端那一份与发出的比，判断是不是自己那次生效了（`save-queue.ts` 的文件头）。
 */
export function sameContent(a: SurveyContent, b: SurveyContent): boolean {
    return sameJson(contentOf(a), contentOf(b));
}

function sameJson(a: unknown, b: unknown): boolean {
    if (a === b) return true;
    if (Array.isArray(a) || Array.isArray(b)) {
        return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((item, index) => sameJson(item, b[index]));
    }
    if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
    const left = a as Readonly<Record<string, unknown>>;
    const right = b as Readonly<Record<string, unknown>>;
    const keys = Object.keys(left);
    return keys.length === Object.keys(right).length && keys.every((key) => Object.hasOwn(right, key) && sameJson(left[key], right[key]));
}
