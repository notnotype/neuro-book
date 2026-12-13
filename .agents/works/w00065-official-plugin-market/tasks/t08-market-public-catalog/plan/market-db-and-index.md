# 切片 4 与 5：库迁移与检查器、索引改写（`packages/nb-site-market`）

计划正文见 [`../plan.md`](../plan.md)。

## 切片 4：迁移 `0002_catalog` 与写入点

### `migrations/0002_catalog.sql`

```sql
-- 下架信息（site.market 输出 35）：从这版起每次下架都记，恢复时清掉；之前下架的这几列为 NULL。
ALTER TABLE plugins ADD COLUMN delisted_at INTEGER;
ALTER TABLE plugins ADD COLUMN delisted_by_kind TEXT CHECK (delisted_by_kind IN ('author', 'admin', 'cli', 'system'));
ALTER TABLE plugins ADD COLUMN delisted_by_user INTEGER;
ALTER TABLE plugins ADD COLUMN delisted_reason TEXT;
-- 副本问题的记下时刻（输出 36）；之前记下的为 NULL。
ALTER TABLE versions ADD COLUMN hosted_problem_at INTEGER;
-- 精选（输出 28）。position 0 到 3 就是顺序；不引用 plugins，照 bans 的做法：失效项留在表里。
CREATE TABLE featured (
    position INTEGER PRIMARY KEY CHECK (position BETWEEN 0 AND 3),
    plugin_id TEXT NOT NULL UNIQUE,
    note TEXT,
    created_at INTEGER NOT NULL,
    created_by INTEGER NOT NULL
);
```

- `migrations.ts` 的清单加 `{id: "0002_catalog", sql}`。`migrations.test.ts` 的现有用例会核对清单与目录一一对应、不含禁用语句。
- 精选的修订号存在 `market_meta`，键为 `featured_revision`，没有这一行时按 0 算。`meta.ts` 的 `MetaKey` 加上它。不另建表，因为 `market_meta` 本来就是放这类单值的地方。
- 不补数据。`first_included_at` 在 0001 里就有，收录与批准时已经在写。`delisted_at`、`hosted_problem_at` 对之前的记录为 NULL，这是 Spec 写明的。
- 不加索引。三个管理列表与精选扫的是发布者表、插件表与带问题码的版本，都在百到千行的量级；`idx_versions_state` 已经存在。

### 与回滚、备份恢复的关系

- **回滚**：`site.operations` 输出 7 规定，上一版程序在账本里有更新迁移时照常运行。新加的列都可以为空，旧程序不写它们，也不会因为它们出错。
  - 旧程序恢复一个下架的插件时不会清 `delisted_*`。所以列表一律按 `delisted = 1` 与 `hosted_problem IS NOT NULL` 来筛，不按时刻列是否为 NULL 来筛：残留的旧值不会把已恢复的插件留在列表里，下一次下架时又会被覆盖。
  - `featured` 表旧程序不读。
- **备份**：`prepareMarketBackupCopy` 不用改。精选表与 `market_meta` 里的修订号都随备份走，符合 Spec 的“精选进备份，从备份恢复后照恢复时的内容”。
- **恢复到 0002 之前的备份**：启动时运行器补跑 0002，精选为空，修订号为 0。`import-bans --apply` 的逻辑不变，只是它做的下架从此也记下下架信息，见下。
- **回滚期间的再次下架**：旧程序下架时不写 `delisted_*` 四列。回滚期间旧程序对一个下架过又恢复的插件再次下架，管理区会把上一次的下架时刻、下架者与理由当成这一次的显示，理由会给出错误的信息。窗口只在回滚期间，记为已知限制：回滚手册（`packages/nb-site-server/deploy/README.md` 的回滚一节）写一句，不加机制。
- **修订号的 ABA**：恢复后修订号回到旧值。如果某位管理员恢复前读到的修订号恰好等于恢复后的值，他的提交会被收下。这只会发生在恢复期间页面一直开着的情况下，接受，不处理。

### 写入点（一个函数收口）

`moderation.ts` 的 `delistPlugin` 改成：

```ts
export interface Delisting { readonly kind: "author" | "admin" | "cli" | "system"; readonly userId: number | null; readonly reason: string | null; readonly at: number }
/** 下架并记下谁、何时、为什么；本来就下架着时不改原来的记录，返回 false。 */
export function delistPlugin(db: Database, pluginId: string, by: Delisting): boolean;
```

