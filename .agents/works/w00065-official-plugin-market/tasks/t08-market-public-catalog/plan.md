# t08 实施计划：市场公开目录、精选、分类与标签、索引显示字段

各切片的文件、签名与测试写在 `plan/` 下，正文只放方向、顺序与验收：

- [共用格式与 pack](plan/format-and-pack.md)：切片 1、3
- [合同包](plan/contract.md)：切片 2
- [库与索引](plan/market-db-and-index.md)：切片 4、5
- [公开目录与精选](plan/catalog.md)：切片 6
- [管理区列表](plan/admin-lists.md)：切片 7

## Context

### 为什么做

t04 第 1、2 轮评审，开发者定了做完整的公开页：

- 不登录也能浏览；
- 分类由作者在清单里声明，取自固定表；
- 有作者主页；
- 首屏是管理员维护的精选。

现有合同缺这些：匿名能读的只有索引；分类与标签从清单到索引全线没有来源；索引的 `repository` 是作者自己填的；索引不写首次收录时刻；作者摘要缺版本计数与冷却时刻；管理区少三个列表。

### 依据

Spec 草案已经提交（f4591efd5）：

- [`site.market`](../../../../../docs/specs/site/market.md)：输出 22 到 37、场景 10 到 13、分类表；
- [`runtime.plugin-manifest`](../../../../../docs/specs/runtime/plugin-manifest.md)：字段表与场景 19；
- [`runtime.plugin-sources`](../../../../../docs/specs/runtime/plugin-sources.md)：包说明、pack 1 与场景 14；
- [`runtime.plugin-marketplace`](../../../../../docs/specs/runtime/plugin-marketplace.md)：类型与边界。

### 已定的决定

- t04 README 的“开发者已定”与两轮评审答复，不改。
- 待确认清单第 21 条（分类表）与第 22 条（公开可见规则、页码分页、构建只警告、整表替换加修订号、只改写条目一级的 `repository`、每分钟 120 次）是 Spec 作者替开发者做的取舍，本计划照它们做。

### 工作方式

- 代码在 worktree `.worktree/w00065-t08-market-catalog`（分支 `feat/w00065-t08-market-catalog`，从 master 开）。Spec 与 Task 记录在主工作区 master 上改。
- 以后端为主，没有浏览器界面，不写 e2e。
- 黑盒验收由合同测试包承担：起真实的站点进程，接假 GitHub，时钟由测试控制口拨动。
- t04 的前端在切片 2（合同包）合入之后就能开工。

## 技术选型

| 问题 | 选用 | 否决 |
|---|---|---|
| 公开限流 | `nb-site-rate-limit` 的 `createRateLimiter`，显式传 `windowMs: 60_000` | `createDualRateLimiter`：要一个用不上的账号额度 |
| 搜索与排序 | 内存快照加 JS 匹配，分档函数从应用挪进 `nb-plugin-format` 两边共用 | SQLite FTS5：中文要另配分词器，档位语义对不上；LIKE：公开可见要用 semver 判断封禁，SQL 算不了 |
| 版本与封禁 | 现有的 `compareVersions`、`versionInBanRange`（`nb-plugin-format/package`） | 另写一套 |
| 标签规范化 | 内置的 `normalize("NFKC")`、`toLowerCase()` 与 `\p{L}\p{N}` 正则 | 第三方库：内置的已经够用 |
| 管理列表翻页 | 沿用审计列表模块内的 `anchor` 写法，值换成 `t<毫秒>` | 游标：Spec 定的是页码加基准 |

**分类表放在哪里。** 每个方案按三项比较：新增的公开导出与包、使用方要多装的包、额外要写的说明。

- **A（推荐）**：`nb-plugin-format/package` 加 `PLUGIN_CATEGORY_IDS` 与规范化函数。合同包 `./constants` 另放一份带中英文名的 `MARKET_CATEGORIES`，由 `nb-site-market` 里的一条测试核对两份一致。
  - 新导出约 8 个名字，不新开包，使用方不用多装包。
  - 合同包仍然只依赖 TypeBox。
  - SDK 的类型路径映射不用改。
- **B**：合同包改为依赖 `nb-plugin-format`。
  - `./package` 运行时会引入 typebox 与内核，前端从 `./constants` 取值就会带进 typebox，`constants.test.ts` 会坏。
  - 要避开，得在 `nb-plugin-format` 再开一个零依赖的子路径，并改 SDK 的路径映射。
