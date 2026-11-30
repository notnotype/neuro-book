# nb-site-feedback 包入口

本包位于 `packages/nb-site-feedback`，遵循仓库共享 Agent 合同 [`../../AGENTS.md`](../../AGENTS.md)。官方站各包共用的规则（依赖方向、迁移、起服务、跑合同测试）在 [`../nb-site-server/AGENTS.md`](../nb-site-server/AGENTS.md)，本文件只保留本包的专属规则。

`@notnotype/nb-site-feedback` 是官方站的反馈模块（w00053 t04）：自己的 SQLite 库（`feedback.db`）与纯 SQL 迁移，写入口主机上应用取问卷与交答卷的两个地址（`src/ingest.ts`），站点地址上的管理接口（`src/admin.ts`），定时任务 `purge`（`src/purge.ts`），备份时去掉逐份答卷（`src/backup.ts`）。行为合同是 [`site/feedback.md`](../../docs/specs/site/feedback.md) 与 [`feedback/protocol.md`](../../docs/specs/feedback/protocol.md)；格式规则在合同包 `nb-site-feedback-contract` 的 `rules.ts`，本包不另写一份。

## 边界

- 运行时依赖只许自己的合同包与限流包 `nb-site-rate-limit`（入口的 `src/architecture.test.ts` 检查）。不导入进程入口：问身份、来源地址、时钟、定时任务都由入口的适配器传进来（`src/index.ts` 的 `FeedbackModuleOptions`）。
- 来源地址只在 `src/ingest.ts` 里取、只交给限流器，不进日志、错误、响应与库（`site.feedback` 输出 11）。
- 库里不存来源地址、请求头与答卷到达的时刻与先后：逐份答卷只记服务端日，表是 `WITHOUT ROWID`。
- 读写都在 `src/store.ts`，每个写操作是一个同步的 `BEGIN IMMEDIATE` 事务，中间没有 `await`（模块只有一条库连接）。不要在事务里调异步的东西；要问身份的写操作先问、再进事务。
- 每小时新答卷的额度只判不计（`RateLimiter.check`），事务提交之后才计（`countQuota`）：撞锁回 503 的请求不占额度。

## 完成门禁

```text
bun run typecheck
bun test
```

改了对外行为，另跑 `nb-site-server` 与 `nb-site-contract-tests` 里反馈的用例（`feedback-ingest.test.ts`、`feedback-admin.test.ts`）。
