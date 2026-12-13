/**
 * 作者与管理员接口的假实现，叠在 `fake-api.ts` 之上（后注册的 `page.route` 先匹配，不认识的请求 `fallback` 给前者）。
 * 请求体按合同 schema 核对，对不上记进 `market.contractViolations`；每个写请求记进 `account.writes`，用例据此断言“发了什么”。
 *
 * 时间：冷却与“检查中”都由用例推进，不依赖真实计时：`account.now` 是假接口认的当前时刻，`finishCheck` 把检查置为完成。
 */

import {
    AdminReasonRequest,
    AuthorRemovalRequest,
    ChangeRepositoryRequest,
    CreatePublisherRequest,
    MARKET_ERROR_STATUS,
    MARKET_LIMITS,
    MarketErrorBody,
    MarketMeResponse,
    PluginDetail,
    Publisher,
    RegisterPluginRequest,
    type MarketErrorCode,
    type PluginVersion,
    type VersionState,
} from "@notnotype/nb-site-market-contract";
import type {Page, Route} from "@playwright/test";
import type {Static, TSchema} from "typebox";
import {Value} from "typebox/value";

import type {FakeMarket} from "./fake-api";

export interface FakeAccount {
    /** 假接口认的当前时刻（毫秒）；冷却按它算。 */
    now: number;
    publishers: Array<Static<typeof Publisher>>;
    /** 控制台里看得到的插件：自己的，加上管理员能看的别人的。 */
    managed: Map<string, PluginDetail>;
    /** 已被别人占用的发布者名。 */
    takenPublishers: Set<string>;
    readonly writes: Array<{method: string; path: string; body: unknown}>;
    /**
     * 让某个写请求失败：键写 `方法 路径`（`POST /publishers`、`POST /plugins/acme.outline/delist`），值是失败码；`times` 次之后恢复（缺省一直失败）。
     * 请求照样记进 `writes`（页面确实发了），只是不改假数据。
     */
    failures: Map<string, {error: MarketErrorCode; times?: number}>;
    /** 把某个插件的检查置为完成，并记下最近检查时刻。 */
    finishCheck(id: string): void;
}

const iso = (ms: number): string => new Date(ms).toISOString();

export function managedVersion(version: string, state: VersionState, patch: Partial<PluginVersion> = {}): PluginVersion {
    return {
        version,
        tag: `v${version}`,
        state,
        failure: null,
        pendingReasons: [],
        findings: [],
        checkedSource: {repoId: 1, path: "acme/outline"},
        sha256: "a".repeat(64),
        size: 1_887_437,
        decisionReason: null,
        withdrawnReason: null,
        includedAt: state === "included" || state === "withdrawn" ? "2026-11-02T12:00:00.000Z" : null,
        hostedProblem: null,
        ...patch,
    };
}

export function managedPlugin(id: string, patch: Partial<PluginDetail> = {}): PluginDetail {
    const versions = patch.versions ?? [];
    const counts = {check_failed: 0, pending: 0, included: 0, refused: 0, withdrawn: 0};
    for (const version of versions) counts[version.state] += 1;
    return {
        id,
        publisher: id.slice(0, id.indexOf(".")),
        repository: "acme/outline",
        verified: true,
        delisted: false,
        checking: false,
        lastCheckAt: "2026-12-09T12:00:00.000Z",
        transientReason: null,
        checkError: null,
        sourcePending: null,
        versionCounts: counts,
        nextManualCheckAt: null,
        source: {repoId: 1, path: "acme/outline"},
        requestedRepository: null,
        versions,
        waitingTags: [],
        ...patch,
    };
}

function summaryOf(detail: PluginDetail) {
    const {source: _source, requestedRepository: _requested, versions: _versions, waitingTags: _waiting, ...summary} = detail;
    return summary;
}

