---
标签: [state:local, state:inject]
标题: 多赛道走势图
验证入口: RadarDashboard
---

# RadarGenreTrendChart

双联画布右侧「多赛道走势」页签的折线图：几个主要题材的逐日热度中位数。几何计算在同名 `.ts`，不碰 DOM。

## 布局

- SVG 按容器实测宽度画，坐标文字不随容器缩放；左侧四条刻度，底部只标首、中、尾三个日期。
- 赛道名写在线尾、与线同色，挨得太近时上下错开，超过约六个汉字宽就截断、悬停给全名；图下一行是当前日期各赛道的中位数。

## 交互

- 悬停或用键盘聚焦某个日期，竖线移到那天，下方读数换成那天的榜面中位与共同留榜样本的同书变化中位；移开回到最后一天。

## 数据

```ts
import type {RadarDashboardController} from "../dashboard-controller";

interface RadarGenreTrendChartProps {
    /** 看板控制器。 */
    controller: RadarDashboardController;
}
```

无自定义 emits、无 slots、无 expose。

## 状态

- 缺采日没有点，折线在那里断开，不用直线连过去；前后都缺采的那一天画成一个圆点。
- 只有一天快照时显示解锁说明，不画图。
- 竖线与读数随日期即时切换，没有过渡。

## 不支持

- 不画预测线，也不把不同平台的热度放进同一张图。

## 隐藏通道理由

- `state:local`：持有当前悬停或聚焦的日期与画布实测宽度。
- `state:inject`：通过 `useRadarText()` 读取当前语言文案。
