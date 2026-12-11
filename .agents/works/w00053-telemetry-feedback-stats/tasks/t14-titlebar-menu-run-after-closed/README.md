---
schema: nbook.task/v2
taskId: t14-titlebar-menu-run-after-closed
status: done
updated: 2026-12-11
---

# 标题栏菜单在 closed 之后再执行命令

## 目标与范围

t11 的发现：标题栏菜单在关闭前就执行命令，nb-ui 随后把焦点还给菜单入口，盖掉浮层窗口的初始焦点；改成等 closed 之后再执行

合同：待补充（链接具体 Spec，或说明行为合同是否改变）。

## 当前状态

2026-12-11 实现完成，在分支 `feat/w00053-library-gaps`（未合入 master）。复现：新增 e2e“输出 1：从帮助菜单打开，光标在正文”（`feedback-messages.e2e.ts`），修前在第一次从帮助菜单打开时就失败（焦点不在正文，不只是第二次）。原因：标题栏在菜单关闭前就发出命令，随后 nb-ui 把焦点还给菜单入口、标题栏再把它还给打开前的位置，把窗口里的焦点抢走。修法（`057b58e38`）：`WorkbenchTitleBar.vue` 选中项后把 `run` 挂起，菜单收完、焦点交还（`finishClose`）之后才发出；菜单没有进入会话、焦点去了别处、或 1 秒内等不到交还时照样发出，命令不丢。
合同：[ui.workbench-shell](../../../../../docs/specs/ui/workbench-shell.md) 输出 31 加一条（已提交 master）；`WorkbenchTitleBar.md` 同步。
验证：`WorkbenchTitleBar.dom.test.ts` 新用例（命令执行时菜单已收、焦点在入口），把挂起改成立即执行后该用例失败；修后真实浏览器 e2e：`feedback-messages` 9 条与 `workbench-titlebar` 5 条通过。顺带修了 `workbench-titlebar.e2e.ts` 里帮助菜单的期望少了 t11 加的“发送反馈…”（t11 之后没重跑这条 e2e）。

## 下一步

合入 master 需要开发者授权。