它的 `UPDATE … SET delisted = 1, delisted_at = ?, delisted_by_kind = ?, delisted_by_user = ?, delisted_reason = ? WHERE id = ? AND delisted = 0`。下架只有下面三个入口，全部改成经过它：

| 入口 | 现在 | 改成 |
|---|---|---|
| 作者 `POST /plugins/:id/delist`（`routes/author.ts`） | 读了理由就丢掉 | 传 `{kind: "author", userId, reason ?? null, at: clock.now()}`；注释“理由没有读者”删掉 |
| 管理员 `adminDelist` | `delistPlugin(db, id)` | 传 `{kind: "admin", userId, reason, at: operator.now}` |
| `restore.ts` 的 `--apply`（第 174 行附近） | 直接 `UPDATE plugins SET delisted = 1` | 调 `delistPlugin`，传 `{kind: "cli", userId: null, reason: "索引里没有，下架", at: now}`，与它写的审计理由同一句 |

- `restorePlugin` 恢复时把四列一起清成 NULL。
- 现有测试 `distribution/distribution.test.ts` 第 116 行用旧签名 `delistPlugin(w.db, "alice.demo")`，同片改成三个参数（类型检查会拦下漏改）。
- `system` 现在没有写入的入口（市场自己不会下架插件），保留它是为了照 Spec 的枚举；Spec 输出 35 已写明“预留”。
- **副本问题的时刻**：`distribution/hosted.ts` 的 `store()` 记问题时，在同一句 UPDATE 里写 `hosted_problem_at`。`HostedStoreDeps` 加 `clock`，由 `index.ts` 传入。`clearHostedProblem` 清问题时把两列一起清掉。

### 检查器（输出 30）

`collect/checker.ts` 的 `storedInfo` 白名单加 `categories, keywords`。`parsePackageInfo` 已经把这两个字段规范好了（切片 1），这里照抄；空的或形状不对的已经不带这个键，`JSON.parse(JSON.stringify(...))` 会去掉 `undefined`。

- 写法不对不会让检查不通过，因为规范化在 `parsePackageInfo` 里已经做完。
- `info_json` 里照存这两个字段（公开目录与索引的插件条目要用），但写进索引的版本项不带（输出 32）：`publish/index-file.ts` 的 `versionEntry` 展开 `info` 时去掉 `categories`、`keywords`。检查器第 259 行的 8 KiB 判断本来就用 `versionEntry` 的结果，所以一处改动同时让作者的 8 KiB 额度不受标签影响。
- 存下时分类按当时的表筛（输出 30），表里后来新增的分类对已存的版本不追溯，Spec 已知限制已写明；不另存原值。

### 测试（切片 4）

- `moderation.test.ts`：
  - 作者下架记下 `author`、用户 id 与理由；管理员下架记下 `admin`；
  - 已经下架的再下架一次，原来的记录不变；
  - 恢复后四列都清空。
- `restore.test.ts`：`--apply` 下架的插件记的是 `cli`。
- `distribution/distribution.test.ts`：问题与时刻一起记下、一起清掉，时刻取注入的时钟。
- `collect/checker.test.ts`：
  - 包说明带 `categories: ["writing","nope"]`、`keywords: ["Fantasy","fantasy","a b"]` 时，存下的是 `["writing"]` 与 `["fantasy"]`；
  - `keywords: 5` 不影响检查通过，存下的没有这个键；
  - 版本项不带标签时差几个字节到 8 KiB 的包说明，加上 10 个最长的标签仍然通过（标签不算进版本项）。
- `migrations.test.ts`：现有用例覆盖新迁移；另加一例：在只有 0001 的库上插一个下架的插件，跑完 0002 后读得到 `delisted_at` 为 NULL。

### 验证（切片 4）

```bash
cd packages/nb-site-market && bun test
cd packages/nb-site-market && bun run typecheck
cd packages/nb-site-server && bun test src/market-surface.test.ts   # migrate 子命令与备份对新迁移照常
```

## 切片 5：索引改写（输出 12、31、32）

### `publish/read-index-input.ts`

查询多取 `p.repo_path`，`IndexedPlugin` 加 `readonly repositoryPath: string | null`。

