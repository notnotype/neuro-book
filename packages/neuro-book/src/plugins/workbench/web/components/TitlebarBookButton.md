---
标签: [state:inject]
别名: ["书名按钮", "Book Button"]
---

# TitlebarBookButton

标题栏左上角的书名（[`ui/workbench-shell.md`](../../../../../../../docs/specs/ui/workbench-shell.md) 输出 28、46）：一本小书加宋体书名，点它打开书籍信息窗口。场景模式与 IDE 模式画同一枚；没有打开作品时由外面换成“打开项目…”，不用它。

## 布局

- 高 32px、最宽 230px、圆角 9px；小书 15×21px，布面取书的颜色（混入深蓝压暗），烫金细框。书名 15px 宋体加粗，放不下时截断，悬停提示写全名。
- `compact` 时只留小书，读屏仍读全名。

## 状态

- **平时**没有底色；**悬停**小书向左掀开一点，加一层浅底。
- **窗口开着**（`open`）：浮起的纸片底，小书保持掀开；`aria-expanded` 为真。
- **书取出去了**（`out`）：小书的位置空着，不让书名左移。窗口收完、`out` 变假时小书立即出现，不淡入：飞回来的那本正好停在这里，再淡入会闪一下。
- 过渡：底色与阴影 `--motion-fast`，小书的转动 `--motion-move`，都用 `--ease-layout`；减弱动效时小书不转。

## 数据

```ts
type Props = {
    title: string;
    /** 书的颜色，`#rrggbb`；null 是还没读到，用中性的灰蓝。 */
    color: string | null;
    open?: boolean;
    out?: boolean;
    /** 只留小书。 */
    compact?: boolean;
};
```

发 `press`：点了一下或按了 Enter、空格；双击的第二下不发，免得刚打开的窗口又被关掉。单根 `button`，attrs（`data-*`）落在它上面；没有 slots、expose。小书带 `data-titlebar-book`：窗口从它的位置取出、收回书（`shared/titlebar-book.ts` 的 `TITLEBAR_BOOK_SELECTOR`）。

## 隐藏通道理由

- `state:inject`：经 `useWorkbenchText()` 取宿主注入的翻译端口，与 `WorkbenchTitleBar` 相同。
