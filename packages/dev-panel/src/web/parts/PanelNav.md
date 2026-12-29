---
标签: ["state:local"]
---

# PanelNav

`nbdev` 面板的上下文导航零件（`S01` 宣纸浮岛双层壳）：桌面端承载于独立圆角次浮岛（缺省 `260px`，固定停靠时可拖宽，见 `SidebarResizer.md`）（按左缘 `52px` 图标轨激活的上下文维度动态切换视图），窄屏（`< 1024px`）承载于左侧 `Drawer` 抽屉（完整平铺顶层导航分组与全量 Work 树）。两处共享同一份 `host/nav.ts` 描述表、Work › Task 树形状态与键盘漫游逻辑。

## 布局

- **桌面次浮岛形态（`inDrawer = false`）**：
  - 顶部固定 `44px` 次岛头（`h-11`、`border-b border-[var(--divider)]`）：左侧显示当前上下文标题与等宽计数副标，右侧提供 `actions` 插槽（由宿主放入「固定停靠 / 浮层速览切换」与「收起侧栏 `⌘\`」按钮）。
  - 下方内容区按 `context` 切换：
    - `swarms`（蜂群导航）：上方展示「全部蜂群」快切列表（运行态圆点、短号、待拍板/阶段标签、标题与态势摘要，点击直达 `/swarm/:workId`）与「全景大厅」入口（`/swarms`）；下方提供当前活跃蜂群的关联 Work 直达链接；无蜂群时显示空态说明。
    - `live`（实时现场）：聚合展示 `会话`（`/live/sessions`）、`在跑`（`/live/runs`）、`checkout`（`/live/checkouts`）、`GitHub`（`/live/github`）四个现场入口与实时计数，并保留新建入口（或只读原因）。
    - `home` / `works` / `artifacts` / `docs`：当处于 `home`、`artifacts` 或 `docs` 上下文时，顶部附带该维度的紧凑快捷入口组；下方为独立纵向滚动（`.nbdev-scroll-y`，`scrollbar-gutter: stable`）的完整 Work 树。
- **窄屏抽屉形态（`inDrawer = true`）**：
  - 不渲染桌面 `44px` 次岛头（抽屉自带标题栏）；上段完整渲染 `NAV_GROUPS`（首页与收件箱、蜂群中枢、新建 Work 或 Task、产物、文档、现场四入口），下段为独立滚动的完整 Work 树，确保 `< 1024px` 视口无左轨时所有路由一步可达。
- **Work 树与蜂群置顶**：
  - 工具头提供排列 `Select`（默认 `swarm`「含蜂群置顶」，把 `hasSwarm === true` 的 Work 固定置顶成组且永不收进「更多」；同时完整保留「按编号」「最近更新在前」「有事等我在前」「按状态分组」）与模糊筛选 `Input`。
  - `hasSwarm === true` 的 Work 行只在有待批项（`N 待批`）或运行、排空中时显示蜂群状态标，其余时候不挂标、把宽度留给标题；行侧始终附带一颗一步直达 `/swarm/:workId` 的网络图标链接；展开 Work 后，首条子项亦为可通过键盘方向键抵达的 `蜂群 蜂群总控面板` 树项。

## 交互

- 所有导航项均为真实 `<a href>` 链接，支持中键/修饰键新标签页打开；普通左键点击时 `preventDefault` 并发出 `navigate(href)` 由宿主跳转。
- 当前匹配路由带 `aria-current="page"` 与浮起暖纸选中态；路由切换或首次数据到达时，树滚动容器自动将当前行滚入可视区一次（`revealOnce`），后续轮询不抢滚动位置。
- Work 树遵循 WAI-ARIA `role="tree"` / `role="treeitem"` / `role="group"` 规范：整棵树单一 Tab 停靠点（roving `tabindex`），支持 `ArrowUp`、`ArrowDown`、`ArrowLeft`、`ArrowRight`、`Home`、`End` 漫游与展开/收起；被截断的标题由 `ResizeObserver` 实测后挂载 `Tooltip`。

## 数据

```ts
import type {NavArrange, NavCount, RailContext} from "../host/nav.js";
import type {OverviewWork, SwarmSummary} from "../host/types.js";

interface PanelNavProps {
    /** `/api/overview` 的 Work 列表；必填，null 表示正在读取 */
    works: OverviewWork[] | null;
    /** 当前路由位置（不含查询参数）与解析出的 Work / Task 标识；必填 */
    current: {path: string; workId: string | null; taskId: string | null};
    /** 用户展开或收起过的 Work 映射（受控）；必填 */
    expanded: Record<string, boolean>;
    /** 导航项计数；可选，默认 {} */
    counts?: Partial<Record<NavCount, number>>;
    /** 主工作区可写状态；必填 */
    writable: {ok: boolean; code: string | null} | null;
    /** 判断 30 天活跃窗口的基准时刻；可选 */
    now?: Date;
    /** 左右是否保留内边距；可选，默认 true，在窄屏抽屉内传 false */
    inset?: boolean;
    /** Work 排列方式（受控）；可选，默认 "swarm"（含蜂群置顶） */
    arrange?: NavArrange;
    /** 左轨当前激活的上下文维度；可选，默认 "works" */
    context?: RailContext;
    /** 全仓蜂群轻量摘要列表；可选，默认 [] */
    swarms?: readonly SwarmSummary[];
    /** 是否处于窄屏 Drawer 内（为真时渲染全量顶层分组）；可选，默认 false */
    inDrawer?: boolean;
}

interface PanelNavEmits {
    (event: "navigate", href: string): void;
    (event: "toggle", workId: string, open: boolean): void;
    (event: "arrange", value: NavArrange): void;
}

interface PanelNavSlots {
    /** 桌面次浮岛 44px 头部右侧操作区（图钉与收起按钮）；可选 */
    actions?: () => unknown;
}
```

没有 `expose` API；attrs 透传至根 `<nav>`。

## 状态

- **加载中**：`works === null` 时 Work 树区域显示「正在读取」，固定导航入口保持可交互。
- **空数据**：筛选无匹配时提示无匹配 Work；无活跃 Work 时提示 30 天内无活跃项并保留「更多」折叠组；`swarms` 上下文下无蜂群时显示克制空态。
- **只读**：`writable.ok !== true` 时隐藏新建链接并说明主工作区只读原因码。
- **状态切换动效**：导航项与蜂群卡片悬停/激活仅过渡 `background-color, color, box-shadow`（时长 `--motion-fast`，缓动 `--ease-layout`，零尺寸位移）；上下文维度切换与后台数据刷新均为 `0ms` 即时更新，不播入场位移。

## 不支持

- 不直接读写 `localStorage`、不自行拉取接口或操作 `vue-router`。
