/**
 * 问卷与答卷的格式规则（docs/specs/feedback/protocol.md 的问卷格式、答卷与边界与兼容；草稿的宽度见 docs/specs/site/feedback.md
 * 输入一节）。四方共用同一份判断：反馈模块收草稿、发布、收答卷，应用收清单与组答卷，管理面板发布前在页面上校验，应用的作答对话框
 * 判漏答与字数。所以这里不导入 TypeBox：经 `./constants` 进两个前端的入口块（`constants.test.ts` 检查）。
 *
 * 判断是手写的、逐个字段的，而不是“先 TypeBox 再补跨字段的规则”：要一次给出全部出问题的点（管理面板的页头写“还有几处要改”、
 * 每个控件下写原因），三种口径对多余字段与必填的处理又不同。主入口的 schema（`./survey`、`./response`）描述同一种形状，给合同测试
 * 核对响应用；两边由 `contract.test.ts` 用同一批样本对齐。
 *
 * 字符数一律按 Unicode 码点（protocol 问卷格式表之后一段），不用 `String.length`（UTF-16 单元）。
 */

import {
    AUDIENCE_KEYS,
    AUDIENCE_LOCALES,
    AUDIENCE_OS,
    APP_VERSION_MAX_LENGTH,
    CHANNELS,
    CLOSES_WITHIN_DAYS,
    ENVIRONMENT_FORMS,
    ENVIRONMENT_OS,
    INTRO,
    MIN_INSTALL_DAYS,
    OPTION_LABEL,
    OPTIONS,
    PROMPT,
    QUESTION_ID,
    QUESTION_KINDS,
    QUESTIONS,
    RATING,
    RATING_LABEL,
    RESPONSE_ID,
    SURVEY_ID,
    SURVEY_MAX_BYTES,
    TEXT_BUDGET,
    TEXT_MAX_LENGTH,
    TITLE,
    UTC_SECOND_PATTERN,
} from "./limits";

export type QuestionKind = (typeof QUESTION_KINDS)[number];
export type AudienceOs = (typeof AUDIENCE_OS)[number];
export type AudienceLocale = (typeof AUDIENCE_LOCALES)[number];
export type Channel = (typeof CHANNELS)[number];
export type EnvironmentOs = (typeof ENVIRONMENT_OS)[number];
export type EnvironmentForm = (typeof ENVIRONMENT_FORMS)[number];

export interface ChoiceOption {
    readonly id: string;
    readonly label: string;
}

interface QuestionBase {
    readonly id: string;
    readonly prompt: string;
    readonly required: boolean;
}

export interface SingleQuestion extends QuestionBase {
    readonly kind: "single";
    readonly options: readonly ChoiceOption[];
}

export interface MultiQuestion extends QuestionBase {
    readonly kind: "multi";
    readonly options: readonly ChoiceOption[];
    readonly maxChoices: number;
}

export interface RatingQuestion extends QuestionBase {
    readonly kind: "rating";
    readonly lowLabel: string;
    readonly highLabel: string;
}

export interface TextQuestion extends QuestionBase {
    readonly kind: "text";
    readonly maxLength: number;
}

export type Question = SingleQuestion | MultiQuestion | RatingQuestion | TextQuestion;

export interface VersionRange {
    readonly min?: string;
    readonly max?: string;
}

/**
 * 邀请条件。三份列表在应用一侧可能带着它不认识的取值（新版服务端加的），所以类型是 `string`：认识与否在判断合不合适时处理
 * （已知条件里不认识的取值当作不匹配，protocol 边界与兼容）。
 */
export interface Audience {
    readonly appVersion?: VersionRange;
    readonly os?: readonly string[];
    readonly locale?: readonly string[];
    readonly channel?: readonly string[];
    readonly minInstallDays?: number;
}

/** 发布出去的问卷（protocol 问卷格式）。 */
export interface Survey {
    readonly id: string;
    readonly title: string;
    readonly intro: string;
    readonly closesAt: string;
    readonly audience: Audience;
    readonly questions: readonly Question[];
}

