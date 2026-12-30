---
标签: [state:local, state:inject, env:dom]
别名: ["跨章伏笔", "Foreshadowing strands"]
---

# ArrangeStrands

章节编排里贴着章列的跨章伏笔（[`plot/chapter-arrange.md`](../../../../../../../../docs/specs/plot/chapter-arrange.md) 输出 28）：一条伏笔一根弦，两把尺。珠子与线的画法同 `ForeshadowTimeline`，位置由 `beats/arrange-axis.ts` 算。

## 布局与交互

- **标题条** 34 像素，挨着章列的一侧画分隔线（`edge`）：折展按钮（条数在里面）、图例、比例尺、“新建伏笔”（窄于 640 像素时只剩图标）。收起后只剩它。贴底边、工作台右下角收着写作搭子时，收起的（或展开了却不到两行的）标题条与行尾的“第 N 章 →”往里让。
- **弦**：一行 41 像素，久没提的在前；名字前的圆点是重要程度，颜色同脉络轴。至多露出四行半，也不超过窗口高的三成、画布舞台高的四成。上面吸顶一条刻度与朱砂章签，朱砂虚竖线穿过各行。行多时竖着滚，只画看得见的几行与上下各三行，另留着最后聚焦或选中的那一行与它的上下行。
- **卷内同轴**：珠子在章列正中，下面写章号，横向平移按 `axis.scrollX` 直接写在各平移层的 `transform` 上（`beats/axis-planes.ts`），与章列同一帧。刻度只画视野左右各一屏以内的。`axis.chapters` 不换数组时，横滚不重算珠子与线的位置。名字浮在弦的上方、贴着左边不走，后面写视野外的上一颗；下一颗写在行尾，点了发 `jump`。朱砂针滚出视野时章签停在那一侧的边上，点了发 `jump`。
- **全书压缩**：各章等分铺进可见宽，名字单独占左边一列（208 像素，窄于 640 时 132）。`axis.horizontal` 为假时只有这一种，不画比例尺。
- 点一行发 `select(行, null)`，点珠子发 `select(行, 珠子)`。
- 键盘：名字按钮在 Tab 顺序里，上下键换行；右键进到珠子、左右键走、左到头回到名字。走到视野外的珠子时发 `jump` 把那一章滚进来。

## 数据

```ts
type ArrangeStrandsProps = {
    axis: ArrangeAxis;
    lanes: readonly TimelineLane[];
    /** 章 id 到序号，与 `lanes` 用的是同一份。 */
    chapters: ChapterIndex;
    /** 写到第几章；0 不画针。 */
    now: number;
    scale: "coaxial" | "book";
    open: boolean;
    /** 贴章列的哪一边；缺省 `bottom`。 */
    edge?: "top" | "bottom";
    nameOf: (id: string) => string;
    status: (lane: TimelineLane) => {text: string; warning: boolean; success: boolean};
    selected?: string | null;
    loading?: boolean;
    blockedReason?: string;
};

type ArrangeStrandsEmits = {
    (event: "update:scale", value: "coaxial" | "book"): void;
    (event: "update:open", value: boolean): void;
    (event: "select", lane: string, bead: string | null): void;
    (event: "jump", chapter: string): void;
    (event: "create"): void;
};
```

没有插槽与 expose。

## 状态

- 折展走 `grid-template-rows` 与 `--motion-layout`；换比例尺时弦整块淡入（`playContentEnter`），珠子不逐颗滑动。减弱动效时都直接换上。
- 换边（编排景与 IDE 之间切换）随模式切换整块换上，没有自己的过渡。
- 没有一条有节点的伏笔：写一句。读取中写“正在读取”。
- 不能写：“新建伏笔”停用，悬停写原因；看与跳照旧。

## 隐藏通道理由

- `state:local`：滚到第几行，最后聚焦或选中的是哪一行；只决定画哪几行。
- `env:dom`：读弦的竖向滚动位置，用 `ResizeObserver` 在页面停放再回来时重读；平移层的 `transform` 直接写在元素上。
- `state:inject`：界面文字经注入的文字端口取。
