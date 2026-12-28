---
标签: [state:local]
---

# RecentSubmittedList

首页在「等你拍板」下方展示「最近交过」的产物答复列表（t29 第 1 批）：写清每块板子交了什么（答复时间、题数与标注数、前几道题的作答摘要或整份备注）以及会话采纳状态（已采纳 / 等待采纳），未采纳且存在匹配通知任务时提供一键手动通知或处理已更换会话的入口，每行都可直达该产物页或直接打开「以前交过的」记录视图。

## 布局

纵向列表，每条占一行（窄屏 390px 下文字块与右侧动作上下排布，无横向溢出）。左侧为主信息链接（标题、所属 Work/Task 与版本、时间与提交摘要、采纳状态、具体作答或备注摘录），右侧为动作区（可选「通知会话」/「发给新会话」按钮与「看答复」链接）。默认展示前 6 条，超过时底部提供展开/收起按钮。

## 交互

- 普通左键点击行主体或「看答复」发出 `navigate`；中键或带修饰键点击保留原生新标签页打开行为。
- 点击「通知会话」发出 `notify(job, target)`；点击「发给新会话」发出 `replaced(job)`，由宿主（首页）经 `useNotifyActions` 执行并展示结果。

## 数据

```ts
interface RecentSubmittedListProps {
    /** 最近交过答复的产物列表（按提交时间倒序）；必填 */
    items: readonly RecentSubmittedItem[];
    /** `/api/notify` 的通知任务，用于匹配未采纳条目的快捷通知按钮；可选 */
    jobs?: readonly NotifyJob[];
    /** 通知操作进行中：禁用通知按钮；可选，默认 false */
    notifyPending?: boolean;
}
interface RecentSubmittedListEmits {
    /** 普通左键点开产物页或「看答复」；参数是面板内地址 */
    (event: "navigate", href: string): void;
    /** 点「通知会话」 */
    (event: "notify", job: NotifyJob, target: {paneId: string; sessionKey: string}): void;
    /** 原提问会话已更换，点「发给新会话」 */
    (event: "replaced", job: NotifyJob): void;
}
```

没有插槽与 expose。

## 状态

- 空数据：显示一句安静的空态提示（`最近还没有交过答复`）。
- 超过 6 条：默认截断前 6 条，本地状态 `expanded` 控制展开与收起。
- 采纳状态：已采纳显示成功色圆点与「会话已采纳」（带确认时间）；等待采纳显示警告色圆点与「等待会话采纳」。
