---
标签: [state:inject, state:local, env:timer, env:clipboard]
别名: ["行内轻舱", "呼吸式写作轻舱", "Inline AI Cabin"]
---

# MarkdownAiBox

稿纸上的单层呼吸式 Agent 轻舱与单处选区轻浮条（[`workbench/inline-ai.md`](../../../../../../../../../docs/specs/workbench/inline-ai.md)）：选字改写、Ctrl+J、先标后改、松烟墨底条展开、多处流式对照与舱内问答共用这一套受控视图。

## 布局

- **停底轻舱（`docked = true`）**：三区固定节律，零跳变：
  - **Zone 1 单行活态脉搏轨（38px）**：空态/对话态（会话切换 `DropdownMenu` + 新建会话 | `Agent 回复` / `记录 N` / `打开到右栏` / 收起）；批注/圈选态（状态点 + 计数 + 进度珠 | `微调意见` / `改为接着写` / `记录 N` / 收起）；生成态（青蓝脉搏点 + `正在改第 X/Y 处` + 呼吸进度珠 | `总览` / `思考 X.Xs` / `队列 N` / `一键出完` / 收起）；对照态（翡翠点 + `N 处改稿待收` + 进度珠 | `总览` / `说明` / `记录 N` / 收起）；未配置模型前置引导态（红点 + 标题 | 收起）。
  - **互斥抽屉槽（`activeDrawer`）**：`places`（多处总览 + 批注态虚线原地意见框 + 悬停高亮正文）、`thinking`（思考过程与修改说明）、`queue`（复用 `AgentQueuedMessages`）、`history`（复用 `MarkdownAiSaid` 多行完整历史）、`reply`（对话模式舱内回复）。同一时刻至多展开一个，高度以 `.nb-ui-expand`（`grid-template-rows`）过渡，最高 `214px` 内部滚动，底色 `--surface-subtle-on-paper`。
  - **Zone 2 主输入区**：嵌入同插件 `PromptEditor`（支持 `@` 引用设定/章节与 `$` 技能补全），右上 `⤢` 一键放大多行大编辑框（`fill` + `!enterSubmits`，高度平滑过渡至 `210px`，窄屏 `170px`）；空态无选区无输入时显示单行快速引导 chips（`问这章`、`审改全章`、`光标处续写`、有未处理批注时才出 `载入 N 条待改批注`）。
  - **Zone 3 底工具栏（28px 统一行高，预留 1px 透明描边 0px 悬停挪位，至多 1 枚实底主按钮）**：左侧为 7 种任务下拉（`DropdownMenu`）+ 全站共用模型与思考深度选择器（`AgentRoleModelPicker align="start"`）+ `@` 引用触发钮 + 常用预设下拉（`DropdownMenu`，只填字不发送）+ 转交写作搭子钮；右侧随态切换（输入态唯一实底发送钮、生成态快捷键轻提示 + 危险红 `停下`、对照态翻版 `< 1/2 >` + `新稿` + `换一版` + `退回` + 一体式 `收下第 N 处 ↵ | ▾` 批量菜单）。
- **单处选区轻浮条（`docked = false`）**：顶栏显示原文摘录 + `记录 N` + `换话题` + `落底` + `×`；底栏提供任务切换、`存为批注`、预设、转交搭子与主动作按钮。
- **窄屏（≤ 520px）**：底工具栏自动折行且主动作靠右；次要文案与辅助按钮按容器查询优雅收窄，不水平溢出。

## 交互

- **回车与快捷键**：紧凑态回车发送（生成中为补充说明，`Ctrl/⌘+Enter` 稍后发送；对照态空输入回车且满 400ms 稳态后收下当前处）；大编辑框展开态回车换行、`Ctrl/⌘+Enter` 发送。空框按 `↓` 打开预设菜单。
- **进度珠与总览悬停联动**：鼠标移入进度珠或总览行发出 `hover(id)` 高亮正文对应片段，移出发出 `hover(null)`，点击发出 `pick(id)` 定位正文。
- **`@` 引用与 `$` 技能**：输入 `@`/`$` 或点击底栏 `@` 触发菜单；发送前自动按预算读取引用文件与技能正文并随 `send(next, extra)` 上报。
- **Esc 逐层收口**：由 `PromptEditor`、菜单原语与外层 `MarkdownInlineAi` 逐层处理（菜单 → 抽屉 → 大编辑框 → 松烟墨收起条 / 单处取消）。

## 状态

- **互斥抽屉开合与切页**：高度以 `grid-template-rows`（`--motion-move`、`--ease-layout`）与 `opacity`（`--motion-fast`）过渡，抽屉内跨页切换调用 `playContentEnter`（`--motion-base`）；减弱动效时关闭位移。
- **大编辑框拉高/收回**：输入容器 `height` 以 `--motion-move`、`--ease-layout` 过渡；减弱动效时瞬时切换。
- **生成中脉搏与进度珠呼吸**：仅动 `opacity` 与外环光影（`--ease-loop`），不改布局尺寸；减弱动效时静止。
- **新指令入列微闪**：队列计数按钮短促染底回归（`--motion-base`、`--ease-layout`），不做剧烈缩放。

## 隐藏通道理由

- `state:inject`：翻译端口、Agent 文本端口与 `@` 引用/技能读取端口（`markdownReferencesKey`）。
- `state:local`：内部草稿版本号、流式思考实时读秒、队列入列微闪标记与回复复制反馈态。
- `env:timer`：流式思考 100ms 读秒计时器、入列微闪与复制反馈自动复位；卸载时全部清理。
- `env:clipboard`：复制对话模式舱内回复。
