import {afterEach, describe, expect, test} from "bun:test";

import {ManualClock} from "cosmos/server/testing/manual-clock";
import {rssXml, startFakeFeedServer} from "cosmos/server/testing/fake-feed-server";
import type {FakeFeedServer} from "cosmos/server/testing/fake-feed-server";
import {startTestApp} from "cosmos/server/testing/test-app";
import type {TestApp} from "cosmos/server/testing/test-app";
import {waitUntil} from "cosmos/server/testing/wait";

import {FeedParseError, parseFeed} from "./backend/feed-parser";
import type {RssCollectResult, RssProbeResult, RssSourceView} from "./shared/contracts";

const PLUGIN = "cosmos.collectors.rss";
const START = Date.parse("2026-12-17T08:00:00.000Z");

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
        const {app, feeds, clock} = await boot();
        feeds.set("/flaky.xml", {body: "", contentType: "text/plain", failWith: {status: 429, retryAfterSeconds: 600}});
        const created = await app.api<{source: RssSourceView}>(PLUGIN, "POST", "/sources", {name: "Flaky", url: `${feeds.url}/flaky.xml`, intervalMinutes: 1});
        const id = created.body.source.id;

        // 第一次定时 tick：源还没跑过，立即到期；对方回 429 且要求 600 秒后再来。
        clock.advance(60_000);
        const failed = await waitUntil(() => {
            const view = app.sqlite().query<{value_json: string}, [string]>("SELECT value_json FROM connector_state WHERE namespace = 'rss' AND key = ?").get(id);
            return view === null ? null : (JSON.parse(view.value_json) as {failures: number; nextAttemptAt: number});
        }, {description: "failure state written"});
        expect(failed.failures).toBe(1);
        expect(failed.nextAttemptAt - clock.now()).toBeGreaterThanOrEqual(599_000);
        const requestsAfterFailure = feeds.requests.length;

        // 退避窗口内的 tick 不再请求对方。
        clock.advance(60_000);
        await waitUntil(() => app.sqlite().query<{n: number}, []>("SELECT count(*) AS n FROM workflow_runs WHERE state_json LIKE '%cosmos.rss.collect-due%'").get()?.n === 2, {description: "second tick recorded as a workflow run"});
        const sources = await app.api<{sources: RssSourceView[]}>(PLUGIN, "GET", "/sources");
        expect(sources.body.sources[0]).toMatchObject({consecutiveFailures: 1, lastError: "Feed server answered HTTP 429."});
        expect(feeds.requests.length).toBe(requestsAfterFailure);

        // 对方恢复、窗口过去后，下一次定时 tick 成功入库并清零失败计数。
        feeds.set("/flaky.xml", {body: rssXml([{guid: "f1", title: "Back online", description: "ok"}]), contentType: "application/rss+xml"});
        clock.advance(600_000);
        await waitUntil(() => app.sqlite().query<{n: number}, []>("SELECT count(*) AS n FROM items").get()?.n === 1, {description: "item ingested by scheduled tick"});
        const recovered = await app.api<{sources: RssSourceView[]}>(PLUGIN, "GET", "/sources");
        expect(recovered.body.sources[0]).toMatchObject({consecutiveFailures: 0, lastError: null, nextAttemptAt: null});

        // 定时采集是持久工作流运行，不是游离的定时器回调。
        const keys = app.sqlite().query<{state_json: string}, []>("SELECT state_json FROM workflow_runs").all()
            .map((row) => (JSON.parse(row.state_json) as {definition: {key: string}}).definition.key)
            .filter((key) => key.startsWith("cosmos.rss."));
        expect([...new Set(keys)]).toEqual(["cosmos.rss.collect-due"]);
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
});
