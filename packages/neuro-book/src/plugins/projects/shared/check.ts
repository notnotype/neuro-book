/**
 * 作品检查的合同与结果文字（docs/specs/runtime/projects.md 输出 27 到 29）：贡献点 `projects.checks` 的声明与实现形状、问题的
 * 形状，以及把一次检查的结果换成工具结果文字的 `checkReport`。纯数据与纯函数，不碰 Node API。
 *
 * “一份实现”的边界：每项检查的判定与修复各只有一个函数（`CheckImplementation`），结果文字只有这里的 `checkReport`。
 * 应用在运行时由 `nbook.projects` 汇总全部贡献来跑，命令行在应用没有运行时直接导入两项内置检查来跑；两条入口的差别只在
 * “汇总哪些检查”，同一静止目录上内置检查的结果相同。
 */

import {Type} from "typebox";
import type {Static} from "typebox";

import type {ContributionPointDefinition} from "@notnotype/nb-runtime/plugins";

import type {SessionCalls} from "nbook/plugins/agent/shared/resources";

export const PROJECT_CHECKS_POINT = "projects.checks";

/** 声明里的名字与说明是给人看的一句话，不走文案键：检查的结果文字也是给 Agent 与命令行读的。 */
export const CheckDeclarationSchema = Type.Object({
    title: Type.String({minLength: 1}),
    description: Type.Optional(Type.String()),
}, {additionalProperties: false});
export type CheckDeclaration = Static<typeof CheckDeclarationSchema>;

export const checksPoint: ContributionPointDefinition<CheckDeclaration> = {id: PROJECT_CHECKS_POINT, implementation: "required", idPrefix: "plugin", schema: CheckDeclarationSchema};

export type CheckSeverity = "error" | "warning" | "info";

/** 一个问题。`path` 是作品内的相对路径（用 `/` 分段），作品本身的问题是空串；`fixable` 表示这一项的修复能不能修它。 */
export interface CheckIssue {
    readonly code: string;
    readonly path: string;
    readonly severity: CheckSeverity;
    readonly message: string;
    readonly fixable: boolean;
}

export type CheckEntryKind = "file" | "directory" | "other";

/** 检查看到的只读文件访问：路径相对作品根，用 `/` 分段；不存在或读不了给 `null`，不抛错。符号链接算 `other`，不跟随。 */
export interface CheckFiles {
    read(path: string): Promise<string | null>;
    list(directory: string): Promise<ReadonlyArray<{readonly name: string; readonly kind: CheckEntryKind}> | null>;
    stat(path: string): Promise<{readonly kind: CheckEntryKind} | null>;
}

/** 检查的输入：作品根目录的磁盘路径、已登记时的登记项（目录没有登记时为 null）与只读文件访问。 */
export interface CheckContext {
    readonly root: string;
    readonly project: {readonly id: string; readonly name: string} | null;
    readonly files: CheckFiles;
}

/**
 * 修复的输入：检查的输入另加按会话绑定的写入接口（写入的来源是调用它的会话）与把作品内相对路径换成它的地址的函数。修复的
 * 贡献者只用交进来的这一个，不自己去拿文件服务。
 */
export interface FixContext extends CheckContext {
    readonly write: SessionCalls;
    address(path: string): string;
}

export interface FixOutcome {
    /** 这一次修好的。 */
    readonly fixed: ReadonlyArray<CheckIssue>;
    /** 试了没成的（`message` 里写原因）；不可修的问题不用交，运行器自己列。 */
    readonly left: ReadonlyArray<CheckIssue>;
}

export interface CheckImplementation {
    /** 只读：按磁盘读，不改任何东西。 */
    run(context: CheckContext): Promise<ReadonlyArray<CheckIssue>>;
    /** 修这一项自己查出的、`fixable` 的问题；`issues` 是这一项的 `run` 刚给的全部问题。 */
    fix?(context: FixContext, issues: ReadonlyArray<CheckIssue>): Promise<FixOutcome>;
}

/** 一项检查的结果：跑了、没跑（原因）、没跑成（抛了错）。 */
export type CheckResult =
    | {readonly id: string; readonly title: string; readonly status: "done"; readonly issues: ReadonlyArray<CheckIssue>}
    | {readonly id: string; readonly title: string; readonly status: "skipped"; readonly reason: string}
    | {readonly id: string; readonly title: string; readonly status: "failed"; readonly reason: string};