/**
 * 草稿的内容：问卷格式里除 `id` 之外的字段，截止时刻可以没有（site.feedback 输入一节）。管理接口的 `POST`、`PUT` 收它，
 * 字段都可以省，省了按空的算（`draftContent`）。
 */
export interface SurveyContent {
    readonly title: string;
    readonly intro: string;
    readonly closesAt: string | null;
    readonly audience: Audience;
    readonly questions: readonly Question[];
}

export type Answer = string | readonly string[] | number;

export interface Environment {
    readonly appVersion: string;
    readonly channel: Channel;
    readonly form: EnvironmentForm;
    readonly os: EnvironmentOs;
    readonly locale: AudienceLocale;
}

/** 答卷（protocol 答卷表）。 */
export interface SurveyResponse {
    readonly surveyId: string;
    readonly responseId: string;
    readonly answers: Readonly<Record<string, Answer>>;
    readonly environment?: Environment;
}

/**
 * 一处问题：点分路径（`questions.2.options.0.label`、`answers.q3`、`environment.os`；整份的问题路径为空串）与原因。
 * 原因给页面挑文案用，给服务端选失败码用；码与原因不是一一对应的。
 */
export interface Issue {
    readonly path: string;
    readonly reason: IssueReason;
}

export type IssueReason =
    /** 不是对象、数组、字符串、数字或布尔里该有的那一种。 */
    | "type"
    /** 必须有的键没有。 */
    | "missing"
    /** 多出不认识的键（服务端的口径；应用收清单时忽略）。 */
    | "unknown_field"
    /** 字符串含单独的代理码点。 */
    | "ill_formed"
    | "too_short"
    | "too_long"
    /** 写法不对（id、版本、时刻）。 */
    | "pattern"
    /** 数字或个数越界，或截止时刻不在允许的范围里。 */
    | "out_of_range"
    | "duplicate"
    /** 不是这一题的选项。 */
    | "not_option"
    /** 必答题没答。 */
    | "required"
    /** 答了问卷里没有的题。 */
    | "not_a_question"
    /** 文字题的 `maxLength` 加起来超过上限。 */
    | "text_budget"
    /** 紧凑写出超过 64 KiB。 */
    | "too_large"
    /** 文字里有不许的控制字符，或去掉首尾空白后是空的。 */
    | "bad_text"
    /** 应用不认识的题型（应用跳过整份问卷；服务端拒收）。 */
    | "unknown_kind"
    /** 应用不认识的邀请条件。 */
    | "unknown_audience";

/**
 * 三种口径（site.feedback 输入一节、输出 2；protocol 边界与兼容）：
 * - `draft`：管理接口收草稿。只查上界与写法、不重复、文字上限合计与大小；必填与下限不查（标题、题干、选项文字可以是空的，
 *   单选可以少于 2 个选项，题目可以是 0 道，可以没有截止时刻）。多余的键拒收。
 * - `publish`：发布。完整格式；截止时刻在发布时刻之后、至多 90 天；多余的键拒收。
 * - `client`：应用收清单。完整格式，但截止时刻只查写法（过没过期由应用按服务端时间另判）；多余的键忽略；不认识的题型与邀请条件
 *   给 `unknown_kind`、`unknown_audience`，已知条件里不认识的取值不算问题。
 */
export type SurveyMode = "draft" | "publish" | "client";

