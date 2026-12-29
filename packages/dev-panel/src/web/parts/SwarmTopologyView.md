---
标签: []
---

# SwarmTopologyView

蜂群三层单向 DAG 拓扑网与四级组织架构视图切换组件（使用 `ViewSwitch` 无底槽浮起切换）：
- **拓扑网模式（默认）**：按 Tier 0 公共底座 → Tier 1 正交业务战队 → Tier 2 壳层合龙 & Gate 2 排布，展示规范依赖、交接高光、从 `changeRequestDetails` 动态聚合的异步原语申购角标、虚线动态热插槽 `dyn-xx`，以及底部 Merge Train 单通道总装流水线。
- **四级组织模式**：按 主人 → L0 总主管 → L1 领域战队 + 独立审计 C-Audit + Merge Train → L2 切片与交接状态展示。

## 布局

顶部工具条左侧为标题与统计（含 Merge Train 合入与排队摘要），右侧为 `ViewSwitch`（拓扑网 ⇄ 四级组织）；正文随模式切换为三列分层网格（390px 窄屏折为一列）或四级组织树；底部固定展示 Merge Train 单通道总装流水线带，非空时展开已合入节点链与候选票状态清单（标注 `valid`/`stale` 与失效原因）。所有节点无左侧装饰色条，选中态使用强调色发丝边框与亮纸底并带 `:aria-pressed`。

## 交互

- 点任意节点发出 `select-node(nodeId)`，高亮当前选中节点。
- 点虚线动态热插槽 `dyn-xx` 发出 `open-inject`。
- 生命周期处于 `awaiting_owner_merge` 时显示「批准终审合入」按钮并发出 `approve-final-merge`。
- 视图切换通过 `ViewSwitch` 的 `update:mode` 受控更新。

## 数据

```ts
import type {SwarmApiStateData} from "../host/swarm.js";

interface SwarmTopologyViewProps {
    data: SwarmApiStateData;
    selectedNodeId: string | null;
    mode: "dag" | "org";
    canInject: boolean;
    busyIntent?: string | null;
}

interface SwarmTopologyViewEmits {
    (event: "update:mode", value: "dag" | "org"): void;
    (event: "select-node", nodeId: string): void;
    (event: "open-inject"): void;
    (event: "approve-final-merge"): void;
}
```

无插槽与 expose；attrs 落到根节点。

## 状态

- 节点选中态切换使用 `--motion-fast` 与 `--ease-layout` 过渡 `border-color, background-color, box-shadow`。
- Merge Train 空队列时显示当前基线分支、coreVersion 与 Gate 1/Gate 2 门禁摘要；有候选票时列出每张票的 Gate 1 状态、有效/失效状态与失效原因。

## 不支持

- 不在视图内直接编辑拓扑或执行合并；动态插单经 `open-inject` 交由宿主对话框，终审合入经 `approve-final-merge` 交由宿主发命令。
