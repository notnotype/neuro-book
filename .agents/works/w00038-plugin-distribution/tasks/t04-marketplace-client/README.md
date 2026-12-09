---
schema: nbook.task/v2
taskId: t04-marketplace-client
status: planned
updated: 2026-12-08
---

# 插件市场客户端

## 目标与范围

可添加多个市场源、预置官方市场；索引格式参照 Claude Code，留签名、发布者认证与评级字段；从市场安装与更新、封禁

合同：新建 `docs/specs/runtime/plugin-marketplace.md`；见 [plan.md](plan.md) 第 4 节。

## 当前状态

执行位置：`.worktree/w00038-t04-marketplace`，分支 `feat/w00038-t04-marketplace`。从 t03 分支开出，含 t03 切片 1 到 6。

- 2026-12-08 计划定稿，并按 t03 的设计审查修订：
  - 封禁不写进登记表，启动时按缓存判断；
  - 待通知的封禁持久保存；
  - 官方市场用上线开关，不试探；
  - 官方市场里有这个 id 就不看第三方。
- Spec `runtime/plugin-marketplace.md` 已写成 planned。
- 切片 1 到 4 完成：
  - `60e47e02f` 索引与市场源；
  - `602fab1a2` 从市场安装与更新：前一个子代理中途交接，主会话补完验证后提交；
  - `2d25d3fb9` 封禁：作用范围、预发布、启动不登记三处做了变异检查；
  - `e8c62068b` 搜索与市场合同：16 处变异检查。
- 合同：registry 升到 9（`notices`、`ackNotice`、事件 `noticesChanged`）；新增 `nbook.plugins/markets` 版本 1；服务键 `pluginMarketsKey`（id `nbook.plugins/market-search`）。
- 已知：Spec 说写方法“只允许插件所有者”。本机单用户、没开认证时，所有者就是本机访问者；按角色拦截要等认证做了才有。现有的安装、启停也是这样，不是本 Task 引入的。
- 插件页的市场部分与 t03 切片 7 合在一次设计评审里（t03 的 `artifacts/review/`），第 2 轮两栏版定稿（t03 README 决定 4）。
- 2026-12-09 t04 分支变基到 t03 切片 7 之后（HEAD `d0d85dc9a`）：切片 3、4 的文案与插件页有冲突，主会话按两边都留解开；两栏版插件页补认市场的来源失败码。验证：类型检查通过，`src/cli`、`src/plugins/plugins`、`src/plugin-platform` 与架构测试 580 条（架构测试负载 15 到 19 时超时一次，单独重跑过），dom 88 条。
- 切片 5 开工：两栏版市场的 `data-*` 约定写在 plan.md 第 9 节；编码子代理在 t04 的 worktree，e2e 子代理在 `.worktree/w00038-t04-e2e` 写 `plugin-marketplace.e2e.ts`。

## 下一步

t03 的切片 1 到 4、6 合入后，按 [plan.md](plan.md) 第 5 节开工。
