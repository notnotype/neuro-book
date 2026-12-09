---
标签: []
别名: ["评论内容区", "Shell Comments Body"]
---

# ShellCommentsBody

装配外壳的内部零件：评论面板的内容区。桌面并栏与手机底部抽屉共用它。只给 [`ReaderShell`](../ReaderShell.md) 用，不对外导出。

## 数据

```ts
props: {
    kind: "paragraph" | "chapter";   // 必填
    excerpt: string;                 // 被评论段落的摘录；必填，没有时给空串
}
slots: { default: () => unknown }    // 宿主的评论内容
```

没有事件与暴露的方法；根带 `data-reader-comments-body`。`kind` 为段评且有摘录时，内容区顶上画一段引文（左侧细线、衬线字、次要色，可选中），下面是插槽。

## 布局

纵向排列，间距 `--space-6`。宽度与滚动由外面的并栏或抽屉给，这里不设。
