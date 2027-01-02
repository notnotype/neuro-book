---
标签: [state:inject]
别名: ["纸卡的卡头"]
---

# ChapterSheetHead

粗纲、节拍、细纲、稿子四张纸共用的卡头：默认 44px 单行头，与人物、伏笔页的 `.cp-head` 同高同基线；细纲手稿清读纸页（`variant="script"`）采用 16px 主标题与淡墨计数紧邻左排、右端挂 `#actions` 插槽与拖出提手、左右内缩 18px 的极淡细底线。叠着、浮着都用它，拿起来的那一刻头不变样。

- 分屏开着两章时页名后面用浅字写章名，只是字，不能点；平时不写。这里不换章：看哪一章跟着正文走。
- 窄的时候先截章名，再截右边的数；页名不让。

## 数据

```ts
type Props = {
    /** 页名：粗纲、节拍、细纲、稿子。 */
    heading: string;
    /** 分屏开着两章时写在页名后面；平时为 null。 */
    chapter?: string | null;
    /** “8 条”“3 条 · 已写 2”“2 场 · 9 拍”；没有时不写。 */
    count?: string | null;
    /** 按住能拿出去单独摆：右端露出提手，悬停在头上写这一句。 */
    dragHint?: string | null;
    /** `script` 为手稿清读纸页头。 */
    variant?: "default" | "script";
};
type Slots = {
    /** 右端附加快捷动作（如细纲卡头「记整章旁批」按钮），内部由 `data-no-drag` 包裹，不触发拖出浮窗。 */
    actions?: () => unknown;
};
```

根节点 `<header>` 透传 `$attrs`（工作台拖拽标记 `data-scene-detach` / `data-window-drag` 经此落位），无额外 `defineExpose`。

## 隐藏通道理由

- `state:inject`：经 `usePlotText()` 取翻译端口。
