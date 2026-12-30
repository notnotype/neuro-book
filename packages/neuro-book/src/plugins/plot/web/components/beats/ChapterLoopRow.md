---
标签: []
别名: ["剧情闭环的一行"]
---

# ChapterLoopRow

可以展开的一行，写前简报（[`ChapterBrief`](ChapterBrief.md)）与章节体检（[`ChapterCheck`](ChapterCheck.md)）共用，两块因此同一个样子。

## 布局与交互

一行：左边是名字与箭头，中间是状态，右端是 `action` 插槽里的一个动作。状态长了在自己那一栏里折行。点名字开合下面的内容，动作按钮是它的兄弟，不嵌在里面。没有内容可展开（`expandable` 为假）时名字不能点、没有箭头。没有外框、底色与色条，状态只染字。

状态在 `role="status"` 里，变了会被念到，焦点不动。

## 数据

```ts
type Props = {
    label: string;
    status: string;
    tone: "muted" | "warning" | "success" | "info";
    /** 进行中：状态前画转圈。 */
    busy: boolean;
    open: boolean;
    expandable: boolean;
};
type Emits = {(event: "update:open", open: boolean): void};
type Slots = {action?(): unknown; default(): unknown};
```

## 状态

- 开合：高度与透明度由 nb-ui `Collapsible` 过渡，箭头转 90 度（`--motion-move`、`--ease-layout`）。
- 状态换字：颜色渐变（`--motion-fast`），文字直接换；短句之间行高不变，下面的内容不跳。
- 转圈在减弱动态效果时放慢，不停：停了看不出还在进行。
