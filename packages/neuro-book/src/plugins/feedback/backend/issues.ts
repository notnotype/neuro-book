/**
 * 问题报告的本机记录（docs/specs/feedback/issue-reports.md 输出 1 到 6、10、13、14、16 与“失败与恢复”）：工具 `report_issue` 调到的服务，
 * 窗口调的 `issuesContract` 的实现体。发送（`issue-sender.ts`）、询问（`inquiry.ts`）与设置的联动（`issue-setting.ts`）与本服务共用同一份
 * `RecordCell<IssuesState>`；它们各自的状态改动由它们自己经 `update` 写，本服务只管报告的记下、删除、过期，和设置联动要改的两处：待发改成
 * 不发送、同意时的格式版本。
 *
 * 每次改动经记录的 `update` 一次写完；工具的结果在写入完成之后才交回。脱敏发生在写入之前（它要读项目登记表，是异步的），
 * 会话限额、去重与修剪在 `update` 的回调里，所以几个进程共用这条记录时也按写入时的最新状态算。
 */

import {
    ISSUE_ERROR_CODE,
    ISSUE_EXPECTED,
    ISSUE_RECENT_ERROR_CODE,
    ISSUE_STEPS,
    ISSUE_TEXT_V2,
    issueDraftIssue,
} from "@notnotype/nb-site-feedback-contract/constants";
import type {RuntimeClock} from "@notnotype/nb-runtime/lifecycle";

import {ISSUE_EXPIRY_MS, ISSUE_FORMAT_VERSION, MAX_ISSUES, MAX_ISSUES_BYTES, MAX_ISSUES_PER_SESSION} from "../shared/issues";
import type {IssueCategory, IssueEnvironment, IssueList, IssueRecentError, IssueReport, IssuesState, IssueView} from "../shared/issues";
import type {RecordCell} from "./cell";
import type {RedactResult} from "./redact";
import {newResponseId} from "./sender";
import {UNCLASSIFIED_TOOL} from "./tool-kind";

/** `report_issue` 的失败码（issue-reports.md “失败与恢复”）。 */
export type IssueFailure = "invalid-report" | "session-limit" | "storage-failed";

export interface IssueRecordInput {
    readonly tool: string;
    readonly category: string;
    readonly issue: string;
    readonly errorCode?: string;
    readonly expected?: string;
    readonly steps?: string;
}

export interface IssueServiceOptions {
    readonly cell: RecordCell<IssuesState>;
    readonly clock: RuntimeClock;
    /** 取值在 [0, 1) 的随机数：报告编号。 */
    readonly random: () => number;
    /** 此刻的环境五项（输出 4）。 */
    readonly environment: () => IssueEnvironment;
    /** 脱敏准备（输出 5）：单次 `record` 只收集一次已知值，返回同步脱敏函数复用于本份报告的全部字段；`ok` 为假表示核对不过。 */
    readonly prepareRedactor: () => Promise<(text: string, maxCodePoints?: number) => RedactResult>;
    /** 工具字段归类（输出 3）。 */
    readonly toolKind: (tool: string) => string;
    /** 采集本会话近期至多 5 条失败工具记录（零参数、零正文）。不给时为空。 */
    readonly recentErrors?: (sessionId: string, now: number) => readonly IssueRecentError[];
    /** 发送设置；没问过为 null。 */
    readonly sendSetting: () => "auto" | "never" | null;
    readonly warn: (event: string, message: string, data?: Readonly<Record<string, unknown>>) => void;
    /** 报告列表变了（记下、删除、过期、状态变）：推事件、重排过期的计时。 */
    readonly changed: () => void;
    /** 新记下了一份（只在这时调，不含重复与超限）：排发送的随机延迟、让询问再判一次。 */
    readonly recorded: () => void;
}

/**
 * 丢掉记下满 7 天的待发报告（输出 13，没问过的期间也算）。没有要丢的时交回同一个对象。
 * 已发送、被拒、不发送的不过期：它们只占本机的位置，由输出 6 的修剪与用户的删除管。
 */
export function pruneExpired(state: IssuesState, now: number): IssuesState {
    const live = state.reports.filter((report) => report.status !== "pending" || now - report.at < ISSUE_EXPIRY_MS);
    return live.length === state.reports.length ? state : {...state, reports: live};
}

/**
 * 给新的一份腾地方（输出 6）：条数达到 `MAX_ISSUES` 或总编码体积超过 `MAX_ISSUES_BYTES` 时，
 * 先删最旧的已发送、不发送或被拒的那份，全是待发时删最旧的待发，保证整条记录始终远小于 1 MiB 存储与 RPC 上限。
 */
