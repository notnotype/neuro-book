# 切片 6：公开目录与精选（`packages/nb-site-market`）

计划正文见 [`../plan.md`](../plan.md)。对应 site.market 输出 22 到 29 与场景 10、11。

## 内存快照 `src/catalog/snapshot.ts`

公开可见要用 semver 判断封禁命中（`versionInBanRange`），这件事 SQL 做不了，所以可见性、代表版本、分类计数都在 JS 里算。算完存成一份快照，以库的变化令牌作键：令牌没变就直接用缓存，库里有提交就重建。快照里有两类插件：公开可见的（列表、发布者页、分类计数、精选都只看它们），与详情可读而不公开可见的（整个插件被封禁、版本全被撤下，只给详情用）。

```ts
export interface CatalogEntry {
    readonly id: string;
    readonly publisher: string;
    readonly repositoryPath: string;            // 钉住的 owner/repo（可见的插件一定有）
    readonly firstIncludedAt: number;
    readonly updatedAt: number;                 // 公开可见：可装版本里最晚的 included_at；否则取已收录与已撤下版本里最晚的
    readonly installable: boolean;              // 公开可见
    readonly version: string;                   // 代表版本（取法见 site.market 术语一节）
    readonly info: Readonly<Record<string, unknown>>;   // 代表版本存下的包说明
    readonly categories: ReadonlyArray<string>; // 按当时的表再筛过
    readonly keywords: ReadonlyArray<string>;
    readonly sortName: string;                  // (displayName ?? id).toLowerCase()
}
export interface CatalogSnapshot {
    readonly entries: ReadonlyMap<string, CatalogEntry>;     // 公开可见的全部插件
    readonly detailOnly: ReadonlyMap<string, CatalogEntry>;  // 详情可读而不公开可见的插件，只给详情用
    readonly byUpdated: ReadonlyArray<CatalogEntry>;         // 已排好：最近更新从新到旧，再按 id
    readonly byFirstIncluded: ReadonlyArray<CatalogEntry>;
    readonly byName: ReadonlyArray<CatalogEntry>;            // 按码位比较，见下
    readonly categoryCounts: ReadonlyMap<string, number>;    // 键是表里的全部 id，0 也有
    readonly visibleByPublisher: ReadonlyMap<string, number>;  // 只数公开可见的
}
export class CatalogCache {
    constructor(db: Database);
    /**
     * 事务外：令牌（data_version 加 total_changes）没变就交回上一份，变了就重建并存下。
     * 事务内（`db.inTransaction`）：现建一份交回，不读也不存缓存。`total_changes()` 回滚后不回退，事务里写过再存下的快照
     * 会在回滚之后一直被当成有效的；不存就没有这个问题。
     */
    current(): CatalogSnapshot;
}
```

### 怎么建

1. 一条 SQL 取候选版本：

   ```sql
   SELECT v.plugin_id, v.version, v.included_at, p.publisher, p.repo_path, <FIRST_INCLUDED_AT_SQL> AS first_included_at
   FROM versions v JOIN plugins p ON p.id = v.plugin_id
   WHERE v.state IN ('included', 'withdrawn') AND p.delisted = 0 AND p.verified = 1 AND p.repo_path IS NOT NULL
   ```

   带上 `v.state`。已撤下的行只用来判断详情可读和给只剩撤下版本的插件取代表版本。

   `FIRST_INCLUDED_AT_SQL` 与索引用的是同一个表达式（`src/first-included.ts`，见[库与索引](market-db-and-index.md)）。没有记下首次收录时刻时，它退回到已收录版本里最早的收录时刻，所以公开目录与索引给出的首次收录时刻一致。
2. 生效中的封禁按插件 id 分组。一个已收录的版本命中任何一条封禁（`versionInBanRange`，范围含预发布，`*` 是全部）就不算可装版本。
3. 有可装版本的插件进 `entries`：代表版本是可装版本里 `compareVersions` 最大的一个，`updatedAt` 取可装版本里最晚的收录时刻。
4. 没有可装版本的进 `detailOnly`：代表版本是已收录版本里最大的，没有已收录的取已撤下里最大的；`updatedAt` 取已收录与已撤下版本里最晚的收录时刻；`installable` 为假。
5. 代表版本的 `info_json` 逐个取出来解析。版本检查通过后 `info_json` 不会再改，所以解析的结果按 `id@version` 缓存，重建时只解析新出现的代表版本，不再用的缓存项随重建丢掉。
6. 发布者冻结不影响可见性，与索引一致：冻结的发布者，已收录的版本照样进索引。

