import {
    MARKET_API_PREFIX,
    MARKET_AUTH_PREFIX,
    MARKET_ERROR_STATUS,
    MARKET_PATHS,
    type AdminListQuery,
    type AdminPublisherListQuery,
    type AdminPublisherListResponse,
    type AdminQueueResponse,
    type AuditListQuery,
    type AuditListResponse,
    type BanListResponse,
    type CatalogCategoriesResponse,
    type CatalogFeaturedResponse,
    type CatalogListResponse,
    type CatalogPluginDetail,
    type CatalogPublisherResponse,
    type CreateBanRequest,
    type DelistedPluginListResponse,
    type FeaturedAdminResponse,
    type HostedProblemListResponse,
    type MarketErrorCode,
    type MarketMeResponse,
    type MarketMetaResponse,
    type NameAlertListResponse,
    type PluginDetail,
    type PluginSource,
    type Publisher,
    type ReplaceFeaturedRequest,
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

    /**
     * 作者接口（`site.market` 输出 1 到 9）。写操作的 401 不触发会话刷新：页面就地提示“登录已过期”并保留输入
     * （`site.market-web` 输出 11）；条款待补与被封仍交给应用上下文。
     */
    createPublisher(name: string): Promise<ApiResult<Publisher>>;
    registerPlugin(id: string, repository: string): Promise<ApiResult<PluginDetail>>;
    /** 作者看自己的插件；管理员看任何插件也走这一条。 */
    getManagedPlugin(id: string, signal?: AbortSignal): Promise<ApiResult<PluginDetail>>;
    checkPlugin(id: string): Promise<ApiResult<void>>;
    recheckVersion(id: string, version: string): Promise<ApiResult<void>>;
    changeRepository(id: string, repository: string): Promise<ApiResult<PluginDetail>>;
    withdrawVersion(id: string, version: string, reason?: string): Promise<ApiResult<void>>;
    delistPlugin(id: string, reason?: string): Promise<ApiResult<void>>;
    deleteRegistration(id: string): Promise<ApiResult<void>>;

    /** 管理接口：理由必填的操作在页面先检查，服务端仍会校验。 */
    adminQueue(signal?: AbortSignal): Promise<ApiResult<AdminQueueResponse>>;
    adminApprove(id: string, versions: readonly string[]): Promise<ApiResult<PluginDetail>>;
    adminReject(id: string, version: string, reason: string): Promise<ApiResult<void>>;
    adminApproveSource(id: string, source: PluginSource): Promise<ApiResult<void>>;
    adminRejectSource(id: string, reason: string): Promise<ApiResult<void>>;
    adminWithdraw(id: string, version: string, reason: string): Promise<ApiResult<void>>;
    adminDelist(id: string, reason: string): Promise<ApiResult<void>>;
    adminRestore(id: string): Promise<ApiResult<void>>;
    adminRelease(id: string): Promise<ApiResult<void>>;
    adminClearHostedProblem(id: string, version: string): Promise<ApiResult<void>>;
    adminFeatured(signal?: AbortSignal): Promise<ApiResult<FeaturedAdminResponse>>;
    adminReplaceFeatured(body: ReplaceFeaturedRequest): Promise<ApiResult<FeaturedAdminResponse>>;
    adminBans(signal?: AbortSignal): Promise<ApiResult<BanListResponse>>;
    adminCreateBan(body: CreateBanRequest): Promise<ApiResult<void>>;
    adminRevokeBan(banId: number, reason: string): Promise<ApiResult<void>>;
    adminPublishers(query: AdminPublisherListQuery, signal?: AbortSignal): Promise<ApiResult<AdminPublisherListResponse>>;
    adminFreezePublisher(name: string, reason: string): Promise<ApiResult<void>>;
    adminUnfreezePublisher(name: string, reason: string): Promise<ApiResult<void>>;
    adminTransferPublisher(name: string, username: string): Promise<ApiResult<void>>;
    adminDelisted(query: AdminListQuery, signal?: AbortSignal): Promise<ApiResult<DelistedPluginListResponse>>;
    adminHostedProblems(query: AdminListQuery, signal?: AbortSignal): Promise<ApiResult<HostedProblemListResponse>>;
    adminNameAlerts(signal?: AbortSignal): Promise<ApiResult<NameAlertListResponse>>;
    adminAudit(query: AuditListQuery, signal?: AbortSignal): Promise<ApiResult<AuditListResponse>>;
}

/** 列表类接口的查询参数（`q`、`category`、`tag`、`sort`、`page`、`pageSize`），值已按 `catalog/list-query.ts` 写成字符串。 */
export type CatalogQuery = Readonly<Record<string, string | number>>;

