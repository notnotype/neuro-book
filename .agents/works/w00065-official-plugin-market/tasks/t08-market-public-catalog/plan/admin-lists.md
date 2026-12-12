# 切片 7：管理区三个列表（`packages/nb-site-market`）

计划正文见 [`../plan.md`](../plan.md)。对应 site.market 输出 34 到 37 与场景 13 的管理区部分。场景 13 的作者摘要部分（输出 33）已在切片 2 做完。

## 新文件 `src/admin-lists.ts`

```ts
export function listPublishers(db: Database, snapshot: CatalogSnapshot, query: AdminPublisherListQuery, now: number): AdminPublisherListResponse;
export function listDelistedPlugins(db: Database, query: AdminListQuery, now: number): Page<DelistedPluginItem>;
export function listHostedProblems(db: Database, query: AdminListQuery, now: number): Page<HostedProblemItem>;
```

### 翻页基准（输出 37）

- **写法**：基准写成 `t<毫秒>`。第一页的基准就是 `now`；带回来的基准大于 `now`，或写法不对，回 `bad_request`。这与审计列表“基准不大于当前最大 id”是同一条规则，只是换成了时刻。
- **哪些条目算在内**：时刻不晚于基准的条目；时刻为 NULL 的总算在内（`col IS NULL OR col <= ?`）。
- **同一毫秒**：基准之后同一毫秒里进入列表的条目也会被算进来。测试在拿第一页与造新条目之间，用 `advanceClock` 至少拨 1 毫秒。Spec 怎么写这一条，见 Spec 改动清单第 4 条。
- **计数**：`total` 与 `counts` 按同样的条件算。条目在翻页期间离开列表或状态变了的，后面的页按新的状态算，这是筛选条件本身带来的结果，不用另做处理。

### 发布者列表（输出 34）

```sql
SELECT q.name, q.state, q.frozen_reason, q.created_at, q.owner_user_id, a.username,
       (SELECT COUNT(*) FROM plugins p WHERE p.publisher = q.name) AS plugins
FROM publishers q LEFT JOIN accounts a ON a.user_id = q.owner_user_id
WHERE (?1 IS NULL OR instr(q.name, ?1) > 0) AND (?2 IS NULL OR q.state = ?2) AND q.created_at <= ?3
ORDER BY q.created_at DESC, q.name LIMIT ?4 OFFSET ?5
```

- **`q`**：发布者名都是小写 ASCII，所以 `q` 在 JS 里先 `toLowerCase()` 再交给 `instr`，不分大小写；长度上限 64 个码位，由模块检查。
- **`visiblePlugins`**：取 `snapshot.visibleByPublisher`。
- **`counts`**：在同样的 `q` 与基准下，不看 `state`，按状态分组计数。
- **账号**：账号投影查不到时（`username` 为 NULL），用户名给空串。占名必须先登录过，正常情况下不会查不到。

### 已下架的插件（输出 35）

- 条件：`WHERE p.delisted = 1 AND (p.delisted_at IS NULL OR p.delisted_at <= ?)`。
- 排序：`ORDER BY p.delisted_at IS NULL, p.delisted_at DESC, p.id`，时刻为 NULL 的排在最后。
- `repository` 取 `repo_path ?? repo_input`。
- `includedVersions` 用子查询数 `state = 'included'` 的版本。
- `delistedBy`：`delisted_by_kind` 为 NULL 时整个字段给 null。

### 副本有问题的版本（输出 36）

- 条件：`WHERE v.hosted_problem IS NOT NULL AND (v.hosted_problem_at IS NULL OR v.hosted_problem_at <= ?)`。
- 排序：`ORDER BY v.hosted_problem_at IS NULL, v.hosted_problem_at DESC, v.plugin_id, v.version`。版本按字符串排，Spec 没写按 semver 还是按字符串，见改动清单第 9 条。
- 切回 `external` 后问题码仍在，所以这类版本照样列出，不用额外处理。

## 路由（`routes/admin.ts`）

三个 `GET`：`/admin/publishers`、`/admin/delisted-plugins`、`/admin/hosted-problems`。

- 每个都先 `bff.requireAdmin`，再 `Value.Check(<Query>, c.req.query())`，不通过回 `bad_request`；
- 响应头 `Cache-Control: private, no-store`；
- 只读，不写审计。

## 测试（切片 7）

### 单元测试 `src/admin-lists.test.ts`

- 每个列表各测：排序、NULL 时刻排在最后、`page` 超过最后一页；
- 带上 `anchor` 之后再新增一条：它不进 `items` 与 `total`，发布者列表的 `counts` 也不变；
- 条目在翻页期间离开列表（恢复下架、清除问题），后面的页按新状态算；
- 发布者的 `q` 与 `state` 组合筛选；`counts` 不看 `state`。

### 合同测试 `market-catalog.test.ts` 的场景 13

由子代理写。

## 验证（切片 7）

```bash
cd packages/nb-site-market && bun test src/admin-lists.test.ts
cd packages/nb-site-market && bun run typecheck
cd packages/nb-site-contract-tests && bun test src/market-catalog.test.ts
```
