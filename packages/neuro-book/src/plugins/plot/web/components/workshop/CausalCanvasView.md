---
标签: [state:inject]
别名: ["因果画布", "Causal Canvas"]
---

# CausalCanvasView

故事编排页“因果梳理”的画布视图（[`plot/author-ui.md`](../../../../../../../../docs/specs/plot/author-ui.md) 输出 9）：同一批拍画成从左到右的连线图，看清哪几条线汇到一起、哪里时间倒置。只看与点选，不在画布上拖动或连线。

## 布局与交互

- 按最长前因链的深度分列，同列从上到下排；节点写安放位置与正文开头（超过 16 个字截断）。画布按自身尺寸画，宽过容器时在容器里横向滚动。
- 连线：主前因是实线，其余前因是虚线；时间倒置的连线用警告色虚线，中间有菱形“!”标记。倒置的节点描警告色边，未接因的节点是虚线边，选中的节点有底色。
- 点节点或焦点在节点上按 `Enter` 发 `select`；双击发 `edit`。点倒置标记或在它上面按 `Enter` 发 `fix-inversion`。

## 数据

```ts
type CausalCanvasViewProps = {
    /** 要画的拍；必填。 */
    beats: readonly WorkshopBeat[];
    /** 按 id 取拍，点倒置标记时用；必填。 */
    allBeatsById: ReadonlyMap<string, WorkshopBeat>;
    plotLinesById: ReadonlyMap<string, PlotLineSummary>;
    /** 章 id 到序号（从 1 起）；必填。 */
    chapters: ChapterIndex;
    /** 受控：选中的拍；必填，可为 null。 */
    selectedId: string | null;
};

type CausalCanvasViewEmits = {
    (event: "select", id: string): void;
    /** 双击节点；anchor 是修正浮层定位用的元素。 */
    (event: "edit", beat: WorkshopBeat, anchor: HTMLElement | null): void;
    (event: "fix-inversion", beat: WorkshopBeat, causeId: string, anchor: HTMLElement | null): void;
};
```

没有插槽、没有 expose；`attrs` 落在根上。

## 状态

没有拍时只写一句空状态。没有加载、出错与只读状态：由页面处理。
