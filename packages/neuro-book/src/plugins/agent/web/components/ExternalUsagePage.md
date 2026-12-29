---
标签: [state:local, state:inject, env:portal]
别名: ["外部 Agent", "外部 Agent 用量", "External Agents Usage"]
---

# ExternalUsagePage

设置窗口「外部 Agent」页的主视图（[`agent/external-sessions.md`](../../../../../../../docs/specs/agent/external-sessions.md)）：承载常驻左栏 [`ExternalAgentRail`](ExternalAgentRail.md)（`共用` 组：用量 / 读写作品 / 接入配置；`本机程序` 组：Codex / Antigravity），并在右侧主栏展示两家本机外部 Agent 的实时/缓存额度总览与备用可切换模型。它是设置分区页面，额度状态与配置写回均由外部传入的 `CodexStatus` 与 `SettingsService` 持有。

## 布局

- 占满父容器高度（由设置窗口启用 `fill` 布局），左右分栏：左侧 [`ExternalAgentRail`](ExternalAgentRail.md) 固定 180px（容器宽度不超过 740px 时折叠为顶部下拉框），右侧工作区独立纵向滚动、内容列上限 760px。
- 经 `chrome.subView` 与设置窗口协调左栏常驻子视图：切换到「读写作品」「接入配置」「Codex」「Antigravity」时，设置窗口将该分区的真实实例传送进右侧 `data-models-subview-host` 锚点，左栏保持在原地不动，零钻入层级。
- 「共用 · 用量」主视图从上到下依次为：
  1. 顶栏一眼结论卡（`role="status"`）：状态圆点 + 当前能否继续使用的直白汇总 + 最近更新时间 +「刷新」按钮；
  2. 两家外部 Agent 并排卡片（560px 以下单列）：头部带品牌图标、名称、套餐类型与状态胶囊；中部按真实协议返回渲染——单组双时间窗渲染 240° 环形仪表盘，多模型组（如 Antigravity 的 Gemini 组与第三方组，或 Codex 含子限额组）渲染带进度条的分组行（80% 警告黄、100% 满额红），按量计费/无套餐额度、拉取失败、加载中、未安装/未登录/已停用各自展示清晰说明与就地动作按钮；底部显示脱敏登录来源与「管理模型 ›」直达对应程序子页；
  3. 底部可选「额度用完时可先换用」卡片：仅在 `standbyCandidates` 非空时展示真实可用的内置服务商模型或另一家余量充裕的外部程序。

## 交互

- 挂载且当前处于「用量」子视图（或从其它子视图首次切回「用量」）时，自动对已启用的外部程序发起一次按需刷新；点顶栏「刷新」重拉所有已启用程序的最新状态与额度。
- 点击卡片中的「去处理」或底部「管理模型 ›」，直接经 `subView.select(runtime)` 切换到左侧对应的 `Codex` 或 `Antigravity` 子页。
- 点击备用模型行的操作按钮触发该候选的 `onPick()`（跳转至默认模型设置或打开对应外部对话视图）。

## 数据

```ts
export interface StandbyCandidate {
    readonly key: string;
    readonly iconId: string | null;
    readonly name: string;
    readonly originText: string;
    readonly actionLabel: string;
    readonly onPick: () => void;
}

defineProps<{
    context: SettingsPageContext;
    settings: SettingsService;
    codex: CodexStatus;
    antigravity: CodexStatus;
    formatTime: (at: number) => string;
    now?: () => number;
    standbyCandidates?: readonly StandbyCandidate[];
}>();
```

没有 emits、slots 与 expose；attrs 落在根元素上。钩子：`data-external-usage-page`、`data-external-usage-verdict`、`data-external-usage-refresh`、`data-external-usage-card`、`data-external-usage-group`、`data-external-usage-window`、`data-external-standby`。

## 状态

- 正常 / 紧缺 / 耗尽：顶栏结论与各卡状态胶囊、仪表弧/进度条同步切换正常色、`--status-warning`（80%+）、`--status-danger`（100%），百分比与重置倒计时全部 `tabular-nums`，弧线与进度条宽度按 `--motion-move` + `--ease-layout` 平滑过渡。
- 无套餐额度（API 密钥 / GCP 按量）：展示按量计费说明，不编造圆环或进度条。
- 未安装 / 路径无效 / 未登录 / 已停用：展示对应提示与「去处理」按钮（已停用不自动拉起进程）。
- 加载中 / 拉取失败：加载容器带 `aria-busy="true"` 与 `role="status"`；额度单独拉取失败带 `role="alert"` 与「重试」按钮。

## 不支持

- 不在应用启动且未打开本页时后台轮询外部进程。
- 不硬编码固定圆环数量或编造协议未返回的额度窗口。

## 隐藏通道理由

- `state:local`：独立挂载时的当前子页记忆、刷新时刻快照与子视图挂载锚点引用。
- `state:inject`：界面文案经宿主注入的翻译端口读取，左栏子视图协调经 `usePageChrome()` 读取。
- `env:portal`：窄宽度（不超过 740px）下左栏折叠为 `Select`，其弹出菜单传送到 `body`。
