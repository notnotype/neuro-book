/**
 * 问题报告的发送（issue-reports.md 输出 12、13、状态与转换、失败与恢复）。结构照 `message-sender.ts`：每一批先在一次 `update` 里把
 * 这几份写成 `attempt`，再发请求，有结果之后在下一次 `update` 里结算；同一时刻至多一批在途；`update` 的回调里不发网络请求。
 * 与反馈、答卷的差别：
 * - 发的是一批（至多 16 份），回应逐份给结果；队列是整条记录的，所以退避与限流都按整个队列算，不按某一份。
 * - 什么时候发由“随机延迟”定（输出 12）：记下一份、设置改成自动发送、服务端插件启动、前提从不成立变成成立这四个时刻各排一次
 *   0 到 60 秒的随机延迟，醒来之后把全部待发的按批发完；已经排着更早的醒来时不改排，免得连续记下把发送一直往后推。
 * - 醒来之后实际发的时刻取三者里最晚的：随机时刻、记录里的 `nextRetryAt`（限流与额度用完给的最早下一次时刻，重启后照样等到那时）、
 *   本次运行里的退避（连不上、超时、不认识的回应；从 1 分钟起加倍，重启后从头算）。限流与额度用完（`deferred`、429、`storage_full`）
 *   只写 `nextRetryAt`，不计入退避的次数：它们是收件端明确告诉了什么时候再来。
 * - 整批被 `invalid_batch`（`field` 不是 `format`）或 413 拒收时，这一批的每份标 `solo`（落进记录），之后每批一份，好找出是哪一份的问题；
 *   单发仍被拒的标被拒。批只有一份时它本来就是单发，直接标被拒，不再多发一次同样的请求。
 *
 * `sentEver` 与 `attempt` 的改法同反馈：已知的建立连接之前的失败只清 `attempt`；拿到任何回应、超时、读一半断开都写 `sentEver` 并清 `attempt`；
 * 停止时中止的不改（下一次启动时 `start` 把残留的 `attempt` 记成发出过）。结算只改仍带着 `attempt` 的报告：在途时被用户删除的不会被写回；
 * 在途时设置改成了不发送（状态已是“不发送”）而收件端回了记入的，按实情改成已发送。
 */

import {FEEDBACK_PATHS, ISSUE_BATCH, ISSUE_BATCH_V2, ISSUE_RESULT_STATUSES} from "@notnotype/nb-site-feedback-contract";
import type {RuntimeClock} from "@notnotype/nb-runtime/lifecycle";

import {errorText} from "nbook/backend/egress";

import {ISSUE_EXPIRY_MS} from "../shared/issues";
import type {IssueReport, IssuesState} from "../shared/issues";
import type {RecordCell} from "./cell";
import {parseJson} from "./request";
import type {RequestOptions} from "./request";
import {BackoffTable, clampRetryAfterMs, RETRY_AFTER_RANGE, WakeTimer} from "./retry";
import {CODE_STATUS, postBody} from "./sender";
import type {PostResult} from "./sender";

/** 记下之后到发出的随机延迟的上限（输出 12：0 到 60 秒）。 */
export const SEND_DELAY_SPAN_MS = 60_000;
/** 当前版本（`format: 2`）一批至多几份（protocol 输出 13、23 的外壳）。 */
export const BATCH_MAX = ISSUE_BATCH_V2.max;
/** 升级前留在本机的 `format: 1` 报告一批至多几份。 */
export const BATCH_MAX_V1 = ISSUE_BATCH.max;
/** `storage_full` 没带 `Retry-After` 时等多久（协议规定它带 3600 秒；缺了按这个，不去猜更短）。 */
const STORAGE_FULL_FALLBACK_MS = 3_600_000;
/** 整个发送队列在退避表里的键：退避按整队算。 */
const QUEUE_KEY = "issues";

type ResultStatus = (typeof ISSUE_RESULT_STATUSES)[number];

