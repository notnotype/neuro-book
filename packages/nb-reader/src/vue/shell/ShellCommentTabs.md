---
标签: [state:inject]
别名: ["评论范围切换", "Shell Comment Tabs"]
---

# ShellCommentTabs

装配外壳的内部零件：评论面板顶上“段评 / 章评”的轻盈切层入口。只给 [`ReaderShell`](../ReaderShell.md) 用，不对外导出。

## 数据

```ts
props: {
    kind: "paragraph" | "chapter";   // 当前范围；必填
    paragraphCount: number;          // 必填
    chapterCount: number;            // 必填
    paragraphSelectable: boolean;    // 没有选中的段落时不显示禁用的段评灰块；必填
}
emits: { "update:kind": [kind: "paragraph" | "chapter"] }
```

没有插槽与暴露的方法；根节点恒带 `data-reader-comments-tabs`：存在选中段落（或当前位于段评层）时渲染 nb-ui 无底槽 `ViewSwitch`（带等宽数字计数与方向键漫游），否则渲染同高的单层章评标题与计数。

## 状态

- 无选中段落且处于章评层：仅显示章评标题与条数，不露出灰显的“段评”按钮；高度与 `ViewSwitch` 的 `sm` 档一致，切换时无纵向跳动。
- 有选中段落：两层以无底槽 `ViewSwitch` 排开，点选或方向键在段评与章评之间切换。
- 当前范围是“段评”而 `paragraphSelectable` 为假（仅宿主主动打开无段落的段评面板时出现）：仍渲染 `ViewSwitch` 并将段评项置为禁用，允许切回章评。
