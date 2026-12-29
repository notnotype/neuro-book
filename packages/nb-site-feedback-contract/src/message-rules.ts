/**
 * 报告与反馈的格式规则（docs/specs/feedback/protocol.md 的报告表、反馈表与输出 13 到 23；应用一侧的输入规则见
 * docs/specs/feedback/messages.md 与 issue-reports.md 的输入一节）。同 `./rules`，不导入 TypeBox，两端共用：官方站收件按
 * `issueBatchShape`、`issueReportIssues`、`messageIssues` 判；应用的服务端插件与反馈窗口按 `messageDraftIssue`、
 * `issueDraftIssue` 判草稿与简述。
 *
 * 控制字符只有应用一侧判，而且只判反馈：`messageDraftIssue` 拒绝标题与联系方式里的 U+0000 到 U+001F、U+007F，正文里除换行与制表
 * 之外的同一批（应用自己的输入规则，不是协议的）；`issueDraftIssue` 不判。收件端的三个函数只判长度与合格的 Unicode，协议没有这一条，
 * 所以发送方不是 NeuroBook 应用时，控制字符与 U+202E 之类会原样存进收件库；管理面板按纯文字显示它们。
 *
 * 长度一律按 Unicode 码点；所有字符串要是合格的 Unicode（protocol 问卷格式表之后一段）。
 */

import {
    FORMAT_VERSION,
    ISSUE_BATCH,
    ISSUE_BATCH_V2,
    ISSUE_CATEGORIES,
    ISSUE_ERROR_CODE,
    ISSUE_EXPECTED,
    ISSUE_FORMAT_VERSIONS,
    ISSUE_PROFILE,
    ISSUE_RECENT_ERRORS,
    ISSUE_RECENT_ERROR_AGE,
    ISSUE_RECENT_ERROR_CODE,
    ISSUE_STEPS,
    ISSUE_TEXT,
    ISSUE_TEXT_V2,
    ISSUE_TOOL,
    MESSAGE_BODY,
    MESSAGE_CATEGORIES,
    MESSAGE_CONTACT,
    MESSAGE_TITLE,
    RESPONSE_ID,
} from "./limits";
import {codePointLength, environmentProblems, isWellFormedText} from "./rules";
import type {Issue, IssueReason} from "./rules";

const ID_RE = new RegExp(RESPONSE_ID.pattern, "u");
const PROFILE_RE = new RegExp(ISSUE_PROFILE.pattern, "u");
/** 标题、联系方式、报告字段不许的控制字符：U+0000 到 U+001F、U+007F（应用的输入规则）。 */
const HEADER_CONTROL = /[\u0000-\u001F\u007F]/u;
/** 正文只许换行与制表（应用的输入规则）。 */
const BODY_CONTROL = /[\u0000-\u0008\u000B-\u001F\u007F]/u;

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

function join(path: string, key: string | number): string {
    return path === "" ? String(key) : `${path}.${key}`;
}

/** 一个文字字段：类型、合格的 Unicode、按码点的长度（原样算，不去空白）。 */
function textIssue(path: string, value: unknown, limit: {readonly minLength: number; readonly maxLength: number}): Issue | null {
    if (typeof value !== "string") return {path, reason: value === undefined ? "missing" : "type"};
    if (!isWellFormedText(value)) return {path, reason: "ill_formed"};
    const length = codePointLength(value);
    if (length > limit.maxLength) return {path, reason: "too_long"};
    if (length < limit.minLength) return {path, reason: "too_short"};
    return null;
}

function extraKeys(path: string, value: Record<string, unknown>, known: readonly string[]): Issue[] {
    return Object.keys(value).filter((key) => !known.includes(key)).map((key) => ({path: join(path, key), reason: "unknown_field" as IssueReason}));
}

function formatIssue(value: Record<string, unknown>): Issue | null {
    if (value.format === undefined) return {path: "format", reason: "missing"};
    if (value.format !== FORMAT_VERSION) return {path: "format", reason: typeof value.format === "number" ? "out_of_range" : "type"};
    return null;
}

function issueFormatIssue(value: Record<string, unknown>): Issue | null {
    if (value.format === undefined) return {path: "format", reason: "missing"};
    if (typeof value.format !== "number") return {path: "format", reason: "type"};
    if (!(ISSUE_FORMAT_VERSIONS as readonly number[]).includes(value.format)) return {path: "format", reason: "out_of_range"};
    return null;
}

/**
 * 报告整批的外壳（protocol 输出 14）：是对象、`format` 是认识的版本（1 或 2）、`reports` 是合格长度的数组（`format: 1` 为 1 到 16 项，
 * `format: 2` 为 1 到 6 项）、没有不认识的字段。合格回 null，否则回第一处问题；路径为空串表示请求体不是对象（`field` 为 null）。
 */
