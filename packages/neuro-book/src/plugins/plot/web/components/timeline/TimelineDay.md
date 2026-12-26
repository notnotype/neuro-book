---
标签: [state:local]
别名: ["一天的钟点", "Day hours"]
---

# TimelineDay

刻度是“时段”时的一天（[`plot/timeline-worldlines-ui.md`](../../../../../../../../docs/specs/plot/timeline-worldlines-ui.md) 输出 32）：竖着是钟点，倒回来重过的一天几遍并排。

## 布局

- 左边是钟点与历法里的时段；每一遍一栏，栏头写是哪条线、第几遍。没有倒回来过的一天只有一栏。
- 折线从触发处绕回落点，落点写成一段区间，旁边写倒回多久、带着什么。
- 换到回溯线时，第一遍里被抹掉的拍划掉、留在原位。
- 两遍都塞不下时（窄），第二遍排在第一遍下面。

## 交互

左右箭头去前后有事的一天；点拍选中。

## 数据

```ts
type TimelineDayProps = {desk: TimelineDesk; narrow: boolean};
```

哪一天在 `desk.state.day`，版面由 `web/timeline/day-layout.ts` 算。没有事件。

## 隐藏通道理由

- `state:local`：滚动位置。
