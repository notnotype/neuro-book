---
验证入口: EditorGroup
标签: [state:local, state:inject, env:global]
---

# MarkdownInlineAi

选区菜单、呼吸式 Agent 轻舱与底缘收起条的统一层，连同 8 秒撤回条与滚开后的提醒（[`workbench/inline-ai.md`](../../../../../../../../../docs/specs/workbench/inline-ai.md)）。选区菜单与轻舱/选区浮条共用同一块 `float/MarkdownFloat`；没装正文 AI（`service` 为 null）时只剩选区菜单。

## 交互

- **入口与 4 活态底缘收起条（`MarkdownAiDock`）**：支持 `Ctrl+J`（`⌘J`）、选区菜单的“改写”与五条预设、以及稿纸底缘 38px 清朗温润宣纸收起条（待命 / 批注待改 / 生成中收起+微型停下钮 / 改稿待收）。点击收起条按当前状态展开停底轻舱（有选区改选区、无选区有批注载入批注、否则打开空态轻舱）；生成中点微型停下钮直接停下而不必先展开。
- **单层呼吸式轻舱（`MarkdownAiBox`）**：支持 7 种任务类型（对话 / 改写 / 润色 / 扩写 / 缩写 / 续写 / 承接）、内嵌全站共用模型与思考深度选择器（`AgentRoleModelPicker align="start"`）、按需显露的多话题切换与新开话题、带选区与已写要求转交写作搭子、`PromptEditor` `@` 文件引用与 `$` 技能补全、`⤢` 一键放大多行大编辑框，以及 3 态互斥上部面板（`MarkdownAiThread` 透明多轮轻对话流与内联 `MarkdownAiThinking` 思考块 / 改稿处览与无框内联微调意见 / 队列管理）；进入改稿对照态自动收折对话流把稿纸视野还给作者。
- **单处选区轻浮条**：仅圈选一处时浮在选区旁，支持查看历史、换话题（有历史时显现）、「落底」切到停底轻舱，以及「存为批注」（写入正文 `<comment>` 并载入先标后改清单）。
- **进度珠与总览悬停联动**：悬停轻舱内的进度珠或总览行调用 `hoverInlineDraft(editor, id)` 实时高亮正文对应片段，不改文档也不进撤销栈；点击平滑滚入正文。
- **动态稿纸底留白与 0px 遮挡**：停底轻舱打开、展开抽屉或拉高大编辑框时，稿纸底留白 `--markdown-dock-tail` 动态同步为 `Math.max(220, height + 128)px`，仅在对照态与显式圈选时保距滚入正文（≥ 34px），空态展开与连续打字绝不牵动正文滚动条；停底轻舱与底缘收起条左右对称居中（`DOCK_EDGE = 14px`），并经 `nbook/shared/floating-avoid` 发布当前视口占用矩形供写作搭子悬浮球自动让位；在停底轻舱内点击「转交写作搭子」后会同步轻柔收回底条且不抢焦点。
- **全键盘逐层收口**：`Ctrl+J` 全局开关底舱；`Esc` 按弹层菜单 → 互斥抽屉 → 大编辑框 → 底缘收起条 / 单处浮条退出逐层收口；收起态下正文按 `Esc` 正常透传给外层工作台。

## 状态之间

- **底缘收起条 ↔ 轻舱升落**：两者统一以 `transform-origin: center bottom` 交错衔接——展开时底条先以 `--motion-fast` 轻抬淡出，轻舱微延迟 `calc(var(--motion-move) * 0.14)` 以 `--motion-move` 与 `--ease-layout` 平稳舒展升起；收起时轻舱以 `--motion-base` 柔顺降落，底条微延迟 `calc(var(--motion-move) * 0.34)` 原位承接回显，避免两层重影与过冲弹跳；减弱动效时延迟与位移全部归零，仅保留淡入淡出。
- **撤回条与提醒**：统一 `10px`（`--radius-menu`）暖纸浮条，淡入上移 6px（`--motion-base`、`--ease-layout`），撤回条带 8 秒进度条并与悬停暂停联动。

`state:local`：预设菜单、互斥抽屉、大编辑框展开、收起态与保留会话列表缓存。`state:inject`：翻译端口、诊断报告、表情与引用端口；同时为子树提供 `provideAgentView`（图标解析）与 `provideMarkdownHost`。`env:global`：监听窗口 `resize` 以同步轻舱/收起条的视口避让矩形，卸载时摘除并撤回登记。
