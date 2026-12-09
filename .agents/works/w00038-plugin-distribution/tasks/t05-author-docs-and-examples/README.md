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
- S3 完成：
  - 提交：`7b56e6ad5`（`nbook restart`）、`210934127`（`nbooke dev`）。
  - 快速审查（Sonnet）[`evidences/impl-review-s3-r1.txt`](evidences/impl-review-s3-r1.txt) 有 11 条，没有阻塞项。修正提交 `f794b5d5f`，修了 1 到 6、8、11；以下几条不改：
    - 7：竞态窗口很小，最坏多等 60 秒；
    - 9：只在内部误用时发生；
    - 10：原有的套接字权限窗口。
  - 实现中补进 Spec 的行为：开发实例不查工作；正在停止的实例报 `instance-busy`；还没装配好时 `not-ready`。
- 合入前验证见 [`evidences/pre-merge-verification.txt`](evidences/pre-merge-verification.txt)：`app-package` 与 `plugin-authoring` 两个 e2e 共 3 条通过。

- 开发者 2026-12-08 同意，S1 到 S3 合入 master（`eaa346bc8`）。逐句核对后晋升（`76c1dd77b`）：
  - cli 的 `restart`（输出 15、场景 11、失败码）；
  - server-host 重启请求第 5 条；
  - resources 输出 8。
  - 没有测试、仍标 planned 的三处：启动中的实例等它就绪、版本不同或没有应答时报的码、`restart-timeout`。
  - plugin-api 整份仍是 planned，作者工具里的几句随整份晋升。
- 合入后 `release:smoke` 通过（[`evidences/release-smoke-after-merge.txt`](evidences/release-smoke-after-merge.txt)），其中包括 `bunx -p @notnotype/nb-plugin-sdk nbooke create` 的构建与类型检查。

## 下一步

S4（发布到 GitHub：模板的发布工作流、插件规范第 2、3、5 条、README 的“发布”）等 t03 合入；S5（上架市场）等 t04 合入。
