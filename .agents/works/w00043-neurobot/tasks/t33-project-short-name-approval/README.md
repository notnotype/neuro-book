---
schema: nbook.task/v2
taskId: t33-project-short-name-approval
status: planned
updated: 2026-12-03
---

# 审批比对时本书的短名与 id 写法算同一个地址

## 目标与范围

t32 规划者读代码发现：有作品的会话写 projects://<本书短名>/… 时，拒绝规则 project://… 拦不住，auto 模式也不算免问的本书写入（approval/hook.ts 展开后按字符串前缀比）；开发者 2026-12-03 定另开 Task

依据：[t32 计划](../t32-project-address-names/plan.md)的发现与[待定问题](../t32-project-address-names/questions.txt)第 4 题（`approval/hook.ts:60`、`75-80`、`284`，从代码推断，没跑探针）。先用真实探针复现再定修法；碰安全边界，按高风险审查（Opus 加 omp）。

合同：预计改 [`agent/permissions.md`](../../../../../docs/specs/agent/permissions.md)。

## 当前状态

2026-12-03 经 nbdev 新建，尚未开工。

## 下一步

1. 用真实探针复现缺口，再写计划。
