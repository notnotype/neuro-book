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

- 第 3 片已合入 master（`87a896d50`、`8a297a142`）：设定树 `EntryTree` 改用 `VirtualTree`（不含拖动），行照资源管理器的样子画（缩进、行高、圆角底色，分组行是分节标题）；焦点归树、方向键只移焦点、Enter 与 Space 打开、打字跳转；拍平规则在 `entry-tree.ts` 的 `entryRows`。行上仍带 `data-tree-id`、`aria-expanded`、`aria-selected`、`data-tree-toggle`，canon 的 e2e 定位不用改。Spec 输出 2、5（master `3b337de50`）。
  - 前端审查（Sonnet，`evidences/impl-review-s3-sonnet.txt`）8 条，重要 4、建议 4。改了：选中行上次级色文字随行的颜色（失焦选中底上 4.09:1）；焦点跟着宿主的选中走（Tab 进树从当前选中的条目开始，并滚进视口）；行带 `aria-posinset`、`aria-setsize`；读取中与空状态放进自己的滚动层；读完最后一页焦点落到新读出的第一项；Space 同 Enter；不能新建时行上右键照浏览器的；补了对应 dom 用例。不改：展开箭头 20 像素同资源管理器；截断的名字不加 title（资源管理器也没有，以后两边一起定）。
  - 验证：`typecheck` 全过；canon 条目与 entries-view dom 测试 40 条、Lab 场景挂载检查过；变异四处（焦点跟选中、读完落新项、右键的门、Space）各被抓到。e2e 9 个文件：失败的 canon-author 688/732、canon-character 90、canon-modules 320、canon-tags 221/244/266、plot-author 105/124/220 都是原有（在 master `894bb4268` 的对照 worktree 上同样失败或已在已知名单），其余单独补跑都过。开发服务上（亮色、1440×520）28 行时滚轮能滚，键盘移焦点、Enter 打开条目页，控制台没有报错。

## 下一步

3b：资源管理器的选择与按键改用 nb-tree 核心，行带结构字段、去掉包装。之后第 4 片：设定树的拖动（`place` 操作，按上级、分组、排在谁后面），Spec 补拖动的输出。
