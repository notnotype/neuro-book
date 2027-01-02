---
标签: [state:local]
别名: ["书籍信息的封面", "Book Volume"]
---

# BookVolume

书籍信息窗口里的那本书：作者的封面图，或按书名与主题色画的精装布面。和书架上的 [`BookCover`](BookCover.md) 是两种画法：那边要在一排书里认得出题材，这边是手里拿着的一本，有书脊、金线与厚度，打开窗口时还要放大到整扇窗。

## 布局

- `page` 是 110×156，`mini` 是 34×48，`full` 撑满父元素，书脊、金线与书名按 `scale` 放大。
- 布面取主题色一半、压进深蓝；书名竖排烫金，按字数分 19、15、13px 三档，都落在金线框里，再长截断加省略号；`mini` 只排一列、前四个字。布面与烫金不随界面主题变。
- 封面图取不到时退回布面。

## 数据

```ts
type Props = {title: string; color: string; src?: string | null; size?: "mini" | "page" | "full"; scale?: number};
```
