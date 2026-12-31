---
标签: [state:inject]
别名: ["作者注释列表"]
---

# ChapterNotes

挂在同一处（一拍、一组、整章）的几条作者注释（[`ChapterNoteSlip`](ChapterNoteSlip.md)）。细纲页（[`ChapterOutlinePane`](ChapterOutlinePane.md)）与展开的节拍（[`ChapterBeatsLeaf`](ChapterBeatsLeaf.md)）用同一份，两处看到的一样。

## 布局与交互

- 存着的按写下的先后，正新写着的排在后面。来的长出来，走的收掉。
- 新写的一条存下以后是同一张小笺：框在原处变成字，不收掉再长出来（`keyOf`）。

## 数据

```ts
type Props = {
    cards: readonly NoteCard[];
    /** 正新写着、挂在这一处的。 */
    fresh: readonly OpenNote[];
    /** `useOutlineNotes` 的结果：正写着的、怎么写改删都在里面。 */
    notes: OutlineNotes;
    /** 这一处在哪：光标只进点的那一处。 */
    at: "outline" | "beats";
    blocked?: string | null;
};
```

## 隐藏通道理由

- `state:inject`：小笺经 `usePlotText()` 取翻译端口。
