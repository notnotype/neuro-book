---
标签: []
---

# SwarmCockpitBar

蜂群总控台（`/swarm/:workId`）的 R2 单条器械顶栏、单行直白态势/因果解读眉栏与顶栏右锚定「运行脉搏与配额水位」毛玻璃轻浮层。

## 布局

- **单条器械顶栏（桌面单行 `52px`，`< 1180px` 与 `< 680px` 自动弹性换行防裁切，`--bg-sidebar` 底色，`1px` `--divider` 底线）**：
  - 左侧：可选展开导航按钮（`IconButton`）、返回所属 Work 真实链接（`Button as="a"`）、衬线主标题 `h1`（`--font-display`，单行截断防挤压）、无灰底槽三视角切换器（`nb-ui` `ViewSwitch`：`并行泳道`、`视觉展板 N`、`四级架构`，相邻项切换 `0px` 位移）。
  - 右侧：单行运行脉搏圆角微胶囊（席位 / 预算 / 首桶配额（窄于 `1320px` 自动收起防横溢）/ 总装进度）、原语申购状态胶囊（区分 `N 待批` / `N 查重` / `已清`）、昼夜纸墨切换钮（`IconButton`）、全屏唯一实心主按钮 `+ 新增需求`（`Button variant="primary"`，禁用时经 `aria-describedby` 关联眉栏可见原因说明）。
- **单行态势与因果解读眉栏（桌面 `36px`，窄屏弹性换行，`--bg-main` 底色，零文档流挤动）**：
  - 左侧预挂 `role="status"`：常态显示直白人话概况或连接/只读说明，悬停/选中节点时原地切换为精炼节点 ID 与短名因果人话解读。
  - 右侧：只读/断线可见原因短提示（`#swarm-write-lock-reason`，仅 `!canWrite` 时显示）、数据源轻标识（`隔离账本 / 待命配置`）与 `同步 HH:MM:SS` 立即同步按钮。
- **运行脉搏轻浮层**：固定锚定在顶栏右下方（`top-right` 缩放淡入，关闭态绑定 `:inert="openPopover !== 'pulse' || undefined"` 彻底阻断隐藏态 Tab 聚焦，不推挤下方泳道画布），分层呈现双闸滞回宿主机内存/负载/Swap 与 Gate B 重计算租约、三池预算 + 独立审计池 + 历史借记、以及全部模型配额桶的 `5h / 7d` 水位条。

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
    (event: "expand-nav"): void;
    (event: "navigate", href: string): void;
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
| 主视角切换（`ViewSwitch`） | `swimlane ↔ gallery ↔ org` | 用户点击顶栏视角 | 内容 `0ms`；激活衬板 `--motion-fast` | `nb-ui` `ViewSwitch` 标准令牌，相邻项 `0px` 位移 | `0ms` 瞬切 |
| 运行脉搏轻浮层 | `closed ↔ open` | 点击脉搏胶囊 / `Esc` / 外部点击 | `--motion-fast` + `--ease-layout` | `opacity, transform`（`transform-origin: top right`），关闭态置 `inert` | 取消缩放位移（`transform: none`），仅保留 `opacity` |
| 昼夜纸墨切换 | `light ↔ dark` | 点击主题按钮 | `0ms` | 原子级同步切换 `data-theme` 令牌，零半黑半白残影 | `0ms` |

- 断线或只读不可写时禁用 `+ 新增需求`，并在眉栏 `#swarm-write-lock-reason` 可见提示原因。

## 不支持

- 不直接发网络请求、不读写 `localStorage`、不操作轮询计时器。
