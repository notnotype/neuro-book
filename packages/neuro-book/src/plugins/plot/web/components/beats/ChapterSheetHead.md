---
标签: [state:inject]
别名: ["纸卡的卡头", "章名"]
---

# ChapterSheetHead

粗纲、节拍、细纲三张纸共用的卡头：章号、章名与右边一句“有多少”。章名是菜单，换章与换故事线都在里面。

- 没起名的章只写“第 N 章”，不写章号。看着别的故事线时章名后面写线名。
- 章名长时截断，悬停看全名；右边的数不挤。

## 数据

```ts
type Props = {
    chapterId: string;
    /** 章号；没起名的章为 null。 */
    no: string | null;
    title: string;
    fullTitle: string;
    line: string | null;
    items: readonly DropdownMenuItemData[];
    /** “8 条”“1 场 · 8 条”；没有时为 null。 */
    count: string | null;
    /** 按住能拿出去单独摆：右端露出提手，悬停在头上写这一句。 */
    dragHint?: string | null;
};
type Emits = {pick: [id: string]};
```

## 隐藏通道理由

- `state:inject`：经 `usePlotText()` 取翻译端口。
