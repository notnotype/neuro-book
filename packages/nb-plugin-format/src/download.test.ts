/**
 * 下载（download.ts，plugin-sources 输出 3 到 5）：镜像的每一跳、只替换一次、地址的信任分级、重定向、校验与上限、截止与中止。
 * `fetch` 用能记下每次请求的替身：地址与选项是这个模块对外的全部可观察行为。
 */

import {createHash} from "node:crypto";

import {describe, expect, it} from "bun:test";

import {download, retryAtOf} from "./download";
import type {DownloadOptions, SourceFetch} from "./download";

const text = (value: string): Uint8Array => new TextEncoder().encode(value);
const sha256Of = (value: string): string => createHash("sha256").update(value).digest("hex");

type Reply = Response | Error | ((signal: AbortSignal | null | undefined) => Promise<Response>);

/** 按请求的次序给应答；记下每次请求的地址与选项。 */
function script(...replies: Reply[]): {readonly fetch: SourceFetch; readonly urls: string[]; readonly inits: Array<RequestInit | undefined>} {
    const urls: string[] = [];
    const inits: Array<RequestInit | undefined> = [];
    const fetcher: SourceFetch = async (input, init) => {
        urls.push(input);
        inits.push(init);
        const reply = replies[urls.length - 1];
        if (reply === undefined) throw new Error(`没有为第 ${String(urls.length)} 次请求准备应答：${input}`);
        if (reply instanceof Error) throw reply;
        return typeof reply === "function" ? await reply(init?.signal) : reply;
    };
    return {fetch: fetcher, urls, inits};
}

const redirect = (to: string, status = 302): Response => new Response(null, {status, headers: {location: to}});
const ok = (body: string, headers: Record<string, string> = {}): Response => new Response(body, {status: 200, headers});

function options(fetcher: SourceFetch, extra: Partial<DownloadOptions> = {}): DownloadOptions {
    return {fetch: fetcher, mirrors: [], limit: 1024, trust: "remote", ...extra};
}

describe("镜像", () => {
    it("按最长前缀替换第一跳的地址", async () => {
        const replies = script(ok("x"));
        const result = await download("https://github.com/o/r/releases.atom", options(replies.fetch, {
            mirrors: [{from: "https://github.com/", to: "https://m1.example/"}, {from: "https://github.com/o/r/", to: "https://m2.example/p/"}],
        }));
        expect(result.ok).toBe(true);
        expect(replies.urls).toEqual(["https://m2.example/p/releases.atom"]);
    });

    it("重定向的每一跳也过一遍镜像表，选路也是每一跳重新来", async () => {
        const replies = script(redirect("https://objects.example/file.zip"), redirect("https://cdn.example/final"), ok("body"));
        const result = await download("https://github.com/o/r/a", options(replies.fetch, {
            mirrors: [
                {from: "https://github.com/", to: "https://m1.example/"},
                {from: "https://objects.example/", to: "https://m2.example/"},
                {from: "https://cdn.example/", to: "https://m3.example/"},
            ],
        }));
        expect(result.ok && result.url).toBe("https://cdn.example/final");
        expect(replies.urls).toEqual(["https://m1.example/o/r/a", "https://m2.example/file.zip", "https://m3.example/final"]);
    });

    it("同一次下载里每个前缀至多替换一次：镜像把地址改成还带着同一前缀的形式时不会套下去", async () => {
        const replies = script(redirect("https://github.com/o/r/second"), ok("body"));
        const result = await download("https://github.com/o/r/first", options(replies.fetch, {mirrors: [{from: "https://github.com/", to: "https://github.com/proxy/"}]}));
        expect(result.ok).toBe(true);
        expect(replies.urls).toEqual(["https://github.com/proxy/o/r/first", "https://github.com/o/r/second"]);
    });

    it("重定向的相对地址按这一跳实际请求的地址解析", async () => {
        const replies = script(redirect("/a/b"), ok("body"));
        await download("https://github.com/x", options(replies.fetch, {mirrors: [{from: "https://github.com/", to: "https://m.example/gh/"}]}));
        expect(replies.urls).toEqual(["https://m.example/gh/x", "https://m.example/a/b"]);
    });

    it("镜像的 to 按用户的规则再查一遍：http 只许回环与私网地址", async () => {
        const allowed = script(ok("x"));
        expect((await download("https://github.com/a", options(allowed.fetch, {mirrors: [{from: "https://github.com/", to: "http://192.168.1.5:8080/"}]}))).ok).toBe(true);
        expect(allowed.urls).toEqual(["http://192.168.1.5:8080/a"]);
        const refused = script(ok("x"));
        const result = await download("https://github.com/a", options(refused.fetch, {mirrors: [{from: "https://github.com/", to: "http://mirror.example/"}]}));
        expect(result).toMatchObject({ok: false, code: "source-invalid"});
        expect(refused.urls).toEqual([]);
    });

    it("没有命中的前缀时原样请求", async () => {
        const replies = script(ok("x"));
        await download("https://other.example/a", options(replies.fetch, {mirrors: [{from: "https://github.com/", to: "https://m.example/"}]}));
        expect(replies.urls).toEqual(["https://other.example/a"]);
    });
});