/**
 * 一批的结果（按 protocol 的报告回应与失败表归类，状态码与 `code` 都对得上才算明确）：
 * - `results`：200 且逐份的结果与请求一一对应；`retryAfterMs` 是回应体 `retryAfter`（秒，夹紧之后）；
 * - `throttled`：整批 429 或 503 `storage_full`，等 `Retry-After` 头给的时间，不计入退避；
 * - `split`：整批 400 `invalid_batch`（`field` 不是 `format`）或 413；
 * - `unclear`：其余（`field` 是 `format` 的 `invalid_batch`：收件端还不认识这个版本；`unavailable`、5xx、不认识的回应、对不上的 `results`、
 *   超时、读一半断开等）；`not-sent`、`aborted` 同答卷。
 */
export type IssuePostResult =
    | {readonly kind: "results"; readonly results: ReadonlyMap<string, {readonly status: ResultStatus; readonly field: string | null}>; readonly retryAfterMs: number | null}
    | {readonly kind: "throttled"; readonly status: number; readonly retryAfterMs: number; readonly detail: string}
    | {readonly kind: "split"; readonly detail: string}
    | Extract<PostResult, {readonly kind: "unclear" | "not-sent" | "aborted"}>;

const unclear = (status: number | null, detail: string): IssuePostResult => ({kind: "unclear", status, retryAfterMs: null, detail});

/** `ids` 是这一批请求里的报告编号，按请求的先后。 */
export function classifyIssueResponse(status: number, text: string, retryAfter: () => number | null, ids: readonly string[]): IssuePostResult {
    const body = parseJson(text);
    const record = typeof body === "object" && body !== null && !Array.isArray(body) ? (body as Record<string, unknown>) : null;
    if (status === 200) {
        const results = record?.results;
        if (!Array.isArray(results) || results.length !== ids.length) return unclear(status, "a success status without one result per report");
        const byId = new Map<string, {readonly status: ResultStatus; readonly field: string | null}>();
        for (const [index, entry] of results.entries()) {
            const item = typeof entry === "object" && entry !== null ? (entry as Record<string, unknown>) : null;
            const resultStatus = ISSUE_RESULT_STATUSES.find((known) => known === item?.status);
            if (item === null || item.reportId !== ids[index] || resultStatus === undefined) return unclear(status, "the results do not match the reports that were sent");
            byId.set(ids[index]!, {status: resultStatus, field: typeof item.field === "string" ? item.field : null});
        }
        const seconds = record?.retryAfter;
        return {kind: "results", results: byId, retryAfterMs: typeof seconds === "number" && Number.isInteger(seconds) && seconds >= 1 ? clampRetryAfterMs(seconds * 1000) : null};
    }
    const code = typeof record?.code === "string" && Object.hasOwn(CODE_STATUS, record.code) ? (record.code as keyof typeof CODE_STATUS) : null;
    if (code === null || CODE_STATUS[code] !== status) {
        return unclear(status, code === null ? `status ${String(status)} without a known code` : `code ${code} came with status ${String(status)}`);
    }
    switch (code) {
        case "rate_limited": {
            const wait = retryAfter();
            return wait === null ? unclear(status, "rate limited without a Retry-After") : {kind: "throttled", status, retryAfterMs: wait, detail: code};
        }
        case "storage_full":
            return {kind: "throttled", status, retryAfterMs: retryAfter() ?? STORAGE_FULL_FALLBACK_MS, detail: code};
        case "invalid_batch":
            // `field` 是 `format`：收件端还不认识这个版本，拆开发也没用，整批留着等它升级。
            return record?.field === "format" ? unclear(status, "the receiving end does not know this format version yet") : {kind: "split", detail: code};
        case "payload_too_large":
            return {kind: "split", detail: code};
        default:
            return unclear(status, `code ${code}`);
    }
}

/** 发一批报告：`POST /feedback/v1/issues`。 */
export function postIssues(origin: string, body: string, ids: readonly string[], options: RequestOptions): Promise<IssuePostResult> {
    return postBody(FEEDBACK_PATHS.issues, origin, body, options, (status, text, retryAfter) => classifyIssueResponse(status, text, retryAfter, ids));
}

/** 启动时：上一次运行没清掉的 `attempt` 说明那次尝试在途中退出了，请求可能已经到了服务端，按发出过算。 */
export function settleInterruptedIssues(state: IssuesState): IssuesState {
    if (!state.reports.some((report) => report.attempt)) return state;
    return {...state, reports: state.reports.map((report) => (report.attempt ? {...report, attempt: false, sentEver: true} : report))};
}

