---
标签: []
别名: ["标记小卡", "画法与配色的选择", "Mark Cards"]
---

# MarkCards

一组带样例的单选卡：标签条弹层与设置页的“正文配色”用它选画法、选配色。

## 布局

一行几张由 `columns` 定，不满一行时照样按那个宽，不拉宽。

- 大卡（设置页）：衬线的名字、几个字的说明、选中时右上角一枚对勾，下面可以有一句话，再下面一行或两行样例。能删的卡在指针或键盘到了它时，对勾左边出现删除按钮。
- `compact`（弹层）：有样例的画成小色片加名字，对话的底铺满整片；没有样例的画成名字加一行说明。

样例写不下时裁掉，不换行。卡片底是纸色：设置页看另一种明暗时，由 `paper` 给 `--mark-paper` 与 `--mark-paper-text`，不给就用当前主题的。大卡在窄于 460 像素的容器里一列一张。

## 交互

方向键在卡片之间走，走到就选中；删除按钮另占一个停靠点，只发事件，要不要确认由外面定。

## 数据

```ts
interface MarkCard {
    id: string;
    title: string;
    /** 名字后面的几个字；小卡里没有样例时单占第二行。 */
    note?: string;
    /** 名字下面的一句话；小卡不画。 */
    description?: string;
    /** 一行一条，`MarkedSample` 的写法。 */
    samples: ReadonlyArray<string>;
    /** 这一张按哪套颜色画（`markVars` 的结果）。 */
    vars: Readonly<Record<string, string>>;
    /** 给了它这一张能删，值是删除按钮的名字。 */
    removeLabel?: string;
}

type Props = {
    cards: ReadonlyArray<MarkCard>;
    /** 选着哪一张。 */
    selected: string;
    /** 这一组的可读名字。 */
    label: string;
    compact?: boolean;   // 缺省 false
    columns?: 2 | 4;     // 缺省 2
    disabled?: boolean;  // 缺省 false
    paper?: Readonly<Record<string, string>>;
};

type Emits = {
    (event: "select", id: string): void;
    (event: "remove", id: string): void;
};
```

没有插槽与外露方法；attrs 落在根上。卡片带 `data-mark-card`，删除按钮带 `data-mark-card-remove`，值都是 `id`。

## 状态

选中的一圈粗边，大卡另有对勾；停用时照样看得见样例，点不动。
