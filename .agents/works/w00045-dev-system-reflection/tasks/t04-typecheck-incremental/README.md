---
schema: nbook.task/v2
taskId: t04-typecheck-incremental
status: done
updated: 2026-12-07
---

# 类型检查开增量与并行

## 目标与范围

各包 typecheck 开 tsc 增量、多程序并行，按实测前后耗时决定；不改检查范围。

合同：行为合同未变（只改各包 typecheck 脚本与 `test:affected` 给根 `scripts/` 用的类型检查命令）。

来源：[t03](../t03-speed-and-token-reflection/README.md) 第 3 条，主线程前台类型检查一个月 6756 次、150 小时，没有一个包开增量。

## 结果

- 39 个包的 typecheck 脚本里每个 `tsc`、`vue-tsc --noEmit` 调用加 `--incremental --tsBuildInfoFile node_modules/.cache/tsbuildinfo/<程序名>.tsbuildinfo`（Git 已忽略）；`test:affected` 的根 `scripts` 类型检查同样。提交 03bae9e6c，合入 master 0b072b041。
- 实测（脚本在 [scripts/](scripts/)，输出在 [evidences/](evidences/)）：
  - neuro-book 三个程序的 CPU 时间：node 216 秒到 28 秒、web 332 秒到 52 秒、browser-test 248 秒到 57 秒（无改动重跑）；改一个 `.ts` 文件后 30、119、91 秒。
  - 全部包逐个跑：没有缓存时合计 1168 秒，有缓存时 329 秒（负载 6 到 8）。
  - 正确性：在 `.ts` 与 `.vue` 里埋类型错误，增量下三个程序都以退出码 2 报出、指向被改文件；恢复后回到 0。node 程序第一次“没报”是因为那个文件不在它的检查范围（`--listFilesOnly` 里没有），改在 `src/server` 后报出。
- 不做并行：每个程序约 2.5 GB 内存，本机 15 GB，三个并行有撑满内存的风险。
- 代价：没有缓存的第一次运行写 tsbuildinfo，略慢；CI 每次都是这种情况。
- 原有失败：llmlint 的 typecheck 在 worktree 里报 `diff-match-patch` 找不到，不加增量参数也一样，与本 Task 无关。

## 下一步

无。缓存疑似过期时删掉对应包的 `node_modules/.cache/tsbuildinfo/` 重跑。
