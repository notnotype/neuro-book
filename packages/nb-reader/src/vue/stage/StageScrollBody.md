---
标签: [state:local, state:inject]
别名: ["滚动正文体", "Stage Scroll Body"]
---

# StageScrollBody

阅读舞台的内部零件：连续滚动模式的正文体。一张长纸，依次是章扉、整章块列表、作者的话、上一章与下一章按钮、宿主的章末插槽；加载中时同一个容器里画骨架。只给 [`ReaderStage`](../ReaderStage.md) 内部用，不对外导出。

## 数据

```ts
props: {
    chapter: ReaderChapterMeta | null;   // 加载中或没有章时画骨架
    blocks: readonly ReaderBlock[];
    folioStyle: "centered" | "left";
    view: StageBlockView;
    isMobile: boolean;
    loading: boolean;
    transitionKey: number;               // 切章时递增，整张纸重新挂载并淡入
}
emits: {
    scroll: [];                                        // 滚动容器的 scroll 事件（被动监听）
    "open-paragraph-comments": [paragraphKey: string];
    "prev-chapter": [];
    "next-chapter": [];
}
slots: {
    "chapter-end"?: () => unknown;   // 上下章按钮下方，宿主放章评列表；不给就不画这一区
}
expose: {
    el: HTMLElement | null;          // 滚动容器，舞台读滚动位置与跳转用
}
```

根带 `data-reader-prose-surface`；非加载态带 `data-reader-scroll-body`，加载态带 `data-reader-state="loading"`、`role="status"` 与 `aria-busy`。正文列带 `data-reader-track`、`data-reader-prose`。上下章按钮在 `<nav>` 里，带 `data-reader-interactive` 与 `data-reader-nav`；没有上一章或下一章时对应按钮禁用。

## 布局

纸面宽 960（手机铺满），正文列宽 `--nbr-measure`。滚动容器是页面里唯一的纵向滚动区，顶部留出栏高（`scroll-padding-top`），底部留出手机底栏。切章只做透明度过渡，减弱动效偏好下同样是淡入淡出。
