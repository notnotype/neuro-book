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

已合入 master（合并提交 `ce08c62f7`）。分支 `fix/w00026-t66-splitter-collapse-motion` 两个提交，由 coder 子代理（Sonnet）实施，主会话审 diff 与验收。

- `a779f9719`：`Splitter.vue` 收起状态变化（不在手势里）时，这一轮呈现尺寸变了的面板都带 `data-animating`，同一时长（`--nb-layout-motion-move`，CSS 过渡本来就用它）与曲线，到时摘标记；容器尺寸变化、手势中与手势落账那一轮、受控只改 `sizesPx`、减少动效时不过渡。分隔线两侧任一侧（连同更远的兄弟）没有能变的面板时不接手势、不画悬停线（原来两侧都锁着收起的线照样亮线、开手势再以 `no-change` 取消）。`Splitter.md` 加“收起与展开的过渡”“分区用法”。
- `c50a29de8`：Lab 的 Splitter 夹具加 `sections` 场景（`SplitterSectionsScene.vue`，四个竖向分区，标题按钮翻收起，收着的锁住）。
- 验证：`splitter.dom.test.ts` 新增 13 条（换回旧实现 12 条失败；去掉手势守卫的两处变异各有一条失败）；主会话复跑 nb-layout `test`（bun 730、vitest 403）、`typecheck`、`api:check`（公开面没变）、应用 `vue-tsc -p tsconfig.web.json`，退出码都是 0。真实浏览器：Lab `sections` 场景逐帧采样，收起 outline、展开 outline、展开 places 三次，每一帧各分区与分隔线之和等于容器（偏差 0），尺寸逐帧变化，无页面错误；`nbdev shot` 600x800 与 390x844 的 problems 为空（`clippedText` 是收着的分区内容被裁，符合预期）。
- 与计划不同：时长用 `motion-move` 不用 `layoutMotionMs`（后者读 `motion-layout` 470ms，与 CSS 不一致）；分隔线惰性按“任一侧全不能变”判，比计划的“两侧都不能变”宽（位移会传给更远的兄弟，一侧全不能变边界就挪不动）。
- 已知限制（写进 `Splitter.md`）：分隔线上按 Enter 收起算手势，不过渡；独立模式下宿主晚一轮才翻收起或才发布 `sizesPx` 的不过渡。

## 下一步

1. 并进 t54 草稿分支后，在侧栏开关上复测；w00026 下一批交 omp 时一并审。
