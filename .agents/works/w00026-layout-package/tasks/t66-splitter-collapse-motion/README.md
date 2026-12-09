---
schema: nbook.task/v2
taskId: t66-splitter-collapse-motion
status: active
updated: 2026-12-09
---

# Splitter 收起展开时相邻面板一起过渡

## 目标与范围

独立 Splitter 程序收起、展开一块面板时只有这块走过渡，相邻吸收尺寸的面板第一帧就到终点：收起时被挤出根容器，展开时留一条空白（w00039 t54 第 8 轮探针：侧栏收起 canvas 一帧跳到 1597、sidebar 320 到 0 逐帧）。另补上下叠放、各自收到只剩标题行的分区用法与 Lab 场景（t54 侧栏要用）。开发者 2026-12-09：nb-layout 不好用就直接改。

合同：`packages/nb-layout/src/vue/Splitter.md`（独立 `Splitter` 的收起过渡没有 Spec 条目；网格的过渡规则在 `docs/specs/ui/nested-grid.md` 输出 35、36，本 Task 让独立 `Splitter` 的收起与展开也满足“每一帧各条边一起到位”）。

## 计划

现状（`Splitter.vue`）：收起状态变化时 `collapseMotion` 只记翻了标记的那几块，只有它们带 `data-animating` 走 `flex-basis` 过渡；吸收尺寸的相邻面板第一帧就到终点。标记也一直留着，之后的容器尺寸变化照样会让这块面板过渡。

1. 收起状态变化（不在手势里）时，这一轮尺寸会变的面板都带 `data-animating`，用同一时长与曲线过渡，每一帧各面板之和等于容器：不露空白、不被挤出根容器。过渡时长到了（`layout-motion.ts` 的 `layoutMotionMs`，减少动效时为 0、不过渡）就摘掉标记；容器尺寸变化、手势中、受控模式宿主只改 `sizesPx` 不翻收起时都不过渡。受控与独立两种模式都要成立。
2. 上下叠放、各自收到只剩标题行的分区：`collapsedSize` 取标题行高，标题上的按钮由宿主翻 `collapsed`；收着的分区用 `locked: true`，拖别的分隔线不把它拉开。两侧都没有能变的面板时，分隔线不接手势、不画悬停线（先看现在是不是已经这样，是就只补测试）。
3. Lab：nb-layout 的 `Splitter` 夹具加一个“上下分区，各自收起”的场景（包装组件放 `fixtures/nb-layout/`），作为真实浏览器的验收面。
4. 文档：`Splitter.md` 写收起过渡与分区用法；公开类型变了就跑 `api:check` 更新报告。

验证：`splitter.dom.test.ts` 补用例（标记落在所有变化的面板上、到时摘掉、容器尺寸变化与手势中不过渡、减少动效不过渡、两侧都锁着的分隔线不接手势）；nb-layout `bun run test`、`typecheck`、`api:check`；主会话在 Lab 用 Playwright 逐帧量各面板之和与容器（收起、展开各一次），并在 t54 草稿的侧栏开关上复测。

## 当前状态

执行位置 `.worktree/w00026-t66-splitter-collapse-motion`，分支 `fix/w00026-t66-splitter-collapse-motion`。12-09 起由 coder 子代理实施（按 w00026 后续的做法：主会话写计划、验收、合入，一批做完交一次 omp）。

## 下一步

1. coder 交回后主会话审 diff、跑验证、Lab 逐帧量，合入 master；再把 master 并进 t54 草稿分支，第 9 轮的侧栏用 `Splitter` 自带的收起。