describe("地址的信任分级", () => {
    it("user：https 都发，http 只许回环与私网地址；不合格的请求根本不发", async () => {
        const replies = script(ok("x"), ok("x"));
        expect((await download("https://example.com/a", options(replies.fetch, {trust: "user"}))).ok).toBe(true);
        expect((await download("http://127.0.0.1:9000/a", options(replies.fetch, {trust: "user"}))).ok).toBe(true);
        const refused = script();
        expect(await download("http://example.com/a", options(refused.fetch, {trust: "user"}))).toMatchObject({ok: false, code: "source-invalid"});
        expect(refused.urls).toEqual([]);
    });

    it("remote：http 与字面回环、私网主机都不发", async () => {
        const replies = script();
        for (const url of ["http://github.com/a", "https://127.0.0.1/a", "https://[::1]/a", "https://10.0.0.1/a", "http://127.0.0.1:9000/a", "https://localhost/a"]) {
            expect({url, result: await download(url, options(replies.fetch))}).toMatchObject({result: {ok: false, code: "source-invalid"}});
        }
        expect(replies.urls).toEqual([]);
    });

    it("应答里的重定向地址一律按 remote：指向私网、回环或 http 的被拒，第一跳是 user 也一样", async () => {
        for (const target of ["https://169.254.169.254/latest/meta-data", "https://127.0.0.1:8080/x", "http://example.com/x", "https://[fd00::1]/x"]) {
            const replies = script(redirect(target), ok("secret"));
            const result = await download("http://127.0.0.1:9000/a", options(replies.fetch, {trust: "user"}));
            expect({target, result}).toMatchObject({result: {ok: false, code: "source-invalid"}});
            expect(replies.urls).toEqual(["http://127.0.0.1:9000/a"]);
        }
    });

    it("不许从 https 重定向到 http，哪怕按用户的规则这个 http 地址本来能发", async () => {
        const replies = script(redirect("http://127.0.0.1:9000/x"), ok("secret"));
        const result = await download("https://example.com/a", options(replies.fetch, {relaxRemote: true}));
        expect(result).toMatchObject({ok: false, code: "source-invalid"});
        expect(!result.ok && result.detail).toContain("https 跳到 http");
        expect(replies.urls).toEqual(["https://example.com/a"]);
    });

    it("relaxRemote 只给测试：应答里的回环 http 地址也能跟", async () => {
        const replies = script(redirect("http://127.0.0.1:9000/x"), ok("body"));
        expect((await download("http://127.0.0.1:9000/a", options(replies.fetch, {trust: "user", relaxRemote: true}))).ok).toBe(true);
        expect(replies.urls).toEqual(["http://127.0.0.1:9000/a", "http://127.0.0.1:9000/x"]);
    });

    it("地址里带口令的不发", async () => {
        const replies = script();
        expect(await download("https://user:pass@example.com/a", options(replies.fetch, {trust: "user"}))).toMatchObject({ok: false, code: "source-invalid"});
        expect(replies.urls).toEqual([]);
    });
});

