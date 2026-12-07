---
schema: nbook.task/v2
taskId: t47-agent-slash-commands
status: planned
updated: 2026-12-07
---

# Agent 输入框的自定义斜杠命令

## 目标与范围

开发者 2026-12-07：Agent 输入框的 `/` 命令要有注册点。命令可以改变会话（像 `compact`、`new` 这类），也可以执行一段代码逻辑、把结果写进会话。自定义斜杠命令比 Skill 更底层，能力也更大。

合同：待定。会改 [`agent/contributions.md`](../../../../../docs/specs/agent/contributions.md)（“斜杠命令的贡献点由各自的能力定义”一句）、[`agent/conversation.md`](../../../../../docs/specs/agent/conversation.md) 输出 22、30、52，以及 [`harness/extensions.md`](../../../../../docs/specs/harness/extensions.md) 与 [`harness/runtime.md`](../../../../../docs/specs/harness/runtime.md)（命令跑在会话所在的进程里）。

## 现状（2026-12-07 调研）

- 宿主命令写死在 `packages/neuro-book/src/plugins/agent/web/session-host.ts` 的 `HOST_COMMANDS`（普通会话）与 `OWNED_COMMANDS`（bot 会话）里，浏览器收到 `command.run` 后逐个分派，调远程会话指令。
- nb-agent-ui 已有 `ComposerCommandEntry`（名称、说明、参数提示）与 `/` 菜单，宿主经 `interaction.commands` 给出可用的名字；视图这层不用大改。
- nb-harness 的会话指令（`kernel/api/host.ts` 的 `CommandMap`）已有 `send`、`enqueue`、`notice`、`compact`、`reload`、`clear`、`fork`、`rewind`、`abort`、`changeSettings`、`setTitle` 等。扩展能写自己的事件（`conv`、`ext`），`render` 决定给模型看的文字，状态由日志归约，回退、fork、重启之后都对。
- nb-agent-ui 的对话记录现在跳过所有扩展事件（`kernel-transcript.ts` 的 `isExtensionEvent`）：命令写进会话的结果目前在界面上看不到，要补一种显示。
- 参照：pi 的 `registerCommand(name, {description, getArgumentCompletions?, handler(args, ctx)})`。`ctx` 只在命令里有新建、分叉、跳转分支、压缩、`waitForIdle`（放在事件处理函数里会死锁）；`sendMessage` 写自定义消息（`display`、`triggerTurn`、投递方式 steer、followUp、nextTurn），`appendEntry` 写不进模型上下文的状态。

## 下一步

先和开发者定方向（命令挂在扩展上还是插件上、`ctx` 给哪些能力、宿主命令要不要迁过来），再写 Spec 草稿与计划。这件事碰到内核时序与日志格式，审查按“快速审查”：Opus 先审，omp `@review` 在后台。
