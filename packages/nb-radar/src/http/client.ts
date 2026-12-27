/**
 * 直连 HTTP / 移动 SSR / 宽容 TLS 传输客户端（docs/specs/radar/data-layer.md 输出 4、5、失败码 9）。
 *
 * 职责：
 * 1. 每域名单通道礼貌限速（缺省间隔 `800ms–1500ms`，测试可注入虚拟时钟与 `0ms` 间隔）；
 * 2. 监听 `AbortSignal`，排队请求收到中止后立即以 `cancelled` 离队并清理监听器；
 * 3. 遵循 `nbook.network` 代理选路回调 `getProxyRoute`：当 `tolerant-tls` 等传输层不支持用户所选代理协议
 *    （如 `socks5://`）或选路报错时，显式返回 `kind: "proxy-unsupported"`，绝不暗自绕过代理直连目标站点；
 * 4. 识别 HTTP `202 / 403 / 412` 与验证跳转壳为 `challenge`，`429` 为 `rate-limited`，
 *    仅对 `502 / 503 / 504` 与瞬时网络闪断执行最多 2 次指数退避重试。
 */

import * as tls from "node:tls";
import {TextDecoder as NodeTextDecoder} from "node:util";
import {gunzipSync, inflateSync} from "node:zlib";

import type {RadarHttpExecutor, RadarHttpRequestInit, RadarHttpResult} from "../contracts";
import {TolerantHttpError, tolerantTlsRequest} from "../providers/qimao/tolerant-tls-client";

export interface RadarClock {
    now(): number;
    timezone?(): string;
    sleep(ms: number, signal?: AbortSignal): Promise<void>;
}

export function createSystemRadarClock(timeZone?: string): RadarClock {
    const resolvedTz = timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Shanghai";
    return {
        now: () => Date.now(),
        timezone: () => resolvedTz,
        sleep: (ms: number, signal?: AbortSignal): Promise<void> => {
            if (signal?.aborted) return Promise.reject(createAbortError());
            if (ms <= 0) return Promise.resolve();
            return new Promise<void>((resolve, reject) => {
                let settled = false;
                const onAbort = (): void => {
                    if (settled) return;
                    settled = true;
                    clearTimeout(timer);
                    reject(createAbortError());
                };
                const timer = setTimeout(() => {
                    if (settled) return;
                    settled = true;
                    signal?.removeEventListener("abort", onAbort);
                    resolve();
                }, ms);
                signal?.addEventListener("abort", onAbort, {once: true});
            });
        },
    };
}

function createAbortError(): Error {
    const err = new Error("The operation was aborted");
    err.name = "AbortError";
    return err;
}

export function isAbortError(error: unknown): boolean {
    return error instanceof Error && (error.name === "AbortError" || /aborted/iu.test(error.message));
}

export type DirectHttpRequestOptions = RadarHttpRequestInit;
export type DirectHttpResult<T> = RadarHttpResult<T>;

export type ProxyRouteDecision =
    | {readonly ok: true; readonly proxy: string | false}
    | {readonly ok: false; readonly code: string; readonly message: string};

export interface DirectHttpClientOptions {
    readonly fetch?: typeof globalThis.fetch;
    readonly clock?: RadarClock;
    readonly minIntervalMs?: number;
    readonly jitterMs?: number;
    readonly defaultTimeoutMs?: number;
    readonly maxRetries?: number;
    readonly getProxyRoute?: (url: URL) => Promise<ProxyRouteDecision> | ProxyRouteDecision;
    readonly rawTlsGet?: (
        url: URL,
        headers: Readonly<Record<string, string>>,
        maxBytes: number,
        timeoutMs: number,
        signal?: AbortSignal,
        proxyUrl?: string | null,
    ) => Promise<RawHttpResponse>;
}

export interface RawHttpResponse {
    readonly status: number;
    readonly headers: Readonly<Record<string, string>>;
    readonly body: Uint8Array;
}

const DEFAULT_MAX_BYTES = 8 * 1024 * 1024;
const DEFAULT_USER_AGENT =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const CHALLENGE_URL_RE = /\/(?:passport|login|verify|captcha|sec_verify|waf)/iu;
const WAF_PROBE_HTML_RE = /\/probe\.js\?v=|sec_sdk|waf[_-]verify|_waf_|人机验证|安全验证/iu;