/** 判断一份本机报告属于 `format: 1` 还是 `format: 2`（升级前留在本机的老记录缺 `format` 与 `category`，按 1 发）。 */
function formatOf(report: IssueReport): 1 | 2 {
    return report.format ?? (report.category !== undefined ? 2 : 1);
}

/**
 * 下一批发哪几份：待发的、没有尝试在途的、没过期的，按记下的先后。头一份是 `solo` 时它单独一批；否则取与头一份相同 `format` 的
 * 前至多 `BATCH_MAX`（v2：6）或 `BATCH_MAX_V1`（v1：16）份非 `solo` 的（`solo` 与不同版本的留给之后的批）。
 */
export function pickBatch(reports: readonly IssueReport[], now: number): IssueReport[] {
    const eligible = reports.filter((report) => report.status === "pending" && !report.attempt && now - report.at < ISSUE_EXPIRY_MS);
    const first = eligible[0];
    if (first === undefined) return [];
    if (first.solo === true) return [first];
    const format = formatOf(first);
    const max = format === 2 ? BATCH_MAX : BATCH_MAX_V1;
    return eligible.filter((report) => report.solo !== true && formatOf(report) === format).slice(0, max);
}

/** 请求体：按批内报告的 `format` 写出 v1 或 v2 协议载荷；来源会话、状态等只在本机的字段不发。 */
function bodyOf(batch: readonly IssueReport[]): string {
    const format = formatOf(batch[0]!);
    if (format === 1) {
        return JSON.stringify({
            format: 1,
            reports: batch.map(({reportId, tool, issue, profile, environment}) => ({reportId, tool, issue, profile, environment})),
        });
    }
    return JSON.stringify({
        format: 2,
        reports: batch.map((report) => ({
            reportId: report.reportId,
            tool: report.tool,
            issue: report.issue,
            category: report.category ?? "other",
            ...(report.errorCode === undefined ? {} : {errorCode: report.errorCode}),
            ...(report.expected === undefined ? {} : {expected: report.expected}),
            ...(report.steps === undefined ? {} : {steps: report.steps}),
            ...(report.recentErrors === undefined || report.recentErrors.length === 0 ? {} : {recentErrors: report.recentErrors}),
            profile: report.profile,
            environment: report.environment,
        })),
    });
}

type Warn = (event: string, message: string, data?: Readonly<Record<string, unknown>>) => void;

export interface IssueSenderOptions {
    readonly cell: RecordCell<IssuesState>;
    readonly clock: RuntimeClock;
    /** 取值在 [0, 1) 的随机数：发送前的随机延迟。 */
    readonly random: () => number;
    readonly post: (body: string, ids: readonly string[]) => Promise<IssuePostResult>;
    /** 前提（发行构建、收件地址、环境变量、基础统计、告知）此刻成不成立；不成立时不发，留着。 */
    readonly prerequisite: () => boolean;
    /** 发送设置：只有 `auto` 才发。 */
    readonly setting: () => "auto" | "never" | null;
    /** 有报告的状态变了（已发送、被拒）。 */
    readonly changed: () => void;
    readonly warn: Warn;
}

/** 一批的结局：`idle` 没有可发的、或设置、前提、限流不让发；`sent` 发出并结算了（含结果不明）；`failed` 记录写不下；`stopped` 停止时中止。 */
type BatchOutcome = "idle" | "sent" | "failed" | "stopped";

export class IssueSender {
    readonly #options: IssueSenderOptions;
    #queue: Promise<unknown> = Promise.resolve();
    readonly #backoff: BackoffTable;
    readonly #timer: WakeTimer;
    #armedAt: number | null = null;
    #stopped = false;

    constructor(options: IssueSenderOptions) {
        this.#options = options;
        this.#backoff = new BackoffTable(options.clock);
        this.#timer = new WakeTimer(options.clock);
    }

