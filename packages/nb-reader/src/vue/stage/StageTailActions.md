---
标签: [state:inject]
别名: ["末页操作行", "Stage Tail Actions"]
---

# StageTailActions

阅读舞台的内部零件：分页模式末页（单页）与“本章完”页（对开）底部的一行操作：本章评论（带条数）、下一章。只给 [`ReaderStage`](../ReaderStage.md) 内部用，不对外导出。

## 数据

```ts
props: {
    chapterCommentCount: number;
    hasNextChapter: boolean;   // false 时不画“下一章”
    showComments?: boolean;    // false 时不画“本章评论”（宿主没有评论能力）；默认 true
    measure?: boolean;         // 离屏测量用：两个按钮都不带下面的定位属性；默认 false
}
emits: {
    "open-chapter-comments": [];
    "next-chapter": [];
}
```

没有插槽与暴露的方法。本章评论按钮带 `data-paged-chapter-comments`（站点现有的定位约定），下一章按钮带 `data-reader-nav="next-chapter"`。
