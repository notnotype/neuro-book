---
标签: [state:inject]
别名: ["对开收尾屏", "Stage Spread End"]
---

# StageSpreadEnd

阅读舞台的内部零件：双页对开的“本章完”屏，居中画“本章完”字样、作者的话（章有才画）与本章评论、下一章。画在这一章第一个没有页的叶上：奇数页时是最后一对的右叶，偶数页时是末尾章末对的左叶（位置规则见核心 `SpreadPair`）。只给 [`StageSpreadPaper`](StageSpreadPaper.md) 内部用，不对外导出。

## 数据

```ts
props: {
    chapter: ReaderChapterMeta;   // authorNote 与 nextChapterId 决定画哪几块
    chapterCommentCount: number;
    showComments: boolean;        // false 时不画本章评论（宿主没有评论能力）
}
emits: {
    "open-chapter-comments": [];
    "next-chapter": [];
}
```

没有插槽与暴露的方法。根带 `data-reader-interactive`（点它不当作翻页或切栏）。对开的收尾屏没有块，不会压住正文，所以分页不为它留高度。
