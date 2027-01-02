---
标签: [state:inject, env:timer]
别名: ["拆分进度"]
验证入口: ChapterCheatView
---

# ChapterSplitProgress

拆粗纲时纸卡标题下面的一行：在做哪一步或已拆出几条，右边是过了几秒。合同见 [`plot.split`](../../../../../../../../docs/specs/plot/split.md) 输出 10。上边一道墨色来回洇开，减弱动效时不动。

## 数据

```ts
type Props = {
    since: number | null; // 开始的时刻；正在写进节拍时为 null，不再数秒
    count: number;
    update: boolean; // 这一章拆过，写“正在比对”
    held?: boolean; // 这次还没开，前一次还在停
};
```

## 隐藏通道理由

- `state:inject`：经 `usePlotText()` 取翻译端口。
- `env:timer`：经 `useSecondClock` 每秒走一格。
