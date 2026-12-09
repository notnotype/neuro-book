---
标签: [state:inject]
别名: ["阅读进度面板", "Reader Progress"]
---

# ReaderProgress

阅读进度面板的内容：当前章名与读数、上一章与下一章按钮夹着的进度滑块，以及“回到刚才的位置”。分页模式按页拖动（1 到 N），滚动模式按百分比拖动（0 到 100）。外壳（`Popover` 或底部 `Drawer`）由宿主给。行为合同见 [`site.novels`](../../../../docs/specs/site/novels.md) 输出 14。

## 布局

三行：章名与读数（分页写“第 N / M 页”，滚动写“N%”）；上一章、滑块、下一章；“回到刚才的位置”。第三行是固定高度的槽，按钮出现与消失只过渡透明度，不撑高面板；`returnAnchor` 为空时按钮不可聚焦、不可点。

## 交互

- 拖动滑块：滚动模式发出 `seek-progress`（0 到 100 的整数），分页模式发出 `seek-page`（页下标，从 0 起）；只有一页时滑块禁用。
- 上一章、下一章在没有对应章时禁用。
- “回到刚才的位置”发出 `return-to-anchor`，按钮上写 `returnAnchor.label`；多久后消失、什么时候出现由宿主决定（核心的 `JUMP_RETURN_TIMEOUT_MS`）。

## 数据

```ts
type ReaderProgressProps = {
    chapterTitle: string;
    /** 分页模式按页码调节，否则按百分比；必填 */
    isPaged: boolean;
    /** 滚动进度 0 到 100 */
    progress: number;
    /** 当前页码（从 1 起）与总页数 */
    currentPage: number;
    totalPages: number;
    hasPrevChapter: boolean;
    hasNextChapter: boolean;
    /** 非空时显示“回到刚才的位置”；必填（可为 null） */
    returnAnchor: ReaderJumpAnchor | null;
};

type ReaderProgressEmits = {
    (event: "seek-progress", percent: number): void;
    (event: "seek-page", pageIndex: number): void;
    (event: "prev-chapter" | "next-chapter" | "return-to-anchor"): void;
};
```

没有插槽与 expose；attrs 落在根 `div`。根带 `data-reader-progress-panel`，滑块带 `data-reader-progress-slider`，读数带 `data-reader-progress-value`，章切换带 `data-reader-progress-action`（`prev-chapter`、`next-chapter`），回到按钮带 `data-reader-action="return-jump"`。

## 不支持

不跳转：只发出目标，翻页与滚动由宿主调阅读舞台。
