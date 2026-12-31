---
标签: [state:inject]
别名: ["草稿底栏"]
---

# ChapterDraftDock

草稿的底栏内容：存了没有，没存上时写原因并能再存一次，读不出来时能再读。纸卡里的草稿面与单独摆着的草稿共用。外框是 `chapter-plot.css` 的 `.cp-dock`，由放它的一方画。

存得快（半秒以内）不写“正在存”，写上以后停下来片刻才换回“草稿已存”：一直写着时不来回换字。没存上、读不出来马上写。

草稿在别处也改过时这里只写“还没存”，选留哪一份在它上面的 [`ChapterDraftClash`](ChapterDraftClash.md)。

## 数据

```ts
type Props = {drafts: Pick<ChapterDrafts, "slot" | "flush" | "open">; chapterId: string; reason: (failure: CanonFailure) => string};
```

没有事件、插槽与 expose；再存、再读直接叫 `drafts`。

## 隐藏通道理由

- `state:inject`：经 `usePlotText()` 取翻译端口。
