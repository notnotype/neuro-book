# t08 Spec 草案的实施切片建议

对应的 Spec 改动：[`site.market`](../../../../../docs/specs/site/market.md) 输出 22 到 37、场景 10 到 13；[`runtime.plugin-manifest`](../../../../../docs/specs/runtime/plugin-manifest.md) 字段表的 `categories`、`keywords` 与场景 19；[`runtime.plugin-sources`](../../../../../docs/specs/runtime/plugin-sources.md) 包说明字段、输出 1 与场景 14；[`runtime.plugin-marketplace`](../../../../../docs/specs/runtime/plugin-marketplace.md) 索引类型与边界一节。

## 共用格式（先做，后面几片都依赖它）

- `nb-plugin-format`：分类表（id 列表）与标签规范化函数（NFKC、去空白、与语言区域无关的小写、`\p{L}\p{N}-`、1 到 24 码位、去重、至多 10），分类筛选（在表里、去重、至多 3）。应用的构建预设、`nbooke pack`、市场检查与公开目录的 `tag` 参数都调这一份。
- 分类的中英文名与说明放哪里：建议放 `nb-site-market-contract/constants`（前端只能从合同包的 `./constants` 取值），id 列表由它从 `nb-plugin-format` 再导出或两边各写一份加一致性测试；要定。
- `PackageInfo` 类型与 `packageInfoSchema` 加两个可选字段时保持宽容：写法不对不能让 `parsePackageInfo` 拒收（客户端从第三方索引读版本项也走它），建议 schema 里用 `Type.Unknown()`，读出后再按规则筛。

## 清单、构建预设与 `nbooke pack`

- 构建预设（`src/plugin-platform/build/build-plugin.ts`）从作者 `package.json` 读 `categories`、`keywords`，按规则筛后写进生成的清单；不合规则给警告、不失败（照 `repository` 的先例）。
- 内核 `manifestSchema` 不加这两个字段（允许多余字段，旧应用与新内核都不读）。
- `plugin-sdk/plugin-package.ts` 的 `packPlugin`：从构建目录的清单原始 JSON 取两个字段（同 `license` 的取法），再筛一遍写进包说明，不合规则给警告。
- `plugin-api.md` 的 `nbooke build` 一条可以补一句“`categories`、`keywords` 见 plugin-manifest 字段表”（这次没改，不在授权范围）。
- 测试：plugin-manifest 场景 19、plugin-sources 场景 14；不带这两个字段时包说明逐字节不变。

## 市场服务端：库与检查

- 迁移 `0002`：精选表（插件 id、顺序、编辑语、创建时刻、创建者）与一行修订号；`plugins` 加下架时刻、下架者类别与用户 id、下架理由；`versions` 加副本问题的记下时刻。`first_included_at` 已有，不用补数据。
- 检查器 `storedInfo` 白名单加 `categories`、`keywords`，存之前按共用规则筛（分类按当时的表）。
- 下架的三处（作者、管理员、`import-bans --apply`）写下架信息，恢复时清掉；`hosted.ts` 记问题时写时刻。
- 审计动作枚举加 `set_featured`（合同变更）。

## 市场服务端：索引改写

- `read-index-input.ts` 多读钉住的 `repo_path`；`index-file.ts` 的 `pluginEntry` 写 `repository: https://github.com/<repo_path>`、`firstIncludedAt`、`categories`（按当时的表再筛）、`keywords`。版本项不动（它们是存下的包说明，已带两个新字段）。
- 上线后第一次发布会让全部插件条目变化、重签一次；裁剪逻辑不变。
- 测试：场景 12；版本项里作者的 `repository` 不改写；来源待批准期间条目仍是旧的钉住来源。

## 市场服务端：公开目录与精选

- 路由另起前缀（建议 `/catalog/featured`、`/catalog/categories`、`/catalog/plugins`、`/catalog/plugins/:id`、`/catalog/publishers/:name`），不改现有要登录的 `/plugins/:id`。
- 可见性一条规则：未下架且至少一个已收录、未被生效封禁命中的版本；封禁范围判断与客户端同一套（semver 范围含预发布），`nb-plugin-format` 里有没有可复用的要查。
- 代表版本、最近更新时刻、相关度分档（与应用 `markets/search.ts` 同一分档，可考虑把分档函数搬进 `nb-plugin-format` 共用）。
- 限流：新建一个只按来源地址的限流器（`createRateLimiter`，`windowMs: 60_000`，每分钟 120），取不到来源地址时放行，与登录限流器同写法；`purge` 里一起清。
- 精选的管理接口：读与整表替换（带修订号，事务内比对），写请求走写限流与管理员实时复核。
- 合同包：公开目录的请求与响应 schema、精选、`PluginSummary` 的 `versionCounts` 与 `nextManualCheckAt`、三个管理列表与它们的分页参数（`anchor` 写法沿用审计列表的模块内写法）。
- 测试：场景 10、11、13。

## 客户端展示

- 应用不需要改：索引新字段按 plugin-marketplace 输出 1 忽略；搜索结果交回的代码仓库自动变成钉住的来源。
- 可选的后续（不在 t08）：应用的市场页按分类筛、显示首次收录时刻；从官方市场安装时在确认框里并列“市场钉住的来源”与清单自报的代码仓库。要做时另改 plugin-marketplace 的不承诺与输出。
- 网页前端（t04）按 site.market 输出 22 到 28 取数，分类名取自合同包常量，安装按钮用 `nbook://install?source=official:<id>`。

## 待开发者定的点

- 分类表草案（待确认清单第 21 条）。
- 整个插件被 `*` 封禁时按“不可见”处理（列表、详情、精选都当不存在）；若想让详情页仍能显示封禁原因，要改输出 22、24。
- 公开列表不带翻页基准（页码分页），翻页期间目录变化可能少看或重看一项。
