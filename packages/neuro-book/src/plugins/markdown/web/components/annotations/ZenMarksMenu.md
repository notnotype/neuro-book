---
标签: [state:local, state:inject, env:portal]
别名: ["禅模式的标记弹层", "Zen marks menu"]
验证入口: WorkbenchShell
---

# ZenMarksMenu

禅模式顶条上“标记”按下去的弹层（w00076 t21 定稿）。按钮由顶条画（`trigger` 插槽），弹层贴在它下面右对齐。标签条上的随手开关是 `AnnotationsMenu`，两处拨的是同一份状态。

## 布局与交互

- 最上面“暂时隐藏全部标记”：只管这一次禅模式，和 Alt+M 是同一个开关，不动设置。
- 下面“随平时设置显示”，每类一行带说明的开关：开着是设置里打开了、这个标签页也没藏着；拨动写设置。行下的提醒（`note`）几类并成一个“行下提醒”。最后一行是批注，说明里写这一章有几条。总开关收着时这几行变淡，仍能拨。
- 没写进设置时写一行原因；“打开写作与标记设置…”先关弹层再开设置窗口。

## 数据

```ts
type Props = {
    hidden: boolean;
    rows: ReadonlyArray<AnnotationRow>;
    /** 这个标签页的随手总开关。 */
    shown: boolean;
    commentsShown: boolean;
    comments: number;
    failed: boolean;
};

type Emits = {
    "update:hidden": [hidden: boolean];
    open: [open: boolean];
    /** `ids`：并成一行的几类。 */
    toggle: [ids: ReadonlyArray<string>, on: boolean];
    toggleComments: [on: boolean];
    settings: [];
};

type Slots = {trigger?: (props: {menu: boolean}) => unknown};
```

## 隐藏通道理由

- `env:portal`：弹层由 nb-ui 的 `Popover` 送到 `body`，样式在 `src/shared/zen-popover.css`，与“版面”弹层共用。
- `state:inject`：翻译端口。
