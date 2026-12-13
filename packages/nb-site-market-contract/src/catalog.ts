/**
 * 公开目录（`site.market` 输出 22 到 27）：不登录的访客读的几个 `GET` 接口。响应只含这里写出的公开字段，一律用严格对象：
 * 账号、审核、检查失败与封禁的内部备注都不在其中，多出来的键过不了 `Value.Check`，合同测试靠它兜住泄漏。
 */

import {Type, type Static} from "typebox";

import {CATALOG_SORTS, MARKET_LIMITS} from "./constants";
import {IsoDateTime, LiteralUnion, NonNegativeInt, Nullable, PositiveInt, StrictObject} from "./schema";

const PluginId = Type.String({minLength: 1, maxLength: MARKET_LIMITS.pluginIdMax});
const PublisherName = Type.String({minLength: 1, maxLength: MARKET_LIMITS.publisherNameMax});

/**
 * 贡献摘要：市场按这些键逐个重建，不透传包说明里的 `contributes`（包说明来自作者，多出的键不能进公开响应）。
 * `botPresets` 只在包说明写了数字时给出。
 */
export const ContributionCounts = StrictObject({
    serverCode: Type.Boolean(),
    browserCode: Type.Boolean(),
    agentTools: NonNegativeInt,
    views: NonNegativeInt,
    skills: NonNegativeInt,
    profiles: NonNegativeInt,
    botPresets: Type.Optional(NonNegativeInt),
});
export type ContributionCounts = Static<typeof ContributionCounts>;

/**
 * `GET /catalog/plugins` 与 `GET /catalog/publishers/:name` 的查询串。多余的参数回 `bad_request`。`q` 与 `tag` 的真正上限
 * （按 Unicode 码位计）由模块检查：TypeBox 的 `maxLength` 按 UTF-16 单元计，这里只给一个宽的上限。
 */
export const CatalogListQuery = StrictObject({
    q: Type.Optional(Type.String({maxLength: 256})),
    category: Type.Optional(Type.String({maxLength: 64})),
    tag: Type.Optional(Type.String({maxLength: 256})),
    sort: Type.Optional(LiteralUnion(CATALOG_SORTS)),
    page: Type.Optional(Type.String({pattern: "^[1-9][0-9]{0,8}$"})),
    pageSize: Type.Optional(Type.String({pattern: "^(?:[1-9]|[1-3][0-9]|4[0-8])$"})),
});
export type CatalogListQuery = Static<typeof CatalogListQuery>;

/** 列表里的一个插件（输出 22）：显示字段取自代表版本的包说明。 */
export const CatalogPlugin = StrictObject({
    id: PluginId,
    publisher: PublisherName,
    displayName: Nullable(Type.String()),
    description: Nullable(Type.String()),
    license: Nullable(Type.String()),
    categories: Type.Array(Type.String()),
    keywords: Type.Array(Type.String()),
    /** 市场钉住的来源：`https://github.com/<owner>/<repo>`。 */
    repository: Type.String(),
    /** 代表版本。 */
    version: Type.String(),
    /** 代表版本要求的 NeuroBook 版本范围。 */
    engines: Type.String(),
    hostFeatures: Type.Array(Type.String()),
    contributes: ContributionCounts,
    firstIncludedAt: IsoDateTime,
    /** 可装版本里最晚的收录时刻。 */
    updatedAt: IsoDateTime,
});
export type CatalogPlugin = Static<typeof CatalogPlugin>;

export const CatalogListResponse = StrictObject({items: Type.Array(CatalogPlugin), total: NonNegativeInt, page: PositiveInt, pageSize: PositiveInt});
export type CatalogListResponse = Static<typeof CatalogListResponse>;

/** `GET /catalog/publishers/:name`：`since` 是占下这个发布者名的时刻。 */
export const CatalogPublisherResponse = StrictObject({
    ...CatalogListResponse.properties,
    publisher: StrictObject({name: PublisherName, since: IsoDateTime}),
});
export type CatalogPublisherResponse = Static<typeof CatalogPublisherResponse>;

/** 命中一个版本的生效封禁：范围、公开理由与时刻，不给内部备注。 */
export const CatalogBan = StrictObject({versions: Type.String(), reason: Type.String(), at: IsoDateTime});
export type CatalogBan = Static<typeof CatalogBan>;

export const CatalogVersion = StrictObject({
    version: Type.String(),
    state: LiteralUnion(["included", "withdrawn"] as const),
    engines: Type.String(),
    hostFeatures: Type.Array(Type.String()),
    contributes: ContributionCounts,
    sha256: Type.String({pattern: "^[0-9a-f]{64}$"}),
    size: NonNegativeInt,
    includedAt: IsoDateTime,
    /** 检查时钉住的 `owner/repo`。 */
    source: Type.String(),
    bans: Type.Array(CatalogBan),
});
export type CatalogVersion = Static<typeof CatalogVersion>;

/** `GET /catalog/plugins/:id`（输出 24）。 */
export const CatalogPluginDetail = StrictObject({
    ...CatalogPlugin.properties,
    /** 安装写法 `official:<id>`。 */
    install: Type.String(),
    /** 公开可见时为真；整个插件被封禁或版本全被撤下时为假，详情仍可读。 */
    installable: Type.Boolean(),
    /** 已收录与已撤下的版本总数。 */
    versionsTotal: NonNegativeInt,
    /** semver 最高的至多 `catalogDetailVersionsMax` 个。 */
    versions: Type.Array(CatalogVersion, {maxItems: MARKET_LIMITS.catalogDetailVersionsMax}),
});
export type CatalogPluginDetail = Static<typeof CatalogPluginDetail>;

/** `GET /catalog/featured`（输出 26）：每项是列表字段加编辑语。 */
export const CatalogFeaturedResponse = StrictObject({items: Type.Array(StrictObject({...CatalogPlugin.properties, note: Nullable(Type.String())}))});
export type CatalogFeaturedResponse = Static<typeof CatalogFeaturedResponse>;

/** `GET /catalog/categories`（输出 27）：按分类表的顺序，0 个的也给；中英文名与说明取自 `MARKET_CATEGORIES`。 */
export const CatalogCategoriesResponse = StrictObject({items: Type.Array(StrictObject({id: Type.String(), count: NonNegativeInt}))});
export type CatalogCategoriesResponse = Static<typeof CatalogCategoriesResponse>;