### 变化令牌

令牌复用 `publish/publisher.ts` 的 `dataVersion` 与 `changeToken`，挪到 `src/db-token.ts` 由两边共用。

- **令牌变化很频繁**：本连接任何一次写都会改变它，包括会话、轮询，也包括 `check_attempts`，所以有写入之后的第一个公开请求要付一次重建的开销。
- **其余请求都命中缓存**：两次写入之间的请求直接用上一份快照。
- **跨进程的改动也看得到**：应急命令行在另一个进程里改了库，`data_version` 会变，下一个请求能看到。
- **这满足 Spec 的要求**：“公开目录读库里当下的内容……提交后下一个请求就看得到”（状态与转换一节）。
- **事务里不用缓存**：令牌在事务里写过之后就变了，而回滚不让 `total_changes()` 回退（设计审查 F8 的实验）。所以只在事务外读写缓存；事务里调用（`replaceFeatured` 第 4 步）现建一份、用完丢掉。不能把这一步挪到事务外：应急命令行在 `BEGIN IMMEDIATE` 之前提交的内容会漏掉。精选一年改不了几次，多建一次的开销可以不计。

### 实测（2026-12-12）

测法：bun:sqlite 内存库，每个插件 5 个版本，`info_json` 约 1.2 KB，另有 200 条封禁；脚本是一次性的，结果没有入库。

| 插件数 | 重建一次 | 搜索、排序、切一页 | 堆 |
|---|---|---|---|
| 200 | 3.7 ms | 0.09 ms | 约 1 MB |
| 2,000 | 26 ms（缓存解析结果后 20 ms） | 约 2 ms | 约 3 MB |
| 10,000 | 160 ms | 约 11 ms | 约 8 MB |

量到的只有候选查询、封禁判断、代表版本、解析与按 `q` 分档排序。分类计数、按发布者筛、详情页的版本查询都没量，它们是在快照上数一遍，或者查一个插件的几行。

### 结论

- **现在的规模不需要更复杂的方案**：每个账号至多 20 个插件；索引 7.5 MiB 的上限，按每个版本项 1 到 2 KB 算，放得下几千个版本。近期的量级是几十到几百个插件，每次重建在 5 ms 以内。不建 FTS，不加 SQL 索引，不用 LIKE。
- **什么时候要升级**：插件过了 2,000 个，或者健康检查里看到重建频繁占用事件循环，就把令牌换成触发器维护的“目录修订号”。0003 迁移在 `versions`、`plugins`、`bans` 上加 `AFTER INSERT/UPDATE OF <列>/DELETE` 触发器给一个计数加一，只有影响目录的列变了才重建。这一步本 Task 不做，写进风险。
- **这一片收口时再量一次**：用真实的 `CatalogCache` 在 2,000 个合成插件上测，数字记进 Task 记录。

## 查询 `src/catalog/query.ts`

```ts
export function listCatalog(snapshot: CatalogSnapshot, query: CatalogListQuery, scope?: {readonly publisher: string}): CatalogListResponse;
export function catalogDetail(db: Database, snapshot: CatalogSnapshot, id: string): CatalogPluginDetail;   // 不是详情可读抛 not_found
export function categoryCounts(snapshot: CatalogSnapshot): CatalogCategoriesResponse;
```

公开响应里的每个对象都由 `src/catalog/project.ts` 生成，别处不拼公开字段：

```ts
export function catalogItem(entry: CatalogEntry): CatalogPlugin;                  // 输出 22 的插件字段
export function catalogVersion(row: PublicVersionRow, bans: ReadonlyArray<PublicBanRow>): CatalogVersion;
export function catalogBan(ban: PublicBanRow): CatalogBan;                        // 只有范围、公开理由、时刻
export function contributionCounts(value: unknown): ContributionCounts;           // 按合同的固定键重建
```

### 参数

先用 `Value.Check(CatalogListQuery, c.req.query())`，不过就回 `bad_request`。然后 `q`、`category`、`tag` 各自去掉首尾空白，为空的当作没给（输出 23），表单清空筛选时拼出的 `category=` 不报错。

