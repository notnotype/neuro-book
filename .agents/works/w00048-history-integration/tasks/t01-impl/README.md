---
schema: nbook.task/v2
taskId: t01-impl
status: active
updated: 2026-12-22
---

# nb-history 接入的计划与实施

## 目标与范围

按 [w00032 t13](../../../w00032-agent-integration/tasks/t13-history/README.md) 的定稿把 nb-history 接进 NeuroBook：归属插件 `nbook.history`；Agent、人与外部程序的写入都记账，插件写入也记来源；收件箱的接受（立即、下一条消息时、手动）与还原；每轮改动文件条由 nb-history 提供，告诉 Agent 文件变化；会话回退与文件回退分开；保留、合并保存、大文件不存快照。决定的原文以 w00032 t13 的“定稿”一节为准。

来源：w00032 t13（讨论 2026-10-28 至 10-30，开发者 2026-11-16 定移出 w00032、单独成 Work）。

合同：设计讨论时行为合同未变；开工写计划时定改哪些 Spec。

## 当前状态

2026-11-16 从 w00032 t13 移来。

2026-12-22 协调者派第一片：AI 的一次改动能整个还原、几种情形不丢字；分支 `notnotype/w48-history`（worktree `w48-history`），合入要开发者点头。[计划](plan.md)第二稿已按设计审查（Sonnet 主审查 17 条、拉远看 8 条）改完，决定与现状的出入列在计划“决定与现状的出入”一表；四项待开发者确认见计划末尾，实施先按推荐做。

进度（2026-12-22）：
- 切片 0：新 Spec `docs/specs/workspace/history.md`（planned）与 resources、agent 资源、host-kit、提案决策记录，已在 master。
- 切片 1（分支 `dd76b9070`）：nb-history 换 bun:sqlite、格式版本与旧库只加列升级、zstd、`record`/`changes`/`linkRevert`/`planRevert`（node-diff3）。包内 64 条测试过。实施中发现并修了“选中条目之间夹着别人的改动时走了整份换回的快捷路径、会抹掉中间的改动”。
- 切片 2（分支）：Files 的还原标记（只认 `nbook.history`）、`group` 交出分组 id、记账槽收单个文件删除，项目与 user 合同升到 9；`ToolCall` 与 nb-harness 套件改认 `invocation`；CHANGELOG 记 SDK 不兼容改动。files、agent 资源、SDK、示例 430 条与 nb-harness 套件 449 条过。
- 切片 3（分支 `6173a8289`）：`nbook.history` 项目入口；`history.test.ts`（真实项目子进程）5 条、`revert.test.ts`（进程内提交阶段）4 条过；架构、清单、项目宿主回归过。

## 下一步

切片 4：浏览器入口 `historyRevertKey`（编辑器文档协调服务结算后撤回）与窗口测试；切片 5：e2e（开着、dirty 时撤回）；收口：变异检查、`test:affected`、typecheck、实现审查、Spec 晋升核对。收件箱对话框之后按 design-review 出稿。
