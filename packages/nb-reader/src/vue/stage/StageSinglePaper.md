---
标签: []
别名: ["单页纸面", "Stage Single Paper"]
---

# StageSinglePaper

阅读舞台的内部零件：单页分页模式的纸。页眉（桌面）、当前页的一叶：首页有章扉，然后是这一页的块，末页底部有作者的话、本章评论与下一章。只给 [`ReaderStage`](../ReaderStage.md) 内部用，不对外导出。

## 数据

```ts
props: {
    chapter: ReaderChapterMeta;
    sheet: ReaderPageSheet;           // 当前页，由核心的 paginateBlocks 装好
    folioStyle: "centered" | "left";
    view: StageBlockView;
    isMobile: boolean;
    isAtLastPage: boolean;            // 为真时底部画收尾区
    chapterCommentCount: number;
    direction: "next" | "prev";       // 翻页方向，决定过渡往哪边滑
    flipKey: number;                  // 翻页序号，作过渡的 key
}
emits: {
    "open-paragraph-comments": [paragraphKey: string];
    "open-chapter-comments": [];
    "next-chapter": [];
}
```

没有插槽与暴露的方法。叶带 `data-reader-leaf="single"` 与 `data-leaf-overflow`（本页是否有单块超高、页内滚动）；正文列带 `data-reader-track`、`data-reader-prose`；末页的收尾区带 `data-reader-interactive`。页眉写首页的卷名、其余页的章名，手机不画页眉。

## 过渡

翻页时这一叶沿翻页方向平移 16px 并淡入淡出（只动 `transform` 与 `opacity`），减弱动效偏好下只淡入淡出。过渡的 key 是翻页序号 `flipKey`，不是页码：重排（字体加载完成、字号变）换了页内容而序号不变，不会闪一帧空白。

## 注意事项

单块比整页还高时本页是 `overflowScroll`，叶在页内纵向滚动，文字不被裁切。

末页底部的收尾区由 [`StageLeafTail`](StageLeafTail.md) 画。分页已按它的高度给末页留了位置：末页块装得太满时，核心把最后一块挪到新页；挪了仍装不下时本页是 `overflowScroll`，收尾区在页内滚动范围里，不被裁掉。
