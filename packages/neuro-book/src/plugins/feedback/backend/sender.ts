/**
 * 答卷的提交、发送、重发与取消（surveys.md 输出 9 到 12、状态表、失败表；计划 3.6 与第 12 节第 8、9 条）。
 *
 * 先后：
 * - `submit`：核对窗口交来的原文、补编号、在一次 `update` 里认领并存下最终的字节（每份问卷至多一份、总共至多 5 份）；存好之后才发。
 *   几个窗口同时提交同一份问卷时只有第一个在 `update` 里认领成功，别的拿到现有的状态。
 * - 每一次尝试：先在一次 `update` 里写下 `attempt`（同时核对答卷还在、没有在途的尝试、限流的时刻已到），再发请求，有结果之后在下一次
 *   `update` 里结算。`update` 的回调里不发网络请求。
 * - 取消与发送在同一种 `update` 里认领：取消要求 `sentEver` 与 `attempt` 都为假，发送写下 `attempt`；两个谁先写下谁赢。
 * - 尝试排在一条队列上，同一时刻至多一个请求在途。
 *
 * `sentEver` 与 `attempt` 的改法：已知的建立连接之前的失败（`request.ts` 的表）只清 `attempt`；拿到任何回应、超时、读一半断开都写
 * `sentEver` 并清 `attempt`；停止时中止的不改（下一次启动时 `settleInterruptedAttempts` 按发出过算）。
 */

import {randomInt} from "node:crypto";

import {FEEDBACK_PATHS, INGEST_FAILURE_CODES, RESPONSE_MAX_BYTES, responseIssues} from "@notnotype/nb-site-feedback-contract";
import type {IngestFailureCode} from "@notnotype/nb-site-feedback-contract";
import type {RuntimeClock} from "@notnotype/nb-runtime/lifecycle";

import {errorText, retryAfterMs} from "nbook/backend/egress";
import type {RetryAfterRange} from "nbook/backend/egress";

import type {CancelOutcome, FeedbackState, PendingResponse, SubmitOutcome} from "../shared/contracts";
import {parseJson, request} from "./request";
import type {RequestOptions, RequestResult} from "./request";
import {DAY_MS, listedSurvey, markOf, MAX_PENDING, pendingOf, settleInterruptedAttempts, withMark, withoutPending, withPending} from "./state";
import type {FeedbackStore} from "./state";

/** 30 秒没有完整回应算超时（surveys.md 输出 11）。 */
export const POST_TIMEOUT_MS = 30_000;
/** 回应体至多读 64 KiB（输出 11）。 */
export const POST_READ_LIMIT = 64 * 1024;
/** 满 7 天还没有明确结果时丢弃正文（输出 11）。 */
export const PENDING_TTL_MS = 7 * DAY_MS;
/**
 * 本次运行里的退避：从 1 分钟起逐次加倍，至多 1 小时。用户在问卷入口里看着“待发送”，所以上限比遥测的 6 小时短；
 * 重启后从头算（输出 11“每次启动后再试”）。
 */
export const RETRY_BASE_MS = 60_000;
export const RETRY_MAX_MS = 60 * 60_000;
/**
 * `Retry-After` 的夹紧范围：下限 30 秒（`0` 或已经过去的日期不让发送器连着重发），上限 1 天（再长就由满 7 天的规则收口，没有理由
 * 让一个错写的头把答卷压上几周）。服务端按整数秒给（protocol 输出 9）。
 */
export const RETRY_AFTER_RANGE: RetryAfterRange = {minMs: 30_000, maxMs: DAY_MS};

/** protocol 失败表：每个码对应的 HTTP 状态。码与状态都对得上才算明确的结果（surveys.md 输出 10）。 */
const CODE_STATUS: Readonly<Record<IngestFailureCode, number>> = {
    invalid_response: 400,
    invalid_batch: 400,
    invalid_message: 400,
    survey_not_found: 404,
    survey_full: 409,
    survey_closed: 410,
    payload_too_large: 413,
    rate_limited: 429,
    unavailable: 503,
    storage_full: 503,
};

