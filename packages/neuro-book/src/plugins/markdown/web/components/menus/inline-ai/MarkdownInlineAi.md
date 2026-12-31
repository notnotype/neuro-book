---
验证入口: EditorGroup
标签: [state:local, state:inject]
---

# MarkdownInlineAi

选区菜单与改写框的一层，连同刚采纳后的撤回条（[`workbench/inline-ai.md`](../../../../../../../../../docs/specs/workbench/inline-ai.md)）。两者是同一块 `float/MarkdownFloat`：改写框打开着就画改写框，否则 `menuOpen` 时画 `menu` 插槽。没装正文 AI（`service` 为 null）时只剩选区菜单。

一次改稿的先后在 `session.ts`；改动怎么算、怎么写进文档在 nb-markdown 的 `inline-draft.ts`，正文里只把要改的字画成选中，接着写时画一条竖线。

## 交互

- 入口：Ctrl+J（⌘J，由 `MarkdownMenus` 听键）、选区菜单的“改写”与它小箭头里的五条预设（`act`）。预设在改写框与小箭头里一样对待：只把话写进输入框，等作者回车或点“生成”。
- 改写框里按 Ctrl+J 把焦点放回输入框；Esc 退一步：预设清单开着时先收清单；正在写时停下，写要求时取消，对照时放弃。
- 改写时取消或放弃，选区还在，改写框变回选区菜单（发 `resume`）；接着写时直接收起。
- 采纳、放弃、取消、撤回以后焦点回到正文。接着写的稿采纳后末尾在视野外时滚过去，改写不滚。
- 打开时为了露出来滚过稿面的，放弃、取消时滚回去；作者自己滚过（滚轮、触摸、拖滚动条、翻页键）就留在原地。
- 换文档、变只读、改成“纯手搓”、原文被别处改动：这一次作废，正在写的请求停下。
- “转交写作搭子”只在小箭头里，执行 `nbook.agent.reference-files`，把这一章作为引用放进输入框，不发送。
- 本章参考（`chapter.ts`）每次生成都全带上，界面上不提。

## 状态之间

菜单与改写框、改写框的几张之间由浮层变形，见 `float/MarkdownFloat.md`。撤回条淡入并上移 6px，收起时反过来；减弱动效时直接出现。采纳后写进正文的几处底色亮一下再褪掉。

`state:local`：预设清单开着没有、滚之前停在哪。`state:inject`：翻译端口。

宿主给 `chapter`（这一章的参考，`chapter.ts`）与 `enabled`；一次改稿收尾时发 `done`，带着有没有写进正文。