export async function installFakeAccount(page: Page, market: FakeMarket, options: {publishers?: string[]; plugins?: PluginDetail[]} = {}): Promise<FakeAccount> {
    const account: FakeAccount = {
        now: Date.parse("2026-12-10T12:00:00.000Z"),
        publishers: (options.publishers ?? ["acme"]).map((name) => ({name, state: "active", createdAt: "2026-08-02T12:00:00.000Z"})),
        managed: new Map((options.plugins ?? []).map((plugin) => [plugin.id, plugin])),
        takenPublishers: new Set(["taken"]),
        writes: [],
        failures: new Map(),
        finishCheck(id) {
            const plugin = account.managed.get(id);
            if (plugin !== undefined) account.managed.set(id, {...plugin, checking: false, lastCheckAt: iso(account.now)});
        },
    };

    const failed = new Map<string, number>();
    const check = (schema: TSchema, value: unknown, label: string): void => {
        if (!Value.Check(schema, value)) market.contractViolations.push(`${label}: ${JSON.stringify([...Value.Errors(schema, value)].slice(0, 2))}`);
    };
    const json = (route: Route, status: number, body: unknown, schema?: TSchema, headers: Record<string, string> = {}): Promise<void> => {
        if (schema !== undefined) check(schema, body, `${route.request().method()} ${new URL(route.request().url()).pathname}`);
        return route.fulfill({status, contentType: "application/json; charset=utf-8", headers, body: JSON.stringify(body)});
    };
    const fail = (route: Route, code: MarketErrorCode, headers: Record<string, string> = {}): Promise<void> => json(route, MARKET_ERROR_STATUS[code], {error: code, message: code}, MarketErrorBody, headers);
    const isOwner = (plugin: PluginDetail): boolean => account.publishers.some((publisher) => publisher.name === plugin.publisher);
    const isAdmin = (): boolean => market.session === "admin";
    const detailOf = (plugin: PluginDetail): PluginDetail => ({...plugin, versionCounts: recount(plugin)});

    await page.route(/\/api\/market\/v1\/(?:me|publishers|plugins|admin\/plugins)(?:\/|$|\?)/u, async (route) => {
        const request = route.request();
        const url = new URL(request.url());
        const path = url.pathname.replace(/^\/api\/market\/v1/u, "");
        const method = request.method();
        const authed = market.session === "user" || market.session === "admin";

        if (path === "/me" && authed) {
            const body = {
                user: {id: 7, username: "chen", displayName: "陈", role: market.session === "admin" ? "admin" : "user"},
                publishers: account.publishers,
                plugins: [...account.managed.values()].filter(isOwner).map((plugin) => summaryOf(detailOf(plugin))),
            };
            return json(route, 200, body, MarketMeResponse);
        }
        if (!authed) return route.fallback();
        if (method !== "GET") {
            const body = request.postData() === null ? undefined : request.postDataJSON();
            account.writes.push({method, path, body});
            market.requests.push(`${method} ${path}`);
            const failure = account.failures.get(`${method} ${path}`);
            if (failure !== undefined) {
                const count = (failed.get(`${method} ${path}`) ?? 0) + 1;
                failed.set(`${method} ${path}`, count);
                if (failure.times === undefined || count <= failure.times) return fail(route, failure.error);
            }
        }

        if (method === "POST" && path === "/publishers") {
            const input = request.postDataJSON() as {name: string};
            check(CreatePublisherRequest, input, "POST /publishers body");
            if (account.takenPublishers.has(input.name)) return fail(route, "publisher_taken");
            if (account.publishers.length >= MARKET_LIMITS.publishersPerAccount) return fail(route, "publisher_limit");
            const created = {name: input.name, state: "active" as const, createdAt: iso(account.now)};
            account.publishers.push(created);
            return json(route, 201, created, Publisher);
        }
        if (method === "POST" && path === "/plugins") {
            const input = request.postDataJSON() as {id: string; repository: string};
            check(RegisterPluginRequest, input, "POST /plugins body");
            if (account.managed.has(input.id)) return fail(route, "already_registered");
            if (!account.publishers.some((publisher) => input.id.startsWith(`${publisher.name}.`))) return fail(route, "forbidden");
            const created = managedPlugin(input.id, {repository: input.repository, verified: false, checking: true, lastCheckAt: null, source: null});
            account.managed.set(input.id, created);
            return json(route, 201, created, PluginDetail);
        }

        const own = /^\/plugins\/([^/]+)(?:\/(.+))?$/u.exec(path);
        const adminPath = /^\/admin\/plugins\/([^/]+)\/(.+)$/u.exec(path);
        const id = decodeURIComponent((own ?? adminPath)?.[1] ?? "");
        const plugin = account.managed.get(id);
        if (own === null && adminPath === null) return route.fallback();
        if (plugin === undefined) return fail(route, "not_found");
        const rest = (own?.[2] ?? adminPath?.[2]) ?? "";

        if (method === "GET" && own !== null && rest === "") {
            if (!isOwner(plugin) && !isAdmin()) return fail(route, "forbidden");
            return json(route, 200, detailOf(plugin), PluginDetail);
        }
        const patchPlugin = (next: Partial<PluginDetail>): void => void account.managed.set(id, {...plugin, ...next});

        if (own !== null) {
            if (!isOwner(plugin)) return fail(route, "forbidden");
            if (method === "DELETE" && rest === "") {
                if (plugin.verified) return fail(route, "bad_request");
                account.managed.delete(id);
                return route.fulfill({status: 204});
            }
            if (method === "POST" && rest === "check") {
                if (plugin.nextManualCheckAt !== null && Date.parse(plugin.nextManualCheckAt) > account.now) return fail(route, "rate_limited", {"Retry-After": "60"});
                patchPlugin({checking: true, nextManualCheckAt: iso(account.now + MARKET_LIMITS.manualCheckIntervalMs)});
                return route.fulfill({status: 202});
            }
            const recheck = /^versions\/([^/]+)\/recheck$/u.exec(rest);
            if (method === "POST" && recheck !== null) {
                const version = plugin.versions.find((entry) => entry.version === decodeURIComponent(recheck[1]!));
                if (version === undefined) return fail(route, "not_found");
                if (version.state !== "check_failed" && version.state !== "pending") return fail(route, "not_recheckable");
                if (plugin.nextManualCheckAt !== null && Date.parse(plugin.nextManualCheckAt) > account.now) return fail(route, "rate_limited", {"Retry-After": "60"});
                patchPlugin({checking: true, nextManualCheckAt: iso(account.now + MARKET_LIMITS.manualCheckIntervalMs)});
                return route.fulfill({status: 202});
            }
            if (method === "POST" && rest === "repository") {
                const input = request.postDataJSON() as {repository: string};
                check(ChangeRepositoryRequest, input, "POST repository body");
                const next = {...plugin, requestedRepository: input.repository, sourcePending: {repoId: 2, path: input.repository, requested: true}};
                account.managed.set(id, next);
                return json(route, 200, detailOf(next), PluginDetail);
            }
            const withdraw = /^versions\/([^/]+)\/withdraw$/u.exec(rest);
            if (method === "POST" && (withdraw !== null || rest === "delist")) {
                const body = request.postData() === null ? {} : request.postDataJSON();
                check(AuthorRemovalRequest, body, `POST ${rest} body`);
                if (withdraw !== null) {
                    const version = decodeURIComponent(withdraw[1]!);
                    patchPlugin({versions: plugin.versions.map((entry) => (entry.version === version ? {...entry, state: "withdrawn" as const, withdrawnReason: (body as {reason?: string}).reason ?? null} : entry))});
                } else patchPlugin({delisted: true});
                return route.fulfill({status: 204});
            }
            return route.fallback();
        }

        // 管理员版：理由必填的写 `AdminReasonRequest`，恢复、释放、清除没有请求体。
        if (!isAdmin()) return fail(route, "forbidden");
        const adminWithdraw = /^versions\/([^/]+)\/withdraw$/u.exec(rest);
        if (method === "POST" && (adminWithdraw !== null || rest === "delist")) {
            const body = request.postDataJSON();
            check(AdminReasonRequest, body, `POST admin ${rest} body`);
            if (adminWithdraw !== null) {
                const version = decodeURIComponent(adminWithdraw[1]!);
                patchPlugin({versions: plugin.versions.map((entry) => (entry.version === version ? {...entry, state: "withdrawn" as const, withdrawnReason: (body as {reason: string}).reason} : entry))});
            } else patchPlugin({delisted: true});
            return route.fulfill({status: 204});
        }
        if (method === "POST" && rest === "restore") {
            patchPlugin({delisted: false});
            return route.fulfill({status: 204});
        }
        if (method === "POST" && rest === "release") {
            account.managed.delete(id);
            return route.fulfill({status: 204});
        }
        const clear = /^versions\/([^/]+)\/hosted-problem\/clear$/u.exec(rest);
        if (method === "POST" && clear !== null) {
            const version = decodeURIComponent(clear[1]!);
            patchPlugin({versions: plugin.versions.map((entry) => (entry.version === version ? {...entry, hostedProblem: null} : entry))});
            return route.fulfill({status: 204});
        }
        return route.fallback();
    });
    return account;
}

function recount(plugin: PluginDetail): PluginDetail["versionCounts"] {
    const counts = {check_failed: 0, pending: 0, included: 0, refused: 0, withdrawn: 0};
    for (const version of plugin.versions) counts[version.state] += 1;
    return counts;
}
