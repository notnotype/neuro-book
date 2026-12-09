---
标签: [state:inject]
别名: ["舞台空态", "Stage State"]
---

# StageState

阅读舞台的内部零件：没有内容可画时的两种空态，内容来源不支持（`unsupported`）与章节不存在（`missing`）。只给 [`ReaderStage`](../ReaderStage.md) 内部用，不对外导出。

## 数据

```ts
props: {
    kind: "unsupported" | "missing";
    title?: string;         // 仅 missing 用；缺省取目录里的“未找到该章节”
    description?: string;   // 仅 missing 用
}
emits: {
    back: [];   // 点击空态里的返回按钮
}
```

没有插槽与暴露的方法。根带 `data-reader-state="unsupported"` 或 `"missing"`，按钮带 `data-reader-interactive`（点它不当作翻页或切栏）。unsupported 的按钮写“返回当前章节”，missing 的写“回到目录”。
