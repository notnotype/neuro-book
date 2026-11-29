/**
 * 遥测的出口 `post()`：经应用的网络出口（`networkKey.fetchFor()`，沿用用户的代理设置，docs/specs/network/egress.md）把一份上报发给
 * 写入口，把回应归成发送器要的几类（docs/specs/telemetry/client.md“失败与恢复”，协议的失败表）。
 *
 * - 发出之前再问一次关卡：发送器判错了、或判完之后设置变了，这里照样不发（client.md 输出 1、15、17）。
 * - 不跟随重定向：跟随会把同一份上报发到别的地址；3xx 当作写入口不对，丢弃。
 * - 超时 15 秒，按宿主时钟计；停止时中止在途的请求，不在停止路径上等网络。
 */

import {EgressError} from "@notnotype/nb-host/network";
import {DailyResponse, INGEST_PATHS} from "@notnotype/nb-site-telemetry-contract";
import type {IngestKind} from "@notnotype/nb-site-telemetry-contract";
import type {RuntimeClock} from "@notnotype/nb-runtime/lifecycle";
import {Value} from "typebox/value";

import type {GateDecision, GateItem} from "../shared/contracts";

export const POST_TIMEOUT_MS = 15_000;
/** 退避与 `Retry-After` 的上限（client.md 输出 7、协议的失败表）。 */
export const MAX_RETRY_WAIT_MS = 6 * 60 * 60 * 1000;
/** 回应体至多读这么多：写入口的回应是几十个字节的 JSON，读到更多说明对面不是写入口。 */
const RESPONSE_LIMIT = 16 * 1024;

/**
 * 一次发送的结果。
 * - `accepted`：写入口收下了（2xx）；每日上报与立即事件带回应体。
 * - `discard`：这一份不该再发（400、413、3xx 与别的 4xx 状态码）；重发也只会得到同样的回应。交来的每日上报不是 JSON 时也是它
 *   （`unreadable-body`，`status` 为 null，请求没有发出）。
 * - `retry`：稍后用同一个编号再发（429、5xx、连不上、超时、网络出口选不出路、2xx 但回应读不懂）；`waitMs` 是写入口要求的等待
 *   （429 的 `Retry-After`，已封顶），没有时由发送器按退避算。
 * - `blocked`：关卡此刻不放行，请求没有发出。
 * - `aborted`：停止时中止了在途的请求；结果未知，发送器不改状态，下一次启动接着用同一个编号。
 */
export type PostOutcome =
    | {readonly kind: "accepted"; readonly status: number; readonly response: DailyResponse | null}
    | {readonly kind: "discard"; readonly reason: "invalid-report" | "too-large" | "redirect" | "unexpected-status"; readonly status: number}
    | {readonly kind: "discard"; readonly reason: "unreadable-body"; readonly status: null}
    | {readonly kind: "retry"; readonly reason: RetryReason; readonly status: number | null; readonly waitMs: number | null; readonly detail?: string}
    | {readonly kind: "blocked"; readonly reason: Extract<GateItem, {ok: false}>["reason"]}
    | {readonly kind: "aborted"};

export type RetryReason = "rate-limited" | "server-error" | "unreachable" | "timeout" | "no-route" | "bad-response";

export interface EgressOptions {
    readonly fetch: typeof fetch;
    readonly clock: RuntimeClock;
    /** 写入口地址（装配参数）；空串时关卡回 `no-address`，这里不会被调到。 */
    readonly origin: string;
    readonly gate: () => GateDecision;
    /** 停止信号：中止在途的请求。 */
    readonly signal: AbortSignal;
}

export type Post = (kind: IngestKind, body: string) => Promise<PostOutcome>;

/**
 * 这一份要关卡的哪几项放行：每日上报带了 `usage` 段时使用档也要放行。每日上报不是 JSON 时交回 `unreadable`：看不出带不带使用档，
 * 不发。
 */
function gateFor(kind: IngestKind, body: string, gate: GateDecision): GateItem | "unreadable" {
    if (kind === "heartbeat") return gate.heartbeat;
    if (kind === "event") return gate.event;
    if (!gate.daily.anonymous.ok) return gate.daily.anonymous;
    const usage = carriesUsage(body);
    if (usage === null) return "unreadable";
    return usage ? gate.daily.usage : gate.daily.anonymous;
}

/** 每日上报带没带 `usage` 段；不是 JSON 时为 null。 */
function carriesUsage(body: string): boolean | null {
    const parsed = parseJson(body);
    if (parsed === undefined) return null;
    return typeof parsed === "object" && parsed !== null && Object.hasOwn(parsed, "usage");
}

