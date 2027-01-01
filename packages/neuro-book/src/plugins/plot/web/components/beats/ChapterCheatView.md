---
标签: [state:local, state:inject]
别名: ["本章剧情", "剧情联动", "Chapter Plot"]
---

# ChapterCheatView

“本章剧情”：写一章时放在旁边看的剧情。登记成工作台视图 `nbook.plot.chapter-cheat`：写作景里是按需的右岛，可以改成浮窗；IDE 模式里停靠或浮动；编排景里是右岛三个页签中的一页（`ArrangeIsland`）。它跟着正在编辑的章走，左边换章，这里跟着换。

## 布局与交互

- **头**：四个页签（粗纲、细纲、人物、伏笔）与“更多”，合同见 [`plot/author-ui`](../../../../../../../../docs/specs/plot/author-ui.md) 输出 33 到 38。面板头给了位置（`headSlots`）时，标题送进 `title`（只给读屏念）、页签进 `afterTitle`、“更多”进 `end`；没有时画在自己顶上。
- **版面**：四页都是一摞纸卡，标题写在卡里，头、底栏与内容之间不画线，滚动时两头淡出。第一张卡在同一个高度起，左缘和选中页签的浮纸对齐，卡里的字和页签、底栏的字对齐；换页时头与底栏不动。纸卡只有一种边与投影（`chapter-plot.css` 的 `.cp-card`，投影取 nb-ui 的 `--elevation-paper`，边在投影里），单独摆着的粗纲与粗纲冲突的两块也用它；选中的页签是 `nb-ui-plate`。
- **粗纲**：两张叠着的纸，粗纲（[`ChapterDraftLeaf`](ChapterDraftLeaf.md)）与节拍（[`ChapterMetaStrip`](ChapterMetaStrip.md)、[`ChapterItemList`](ChapterItemList.md)）。后面那张从上边露出一截（[`ChapterSheetBack`](ChapterSheetBack.md)），点它、或停在这一页时再点一次页签，就换到前面，按住能直接拖出去单独摆。一条节拍都没有时粗纲后面没有东西。卡头是 [`ChapterSheetHead`](ChapterSheetHead.md)。粗纲能单独摆（`draftPlace`）时，“更多”里有“粗纲的摆法”，卡头能拖出去；拿出去以后（[`ChapterDraftView`](ChapterDraftView.md)）前面只有节拍，点露出来的那一截收回来。下面是章节体检（[`ChapterLoop`](ChapterLoop.md)），从“更多”打开，收起时只藏着。
- **更多**：先是写的时候用的（记一条节拍、记一句作者注释、看发给写手的内容、本章作用与字数、章节体检），再是粗纲的摆法、单独摆、“拆节拍设置…”（给了 `onOpenSplitSettings` 才有），去编排、因果网、伏笔账本、谁知道什么收在“去别处看”里。章名的菜单里每章写这条线讲到几条，看着的写“当前”。
- **细纲**（[`ChapterOutlinePane`](ChapterOutlinePane.md)）跟着节拍变：不在这一页时改了节拍，页签上有一个点；改到的几条亮一下就算看过，整章第一次出现不标（`web/beats/use-touched-beats.ts`）。卡下面是“发给写手的内容”（[`ChapterBriefCard`](ChapterBriefCard.md)），一条节拍都没有时没有。
- **人物**（[`ChapterPeoplePane`](ChapterPeoplePane.md)）、**伏笔**（[`ChapterSeedsPane`](ChapterSeedsPane.md)）。
- **单独摆**（`places`，写作景里才有）：节拍、细纲、人物关系、谁知道什么、在场人物、读者惦记、本章伏笔、到期与待定这八张卡（[`ChapterCard`](ChapterCard.md)）按住头能拿出去各自浮着（[`ChapterCardView`](ChapterCardView.md)），也能从“更多”的“单独摆”里勾，最后一项全部收回。原处留一行，点了收回。节拍拿出去以后粗纲在前；粗纲也单独摆着时两行都在。
- **第一次写一章**时，卡片下面有指引（[`ChapterFirstGuide`](ChapterFirstGuide.md)），四页都有。
- 从人物卡点“本章有 N 条”回到条目，他的亮着、别的变淡；点亮着的以外任何地方、换页或换章就恢复。
- **拆粗纲**：开拆时 `ChapterSplits` 把纸翻到节拍，标题下面是进度（[`ChapterSplitProgress`](ChapterSplitProgress.md)），节拍下面一条条冒出来（[`ChapterSplitLines`](ChapterSplitLines.md)），跟着往下滚，作者自己往上滚了就不跟；停下翻回来。没拆成、没接模型时标题下面是 [`ChapterSplitStrip`](ChapterSplitStrip.md)。规则见 [`plot.split`](../../../../../../../../docs/specs/plot/split.md) 输出 10 到 12。
- **底栏**同一时间只说一件事，先后定在 `web/beats/use-dock.ts`。左边写着手头这一张的状态：节拍写几条、写了几条，刚改过时写做了什么与“撤回”；粗纲写存了没有、没存上的原因、拆到哪了（[`ChapterDraftDock`](ChapterDraftDock.md)）。拆完换成 [`ChapterSplitNote`](ChapterSplitNote.md)，它的清单与“留不留”在底栏上面（[`ChapterSplitPanel`](ChapterSplitPanel.md)）；拆的时候翻到哪一面都看得到进度；看着节拍而粗纲有了新内容时，这里当场给“更新节拍”。右边是接着做的那一步（有节拍时“去看细纲”，没有时“先手记节拍”；粗纲写了字以后由 `ChapterDraftDock` 给），没有接得上的就不画按钮。细纲页的那一步是“写正文”（正文写过一部分时叫“继续写正文”），旁边的小箭头里另有“写完再审修”；正文里可能写过几条、还没对过时，主按钮是“对上正文”，“继续写正文”收进小箭头，对过了、还有没认出来的时小箭头里也有“对上正文”；点了就在稿纸上写，稿纸开着别的章时先打开这一章。写着、审着、正在对、等作者收下、没写成时按钮收起，左边写一句到了哪一步，停、收下、退回都在稿纸底部的框里；节拍都写进正文了也写一句。刚对完时写对上几条，旁边是“撤回对上”，正文再变才收走；有设定变化没生效时写几条，按钮是“再试一次”；这几句粗纲页也写。人物、伏笔与空着的细纲没有底栏。粗纲在别处也改过时，底栏上面列出两边不一样的那一段等作者选（[`ChapterDraftClash`](ChapterDraftClash.md)），哪一页、哪一张都在；粗纲单独摆着时这两样都跟着它走，这里不再写。移出一条要改设定时，在那一条里列出来等作者确认（[`ChapterAside`](ChapterAside.md)）。拆的时候跟着滚在 `web/beats/use-split-live.ts`。
- 焦点在面板里、不在输入框时，Ctrl/Cmd+Z 撤回、加 Shift 重做。按钮与按键是同一串，能一步步往回退。写入或撤回拿掉了焦点所在的那一行时，焦点回到面板自己身上（`web/beats/keep-focus.ts`），接着按还有反应。撤销栈是几处共用的，栈顶是在这里做的才有“撤回”。
- 写到一半的字不丢：正改着的一句在换章、换页、关面板时存进它自己那一章；“记一条”“不能说破”“读者惦记”没存的字按章留在 `chapter-cheat-session.ts`，重开面板还在；这几样连同正改着的一句在本机也留一份（`typing-keep.ts`），刷新、关页以后还在。输入法选字时的回车、Esc、Ctrl+回车都不算（`web/beats/composing.ts`）。
- 刚新建的一章打开后，光标直接进粗纲。
- 编辑的不是章、也没有看过哪一章时，列前几章供选。编辑的文档换成不是章的标签时留着上一次的章；这时在因果网或编排里选中一拍，换到讲这一拍的章。换页、换章时各页的滚动位置与展开的条目留着。

