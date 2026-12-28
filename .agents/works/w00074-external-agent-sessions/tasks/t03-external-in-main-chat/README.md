---
schema: nbook.task/v2
taskId: t03-external-in-main-chat
status: active
updated: 2026-12-28
---

# Codex 与 Antigravity 并进现有对话界面

## 目标与范围

只留一个对话界面和一个对话列表，在模型下拉里选 Codex 或 Antigravity；数据仍各存各的

开发者 2026-12-28 原话：“如果把 AGY 这种外部 agent 作为一个特殊的模型服务呢？只是把这些外部 Agent 集成到现有的 Agent 对话组件里面。因为现在这里分成两个对话，也就是使用外部 Agent 和自己用 API key，这是两个视图，可能不是很好用。”

- 做：一个对话界面、一个对话列表；模型下拉里多 Codex、Antigravity 两组，能选到具体模型；中途能换过去接着聊；做不到的能力不显示。
- 不做：写作模式；接外部程序自己的记忆；数据层合并。
- 工具与记忆维持现状：外部程序自带工具保留，NeuroBook 的读写工具照常提供，不接外部记忆。

合同：要改 `docs/specs/agent/external-sessions.md`（“不与内置会话混放”与输出 19、20）和 `docs/proposals/dialogue-os-and-custom-scenes.md` 里两个独立视图的写法，这改掉了 2026-12-22 的决定。

## 当前状态

第 1 稿（评审板 v2）开发者 2026-12-28 已答：

1. `overall-merge`：`minor-tweak`，大框架定。原话：“首先，就算是外部程序也要能选模型呀。还有就是中途的切换要做好，中途想把 anti gravity 的绘画迁移到 neurobook 自己的 API 里面来。”（“绘画”应为“会话”）
2. `quota-placement`：`status-bar`，额度放底部状态栏右侧。
3. `bot-chat-external`：`other`。原话：“感觉这一种做法并不是很好啊，因为外部Agent也要能选模型的，参考 Orca”

据此改掉第 1 稿的三处：

- 下拉里 Codex、Antigravity 各列出自己的模型和思考档，直接选到具体模型，不是只选到程序。
- 聊到一半可以换到另一边接着聊，重点是 Antigravity 的对话搬到自己的 API 上；原来“固定用它，只能另开一场空的”作废。前面聊过的内容要跟过去，原对话留着不动。
- Bot 聊天里也能选外部程序和它的模型，不隐藏。总管的理解：同一个 Bot，换成由 Codex 或 Antigravity 来回答，人设与记忆仍用 NeuroBook 里这个 Bot 的，不接外部程序自己的记忆。这改动了原范围“外部 Agent 不当 Bot”，第 2 稿上请开发者确认。

需要后端配合：打开模型下拉时轻量查两家装没装、登没登录，不为此启动两个程序；未读和待审批的角标合到一处；对话搬家；Bot 用外部程序回答。

## 下一步

先从代码查清搬家与 Bot 两件事做得到什么，再出第 2 稿；开发者点头后写融合清单，再点头才实装。
