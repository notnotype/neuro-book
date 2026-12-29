---
标签: [state:inject]
标题: 榜单范围与事实题记
验证入口: RadarDashboard
---

# RadarBoardBar

主岛最上面的两行：先选看哪张榜、哪个频道、和多久以前比，再用一行可点的计数说清这批数据的范围。

## 布局

- 第一行左侧是榜单 `FilterBar`，选中项是蓝底签，放不下的收进“更多”；右侧是频道与比较窗口两组 `ViewSwitch`，再往右是 `trailing` 插槽。窄容器下右侧一组折到第二行。
- 第二行是事实题记：排序口径、覆盖榜数与去重本数、持续可比、新入、每类上限、剔除与未采说明；窄容器下折行。
- 手动节选、后台新切片、历史切片过期的提示与题记同一行，不推动下方列表。

## 交互

- 点击榜单、频道或比较窗口立即重取同一批切片。
- 点击「覆盖」「持续可比」「新入」按该条件过滤榜单表，再点取消。
- 点击新快照提示才切到新切片，不自动跳。

## 数据

```ts
import type {RadarDashboardController} from "../dashboard-controller";

interface RadarBoardBarProps {
    /** 看板控制器。 */
    controller: RadarDashboardController;
}
```

无自定义 emits、无 expose。`trailing` 插槽放在行尾，看板用它放「展开伴读岛」按钮。

## 状态

- 选中与悬停的底色、文字色走 `--motion-fast` 与 `--ease-layout`。
- 平台只有一张榜时仍显示该榜，不收起整行。

## 不支持

- 不输出没有依据的判断词，只写计数与口径。

## 隐藏通道理由

- `state:inject`：通过 `useRadarText()` 读取当前语言文案。