/**
 * 一次发送的结果：
 * - `accepted`：201 `{"duplicate":false}` 或 200 `{"duplicate":true}`。
 * - `ended`：`survey_closed`（410）、`survey_not_found`（404）。
 * - `full`：`survey_full`（409）。
 * - `rejected`：`invalid_response`（400）、`payload_too_large`（413）。
 * - `unclear`：其余（限流、不可用、5xx、重定向、不认识的码、码与状态对不上、读不出的回应体、超时、读一半断开）；请求可能已到服务端。
 *   `retryAfterMs` 只在 429 `rate_limited` 时给。
 * - `not-sent`：已知的建立连接之前的失败。
 * - `aborted`：停止时中止了在途的请求。
 */
export type PostResult =
    | {readonly kind: "accepted"; readonly duplicate: boolean}
    | {readonly kind: "ended"; readonly code: "survey_closed" | "survey_not_found"}
    | {readonly kind: "full"}
    | {readonly kind: "rejected"; readonly code: "invalid_response" | "payload_too_large"; readonly field: string | null}
    | {readonly kind: "unclear"; readonly status: number | null; readonly retryAfterMs: number | null; readonly detail: string}
    | {readonly kind: "not-sent"; readonly detail: string}
    | {readonly kind: "aborted"};

/** 按回应的状态码与回应体归类（protocol 失败表；surveys.md 输出 10）。`retryAfter` 只在 429 `rate_limited` 时取用。 */
export function classifyResponse(status: number, text: string, retryAfter: () => number | null): PostResult {
    const body = parseJson(text);
    const record = typeof body === "object" && body !== null && !Array.isArray(body) ? body as Record<string, unknown> : null;
    if (status === 201 || status === 200) {
        // 201 必须是第一次记入，200 必须是重发；对不上（例如网关换成了别的 2xx 页面）按结果不明。别的字段忽略（protocol 边界与兼容），
        // 服务端以后在回执里加字段时旧应用照样认得。
        const duplicate = record?.duplicate;
        if (status === 201 && duplicate === false) return {kind: "accepted", duplicate: false};
        if (status === 200 && duplicate === true) return {kind: "accepted", duplicate: true};
        return {kind: "unclear", status, retryAfterMs: null, detail: "a success status without the protocol body"};
    }
    const code = record !== null && typeof record.code === "string" && (INGEST_FAILURE_CODES as readonly string[]).includes(record.code) ? record.code as IngestFailureCode : null;
    if (code === null || CODE_STATUS[code] !== status) {
        return {kind: "unclear", status, retryAfterMs: null, detail: code === null ? `status ${String(status)} without a known code` : `code ${code} came with status ${String(status)}`};
    }
    switch (code) {
        case "survey_closed":
        case "survey_not_found":
            return {kind: "ended", code};
        case "survey_full":
            return {kind: "full"};
        case "invalid_response":
            return {kind: "rejected", code, field: typeof record?.field === "string" ? record.field : null};
        case "payload_too_large":
            return {kind: "rejected", code, field: null};
        case "rate_limited":
            return {kind: "unclear", status, retryAfterMs: retryAfter(), detail: "rate limited"};
        case "unavailable":
            return {kind: "unclear", status, retryAfterMs: null, detail: "the feedback module is unavailable"};
        // 报告与反馈那两个入口的码：答卷的入口不会回，回了就是网关或服务端出错，按结果不明处理（重发同一个编号总是安全的）。
        case "invalid_batch":
        case "invalid_message":
        case "storage_full":
            return {kind: "unclear", status, retryAfterMs: null, detail: `code ${code} does not belong to the responses endpoint`};
    }
}

