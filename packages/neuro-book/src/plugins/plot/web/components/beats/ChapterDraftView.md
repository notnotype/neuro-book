---
标签: [state:local, state:inject]
别名: ["单独摆着的粗纲", "粗纲视图", "草稿视图"]
---

# ChapterDraftView

从“本章剧情”的纸卡里拿出来单独摆的粗纲，登记成工作台视图 `nbook.plot.chapter-draft`。写作景里它停在右岛的下半或自己浮着，怎么拖、怎么记见 [`ui/workbench-shell`](../../../../../../../../docs/specs/ui/workbench-shell.md) 输出 46；IDE 模式里是一个普通视图。合同见 [`plot/author-ui`](../../../../../../../../docs/specs/plot/author-ui.md) 输出 36 的“单独摆”。

## 布局与交互

- **浮着时**（`ownHead`）整扇窗就是那张卡：头自己画（[`ChapterSheetHead`](ChapterSheetHead.md)，页名与字数，分屏开着两章时写章名），里面不再套一张，宽与折行都和叠着时一样。换摆法在窗头右端工作台给的按钮上。
- **停着时**（右岛下半、IDE 模式）头用面板的：标题“粗纲”、分屏开着两章时的章名，场景里还有“摆法”菜单（`web/beats/draft-place.ts`）。面板头没给位置时不画。
- **正文**是一张铺满的纸卡，里面是 [`ChapterDraftLeaf`](ChapterDraftLeaf.md)；字少时点空白处也能写；没拆成、没接模型时顶上是 [`ChapterSplitStrip`](ChapterSplitStrip.md)。底栏是 [`ChapterDraftDock`](ChapterDraftDock.md)，拿着它停在面板上面时收起（面板里的那张卡没有这一行），离开了展开；拆完换成 [`ChapterSplitNote`](ChapterSplitNote.md)，清单与留不留在底栏上面（[`ChapterSplitPanel`](ChapterSplitPanel.md)），别处也改过时上面是 [`ChapterDraftClash`](ChapterDraftClash.md)。
- **看哪一章**与“本章剧情”用同一套（`web/beats/use-chapter-focus.ts`），两块不会各看各的。字、存盘状态与选区在 `chapter-draft-store.ts`，换摆法时都不变。
- 在节拍上点“看原话”，这里选中那一句；点粗纲下面的名字，“本章剧情”翻到对应的那一页（它没开着时打开设定页）。两边经 `web/beats/chapter-cheat-session.ts` 递话。

## 数据

```ts
type Props = {
    reads: CanonReads;
    client: PlotAuthorClient;
    beatsStore: PlotBeatsSharedStore;
    activeDocument: Readonly<Ref<string>>;
    visibleChapters?: Readonly<Ref<readonly string[]>>;
    /** 场景里怎么摆；IDE 模式里为 null，不画“摆法”。 */
    place?: DraftPlace | null;
    headSlots?: Pick<ViewHeadSlots, "title" | "afterTitle" | "end"> | null;
    /** 在浮窗里，头自己画。 */
    ownHead?: boolean;
    onOpenEntry?: (entryId: string) => void;
};
```

没有事件、插槽与 expose。

## 状态

没有作品、读取中、读不出来（带重试）、没有看着哪一章各一句话。

## 隐藏通道理由

- `state:local`：滚动位置只在这个组件里。
- `state:inject`：经 `usePlotText()` 取翻译端口。
