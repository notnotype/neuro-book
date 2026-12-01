---
schema: nbook.task/v2
taskId: t26-profile-change-opening
status: planned
updated: 2026-12-01
---

# 换 Profile 后取开场

## 目标与范围

换到一个带 `opening()` 的 Profile 之后，`load` 不被调用，请求里没有开场，要等下一次压缩才取（t22 探针第 5 条，原有缺口）。本 Task 让换 Profile 之后也取一次开场，并写进日志，重放时不再调用。

合同：改行为。`harness/extensions.md` 输出 11、13、30 与 `harness/runtime.md` 换 Profile 那几条要补一句；先读 t17 合入后的换 Profile 时扩展装上的时序（`mountAll`、闸门）。

## 当前状态

2026-12-01 经 nbdev 新建，尚未开工。来自 t22 计划待定第 4 条，开发者同日定为另建 Task（牵涉 t17 刚改过的换 Profile 时序，不混进 t22）。

## 下一步

1. t17 第 6、7 条与 t22 合入后写计划；开场的取法沿用 t22 的 `reloaded` 反应路径还是另写事件，计划里定。
