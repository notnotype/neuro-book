---
标签: [state:inject]
别名: ["纸卡的卡头", "章名"]
---

# ChapterSheetHead

粗纲与节拍两张纸共用的单行 44px 卡头，与人物、伏笔页的 `.cp-head` 同高同基线：粗纲顶头是章名菜单与右边字数；节拍传入 `heading` 时行首写标题（“节拍”），紧跟次级章名下拉与计数（有几条、已写几条）。章名是菜单，换章与换故事线都在里面。

- 没起名的章只写“第 N 章”，不写章号。看着别的故事线时章名后面写线名。
- 章名长时截断，悬停看全名；标题与右边的数在最窄右栏也单行不挤。

## 数据

```ts
type Props = {
    chapterId: string;
    /** 纸卡自身的标题（如“节拍”）；省略时单行画章名与计数。 */
    heading?: string | null;
    /** 章号；没起名的章为 null。 */
    no: string | null;
    title: string;
    fullTitle: string;
    line: string | null;
    items: readonly DropdownMenuItemData[];
    /** “8 条”“3 条 · 已写 2”；没有时为 null。 */
    count: string | null;
    /** 按住能拿出去单独摆：右端露出提手，悬停在头上写这一句。 */
    dragHint?: string | null;
};
type Emits = {pick: [id: string]};
```

## 隐藏通道理由

- `state:inject`：经 `usePlotText()` 取翻译端口。