- `q` 超过 64 个码位，回 `bad_request`。
- `category` 不在 `PLUGIN_CATEGORY_IDS` 里，回 `bad_request`。
- `tag` 用 `normalizeKeyword` 规范化（它自己也做 NFKC 与去空白，先去空白只是为了判空），结果为 null 时回 `bad_request`。
- `page`、`pageSize` 的写法由 schema 管。

### 筛选与排序

- 有 `q` 时对每个条目调 `searchTier`（切片 1），传入 id、显示名、标签、说明，取命中的。
- `category`、`tag`、`scope` 是对条目的简单判断。
- `relevance`：按档排，同档再按 id。没有 `q` 时等同 `updated`。
- `updated`、`first-included`、`name`：直接用快照里排好的数组，筛完再切页。
- `name` 按 `sortName` 的码位比较，写一个 `compareCodePoints`。JS 的 `<` 比的是 UTF-16 单元，四字节字符会排到 `U+E000` 到 `U+FFFF` 前面，与 Spec 说的“码位升序”不一致。
- 并列的再按 id 升序。

### 输出

- `total` 是筛完的条数。`page` 超过最后一页时 `items` 为空，不算错误。
- 条目只经 `catalogItem` 生成：
  - `displayName`、`description`、`license` 取 `info`，没有时为 null；
  - `engines` 只取 `info.engines.neurobook`；
  - `hostFeatures` 没有时给 `[]`；
  - `contributes` 经 `contributionCounts` 按合同 `ContributionCounts` 的键逐个取（`serverCode`、`browserCode`、`agentTools`、`views`、`skills`、`profiles`，`botPresets` 是数字时才给），不透传：包说明的 `ContributionSummarySchema` 不拒收多余的键（设计审查 F3 的实验），透传会把作者写的任意键带进公开 JSON，前端按合同的严格对象校验时整页失败；
  - `repository` 写成 `https://github.com/<repositoryPath>`。

  输出 22 的“一概不出现”靠两层：快照与详情的查询只取公开字段（账号、检查失败、审核、内部备注这些列不查）；所有公开对象都经 `project.ts` 的四个函数按白名单重建，不展开库里的行或包说明。验收靠金丝雀用例（见下文“测试”）。

### 详情页

1. 先查快照：`entries` 或 `detailOnly` 里都没有就回 `not_found`。插件字段经 `catalogItem`，另加 `installable`。
2. 再查一次库，取版本：

   ```sql
   SELECT version, state, info_json, sha256, size, included_at, checked_repo_path
   FROM versions WHERE plugin_id = ? AND state IN ('included', 'withdrawn')
   ```

   全部取回后在 JS 里按 `compareVersions` 从高到低排，`versionsTotal` 是全部的个数，只对最高的 200 个（`MARKET_LIMITS.catalogDetailVersionsMax`）解析 `info_json` 并经 `catalogVersion` 输出。撤下的版本不给理由，因为这条查询不取 `withdrawn_reason`。`included_at` 撤下时不清，所以撤下的版本也有收录时刻。
   - 为什么不在 SQL 里切：semver 排不了。一个插件的版本行只有几列，几千行取回排序在毫秒以内；开销大的是逐个 `JSON.parse` 与序列化（设计审查 F4 实测 5000 个版本 29 ms、1.6 MiB），切到 200 个以后封顶。
3. 封禁显式列 `SELECT versions, reason, at FROM bans WHERE plugin_id = ? AND revoked_at IS NULL`，不用 `SELECT *`：表里有内部备注 `note` 与创建者。每个版本列出命中它的封禁，经 `catalogBan` 只给范围、公开理由、时刻。整个插件被 `*` 封禁时，每个版本都带着这一条。
4. `install` 写成 `official:<id>`。

### 按发布者列

先用 `isIdSegment` 检查名字的写法（从 `nb-plugin-format/neurobook` 转出），不合就回 `not_found`。名下没有公开可见的插件也回 `not_found`（只有 `detailOnly` 里的也算没有），先用 `snapshot.visibleByPublisher` 判断，不查库。有可见插件时再查 `SELECT created_at FROM publishers WHERE name = ?` 取 `since`（输出 25），写成 RFC 3339 UTC。

## 精选 `src/catalog/featured.ts`

