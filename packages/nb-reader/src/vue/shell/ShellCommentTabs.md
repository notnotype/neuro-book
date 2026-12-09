---
标签: [state:inject]
别名: ["评论范围切换", "Shell Comment Tabs"]
---

# ShellCommentTabs

装配外壳的内部零件：评论面板顶上“段评（n）｜章评（n）”的切换。只给 [`ReaderShell`](../ReaderShell.md) 用，不对外导出。

## 数据

```ts
props: {
    kind: "paragraph" | "chapter";   // 当前范围；必填
    paragraphCount: number;          // 必填
    chapterCount: number;            // 必填
    paragraphSelectable: boolean;    // 没有选中的段落时“段评”不可选；必填
}
emits: { "update:kind": [kind: "paragraph" | "chapter"] }
```

没有插槽与暴露的方法；根是 nb-ui 的 `SegmentedControl`，带 `data-reader-comments-tabs`。

## 状态

“段评”不可选时仍显示条数；当前范围是“段评”而它又不可选，只会出现在宿主让外壳打开了没有段落的段评面板时，外壳自己不会走到这里。
