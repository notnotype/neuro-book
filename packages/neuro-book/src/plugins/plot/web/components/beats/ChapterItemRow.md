---
标签: [state:local, state:inject]
别名: ["条目", "剧情条目"]
---

# ChapterItemRow

一条节拍：一句话与它的几枚小片，点开写清哪一场、谁的视角、前因、后果与会改的设定。给 [`ChapterItemList`](ChapterItemList.md) 用。

## 布局与交互

- 左边一颗圆点写正文里有没有这一拍：实心绿是写了，空心蓝是还没写，虚线是正文里找不到了；没写的保密的事是琥珀色。圆点那一列和句子都能抓着拖（标了 `data-sortable-grab`，展开的那块标了 `data-sortable-ignore`），点得到的范围比画出来的大。
- 句子里认得出的名字下面有一道细线；指着一枚小片时，句子里同一个名字亮起来。
- **卡片等高与单行标签**：主体区（`.cir-main`）统一 `min-height: 46px` 并垂直居中，配合上下内边距（`7px`）与固定单行标题行高（`21px`），使所有单行标题、无注释、未展开的节拍条目——无论 0 个、1 个还是多个标签——高度严格一致（`60px`，高度差 `0px`）；长正文（2 行及以上）或带作者注释的条目自然撑高、绝不截断作者写的字。
- 小片依次是在场的人、改了什么设定、埋提收与保密的事、前因和后果所在的章；没有的不画。人与伏笔的小片能点。标签行严格单行排布、绝不折行：经离屏测量层与 `ResizeObserver` 按容器可用宽实测计算前排可完整放下的前 K 枚标签（`packBeatChips`），放不下的末尾标签自动收拢为同高同圆角的 `+N` 小芯片（可键盘聚焦，带完整 `aria-label` 与 `nb-ui` `Tooltip` 悬停/聚焦提示，逐条列出被收起的标签文字）；容器拉宽或收窄时实时增减显示枚数，零溢出、零折行、零高度跳动。
- 点整行（或 Enter）展开，再点合上；展开后写着原话（有的话）、来自哪里、引出什么、改了什么，下面能改这句、写注释、归入一场（本章有场时，`scenes`）、标重点、看正文（写了的），右边是上移、下移；最底下的一块由外面给（缺省插槽：写在它上面的作者注释、移出前的核对）。收着时这些按钮不在页面里，Tab 走不到。右端“⋯”是这一条的菜单，指着、聚焦或展开时出来，触屏上一直在。
- 双击一个字直接进去改，光标停在那个字；从按钮、菜单进去停在句尾。`editing` 有值时句子换成输入框：Enter 存、Escape 放弃、失焦也存，存下或放弃后焦点回到这一句；清空或没改动算放弃。输入法选字时的按键不算。最多 200 字。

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
    /** 排在最前、最后：到头的那个方向不能再移。 */
    first?: boolean;
    last?: boolean;
    /** 正被拿着拖：底不透、抬起一层影子。 */
    held?: boolean;
    /** 刚更新或新增的那一条：温和亮一下渐隐。 */
    lit?: boolean;
    /** 从人物卡过来只看他的条目：亮着或变淡。 */
    spot?: "lit" | "dim" | null;
    menu: readonly DropdownMenuItemData[];
    /** 能归进的几场；空的不画那一枚。 */
    scenes?: readonly DropdownMenuItemData[];
};
type Emits = {
    toggle: []; menu: [action: string]; typing: [text: string]; save: [text: string]; cancel: [];
    "open-person": [person: string]; "open-mark": [mark: ItemMark];
};
```

## 隐藏通道理由

- `state:local`：正在改的字、指着哪枚小片。
- `state:inject`：经 `usePlotText()` 取翻译端口。
