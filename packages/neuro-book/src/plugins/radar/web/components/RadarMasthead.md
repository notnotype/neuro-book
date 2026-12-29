---
标签: [state:local, state:inject]
标题: 观风志顶栏刊头
验证入口: RadarDashboard
---

# RadarMasthead

扫榜采风看板顶栏刊头：刊名与快照时刻、声明驱动的平台切换（内置源、活动扩展源与历史已停用只读源）、历史快照日期回拨器（`◀ YYYY-MM-DD ▶`）、采集通道浮层与 `⋯` 更多工具菜单。榜单范围、频道、比较窗口与事实题记在主岛第一行，见 `RadarBoardBar`。

## 布局

没有自己的纸面，直接落在看板底色上，按自身容器宽度排版：
- `≥ 1180px`：一行三段，刊名在左、平台签居中、日期与工具在右；右段不折行，空间不足时平台签在自己的条内横滚。
- 更窄时平台签单独占第二行；`390px` 下日期与工具也自然折行。平台条还能滚动的一侧边缘渐隐，页面不横向溢出。
- 选中的平台是浮起的纸块（`nb-ui-plate`），平台条没有底槽。

## 交互

- 点击活动平台签或从历史停用源菜单选择平台，原子切换 `DashboardSliceContext`。
- 点击 `◀` / `▶` 在本地已有快照日期间逐期回拨；点开日期按钮在弹出面版中仅列出本地存在切片的日期并支持一键回到最新期。
- `⋯` 菜单打开 Markdown 选题简报、CSV/JSON 公开数表、StyleLab 语料包预演、存储清理与扫榜数据源设置。

## 数据

```ts
import type {RadarDashboardController} from "../dashboard-controller";

interface RadarMastheadProps {
    /** 看板控制器。 */
    controller: RadarDashboardController;
    /** 无打开作品的书架叠层态下显示返回书架入口；默认 false。 */
    showBackToShelf?: boolean;
}
```

无自定义 emits、无 slots、无 expose；未声明 attrs 落到根 `<header>`。

## 状态

- 平台激活态与日期可用态的色彩与边框切换使用 `--motion-fast` 与 `--ease-layout`。

## 不支持

- 不展示常驻 JSON 契约弹窗按钮或模拟注入按钮。
- 不放亮暗主题开关：外观由工作台统一管理。

## 隐藏通道理由

- `state:local`：持有历史日期选择 `Popover` 的开合状态与平台条两端是否还能滚动。
- `state:inject`：通过 `useRadarText()` 读取当前语言文案。
