---
标签: []
别名: ["书籍信息的组", "Book Group"]
---

# BookGroup

书籍信息窗口（[`workbench/bookshelf.md`](../../../../../docs/specs/workbench/bookshelf.md) 的“书籍信息窗口”）里的一组：小标题、右边的说明或操作，下面一张纸卡。各插件交进来的分区（故事时间、单独设置、导出）都用它，和窗口自己的几页同一副样子。设置窗口里的组是 [`SettingsGroup`](../settings/SettingsGroup.md)，字号与间距大一档，两者不混用。

## 布局

- 标题 12.5px 加粗次要色，离卡片 6px；说明 12px。组与组相隔 16px。
- 卡片圆角 11px、一像素描边，没有内边距；行（[`BookRow`](BookRow.md)）自己留白、自己画行间线。
- `bare` 时不套卡片，给自己画版面的内容（格式卡片这类）。

## 数据

```ts
type Props = {title?: string; note?: string; bare?: boolean};
```

插槽 `default` 放行，`actions` 放标题右边的操作。标题、说明与操作都没有时不画标题行。没有 emits、expose。
