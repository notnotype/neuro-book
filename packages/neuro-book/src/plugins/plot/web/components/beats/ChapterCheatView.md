---
标签: [state:local, state:inject]
别名: ["本章剧情", "剧情联动", "Chapter Plot"]
---

# ChapterCheatView

“本章剧情”：写一章时放在旁边看的剧情。登记成工作台视图 `nbook.plot.chapter-cheat`：写作景里是按需的右岛，可以改成轻浮窗；IDE 模式里停靠或浮动；编排景里是右岛三个页签中的一页（`ArrangeIsland`）。它跟着正在编辑的章走，左边换章，这里跟着换。

## 布局与交互

自上而下：

- **头**：“本章剧情”与章号。面板头给了位置（`headSlots`）时送进那一行，没有时画在自己顶上。换章时章号亮一下。给了 `follow` 时不画这一行，章号写在章名前面。
- **章名行**：章名，右端上一章、下一章。正在编辑正文时点它换开着的正文；编辑的不是章时（编排景、因果景）只换这里看的章。
- **三个页签**，后面是条数，换页签时内容从那一侧挪进来：
  - **细纲与拍卡**：最上面是写前简报与章节体检（[`ChapterLoop`](ChapterLoop.md)），换页签时它只藏起来，拼过的简报与等着的体检都在。接着是“本章细纲”，写本章在哪一卷第几章、本章各拍的视角、地点与在场的人，下面一段是各拍的一句话连起来，三行截断、点了展开。这一段由拍归纳，作者没有另存一份细纲。再是“要留意的事”（到期未定的决定、前提变了的拍、保密红线，没有就不出现），点了打开“待定与约束”。最后是拍，一拍一行：序号、状态（实心点写了、空心圈未写、虚线圈正文里找不到了）、一句话、视角与场、起因；单击选中（因果网与编排跟着选中），双击编辑，鼠标移上去出现编辑、在因果网中查看、在章节编排中查看。
  - **伏笔账本**：分“本章埋设”“本章呼应”“久未提起”三组，写它在本章是什么、写没写，久未提起的写隔了几章、隔得久的在前、至多 8 条。点一条打开伏笔账本。
  - **人物与知情**：本章的拍里写着的人，每人对各个秘密知道、怀疑、误信还是蒙在鼓里，误信的写出相信的是什么，读者与人物知道得不一样时写出来。拍里一个人都没写时列主要人物。
- **底栏**：左边随页签：并排打开编排、打开伏笔账本、查看谁知道什么；右边打开剧情画布。

编辑的不是章、也没有看过哪一章时，列前几章供选。编辑的文档换成不是章的标签时留着上一次的章；这时在因果网或编排里选中一拍，换到讲这一拍的章。

卡片不套卡片，不画左侧色条。宽 300 像素起内容不横向溢出。减少动态效果时页签内容与章号的动画为 0。

## 数据

```ts
type Props = {
    reads: CanonReads;
    client: PlotAuthorClient;
    beatsStore: PlotBeatsSharedStore;
    /** 正在编辑的文档地址。 */
    activeDocument: Readonly<Ref<string>>;
    onOpenCanvas: (options?: {mode?: "causal-net" | "arrange"; beatId?: string; chapterId?: string}) => void;
    onOpenArrangeSplit: (chapterId?: string) => void;
    /** 打开一章的正文；不给时上一章、下一章只换这里看的章。 */
    onOpenChapter?: (chapterId: string) => void;
    onOpenLedger: () => void;
    onOpenDecisions: () => void;
    onOpenSecrets?: () => void;
    /** 去设置里配模型（章节体检没有可用的模型时）。 */
    onOpenModels: () => void;
    headSlots?: {title: HTMLElement; end: HTMLElement} | null;
    /** 跟着这个函数给的章走，不看 `activeDocument`；编排景的右岛用，换章经 `onOpenChapter` 交给编排页。 */
    follow?: (() => string | null) | null;
};
```

没有事件、插槽与 expose。数据的归纳在 `web/beats/chapter-cheat.ts`；编辑一拍用因果网与编排共用的 `StoryBeatNetEdit`，写进同一个撤销栈。

## 状态

- 没有作品、读取中、读不出来（带重试）各一句话。
- 伏笔与人物按章另读：换了章还没读到时写“读取中…”，不拿上一章的当这一章的；断开时留着读到过的。
- 本章没有拍、没有要顾的伏笔、拍里没写人物时各一句话。

## 不支持

在这里新增一拍、改伏笔、改谁知道什么：分别在编排、伏笔账本、“谁知道什么”里做。

## 隐藏通道理由

- `state:local`：看的是哪一章、开着哪个页签、细纲展开没有。
- `state:inject`：经 `usePlotText()` 取翻译端口。
