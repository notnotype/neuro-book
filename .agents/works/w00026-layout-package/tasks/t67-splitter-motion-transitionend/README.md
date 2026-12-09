---
schema: nbook.task/v2
taskId: t67-splitter-motion-transitionend
status: active
updated: 2026-12-09
---

# Splitter 收起过渡等真的结束再摘标记

## 目标与范围

t66 让收起、展开时尺寸会变的面板一起带 `data-animating` 过渡，但标记按 `--nb-layout-motion-move` 的时长掐表摘掉。浏览器在下一帧算样式时才开始过渡，主线程忙时这一帧晚到，掐表到点时过渡还没走完，摘掉标记（连同 `transition`）后剩下的一截直接跳到终点。w00039 t54 第 9 轮 Gemini 用 CDP trace 报的：高负载下首帧样式重算 24 到 83 毫秒。开发者 2026-12-09 定：nb-layout 不好用就直接改库。

范围：只改 `Splitter.vue` 的摘标记时机，另补 `Splitter.md` 与 `splitter.dom.test.ts`。`useSortable` 放下时的滑回也按时长掐表，形状相同，这次没观察到问题，记进 w00026 的“后续”。

合同：`packages/nb-layout/src/vue/Splitter.md` 的“收起与展开的过渡”（独立 `Splitter` 的过渡没有 Spec 条目，同 `docs/specs/ui/nested-grid.md` 输出 35、36 的要求）。公开接口不变。

## 当前状态

执行位置 `.worktree/w00026-t67-splitter-motion-transitionend`，分支 `fix/w00026-t67-splitter-motion-transitionend`，两个提交：

- `65cacb9ea`：每块带标记的面板等自己的尺寸过渡结束（面板元素自己的 `transitionend`，`propertyName` 是 `flex-basis`、`width` 或 `height`）才出列，都出列了摘标记；面板里冒上来的、别的属性的不算。不听 `transitioncancel`：过渡中又翻一次收起时，旧过渡被替换、晚一帧才发取消，那时这块已经为新过渡重新入列。过渡没跑起来（面板隐藏、刚挂上）时等不到事件，兜底计时两倍时长加 200 毫秒。
- `cd6afb8f5`：兜底计时从下一帧起算（`requestAnimationFrame` 里再开 `setTimeout`）：真实浏览器里点完后主线程卡了 477 毫秒才出第一帧，从改动那一刻掐的兜底仍在终点前到点。
- 测试：`splitter.dom.test.ts` 的过渡用例改成像浏览器一样给面板发 `transitionend` 再等摘标记；新增两条：过了时长、冒上来的与别的属性的事件都不摘，两块各自结束才摘；等不到事件时兜底也摘。三处变异（兜底改回按时长、去掉只认面板自己、去掉只认尺寸属性）各让新用例失败。85 条全过。
- 真实浏览器（t54 草稿分支并入本分支后，Lab `StoryArrange` 的 `r9-sidebar`，点侧栏开关，逐帧记侧栏宽度与有没有标记，负载 6 到 12）：
  - 改前：不加阻塞的 4 次里 2 次摘标记那一帧侧栏还在起点、整段 320 像素一下跳过去（打开侧栏时第一帧 500 多毫秒后才出）；点完让主线程忙 150 毫秒的 4 次全部如此。
  - 改后（两个提交都在）：8 次里 7 次摘标记时离终点 0 到 13 像素（两次采样之间的正常进度）；剩下 1 次是页面在过渡中 640 毫秒没出帧，标记在过渡事件到了才摘，没有截断。
  - 页面本身在过渡里卡几百毫秒是草稿原型的重算，不是库的问题。

## 下一步

1. 跑完 nb-layout `test`、`typecheck`、`api:check` 后合入 master，再把 master 并进 t54 草稿分支；w00026 下一批交 omp 时与 t66 一并审。
