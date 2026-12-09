---
schema: nbook.task/v2
taskId: t07-typescript-native-compiler
status: done
updated: 2026-12-09
---

# 类型检查换 TypeScript 7 原生编译器

## 目标与范围

纯 TS 的类型检查程序改用 TypeScript 7（Go 写的原生编译器），按实测决定换不换；含 `.vue` 的程序与构建不动。

合同：行为合同未变（只改类型检查用的编译器；nb-runtime 的 `provideRemote` 只改类型参数的推导来源，运行期不变）。

来源：[t03](../t03-speed-and-token-reflection/reflection.md#3-类型检查是最大的时间开销) 第 3 条“对纯 TS 的包再试原生编译器”，t04 只做了增量；开发者 2026-12-09：“现在开 Task，在 t06 基线里注明”。

## 结果

- 合入 master（合并提交见 `git log --grep "w00045 t07"`）。约定写进 [包规范的“typecheck 脚本”](../../../../../docs/standards/code/packages.md#typecheck-脚本)。
- 装法：TS 7 单独装在 `scripts/typescript-native` workspace，命令 `tsc-native`（根 `devDependencies` 引它，命令链接进根 `node_modules/.bin`）。包名 `typescript` 仍是 TS 6，原因：
  - vue-tsc 3.4.1 接不上 TS 7.0.2（启动即报 `./lib/tsc` 没导出）；它认得把 `typescript` 别名成 `@typescript/typescript6` 的写法，但那样 `tsc` 命令要另找来源。
  - 架构测试、nb-workflow 的运行时代码、nb-layout 的接口报告等十几处 `import "typescript"` 要 TS 6 的编程接口，TS 7 没有。
  - TS 7 的命令名也是 `tsc`：别名成另一个包名装在同一处时，`.bin/tsc` 指向谁取决于 `package.json` 里的键顺序（实测换个顺序就变），nb-ui 等不自带 typescript 的包会悄悄换成 TS 7。
- 改动：53 处 `tsc --noEmit` 换成 `tsc-native`；`test-affected` 的根 scripts 类型检查同样。
- TS 7 多报的错与修法：
  - `baseUrl` 已删除（file-snapshot-cache、owned-process、根 `scripts/tsconfig.json`；llmlint 随 t08 删掉），`paths` 写成以 `./` 开头。`scripts/tsconfig.json` 顺手删掉 t05 已删的两个入口。
  - neuro-book 的文件插件：project 入口把 project 合同与按 user 合同写类型的实现配在一起，两份合同只差 `provider`。TS 7 从实现的返回类型推出 user 合同、报 `provider` 不符（7.0.2、7.1.1-rc、7.2 每日构建都报）。改 nb-runtime 的 `provideRemote`：实现参数加 `NoInfer`，合同只从合同参数推导。探针确认 TS 6 与 TS 7 都放过共用实现，都报方法写错与缺方法（`evidences/` 外的临时文件，已删）。
- 实测（脚本在 [scripts/](scripts/)，输出在 [evidences/](evidences/)）：
  - 单个程序 TS 6 增量对 TS 7 增量的 CPU 时间（`measure-1.txt`）：neuro-book 的 node 程序冷启动 106 到 57 秒、无改动重跑 19 到 8 秒、改一个文件后 16 到 8 秒；墙钟 83 到 16 秒、17 到 2 秒。其余纯 TS 程序快 3 到 7 倍，峰值内存持平或更低。
  - 全部包逐个 `bun run typecheck`（`run-all-typecheck-1.txt`，与 t04 同一脚本，同一批包）：没有缓存 1152 到 536 秒，有缓存 322 到 122 秒。负载 3 到 5，t04 当时 6 到 8，降幅里有一部分是负载。剩下的大头是 neuro-book 的两个 vue-tsc 程序。
  - 全部纯 TS 程序 TS 7 对照（`sweep-ts7.txt`）：修完后与 TS 6 结果一致。
  - 正确性：在 nb-host 与 neuro-book 埋类型错误，经 `bun run typecheck` 以退出码 1 报出、指向被改文件；恢复后回到 0。TS 7 有错时退出码是 1（TS 6 是 2），仓库里没有按 2 判断的地方。
- 顺带：治理检查原来把 `packages/` 下没有 `package.json` 的目录也当包、报读不到；删包后各 checkout 留着被忽略的 `node_modules`，会让它失败。改成跳过，补用例并变异确认（提交 d411266dc，随本 Task 合入）。

## 当前状态

已完成。

## 下一步

无。vue-tsc 支持 TS 7 后（Vue 语言工具计划在 TS 7.1 的编程接口上移植），`.vue` 程序也可以换，那时 `tsc-native` 这一层可以去掉。别的 worktree 变基到这次合入之后要先 `bun install`，否则没有 `tsc-native` 命令。
