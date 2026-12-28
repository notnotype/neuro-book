---
schema: nbook.task/v2
taskId: t10-fidelity-sessions-and-ext-agent
status: planned
updated: 2026-12-27
---

# Wave 2-F：「会话列表」与「外部 Agent（Codex / Antigravity）」面板精致化重做

## 目标与范围

主反馈 图#7（会话列表太丑：修复 raw markdown 链接 [00002-用钱说话.md](project://manu 裸露为标题、大量未命名会话缺乏摘要与层次、重做紧凑行高与搜索栏）与 图#8（外部 Agent 面板不够精致：重塑空态视觉、收敛底部 Codex/Antigravity 切换器与头部新对话选择器）。

合同：待补充（链接具体 Spec，或说明行为合同是否改变）。

### 复用边界（开发者 2026-12-28 问起，核对代码后）

外部 Agent 视图已经直接用 `nb-agent-ui` 的 `AgentConversationView` 与 `AgentSessionPanel`，工具卡、改稿对比、审批卡也是同一套，不另开组件。差别用宿主声明的能力开关与插槽表达：

- 没开的：运行中插话与排队、`/` 命令。Codex 的协议有 `turn/steer`，排队可以放在 NeuroBook 这边；Antigravity 能不能插话要先试。
- 引擎自己的：引擎切换、额度、程序没装或没登录的提示。留在插件里，经插槽放进去。
- t07 改聊天页会同时改到这里，两边一起验收。

## 当前状态

2026-12-27 经 nbdev 新建，尚未开工。

## 下一步

待补充。
