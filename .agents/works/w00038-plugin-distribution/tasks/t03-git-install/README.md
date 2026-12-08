---
schema: nbook.task/v2
taskId: t03-git-install
status: planned
updated: 2026-12-08
---

# 插件打包与 git、GitHub 安装与更新

## 目标与范围

nbooke pack 打插件包；登记表记安装来源；从 GitHub Release 与其它 git 服务安装、检查与一键更新

合同：新建 `docs/specs/runtime/plugin-sources.md`，改 `plugin-install`、`plugin-manifest`、`cli`、`state-migrations`；见 [plan.md](plan.md) 第 4 节。

## 当前状态

执行位置：`.worktree/w00038-t03-plugin-sources`，分支 `feat/w00038-t03-plugin-sources`。

- 2026-12-08 计划定稿，随后按设计审查（42 条）、独立设计与实测修订（见 plan.md 第 1 节“审查后的修订”）：
  - GitHub 改读 Atom 加固定文件名的包说明，不走 REST API；
  - 插件包改为 zip；
  - 封禁不进登记表。
- Spec `runtime/plugin-sources.md`、`runtime/plugin-marketplace.md` 已写成 planned。
- 切片 1“插件包”完成（`5970c1718`，主会话补 `d97d1e3799`：id 校验复用 `isPluginId`）。平台档案加了 `packageSchema`、`packageInfoFile`、`packageExtension`。
- 切片 2“登记表 v2 与迁移”完成，已合并（`b3f94347c`）：
  - 迁移 id 是 `0002-plugin-registry-origin`：runner 的 id 规则不许后缀里有数字。
  - 主会话补了 `e636ec849`：迁移跳过的 v1 登记表，命令行报 `registry-failed`。
  - 合并后受影响的测试 276 条全过，类型检查通过。
- 在做：
  - 切片 3（解包与本地插件包），在本 worktree；
  - 切片 4 的纯模块（来源写法、选版本、下载、GitHub、设置项），在 `.worktree/w00038-t03-remote-sources`。

## 下一步

切片 3 与切片 4 的纯模块交回后：
1. 合并；
2. 接线 `stage` 与命令行；
3. 派 e2e 子代理写 `plugin-sources.e2e.ts` 的第一段；
4. 然后做切片 5、6，以及切片 7 的设计评审。
