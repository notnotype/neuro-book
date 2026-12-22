---
schema: nbook.task/v2
taskId: t19-bot-multichat
status: active
updated: 2026-12-22
---

# Bot 多场聊天与派出的会话：设计

## 目标与范围

定一个 Bot 多场聊天共用记忆、聊天派出的会话归属与会话视图的数据和接口；只做设计与独立审查，不写产品代码。界面外观由 t15 另画，这里只给数据与操作。

来源：开发者 2026-12-20 的原话“当前的架构应该是一个 BOT 有很多个聊天，这些聊天共用这一个 BOT 的记忆。BOT 聊天可以派发 session，这个 session 默认绑定到这个 BOT。”问要不要改成一个 Bot 多场聊天，选“改，和 Orca 一样”；问会话要不要单独一个视图，选“单独一个视图”。随后又定：每个 Bot 有一场主聊天，平时只看 Bot 和主聊天，在主聊天里就能操作派出去的会话；别的聊天想要的人才开；另有一份独立的会话列表；主聊天一直在、删不掉，现有的主对话直接当主聊天，没指定去处的提醒和日程都落到它。

合同：方案与 Spec 草案见 [`design.md`](design.md)；涉及 `docs/specs/bots/` 全部五份与 `agent/sessions.md`、`subagents.md`、`conversation.md`、`jobs.md`。`implemented` 的正文这次不改。

## 当前状态

2026-12-22 第 2 稿定稿（[`design.md`](design.md)）。第 1 稿经独立 Opus 审查 25 条（阻断 1、重要 15、次要 9，[`evidences/design-review-opus.txt`](evidences/design-review-opus.txt)），全部采纳或部分采纳，处理见 [`evidences/design-review-disposition.md`](evidences/design-review-disposition.md)。

要点：
- 当初只要一条主对话的八条理由逐条核过，没有一条要求“只能一条”；被打破的是“本会话都批准等于按 bot 记住”、服务端写授权按会话 id、浏览器端“一个归属方一场对话”。
- 聊天 = 归属这个 bot 的会话，`owner` 不变；主聊天就是原来的 `bot-<bot id>`，升级不动会话库。
- 只持有主聊天，副聊天按普通会话空闲关闭；副聊天未读用索引 `runs` 加 `seq` 算，不打开。
- 派出的会话就是子代理，归属从祖先链算；主聊天的代管走用户身份，不放宽 bot 的 Agent 工具。缺 8 个接口，在 `nbook.agent` 与内核（退役）。
- 现有缺口（从 Spec 与代码推断，未验证）：删除 bot 时主对话空闲、`async` 子代理在跑，子代理照常跑完花钱，回执唤起已删 bot 的主对话。切片 B 先复现再修。
- 日程（`nbook.schedule`）还没实现，日程落点随 w00043 t10 一起做。

## 要开发者定的

design.md 第十节四条：副聊天能做多少事；主聊天管派出的会话到哪一步；副聊天的动静冒到 bot 层多少；第一版做多大（不绑书、会话视图只列派出的、日程随 t10）。

## 下一步

等开发者定第十节；定了之后新开 `docs/specs/bots/chats.md`（draft）与各 Spec 的 planned 增量，按 A0 → A → B → E 开工，C 随时，D 随 w00043 t10。
