---
标签: [state:local, state:inject]
别名: ["伏笔页", "读者惦记"]
---

# ChapterSeedsPane

“本章剧情”的“伏笔”页：读者惦记什么、这一章的伏笔、久未提起的、到期与待定。

## 布局与交互

- 读者惦记一句，原处改，回车存；没写进去时原因留在下面。写到一半的字（`typed`）由宿主按章留着，换页、换章都不丢。`wants` 为 null（读不到写作指示）时没有这一块。
- 本章伏笔与久未提在一张卡里。伏笔一条一段：名字（点了打开账本）、写到哪一步，下面三颗点写埋、提、收各在第几章、写了没有。“全书 N”展开别的伏笔，一条条长出来、收回去。
- 久未提起排在后面，至多 8 条，隔得久的在前，写上次在哪一章提起。
- 到期与待定列到期的决策与候选、前提变了的目标、保密红线；点了去“待定与约束”定；没有时整块不出现。
- 这一章什么都没有时合成一张只有一句话的纸，“记一句”还在。

## 数据

```ts
type Props = {
    data: SeedReads | null;
    phase: ReadPhase;
    decisions: readonly AuthorDecisionItem[];
    wants: string | null;
    /** 返回没写成的原因，写成了是 null。 */
    saveWants: (text: string) => Promise<string | null>;
    blocked?: string | null;
    chapterNo: (chapter: string) => string;
    /** 一章整个的叫法，带章名。 */
    chapterTitle: (chapter: string) => string;
    /** 读者惦记写到一半的字；没在写时为 null。 */
    typed?: string | null;
    /** 单独摆着的那一扇里只画这一张；没东西可画时写一句话。 */
    only?: "wants" | "seeds" | "due" | null;
};
type Emits = {"update:typed": [words: string | null]; "open-ledger": []; "open-decisions": []};
```

## 隐藏通道理由

- `state:local`：全书的伏笔展开没有、存的结果。
- `state:inject`：经 `usePlotText()` 取翻译端口。
