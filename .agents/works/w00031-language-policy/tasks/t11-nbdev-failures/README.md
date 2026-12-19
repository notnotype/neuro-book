---
schema: nbook.task/v2
taskId: t11-nbdev-failures
status: done
updated: 2026-12-19
---

# nbdev 的失败投影

## 目标与范围

共用校验改返回码加参数，命令行与面板各自拼文字；writes.ts 改读 writtenPaths（t03 计划矩阵 M8）

合同：[命令行](../../../../../packages/dev-panel/docs/cli.md)、[文件格式](../../../../../packages/dev-panel/docs/file-formats.md)、[面板](../../../../../packages/dev-panel/docs/panel.md)；nbdev 不进 `docs/specs/`。

## 当前状态

2026-12-19 完成，计划见 [plan.md](plan.md)。

- 校验函数返回码加参数，说明集中在 `src/core/problem-text.ts`；`invalid_answer`、`nbdev ask` 的 `details.problems[]` 增加 `code`、`params`，原有的说明字段保留。
- `invalid_text` 的 `details.reason` 对单行字段里的换行改报 `multiple_lines`（以前也报 `control_char`）。
- 已写入没提交的路径只由 `writtenPaths` 决定，一律列在明细里，不再从说明文字里找。

验证：包 typecheck、`build:web`、15 份相关测试、根 `dev-panel-records` 通过；没有做浏览器验收（版面不变）。没有另派实现审查：改动照现成模式、全部由测试覆盖。

## 待确认

- 说明只有一张表，命令行与面板共用；t03 计划写的是“各自拼文字”。两边今天都是中文、读者相同，以后要分开时只在那一边加一张表。

## 下一步

无。
