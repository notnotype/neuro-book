---
标签: [state:inject]
别名: ["作者的话", "Stage Author Note"]
---

# StageAuthorNote

阅读舞台的内部零件：章末的“作者的话”。只给 [`ReaderStage`](../ReaderStage.md) 内部用，不对外导出。

## 数据

```ts
props: {
    note: string;
    /** scroll：滚动章末；compact：单页末页；spread：对开的“本章完”页 */
    variant: "scroll" | "compact" | "spread";
    isMobile: boolean;
    measure?: boolean;   // 离屏测量用：不带 data-reader-author-note
}
```

没有事件、插槽与暴露的方法；attrs 落在根 `aside`，根带 `data-reader-author-note`（`measure` 时不带）。标题不可选中，正文可选中。

## 布局

滚动版右侧让出段评气泡轨道的宽度，手机上不让；单页版与正文同宽、下边距小；对开版限宽 32em、不带外边距。
