/**
 * 假接口：`page.route` 截下页面发往 `/api/` 与 `/auth/` 的请求，按合同的形状回答。每个回应按合同包的 schema 核对，对不上记进
 * `contractViolations`；没准备的请求记进 `unexpected`。两者在用例结束时断言为空，免得页面多发了请求或假数据走样而场景照样通过。
 *
 * 公开目录的查询逻辑（搜索、分类、标签、排序、分页）只实现到够页面验证的程度，不复刻服务端的相关度分档；服务端的语义由合同测试覆盖。
 */

import {
    CatalogCategoriesResponse,
    CatalogFeaturedResponse,
    CatalogListResponse,
    CatalogPluginDetail,
    CatalogPublisherResponse,
    MARKET_CATEGORIES,
    MARKET_ERROR_STATUS,
    MarketErrorBody,
    MarketMeResponse,
    MarketMetaResponse,
    type CatalogPlugin,
    type CatalogVersion,
    type MarketErrorCode,
} from "@notnotype/nb-site-market-contract";
import type {Page, Route} from "@playwright/test";
import type {TSchema} from "typebox";
import {Value} from "typebox/value";

export type FakeSession = "anonymous" | "user" | "admin" | "consent_required" | "banned" | "unavailable";

export interface FakePlugin extends CatalogPlugin {
    /** 详情里的版本；缺省时只有代表版本一条。 */
    readonly versions?: readonly CatalogVersion[];
    readonly installable?: boolean;
}

export interface FakeFeatured {
    readonly id: string;
    readonly note: string | null;
}

export interface Failure {
    readonly error: MarketErrorCode;
    readonly retryAfterSeconds?: number;
    /** 失败几次后恢复；缺省一直失败。 */
    readonly times?: number;
}

const META = {siteUrl: "https://neurobook.net", accountUrl: "https://account.neurobook.net", termsUrl: "https://account.neurobook.net/terms", privacyUrl: "https://account.neurobook.net/privacy", marketUrl: "https://market.neurobook.net"};

function plugin(partial: Partial<FakePlugin> & Pick<FakePlugin, "id" | "displayName" | "description" | "categories" | "keywords">): FakePlugin {
    const dot = partial.id.indexOf(".");
    return {
        publisher: partial.id.slice(0, dot),
        license: "MIT",
        repository: `https://github.com/${partial.id.slice(0, dot)}/${partial.id.slice(dot + 1)}`,
        version: "1.0.0",
        engines: ">=0.9.0",
        hostFeatures: [],
        contributes: {serverCode: false, browserCode: true, agentTools: 0, views: 1, skills: 0, profiles: 0},
        firstIncludedAt: "2026-08-02T12:00:00.000Z",
        updatedAt: "2026-11-01T12:00:00.000Z",
        ...partial,
    };
}

