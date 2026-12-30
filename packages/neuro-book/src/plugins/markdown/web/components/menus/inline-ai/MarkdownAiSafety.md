---
标签: [state:inject, env:portal]
---

# MarkdownAiSafety

稿纸右上角的撤回标记（[`workbench/inline-ai.md`](../../../../../../../../../docs/specs/workbench/inline-ai.md) 输出 15）：写作助手改过这一章、改动已经存进作品时出现。点开是这一轮的名字、时刻、一起改了几个别的文件，和一个撤回按钮；撤回以后同一个按钮是重做。

它只画宿主给的 `change`、`reverted`、`busy` 与 `problem`，按下发 `toggle`；标记上的圆点改过时是绿色，撤回以后是黄色，旁边的字也跟着换。读哪一轮、撤回的几种结果在 `safety.ts`。`problem` 有值时说明换成原因（`role="alert"`），按钮仍能再按。

按钮用描边的次要样式：它是退路，不是这里要人做的事。

`state:inject`：翻译端口。`env:portal`：说明画在浮层里。
