---
标签: []
别名: ["测量层", "Stage Measure Layer"]
---

# StageMeasureLayer

阅读舞台的内部零件：离屏测量层。把章扉和当前这一批块按目标列宽排一遍，让舞台量出真实高度来装页。不可见、不接收指针、对读屏隐藏。只给 [`ReaderStage`](../ReaderStage.md) 内部用，不对外导出。

## 数据

```ts
props: {
    chapter: ReaderChapterMeta;
    blocks: readonly ReaderBlock[];   // 整章的块
    folioStyle: "centered" | "left";
    isMobile: boolean;
    from: number;                     // 本批块的范围，左闭右开
    to: number;
    widthPx: number;                  // 块 HTML 的可用宽度
}
expose: {
    host: HTMLElement | null;         // 根元素，读各块高度
    folio: HTMLElement | null;        // 章扉容器，读章扉高度
    tail: HTMLElement | null;         // 末页收尾区容器，读收尾区高度（含它的上外边距）
}
```

没有事件与插槽。根带 `data-reader-measure-layer` 与 `aria-hidden`；每个块的包装带 `data-measure-idx`（块在 `blocks` 里的下标）。

## 注意事项

- 只挂 `from` 到 `to` 这一批块，量完换下一批；整章块不会同时在里面，长章也不会在主线程上一次性排版几千个块。批的大小与节奏在 `use-block-measurer.ts`。
- 必须放在设置了 `--nb-reader-font-size`、`--nb-reader-line-height` 等排版变量的元素里，量出的高度才和正文一致；块只经 `ReaderBlockHtml` 渲染。
- 收尾区（作者的话加章末操作）与真实纸面共用 [`StageLeafTail`](StageLeafTail.md)，只是带 `measure`、不带定位属性。评论条数用五位数占位、下一章按钮总是画，按最宽的情况量，所以真实收尾区不会比量出的高。它的高度只取决于列宽、字号与章的作者的话，与块高一起缓存，装页时交给 `paginateBlocks` 的 `tailHeightPx`，给末页留位置。
- 章扉用测量版（不带语义标题标签，不扣气泡轨道），其余排版与分页首页的紧凑章扉相同。
