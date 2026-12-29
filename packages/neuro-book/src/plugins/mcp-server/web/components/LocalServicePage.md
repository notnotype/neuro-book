---
标签: [state:local, state:inject, env:portal]
标题: 本地服务与多实例管理
别名: ["本地服务", "实例管理", "CLI 服务", "Local service"]
---

# LocalServicePage

设置窗口“外部 Agent → 读写作品”子页下半段的本地服务总控台（[`agent/mcp-server.md`](../../../../../../../docs/specs/agent/mcp-server.md)）：常态安静收成一行摘要（状态圆点、服务身份、已运行时长，以及“详情”与“刷新”按钮），点“详情”平滑展开监听地址、PID、数据目录、端口顺延提醒、桌面接管外置服务、重启/停服控制，以及本机其它运行中 NeuroBook 实例列表。

## 布局

由一到两组 [`SettingsGroup`](../../../../ui/settings/SettingsGroup.md) 组成：
1. **“本地服务”卡片**：标题行右侧常驻“详情 / 收起详情”切换按钮与“刷新”按钮。常态只显示单行摘要（状态圆点、服务来源名称与运行时长；若有其它活跃实例或端口顺延则在摘要行尾轻标提醒）。点“详情”（或 `defaultExpanded: true`）后在 `Collapsible` 内展开完整技术详情（`tabular-nums` 监听地址、PID、运行时长、数据目录摘要、端口顺延与桌面外置附着说明）以及控制按钮（整块区域至多一个 `primary` 按钮）。若已有上次状态而后续刷新失败，卡片下方紧接一行失败提示与“重试”入口，不遮蔽也不冒充最新状态。`390×844` 下按钮自动换到下一行靠左排布，无横向溢出。
2. **“本机其它运行中的实例”卡片**：在详情展开且存在其它实例时经受控 `Collapsible` 展示，每行展示实例来源、版本差异、监听地址、PID、运行时长与数据目录，右侧提供“打开页面”（有 HTTP 地址时）与“停止”按钮。

## 交互

- **桌面窗口连着外部同版本实例**（`desktop.inDesktop && desktop.ownershipMode === "external"`，区分命令行服务与系统后台服务；桌面自有服务端崩溃后选“稍后”的 `abandoned` 态不当作外部附着）：主按钮“切换为桌面托管”绑定当前 `runId` 请求桌面壳温和停止该进程并在原来源拉起自有服务恢复系统托盘；次按钮包括“重启服务”（受监督实例可用，未受监督或安全模式时停用并经 `aria-describedby` 关联原因）与“停止服务”（按 `runForm` 区分命令行服务与系统后台服务确认文案）。
- **桌面版自有托管服务**：提供“重启服务”按钮。
- **浏览器窗口**：提供“重启服务”与“停止服务”（弹出确认框提醒停止后浏览器页面会断开）。
- **互斥与代次保护**：任一刷新、接管、重启、停服请求在途或确认框打开期间，冲突按钮进入禁用互斥，防止交叉发起不同操作；确认动作绑定发起时的目标 `runId`，目标已换代时中止操作并刷新最新状态。
- **其它运行中的实例**：点击“停止”先以 `force: false` 请求对方 `server.sock` 有序排空停止；对方无在跑工作则等待其释放认领后刷新列表，60 秒内仍未排空完成时明确提示仍在排空退出；对方报告 `work-running` 时弹出 `AlertDialog` 列出在跑的工作，用户确认“仍然停止”后以 `force: true` 停止。

## 数据

```ts
type LocalServiceDesktopBridge = {
    readonly inDesktop: boolean;
    readonly serverOwned: boolean | null;
    readonly ownershipMode?: ServerOwnershipMode | null;
    readonly targetRunId?: string | null;
    readonly adoptServer?: (options: {readonly force: boolean; readonly expectedRunId?: string}) => Promise<AdoptServerResult>;
};

type Props = {
    /** 当前服务与其它活跃实例；首次读取完成前为 null。 */
    overview: LocalServiceOverview | null;
    /** 读取失败时的错误标识；正常为 null。 */
    loadError?: string | null;
    /** 当前毫秒时间戳，用于计算运行时长。 */
    now: number;
    /** 桌面壳归属与接管入口。 */
    desktop: LocalServiceDesktopBridge;
    /** 初始是否展开技术详情与操作区；设置页常态缺省 false（收成一行摘要），单测或排障直达可传 true。 */
    defaultExpanded?: boolean;
    onRefresh?: () => Promise<void>;
    onRestartCurrent?: (options: {readonly force: boolean}) => Promise<RestartCurrentResult>;
    onStopCurrent?: (options: {readonly force: boolean}) => Promise<StopCurrentResult>;
    onStopInstance?: (options: {readonly runId: string; readonly force: boolean}) => Promise<StopOtherInstanceResult>;
    onOpenInstanceUrl?: (url: string) => void;
    context?: unknown;
};
```

没有自定义 emits、slots 与 expose；attrs 落在根元素上。元素钩子：`data-local-service-page`、`data-local-service-summary`、`data-local-service-toggle-details`、`data-local-service-refresh`、`data-local-service-current`、`data-local-service-stale-error`、`data-local-service-adopt`、`data-local-service-restart`、`data-local-service-stop`、`data-local-service-others`、`data-local-service-other="<runId>"`。

## 状态

- 首次读取、读失败与就绪共用同一最小行高（52px），切换不引起下方卡片跳动。
- 行底状态提示区采用 `grid-template-rows: 0fr -> 1fr`（`--motion-move`、`--ease-layout`）与文字透明度（`--motion-fast`）过渡，常驻 `role="status"` 以保证读屏播报且不移焦点。
- “本机其它运行中的实例”组经 `Collapsible` 以高度和透明度（`--motion-move`、`--ease-layout`）平滑展开与收起。
- 确认框使用独立的布尔 `confirmOpen` 控制开关，避免关闭过渡期间目标数据被提前清空。

## 隐藏通道理由

- `state:local`：进行中的按钮标识、行底操作反馈以及 `AlertDialog` 的开关与待确认目标。
- `state:inject`：经 `useMcpServerText()` 与 `useText()` 取宿主注入的翻译端口。
- `env:portal`：`AlertDialog` 确认框传送到 `body`。
