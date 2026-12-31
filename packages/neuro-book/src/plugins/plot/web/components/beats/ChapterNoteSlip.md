---
标签: [state:local, state:inject]
别名: ["作者注释", "Author Note"]
---

# ChapterNoteSlip

一条作者注释：一张暖色的小笺，字用楷体。由 [`ChapterNotes`](ChapterNotes.md) 一处一处地列，合同见 [`plot/author-ui`](../../../../../../../../docs/specs/plot/author-ui.md) 输出 39。

## 布局与交互

- 抬头写“作者注释”，挂在整章上的写“整章”，没处挂的写原来记在哪、为什么没处挂；指着时右边出来“改”“删”，触屏上一直在。
- 不发给写手的旁边标“不发给写手”，字里写到的那几个词画点线；一个都没直接写到时（拍还没定、没处挂、写的是别的叫法），下面写一句为什么。
- 点字或“改”，字在原处变成框，不挪位置；`Ctrl/Cmd+Enter` 或“记下”存，回车是换行。没动过字时 `Esc` 收起，写了字的 `Esc` 不丢，要丢点“取消”。
- 没存上时原因写在框下面；别处也改了同一条时把那边的字摆在下面，两枚按钮换成“换成那边的”“留下这里的”。
- 存下以后焦点回到这一条，放弃新写的回到打开它的那枚按钮（`data-note-home` 里的 `data-note-open`）。

## 数据

```ts
type Props = {
    /** 存着的那一条；正新写着的为 null。 */
    card: NoteCard | null;
    /** 正写着、正改着的，或刚存下还没读回来的（`stored`）。 */
    draft?: OpenNote | null;
    whole?: boolean;
    /** 每次换一个对象，光标就到框里来。 */
    called?: object | null;
    busy?: boolean;
    failure?: string | null;
    blocked?: string | null;
};
type Emits = {edit: []; remove: []; typing: [text: string]; save: []; cancel: []};
```

`settle()`：外面那一层长到头时调，正写着的整张滚到看得见。

## 隐藏通道理由

- `state:local`：框与根元素的引用，只用来放焦点。
- `state:inject`：经 `usePlotText()` 取翻译端口。
