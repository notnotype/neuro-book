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
- 切片 1“索引与市场源”在做。
- 插件页的市场部分与 t03 切片 7 合在一次设计评审里：评审板在 t03 的 `artifacts/review/`，第 1 轮已发布。

## 下一步

t03 的切片 1 到 4、6 合入后，按 [plan.md](plan.md) 第 5 节开工。
