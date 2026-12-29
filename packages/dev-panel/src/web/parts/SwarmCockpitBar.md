---
标签: []
---

# SwarmCockpitBar

蜂群总控台（`/swarm/:workId`）的单行视图控制簇与右锚定「运行状态与额度」光学毛玻璃轻浮层。桌面宽屏下由宿主直接挂载进 `App.vue` 唯一的 `44px` 一体化岛头槽位（彻底消除多重叠层顶栏），窄屏（`< 1024px`）或脱离外壳独立挂载时作为单行无原生滚动条的水平滑动轻工具条呈现。

## 布局

- **`part="bar"`（单行控制簇）**：
  - 无灰底槽四视图切换器（`nb-ui` `ViewSwitch`：`活态图谱`、`视觉展板 N`、`四级架构`、`清单`，切换相邻项 `0px` 位移）；
  - 活态图谱模式下按需显示「`+N 待命` / `收起 N 待命`」一键展开计划胶囊；
  - 有待主人拍板事项时显示暖琥珀「`等你拍板 (N)`」聚光定位胶囊；
  - 右侧依次为「`剩余调用次数 X/Y`」胶囊（中等屏 `<= 1320px` 容器下自动收短为清晰的「`额度 X/Y`」）、按需显示的「`变更申请 N 项待核对 / N 项待拍板`」胶囊（中等屏下收短为「`变更 N 项`」）、立即同步刷新按钮，以及脱离外壳独立挂载时的明暗切换按钮。
  - `390×844` 窄屏下置于宿主 `overflow-x: auto; scrollbar-width: none` 的 `relative` 单行条内，所有选项均可横向滑动触达，整页零横向溢出。
- **`part="popover"`（运行状态与额度轻浮层）**：
  - 锚定在主舞台右上角（`position: absolute; top: 8px; right: 14px`，宽 `min(476px, calc(100% - 24px))`），关闭态绑定 `:inert="openPopover !== 'pulse' || undefined"`；
  - 展示双闸滞回与宿主机负载、四池剩余调用次数及新鲜模型配额水位（过期采样不画水位条，无账本时如实写「没有调度在跑」）。

## 交互

- 点击主视图切换项发出 `update:activeView`。
- 点击待命胶囊发出 `toggle-all-standby`；点击「等你拍板」胶囊发出 `toggle-gate-spotlight`。
- 点击「剩余调用次数」或「变更申请」胶囊发出 `toggle-popover("pulse" | "cr")`；点击刷新按钮发出 `refresh`。

## 数据

```ts
import type {SwarmApiStateData, SwarmMainViewMode} from "../host/swarm.js";

interface SwarmCockpitBarProps {
    data: SwarmApiStateData;
    activeView: SwarmMainViewMode;
    visualNodesCount: number;
    readyCrCount: number;
    auditCrCount: number;
    standbyCount: number;
    allStandbyExpanded: boolean;
    waitingGateCount: number;
    gateSpotlight: boolean;
    openPopover: "pulse" | "cr" | null;
    appearance: "light" | "dark";
    hasShellHeader?: boolean;
    connectionHealth: "live" | "paused_hidden" | "stale" | "error";
    manualRefreshing: boolean;
    lastSyncedAt: string | null;
    /** 渲染哪一部分："bar" 为单行控制簇，"popover" 为舞台内锚定脉搏浮层；必填 */
    part: "bar" | "popover";
}

interface SwarmCockpitBarEmits {
    (event: "update:activeView", value: SwarmMainViewMode): void;
    (event: "toggle-all-standby"): void;
    (event: "toggle-gate-spotlight"): void;
    (event: "toggle-popover", name: "pulse" | "cr"): void;
    (event: "toggle-appearance"): void;
    (event: "refresh"): void;
}
```

- **插槽（slots）**：没有插槽。
- **暴露方法（expose）**：没有暴露方法。
- **属性透传（attrs）**：未声明属性落到对应根元素。

## 状态

| 状态轴 | From → To | 触发 | 动或 0ms | 属性与令牌 | 减弱动效时 |
|---|---|---|---|---|---|
| 后台 5s 轮询刷新 | `rev N → rev N+1` | 定时器数据到达 | `0ms` | 文本与水位数值原地更新，不触发图标旋转 | `0ms` |
| 手动点击同步 | `idle ↔ manualRefreshing` | 用户点击刷新按钮 | 仅手动在途旋转 | 刷新图标 `animate-spin` | `motion-reduce:animate-none` 静止 |
| 主视图切换（`ViewSwitch`） | `graph ↔ gallery ↔ org ↔ list` | 用户点击视图项 | 内容 `0ms`；激活纸片 `--motion-fast` | `nb-ui` `ViewSwitch` 标准令牌，相邻项 `0px` 位移 | `0ms` |
| 运行脉搏轻浮层 | `closed ↔ open` | 点击脉搏胶囊 / `Esc` / 外部点击 | `--motion-fast` + `--ease-layout` | `opacity, transform`（`transform-origin: top right`），关闭态置 `inert` | `transform: none`，仅保留 `opacity` |

## 不支持

- 不直接发网络请求、不读写 `localStorage`、不操作轮询计时器。
