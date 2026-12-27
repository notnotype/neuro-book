---
标签: [state:local, state:inject]
别名: ["时间轴", "Timeline"]
---

# TimelinePage

“时间轴”标签（[`plot/timeline-worldlines-ui.md`](../../../../../../../../docs/specs/plot/timeline-worldlines-ui.md)）：把书里的拍按故事里的时间排开，写时间、对账、改历法、管世界线都在这一页。

## 布局

从上到下：工具条（`TimelineToolbar`）、只读原因与“开着的章讲另一条线”两条提示、中间一格与右栏（`Splitter`）、世界线轨（`WorldlineRail`，有子线才画）。中间一格按状态换：正在看一处问题时是 `TimelineLedger`，刻度是“时段”时是 `TimelineDay`，其余是 `TimelineCanvas`。窄于 760px 时右栏挪到下面、缺省收起，第一次点一拍时打开；作者自己开关或拖宽过以后照作者的尺寸与开关状态保留。

改历法时编辑器换下整页，工具条也不画：历法没存之前，照旧历法排的画布没有意义。没存的草稿放在 `calendar` 里，页面卸载再挂上时有草稿就直接回到编辑器。

## 状态

| 状态 | 样子 |
|---|---|
| 没打开作品 | 居中一句话 |
| 第一次还在读 | 居中“正在读取” |
| 第一次就读不到 | 原因与“重试” |
| 再读失败 | 画面留着，底下写原因与“重试” |
| 断线、别的窗口占着 | 工具条下一条写原因，写入的按钮都停用 |

## 数据

```ts
type TimelinePageProps = {
    reads: CanonReads;
    client: PlotAuthorClient;
    beatsStore: PlotBeatsSharedStore;
    state: TimelinePageState;
    jumps: TimelineJumps;
    activeDocument?: Readonly<Ref<string>>;
    ask?: ShallowRef<TimelineAsk | null>;
    /** 没存的历法草稿放在哪（`web/timeline/calendar-keep.ts`），整个窗口一份；不给就随页面丢掉。 */
    calendar?: CalendarDraftSlot;
    /** 在因果景里是第五个页签：顶上左边让给页签多少像素；工具条与历法编辑的头都按它让开。 */
    lead?: number;
};
```

`activeDocument` 与 `ask` 收的是 ref 本身，不拆开传。`state` 随标签恢复，页面直接改它。读取、选中与写入都在 `web/timeline/desk.ts` 的 `useTimelineDesk` 里建一次，部件只收 `desk`。没有事件与 expose。

## 隐藏通道理由

- `state:inject`：经 `usePlotText()` 与 `useText()` 取宿主注入的翻译端口。
- `state:local`：只有页面宽度这类画面状态。
