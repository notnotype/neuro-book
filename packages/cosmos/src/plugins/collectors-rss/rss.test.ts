import {afterEach, describe, expect, setDefaultTimeout, test} from "bun:test";

import type {DeepReadView, FeedView} from "cosmos/plugins/digest/shared/contracts";
import {ManualClock} from "cosmos/server/testing/manual-clock";
import {rssXml, startFakeFeedServer} from "cosmos/server/testing/fake-feed-server";
import type {FakeFeedServer} from "cosmos/server/testing/fake-feed-server";
import {startTestApp} from "cosmos/server/testing/test-app";
import type {TestApp} from "cosmos/server/testing/test-app";
import {waitUntil} from "cosmos/server/testing/wait";

import {FeedParseError, parseFeed} from "./backend/feed-parser";
import {decodeFeedBytes, fetchFeed, MAX_REDIRECTS, MAX_RETRY_AFTER_MS} from "./backend/fetch-feed";
import {addressLiteralInternal} from "./backend/host-guard";
import type {RssCollectResult, RssProbeResult, RssSourceView} from "./shared/contracts";

const PLUGIN = "cosmos.collectors.rss";
const START = Date.parse("2026-12-17T08:00:00.000Z");

// 整机启动（约 25 个插件装配、迁移、密钥与模型服务初始化）是确定的 CPU 工作，高负载下会越过 bun 默认的 5 秒；
// 放宽到 30 秒，并让 waitUntil 的 10 秒默认上限先于用例上限报出带说明的错误。
setDefaultTimeout(30_000);

const cleanups: Array<() => void | Promise<void>> = [];
afterEach(async () => {
    while (cleanups.length > 0) await cleanups.pop()!();
});

async function boot(): Promise<{app: TestApp; feeds: FakeFeedServer; clock: ManualClock}> {
    const feeds = startFakeFeedServer();
    cleanups.push(() => feeds.stop());
    const clock = new ManualClock(START);
    const app = await startTestApp({clock});
    cleanups.push(() => app.stop());
    return {app, feeds, clock};
}

describe("feed parser", () => {
    test("解析 RSS 2.0、Atom 与 JSON Feed，字段归一", () => {
        const rss = parseFeed(rssXml([{guid: "g1", title: "Liquid cooling", description: "<p>UQD yield</p>", pubDate: "Wed, 16 Dec 2026 08:00:00 GMT"}]));
        expect(rss.format).toBe("rss2");
        expect(rss.items[0]).toMatchObject({externalId: "g1", title: "Liquid cooling", link: "https://example.test/g1", content: "<p>UQD yield</p>", publishedAt: Date.parse("2026-12-16T08:00:00Z")});

        const atom = parseFeed(`<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom"><title>A</title><entry><id>urn:1</id><title type="html">Entry &amp; one</title><link rel="alternate" href="https://example.test/a1"/><link rel="enclosure" href="https://example.test/a1.mp3"/><updated>2026-12-16T09:00:00Z</updated><author><name>Ada</name></author><summary>sum</summary></entry></feed>`);
        expect(atom.format).toBe("atom");
        expect(atom.items[0]).toMatchObject({externalId: "urn:1", title: "Entry & one", link: "https://example.test/a1", authorName: "Ada", content: "sum"});

        const json = parseFeed(JSON.stringify({version: "https://jsonfeed.org/version/1.1", title: "J", items: [{id: "j1", url: "https://example.test/j1", title: "J one", content_text: "body", date_published: "2026-12-16T10:00:00Z", tags: ["ai"], authors: [{name: "Bo"}]}]}));
        expect(json.format).toBe("jsonfeed");
        expect(json.items[0]).toMatchObject({externalId: "j1", authorName: "Bo", tags: ["ai"], content: "body"});
    });

    test("带 DOCTYPE 或 ENTITY 的 XML 一律拒绝（XXE 与实体膨胀），不会展开任何实体", () => {
        const xxe = `<?xml version="1.0"?><!DOCTYPE r [<!ENTITY x SYSTEM "file:///etc/passwd">]><rss version="2.0"><channel><title>&x;</title></channel></rss>`;
        const laughs = `<?xml version="1.0"?><!DOCTYPE l [<!ENTITY a "aaaaaaaaaa"><!ENTITY b "&a;&a;&a;&a;&a;&a;&a;&a;&a;&a;">]><rss version="2.0"><channel><title>&b;</title></channel></rss>`;
        for (const body of [xxe, laughs]) {
            expect(() => parseFeed(body)).toThrow(FeedParseError);
            try {
                parseFeed(body);
            } catch (error) {
                expect((error as FeedParseError).code).toBe("doctype_forbidden");
            }
        }
        expect(() => parseFeed("<html><body>not a feed</body></html>")).toThrow(FeedParseError);
        expect(() => parseFeed("")).toThrow(FeedParseError);
    });

    test("DOCTYPE 检测按 XML 词法扫描：CDATA 与注释里的字面量不误杀，文档中段、注释之后与小写形式的真实声明仍拒绝", () => {
        const harmless = `<?xml version="1.0"?><rss version="2.0"><channel><title>t</title><!-- <!DOCTYPE x [<!ENTITY a "b">]> --><item><title>one</title><content:encoded><![CDATA[<!DOCTYPE html><html><body>整页</body></html>]]></content:encoded></item></channel></rss>`;
        const parsed = parseFeed(harmless);
        expect(parsed.items[0]).toMatchObject({title: "one", content: "<!DOCTYPE html><html><body>整页</body></html>"});

        const codeOf = (body: string): string | null => {
            try {
                parseFeed(body);
                return null;
            } catch (error) {
                return error instanceof FeedParseError ? error.code : "other";
            }
        };
        expect(codeOf(`<!-- <![CDATA[ --><!DOCTYPE r [<!ENTITY x "y">]><rss version="2.0"><channel><title>&x;</title></channel></rss>`)).toBe("doctype_forbidden");
        expect(codeOf(`<?xml version="1.0"?><!-- ]]> --><!doctype r [<!entity x "y">]><rss version="2.0"><channel><title>t</title></channel></rss>`)).toBe("doctype_forbidden");
        expect(codeOf(`<rss version="2.0"><channel><title>t</title><item><!DOCTYPE r [<!ENTITY x "y">]><title>&x;</title></item></channel></rss>`)).toBe("doctype_forbidden");
        expect(codeOf(`<rss version="2.0"><channel><title>t</title><![CDATA[ never closed`)).toBe("malformed");
    });

    test("数字字符引用解码成真实字符且不二次解码；Atom xhtml 正文保留混排标签", () => {
        const rss = parseFeed(`<?xml version="1.0"?><rss version="2.0"><channel><title>Don&#8217;t &amp; won&#x2019;t</title><item><title>&#x3C;b&#x3E; &amp;#8217; &amp;lt;</title></item></channel></rss>`);
        expect(rss.title).toBe("Don’t & won’t");
        // 非法码位（空字符、代理项、超出 Unicode 范围）换成替换字符，不产生控制字符。
        expect(parseFeed(`<rss version="2.0"><channel><title>a&#0;b&#xD800;c&#1114112;d&#128512;</title></channel></rss>`).title).toBe("a\uFFFDb\uFFFDc\uFFFDd😀");
        // 被转义过一次的引用只解一层：标题里是字面的“&#8217;”与“&lt;”，不会被再解成字符。
        expect(rss.items[0]!.title).toBe("<b> &#8217; &lt;");

        const atom = parseFeed(`<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom"><title>A</title>
            <entry><id>1</id><title>x</title><content type="xhtml"><div xmlns="http://www.w3.org/1999/xhtml"><p>Body <b>text</b> &amp; more</p></div></content></entry>
            <entry><id>2</id><title>y</title><content type="html">&lt;p&gt;hi&lt;/p&gt;</content></entry></feed>`);
        expect(atom.items[0]!.content).toBe('<div xmlns="http://www.w3.org/1999/xhtml"><p>Body <b>text</b> &amp; more</p></div>');
        expect(atom.items[1]!.content).toBe("<p>hi</p>");
    });
});

