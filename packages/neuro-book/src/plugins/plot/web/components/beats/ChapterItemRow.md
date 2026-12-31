---
标签: [state:local, state:inject]
别名: ["条目", "剧情条目"]
---

# ChapterItemRow

“写这章”里的一条：一句话与它的几枚小片，点开写清哪一场、谁的视角、前因、后果与会改的设定。给 [`ChapterItemList`](ChapterItemList.md) 用。

## 布局与交互

- 左边一颗圆点写正文里有没有这一拍：实心绿是写了，空心蓝是还没写，虚线是正文里找不到了；没写的保密的事是琥珀色。圆点那一列和句子都能抓着拖（标了 `data-sortable-grab`，展开的那块标了 `data-sortable-ignore`），几颗之间的线由列表画。
- 句子里认得出的名字下面有一道细线；指着一枚小片时，句子里同一个名字亮起来。
- 小片依次是在场的人、改了什么设定、埋提收与保密的事、前因和后果所在的章；没有的不画。人与伏笔的小片能点。
- 点整行（或 Enter）展开。右端“⋯”是这一条的菜单，指着、聚焦或展开时出来，触屏上一直在。
- `editing` 有值时句子换成输入框：Enter 存、Escape 放弃、失焦也存；清空或没改动算放弃。输入法选字时的回车不存。最多 200 字。

## 数据

```ts
type Props = {
    item: ChapterItem;
    names: readonly KnownName[];
    people: ReadonlyMap<string, PlotPerson>;
    patches: readonly PatchLook[];
    quote?: string | null;
    chapterLabel: (chapter: string) => string;
    expanded: boolean;
    editing: string | null;
    blocked?: string | null;
    hasNext?: boolean;
    /** 正被拿着拖：底不透、抬起一层影子。 */
    held?: boolean;
    /** 从人物卡过来只看他的条目：亮着或变淡。 */
    spot?: "lit" | "dim" | null;
    menu: readonly DropdownMenuItemData[];
};
type Emits = {
    toggle: []; menu: [action: string]; save: [text: string]; cancel: [];
    "open-person": [person: string]; "open-mark": [mark: ItemMark];
};
```

## 隐藏通道理由

- `state:local`：正在改的字、指着哪枚小片。
- `state:inject`：经 `usePlotText()` 取翻译端口。
