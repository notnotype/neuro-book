---
标签: []
---

# IconRail

`S01` 宣纸浮岛双层壳的左缘 `52px` 常驻轻透图标轨：直接生长在最外层暖宣纸案台底盘（`--bg-main`）上，统一承载 `nbdev` 全站顶层去处、上下文次浮岛维度切换与全局高频工具动作（新建、全局搜索 `⌘K`、系统状态插槽、明暗三态切换）。

## 布局

固定宽度 `52px`（`flex: 0 0 52px`），上下两端分布：
- 上段：顶部 `34×34px` 圆角暖纸品牌钮（回首页），下方依次排列 `首页与收件箱`（附待拍板计数角标）、`蜂群中枢`（`/swarms`，有蜂群运行中时左上显示实时绿点呼吸脉冲，有待批事项时右上显示琥珀色计数角标）、`工作树`（展开/切换工作树次浮岛）、`产物与评审板`（`/artifacts`）、`规范与架构文档`（`/docs`）、`实时现场`（`/live/sessions`，附活跃会话+在跑数角标）。
- 下段：`20×1px` 细分隔线之下依次放置 `+ 新建`（`/new`，主区不可写时禁用并提示原因）、`全局搜索 ⌘K`、`status` 插槽（由宿主嵌入紧凑 `ShellStatus`）与 `明暗三态切换`（`system / light / dark`）。
- 每颗轨按钮尺寸 `36×36px`（高于 `24×24px` 点击热区下限），圆角 `9px`；选中态浮起为 `var(--bg-panel)` 暖纸块配 `var(--accent-main)` 图标色与 `var(--nbdev-rail-active-shadow)` 细环柔影。窄于 `1024px`（`lg`）时隐藏本轨，顶层入口交由 `44px` 岛头触发的 `Drawer` 完整承载。

## 交互

- 链接型入口（品牌钮、`首页`、`蜂群中枢`、`产物`、`文档`、`现场`、`+ 新建`）渲染为真实 `<a href>`，支持中键/修饰键新标签页打开；普通左键点击时拦截默认跳转并发出 `select-context` 或 `navigate`，由宿主协调路由与上下文次浮岛开合。
- `工作树` 为纯上下文切换 `<button type="button">`，点击发出 `select-context("works")`。
- `全局搜索` 点击发出 `open-search`；`明暗切换` 点击发出 `cycle-appearance`。
- 全部图标按钮均带明确 `aria-label` 与右侧 `nb-ui` `Tooltip`。

## 数据

```ts
import type {RailContext} from "../host/nav.js";
import type {Appearance} from "../host/prefs.js";

interface IconRailProps {
    /** 当前激活的左轨维度；必填 */
    activeContext: RailContext;
    /** 首页待拍板总数（收件箱 + 蜂群待拍板）；默认 0 */
    inboxCount?: number;
    /** 正在运行或排空中的蜂群数量（> 0 时展示绿点呼吸脉冲）；默认 0 */
    runningSwarmCount?: number;
    /** 等待主人拍板或终审放行的蜂群事项数（> 0 时展示琥珀角标）；默认 0 */
    swarmPendingCount?: number;
    /** 已配置蜂群总数；默认 0 */
    swarmTotalCount?: number;
    /** Work 总数（用于工作树 Tooltip 说明）；默认 0 */
    workCount?: number;
    /** 现场活跃总数（会话数 + 在跑进程数）；默认 0 */
    liveCount?: number;
    /** 主工作区是否可写；不可写时禁用 + 新建 并提示原因 */
    writable: {ok: boolean; code: string | null; message?: string | null} | null;
    /** 当前明暗三态取值；必填 */
    appearance: Appearance;
    /** 明暗按钮的可读说明文案；必填 */
    appearanceLabel: string;
}

interface IconRailEmits {
    /** 点击了某个左轨维度（若带 href 则同时提供目标路由地址） */
    (event: "select-context", context: RailContext, href: string | null): void;
    /** 普通左键点击直接跳转链接（如品牌钮、+ 新建） */
    (event: "navigate", href: string): void;
    /** 请求打开全局搜索与命令面板（⌘K） */
    (event: "open-search"): void;
    /** 循环切换明暗外观（system → light → dark） */
    (event: "cycle-appearance"): void;
}

interface IconRailSlots {
    /** 底段系统状态触发器插槽（承载紧凑态 ShellStatus）；可选 */
    status?: () => unknown;
}
```

没有 `expose`；attrs 落到根 `<nav>`。

## 状态

- 状态过渡（参考 `packages/nb-ui/docs/design-language.md#状态切换总表`）：
  - 常态 ↔ 悬停 ↔ 激活：按钮 `background-color, color, box-shadow` 以 `--motion-fast` + `--ease-layout` 过渡，盒尺寸恒为 `36×36px` 零位移。
  - 运行脉冲绿点：外圈呼吸环消费 `--ease-loop` 循环扩散；`@media (prefers-reduced-motion: reduce)` 下关闭 `animation: none`，仅保留静态实心绿点。
  - 只读禁用：`writable?.ok === false` 时 `+ 新建` 置 `aria-disabled="true"`、降低不透明度并在 `Tooltip` 写明不可写原因。

## 不支持

- 不直接读写路由或 `localStorage`，不自行发起 HTTP 请求（纯零件，耦合度 0）。
