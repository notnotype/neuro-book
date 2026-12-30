---
标签: [state:local, state:inject]
别名: ["场景轻浮窗", "Scene float"]
---

# WorkbenchSceneFloat

场景右侧按需打开的视图画成轻浮窗时的外框（[`ui/workbench-shell.md`](../../../../../../../docs/specs/ui/workbench-shell.md) 输出 46 的“左岛与右岛”）。它只画窗与头；视图的内容由外壳用 `Teleport` 送进来，和右岛里是同一个实例，换形态时输入、滚动与选中的页签都不丢。窗的外观、拖动与视口钳制归 nb-ui 的 [`FloatingShell`](../../../../../../nb-ui/src/components/feedback/FloatingShell.md)。

## 布局与交互

- 缺省贴右下角、停在收着的写作搭子上面，宽 372 像素，高到标题栏下为止、最高 660 像素；窄屏按视口收窄。没拖动过时稿纸让出它的宽度（外壳根的 `--workbench-float-reserve`），拖动过之后不再让。
- 头高 46 像素，整条能拖：左边是标题（视图接管标题区时是视图送来的文字），右边依次是视图自己的按钮、“停靠到右侧”、关闭。窄屏放不下右岛，不画“停靠到右侧”。
- 正文是一个空位，撑满头以下的全部高度，外壳把视图送进来，滚动归视图。
- Escape 关闭（视图里的浮层先处理的不算）。
- 开、关按 `FloatingShell` 的缩放与淡出走。关着时窗仍挂着、不可交互也不可见，视图留在里面。

## 数据

```ts
type Props = {
    open: boolean;
    /** 视图声明的标题：窗的可访问名称；视图没有接管标题区时也画在头里。 */
    label: string;
    /** 视图接管标题区的方式（`ViewHeadAlign`）；null 是没有。`"end"` 时标题照样由窗写，视图只送右端的按钮。 */
    viewHead: true | "start" | "end" | null;
    /** 能不能换成右岛。 */
    dockable: boolean;
    position: {x: number; y: number} | null;
    /** 标题栏的高度，窗不拖到它上面。 */
    topInset: number;
    /** 右下角收着的写作搭子占的高度：没拖动过时窗停在它上面。 */
    cornerReserve: number;
};

type Emits = {
    (event: "close"): void;
    (event: "dock"): void;
    (event: "update:position", position: {x: number; y: number}): void;
    /** 正文的空位挂上与拆掉。 */
    (event: "body", element: HTMLElement | null): void;
    /** 头里交给视图的位置；不接管标题区时是 null。 */
    (event: "head-slots", slots: PanelHeadSlots | null): void;
};
```

没有插槽与 expose。

## 不支持

改变大小、拖回布局里停靠、记住位置到下次打开应用。

## 隐藏通道理由

- `state:local`：头里几个位置的元素引用，挂上后经 `head-slots` 交出去。
- `state:inject`：经 `useWorkbenchText()` 取翻译端口。
