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
- 共用树组件第 1、2 片已合入 master（`330518245`）：新包 `packages/nb-tree`（核心纯 TS 与 `./vue` 的 `VirtualTree`），资源管理器的 `ExplorerTree` 改成 `VirtualTree` 外面一层文件的行与落点规则（894 行降到约 270 行），共用的属性改名 `data-tree-*`（e2e、perf 脚本跟着改）。Spec `ui/virtual-tree.md`（planned，master `54a994032`、`b22705d4a`）；包边界登记进 `monorepo-boundaries.md` 与 `packages/AGENTS.md`。
  - 迁移时找出并修了一个缺陷：落点存进 `ref` 被包成响应式代理，交给工作台的 `show` 不认，拖到编辑区不出落点（e2e 5 条）；改 `shallowRef`。
  - 前端审查（Sonnet）10 条：重要 2（焦点停在“能聚焦不能选中”的行上被刷新挪走；同一套逻辑两份），处理见 `evidences/impl-review-s2-triage.txt`；选择与按键的合并单列为计划的切片 3b。
  - 验证：`typecheck` 全过；`nb-tree` 单测 16、组件测试 8；资源管理器 dom 测试 25；`files-explorer.e2e.ts`、`lab-explorer.e2e.ts` 27 过 5 挂，挂的 245、634、155、695、lab-explorer:51 在 master 基线 worktree 上原因相同（245、634、155、lab 原有或负载，695 是 Chrome 渲染进程崩溃、单独重跑过）；变异：单选修饰、右键的门、焦点的去留各被抓到。`layout-frames` 的 `tree-scroll` 两边每次滚动的重算 10.30 对 10.27、改动 19.77 对 19.63；`perf:files` D3 分支 p50 15.6ms（基线那份在场景准备时就失败，没有对照）。

## 下一步

第 3 片：设定树改用 `VirtualTree`（不含拖动），外观换成资源管理器的行；canon 用到树的 e2e 定位迁移。之后 3b（资源管理器的选择与按键改用核心）、第 4 片（设定树的拖动）。
