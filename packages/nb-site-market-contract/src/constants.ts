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
const catalogPlugin = (id: string): string => `/catalog/plugins/${part(id)}`;
const catalogPublisher = (name: string): string => `/catalog/publishers/${part(name)}`;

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
    /** 公开目录（`site.market` 输出 22 到 27，不需要登录，只有 `GET`）。 */
    catalogFeatured: "/catalog/featured",
    catalogCategories: "/catalog/categories",
    catalogPlugins: "/catalog/plugins",
    catalogPlugin,
    catalogPublisher,
    /** `GET` 读精选，`PUT` 整表替换（输出 28）。 */
    adminFeatured: "/admin/featured",
    adminPublishers: "/admin/publishers",
    adminDelistedPlugins: "/admin/delisted-plugins",
    adminHostedProblems: "/admin/hosted-problems",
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
    /** 公开目录（输出 23、29）与管理区列表（输出 37）。 */
    catalogPageSizeMax: 48,
    catalogPageSizeDefault: 24,
    adminPageSizeDefault: 20,
    /** 搜索词与标签筛选的上限，按 Unicode 码位计。 */
    searchMax: 64,
    featuredMax: 4,
    /** 编辑语，按 Unicode 码位计。 */
    featuredNoteMax: 40,
    /** 公开目录接口合计每个来源地址每分钟的请求数。 */
    catalogPerMinute: 120,
    /** 公开详情给出的版本数上限（semver 最高的几个）。 */
    catalogDetailVersionsMax: 200,
} as const;

/**
 * 分类表（`site.market` 的分类表）：id 与中英文名、一句说明，顺序就是公开目录分类计数的顺序。
 * `nb-plugin-format` 的 `PLUGIN_CATEGORY_IDS` 随 SDK 发布，两份的 id 由 `nb-site-market` 的测试核对一致；改表是 Spec 的修订。
 */
export const MARKET_CATEGORIES = [
    {id: "writing", nameZh: "写作", nameEn: "Writing", summary: "起草、续写、改写与润色正文"},
    {id: "review", nameZh: "审读", nameEn: "Review", summary: "校对、审稿，查前后矛盾与文风"},
    {id: "worldbuilding", nameZh: "设定", nameEn: "Worldbuilding", summary: "人物、地点、势力与世界观资料"},
    {id: "plotting", nameZh: "情节", nameEn: "Plotting", summary: "大纲、章节结构与故事时间线"},
    {id: "research", nameZh: "资料", nameEn: "Research", summary: "查资料、摘录、引用与知识库"},
    {id: "translation", nameZh: "翻译", nameEn: "Translation", summary: "正文翻译与多语言版本"},
    {id: "agents", nameZh: "智能体", nameEn: "Agents", summary: "Agent 的工具、Skill、Profile 与 bot 预设"},
    {id: "models", nameZh: "模型", nameEn: "Models", summary: "接入模型服务与模型提供方"},
    {id: "media", nameZh: "多媒体", nameEn: "Media", summary: "插图、封面、语音与音乐的生成和管理"},
    {id: "import-export", nameZh: "导入导出", nameEn: "Import & Export", summary: "各种文件格式的导入导出，发布到别的平台"},
    {id: "appearance", nameZh: "外观", nameEn: "Appearance", summary: "主题、字体与界面布局"},
    {id: "productivity", nameZh: "效率", nameEn: "Productivity", summary: "写作目标、统计、计划与专注"},
    {id: "integrations", nameZh: "集成", nameEn: "Integrations", summary: "连接外部服务与工具：同步、网盘、版本库"},
    {id: "other", nameZh: "其他", nameEn: "Other", summary: "放不进上面各类的"},
] as const;
export type MarketCategoryId = (typeof MARKET_CATEGORIES)[number]["id"];

/** 公开列表的排序（输出 23）。 */
export const CATALOG_SORTS = ["relevance", "updated", "first-included", "name"] as const;
export type CatalogSort = (typeof CATALOG_SORTS)[number];

/** 下架者（输出 35）；`system` 预留，市场自己目前不下架插件。 */
export const DELISTED_BY_KINDS = ["author", "admin", "cli", "system"] as const;
export type DelistedByKind = (typeof DELISTED_BY_KINDS)[number];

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
    "replace_featured",
] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

// 市场网页只从 `./constants` 取运行时常量，请求与响应的类型也从这里取：`export type *` 编译后整行消失，不把 typebox 带进浏览器产物。
export type * from "./errors";
export type * from "./plugins";
export type * from "./admin";
export type * from "./catalog";
export type * from "./meta";