describe("重定向", () => {
    it("至多跟 5 跳；第 6 次重定向报 source-unreachable", async () => {
        const five = script(...Array.from({length: 5}, (_, index) => redirect(`https://example.com/${String(index + 1)}`)), ok("done"));
        expect((await download("https://example.com/0", options(five.fetch))).ok).toBe(true);
        const six = script(...Array.from({length: 6}, (_, index) => redirect(`https://example.com/${String(index + 1)}`)), ok("done"));
        expect(await download("https://example.com/0", options(six.fetch))).toMatchObject({ok: false, code: "source-unreachable", cause: "redirects"});
        expect(six.urls).toHaveLength(6);
    });

    it("手动跟：请求选项里是 redirect: manual，附加的头每一跳都带上", async () => {
        const replies = script(redirect("https://example.com/b"), ok("x"));
        await download("https://example.com/a", options(replies.fetch, {headers: {"If-None-Match": "\"v1\""}}));
        expect(replies.inits.map((init) => init?.redirect)).toEqual(["manual", "manual"]);
        expect(replies.inits.map((init) => init?.headers)).toEqual([{"If-None-Match": "\"v1\""}, {"If-None-Match": "\"v1\""}]);
    });

    it("没有 Location 的重定向报 source-unreachable", async () => {
        const replies = script(new Response(null, {status: 302}));
        expect(await download("https://example.com/a", options(replies.fetch))).toMatchObject({ok: false, code: "source-unreachable", cause: "status", status: 302});
    });
});

describe("校验与上限", () => {
    it("边收边算 sha256：与期望相同时交回字节与摘要", async () => {
        const replies = script(ok("hello"));
        const result = await download("https://example.com/a", options(replies.fetch, {sha256: sha256Of("hello")}));
        expect(result).toMatchObject({ok: true, status: 200, sha256: sha256Of("hello")});
        expect(result.ok && new TextDecoder().decode(result.bytes)).toBe("hello");
    });

    it("sha256 不符是 checksum-mismatch；应答带 Content-Encoding 时说明里写出来", async () => {
        const plain = await download("https://example.com/a", options(script(ok("hello")).fetch, {sha256: sha256Of("other")}));
        expect(plain).toMatchObject({ok: false, code: "checksum-mismatch"});
        expect(!plain.ok && plain.detail).not.toContain("Content-Encoding");
        const encoded = await download("https://example.com/a", options(script(ok("hello", {"content-encoding": "gzip"})).fetch, {sha256: sha256Of("other")}));
        expect(encoded).toMatchObject({ok: false, code: "checksum-mismatch"});
        expect(!encoded.ok && encoded.detail).toContain("Content-Encoding: gzip");
    });

    it("期望的 sha256 大小写不敏感", async () => {
        const result = await download("https://example.com/a", options(script(ok("hello")).fetch, {sha256: sha256Of("hello").toUpperCase()}));
        expect(result.ok).toBe(true);
    });

    it("应答的 Content-Length 超过上限时不读正文", async () => {
        let read = false;
        const body = new ReadableStream<Uint8Array>({pull() { read = true; }}, {highWaterMark: 0});
        const response = new Response(body, {status: 200, headers: {"content-length": "5000"}});
        expect(await download("https://example.com/a", options(script(response).fetch, {limit: 1000}))).toMatchObject({ok: false, code: "source-unreachable", cause: "too-large"});
        expect(read).toBe(false);
    });

    it("没有 Content-Length 的流读到超限就中止，不读完", async () => {
        let pulls = 0;
        const body = new ReadableStream<Uint8Array>({
            pull(controller) {
                pulls += 1;
                controller.enqueue(new Uint8Array(400));
                if (pulls > 100) controller.close();
            },
        });
        const result = await download("https://example.com/a", options(script(new Response(body, {status: 200})).fetch, {limit: 1000}));
        expect(result).toMatchObject({ok: false, code: "source-unreachable", cause: "too-large"});
        expect(pulls).toBeLessThan(10);
    });

    it("正好等于上限的应答收下", async () => {
        const result = await download("https://example.com/a", options(script(ok("x".repeat(1024))).fetch));
        expect(result.ok && result.bytes.length).toBe(1024);
    });
});