- **C**：新开一个只放分类表的小包。
  - 多一个包，SDK 的打包与路径映射、合同包、市场都要接它。
  - 只为一张 14 行的表，不划算。

## 关键设计（摘要，细节见各文件）

- **`packages/nb-plugin-format`（切片 1）**：`catalog-fields.ts` 定一套规则，构建、pack、`parsePackageInfo`、市场检查器、索引与公开目录共用：丢掉不合写法的、去重、截到上限。
  - 包说明 schema 里两个字段写成 `Type.Unknown()`，读出后再规范化，不让一个写错的标签让整个版本被拒收。
  - `searchTier` 从应用挪进来，两边共用。
- **构建预设与 `nbooke pack`（切片 3）**：在 `build-plugin.ts` 拿到 `final.json` 之后补写两个字段，内核不动（`manifestSchema` 本来就接受多余的字段）。`packPlugin` 照 `license` 的取法从清单抄这两个字段。不合规则只警告；没有这两个字段时，产物逐字节不变。
- **`market.db` 迁移 0002（切片 4）**：
  - 新加的列：`plugins.delisted_at/by_kind/by_user/reason`、`versions.hosted_problem_at`；
  - 新表 `featured(position 0..3, plugin_id UNIQUE, note, created_at, created_by)`，不加外键；
  - 修订号存在 `market_meta.featured_revision`。

  下架只有三个入口，都收进 `delistPlugin(db, id, by)`。列表按 `delisted = 1` 与 `hosted_problem IS NOT NULL` 筛，所以回滚到旧程序也不受影响。
- **索引（切片 5）**：插件条目的 `repository` 写成 `https://github.com/<repo_path>`，并加 `firstIncludedAt`，以及按当前表再筛过的 `categories`、`keywords`。版本项不动，签名格式不动。
- **公开目录（切片 6）**：
  - `CatalogCache` 以库的变化令牌（`data_version` 加 `total_changes`）作键，库里有提交才重建。
  - 列表、详情、发布者页、分类计数、精选都从同一份快照出，字段白名单只在 `catalogItem` 一处。
  - 精选的整表替换在一个 `.immediate()` 事务里依次做：会话复核、比对修订号、核对新加的项可见、重写、写审计。
- **管理区（切片 7）**：三个列表用时刻作翻页基准，时刻为 NULL 的排在最后。

新的审计动作只有一个：`replace_featured`。

## Spec 与文档改动

- **实现完成后（切片 8，在 master 上改）**：
  - 四份 Spec 里本 Task 做完的条目去掉“（planned）”；
  - site.market 的“实现入口”与“合同测试”补上新文件；
  - `plugin-api.md` 的 `nbooke build` 一条补一句；
  - `CHANGELOG.md` 的 `[Unreleased]` 补 SDK 的两个字段；
  - `packages/nb-site-server/deploy/README.md` 的市场一节写明公开目录按来源限流，依赖 `NB_SITE_TRUSTED_PROXIES`。
- **Spec 草案要改的地方**：见文末清单，由主会话改。

## 切片

| # | 内容 | 细节 | 提交边界 |
|---|---|---|---|
| 1 | 共用格式：分类与标签规则、包说明两个字段、`searchTier` 共用 | format-and-pack | 应用 `search.test.ts` 原样通过 |
| 2 | 合同包全部新类型、常量、路径；作者摘要的计数与冷却（输出 33） | contract | 合同包的测试与 typecheck，`plugin-views.test.ts` |
| 3 | 构建预设与 `nbooke pack` | format-and-pack | `build-plugin.test.ts`、`plugin-package.test.ts` |
| 4 | 迁移 0002、下架与副本问题记账、检查器白名单 | market-db-and-index | `nb-site-market` 全部测试 |
| 5 | 索引改写 | market-db-and-index | 合同测试里的 publish、signing、source 三个文件 |
| 6 | 公开目录、精选、公开限流 | catalog | 单元测试，加合同测试的场景 10、11 |
| 7 | 管理区三个列表 | admin-lists | 单元测试，加合同测试的场景 13 |
| 8 | 收口：Spec、证据、CHANGELOG、部署说明 | 本文 | 下文“验证”的收口清单 |

