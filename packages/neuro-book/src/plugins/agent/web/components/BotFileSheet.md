---
标签: [state:local, state:inject]
验证入口: BotPanelShowcase
别名: ["记忆抽页"]
---

# BotFileSheet

`BotFilesPane` 里从右侧滑出的一页：读一篇人设或记忆，或就地改它。

## 布局与交互

- 宽 676px、至多占 86%，窄于 540px 时占满。顶条左边是“目录”与能换篇的篇名菜单（带“第几篇/共几篇”），右边是上一篇、下一篇、“⋯”（在主编辑器中打开、在资源管理器中查看）与唯一的主按钮“编辑”。窄屏不画上下篇按钮，正文末尾仍有。
- 换篇时内容按方向上下错 10px 进来；编辑与阅读互换只淡入淡出，滚动停在同一处。
- 点“编辑”或双击正文换成 `BotFileEditor`，顶条右边换成“取消”“保存”。没改过时“保存”不可点，保存期间两个都不可点。
- 保存成回到阅读，路径那一行后面露一会儿“已保存”。
- 正文用宿主的 Markdown 组件画，不显示开头的 frontmatter。目录里有检索词时，正文里的命中用浏览器的 CSS 高亮标出，不改 Markdown 组件的 DOM。
- 引文是浅底一块、用强调字体，没有左边线与斜体。

键盘操作在 `BotFilesPane`；打开、换篇、退出编辑之后焦点在这一页上。

## 数据

`entry`（开着的一份）、`edit`（没在改时为 null）、`saved`、`bot`、`files`（全部篇目，人设在前）、`query`、`renderers?`。只发一个事件 `action`，类型 `BotFilesAction`（`bot-files.ts`）。

## 隐藏通道理由

`state:local`：翻篇方向与滚动位置，纯界面状态。`state:inject`：界面翻译端口（`useAgentPageText`）。
