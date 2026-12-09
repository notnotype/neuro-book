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
- 切片 1“插件包”完成（`5970c1718`，主会话补 `d97d1b0e8`：id 校验复用 `isPluginId`）。平台档案加了 `packageSchema`、`packageInfoFile`、`packageExtension`。
- 切片 2“登记表 v2 与迁移”完成，已合并（`b3f94347c`）：
  - 迁移 id 是 `0002-plugin-registry-origin`：runner 的 id 规则不许后缀里有数字。
  - 主会话补了 `e636ec849`：迁移跳过的 v1 登记表，命令行报 `registry-failed`。
  - 合并后受影响的测试 276 条全过，类型检查通过。
- 切片 3（`cfcd801f2`）：解包与本地插件包。主会话做了变异检查：关掉路径检查有 4 条用例失败，关掉“包里写的大小说谎”的检查，压缩炸弹那条失败。
- 切片 4：
  - 纯模块 `94ee2e36e`；
  - 接线 `0fc1984f9`：`stage`、远程合同 8、命令行从 GitHub 安装。
- 切片 5：
  - git 模块 `11de78875`，5 项变异检查都被测试抓到；
  - 接线 `bf51a7d67`。
- 切片 6（`ab773fe64`）：检查更新、固定与一键更新，6 项变异检查都被测试拦下。
- e2e 第一段（`635c9efa7`，主会话修正 `2d3ad1e00`）：
  - 命令行从假 GitHub 安装的两条通过；
  - 插件页那条标 fixme，等切片 7。
  - 修正的原因：辅助函数用 `spawnSync` 卡住了同进程里的假服务。
- 合并后受影响的单测 446 到 503 条，各次都全部通过；类型检查与治理检查通过。
- 切片 7（插件页）的设计评审完成：第 2 轮两栏版定稿（决定 4）。
- 切片 7 实现完成（`4995a9b69` 到 `342084956`，分支上 HEAD `3c9f42c67`）：
  - 开工前把两栏版的 `data-*` 约定写进 plan.md 第 8 节，编码与 e2e 两个子代理并行照它写；
  - 编码子代理并了一次 master（`020f54a39`，为了 nb-ui 的 `ModalDialog` 改名），冲突取舍主会话核过；
  - 前端审查 15 条（0 阻塞、6 应改、9 建议），修正在 `0c4ea3e5b`；不修的：页面级失败说明会推下右栏（旧版就这样，记进组件说明的已知限制）、底部提示行固定高度、上传期间的取消入口、进行中的检查碰上固定变化；
  - 按审查补的合同：预览加 `previousRepository`，确认框与命令行写出原地址与新地址；固定或取消固定后的下一次手动检查不受间隔限制（Spec 输出 17）；
  - 验证：类型检查通过；`src/cli`、`src/plugins/plugins`、`src/plugin-platform` 446 条全过；dom 测试 70 条；e2e 的 plugin-sources、plugins、plugin-code、plugin-authoring、app-package 全过（plugin-code 的“开发会话里同样装载”一起跑时超时一次，单独重跑通过，是冷启动 Vite 怕负载）。
- 切片 1 到 6 的后端交 omp 审查（开发者定：后端不再派 Opus，只用 omp）：剩下 6 条全部成立，已修（`79c95cd07`），t04 分支已变基到它上面。记录见 [`evidences/impl-review-omp.txt`](evidences/impl-review-omp.txt)。

## 插件页设计评审的决定

评审板见 [`artifacts/review/index.html`](artifacts/review/index.html)。

第 1 轮，开发者 2026-12-08 答复：
1. 两个页签与确认框的版式（r1-direction）：不同意。原话是“感觉有点丑。能不能和 Profile、模型设置一样做成左右两栏的？”第 2 轮改成左右两栏。
2. 一行有两种状态时（r1-row-badges）：一枚主徽标，其余写进第二行。顺序是待生效、封禁、问题、可更新、已固定、检查失败、只有不兼容的新版本。
3. “全部更新”停在要确认的插件（r1-update-all）：点“升级”后接着做剩下的；点“取消”就停止，剩下的不动。

第 2 轮，开发者 2026-12-09 答复：
4. 按两栏这一版定稿插件页（r2-direction）：同意，没有附言。原型在 Lab 草稿区 `drafts/w00038-t03/` 的 `PluginsTwoPane*`，切片 7 与 t04 切片 5 照它实现。

- 2026-12-09 晋升前逐条核对（Opus，报告在本地 `reports/promotion-check.md`）：plugin-sources 等 54 条。
  - Spec 字面不一致 8 条，已改：`9bbab47fa`、`16ac8282e`；
  - state-migrations 补迁移 0002、plugin-manifest 补 `repository`：`f7070f765`；
  - 缺的 3 处测试补在 t04 分支 `0cc1c50a4`；
  - Smoke 里真实 GitHub 与镜像的手动安装还没做，要等 t05 发 Release。
- t04 分支并了 master（176 个提交，无冲突），合入前验证在跑。

- 2026-12-09 开发者同意，t04 分支（含 t03）合入 master（`5db516795`）。
  - 合入后验证：类型检查通过；插件平台、插件管理、命令行、状态迁移与架构测试 679 条全过；
  - `release:smoke` 全过，含 `nbook plugin install` 后重启、`nbooke create`；
  - Spec 晋升：plugin-sources、plugin-marketplace 改为 implemented，cli 的输出 16、17 等去掉 planned，state-migrations 补 0002 的证据（`960768663`）；
  - worktree 与分支已清理。

## 下一步

完成。遗留见 Work README 的“后续”。
