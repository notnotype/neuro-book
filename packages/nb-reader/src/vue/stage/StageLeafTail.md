---
标签: []
别名: ["末页收尾区", "Stage Leaf Tail"]
---

# StageLeafTail

阅读舞台的内部零件：单页分页末页的收尾区，上面一条分隔线，下面是作者的话（章有才画）与本章评论、下一章。真实纸面（[`StageSinglePaper`](StageSinglePaper.md)）与离屏测量层（[`StageMeasureLayer`](StageMeasureLayer.md)）共用这一份，分页量出的收尾区高度才和真实的一致。只给 [`ReaderStage`](../ReaderStage.md) 内部用，不对外导出。

## 数据

```ts
props: {
    chapter: ReaderChapterMeta;   // authorNote 与 nextChapterId 决定画哪几块
    isMobile: boolean;
    chapterCommentCount: number;
    showComments: boolean;        // false 时不画本章评论（宿主没有评论能力）
    measure?: boolean;            // 离屏测量用，默认 false
}
emits: {
    "open-chapter-comments": [];
    "next-chapter": [];
}
```

没有插槽与暴露的方法。真实版根带 `data-reader-interactive`（点它不当作翻页或切栏）；`measure` 为真时根、作者的话与两个按钮都不带定位属性，页面上只有真实那一份。