describe("订阅源抓取", () => {
    // 直接用全局 fetch 测抓取函数：显式 `proxy: false`，保证回环假服务不被环境里的代理变量劫持（与产品出站层对回环的处理一致）。
    const direct = ((input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => fetch(input, {...init, proxy: false} as RequestInit)) as typeof fetch;
    const base = {fetch: direct, authHeader: null, etag: null, lastModified: null, timeoutMs: 5_000};

    test("重定向逐跳校验：起始地址在外部时不许跳到本机或内网，协议只许 http(s)，最多 5 跳；起始即本机时同类跳转放行；跨来源不带鉴权头", async () => {
        const external = startFakeFeedServer("127.0.0.1");
        const mid = startFakeFeedServer("127.0.0.3");
        const internal = startFakeFeedServer("127.0.0.2");
        cleanups.push(() => external.stop(), () => mid.stop(), () => internal.stop());
        const ok = {body: rssXml([{guid: "r1", title: "arrived", description: "d"}]), contentType: "application/rss+xml"};
        internal.set("/send", ok);
        mid.set("/ok.xml", ok);
        // 注入分类器：把 127.0.0.2 当作“内网”，127.0.0.1 与 127.0.0.3 当作外部站点。
        const isInternalHost = (host: string): boolean => host === "127.0.0.2";

        external.set("/to-internal", {body: "", contentType: "text/plain", redirectTo: `${internal.url}/send`});
        expect(await fetchFeed({...base, url: `${external.url}/to-internal`, isInternalHost})).toMatchObject({kind: "network_error", reason: "redirect_blocked"});
        expect(internal.requests).toEqual([]);

        // 先跳到另一个外部站点、再从那里跳进内网：每一跳都要重新校验。
        mid.set("/onward", {body: "", contentType: "text/plain", redirectTo: `${internal.url}/send`});
        external.set("/two-hops", {body: "", contentType: "text/plain", redirectTo: `${mid.url}/onward`});
        expect(await fetchFeed({...base, url: `${external.url}/two-hops`, isInternalHost})).toMatchObject({kind: "network_error", reason: "redirect_blocked"});
        expect(internal.requests).toEqual([]);

        // 非 http(s) 协议的跳转目标
        external.set("/to-ftp", {body: "", contentType: "text/plain", redirectTo: "ftp://example.test/feed"});
        expect(await fetchFeed({...base, url: `${external.url}/to-ftp`, isInternalHost})).toMatchObject({kind: "network_error", reason: "redirect_blocked"});

        // 外部到外部的跳转正常跟随，鉴权头不带到别的来源。
        external.set("/to-mid", {body: "", contentType: "text/plain", redirectTo: `${mid.url}/ok.xml`});
        const followed = await fetchFeed({...base, url: `${external.url}/to-mid`, authHeader: "Bearer secret-token", isInternalHost});
        expect(followed.kind).toBe("ok");
        expect(mid.requests.at(-1)!.headers["authorization"]).toBeUndefined();

        // 重定向环：初始请求加 5 跳后放弃。
        external.set("/loop", {body: "", contentType: "text/plain", redirectTo: `${external.url}/loop`});
        const before = external.requests.length;
        expect(await fetchFeed({...base, url: `${external.url}/loop`, isInternalHost})).toMatchObject({kind: "network_error", reason: "too_many_redirects"});
        expect(external.requests.length - before).toBe(MAX_REDIRECTS + 1);

        // 缺省分类器：起始地址就是本机（用户配置的本机订阅源），跳到另一个本机地址是用户自己的网络，放行。
        const local = await fetchFeed({...base, url: `${external.url}/to-internal`});
        expect(local.kind).toBe("ok");
        expect(internal.requests).toHaveLength(1);
    });

    test("缺省主机分类认得回环、私网、链路本地与 IPv4 映射的 IPv6 字面地址", () => {
        for (const host of ["127.0.0.1", "10.1.2.3", "172.16.0.1", "172.31.255.255", "192.168.1.1", "169.254.169.254", "0.0.0.0", "100.64.0.1", "[::1]", "::", "fe80::1", "fd00::1", "::ffff:7f00:1", "::ffff:10.0.0.1"]) {
            expect([host, addressLiteralInternal(host)]).toEqual([host, true]);
        }
        for (const host of ["8.8.8.8", "172.32.0.1", "192.169.0.1", "100.128.0.1", "2001:4860:4860::8888", "::ffff:808:808", "example.com"]) {
            expect([host, addressLiteralInternal(host)]).toEqual([host, host === "example.com" ? null : false]);
        }
    });

    test("按字节序标记、Content-Type charset、XML 声明依次决定编码，标签无效回落 UTF-8", () => {
        const gbk = [0xd6, 0xd0, 0xce, 0xc4]; // “中文”的 GBK 字节
        const ascii = (text: string): number[] => [...new TextEncoder().encode(text)];
        expect(decodeFeedBytes(new Uint8Array([...ascii("<t>"), ...gbk, ...ascii("</t>")]), "application/rss+xml; charset=GBK")).toBe("<t>中文</t>");
        expect(decodeFeedBytes(new Uint8Array([...ascii('<?xml version="1.0" encoding="gb18030"?><t>'), ...gbk, ...ascii("</t>")]), "application/xml")).toContain("<t>中文</t>");
        expect(decodeFeedBytes(new Uint8Array([0xff, 0xfe, 0x2d, 0x4e, 0x87, 0x65]), "text/xml; charset=GBK")).toBe("中文");
        expect(decodeFeedBytes(new Uint8Array(ascii("<t>中文</t>")), "text/xml; charset=bogus-9")).toBe("<t>中文</t>");
        expect(decodeFeedBytes(new Uint8Array(ascii("<t>中文</t>")), null)).toBe("<t>中文</t>");
    });
});

describe("cosmos.collectors.rss", () => {
    test("probe 无副作用地试跑：成功、404、解析失败、XXE 都给结构化结果，且不写条目与条件请求状态", async () => {
        const {app, feeds} = await boot();
        feeds.set("/ok.xml", {body: rssXml([{guid: "p1", title: "&lt;b&gt;Probe&lt;/b&gt; title", description: "d"}], "Probe Wire"), contentType: "application/rss+xml", etag: '"v1"'});
        feeds.set("/bad.xml", {body: "<html><body>login required</body></html>", contentType: "text/html"});
        feeds.set("/xxe.xml", {body: `<?xml version="1.0"?><!DOCTYPE r [<!ENTITY x SYSTEM "file:///etc/passwd">]><rss version="2.0"><channel><title>&x;</title></channel></rss>`, contentType: "text/xml"});

        const ok = await app.api<RssProbeResult>(PLUGIN, "POST", "/probe", {url: `${feeds.url}/ok.xml`});
        expect(ok.status).toBe(200);
        expect(ok.body).toMatchObject({ok: true, status: "ok", httpStatus: 200, format: "rss2", feedTitle: "Probe Wire", itemCount: 1});
        expect(ok.body.latestTitles).toEqual(["Probe title"]);
        expect(ok.body.latencyMs).toBeGreaterThanOrEqual(0);

        expect((await app.api<RssProbeResult>(PLUGIN, "POST", "/probe", {url: `${feeds.url}/missing.xml`})).body).toMatchObject({ok: false, status: "http_error", httpStatus: 404});
        expect((await app.api<RssProbeResult>(PLUGIN, "POST", "/probe", {url: `${feeds.url}/bad.xml`})).body).toMatchObject({ok: false, status: "parse_error"});
        expect((await app.api<RssProbeResult>(PLUGIN, "POST", "/probe", {url: `${feeds.url}/xxe.xml`})).body).toMatchObject({ok: false, status: "parse_error", message: expect.stringContaining("doctype_forbidden")});
        expect((await app.api<RssProbeResult>(PLUGIN, "POST", "/probe", {url: "ftp://example.test/feed"})).body).toMatchObject({ok: false, status: "invalid_url"});
        expect((await app.api(PLUGIN, "POST", "/probe", {nope: 1})).status).toBe(400);

        const db = app.sqlite();
        expect(db.query<{n: number}, []>("SELECT count(*) AS n FROM items").get()?.n).toBe(0);
        expect(db.query<{n: number}, []>("SELECT count(*) AS n FROM connector_state").get()?.n).toBe(0);
        // 探活对订阅源发的是无条件请求。
        expect(feeds.requests.every((request) => request.headers["if-none-match"] === undefined)).toBe(true);
    });

    test("采集入库并同步 FTS；再次抓取带 If-None-Match 得 304 不重复入库；改动条目只算一次更新；私有源鉴权值不落盘明文", async () => {
        const {app, feeds, clock} = await boot();
        const secretHeader = "Bearer rss-private-token-0123456789";
        feeds.set("/private.xml", {
            body: rssXml([
                {guid: "a1", title: "液冷机柜出货", description: "<p>二季度 <b>UQD</b> 快接头良率</p>"},
                {guid: "a2", title: "HBM supply", description: "plain body"},
            ]),
            contentType: "application/rss+xml",
            etag: '"e1"',
            requireAuth: secretHeader,
        });

        const created = await app.api<{source: RssSourceView}>(PLUGIN, "POST", "/sources", {name: "私有源", url: `${feeds.url}/private.xml`, authHeader: secretHeader, tags: ["ai-infra"], intervalMinutes: 15});
        expect(created.status).toBe(201);
        expect(created.body.source).toMatchObject({name: "私有源", hasAuth: true, intervalMinutes: 15, tags: ["ai-infra"], enabled: true});
        const sourceId = created.body.source.id;
        expect(JSON.stringify(created.body)).not.toContain("rss-private-token");

        const first = await app.api<RssCollectResult>(PLUGIN, "POST", `/sources/${sourceId}/collect`);
        expect(first.body).toMatchObject({status: "succeeded", fetched: 2, created: 2, updated: 0, duplicates: 0});
        expect(feeds.requests.at(-1)?.headers["authorization"]).toBe(secretHeader);

        const db = app.sqlite();
        const items = db.query<{title: string; content_text: string; story_id: string}, []>("SELECT title, content_text, story_id FROM items ORDER BY title").all();
        expect(items.map((row) => row.content_text)).toContain("二季度 UQD 快接头良率");
        expect(items.every((row) => row.story_id.startsWith("story_"))).toBe(true);
        expect(db.query<{n: number}, []>("SELECT count(*) AS n FROM items_fts WHERE items_fts MATCH 'UQD'").get()?.n).toBe(1);
        expect(db.query<{n: number}, []>("SELECT count(*) AS n FROM raw_items").get()?.n).toBe(2);
        expect(app.filesContaining("rss-private-token")).toEqual([]);

        // 过了最短手动间隔后再抓：带 ETag，服务器回 304，不解析不入库。
        clock.advance(3_000);
        const second = await app.api<RssCollectResult>(PLUGIN, "POST", `/sources/${sourceId}/collect`);
        expect(second.body).toMatchObject({status: "not_modified", fetched: 0, created: 0});
        expect(feeds.requests.at(-1)?.headers["if-none-match"]).toBe('"e1"');

        // 内容有改动（新 ETag）：同一 guid 的条目只算更新，新条目算新增，没变的算重复。
        feeds.set("/private.xml", {
            body: rssXml([
                {guid: "a1", title: "液冷机柜出货", description: "<p>二季度 <b>UQD</b> 快接头良率提升到 92%</p>"},
                {guid: "a2", title: "HBM supply", description: "plain body"},
                {guid: "a3", title: "New entry", description: "fresh"},
            ]),
            contentType: "application/rss+xml",
            etag: '"e2"',
            requireAuth: secretHeader,
        });
        clock.advance(3_000);
        const third = await app.api<RssCollectResult>(PLUGIN, "POST", `/sources/${sourceId}/collect`);
        expect(third.body).toMatchObject({status: "succeeded", fetched: 3, created: 1, updated: 1, duplicates: 1});
        expect(db.query<{n: number}, []>("SELECT count(*) AS n FROM items").get()?.n).toBe(3);
        for (const term of ["92", "fresh"]) {
            expect(db.query<{n: number}, [string]>("SELECT count(*) AS n FROM items_fts WHERE items_fts MATCH ?").get(`"${term}"`)?.n).toBe(1);
        }
        const bumped = db.query<{revision: number; read_state: string}, []>("SELECT revision, read_state FROM stories WHERE title = '液冷机柜出货'").get();
        expect(bumped?.revision).toBe(2);

        // 手动抓取受最短间隔限制，不会连点打爆对方。
        const burst = await app.api<RssCollectResult>(PLUGIN, "POST", `/sources/${sourceId}/collect`);
        expect(burst.body).toMatchObject({status: "skipped", reason: "rate_limited"});

        const runs = await app.api<{runs: Array<{status: string; created: number}>}>(PLUGIN, "GET", `/sources/${sourceId}/runs`);
        expect(runs.body.runs.map((run) => run.status)).toEqual(["succeeded", "succeeded", "succeeded"]);
    });

    test("限流与服务端错误指数退避并遵守 Retry-After；退避期内定时采集跳过，窗口过后自动恢复；定时采集是 cosmos.workflows 里的一次运行", async () => {
        // tick 间隔 10 分钟：手动时钟触发回调时“现在”就是回调的到期时刻，一次推进只触发一个 tick，
        // 退避窗口（15 分钟）要跨过两个 tick 才结束，才能在不挂起的前提下同时测到“窗口内空转”与“窗口后恢复”。
        const feeds = startFakeFeedServer();
        cleanups.push(() => feeds.stop());
        const clock = new ManualClock(START);
        const app = await startTestApp({clock, settings: {"rss.tickSeconds": 600}});
        cleanups.push(() => app.stop());
        feeds.set("/flaky.xml", {body: "", contentType: "text/plain", failWith: {status: 429, retryAfterSeconds: 900}});
        const created = await app.api<{source: RssSourceView}>(PLUGIN, "POST", "/sources", {name: "Flaky", url: `${feeds.url}/flaky.xml`, intervalMinutes: 1});
        const id = created.body.source.id;

        // 第一次定时 tick：源还没跑过，立即到期；对方回 429 且要求 900 秒后再来。
        clock.advance(600_000);
        const failed = await waitUntil(() => {
            const view = app.sqlite().query<{value_json: string}, [string]>("SELECT value_json FROM connector_state WHERE namespace = 'rss' AND key = ?").get(id);
            return view === null ? null : (JSON.parse(view.value_json) as {failures: number; nextAttemptAt: number});
        }, {description: "failure state written"});
        expect(failed.failures).toBe(1);
        expect(failed.nextAttemptAt - clock.now()).toBeGreaterThanOrEqual(899_000);
        const requestsAfterFailure = feeds.requests.length;

        // 退避窗口内的 tick 无事可做：不请求对方，也不登记工作流运行。
        const dueRuns = () => app.sqlite().query<{n: number}, []>("SELECT count(*) AS n FROM workflow_runs WHERE state_json LIKE '%cosmos.rss.collect-due%' AND json_extract(state_json, '$.status') = 'completed'").get()?.n;
        // 第一次 tick 的运行完成后定时器才重新排期；等它完成再推进时钟，空转 tick 才会被触发。
        await waitUntil(() => (dueRuns() === 1 ? true : null), {description: "first scheduled run completed"});
        clock.advance(600_000);
        // 这次请求让出事件循环，空转 tick 的回调与重新排期都已完成；下面恢复后的运行数正好是 2，证明空转 tick 没登记过。
        const sources = await app.api<{sources: RssSourceView[]}>(PLUGIN, "GET", "/sources");
        expect(sources.body.sources[0]).toMatchObject({consecutiveFailures: 1, lastError: "Feed server answered HTTP 429."});
        expect(feeds.requests.length).toBe(requestsAfterFailure);

        // 对方恢复、窗口过去后，下一次定时 tick 成功入库并清零失败计数。
        feeds.set("/flaky.xml", {body: rssXml([{guid: "f1", title: "Back online", description: "ok"}]), contentType: "application/rss+xml"});
        clock.advance(600_000);
        await waitUntil(() => app.sqlite().query<{n: number}, []>("SELECT count(*) AS n FROM items").get()?.n === 1, {description: "item ingested by scheduled tick"});
        const recovered = await app.api<{sources: RssSourceView[]}>(PLUGIN, "GET", "/sources");
        expect(recovered.body.sources[0]).toMatchObject({consecutiveFailures: 0, lastError: null, nextAttemptAt: null});

        // 失败的那次与恢复的那次各一条运行，退避窗口里的空转 tick 没有。
        expect(dueRuns()).toBe(2);

        // 定时采集是持久工作流运行，不是游离的定时器回调。
        const keys = app.sqlite().query<{state_json: string}, []>("SELECT state_json FROM workflow_runs").all()
            .map((row) => (JSON.parse(row.state_json) as {definition: {key: string}}).definition.key)
            .filter((key) => key.startsWith("cosmos.rss."));
        expect([...new Set(keys)]).toEqual(["cosmos.rss.collect-due"]);
    });

    test("条目链接相对订阅源地址解析且只留 http(s)；数字字符引用进标题时已解码；GBK 编码的订阅源按声明解码", async () => {
        const {app, feeds} = await boot();
        feeds.set("/links.xml", {body: rssXml([
            {guid: "l1", title: "Don&#8217;t panic", description: "d1", link: "javascript:alert(document.domain)"},
            {guid: "l2", title: "relative", description: "d2", link: "/posts/2?x=1"},
            {guid: "l3", title: "data uri", description: "d3", link: "data:text/html,<script>1</script>"},
            {guid: "l4", title: "absolute", description: "d4", link: "https://example.test/abs"},
        ]), contentType: "application/rss+xml"});
        const head = new TextEncoder().encode('<?xml version="1.0" encoding="GBK"?><rss version="2.0"><channel><title>gbk</title><item><guid>g1</guid><title>');
        const tail = new TextEncoder().encode("</title><description>body</description></item></channel></rss>");
        feeds.set("/gbk.xml", {body: new Uint8Array([...head, 0xd6, 0xd0, 0xce, 0xc4, ...tail]), contentType: "application/rss+xml"});

        for (const [name, path] of [["links", "/links.xml"], ["gbk", "/gbk.xml"]] as const) {
            const created = await app.api<{source: RssSourceView}>(PLUGIN, "POST", "/sources", {name, url: `${feeds.url}${path}`});
            const collected = await app.api<RssCollectResult>(PLUGIN, "POST", `/sources/${created.body.source.id}/collect`);
            expect(collected.body.status).toBe("succeeded");
        }
        const rows = app.sqlite().query<{title: string; web_url: string | null}, []>("SELECT title, web_url FROM items").all();
        const urlOf = (title: string) => rows.find((row) => row.title === title)?.web_url;
        expect(urlOf("Don’t panic")).toBeNull();
        expect(urlOf("relative")).toBe(`${feeds.url}/posts/2?x=1`);
        expect(urlOf("data uri")).toBeNull();
        expect(urlOf("absolute")).toBe("https://example.test/abs");
        expect(rows.map((row) => row.title)).toContain("中文");
    });

    test("探活与采集经真实出站层跟随重定向（起始即回环时放行）；Retry-After 有上限，不能让定时采集停到几天后", async () => {
        const {app, feeds, clock} = await boot();
        feeds.set("/real.xml", {body: rssXml([{guid: "h1", title: "behind redirect", description: "d"}]), contentType: "application/rss+xml"});
        feeds.set("/moved.xml", {body: "", contentType: "text/plain", redirectTo: `${feeds.url}/real.xml`});
        expect((await app.api<RssProbeResult>(PLUGIN, "POST", "/probe", {url: `${feeds.url}/moved.xml`})).body).toMatchObject({ok: true, status: "ok", itemCount: 1});

        feeds.set("/hostile.xml", {body: "", contentType: "text/plain", failWith: {status: 429, retryAfterSeconds: 31_536_000}});
        const created = await app.api<{source: RssSourceView}>(PLUGIN, "POST", "/sources", {name: "Hostile", url: `${feeds.url}/hostile.xml`});
        const id = created.body.source.id;
        expect((await app.api<RssCollectResult>(PLUGIN, "POST", `/sources/${id}/collect`)).body).toMatchObject({status: "failed", reason: "http_429"});
        const state = JSON.parse(app.sqlite().query<{value_json: string}, [string]>("SELECT value_json FROM connector_state WHERE namespace = 'rss' AND key = ?").get(id)!.value_json) as {nextAttemptAt: number};
        expect(state.nextAttemptAt - clock.now()).toBe(MAX_RETRY_AFTER_MS);
    });

    test("抓取等网络期间源被改地址或删除：旧结果整份丢弃，旧地址的 ETag 不落到新地址，墓碑源不再入库也不更新运行时间", async () => {
        const {app, feeds, clock} = await boot();
        const open = (): {gate: Promise<void>; release: () => void} => {
            let release!: () => void;
            const gate = new Promise<void>((resolve) => {
                release = resolve;
            });
            return {gate, release};
        };
        const sent = (path: string, count: number) => waitUntil(() => (feeds.requests.filter((request) => request.path === path).length >= count ? true : null), {description: `request to ${path} reached the feed server`});

        const first = open();
        feeds.set("/old.xml", {body: rssXml([{guid: "o1", title: "from old address", description: "d"}]), contentType: "application/rss+xml", etag: '"old-etag"', gate: first.gate});
        feeds.set("/new.xml", {body: rssXml([{guid: "n1", title: "from new address", description: "d"}]), contentType: "application/rss+xml", etag: '"new-etag"'});
        const created = await app.api<{source: RssSourceView}>(PLUGIN, "POST", "/sources", {name: "Moving", url: `${feeds.url}/old.xml`});
        const id = created.body.source.id;

        const pendingOld = app.api<RssCollectResult>(PLUGIN, "POST", `/sources/${id}/collect`);
        await sent("/old.xml", 1);
        expect((await app.api(PLUGIN, "PATCH", `/sources/${id}`, {url: `${feeds.url}/new.xml`})).status).toBe(200);
        first.release();
        expect((await pendingOld).body).toMatchObject({status: "skipped", reason: "source_changed"});

        const db = app.sqlite();
        expect(db.query<{n: number}, []>("SELECT count(*) AS n FROM items").get()?.n).toBe(0);
        const stateOf = () => JSON.parse(db.query<{value_json: string}, [string]>("SELECT value_json FROM connector_state WHERE namespace = 'rss' AND key = ?").get(id)!.value_json) as {etag: string | null};
        expect(stateOf().etag).toBeNull();
        expect(db.query<{status: string; error_code: string}, []>("SELECT status, error_code FROM ingest_runs").all()).toEqual([{status: "failed", error_code: "source_changed"}]);

        // 新地址正常采集，条件请求状态是新地址自己的。
        clock.advance(3_000);
        expect((await app.api<RssCollectResult>(PLUGIN, "POST", `/sources/${id}/collect`)).body).toMatchObject({status: "succeeded", created: 1});
        expect(stateOf().etag).toBe('"new-etag"');

        // 请求在途时删除：不入库、不改墓碑上的运行时间。
        const second = open();
        feeds.set("/new.xml", {body: rssXml([{guid: "n1", title: "from new address", description: "d"}, {guid: "n2", title: "added later", description: "d"}]), contentType: "application/rss+xml", etag: '"new-etag-2"', gate: second.gate});
        clock.advance(3_000);
        const lastRunBefore = db.query<{last_run_at: number}, [string]>("SELECT last_run_at FROM sources WHERE id = ?").get(id)!.last_run_at;
        const pendingNew = app.api<RssCollectResult>(PLUGIN, "POST", `/sources/${id}/collect`);
        await sent("/new.xml", 2);
        expect((await app.api(PLUGIN, "DELETE", `/sources/${id}`)).status).toBe(200);
        clock.advance(1_000);
        second.release();
        expect((await pendingNew).body).toMatchObject({status: "skipped", reason: "source_changed"});
        expect(db.query<{n: number}, []>("SELECT count(*) AS n FROM items").get()?.n).toBe(1);
        expect(db.query<{last_run_at: number}, [string]>("SELECT last_run_at FROM sources WHERE id = ?").get(id)?.last_run_at).toBe(lastRunBefore);
    });

    test("RSSHub 路由基于配置的 RSSHub 地址拼出请求；改源地址会清掉旧的条件请求状态；删除源是墓碑并移除鉴权凭据", async () => {
        const feeds = startFakeFeedServer();
        cleanups.push(() => feeds.stop());
        feeds.set("/twitter/user/example", {body: rssXml([{guid: "t1", title: "tweet", description: "hello"}]), contentType: "application/rss+xml", etag: '"t1"'});
        const clock = new ManualClock(START);
        const app = await startTestApp({clock, settings: {"rss.rsshubBase": `${feeds.url}/`}});
        cleanups.push(() => app.stop());

        expect((await app.api(PLUGIN, "POST", "/sources", {name: "x", url: "ftp://nope"})).status).toBe(400);
        expect((await app.api(PLUGIN, "POST", "/sources", {name: "x", url: `${feeds.url}/a`, rsshubRoute: "/b"})).status).toBe(400);

        const hub = await app.api<{source: RssSourceView}>(PLUGIN, "POST", "/sources", {name: "RSSHub", rsshubRoute: "twitter/user/example"});
        expect(hub.body.source).toMatchObject({rsshubRoute: "twitter/user/example", url: `${feeds.url}/twitter/user/example`});
        const collected = await app.api<RssCollectResult>(PLUGIN, "POST", `/sources/${hub.body.source.id}/collect`);
        expect(collected.body).toMatchObject({status: "succeeded", created: 1});
        expect(feeds.requests.at(-1)?.path).toBe("/twitter/user/example");

        // 换地址后旧 ETag 不再带上，避免对新地址发无意义的条件请求。
        const moved = await app.api<{source: RssSourceView}>(PLUGIN, "PATCH", `/sources/${hub.body.source.id}`, {url: `${feeds.url}/twitter/user/example`});
        expect(moved.body.source.consecutiveFailures).toBe(0);
        clock.advance(3_000);
        await app.api(PLUGIN, "POST", `/sources/${hub.body.source.id}/collect`);
        expect(feeds.requests.at(-1)?.headers["if-none-match"]).toBeUndefined();

        const created = await app.api<{source: RssSourceView}>(PLUGIN, "POST", "/sources", {name: "Direct", url: `${feeds.url}/twitter/user/example`, authHeader: "Bearer zzz-secret-9999"});
        const id = created.body.source.id;
        const patched = await app.api<{source: RssSourceView}>(PLUGIN, "PATCH", `/sources/${id}`, {clearAuth: true, intervalMinutes: 5});
        expect(patched.body.source).toMatchObject({hasAuth: false, intervalMinutes: 5});
        expect((await app.api(PLUGIN, "DELETE", `/sources/${id}`)).status).toBe(200);
        expect((await app.api(PLUGIN, "GET", `/sources/${id}`)).status).toBe(404);
        const tombstone = app.sqlite().query<{deleted_at: number | null; secret_ref: string | null}, [string]>("SELECT deleted_at, secret_ref FROM sources WHERE id = ?").get(id);
        expect(tombstone?.deleted_at).not.toBeNull();
        expect(tombstone?.secret_ref).toBeNull();
    });

    test("短摘要 RSS 自动抓取原文补全多段正文与 og:image 封面进 cosmos.media；提取失败优雅回退且拒绝跨回环 SSRF", async () => {
        const SAMPLE_PNG = new Uint8Array([
            0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
            0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
            0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
            0x08, 0x02, 0x00, 0x00, 0x00, 0x90, 0x77, 0x53,
            0xde, 0x00, 0x00, 0x00, 0x0c, 0x49, 0x44, 0x41,
            0x54, 0x08, 0xd7, 0x63, 0xf8, 0xcf, 0xc0, 0x00,
            0x00, 0x03, 0x01, 0x01, 0x00, 0x18, 0xdd, 0x8d,
            0xb0, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e,
            0x44, 0xae, 0x42, 0x60, 0x82,
        ]);
        const forbiddenInternalHits: string[] = [];
        const otherInternal = Bun.serve({
            hostname: "127.0.0.2",
            port: 0,
            fetch(req) {
                forbiddenInternalHits.push(new URL(req.url).pathname);
                return new Response("<html><body><article><p>secret internal</p></article></body></html>", {headers: {"content-type": "text/html"}});
            },
        });
        const site = Bun.serve({
            hostname: "127.0.0.1",
            port: 0,
            fetch(req): Response {
                const url = new URL(req.url);
                const origin = url.origin;
                if (url.pathname === "/feed.xml") {
                    return new Response(
                        rssXml([
                            {
                                guid: "sspai-1",
                                title: "本地优先工具链实践",
                                link: `${origin}/post/1`,
                                description: "这是一段仅四十字的少数派简短摘要，点击查看全文",
                            },
                            {
                                guid: "sspai-fail",
                                title: "上游偶发失败的文章",
                                link: `${origin}/post/500`,
                                description: "原文抓取失败时仍应保留这段 RSS 原摘要",
                            },
                            {
                                guid: "sspai-ssrf",
                                title: "试图跳往其它内网的文章",
                                link: `http://127.0.0.2:${String(otherInternal.port)}/secret`,
                                description: "SSRF 链接被拦截但条目保留原摘要",
                            },
                        ], "少数派镜像"),
                        {headers: {"content-type": "application/rss+xml; charset=utf-8"}},
                    );
                }
                if (url.pathname === "/post/1") {
                    return new Response(`<!doctype html><html><head>
                        <meta property="og:image" content="${origin}/img/cover.png">
                        <style>.hidden{display:none}</style>
                        <script>window.__hack = 1;</script>
                    </head><body>
                        <nav>顶部导航菜单 首页 专栏 登录</nav>
                        <article class="article-content">
                            <h1>本地优先工具链实践</h1>
                            <p>第一段完整正文：本地优先工作区把作品数据、SQLite 数据库与媒体缓存都保留在用户可控的磁盘目录中，断网也能完整精读。</p>
                            <p>第二段完整正文：通过受控媒体缓存代理消除外链防盗链与隐私追踪，所有图片在入库前完成类型与体积校验。</p>
                            <p>第三段完整正文：在阅读器内按清晰段落排版呈现，彻底解决订阅源只吐简短摘要导致阅读体验割裂的问题。</p>
                        </article>
                        <div class="comments"><p>评论区噪音不应混入正文</p></div>
                    </body></html>`, {headers: {"content-type": "text/html; charset=utf-8"}});
                }
                if (url.pathname === "/post/500") {
                    return new Response("Upstream Error", {status: 500});
                }
                if (url.pathname === "/img/cover.png") {
                    return new Response(SAMPLE_PNG, {headers: {"content-type": "image/png"}});
                }
                return new Response("Not Found", {status: 404});
            },
        });
        cleanups.push(() => site.stop(true), () => otherInternal.stop(true));

        const clock = new ManualClock(START);
        const app = await startTestApp({clock});
        cleanups.push(() => app.stop());

        const added = await app.api<{source: RssSourceView}>(PLUGIN, "POST", "/sources", {
            name: "少数派",
            url: `http://127.0.0.1:${String(site.port)}/feed.xml`,
        });
        const collected = await app.api<RssCollectResult>(PLUGIN, "POST", `/sources/${added.body.source.id}/collect`);
        expect(collected.body).toMatchObject({status: "succeeded", fetched: 3, created: 3});
        // 跨回环/内网地址（127.0.0.2）严格拦截，一次请求都不发
        expect(forbiddenInternalHits).toEqual([]);

        const feed = await app.api<FeedView>("cosmos.digest", "GET", "/feed?limit=10");
        const fullCard = feed.body.cards.find((card) => card.kind === "deep_article" && card.title === "本地优先工具链实践");
        expect(fullCard).toBeDefined();
        if (fullCard?.kind !== "deep_article") return;
        expect(fullCard.coverUrl?.startsWith("/api/cosmos.media/assets/med_")).toBe(true);

        const imgRes = await fetch(`${app.baseUrl}${fullCard.coverUrl!}`);
        expect(imgRes.status).toBe(200);
        expect(imgRes.headers.get("content-type")).toBe("image/png");

        const deep = await app.api<DeepReadView>("cosmos.digest", "GET", `/items/${encodeURIComponent(fullCard.itemId)}`);
        expect(deep.body.paragraphs.length).toBeGreaterThanOrEqual(3);
        const joined = deep.body.paragraphs.join("\n");
        expect(joined).toContain("第一段完整正文");
        expect(joined).toContain("第三段完整正文");
        expect(joined).not.toContain("顶部导航菜单");
        expect(joined).not.toContain("评论区噪音");
        expect(joined).not.toContain("__hack");

        // 失败条目与被 SSRF 拦下的条目都优雅回退到 RSS 原摘要
        const fallbackCard = feed.body.cards.find((card) => card.kind === "deep_article" && card.title === "上游偶发失败的文章");
        expect(fallbackCard?.kind === "deep_article" ? fallbackCard.summary : "").toContain("RSS 原摘要");
    });
});
