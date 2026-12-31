---
标签: [state:none]
别名: ["叠在后面的那张纸"]
---

# ChapterSheetBack

叠在后面的那张纸：从前面那张的上边露出一截，写着它是什么、里面有什么，整条是一枚按钮，点了换到前面。

- 指着时往上抬一点。前面那张盖住它的下半截，所以它要排在前面那张之前、层级比它低。
- 给了 `detach` 时右端有把手，按住这一截直接拖出去单独摆；工作台按 `data-scene-card-peek` 知道量到的只是一截，不拿它当窗的大小。
- 给了 `badge` 时右端有一枚带圆点的小标：节拍在前、粗纲又有新内容时写“有新改动”。正在拆、没拆成时没有，那时底栏在说。
- `face` 变了是换了另一张：字从 `from` 那边挪进来，只在这一截里看得见；里面的字改了直接换，不动。

## 数据

```ts
type Props = {
    icon: string;
    label: string;
    preview: string;
    /** 右端的小标；没有就不画。 */
    badge?: string | null;
    face: string;
    hint: string;
    /** 换字往哪边挪（像素）。 */
    from: number;
    /** 拖出去是哪个视图；不能单独摆时没有。 */
    detach?: string;
};
type Emits = {turn: []};
```
