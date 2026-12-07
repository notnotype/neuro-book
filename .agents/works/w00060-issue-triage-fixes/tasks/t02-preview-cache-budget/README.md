---
schema: nbook.task/v2
taskId: t02-preview-cache-budget
status: active
updated: 2026-12-07
---

# Agent 预览缓存加总量上限（#279，PR 281）

## 目标与范围

给 Agent 的上下文与审批预览缓存加总量上限，评估并合入 PR 281。

开发者 2026-12-07 认可 PR 里的上限与错误码：至多 128 项、32 MiB，新错误码 `result-too-large`。

合同：`docs/specs/agent/sessions.md` 的“副作用与数据”与“失败与恢复”（随 PR 一起改）。

## 当前状态

- 2026-12-07 完成：master 合并提交 1c071c7b0，PR 281 的原提交 bf7ae055f 保留在内。冲突只在 CHANGELOG；另加 128 项上限的单测与变更记录链接。
- 审查：浏览器端取不到审批预览时显示“预览不可用”，仍可批准或拒绝，与其它取不到预览的情况一致。只加失败码，合同版本不升。
- 验证：`tsc`、`vue-tsc`（web、browser-test）通过。`test:bun --changed=master` 2481 过 6 败，6 条都是 `files/upload-route` 的超时，单独跑 25 条全过；`test:vitest --changed=master` 216 过 1 败（`SnippetsPage.dom.test.ts` 超时），单独跑通过；都归为负载。并入 w00039 t48 之后重跑类型检查与 `frames`、`builtin-tools`、`sessions`、`session-host` 216 条全过。
- 没跑 e2e：改的是超大预览的缓存，现有 e2e 到不了这条路径。远程层“缓存满返回 `result-too-large`”没有用例，只有缓存本身的单测。
- 已知限制：单份超过 32 MiB（按 UTF-16 码元乘二）的预览现在一律取不到。

## 下一步

无。