export class DirectHttpClient implements RadarHttpExecutor {
    private readonly fetchImpl: typeof globalThis.fetch;
    private readonly clock: RadarClock;
    private minIntervalMs: number;
    private readonly jitterMs: number;
    private readonly defaultTimeoutMs: number;
    private readonly defaultMaxRetries: number;
    private readonly getProxyRoute?: DirectHttpClientOptions["getProxyRoute"];
    private readonly rawTlsGetImpl?: DirectHttpClientOptions["rawTlsGet"];
    private readonly hostLastRequestAt = new Map<string, number>();
    private readonly hostQueues = new Map<string, Promise<void>>();
    private requestCounter = 0;

    constructor(options: DirectHttpClientOptions = {}) {
        this.fetchImpl = options.fetch ?? globalThis.fetch;
        this.clock = options.clock ?? createSystemRadarClock();
        this.minIntervalMs = Math.max(0, options.minIntervalMs ?? 800);
        this.jitterMs = Math.max(0, options.jitterMs ?? 0);
        this.defaultTimeoutMs = Math.max(500, options.defaultTimeoutMs ?? 15_000);
        this.defaultMaxRetries = Math.max(0, options.maxRetries ?? 2);
        this.getProxyRoute = options.getProxyRoute;
        this.rawTlsGetImpl = options.rawTlsGet;
    }

    setMinIntervalMs(ms: number): void {
        if (Number.isFinite(ms) && ms >= 0) {
            this.minIntervalMs = ms;
        }
    }

    async getBytes(urlText: string, options: DirectHttpRequestOptions = {}): Promise<DirectHttpResult<Uint8Array>> {
        let parsedUrl: URL;
        try {
            parsedUrl = new URL(urlText);
        } catch {
            return {ok: false, kind: "network-error", status: null, message: `invalid URL: ${urlText}`};
        }
        if (parsedUrl.protocol !== "https:" && parsedUrl.protocol !== "http:") {
            return {ok: false, kind: "network-error", status: null, message: `unsupported URL protocol: ${parsedUrl.protocol}`};
        }
        if (options.allowedHosts !== undefined && !options.allowedHosts.includes(parsedUrl.hostname)) {
            return {ok: false, kind: "network-error", status: null, message: `target host ${parsedUrl.hostname} is not in allowlist`};
        }
        if (options.signal?.aborted) {
            return {ok: false, kind: "cancelled", status: null, message: "request cancelled before dispatch"};
        }

        const maxRetries = Math.min(2, Math.max(0, options.maxRetries ?? this.defaultMaxRetries));
        const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;
        const timeoutMs = options.timeoutMs ?? this.defaultTimeoutMs;

        for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
            if (options.signal?.aborted) {
                return {ok: false, kind: "cancelled", status: null, message: "request cancelled"};
            }
            if (attempt > 0) {
                const backoffMs = Math.min(4_000, Math.max(50, this.minIntervalMs) * (2 ** (attempt - 1)));
                try {
                    await this.clock.sleep(backoffMs, options.signal);
                } catch (err) {
                    if (isAbortError(err)) {
                        return {ok: false, kind: "cancelled", status: null, message: "request cancelled during retry backoff"};
                    }
                    throw err;
                }
            }

            try {
                await this.acquireHostSlot(parsedUrl.hostname, options.signal);
            } catch (err) {
                if (isAbortError(err)) {
                    return {ok: false, kind: "cancelled", status: null, message: "request cancelled while waiting in rate-limit queue"};
                }
                throw err;
            }

            const single = await this.performOnce(parsedUrl, options, maxBytes, timeoutMs);
            if (single.ok) return single;
            if (
                single.kind === "cancelled" ||
                single.kind === "challenge" ||
                single.kind === "rate-limited" ||
                single.kind === "proxy-unsupported"
            ) {
                return single;
            }
            const transientStatus = single.status === null || single.status === 502 || single.status === 503 || single.status === 504;
            if (!transientStatus || attempt >= maxRetries) {
                return single;
            }
        }

