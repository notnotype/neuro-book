---
schema: nbook.task/v2
taskId: t53-canon-eval-object
status: planned
updated: 2026-12-02
---

# Agent 用 eval 编辑设定条目

## 目标与范围

canon 给 eval 登记全局对象 canon：按批读、查结构、一次一条修订地改设定（不碰剧情）；现有四个工具兜底；评测台上对照两种方式

合同：[`canon/agent-tools.md`](../../../../../docs/specs/canon/agent-tools.md) 加对象 `canon`；[`canon/project.md`](../../../../../docs/specs/canon/project.md) 加读方法 `entries`；视开发者的决定改 [`canon/revisions.md`](../../../../../docs/specs/canon/revisions.md) 输出 3 与 [`agent/builtin-profiles.md`](../../../../../docs/specs/agent/builtin-profiles.md) 输出 18。计划：[plan.md](plan.md)。

## 当前状态

2026-12-02 经 nbdev 新建。同日写出[计划](plan.md)第 1 稿；开发者定了开头三项（Agent 能给数写初值；位置与写回同作者；主创缺省开 eval），改成第 2 稿。设计审查（Sonnet，19 条：重要 10、建议 9，[`evidences/design-review-sonnet.txt`](evidences/design-review-sonnet.txt)）全部成立，按它改成第 3 稿（处理表在计划末尾）。要告知开发者的三处：主创本来就缺省带 eval（决定 3 不用改代码）；“Agent 能写初值”改用内核现有的做法，自动补“作者给的”依据，不在校验里开例外；改设定写回带原文依据的那一笔时被拒是原有缺陷（作者也会撞上），一并修。四个工具按能力必须留着（对象不做剧情里的变化），对照实验改成量好处、调说明。

## 下一步

从 S1 开工（补刻画用例后拆共用核心，行为不变）。
