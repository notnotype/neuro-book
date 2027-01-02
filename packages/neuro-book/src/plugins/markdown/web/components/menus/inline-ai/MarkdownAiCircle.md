---
标签: [state:local, state:inject, env:global]
验证入口: EditorGroup
---

# MarkdownAiCircle

框开着时作者又选了别的字，贴着它出一枚“也说说这几个字”（[`workbench/inline-ai.md`](../../../../../../../../../docs/specs/workbench/inline-ai.md) 输出 17），按键写在上面。点它发 `circle`，引用得上与否由宿主管。

- 在选中的字上面，放不下翻到下面，跟着正文滚；不压着改写框（`card`），选区紧挨着框时换到另一边（`float/place.ts` 的 `placePill`）。
- 焦点在正文里、选区里有字、不是正好选着已经圈的一处时才出（在圈着的字里再选一小段，圈上就换成那一小段）；鼠标还在拖选时不出。按下不夺焦点。
- 淡入淡出走 `--motion-fast`。

`state:local`：出不出。`state:inject`：翻译端口。`env:global`：在 `window` 上听松开鼠标，卸载时撤下。