function makeRoom(reports: readonly IssueReport[], incoming: IssueReport): IssueReport[] {
    const kept = [...reports];
    const fits = (): boolean => kept.length < MAX_ISSUES && Buffer.byteLength(JSON.stringify([...kept, incoming]), "utf8") <= MAX_ISSUES_BYTES;
    while (kept.length > 0 && !fits()) {
        const settled = kept.findIndex((report) => report.status !== "pending");
        kept.splice(settled < 0 ? 0 : settled, 1);
    }
    return kept;
}

export function viewOf(report: IssueReport): IssueView {
    return {
        reportId: report.reportId,
        at: report.at,
        ...(report.format === undefined ? {} : {format: report.format}),
        tool: report.tool,
        ...(report.category === undefined ? {} : {category: report.category}),
        issue: report.issue,
        ...(report.errorCode === undefined ? {} : {errorCode: report.errorCode}),
        ...(report.expected === undefined ? {} : {expected: report.expected}),
        ...(report.steps === undefined ? {} : {steps: report.steps}),
        ...(report.recentErrors === undefined ? {} : {recentErrors: report.recentErrors}),
        environment: report.environment,
        profile: report.profile,
        status: report.status,
        redactionFailed: report.redactionFailed,
    };
}

type Recorded = "recorded" | "duplicate" | "session-limit";

/**
 * 记下的那一份里调用方看得到的字段（输出 17 的卡片展开内容）：已归类的工具字段、分类与脱敏后的文本字段；脱敏失败时简述是空串且不含可选原文。
 * 去重时是已有那一份的，不是这次的。
 */
export interface RecordedIssue {
    readonly tool: string;
    readonly category?: IssueCategory;
    readonly issue: string;
    readonly errorCode?: string;
    readonly expected?: string;
    readonly steps?: string;
    readonly recentErrors?: readonly IssueRecentError[];
}

function trimOptional(value: string | undefined): string | undefined {
    if (value === undefined) return undefined;
    const trimmed = value.trim();
    return trimmed === "" ? undefined : trimmed;
}

export class IssueService {
    readonly #options: IssueServiceOptions;

    constructor(options: IssueServiceOptions) {
        this.#options = options;
    }

