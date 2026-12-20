---
schema: nbook.task/v2
taskId: t07-window-failure-page
status: done
updated: 2026-12-19
---

# 窗口失败页与握手的失败投影

## 目标与范围

WindowState 的失败带状态码与 detail，失败页主文案按状态取、原文进详情；握手 message 改英文诊断（t03 计划矩阵 M2）

合同：[`runtime/browser-host.md`](../../../../../docs/specs/runtime/browser-host.md) 的失败呈现、[`runtime/plugin-channel.md`](../../../../../docs/specs/runtime/plugin-channel.md) 的握手拒绝。

## 当前状态

2026-12-19 完成，计划见 [plan.md](plan.md)。

- 窗口失败状态带 `detail`（英文诊断，已脱敏），失败页主文案只按状态取，原文收在“详情”里；关闭前询问的“插件没有答复”同样处理。
- 握手拒绝、绑定失败、引导不符与重连的说明改成英文诊断；线协议与合同版本不变。

验证：应用包三段与 nb-runtime、nb-host、cosmos 类型检查通过；相关单测与组件测试通过（`server-projects.test.ts` 在机器高负载时有 5 秒超时，放宽超时后 9 条全过）；`rpc`、`projects`、`browser-host`、`desktop-close` 四个 e2e 35 条过 34 条；`governance:check` 通过，`docs:check` 只剩原有 2 条。

原有失败，没有修：`e2e/browser-host.e2e.ts` 的“加载页跟随上次的明暗”写死了旧的亮色底 `rgb(255, 252, 245)`，主题落地提交 `579f40a61` 已把它改成 `rgb(253, 251, 247)`。

## 待确认

- 失败页的详情用原生 `<details>`，没有用共用的详情件：失败页在主题与组件样式之前显示，不能依赖它们。

## 下一步

无。
