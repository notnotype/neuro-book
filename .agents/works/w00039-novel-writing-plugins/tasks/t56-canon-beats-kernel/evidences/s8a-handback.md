# 第 8a 段交回与处理（2026-12-17）

Sonnet 编码子代理实现，提交 `77013c85c`（nb-canon：`changes` 新筛选、`presence` 收先后上的两点、视图楔子测试、差分生成器加读取位置讲述、`touchedBy` 按 id 排序）、`66f144036`（应用：服务读取、远程合同 3、Agent 工具、`dayOne` 设置项接到 `setTime`）。规模追加在 [scale.txt](scale.txt) 的“第 8a 段收尾”：打开默认 1728、`--fork` 2085、`--first-told` 1901 毫秒（预算 2000）；发布中位 231、248、464 毫秒（预算 100，仍超，并进发布性能 Task）。

- 第 1 片记下的应用红用例（evidences/s1-red.txt）后端部分清零；剩下的在 `web/` 与开发样例（8b）。
- 第 6 片的列表顺序：`touchedBy` 原按视图遍历顺序，改按 id 排；`changes` 按先后键、没先后的按 id。
- 变异 6 处全杀死。

## 偏差与去向

| 偏差 | 处理 |
|---|---|
| `impact.moved` 每项 `{change, from?, to}`（Spec 写的是 id 列表） | 改 Spec revisions“存下来的修订” |
| `changes` 读取项 `written`、`discarded?`、`causes[]` 的字段名 | 补进 project 输出 37 |
| 讲述读取的 `line`、`order`、`chapterMissing`、`class` 的字段名 | 补进 project 方法表 `tellings` 一行 |
| `invalid-telling` 的原因 `reading-telling-forbidden`、`reading-telling-changed` | 补进 model 术语表“读取位置的讲述” |
| Agent `writeChanges` 新建时收 `line`（Spec 原写“不收安放”）：不给就没法在子线上建第一拍 | 补进 agent-tools 输出 23c；记进待确认 |
| Agent `changes` 的 `range` 写变更 id、`causal` 没有提供方时 `bad-edit` | 与 Spec 一致 |
| `createRecord` 不给 `version` 时按 1 | 接受；登记的版本不是 1 时内核拒收并说明 |
| 删 `shared/causal.ts` 后，剧情插件 `workshop.ts` 值导入它，旧算法原样搬到 `plot/core/author/causal.ts` | 豁免范围，t58 改写或删除 |
| `canon.test.ts`“诊断经项目内接口登记”一句从 `complete === true` 放宽为“非剧情插件的诊断都算得出”：剧情插件的 `nbook.plot.fs.*` 诊断还读旧形状、算不出 | 记为 t58 要恢复的断言（写进 t58 的遗留） |
| “版本不同得 `version-changed`”用例里另断言合同版本是 3 | 接受 |
| `bun test src/server` 16 个失败都是开发样例的旧形状 | 8b |
| `--first-told` 形状里“待处理 2002 条、嫌疑 6105 条” | 规模脚本造的形状，第 8c 段收尾时再看一次来源 |

## 复跑结果

- nb-canon `bun test`：1177 过 0 败，退出 0；`bun run typecheck` 退出 0；差分 `CANON_DIFF_SEEDS=40` 43 过 0 败，退出 0。
- 应用 `bun test src/plugins/canon`：397 过、1 跳过、0 败，退出 0。
- 应用 `tsc-native --noEmit`：410 个错误（基线 447），豁免目录与 8b 要改的 `canon/web`、`server/dev` 之外没有。
