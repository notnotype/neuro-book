---
schema: nbook.task/v2
taskId: t12-sdk-example-failures
status: done
updated: 2026-12-19
---

# SDK 示例的失败写法

## 目标与范围

示例插件按 counter 的写法加目录与码，随 SDK 文档与场景测试一起改（t03 计划矩阵 M16）

合同：不变；写法依据 [`ui/i18n.md`](../../../../../docs/specs/ui/i18n.md) 输出 13。作者文档是 [SDK README](../../../../../packages/neuro-book/plugin-sdk/README.md) 的“界面文字”一节。

## 当前状态

2026-12-19 完成，计划见 [plan.md](plan.md)。

- focus、snippets、counter 按码从自己的目录取句子，原文只在“详情”里；表外的码用一句中性文案附码。
- 示例里的异常、诊断事件与 `detail` 改成英文；proofreader 给模型看的文字没有动。
- SDK README 与示例 README 各补一条失败的写法。

验证：场景测试、两份组件测试、应用包三段类型检查、`governance:check` 通过。`src/architecture.test.ts` 有一条原有失败（`projects/web/shelf-page.ts` 引用 `workbench/shared/scenes`），与本 Task 无关，没有修。

## 待确认

- SDK 没有导出宿主的路由失败码文案，所以示例把 `unavailable`、`unknown-outcome` 各写了一句，其余走中性文案。要让第三方复用宿主的文案，需要在 SDK 的 `/text` 新增公开接口，另开任务决定。

## 下一步

无。focus 面板的按钮与提示仍直接写中文，属于界面文字，不在失败投影范围内。
