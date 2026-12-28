---
schema: nbook.task/v2
taskId: t03-external-in-main-chat
status: planned
updated: 2026-12-28
---

# Codex 与 Antigravity 并进现有对话界面

## 目标与范围

只留一个对话界面和一个对话列表，在模型下拉里选 Codex 或 Antigravity；数据仍各存各的

开发者 2026-12-28 原话：“如果把 AGY 这种外部 agent 作为一个特殊的模型服务呢？只是把这些外部 Agent 集成到现有的 Agent 对话组件里面。因为现在这里分成两个对话，也就是使用外部 Agent 和自己用 API key，这是两个视图，可能不是很好用。”

- 做：一个对话界面、一个对话列表；模型下拉里多 Codex、Antigravity 两组；第一句发出后固定用它，想换新开一场；做不到的能力不显示。
- 不做：写作模式；外部 Agent 当 Bot、共用 Bot 记忆；数据层合并。
- 工具与记忆维持现状：外部程序自带工具保留，NeuroBook 的读写工具照常提供，不接外部记忆。

合同：要改 `docs/specs/agent/external-sessions.md`（“不与内置会话混放”与输出 19、20）和 `docs/proposals/dialogue-os-and-custom-scenes.md` 里两个独立视图的写法，这改掉了 2026-12-22 的决定。

## 当前状态

第 1 稿已上评审板（`artifacts/review`），等开发者答 3 题：整体照不照做、额度放哪、Bot 聊天里提不提外部程序。

需要后端配合：打开模型下拉时轻量查两家装没装、登没登录，不为此启动两个程序；未读和待审批的角标合到一处。

## 下一步

画稿上评审板，开发者点头后写融合清单，再点头才实装。
