---
标签: [state:props]
别名: ["发给写手的内容"]
---

# ChapterBriefCard

细纲卡下面的“发给写手的内容”：翻到细纲页就照现在的剧情拼好写前简报，不用点。样子在 [`ChapterBrief`](ChapterBrief.md)，取数在 `beats/chapter-loop.ts` 的 `useChapterBrief`，由 [`ChapterCheatView`](ChapterCheatView.md) 拿着。

## 布局与交互

- 看得见（`active`）时没拼过就拼；收着时剧情又变过就重拼，开着时只写明不是最新的，不把作者正在读的换掉。同一份剧情自动只试一次，没拼成的等作者点“再试一次”。

## 数据

```ts
type Props = {
    state: ChapterBriefState;
    /** 一拍的原话；认不出为 null。原话没给写手的那几拍靠它写出来。 */
    beatText?: (beat: string) => string | null;
    /** 此刻看得见：看不见时不拼。 */
    active?: boolean;
    /** 渲染模式：card 独立整卡（默认）、bar 一行入口条、drawer 面板内抽屉。 */
    mode?: "card" | "bar" | "drawer";
};
/** v-model:open */
```
