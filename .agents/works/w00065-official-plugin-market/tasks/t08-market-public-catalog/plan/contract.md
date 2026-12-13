# 切片 2：合同包（`packages/nb-site-market-contract`）

计划正文见 [`../plan.md`](../plan.md)。这一片合入后，t04 的前端就可以照合同开工，后端各片再逐个把接口做出来。

## `src/constants.ts`（前端只能从这里取值，不经运行时导入 typebox）

- `MARKET_PATHS` 加：
  - `catalogFeatured: "/catalog/featured"`、`catalogCategories: "/catalog/categories"`、`catalogPlugins: "/catalog/plugins"`；
  - `catalogPlugin: (id) => "/catalog/plugins/<id>"`、`catalogPublisher: (name) => "/catalog/publishers/<name>"`；
  - `adminFeatured: "/admin/featured"`（`GET` 读，`PUT` 整表替换）、`adminPublishers: "/admin/publishers"`、`adminDelistedPlugins: "/admin/delisted-plugins"`、`adminHostedProblems: "/admin/hosted-problems"`。

  公开目录另起 `/catalog` 前缀，不动要登录的 `/plugins/:id`。
- `MARKET_LIMITS` 加：`catalogPageSizeMax: 48`、`catalogPageSizeDefault: 24`、`adminPageSizeDefault: 20`、`searchMax: 64`、`featuredMax: 4`、`featuredNoteMax: 40`、`catalogPerMinute: 120`、`catalogDetailVersionsMax: 200`。
- `MARKET_CATEGORIES`：`ReadonlyArray<{id, nameZh, nameEn, summary}>`，按 site.market 分类表的顺序逐行抄写。`summary` 只有中文，表里就只有中文。
- `CATALOG_SORTS = ["relevance", "updated", "first-included", "name"] as const`。
- `DELISTED_BY_KINDS = ["author", "admin", "cli", "system"] as const`。
- `AUDIT_ACTIONS` 加 `"replace_featured"`。`audit.action` 列没有 CHECK 约束，不用迁移；旧版程序读到这个值照样能列出。

分类 id 有两份：`nb-plugin-format` 的 `PLUGIN_CATEGORY_IDS` 随 SDK 发布，这里的 `MARKET_CATEGORIES` 给前端用。两份是否一致由 `nb-site-market` 的一条测试核对，该包同时依赖两边，见下文“测试”。为什么不只留一份，见正文“技术选型”。

## 新文件 `src/catalog.ts`（公开目录，site.market 输出 22 到 27）

```ts
const ContributionCounts = StrictObject({serverCode: Boolean, browserCode: Boolean, agentTools: NonNegativeInt, views: NonNegativeInt, skills: NonNegativeInt, profiles: NonNegativeInt, botPresets: Optional(NonNegativeInt)});
```

`botPresets` 是 plugin-sources 已经计划加的键（planned）。包说明里它是数字时给出；schema 不写它的话，严格对象会拒收带它的响应。市场按这里的键逐个重建，不透传包说明里的 `contributes`（见[公开目录](catalog.md)的“输出”）。

```ts
export const CatalogListQuery = StrictObject({
    q: Optional(String({maxLength: 256})),          // 64 个码位的上限由模块按码位查，见下
    category: Optional(String({maxLength: 64})),
    tag: Optional(String({maxLength: 256})),
    sort: Optional(LiteralUnion(CATALOG_SORTS)),
    page: Optional(String({pattern: "^[1-9][0-9]{0,8}$"})),
    pageSize: Optional(String({pattern: "^(?:[1-9]|[1-3][0-9]|4[0-8])$"})),
});
export const CatalogPlugin = StrictObject({
    id, publisher,
    displayName: Nullable(String), description: Nullable(String), license: Nullable(String),
    categories: Array(String), keywords: Array(String),
    repository: String,                          // https://github.com/<owner>/<repo>
    version: String, engines: String,            // engines 是代表版本要求的 neurobook 版本范围
    hostFeatures: Array(String), contributes: ContributionCounts,
    firstIncludedAt: IsoDateTime, updatedAt: IsoDateTime,
});
export const CatalogListResponse = StrictObject({items: Array(CatalogPlugin), total: NonNegativeInt, page: PositiveInt, pageSize: PositiveInt});
export const CatalogPublisherResponse = StrictObject({...CatalogListResponse.properties, publisher: StrictObject({name: String, since: IsoDateTime})});   // since：占下发布者名的时刻
export const CatalogBan = StrictObject({versions: String, reason: String, at: IsoDateTime});
export const CatalogVersion = StrictObject({
    version: String, state: LiteralUnion(["included", "withdrawn"]),
    engines: String, hostFeatures: Array(String), contributes: ContributionCounts,
    sha256: String({pattern: "^[0-9a-f]{64}$"}), size: NonNegativeInt, includedAt: IsoDateTime,
    source: String,                              // 检查时钉住的 owner/repo
    bans: Array(CatalogBan),
});
export const CatalogPluginDetail = StrictObject({
    ...CatalogPlugin.properties, install: String,
    installable: Boolean,                        // 公开可见时为真；整个插件被封禁或版本全被撤下时为假，详情仍可读
    versionsTotal: NonNegativeInt,               // 已收录与已撤下的版本总数
    versions: Array(CatalogVersion, {maxItems: MARKET_LIMITS.catalogDetailVersionsMax}),   // semver 最高的至多 200 个
});
export const CatalogFeaturedResponse = StrictObject({items: Array(StrictObject({...CatalogPlugin.properties, note: Nullable(String)}))});
export const CatalogCategoriesResponse = StrictObject({items: Array(StrictObject({id: String, count: NonNegativeInt}))});
```