/** 发一份答卷：`POST /feedback/v1/responses`，不跟随重定向、30 秒超时、回应体至多 64 KiB。 */
export async function postResponse(origin: string, body: string, options: RequestOptions): Promise<PostResult> {
    const result: RequestResult = await request(new URL(FEEDBACK_PATHS.responses, origin), {method: "POST", body, timeoutMs: POST_TIMEOUT_MS, readLimit: POST_READ_LIMIT}, options);
    switch (result.kind) {
        case "aborted":
            return result;
        case "not-sent":
            return result;
        case "unclear":
            return {kind: "unclear", status: result.status, retryAfterMs: null, detail: `${result.reason}: ${result.detail}`};
        case "response":
            return classifyResponse(result.response.status, result.text, () => retryAfterMs(result.response, options.clock.now(), RETRY_AFTER_RANGE));
    }
}

/**
 * 一次尝试的结果怎样改那一份待发的答卷与问卷的状态（surveys.md 状态表）。纯函数：交回新的状态；答卷已经不在（被别的路径删了）时原样
 * 交回。`now` 用于限流的时刻。
 */
export function settleAttempt(state: FeedbackState, responseId: string, result: Exclude<PostResult, {kind: "aborted"}>, now: number): FeedbackState {
    const item = state.pending.find((pending) => pending.responseId === responseId);
    if (item === undefined) return state;
    switch (result.kind) {
        case "accepted":
            return withMark(withoutPending(state, responseId), item.surveyId, "submitted");
        case "ended":
            return withMark(withoutPending(state, responseId), item.surveyId, "ended");
        case "full":
        case "rejected":
            // 回到之前的状态：问卷的记录没被提交改过，删掉答卷就是回去。
            return withoutPending(state, responseId);
        case "not-sent":
            return withPending(state, responseId, (pending) => ({...pending, attempt: false}));
        case "unclear":
            return withPending(state, responseId, (pending) => ({
                ...pending,
                attempt: false,
                sentEver: true,
                retryAfter: result.retryAfterMs === null ? pending.retryAfter : now + result.retryAfterMs,
            }));
    }
}

/**
 * 满 7 天还没有明确结果的答卷（surveys.md 输出 11）：丢弃正文；有过一次请求可能已经发出的，问卷记为“没能确认”；每次都在建立连接之前
 * 失败（或从没尝试过）的，问卷回到之前的状态。在途的不动，等它结算。
 */
export function expirePending(state: FeedbackState, now: number): {readonly state: FeedbackState; readonly expired: ReadonlyArray<PendingResponse>} {
    const expired = state.pending.filter((item) => !item.attempt && now - item.storedAt >= PENDING_TTL_MS);
    if (expired.length === 0) return {state, expired};
    let next: FeedbackState = state;
    for (const item of expired) {
        next = withoutPending(next, item.responseId);
        if (item.sentEver) next = withMark(next, item.surveyId, "unconfirmed");
    }
    return {state: next, expired};
}

/** 取消发送（输出 12）在 `update` 里的那一步：`sentEver` 与 `attempt` 都为假时删掉。 */
export function cancelPending(state: FeedbackState, surveyId: string): {readonly state: FeedbackState; readonly result: CancelOutcome} {
    const item = pendingOf(state, surveyId);
    if (item === null || item.sentEver || item.attempt) return {state, result: "not-cancellable"};
    return {state: withoutPending(state, item.responseId), result: "cancelled"};
}

const ID_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-";
/** 答卷编号的长度：22 个字符 × 6 位 = 132 位，不会撞上，也够不上被猜到（protocol 答卷表要求 22 到 64 个字符）。 */
const RESPONSE_ID_LENGTH = 22;

/** 生成答卷编号；`random` 取值在 [0, 1)。 */
export function newResponseId(random: () => number): string {
    let id = "";
    for (let index = 0; index < RESPONSE_ID_LENGTH; index += 1) id += ID_ALPHABET[Math.floor(random() * ID_ALPHABET.length)]!;
    return id;
}