        return {ok: false, kind: "network-error", status: null, message: "exhausted retries"};
    }

    async getText(urlText: string, options: DirectHttpRequestOptions = {}): Promise<DirectHttpResult<string>> {
        const res = await this.getBytes(urlText, options);
        if (!res.ok) return res;
        const decoder = new NodeTextDecoder(options.encoding ?? "utf-8", {fatal: false});
        const text = decoder.decode(res.data);
        if (res.data.byteLength < 1024 && WAF_PROBE_HTML_RE.test(text)) {
            return {
                ok: false,
                kind: "challenge",
                status: res.status,
                message: "received WAF JS challenge shell instead of page content",
            };
        }
        return {...res, data: text};
    }

    async getJson<T = unknown>(urlText: string, options: DirectHttpRequestOptions = {}): Promise<DirectHttpResult<T>> {
        const textRes = await this.getText(urlText, options);
        if (!textRes.ok) return textRes;
        try {
            const parsed = JSON.parse(textRes.data) as T;
            return {...textRes, data: parsed};
        } catch (err) {
            return {
                ok: false,
                kind: "http-error",
                status: textRes.status,
                message: `response is not valid JSON: ${err instanceof Error ? err.message : String(err)}`,
            };
        }
    }

    private async acquireHostSlot(hostname: string, signal?: AbortSignal): Promise<void> {
        const prev = this.hostQueues.get(hostname) ?? Promise.resolve();
        let releaseGate!: () => void;
        const currentGate = new Promise<void>((resolve) => {
            releaseGate = resolve;
        });
        const chained = prev.then(() => currentGate);
        this.hostQueues.set(hostname, chained);
        // chained 要等前面的请求放行后才完成：排队中被取消时只能放开自己的门，不能提前删掉队尾，
        // 否则下一个请求会绕过仍在排队的前一个。
        void chained.then(() => {
            if (this.hostQueues.get(hostname) === chained) {
                this.hostQueues.delete(hostname);
            }
        });

        try {
            await waitForPromiseOrAbort(prev, signal);
            if (signal?.aborted) throw createAbortError();
            const lastAt = this.hostLastRequestAt.get(hostname);
            if (lastAt !== undefined && this.minIntervalMs > 0) {
                const deterministicJitter = this.jitterMs > 0
                    ? ((this.requestCounter * 137) % (this.jitterMs + 1))
                    : 0;
                const requiredWait = this.minIntervalMs + deterministicJitter;
                const elapsed = this.clock.now() - lastAt;
                if (elapsed < requiredWait) {
                    await this.clock.sleep(requiredWait - elapsed, signal);
                }
            }
            this.requestCounter += 1;
            this.hostLastRequestAt.set(hostname, this.clock.now());
        } finally {
            releaseGate();
        }
    }

    private async resolveProxyForUrl(targetUrl: URL): Promise<
        | {readonly ok: true; readonly proxyUrl: string | null}
        | {readonly ok: false; readonly message: string}
    > {
        if (this.getProxyRoute === undefined) {
            return {ok: true, proxyUrl: null};
        }
        const route = await this.getProxyRoute(targetUrl);
        if (!route.ok) {
            return {ok: false, message: `network proxy selection failed (${route.code}): ${route.message}`};
        }
        if (route.proxy === false || route.proxy === "") {
            return {ok: true, proxyUrl: null};
        }
        return {ok: true, proxyUrl: route.proxy};
    }

    private async performOnce(
        initialUrl: URL,
        options: DirectHttpRequestOptions,
        maxBytes: number,
        timeoutMs: number,
    ): Promise<DirectHttpResult<Uint8Array>> {
        const headers: Record<string, string> = {
            "User-Agent": DEFAULT_USER_AGENT,
            Accept: "text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8",
            "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
            ...options.headers,
        };

        const proxyDecision = await this.resolveProxyForUrl(initialUrl);
        if (!proxyDecision.ok) {
            return {ok: false, kind: "proxy-unsupported", status: null, message: proxyDecision.message};
        }

        if (options.transport === "tolerant-tls") {
            return this.performTolerantTlsWithRedirects(initialUrl, headers, maxBytes, timeoutMs, options, proxyDecision.proxyUrl);
        }

        if (proxyDecision.proxyUrl !== null) {
            let parsedProxy: URL;
            try {
                parsedProxy = new URL(proxyDecision.proxyUrl);
            } catch {
                return {ok: false, kind: "proxy-unsupported", status: null, message: `malformed proxy URL: ${proxyDecision.proxyUrl}`};
            }
            if (parsedProxy.protocol !== "http:" && parsedProxy.protocol !== "https:") {
                return {
                    ok: false,
                    kind: "proxy-unsupported",
                    status: null,
                    message: `direct HTTP transport does not support proxy protocol ${parsedProxy.protocol}; refusing direct bypass`,
                };
            }
        }

        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        const onParentAbort = (): void => controller.abort();
        if (options.signal?.aborted) {
            clearTimeout(timer);
            return {ok: false, kind: "cancelled", status: null, message: "request cancelled"};
        }
        options.signal?.addEventListener("abort", onParentAbort, {once: true});

        try {
            let currentUrl = initialUrl;
            for (let hop = 0; hop <= 3; hop += 1) {
                const fetchInit: RequestInit & {proxy?: string} = {
                    method: "GET",
                    headers,
                    redirect: "manual",
                    signal: controller.signal,
                    ...(proxyDecision.proxyUrl !== null ? {proxy: proxyDecision.proxyUrl} : {}),
                };
                const response = await this.fetchImpl(currentUrl.href, fetchInit);

                const responseHeaders: Record<string, string> = {};
                response.headers.forEach((v, k) => {
                    responseHeaders[k.toLowerCase()] = v;
                });

                if (response.status >= 300 && response.status < 400 && responseHeaders.location !== undefined) {
                    await response.body?.cancel();
                    const nextUrl = new URL(responseHeaders.location, currentUrl);
                    if (CHALLENGE_URL_RE.test(nextUrl.pathname)) {
                        return {ok: false, kind: "challenge", status: response.status, message: `redirected to verification/login page (${nextUrl.pathname})`};
                    }
                    if (options.allowedHosts !== undefined && !options.allowedHosts.includes(nextUrl.hostname)) {
                        return {ok: false, kind: "network-error", status: response.status, message: `redirect host ${nextUrl.hostname} is outside allowlist`};
                    }
                    currentUrl = nextUrl;
                    continue;
                }

                if (response.status === 202 || response.status === 403 || response.status === 412) {
                    await response.body?.cancel();
                    return {ok: false, kind: "challenge", status: response.status, message: `HTTP ${String(response.status)} anti-bot challenge`};
                }
                if (response.status === 429) {
                    await response.body?.cancel();
                    return {ok: false, kind: "rate-limited", status: 429, message: "HTTP 429 rate limited"};
                }
                if (response.status < 200 || response.status >= 300) {
                    await response.body?.cancel();
                    return {ok: false, kind: "http-error", status: response.status, message: `HTTP ${String(response.status)}`};
                }

                const bytes = await readResponseBodyBounded(response, maxBytes);
                return {ok: true, status: response.status, finalUrl: currentUrl.href, headers: responseHeaders, data: bytes};
            }
            return {ok: false, kind: "http-error", status: 310, message: "too many redirects"};
        } catch (err) {
            if (options.signal?.aborted) {
                return {ok: false, kind: "cancelled", status: null, message: "request cancelled"};
            }
            const msg = err instanceof Error ? err.message : String(err);
            return {ok: false, kind: "network-error", status: null, message: msg};
        } finally {
            clearTimeout(timer);
            options.signal?.removeEventListener("abort", onParentAbort);
        }
    }

    private async performTolerantTlsWithRedirects(
        initialUrl: URL,
        headers: Readonly<Record<string, string>>,
        maxBytes: number,
        timeoutMs: number,
        options: DirectHttpRequestOptions,
        proxyUrl: string | null,
    ): Promise<DirectHttpResult<Uint8Array>> {
        if (proxyUrl !== null) {
            let parsedProxy: URL;
            try {
                parsedProxy = new URL(proxyUrl);
            } catch {
                return {ok: false, kind: "proxy-unsupported", status: null, message: `malformed proxy URL: ${proxyUrl}`};
            }
            if (parsedProxy.protocol !== "http:" && parsedProxy.protocol !== "https:") {
                return {
                    ok: false,
                    kind: "proxy-unsupported",
                    status: null,
                    message: `tolerant-tls transport does not support proxy protocol ${parsedProxy.protocol}; refusing direct bypass`,
                };
            }
        }

        if (this.rawTlsGetImpl !== undefined) {
            try {
                let currentUrl = initialUrl;
                for (let hop = 0; hop <= 3; hop += 1) {
                    const res = await this.rawTlsGetImpl(currentUrl, headers, maxBytes, timeoutMs, options.signal, proxyUrl);
                    if (res.status >= 300 && res.status < 400 && res.headers.location !== undefined) {
                        const nextUrl = new URL(res.headers.location, currentUrl);
                        if (CHALLENGE_URL_RE.test(nextUrl.pathname)) {
                            return {ok: false, kind: "challenge", status: res.status, message: `redirected to verification/login page (${nextUrl.pathname})`};
                        }
                        if (options.allowedHosts !== undefined && !options.allowedHosts.includes(nextUrl.hostname)) {
                            return {ok: false, kind: "network-error", status: res.status, message: `redirect host ${nextUrl.hostname} is outside allowlist`};
                        }
                        currentUrl = nextUrl;
                        continue;
                    }
                    if (res.status === 202 || res.status === 403 || res.status === 412) {
                        return {ok: false, kind: "challenge", status: res.status, message: `HTTP ${String(res.status)} anti-bot challenge`};
                    }
                    if (res.status === 429) {
                        return {ok: false, kind: "rate-limited", status: 429, message: "HTTP 429 rate limited"};
                    }
                    if (res.status < 200 || res.status >= 300) {
                        return {ok: false, kind: "http-error", status: res.status, message: `HTTP ${String(res.status)}`};
                    }
                    return {ok: true, status: res.status, finalUrl: currentUrl.href, headers: res.headers, data: res.body};
                }
                return {ok: false, kind: "http-error", status: 310, message: "too many redirects"};
            } catch (err) {
                if (options.signal?.aborted || isAbortError(err)) {
                    return {ok: false, kind: "cancelled", status: null, message: "request cancelled"};
                }
                return {ok: false, kind: "network-error", status: null, message: err instanceof Error ? err.message : String(err)};
            }
        }

        try {
            const res = await tolerantTlsRequest(initialUrl, {
                method: "GET",
                headers,
                maxBytes,
                timeoutMs,
                signal: options.signal,
                proxyUrl,
                validateRedirect: (nextUrl) => {
                    if (CHALLENGE_URL_RE.test(nextUrl.pathname)) {
                        return `CHALLENGE_REDIRECT:${nextUrl.pathname}`;
                    }
                    if (options.allowedHosts !== undefined && !options.allowedHosts.includes(nextUrl.hostname)) {
                        return `redirect host ${nextUrl.hostname} is outside allowlist`;
                    }
                    return null;
                },
            });
            if (res.status === 202 || res.status === 403 || res.status === 412) {
                return {ok: false, kind: "challenge", status: res.status, message: `HTTP ${String(res.status)} anti-bot challenge`};
            }
            if (res.status === 429) {
                return {ok: false, kind: "rate-limited", status: 429, message: "HTTP 429 rate limited"};
            }
            if (res.status < 200 || res.status >= 300) {
                return {ok: false, kind: "http-error", status: res.status, message: `HTTP ${String(res.status)}`};
            }
            return {
                ok: true,
                status: res.status,
                finalUrl: res.finalUrl,
                headers: res.headers,
                data: res.body,
            };
        } catch (err) {
            if (options.signal?.aborted || isAbortError(err) || (err instanceof TolerantHttpError && err.code === "ABORTED")) {
                return {ok: false, kind: "cancelled", status: null, message: "request cancelled"};
            }
            if (err instanceof TolerantHttpError && err.code === "REDIRECT_ERROR" && err.message.startsWith("CHALLENGE_REDIRECT:")) {
                return {ok: false, kind: "challenge", status: 302, message: err.message};
            }
            if (err instanceof TolerantHttpError && err.code === "PROXY_ERROR") {
                return {ok: false, kind: "network-error", status: null, message: err.message};
            }
            return {ok: false, kind: "network-error", status: null, message: err instanceof Error ? err.message : String(err)};
        }
    }
}

