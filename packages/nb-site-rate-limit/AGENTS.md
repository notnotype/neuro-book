# nb-site-rate-limit 包入口

本包位于 `packages/nb-site-rate-limit`，遵循仓库共享 Agent 合同 [`../../AGENTS.md`](../../AGENTS.md)。官方站各包共用的规则在 [`../nb-site-server/AGENTS.md`](../nb-site-server/AGENTS.md)。

`@notnotype/nb-site-rate-limit` 是官方站模块共用的按来源限流：对齐的时间窗、IPv6 按 /64 计并按 /48 合计、来源个数上限，状态只在进程内存里。统计模块与反馈模块各建自己的实例；账号模块另有一份带多键判断的计数器（`nb-site-identity/src/rate-limit.ts`），还没迁过来。行为合同是 [`site/telemetry-ingest.md`](../../docs/specs/site/telemetry-ingest.md) 输出 8、9，[`site/feedback.md`](../../docs/specs/site/feedback.md) 输出 12 照它。

## 边界

- 没有运行时依赖；不依赖别的工作区包。模块包与它们的测试、应用的测试收件端都直接用它，不经进程入口（ADR 0059 决策 2 允许模块依赖通用包）。
- 来源地址只作为内存里的键，不写日志、不进库；调用方传的是 `ModuleContext.clientAddress` 的规范写法。

## 完成门禁

```text
bun run typecheck
bun test
```

改了行为，另跑 `nb-site-telemetry`、`nb-site-feedback` 与 `nb-site-contract-tests` 里限流的用例。
