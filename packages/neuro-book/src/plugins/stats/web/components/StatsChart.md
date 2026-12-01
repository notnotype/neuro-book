---
标签: [state:local]
验证入口: StatsPage
---

# StatsChart

统计页的一张坐标图（[`stats/local.md`](../../../../../../../docs/specs/stats/local.md) 输出 13）：ECharts 的容器。它不知道画什么：配置由调用方按主题、提示框的拼法与动效生成（`charts/options.ts` 的 `netOption`、`modelOption`），这里管建图、尺寸、换明暗与卸载。做法同官方站看板的 `TrendChart`。

## 布局

宽度占满父级，高度由 `height` 给（统计页用 200px）。图里的颜色从容器的计算样式读（`charts/theme.ts`）：正文、弱化文字、分隔线、面板、强调色，以及统计页的 `--stats-*` 变量，所以要放在 [`StatsPage`](StatsPage.md) 里面才读得到：读不到会抛错（不悄悄画成黑色），单独挂这个组件的地方要先给出这些变量。

## 交互

- 悬停：ECharts 的提示框，内容由配置里的 `tooltip` 给，拼成元素（不经 `innerHTML`）。
- 读屏：容器是 `role="img"`，名字是 `label`；图里的数在页面上另有文字或表格。

## 动效

- 建图与换数据时 ECharts 自己的过渡（约 240 到 280ms）；`prefers-reduced-motion: reduce` 时不放动画，并跟着这个偏好的变化重画。
- 换明暗：根元素的属性变了之后下一帧重读颜色、整份重画。

## 数据

```ts
defineProps<{
    label: string;   // 读屏的概括
    height: number;  // 像素
    option: (theme: ChartTheme, render: TooltipRenderer, animation: boolean) => ChartOption;  // 换了函数就重画
}>();
```

没有 emits、slots 与 expose；attrs 落在根元素上。画完之后根带 `data-stats-chart-drawn`，浏览器测试与截图等它。

## 状态

- 容器还没有尺寸（刚挂上、组件测试里）：不建图，什么都不画。
- 加载、空、失败：没有，由页面决定画不画这张图。

## 不支持

- 图例、缩放、拖动、导出：图例由页面用 HTML 画。

## 隐藏通道理由

- `state:local`：图的实例、观察器与排着的那一帧，卸载即释放。
