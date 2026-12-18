---
schema: nbook.task/v2
taskId: t56-canon-beats-kernel
status: done
updated: 2026-12-18
---

# nb-canon 第二版内核：先后键、确定度与已记账、讲述主序换算、插件记录、格式升级

## 目标与范围

按 [t55](../t55-plot-beats-spec/README.md) 改好的内核 Spec（canon 的 model、revisions、worldlines、time、project、components、agent-tools 里的 planned 条目）把 nb-canon 改成第二版：先后键、确定度与已记账、讲述主序换算、插件记录、世界线只继承切口之前、格式 3 与旧格式拒开。计划见 [plan.md](plan.md)。

执行位置：`.worktree/w00039-t56-plot-beats`，分支 `feat/w00039-t56-plot-beats`（与 t58 共用，t58 收口后一起合入，见待确认清单 2026-12-16 t56 行）。

## 当前状态

2026-12-16 计划写好并经 Sonnet 快速审查（15 条，处理见 [evidences/plan-review-handling.md](evidences/plan-review-handling.md)）；先后键改用 `fractional-indexing` 加局部重键。

各片交 Sonnet 编码子代理在 worktree 里做，主会话审 diff、复跑验证后提交记录（开发者 2026-12-16 同意）。第 1 片完成（分支到 `0bd0ded87`），见 [evidences/s1-handback.md](evidences/s1-handback.md)；第 2 片完成（到 `5a5e3fafc`），见 [evidences/s2-handback.md](evidences/s2-handback.md)；第 3 片完成（到 `c0ac2a9b4`），见 [evidences/s3-handback.md](evidences/s3-handback.md)；第 4 片完成（到 `7aee397b0`，跳过的用例清零），见 [evidences/s4-handback.md](evidences/s4-handback.md)；第 5 片完成（到 `5ccfe3124`），见 [evidences/s5-handback.md](evidences/s5-handback.md)；第 6 片完成（到 `e65ebce88`），见 [evidences/s6-handback.md](evidences/s6-handback.md)；第 7 片完成（到 `0cd9edf09`），见 [evidences/s7-handback.md](evidences/s7-handback.md)；第 8 片范围大，分三段派：8a 服务读取、远程合同 3、Agent 工具与前几片留下的读取项；8b 作者界面最小跟进与开发样例；8c 跑 e2e 清单并归类。第 8 片完成：8a 完成（到 `66f144036`），见 [evidences/s8a-handback.md](evidences/s8a-handback.md)；8b 完成（到 `b8da988be`），见 [evidences/s8b-handback.md](evidences/s8b-handback.md)；“一拍的章”与出场点的换算返工完成（到 `84d6d286c`，记在同一份交回里）；8c 跑完 11 个 e2e 文件，归类出 2 条分支引入的窄屏标记撑宽失败，修复提交 `9bbbe9431` 后于 2026-12-18 低负载复跑 `nb-canon`（1185 pass + typecheck 0）、`canon` 单测与 Vitest（397 + 416 pass）及 `canon-author canon-layouts` e2e（23 pass）全部通过，见 [evidences/s8c-handback.md](evidences/s8c-handback.md)。发布超 100 毫秒预算在 t56 前就有，t56 收口后另开 Task。

## 下一步

1. 已结项（分支 `feat/w00039-t56-plot-beats` HEAD `9bbbe9431` 交给 [t58](../t58-plot-beats-plugin/README.md) 接续实施，收口后统一安排合入）。
2. t56 收口后另开发布性能的 Task。
