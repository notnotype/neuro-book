---
标签: [state:local, state:inject]
别名: ["条目列表"]
---

# ChapterItemList

“粗纲”页里的节拍：一章讲到的从上到下，最下面一行记一条。只显示与报事件，写入归 [`ChapterCheatView`](ChapterCheatView.md)。

## 布局与交互

- 拖一条的圆点、句子或空白处换次序（nb-layout 的 `useSortable`）：手里拿着的就是这一条，底不透、抬起一层影子，跟着指针走，别的条目实时让位，拖到面板边上跟着滚；松手落进让出的位置，写入完成之前次序不变回去；`Escape` 回原处。`Alt+↑`、`Alt+↓`、展开后的上移、下移与“⋯”菜单也能移，挪完焦点还在那一条上；移走一条后焦点给接替它位置的那一条。展开出来的那一块不起拖，里面的字能选。不能改时都不动，悬停写原因。
- “记一条”平时是一行提示；聚焦后加号让开、框铺到纸边，右边是“加入”与放弃；Enter 记下。没记上时原因写在下面、字留着。
- 正在拆粗纲时 `addless` 收起“记一条”，冒出来的几条（[`ChapterSplitLines`](ChapterSplitLines.md)）由宿主放进 `tail` 插槽，接在最后一条下面。
- `below` 插槽画在每一条里面的最底下，给移出前核对用。
- 记下、移走的一条按高度长出、收走，换了次序的滑到新位置、挪的那条在上面；条目比设定的变化先读到时，小片后淡入。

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
    /** 这一拍能归进哪几场；本章一场都没有时是空的。 */
    sceneMenu?: (beat: string) => readonly DropdownMenuItemData[];
    adding?: string;
    addBusy?: boolean;
    addFailure?: string | null;
    /** 只看这个人的条目：他在场的亮着，别的变淡。 */
    spotlight?: string | null;
    /** 刚更新或新增的那几条：温和亮一下渐隐。 */
    lit?: ReadonlySet<string>;
    addless?: boolean; // 不画“记一条”
    /** 换次序：写完才完成，这段时间列表留着放下的样子。模板里写 `@reorder`。 */
    onReorder?: (beat: string, before: string | null) => void | PromiseLike<unknown>;
};
type Emits = {
    toggle: [beat: string]; action: [action: string, beat: string]; typing: [text: string]; save: [beat: string, text: string]; "cancel-edit": [];
    "open-person": [person: string]; "open-mark": [mark: ItemMark];
    "update:adding": [text: string]; add: [];
};
type Slots = {below?: (at: {beat: string}) => unknown; tail?: () => unknown}; // 每一条里面的最底下；最后一条节拍下面
```

`before` 是放在哪一条前面，null 是末尾。`onReorder` 是函数属性而不是事件：要拿到它返回的 Promise。`typing` 报正在改的那句此刻的字：框来不及失焦就没了时，宿主拿它存。

## 隐藏通道理由

- `state:local`：正拿着哪一条、挪完焦点还给谁。
- `state:inject`：经 `usePlotText()` 取翻译端口。
