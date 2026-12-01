---
标签: [state:local]
---

# StatsPageR1

w00053 t09 第 1 轮静态稿：编辑区里的“统计”标签页改版。顶上是“写作”“模型用量”两个分页与一个管整页的时间范围（近 7 天、近 30 天、近一年、全部）。

- 写作：四个关键数（今天、连续写作、范围净增、单日最高），近一年的热力图（放不下时从左裁掉早的周，不横向滚动），净增条形（净减用暖色、加平均线），按作品的净增，周几写得多。
- 模型用量：四个关键数（估算费用、Token、缓存命中、最常用），按每天 token 的热力图，按模型分色的堆叠条形（可切 Token、费用、请求），Token 与费用的占比条，带合计行的用量表。

样本写死在 `samples.ts`（今天是 2026-11-28），悬停只有原生提示与图表的提示框，不接统计的只读接口。坐标图用 ECharts（`charts.ts`、`DraftChart.vue`），热力图是 `FitHeatmap.vue`。

```ts
type Props = {
    /** 哪个分页；默认 "writing"。 */
    tab?: "writing" | "models";
    /** 时间范围，页面里也能切；默认 "30d"。 */
    range?: "7d" | "30d" | "1y" | "all";
    /** 样本；默认 "typical"。 */
    data?: "typical" | "sparse" | "empty";
    /** 模型图按什么画；默认 "tokens"。 */
    metric?: "tokens" | "cost" | "requests";
};
```
