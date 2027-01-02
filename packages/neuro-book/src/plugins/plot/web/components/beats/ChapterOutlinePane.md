---
标签: [state:local, state:inject]
别名: ["细纲", "细纲页"]
---

# ChapterOutlinePane

“本章剧情”的“细纲”页：手稿清读纸页，把这一章的节拍按场次归拢为连续编号的清读正文，能写的只有作者旁批注释；分组、次序与知情都由服务算（`chapterOutline`），这里不另算。

## 布局与交互

- 卷首在存在「不能说破」红线或本章待守秘密时，于标题底线正下方铺一块温润暖杏/赤陶圆角提示卡（无左竖条），直露红线与前两条核心守密要点，点击可展开完整去重守密清单（绝不在页尾重复渲染第二份）。
- 统一 16px 紧凑页边距与温润宣纸底色构建书卷阅读流，场与场之间仅置一道极轻柔的内缩淡线（`--cp-rule`）：命名新场用中文书卷序数（`第一场 / 第二场…`）+ 衬线场名 + 清晰淡墨（`--cp-faint`）副行；接续场与未归场组不挂生硬开发标签；单拍伏笔节点触发的预叙落在该拍行尾轻灰微注，不把整场染橙。
- 节拍正文采用等宽两位连续编号（`01 / 02 / ...`）+ 沉实清晰墨色可划选正文，去掉左侧五态彩点、整行悬停灰按钮与固定右侧占位；重点拍仅在句尾附极淡不可选星标 `✦`；悬停或聚焦行尾时轻显「注」与「改拍」（点击「改拍」报 `open-beat` 回到节拍页展开编辑），触屏流式排在正文下方不遮字。
- 每场底部将过滤无变化补丁（`changesNothing`）后的变化、伏笔与本场揭示默认收作一行淡墨 `本场记账：... ⌄`，点击展开柔米纸（`--cp-paper-soft`）明细卡。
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

- `state:local`：上一次画的是哪几组、卷首「不能说破」守密清单展开态与各场本场记账展开态。
- `state:inject`：经 `usePlotText()` 取翻译端口。
