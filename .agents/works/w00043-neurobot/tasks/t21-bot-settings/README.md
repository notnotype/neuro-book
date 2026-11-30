---
schema: nbook.task/v2
taskId: t21-bot-settings
status: planned
updated: 2026-11-30
---

# bot 的设置：身份与主对话的会话设置

## 目标与范围

开发者 2026-11-30 体验后指出“设置里没有 bot 的设置”，选“身份加对话设置”：设置的 `ai` 类别下加“Bot”一节（[`settings/settings-window.md`](../../../../../docs/specs/settings/settings-window.md) 的声明式分区，做不到的控件按那份 Spec 的自定义页处理）：

- 身份：改名字、换头像（bot 记录的 `name`；头像现在来自预设，用户换的头像存进 bot 的数据）。2026-11-30 开发者定：头像允许上传图片（不只从内置的几个里挑），格式、大小上限、裁切与存放位置在 Spec 里定；
- 主对话的会话设置：模型、推理档、审批模式。直接读写主对话自己的会话设置，只有一份值，在对话里改的与在这里改的是同一个（提案第四节第 4 小节“不在 bot 记录里另存”不变）；
- “打开人设与记忆”：在资源管理器里定位 `bots://<id>/`（依赖 [t09](../t09-bot-memory/README.md)）。

不做：等用户的期限（2026-11-19 推后，仍推后）；新建、删除 bot（第一版只有一个 bot）。

合同：改 [`bots/bots.md`](../../../../../docs/specs/bots/bots.md)（bot 的设置分区、记录可改的字段、远程方法）、[`settings/settings-window.md`](../../../../../docs/specs/settings/settings-window.md)（如需自定义页）；会话设置的读写沿用 [`agent/sessions.md`](../../../../../docs/specs/agent/sessions.md) 的现有合同。

依赖：t06（已完成）；“打开人设与记忆”依赖 t09。

来源：开发者 2026-11-30 在会话里答“bot 的设置页放什么”。

## 当前状态

2026-11-30 经 nbdev 新建，尚未开工。

## 下一步

先查设置窗口现有分区能否放下头像与“跟随主对话”的三个控件，决定声明式还是自定义页；外观有取舍时按 design-review 出一轮稿。