async function waitForPromiseOrAbort(promise: Promise<void>, signal?: AbortSignal): Promise<void> {
    if (signal === undefined) {
        await promise;
        return;
    }
    if (signal.aborted) throw createAbortError();
    await new Promise<void>((resolve, reject) => {
        let settled = false;
        const onAbort = (): void => {
            if (settled) return;
            settled = true;
            reject(createAbortError());
        };
        signal.addEventListener("abort", onAbort, {once: true});
        promise.then(
            () => {
                if (settled) return;
                settled = true;
                signal.removeEventListener("abort", onAbort);
                resolve();
            },
            (err) => {
                if (settled) return;
                settled = true;
                signal.removeEventListener("abort", onAbort);
                reject(err);
            },
        );
    });
}

async function readResponseBodyBounded(response: Response, maxBytes: number): Promise<Uint8Array> {
    if (response.body === null) return new Uint8Array(0);
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    try {
        while (true) {
            const {done, value} = await reader.read();
            if (done) break;
            if (value !== undefined) {
                total += value.byteLength;
                if (total > maxBytes) {
                    await reader.cancel();
                    throw new Error(`HTTP response exceeded maxBytes (${String(maxBytes)})`);
                }
                chunks.push(value);
            }
        }
    } finally {
        reader.releaseLock();
    }
    if (chunks.length === 1) return chunks[0]!;
    const out = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
        out.set(chunk, offset);
        offset += chunk.byteLength;
    }
    return out;
}

