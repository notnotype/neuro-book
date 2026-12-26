---
标签: [state:inject]
标题: 扫榜采风侧栏导航
别名: ["扫榜侧栏", "Radar Navigator"]
---

# RadarSidebarView

挂载于活动栏「扫榜采风」视图容器（`nbook.radar.container`）内的侧栏导航面板：展示已启用内置与第三方扩展市场数据源、个人盯盘池快捷计数与历史已停用只读源，支持一键在主编辑区展开融合采风看板或直接检视采集与验证通道状态，不打断作者在主工作区的章节写作布局。

## 布局

根容器填满侧栏可用空间（`h-full w-full flex flex-col`）：顶部为主操作按钮区（「展开采风主看板」与「查看采集与通道状态」），中部为个人盯盘池快捷卡片与可滚动的声明式数据源列表，窄宽（`220px` 起）下文字单行省略无横向溢出。

## 交互

- 点击「展开采风主看板」或任意数据源条目，向宿主发出 `open-dashboard`（携带可选目标 `platform` 与 `watchlistOnly`），在编辑区打开或聚焦 `nbook.radar.dashboard` 页面。
- 点击「查看采集与通道状态」发出 `open-channel-status`，打开主看板并直接展开顶栏通道四态浮层。

## 数据

```ts
import type {RadarPlatformStatusItem} from "@notnotype/nb-radar/contracts";

interface RadarSidebarViewProps {
    /** 全部已知数据源状态项（含活动源与留有快照的已停用源）。 */
    platforms: readonly RadarPlatformStatusItem[];
    /** 当前选中平台 ID。 */
    activePlatform: string;
    /** 个人盯盘池作品总数。 */
    watchlistCount: number;
}

interface RadarSidebarViewEmits {
    (event: "open-dashboard", payload?: {platform?: string; watchlistOnly?: boolean}): void;
    (event: "open-channel-status"): void;
}
```

无 slots、无 expose；未声明 attrs 落到根 `<div>`。

## 状态

- 条目悬停与当前激活平台背景切换消费 `--motion-fast` 与 `--ease-layout`；数量与日期读数使用 `tabular-nums`。

## 不支持

- 不在侧栏挂载时自动发起任何外网采集请求或拉起浏览器。

## 隐藏通道理由

- `state:inject`：通过 `useRadarText()` 读取当前语言词条。
