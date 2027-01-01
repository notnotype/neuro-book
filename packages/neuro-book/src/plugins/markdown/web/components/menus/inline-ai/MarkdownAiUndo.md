---
标签: [state:inject]
---

# MarkdownAiUndo

刚收下、刚全部退回改稿后浮在稿纸底缘的一条（[`workbench/inline-ai.md`](../../../../../../../../../docs/specs/workbench/inline-ai.md) 输出 9）：能一步撤回，按键写在按钮上。一轮收下了几处（`places`）时写明几处，撤回时一起退；若有批注因没改到原本标出的字而留着未处理（`untouchedComments > 0`），在同一行短促补一句“还有 N 条没改到标出的字，留着”，不另加一块界面。`kind="chapter"` 写“已写进正文”，按钮是“撤回正文”；给了 `matched` 时接着写对上几条，能撤的另有“撤回对上”（发 `undo-match`），`places` 为 0 时只写这一句。全部退回时（`dropped` 是退了几处）写明已退回，“找回改稿”发 `restore`；前面收下过几处的，两样都写、都有。留多久、什么时候作废由宿主管（`session.ts`）；指针停在上面时发 `hold: true`，移开发 `hold: false`，宿主据此停下与重新计时。按下按钮不夺正文的焦点。

`state:inject`：翻译端口。