/**
 * 展开 HTTP/1.1 响应头中的 RFC 7230 废弃折行（`obs-fold`：`\r\n` 后紧跟空格或制表符），
 * 并解码 `Transfer-Encoding: chunked` 与 `gzip` / `deflate`。
 */
export function parseRawHttp1Response(rawBuffer: Uint8Array, maxBytes: number = DEFAULT_MAX_BYTES): RawHttpResponse {
    let headerEnd = -1;
    for (let i = 0; i + 3 < rawBuffer.byteLength; i += 1) {
        if (rawBuffer[i] === 13 && rawBuffer[i + 1] === 10 && rawBuffer[i + 2] === 13 && rawBuffer[i + 3] === 10) {
            headerEnd = i;
            break;
        }
    }
    if (headerEnd < 0) throw new Error("malformed HTTP/1.1 response: missing header terminator");

    const rawHeaderText = new NodeTextDecoder("latin1").decode(rawBuffer.subarray(0, headerEnd));
    const unfolded = rawHeaderText.replace(/\r\n[ \t]+/gu, " ");
    const lines = unfolded.split("\r\n");
    const statusMatch = /^HTTP\/1\.[01]\s+(\d{3})\b/u.exec(lines[0] ?? "");
    if (statusMatch === null) throw new Error(`malformed HTTP status line: ${lines[0] ?? ""}`);
    const status = Number(statusMatch[1]);

    const headers: Record<string, string> = {};
    for (const line of lines.slice(1)) {
        const colon = line.indexOf(":");
        if (colon <= 0) continue;
        const key = line.slice(0, colon).trim().toLowerCase();
        const val = line.slice(colon + 1).trim();
        headers[key] = headers[key] !== undefined ? `${headers[key]}, ${val}` : val;
    }

    let bodySlice = rawBuffer.subarray(headerEnd + 4);
    if (headers["transfer-encoding"]?.toLowerCase().includes("chunked") === true) {
        bodySlice = decodeChunkedBody(bodySlice, maxBytes);
    } else if (bodySlice.byteLength > maxBytes) {
        throw new Error(`HTTP response exceeded maxBytes (${String(maxBytes)})`);
    }

    const contentEncoding = headers["content-encoding"]?.toLowerCase() ?? "";
    let decodedBody = bodySlice;
    if (contentEncoding.includes("gzip")) {
        decodedBody = new Uint8Array(gunzipSync(bodySlice, {maxOutputLength: maxBytes}));
    } else if (contentEncoding.includes("deflate")) {
        decodedBody = new Uint8Array(inflateSync(bodySlice, {maxOutputLength: maxBytes}));
    }
    return {status, headers, body: decodedBody};
}

