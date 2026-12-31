---
标签: [state:none]
别名: ["叠在后面的那张纸"]
---

# ChapterSheetBack

叠在后面的那张纸：从前面那张的上边露出一截，写着它是什么、里面有什么，整条是一枚按钮，点了换到前面。

- 指着时往上抬一点。前面那张盖住它的下半截，所以它要排在前面那张之前、层级比它低。
- `face` 变了是换了另一张：字从 `from` 那边挪进来，只在这一截里看得见；里面的字改了直接换，不动。

## 数据

```ts
type Props = {
    icon: string;
    label: string;
    preview: string;
    face: string;
    hint: string;
    /** 换字往哪边挪（像素）。 */
    from: number;
};
type Emits = {turn: []};
```