/** 十三个插件：分类、发布者与更新时刻各不相同，足够翻页（每页 24 个时不翻；测翻页时请求 `pageSize` 小一点）。 */
export const SEED_PLUGINS: readonly FakePlugin[] = [
    plugin({id: "acme.outline", displayName: "大纲卡片", description: "把章节大纲拆成卡片，笔记与草稿挂在卡片背面，写到哪张亮哪张。", categories: ["writing"], keywords: ["大纲", "卡片", "结构"], version: "1.4.0", updatedAt: "2026-12-10T12:00:00.000Z", contributes: {serverCode: false, browserCode: true, agentTools: 0, views: 1, skills: 0, profiles: 0}}),
    plugin({id: "muer.persona", displayName: "人物透镜", description: "让 Agent 按人物卡回答“这个人此刻知道什么、不知道什么”。", categories: ["agents"], keywords: ["人物", "设定", "问答"], version: "0.9.2", updatedAt: "2026-12-07T12:00:00.000Z", contributes: {serverCode: true, browserCode: true, agentTools: 2, views: 0, skills: 1, profiles: 0}}),
    plugin({id: "linyu.ink", displayName: "墨色", description: "暖纸与墨色的一套配色，夜里写作不刺眼，宋体正文更沉。", categories: ["appearance"], keywords: ["配色", "夜间"], version: "1.2.0", updatedAt: "2026-12-05T12:00:00.000Z", contributes: {serverCode: false, browserCode: true, agentTools: 0, views: 0, skills: 0, profiles: 0}}),
    plugin({id: "qingyou.epub", displayName: "EPUB 导出", description: "把作品导出成带目录、封面与脚注的 EPUB，可选只导出已发布章节。", categories: ["import-export"], keywords: ["导出", "epub", "电子书"], version: "1.6.0", updatedAt: "2026-12-02T12:00:00.000Z", contributes: {serverCode: true, browserCode: true, agentTools: 0, views: 1, skills: 0, profiles: 0}}),
    plugin({id: "acme.wordgoal", displayName: "字数目标", description: "给每天、每章定字数目标，状态栏显示今天还差多少。", categories: ["productivity"], keywords: ["字数", "目标", "状态栏"], version: "3.0.1", updatedAt: "2026-12-04T12:00:00.000Z"}),
    plugin({id: "qingyou.scratch", displayName: "随手笔记", description: "在侧栏记零散的灵感与笔记，按章节自动归档，写到那一章时浮上来。", categories: ["writing"], keywords: ["笔记", "灵感", "大纲"], version: "2.1.3", updatedAt: "2026-12-09T12:00:00.000Z"}),
    plugin({id: "linyu.typewriter", displayName: "打字机模式", description: "光标所在行固定在屏幕中央，周围段落淡出，只看眼前这一句。", categories: ["writing"], keywords: ["专注", "编辑器"], version: "2.0.0", updatedAt: "2026-11-30T12:00:00.000Z"}),
    plugin({id: "acme.clip", displayName: "资料笔记", description: "把网页摘录与读书笔记挂到对应章节旁，引用时一键插入出处。", categories: ["research"], keywords: ["资料", "笔记", "大纲"], version: "0.7.2", updatedAt: "2026-11-28T12:00:00.000Z"}),
    plugin({id: "muer.timeline", displayName: "故事时间线", description: "把事件按故事内时间排成一条线，章节之间的先后一眼看清。", categories: ["plotting"], keywords: ["时间线", "事件"], version: "1.1.0", updatedAt: "2026-11-20T12:00:00.000Z"}),
    plugin({id: "linyu.polish", displayName: "文风润色", description: "按你定的文风样例润色选中的段落，保留原意。", categories: ["review", "writing"], keywords: ["润色", "文风"], version: "0.3.0", updatedAt: "2026-11-18T12:00:00.000Z", contributes: {serverCode: true, browserCode: false, agentTools: 1, views: 0, skills: 0, profiles: 0}}),
    plugin({id: "qingyou.trans", displayName: "双语对照", description: "左右分栏对照原文与译文，译文改动同步标出。", categories: ["translation"], keywords: ["翻译", "对照"], version: "0.5.0", updatedAt: "2026-11-10T12:00:00.000Z"}),
    plugin({id: "acme.cover", displayName: "封面生成", description: "按书名与简介生成封面草图。", categories: ["media"], keywords: ["封面", "图片"], version: "0.2.0", updatedAt: "2026-10-30T12:00:00.000Z", contributes: {serverCode: true, browserCode: true, agentTools: 1, views: 1, skills: 0, profiles: 0}}),
    plugin({id: "muer.sync", displayName: "云端同步", description: "把作品同步到你自己的网盘。", categories: ["integrations"], keywords: ["同步", "网盘"], version: "0.4.1", updatedAt: "2026-10-12T12:00:00.000Z"}),
];

export function seedVersions(version: string, extra: readonly Partial<CatalogVersion>[] = []): CatalogVersion[] {
    const base = (v: string, at: string, size: number, patch: Partial<CatalogVersion> = {}): CatalogVersion => ({
        version: v,
        state: "included",
        engines: ">=0.9.0",
        hostFeatures: [],
        contributes: {serverCode: false, browserCode: true, agentTools: 0, views: 1, skills: 0, profiles: 0},
        sha256: Array.from(v + at, (c) => c.charCodeAt(0).toString(16)).join("").padEnd(64, "0").slice(0, 64),
        size,
        includedAt: at,
        source: "acme/outline",
        bans: [],
        ...patch,
    });
    return [base(version, "2026-12-10T12:00:00.000Z", 1_887_437), base("1.3.2", "2026-11-28T12:00:00.000Z", 1_850_000), base("1.3.0", "2026-11-02T12:00:00.000Z", 1_780_000), base("1.2.1", "2026-10-15T12:00:00.000Z", 1_690_000), base("1.2.0", "2026-10-01T12:00:00.000Z", 1_600_000, {state: "withdrawn"}), base("1.1.0", "2026-09-01T12:00:00.000Z", 1_500_000), base("1.0.0", "2026-08-02T12:00:00.000Z", 1_400_000), ...extra.map((patch) => base(patch.version ?? "0.0.1", patch.includedAt ?? "2026-08-01T12:00:00.000Z", 1_000_000, patch))];
}

