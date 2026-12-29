---
标签: []
---

# SwarmCockpitBar

蜂群总控台（`/swarm/:workId`）在 `S01` 主浮岛 `44px` 一体化岛头下方的紧凑视角切换与态势控制细带，以及右锚定「运行脉搏与配额水位」光学毛玻璃轻浮层。

> 路由面包屑、多蜂群一步快速切换器、`+ 新增需求` 唯一实心主按钮、`⌘K` 全局搜索、`ShellStatus` 与明暗三态切换已统一合入主浮岛 `44px` 岛头（`App.vue`），彻底消除双层顶栏。独立脱离外壳挂载时（`hasShellHeader = false`），本零件保留 `+ 新增需求` 与主题切换兜底入口。

## 布局

- **第一行：视角与运行脉搏控制条（桌面 `40px` 紧凑细带，`--bg-subtle` 底色，`1px` `--divider` 底线，全部响应式规则基于 `@container nbdev-main` 主浮岛实际宽度）**：
  - 左侧：无灰底槽三视角切换器（`nb-ui` `ViewSwitch`：`并行泳道`、`视觉展板 N`、`四级架构`，相邻项切换 `0px` 位移）。
  - 中间（主浮岛宽度 `> 1120px` 时同排内联展示；`<= 1120px` 如 `1440px` 展开 `260px` 次浮岛时自动转入第二行补充态势带，确保两侧零挤压）：`role="status"` 直白人话态势或悬停节点因果解读。
  - 右侧：单行运行脉搏微胶囊（席位 / 预算 / 首桶配额 / 总装进度（只数产品交付节点，与蜂群摘要同一口径），随 `@container nbdev-main` 阶梯收敛）、原语申购胶囊（`N 待批` / `N 查重` / `已清`）、数据源标识（`隔离账本` / `待命配置`）与 `同步 HH:MM:SS` 手动同步按钮。
- **第二行：窄容器补充态势带（仅 `@container nbdev-main (max-width: 1120px)` 或存在只读锁定提示时显现）**：
  - 完整呈现直白人话态势/因果解读与 `#swarm-write-lock-reason` 只读锁定原因。
- **运行脉搏轻浮层**：相对本控制条容器 `position: absolute; top: calc(100% + 6px); right: 14px` 展开（无论窄屏控制条折成几行均绝不遮挡控制条或岛头；关闭态绑定 `:inert="openPopover !== 'pulse' || undefined"`）。

## 交互

- 点击主视角切换项发出 `update:activeView`。
- 点击「运行脉搏」或「原语申购」胶囊发出 `toggle-popover("pulse" | "cr")`。
- 点击同步时间发出 `refresh`。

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
    hasShellHeader?: boolean;
    connectionHealth: "live" | "paused_hidden" | "stale" | "error";
    manualRefreshing: boolean;
    lastSyncedAt: string | null;
    pollError: string | null;
    canWrite: boolean;
    writeDisabledReason: string | null;
}

interface SwarmCockpitBarEmits {
    (event: "update:activeView", value: SwarmMainViewMode): void;
    (event: "toggle-popover", name: "pulse" | "cr"): void;
    (event: "toggle-appearance"): void;
    (event: "refresh"): void;
    (event: "open-inject"): void;
}
```

无插槽与 expose；未声明 attrs 落到根容器。

## 状态

状态转移与动效合同（对接 `packages/nb-ui/docs/design-language.md`「状态切换总表」）：

| 状态轴 | From → To | 触发 | 动或 0ms | 属性与令牌 | 减弱动效时 |
|---|---|---|---|---|---|
| 后台 5s 轮询刷新 | `rev N → rev N+1` | 定时器数据到达 | `0ms` | 无过渡，文本/水位数值原地更新，不触发图标旋转 | `0ms` |
| 手动点击同步 | `idle ↔ manualRefreshing` | 用户点击「同步 HH:MM:SS」 | 仅手动在途旋转 | 刷新图标 `animate-spin` | `motion-reduce:animate-none` 静止 |
| 主视角切换（`ViewSwitch`） | `swimlane ↔ gallery ↔ org` | 用户点击视角胶囊 | 内容 `0ms`；激活衬板 `--motion-fast` | `nb-ui` `ViewSwitch` 标准令牌，相邻项 `0px` 位移 | `0ms` 瞬切 |
| `@container` 展开侧浮岛重排 | `主岛 > 1120px ↔ <= 1120px` | 展开/收起 260px 次浮岛或缩放窗口 | `0ms` | 态势摘要在行内与次级态势带之间平滑切换，标题与胶囊零挤残 | `0ms` |
| 运行脉搏轻浮层 | `closed ↔ open` | 点击脉搏胶囊 / `Esc` / 外部点击 | `--motion-fast` + `--ease-layout` | `opacity, transform`（`transform-origin: top right`），关闭态置 `inert` | `transform: none`，仅保留 `opacity` |

## 不支持

- 不直接发网络请求、不读写 `localStorage`、不操作轮询计时器。
