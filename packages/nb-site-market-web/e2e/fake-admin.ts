/**
 * 管理员接口的假实现（待批准队列、精选、封禁、发布者、已下架、副本问题、名字提醒、审计），叠在 `fake-api.ts` 与 `fake-account.ts` 之上。
 * 登录态是 `fake.session = "admin"`；请求体按合同 schema 核对，对不上记进 `market.contractViolations`；写请求记进 `admin.writes`。
 * 精选的 `revision` 与服务端一样：`PUT` 带的修订号对不上回 `review_stale`；用例用 `admin.bumpFeatured()` 模拟另一个管理员先改了。
 */

import {
    AdminReasonRequest,
    AdminQueueResponse,
    ApproveSourceRequest,
    ApproveVersionsRequest,
    AuditListResponse,
    Ban,
    BanListResponse,
    CreateBanRequest,
    DelistedPluginListResponse,
    FeaturedAdminResponse,
    HostedProblemListResponse,
    MARKET_ERROR_STATUS,
    MARKET_LIMITS,
    MarketErrorBody,
    NameAlertListResponse,
    ReplaceFeaturedRequest,
    TransferPublisherRequest,
    AdminPublisherListResponse,
    type AdminPublisherItem,
    type DelistedPluginItem,
    type FeaturedAdminItem,
    type HostedProblemItem,
    type MarketErrorCode,
    type QueuedSource,
    type QueuedVersion,
} from "@notnotype/nb-site-market-contract";
import type {Page, Route} from "@playwright/test";
import type {Static, TSchema} from "typebox";
import {Value} from "typebox/value";

import type {FakeMarket} from "./fake-api";

type BanRow = Static<typeof Ban>;
type AuditRow = Static<typeof AuditListResponse>["items"][number];

/**
 * 翻页的 `anchor`（`site.admin` 输出 9、10，`site.market` 输出 37）：它是这一次翻页的基准，取自同一次翻页里上一个响应、由调用方原样带回，
 * 带着它的请求响应里还是它，不带的请求拿到一个新的。假实现每个新基准给一个不同的值，并且逐个列表记住最近一次响应给出的值：
 * 翻到第 2 页及以后时请求没带它、或带的不是它，记一条合同违规。固定值的假实现分不出“原样带回”与“自己编一个”。
 */
const anchorOf = (basis: number): string => `t${String(1000 + basis)}`;

export interface FakeAdmin {
    versions: QueuedVersion[];
    sources: QueuedSource[];
    featured: FeaturedAdminItem[];
    featuredRevision: number;
    bans: BanRow[];
    publishers: AdminPublisherItem[];
    delisted: DelistedPluginItem[];
    problems: HostedProblemItem[];
    nameAlerts: Static<typeof NameAlertListResponse>["items"];
    audit: AuditRow[];
    /** 每个写请求：`方法 路径`与请求体。 */
    readonly writes: Array<{method: string; path: string; body: unknown}>;
    /** 页面发往管理接口的全部请求（读写都算），`方法 路径?查询串`，按到达顺序；分页参数看这里。 */
    readonly requests: string[];
    /** 扣住下一个 `PUT /admin/featured`，调用返回的函数放行；放行前它不改数据也不回应，用来在途中排上第二个操作。 */
    holdFeaturedPut(): () => void;
    /** 模拟另一个管理员先改了精选：修订号加一。 */
    bumpFeatured(): void;
}

const ADMIN_PATH = /\/api\/market\/v1\/admin\//u;
const iso = (ms: number): string => new Date(ms).toISOString();
const NOW = Date.parse("2026-12-10T12:00:00.000Z");

export function queuedVersion(pluginId: string, version: string, patch: {reasons?: Array<"first" | "source" | "secret" | "restore">; ownerMismatch?: boolean} = {}): QueuedVersion {
    const publisher = pluginId.slice(0, pluginId.indexOf("."));
    return {
        pluginId,
        publisher,
        repository: `${publisher}/${pluginId.slice(pluginId.indexOf(".") + 1)}`,
        repositoryOwner: patch.ownerMismatch === true ? "someone-else" : publisher,
        ownerMismatch: patch.ownerMismatch ?? false,
        author: {userId: 3, username: "lin"},
        version: {
            version,
            tag: `v${version}`,
            state: "pending",
            failure: null,
            pendingReasons: patch.reasons ?? ["first"],
            findings: [],
            checkedSource: {repoId: 1, path: `${publisher}/x`},
            sha256: "b".repeat(64),
            size: 120_000,
            decisionReason: null,
            withdrawnReason: null,
            includedAt: null,
            hostedProblem: null,
        },
    };
}

export function queuedSource(pluginId: string, patch: {ownerMismatch?: boolean} = {}): QueuedSource {
    const base = queuedVersion(pluginId, "0.0.0", patch);
    const {version: _version, ...common} = base;
    return {...common, current: {repoId: 1, path: "old/path"}, proposed: {repoId: 2, path: "new/path", requested: true}};
}