几处取舍：

- **查询串用严格对象**：多余的参数回 `bad_request`，与审计列表一致。前端不能拿 `?_=时间戳` 绕缓存；它也不需要这样做，因为响应只缓存 60 秒。
- **长度按码位查**：`q` 与 `tag` 在 schema 里只给一个宽的上限，真正的上限（`q` 去掉首尾空白后 64 个码位）由模块按码位数检查。TypeBox 的 `maxLength` 按 UTF-16 单元计，而 Spec 按码位（site.market 已知限制）。
- **精选项是平铺的**：每项是输出 22 的字段加 `note`，照 Spec 的写法。

## `src/admin.ts` 加的部分（site.market 输出 28、34 到 37）

```ts
export const FeaturedAdminItem = StrictObject({pluginId, note: Nullable(String), createdAt: IsoDateTime, createdBy: Account, visible: Boolean, displayName: Nullable(String)});
export const FeaturedAdminResponse = StrictObject({revision: NonNegativeInt, items: Array(FeaturedAdminItem)});
export const ReplaceFeaturedRequest = StrictObject({
    revision: NonNegativeInt,
    items: Array(StrictObject({pluginId: PluginIdString, note: Optional(String({maxLength: 400}))}), {maxItems: MARKET_LIMITS.featuredMax}),
});
export const AdminListQuery = StrictObject({page, pageSize, anchor});   // 三个字段的写法同 AuditListQuery
export const AdminPublisherListQuery = StrictObject({...AdminListQuery.properties, q: Optional(String({maxLength: 256})), state: Optional(LiteralUnion(PUBLISHER_STATES))});
export const AdminPublisherItem = StrictObject({name, state, frozenReason: Nullable(String), owner: Account, createdAt: IsoDateTime, plugins: NonNegativeInt, visiblePlugins: NonNegativeInt});
export const AdminPublisherListResponse = StrictObject({...pageResponse(AdminPublisherItem).properties, counts: StrictObject({active: NonNegativeInt, frozen: NonNegativeInt})});
export const DelistedPluginItem = StrictObject({pluginId, publisher, repository: String, delistedAt: Nullable(IsoDateTime), delistedBy: Nullable(StrictObject({kind: LiteralUnion(DELISTED_BY_KINDS), userId: Nullable(PositiveInt)})), reason: Nullable(String), includedVersions: NonNegativeInt});
export const HostedProblemItem = StrictObject({pluginId, version, problem: LiteralUnion(CHECK_FAILURE_CODES), recordedAt: Nullable(IsoDateTime), sha256: String, includedAt: Nullable(IsoDateTime), state: LiteralUnion(VERSION_STATES)});
```

- **两处校验放在模块里做**：`ReplaceFeaturedRequest` 的 id 重复用 `uniqueItems` 查不了（它比的是整个对象），编辑语的 40 个码位也一样，都由模块检查。
- **翻页基准沿用审计列表的写法**：`anchor` 的 pattern `^[a-z]{1,2}(?:0|[1-9][0-9]{0,14})$` 原样用，三个列表都写成 `t<毫秒>`，13 位，放得下。
- **审计对象的说明要补一句**：`AuditItem.object` 的注释补上精选写的对象，即以空格分隔的插件 id，表清空时写 `-`。

## `src/plugins.ts`（site.market 输出 33）

`PluginSummary` 加两个字段，`PluginDetail` 由它展开，跟着带上：

- `versionCounts: StrictObject({check_failed, pending, included, refused, withdrawn})`，每项是 `NonNegativeInt`。键取 `VERSION_STATES` 的原值。
- `nextManualCheckAt: Nullable(IsoDateTime)`。

## 测试

- `contract.test.ts`：
  - `ReplaceFeaturedRequest` 拒收 5 项、多余的字段；
  - `CatalogListQuery` 拒收 `pageSize=49`、不认识的参数；
  - `catalogPlugin("a/b")` 编码成不命中别的路由的地址。
- `constants.test.ts` 原样通过，确认 `./constants` 仍不经运行时导入 typebox。
- `nb-site-market/src/categories.test.ts`（新）：`MARKET_CATEGORIES.map(c => c.id)` 等于 `PLUGIN_CATEGORY_IDS`。

## 验证

```bash
cd packages/nb-site-market-contract && bun test
cd packages/nb-site-market-contract && bun run typecheck
cd packages/nb-site-market && bun test src/plugin-views.test.ts src/categories.test.ts
cd packages/nb-site-market && bun run typecheck
```

`PluginSummary` 新加的两个字段是必填的，所以 site.market 输出 33 的实现随这一片一起做。改动不大，不留到切片 7，也不先写个返回 0 的占位：

- `plugin-views.ts` 的 `PluginRow` 加 `last_manual_at`；
- `pluginSummary(row, checking, counts, now)` 由调用方传入计数；
- `/me` 用一条 `SELECT v.plugin_id, v.state, COUNT(*) AS n FROM versions v JOIN plugins p ON p.id = v.plugin_id JOIN publishers q ON q.name = p.publisher WHERE q.owner_user_id = ? GROUP BY v.plugin_id, v.state` 取齐所有计数；详情页按单个 `plugin_id` 取；
- `nextManualCheckAt` 等于 `last_manual_at + MARKET_LIMITS.manualCheckIntervalMs`，时刻已过时给 null；冷却时长复用 `manual-check.ts` 用的同一个常量。

测试新增 `src/plugin-views.test.ts`，用 `testing/db.ts` 建库：

- 各状态计数与版本表一致，计数为 0 的状态也给出；
- 拨到 4 分 59 秒时仍给时刻，拨到 5 分钟时给 null；
- 插件已下架时照样给出。
