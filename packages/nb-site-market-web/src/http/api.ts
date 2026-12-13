import {
    MARKET_API_PREFIX,
    MARKET_AUTH_PREFIX,
    MARKET_ERROR_STATUS,
    MARKET_PATHS,
    type CatalogCategoriesResponse,
    type CatalogFeaturedResponse,
    type CatalogListResponse,
    type CatalogPluginDetail,
    type CatalogPublisherResponse,
    type MarketErrorCode,
    type MarketMeResponse,
    type MarketMetaResponse,
} from "@notnotype/nb-site-market-contract/constants";

/**
 * 市场网页的接口客户端。失败体是 `{error: "<码>", message}`，码是 `MARKET_ERROR_STATUS` 的键；认不出的体与非 JSON 的回应都归成 `network`
 * （带状态码），页面按“服务端响应异常”提示。写法照小说站前端的 `nb-site-novels-web/src/http/api.ts`，不照账号站（那边的错误体不是字符串码）。
 */
export type MarketApiFailure =
    | {readonly kind: "code"; readonly code: MarketErrorCode; readonly status: number; readonly retryAfterSeconds?: number; readonly details?: Record<string, unknown>}
    | {readonly kind: "network"; readonly status?: number}
    | {readonly kind: "aborted"};

export type ApiResult<T> = {readonly ok: true; readonly value: T} | {readonly ok: false; readonly failure: MarketApiFailure};

/** 任何请求撞上这四个码都说明会话状态变了：交给应用上下文重新确认。`localHandles` 里的码由调用方自己处理，不触发。 */
export interface MarketApiHooks {
    readonly onSessionChanged?: () => void;
}

export interface RequestOptions {
    readonly signal?: AbortSignal;
    readonly localHandles?: ReadonlySet<MarketErrorCode>;
}

export interface MarketApiClient {
    meta(signal?: AbortSignal): Promise<ApiResult<MarketMetaResponse>>;
    me(options?: RequestOptions): Promise<ApiResult<MarketMeResponse>>;
    logout(): Promise<ApiResult<void>>;
    /** 公开目录（`site.market` 输出 22 到 27）：不登录、只读；响应 60 秒内可被浏览器缓存，所以调用方的查询串要稳定。 */
    featured(signal?: AbortSignal): Promise<ApiResult<CatalogFeaturedResponse>>;
    categories(signal?: AbortSignal): Promise<ApiResult<CatalogCategoriesResponse>>;
    listPlugins(query: CatalogQuery, signal?: AbortSignal): Promise<ApiResult<CatalogListResponse>>;
    getPlugin(id: string, signal?: AbortSignal): Promise<ApiResult<CatalogPluginDetail>>;
    getPublisher(name: string, query: CatalogQuery, signal?: AbortSignal): Promise<ApiResult<CatalogPublisherResponse>>;
}

/** 列表类接口的查询参数（`q`、`category`、`tag`、`sort`、`page`、`pageSize`），值已按 `catalog/list-query.ts` 写成字符串。 */
export type CatalogQuery = Readonly<Record<string, string | number>>;

const SESSION_CODES: ReadonlySet<string> = new Set<MarketErrorCode>(["unauthenticated", "consent_required", "account_banned", "unavailable"]);

function isKnownErrorCode(value: unknown): value is MarketErrorCode {
    return typeof value === "string" && Object.hasOwn(MARKET_ERROR_STATUS, value);
}

function parseRetryAfter(value: string | null): number | undefined {
    if (value === null) return undefined;
    const seconds = Number(value);
    return Number.isFinite(seconds) && seconds >= 0 ? Math.ceil(seconds) : undefined;
}

export function createMarketApi(fetchImpl: typeof fetch, hooks: MarketApiHooks = {}): MarketApiClient {
    async function request<T>(
        method: string,
        path: string,
        options: {
            body?: unknown;
            query?: Record<string, string | number | boolean | undefined | null>;
            signal?: AbortSignal;
            localHandles?: ReadonlySet<MarketErrorCode>;
            absolutePath?: boolean;
        } = {},
    ): Promise<ApiResult<T>> {
        const base = options.absolutePath ? path : `${MARKET_API_PREFIX}${path}`;
        const params = new URLSearchParams();
        for (const [key, value] of Object.entries(options.query ?? {})) {
            if (value !== undefined && value !== null && value !== "") params.set(key, String(value));
        }
        const qs = params.toString();
        const headers = new Headers();
        let body: BodyInit | undefined;
        if (options.body !== undefined) {
            headers.set("Content-Type", "application/json; charset=utf-8");
            body = JSON.stringify(options.body);
        }

        let response: Response;
        try {
            response = await fetchImpl(qs ? `${base}?${qs}` : base, {method, headers, body, credentials: "same-origin", signal: options.signal});
        } catch (error) {
            if (error instanceof DOMException && error.name === "AbortError") return {ok: false, failure: {kind: "aborted"}};
            return {ok: false, failure: {kind: "network"}};
        }
        if (response.status === 204) return {ok: true, value: undefined as T};

        let payload: unknown = null;
        try {
            if ((response.headers.get("Content-Type") ?? "").includes("application/json")) payload = await response.json();
        } catch {
            payload = null;
        }
        if (response.ok) {
            return payload === null ? {ok: false, failure: {kind: "network", status: response.status}} : {ok: true, value: payload as T};
        }
        const object = payload !== null && typeof payload === "object" ? (payload as Record<string, unknown>) : null;
        const code = object?.error;
        if (!isKnownErrorCode(code)) return {ok: false, failure: {kind: "network", status: response.status}};
        const details = object?.details !== null && typeof object?.details === "object" ? (object.details as Record<string, unknown>) : undefined;
        if (SESSION_CODES.has(code) && !(options.localHandles?.has(code) ?? false)) hooks.onSessionChanged?.();
        return {ok: false, failure: {kind: "code", code, status: response.status, retryAfterSeconds: parseRetryAfter(response.headers.get("Retry-After")), details}};
    }

    return {
        meta: (signal) => request<MarketMetaResponse>("GET", MARKET_PATHS.meta, {signal}),
        me: (options) => request<MarketMeResponse>("GET", MARKET_PATHS.me, options),
        logout: () => request<void>("POST", `${MARKET_AUTH_PREFIX}/logout`, {absolutePath: true}),
        featured: (signal) => request<CatalogFeaturedResponse>("GET", MARKET_PATHS.catalogFeatured, {signal}),
        categories: (signal) => request<CatalogCategoriesResponse>("GET", MARKET_PATHS.catalogCategories, {signal}),
        listPlugins: (query, signal) => request<CatalogListResponse>("GET", MARKET_PATHS.catalogPlugins, {query, signal}),
        getPlugin: (id, signal) => request<CatalogPluginDetail>("GET", MARKET_PATHS.catalogPlugin(id), {signal}),
        getPublisher: (name, query, signal) => request<CatalogPublisherResponse>("GET", MARKET_PATHS.catalogPublisher(name), {query, signal}),
    };
}
