---
标签: [state:local, state:inject]
别名: ["写作提醒", "Chapter Vellum", "页边薄纸"]
---

# ChapterVellum

页边的写作提醒：盖在稿面右缘的一张薄纸，写这一章的保密、知情、要留意的事、伏笔与拍。登记成页边薄纸 `nbook.plot.chapter-vellum`（贡献点 `workbench.margin-sheets`），写作景用顶栏的“写作提醒”开合。跟着正在编辑的章走。

纸的底色、宽度、位置与进出由放它的页边管（[`MarkdownCommentMargin`](../../../../markdown/web/components/menus/comments/MarkdownCommentMargin.md) 的 `sheet` 插槽），这里只画纸上的字，铺满给它的地方。

## 布局与交互

自上而下：

- **头**：“写作提醒 · 第 2 章”与关闭按钮（发 `close`）。
- **只看与谁有关**：“全部”和这一章在场的人，排成一行页签；一个人都没有时不画。选了人时，秘密只留他知道多少，拍只留有他的；伏笔与要留意的事说的是整章，一直在。换到没有这个人的章时按全部看，换回来仍是他。
- **写前简报与章节体检**（[`ChapterLoop`](ChapterLoop.md)）：与“本章剧情”里的同一块，和条目之间一道细线，跟条目一起滚；选了人也一直在。
- **条目**：一列，之间一道细线，没有卡片底色，也没有左侧色条。次序是：
  1. **保密**：有保密要求的秘密，每人一行写他知道、怀疑、误信还是蒙在鼓里，误信的写出他相信的是什么（楷体）；
  2. **知情不一**：读者与人物知道得不一样的秘密，写法同上；人人知道得一样的不列；
  3. **要留意**：到期未定的决定、前提变了的拍、保密红线（已经按秘密列过的不再说一遍）；
  4. **伏笔**：在本章是什么、写没写；**久未提起**的写隔了几章；
  5. **第几拍**：一句话、归在哪一场、写没写，小圆点是视角色。

正文行下已经写出来的（谁还不知道、伏笔是哪一步）这里不再列：去掉那几个人的行，剩下的都是知道的人时整条不列；写进正文、行下标着的伏笔也不列。在设置里关掉那一类小字就照旧全列；只在一个标签页里临时藏起来的不算。与行下小字共用一份读取，读不出来时全列。

条目多时在纸里滚动，不跟正文一起滚；底下还有字时末尾淡出。换章、换人回到顶上并淡入（减少动态效果时为 0）。

**只到章为止**：条目说的是这一章，不对到正文的哪一段、哪一句，也不在正文里标出来。

## 数据

```ts
type Props = {
    reads: CanonReads;
    client: PlotAuthorClient;
    beatsStore: PlotBeatsSharedStore;
    /** 正在编辑的文档地址。 */
    activeDocument: Readonly<Ref<string>>;
    /** 哪几类提醒此刻画在正文行下。 */
    inlineNotes?: Readonly<Ref<{knowing: boolean; foreshadow: boolean}>>;
    /** 去设置里配模型（章节体检没有可用的模型时）。 */
    onOpenModels: () => void;
};
type Emits = {(event: "close"): void};
```

没有插槽与 expose。读取与“本章剧情”（[`ChapterCheatView`](ChapterCheatView.md)）共用 `web/beats/chapter-reads.ts`，条目的排法在 `web/beats/chapter-vellum.ts`。

## 状态

- 没有作品、读取中、读不出来（带重试）、编辑的不是章各一句话。
- 换了章还没读到时写“读取中…”，不拿上一章的当这一章的。
- 这一章没有要顾的事时一句话。

## 不支持

在纸上改剧情、点条目跳到正文或别的页面：到“本章剧情”与编排景里做。

## 隐藏通道理由

- `state:local`：只看哪个人。
- `state:inject`：经 `usePlotText()` 取翻译端口。
