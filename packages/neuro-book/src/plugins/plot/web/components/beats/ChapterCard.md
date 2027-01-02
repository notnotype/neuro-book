---
标签: [state:local, state:inject]
别名: ["本章剧情的卡", "纸卡"]
验证入口: ChapterCheatView
---

# ChapterCard

“本章剧情”里的一张纸卡，同一份内容有三处画法：

- **在面板里**：一摞里的一张。能单独摆时卡头右端有淡淡的六点提手，指着变深、悬停写着能拖出来，触屏上一直看得清；按住头就拿起来，手里的就是这张卡（起拖由工作台按头上的 `data-scene-detach` 认，按 `data-scene-card` 量它的位置）。
- **在外面**：面板里换成一行（[`ChapterCardAway`](ChapterCardAway.md)）。点按钮拿出、收回时卡与那一行一收一放；用手拿起、放回时面板已经让出一样高的地方，不再动一次。
- **在自己的浮窗里**：它就是整扇窗。头拖得动窗（`data-window-drag`），右端给工作台的“收回”让位；内容多了自己滚。没拉过大小时经 `CARD_FRAME.fit` 报自己多高，窗跟着长。头、内容的间距和在面板里一样，宽也一样：拿起来的那一刻看不出换了一处画。条数先停在原处，再随窗口按钮淡入往左让（`chapter-plot.css` 的 `[data-window-drag]`）。滚动的元素标着 `data-window-scroll`，放回去时工作台先把它滚回开头。分屏开着两章时头上写章名（`CARD_FRAME.chapter`）。

## 数据

```ts
type Props = {card: PlotCard};
// 插槽：head（头里的字与按钮）；sheet（整个头自己画，把给的 attrs 写到头的根元素上）；default；foot（只有浮着时画的底行）。
```

## 隐藏通道理由

- `state:local`：量到的高，只用来让出地方与放动效。
- `state:inject`：经 `usePlotText()` 取翻译端口；卡还从 `CARD_FRAME`（`web/beats/card-frame.ts`）读自己画在面板里还是浮窗里。
