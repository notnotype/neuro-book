---
标签: ["state:local"]
---

# SwarmTopologyView

蜂群总控台（`/swarm/:workId`）的次级平铺画布容器，承载「视觉展板」与「四级架构」两档辅助视图（默认主视图已升级为 `SwarmLiveGraph` 左→右四层活态树状裂变图谱，彻底替换旧表格泳道）。100% 由 `SwarmApiStateData` 动态驱动，零业务节点或战队硬编码。

## 布局

根为带 `relative` 的单层纵向滚动容器（`.workspace-scroll.nbdev-scroll-y`），按 `activeView` 切换呈现：
1. **`gallery`（视觉展板）**：双列（`@container nbdev-main` 窄于 `1040px` 时自动单列）`16:10` 大画幅宣纸卡片平铺所有拥有可用 `2×` 真机实拍的节点（默认选中横屏桌面代表图）；无图态居中渲染宣纸引导卡与「返回活态图谱查看进度」按钮（`nb-ui` `Button`），绝不画空图框。
2. **`org`（四级组织架构）**：顶层三卡（`L00 最高决策层`、`L0 调度中枢`、`独立只读审计团`）+ 下方响应式多列领域战队网格（`1120px` 以下双列、`720px` 及 `390×844` 以下单列）及旗下可点检视节点列表。

## 交互

- 点击任意视觉展板大卡或组织架构节点按钮（或聚焦后按 `Enter` / `Space`）发出 `inspect-node(nodeId)`，在右侧无遮罩 L2 实况监视窗打开对应节点。
- 视觉展板无图空态点击返回按钮发出 `switch-view("graph")`。

## 数据

```ts
import type {SwarmApiStateData} from "../host/swarm.js";

interface SwarmTopologyViewProps {
    data: SwarmApiStateData;
    activeView: "gallery" | "org";
    selectedNodeId: string | null;
    inspectorOpen: boolean;
}

interface SwarmTopologyViewEmits {
    (event: "inspect-node", nodeId: string): void;
    (event: "switch-view", view: "graph"): void;
}
```

- **插槽（slots）**：没有插槽。
- **暴露方法（expose）**：没有暴露方法。
- **属性透传（attrs）**：未声明属性透传至根 `<div class="workspace-scroll">`。

## 状态

- `state:local`：展板图片的 `@error` 破图 URL 表（加载失败自动从展板过滤，零破图露底）。
- **状态间过渡**：
  - 主视图切换（`gallery ↔ org`）：`0ms` 即时切换。
  - 展板卡片与架构节点按钮悬停：过渡 `box-shadow, background-color, border-color`，时长 `var(--motion-fast)`、缓动 `var(--ease-layout)`。

## 不支持

- 不直接发网络请求，也不提供任何分支合并或调度写按钮。
