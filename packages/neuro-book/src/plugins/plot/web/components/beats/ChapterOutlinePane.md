---
标签: [state:local, state:inject]
别名: ["细纲", "细纲页"]
---

# ChapterOutlinePane

“本章剧情”的“细纲”页：手稿清读纸页，把这一章的节拍按场次归拢为连续编号的清读正文，能写的只有作者旁批注释；分组、次序与知情都由服务算（`chapterOutline`），这里不另算。

## 布局与交互

- 卷首仅在存在「不能说破」红线时铺一块温润暖琥珀提示块（无左竖条）；无红线时纸头清朗直入第一场。
- 彻底去掉场间硬横线，用分级留白与统一 18px 页边距构建书卷阅读流：命名新场用中文书卷序数（`第一场 / 第二场…`）+ 衬线场名 + 第四阶淡墨（`--cp-faint`）副行；接续场降权为 `续 · 场名`；未归场组带清晰轻眉（`未归场草稿` / `在场`），绝不裸挂孤立灰字人名；单拍伏笔节点触发的预叙落在该拍行尾轻灰微注，不把整场染橙。
- 节拍正文采用等宽两位连续编号（`01 / 02 / ...`）+ 舒适行高可划选正文，去掉左侧五态彩点、整行悬停灰按钮与固定右侧占位；重点拍仅在句尾附极淡不可选星标 `✦`；悬停或聚焦行尾时轻显「注」与「改拍」（点击「改拍」报 `open-beat` 回到节拍页展开编辑），触屏流式排在正文下方不遮字。
- 每场底部将过滤无变化补丁（`changesNothing`）后的变化、伏笔与本场揭示默认收作一行淡墨 `本场记账：... ⌄`，点击展开柔米纸（`--cp-paper-soft`）明细卡。
- 全章去重后的「本章还需守住 N 个秘密」折叠区收束在全部场次之后、整章旁批之前，顶部以极淡内缩细线（`--cp-rule`）隔开，展开底用 `--cp-paper-soft`。
- 作者旁批（[`ChapterNotes`](ChapterNotes.md) / [`ChapterNoteSlip`](ChapterNoteSlip.md)）以温润暖米纸便签与 12.5px 楷体紧跟在对应拍、场或页尾，支持增改删与保密关卡扣下（违规词红波浪线 + 不发给写手说明）。
- 一条节拍都没有时写一句；这时有注释照样列。
- 节拍改了当场跟着变：新来的长出来，去掉的收走，换了次序的滑过去，改到的（`lit`）亮一下。哪一组还是原来那一组由 `keepGroupKeys` 认，不会整组收掉再长出来。

## 数据

```ts
type Props = {
    outline: ChapterOutline;
    nameOf: (id: string) => string | null;
    people: ReadonlyMap<string, PlotPerson>;
    /** 这一章的节拍：标没标重点从这里取。 */
    items: readonly ChapterItem[];
    /** 作者写的“不能说破”。 */
    avoid?: readonly string[];
    /** `useOutlineNotes` 的结果。 */
    notes: OutlineNotes;
    /** 这一章的每条注释怎么画（`noteCards`），按注释的 id。 */
    cards: ReadonlyMap<string, NoteCard>;
    blocked?: string | null;
    /** 正亮着的几条。 */
    lit?: ReadonlySet<string>;
};
type Emits = {"open-beat": [beat: string]};
```

## 隐藏通道理由

- `state:local`：上一次画的是哪几组、卷首守密清单展开态与各场本场记账展开态。
- `state:inject`：经 `usePlotText()` 取翻译端口。