- 依赖：2、3、4 都依赖 1。切片 2 的 `categories.test.ts` 要用切片 1 的 `PLUGIN_CATEGORY_IDS`。每片验证通过后单独提交。
- “客户端展示”不单列一片：应用唯一的改动是分档函数搬家，随切片 1 做；应用读索引的方式不变（plugin-marketplace 输出 1），网页归 t04。
- 第 6 片之前先跑一次合同测试包里现有的 `market-*.test.ts`，记作基线（见“验证”）。

## 验收映射

| Spec 编号 | 覆盖 |
|---|---|
| site.market 输出 22、23、25、27 | `catalog/snapshot.test.ts`、`query.test.ts`；合同场景 10 |
| site.market 输出 24 | `query.test.ts` 的详情页；合同场景 10 |
| site.market 输出 26、28、21 中的精选审计 | `catalog/featured.test.ts`；合同场景 11 |
| site.market 输出 29 | 合同场景 10：第 121 个请求、`Retry-After`、200 带 `Cache-Control`、404 不带 |
| site.market 输出 30 | `collect/checker.test.ts`、`index-file.test.ts`；合同场景 12 |
| site.market 输出 31、32、12 | `index-file.test.ts`；合同场景 12：发新版本后 `firstIncludedAt` 不变 |
| site.market 输出 33 | `plugin-views.test.ts`；合同场景 13 |
| site.market 输出 34 到 37 | `admin-lists.test.ts`、`moderation.test.ts`、`restore.test.ts`、`distribution.test.ts`；合同场景 13 |
| site.market 失败表新增的 `not_found`、`review_stale`、`rate_limited` | 场景 10、11 |
| plugin-manifest 字段表、场景 19 | `catalog-fields.test.ts`、`build-plugin.test.ts`、`installedManifest` 读手改清单 |
| plugin-sources 包说明、pack 1、场景 14 | `package-format.test.ts`、`plugin-package.test.ts` |
| plugin-marketplace 类型与边界（新字段可忽略） | `marketplace-format.test.ts` |

场景 12 是两段拼起来的：“`nbooke pack` 写出字段”由 plugin-sources 场景 14 覆盖；“市场收录后进索引、能按分类与标签查到”由合同测试覆盖，测试用 `buildPluginPackage` 的 `info` 直接带上这两个字段。合同测试包不依赖 SDK，见 Spec 改动清单第 8 条。

## 验证

**每片自己跑的命令**写在各细节文件里：先跑该包的 `bun test` 与 `typecheck`，再在 worktree 根跑 `bun run test:affected`（按 `--since master` 选）。测试与 typecheck 分两条命令跑，各看各的退出码。

**合入前跑一次的清单：**

1. 先 `cat /proc/loadavg`，等负载低于 14 再跑。
2. `cd packages/nb-site-contract-tests && bun test src/market-*.test.ts`：现有 8 个文件加新的 `market-catalog.test.ts`，都是 Bun 测试，不是 Playwright。要消除的不确定性：索引条目变了，下架、副本问题、审计都多了写入，现有场景 1 到 9 会不会因此回归。
3. `bun run test:affected --typecheck`。
4. `bun run governance:check`、`bun run docs:check`。
5. 用真实的 `CatalogCache` 在 2,000 个合成插件上量重建与查询的耗时，记进 Task 记录。

**实施中**只重跑覆盖改动的文件和失败的项。

**不验证的边界：**

- 真实 Nginx 链路上的来源地址：靠读配置得出的结论，没有起 Nginx 测；
- 真实 GitHub 上的收录；
- t04 的前端；
- 应用的界面：没有改动，应用里看到的代码仓库会自动变成钉住的来源，但不做界面测试。

## 测试分工

主会话写业务代码与全部单元测试。合同测试 `market-catalog.test.ts`（场景 10 到 13）交给 Sonnet 的 `coder` 子代理，在它自己的 worktree 里写黑盒用例：不读实现，只读 Spec 与合同包。分两段派：

- **第一段**（切片 2 合入 Work 分支之后）：
  - 照 Spec 的场景 10 到 13 与合同包的类型写完四个场景，这时会失败；
  - 只改 `nb-site-contract-tests` 的测试与 `testing/` 下的辅助函数。
