---
标签: [state:local]
验证入口: StatsPageR1
---

# FitHeatmap

w00053 t09 静态稿：放得下才画的日历热力图。一列一周、周一在上，最后一列是今天所在的周。容器够宽时格子在 10 到 13 像素之间缩放、画满 53 周；不够时格子固定 10 像素，从左边裁掉早的周，标题写“近 N 周”。星期标签固定在左边一列。深浅是强调色按比例叠在面板上，四档加“没数”“为零”两种空格。悬停是原生提示。

```ts
type Props = {
    today: LocalDay;
    /** 每一格的档位与悬停文字。 */
    cell: (day: LocalDay) => {level: HeatLevel; label: string};
    legend: {none: string; zero: string};
    /** 传 0 表示画满了一年，否则是画出来的周数。 */
    title: (weeks: number) => string;
};
```
