---
schema: nbook.task/v2
taskId: t05-author-docs-and-examples
status: planned
updated: 2026-12-08
---

# 插件规范、作者文档与示例

## 目标与范围

完善插件规范与作者文档、开发流程；仓库与 npm 包命名约定 nbook-<名字>；示例插件按约定更新

合同：改 `runtime/plugin-api` 的作者工具、`runtime/cli` 的 `restart`、`runtime/server-host` 的认领附加请求、`agent/resources` 输出 8；见 [plan.md](plan.md) 第 4 节。

## 当前状态

执行位置：`.worktree/w00038-t05-plugin-authoring`，分支 `feat/w00038-t05-plugin-authoring`。

- 2026-12-08 计划定稿（第 0 节开发者答复“都按推荐走”）。
- S1（`fa3ed0838`）、S2（`c48ea2fc5`）完成，主会话审过 diff：
  - 平台档案新增 `repositoryPrefix`：插件平台目录里不许写应用名，前缀只能经档案传给构建预设与 `create`。
  - 插件规范 `plugin-sdk/GUIDELINES.md` 里依赖 t03 的第 2、3、5 条先占位。
  - `plugin-authoring.e2e.ts` 改动前、S1 后、S2 后各跑一次，都是 1 passed。
- S3 在做：`nbooke dev` 与 `nbook restart`。模板的 `dev` 脚本已写成 `nbooke dev`，所以 S1、S2 不能先于 S3 单独合入。

## 下一步

S3 交回后审查（快速审查：动了认领套接字与跨进程），再合入；S4 等 t03 合入，S5 等 t04 合入。
