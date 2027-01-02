---
标签: [state:inject, state:local]
---

# MarkdownAiUndo

刚收下、刚全部退回改稿后浮在稿纸底缘的一条（[`workbench/inline-ai.md`](../../../../../../../../../docs/specs/workbench/inline-ai.md) 输出 9）：能一步撤回，按键写在按钮上。一轮收下了几处（`places`）时写明几处，撤回时一起退；若有批注因没改到原本标出的字而留着未处理（`untouchedComments > 0`），在同一行短促补一句“还有 N 条没改到标出的字，留着”，不另加一块界面。全部退回时（`dropped` 是退了几处）写明已退回，“找回改稿”发 `restore`；前面收下过几处的，两样都写、都有。留多久、什么时候作废由宿主管（`session.ts`）；带 8 秒线性倒计时进度条（`--status-success`），指针停在上面时发 `hold: true` 并暂停进度条动画，移开发 `hold: false` 并重新开始计时。按下按钮不夺正文的焦点。

## 状态

- **默认 ↔ 悬停**：指针悬停时暂停倒计时进度条（`animation-play-state: paused`），移开时重新起算（递增内部重播键）；减弱动效时隐藏倒计时动画仅保留静态进度底槽。

`state:inject`：翻译端口。`state:local`：悬停暂停态与重播键。
