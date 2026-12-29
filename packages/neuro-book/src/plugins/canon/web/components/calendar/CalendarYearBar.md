---
标签: [state:inject, state:local]
别名: ["历法年条", "Calendar year bar"]
---

# CalendarYearBar

月历与年历共用的一条（[`plot/timeline-worldlines-ui.md`](../../../../../../../../docs/specs/plot/timeline-worldlines-ui.md) 输出 25）：正看哪一年、一年几个月、平年闰年各几天，和对全年做的事。

## 布局

左边前一年、年名、后一年，接着写月数与天数，这一年属于哪种就在哪种下面画线；右边是回到第 1 天、统一天数、加一个月。`tiles` 时下面再排各月：月名、平年天数、闰年天数，一条短线按天数比长短；有第 1 天的盖“起”，写过日子的点墨点，有错或有日子放不下的换成警示。各月排成一样满的几排，不剩孤零零一格。

## 状态与交互

- 点年名打开小窗，按纪年（或不写纪年）填年数，改一下就翻过去。
- 统一天数把每个月改成同一个数，闰年多出的几天照旧；框里按回车就改好并关上；做完能撤销。
- 点一个月翻到那个月。

## 数据

```ts
type CalendarYearBarProps = {draft: CalendarDraft; compiled: CompiledCalendar | null; view: CalendarView; marks: readonly DayMark[]; origin: CalendarView | null; why: (prefix: string) => string | null; disabled: boolean; tiles: boolean};
```

直接改传进来的 `draft`。事件 `update:view`。没有读得成的历法时不能换年。

## 隐藏通道理由

- `state:inject`：经 `useCanonText()` 取宿主注入的翻译端口。
- `state:local`：两个小窗开没开、里面正填着的数。
