---
schema: nbook.task/v2
taskId: t07-tab-reopen-with
status: planned
updated: 2026-12-01
---

# 标签右键菜单加上“用其它编辑器重新打开”

## 目标与范围

照 t06 第 13 轮的答复（reopen-r13 = tabmenu）：编辑器标签的右键菜单（docs/specs/workbench/editor.md 输出 57）加一项“用其它编辑器重新打开”，作用于被右击的标签，与标签条右侧“⋯”里的那一项同一个动作（输出 39）；加好以后首页原型第二幕第五拍照脚本演右键。未开工。

合同：[`docs/specs/workbench/editor.md`](../../../../../docs/specs/workbench/editor.md) 命令表 `nbook.editor.reopen-with`、输出 39、输出 57 与验收场景 31（行为合同扩展：标签右键菜单新增一项，命令支持 `tabId?`）。实施计划见 [`plan.md`](plan.md)。

## 当前状态

2026-12-01 已写实施计划 [`plan.md`](plan.md)，待开发者确认后开工（与 w00056 t06 第四幕脚本评审并行提交确认）。

## 下一步

待开发者确认 [`plan.md`](plan.md) 后建 worktree 实施；合入 master 后回到 t06 把第二幕第 5 拍改为演标签右键切换编辑器。
