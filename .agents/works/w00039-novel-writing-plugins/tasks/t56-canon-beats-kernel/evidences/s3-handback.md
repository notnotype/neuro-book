# 第 3 片交回与处理（2026-12-16）

Sonnet 编码子代理实现，提交 `c0ac2a9b4`（一个）。规模追加在 [scale.txt](scale.txt) 的“第 3 片收尾”。

变异：去掉自动记账的“写入前已定且有正文讲述就跳过”、`groupProblems` 的确定度核对改成直接返回、去掉“写入前是否已定”半个条件，三个都有用例失败。

## 主会话核对

- 缺省记账：子代理只在写入种类 `opening`、`bookkeeping` 时置上；就地改、记一笔、一次改几处都经 `entry-edits.ts` 的 `storyChange`，那里直接写 `booked: true`，与 revisions 输出 29 第一条一致。
- 子代理做对照时用过 `git stash`，事后 stash 栈只剩别的会话的一条，没有残留。

## 偏差与去向

| 偏差 | 处理 |
|---|---|
| 补偿失败的细项带 `blockedBy` | Spec 已有（revisions 输出 16 补偿守住的规则、场景 13） |
| `order-taken` 带 `detail.holders`、重新打开被挡的 `invalid-transition` 带 `detail.changes`、补偿的 `causal-inverted` 详情只有边 | 接受，诊断详情 |
| `changes` 读取项带 `written`、`discarded`、`causes`（受限视图不带 `discarded`） | 第 8 片对远程合同时写进 Spec（已补进 s8 计划） |
| `invalid-candidates` 也管 `chosen` 出现在待定、放弃的决策上或没有 `groups`；新建待定决策带 `chosen` 报 `invalid-transition` | 接受 |
| 自动记账只看讲述来源是正文，不看能不能定位 | 与 revisions 输出 29 第二条一致（“有来源是正文的讲述”） |
| “待定决策的拍不在同一条线上”有实现没测试 | 第 6 片（已补进 s6 计划） |
| `--first-told` 下重键每次带出的旁人从中位 2 升到 14：脚本每 50 章写三拍不给 `at` 的设想，也排进同一空隙 | 接受，记账不改键 |

## 复跑结果

- nb-canon `bun test`：1091 过、21 跳过、0 败，退出 0；`bun run typecheck` 退出 0。
- 差分测试 `CANON_DIFF_SEEDS=40`：43 过 0 败，退出 0；canon 后端与两进程测试 18 过 0 败，退出 0。
