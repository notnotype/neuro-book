---
验证入口: EditorGroup
标签: [state:local, env:portal]
---

# MarkdownMenus

Markdown 控件的菜单层（[`workbench/markdown-editing.md`](../../../../../../../../docs/specs/workbench/markdown-editing.md)）：放选区菜单、斜杠菜单、块按钮、右键菜单与它们共用的注音、双语、链接卡片（`MarkdownTextPrompt`）和插图卡片（`MarkdownImageCard`）。`editor` 由控件给，`base`（此刻正在编辑的文件的地址，按函数取）与 `media`（插图能力，null 是宿主没有提供）也由控件给，重挂、换文档时控件按实例更新，这一层不持有跨组件的状态。

## 注音与双语的卡片（输出 9）

- 从选区菜单、工具栏的“⋯”或斜杠菜单打开。打开注音时选区里已有注音，就预填它的注音、多一个“移除注音”（执行 `ruby-remove`）；选区碰到几段读音不同的注音时不预填（确定会把整个选区写成一个读音）。双语没有移除。
- 卡片开着时正文的选区一直画成高亮（`@notnotype/nb-markdown/editor` 的 `holdSelection`），关上时撤掉。换文档时控件在存下编辑状态之前撤掉，换回来不会还亮着。
- 在可写的正文里点注音小字（不带修饰键）：选中这段注音、打开卡片修改；卡片开着时点另一段的小字，卡片留着，换成那一段、重新预填。
- 换文档、变只读时卡片关上。

## 链接卡片（输出 52、57）

- 入口：选区菜单与工具栏的链接按钮（发 `prompt: link`）、Ctrl+K（⌘K）。Ctrl+K 听滚动容器上的 `keydown`：焦点要在正文里（属性面板的输入框里不算）、可写、输入法没有在组字、此刻能加链接（代码块里不能）；拦下以后浏览器自己的 Ctrl+K 不再触发。其余情形不拦。
- 卡片是 `MarkdownTextPrompt` 的宽版（`wide`）：光标在链接里或选区碰到链接时预填这条链接的地址（`sharedHref`），多一个“去掉链接”（`link-remove`，断开的链环图标）；碰到的几条地址不同时不预填、输入框与确认不能用（`locked`），只能去掉链接。`javascript:` 这类地址不能确认（`accepts`）。
- 确认时 `linkRequest`（`link-input.ts`）把输入换成要写的链接：`project://` 开头的作品地址改写成相对当前文件的写法（片段与查询原样接在后面），别的原样；光标处没有链接要插入一段文字时文字取文件名（去掉扩展名）或网址本身。确认后焦点回到正文。
- 卡片开着时选区仍画成选中（`holdSelection`）；没有选区时在光标处画一条竖线（`holdCaret`）。选区菜单与批注浮层让位。

## 插图卡片（输出 54、58）

- 入口：工具栏的图片按钮、斜杠菜单“块”组里的“图片”（都发 `prompt: image`）。只读、此刻不能放图片（代码块里）时不开；卡片开着时光标处画竖线。
- 选定一张图（`insert`）：作品里的图写成相对当前文件的地址（`relativeTarget`），说明取文件名去掉扩展名；网址的图原样，说明取路径最后一段。经 `menus.run('image', {src, alt})` 执行，卡片收起、焦点回到正文。换文档、变只读时卡片关上。
- 列表、搜索、上传与各种状态在 `MarkdownImageCard`（同目录），媒体能力在 `../../media.ts`。

## 表情（输出 62，[`agent/stickers.md`](../../../../../../../../docs/specs/agent/stickers.md) 输出 39 到 43）

