/**
 * 官方插件市场的常量（`site.market`），不经运行时导入 `typebox`。
 *
 * 版本号与插件 id 进路径时调用方不必另行编码：两者的写法都不含 `/`、`?`、`#`。函数仍做 `encodeURIComponent`，
 * 让传错值的调用得到一个不命中任何路由的地址，而不是命中别的路由。
 */

/** 市场 API 前缀（挂在 `market` 入口）。 */
export const MARKET_API_PREFIX = "/api/market/v1";
/** 市场 OIDC 登录的前缀（挂在 `market` 入口）：`/login`、`/callback`、`/logout`。 */
export const MARKET_AUTH_PREFIX = "/auth";

/** 对外文件（挂在 `market` 入口根上，不需要登录）。 */
export const MARKET_INDEX_PATH = "/nbook-marketplace.json";
export const MARKET_SIGNATURE_PATH = "/nbook-marketplace.json.sig";
export const MARKET_PACKAGES_PREFIX = "/packages";

const part = encodeURIComponent;
const plugin = (id: string): string => `/plugins/${part(id)}`;
const adminPlugin = (id: string): string => `/admin/plugins/${part(id)}`;
const publisher = (name: string): string => `/admin/publishers/${part(name)}`;

/** 各操作相对 `MARKET_API_PREFIX` 的路径；方法与请求体见各请求 schema 的说明。 */
export const MARKET_PATHS = {
    meta: "/meta",
    me: "/me",
    publishers: "/publishers",
    plugins: "/plugins",
    plugin,
    pluginRepository: (id: string): string => `${plugin(id)}/repository`,
    pluginCheck: (id: string): string => `${plugin(id)}/check`,
    pluginDelist: (id: string): string => `${plugin(id)}/delist`,
    versionRecheck: (id: string, version: string): string => `${plugin(id)}/versions/${part(version)}/recheck`,
    versionWithdraw: (id: string, version: string): string => `${plugin(id)}/versions/${part(version)}/withdraw`,
    adminQueue: "/admin/queue",
    adminApprove: (id: string): string => `${adminPlugin(id)}/approve`,
    adminReject: (id: string, version: string): string => `${adminPlugin(id)}/versions/${part(version)}/reject`,
    adminWithdraw: (id: string, version: string): string => `${adminPlugin(id)}/versions/${part(version)}/withdraw`,
    adminClearHostedProblem: (id: string, version: string): string => `${adminPlugin(id)}/versions/${part(version)}/hosted-problem/clear`,
    adminSourceApprove: (id: string): string => `${adminPlugin(id)}/source/approve`,
    adminSourceReject: (id: string): string => `${adminPlugin(id)}/source/reject`,
    adminDelist: (id: string): string => `${adminPlugin(id)}/delist`,
    adminRestore: (id: string): string => `${adminPlugin(id)}/restore`,
    adminRelease: (id: string): string => `${adminPlugin(id)}/release`,
    adminBans: "/admin/bans",
    adminRevokeBan: (banId: number): string => `/admin/bans/${String(banId)}/revoke`,
    adminTransferPublisher: (name: string): string => `${publisher(name)}/transfer`,
    adminFreezePublisher: (name: string): string => `${publisher(name)}/freeze`,
    adminUnfreezePublisher: (name: string): string => `${publisher(name)}/unfreeze`,
    adminNameAlerts: "/admin/name-alerts",
    adminAudit: "/admin/audit",
} as const;

export const MARKET_LIMITS = {
    publishersPerAccount: 3,
    pluginsPerAccount: 20,
    packageMaxBytes: 32 * 1024 * 1024,
    manualCheckIntervalMs: 5 * 60 * 1000,
    queuedChecksPerAccount: 10,
    versionEntryMaxBytes: 8 * 1024,
    indexWarnBytes: 6 * 1024 * 1024,
    indexTrimBytes: 7.5 * 1024 * 1024,
    reasonMax: 500,
    banRangeMax: 256,
    /** 生效中的封禁按写进索引的形状合计；超出时新增封禁回 `ban_limit`。 */
    banListMaxBytes: 2 * 1024 * 1024,
    publisherNameMax: 64,
    pluginIdMax: 128,
    /** `owner/repo`：GitHub 的 owner 至多 39 个字符，仓库名至多 100 个。 */
    repositoryMax: 140,
    versionMax: 64,
    approveVersionsMax: 100,
} as const;

/** 市场不让任何账号占的发布者名；模块另并上清单平台自己保留的名字。 */
export const MARKET_RESERVED_PUBLISHERS = ["nbook", "runtime", "neurobook", "official", "my", "example", "local"] as const;

/** `site.market` 失败与恢复一节的表。 */
export const MARKET_ERROR_STATUS = {
    unauthenticated: 401,
    forbidden: 403,
    consent_required: 403,
    account_banned: 403,
    not_found: 404,
    bad_request: 400,
    publisher_taken: 409,
    publisher_limit: 409,
    plugin_limit: 409,
    already_registered: 409,
    review_stale: 409,
    ban_limit: 409,
    not_recheckable: 409,
    publisher_frozen: 409,
    rate_limited: 429,
    unavailable: 503,
} as const;
export type MarketErrorCode = keyof typeof MARKET_ERROR_STATUS;

export const PUBLISHER_STATES = ["active", "frozen"] as const;
export type PublisherState = (typeof PUBLISHER_STATES)[number];

export const VERSION_STATES = ["check_failed", "pending", "included", "refused", "withdrawn"] as const;
export type VersionState = (typeof VERSION_STATES)[number];

export const PENDING_REASONS = ["first", "source", "secret", "restore"] as const;
export type PendingReason = (typeof PENDING_REASONS)[number];

/** 版本“检查不通过”的原因。 */
export const CHECK_FAILURE_CODES = [
    "source-invalid",
    "source-not-found",
    "source-unreachable",
    "checksum-mismatch",
    "info-too-large",
    "repository-taken",
    "worker-crashed",
    "resources-exceeded",
] as const;
export type CheckFailureCode = (typeof CHECK_FAILURE_CODES)[number];

/** 暂时失败的原因：不记在版本上，下一轮再试。 */
export const TRANSIENT_REASONS = ["source-unreachable", "rate-limited"] as const;
export type TransientReason = (typeof TRANSIENT_REASONS)[number];

export const NAME_ALERT_RULES = ["edit", "hyphen"] as const;
export type NameAlertRule = (typeof NAME_ALERT_RULES)[number];

export const AUDIT_ACTIONS = [
    "approve_version",
    "reject_version",
    "approve_source",
    "reject_source",
    "withdraw_version",
    "delist_plugin",
    "restore_plugin",
    "release_plugin",
    "add_ban",
    "revoke_ban",
    "transfer_publisher",
    "freeze_publisher",
    "unfreeze_publisher",
    "clear_hosted_problem",
    "import_bans",
] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];
