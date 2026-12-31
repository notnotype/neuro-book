---
标签: [state:local, state:inject]
别名: ["伏笔页", "读者惦记"]
---

# ChapterSeedsPane

“本章剧情”的“伏笔”页：读者惦记什么、这一章的伏笔、久未提起的、到期与待定。

## 布局与交互

- 读者惦记一句，原处改；没写进去时原因留在下面、字不丢。`wants` 为 null（读不到写作指示）时没有这一块。
- 本章伏笔一条一行：名字、写到哪一步，下面三颗点写埋、提、收各在第几章、写了没有。“全书 N”展开别的伏笔，一条条长出来、收回去。
- 久未提起至多 8 条，隔得久的在前。
- 到期与待定列到期的决策与候选、前提变了的目标、保密红线；点了去“待定与约束”定。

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
    here: string;
};
type Emits = {"open-ledger": []; "open-decisions": []};
```

## 隐藏通道理由

- `state:local`：正在改的那句、全书的展开没有。
- `state:inject`：经 `usePlotText()` 取翻译端口。
