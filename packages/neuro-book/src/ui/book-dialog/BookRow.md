---
标签: []
别名: ["书籍信息的行", "Book Row"]
---

# BookRow

书籍信息窗口里的一行，放在 [`BookGroup`](BookGroup.md) 的卡片里：左边标题与说明，右边一句值或控件。`link` 时整行是一个按钮，点它进到下一级或跳到别的分区。

## 布局

- 最矮 43px，左右留白 16px；行间线左右各缩进 16px。首尾两行的圆角跟着卡片，悬停的底色不露出角。
- 值最宽 260px，放不下时截断，悬停提示写全。右边至多占整行的 72%，标题总有地方；说明长时折行，不挤右边；`link` 的行说明只占一行，放不下时截断，悬停提示写全。窄到标题不足 140px 时，右边整块换到下一行。
- `marked` 在标题左边点一枚 5px 的强调色圆点，左留白加到 22px：这一行是这本书另设过的。
- `stack` 时控件排到标题下面，给选项多、一行放不下的选择。
- 带 `for` 的行（右边是输入框或下拉）标题与说明的行高是 21px，行跟着控件高一点。
- `icon` 画成 28px 的圆角小方块，底色是 `iconColor` 的淡色。

## 状态

- `link` 悬停加一层 4.5% 的底，过渡 `--motion-fast`；焦点环画在里面。
- `tone` 决定说明的颜色：出错用 `danger`，刚存好用 `success`。说明要长期占位（免得出错时把下面的行推走）时，平时也给一句。

## 数据

```ts
type Props = {
    title?: string;
    description?: string;
    value?: string;
    accent?: boolean;
    link?: boolean;
    icon?: string;
    iconColor?: string;
    stack?: boolean;
    marked?: boolean;
    /** 标题是哪个控件的标签 */
    for?: string;
    tone?: "muted" | "danger" | "success";
};
```

发 `open`（只在 `link` 时）。插槽 `default` 是右边的控件；`link` 时不放可点的控件（按钮里不能再有按钮）。单根，attrs 落在行上。
