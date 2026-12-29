---
标签: []
---

# SwarmCockpitBar

蜂群总控台（`/swarm/:workId`）的 R2 单条器械顶栏、单行直白态势/因果解读眉栏与顶栏右锚定「运行脉搏与配额水位」毛玻璃轻浮层。

## 布局

- **单条器械顶栏（`52px`，`--bg-sidebar` 底色，`1px` `--divider` 底线）**：
  - 左侧：可选展开导航按钮（`IconButton`）、返回所属 Work 真实链接（`Button as="a"`）、衬线主标题 `h1`（`--font-display`，单行截断防挤压）、无灰底槽三视角切换器（`nb-ui` `ViewSwitch`：`并行泳道`、`视觉展板 N`、`四级架构`，相邻项切换 `0px` 位移）。
  - 右侧：单行运行脉搏圆角微胶囊（席位 / 预算 / 首桶配额（窄于 `1260px` 自动收起防横溢）/ 总装进度）、原语申购状态胶囊（区分 `N 待批` / `N 查重` / `已清`）、昼夜纸墨切换钮（`IconButton`）、全屏唯一实心主按钮 `+ 新增需求`（`Button variant="primary"`）。
- **单行态势与因果解读眉栏（`36px`，`--bg-main` 底色，零文档流挤动）**：
  - 左侧预挂 `role="status"`：常态显示直白人话概况或连接/只读说明，悬停/选中节点时原地切换为上下游因果人话解读。
  - 右侧：数据源轻标识（`隔离账本 / 待命配置`）与 `同步 HH:MM:SS` 立即刷新按钮。
- **运行脉搏轻浮层**：固定锚定在顶栏右下方（`top-right` 缩放淡入，不推挤下方泳道画布），分层呈现双闸滞回宿主机内存/负载/Swap 与 Gate B 重计算租约、三池预算 + 独立审计池 + 历史借记、以及全部模型配额桶的 `5h / 7d` 水位条。

## 交互

- 点击主视角切换项发出 `update:activeView`。
- 点击「运行脉搏」或「原语申购」胶囊发出 `toggle-popover("pulse" | "cr")`。
- 点击昼夜切换发出 `toggle-appearance`；点击 `+ 新增需求` 发出 `open-inject`；点击同步时间发出 `refresh`。
- 点击返回链接普通左键发出 `navigate`，中键或带修饰键保留浏览器原生新开标签页。

## 数据

```ts
import type {SwarmApiStateData, SwarmMainViewMode} from "../host/swarm.js";

interface SwarmCockpitBarProps {
    data: SwarmApiStateData;
    activeView: SwarmMainViewMode;
    focusNodeId: string | null;
    visualNodesCount: number;
    readyCrCount: number;
    auditCrCount: number;
    openPopover: "pulse" | "cr" | "receipts" | "cmdTarget" | null;
    appearance: "light" | "dark";
    canExpandNav?: boolean;
    connectionHealth: "live" | "paused_hidden" | "stale" | "error";
    syncing: boolean;
    lastSyncedAt: string | null;
    pollError: string | null;
    canWrite: boolean;
    writeDisabledReason: string | null;
}

interface SwarmCockpitBarEmits {
    (event: "update:activeView", value: SwarmMainViewMode): void;
    (event: "toggle-popover", name: "pulse" | "cr"): void;
    (event: "toggle-appearance"): void;
    (event: "expand-nav"): void;
    (event: "navigate", href: string): void;
    (event: "refresh"): void;
    (event: "open-inject"): void;
}
```

无插槽与 expose；未声明 attrs 落到根容器。

## 状态

- 轻浮层开合使用 `--motion-fast` 与 `--ease-layout` 过渡 `opacity, transform`（`transform-origin: top right`）；`prefers-reduced-motion: reduce` 下取消缩放位移仅保留淡入淡出。
- 5 秒后台轮询刷新时时间戳与数值 `0ms` 原地静默更新，不重排不抢焦点。
- 断线或只读不可写时禁用 `+ 新增需求` 并在眉栏及 `title` 说明原因。

## 不支持

- 不直接发网络请求、不读写 `localStorage`、不操作轮询计时器。