```ts
export function publicFeatured(db: Database, snapshot: CatalogSnapshot): CatalogFeaturedResponse;
export function readFeatured(db: Database, snapshot: CatalogSnapshot): FeaturedAdminResponse;
export function replaceFeatured(operator: Operator, cache: CatalogCache, input: ReplaceFeaturedRequest): FeaturedAdminResponse;
```

- **公开接口**：按 `position` 取精选，跳过不在 `snapshot.entries` 里的（`detailOnly` 里的也跳过），不补位；每项是 `catalogItem` 加 `note`。
- **管理接口**：
  - `visible` 就是插件在不在快照里，不在就是已失效；`displayName` 只在可见时给出。
  - `createdBy` 从 `accounts` 联查。查不到时用户名给空串，这种情况只会出在账号投影被清掉以后。

### 整表替换

路由照 `routes/admin.ts` 的 `act` 写法：

1. 先读请求体，再 `reviewer(c)`（实时复核加写限流）；
2. 再交给 `replaceFeatured({db, now, actor, confirm: () => assertAdminTxFresh(...)}, cache, input)`；
3. 函数里用 `db.transaction(...).immediate()` 包起来，与 `restore.ts` 一致。

事务里按下面的顺序做：

1. `confirm()`。
2. 比对修订号：读 `featured_revision`（没有按 0），不等于 `input.revision` 就抛 `review_stale`，什么都不改。
3. 校验请求：
   - id 重复回 `bad_request`；超过 4 项由 schema 拦下；
   - 编辑语去掉首尾空白后为空存 null；超过 40 个码位，或含 `\p{Cc}`（包括换行），回 `bad_request`。
4. 新加的 id（原表里没有的）必须在 `cache.current().entries` 里，否则回 `not_found`。这里在事务内，`current()` 现建一份、不存缓存（见“变化令牌”）。原来就在表里的不检查，留着已失效的项也能保存。
5. 先记下原表 `plugin_id → (created_at, created_by)`，`DELETE FROM featured`，再按新顺序 `INSERT`。留下的项沿用原来的创建时刻与创建者，新加的项写这次的时刻与管理员。
6. `featured_revision` 加一。
7. `appendAudit(action: "replace_featured", object: ids.join(" ") || "-", reason: null)`。

为什么这样能防住并发：

- 库只有一条连接，事务是同步的，“比对修订号再写”在进程内本身就是原子的。两个请求只可能在 `requireAdmin` 的 `await` 那里交错，交错之后各自进事务比对，后到的那个看到的修订号已经加过一，回 `review_stale`。
- 应急命令行不碰精选，所以不会有跨进程的写入者。
- 库被别的进程占着时，沿用现有的 `unavailable`。

替换精选不调 `context.publish()`，因为精选不进索引。

## 路由 `src/routes/catalog.ts` 与装配

```ts
export function mountCatalogRoutes(api: Hono, deps: {readonly db: Database; readonly cache: CatalogCache; readonly limiter: RateLimiter; readonly clientIp: (c: Context) => string | null}): void;
```

- **挂在哪**：五个 `GET` 挂在 `/catalog/*` 下，挂载顺序在 `mountAuthorRoutes` 之前。它们不调 `bff`：带着会话来访也按匿名处理，响应也不会带 `Set-Cookie`。
- **中间件**：`api.use("/catalog/*", …)` 依次做三件事：
  1. 设 `c.header("Cache-Control", "no-store")`；
  2. 取额度：`ip` 取 `clientIp(c)`，为 null 时跳过。被拒时抛 `MarketFailure("rate_limited", …, {retryAfterSec})`，现有的错误出口会加上 `Retry-After`；
  3. `await next()`。

  错误出口（`errors.ts` 的 `respondError` 与 `handleUnexpectedError`）用 `c.json` 回应，不碰这个头，所以 404、400、429 与未预料的 500 都带第 1 步设的 `no-store`。“`onError` 里的 `c.json` 带得上之前 `c.header` 设的头”是从 Hono 的上下文推断的，切片 6 的用例（404、400、429 带 `no-store`）会核对；带不上时改成在 `respondError` 里给 `/catalog/` 的失败补这个头。