function decodeChunkedBody(src: Uint8Array, maxBytes: number): Uint8Array {
    const chunks: Uint8Array[] = [];
    let total = 0;
    let pos = 0;
    const ascii = new NodeTextDecoder("latin1");

    while (pos < src.byteLength) {
        let lineEnd = -1;
        for (let i = pos; i + 1 < src.byteLength; i += 1) {
            if (src[i] === 13 && src[i + 1] === 10) {
                lineEnd = i;
                break;
            }
        }
        if (lineEnd < 0) break;
        const sizeToken = ascii.decode(src.subarray(pos, lineEnd)).split(";")[0]?.trim() ?? "";
        const chunkSize = Number.parseInt(sizeToken, 16);
        if (!Number.isFinite(chunkSize) || chunkSize < 0) {
            throw new Error(`invalid chunk size in HTTP response: ${sizeToken}`);
        }
        pos = lineEnd + 2;
        if (chunkSize === 0) break;
        if (pos + chunkSize > src.byteLength) {
            throw new Error("truncated chunked HTTP response body");
        }
        total += chunkSize;
        if (total > maxBytes) {
            throw new Error(`chunked HTTP response exceeded maxBytes (${String(maxBytes)})`);
        }
        chunks.push(src.subarray(pos, pos + chunkSize));
        pos += chunkSize + 2;
    }

    const out = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
        out.set(chunk, offset);
        offset += chunk.byteLength;
    }
    return out;
}