    /**
     * 记下一份 `format: 2` 报告（输出 1、2、5、6）。返回前这份已经写进存储。
     * 脱敏覆盖 `issue`、`errorCode`、`expected`、`steps` 与每条 `recentErrors[].code`；任一字段脱敏失败整份标 `never`、不存原文、不发送。
     * 同一会话里脱敏后的简述与已有的一份相同时不另记、照样回成功；检查在会话限额之前，所以已满 10 份的会话重复报同一件事不算超限。
     */
    async record(sessionId: string, profile: string, input: IssueRecordInput): Promise<{ok: true; readonly recorded: RecordedIssue} | {ok: false; code: IssueFailure}> {
        const {cell, clock, random, warn} = this.#options;
        const tool = input.tool.trim();
        const category = input.category;
        const issue = input.issue.trim();
        const errorCode = trimOptional(input.errorCode);
        const expected = trimOptional(input.expected);
        const steps = trimOptional(input.steps);
        if (issueDraftIssue({tool, category, issue, errorCode: input.errorCode, expected: input.expected, steps: input.steps}) !== null) {
            return {ok: false, code: "invalid-report"};
        }
        const now = clock.now();
        const rawRecent = this.#options.recentErrors?.(sessionId, now) ?? [];

        // 单次记录只收集一次已知值，全量走单一脱敏出口：任一字段失败或收集异常整份标 `never`、不保存任何自由原文。
        const applyRedact = await this.#prepareRedactor();
        const redactedIssue = applyRedact === null ? {text: "", ok: false} : this.#redactField(applyRedact, issue, ISSUE_TEXT_V2.maxLength);
        const redactedErrorCode = errorCode === undefined ? null : (applyRedact === null ? {text: "", ok: false} : this.#redactField(applyRedact, errorCode, ISSUE_ERROR_CODE.maxLength));
        const redactedExpected = expected === undefined ? null : (applyRedact === null ? {text: "", ok: false} : this.#redactField(applyRedact, expected, ISSUE_EXPECTED.maxLength));
        const redactedSteps = steps === undefined ? null : (applyRedact === null ? {text: "", ok: false} : this.#redactField(applyRedact, steps, ISSUE_STEPS.maxLength));
        const redactedRecent: IssueRecentError[] = [];
        let recentFailed = applyRedact === null && rawRecent.length > 0;
        if (applyRedact !== null) {
            for (const item of rawRecent) {
                const codeResult = this.#redactField(applyRedact, item.code, ISSUE_RECENT_ERROR_CODE.maxLength);
                if (!codeResult.ok) {
                    recentFailed = true;
                    break;
                }
                const cleanCode = codeResult.text.trim();
                if (cleanCode !== "") redactedRecent.push({tool: item.tool, code: cleanCode, ageSec: item.ageSec});
            }
        }
        const redactionFailed =
            applyRedact === null
            || !redactedIssue.ok
            || (redactedErrorCode !== null && !redactedErrorCode.ok)
            || (redactedExpected !== null && !redactedExpected.ok)
            || (redactedSteps !== null && !redactedSteps.ok)
            || recentFailed;

        const reportId = newResponseId(random);
        const cleanErrorCode = redactionFailed ? undefined : trimOptional(redactedErrorCode?.text);
        const cleanExpected = redactionFailed ? undefined : trimOptional(redactedExpected?.text);
        const cleanSteps = redactionFailed ? undefined : trimOptional(redactedSteps?.text);
        const cleanRecent = redactionFailed || redactedRecent.length === 0 ? undefined : redactedRecent;

        const report: IssueReport = {
            reportId,
            at: now,
            sessionId,
            format: ISSUE_FORMAT_VERSION,
            tool: this.#kind(tool),
            category: category as IssueCategory,
            // 脱敏失败时不存原文，连脱敏后的文字也不存：它可能仍带着没认出的已知值。
            issue: redactionFailed ? "" : redactedIssue.text,
            ...(cleanErrorCode === undefined ? {} : {errorCode: cleanErrorCode}),
            ...(cleanExpected === undefined ? {} : {expected: cleanExpected}),
            ...(cleanSteps === undefined ? {} : {steps: cleanSteps}),
            ...(cleanRecent === undefined ? {} : {recentErrors: cleanRecent}),
            environment: this.#options.environment(),
            profile,
            status: redactionFailed || this.#options.sendSetting() === "never" ? "never" : "pending",
            redactionFailed,
            sentEver: false,
            attempt: false,
        };
        const written = await cell.update((state): {state: IssuesState; result: {outcome: Recorded; dropped: boolean; kept: IssueReport}} => {
            const live = pruneExpired(state, now);
            const dropped = live !== state;
            const mine = live.reports.filter((existing) => existing.sessionId === sessionId);
            const same = redactionFailed ? undefined : mine.find((existing) => !existing.redactionFailed && existing.issue === report.issue);
            if (same !== undefined) return {state: live, result: {outcome: "duplicate", dropped, kept: same}};
            if (mine.length >= MAX_ISSUES_PER_SESSION) return {state: live, result: {outcome: "session-limit", dropped, kept: report}};
            return {state: {...live, reports: [...makeRoom(live.reports, report), report]}, result: {outcome: "recorded", dropped, kept: report}};
        });
        if (!written.ok) {
            warn("feedback.issues-unwritable", "an issue report could not be stored", {step: "record", code: written.code, detail: written.detail});
            return {ok: false, code: "storage-failed"};
        }
        if (written.result.outcome === "recorded" || written.result.dropped) this.#options.changed();
        if (written.result.outcome === "recorded") this.#options.recorded();
        if (written.result.outcome === "session-limit") return {ok: false, code: "session-limit"};
        const kept = written.result.kept;
        return {
            ok: true,
            recorded: {
                tool: kept.tool,
                ...(kept.category === undefined ? {} : {category: kept.category}),
                issue: kept.issue,
                ...(kept.errorCode === undefined ? {} : {errorCode: kept.errorCode}),
                ...(kept.expected === undefined ? {} : {expected: kept.expected}),
                ...(kept.steps === undefined ? {} : {steps: kept.steps}),
                ...(kept.recentErrors === undefined ? {} : {recentErrors: kept.recentErrors}),
            },
        };
    }

    /** 全部报告，按记下的先后从新到旧（输出 7）。记录读不出时是空列表。 */
    async list(): Promise<IssueList> {
        const read = await this.#options.cell.read();
        if (!read.ok) {
            this.#options.warn("feedback.issues-unreadable", "the issue reports could not be read", {code: read.code, detail: read.detail});
            return {reports: []};
        }
        return {reports: pruneExpired(read.state, this.#options.clock.now()).reports.map(viewOf).reverse()};
    }

    /** 删一份；没有这一份时 `removed` 为假。 */
    async remove(reportId: string): Promise<{removed: boolean}> {
        const written = await this.#write("remove", (state, now) => {
            const live = pruneExpired(state, now);
            const reports = live.reports.filter((report) => report.reportId !== reportId);
            return {state: reports.length === live.reports.length ? live : {...live, reports}, count: live.reports.length - reports.length, dropped: live !== state};
        });
        return {removed: written > 0};
    }

    /** 全部清空，交回删掉了几份。 */
    async clear(): Promise<{removed: number}> {
        const removed = await this.#write("clear", (state, now) => {
            const live = pruneExpired(state, now);
            return {state: {...live, reports: []}, count: live.reports.length, dropped: live !== state};
        });
        return {removed};
    }

    /** 丢掉到期的待发报告（输出 13）：交给计时器在到点时调；每次读写也会顺带丢，这里把它写进记录。交回丢了几份。 */
    async expire(): Promise<number> {
        return this.#write("expire", (state, now) => {
            const live = pruneExpired(state, now);
            return {state: live, count: state.reports.length - live.reports.length, dropped: live !== state};
        });
    }

    /** 最早到期的待发报告到期的时刻；没有待发的为 null。插件据此用 `clock.schedule` 排下一次 `expire`。 */
    async nextExpiryAt(): Promise<number | null> {
        const read = await this.#options.cell.read();
        if (!read.ok) return null;
        const pending = read.state.reports.filter((report) => report.status === "pending").map((report) => report.at + ISSUE_EXPIRY_MS);
        return pending.length === 0 ? null : Math.min(...pending);
    }

    /** 发送设置改成不发送（输出 14）：待发的全部标“不发送”，交回改了几份。已发送、被拒的不动。 */
    async markNever(): Promise<number> {
        return this.#write("never", (state, now) => {
            const live = pruneExpired(state, now);
            const pending = live.reports.filter((report) => report.status === "pending").length;
            return {state: pending === 0 ? live : {...live, reports: live.reports.map((report) => (report.status === "pending" ? {...report, status: "never"} : report))}, count: pending, dropped: live !== state};
        });
    }

    /** 同意（输出 10）：记下此刻的报告格式版本；已经是它时不写。交回有没有记下（写失败为假，已是它为真）。 */
    async recordConsent(): Promise<boolean> {
        const written = await this.#options.cell.update((state) => ({state: state.consentFormat === ISSUE_FORMAT_VERSION ? state : {...state, consentFormat: ISSUE_FORMAT_VERSION}, result: null}));
        if (!written.ok) this.#options.warn("feedback.issues-unwritable", "the consent could not be recorded", {step: "consent", code: written.code, detail: written.detail});
        return written.ok;
    }

    /**
     * 报告格式升级（输出 16）：发送设置是自动发送、而同意时记下的版本低于应用现在的（没记过也算：记不清同意的是哪一版时保守地再问）时，
     * 清掉同意与上一次询问的时刻（回到没问过，询问按输出 9 的条件再问，不再等 14 天），交回 true；调用方随后清掉设置值。
     * 只在启动时调：别处调会赶在刚写下的同意落盘之前误清。
     */
    async revokeStaleConsent(): Promise<boolean> {
        if (this.#options.sendSetting() !== "auto") return false;
        const written = await this.#options.cell.update((state) => {
            const stale = state.consentFormat === null || state.consentFormat < ISSUE_FORMAT_VERSION;
            return {state: stale ? {...state, consentFormat: null, lastInquiryAt: null} : state, result: stale};
        });
        if (!written.ok) {
            this.#options.warn("feedback.issues-unwritable", "the consent could not be checked against the report format", {step: "format", code: written.code, detail: written.detail});
            return false;
        }
        return written.result;
    }

    /** 写一次，改了才通知；交回 `count`。写失败记诊断、算没改。 */
    async #write(step: string, change: (state: IssuesState, now: number) => {state: IssuesState; count: number; dropped: boolean}): Promise<number> {
        const written = await this.#options.cell.update((state) => {
            const next = change(state, this.#options.clock.now());
            return {state: next.state, result: {count: next.count, dropped: next.dropped}};
        });
        if (!written.ok) {
            this.#options.warn("feedback.issues-unwritable", "the issue reports could not be rewritten", {step, code: written.code, detail: written.detail});
            return 0;
        }
        if (written.result.count > 0 || written.result.dropped) this.#options.changed();
        return written.result.count;
    }

    /** 脱敏准备本身不应抛（读登记表）；抛了就按没脱敏成功算，不让一次异常丢掉整个调用。 */
    async #prepareRedactor(): Promise<((text: string, maxCodePoints?: number) => RedactResult) | null> {
        try {
            return await this.#options.prepareRedactor();
        } catch (error) {
            this.#options.warn("feedback.redaction-failed", "redaction threw; the report is kept as not sent", {error: error instanceof Error ? error.message : String(error)});
            return null;
        }
    }

    #redactField(apply: (text: string, maxCodePoints?: number) => RedactResult, text: string, maxCodePoints?: number): RedactResult {
        try {
            return apply(text, maxCodePoints);
        } catch (error) {
            this.#options.warn("feedback.redaction-failed", "redaction threw; the report is kept as not sent", {error: error instanceof Error ? error.message : String(error)});
            return {text: "", ok: false};
        }
    }

    #kind(tool: string): string {
        try {
            return this.#options.toolKind(tool);
        } catch (error) {
            this.#options.warn("feedback.tool-kind-failed", "the tool catalog could not be read; the tool is recorded as other", {error: error instanceof Error ? error.message : String(error)});
            return UNCLASSIFIED_TOOL;
        }
    }
}
