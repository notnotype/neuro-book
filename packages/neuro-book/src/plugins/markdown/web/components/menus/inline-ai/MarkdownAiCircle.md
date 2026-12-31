---
标签: [state:local, state:inject, env:global]
---

# MarkdownAiCircle

写要求时作者又选了别的字，贴着它出一枚“圈上一起改”（[`workbench/inline-ai.md`](../../../../../../../../../docs/specs/workbench/inline-ai.md) 输出 17），按键写在上面。点它发 `circle`，圈不圈得上由宿主管。

- 摆法与选区菜单相同（`float/place.ts` 的 `placeMenu`）：在选中的字上面，放不下翻到下面，跟着正文滚。
- 焦点在正文里、选区里有字、不在已经圈着的一处里面时才出；鼠标还在拖选时不出。按下不夺焦点。
- 淡入淡出走 `--motion-fast`。

`state:local`：出不出。`state:inject`：翻译端口。`env:global`：在 `window` 上听松开鼠标，卸载时撤下。
