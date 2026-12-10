---
schema: nbook.task/v2
taskId: t51-spawn-initial-first-request
status: done
updated: 2026-12-10
---

# 启动后第一次派子代理得 initial-invalid

## 目标与范围

第一次模型请求就带上推荐子代理的初始输入形状。起因（开发者 2026-12-10）：界面报“没派出去：initial-invalid”，`nbook.agent.adhoc` 的 `initial` 缺 `role`，有人复现过。

合同：[`agent/subagents.md`](../../../../../docs/specs/agent/subagents.md) 输出 20 补一句（形状从第一次请求起就有，目录变了沿用上一份）。

## 当前状态

2026-12-10 修复并合入 master（`d4b2ecf2d`）。

- 原因：系统提示词“可派的子代理”一节里的形状要异步解析，槽只能同步取值，`ProfileShapes` 第一次取不到就只写名字与说明；服务启动后（和 Profile 目录变化清掉缓存后）的第一次请求，模型不知道要给 `role`。用假模型端点在真实内核上复现：第一次请求没有形状，第二次有。
- 修法：扩展 `nbook.agent.subagents` 在 `mount` 里把本会话推荐的形状取齐（会话装完扩展才受理指令）；目录变化改成重取、新的到之前给旧的。
- 验证：`subagents.test.ts` 40 条通过（新增两条改前失败）、typecheck 通过。没有用真实模型验证。
- 未排除：没有失败现场的会话日志。合入后仍出现的话，可能是模型给了 `initial` 但形状不对（工具参数里 `initial` 没限类型），需要那次会话的日志。

## 下一步

无。