describe("HEAD", () => {
    it("只问在不在：应答声明的大小超过上限也不算超限，没有摘要；每一跳都用 HEAD", async () => {
        const reply = new Response(null, {status: 200, headers: {"content-length": "5000", etag: "\"v1\""}});
        const {fetch, inits} = script(redirect("https://cdn.example.com/a"), reply);
        const result = await download("https://example.com/a", options(fetch, {limit: 1000, method: "HEAD", sha256: sha256Of("别的内容")}));
        expect(result).toMatchObject({ok: true, status: 200, sha256: null, etag: "\"v1\"", url: "https://cdn.example.com/a"});
        expect(result.ok && result.bytes.length).toBe(0);
        expect(inits.map((init) => init?.method)).toEqual(["HEAD", "HEAD"]);
    });

    it("不存在的地址照样是 source-not-found", async () => {
        const result = await download("https://example.com/a", options(script(new Response(null, {status: 404})).fetch, {method: "HEAD"}));
        expect(result).toMatchObject({ok: false, code: "source-not-found"});
    });
});

describe("注入的 fetch 看到的地址", () => {
    it("不配镜像时第一跳与重定向交给 fetch 的就是逻辑地址：调用方能在外层按主机放行或改道", async () => {
        const {fetch, urls} = script(redirect("https://objects.example.net/file"), redirect("/final"), ok("body"));
        const result = await download("https://GitHub.com:443/o/r/releases.atom", options(fetch));
        expect(urls).toEqual(["https://github.com/o/r/releases.atom", "https://objects.example.net/file", "https://objects.example.net/final"]);
        expect(result.ok && result.url).toBe("https://objects.example.net/final");
    });
});

describe("状态码", () => {
    it("304 交回空正文与 ETag", async () => {
        const result = await download("https://example.com/a", options(script(new Response(null, {status: 304, headers: {etag: "\"v2\""}})).fetch, {headers: {"If-None-Match": "\"v2\""}}));
        expect(result).toMatchObject({ok: true, status: 304, sha256: null, etag: "\"v2\""});
        expect(result.ok && result.bytes.length).toBe(0);
    });

    it("200 带 ETag 时交回", async () => {
        const result = await download("https://example.com/a", options(script(ok("x", {etag: "W/\"abc\""})).fetch));
        expect(result.ok && result.etag).toBe("W/\"abc\"");
    });

    it("404 与 410 是 source-not-found", async () => {
        expect(await download("https://example.com/a", options(script(new Response("no", {status: 404})).fetch))).toMatchObject({ok: false, code: "source-not-found", status: 404});
        expect(await download("https://example.com/a", options(script(new Response("gone", {status: 410})).fetch))).toMatchObject({ok: false, code: "source-not-found"});
    });

    it("429，以及带 Retry-After 的 403，是 rate-limited 并给出恢复时刻", async () => {
        const now = (): number => Date.parse("2026-12-08T10:00:00Z");
        const limited = await download("https://example.com/a", options(script(new Response("slow down", {status: 429, headers: {"retry-after": "120"}})).fetch, {now}));
        expect(limited).toMatchObject({ok: false, code: "rate-limited", status: 429, retryAt: "2026-12-08T10:02:00.000Z"});
        const forbidden = await download("https://example.com/a", options(script(new Response("abuse", {status: 403, headers: {"retry-after": "60"}})).fetch, {now}));
        expect(forbidden).toMatchObject({ok: false, code: "rate-limited", status: 403, retryAt: "2026-12-08T10:01:00.000Z"});
        const bare = await download("https://example.com/a", options(script(new Response("", {status: 429})).fetch, {now}));
        expect(bare).toMatchObject({ok: false, code: "rate-limited", retryAt: null});
    });

    it("没有 Retry-After 的 403 与别的错误状态是 source-unreachable", async () => {
        expect(await download("https://example.com/a", options(script(new Response("", {status: 403})).fetch))).toMatchObject({ok: false, code: "source-unreachable", cause: "status", status: 403});
        expect(await download("https://example.com/a", options(script(new Response("", {status: 503})).fetch))).toMatchObject({ok: false, code: "source-unreachable", status: 503});
    });

    it("retryAtOf 读秒数与 HTTP 日期，读不懂的为 null", () => {
        const now = Date.parse("2026-12-08T10:00:00Z");
        expect(retryAtOf("30", now)).toBe("2026-12-08T10:00:30.000Z");
        expect(retryAtOf("Tue, 08 Dec 2026 10:05:00 GMT", now)).toBe("2026-12-08T10:05:00.000Z");
        expect(retryAtOf("soon", now)).toBeNull();
        expect(retryAtOf(null, now)).toBeNull();
    });
});