/** 工具结果的 `details`：全部问题与每项检查的结果摘要。 */
export interface CheckDetails {
    readonly [key: string]: unknown;
    readonly issues: ReadonlyArray<CheckIssue>;
    readonly checks: ReadonlyArray<{readonly id: string; readonly title: string; readonly status: CheckResult["status"]; readonly count?: number; readonly reason?: string}>;
}

export interface CheckReport {
    /** 有 `error` 级问题、或有检查没跑成：工具状态为 `error`、码 `check-failed`（没跑成不等于没问题）。 */
    readonly failed: boolean;
    readonly text: string;
    readonly details: CheckDetails;
}

const SEVERITY_ORDER: ReadonlyArray<CheckSeverity> = ["error", "warning", "info"];
const SEVERITY_TEXT: Readonly<Record<CheckSeverity, string>> = {error: "错误", warning: "警告", info: "提示"};

/** 问题所在的写法：作品本身的问题没有路径。 */
export const placeText = (path: string): string => path === "" ? "（作品本身）" : path;

export function issueLine(issue: CheckIssue): string {
    return `- ${placeText(issue.path)}：${issue.message}（${issue.code}${issue.fixable ? "，可修" : ""}）`;
}

/** 问题先按严重度、再按路径与码排；同一输入总得到同一顺序（在线与离线的输出逐字相同靠它）。 */
export function sortedIssues(issues: ReadonlyArray<CheckIssue>): CheckIssue[] {
    return [...issues].sort((a, b) => SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity) || a.path.localeCompare(b.path) || a.code.localeCompare(b.code) || a.message.localeCompare(b.message));
}

/** 全部检查的结果换成工具结果文字与 `details`；在线的工具与命令行离线都经它，文字不会有两份。 */
export function checkReport(subject: string, results: ReadonlyArray<CheckResult>): CheckReport {
    const issues = sortedIssues(results.flatMap((result) => result.status === "done" ? result.issues : []));
    const failedChecks = results.filter((result) => result.status === "failed");
    const count = (severity: CheckSeverity): number => issues.filter((issue) => issue.severity === severity).length;
    const parts = [
        ...SEVERITY_ORDER.filter((severity) => count(severity) > 0).map((severity) => `${String(count(severity))} 项${SEVERITY_TEXT[severity]}`),
        ...(failedChecks.length > 0 ? [`${String(failedChecks.length)} 项检查没跑成`] : []),
    ];
    const summary = parts.length === 0 ? "没有发现问题" : parts.join("、");
    const lines = [`作品 ${subject} 的检查：${summary}。`];
    for (const severity of SEVERITY_ORDER) {
        const group = issues.filter((issue) => issue.severity === severity);
        if (group.length > 0) lines.push("", `${SEVERITY_TEXT[severity]}：`, ...group.map(issueLine));
    }
    const status = results.map((result) => {
        if (result.status === "done") return `${result.title}：已查，${result.issues.length === 0 ? "没有问题" : `${String(result.issues.length)} 项`}`;
        return `${result.title}：${result.status === "skipped" ? "跳过" : "没跑成"}（${result.reason}）`;
    });
    lines.push("", "检查项：", ...status.map((line) => `- ${line}`));
    if (issues.some((issue) => issue.fixable)) lines.push("", "标了“可修”的用 project_fix（命令行 nbook project check --fix）修。");
    return {
        failed: count("error") > 0 || failedChecks.length > 0,
        text: lines.join("\n"),
        details: {
            issues,
            checks: results.map((result) => ({id: result.id, title: result.title, status: result.status, ...(result.status === "done" ? {count: result.issues.length} : {reason: result.reason})})),
        },
    };
}

/** 修复的结果文字与 `details`（`fixed`、`left`；`issues` 是没修好的，命令行的 `issues` 字段取它）。 */
export function fixReport(subject: string, outcome: FixOutcome): {readonly text: string; readonly details: {readonly [key: string]: unknown; readonly fixed: ReadonlyArray<CheckIssue>; readonly left: ReadonlyArray<CheckIssue>; readonly issues: ReadonlyArray<CheckIssue>}} {
    const fixed = sortedIssues(outcome.fixed);
    const left = sortedIssues(outcome.left);
    const lines = [`作品 ${subject} 的修复：修好 ${String(fixed.length)} 项，剩下 ${String(left.length)} 项。`];
    if (fixed.length > 0) lines.push("", "修好的：", ...fixed.map(issueLine));
    if (left.length > 0) lines.push("", "剩下的：", ...left.map(issueLine));
    return {text: lines.join("\n"), details: {fixed, left, issues: left}};
}
