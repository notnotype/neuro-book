---
标签: [state:pure]
验证入口: BotPanelShowcase
别名: ["记忆检索高亮"]
---

# BotFileMatch

“记忆与文件”目录里的一段纯文字（篇名、摘要）。`query` 命中的地方包成 `mark`，大小写不敏感；没有检索词时就是原文。底色用选区色 `--selection-bg`，字色不变。

## 数据

`text` 是要显示的文字，`query` 是检索词，都必填。根是一个 `span`，截断与字号由外面定。
