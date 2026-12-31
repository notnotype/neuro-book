---
标签: [state:none]
别名: ["节拍这张纸"]
验证入口: ChapterCheatView
---

# ChapterBeatsLeaf

节拍这张纸里写的：作用与字数（[`ChapterMetaOf`](ChapterMetaOf.md)）、一条条节拍与“记一条”（[`ChapterItemList`](ChapterItemList.md)）。正在拆粗纲时最上面是进度（[`ChapterSplitProgress`](ChapterSplitProgress.md)），节拍下面是冒出来的几条（[`ChapterSplitLines`](ChapterSplitLines.md)），这时没有“记一条”，写到一半的除外。只把共用的那一份接上去，面板里与单独摆着时各画一次。

## 数据

```ts
type Props = {plot: ChapterPlot; chapterId: string};
```
