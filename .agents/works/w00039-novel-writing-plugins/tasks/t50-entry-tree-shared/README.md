---
schema: nbook.task/v2
taskId: t50-entry-tree-shared
status: active
updated: 2026-12-01
---

# 设定树：滚动、与资源管理器共用树组件、拖动排序

## 目标与范围

修好设定树不能滚；把资源管理器树的通用部分抽成 nb-ui 共用树组件，资源管理器与设定树都用它；设定树支持拖动排序、换上级与分组

来源：开发者 2026-12-01 的反馈（设定树不能滚；能不能复用资源管理器的树，拖动排序这类逻辑不维护两份），同日选“抽共用树组件”。

合同：[`canon/author-ui.md`](../../../../../docs/specs/canon/author-ui.md) 输出 2、3、5；共用树组件与拖动另写进 Spec（待计划）。

## 决定

1. 共用树组件放新包 `nb-tree`（核心纯 TS，Vue 层依赖 nb-ui 与 nb-layout），不改“nb-ui 不依赖 nb-layout”的规则（开发者 2026-12-01）。
2. 计划见 [`plan.md`](plan.md)；设定树换成资源管理器的行外观、“落在哪就放到哪”的拖动规则随计划一起交开发者看过要点（2026-12-01）。

## 当前状态

- 滚动已修好并合入 master（`37b02c8c6`）：设定视图声明 `layout: "fill"`（自己负责滚动），却从 11-10 第一版起没有滚动层，内容比侧栏高时下面的项被裁掉。现在 `EntryTree` 自己带滚动层与叠加滚动条，断开的横幅不跟着滚。
  - 先把滚动层写在视图宿主 `entries-view.ts` 里，后端 `tsc` 报 75 个找不到 DOM 类型：宿主在后端类型检查范围里，导入 `@notnotype/nb-ui/components` 会把整个组件库拉进来。挪进 `EntryTree.vue`。
  - 验证：`canon-author.e2e.ts` 新增“设定树（输出 2、3）”一条（滚轮滚得动、最后一项用 `elementFromPoint` 判断露在侧栏里；不用 click，它会先把裁切的祖先滚过去）；去掉滚动层时这条失败（两处位置各变异一次）。整个文件 15 过 1 挂，挂的是已知原有失败（原 663 行，插入后在 688 行）。`entries-view`、`EntryTree` 的 dom 测试 20 条过，`typecheck` 过。开发服务 4317 上滚轮能滚。
- 共用树组件：第 1 片在分支 `t50/entry-tree`（worktree `.worktree/w00039-t50`）`b276f4fde`：新包 `packages/nb-tree` 的核心纯 TS（行、窗口、选择、导航键、按字母跳转），14 条单测、`typecheck`、`governance:check` 过；未合入（随第 2 片一起）。第 2 片（资源管理器迁过去）未开工。

## 下一步

按计划第 1、2 片：建 `nb-tree`、搬核心纯 TS、资源管理器迁过去并单独合入。开工前先跑计划“验证”里的基线。
