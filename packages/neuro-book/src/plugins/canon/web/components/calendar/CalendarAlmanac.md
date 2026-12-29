---
标签: [state:inject]
别名: ["年历", "Calendar almanac"]
---

# CalendarAlmanac

一年的全部月份，一月一张小月历（[`plot/timeline-worldlines-ui.md`](../../../../../../../../docs/specs/plot/timeline-worldlines-ui.md) 输出 25）。

- 每张写月名、天数、每一天；第 1 天是朱砂底，写过的日子加粗点墨点，闰年才有的一天是虚线。底下写有几句话用着它，或哪里不对。
- 减号、加号就地改那个月的天数。最后一张虚线卡加一个月。
- 点月名或某一天，回到月历看那里。日子格是给指针的近路，键盘走月名。

## 数据

```ts
type CalendarAlmanacProps = {draft: CalendarDraft; compiled: CompiledCalendar | null; live: boolean; view: CalendarView; marks: readonly DayMark[]; origin: CalendarView | null; why: (prefix: string) => string | null; disabled: boolean};
```

直接改传进来的 `draft`。事件 `open(view)`。

## 隐藏通道理由

- `state:inject`：经 `useCanonText()` 取宿主注入的翻译端口。