- **第二段**（切片 7 提交之后，派新的子代理）：
  - 并入 Work 分支后跑这个文件；
  - 失败按“产品缺陷、用例写错、环境”归类后交回，完整输出留在 `.local/agent/works/w00065-official-plugin-market/tasks/t08-market-public-catalog/`。

写给子代理的约定：

- **账号与插件**：用现有的 `marketDriver`、`startMarketSite`、`moderation()`；分类与标签用 `releasePackage` 时以 `info: {categories, keywords}` 带上。
- **限流用例**：`marketFetch` 缺省每个请求换一个来源地址。这条用例要固定 `from`，并先用 `site.advanceClock` 把时钟拨到下一分钟开头之后再连发 121 个请求，否则可能跨过分钟边界。
- **翻页基准用例**：拿第一页之后、占新名字之前，至少拨 1 毫秒的时钟。
- **冷却用例**：“5 分钟后变回 null”用 `advanceClock(5 * 60_000)`。

后台起的进程交回前都要结束掉。

## 不做与风险

**不做：**

- 下载量与按下载量排序；公开目录的跨源访问（CORS）；精选的定时上下架与期号；
- 拼音排序；Nginx 的 `proxy_cache`：`max-age=60` 只让浏览器少发请求，不减轻服务端负载；
- 应用里按分类筛选、显示首次收录时刻；改写版本项里的 `repository`；
- 下架者 `system` 的写入方：现在没有；
- 目录修订号的触发器：见下面第 3 条。

**风险：**

1. **`NB_SITE_TRUSTED_PROXIES` 漏配**：全站请求算作一个来源，公开目录共用每分钟 120 次。兜底是部署说明写明，加上上线冒烟时看一次返回的限流头。代码里不加检测，因为写接口已经有同样的依赖。
2. **共用出口地址**：运营商级 NAT（国内移动网络常见）后面的很多人共用一个 IPv4，首屏一次要发 3 个请求，每分钟 120 次可能不够。待确认第 22 条定的是 120，本计划照做。上线后看 429 的情况，偏紧就调高：比如调到 300，只改一个常量与 Spec 里的一个数字。
3. **快照重建的频率**：任何一次写库都会让下一个公开请求重建快照。2,000 个插件时一次 26 ms，现在的量级每次不到 5 ms。插件过了 2,000 个，就加 0003 迁移，用触发器维护目录修订号，只在影响目录的列变了时重建。
4. **分类表在 SDK 与市场之间不同步**：给表加分类时，先部署市场，再发 SDK；否则作者在 SDK 里用了新分类，市场会把它丢掉。
5. **索引变大**：标签与分类让每个版本项多出 150 到 800 字节，裁剪会更早触发。已经在索引里的旧版本没有这两个字段，要等作者发新版本才有。贴着 8 KiB 上限的版本项加了标签以后会被判 `info-too-large`。
6. **两个“当前版本”的口径不同**：索引条目的显示字段取最高的已收录版本，被封禁的也算；公开目录取代表版本，即最高的可装版本。最高版本被封禁时，两边显示的说明与分类会不一样（Spec 改动清单第 6 条）。

## 复核结论

1. **限流与反向代理。**
   - 链路：stream 层用 PROXY protocol 把真实地址交给 Nginx 的 `$remote_addr`，vhost 再用 `X-Forwarded-For $remote_addr` 覆盖这个头；进容器时对端是 `172.31.0.1`，在可信代理里，所以 `clientAddress` 取到的是真实地址。
   - 取不到地址的只有两种请求：主机上直连 `127.0.0.1:3100` 的，以及转发头写法不合格的。这两种不计数、不拦。
   - 实现：用 `createRateLimiter`，`windowMs` 写明 `60_000`，`purge` 里调 `sweep`。
   - 风险：可信代理漏配时，全站共用一份额度（风险 1、2）。细节见 [catalog](plan/catalog.md)。
2. **公开目录查询的性能。**
   - 实测：200 个插件重建快照 3.7 ms；2,000 个 26 ms，每次查询约 2 ms；1 万个 160 ms。
   - `q` 在快照上按共用的分档函数匹配；分类计数在建快照时算好。
   - 不用 FTS，不加索引；快照有写入才重建。
   - 插件过 2,000 个时，改成触发器维护的修订号（风险 3）。
