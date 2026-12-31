---
标签: [state:inject]
别名: ["移出前核对"]
验证入口: ChapterCheatView
---

# ChapterAside

移出一条节拍之前，列出它改过的设定会变回什么，等作者确认；没有要核对的时不画。节拍在面板里、单独摆着时都在卡的底下。

## 数据

```ts
type Props = {plot: ChapterPlot};
```

## 隐藏通道理由

- `state:inject`：经 `usePlotText()` 取翻译端口；卡还从 `CARD_FRAME`（`web/beats/card-frame.ts`）读自己画在面板里还是浮窗里。
