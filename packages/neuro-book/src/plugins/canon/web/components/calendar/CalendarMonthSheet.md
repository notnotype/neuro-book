---
标签: [state:inject, state:local]
别名: ["一页月历", "Calendar month sheet"]
---

# CalendarMonthSheet

一个月的一页月历（[`plot/timeline-worldlines-ui.md`](../../../../../../../../docs/specs/plot/timeline-worldlines-ui.md) 输出 21、23、26）：一天一格、七格一行，月名与天数就地改。

## 布局

浮起白纸卡上承载一页月历：页头是翻月、月名、序号胶囊、天数步进框和这个月的菜单（前移、后移、删除）；下面固定一行写错、放不下的日子或图例，出现与消失时格子不动。日格采用柔和浅纸底嵌入白纸卡，故事起始日与当前选中日以强调色淡底与圆角微章点亮；格子的高度按最长的那个月留，翻月时页脚不跳。页脚收纳进柔和浅底带中，写选中的那天是哪天、写着什么，下面按“查看故事第几天”跳转。日格悬停与选中的底色、描边、投影切换消费 `--motion-fast` 与 `--ease-layout`，新增长出的日格入场消费 `--motion-move`。

## 状态与交互

- 月末之后的虚线格加一天，选中跟到新长出来的那天。刚长出来的一格会落在指针底下，指针没移开、一秒内再点仍算加一天。
- 减一天按页头天数框上的减号。格子里不放减号：窄屏上它会盖住最后一天，点一下就误删。
- 改平年天数时，闰年规则里这个月跟着变同样几天，说明那一行写“闰年同步改为几天”；打字经过的半截数、清空或填 0 再重填都不影响这个差。一个月最多 9999 天。
- 闰年才有的一天是浅金虚线格，在平年里点它会翻到最近的闰年。
- 放不下的日子留在月末之后标红，“扩充本月”把这个月放长到装得下；中间空着的格子点一下也扩到那天。
- 选中的那天可以设为故事起始日。定了故事起始日以后，页脚的数框写着它是第几天，改数就翻过去。故事起始日写得不对时停用，说要先改好。
- 方向键走一天或一行，`Home`、`End` 到月初月末，`PageUp`、`PageDown` 翻月。整张格子只占一个 Tab 停靠点。
- 月名直接在标题处改，后面一支淡铅笔说明它能改，正在改时隐去。
- 只剩一个月时不能删除，菜单里写“至少保留 1 个月”。

## 数据

```ts
type CalendarMonthSheetProps = {draft: CalendarDraft; compiled: CompiledCalendar | null; live: boolean; view: CalendarView; marks: readonly DayMark[]; origin: CalendarView | null; why: (prefix: string) => string | null; uses: (list: "month" | "era" | "period", id: string) => number; disabled: boolean};
```

直接改传进来的 `draft`。事件 `update:view`。`live` 为假表示草稿现在读不成历法：格子按填着的天数画，不能设故事起始日、不能按第几天跳。一页最多画 400 格。

## 隐藏通道理由

- `state:inject`：经 `useCanonText()` 取宿主注入的翻译端口。
- `state:local`：正在打的数、刚长出来的那一格。
