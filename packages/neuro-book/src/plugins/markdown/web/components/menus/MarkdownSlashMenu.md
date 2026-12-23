---
验证入口: EditorGroup
标签: [state:local, state:inject]
---

# MarkdownSlashMenu

斜杠菜单（[`workbench/markdown-editing.md`](../../../../../../../../docs/specs/workbench/markdown-editing.md) 输出 10–13）：触发与查询来自 `@notnotype/nb-markdown/editor` 的 `activeSlash`，面板是 nb-ui 的 `SuggestionMenu`，光标留在正文。键盘在 `scroller` 的捕获阶段先拦下（ProseMirror 的处理器在里面），只有菜单开着时才拦。

每项只有图标与名称，不写 Markdown 写法。“块”组里“图片”后面的“表情”只在注入了表情选择器时出现，选了发 `prompt: sticker`（输出 62）。筛选按名称与拼音首字母；`pinyin-pro` 第一次打开时才加载。

给了 `ai`（正文里的 AI 能用，[`workbench/inline-ai.md`](../../../../../../../../docs/specs/workbench/inline-ai.md) 输出 13）时多出起稿的几项：本章没写的拍与“续写下一段”。有没写的拍时它们排在最前，所以打开后直接回车就是按下一拍起稿；没有时只有“续写下一段”，排在内置的几组后面。选了发 `draft`，这时 `/查询` 已经删掉。`open` 告诉菜单层此刻显不显示，文末的续写入口据此让开。

`state:local`：查询、当前项、是否在组字。`state:inject`：诊断出口（拼音库加载失败时记一条）、翻译端口。

## 不支持

“插入”组（引用文件、图片）：命令还没有。
