---
标签: [state:inject, state:local]
别名: ["历法年条", "Calendar year bar"]
---

# CalendarYearBar

月历与年历共用的一条（[`plot/timeline-worldlines-ui.md`](../../../../../../../../docs/specs/plot/timeline-worldlines-ui.md) 输出 25）：正看哪一年、一年几个月、平年闰年各几天，和对全年做的事。

## 布局

左边前一年、年名、后一年收在轻浮步进胶囊里，接着写月数与天数，这一年属于哪种就以浅底标签标出；右边是跳到起始日、统一每月天数、添加月份。`tiles` 时整条舒展为浅浮纸条容器，下面排各月小卡：月名、平年天数、闰年天数；未选中月份轻透无底线，选中月份浮起为白纸片并以强调色底部微条点亮；有故事起始日的标强调色微章，有剧情的点墨点，有错或有日子放不下的标警示。各月排成一样满的几排，不剩孤零零一格；悬停与选中切换底色、边框与投影均消费 `--motion-fast` 与 `--ease-layout`，底部比例条形变消费 `--motion-move`。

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
