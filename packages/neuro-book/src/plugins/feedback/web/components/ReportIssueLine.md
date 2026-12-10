---
标签: [state:local, state:inject]
别名: ["报告问题行", "report_issue 行", "Report issue line"]
---

# ReportIssueLine

对话里 `report_issue` 工具调用的一行（[`feedback.issue-reports`](../../../../../../../docs/specs/feedback/issue-reports.md) 输出 17）：Agent 在用户机器上遇到 harness 问题、给开发者记了一份报告之后，对话里留一行“向开发者报告了一个问题”，展开看到记下的工具与脱敏后的简述。它不打断阅读，所以是 `line` 呈现（收进过程，[`agent.conversation`](../../../../../../../docs/specs/agent/conversation.md) 输出 71）；失败的调用照常画失败的样子。

## 布局

一行 nb-ui `CollapsibleRow`，图标是旗帜，文字“向开发者报告了一个问题”；右侧状态：进行中转圈，失败时整行用危险色，行里“操作对象”位写失败原因（单行截断）。

展开后缩进的两行，左边弱色的名（56px 列）、右边的值：

1. **工具**：记下的工具名，等宽字。
2. **简述**：脱敏后的简述，保留换行，长词可折行。

失败时展开后只有失败原因（危险色），没有上面两行。窄屏同一结构，名列不变、值折行；不溢出。

## 交互

点整行展开与收起（展开状态在组件里，默认收起）；键盘 Tab 到行，回车或空格切换。没有别的动作：报告的管理在反馈窗口的“Agent 遇到的问题”页。

## 数据

```ts
defineProps<{
    /** 这次 `report_issue` 调用的视图。 */
    call: ToolCallView;
    /** 会话编号（包装组件传来）；这一行不用它。 */
    sessionId?: string | null;
    /** 初始是否展开，默认 false；只在挂载时读，之后用户点着开合（Lab 场景用）。 */
    initiallyExpanded?: boolean;
}>();
```

没有 emits，没有插槽，没有 expose；未声明的 attribute 落到根节点。

展开后的值先取工具结果的 `details`（`{tool, issue}`，服务端记下的、脱敏之后的那一份），结果没有 `details` 时（调用还没有结果）取调用参数里的 `tool` 与 `issue`。

可观察属性：根节点 `data-feedback-card="issue"`、`data-state`（`running`、`done`、`error`）。

## 状态

| 状态 | 出现时 | 行 | 展开后 |
|---|---|---|---|
| `running` | 调用还在生成或执行 | 转圈 | 参数里已有的工具与简述 |
| `done` | 调用成功 | 默认色 | 工具与简述 |
| `error` | 调用失败、被拒、结果不明 | 危险色，操作对象位写失败原因 | 失败原因 |

过渡：展开与收起沿用 `CollapsibleRow`（高度与透明度，`--motion-move`），本组件不另加。

## 已知偏差

- `agent.toolCards` 的接收者现在把 `line` 与 `card` 的组件当作展开后的内容放进注册表自己画的一行（`tool-cards.ts`，行的图标、文字取缺省），而本组件自己画整行，登记 `report_issue` 时两边会画出两层。接上之前要么让接收者支持贡献声明带图标与文字、把组件当作展开内容，要么这一行改为只画展开内容。这一片不登记它（`report_issue` 工具是后面的片）。