export function rawTlsHttpsGet(
    url: URL,
    headers: Readonly<Record<string, string>>,
    maxBytes: number,
    timeoutMs: number,
    signal?: AbortSignal,
): Promise<RawHttpResponse> {
    if (signal?.aborted) return Promise.reject(createAbortError());
    const port = url.port !== "" ? Number(url.port) : 443;
    const pathWithQuery = `${url.pathname || "/"}${url.search}`;

    return new Promise<RawHttpResponse>((resolve, reject) => {
        let settled = false;
        const chunks: Buffer[] = [];
        let totalRawBytes = 0;
        const rawCap = maxBytes + 128 * 1024;

        const finish = (fn: () => void): void => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            signal?.removeEventListener("abort", onAbort);
            fn();
        };

        const socket = tls.connect(
            {
                host: url.hostname,
                port,
                servername: url.hostname,
            },
            () => {
                const headerLines = [
                    `GET ${pathWithQuery} HTTP/1.1`,
                    `Host: ${url.host}`,
                    "Connection: close",
                    "Accept-Encoding: gzip, deflate",
                ];
                for (const [k, v] of Object.entries(headers)) {
                    const lower = k.toLowerCase();
                    if (lower === "host" || lower === "connection" || lower === "accept-encoding") continue;
                    headerLines.push(`${k}: ${v.replace(/[\r\n]+/gu, " ")}`);
                }
                headerLines.push("", "");
                socket.write(headerLines.join("\r\n"));
            },
        );

        const onAbort = (): void => {
            socket.destroy();
            finish(() => reject(createAbortError()));
        };
        signal?.addEventListener("abort", onAbort, {once: true});

        const timer = setTimeout(() => {
            socket.destroy();
            finish(() => reject(new Error(`TLS HTTP GET timed out after ${String(timeoutMs)}ms`)));
        }, timeoutMs);

        socket.on("data", (chunk: Buffer) => {
            totalRawBytes += chunk.byteLength;
            if (totalRawBytes > rawCap) {
                socket.destroy();
                finish(() => reject(new Error(`TLS HTTP response exceeded raw byte cap (${String(rawCap)})`)));
                return;
            }
            chunks.push(chunk);
        });

        socket.on("end", () => {
            finish(() => {
                try {
                    const merged = new Uint8Array(Buffer.concat(chunks));
                    resolve(parseRawHttp1Response(merged, maxBytes));
                } catch (err) {
                    reject(err);
                }
            });
        });

        socket.on("error", (err) => {
            finish(() => reject(err));
        });
    });
}