export interface FakeMarketOptions {
    session?: FakeSession;
    plugins?: readonly FakePlugin[];
    featured?: readonly FakeFeatured[];
    /** 精选接口失败。 */
    featuredFails?: boolean;
}

export interface FakeMarket {
    session: FakeSession;
    plugins: FakePlugin[];
    featured: FakeFeatured[];
    /** 命中这条键（写法见 `keyMatches`）的请求失败。 */
    failures: Map<string, Failure>;
    /** 命中这条键的请求先挂着，调用返回的函数放行；同一条键只能挂一次，要分先后放行就用查询参数区分成不同的键。 */
    hold(key: string): () => void;
    /** 页面发出的全部请求，`方法 路径?查询串`，按到达顺序。 */
    readonly requests: string[];
    /** 假接口答完（含被页面取消后答不出去）的请求，写法同 `requests`，按答完的先后；扣住后放行的请求在这里排在放行之后。 */
    readonly answered: string[];
    readonly contractViolations: string[];
    readonly unexpected: string[];
}

function matches(schema: TSchema, value: unknown, label: string, into: string[]): void {
    if (!Value.Check(schema, value)) into.push(`${label}: ${JSON.stringify([...Value.Errors(schema, value)].slice(0, 2))}`);
}

/**
 * 失败与扣住的键：不带 `?` 时按路径前缀比；带 `?` 时路径要完全相同，写出的查询参数都要在请求里出现且值相同（`/catalog/plugins?q=大纲`），
 * 不带参数的 `/catalog/plugins?` 只命中列表请求、不命中详情。
 */
function keyMatches(key: string, path: string, params: URLSearchParams): boolean {
    const mark = key.indexOf("?");
    if (mark < 0) return path.startsWith(key);
    if (path !== key.slice(0, mark)) return false;
    for (const [name, value] of new URLSearchParams(key.slice(mark + 1))) if (params.get(name) !== value) return false;
    return true;
}

function sortPlugins(list: readonly FakePlugin[], sort: string): FakePlugin[] {
    const copy = [...list];
    if (sort === "name") return copy.sort((a, b) => (a.displayName ?? a.id).localeCompare(b.displayName ?? b.id, "zh-CN"));
    if (sort === "first-included") return copy.sort((a, b) => b.firstIncludedAt.localeCompare(a.firstIncludedAt) || a.id.localeCompare(b.id));
    return copy.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id));
}

function filterPlugins(list: readonly FakePlugin[], params: URLSearchParams): FakePlugin[] {
    const q = (params.get("q") ?? "").trim().toLowerCase();
    const category = params.get("category") ?? "";
    const tag = params.get("tag") ?? "";
    const found = list.filter((entry) => {
        if (category !== "" && !entry.categories.includes(category)) return false;
        if (tag !== "" && !entry.keywords.includes(tag)) return false;
        if (q === "") return true;
        return [entry.id, entry.displayName ?? "", entry.description ?? "", ...entry.keywords].some((text) => text.toLowerCase().includes(q));
    });
    return sortPlugins(found, params.get("sort") ?? "updated");
}

function paged(list: readonly FakePlugin[], params: URLSearchParams): {items: CatalogPlugin[]; total: number; page: number; pageSize: number} {
    const pageSize = Number(params.get("pageSize") ?? 24);
    const page = Number(params.get("page") ?? 1);
    return {items: list.slice((page - 1) * pageSize, page * pageSize).map(stripFake), total: list.length, page, pageSize};
}

function stripFake(entry: FakePlugin): CatalogPlugin {
    const {versions: _versions, installable: _installable, ...rest} = entry;
    return rest;
}