/** 写操作自己处理 401：就地提示“登录已过期”，不让会话刷新把页面换走。 */
const WRITE_HANDLES: ReadonlySet<MarketErrorCode> = new Set<MarketErrorCode>(["unauthenticated"]);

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
        // 204 与 202（检查已受理）都没有响应体。
        if (response.status === 204 || response.status === 202) return {ok: true, value: undefined as T};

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

    const write = <T>(method: string, path: string, body?: unknown): Promise<ApiResult<T>> => request<T>(method, path, {body, localHandles: WRITE_HANDLES});

    return {
        meta: (signal) => request<MarketMetaResponse>("GET", MARKET_PATHS.meta, {signal}),
        me: (options) => request<MarketMeResponse>("GET", MARKET_PATHS.me, options),
        logout: () => request<void>("POST", `${MARKET_AUTH_PREFIX}/logout`, {absolutePath: true}),
        featured: (signal) => request<CatalogFeaturedResponse>("GET", MARKET_PATHS.catalogFeatured, {signal}),
        categories: (signal) => request<CatalogCategoriesResponse>("GET", MARKET_PATHS.catalogCategories, {signal}),
        listPlugins: (query, signal) => request<CatalogListResponse>("GET", MARKET_PATHS.catalogPlugins, {query, signal}),
        getPlugin: (id, signal) => request<CatalogPluginDetail>("GET", MARKET_PATHS.catalogPlugin(id), {signal}),
        getPublisher: (name, query, signal) => request<CatalogPublisherResponse>("GET", MARKET_PATHS.catalogPublisher(name), {query, signal}),

        createPublisher: (name) => write<Publisher>("POST", MARKET_PATHS.publishers, {name}),
        registerPlugin: (id, repository) => write<PluginDetail>("POST", MARKET_PATHS.plugins, {id, repository}),
        getManagedPlugin: (id, signal) => request<PluginDetail>("GET", MARKET_PATHS.plugin(id), {signal}),
        checkPlugin: (id) => write<void>("POST", MARKET_PATHS.pluginCheck(id)),
        recheckVersion: (id, version) => write<void>("POST", MARKET_PATHS.versionRecheck(id, version)),
        changeRepository: (id, repository) => write<PluginDetail>("POST", MARKET_PATHS.pluginRepository(id), {repository}),
        withdrawVersion: (id, version, reason) => write<void>("POST", MARKET_PATHS.versionWithdraw(id, version), reason === undefined || reason === "" ? undefined : {reason}),
        delistPlugin: (id, reason) => write<void>("POST", MARKET_PATHS.pluginDelist(id), reason === undefined || reason === "" ? undefined : {reason}),
        deleteRegistration: (id) => write<void>("DELETE", MARKET_PATHS.plugin(id)),

        adminQueue: (signal) => request<AdminQueueResponse>("GET", MARKET_PATHS.adminQueue, {signal}),
        adminApprove: (id, versions) => write<PluginDetail>("POST", MARKET_PATHS.adminApprove(id), {versions}),
        adminReject: (id, version, reason) => write<void>("POST", MARKET_PATHS.adminReject(id, version), {reason}),
        adminApproveSource: (id, source) => write<void>("POST", MARKET_PATHS.adminSourceApprove(id), source),
        adminRejectSource: (id, reason) => write<void>("POST", MARKET_PATHS.adminSourceReject(id), {reason}),
        adminWithdraw: (id, version, reason) => write<void>("POST", MARKET_PATHS.adminWithdraw(id, version), {reason}),
        adminDelist: (id, reason) => write<void>("POST", MARKET_PATHS.adminDelist(id), {reason}),
        adminRestore: (id) => write<void>("POST", MARKET_PATHS.adminRestore(id)),
        adminRelease: (id) => write<void>("POST", MARKET_PATHS.adminRelease(id)),
        adminClearHostedProblem: (id, version) => write<void>("POST", MARKET_PATHS.adminClearHostedProblem(id, version)),
        adminFeatured: (signal) => request<FeaturedAdminResponse>("GET", MARKET_PATHS.adminFeatured, {signal}),
        adminReplaceFeatured: (body) => write<FeaturedAdminResponse>("PUT", MARKET_PATHS.adminFeatured, body),
        adminBans: (signal) => request<BanListResponse>("GET", MARKET_PATHS.adminBans, {signal}),
        adminCreateBan: (body) => write<void>("POST", MARKET_PATHS.adminBans, body),
        adminRevokeBan: (banId, reason) => write<void>("POST", MARKET_PATHS.adminRevokeBan(banId), {reason}),
        adminPublishers: (query, signal) => request<AdminPublisherListResponse>("GET", MARKET_PATHS.adminPublishers, {query, signal}),
        adminFreezePublisher: (name, reason) => write<void>("POST", MARKET_PATHS.adminFreezePublisher(name), {reason}),
        adminUnfreezePublisher: (name, reason) => write<void>("POST", MARKET_PATHS.adminUnfreezePublisher(name), {reason}),
        adminTransferPublisher: (name, username) => write<void>("POST", MARKET_PATHS.adminTransferPublisher(name), {username}),
        adminDelisted: (query, signal) => request<DelistedPluginListResponse>("GET", MARKET_PATHS.adminDelistedPlugins, {query, signal}),
        adminHostedProblems: (query, signal) => request<HostedProblemListResponse>("GET", MARKET_PATHS.adminHostedProblems, {query, signal}),
        adminNameAlerts: (signal) => request<NameAlertListResponse>("GET", MARKET_PATHS.adminNameAlerts, {signal}),
        adminAudit: (query, signal) => request<AuditListResponse>("GET", MARKET_PATHS.adminAudit, {query, signal}),
    };
}