describe("失败、截止与中止", () => {
    it("fetch 选不出路（出口抛 EgressError）时带出口的码，请求没有发出", async () => {
        const error = Object.assign(new Error("the proxy setting is not a valid proxy address"), {name: "EgressError", code: "proxy-invalid"});
        expect(await download("https://example.com/a", options(script(error).fetch))).toMatchObject({ok: false, code: "source-unreachable", cause: "egress", egressCode: "proxy-invalid"});
    });

    it("别的网络错误是 source-unreachable", async () => {
        expect(await download("https://example.com/a", options(script(new TypeError("fetch failed")).fetch))).toMatchObject({ok: false, code: "source-unreachable", cause: "network"});
    });

    it("读正文时连接断开是 source-unreachable", async () => {
        const body = new ReadableStream<Uint8Array>({
            start(controller) {
                controller.enqueue(text("par"));
                controller.error(new Error("reset"));
            },
        });
        expect(await download("https://example.com/a", options(script(new Response(body, {status: 200})).fetch))).toMatchObject({ok: false, code: "source-unreachable", cause: "network"});
    });

    it("超过截止就失败；截止包括读正文的时间", async () => {
        const hang = (signal: AbortSignal | null | undefined): Promise<Response> => new Promise((_, reject) => signal?.addEventListener("abort", () => reject(new Error("aborted"))));
        expect(await download("https://example.com/a", options(script(hang).fetch, {timeoutMs: 30}))).toMatchObject({ok: false, code: "source-unreachable", cause: "timeout"});
        const slowBody = (signal: AbortSignal | null | undefined): Promise<Response> => Promise.resolve(new Response(new ReadableStream<Uint8Array>({
            start(controller) {
                controller.enqueue(text("par"));
                signal?.addEventListener("abort", () => controller.error(new Error("aborted")));
            },
        }), {status: 200}));
        expect(await download("https://example.com/a", options(script(slowBody).fetch, {timeoutMs: 30}))).toMatchObject({ok: false, code: "source-unreachable", cause: "timeout"});
    });

    it("调用方中止就取消：请求前、请求中与读正文时都是 cancelled", async () => {
        const before = new AbortController();
        before.abort();
        const never = script((signal) => new Promise((_, reject) => { if (signal?.aborted === true) reject(new Error("aborted")); }));
        expect(await download("https://example.com/a", options(never.fetch, {signal: before.signal}))).toMatchObject({ok: false, cause: "cancelled"});
        const during = new AbortController();
        const hang = (signal: AbortSignal | null | undefined): Promise<Response> => new Promise((_, reject) => signal?.addEventListener("abort", () => reject(new Error("aborted"))));
        const pending = download("https://example.com/a", options(script(hang).fetch, {signal: during.signal, timeoutMs: 5000}));
        during.abort();
        expect(await pending).toMatchObject({ok: false, cause: "cancelled"});
        const midBody = new AbortController();
        const slowBody = (signal: AbortSignal | null | undefined): Promise<Response> => Promise.resolve(new Response(new ReadableStream<Uint8Array>({
            start(controller) {
                controller.enqueue(text("par"));
                signal?.addEventListener("abort", () => controller.error(new Error("aborted")));
            },
        }), {status: 200}));
        const reading = download("https://example.com/a", options(script(slowBody).fetch, {signal: midBody.signal, timeoutMs: 5000}));
        midBody.abort();
        expect(await reading).toMatchObject({ok: false, cause: "cancelled"});
    });

    it("地址写不成 URL 是 source-invalid", async () => {
        expect(await download("not a url", options(script().fetch))).toMatchObject({ok: false, code: "source-invalid"});
    });
});
