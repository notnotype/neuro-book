/**
 * 本机回环的假订阅源服务器（真实 HTTP）：按路径提供 RSS / Atom / JSON Feed，支持 ETag 与 Last-Modified 条件请求、
 * 鉴权头、限流（429 + Retry-After）与可调的失败。所有请求都记录下来供断言。
 */

export interface FakeFeed {
    /** 字符串按 UTF-8 发出；要测 GBK 等其它编码时直接给字节。 */
    body: string | Uint8Array;
    contentType: string;
    etag?: string;
    lastModified?: string;
    /** 需要这个 `Authorization` 头才返回内容，否则 401。 */
    requireAuth?: string;
    /** 固定回这个状态码（如 429、500）。 */
    failWith?: {readonly status: number; readonly retryAfterSeconds?: number};
    /** 回 302 并指向这个地址（可以是别的回环端口，用来测重定向守卫）。 */
    redirectTo?: string;
    /** 收到请求后等这个 Promise 完成才回应：让测试在“请求已发出、响应未回”的窗口里改动订阅源配置。 */
    gate?: Promise<void>;
}

export interface RecordedRequest {
    readonly path: string;
    readonly headers: Readonly<Record<string, string>>;
}

export interface FakeFeedServer {
    readonly url: string;
    readonly requests: RecordedRequest[];
    set(path: string, feed: FakeFeed): void;
    stop(): void;
}

/** `hostname` 缺省 127.0.0.1；绑 127.0.0.2 等其它回环地址可以在本机上造出“另一台主机”。 */
export function startFakeFeedServer(hostname = "127.0.0.1"): FakeFeedServer {
    const feeds = new Map<string, FakeFeed>();
    const requests: RecordedRequest[] = [];
    const server = Bun.serve({
        port: 0,
        hostname,
        async fetch(request) {
            const path = new URL(request.url).pathname;
            const headers = Object.fromEntries(request.headers.entries());
            requests.push({path, headers});
            const feed = feeds.get(path);
            if (feed === undefined) return new Response("not found", {status: 404});
            if (feed.gate !== undefined) await feed.gate;
            if (feed.redirectTo !== undefined) return new Response(null, {status: 302, headers: {location: feed.redirectTo}});
            if (feed.requireAuth !== undefined && headers["authorization"] !== feed.requireAuth) {
                return new Response("unauthorized", {status: 401});
            }
            if (feed.failWith !== undefined) {
                return new Response("fail", {
                    status: feed.failWith.status,
                    headers: feed.failWith.retryAfterSeconds === undefined ? {} : {"retry-after": String(feed.failWith.retryAfterSeconds)},
                });
            }
            if (feed.etag !== undefined && headers["if-none-match"] === feed.etag) {
                return new Response(null, {status: 304});
            }
            if (feed.lastModified !== undefined && headers["if-modified-since"] === feed.lastModified) {
                return new Response(null, {status: 304});
            }
            const responseHeaders: Record<string, string> = {"content-type": feed.contentType};
            if (feed.etag !== undefined) responseHeaders["etag"] = feed.etag;
            if (feed.lastModified !== undefined) responseHeaders["last-modified"] = feed.lastModified;
            return new Response(feed.body, {headers: responseHeaders});
        },
    });
    return {
        url: `http://${hostname}:${String(server.port)}`,
        requests,
        set: (path, feed) => {
            feeds.set(path, feed);
        },
        stop: () => {
            void server.stop(true);
        },
    };
}

export function rssXml(items: ReadonlyArray<{readonly guid: string; readonly title: string; readonly description: string; readonly link?: string; readonly pubDate?: string}>, title = "Fake Wire"): string {
    const body = items.map((item) => `<item><guid>${item.guid}</guid><title>${item.title}</title><link>${item.link ?? `https://example.test/${item.guid}`}</link><description><![CDATA[${item.description}]]></description><pubDate>${item.pubDate ?? "Wed, 16 Dec 2026 08:00:00 GMT"}</pubDate></item>`).join("");
    return `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>${title}</title>${body}</channel></rss>`;
}
