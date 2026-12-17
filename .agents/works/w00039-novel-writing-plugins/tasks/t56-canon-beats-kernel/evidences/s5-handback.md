# 第 5 片交回与处理（2026-12-16）

Sonnet 编码子代理实现，提交 `ea28090b6`（视图回归）、`115df4078`（nb-canon 插件记录）、`93aa0dac7`（应用侧 `canon.records` 贡献点与 `records` 方法）、`5ccfe3124`（变异补的依赖用例）。规模追加在 [scale.txt](scale.txt) 的“第 5 片收尾”：插件记录 1000 条，发布与打开没有可见增加。

- 视图回归：`positionWithin` 先按先后比，两边都是章位置时再按章序与边比；`tests/views.test.ts` 加空书的两条；应用 `canon.test.ts` 的 view-denied 转绿。
- 变异：去掉章序比较、去掉 `record-deleted` 分支、去掉记录载荷引用都有用例失败；去掉 `mergedInto` 的引用位置第一次存活，补了“合并与载荷里的引用也算依赖”后失败。

## 偏差与去向

| 偏差 | 处理 |
|---|---|
| `inputChanged` 新增 `what: "records"` | 补进 project 输出 34 |
| 带视图令牌调 `records` 拒绝 | 补进 project 输出 35 |
| 改记录种类拒收 `record-invalid` | 补进 revisions 输出 32 |
| `mergedInto` 不合拒收 `record-invalid`，同时算引用位置（只用于依赖与临时 id 替换，不再报 `ref-invalid`） | 与 revisions 输出 32 一致 |
| 记录 id 前缀 `p`、类型名 `PluginRecord`、`resolveRecord` 导出 | 实现细节，接受；Spec 也没写别的对象的前缀 |
| `records` 读取项与记录的 `object` 带 `diagnostic` | 与 model 输出 47“读取照常给出载荷并带诊断”一致 |
| 远程合同版本没升 | 第 8 片 |

## 复跑结果

- nb-canon `bun test`：1139 过 0 败，退出 0；`bun run typecheck` 退出 0；差分 `CANON_DIFF_SEEDS=40` 43 过 0 败，退出 0。
- 应用 canon 的 backend、testing、两进程、文案、插件平台登记与架构测试：38 过 0 败，退出 0。
- 应用 `canon.test.ts`：26 过 4 败（就地改与记一笔的链路、自定义历法、`textChanged`、标注种类登记，都是旧形状 `at`，第 8 片），view-denied 已转绿。
