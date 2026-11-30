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

## 决定

| 日期 | 决定 |
|---|---|
| 2026-11-30 | 评审板第 1 轮（[review](artifacts/review/index.html) v1）：`layout` 选 B，“Bot”页像 Profile 页那样左边一列 bot、右边详情（推荐的是单列，开发者选了左列）；`avatar-flow` 选 B，选好图片后先在“调整头像”对话框里拖动、缩放（圆形取景框），“使用”后按取景框裁成正方形存下。板上“直接定”一节的五条照做：三项会话设置与对话里的选择器同一份值；名字失去焦点或回车保存、空名字不存；人设在编辑器打开 `persona.md`、记忆在资源管理器显示 `memory/`，书房里这一组不显示；没换过头像时“恢复预设头像”停用；期限随 t10 推迟，以后加在“主对话”组末尾 |

## 当前状态

- 2026-11-30 经 nbdev 新建。第 1 轮静态稿（草稿 worktree `.worktree/w00043-t21-drafts`，Lab `drafts/w00043-t21`）的两项选择见决定。
- 2026-11-30：Spec 已写成 planned（提交 `619ab220d`）：[`bots/bots.md`](../../../../../docs/specs/bots/bots.md) 输出 6、7、9 的 planned 句与新输出 10–19、失败表、验收 3、4；[`bots/view.md`](../../../../../docs/specs/bots/view.md) 输出 2、新输出 6、验收 5。`settings/settings-window.md` 不用改（现有的页面分区加 `layers: ["user"]` 已覆盖书房）。
- [计划](plan.md)第 1 稿已写，待开发者确认，文末“待定”12 项。
- 评审板答复的附言（`artifacts/review/answers/20261130T122226667Z-3dff675d.json`）还没处理：“‘Bot’页有点丑，重新设计”、设置窗口左栏太多与宽窗右侧留白、二级菜单、默认高度、bot 能否设表情包、槽能否在设置里装。计划“待定”第 1、2 项给了推荐。

## 下一步

1. 开发者确认计划，尤其“待定”第 1、2 项（第 2 轮静态稿只改外观；设置窗口另建 Task；表情包与槽记进后续）。
2. 会话设置服务要在 `agent/conversation.md` 追加一条 planned 输出；t13 正在改 agent 的 Spec，S3 开工前对一下再写。
3. 确认后开 worktree 按 S1 起实施；S4、S5 等第 2 轮静态稿定稿，S6 等 t09。