export function createPost(options: EgressOptions): Post {
    return async (kind, body) => {
        const allowed = gateFor(kind, body, options.gate());
        if (allowed === "unreadable") return {kind: "discard", reason: "unreadable-body", status: null};
        if (!allowed.ok) return {kind: "blocked", reason: allowed.reason};
        if (options.signal.aborted) return {kind: "aborted"};
        const controller = new AbortController();
        let timedOut = false;
        const cancelTimer = options.clock.schedule(() => {
            timedOut = true;
            controller.abort();
        }, POST_TIMEOUT_MS);
        const onStop = (): void => controller.abort();
        options.signal.addEventListener("abort", onStop, {once: true});
        try {
            let response: Response;
            try {
                response = await options.fetch(new URL(INGEST_PATHS[kind], options.origin), {
                    method: "POST",
                    headers: {"content-type": "application/json"},
                    body,
                    redirect: "manual",
                    signal: controller.signal,
                });
            } catch (error) {
                if (options.signal.aborted) return {kind: "aborted"};
                if (timedOut) return {kind: "retry", reason: "timeout", status: null, waitMs: null};
                // 网络出口选不出路（代理是 SOCKS、地址不对、系统设置读不到）：请求没有发出，与连不上一样稍后再试。
                if (error instanceof EgressError) return {kind: "retry", reason: "no-route", status: null, waitMs: null, detail: error.message};
                return {kind: "retry", reason: "unreachable", status: null, waitMs: null, detail: errorText(error)};
            }
            const read = await readBounded(response);
            if (options.signal.aborted) return {kind: "aborted"};
            if (!read.ok) return {kind: "retry", reason: timedOut ? "timeout" : "bad-response", status: response.status, waitMs: null, detail: read.detail};
            return classify(kind, response, read.text, options.clock.now());
        } finally {
            cancelTimer();
            options.signal.removeEventListener("abort", onStop);
        }
    };
}

/** 读回应体，至多 `RESPONSE_LIMIT` 字节。读不成或超过上限时交回原因，由发送器记进诊断。 */
async function readBounded(response: Response): Promise<{readonly ok: true; readonly text: string} | {readonly ok: false; readonly detail: string}> {
    if (response.body === null) return {ok: true, text: ""};
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    try {
        for (;;) {
            const {done, value} = await reader.read();
            if (done) break;
            total += value.byteLength;
            if (total > RESPONSE_LIMIT) {
                // 已经不要这份回应了；取消失败（连接已断）不改变结果。
                await reader.cancel().catch(() => undefined);
                return {ok: false, detail: `response body exceeds ${String(RESPONSE_LIMIT)} bytes`};
            }
            chunks.push(value);
        }
    } catch (error) {
        // 读到一半连接断了（或被中止）：结果未知，稍后用同一个编号重发。
        return {ok: false, detail: errorText(error)};
    }
    return {ok: true, text: new TextDecoder().decode(Buffer.concat(chunks))};
}

function errorText(error: unknown): string {
    return error instanceof Error ? `${error.name}: ${error.message}` : String(error);
}

function classify(kind: IngestKind, response: Response, text: string, now: number): PostOutcome {
    const status = response.status;
    if (status >= 200 && status < 300) {
        if (kind === "heartbeat") return {kind: "accepted", status, response: null};
        const parsed = parseJson(text);
        // 2xx 却不是写入口的回应（例如被网关或认证页面替换了）：不能当作记入，按结果未知稍后重发；同一个编号重发是安全的。
        if (!Value.Check(DailyResponse, parsed)) return {kind: "retry", reason: "bad-response", status, waitMs: null};
        return {kind: "accepted", status, response: parsed};
    }
    if (status >= 300 && status < 400) return {kind: "discard", reason: "redirect", status};
    if (status === 400) return {kind: "discard", reason: "invalid-report", status};
    if (status === 413) return {kind: "discard", reason: "too-large", status};
    if (status === 429) return {kind: "retry", reason: "rate-limited", status, waitMs: retryAfter(response, now)};
    if (status >= 500) return {kind: "retry", reason: "server-error", status, waitMs: null};
    return {kind: "discard", reason: "unexpected-status", status};
}

function parseJson(text: string): unknown {
    try {
        return JSON.parse(text);
    } catch {
        return undefined;
    }
}

/**
 * HTTP 日期的通行写法（RFC 9110 的 IMF-fixdate）。RFC 9110 要求接收方也认 RFC 850 与 asctime 两种旧写法，这里不认：读不懂时
 * 按退避等，后果只是没按对方要的时刻再试。
 */
const HTTP_DATE = /^[A-Z][a-z]{2}, \d{2} [A-Z][a-z]{2} \d{4} \d{2}:\d{2}:\d{2} GMT$/u;

/** `Retry-After` 至少等这么久：`0` 或已经过去的日期不能让发送器立刻连着重发。 */
export const MIN_RETRY_AFTER_MS = 60_000;

/**
 * `Retry-After` 的等待（毫秒），不少于 1 分钟、封顶 6 小时（client.md 输出 7）。写入口给整数秒（协议输出 12）；HTTP 日期也认（前面
 * 可能有代理）。没有或读不懂时为 null，由发送器按退避算。
 */
function retryAfter(response: Response, now: number): number | null {
    const header = response.headers.get("retry-after")?.trim() ?? "";
    if (/^\d+$/u.test(header)) return clampWait(Number(header) * 1000);
    if (!HTTP_DATE.test(header)) return null;
    const at = Date.parse(header);
    return Number.isNaN(at) ? null : clampWait(at - now);
}

function clampWait(ms: number): number {
    return Math.min(Math.max(MIN_RETRY_AFTER_MS, ms), MAX_RETRY_WAIT_MS);
}
