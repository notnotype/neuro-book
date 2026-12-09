---
标签: []
别名: ["纸面", "Stage Paper"]
---

# StagePaper

阅读舞台的内部零件：纸面的底色、边线、阴影与内边距。只给 [`ReaderStage`](../ReaderStage.md) 内部用，不对外导出。

## 数据

```ts
props: {
    /** scroll：整章长纸；single：定高单页；spread：并排两叶的宽纸 */
    variant: "scroll" | "single" | "spread";
    isMobile: boolean;
}
```

默认插槽放纸面内容；attrs 落在根 `article`。根带 `data-reader-paper` 与 `data-reader-prose-surface`（点击判定里“点在正文空白处”的范围）。

## 布局

- 桌面纸面宽 960（对开 1260），水平内边距按包含块宽度动态扣，使正文列宽 `--nbr-measure` 在评论抽屉开合的过渡中不变。单页与对开最高 760，更高的容器里居中。
- 手机纸面铺满、无边线与圆角，内边距沿安全区留边。

## 注意事项

- 需要放它的祖先设置 `--nbr-paper-w`（缺省由舞台根给出）与 `--nbr-measure`。
- 浅色与深色由舞台根的 `color-scheme` 与主题令牌决定，纸面本身不判断明暗。
