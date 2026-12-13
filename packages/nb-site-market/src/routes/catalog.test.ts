import {describe, expect, it} from "bun:test";
import {Hono} from "hono";
import {Value} from "typebox/value";

import {CatalogCategoriesResponse, CatalogFeaturedResponse, CatalogListResponse, CatalogPluginDetail, CatalogPublisherResponse} from "@notnotype/nb-site-market-contract";

import {createCatalogLimiter} from "../catalog/limiter";
import {replaceFeatured} from "../catalog/featured";
import {CatalogCache} from "../catalog/snapshot";
import {handleUnexpectedError} from "../errors";
import {seedVersion} from "../testing/catalog";
import {insertPlugin, openMarketDb} from "../testing/db";
import {mountCatalogRoutes} from "./catalog";

/** 每个内部字段一个独特的标记：公开响应里一个都不能出现。 */
const MARKERS = ["MARK-USERNAME", "MARK-BAN-NOTE", "MARK-WITHDRAWN", "MARK-REFUSAL", "MARK-FAILURE", "MARK-EXTRA", "MARK-CONTRIB-KEY", "MARK-NESTED", "MARK-ACCOUNT-NAME"];

function app(ip: string | null = "198.51.100.1") {
    const db = openMarketDb();
    db.query(`INSERT INTO accounts (user_id, username, display_name, role, last_checked_at, last_status) VALUES (1, 'MARK-USERNAME', 'MARK-ACCOUNT-NAME', 'admin', 0, 'ok')`).run();
    insertPlugin(db, "a.one", {visible: true, firstIncludedAt: 5});
    seedVersion(db, "a.one", "1.0.0", {
        info: {
            displayName: "One",
            categories: ["writing"],
            keywords: ["alpha"],
            extra: "MARK-EXTRA",
            contributes: {serverCode: true, browserCode: false, agentTools: 2, views: 1, skills: 0, profiles: 0, "MARK-CONTRIB-KEY": 1, nested: {inner: "MARK-NESTED"}},
        },
    });
    seedVersion(db, "a.one", "1.1.0", {state: "withdrawn", withdrawnReason: "MARK-WITHDRAWN"});
    seedVersion(db, "a.one", "1.2.0", {state: "refused", decisionReason: "MARK-REFUSAL"});
    seedVersion(db, "a.one", "1.3.0", {state: "check_failed", failure: "MARK-FAILURE"});
    db.query(`INSERT INTO bans (plugin_id, versions, reason, note, at, created_by_kind, created_by_user) VALUES ('a.one', '1.1.0', 'public reason', 'MARK-BAN-NOTE', 3, 'admin', 1)`).run();
    const cache = new CatalogCache(db);
    replaceFeatured({db, now: 1, actor: {kind: "admin", userId: 1}, confirm: () => {}}, cache, {revision: 0, items: [{pluginId: "a.one", note: "pick"}]});
    let now = Date.parse("2026-12-12T12:00:00Z");
    const limiter = createCatalogLimiter(() => now);
    const api = new Hono();
    api.onError((error, c) => handleUnexpectedError(c, error, {info() {}, warn() {}, error() {}}));
    mountCatalogRoutes(api, {db, cache, limiter, clientIp: () => ip});
    api.all("*", (c) => c.json({error: "not_found"}, 404));
    return {api, db, setNow: (ms: number) => void (now = ms), limiter};
}

const get = (api: Hono, path: string, headers: Record<string, string> = {}) => api.request(path, {headers});

describe("公开目录的路由（输出 22 到 27、29）", () => {
    it("五个接口的响应过合同的严格对象，一个内部标记都没有，没有 Set-Cookie，成功带 public 缓存头", async () => {
        const {api} = app();
        const cases: [string, unknown][] = [
            ["/catalog/plugins", CatalogListResponse],
            ["/catalog/plugins/a.one", CatalogPluginDetail],
            ["/catalog/publishers/a", CatalogPublisherResponse],
            ["/catalog/featured", CatalogFeaturedResponse],
            ["/catalog/categories", CatalogCategoriesResponse],
        ];
        for (const [path, schema] of cases) {
            // 带着会话 cookie 来访也按匿名处理。
            const response = await get(api, path, {cookie: "session=whatever"});
            expect(response.status).toBe(200);
            expect(response.headers.get("cache-control")).toBe("public, max-age=60");
            expect(response.headers.get("set-cookie")).toBeNull();
            const text = await response.text();
            expect(Value.Check(schema as never, JSON.parse(text))).toBe(true);
            for (const marker of MARKERS) expect(text).not.toContain(marker);
        }
        const detail = (await (await get(api, "/catalog/plugins/a.one")).json()) as {contributes: Record<string, unknown>; versions: {version: string; bans: unknown[]}[]};
        expect(Object.keys(detail.contributes).sort()).toEqual(["agentTools", "browserCode", "profiles", "serverCode", "skills", "views"]);
        expect(detail.versions.map((version) => version.version)).toEqual(["1.1.0", "1.0.0"]);
        expect(detail.versions[0]!.bans).toHaveLength(1);
    });

    it("错误响应带 no-store：404、400、429", async () => {
        const {api, setNow} = app();
        const notFound = await get(api, "/catalog/plugins/a.nope");
        expect([notFound.status, notFound.headers.get("cache-control")]).toEqual([404, "no-store"]);
        const bad = await get(api, "/catalog/plugins?category=nope");
        expect([bad.status, bad.headers.get("cache-control")]).toEqual([400, "no-store"]);
        for (const name of ["Bad", "x", "a.b", "nobody"]) expect((await get(api, `/catalog/publishers/${name}`)).status).toBe(404);
        for (let index = 0; index < 118; index += 1) await get(api, "/catalog/categories");
        const limited = await get(api, "/catalog/categories");
        expect([limited.status, limited.headers.get("cache-control")]).toEqual([429, "no-store"]);
        expect(Number(limited.headers.get("retry-after"))).toBeGreaterThan(0);
        expect(((await limited.json()) as {error: string}).error).toBe("rate_limited");
        setNow(Date.parse("2026-12-12T12:01:00Z"));
        expect((await get(api, "/catalog/categories")).status).toBe(200);
    });

    it("取不到来源地址的请求不计数、不拦", async () => {
        const {api} = app(null);
        for (let index = 0; index < 130; index += 1) expect((await get(api, "/catalog/categories")).status).toBe(200);
    });
});