- **缓存头**：五个处理函数成功时把头覆盖成 `Cache-Control: public, max-age=60`（输出 29）。`respondError` 与 `api.onError` 不改。
- **限流器 `src/catalog/limiter.ts`**：

  ```ts
  export interface CatalogLimiter {
      take(ip: string): RateLimitDecision;
      sweep(): void;
      /** 健康检查用：当前窗口里回了 rate_limited 的次数与记着的来源数，不带地址。 */
      health(): {readonly rejected: number; readonly sources: number};
  }
  export function createCatalogLimiter(now: () => number): CatalogLimiter;
  ```

  - 里面是 `createRateLimiter({limit: MARKET_LIMITS.catalogPerMinute, windowMs: 60_000, now, whenFull: "pass"})`。`windowMs` 必须显式传，缺省是 10 分钟；用例要能抓住漏写（见“测试”）。
  - 429 计数按同样的整分钟窗口自己记，换窗口清零。`health()` 先 `sweep()` 再读 `sources()`，免得窗口过了还报上一分钟的数。
  - `index.ts` 的 `health()` 返回 `{...publisher.state(), catalogRateLimit: catalogLimiter.health()}`；`purge()` 里加 `catalogLimiter.sweep()`。
- **`nb-site-rate-limit` 加的选项**：`RateLimiterOptions.whenFull?: "reject" | "pass"`，缺省 `"reject"`，现有调用方的行为不变。`"pass"` 时，窗口里记着的来源数到了 `maxSources`、来的又是新来源，`check` 返回能过、`commit` 什么都不记；已记着的来源照常计数，/48 的合计照常先判。只有公开目录传 `"pass"`（输出 29）：匿名只读接口记满时拒绝所有新访客是反的，写接口仍然拒绝以保护账号。包里加用例：`maxSources: 2`，第三个来源过而不计，前两个照常到额度被拒。
- **装配**：`index.ts` 建一个 `CatalogCache`，交给公开路由，也通过 `RouteContext` 交给管理路由，切片 7 的发布者列表也用它。`RouteContext` 加 `catalog: CatalogCache`。
- **管理路由**（`routes/admin.ts`）：
  - `GET /admin/featured`：`requireAdmin`，`no-store`，返回 `readFeatured`；
  - `PUT /admin/featured`：先 `readJsonBody(c, ReplaceFeaturedRequest)`，再按上面的步骤，回 200 加新表。

## 来源地址与 Nginx（正文“复核结论”第 1 条的细节）

部署链路是：stream 层用 PROXY protocol 把真实地址交给 `$remote_addr`，vhost 用 `proxy_set_header X-Forwarded-For $remote_addr` 覆盖这个头（不是追加），进容器时对端是 `172.31.0.1`，在 `NB_SITE_TRUSTED_PROXIES` 里。所以 `clientAddress` 取到的就是真实地址。

- **取不到地址的情况**：只有两种。一是主机上直连 `127.0.0.1:3100`，这时没有转发头。二是可信的对端给了写法不合格的一跳。
- **主要的风险**：`NB_SITE_TRUSTED_PROXIES` 漏配时，所有请求都算作 `172.31.0.1` 这一个来源，公开目录全站共用每分钟 120 次。登录与写接口已经有同样的问题，但公开目录的流量最大，会最先撞上。
- **漏配的告警（`packages/nb-site-server/src/client-address.ts`）**：对端地址和转发头只有 `createClientAddress` 同时拿得到，市场模块只收到 `string | null`，所以告警写在这里，对所有模块的请求都生效。签名改成 `createClientAddress(trusted, {warn, now})`：对端不在可信表、请求却带着 `X-Forwarded-For` 时调 `warn("client_address.untrusted_forwarded", …)`，同一个进程每分钟至多一条（记下上次告警的分钟）。字段不带任何地址：对端也可能是直连的访客。`commands/serve.ts` 装配时传站点的日志与时钟（现在 `createClientAddress` 在时钟之前建，要挪到 `clock` 之后）。现在没有单独的测试文件，新建 `src/client-address.test.ts`，用例：不可信对端带头时告警一次，同一分钟里再来不告警，拨过一分钟再告警；可信对端带头、不可信对端不带头都不告警。这条行为归 `site.operations` 的来源地址一节，主会话在 master 上补。
- **健康检查与上线冒烟**：`details.market.catalogRateLimit` 的 `sources` 是当前窗口记着的来源数。冒烟时在同一分钟内从两个不同的外部地址各请求一次公开目录，随即读 `/health`，`sources` 应为 2（跨了分钟会清零）；漏配时两次都算作网关这一个来源，是 1。只从一个地址请求两次分不出来：配对了、漏配了都是 1。
- **IPv6**：按 /64 计，/48 合计到 16 倍。这由限流包决定，与写接口一致。