/** `randomInt` 的上下界之差至多 2^48 - 1，超过就抛 `ERR_OUT_OF_RANGE`。 */
const RANDOM_SPAN = 2 ** 48 - 1;

/** 产品用的随机数，取值在 [0, 1)：系统的密码学随机源。答卷编号不能被猜到或撞上，所以不用 `Math.random`。 */
export function systemRandom(): number {
    return randomInt(0, RANDOM_SPAN) / RANDOM_SPAN;
}

/**
 * 窗口交来的原文变成最终要发的字节（计划第 12 节第 9 条）：解析成 JSON 对象，`surveyId` 与参数相同、没有 `responseId`；补上编号，按
 * `surveyId`、`responseId`、`answers`、`environment` 的先后写成紧凑的 JSON，再用合同包的 `responseIssues` 与 64 KiB 上限核对。
 * 不合格时交回 null 与原因（诊断用，不含答卷内容）。
 */
export function finalBody(survey: Parameters<typeof responseIssues>[0], surveyId: string, rawBody: string, responseId: string): {readonly ok: true; readonly body: string} | {readonly ok: false; readonly reason: string} {
    const parsed = parseJson(rawBody);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return {ok: false, reason: "not-an-object"};
    const raw = parsed as Record<string, unknown>;
    if (raw.surveyId !== surveyId) return {ok: false, reason: "survey-mismatch"};
    if (Object.hasOwn(raw, "responseId")) return {ok: false, reason: "has-response-id"};
    // 多出的键原样带上，由 `responseIssues` 报 `unknown_field`；`environment` 放在最后。
    const ordered: Record<string, unknown> = {surveyId, responseId};
    if (Object.hasOwn(raw, "answers")) ordered.answers = raw.answers;
    for (const [key, value] of Object.entries(raw)) if (key !== "surveyId" && key !== "answers" && key !== "environment") ordered[key] = value;
    if (Object.hasOwn(raw, "environment")) ordered.environment = raw.environment;
    const issues = responseIssues(survey, ordered);
    if (issues.length > 0) return {ok: false, reason: `invalid: ${issues.map((issue) => `${issue.path}:${issue.reason}`).join(",")}`};
    const body = JSON.stringify(ordered);
    if (Buffer.byteLength(body, "utf8") > RESPONSE_MAX_BYTES) return {ok: false, reason: "too-large"};
    return {ok: true, body};
}

type Warn = (event: string, message: string, data?: Readonly<Record<string, unknown>>) => void;

export interface SenderOptions {
    readonly store: FeedbackStore;
    readonly clock: RuntimeClock;
    readonly random: () => number;
    readonly post: (body: string) => Promise<PostResult>;
    /** 联网的前提此刻成不成立（surveys.md“输入与前置条件”）。不成立时不发，答卷留着，直到成立或满 7 天。 */
    readonly networkOk: () => boolean;
    /** 记录改过之后推给窗口。 */
    readonly changed: () => void;
    readonly warn: Warn;
}

/** 一次尝试在队列里的结局：`settled` 带发送的结果；`skipped` 没发（联网的前提不满足、限流时刻没到、答卷不在、已有在途的、记录写不进）。 */
type AttemptOutcome = {readonly kind: "settled"; readonly result: PostResult} | {readonly kind: "skipped"};

export class ResponseSender {
    readonly #options: SenderOptions;
    /** 尝试排成一条队列：同一时刻至多一个请求在途。 */
    #queue: Promise<unknown> = Promise.resolve();
    /** 本次运行里的退避（按答卷编号）：失败次数与不早于的时刻。不存进记录：重启后从头试。 */
    readonly #backoff = new Map<string, {readonly failures: number; readonly notBefore: number}>();
    /** 记录写不进时整个发送器的退避（读得出、写不进时，否则醒来、写失败、按此刻再排会空转）。 */
    #storeBackoff: {readonly failures: number; readonly notBefore: number} | null = null;
    #cancelTimer: (() => void) | null = null;
    #stopped = false;

