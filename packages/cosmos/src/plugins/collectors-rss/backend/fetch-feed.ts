/**
 * 订阅源的 HTTP 抓取：条件请求头、超时、响应体上限与失败分类。
 *
 * 返回值从不带请求头或完整 URL（URL 查询串里可能有令牌），失败说明只写类别。
 */

export const MAX_FEED_BODY_BYTES = 5 * 1024 * 1024;

export interface FetchFeedOptions {
    readonly fetch: typeof fetch;
    readonly url: string;
    readonly authHeader: string | null;
    readonly etag: string | null;
    readonly lastModified: string | null;
    readonly timeoutMs: number;
}

export type FetchFeedOutcome =
    | {readonly kind: "ok"; readonly body: string; readonly etag: string | null; readonly lastModified: string | null; readonly latencyMs: number}
    | {readonly kind: "not_modified"; readonly latencyMs: number}
    | {readonly kind: "http_error"; readonly status: number; readonly retryAfterMs: number | null; readonly latencyMs: number}
    | {readonly kind: "network_error"; readonly reason: string; readonly latencyMs: number};

/** `Retry-After` 可以是秒数或 HTTP 日期。 */
export function parseRetryAfter(raw: string | null, nowMs: number): number | null {
    if (raw === null) return null;
    const seconds = Number(raw);
    if (Number.isFinite(seconds) && seconds >= 0) return Math.round(seconds * 1000);
    const date = Date.parse(raw);
    return Number.isFinite(date) ? Math.max(0, date - nowMs) : null;
}

async function readCapped(response: Response, maxBytes: number): Promise<string | null> {
    if (response.body === null) return "";
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    for (;;) {
        const {done, value} = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > maxBytes) {
            await reader.cancel();
            return null;
        }
        chunks.push(value);
    }
    const merged = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
        merged.set(chunk, offset);
        offset += chunk.byteLength;
    }
    return new TextDecoder("utf-8").decode(merged);
}

export async function fetchFeed(options: FetchFeedOptions): Promise<FetchFeedOutcome> {
    const started = Date.now();
    const headers: Record<string, string> = {
        accept: "application/rss+xml, application/atom+xml, application/feed+json, application/json, application/xml;q=0.9, text/xml;q=0.8, */*;q=0.5",
        "user-agent": "Cosmos/0.1 (+local feed reader)",
    };
    if (options.authHeader !== null) headers["authorization"] = options.authHeader;
    if (options.etag !== null) headers["if-none-match"] = options.etag;
    if (options.lastModified !== null) headers["if-modified-since"] = options.lastModified;

    try {
        const response = await options.fetch(options.url, {
            headers,
            redirect: "follow",
            signal: AbortSignal.timeout(options.timeoutMs),
        });
        const latencyMs = Date.now() - started;
        if (response.status === 304) {
            await response.body?.cancel();
            return {kind: "not_modified", latencyMs};
        }
        if (!response.ok) {
            await response.body?.cancel();
            return {
                kind: "http_error",
                status: response.status,
                retryAfterMs: parseRetryAfter(response.headers.get("retry-after"), Date.now()),
                latencyMs,
            };
        }
        const body = await readCapped(response, MAX_FEED_BODY_BYTES);
        if (body === null) return {kind: "network_error", reason: "body_too_large", latencyMs};
        return {
            kind: "ok",
            body,
            etag: response.headers.get("etag"),
            lastModified: response.headers.get("last-modified"),
            latencyMs: Date.now() - started,
        };
    } catch (error) {
        const latencyMs = Date.now() - started;
        const name = error instanceof Error ? error.name : "Error";
        return {kind: "network_error", reason: name === "TimeoutError" ? "timeout" : "connection_failed", latencyMs};
    }
}
