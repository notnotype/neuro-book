---
标签: [state:inject]
别名: ["节拍这张纸"]
验证入口: ChapterCheatView
---

# ChapterBeatsLeaf

节拍这张纸里写的：作用与字数（[`ChapterMetaOf`](ChapterMetaOf.md)）、一条条节拍与紧跟在对应节拍下的作者注释（[`ChapterItemList`](ChapterItemList.md) + [`ChapterNotes`](ChapterNotes.md)）、末尾“记一条”，以及有整章注释/历史组注释/无主注释时画在卡底的整章注释区（空时不占位）。后台汇总读失败时在卡底提示“作者注释暂时没读出来”并给“重试”，不让作者以为注释丢了；刚更新过的节拍经 `plot.lit` 温和亮一下渐隐。正在拆粗纲时最上面是进度（[`ChapterSplitProgress`](ChapterSplitProgress.md)），节拍下面是冒出来的几条（[`ChapterSplitLines`](ChapterSplitLines.md)），这时没有“记一条”，写到一半的除外。只把共用的那一份接上去，面板里与单独摆着时各画一次。

## 数据

```ts
type Props = {plot: ChapterPlot; chapterId: string};
```

## 隐藏通道理由

- `state:inject`：经 `usePlotText()` 取翻译端口。
