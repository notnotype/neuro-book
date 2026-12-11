---
schema: nbook.task/v2
taskId: t13-notification-removed-callback
status: done
updated: 2026-12-11
---

# 通知中心给每条通知一个被移除的回调

## 目标与范围

t11 的两条待确认取舍：通知被挤出、被关掉后仍留在中心，窗口无法回告 noticeSettled；通知中心加 onRemoved，反馈窗口据此回告

合同：待补充（链接具体 Spec，或说明行为合同是否改变）。

## 当前状态

2026-12-11 实现完成，在分支 `feat/w00053-library-gaps`（未合入 master）：`NotificationInput.onRemoved(reason)`，通知离开通知中心时调用一次，原因 `removed`（中心移除、全部清除）、`action`、`dismissed`、`evicted`（中心超过 100 条被挤出）；弹出的关闭与到时消失不算离开，页面卸载不调用（`ac8d590fc`）。反馈窗口的邀请、提醒与询问三处加 `onRemoved`，被挤出时回告一次 `noticeSettled`，所以 t11 记下的“被挤出时服务端槽位占到断线”的已知限制消除。
合同：[workbench.notifications](../../../../../docs/specs/workbench/notifications.md) 输出 20、验收 12（已提交 master）。
验证：`notifications.dom.test.ts` 新用例（五种离开原因、重复移除不重复、抛错记诊断、dispose 不调用）；`feedback/web/open.dom.test.ts` 新用例“提醒被通知中心挤出：回告一次 reminder”，把 `invite.ts` 里的 evicted 分支改成永不成立后该用例失败；工作台与反馈两目录 vitest、Lab 挂载、架构测试通过。

## 下一步

合入 master 需要开发者授权。
