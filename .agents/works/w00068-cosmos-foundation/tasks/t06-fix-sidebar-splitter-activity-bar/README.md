---
schema: nbook.task/v2
taskId: t06-fix-sidebar-splitter-activity-bar
status: planned
updated: 2026-12-17
---

# 修复侧栏 Activity Bar 误拖拽与 Hover 分割线错位

## 目标与范围

锁定收起态 Activity Bar（56px）不可拖拽改宽；点击展开后保留 196px–272px 平滑拖拽改宽并记忆宽度；修复 hover 分割线顶部细偏、中段跳粗偏移与两端断连。改动严格限定在 `packages/cosmos`，不修改 `packages/nb-*` 与 `packages/neuro-book`。

合同：更新组件合同 [`CosmosWorkbenchShell.md`](../../../../../packages/cosmos/src/plugins/workbench-shell/web/components/CosmosWorkbenchShell.md)。

## 根因与修复（合入提交 `b4b24bd4a`）

1. **收起态 Activity Bar 误拖拽**：
   - `packages/cosmos/src/plugins/workbench-shell/web/components/CosmosWorkbenchShell.vue` 原配置给 `rail` 面板传了 `collapse: { collapsedSize: 56, collapsed: !expanded.value }` 但未设 `locked: true`，且 `<Splitter>` 未传 `:disabled="!expanded"`；同时仅监听 `@gesture-end` 而不监听 `@gesture-update`，导致收起态可被直接向右拖宽到 200px+ 且内部仍按收起态渲染。
   - 修复：为 `rail` 配置 `collapse.locked: true`、在 `<Splitter>` 传入 `:disabled="!expanded"` 与类名 `cosmos-shell-splitter`，并在 `packages/cosmos/src/web/cosmos.css` 中对 `.cosmos-shell-splitter .nb-splitter__sash[aria-disabled="true"]` 设置 `cursor: default; pointer-events: none;`。
2. **Hover 分割线粗细不一与错位断连**：
   - 顶部错位变细：`packages/cosmos/src/plugins/workbench-shell/web/components/CosmosMasthead.vue`（64px 高、`z-10`、不透明底色 `var(--bg-main)`）所在主栏 `<main data-cosmos-stage>` 未建层叠上下文，而 `nb-layout` 的 `.nb-grid-panel` 也不建层叠上下文，导致刊头压住 `.nb-splitter__sash`（`z-index: 1`）中 `.sash-line` 的右半边，造成 y=16..64 变细左偏、y=64 以下突跳 3px 粗线。
   - 两端断连：`packages/cosmos/src/plugins/workbench-shell/web/plugin.ts` 安装了 `nbookTheme`，继承了 `packages/nb-ui/themes/nbook/vars.css:355` 为卡片圆角准备的 `--sash-line-inset: 16px`，使通高侧栏的高亮线在顶部与底部各断 16px。
   - 修复：在 `CosmosWorkbenchShell.vue` 的 `<main data-cosmos-stage>` 与 `CosmosNavRail.vue` 的 `<nav data-cosmos-rail>` 上增加 `isolate` 隔离层叠上下文；在 `packages/cosmos/src/web/cosmos.css` 中对 `.cosmos-shell-splitter` 覆盖 `--nb-layout-sash-line-inset: 0px`。

## 转交 NeuroBook Chief 的 `nb-layout` 根因备忘

未在本任务中改动 `packages/nb-layout`，以下三处底层细节供 `nb-layout` 维护者跟进：

1. `packages/nb-layout/src/vue/SashHandle.vue:354-362`：`.nb-splitter__sash--horizontal` / `--vertical` 无条件声明 `cursor: col-resize` / `row-resize`，未对 `[aria-disabled="true"]` 清除光标或指针命中，导致禁用或 `sashInert` 的 1px 接缝悬停时仍出现缩放光标。
2. `packages/nb-layout/src/vue/Splitter.vue:639-648`：常规 `overflow: hidden` 面板（非 `data-overflow="visible"`）未设 `isolation: isolate`，面板内任何 `z-index >= 2` 的子元素（如吸顶刊头、工具条）都会逃逸并压过 `.nb-splitter__sash`（`SashHandle.vue:342` 的 `z-index: 1`），把 3px `.sash-line` 纵向削掉一半。
3. `packages/nb-layout/src/vue/SashHandle.vue:204-210`：对奇数厚度 3px 装饰带（`packages/nb-layout/src/vue/sash-feedback.ts:92` `SASH_BAND_MAX_PX = 3`）按中心对齐 `Math.round(center * dpr) / dpr` 时，在 `dpr = 1` 且 1px 接缝位于整数 `x`（`center = x + 0.5`）处会产生 `+0.5px` 偏移（`left: -0.5px`，落到 `[x - 0.5, x + 2.5]` 半像素边缘）。

## 验证证据

- Vitest DOM 回归测试：`packages/cosmos/src/plugins/workbench-shell/web/components/CosmosWorkbenchShell.dom.test.ts` 新增收起态锁定（指针与键盘均不可改宽）+ 展开态拖拽改宽限幅（196px–272px）+ 收起再展开记忆宽度 + 层叠隔离断言；33/33 通过。
- 全门禁：`bun run governance:check`（0 failures / 0 warnings）、`bun run docs:check`（0 failures / 0 warnings）、`bun run --cwd packages/cosmos typecheck`、`bun run --cwd packages/cosmos test`、`bun run --cwd packages/cosmos build`、`bun run test:affected --package cosmos --with-consumers --package scripts` 全部通过。
- 本机 Playwright 实测构建产物（随机临时端口，昼夜双态）并读图核验：收起态 56px 锁定、hover 无高亮无缩放光标、拖拽无效；展开态 hover 3px 强调色高亮线 `top: 0` 至 `bottom: 800` 通高连通、刊头交界处 0 错位 0 变细、底部 0 断连；拖拽至 260px 并跨收起展开记忆；0 console/page error。
- 主工作区重建 `packages/cosmos` 并重启 `cosmos-live-preview-1`，实测 `http://127.0.0.1:4600/` HTTP 200 且页面无报错。

## 当前状态

2026-12-17 已修复并 `--ff-only` 合入本地 `master`（`b4b24bd4a`），全门禁与实机预览刷新验收通过。

## 下一步

已完成；如 `nb-layout` 后续修复上述三处底层细节，可同步评估移除 Cosmos 侧 `[aria-disabled="true"]` 光标覆盖。
