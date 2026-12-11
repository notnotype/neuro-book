---
schema: nbook.task/v2
taskId: t05-author-docs-and-examples
status: planned
updated: 2026-12-11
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

- 2026-12-11 S4、S5 完成（t03、t04、t06 已合入），分支快进到 master 后提交：
  - `af81348ba`：模板的 `.github/workflows/release.yml`（推 `v*` 标签构建、打包并传到 Release，核对标签与版本）、`pack` 脚本、`.gitignore` 加 `release/`、模板 README 的安装；`create` 按路径每一段换名（`_github` → `.github`）；SDK README 的“发布”重写为打包、发到 GitHub、别的 git 服务、上架市场、兼容；插件规范第 2、3、5、8 条补齐。
  - 快速审查（Sonnet）[`evidences/impl-review-s4-s5.md`](evidences/impl-review-s4-s5.md) 14 条，无阻塞。修正 `26607da84`：R1 到 R10、R12、R13。R11（工作流不固定 Bun 版本）不改：锁文件格式稳定，固定版本要作者跟着升，收益小。R14 是核对说明。
  - 变更记录 `bdfd0936c`。
  - 验证见 [`evidences/pre-merge-verification-s4-s5.txt`](evidences/pre-merge-verification-s4-s5.txt)：SDK 测试 59 条、`test:affected` 的 bun 7005 条全过，vitest 两条负载偶发、单独重跑通过；e2e 3 条通过。

- 2026-12-11 开发者同意，合入 master（`1f2651ec4`）；合入后 `release:smoke` 通过，含 `bunx -p @notnotype/nb-plugin-sdk nbooke create` 的构建与类型检查（[`evidences/release-smoke-after-merge-s4-s5.txt`](evidences/release-smoke-after-merge-s4-s5.txt)）。

## 下一步

1. 发布工作流等公开示例仓库第一次发 Release 时在 GitHub 上真跑一次（同 Work 后续里的真实 GitHub 安装）。
