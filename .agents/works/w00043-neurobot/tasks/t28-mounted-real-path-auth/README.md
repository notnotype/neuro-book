---
schema: nbook.task/v2
taskId: t28-mounted-real-path-auth
status: done
updated: 2026-12-02
---

# 挂载方案按真实落点重新授权

## 目标与范围

t09 的两轮设计审查（[t09 证据](../t09-bot-memory/evidences/)：`design-review-opus.txt` 第 1 条、`design-review-omp.txt` 第 3 条、`design-review-r2-omp.txt` 第 2 条）查出 `nbook.files` 挂载方案的授权缺口：方案的 `authorize` 按地址里的路径判一次，修改已有文件时再按真实路径判一次；但写一个还不存在的文件、建父目录、整批移动时，目标的真实位置在预检之后才定（或被同批前一项改变），没有再授权。目录里有一个指回上层的链接时，写 `memory/链接/新文件` 会落到授权范围之外（实测能写到 bot 目录根下）。

影响所有可写的挂载方案（`session://`、Profile、临时目录，以及 t09 要加的 `bots://`），是 w00058 已有代码的缺口，不是 t09 引入的。开发者 2026-12-01 定另建本 Task 修，t09 等它合入。

要做：每次选定真实落点之后、建父目录或提交目录项之前，按真实位置调用同一个授权；重新解析就重新授权。覆盖单个写、`create`、`commit(createParents)` 遇 `EEXIST` 后采用的目录、整批 `transfer` 里前项改变后项目标父路径。测试用真实链接，对每个可写方案做回归。

合同：[`workspace/resources.md`](../../../../../docs/specs/workspace/resources.md) 的挂载方案授权（t09 第二稿已加一句与验收 24，按本 Task 的实际做法核对）；`packages/neuro-book/src/plugins/files/backend/mounted.ts`、`batch.ts`、`commit.ts`、`staging.ts`。

依赖：无。t09 依赖本 Task。

## 当前状态

2026-12-01 经 nbdev 新建，尚未开工。

- 2026-12-01 计划第 1 稿（Opus 起草，[plan.md](plan.md)）：三种情形在 master `090e5d60c` 上用真实 `nbook.files`、真实 `sessions://` 与真实链接复现（[探针说明](evidences/probe-readme.txt)）：写不存在的文件、`createParents` 遇 `EEXIST`、整批移动与复制，都只按字面路径授权一次，文件落在会话目录根或 bot 根。方案：`rooted.ts` 加同步的 `Admit`，在定下落点后、每次 `mkdir` 前、锁内重新解析目标时按真实路径判；批量里执行时被拒的项单独失败；并发替换写明不防。Spec 改动见 [evidences/spec-changes.txt](evidences/spec-changes.txt)。
- 2026-12-01 开发者同意计划要点（开工）。计划审查 Opus 7 条（重要 1），[处理](evidences/plan-review-opus-disposition.txt)：S0 的 Spec 已落 master（`a65c75b51`：第 136 行按落点判、第 159 行分开入口预检与执行时被拒、第 232 行已知限制、验收 25）；其余落进实施。S1、S2 派 Opus coder 在 `.worktree/w00043-t28`（分支 `w00043-t28/real-path-auth`）。omp `@review` 计划审查还在后台。

- 2026-12-01 S1、S2 交回（分支 `53620894c`、`82b72286c`，7 个文件 +377/−36）：写入的落点、建每层上级目录前、锁内重新解析的批量目标与源都按真实位置判；omp 计划审查前三条并进实现（搬运源要重判、随建目录先经借用的根解析、新建文件也过结构性保护）。变异 10 个、存活 1 个（复制源的再判，同批复制改不了后项的源）。整包回归的失败经单独重跑与 master 对照，都是负载超时或 master 原有。Spec 第 136 行补源重判、新增目录项的结构性保护、根被换时重开，新增验收 26。

- 2026-12-01 实现审查：Opus 6 条（全是建议），[处理](evidences/impl-review-opus-disposition.md)，修正在 `5fde29155`（建出声明的子目录本身不算占名、改名执行时按 `rename` 判、删掉复制源的再判、结构性拒绝的说明与授权拒绝同格式）；Spec 跟进（`d9302dcd6`、`f741ec492`）。omp `@review` 上游反复断流、跑满被截停，有效 1 条与 Opus 第 2 条相同。
- 2026-12-02 收口：并入 master，typecheck、files 与 `agent/resources.test.ts`、架构测试 351 条全过，docs 通过；已合入 master（`fdf6eb98f`）。按计划不跑 e2e（只改服务端执行层，浏览器合同与结果码不变）。
- 2026-12-02 开发者批准晋升 `implemented`；逐句核对已派出（报告在 `/tmp/w00043-promo/`），按报告改 Spec 后补证据。
- 2026-12-02 Spec 晋升 `implemented`（逐句核对见 `evidences/promotion-check*.txt`；补测两组见 [A 组](../t09-bot-memory/evidences/promotion-tests-a.txt) 与 [B 组](../t09-bot-memory/evidences/promotion-tests-b.txt)，合入 master `958ec3d1b`、`5c0751b0b`，没查出产品缺陷）。提交 `abba7e1c8`；验收 24 与写新文件按真实落点授权的句子一并归 t28 晋升。

## 下一步

无。
