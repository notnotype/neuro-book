---
标签: [state:local, state:inject]
别名: ["分页正文体", "Stage Paged Body"]
---

# StagePagedBody

阅读舞台的内部零件：分页模式的正文体。按 `isSpread` 画单页纸或对开纸；桌面另有左右边缘翻页箭头与底部的“上一页 读数 下一页”行，手机只有纸（页码读数由舞台画在右下角）。只给 [`ReaderStage`](../ReaderStage.md) 内部用，不对外导出。

## 数据

```ts
props: {
    chapter: ReaderChapterMeta;
    isMobile: boolean;
    isSpread: boolean;
    sheet: ReaderPageSheet;      // 单页模式的当前页
    pair: SpreadPair;            // 对开模式的当前对开页（含偶数页时末尾的章末对）
    folioStyle: "centered" | "left";
    view: StageBlockView;
    isAtFirstPage: boolean;
    isAtLastPage: boolean;
    canGoPrev: boolean;          // 不在首页，或有上一章
    canGoNext: boolean;
    pageIndicator: string;       // 页码行的读数
    chapterCommentCount: number;
    direction: "next" | "prev";
    flipKey: number;             // 翻页序号
}
emits: {
    "prev-page": [];             // 箭头或页码行按钮；是翻页还是翻章由舞台按位置决定
    "next-page": [];
    "open-paragraph-comments": [paragraphKey: string];
    "open-chapter-comments": [];
    "next-chapter": [];
}
expose: {
    el: HTMLElement | null;      // 分页体元素，舞台量版心尺寸用
}
```

没有插槽。根带 `data-reader-paged-body` 与 `data-reader-prose-surface`。页码行带 `data-reader-interactive`，两个按钮带 `data-reader-pager="prev"` 与 `"next"`，读数带 `data-reader-page-indicator`。

## 交互

- 在首页时“上一页”按钮与箭头改写成“上一章”（有上一章时），末页同理；没有可去的地方时禁用，悬停提示写“已是第一章第一页”或“已是最后一章最后一页”。
- 箭头与页码行按钮都带 `data-reader-interactive`，点它们不会被当成点正文。

## 布局

桌面分页体左右各留 56px，纸面与页码行垂直居中；手机不留边，纸面铺满。
