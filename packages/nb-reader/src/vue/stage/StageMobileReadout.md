---
标签: []
别名: ["手机极简读数", "Stage Mobile Readout"]
---

# StageMobileReadout

阅读舞台的内部零件：手机收栏后留在正文区的极简读数。滚动模式贴底一条 2px 进度线，分页模式右下角一行页码。只给 [`ReaderStage`](../ReaderStage.md) 内部用，不对外导出。

## 数据

```ts
props: {
    mode: "scroll" | "paged";
    progress: number;        // 滚动进度 0 到 100
    pageIndicator: string;   // 分页读数
    barsOpen: boolean;       // 栏展开时淡出
}
```

没有事件、插槽与暴露的方法。进度线带 `data-reader-mobile-progress-line` 且对读屏隐藏（顶栏与进度面板才是读屏的入口）；页码带 `data-reader-mobile-page-indicator`，栏展开时 `aria-hidden`。

## 状态

绝对定位，不占文档流，不推动正文，不接收指针。栏展开与收起只过渡透明度。

## 已知偏差

进度线用 `Progress` 最细档外包 2px 高的裁切容器，等 w00063 t20 的发丝档合入后换掉。