const UTC_SECOND = new RegExp(UTC_SECOND_PATTERN, "u");
const SURVEY_ID_RE = new RegExp(SURVEY_ID.pattern, "u");
const QUESTION_ID_RE = new RegExp(QUESTION_ID.pattern, "u");
const RESPONSE_ID_RE = new RegExp(RESPONSE_ID.pattern, "u");
const CORE_VERSION = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/u;
const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/u;
/** 文字答案里不许的控制字符：U+0000 到 U+001F 里除换行与制表之外的（protocol 题目表）。 */
const BAD_CONTROL = /[\u0000-\u0008\u000B-\u001F]/u;
const DAY_MS = 86_400_000;
const ENCODER = new TextEncoder();
/**
 * 落单的代理码点（没配对的高位或低位）：带 `u` 的正则按码点走，配对的两个代理合成一个码点，只有落单的才是 `Surrogate` 类。
 * 与 `String.prototype.isWellFormed` 等价；不用它是因为它是 ES2024，管理面板的浏览器基线（Vite 缺省目标）早于它。
 */
const LONE_SURROGATE = /\p{Surrogate}/u;

/** 字符串是不是合格的 Unicode：没有落单的代理码点（`String.prototype.isWellFormed` 的同义写法）。 */
export function isWellFormedText(value: string): boolean {
    return !LONE_SURROGATE.test(value);
}

/** 按码点数的长度（`[...value].length` 的不分配写法）。 */
export function codePointLength(value: string): number {
    let count = 0;
    for (const _ of value) count += 1;
    return count;
}

/** 紧凑的 UTF-8 JSON 的字节数（protocol 输出 10：应用按这种写法写，上限按它算）。 */
export function compactJsonBytes(value: unknown): number {
    return ENCODER.encode(JSON.stringify(value)).length;
}

/** `closesAt`、`serverTime` 的写法对，并且是真实存在的时刻（不收 2 月 30 日）。 */
export function isUtcSecond(value: string): boolean {
    if (!UTC_SECOND.test(value)) return false;
    const time = Date.parse(value);
    return Number.isFinite(time) && new Date(time).toISOString() === `${value.slice(0, 19)}.000Z`;
}

/**
 * 版本的前三段（protocol `audience.appVersion`）：去掉预发布与构建后缀再比，`0.19.0-canary.3` 当作 `0.19.0`。
 * 写法不对时为 null。
 */
export function coreVersion(value: string): readonly [number, number, number] | null {
    const core = value.split(/[-+]/u, 1)[0] ?? "";
    const match = CORE_VERSION.exec(core);
    if (match === null) return null;
    return [Number(match[1]), Number(match[2]), Number(match[3])];
}

/** 按三段数字比较；负数是 `a` 在前。 */
export function compareCoreVersions(a: readonly [number, number, number], b: readonly [number, number, number]): number {
    return a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
}

/**
 * 作答界面里选项排几列（第 2 轮定稿，w00053 t04 决定 10）：至少 4 个、每个都不超过 8 个字时两列，免得右边空一大片；否则一列。
 * 应用的作答对话框与管理面板的预览都用它，规则只有一份。
 */
export function choiceColumns(options: readonly ChoiceOption[]): 1 | 2 {
    return options.length >= 4 && options.every((option) => codePointLength(option.label) <= 8) ? 2 : 1;
}

/** 多选题干右端的提示：还没选时给上限，选了以后给“已选几个 / 上限”。界面按它挑文案。 */
export function multiHint(question: MultiQuestion, chosen: number): {readonly kind: "limit"; readonly max: number} | {readonly kind: "chosen"; readonly chosen: number; readonly max: number} {
    return chosen === 0 ? {kind: "limit", max: question.maxChoices} : {kind: "chosen", chosen, max: question.maxChoices};
}

/** 收集问题的小工具：路径拼接与“按口径判多余的键”。 */
class Collector {
    readonly issues: Issue[] = [];

    constructor(readonly mode: SurveyMode | "response") {}

    add(path: string, reason: IssueReason): void {
        this.issues.push({path, reason});
    }

    /** 服务端口径下多余的键各报一处；应用收清单时忽略。 */
    extraKeys(path: string, value: Record<string, unknown>, known: readonly string[]): void {
        if (this.mode === "client") return;
        for (const key of Object.keys(value)) if (!known.includes(key)) this.add(join(path, key), "unknown_field");
    }

