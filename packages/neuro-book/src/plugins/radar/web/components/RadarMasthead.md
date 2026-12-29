---
标签: [state:local, state:inject]
标题: 观风志顶栏刊头与事实题记
验证入口: RadarDashboard
---

# RadarMasthead

扫榜采风看板顶栏刊头：承载声明驱动的平台切换（内置源、活动扩展源与历史已停用只读源）、频道与榜单范围选择、比较窗口切换、历史快照日期回拨器（`◀ YYYY-MM-DD ▶`）、采集通道浮层与右上角 `⋯` 更多工具菜单，并在刊头下方展示单行可点击楷体确定性事实题记与非打扰后台新快照冻结切换入口。

## 布局

采用紧凑双行结构（桌面总高约 `74px`），不占首屏图表与主表预算：
- 上行工具条：左侧为可选返回书架键、`观风志` 宋体刊名与平台切换签；中部为单行浮纸频道筛选条（`FilterBar`）、榜单下拉、比较周期下拉（`Select`）与日期回拨器；右侧固定为「采集与通道」胶囊与 `⋯` 工具菜单（移除全部常驻 JSON 契约按钮与模拟按钮）。
- 下行事实题记带：以 `1px` `--divider` 分隔，左侧为楷体（`--font-emphasis`）单行可点击事实计数，右侧在同一水平轨道内按需浮现冻结新切片或快照过期恢复动作，绝不垂直插拔推挤下方列表。
- `390×844` 窄屏下控件自然折行且平台条内部平滑横滚，还能滚动的一侧边缘渐隐提示，无页面级水平溢出。

## 交互

- 点击活动平台签或从历史停用源菜单选择平台，原子切换 `DashboardSliceContext`。
- 点击 `◀` / `▶` 在本地已有快照日期间逐期回拨；点开日期按钮在弹出面版中仅列出本地存在切片的日期并支持一键回到最新期。
- 点击事实题记中的「覆盖 N 本」「持续可比 M 本」「新入 K 本」联动过滤下方榜单表。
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

- 平台激活态、日期可用态与题记筛选激活态的色彩与边框切换使用 `--motion-fast` 与 `--ease-layout`。
- 手动节选独立浏览提示（`isExcerptView`）、后台新切片到达（`hasNewerSlicesBanner`）或历史切片过期（`sliceExpiredBanner`）在同一水平题记行右侧呈现，零纵向跳动。

## 不支持

- 不展示常驻 JSON 契约弹窗按钮或模拟注入按钮。
- 不在单行题记中输出无曝光分母的主观判断词。

## 隐藏通道理由

- `state:local`：持有历史日期选择 `Popover` 的开合状态与平台条两端是否还能滚动。
- `state:inject`：通过 `useRadarText()` 读取当前语言文案。