`firstIncludedAt` 现在写的是 `first_included_at ?? row.included_at`，取的是遍历时碰到的第一行，具体是哪一行不确定。改成 SQL 里的同一个表达式，抽成常量 `FIRST_INCLUDED_AT_SQL`，放在新文件 `src/first-included.ts`，公开目录的快照也用它，两处给出的首次收录时刻因此一致：

```sql
COALESCE(p.first_included_at, (SELECT MIN(x.included_at) FROM versions x WHERE x.plugin_id = p.id AND x.included_at IS NOT NULL))
```

收录与批准时都会写 `first_included_at`，所以正常情况下回退分支不会走到；它防的是从备份恢复、或以后改了写入路径的情况。

### `publish/index-file.ts` 的 `pluginEntry`

```ts
return {
    id, displayName: head.displayName, description: head.description, license: head.license,
    ...(plugin.repositoryPath === null ? {} : {repository: `https://github.com/${plugin.repositoryPath}`}),
    publisher: {name: plugin.publisher},
    firstIncludedAt: new Date(plugin.firstIncludedAt).toISOString(),
    ...(categories.length === 0 ? {} : {categories}),
    ...(keywords.length === 0 ? {} : {keywords}),
    versions,
    ...(omitted ? {olderVersionsOmitted: true} : {}),
};
```

- `categories` 取 `readCategories(head.categories).values`，按部署这一版的表再筛一次，表里删掉的分类就此消失。`keywords` 取 `readKeywords(head.keywords).values`，存下时已经规范过，再过一次不改变结果，也防住将来改了规则以后的旧数据。
- `repo_path` 为 NULL 时不写 `repository`，避免写出 `https://github.com/null`。已收录的插件都读到过仓库，这条只是防御。
- 版本项由 `versionEntry` 生成：存下的包说明去掉 `categories`、`keywords` 之后的原样（见上文“检查器”），作者自填的 `repository` 照留。
- 键的顺序是固定的，`buildIndex` 仍是纯函数：同样的输入得到同样的字节，内容没变时不重写、ETag 不变。

### 签名与大小

- **签名**：签名覆盖整份索引的原始字节（`indexSha256`），格式不变。上线后第一次 `publishNow` 时所有插件条目都会变，会重签一次。`builtFrom` 的令牌对新进程是 null，所以启动时本来就会重建。这之后照旧，只有内容变了才重签。
- **大小**：
  - 每个插件条目最多多出约 1.1 KB：`firstIncludedAt` 约 40 字节，钉住的 `repository` 约 60 字节，分类与标签最多约 800 字节。
  - 版本项不带分类与标签，大小不变。
  - 裁剪的门槛（7.5 MiB）与先后不变，只是会略早触发。按字节预算裁剪的逻辑（`PLUGIN_BUDGETS`）本来就是按实际字节算的，不用改。
  - 输出 12 说放不下时按首次收录从新到旧略去整个插件，这一步已经按 `firstIncludedAt` 排，不改。
- **旧数据**：之前收录的版本没有这两个字段，没法补。插件要等作者发了新版本，才会出现在分类里、有标签可搜。

### 测试（切片 5）

- `publish/index-file.test.ts`：
  - 插件条目带 `firstIncludedAt` 与钉住的 `repository`，版本项里作者的 `repository` 原样保留；
  - 存下的包说明带 `categories`、`keywords` 时，插件条目有这两个字段，版本项里没有；
  - 存下的 `categories: ["writing","nope"]`（模拟表里删掉的分类）写进索引只剩 `["writing"]`；
  - `repositoryPath` 为 null 时没有 `repository` 键。
- `publish/publisher.test.ts`：现有的“内容不变不重签”用例原样通过。
- `nb-plugin-format/src/marketplace-format.test.ts`：用 `buildIndex` 的输出（从市场包引用会造成反向依赖，所以抄一份带新字段的固定 JSON）走 `readMarketplace`，插件的 `keywords` 被读出，`firstIncludedAt` 不报问题。这一条对应 plugin-marketplace 类型一节的新字段与输出 1。

### 验证（切片 5）

```bash
cd packages/nb-site-market && bun test src/publish
cd packages/nb-site-contract-tests && bun test src/market-publish.test.ts src/market-signing.test.ts src/market-source.test.ts
```

后两个文件断言了索引的条目。`repository` 改了以后，凡是断言它等于包说明值的地方都要跟着改，改之前先搜 `repository`。
