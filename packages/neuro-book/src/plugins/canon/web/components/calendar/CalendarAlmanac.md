---
标签: [state:inject]
别名: ["年历", "Calendar almanac"]
---

# CalendarAlmanac

一年的全部月份，一月一张小月历（[`plot/timeline-worldlines-ui.md`](../../../../../../../../docs/specs/plot/timeline-worldlines-ui.md) 输出 25）。

- 每张浮起白纸月卡左上写两位序号、月名与起始月微标，右上轻巧步进器就地增减那个月的天数；中间 7 列数字矩阵排每一天，月末日轻底微标，故事起始日以强调色圆角印标亮，已有剧情的日子加粗点墨点，闰年才有的一天用虚线轻框。卡底一行淡字同时呈现故事起始日、剧情引用数与闰年天数，或哪里有误。
- 最后一张虚线纸位卡添加月份并标出当前总月数。
- 点月名或某一天，回到月历看那里。日子格是给指针的近路，键盘走月名；悬停与高亮切换消费 `--motion-fast` 与 `--ease-layout`。

## 数据

```ts
type CalendarAlmanacProps = {draft: CalendarDraft; compiled: CompiledCalendar | null; live: boolean; view: CalendarView; marks: readonly DayMark[]; origin: CalendarView | null; why: (prefix: string) => string | null; disabled: boolean};
```

直接改传进来的 `draft`。事件 `open(view)`。

## 隐藏通道理由

- `state:inject`：经 `useCanonText()` 取宿主注入的翻译端口。
