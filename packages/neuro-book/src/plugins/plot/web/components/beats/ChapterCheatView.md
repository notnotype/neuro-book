---
标签: [state:local, state:inject]
别名: ["本章剧情", "剧情联动", "Chapter Plot"]
---

# ChapterCheatView

“本章剧情”：写一章时放在旁边看的剧情。登记成工作台视图 `nbook.plot.chapter-cheat`：写作景里是按需的右岛，可以改成浮窗；IDE 模式里停靠或浮动；编排景里是右岛三个页签中的一页（`ArrangeIsland`）。它跟着正在编辑的章走，左边换章，这里跟着换。

## 布局与交互

- **头**：三个页签与“更多”，合同见 [`plot/author-ui`](../../../../../../../../docs/specs/plot/author-ui.md) 输出 33 到 38。面板头给了位置（`headSlots`）时，标题送进 `title`（只给读屏念）、页签进 `afterTitle`、“更多”进 `end`；没有时画在自己顶上。
- **版面**：三页都是一摞纸卡，标题写在卡里，头、底栏与内容之间不画线，滚动时两头淡出。第一张卡在同一个高度起，左缘和选中页签的浮纸对齐，卡里的字和页签、底栏的字对齐；换页时头与底栏不动。纸卡只有一种边与投影（`chapter-plot.css` 的 `.cp-card`，投影取 nb-ui 的 `--elevation-paper`，边在投影里），单独摆着的草稿与草稿冲突的两块也用它；选中的页签与人名是 `nb-ui-plate`。
- **写这章**：一张纸卡，两面是条目（[`ChapterMetaStrip`](ChapterMetaStrip.md)、[`ChapterItemList`](ChapterItemList.md)）与草稿（[`ChapterDraftLeaf`](ChapterDraftLeaf.md)）。章名是菜单，换章与换故事线都在里面；翻面点右上角或露出的纸边。草稿能单独摆（`draftPlace`）时，“更多”里有“草稿的摆法”，草稿面的卡头能拖出去；拿出去以后（[`ChapterDraftView`](ChapterDraftView.md)）纸卡只有条目，右上角换成“收回草稿”。下面是写前简报与体检（[`ChapterLoop`](ChapterLoop.md)），从“更多”打开，收起时只藏着。
- **人物**（[`ChapterPeoplePane`](ChapterPeoplePane.md)）、**伏笔**（[`ChapterSeedsPane`](ChapterSeedsPane.md)）。
- 从人物卡点“本章有 N 条”回到条目，他的亮着、别的变淡；点亮着的以外任何地方、换页或换章就恢复。
- **底栏**写着手头这一面的状态：条目写几条、写了几条，刚改过时写做了什么与“撤回”；草稿写存了没有、没存上的原因（[`ChapterDraftDock`](ChapterDraftDock.md)）；草稿在别处也改过时，底栏上面列出两边不一样的那一段等作者选（[`ChapterDraftClash`](ChapterDraftClash.md)），哪一页、哪一面都在；草稿单独摆着时这两样都跟着草稿走，这里不再写；先收起要改设定时在这里列出来等作者确认。另两页的底栏是去编排、保密表或账本的入口。
- 焦点在面板里、不在输入框时，Ctrl/Cmd+Z 撤回、加 Shift 重做。撤销栈是几处共用的，栈顶还是刚做的那一步时才有“撤回”。
- 编辑的不是章、也没有看过哪一章时，列前几章供选。编辑的文档换成不是章的标签时留着上一次的章；这时在因果网或编排里选中一拍，换到讲这一拍的章。换页、换章时各页的滚动位置与展开的条目留着。

## 动效

时长与缓动都取令牌，减弱动效时只淡不挪、高度直接到位。都能从半路接上，连着点时停在最后点的那一页、那一章。

- **换一份内容**（`chapter-plot.css` 的 `cp-swap`）：旧的淡出、新的晚一点点淡入，按方向挪几像素。三页按页签的左右，翻面按条目在左、草稿在右，换章按先后（往后翻从下面来）。纸卡的高跟着内容走（`useHeightFollow`）。
- **要读的先等一下**：点了“人物”“伏笔”先把手头这一页留着，读到就换，超过 160 毫秒换成占位的纸卡；指着“人物”页签时就开始读。换章时上一章的人物、伏笔变淡、不可点，超过 450 毫秒换成占位。读过的章留着八章，回去时马上出来、同时重读。
- 页签与人名的选中块滑过去、悬停块跟着鼠标（nb-ui 的 `useActiveSlide`、`useHoverSlide`）；提醒的点从中心长出、缩回；作用与字数、收起前核对、简报与体检、草稿冲突按高度展开（`nb-ui-expand`）；底栏换一件事说时先淡出再淡入，条数变了直接改。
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
    /** 去设置里配模型（章节体检没有可用的模型时）。 */
    onOpenModels: () => void;
    headSlots?: Pick<ViewHeadSlots, "title" | "afterTitle" | "end"> | null;
    /** 跟着这个函数给的章走，不看 `activeDocument`；编排景的右岛用，换章经 `onOpenChapter` 交给编排页。 */
    follow?: (() => string | null) | null;
    /** 草稿此刻怎么摆、能换成哪几种；没有别的摆法（IDE 模式、编排景、窄窗口）时为 null，只能翻面。 */
    draftPlace?: DraftPlace | null;
};
```

没有事件、插槽与 expose。“编辑更多…”用因果网与编排共用的 `StoryBeatNetEdit`，写进同一个撤销栈。

## 状态

- 没有作品、读不出来（带重试）各一句话；第一次读取时是占位的纸卡，很快读到就不画。
- 伏笔与人物按章另读：换了章还没读到时上一章的变淡、不可点，不拿它当这一章的；断开时留着读到过的。
- 本章没有条目时先看草稿；没有伏笔、没有要定的事各写一句，没有保密的事时整块不出现。

## 不支持

手工勾选写没写（由正文算）、记伏笔、改谁知道什么：后两样在伏笔账本与“谁知道什么”里做。

## 隐藏通道理由

- `state:local`：看的是哪一章、哪一页、展开着哪一条；各章记一条没存的字。草稿与翻到哪一面在按窗口共用的草稿存储里。
- `state:inject`：经 `usePlotText()` 取翻译端口。