    /** 启动：把上一次运行里没清掉的 `attempt` 记成发出过，然后按随机延迟排一次（输出 12 的“服务端插件启动”）。 */
    async start(): Promise<void> {
        await this.#enqueue(async () => {
            const written = await this.#options.cell.update((state) => ({state: settleInterruptedIssues(state), result: null}));
            if (!written.ok) this.#options.warn("feedback.issues-unwritable", "the issue reports could not be rewritten", {step: "start", code: written.code, detail: written.detail});
        });
        this.trigger();
    }

    /** 置上停止（同步，在第一个 `await` 之前），撤掉计时，再等队列里在途的那一批结算。 */
    async stop(): Promise<void> {
        this.#stopped = true;
        this.#timer.cancel();
        this.#armedAt = null;
        await this.#queue;
    }

    /**
     * 排一次随机延迟之后的发送。四个时刻调它：记下一份、设置改成自动发送、启动、前提从不成立变成成立。到点时才核对设置、前提与有没有
     * 待发的，所以不满足时调它只是白排一个计时。
     */
    trigger(): void {
        this.#arm(this.#options.clock.now() + Math.floor(this.#options.random() * SEND_DELAY_SPAN_MS));
    }

    /** 已经排着更早的醒来时不改排。 */
    #arm(at: number): void {
        if (this.#stopped) return;
        if (this.#armedAt !== null && this.#armedAt <= at) return;
        this.#armedAt = at;
        this.#timer.set(at, () => {
            this.#armedAt = null;
            void this.#enqueue(() => this.#drain());
        });
    }

    /** 排在队列上；停止之后不再排新的。一步抛错时记诊断、交回 undefined（理由同 `MessageSender`）。 */
    #enqueue<T>(task: () => Promise<T>): Promise<T | undefined> {
        if (this.#stopped) return Promise.resolve(undefined);
        const run = this.#queue.then(() => (this.#stopped ? undefined : task())).catch((error: unknown) => {
            this.#options.warn("feedback.issue-sender-failed", "an issue send step failed", {error: errorText(error)});
            return undefined;
        });
        this.#queue = run;
        return run;
    }

    /**
     * 醒来：一批接一批地发，直到没有可发的、不让发了（设置、前提）或被限流与退避挡住，挡住时按挡到的时刻再排一次。每一批之后重读记录，
     * 所以在途时记下的新报告进下一批。
     */
    async #drain(): Promise<void> {
        for (;;) {
            if (this.#stopped || !this.#options.prerequisite() || this.#options.setting() !== "auto") return;
            const read = await this.#options.cell.read();
            if (!read.ok) {
                this.#backoff.note(QUEUE_KEY);
                this.#options.warn("feedback.issues-unreadable", "the issue reports could not be read; sending waits", {step: "drain", code: read.code, detail: read.detail});
                this.#armAtFloor(null);
                return;
            }
            const now = this.#options.clock.now();
            if (pickBatch(read.state.reports, now).length === 0) return;
            if (this.#floor(read.state) > now) {
                this.#armAtFloor(read.state);
                return;
            }
            const outcome = await this.#sendBatch();
            if (outcome === "idle" || outcome === "stopped") return;
            if (outcome === "failed") {
                this.#armAtFloor(null);
                return;
            }
        }
    }

    /** 不早于的时刻：记录里的 `nextRetryAt` 与本次运行的退避，取晚的。 */
    #floor(state: IssuesState | null): number {
        return Math.max(state?.nextRetryAt ?? 0, this.#backoff.notBefore(QUEUE_KEY) ?? 0);
    }

    #armAtFloor(state: IssuesState | null): void {
        this.#arm(Math.max(this.#floor(state), this.#options.clock.now()));
    }

    /** 一批：认领（写 `attempt`）→ 发 → 结算。 */
    async #sendBatch(): Promise<BatchOutcome> {
        const {cell, clock, warn} = this.#options;
        const claimed = await cell.update((state) => {
            const at = clock.now();
            // 设置、前提与限流的时刻在写入时再判一次：读与写之间设置可能改成了不发送。
            if (this.#options.setting() !== "auto" || !this.#options.prerequisite() || this.#floor(state) > at) return {state, result: null};
            const batch = pickBatch(state.reports, at);
            if (batch.length === 0) return {state, result: null};
            const ids = new Set(batch.map((report) => report.reportId));
            return {state: {...state, reports: state.reports.map((report) => (ids.has(report.reportId) ? {...report, attempt: true} : report))}, result: batch};
        });
        if (!claimed.ok) {
            // 写不下 `attempt` 就不发：否则分不清这一批有没有发出。
            warn("feedback.issues-unwritable", "the issue reports could not be claimed for sending; they wait for the next try", {step: "claim", code: claimed.code, detail: claimed.detail});
            this.#backoff.note(QUEUE_KEY);
            return "failed";
        }
        const batch = claimed.result;
        if (batch === null) return "idle";

        const ids = batch.map((report) => report.reportId);
        const result = await this.#options.post(bodyOf(batch), ids);
        if (result.kind === "aborted") return "stopped";
        return (await this.#settle(ids, result)) ? "sent" : "failed";
    }

    /** 结算一批；交回有没有写成。 */
    async #settle(ids: readonly string[], result: Exclude<IssuePostResult, {kind: "aborted"}>): Promise<boolean> {
        const {cell, clock, warn} = this.#options;
        const claimed = new Set(ids);
        const written = await cell.update((state) => {
            const at = clock.now();
            let nextRetryAt = state.nextRetryAt;
            let statusChanged = false;
            const later = (wait: number): void => {
                nextRetryAt = Math.max(nextRetryAt ?? 0, at + wait);
            };
            const reports = state.reports.map((report): IssueReport => {
                // 只改这次认领、仍带着 `attempt` 的；在途时被删除的不在 `state` 里，不会被写回。
                if (!claimed.has(report.reportId) || !report.attempt) return report;
                const answered: IssueReport = {...report, attempt: false, sentEver: true};
                const settle = (status: IssueReport["status"]): IssueReport => {
                    if (status !== report.status) statusChanged = true;
                    return {...answered, status};
                };
                switch (result.kind) {
                    case "results": {
                        const outcome = result.results.get(report.reportId);
                        if (outcome === undefined) return answered;
                        if (outcome.status === "recorded" || outcome.status === "duplicate") return settle("sent");
                        if (outcome.status === "invalid") return settle("rejected");
                        later(result.retryAfterMs ?? RETRY_AFTER_RANGE.minMs);
                        return answered;
                    }
                    case "throttled":
                        later(result.retryAfterMs);
                        return answered;
                    case "split":
                        // 一份的批本来就是单发：被拒就是被拒。
                        return ids.length === 1 ? settle(report.status === "pending" ? "rejected" : report.status) : {...answered, solo: true};
                    case "unclear":
                        return answered;
                    case "not-sent":
                        return {...report, attempt: false};
                }
            });
            return {state: {...state, reports, nextRetryAt}, result: statusChanged};
        });
        if (!written.ok) {
            // `attempt` 留着：下一次启动时按发出过算，不会把可能已记入的那几份当作没发过。
            warn("feedback.issues-unwritable", "the send result could not be recorded", {step: "settle", result: result.kind, code: written.code, detail: written.detail});
            this.#backoff.note(QUEUE_KEY);
            return false;
        }
        if (result.kind === "unclear" || result.kind === "not-sent") {
            this.#backoff.note(QUEUE_KEY);
            warn("feedback.issue-retry", "the issue reports will be sent again later", {result: result.kind, detail: result.detail, ...(result.kind === "unclear" ? {status: result.status} : {})});
        } else {
            // 收件端给了明确的回应：连得上，退避从头算。
            this.#backoff.clear(QUEUE_KEY);
            if (result.kind === "results") this.#warnRejected(ids, result);
            if (result.kind === "split" && ids.length === 1) warn("feedback.issue-rejected", "the feedback module rejected a single issue report; it is marked rejected", {detail: result.detail});
        }
        if (written.result) this.#options.changed();
        return true;
    }

    /** 被拒的记一条诊断，不含简述（只有出问题的字段名）。 */
    #warnRejected(ids: readonly string[], result: Extract<IssuePostResult, {kind: "results"}>): void {
        for (const id of ids) {
            const outcome = result.results.get(id);
            if (outcome?.status === "invalid") this.#options.warn("feedback.issue-rejected", "the feedback module rejected an issue report; it is marked rejected", {field: outcome.field});
        }
    }
}
