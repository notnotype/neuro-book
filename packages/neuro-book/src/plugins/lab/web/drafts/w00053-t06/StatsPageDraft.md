---
标签: [state:local]
---

# StatsPageDraft

w00053 t06 第 1 轮静态稿：编辑区里的“统计”标签页。从上到下是汇总与近一年的热力图、时间范围、按天的净增字数条形、按模型的用量表。样本写死在 `samples.ts`（以 2026-11-28 为今天），悬停只有原生提示，不接统计的只读接口。

```ts
type Props = {
    /** “没打开作品”留细框、“没增加”淡底，或反过来；默认 "outline-missing"。 */
    marks?: "outline-missing" | "fill-missing";
    /** 热力图分档：这一年自己的四分位，或固定阈值 500、2000、5000 字；默认 "fixed"。 */
    levels?: "quantile" | "fixed";
    /** 样本；默认 "typical"。 */
    data?: "typical" | "sparse" | "empty";
    /** 条形与用量表的范围，页面里也能切；默认 "30d"。 */
    range?: "30d" | "1y" | "all";
};
```

没有 emits、slots、expose。静态稿，切范围时没有过渡。
