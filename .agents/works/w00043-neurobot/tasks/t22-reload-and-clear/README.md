---
schema: nbook.task/v2
taskId: t22-reload-and-clear
status: planned
updated: 2026-11-30
---

# /reload 重取开场与 bot 的 /clear

## 目标与范围

开发者 2026-11-30 定：

- `/reload`：所有会话都能用（不只 bot），重新取一次提示词里的开场快照（Profile 提示词、项目说明一类，bot 另加人设与常驻记忆），之后的提示词缓存从头算；
- bot 的 `/clear`（开发者也叫 `/new`）：还是同一条主对话，模型看到的上下文清空，只留新取的开场快照；界面上旧消息还在，画一条“已清空上下文”的分隔线。不新建会话，不改主对话 id 由 bot id 定的规则，不推翻“一条不轮换的主对话”。bot 已有的 `/compact` 不变。

两件都是“重取开场”，放在一起做；要改内核，按高风险后端审查。

合同：改 [`harness/runtime.md`](../../../../../docs/specs/harness/runtime.md)（开场的重取、清空上下文的日志记录）、[`agent/conversation.md`](../../../../../docs/specs/agent/conversation.md) 输出 30 与输出 52（bot 档的命令清单）、[`ui/agent-conversation-view.md`](../../../../../docs/specs/ui/agent-conversation-view.md)（分隔线）；可能牵 [`agent/compaction.md`](../../../../../docs/specs/agent/compaction.md)。

依赖：无硬依赖；bot 的人设快照在 t09 之后才有内容可重取。

来源：开发者 2026-11-30 答“改了人设何时生效”与“bot 的 /new 做成哪种”。

## 当前状态

2026-11-30 经 nbdev 新建，尚未开工。

## 下一步

等 [t17](../t17-kernel-review-followups/README.md) 合入 master 再派（开发者 2026-11-30 定：两者都改内核，避免冲突）。之后读内核里开场（`opening`）的取法与压缩后的重取，先跑探针确认重取的时点与日志形状，再改 planned Spec、写计划。
