---
标签: []
别名: ["标记小卡", "画法与配色的选择", "Mark Cards"]
---

# MarkCards

一组带样例的单选卡：标签条弹层与设置页的“正文配色”用它选画法、选配色。

## 布局

两列，每张上面一行样例、下面名字；样例写不下时右端淡出，不换行。`compact` 是弹层里的小一档。卡片底是纸色：设置页看另一种明暗时，由 `paper` 给 `--mark-paper` 与 `--mark-paper-text`，不给就用当前主题的。能删的卡右下角有删除按钮。

## 交互

方向键在卡片之间走，走到就选中；删除按钮另占一个停靠点，只发事件，要不要确认由外面定。

## 数据

```ts
interface MarkCard {
    id: string;
    title: string;
    /** `MarkedSample` 的写法。 */
    sample: string;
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

选中的一圈粗边；停用时照样看得见样例，点不动。
