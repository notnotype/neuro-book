---
标签: [state:local, state:inject]
别名: ["禅模式的目录抽屉", "Zen directory"]
验证入口: WorkbenchShell
---

# WorkbenchZenDirectory

禅模式里从左边滑出来的目录。它只画外框与头；里面还是左岛那一份章节视图，由外壳用 `Teleport` 送进来，所以筛选、展开与滚动位置进出都不丢。

## 布局与交互

- 固定在窗口左边 12 像素、顶 56 像素（让开顶条），底 12 像素，宽 276 像素，窄屏按视口收窄；盖在桌面上，不推稿纸。
- 头高 48 像素，是视图自己送来的标题与按钮，右端一枚收起。底栏只留“定位到当前章”，显示方式在“更多”里（给视图的变量 `--chapters-density-display`）。正文是一个空位，滚动归视图。
- 开合由外壳定：点顶条的章名、指针贴到窗口左缘打开；点外面、按 Escape、点关闭收起。
- 关着时仍挂着，`inert`、不可见，视图留在里面。

## 数据

```ts
type Props = {
    open: boolean;
    /** 视图声明的标题：抽屉的可访问名称；视图没有接管标题区时也画在头里。 */
    label: string;
    /** 视图接管标题区的方式，同 `WorkbenchSceneFloat`；null 是没有。 */
    viewHead: true | "start" | "end" | null;
};

type Emits = {
    (event: "close"): void;
    /** 正文的空位挂上与拆掉。 */
    (event: "body", element: HTMLElement | null): void;
    /** 头里交给视图的位置；不接管标题区时是 null。 */
    (event: "head-slots", slots: PanelHeadSlots | null): void;
};
```

没有插槽与 expose。

## 状态

开合动透明度与横向位移，时长与缓动见 nb-ui 设计语言的状态切换总表；减弱动效时直接到位。

## 不支持

改宽、停靠、拖动。

## 隐藏通道理由

- `state:local`：头里几个位置的元素引用。
- `state:inject`：经 `useWorkbenchText()` 取翻译端口。
