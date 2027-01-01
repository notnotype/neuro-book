---
标签: [state:inject]
---

# MarkdownAiHandle

贴在编辑区底边正中的半圆小拉手（[`workbench/inline-ai.md`](../../../../../../../../../docs/specs/workbench/inline-ai.md) 输出 3）：平时收在底边，点一下升起底部的行内编辑器，打开后随框一起升到框的顶边正中、箭头翻下，并与底框共用同一套面色和 1px 描边（输入框聚焦时由 `focused` 同步高亮描边）；再点或按 Esc 收回原处。有未处理批注时轻轻显示条数，有收起的改稿时亮一粒绿点。

按下按钮阻止默认行为，不清空正文里的选区。可键盘 Tab 走到，带 `aria-expanded` 与可访问名称。

`state:inject`：翻译端口。
