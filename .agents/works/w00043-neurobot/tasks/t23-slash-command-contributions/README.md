---
schema: nbook.task/v2
taskId: t23-slash-command-contributions
status: planned
updated: 2026-11-30
---

# 斜杠命令的贡献点

## 目标与范围

开发者 2026-11-30 指出：斜杠命令现在不能由插件注册（只有 `nbook.agent` 内置的几条，见 [`agent/conversation.md`](../../../../../docs/specs/agent/conversation.md) 输出 30；[`agent/contributions.md`](../../../../../docs/specs/agent/contributions.md) 写明斜杠命令的贡献点“由各自的能力定义”，现在没有）。要求先记下来，后续给斜杠命令加贡献点。

合同：待开工时定；预计新增斜杠命令的贡献点，改 `agent/contributions.md`、`agent/conversation.md`、[`ui/agent-conversation-view.md`](../../../../../docs/specs/ui/agent-conversation-view.md)（输入框命令的登记）。

来源：开发者 2026-11-30 在会话里答 bot 设置的几问时提出，“可以找个地方记一下”。

## 当前状态

2026-11-30 经 nbdev 新建，只作记录，未排期。

## 下一步

排期时与开发者对齐：命令在哪些会话、哪些档可用，插件命令的执行通道（走 `command.run` 还是插件自己的服务），与 Skill 的 `/` 入口怎样并存。
