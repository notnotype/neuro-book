---
schema: nbook.task/v2
taskId: t01-baseline
status: done
updated: 2026-12-17
---

# 量出现在的类型检查耗时与构成

## 目标与范围

量出现在的类型检查慢在哪，给 t02 与后面的提速改法一个有数字的起点。只量、不改配置与源码。

- 各包 `typecheck` 的耗时，分三类记：只跑 `tsc` 的包、带 `vue-tsc` 的包（`neuro-book` 一个包里就有一条 `tsc` 加两条 `vue-tsc`）、依赖 TypeScript 编程接口的脚本与架构测试（`plugin-sdk/pack.ts`、`nb-layout/scripts/api-*.ts`、`source-imports.ts` 等）。
- `bun run test:affected --typecheck` 在典型改动（改一个包、改一个被依赖多的包）下的总耗时，与 CI `check` 作业里类型检查占的时间；记下当时的负载（`/proc/loadavg`）。
- 每条命令在同一负载下各量三遍，取较低的一端；冷启动与增量（`tsBuildInfo`）分开记。

合同：行为合同不变（只量，不改产品）。

## 结果（2026-12-17，master ef947c6f4）

本 Task 建立之后，增量缓存（w00045 t04）与纯 TS 换 TypeScript 7（w00045 t07）已经合入，下面量的是合入之后的现状。

结论先行：

1. **CI 慢主要不在类型检查。** 两次有代码改动的 `check` 作业里，`test:affected --typecheck` 步合计 2868 秒与 2124 秒，类型检查占 379 秒与 255 秒（13% 与 12%），其余是测试，最长一项是 `neuro-book` 的 `test:bun`（905 秒与 660 秒）。
2. **类型检查里的大头是 `vue-tsc` 与 `neuro-book`。** 81 个程序全部退出码 0；冷启动 CPU 时间里 19 个 `vue-tsc` 程序占 75%，62 个纯 TS 程序占 25%；`neuro-book` 三个程序占 41%（CI 上同为 41%：154 秒与 106 秒）。
3. **同一份源码被反复检查。** 工作区包直接导出 `.ts` 与 `.vue` 源码，下游程序会连上游源码一起查：6549 个工作区源码文件合计装入 16753 次，平均 2.6 遍。`neuro-book` 内部 `tsconfig.web.json` 与 `tsconfig.browser-test.json` 重叠 2045 个（后者共 2715 个）。
4. **改上游包基本都要付 `neuro-book` 的账。** 例如只改 `nb-canon`，选包结果带上 `neuro-book`，CI 冷启动约 131 秒里它占 130 秒。

### 数字

本机 8 核 15 GB。量的时候别的会话一直在跑，负载 18 到 157，墙钟明显虚高，比较看 CPU 时间或 CI 数字。

| 现行配置 | 程序数 | 冷 CPU | 冷墙钟 | 无改动重跑 CPU | 无改动重跑墙钟 |
|---|---|---|---|---|---|
| `tsc-native`（TS 7.0.2） | 62 | 382 秒 | 140 秒 | 89 秒 | 42 秒 |
| `vue-tsc`（加载 TS 5.9.3） | 19 | 1153 秒 | 866 秒 | 278 秒 | 200 秒 |

| `neuro-book` 程序 | 冷 CPU | 冷墙钟 | 无改动重跑墙钟 | 峰值内存 |
|---|---|---|---|---|
| `tsconfig.json`（TS 7） | 75 秒 | 19 秒 | 2.5 秒 | 3.1 GB |
| `tsconfig.web.json` | 319 秒 | 213 秒 | 49 秒 | 4.1 GB |
| `tsconfig.browser-test.json` | 238 秒 | 189 秒 | 29 秒 | 4.1 GB |

典型改动下类型检查要付多少（按选包结果把逐包数字相加，没有端到端实跑）：

| 改动的包 | 选中包数 | CI 冷启动 | 本机冷 CPU | 本机有缓存 CPU |
|---|---|---|---|---|
| `nb-story` | 1 | 24 秒 | 106 秒 | 22 秒 |
| `nb-canon` | 2 | 131 秒 | 637 秒 | 110 秒 |
| `nb-runtime` | 11 | 179 秒 | 1014 秒 | 188 秒 |
| `nb-layout` | 14 | 253 秒 | 1240 秒 | 277 秒 |
| `nb-ui` | 19 | 278 秒 | 1390 秒 | 323 秒 |

