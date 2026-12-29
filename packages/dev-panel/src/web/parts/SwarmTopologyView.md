---
标签: ["state:local"]
---

# SwarmTopologyView

蜂群总控台的主画布容器（R2 定稿 S05 主骨架 + S02 同画布走廊贝塞尔真连线 + S01 视觉展板 + S08 四级组织架构），100% 由 `SwarmApiStateData` 动态驱动，零业务节点或战队硬编码。

## 布局

根为带 `relative` 的唯一主滚动槽（底部预留 `84px` 净空给贴底悬浮指挥条），承载三种 `0ms` 瞬切主视角：
1. **`swimlane`（默认主骨架：并行泳道 + 1:1 总装站台）**：整张温润宣纸面板（`--bg-panel`、`--radius-panel`、岛边与宣纸柔影）。表头与每一战队行采用同一三列栅格（左轨战队身份与预算 `168px` → 中轨三阶段推进走廊 `底座就绪 / 并行实装 / 独立审计` → 右轨 `228px` 1:1 水平对齐 Merge Train 总装站台；`1320px` 与 `1120px` 以下自动阶梯收窄左右轨防横溢）。已交稿有图节点高度 `48px` 并内嵌 `56×34` 2× 实拍微缩帧；无图节点高度 `41px` 紧凑展示状态与工序（**0 空图框**）。末行右轨承载「终审合入闸门」操作卡。三层同画布走廊感知 SVG（`bg` 背景淡线、`fg` 激活因果链实线、`ports` 锚点圆环）叠加于走廊，控制点严格落在净空走廊内确保零穿字。
2. **`gallery`（次级视角：视觉展板）**：双列 `16:10` 大画幅宣纸卡片平铺所有拥有可用视觉实拍的节点；无图态居中渲染宣纸引导卡与「返回并行泳道查看进度」按钮，绝不画空框。
3. **`org`（次级视角：四级组织架构）**：顶层三卡（`L00 最高决策层`、`L0 调度中枢`、`独立只读审计团`）+ 下方多列领域战队及旗下可点检视节点列表。

## 交互

- 悬停泳道条或总装票卡发出 `hover-node(nodeId | null)`，同步照亮上下游祖先/后代因果链并驱动眉栏人话因果解读。
- 点击任意泳道条、总装票卡、视觉展板大卡或组织架构节点发出 `inspect-node(nodeId)`，滑出右侧宽幅实景检视抽屉。
- 视觉展板无图空态点击返回按钮发出 `switch-view("swimlane")`。
- 总装终审合入闸门在 `awaiting_owner_merge` 时点击发出 `approve-final-merge`。

## 数据

```ts
import type {SwarmApiStateData, SwarmMainViewMode} from "../host/swarm.js";

interface SwarmTopologyViewProps {
    data: SwarmApiStateData;
    activeView: SwarmMainViewMode;
    selectedNodeId: string | null;
    drawerOpen: boolean;
    hoveredNodeId: string | null;
    canWrite: boolean;
    writeDisabledReason: string | null;
    busyIntent: string | null;
}

interface SwarmTopologyViewEmits {
    (event: "hover-node", nodeId: string | null): void;
    (event: "inspect-node", nodeId: string): void;
    (event: "switch-view", view: SwarmMainViewMode): void;
    (event: "approve-final-merge"): void;
}
```

无插槽与 expose；未声明 attrs 落到根 `<main>`。

## 状态

- `state:local`：`ResizeObserver` 实测计算的 SVG 贝塞尔路径与端口圆环列表，以及微缩图/展板图的加载失败 URL 表（`@error` 捕获后自动回退无图紧凑态，不露破图）。
- 因果链聚焦切换使用 `--motion-fast` 与 `--ease-layout` 过渡 `opacity, border-color, box-shadow, stroke`；泳道条内进度底色宽度随轮询更新使用 `--motion-move` 与 `--ease-layout`；三大主视角切换为 `0ms` 瞬切。

## 不支持

- 不直接发网络请求或执行分支合并；所有写动作通过事件交由宿主页面统一提交。
