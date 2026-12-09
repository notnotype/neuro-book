---
标签: []
---

# SectionCard

分节内容所在的一张“纸”：面板底、圆角，纸上不再套框。页标题在卡外（`PageHeader`）；卡内标题只在一页有几张卡、需要分开称呼时才给。

## 布局

`--panel-surface` 底、`--radius-panel` 圆角。内边距 `default` 为 28×32 像素，`list`（整卡是一列行时）上下收到 8 像素；720 像素以下左右收到 20 像素。有 `title` 时卡头下一道 `--divider`；有 `actions` 插槽时底部一行操作，上面一道 `--divider`，按文档顺序从左排、装不下换行。

## 数据

```ts
type SectionCardProps = {
    /** 卡内标题（h2）；不传时没有卡头 */
    title?: string;
    /** 默认 "default" */
    padding?: "default" | "list";
};

type SectionCardSlots = {
    default?: () => unknown;
    /** 底部操作行：按钮与它们的状态行 */
    actions?: () => unknown;
};
```

根元素是 `<section>`：有 `title` 时自动以它为名称；没有时调用方用 `aria-labelledby` 指到卡外的页标题。attribute 落在根元素。没有 emits 与 expose。

## 不支持

不带状态行：结果写在哪、占不占位由调用方定。