export async function installFakeAdmin(page: Page, market: FakeMarket, seed: Partial<Pick<FakeAdmin, "versions" | "sources" | "featured" | "bans" | "publishers" | "delisted" | "problems" | "nameAlerts" | "audit">> = {}): Promise<FakeAdmin> {
    const admin: FakeAdmin = {
        versions: seed.versions ?? [],
        sources: seed.sources ?? [],
        featured: seed.featured ?? [],
        featuredRevision: 0,
        bans: seed.bans ?? [],
        publishers: seed.publishers ?? [],
        delisted: seed.delisted ?? [],
        problems: seed.problems ?? [],
        nameAlerts: seed.nameAlerts ?? [],
        audit: seed.audit ?? [],
        writes: [],
        requests: [],
        holdFeaturedPut() {
            featuredGate = new Promise<void>((resolve) => {
                releaseFeatured = resolve;
            });
            return () => releaseFeatured?.();
        },
        bumpFeatured() {
            admin.featuredRevision += 1;
        },
    };
    const check = (schema: TSchema, value: unknown, label: string): void => {
        if (!Value.Check(schema, value)) market.contractViolations.push(`${label}: ${JSON.stringify([...Value.Errors(schema, value)].slice(0, 2))}`);
    };
    const json = (route: Route, status: number, body: unknown, schema?: TSchema): Promise<void> => {
        if (schema !== undefined) check(schema, body, `${route.request().method()} ${new URL(route.request().url()).pathname}`);
        return route.fulfill({status, contentType: "application/json; charset=utf-8", body: JSON.stringify(body)});
    };
    const fail = (route: Route, code: MarketErrorCode): Promise<void> => json(route, MARKET_ERROR_STATUS[code], {error: code, message: code}, MarketErrorBody);
    let basis = 0;
    const lastAnchor = new Map<string, string>();
    const paged = <T>(items: readonly T[], query: URLSearchParams, path: string) => {
        const pageSize = Number(query.get("pageSize") ?? 20);
        const page = Number(query.get("page") ?? 1);
        const sent = query.get("anchor");
        if (page > 1 && sent !== lastAnchor.get(path)) market.contractViolations.push(`${path} 翻到第 ${String(page)} 页没有原样带回上一个响应的 anchor：带了 ${String(sent)}，上一个响应给的是 ${String(lastAnchor.get(path))}`);
        const anchor = sent ?? anchorOf((basis += 1));
        lastAnchor.set(path, anchor);
        return {items: items.slice((page - 1) * pageSize, page * pageSize), total: items.length, page, pageSize, anchor};
    };
    let featuredGate: Promise<void> | null = null;
    let releaseFeatured: (() => void) | null = null;
    const featuredBody = () => ({revision: admin.featuredRevision, items: admin.featured});

    await page.route(ADMIN_PATH, async (route) => {
        const request = route.request();
        const url = new URL(request.url());
        const path = url.pathname.replace(/^\/api\/market\/v1/u, "");
        const method = request.method();
        const authed = market.session === "user" || market.session === "admin";
        if (!authed) return route.fallback();
        admin.requests.push(`${method} ${path}${url.search}`);
        // 登录了但不是管理员：管理接口回 `forbidden`，页面据此回控制台。
        if (market.session !== "admin") return fail(route, "forbidden");
        const body = method === "GET" || request.postData() === null ? undefined : request.postDataJSON();
        if (method !== "GET") {
            admin.writes.push({method, path, body});
            market.requests.push(`${method} ${path}`);
        }
        const reason = (): boolean => {
            check(AdminReasonRequest, body, `${method} ${path} body`);
            return typeof (body as {reason?: unknown} | undefined)?.reason === "string";
        };

        if (method === "GET" && path === "/admin/queue") return json(route, 200, {versions: admin.versions, sources: admin.sources}, AdminQueueResponse);
        const approve = /^\/admin\/plugins\/([^/]+)\/approve$/u.exec(path);
        if (method === "POST" && approve !== null) {
            check(ApproveVersionsRequest, body, "approve body");
            const id = decodeURIComponent(approve[1]!);
            const chosen = new Set((body as {versions: string[]}).versions);
            admin.versions = admin.versions.filter((item) => !(item.pluginId === id && chosen.has(item.version.version)));
            return route.fulfill({status: 204});
        }
        const reject = /^\/admin\/plugins\/([^/]+)\/versions\/([^/]+)\/reject$/u.exec(path);
        if (method === "POST" && reject !== null) {
            reason();
            admin.versions = admin.versions.filter((item) => !(item.pluginId === decodeURIComponent(reject[1]!) && item.version.version === decodeURIComponent(reject[2]!)));
            return route.fulfill({status: 204});
        }
        const sourceDecision = /^\/admin\/plugins\/([^/]+)\/source\/(approve|reject)$/u.exec(path);
        if (method === "POST" && sourceDecision !== null) {
            if (sourceDecision[2] === "approve") check(ApproveSourceRequest, body, "source approve body");
            else reason();
            const id = decodeURIComponent(sourceDecision[1]!);
            admin.sources = admin.sources.filter((item) => item.pluginId !== id);
            if (sourceDecision[2] === "approve") admin.versions = admin.versions.map((item) => (item.pluginId === id ? {...item, version: {...item.version, pendingReasons: item.version.pendingReasons.filter((entry) => entry !== "source")}} : item));
            return route.fulfill({status: 204});
        }

        if (method === "GET" && path === "/admin/featured") return json(route, 200, featuredBody(), FeaturedAdminResponse);
        if (method === "PUT" && path === "/admin/featured") {
            check(ReplaceFeaturedRequest, body, "PUT featured body");
            if (featuredGate !== null) {
                const gate = featuredGate;
                featuredGate = null;
                await gate;
            }
            const input = body as {revision: number; items: Array<{pluginId: string; note?: string}>};
            if (input.revision !== admin.featuredRevision) return fail(route, "review_stale");
            if (input.items.length > MARKET_LIMITS.featuredMax) return fail(route, "bad_request");
            const known = new Map(market.plugins.map((entry) => [entry.id, entry]));
            admin.featured = input.items.map((entry) => ({pluginId: entry.pluginId, note: entry.note ?? null, createdAt: iso(NOW), createdBy: {userId: 7, username: "chen"}, visible: known.has(entry.pluginId), displayName: known.get(entry.pluginId)?.displayName ?? null}));
            admin.featuredRevision += 1;
            return json(route, 200, featuredBody(), FeaturedAdminResponse);
        }

        if (method === "GET" && path === "/admin/bans") return json(route, 200, {items: admin.bans}, BanListResponse);
        if (method === "POST" && path === "/admin/bans") {
            check(CreateBanRequest, body, "POST bans body");
            const input = body as {id: string; versions: string; reason: string; note?: string};
            const ban: BanRow = {id: admin.bans.length + 1, pluginId: input.id, versions: input.versions, reason: input.reason, note: input.note ?? null, at: iso(NOW), createdBy: {kind: "admin", userId: 7}, revokedAt: null, revokedBy: null};
            admin.bans = [ban, ...admin.bans];
            return json(route, 201, ban, Ban);
        }
        const revoke = /^\/admin\/bans\/(\d+)\/revoke$/u.exec(path);
        if (method === "POST" && revoke !== null) {
            reason();
            admin.bans = admin.bans.map((ban) => (ban.id === Number(revoke[1]) ? {...ban, revokedAt: iso(NOW), revokedBy: {kind: "admin" as const, userId: 7}} : ban));
            return route.fulfill({status: 204});
        }

        if (method === "GET" && path === "/admin/publishers") {
            const q = url.searchParams.get("q") ?? "";
            const state = url.searchParams.get("state") ?? "";
            const matched = admin.publishers.filter((item) => item.name.includes(q));
            const counts = {active: matched.filter((item) => item.state === "active").length, frozen: matched.filter((item) => item.state === "frozen").length};
            return json(route, 200, {...paged(matched.filter((item) => state === "" || item.state === state), url.searchParams, path), counts}, AdminPublisherListResponse);
        }
        const publisher = /^\/admin\/publishers\/([^/]+)\/(freeze|unfreeze|transfer)$/u.exec(path);
        if (method === "POST" && publisher !== null) {
            const name = decodeURIComponent(publisher[1]!);
            if (publisher[2] === "transfer") check(TransferPublisherRequest, body, "transfer body");
            else reason();
            if (publisher[2] !== "transfer") admin.publishers = admin.publishers.map((item) => (item.name === name ? {...item, state: publisher[2] === "freeze" ? ("frozen" as const) : ("active" as const), frozenReason: publisher[2] === "freeze" ? (body as {reason: string}).reason : null} : item));
            return route.fulfill({status: 204});
        }

        if (method === "GET" && path === "/admin/delisted-plugins") return json(route, 200, paged(admin.delisted, url.searchParams, path), DelistedPluginListResponse);
        if (method === "GET" && path === "/admin/hosted-problems") return json(route, 200, paged(admin.problems, url.searchParams, path), HostedProblemListResponse);
        if (method === "GET" && path === "/admin/name-alerts") return json(route, 200, {items: admin.nameAlerts}, NameAlertListResponse);
        if (method === "GET" && path === "/admin/audit") return json(route, 200, paged(admin.audit, url.searchParams, path), AuditListResponse);

        const restore = /^\/admin\/plugins\/([^/]+)\/restore$/u.exec(path);
        if (method === "POST" && restore !== null) {
            admin.delisted = admin.delisted.filter((item) => item.pluginId !== decodeURIComponent(restore[1]!));
            return route.fulfill({status: 204});
        }
        const clear = /^\/admin\/plugins\/([^/]+)\/versions\/([^/]+)\/hosted-problem\/clear$/u.exec(path);
        if (method === "POST" && clear !== null) {
            admin.problems = admin.problems.filter((item) => !(item.pluginId === decodeURIComponent(clear[1]!) && item.version === decodeURIComponent(clear[2]!)));
            return route.fulfill({status: 204});
        }
        return route.fallback();
    });
    return admin;
}
