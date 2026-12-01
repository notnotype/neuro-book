/**
 * 问卷的两个请求共用的出口（surveys.md 输出 11、“副作用与数据”的网络一条）：经应用的网络出口（`networkKey.fetchFor()`，沿用用户的
 * 代理设置）发出，不跟随重定向，超时按宿主时钟计，停止时中止在途的请求；回应体有上限地读（`src/backend/egress.ts`）。
 *
 * 失败分成两类，发送器据此决定“有没有请求可能已经到了服务端”（计划第 12 节第 8 条）：
 *
 * | 失败 | 归类 | 依据（Bun 1.4.4 实测，`fetch` reject 的错误） |
 * |---|---|---|
 * | 网络出口选不出路 | 没发出 | `EgressError`（nb-host），请求根本没交给 `fetch` |
 * | 连接被拒 | 没发出 | `code: "ECONNREFUSED"`：直连与 HTTP 代理被拒都是它；断网时按名字连也是它 |
 * | 域名解析失败 | 没发出 | `code: "ENOTFOUND"`（`syscall: "getaddrinfo"`）：直连与代理主机名解析失败都是它 |
 * | 没有到目标的路由 | 没发出 | 断网时 IPv4 地址 `ENETUNREACH`、IPv6 地址 `EADDRNOTAVAIL`；路由表里是 unreachable 时 `EHOSTUNREACH`；本机防火墙拒绝（prohibit）时 `EACCES` |
 * | 代理接受连接后断开、发出请求后被重置 | 可能发出过 | `ECONNRESET`：分不出请求发出之前还是之后 |
 * | TLS 握手失败 | 可能发出过 | `EPROTO`：已经连上，按拿不准算 |
 * | 代理连不上目标、目标解析失败 | 可能发出过 | 代理回 502 之类的回应，按拿到回应处理 |
 * | 超时、读回应体时断开 | 可能发出过 | 自己的计时中止，或读的时候 reject |
 * | 其余（包括没有 `code` 的错误） | 可能发出过 | 拿不准的一律算发出过：分错只会让问卷不能再答，不会让服务端多记一份 |
 *
 * 归“没发出”的几个码只会在建立连接时出现：连接被拒是对方回 RST 给 SYN，路由与地址的错误在 `connect` 里报；Linux 对已建立的连接
 * 只把这类 ICMP 错误记成软错误（最后以超时结束），不会以这几个码 reject。认的依据是错误的类型与 `code` 属性，不看错误文案。
 */

import {EgressError} from "@notnotype/nb-host/network";
import type {RuntimeClock} from "@notnotype/nb-runtime/lifecycle";

import {errorText, readBounded} from "nbook/backend/egress";

/** 已知的建立连接之前的失败的 `code`（见文件头的表）。 */
const NOT_SENT_CODES: ReadonlySet<string> = new Set(["ECONNREFUSED", "ENOTFOUND", "ENETUNREACH", "EHOSTUNREACH", "EADDRNOTAVAIL", "EACCES"]);

/** `fetch` reject 的错误是不是已知的“请求没有发出”。 */
export function failedBeforeConnect(error: unknown): boolean {
    if (error instanceof EgressError) return true;
    if (typeof error !== "object" || error === null || !("code" in error)) return false;
    const code = (error as {readonly code: unknown}).code;
    return typeof code === "string" && NOT_SENT_CODES.has(code);
}

export interface RequestOptions {
    readonly fetch: typeof fetch;
    readonly clock: RuntimeClock;
    /** 停止信号：中止在途的请求。 */
    readonly signal: AbortSignal;
}

/**
 * 一次请求的结果：
 * - `response`：拿到了完整的回应（体至多 `readLimit` 字节）。
 * - `not-sent`：已知的建立连接之前的失败。
 * - `unclear`：超时、读回应体时断开或超过上限、别的网络错误；请求可能已经到了服务端。`status` 是拿到回应头时的状态码。
 * - `aborted`：停止时中止了在途的请求；结果未知，调用方不改状态。
 */
export type RequestResult =
    | {readonly kind: "response"; readonly response: Response; readonly text: string}
    | {readonly kind: "not-sent"; readonly detail: string}
    | {readonly kind: "unclear"; readonly reason: "timeout" | "broken-read" | "too-large" | "network"; readonly status: number | null; readonly detail: string}
    | {readonly kind: "aborted"};

export async function request(url: URL, init: {readonly method: "GET" | "POST"; readonly body?: string; readonly timeoutMs: number; readonly readLimit: number}, options: RequestOptions): Promise<RequestResult> {
    // 停止在交给 `fetch` 之前就开始了：确知没发出，按“没发出”交回（发送器据此清掉 `attempt`，不让下次启动当成发出过）。
    if (options.signal.aborted) return {kind: "not-sent", detail: "stopped before the request was made"};
    const controller = new AbortController();
    let timedOut = false;
    const cancelTimer = options.clock.schedule(() => {
        timedOut = true;
        controller.abort();
    }, init.timeoutMs);
    const onStop = (): void => controller.abort();
    options.signal.addEventListener("abort", onStop, {once: true});
    try {
        let response: Response;
        try {
            response = await options.fetch(url, {
                method: init.method,
                ...(init.body === undefined ? {} : {headers: {"content-type": "application/json"}, body: init.body}),
                redirect: "manual",
                signal: controller.signal,
            });
        } catch (error) {
            if (options.signal.aborted) return {kind: "aborted"};
            if (timedOut) return {kind: "unclear", reason: "timeout", status: null, detail: `no response within ${String(init.timeoutMs)} ms`};
            if (failedBeforeConnect(error)) return {kind: "not-sent", detail: errorText(error)};
            return {kind: "unclear", reason: "network", status: null, detail: errorText(error)};
        }
        const read = await readBounded(response, init.readLimit);
        if (options.signal.aborted) return {kind: "aborted"};
        if (!read.ok) return {kind: "unclear", reason: timedOut ? "timeout" : read.reason === "too-large" ? "too-large" : "broken-read", status: response.status, detail: read.detail};
        return {kind: "response", response, text: read.text};
    } finally {
        cancelTimer();
        options.signal.removeEventListener("abort", onStop);
    }
}

export function parseJson(text: string): unknown {
    try {
        return JSON.parse(text);
    } catch {
        // 读不懂的回应体按“没有可用的值”处理，由调用方归类。
        return undefined;
    }
}
