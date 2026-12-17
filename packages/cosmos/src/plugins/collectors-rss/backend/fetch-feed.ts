/**
 * 订阅源的 HTTP 抓取：条件请求头、超时、响应体上限、重定向守卫、字符集识别与失败分类。
 *
 * 返回值从不带请求头或完整 URL（URL 查询串里可能有令牌），失败说明只写类别。
 */

// 用 node:util 的 TextDecoder：Bun 的全局类型把标签收窄成三个值，而运行时支持 GBK、Big5、Shift_JIS 等全部 WHATWG 标签。
import {TextDecoder} from "node:util";

import {defaultHostClassifier} from "./host-guard";
import type {HostClassifier} from "./host-guard";

export const MAX_FEED_BODY_BYTES = 5 * 1024 * 1024;
/** 最多跟随的重定向跳数。 */
export const MAX_REDIRECTS = 5;
/** `Retry-After` 的上限：对方一个响应不能让定时采集停到几天以后。 */
export const MAX_RETRY_AFTER_MS = 24 * 3_600_000;

export interface FetchFeedOptions {
    /** 每次请求（含每一跳重定向）都经它发出，所以出站路径（代理或回环直连）按每一跳的目标重新选择。 */
    readonly fetch: typeof fetch;
    readonly url: string;
    readonly authHeader: string | null;
    readonly etag: string | null;
    readonly lastModified: string | null;
    readonly timeoutMs: number;
    /** 判断主机是否属于本机或内网；缺省按字面地址与 DNS 解析结果判断。 */
    readonly isInternalHost?: HostClassifier;
}

export type FetchFeedOutcome =
    | {readonly kind: "ok"; readonly body: string; readonly etag: string | null; readonly lastModified: string | null; readonly latencyMs: number}
    | {readonly kind: "not_modified"; readonly latencyMs: number}
    | {readonly kind: "http_error"; readonly status: number; readonly retryAfterMs: number | null; readonly latencyMs: number}
    | {readonly kind: "network_error"; readonly reason: string; readonly latencyMs: number};

/** `Retry-After` 可以是秒数或 HTTP 日期；结果不超过 `MAX_RETRY_AFTER_MS`。 */
export function parseRetryAfter(raw: string | null, nowMs: number): number | null {
    if (raw === null) return null;
    const seconds = Number(raw);
    if (Number.isFinite(seconds) && seconds >= 0) return Math.min(MAX_RETRY_AFTER_MS, Math.round(seconds * 1000));
    const date = Date.parse(raw);
    return Number.isFinite(date) ? Math.min(MAX_RETRY_AFTER_MS, Math.max(0, date - nowMs)) : null;
}

const XML_DECLARED_ENCODING = /^\s*<\?xml[^>]*?\sencoding\s*=\s*["']([A-Za-z0-9._:-]+)["']/u;

function tryDecoder(label: string | null | undefined): TextDecoder | null {
    if (label === null || label === undefined || label === "") return null;
    try {
        return new TextDecoder(label.trim());
    } catch {
        return null;
    }
}

/**
 * 解码订阅源字节：依次看字节序标记、`Content-Type` 的 charset、XML 声明里的 encoding，都没有或标签无效就按 UTF-8。
 * 中文站点常见 GBK 与 GB18030，一律按 UTF-8 读会让标题与正文成乱码并进入去重指纹和全文索引。
 */
export function decodeFeedBytes(bytes: Uint8Array, contentType: string | null): string {
    if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) return new TextDecoder("utf-8").decode(bytes);
    if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
    if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes);
    const charset = contentType === null ? null : /;\s*charset\s*=\s*"?([^";\s]+)"?/iu.exec(contentType)?.[1];
    const fromHeader = tryDecoder(charset);
    if (fromHeader !== null) return fromHeader.decode(bytes);
    // XML 声明只含 ASCII，按 latin1 读前 1KB 即可匹配，不依赖正文真实编码。
    const probe = new TextDecoder("latin1").decode(bytes.subarray(0, 1024));
    const fromDeclaration = tryDecoder(XML_DECLARED_ENCODING.exec(probe)?.[1]);
    return (fromDeclaration ?? new TextDecoder("utf-8")).decode(bytes);
}

async function readCapped(response: Response, maxBytes: number): Promise<Uint8Array | null> {
    if (response.body === null) return new Uint8Array(0);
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
    return merged;
}

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

/** 让一个可能卡住的异步判断（DNS 解析）也受请求总超时约束。 */
function raceAbort<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
    return new Promise<T>((resolve, reject) => {
        const onAbort = (): void => reject(signal.reason);
        if (signal.aborted) return onAbort();
        signal.addEventListener("abort", onAbort, {once: true});
        work.then(resolve, reject).finally(() => signal.removeEventListener("abort", onAbort));
    });
}

export async function fetchFeed(options: FetchFeedOptions): Promise<FetchFeedOutcome> {
    const started = Date.now();
    const baseHeaders: Record<string, string> = {
        accept: "application/rss+xml, application/atom+xml, application/feed+json, application/json, application/xml;q=0.9, text/xml;q=0.8, */*;q=0.5",
        "user-agent": "Cosmos/0.1 (+local feed reader)",
    };
    if (options.etag !== null) baseHeaders["if-none-match"] = options.etag;
    if (options.lastModified !== null) baseHeaders["if-modified-since"] = options.lastModified;
    const classify = options.isInternalHost ?? defaultHostClassifier;
    const signal = AbortSignal.timeout(options.timeoutMs);

    try {
        let current = new URL(options.url);
        // 起始地址本身在本机或内网时（用户配置的本机 RSSHub），同类跳转是用户自己的网络，不拦；
        // 起始地址在外部时，任何一跳都不许落到本机或内网，否则外部站点能借 30x 打到本机服务。
        const startedInternal = await raceAbort(Promise.resolve(classify(current.hostname)), signal);
        let response: Response;
        for (let hop = 0; ; hop += 1) {
            const headers = {...baseHeaders};
            // 鉴权头只发给用户配置的源站，不跟着跳转带到别的来源。
            if (options.authHeader !== null && current.origin === new URL(options.url).origin) headers["authorization"] = options.authHeader;
            // 手动跟随：每一跳都经 `options.fetch`，由它按这一跳的目标重新选择出站路径。
            response = await options.fetch(current.href, {headers, redirect: "manual", signal});
            const location = REDIRECT_STATUSES.has(response.status) ? response.headers.get("location") : null;
            if (location === null) break;
            await response.body?.cancel();
            if (hop >= MAX_REDIRECTS) return {kind: "network_error", reason: "too_many_redirects", latencyMs: Date.now() - started};
            let next: URL;
            try {
                next = new URL(location, current);
            } catch {
                return {kind: "network_error", reason: "redirect_blocked", latencyMs: Date.now() - started};
            }
            if (next.protocol !== "http:" && next.protocol !== "https:") {
                return {kind: "network_error", reason: "redirect_blocked", latencyMs: Date.now() - started};
            }
            if (!startedInternal && await raceAbort(Promise.resolve(classify(next.hostname)), signal)) {
                return {kind: "network_error", reason: "redirect_blocked", latencyMs: Date.now() - started};
            }
            current = next;
        }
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
        const bytes = await readCapped(response, MAX_FEED_BODY_BYTES);
        if (bytes === null) return {kind: "network_error", reason: "body_too_large", latencyMs};
        return {
            kind: "ok",
            body: decodeFeedBytes(bytes, response.headers.get("content-type")),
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