export function issueBatchShape(body: unknown): Issue | null {
    if (!isRecord(body)) return {path: "", reason: "type"};
    const format = issueFormatIssue(body);
    if (format !== null) return format;
    const reports = body.reports;
    if (!Array.isArray(reports)) return {path: "reports", reason: reports === undefined ? "missing" : "type"};
    const batch = body.format === 2 ? ISSUE_BATCH_V2 : ISSUE_BATCH;
    if (reports.length < batch.min || reports.length > batch.max) return {path: "reports", reason: "out_of_range"};
    return extraKeys("", body, ["format", "reports"])[0] ?? null;
}

function recentErrorIssues(value: unknown, path: string): Issue[] {
    if (!Array.isArray(value)) return [{path, reason: "type"}];
    if (value.length < ISSUE_RECENT_ERRORS.min || value.length > ISSUE_RECENT_ERRORS.max) return [{path, reason: "out_of_range"}];
    const issues: Issue[] = [];
    for (let index = 0; index < value.length; index += 1) {
        const item = value[index];
        const itemPath = join(path, index);
        if (!isRecord(item)) {
            issues.push({path: itemPath, reason: "type"});
            continue;
        }
        issues.push(...extraKeys(itemPath, item, ["tool", "code", "ageSec"]));
        const toolProblem = textIssue(join(itemPath, "tool"), item.tool, ISSUE_TOOL);
        if (toolProblem !== null) issues.push(toolProblem);
        const codeProblem = textIssue(join(itemPath, "code"), item.code, ISSUE_RECENT_ERROR_CODE);
        if (codeProblem !== null) issues.push(codeProblem);
        const age = item.ageSec;
        if (age === undefined) issues.push({path: join(itemPath, "ageSec"), reason: "missing"});
        else if (typeof age !== "number" || !Number.isInteger(age)) issues.push({path: join(itemPath, "ageSec"), reason: "type"});
        else if (age < ISSUE_RECENT_ERROR_AGE.min || age > ISSUE_RECENT_ERROR_AGE.max) issues.push({path: join(itemPath, "ageSec"), reason: "out_of_range"});
    }
    return issues;
}

const REPORT_V1_KEYS = ["reportId", "tool", "issue", "profile", "environment"] as const;
const REPORT_V2_KEYS = ["reportId", "tool", "issue", "category", "errorCode", "expected", "steps", "recentErrors", "profile", "environment"] as const;

/**
 * 一份报告的全部问题（protocol 报告表）；路径以 `path` 开头，整批里的第 n 份传 `reports.n`。
 * `format` 缺省为 `1`，保持老版本规则完全不变；`format: 2` 放宽 `issue` 到 2000 码点并校验结构化诊断字段。
 */
export function issueReportIssues(report: unknown, path = "", format: 1 | 2 = 1): Issue[] {
    if (!isRecord(report)) return [{path, reason: "type"}];
    const knownKeys = format === 2 ? REPORT_V2_KEYS : REPORT_V1_KEYS;
    const issues: Issue[] = [...extraKeys(path, report, knownKeys)];
    const id = report.reportId;
    if (typeof id !== "string") issues.push({path: join(path, "reportId"), reason: id === undefined ? "missing" : "type"});
    else if (!ID_RE.test(id)) issues.push({path: join(path, "reportId"), reason: "pattern"});
    const toolProblem = textIssue(join(path, "tool"), report.tool, ISSUE_TOOL);
    if (toolProblem !== null) issues.push(toolProblem);
    const issueProblem = textIssue(join(path, "issue"), report.issue, format === 2 ? ISSUE_TEXT_V2 : ISSUE_TEXT);
    if (issueProblem !== null) issues.push(issueProblem);
    if (format === 2) {
        const category = report.category;
        if (typeof category !== "string") issues.push({path: join(path, "category"), reason: category === undefined ? "missing" : "type"});
        else if (!(ISSUE_CATEGORIES as readonly string[]).includes(category)) issues.push({path: join(path, "category"), reason: "pattern"});
        for (const [key, limit] of [["errorCode", ISSUE_ERROR_CODE], ["expected", ISSUE_EXPECTED], ["steps", ISSUE_STEPS]] as const) {
            if (report[key] !== undefined) {
                const problem = textIssue(join(path, key), report[key], limit);
                if (problem !== null) issues.push(problem);
            }
        }
        if (report.recentErrors !== undefined) issues.push(...recentErrorIssues(report.recentErrors, join(path, "recentErrors")));
    }
    const profile = report.profile;
    if (typeof profile !== "string") issues.push({path: join(path, "profile"), reason: profile === undefined ? "missing" : "type"});
    else if (!PROFILE_RE.test(profile)) issues.push({path: join(path, "profile"), reason: "pattern"});
    if (report.environment === undefined) issues.push({path: join(path, "environment"), reason: "missing"});
    else issues.push(...environmentProblems(report.environment, join(path, "environment")));
    return issues;
}