- 表情包插件的选择器服务经 `markdownStickerPickerKey` 注入；没有时（没装插件、Lab）没有补全与选择器，工具栏与斜杠菜单也不出“表情”。
- `:` 补全在 `MarkdownStickerMenu`（同目录）。
- 选择器：入口是工具栏的“表情”与斜杠菜单“块”组里的“表情”（都发 `prompt: sticker`）。弹层是 `MarkdownStickerCard`，锚在光标（同插图卡片，按钮收进“⋯”或从斜杠打开时也一样）；开着时选区画成高亮、没有选区时光标处画竖线，选区菜单让位、批注浮层不弹，与注音、链接、插图卡片互斥；换文档、变只读时关上；只读、此刻放不了表情（代码块、行内代码里）时不开。
- 选了一个：经控件的编辑动作 `sticker`（与命令 `nbook.edit.sticker` 同一个实现）插在光标处、记进最近用过；按住 Shift 选的不关，竖线跟到新的光标处；不按 Shift 的关上、焦点回正文。Esc、焦点离开面板时关上，焦点已到别处时不抢回来。

## 批注（输出 28–35）

批注的浮层、“写”的状态与 Ctrl+Alt+M 由 `comments/MarkdownCommentLayer`（同目录 `comments/`）负责，这一层只做两件事：选区菜单的“批注”按钮、右键菜单的“添加批注”调它的 `beginAdd`，块菜单的“批注”调 `beginAddBlock`（文字块先选中自己的文字，再同 `beginAdd`）；注音与双语卡片开着、右键菜单开着时告诉它“不弹”（`blocked`），批注在“写”时让选区菜单不显示（`suspended`）；新批注存下以后（`added`）选区菜单收起，重新选才再出来，取消的照旧回来。

## 正文里的 AI（[`workbench/inline-ai.md`](../../../../../../../../docs/specs/workbench/inline-ai.md)）

- 服务经 `markdownInlineAiKey` 注入；没装那个插件、作者选了“纯手搓”时，选区菜单没有“改写”那一组，Ctrl+J 不响应。
- Ctrl+J（⌘J）与 Ctrl+K 在同一处听：有选区是改写，没有是接着写；已经开着时把焦点放回输入框；开不了（代码块里）时不拦。
- 写作景（`immersive`）里，文末的下一拍带子（`MarkdownAiContinue`，只在深度共创且本章还有没写的拍时画）与左边的拍标（`MarkdownAiBeats`）传送进控件给的 `foot`，跟着正文滚。改稿中、有整章的稿等着定、起稿菜单开着、撤回条还在时带子不画，稿纸底下同时只有一样。
- 从文末的带子或块按钮的 `+` 起稿时，替作者空出来的那一段在稿子没写进正文时收掉，不进撤销历史。
- 整章的稿由 `inline-ai/chapter-paper.ts` 按平常的墨色画进稿纸，没有自己的界面，动作都在“本章剧情”的“稿子”页；`draftLanding`、`draftLanded` 供控件重新读入正文时用。
- 批注卡片的“按批注改写”选中那条批注的字、把意见填进要求（`rewriteFromComment`），不发送；不能用 AI 改稿时不给卡片这个按钮的文字。
- 纸顶的撤回标记（`MarkdownAiSafety`）传送进控件给的 `head`：写作景、可写、历史插件登记过撤回时才读，不看协助程度。
- 按选区决定做什么的快捷键（`Ctrl+J`、`Ctrl+K`）先调 `catchUpSelection`（`dom-selection.ts`）再读选区：机器忙时编辑器的选区会比浏览器的晚一步。
- 选区菜单与改写框是同一块浮层：什么时候在由 `selection-menu.ts` 判断，菜单放进 `inline-ai/MarkdownInlineAi` 的 `menu` 插槽。改写框开着时选区菜单不显示，批注浮层不弹。
- 文末带子上的“留意”与改写框同一条判据（`inline-ai/caution.ts`），看的是带子上的那一拍。

`state:local`：正在写注音、双语还是链接、卡片的预填与有没有移除、链接地址是否混杂、插图卡片与表情选择器开着与否；批注是否在“写”、右键菜单是否开着。
