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
- 切片 5（插件页的市场）等设计评审定稿。市场方法的失败码的界面文字到切片 5 再加（`locales.test.ts` 要求 `errors` 正好对应 registry 的码）。
- 插件页的市场部分与 t03 切片 7 合在一次设计评审里：评审板在 t03 的 `artifacts/review/`，第 1 轮已发布。

## 下一步

t03 的切片 1 到 4、6 合入后，按 [plan.md](plan.md) 第 5 节开工。
