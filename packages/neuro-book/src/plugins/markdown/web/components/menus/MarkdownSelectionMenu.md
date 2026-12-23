---
验证入口: EditorGroup
标签: [state:local, env:global]
---

# MarkdownSelectionMenu

选区浮动菜单（[`workbench/markdown-editing.md`](../../../../../../../../docs/specs/workbench/markdown-editing.md) 输出 6–9）：用 nb-ui 的 `AnchoredPopover` 贴在选区旁边，不抢焦点。

## 行为

- 只在滚动区里放：选区上面放不下时翻到下面，不盖住固定工具栏与标签条。
- 显示条件见 Spec 输出 7；“选完了”由指针松开或按键松开决定，所以拖选中不出现。切标签恢复的选区不算刚选的。
- 不用 `@tiptap/extension-bubble-menu`：它默认拖选中就出现，松开鼠标又不产生事务；元素在配置时固定，遇到组件重挂会失效；还会多一套定位。
- 状态只由事件推进，不写 ProseMirror 插件视图（`MarkdownControl.md`）。
- 选区里有注音（盖住一部分也算）时注音按钮按下；点它打开注音卡片（`MarkdownMenus`），这时菜单不显示。
- “批注”按钮（注音之后，没有可加批注的选区时置灰）打开批注卡片的“写”（`MarkdownMenus` 转给 `MarkdownCommentLayer`），这时菜单不显示。
- 最前面是与工具栏同一个块类型下拉（`MarkdownBlockTypeMenu`），颜色是拆分按钮（`MarkdownColorButton`）。它们打开的那一层算菜单的一部分：焦点在里面时菜单留着。工具栏打开的色板、下拉不算，焦点进去时菜单收起，免得盖住它们。
- 给了 `ai` 时多几项，写作景（`ai.ownRow`）里另起一行，普通编辑里接在同一行（正文离顶只有 64px，两行会翻下去盖住后面的段落），没有“转交”（带上它比常见的编辑区还宽，浮笺里有）：“改写”（带按键）、“扩写”、“换语气”与“转交写作搭子”（`ai.handoff` 为假时没有）。点了发 `ai`，菜单让位给正文里的浮笺。

`state:local`：是否选完、是否按过 Esc、是否在组字、是否有焦点。`env:global`：`window` 上的 `pointerup`（在正文外松手也算），卸载时摘掉。

## 不支持

列表、引用这类块类型（在工具栏、块菜单与斜杠菜单里）与上标、下标。图片不在这里（图片没有“选中的字”可操作）。

链接按钮（输出 6、52）在文字颜色前：点了发 `prompt: link`，由菜单层开链接卡片；光标在链接里或选区碰到链接时按钮是按下的（`editing.active('link')`），此刻不能加链接（代码块里）时置灰。
