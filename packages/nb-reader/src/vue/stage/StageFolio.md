---
标签: [state:inject]
别名: ["章扉", "Stage Folio"]
---

# StageFolio

阅读舞台的内部零件：章首的卷名与章序、章名、字数与更新时间、一条短线。只给 [`ReaderStage`](../ReaderStage.md) 内部用，不对外导出。

## 数据

```ts
props: {
    chapter: ReaderChapterMeta;
    folioStyle: "centered" | "left";
    isMobile: boolean;
    /** full：滚动模式；compact：分页首页；measure：离屏测量层里的副本，不带语义标签 */
    variant: "full" | "compact" | "measure";
}
```

没有事件、插槽与暴露的方法；attrs 落在根元素。语义版根带 `data-folio-style`（站点现有的定位约定），测量版不带，免得选择器先命中离屏副本。

## 布局与排版

- 居中版所有行居中，短线 40px；左齐版靠左，短线通栏。
- 右侧留出段评气泡轨道的宽度（测量版不留：测量层的宽度已经是扣掉轨道后的正文宽）。
- 字数一万以上按语言缩写（中文“1.2万字”，英文“12K words”），不够一万写整数。

## 注意事项

测量版必须与紧凑版共用同一份排版，否则测出的章扉高度和实际渲染的不一致，首页的块会被挤出页底或留出空白。
