---
schema: nbook.task/v2
taskId: t13-workbench-motion
status: active
updated: 2026-12-19
---

# 主工作台动画规范与优化

## 目标与范围

综合第 5 轮三版动画定出一份规范，并在现有 NeuroBook 主工作台上按规范优化状态切换；不改配色、线条与布局方向。

合同：不改 Spec。规范在分支上的 `packages/nb-ui/docs/design-language.md` “状态切换总表”。

## 当前状态

2026-12-19 按协调者要求停在安全点，等额度重置后续跑。代码在分支 `notnotype/w66-t13-workbench-motion`，提交 `d0475e2fd`，未合入、未推送，工作树干净，没有残留进程。

改了的切换：

| 切换 | 改前 | 改后 |
|---|---|---|
| 换标签 | 底色直接跳，正文直接换 | 选中块滑过去（280，可半路折返），正文原地淡入（140） |
| 开、关标签 | 别的标签直接跳位 | 旁边的滑来补位，新标签淡入，关掉的立刻离开 |
| 排版工具条、面包屑、编辑区状态条 | 一帧推开正文 | 按高度展开、收起，可折返；换标签时直接到位 |
| 未保存圆点与关闭、图钉 | 瞬换 | 淡入淡出（90） |
| 工具面板标签下划线 | 只变色 | 滑动 |
| 设置窗换分区、换层 | 瞬换 | 左栏选中块滑动，内容同方向挪入并淡入 |
| 设置保存栏的未保存提示 | 瞬现 | 淡入淡出 |

公开面新增：nb-ui 导出 `useActiveSlide`、`playContentEnter`，样式类 `.nb-ui-expand`；`TabStrip` 的 `animateMoves` 改为标签增减、换序都滑，新增外观钩子 `.nb-tab-marker`。没有动 `SashHandle.vue`、`Splitter.vue`。

有意不动：编辑组的头提示条（`docs/specs/ui/workbench-layout.md` 输出 21 写明不做过渡）、状态栏条目出现与消失、写作景隐藏整条标签区、发送与停止图标互换。

已过的检查：

- nb-ui 的动效单测 5 条、nb-workbench-layout 全部 57 条、neuro-book 受影响的 17 个文件 224 条
- `packages/neuro-book` 的 typecheck（`vue-tsc` 要加 `NODE_OPTIONS=--max-old-space-size=6144`，否则内存不够退出 134）、`governance:check`、生产构建与 e2e 构建
- 新 e2e `e2e/workbench-motion.e2e.ts` 前 3 条通过：标签选中块与补位、排版工具条、设置换分区，都含中间帧；前两条另验了半路折返

`docs:check` 有 12 条失败，都在 `docs/specs/onboarding/first-run.md` 与 `docs/specs/runtime/account-login.md`，与 master 一致，不是本 Task 引入。

待主人定：明暗切换要不要做三版原型里的整窗扫光。`docs/specs/theme/system.md` 第 6 条现写约 250ms 交叉淡入，三版的扫光来处也不一致，所以没改。

## 下一步

还没跑完的检查：

1. 重跑新 e2e 第 4 条（减弱动效）。首跑失败在最后一步：用例在收起动画开始前就调了收尾，60 秒的慢速淡出没结束。这是从代码推断的原因；用例已改，未重跑。过滤词要写 `'e2e/workbench-motion\.e2e\.ts'`，只写 `workbench-motion` 会匹配到工作树目录名、选中全部 120 个文件。产物已构建，产品源码不改就不用重建。
2. 受影响的既有 e2e，每批不超过 8 个文件：`editor-area`、`editor-autosave`、`markdown-editing`、`settings`、`lab-tab-strip`、`workbench-views`、`workbench-scenes`、`themes`。
3. nb-ui 与 nb-workbench-layout 的 typecheck，`packages/neuro-book` 的 `src/architecture.test.ts`。
4. 在真实页面看未保存圆点、减弱动效；过 UI Skill 的固定检查项，含明暗两色与 390 宽。
5. 机器空闲时量约 10 万字正文的帧率：切标签、开关排版工具条、收起与展开侧栏，各与动效归零对照，并记下当时负载。脚本在 `/tmp/claude-t13/frames.mjs`，未运行过。
6. 按结果修正并提交，再回报协调者。