3. **整表替换的事务与修订号并发。**
   - 库只有一条连接，同步事务里比对修订号再写，在进程内本身就是原子的；两个请求只在 `requireAdmin` 的 `await` 处交错，后到的那个回 `review_stale`。
   - 应急命令行不碰精选。
   - 恢复备份会让修订号回退，留下一种 ABA 情况，接受（[库与索引](plan/market-db-and-index.md)）。
4. **索引改写后的签名与大小。**
   - 签名覆盖整份原始字节，格式不变；上线后第一次发布会把全部条目重签一次。
   - 大小：每个插件条目最多多出约 1.1 KB；每个版本项多 150 到 800 字节。裁剪按字节预算与 `firstIncludedAt` 进行，逻辑不改，只是更早触发。
   - `firstIncludedAt` 在快照与索引里用同一个取法：没有记下时取该插件已收录版本里最早的收录时刻，抽成一个函数两边共用。
5. **`nbooke pack` 新旧版本交叉。**
   - 旧 SDK 打的包进新市场：包说明里没有这两个字段，插件不进任何分类，要作者升级 SDK 后发新版本才有。
   - 新包说明给旧应用读，或给旧版 `parsePackageInfo` 读：包说明 schema 的根对象不严格，多出来的字段被忽略。
   - 新包说明进本 Task 之前的市场：检查器的白名单把这两个字段丢掉。只有部署顺序错了才会碰到。
   - 新清单装进旧版应用：`manifestSchema` 的根对象不严格，照常登记。
   - SDK 的分类表比市场的新：市场丢掉它不认识的分类（风险 4）。
   - 第三方索引写错了 `categories`：新客户端那边是 `Type.Unknown`，不会因此拒收整个版本。
   - SDK 的导出面（`src/sdk`）不转出 `nb-plugin-format`，所以 `sdk.test.ts` 不受影响。
6. **Spec 里写不对或实现不了的地方**：见文末清单，共 10 条。没有实现不了的；多数是写法不清楚，或与另一份 Spec 对不上。

## 需要开发者决定

- **分类表**：待确认清单第 21 条还开着。开发者改表的话，只要改 Spec 与两份常量。其余取舍照第 22 条做。

## Spec 草案要改的地方（交主会话改，本计划不动 Spec）

1. **plugin-sources 包说明**：现在写的是“写法不对（不是字符串数组、项不合写法、个数超了）时读成没写”，与 site.market 输出 30 的逐项丢弃对不上。改成：“不是字符串数组时整个读成没写；不合写法的项丢掉，重复的只留第一个，超出的截掉（同 site.market 输出 30）”。
2. **site.market 输出 29**：`Cache-Control: public, max-age=60` 只加在成功响应上。`rate_limited` 与 `not_found` 不让共享缓存存下。
3. **site.market 上限表与输出 23、28**：搜索词 64、编辑语 40、标签 24 写明“按 Unicode 码位数”。上限表的搜索词一行现在只写了“字符”。
4. **site.market 输出 37**：补一句“基准取第一页的时刻；同一毫秒里进入列表的条目算在基准内”。
5. **site.market 输出 35**：下架者的 `system` 现在没有任何写入方。删掉它，或注明“预留，目前没有”。
6. **site.market 已知限制**：补一句“索引的显示字段取最高的已收录版本（含被封禁的），公开目录取最高的可装版本；最高版本被封禁时两处显示的说明、分类可能不同”。
7. **site.market 已知限制或 site.operations**：补“公开目录按来源地址限流，依赖 `NB_SITE_TRUSTED_PROXIES` 写对；漏配时全站共用一份额度”。输出 29 再补“IPv6 按 /64 计，/48 合计 16 倍”，与写接口一致。
8. **site.market 场景 12**：合同测试包不依赖 SDK，场景里的“`nbooke pack` 后收录”改成“包说明带这两个字段时收录（`nbooke pack` 写出它们由 plugin-sources 场景 14 覆盖）”。
9. **site.market 输出 36**：“再按插件 id 与版本”没写版本按什么排。建议写“按 semver 从高到低”，或者写明按字符串；本计划先按字符串实现，改的话只动一处 ORDER BY。
10. 可选，**site.market 输出 23**：`q` 只做小写、不做 NFKC，用户用全角字符搜，搜不到已经规范化的标签。可以只让服务端对 `q` 加一步 NFKC，应用侧不动。不改的话，这一条记作已知限制。
