---
标签: [state:inject]
别名: ["粗纲底栏", "草稿底栏"]
---

# ChapterDraftDock

粗纲的底栏内容：存了没有，没存上时写原因并能再存一次，读不出来时能再读。叠着的与单独摆着的粗纲共用。外框是 `chapter-plot.css` 的 `.cp-dock`，由放它的一方画。

存得快（半秒以内）不写“正在存”，写上以后停下来片刻才换回“已自动保存”：一直写着时不来回换字。没存上、读不出来马上写。

一个字都没写时：这一章也没有节拍写“这一章还是空白”，有节拍（`hasBeats`）写“粗纲还没写”。

粗纲在别处也改过时这里只写“还没存”，选留哪一份在它上面的 [`ChapterDraftClash`](ChapterDraftClash.md)。

## 数据

```ts
type Props = {drafts: Pick<ChapterDrafts, "slot" | "flush" | "open">; chapterId: string; hasBeats?: boolean; reason: (failure: CanonFailure) => string};
```

没有事件、插槽与 expose；再存、再读直接叫 `drafts`。

## 隐藏通道理由

- `state:inject`：经 `usePlotText()` 取翻译端口。
