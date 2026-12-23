---
标签: [state:inject]
别名: ["一个人的目标", "Goal Group"]
---

# GoalGroup

一个角色的卷宗（[`plot/author-ui.md`](../../../../../../../docs/specs/plot/author-ui.md) 输出 16）：目标表的一组。受控，数据由页面给。

## 布局与交互

- 头一行：折叠箭头（`aria-expanded`）、单字头像与名字（按钮，发 `open`）、“N 条目标”。头像由样式画，读屏念不到。
- 收起、展开走 nb-ui 的 `nb-ui-expand`；收起时内容不在文档里。
- 展开后内容缩进一格。先是态度，“对某某：态度”横着排；语义档还没归纳时写“还没归纳”，没写也没说还没归纳的不列。
- 再是目标，一行一个：左边定宽的状态签（进行、受挫用警告色、达成、放弃）；中间名字（按钮）、轻重与层次一句小字、有隐秘时“瞒着别人”，下面是为什么，再下面“冲突 · 某某「目标」”与“基于 · 秘密”两种按钮；右边“第 N 章动过”或“出场以后没动过”，停滞时警告色写“N 章没动过”；`interactive` 时最右是编辑。
- 窄于 560 像素（按自己的宽度）时，动过的章数落到正文下面。
- `highlight` 的那一行亮一下底色，由页面过一会儿清掉。

## 数据

```ts
type GoalGroupProps = {
    /** 持有者的条目 id；必填，名字在 `names` 里。 */
    holder: string;
    goals: readonly AuthorGoal[];
    attitudes: readonly AuthorAttitude[];
    names: Readonly<Record<string, {readonly name: string; readonly type: string}>>;
    chapters: ReadonlyMap<string, number>;
    collapsed?: boolean;
    interactive?: boolean;
    highlight?: string | null;
};

type GoalGroupEmits = {
    (event: "toggle"): void;
    (event: "open", id: string): void;
    /** 点了一个冲突：对方那个目标的 id。 */
    (event: "conflict", id: string): void;
    /** 点了一个基于：知识点的 id。 */
    (event: "based-on", point: string): void;
    (event: "edit-goal", goal: AuthorGoal, anchor: HTMLElement | null): void;
};
```

没有插槽、没有 expose；`attrs` 落在根上。
