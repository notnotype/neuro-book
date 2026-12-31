---
标签: [state:local, state:inject]
别名: ["条目列表"]
---

# ChapterItemList

“写这章”的条目：一章的拍从上到下，左边连着因果线，最下面一行记一条。只显示与报事件，写入归 [`ChapterCheatView`](ChapterCheatView.md)。

## 布局与交互

- 本章里两条互为因果时左侧连线，箭头朝后果；几条线重叠时分到不同的竖道，竖道不够时合用最外面那条。条目展开、换行时线跟着重量（`ResizeObserver`，只看自己这一列）。
- 拖圆点那一列或行首换次序，落下的地方有一条线；`Alt+↑`、`Alt+↓` 也能移。`Escape` 取消拖动。不能改时都不动，悬停写原因。
- “记一条”平时是一行提示，聚焦后出现按钮；Enter 记下。没记上时原因写在下面、字留着。

- 记下、收起的一条按高度长出、收走，换了次序的滑到新位置、挪的那条在上面，滑的时候左边的线先隐去；条目比设定的变化先读到时，小片后淡入。

## 数据

```ts
type Props = {
    items: readonly ChapterItem[];
    names: readonly KnownName[];
    people: ReadonlyMap<string, PlotPerson>;
    patches: ReadonlyMap<string, readonly PatchLook[]>;
    quotes: ReadonlyMap<string, string>;
    chapterLabel: (chapter: string) => string;
    expanded: string | null;
    editing?: {beat: string; text: string} | null;
    blocked?: string | null;
    hasNext?: boolean;
    moveTargets?: readonly DropdownMenuItemData[];
    adding?: string;
    addBusy?: boolean;
    addFailure?: string | null;
    /** 只看这个人的条目：他在场的亮着，别的变淡。 */
    spotlight?: string | null;
};
type Emits = {
    toggle: [beat: string]; action: [action: string, beat: string]; save: [beat: string, text: string]; "cancel-edit": [];
    reorder: [beat: string, before: string | null];
    "open-person": [person: string]; "open-mark": [mark: ItemMark];
    "update:adding": [text: string]; add: [];
};
```

`reorder` 的 `before` 是放在哪一条前面，null 是末尾。

## 隐藏通道理由

- `state:local`：拖到了哪里、量出来的连线。
- `state:inject`：经 `usePlotText()` 取翻译端口。
