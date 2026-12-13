import type {Database} from "bun:sqlite";
import type {Context, Hono} from "hono";

import {isIdSegment} from "@notnotype/nb-plugin-format/neurobook";
import type {CatalogPublisherResponse} from "@notnotype/nb-site-market-contract";

import {publicFeatured} from "../catalog/featured";
import type {CatalogLimiter} from "../catalog/limiter";
import {catalogDetail, categoryCounts, listCatalog, parseListQuery} from "../catalog/query";
import type {CatalogCache} from "../catalog/snapshot";
import {MarketFailure} from "../errors";

export interface CatalogRouteDeps {
    readonly db: Database;
    readonly cache: CatalogCache;
    readonly limiter: CatalogLimiter;
    readonly clientIp: (c: Context) => string | null;
}

/**
 * 公开目录（`site.market` 输出 22 到 27、29）：五个不登录的 `GET`，不经 `bff`，带着会话来访也按匿名处理。
 * 缺省 `no-store`，错误响应（`not_found`、`bad_request`、`rate_limited`、500）因此不会被共享缓存存下；成功时才改成 `public, max-age=60`。
 */
export function mountCatalogRoutes(api: Hono, deps: CatalogRouteDeps): void {
    const {db, cache} = deps;
    api.use("/catalog/*", async (c, next) => {
        c.header("Cache-Control", "no-store");
        // 取不到来源地址的请求不计数、不拦，同登录入口。
        const ip = deps.clientIp(c);
        if (ip !== null) {
            const decision = deps.limiter.take(ip);
            if (!decision.ok) throw new MarketFailure("rate_limited", "too many requests", {retryAfterSec: decision.retryAfterSeconds});
        }
        await next();
    });
    const ok = <T>(c: Context, body: T): Response => {
        c.header("Cache-Control", "public, max-age=60");
        return c.json(body as object);
    };

    api.get("/catalog/featured", (c) => ok(c, publicFeatured(db, cache.current())));
    api.get("/catalog/categories", (c) => ok(c, categoryCounts(cache.current())));
    api.get("/catalog/plugins", (c) => ok(c, listCatalog(cache.current(), parseListQuery(c.req.query()))));
    api.get("/catalog/plugins/:id", (c) => ok(c, catalogDetail(db, cache.current(), c.req.param("id"))));
    api.get("/catalog/publishers/:name", (c) => {
        const name = c.req.param("name");
        const params = parseListQuery(c.req.query());
        const snapshot = cache.current();
        // 名字写法不合、不存在、名下没有公开可见插件（只有详情可读的也算）都是 not_found。
        if (!isIdSegment(name) || (snapshot.visibleByPublisher.get(name) ?? 0) === 0) throw new MarketFailure("not_found", "publisher not found");
        const created = db.query<{created_at: number}, [string]>(`SELECT created_at FROM publishers WHERE name = ?`).get(name);
        if (created === null) throw new MarketFailure("not_found", "publisher not found");
        const body: CatalogPublisherResponse = {...listCatalog(snapshot, params, {publisher: name}), publisher: {name, since: new Date(created.created_at).toISOString()}};
        return ok(c, body);
    });
}
