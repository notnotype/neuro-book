---
标签: [state:inject, io:read]
别名: ["活页卡", "Module Card"]
---

# ModuleCard

“全部模块”分页里的一张活页卡（w00066 t17 定稿 `canon-final`）：一个模块一张，按这个模块的版式画，与它自己的分页是同一份 `layout` 读取、同一个渲染器（`EntryText`），所以版式里的 `<PersonFacts />`、`<PanelBoard />`、`<V of="…" />` 这些在卡里与在分页里长得一样。条目上有两个以上模块时，宿主把各模块的卡按分页的次序排成左右两列（容器宽 56rem 以上，左 7 右 5，左列放单数位的卡），窄时一列。

## 布局与交互

- 卡头：模块图标的小方块、模块名（`h2`，卡的读屏名）、弱色“N 项”（字段数），右端两个文字按钮：“版式”（宿主切到这个模块的分页并进编辑版式，写不了版式时不可用、悬停写原因）与“单独看”（切到这个模块的分页）。卡窄于 22rem 时两个按钮只剩图标，名字在悬停提示与读屏名里。
- 卡身：版式画出来的内容。读取中写“读取中…”；读不出来写原因与“重试”；版式删空了写空态那一句（编辑与恢复在模块的分页里）。
- 值：版式里的 `<V>` 值是按钮，点了发 `value`，宿主在右侧抽屉（`EditDrawer`）里打开它的来历；视图标签（人物的短资料、数值的值卡）拿这个模块可写的入口，里面的“改”经宿主改在右侧抽屉里，不在卡里展开，下面的卡不被推开。
- 面与边：压在条目页的面上往上叠一层（`--panel-surface`），一圈发丝软边、`--radius-panel` 圆角；不画左边色条、不加阴影；卡头与卡身之间只靠留白。

## 数据

```ts
interface ModuleCardProps {
    world: CanonWorld;
    entry: string;
    namespace: string;
    label: string;
    iconClass: string;
    /** 字段数。 */
    fields: number;
    position: ReadPosition;
    mode: "actual" | "planned";
    /** 字段旁的“第 N 章改过”；默认空。 */
    marks?: Readonly<Record<string, string>>;
    tags?: TagKit | null;
    viewContext?: ((type: string) => ComponentViewContext | null) | null;
    /** 写不了版式的原因；默认空。 */
    layoutReason?: string;
}

interface ModuleCardEmits {
    (event: "value", place: string): void;
    (event: "entry", id: string): void;
    (event: "focus"): void;
    (event: "layout"): void;
    (event: "retry"): void;
}
```

## 状态

- 读取中、失败、空、有内容四态在卡身里换，卡头不动；换位置时读取层留着旧内容直到新的回来（`useWorldRead`），不闪“读取中”。四态之间直接换、不过渡：换位置是高频操作（书签带上连按方向键），过渡只会拖尾。
- 卡头按钮的悬停与按下走 `Button` 自己的过渡。

## 隐藏通道理由

- `state:inject`：经 `useCanonText()`、`useText()` 取宿主注入的翻译端口。
- `io:read`：自己读这个模块的版式（`useWorldRead(world, "layout", …)`）：几张卡各读各的，宿主不必为每个模块各开一份读取。Lab 不给它造世界，在条目页（`EntryPageHost`）里看。
