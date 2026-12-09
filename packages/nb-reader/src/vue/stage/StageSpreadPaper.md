---
标签: [state:inject]
别名: ["对开纸面", "Stage Spread Paper"]
---

# StageSpreadPaper

阅读舞台的内部零件：双页对开模式的纸。左右两叶并排，各有页眉、块列表与页脚页码；首页的左叶有章扉。章末是奇数页时右叶没有页，画“本章完”、作者的话、本章评论与下一章。只给 [`ReaderStage`](../ReaderStage.md) 内部用，不对外导出。

## 数据

```ts
props: {
    chapter: ReaderChapterMeta;
    pair: SpreadPair;                // 当前对开页，右页可为 null
    folioStyle: "centered" | "left";
    view: StageBlockView;
    chapterCommentCount: number;
    direction: "next" | "prev";
    flipKey: number;                 // 翻页序号，作过渡的 key
}
emits: {
    "open-paragraph-comments": [paragraphKey: string];
    "open-chapter-comments": [];
    "next-chapter": [];
}
```

没有插槽与暴露的方法。两叶分别带 `data-reader-leaf="left"` 与 `"right"` 和 `data-leaf-overflow`；各叶的正文带 `data-reader-prose`；“本章完”区带 `data-reader-interactive`。只在容器宽度够、评论抽屉关着时才会用到（宽度判断在舞台外，由 `effectiveMode` 给出），所以不考虑手机。

## 过渡

翻页时整对左右一起沿翻页方向平移 16px 并淡入淡出，减弱动效偏好下只淡入淡出；过渡 key 是翻页序号。