/** 一份反馈的全部问题（protocol 反馈表与输出 17）：整份是对象、`format`、各字段；路径为空串表示请求体不是对象。 */
export function messageIssues(body: unknown): Issue[] {
    if (!isRecord(body)) return [{path: "", reason: "type"}];
    const issues: Issue[] = [];
    const format = formatIssue(body);
    if (format !== null) return [format];
    issues.push(...extraKeys("", body, ["format", "messageId", "category", "title", "body", "contact", "environment"]));
    const id = body.messageId;
    if (typeof id !== "string") issues.push({path: "messageId", reason: id === undefined ? "missing" : "type"});
    else if (!ID_RE.test(id)) issues.push({path: "messageId", reason: "pattern"});
    const category = body.category;
    if (typeof category !== "string") issues.push({path: "category", reason: category === undefined ? "missing" : "type"});
    else if (!(MESSAGE_CATEGORIES as readonly string[]).includes(category)) issues.push({path: "category", reason: "pattern"});
    for (const [key, limit] of [["title", MESSAGE_TITLE], ["body", MESSAGE_BODY]] as const) {
        const problem = textIssue(key, body[key], limit);
        if (problem !== null) issues.push(problem);
    }
    if (body.contact !== undefined) {
        const problem = textIssue("contact", body.contact, MESSAGE_CONTACT);
        if (problem !== null) issues.push(problem);
    }
    if (body.environment !== undefined) issues.push(...environmentProblems(body.environment, "environment"));
    return issues;
}

/** 草稿里三个会被校验的字段（messages.md 输入一节）。 */
export type DraftField = "title" | "body" | "contact";

/**
 * 应用一侧判一份草稿（messages.md 输入一节）：码点数按去掉首尾空白后算；标题与联系方式不含控制字符，正文的控制字符只许换行与
 * 制表。联系方式可以是空（不留）。返回第一处问题，没有回 null。窗口、服务端插件、`feedback_draft` 共用这一份。
 */
export function messageDraftIssue(draft: {readonly title: string; readonly body: string; readonly contact: string}): {readonly field: DraftField; readonly reason: IssueReason | "required" | "control"} | null {
    const checks: readonly [DraftField, string, {readonly minLength: number; readonly maxLength: number}, RegExp, boolean][] = [
        ["title", draft.title, MESSAGE_TITLE, HEADER_CONTROL, true],
        ["body", draft.body, MESSAGE_BODY, BODY_CONTROL, true],
        ["contact", draft.contact, MESSAGE_CONTACT, HEADER_CONTROL, false],
    ];
    for (const [field, raw, limit, control, required] of checks) {
        if (!isWellFormedText(raw)) return {field, reason: "ill_formed"};
        const text = raw.trim();
        const length = codePointLength(text);
        if (length === 0) {
            if (required) return {field, reason: "required"};
            continue;
        }
        if (length > limit.maxLength) return {field, reason: "too_long"};
        if (control.test(text)) return {field, reason: "control"};
    }
    return null;
}

export type IssueDraftProblem =
    | "invalid-tool"
    | "invalid-category"
    | "invalid-issue"
    | "invalid-error-code"
    | "invalid-expected"
    | "invalid-steps";

/**
 * 应用一侧判 `format: 2` 报告的文字与分类字段（issue-reports.md 输入一节）：
 * - 必填：`tool`（去掉首尾空白后 1 到 64 个码点）、`category`（9 项分类之一）、`issue`（1 到 2000 个码点）；
 * - 可选：`errorCode`（至多 64）、`expected`（至多 500）、`steps`（至多 800），给了空白串按省略算，仍须是合格 Unicode。
 */
export function issueDraftIssue(report: {
    readonly tool: string;
    readonly category: string;
    readonly issue: string;
    readonly errorCode?: string;
    readonly expected?: string;
    readonly steps?: string;
}): IssueDraftProblem | null {
    const toolLength = codePointLength(report.tool.trim());
    if (!isWellFormedText(report.tool) || toolLength < ISSUE_TOOL.minLength || toolLength > ISSUE_TOOL.maxLength) return "invalid-tool";
    if (!(ISSUE_CATEGORIES as readonly string[]).includes(report.category)) return "invalid-category";
    const issue = report.issue.trim();
    const length = codePointLength(issue);
    if (!isWellFormedText(report.issue) || length < ISSUE_TEXT_V2.minLength || length > ISSUE_TEXT_V2.maxLength) return "invalid-issue";
    const optionalChecks: readonly [string | undefined, number, IssueDraftProblem][] = [
        [report.errorCode, ISSUE_ERROR_CODE.maxLength, "invalid-error-code"],
        [report.expected, ISSUE_EXPECTED.maxLength, "invalid-expected"],
        [report.steps, ISSUE_STEPS.maxLength, "invalid-steps"],
    ];
    for (const [raw, maxLength, problem] of optionalChecks) {
        if (raw === undefined) continue;
        if (!isWellFormedText(raw)) return problem;
        const trimmed = raw.trim();
        if (trimmed.length > 0 && codePointLength(trimmed) > maxLength) return problem;
    }
    return null;
}
