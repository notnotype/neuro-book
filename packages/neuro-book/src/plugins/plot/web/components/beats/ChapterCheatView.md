---
标签: [state:local, state:inject, env:global]
别名: ["本章剧情", "剧情联动", "Chapter Plot"]
---

# ChapterCheatView

“本章剧情”：写一章时放在旁边看的剧情。登记成工作台视图 `nbook.plot.chapter-cheat`：写作景里是按需的右岛，可以改成浮窗；IDE 模式里停靠或浮动；编排景里是右岛三个页签中的一页（`ArrangeIsland`）。它跟着正在编辑的正文走：切标签、点到分屏的另一栏，这里跟着换；面板里没有换章的地方。

## 布局与交互

- **头**：六个页签（粗纲 `i-lucide-pen-line`、节拍 `i-lucide-list-checks`、细纲 `i-lucide-list-tree`、人物 `i-lucide-users`、设定 `i-lucide-book-open`、伏笔 `i-lucide-flag`，按写作先后排列）与“更多”，合同见 [`plot/author-ui`](../../../../../../../../docs/specs/plot/author-ui.md) 输出 33 到 41；这一章写过正文的稿时，伏笔后面隔一道细线多一个“稿子 N”（`i-lucide-file-text`）。面板头给了位置（`headSlots`）时，标题送进 `title`（只给读屏念）、页签进 `afterTitle`、“更多”进 `end`；没有时画在自己顶上。页签栏由 `ResizeObserver` 实测可用宽度（扣除面板头 `columnGap`），按容器档位（宽、中 `<=344px`、紧 `<=296px` 三档）分档缓存纯图标自然宽并带滞回（18 像素）切换：宽度足够时所有页签统一显示图标与文字；宽度不够时整体统一隐藏文字只显图标（保留浮纸滑块、状态微点与稿子紧凑数字，每个页签带完整 `aria-label` 与 `Tooltip` 悬停提示，且微点不挂原生 `title` 防双提示），在常规与最窄 240 像素下 6 页与 7 页（含两位数稿子数）均完整平铺、不收进下拉菜单、不与右端按钮相挤；仅连纯图标都塞不下的极端宽度才退回带纸片的「当前页 ▾」下拉，且跨入更紧凑档位时会自动重测恢复纯图标态。
- **版面**：基础六页均以纸卡或博物签承载，标题写在卡里，粗纲/节拍/细纲第一张卡的卡头统一为 44 像素单行、主标题同字体同基线、同样宽，来回切换第一行不跳；卡头只有页名与条数，分屏开着两章时页名后面用浅字写章名，不能点；头、底栏与内容之间不画线，滚动时两头淡出。第一张卡在同一个高度起，左缘和选中页签的浮纸对齐，卡里的字和页签、底栏的字对齐；换页时头与底栏不动。纸卡只有一种边与投影（`chapter-plot.css` 的 `.cp-card`，投影取 nb-ui 的 `--elevation-paper`，边在投影里），单独摆着的粗纲与粗纲冲突的两块也用它；选中的页签是 `nb-ui-plate`。
- **粗纲页**：只有粗纲卡（[`ChapterSheetHead`](ChapterSheetHead.md) + [`ChapterDraftLeaf`](ChapterDraftLeaf.md)）。粗纲能单独摆（`draftPlace`）时，“更多”里有“粗纲的摆法”，卡头能拖出去（[`ChapterDraftView`](ChapterDraftView.md)），原处留一行“单独摆着 · 点此收回”，拖回面板或点收回时回到粗纲页。
- **节拍页**：只有节拍卡（[`ChapterCard`](ChapterCard.md) 包 [`ChapterBeatsLeaf`](ChapterBeatsLeaf.md)），卡头写“节拍”与“N 条 · 已写 M”（空章“0 条”）；粗纲改过、节拍没跟上时底栏给“更新节拍”，“节拍”页签在别的页时带警告提醒点；别处更新了节拍时“节拍”页签带蓝色提示点、切回后刚变过的节拍温和亮一下渐隐（`web/beats/use-touched-beats.ts`）。作者注释紧跟在对应节拍下（已写的始终展示，没有注释时不占额外空位），整章注释与历史组注释/无主注释在节拍卡底部（无内容时不占位）；后台汇总读失败时提示“作者注释暂时没读出来”并可重试。空节拍页在卡片下面的空白处说明怎么来（去写粗纲，或自己记第一条），不写进卡片。章节体检（[`ChapterLoop`](ChapterLoop.md)）从“更多”里展开，排在粗纲、节拍页的卡下面。
- **细纲页**：细纲卡（[`ChapterCard`](ChapterCard.md) 包 [`ChapterOutlineLeaf`](ChapterOutlineLeaf.md)），采用手稿清读纸页排版，由程序从节拍汇总，只能写作者注释，和节拍页上是同一份；卡尾是极简一行“发给写手的内容”（[`ChapterBriefCard`](ChapterBriefCard.md) `mode="bar"`，平时 0px 干扰阅读），点开在右栏内平滑展开完整抽屉（`mode="drawer"`）。底栏与节拍页一样写正文。第一次去才挂上。
- **设定页**：[`ChapterCanonPane`](ChapterCanonPane.md)（词条博物签），懒加载全书非人物设定并对当前章实时正文做设定词扫描，与左侧正文编辑器支持双向定位联动。平时不显示底栏。
- **稿子页**：[`ChapterProsePane`](ChapterProsePane.md) 与它自己的底栏 [`ChapterProseDock`](ChapterProseDock.md)，推导在 `web/beats/use-chapter-prose.ts`。开始写就翻过来；换章、换页、收起右岛时稿纸回到正文里的那一版。换到没写过的章，落回节拍或粗纲。用某一版之前要问的那句是 [`ChapterSwapAsk`](ChapterSwapAsk.md)。
- **更多**：先是写的时候用的（记一条节拍、记一句作者注释、本章作用与字数、章节体检），有两条以上故事线时有“看哪条故事线”，再是粗纲的摆法、单独摆、“拆节拍设置…”（给了 `onOpenSplitSettings` 才有），去编排、因果网、伏笔账本、谁知道什么收在“去别处看”里。
- **人物**（[`ChapterPeoplePane`](ChapterPeoplePane.md)）、**伏笔**（[`ChapterSeedsPane`](ChapterSeedsPane.md)）。
- **单独摆**（`places`，写作景里才有）：粗纲与节拍、细纲、人物关系、谁知道什么、在场人物、读者惦记、本章伏笔、到期与待定这几张卡按住头都能拖出来各自浮着（[`ChapterDraftView`](ChapterDraftView.md) / [`ChapterCardView`](ChapterCardView.md)），好对着看；收回或拖回面板时自动翻到并落回自己那一页。原处留一行，点了收回；“更多”的“单独摆”里能一次全部收回。旧存档里浮着的细纲卡照样浮在原处。
- **第一次写一章与空节拍页**：卡片下面的空白处有指引（[`ChapterFirstGuide`](ChapterFirstGuide.md)），首次写章每一页都有，老作者打开空节拍页也会在卡下看到怎么来。
- 从人物卡点“本章有 N 条”、从粗纲页点“去记第一条节拍”或“记一条节拍”都切到节拍页。
- **拆粗纲**：开拆时 `ChapterSplits` 自动切到节拍页，标题下面是进度（[`ChapterSplitProgress`](ChapterSplitProgress.md)），节拍下面一条条冒出来（[`ChapterSplitLines`](ChapterSplitLines.md)），跟着往下滚，作者自己往上滚了就不跟；停下时若没自己换过页则切回粗纲页。没拆成、没接模型时标题下面是 [`ChapterSplitStrip`](ChapterSplitStrip.md)。规则见 [`plot.split`](../../../../../../../../docs/specs/plot/split.md) 输出 10 到 12。
- **底栏**同一时间只说一件事，先后定在 `web/beats/use-dock.ts`，单行展示，窄时先收说明、按钮不动。粗纲页底栏只管保存、拆出与更新节拍（[`ChapterDraftDock`](ChapterDraftDock.md)）。节拍页底栏统一承载拆节拍反馈/更新节拍与写正文/对上正文，同一时刻只有一个主按钮：拆分中为“停下”；拆分失败只在上方卡片 [`ChapterSplitStrip`](ChapterSplitStrip.md) 提示并就地提供“回到粗纲修改”与次按钮“再试一次”，底栏不重复报失败，回到正常状态与主按钮；粗纲改过未同步为“更新节拍”；其余时候按节拍与正文状态给出“写正文”（写过一部分叫“继续写正文”），旁边是“交代”（[`ChapterPrewrite`](ChapterPrewrite.md)）；正文里有未对过的内容时主按钮是“对上正文”，“继续写正文”收进小箭头，对过仍有未认出时小箭头里也有“对上正文”。写着、润着、等作者定、没写成时按钮是“看稿子”，左边写一句到了哪一步；刚用了一版时左边写对上几条，旁边是“撤回”（连正文一起退）与“换版”；只对了正文时写对上几条与“撤回对上”，有设定变化没生效时写几条并给“再试一次”。拆完在节拍页左边换成 [`ChapterSplitNote`](ChapterSplitNote.md)（“拆出 N 条 · 撤回”），它的清单与“留不留”在底栏上面（[`ChapterSplitPanel`](ChapterSplitPanel.md)），右边接着给“写正文”或“更新节拍”。空节拍页无状态且无按钮时不留空底栏，不与卡下引导重复；节拍没拆成而说明不在眼前（停在细纲、人物、伏笔页）时，底栏说一句“节拍没拆成”，给“查看”。粗纲与节拍对上、刚拆完时有“去看细纲”。人物、伏笔两页平时没有底栏。粗纲在别处也改过时，底栏上面列出两边不一样的那一段等作者选（[`ChapterDraftClash`](ChapterDraftClash.md)），粗纲单独摆着时跟着它走。移出一条要改设定时，在那一条里列出来等作者确认（[`ChapterAside`](ChapterAside.md)）。拆的时候跟着滚在 `web/beats/use-split-live.ts`。
- 焦点在面板里、不在输入框时，Ctrl/Cmd+Z 撤回、加 Shift 重做。按钮与按键是同一串，能一步步往回退。写入或撤回拿掉了焦点所在的那一行时，焦点回到面板自己身上（`web/beats/keep-focus.ts`），接着按还有反应。撤销栈是几处共用的，栈顶是在这里做的才有“撤回”。
- 写到一半的字不丢：正改着的一句在换章、换页、关面板时存进它自己那一章；“记一条”“不能说破”“读者惦记”没存的字按章留在 `chapter-cheat-session.ts`，重开面板还在；这几样连同正改着的一句在本机也留一份（`typing-keep.ts`），刷新、关页以后还在。输入法选字时的回车、Esc、Ctrl+回车都不算（`web/beats/composing.ts`）。
- 刚新建的一章打开后，光标直接进粗纲。
- 编辑的文档换成不是章的标签、或正文都关了时，留着刚看的那一章；还没看过哪一章时用别的栏里开着的那一章，都没有时列前几章，点一章打开它的正文。在因果网、编排里选中一拍不带着这里换章。换页、换章时各页的滚动位置与展开的条目留着。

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
    /** 编辑区此刻画在眼前的几章；两章以上时卡头才写章名。 */
    visibleChapters?: Readonly<Ref<readonly string[]>>;
    /** 在因果网里看这一拍。 */
    onOpenCausalNet: (beatId: string) => void;
    /** 打开章节编排并停在这一章。 */
    onOpenArrange: (chapterId: string) => void;
    onOpenArrangeSplit: (chapterId?: string) => void;
    /** 打开一章的正文；给了 `spot` 时停在那一句。 */
    onOpenChapter?: (chapterId: string, spot?: ProseSpot) => void;
    /** 打开一个条目的设定页。 */
    onOpenEntry?: (entryId: string) => void;
    /** 打开设定场景新建词条。 */
    onNewEntry?: () => void;
    /** 在左侧正文编辑器定位并柔光高亮设定词命中。 */
    onLocateProse?: (chapterId: string, hit: ProseTermHit) => void;
    /** 「设定」页签读取实时正文与设定词规则的宿主入口。 */
    canonSource?: ChapterCanonSource | null;
    onOpenLedger: () => void;
    onOpenDecisions: () => void;
    onOpenSecrets?: () => void;
    /** 打开设置里“拆节拍”那一处；拆不了的地方不给，菜单里没有这一项。 */
    onOpenSplitSettings?: () => void;
    /** 去设置里配模型（章节体检没有可用的模型时）。 */
    onOpenModels: () => void;
    headSlots?: Pick<ViewHeadSlots, "title" | "afterTitle" | "end"> | null;
    /** 跟着这个函数给的章走，不看 `activeDocument`；编排景的右岛用。 */
    follow?: (() => string | null) | null;
    /** 粗纲此刻怎么摆、能换成哪几种；没有别的摆法（IDE 模式、编排景、窄窗口）时为 null，只能叠着。 */
    draftPlace?: DraftPlace | null;
    /** 别的几张卡能不能单独摆；给了就和 `ChapterCardView` 共用一份，没给时自己一份。 */
    places?: CardPlaces | null;
    /** 这位作者记过第一章没有；不给时不画指引。 */
    firstChapter?: FirstChapter | null;
    /** 从节拍写出正文；宿主没有写作能力时不给，节拍、细纲两页的底栏就没有“写正文”。作者选了纯手搓时它的 `enabled` 为假，同样没有。 */
    writing?: ChapterWriting | null;
    /** 以前存下的分页或旧版叠放状态；按 `migrateCheatPane` 兼容迁到现在的几页。 */
    initialState?: LegacyCheatPane | null;
};
```

没有事件、插槽与 expose。“编辑更多…”用因果网与编排共用的 `StoryBeatNetEdit`，写进同一个撤销栈。

## 状态

- 没有作品、读不出来（带重试）各一句话；第一次读取时是占位的纸卡，很快读到就不画。
- 细纲、伏笔与人物按章另读：换了章还没读到时上一章的变淡、不可点，不拿它当这一章的；断开时留着读到过的。
- 本章没有节拍时先看粗纲；没有出场的人、没有伏笔各是一张只有一句话的纸，没有保密的事、没有要定的事时整块不出现。

## 不支持

手工勾选写没写（由正文算）、记伏笔、改谁知道什么：后两样在伏笔账本与“谁知道什么”里做。

## 隐藏通道理由

- `state:local`：看的是哪一章、哪一页、展开着哪一条；各章没存的字与当前分页在 `chapter-cheat-session.ts`，粗纲内容在按窗口共用的粗纲存储里。
- `state:inject`：经 `usePlotText()` 取翻译端口。
- `env:global`：监听文档级 `Escape` 关闭面板内写前简报抽屉，以及监听在「设定」页签激活时点击左侧正文设定词标记（`.nb-mark-name[data-nb-mark-detail]`）触发右侧词卡双向高亮，卸载时解除全部监听。
