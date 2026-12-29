---
标签: [state:local, state:inject]
标题: 单书三十日名次与热度
验证入口: RadarDashboard
---

# RadarDossierTrajectory

伴读岛里的单书走势卡：实线是名次，底影是热度，可以叠一本同站参照书的名次虚线。几何计算在 `RadarBookDossier.ts`。

## 布局

- 标题右侧写明两种画法各代表什么；左侧名次刻度 `#1` 在顶，底部标起止与中间日期，最后一天是空心圆点。
- 底影只表示热度走向，不与名次共用刻度；图下写出最后一天的名次与热度实数，以及日均净增字数。

## 交互

- 从下拉里选一本同站作品，用虚线叠在同一条名次轴上；选空则移除。

## 数据

```ts
import type {RadarDashboardController} from "../dashboard-controller";

interface RadarDossierTrajectoryProps {
    /** 看板控制器。 */
    controller: RadarDashboardController;
}
```

无自定义 emits、无 slots、无 expose。

## 状态

- 缺采日折线与底影都断开。
- 只有一天快照时写出当天日期与名次，并说明次日起才有走势，不画线；那天没有名次时只留说明。

## 不支持

- 不叠跨平台的作品，不同时叠两本以上。

## 隐藏通道理由

- `state:local`：持有画布实测宽度。
- `state:inject`：通过 `useRadarText()` 读取当前语言文案。
