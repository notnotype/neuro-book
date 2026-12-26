---
标签: [state:local, state:inject, env:portal]
标题: 本地服务与多实例管理
别名: ["本地服务", "实例管理", "CLI 服务", "Local service"]
---

# LocalServicePage

设置窗口“外部 Agent”页首屏的本地服务总控台（[`agent/mcp-server.md`](../../../../../../../docs/specs/agent/mcp-server.md)）：向作者清晰呈现当前窗口连接的是哪一类本地服务（桌面版托管、命令行启动、系统后台服务或开发服务）、监听地址、PID 与已运行时长，并在检测到本机同用户还有其它运行中的 NeuroBook 实例时动态展开管理列表，支持一键接管或温和停止。

## 布局

由一到两组 [`SettingsGroup`](../../../../ui/settings/SettingsGroup.md) 组成：
1. **“本地服务”卡片**：单行主信息加常驻播报槽。左侧是状态圆点、服务来源名称与等宽数字（`tabular-nums`）的监听地址、PID、已运行时长、数据目录摘要（端口发生顺延或桌面窗口附着外部命令行服务时同行附带简短说明）；右侧是当前可用的控制按钮（整块区域至多一个 `primary` 按钮）。`390×844` 下按钮自动换到下一行靠左排布，无横向溢出。
2. **“本机其它运行中的实例”卡片**：包在受控的 `Collapsible` 内。本机只有当前一个实例时整组闭合隐藏，零视觉打扰；存在其它实例时平滑展开，标题右侧带“刷新”按钮，每行展示实例来源、端口、PID、运行时长与数据目录，右侧提供“打开页面”（有 HTTP 地址时）与“停止”按钮。

## 交互

- **桌面窗口连着外部同版本 CLI 服务**（`desktop.inDesktop && desktop.serverOwned === false`）：主按钮“切换为桌面托管”请求桌面壳温和停止该 CLI 进程并在原端口拉起自有服务恢复系统托盘；次按钮“停止服务”弹出确认框后停止该服务。
- **桌面版自有托管服务**：提供“重启服务”按钮。
- **浏览器窗口**：提供“重启服务”（未受监督或安全模式时停用并在同行写出原因，并经 `aria-describedby` 关联）与“停止服务”（弹出确认框提醒停止后浏览器页面会断开）。
- **其它运行中的实例**：点击“停止”先以 `force: false` 请求对方 `server.sock` 有序排空停止；若对方没有在跑的工作则直接停止并刷新列表；若对方报告 `work-running`，弹出 `AlertDialog` 列出在跑的工作，用户确认“仍然停止”后以 `force: true` 停止。

## 数据

```ts
type LocalServiceDesktopBridge = {
    readonly inDesktop: boolean;
    readonly serverOwned: boolean | null;
    readonly adoptServer?: (options: {readonly force: boolean}) => Promise<AdoptServerResult>;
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
    onRefresh?: () => Promise<void>;
    onRestartCurrent?: (options: {readonly force: boolean}) => Promise<RestartCurrentResult>;
    onStopCurrent?: (options: {readonly force: boolean}) => Promise<StopCurrentResult>;
    onStopInstance?: (options: {readonly runId: string; readonly force: boolean}) => Promise<StopOtherInstanceResult>;
    onOpenInstanceUrl?: (url: string) => void;
    context?: unknown;
};
```

没有自定义 emits、slots 与 expose；attrs 落在根元素上。元素钩子：`data-local-service-page`、`data-local-service-current`、`data-local-service-adopt`、`data-local-service-restart`、`data-local-service-stop`、`data-local-service-others`、`data-local-service-other="<runId>"`。

## 状态

- 首次读取、读失败与就绪共用同一最小行高（52px），切换不引起下方卡片跳动。
- 行底状态提示区采用 `grid-template-rows: 0fr -> 1fr`（`--motion-move`、`--ease-layout`）与文字透明度（`--motion-fast`）过渡，常驻 `role="status"` 以保证读屏播报且不移焦点。
- “本机其它运行中的实例”组经 `Collapsible` 以高度和透明度（`--motion-move`、`--ease-layout`）平滑展开与收起。
- 确认框使用独立的布尔 `confirmOpen` 控制开关，避免关闭过渡期间目标数据被提前清空。

## 隐藏通道理由

- `state:local`：进行中的按钮标识、行底操作反馈以及 `AlertDialog` 的开关与待确认目标。
- `state:inject`：经 `useMcpServerText()` 与 `useText()` 取宿主注入的翻译端口。
- `env:portal`：`AlertDialog` 确认框传送到 `body`。