    /** 字符串：类型、合格的 Unicode、按码点的长度。`min` 在草稿口径下不查。 */
    text(path: string, value: unknown, min: number, max: number): value is string {
        if (typeof value !== "string") {
            this.add(path, "type");
            return false;
        }
        if (!isWellFormedText(value)) {
            this.add(path, "ill_formed");
            return false;
        }
        const length = codePointLength(value);
        if (length > max) this.add(path, "too_long");
        else if (length < min && this.mode !== "draft") this.add(path, "too_short");
        return true;
    }

    integer(path: string, value: unknown, min: number, max: number): value is number {
        if (typeof value !== "number" || !Number.isInteger(value)) {
            this.add(path, "type");
            return false;
        }
        if (value < min || value > max) this.add(path, "out_of_range");
        return true;
    }
}

function join(path: string, key: string | number): string {
    return path === "" ? String(key) : `${path}.${key}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * 一份问卷的全部问题（三种口径见 `SurveyMode`）。`draft` 口径收的是草稿内容（没有 `id`，键都可以省）；另两种收带 `id` 的问卷。
 * `now` 只在 `publish` 口径下用（毫秒），判截止时刻的范围。返回空数组表示合格。
 */
export function surveyIssues(value: unknown, mode: SurveyMode, now?: number): Issue[] {
    const c = new Collector(mode);
    if (!isRecord(value)) {
        c.add("", "type");
        return c.issues;
    }
    const draft = mode === "draft";
    const known = draft ? ["title", "intro", "closesAt", "audience", "questions"] : ["id", "title", "intro", "closesAt", "audience", "questions"];
    c.extraKeys("", value, known);

    if (!draft) {
        if (!("id" in value)) c.add("id", "missing");
        else if (typeof value.id !== "string") c.add("id", "type");
        else if (!SURVEY_ID_RE.test(value.id)) c.add("id", "pattern");
    }
    for (const [key, limits] of [["title", TITLE], ["intro", INTRO]] as const) {
        if (key in value) c.text(key, value[key], limits.minLength, limits.maxLength);
        else if (!draft) c.add(key, "missing");
    }
    closesAtIssues(c, value, now);
    if ("audience" in value) audienceIssues(c, value.audience);
    else if (!draft) c.add("audience", "missing");
    if ("questions" in value) questionsIssues(c, value.questions);
    else if (!draft) c.add("questions", "missing");

    // 大小最后判，并且只在别的都合格时判：形状不对的值写不出有意义的大小。草稿没有 `id`，按最长的 `id` 算，
    // 发布时带真实的 `id` 再判一次（closesAt 从 null 变成时刻也会变长几个字节）。
    if (c.issues.length === 0) {
        const written = draft ? {id: "x".repeat(SURVEY_ID.maxLength), ...value} : value;
        if (compactJsonBytes(written) > SURVEY_MAX_BYTES) c.add("", "too_large");
    }
    return c.issues;
}

function closesAtIssues(c: Collector, value: Record<string, unknown>, now: number | undefined): void {
    if (!("closesAt" in value) || value.closesAt === null) {
        if (c.mode !== "draft") c.add("closesAt", "missing");
        return;
    }
    const closesAt = value.closesAt;
    if (typeof closesAt !== "string") {
        c.add("closesAt", "type");
        return;
    }
    if (!isUtcSecond(closesAt)) {
        c.add("closesAt", "pattern");
        return;
    }
    if (c.mode === "publish") {
        if (now === undefined) throw new TypeError("surveyIssues: publish mode needs now");
        const time = Date.parse(closesAt);
        if (time <= now || time > now + CLOSES_WITHIN_DAYS * DAY_MS) c.add("closesAt", "out_of_range");
    }
}

function audienceIssues(c: Collector, audience: unknown): void {
    if (!isRecord(audience)) {
        c.add("audience", "type");
        return;
    }
    for (const key of Object.keys(audience)) {
        if ((AUDIENCE_KEYS as readonly string[]).includes(key)) continue;
        // 不认识的条件：应用跳过整份问卷（不能当作“不筛”，否则会把问卷发给不该发的人）；服务端拒收。
        c.add(join("audience", key), c.mode === "client" ? "unknown_audience" : "unknown_field");
    }
    if ("appVersion" in audience) {
        const range = audience.appVersion;
        if (!isRecord(range)) c.add("audience.appVersion", "type");
        else {
            c.extraKeys("audience.appVersion", range, ["min", "max"]);
            for (const end of ["min", "max"] as const) {
                if (!(end in range)) continue;
                const version = range[end];
                if (typeof version !== "string") c.add(`audience.appVersion.${end}`, "type");
                else if (!CORE_VERSION.test(version)) c.add(`audience.appVersion.${end}`, "pattern");
            }
        }
    }
    for (const [key, allowed] of [["os", AUDIENCE_OS], ["locale", AUDIENCE_LOCALES], ["channel", CHANNELS]] as const) {
        if (key in audience) listIssues(c, `audience.${key}`, audience[key], allowed);
    }
    if ("minInstallDays" in audience) c.integer("audience.minInstallDays", audience.minInstallDays, MIN_INSTALL_DAYS.min, MIN_INSTALL_DAYS.max);
}

/** 邀请条件里的一份列表：非空、不重复；服务端口径下每一项都要在取值表里。 */
function listIssues(c: Collector, path: string, value: unknown, allowed: readonly string[]): void {
    if (!Array.isArray(value)) {
        c.add(path, "type");
        return;
    }
    if (value.length === 0) c.add(path, "too_short");
    const seen = new Set<string>();
    value.forEach((item, index) => {
        if (typeof item !== "string") c.add(join(path, index), "type");
        else if (seen.has(item)) c.add(join(path, index), "duplicate");
        else {
            seen.add(item);
            if (c.mode !== "client" && !allowed.includes(item)) c.add(join(path, index), "pattern");
        }
    });
}

function questionsIssues(c: Collector, questions: unknown): void {
    if (!Array.isArray(questions)) {
        c.add("questions", "type");
        return;
    }
    if (questions.length > QUESTIONS.max) c.add("questions", "out_of_range");
    else if (questions.length < QUESTIONS.min && c.mode !== "draft") c.add("questions", "out_of_range");
    const ids = new Set<string>();
    let budget = 0;
    questions.forEach((question, index) => {
        const path = join("questions", index);
        if (!isRecord(question)) {
            c.add(path, "type");
            return;
        }
        if (typeof question.id !== "string") c.add(join(path, "id"), question.id === undefined ? "missing" : "type");
        else if (!QUESTION_ID_RE.test(question.id)) c.add(join(path, "id"), "pattern");
        else if (ids.has(question.id)) c.add(join(path, "id"), "duplicate");
        else ids.add(question.id);
        if ("prompt" in question) c.text(join(path, "prompt"), question.prompt, PROMPT.minLength, PROMPT.maxLength);
        else c.add(join(path, "prompt"), "missing");
        if (typeof question.required !== "boolean") c.add(join(path, "required"), question.required === undefined ? "missing" : "type");

        const kind = question.kind;
        if (typeof kind !== "string") {
            c.add(join(path, "kind"), kind === undefined ? "missing" : "type");
            return;
        }
        if (!(QUESTION_KINDS as readonly string[]).includes(kind)) {
            c.add(join(path, "kind"), c.mode === "client" ? "unknown_kind" : "pattern");
            return;
        }
        const base = ["id", "kind", "prompt", "required"];
        if (kind === "single" || kind === "multi") {
            c.extraKeys(path, question, kind === "multi" ? [...base, "options", "maxChoices"] : [...base, "options"]);
            const count = optionsIssues(c, join(path, "options"), question.options);
            if (kind === "multi") {
                const max = c.mode === "draft" ? OPTIONS.max : Math.max(1, count);
                if ("maxChoices" in question) c.integer(join(path, "maxChoices"), question.maxChoices, 1, max);
                else c.add(join(path, "maxChoices"), "missing");
            }
        } else if (kind === "rating") {
            c.extraKeys(path, question, [...base, "lowLabel", "highLabel"]);
            for (const end of ["lowLabel", "highLabel"] as const) {
                if (end in question) c.text(join(path, end), question[end], RATING_LABEL.minLength, RATING_LABEL.maxLength);
                else c.add(join(path, end), "missing");
            }
        } else {
            c.extraKeys(path, question, [...base, "maxLength"]);
            if (!("maxLength" in question)) c.add(join(path, "maxLength"), "missing");
            else if (c.integer(join(path, "maxLength"), question.maxLength, TEXT_MAX_LENGTH.min, TEXT_MAX_LENGTH.max)) budget += question.maxLength;
        }
    });
    if (budget > TEXT_BUDGET) c.add("questions", "text_budget");
}

/** 一题的选项；回合格的选项个数（多选的 `maxChoices` 按它判上界）。 */
function optionsIssues(c: Collector, path: string, options: unknown): number {
    if (!Array.isArray(options)) {
        c.add(path, options === undefined ? "missing" : "type");
        return 0;
    }
    if (options.length > OPTIONS.max) c.add(path, "out_of_range");
    else if (options.length < OPTIONS.min && c.mode !== "draft") c.add(path, "out_of_range");
    const ids = new Set<string>();
    options.forEach((option, index) => {
        const at = join(path, index);
        if (!isRecord(option)) {
            c.add(at, "type");
            return;
        }
        c.extraKeys(at, option, ["id", "label"]);
        if (typeof option.id !== "string") c.add(join(at, "id"), option.id === undefined ? "missing" : "type");
        else if (!QUESTION_ID_RE.test(option.id)) c.add(join(at, "id"), "pattern");
        else if (ids.has(option.id)) c.add(join(at, "id"), "duplicate");
        else ids.add(option.id);
        if ("label" in option) c.text(join(at, "label"), option.label, OPTION_LABEL.minLength, OPTION_LABEL.maxLength);
        else c.add(join(at, "label"), "missing");
    });
    return options.length;
}

/**
 * 一题的答案合不合题型（protocol 题目表“答案的取值”）。作答对话框判字数与漏答、反馈模块判答卷，用的都是它。
 * `path` 是这个答案在答卷里的路径（`answers.<题 id>`）。
 */
export function answerIssues(question: Question, answer: unknown, path = `answers.${question.id}`): Issue[] {
    const c = new Collector("response");
    switch (question.kind) {
        case "single":
            if (typeof answer !== "string") c.add(path, "type");
            else if (!question.options.some((option) => option.id === answer)) c.add(path, "not_option");
            break;
        case "multi": {
            if (!Array.isArray(answer)) {
                c.add(path, "type");
                break;
            }
            if (answer.length < 1 || answer.length > question.maxChoices) c.add(path, "out_of_range");
            const seen = new Set<unknown>();
            answer.forEach((choice: unknown, index) => {
                if (typeof choice !== "string") c.add(join(path, index), "type");
                else if (seen.has(choice)) c.add(join(path, index), "duplicate");
                else if (!question.options.some((option) => option.id === choice)) c.add(join(path, index), "not_option");
                seen.add(choice);
            });
            break;
        }
        case "rating":
            c.integer(path, answer, RATING.min, RATING.max);
            break;
        case "text":
            if (!c.text(path, answer, 1, question.maxLength)) break;
            if (BAD_CONTROL.test(answer) || answer.trim() === "") c.add(path, "bad_text");
            break;
    }
    return c.issues;
}

/**
 * 答卷的两个编号的写法（protocol 输出 12：在查问卷之前判）。合格时回两个编号，否则回第一处问题。
 * 请求体不是对象时路径为空串（protocol 输出 7：`field` 为 null）。
 */
export function responseIdentity(body: unknown): {readonly surveyId: string; readonly responseId: string} | Issue {
    if (!isRecord(body)) return {path: "", reason: "type"};
    if (typeof body.surveyId !== "string") return {path: "surveyId", reason: body.surveyId === undefined ? "missing" : "type"};
    if (!SURVEY_ID_RE.test(body.surveyId)) return {path: "surveyId", reason: "pattern"};
    if (typeof body.responseId !== "string") return {path: "responseId", reason: body.responseId === undefined ? "missing" : "type"};
    if (!RESPONSE_ID_RE.test(body.responseId)) return {path: "responseId", reason: "pattern"};
    return {surveyId: body.surveyId, responseId: body.responseId};
}

/**
 * 对着一份问卷判整份答卷：多余的键、答了没有的题、必答没答、每题的取值、附上的环境（protocol 输出 7）。答卷一侧不放宽：
 * 服务端只收认识的字段（边界与兼容）。按答卷里的先后给出全部问题；反馈模块回第一处的路径作 `field`。
 */
export function responseIssues(survey: Survey, body: unknown): Issue[] {
    const identity = responseIdentity(body);
    if (!("surveyId" in identity)) return [identity];
    const record = body as Record<string, unknown>;
    const c = new Collector("response");
    c.extraKeys("", record, ["surveyId", "responseId", "answers", "environment"]);
    if (identity.surveyId !== survey.id) c.add("surveyId", "pattern");
    const answers = record.answers;
    if (!isRecord(answers)) c.add("answers", answers === undefined ? "missing" : "type");
    else {
        for (const key of Object.keys(answers)) {
            if (!survey.questions.some((question) => question.id === key)) c.add(join("answers", key), "not_a_question");
        }
        for (const question of survey.questions) {
            // 用 hasOwn 而不是 `in`：题 id 可以是 `constructor` 这类原型上的名字。
            if (!Object.hasOwn(answers, question.id)) {
                if (question.required) c.add(join("answers", question.id), "required");
                continue;
            }
            c.issues.push(...answerIssues(question, answers[question.id]));
        }
    }
    if ("environment" in record) environmentIssues(c, record.environment);
    return c.issues;
}

/** 附上的环境的问题（点分路径以 `path` 开头）：答卷、报告、反馈共用（protocol 答卷表的 `environment`）。 */
export function environmentProblems(environment: unknown, path: string): Issue[] {
    const c = new Collector("response");
    environmentIssues(c, environment, path);
    return c.issues;
}

function environmentIssues(c: Collector, environment: unknown, path = "environment"): void {
    if (!isRecord(environment)) {
        c.add(path, "type");
        return;
    }
    c.extraKeys(path, environment, ["appVersion", "channel", "form", "os", "locale"]);
    const version = environment.appVersion;
    if (typeof version !== "string") c.add(join(path, "appVersion"), version === undefined ? "missing" : "type");
    else if (version.length > APP_VERSION_MAX_LENGTH || !SEMVER.test(version)) c.add(join(path, "appVersion"), "pattern");
    for (const [key, allowed] of [["channel", CHANNELS], ["form", ENVIRONMENT_FORMS], ["os", ENVIRONMENT_OS], ["locale", AUDIENCE_LOCALES]] as const) {
        const item = environment[key];
        if (typeof item !== "string") c.add(join(path, key), item === undefined ? "missing" : "type");
        else if (!(allowed as readonly string[]).includes(item)) c.add(join(path, key), "pattern");
    }
}

/** 草稿内容按空的补齐省掉的键（`POST surveys` 可以不带请求体，site.feedback 接口表）。先过 `surveyIssues(value, "draft")`。 */
export function draftContent(value: Partial<SurveyContent>): SurveyContent {
    return {
        title: value.title ?? "",
        intro: value.intro ?? "",
        closesAt: value.closesAt ?? null,
        audience: value.audience ?? {},
        questions: value.questions ?? [],
    };
}