## 动效

时长与缓动都取令牌，减弱动效时只淡不挪、高度直接到位。都能从半路接上，连着点时停在最后点的那一页、那一章。

- **换一份内容**（`chapter-plot.css` 的 `cp-swap`）：旧的淡出、新的晚一点点淡入，按方向挪几像素。几页按页签的左右；换到前面的那张从上面落下来，原来那张往下退；换章按先后（往后翻从下面来）。纸卡的高跟着内容走（`useHeightFollow`）。
- **要读的先等一下**：点了“细纲”“人物”“伏笔”先把手头这一页留着，读到就换，超过 160 毫秒换成占位的纸卡；指着“人物”页签时就开始读。换章时上一章的细纲、人物、伏笔变淡、不可点，超过 610 毫秒换成占位。读过的章留着八章，回去时马上出来、同时重读。
- 页签的选中块滑过去、悬停块跟着鼠标（nb-ui 的 `useActiveSlide`、`useHoverSlide`）；提醒的点从中心长出、缩回；作用与字数、移出前核对、简报与体检、粗纲冲突、底栏按高度展开（`nb-ui-expand`）；底栏换一件事说时先淡出再淡入，条数变了直接改。
- 打开关上、停靠与浮窗互换由工作台的壳做。

宽 300 像素起内容不横向溢出。写入与撤回在 `web/beats/use-chapter-writes.ts`，读取在 `web/beats/chapter-plot-reads.ts`，条目、人物、伏笔的推导在 `chapter-items.ts`、`chapter-people.ts`、`chapter-seeds.ts`。

