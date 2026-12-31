---
标签: [state:props]
别名: ["发给写手的内容"]
---

# ChapterBriefCard

细纲下面的“发给写手的内容”：一张收着的纸卡，点开就照现在的剧情拼好写前简报。样子在 [`ChapterBrief`](ChapterBrief.md)，取数在 `beats/chapter-loop.ts` 的 `useChapterBrief`，由 [`ChapterCheatView`](ChapterCheatView.md) 拿着。

## 布局与交互

- 点开时没拼过、上次没拼成、或拼好以后剧情又变过，就拼一次。开着的时候剧情又变，只写明不是最新的，不把作者正在读的换掉。

## 数据

```ts
type Props = {
    state: ChapterBriefState;
    /** 一拍的原话；认不出为 null。原话没给写手的那几拍靠它写出来。 */
    beatText?: (beat: string) => string | null;
};
/** v-model:open */
```