## 测试（切片 6）

### 单元测试：`src/catalog/*.test.ts`，用 `testing/db.ts` 建库

`snapshot.test.ts`，可见性矩阵：

- 未验证的登记；只有待批准的版本；只有检查不通过的版本；已下架——这几种既不公开可见，也不是详情可读。
- 版本全被撤下：不在 `entries`，在 `detailOnly`，代表版本是最高的已撤下版本。
- 全被封禁：用 `*`，也用 `>=1.0.0` 去封 `2.0.0-beta.1`，都不在 `entries`；在 `detailOnly`，代表版本是最高的已收录版本，`installable` 为假。
- 最高版本被封禁时，代表版本换成次高的那个，`updatedAt` 也随之变。
- 发布者冻结时仍可见。
- 本连接写入之后，再在同一个库文件上开第二个 `Database` 写一次，两种情况下 `current()` 都返回新的内容。
- 回滚：事务里插一个可见的插件，在事务里调 `current()` 看得到它，抛错回滚；之后在事务外调 `current()` 看不到它。变异检查：把事务内也存缓存，这条用例要挂。

`project.test.ts`，金丝雀：在库里给每个内部字段写一个独特的标记（账号用户名、封禁的 `note`、版本的 `withdrawn_reason`、拒绝理由、检查失败的细节、包说明 `contributes` 里多出的键与嵌套对象、`extra` 里的串），对列表、详情（含版本与封禁）、按发布者列、精选、分类五种响应 `JSON.stringify` 后断言一个标记都不含，并对每个响应 `Value.Check` 合同的 schema。`contributionCounts` 缺 `botPresets` 时不带这个键。

`query.test.ts`：

- `q` 的五个档位；
- `category` 与 `tag` 不合时回 `bad_request`；`tag=FANTASY` 规范化后能命中 `fantasy`；`q=`、`category=`、`tag=`（含只有空白的）都与没给一样；
- 四种排序，`name` 要有一组含四字节字符的码位用例；
- `page` 超过最后一页；`q` 正好 64 个码位与 65 个码位各一例；
- 详情页的版本状态与封禁；撤下的版本里没有理由字段；整个插件被 `*` 封禁时详情可读、`installable` 为假、每个版本带着封禁；201 个版本时给最高的 200 个、`versionsTotal` 为 201，顺序按 semver（含 `1.10.0` 排在 `1.9.0` 前）；
- 按发布者列（输出 25）：名字含大写、点、斜杠的回 `not_found`；名下只有 `detailOnly` 里的插件回 `not_found`；有可见插件时带 `publisher.name` 与 `since`；
- 精选（输出 26）：不公开可见的项（含 `detailOnly` 里的）跳过、不补位；
- 分类（输出 27）：个数为 0 的也给，顺序同 `PLUGIN_CATEGORY_IDS`；`detailOnly` 里的插件不计数。

`limiter.test.ts`：第 120 个过、第 121 个拒，拨到下一分钟又能过（漏写 `windowMs` 时缺省 10 分钟，这一步会挂）；同一个 /64 下两个地址合计；`health()` 的 `rejected` 换窗口清零。

`featured.test.ts`：

- 修订号过时回 `review_stale`；对 `replaceFeatured` 连调两次同一个修订号，第二次回 `review_stale`；变异检查：把修订号的比对挪到事务外，用例要挂；
- id 重复与编辑语超过 41 个码位回 `bad_request`；
- 新加一个不公开可见的插件（含 `detailOnly` 里的）回 `not_found`；留着已失效的项照样能保存；
- 只调换顺序时，创建时刻与创建者不变；
- 审计的对象依次是各插件 id，表清空时写 `-`。

### 合同测试：`nb-site-contract-tests/src/market-catalog.test.ts` 的场景 10、11

由子代理写，见正文“测试分工”。

## 验证（切片 6）

```bash
cd packages/nb-site-market && bun test src/catalog
cd packages/nb-site-market && bun run typecheck
cd packages/nb-site-rate-limit && bun test
cd packages/nb-site-server && bun test src/client-address.test.ts
cd packages/nb-site-contract-tests && bun test src/market-catalog.test.ts
```
