---
标签: [state:inject]
别名: ["细纲这张纸"]
验证入口: ChapterCheatView
---

# ChapterOutlineLeaf

细纲这张纸里写的（[`ChapterOutlinePane`](ChapterOutlinePane.md)）：换章时上一章的变淡、不可点，读到以后整份换上，纸的高跟着走；没有节拍写一句，读不出来写一句、给“重试”。

## 数据

```ts
type Props = {plot: ChapterPlot};
```

## 隐藏通道理由

- `state:inject`：经 `usePlotText()` 取翻译端口；卡还从 `CARD_FRAME`（`web/beats/card-frame.ts`）读自己画在面板里还是浮窗里。
