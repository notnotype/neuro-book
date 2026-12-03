---
schema: nbook.task/v2
taskId: t32-project-address-names
status: planned
updated: 2026-12-03
---

# Agent 看到的作品地址不用项目 id；中文目录的短名

## 目标与范围

开发者 2026-12-03 指出 projects://<短名>/ 常是一串 hash：工具结果把 project:// 展开成 projects://<项目 id>/…（开发状态会话里 96 次引用全是 UUID），中文目录名的短名一律是 project、project-2

现状（主会话 2026-12-03 查）：短名是目录名转小写、非 `[a-z0-9-]` 换成 `-`，中文目录名一律是 `project`、`project-2`（[`runtime/projects.md`](../../../../../docs/specs/runtime/projects.md) 输出 1）；`projects://` 的根列出时用短名（`files/backend/projects-scheme.ts`），但 `glob`、`read` 列 `project://` 时交回的是展开后的全局地址 `projects://<项目 id>/…`，开发状态会话里 96 次 `projects://` 引用全是 UUID；规划者逐条分类：出现在工具结果（含 eval 里的嵌套结果）与助手回复的链接里，工具参数里一次没用过 UUID（参数都写 `project://`）。害处是每个地址多约 38 个字符、回复给用户的是 UUID 链接（很可能点不开，待核）。

合同：预计改 [`agent/builtin-tools.md`](../../../../../docs/specs/agent/builtin-tools.md) 或 [`agent/resources.md`](../../../../../docs/specs/agent/resources.md)（工具结果里地址的写法）、[`runtime/projects.md`](../../../../../docs/specs/runtime/projects.md)（短名的生成）、[`workspace/resources.md`](../../../../../docs/specs/workspace/resources.md)。

## 当前状态

2026-12-03 经 nbdev 新建，现状已查；待写计划。

## 下一步

1. 写计划与待定问题（工具结果里本书写 `project://`、别的书写短名；中文目录的短名怎么生成；已登记项目的短名要不要改、怎么迁移），交开发者确认。
