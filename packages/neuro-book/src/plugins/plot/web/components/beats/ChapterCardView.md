---
标签: [state:inject]
别名: ["单独摆着的卡", "浮卡"]
---

# ChapterCardView

从“本章剧情”里拿出来单独摆着的一张卡：登记成只在写作景里用的视图 `nbook.plot.chapter-*`（`plot/shared/sidebar.ts`），整扇浮窗就是那张卡。窗停在哪、怎么拖、Escape 与“收回”归工作台（[`ui/workbench-shell`](../../../../../../../../docs/specs/ui/workbench-shell.md) 输出 46）。

- 和面板、别的几扇看同一份（`use-chapter-plot.ts` 的 `useSharedChapterPlot`）：换章一起换，展开着的条目、选着的人、写到一半的字都是一份。面板关了它照常。
- 跟着正文走，没有换章的地方。分屏开着两章时窗头写内容是哪一章的：读下一章时内容还是上一章的，头也还是。
- 节拍浮窗与面板里一样，单行 44px 卡头写“节拍”与“N 条 · 已写 M”（空章“0 条”），细纲写“细纲”与条数；节拍浮窗包含每条下的作者注释与整章注释。
- 节拍浮着时拆粗纲没拆成，卡顶下面画 [`ChapterSplitStrip`](ChapterSplitStrip.md)，带“再试一次”；粗纲也单独摆着时归粗纲那扇。
- 节拍这扇窗底下写刚做了什么、给“撤回”，没做过什么时不占地方。焦点在窗里、不在输入框时 Ctrl/Cmd+Z 撤回。
- 点到别的卡里的东西：那张卡也浮着就在它那扇窗里看，叠着就翻到面板的那一页，面板关着先打开。
- 没有可画的（在场不到两个人、没有保密的事、没有到期的事）写一句话；没有章可看、读不出来也有窗头，拖得动、收得回。

## 数据

```ts
type Props = {
    card: PlotCard;
    reads: CanonReads;
    client: PlotAuthorClient;
    beatsStore: PlotBeatsSharedStore;
    activeDocument: Readonly<Ref<string>>;
    visibleChapters?: Readonly<Ref<readonly string[]>>;
    /** 几张卡此刻怎么摆，和面板用同一个对象。 */
    places: CardPlaces;
    onOpenCausalNet: (beatId: string) => void;
    onOpenArrange: (chapterId: string) => void;
    onOpenChapter?: (chapterId: string, spot?: ProseSpot) => void;
    onOpenEntry?: (entryId: string) => void;
    onOpenLedger: () => void;
    onOpenDecisions: () => void;
    onOpenModels: () => void; // 没拆成的说明里点“去设置”
    firstChapter?: FirstChapter | null;
    /** 这张卡自己多高。 */
    onFit?: (height: number) => void;
};
```

## 隐藏通道理由

- `state:inject`：经 `usePlotText()` 取翻译端口；卡还从 `CARD_FRAME`（`web/beats/card-frame.ts`）读自己画在面板里还是浮窗里。
