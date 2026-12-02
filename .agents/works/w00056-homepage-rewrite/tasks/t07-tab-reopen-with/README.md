---
schema: nbook.task/v2
taskId: t07-tab-reopen-with
status: active
updated: 2026-12-01
---

# 标签右键菜单加上“用其它编辑器重新打开”

## 目标与范围

照 t06 第 13 轮的答复（`reopen-r13 = tabmenu`）与第 26 条决定：编辑器标签的右键菜单（[`docs/specs/workbench/editor.md`](../../../../../docs/specs/workbench/editor.md) 输出 57）加一项“用其它编辑器重新打开”，作用于被右击的标签（不先激活它），与标签条右侧“⋯”里的那一项共用同一套流程（输出 39）；`EditorArea.reopenWith` 与 `nbook.editor.reopen-with` 命令均新增可选 `tabId` 参数。

合同：[`docs/specs/workbench/editor.md`](../../../../../docs/specs/workbench/editor.md) 命令表 `nbook.editor.reopen-with`、输出 39、输出 57 与验收场景 31。实施计划见 [`plan.md`](plan.md)。

## 当前状态

2026-12-01 已在独立 worktree `.worktree/w00056-t07-tab-reopen-with`（分支 `feat/w00056-t07-tab-reopen-with`，提交 `86e451d41`）完成实现、Spec 更新与全量验证，且已在 `w00056-t06/drafts`（`ce74bafbf4`）联调通过真实右键切源码编辑器流程；待开发者授权后合入 `master` 并关闭本 Task。

## 验收证据（2026-12-01，`feat/w00056-t07-tab-reopen-with` @ `86e451d41`）

- `bun test --timeout 30000 packages/neuro-book/src/plugins/editor/tab-menu.test.ts packages/neuro-book/src/plugins/editor/area.test.ts packages/neuro-book/src/plugins/editor/locales.test.ts`：88 pass, 0 fail（1276 expect）；另含 `title-actions.test.ts` 与 `architecture.test.ts` 106 pass, 0 fail。
- `bun run test:e2e -- e2e/editor-area.e2e.ts -g "标签的右键菜单"`：1 passed（33.1s，覆盖非活动标签右击“用其它编辑器重新打开”→ 弹出 QuickPick 选源码编辑器 → 左组切换 Monaco 且右组保持激活）。
- `NODE_OPTIONS="--max-old-space-size=4096" bun run --cwd packages/neuro-book typecheck`：0 errors（`tsc` + `tsconfig.web.json` + `tsconfig.browser-test.json` 全过）。
- `bun run docs:check`：0 failures, 0 warnings。

## 下一步

经开发者授权后将 `feat/w00056-t07-tab-reopen-with` 合入 `master` 并关闭本 Task。
