---
schema: nbook.task/v2
taskId: t02-ts7-trial
status: done
updated: 2026-12-17
---

# 在纯 TS 包上试 TypeScript 7.0：耗时与要改的 tsconfig

## 目标与范围

挑两三个只用 tsc 的包（例如 nb-runtime、nb-host），在 worktree 里用 7.0 的 tsc 与 6.0 各跑一遍类型检查，记下耗时、报错与要改的 tsconfig（baseUrl、types、rootDir、strict 默认值）；vue-tsc 与直接 import typescript 的脚本继续用 6.0（官方的 npm 别名并存做法），不动它们。依赖 t01 的基线数字。

合同：行为合同未变（只改类型检查用的编译器）。

## 结果（2026-12-17）

结论先行：**试点已经不需要，TypeScript 7.0 早已落地**（w00045 t07，2026-12-09：纯 TS 程序用 `tsc-native`，`.vue` 程序仍用 `vue-tsc`）。本次复核它的收益与兼容性，补上漏掉的一个包。

- **补丁**：`packages/nb-reader` 的纯 TS 程序还在用 `tsc`（该包与换编译器同一天建），改成 `tsc-native`。验证：埋一个类型错误，`bun run typecheck` 以退出码 1 报出，删掉后回到 0。可直接评审合入。
- **耗时**：7 个代表性包与 `neuro-book` 的 16 个纯 TS 程序，TS 6.0.3 对 TS 7.0.2，合计冷启动墙钟快 4.3 倍、CPU 快 1.8 倍；无改动重跑墙钟快 6.2 倍、CPU 快 2.8 倍。单个程序冷启动墙钟快 2.7 到 10 倍。TS 7 多线程，墙钟倍率高于 CPU 倍率；本机负载高，倍率只说明量级。
- **整体影响有限**：纯 TS 程序只占现行冷启动 CPU 时间的 25%，剩下的在 `vue-tsc`。
- **报错兼容性**：量到的程序两版都是 0 报错。故意写错的小工程里，显式 `strict` 的 10 条错误、不写 `strict`、不写 `types` 三组诊断逐行一致（`evidences/compat-probe.txt`）。差异只有两处：有错时退出码 TS 6 是 2、TS 7 是 1；写了 `baseUrl` 时错误号是 TS5101 与 TS5102，两版都拒绝。
- **tsconfig 不用再改**：`baseUrl` 已在 w00045 t07 去掉；`types` 缺省为空、`strict` 缺省开在 6.0 与 7.0 上表现相同。
- **峰值内存**：多数持平或更低，个别略高（`neuro-book` 的 node 程序 2.9 GB 到 3.1 GB）。

## 顺带发现：`vue-tsc` 用的是 TS 5.9.3

各包声明 `typescript: ^6.0.3`，但 `vue-tsc` 装在根 `node_modules`，解析到的是根 `devDependencies` 的 5.9.3。同一个包里可以同时有三个版本在查：`tsc-native` 7.0.2、`tsc` 6.0.3、`vue-tsc` 5.9.3。

让 `vue-tsc` 改用 6.0.3 跑 `neuro-book` 两个程序（[scripts/vue-tsc-ts6.cjs](scripts/vue-tsc-ts6.cjs)，不改依赖与 lockfile），都是 0 报错；耗时与 5.9.3 在这样的负载下分不出高下。对齐办法是把根 `typescript` 提到 `^6.0.3`，会动 lockfile 并波及 `nb-ui`、旧应用等直接用根版本的地方，本次没做，只改正了[包规范](../../../../../docs/standards/code/packages.md#typecheck-脚本)里的说法。

## 没做到的

- `vue-tsc` 最新版是 3.4.2（2026-12-16 查 npm），有没有支持 TS 7 没有试。
- TS 7 的 `--checkers` 等并行参数没有试。
- 兼容性只覆盖上面列的程序与探针；全部纯 TS 程序的 6 对 7 对照见 w00045 t07 的 `sweep-ts7.txt`。

## 当前状态

已完成；补丁与记录在分支 `w00054-typecheck-speed`，未合入 master。

## 下一步

评审合入 `nb-reader` 的一行补丁。`vue-tsc` 支持 TS 7 后再评估 `.vue` 程序。
