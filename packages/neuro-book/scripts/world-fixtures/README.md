# 旧格式世界：样本与随机比对

给转换命令 `nbook migrate`（作品迁移 0001，[`canon.conversion`](../../../../docs/specs/canon/conversion.md)）准备旧世界。两个脚本都从标签 `v0.20.1` 取出旧代码，在系统临时目录里真的跑旧的世界宿主，结束后自己清掉。本地没有这个标签时先 `git fetch --tags`。

下面的命令在 `packages/neuro-book` 里运行。

## 固定样本

测试用的十部作品，生成后提交进 `src/server/project-migrations/convert-world/testing/fixtures/`。

```bash
bun scripts/world-fixtures/make.ts                      # 全部样本
bun scripts/world-fixtures/make.ts --only rework        # 只生成一部，别的不动
bun scripts/world-fixtures/make.ts --scale <输出目录>    # 规模样本：200 章、5000 条变更，不进仓库
```

要加一种旧写法时，在 `driver.v0.20.1.txt` 里加一部作品或往已有的里加。

## 随机比对

按种子随机写出旧世界，逐部转换，再和旧版的读数比。不是测试，`bun test` 不会跑它；改了 `src/server/project-migrations/convert-world/` 的换算以后手动跑。

```bash
bun scripts/world-fixtures/random.ts                        # 种子 0 到 19
bun scripts/world-fixtures/random.ts --from 1000 --count 400
```

- 查什么写在 `random.ts` 的文件头。全对以 0 退出；有不对的逐条写出种子与原因，以 1 退出。
- 同一个种子总是写出同样的内容，重跑一个种子用 `--from <种子> --count 1`。在 `random-driver.v0.20.1.txt` 里增减一次取随机数，所有种子的内容都会变。
- 以前出过错、后来修好的种子：66、109、128（不按先后写成的计划，整本转不过去）；67、83（与前面某章同时的拍，读数丢了）；14、16、19、36（挪到全书最后的拍，哪一章都算不进来）；97（支线上多算进来的拆分计划，报告没有列）；29、71、85（撤销一拍以后，同时组里另一拍的设定变化从最后一章消失）。后三个要有第 5 项逐条撤销才看得出来；698（回溯带过去的值晚起算，报告没有列）；920（写成与待定的拍同时的，撤销别的拍后从最后一章消失）；1478（分叉排在自己的切口以前，支线上换了起算的章，报告没有列；固定样本里没有这种写法，只有这里守着）。
- 只有一个进程，逐部进行。每一拍都在两版里各撤销一次，所以一部要一两秒。
