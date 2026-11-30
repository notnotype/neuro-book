---
schema: nbook.task/v2
taskId: t24-settings-window-layout
status: done
updated: 2026-11-30
---

# 设置窗口版式：左栏密度与分组、内容列宽度、默认尺寸

## 目标与范围

开发者 2026-11-30 在 [t21](../t21-bot-settings/README.md) 评审板第 1 轮的附言里提出，影响所有设置页：

- 左边的 tab 太多，布局出了问题，例如搜索框上边距变小（可能与截图尺寸有关，先核实）；
- 窗口较宽时右边面板右侧留下大片空白（内容列封顶约 720px）；
- 左栏要不要二级菜单。主 Agent 倾向不加，改成组能收起、间距收紧，在评审板上并排给开发者定；
- 设置窗口默认高度调高。

开发者选“另建一个 Task 先出稿”。t21 的“Bot”页第 2 轮静态稿在本 Task 定下的框里画。

合同：改 [`settings/settings-window.md`](../../../../../docs/specs/settings/settings-window.md) 输出 1、3、16（左栏、内容列、外框尺寸）；nb-ui 设计语言里“内容列有上限宽度”一条若要改，另说明。

## 决定

| 日期 | 决定 |
|---|---|
| 2026-11-30 | 评审板第 1 轮（[review](artifacts/review/index.html) v1，没有附言）：`size` 选 B，窗口缺省跟屏幕变大，至多 1120×860、四周各留 48，拖过、调过大小的照旧按客户端记住；`nav` 选 A，左栏维持现状（不收紧、不加二级菜单、组不收起）；`wide` 选 B，内容列仍 720 封顶，在右边区域里居中。板上“直接定”：书房里没有层切换时，搜索框与右边标题区同一条顶线 |

## 当前状态

2026-11-30 经 nbdev 新建；第 1 轮评审已定（见决定）。

- 实现（Opus coder，worktree `.worktree/w00043-t24`）：`1baecf93b` 缺省尺寸跟页面变大、内容列居中；Sonnet 前端审查 5 条（重要 1：只拖一条边另一条被固化；建议 4）全部采纳，修在 `11bb9d26b`（逐条边记住）、`874d95c1f`（真实 store 的记录测试）、`d813fd6e8`（nb-ui FloatingWindow：开着时宿主改了尺寸，没拖过的重新居中）、`1544044d7`（高度上限页面高减 48）、`18706046a`（e2e 按行为拆开、居中判据收到 1px）；CHANGELOG `b197efcde`。决定第 4 条（书房里搜索框顶线）量下来本来就成立，没改样式，补了 e2e。
- 验证：settings 的 bun 177 条、vitest 95 条、typecheck 在变基到最新 master 后通过；`e2e/settings.e2e.ts` 25 条在变基前全过（变基带进的 master 改动不碰设置与 nb-ui 浮动窗口）；nb-ui `FloatingWindow.test.ts` 等 28 条通过。审查报告在仓库外 `/tmp/review-w00043-t24/report.txt`。
- 2026-11-30 快进合入 master（`b197efcde`），Spec 输出 3、16 与“副作用与数据”去掉 planned、补逐条边记住与重新居中。

## 下一步

无（Task 完成）。