`tsc` 之外的开销（负载下的墙钟）：`nb-layout` 的示例类型检查 38 秒，`nb-ui` 的 `nuxt prepare playground` 6 秒，`nb-layout` 的 `api:check` 25 秒；直接用 TS 编程接口的架构测试与边界测试每组 1 到 13 秒，不是瓶颈。`neuro-book` 的 `architecture.test.ts` 有一条用例在负载下超过 5 秒超时，放宽超时后 15 项全过。

本机另一项没有量化的观察：重任务锁只有 2 个槽，别的会话的长测试占着槽时，类型检查要排队，这次见到一个 `test:bun` 占槽超过 20 分钟。

### 试过的两项提速

- **合并 `web` 与 `browser-test`（不建议现在做）。** 临时合成一个程序跑一次：0 报错，`Instantiations` 从两程序合计 1655 万降到 944 万（少 43%），`Types` 少 40%，CPU 时间 557 秒到 429 秒（少 23%，受负载影响）；但峰值内存从 4.1 GB 升到 5.1 GB，产品网页代码也会看得到 Bun 的全局类型，现在由 `tsconfig.web.json` 挡住的误用会漏过。
- **增量缓存能跨 checkout 复用。** `cosmos` 的 `web` 程序冷启动 54 秒，无改动重跑 7.8 秒，把仓库源文件的 mtime 全改掉、内容不变后重跑 8.2 秒。CI 现在每次冷启动。

### 建议（按收益与风险排）

1. CI 把类型检查拆成与测试并行的独立作业：检查范围不变，整场少 4 到 6 分钟。
2. CI 缓存各包 `node_modules/.cache/tsbuildinfo`：按本机有缓存与冷启动之比（约 24%）推断，255 到 379 秒能降到约 60 到 90 秒，没有在 CI 上试过。风险是过期缓存带来漏报或假错，要留一个清缓存的办法。
3. 想让 CI 明显变快要动测试（分片或拆作业），不在本 Work 范围，建议另开。
4. 合并两个 `vue-tsc` 程序、project references 暂不做：前者见上，后者要各包产出声明文件，改动大。

### 证据与没做到的

- 脚本在 [scripts/](scripts/)：`measure.py` 逐程序量，`summarize.py` 汇总，`overlap.py` 算重叠，`merge_trial.py` 合并试跑，`ci_log.py` 拆 CI 日志。
- 原始数字在 [evidences/](evidences/)：`shard-*.jsonl`、`summary.txt`、`ci-steps.txt`、`ci-typecheck.txt`（CI run 49512890916 与 49494191514）、`affected-estimate.txt`、`overlap.txt`、`merge-trial.txt`、`touch-incremental.txt`、`ts-api-users.txt`、`extra-steps.txt`。
- 原定每条命令量三遍、取低值：实际只有 7 个代表性包量了两遍，其余一遍。
- “改一个文件后重跑”这次没量，数字见 w00045 t04 与 t07。
- 两次 CI 运行早于 `cosmos` 包，CI 数字里没有它。

## 当前状态

已量完，结果见上；记录与脚本在分支 `w00054-typecheck-speed`，未合入 master。

## 下一步

开发者决定做不做建议 1 与 2；做的话另建 Task。

## 历史：顺手量到的一次（2026-11-25，w00046 t23 的 worktree）

`packages/neuro-book` 的 `bun run typecheck`（tsc、vue-tsc 两个 web 配置）墙钟 7 分 18 秒，用户态 430 秒；当时机器负载约 10（别的会话在跑），所以只能当上界参考，t01 要在空闲时重量。

## 分段耗时与是否先做（2026-11-25）

主工作区、负载 24 到 30 时各量一次 `packages/neuro-book`：`tsc` 3884 个文件 103 秒，`vue-tsc -p tsconfig.web.json` 3169 个文件 122 秒，`vue-tsc -p tsconfig.browser-test.json` 3784 个文件 144 秒。TS7 只能加速 `tsc` 那段（约占 28%），vue-tsc 留在 6.0，这个包约省四分之一。三段各查一遍三千多个文件，重复检查与增量缓存可能比 TS7 收益大（推断，未量）。开发者同意先做新手引导，t01 以后开工时范围改为“去掉重复检查、增量缓存、TS7”三项一起量。