export async function installFakeMarket(page: Page, options: FakeMarketOptions = {}): Promise<FakeMarket> {
    const holds = new Map<string, Promise<void>>();
    const releases = new Map<string, () => void>();
    const seen = new Map<string, number>();
    const state: FakeMarket = {
        session: options.session ?? "anonymous",
        plugins: [...(options.plugins ?? SEED_PLUGINS)],
        featured: [...(options.featured ?? [])],
        failures: new Map(),
        requests: [],
        answered: [],
        contractViolations: [],
        unexpected: [],
        hold(key) {
            const gate = new Promise<void>((resolve) => releases.set(key, resolve));
            holds.set(key, gate);
            return () => releases.get(key)?.();
        },
    };
    if (options.featuredFails === true) state.failures.set("/catalog/featured", {error: "unavailable"});

    function json(route: Route, status: number, body: unknown, schema?: TSchema, headers: Record<string, string> = {}): Promise<void> {
        if (schema !== undefined) matches(schema, body, `${route.request().method()} ${new URL(route.request().url()).pathname}`, state.contractViolations);
        return route.fulfill({status, contentType: "application/json; charset=utf-8", headers, body: JSON.stringify(body)});
    }
    const error = (route: Route, code: MarketErrorCode, headers: Record<string, string> = {}): Promise<void> =>
        json(route, MARKET_ERROR_STATUS[code], {error: code, message: code}, MarketErrorBody, headers);

    const answer = async (route: Route, label: string): Promise<void> => {
        const request = route.request();
        const url = new URL(request.url());
        const path = url.pathname.replace(/^\/api\/market\/v1/u, "");
        state.requests.push(label);

        for (const [key, gate] of holds) if (keyMatches(key, path, url.searchParams)) await gate;
        for (const [prefix, failure] of state.failures) {
            if (!keyMatches(prefix, path, url.searchParams)) continue;
            const count = (seen.get(prefix) ?? 0) + 1;
            seen.set(prefix, count);
            if (failure.times !== undefined && count > failure.times) continue;
            return error(route, failure.error, failure.retryAfterSeconds === undefined ? {} : {"Retry-After": String(failure.retryAfterSeconds)});
        }

        if (request.method() === "POST" && url.pathname === "/auth/logout") {
            state.session = "anonymous";
            return route.fulfill({status: 204});
        }
        if (request.method() !== "GET") {
            state.unexpected.push(`${request.method()} ${path}`);
            return error(route, "bad_request");
        }
        if (path === "/meta") return json(route, 200, META, MarketMetaResponse);
        if (path === "/me") {
            switch (state.session) {
                case "anonymous":
                    return error(route, "unauthenticated");
                case "consent_required":
                    return error(route, "consent_required");
                case "banned":
                    return error(route, "account_banned");
                case "unavailable":
                    return error(route, "unavailable");
                default:
                    return json(route, 200, {user: {id: 7, username: "chen", displayName: "陈", role: state.session === "admin" ? "admin" : "user"}, publishers: [], plugins: []}, MarketMeResponse);
            }
        }
        if (path === "/catalog/featured") {
            const items = state.featured.flatMap((slot) => {
                const found = state.plugins.find((entry) => entry.id === slot.id);
                return found === undefined ? [] : [{...stripFake(found), note: slot.note}];
            });
            return json(route, 200, {items}, CatalogFeaturedResponse);
        }
        if (path === "/catalog/categories") {
            return json(route, 200, {items: MARKET_CATEGORIES.map((category) => ({id: category.id, count: state.plugins.filter((entry) => entry.categories.includes(category.id)).length}))}, CatalogCategoriesResponse);
        }
        if (path === "/catalog/plugins") return json(route, 200, paged(filterPlugins(state.plugins, url.searchParams), url.searchParams), CatalogListResponse);
        const detail = /^\/catalog\/plugins\/([^/]+)$/u.exec(path);
        if (detail !== null) {
            const found = state.plugins.find((entry) => entry.id === decodeURIComponent(detail[1]!));
            if (found === undefined) return error(route, "not_found");
            const versions = found.versions ?? seedVersions(found.version).slice(0, 1);
            return json(route, 200, {...stripFake(found), install: `official:${found.id}`, installable: found.installable ?? true, versionsTotal: versions.length, versions}, CatalogPluginDetail);
        }
        const publisher = /^\/catalog\/publishers\/([^/]+)$/u.exec(path);
        if (publisher !== null) {
            const name = decodeURIComponent(publisher[1]!);
            const own = state.plugins.filter((entry) => entry.publisher === name);
            if (own.length === 0) return error(route, "not_found");
            return json(route, 200, {...paged(filterPlugins(own, url.searchParams), url.searchParams), publisher: {name, since: "2026-08-02T12:00:00.000Z"}}, CatalogPublisherResponse);
        }
        state.unexpected.push(`${request.method()} ${path}`);
        return error(route, "not_found");
    };
    await page.route(/\/(?:api|auth)\//u, async (route) => {
        const url = new URL(route.request().url());
        const label = `${route.request().method()} ${url.pathname.replace(/^\/api\/market\/v1/u, "")}${url.search}`;
        try {
            await answer(route, label);
        } catch (failure) {
            // 页面已经取消的请求（扣住期间被换掉的旧提交）放行后答不出去，不是假接口的错。
            if (!(failure instanceof Error) || !/closed|aborted|already handled|disposed/iu.test(failure.message)) throw failure;
        } finally {
            state.answered.push(label);
        }
    });
    return state;
}