## 数据

```ts
type Props = {
    reads: CanonReads;
    client: PlotAuthorClient;
    beatsStore: PlotBeatsSharedStore;
    /** 正在编辑的文档地址。 */
    activeDocument: Readonly<Ref<string>>;
    /** 在因果网里看这一拍。 */
    onOpenCausalNet: (beatId: string) => void;
    /** 打开章节编排并停在这一章。 */
    onOpenArrange: (chapterId: string) => void;
    onOpenArrangeSplit: (chapterId?: string) => void;
    /** 打开一章的正文；给了 `spot` 时停在那一句。不给这个函数时只换这里看的章。 */
    onOpenChapter?: (chapterId: string, spot?: ProseSpot) => void;
    /** 打开一个条目的设定页。 */
    onOpenEntry?: (entryId: string) => void;
    onOpenLedger: () => void;
    onOpenDecisions: () => void;
    onOpenSecrets?: () => void;
    /** 打开设置里“拆节拍”那一处；拆不了的地方不给，菜单里没有这一项。 */
    onOpenSplitSettings?: () => void;
    /** 去设置里配模型（章节体检没有可用的模型时）。 */
    onOpenModels: () => void;
    headSlots?: Pick<ViewHeadSlots, "title" | "afterTitle" | "end"> | null;
    /** 跟着这个函数给的章走，不看 `activeDocument`；编排景的右岛用，换章经 `onOpenChapter` 交给编排页。 */
    follow?: (() => string | null) | null;
    /** 粗纲此刻怎么摆、能换成哪几种；没有别的摆法（IDE 模式、编排景、窄窗口）时为 null，只能叠着。 */
    draftPlace?: DraftPlace | null;
    /** 别的几张卡能不能单独摆；给了就和 `ChapterCardView` 共用一份，没给时自己一份。 */
    places?: CardPlaces | null;
    /** 这位作者记过第一章没有；不给时不画指引。 */
    firstChapter?: FirstChapter | null;
    /** 从细纲写出正文；宿主没有写作能力时不给，细纲页的底栏就没有“写正文”。作者选了纯手搓时它的 `enabled` 为假，同样没有。 */
    writing?: ChapterWriting | null;
};
```

没有事件、插槽与 expose。“编辑更多…”用因果网与编排共用的 `StoryBeatNetEdit`，写进同一个撤销栈。

## 状态

- 没有作品、读不出来（带重试）各一句话；第一次读取时是占位的纸卡，很快读到就不画。
- 细纲、伏笔与人物按章另读：换了章还没读到时上一章的变淡、不可点，不拿它当这一章的；断开时留着读到过的。
- 本章没有节拍时先看粗纲；没有出场的人、没有伏笔、还没有细纲各是一张只有一句话的纸，没有保密的事、没有要定的事时整块不出现。

## 不支持

手工勾选写没写（由正文算）、记伏笔、改谁知道什么：后两样在伏笔账本与“谁知道什么”里做。

## 隐藏通道理由

- `state:local`：看的是哪一章、哪一页、展开着哪一条；各章没存的字在 `chapter-cheat-session.ts`，粗纲与哪一张在前面在按窗口共用的粗纲存储里。
- `state:inject`：经 `usePlotText()` 取翻译端口。
