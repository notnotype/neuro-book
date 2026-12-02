---
schema: nbook.task/v2
taskId: t29-rail-segment-cold-hidden
status: planned
updated: 2026-12-02
---

# 侧栏冷启动就收着时侧轨也有视图段

## 目标与范围

开发者 2026-12-02 报：重启应用后右栏默认收着时，侧轨上看不到 bot 与会话图标，要打开一次再收起才有。原因是 workbench.views 输出 21 规定冷开就隐藏、还没加载的实例不为视图段提前加载（侧轨提案原文，没有记录理由）。改成区域冷启动就隐藏时，区域当前显示的那个视图照样加载、借出视图段。

合同：[`workbench/views.md`](../../../../../docs/specs/workbench/views.md) 输出 21 的“借用”一条（改为 planned：区域冷开就隐藏或拖到零时，当前显示的分节照样加载、借出视图段）；侧轨提案追加 2026-12-02 的决策记录。

## 当前状态

2026-12-02 经 nbdev 新建。原因已查明：`plugins/workbench/web/views/view-instances.ts` 只在视图第一次有效可见时建实例，视图段（`VIEW_RAIL`）是加载之后才知道的，冷开隐藏的区域里的视图从不加载。Spec 与提案已改；小改动，不写计划，派 Opus coder（`.worktree/w00043-t29`），e2e 补在消息视图停右栏的用例里。

## 下一步

1. coder 交回后自己跑验证、看真实页面（开发服务上收着右栏重启），合入。