    constructor(options: SenderOptions) {
        this.#options = options;
    }

    /** 启动：把上一次运行里没清掉的 `attempt` 记成发出过、丢弃满 7 天的，然后排上该发的。 */
    async start(): Promise<void> {
        await this.#enqueue(async () => {
            const written = await this.#options.store.update((state) => {
                const expired = expirePending(settleInterruptedAttempts(state), this.#options.clock.now());
                return {state: expired.state, result: expired.expired};
            });
            if (!written.ok) {
                this.#options.warn("feedback.state-unwritable", "the feedback state could not be written; pending responses wait for the next run", {step: "start", code: written.code, detail: written.detail});
                return;
            }
            this.#reportExpired(written.result);
        });
        await this.#reschedule();
    }

    /** 置上停止（同步，在第一个 `await` 之前），再等队列里在途的那一次结算：不让结算的写入落在存储停止之后。 */
    async stop(): Promise<void> {
        this.#stopped = true;
        this.#cancelTimer?.();
        this.#cancelTimer = null;
        await this.#queue;
    }

    /** 提交（surveys.md 输出 9、10）。等到第一次尝试有结果（或没发）再交回界面要显示的结局。 */
    async submit(surveyId: string, rawBody: string): Promise<SubmitOutcome> {
        const {store, clock, random, warn} = this.#options;
        const responseId = newResponseId(random);
        const now = clock.now();
        const claimed = await store.update((state): {state: FeedbackState; result: SubmitOutcome | "stored" | {readonly invalid: string}} => {
            const mark = markOf(state, surveyId);
            if (mark === "submitted") return {state, result: "submitted"};
            if (mark === "ended") return {state, result: "ended"};
            if (mark === "unconfirmed") return {state, result: "failed"};
            if (pendingOf(state, surveyId) !== null) return {state, result: "pending"};
            const survey = listedSurvey(state, surveyId);
            if (survey === null) return {state, result: {invalid: "not-listed"}};
            if (state.pending.length >= MAX_PENDING) return {state, result: {invalid: "too-many-pending"}};
            const final = finalBody(survey, surveyId, rawBody, responseId);
            if (!final.ok) return {state, result: {invalid: final.reason}};
            const item: PendingResponse = {surveyId, title: survey.title, responseId, body: final.body, storedAt: now, sentEver: false, attempt: false, retryAfter: null};
            return {state: {...state, pending: [...state.pending, item]}, result: "stored"};
        });
        if (!claimed.ok) {
            warn("feedback.state-unwritable", "the response could not be stored; it is not sent", {step: "submit", code: claimed.code, detail: claimed.detail});
            return "failed";
        }
        const result = claimed.result;
        if (typeof result === "object") {
            // 原因不含答卷内容（只有路径与原因的名字）。
            warn("feedback.submit-rejected", "the submitted response was not accepted for sending", {surveyId, reason: result.invalid});
            return "failed";
        }
        if (result !== "stored") return result;
        this.#options.changed();
        const outcome = await this.#enqueue(() => this.#attempt(responseId));
        await this.#reschedule();
        if (outcome === undefined || outcome.kind === "skipped") return await this.#outcomeFromState(surveyId);
        switch (outcome.result.kind) {
            case "accepted":
                return "submitted";
            case "ended":
                return "ended";
            case "full":
                return "full";
            case "rejected":
                return "failed";
            default:
                return "pending";
        }
    }

    /**
     * 这次提交自己没发（排到时答卷已经被到点醒来的那一轮发出并结算、联网的前提不满足、退避中）时，按记录交回界面要显示的结局：答卷还在
     * 是“待发送”；已经不在时看问卷记成了什么。答卷被收满或不合格撤回时问卷的记录不变，分不出这两种，按“待发送”交回，问卷入口随后按
     * `changed` 重画成实际的状态。
     */
    async #outcomeFromState(surveyId: string): Promise<SubmitOutcome> {
        const read = await this.#options.store.read();
        if (!read.ok || pendingOf(read.state, surveyId) !== null) return "pending";
        const mark = markOf(read.state, surveyId);
        if (mark === "submitted") return "submitted";
        if (mark === "ended") return "ended";
        return "pending";
    }

    /** 取消发送（输出 12），与发送在同一种 `update` 里认领。先读一次：不能取消时不写盘。 */
    async cancel(surveyId: string): Promise<CancelOutcome> {
        const before = await this.#options.store.read();
        if (before.ok && cancelPending(before.state, surveyId).result === "not-cancellable") return "not-cancellable";
        const written = await this.#options.store.update((state) => cancelPending(state, surveyId));
        if (!written.ok) {
            this.#options.warn("feedback.state-unwritable", "the pending response could not be cancelled", {step: "cancel", code: written.code, detail: written.detail});
            return "not-cancellable";
        }
        this.#options.changed();
        if (written.result === "cancelled") await this.#reschedule();
        return written.result;
    }

    /**
     * 排在队列上；停止之后不再排新的，交回 undefined。一步抛错时记诊断、交回 undefined，不把 reject 交给调用方：到点醒来与排队的调用
     * 不等结果（`void`），reject 会成为未处理的拒绝，宿主把它当致命错误。
     */
    #enqueue<T>(task: () => Promise<T>): Promise<T | undefined> {
        if (this.#stopped) return Promise.resolve(undefined);
        const run = this.#queue.then(() => (this.#stopped ? undefined : task())).catch((error: unknown) => {
            this.#options.warn("feedback.sender-failed", "a send step failed", {error: errorText(error)});
            return undefined;
        });
        this.#queue = run;
        return run;
    }

    /** 一次尝试：认领（写 `attempt`）→ 发 → 结算。 */
    async #attempt(responseId: string): Promise<AttemptOutcome> {
        const {store, clock, warn} = this.#options;
        // 停止已经开始时不认领：认领之后请求会因停止信号作罢，答卷却留着 `attempt`。
        if (this.#stopped || !this.#options.networkOk()) return {kind: "skipped"};
        const backoff = this.#backoff.get(responseId);
        if (backoff !== undefined && backoff.notBefore > clock.now()) return {kind: "skipped"};
        const claimed = await store.update((state) => {
            const item = state.pending.find((pending) => pending.responseId === responseId);
            const now = clock.now();
            if (item === undefined || item.attempt || (item.retryAfter !== null && item.retryAfter > now)) return {state, result: null};
            return {state: withPending(state, responseId, (pending) => ({...pending, attempt: true})), result: item.body};
        });
        if (!claimed.ok) {
            // 写不下 `attempt` 就不发：否则分不清这一次有没有发出。
            warn("feedback.state-unwritable", "the response could not be claimed for sending; it waits for the next try", {step: "claim", code: claimed.code, detail: claimed.detail});
            this.#noteFailure(responseId);
            return {kind: "skipped"};
        }
        const body = claimed.result;
        if (body === null) return {kind: "skipped"};

        const result = await this.#options.post(body);
        if (result.kind === "aborted") return {kind: "settled", result};
        const settled = await store.update((state) => {
            const now = clock.now();
            const next = settleAttempt(state, responseId, result, now);
            const expired = expirePending(next, now);
            return {state: expired.state, result: expired.expired};
        });
        if (!settled.ok) {
            // `attempt` 留着：下一次启动时按发出过算，不会把可能已记入的那一份当作没发过。
            warn("feedback.state-unwritable", "the send result could not be recorded", {step: "settle", result: result.kind, code: settled.code, detail: settled.detail});
            return {kind: "settled", result};
        }
        this.#reportExpired(settled.result);
        if (result.kind === "unclear" || result.kind === "not-sent") {
            warn("feedback.send-retry", "the response will be sent again later", {result: result.kind, detail: result.detail, ...(result.kind === "unclear" ? {status: result.status} : {})});
            this.#noteFailure(responseId);
        } else {
            this.#backoff.delete(responseId);
            if (result.kind === "rejected") warn("feedback.response-rejected", "the feedback module rejected the response; it is discarded", {code: result.code, field: result.field});
        }
        this.#options.changed();
        return {kind: "settled", result};
    }

    #noteFailure(responseId: string): void {
        const failures = (this.#backoff.get(responseId)?.failures ?? 0) + 1;
        const wait = Math.min(RETRY_BASE_MS * 2 ** (failures - 1), RETRY_MAX_MS);
        this.#backoff.set(responseId, {failures, notBefore: this.#options.clock.now() + wait});
    }

    #reportExpired(expired: ReadonlyArray<PendingResponse>): void {
        for (const item of expired) {
            this.#options.warn("feedback.pending-expired", "a pending response got no definite result within 7 days; its body is discarded", {surveyId: item.surveyId, sentEver: item.sentEver});
            this.#backoff.delete(item.responseId);
        }
        if (expired.length > 0) this.#options.changed();
    }

    /** 按记录排下一次醒来：最早该发的一份（联网的前提成立时）与最早满 7 天的一份，取较早的。 */
    async #reschedule(): Promise<void> {
        if (this.#stopped) return;
        const read = await this.#options.store.read();
        if (!read.ok) {
            this.#options.warn("feedback.state-unreadable", "the feedback state could not be read; pending responses wait for the next run", {code: read.code, detail: read.detail});
            return;
        }
        const now = this.#options.clock.now();
        let wake: number | null = null;
        const consider = (at: number): void => {
            wake = wake === null ? at : Math.min(wake, at);
        };
        for (const item of read.state.pending) {
            if (item.attempt) continue;
            consider(item.storedAt + PENDING_TTL_MS);
            if (this.#options.networkOk()) consider(Math.max(item.retryAfter ?? now, this.#backoff.get(item.responseId)?.notBefore ?? now));
        }
        this.#cancelTimer?.();
        this.#cancelTimer = null;
        if (wake === null || this.#stopped) return;
        const at = Math.max(wake as number, this.#storeBackoff?.notBefore ?? now);
        this.#cancelTimer = this.#options.clock.schedule(() => {
            this.#cancelTimer = null;
            void this.#wake();
        }, Math.max(0, at - now));
    }

    /** 到点：丢弃满 7 天的，依次试该发的，再排下一次。 */
    async #wake(): Promise<void> {
        await this.#enqueue(async () => {
            const written = await this.#options.store.update((state) => {
                const expired = expirePending(state, this.#options.clock.now());
                return {state: expired.state, result: expired.expired};
            });
            if (!written.ok) {
                const failures = (this.#storeBackoff?.failures ?? 0) + 1;
                this.#storeBackoff = {failures, notBefore: this.#options.clock.now() + Math.min(RETRY_BASE_MS * 2 ** (failures - 1), RETRY_MAX_MS)};
                this.#options.warn("feedback.state-unwritable", "the feedback state could not be written; sending waits", {step: "expire", failures, code: written.code, detail: written.detail});
                return;
            }
            this.#storeBackoff = null;
            this.#reportExpired(written.result);
            const now = this.#options.clock.now();
            const due = written.state.pending.filter((item) => !item.attempt && (item.retryAfter === null || item.retryAfter <= now) && (this.#backoff.get(item.responseId)?.notBefore ?? now) <= now);
            for (const item of due) {
                if (this.#stopped) return;
                await this.#attempt(item.responseId);
            }
        });
        await this.#reschedule();
    }
}
