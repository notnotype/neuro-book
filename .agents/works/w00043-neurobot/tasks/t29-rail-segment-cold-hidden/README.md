---
schema: nbook.task/v2
taskId: t29-rail-segment-cold-hidden
status: done
updated: 2026-12-02
---

# 侧栏冷启动就收着时侧轨也有视图段

## 目标与范围

开发者 2026-12-02 报：重启应用后右栏默认收着时，侧轨上看不到 bot 与会话图标，要打开一次再收起才有。原因是 workbench.views 输出 21 规定冷开就隐藏、还没加载的实例不为视图段提前加载（侧轨提案原文，没有记录理由）。改成区域冷启动就隐藏时，区域当前显示的那个视图照样加载、借出视图段。

合同：[`workbench/views.md`](../../../../../docs/specs/workbench/views.md) 输出 21 的“借用”一条（改为 planned：区域冷开就隐藏或拖到零时，当前显示的分节照样加载、借出视图段）；侧轨提案追加 2026-12-02 的决策记录。

## 当前状态

2026-12-02 经 nbdev 新建。原因已查明：`plugins/workbench/web/views/view-instances.ts` 只在视图第一次有效可见时建实例，视图段（`VIEW_RAIL`）是加载之后才知道的，冷开隐藏的区域里的视图从不加载。Spec 与提案已改；小改动，不写计划，派 Opus coder（`.worktree/w00043-t29`），e2e 补在消息视图停右栏的用例里。

- 2026-12-02 第一段（Opus coder，`cf68c5a13`，[报告](evidences/report.txt)）：外壳把隐藏或拖到零的区域里当前容器唯一那一节的视图列为待命，不可见也加载、挂上（停放），`ViewContext.visible` 仍为 false，不算看到；新 e2e 在 `agent-messages-rail.e2e.ts`，改前失败、改后通过，3 个变异抓到。主会话定收窄：只为声明了视图段的视图提前加载（底部面板冷开隐藏时不再多加载“待处理”、后台任务），Spec 跟上（`541508b4a`：views 输出 3、21，layout 输出 12、17）。第二段（Sonnet coder，`e667c44d3`，[报告](evidences/fix-report.txt)）：`standbyViews` 按注册表的 `railOf` 判、不加载视图；还原 canon 与 workbench-views 的两条断言；修好 `agent-messages-rail` 里“窗口太窄不展开”读错存储的空过断言（变异证实）。主会话审了 diff，并入 master 后 typecheck、workbench 的 vitest 119 与 bun 625 条全过，合入 master（`b36fe707b`）。
- 已知原有失败（master 上同样）：`agent-messages-rail` 720、780，`canon-author` 688，`workbench-views` 1235（活动栏放不下时收进“更多”，280 高时样例丙的入口不在，没往下查）。没覆盖：区域因窗口太窄被收走（不是隐藏）时冷启动。

## 下一步

1. 已合入。2026-12-02 开发者重启应用确认：右栏收着时右轨上有 bot 与会话图标。
