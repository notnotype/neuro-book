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

2026-12-02 经 nbdev 新建。同日写出[计划](plan.md)第 1 稿，开头三项等开发者定：Agent 写数的初值要不要依据、只在初值读写、主创 Profile 缺省开 eval。

## 下一步

开发者定了三项后改计划、交一轮设计审查（后端，Sonnet），再从 S1 开工。
