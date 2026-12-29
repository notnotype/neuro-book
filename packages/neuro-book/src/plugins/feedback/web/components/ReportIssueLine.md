---
标签: [state:inject]
别名: ["报告问题行", "report_issue 行", "Report issue line"]
---

# ReportIssueLine

对话里 `report_issue` 工具调用展开后的内容（[`feedback.issue-reports`](../../../../../../../docs/specs/feedback/issue-reports.md) 输出 17）：Agent 在用户机器上遇到 harness 问题、给开发者记了一份报告之后，对话里留一行“向开发者报告了一个问题”，展开看到记下的工具与脱敏后的简述。它不打断阅读，所以是 `line` 呈现（收进过程，[`agent.conversation`](../../../../../../../docs/specs/agent/conversation.md) 输出 71）。

这个组件只画展开后的内容。那一行本身（图标、标题、进行中的转圈、展开与收起）由 `agent.toolCards` 的接收者（`plugins/agent/web/tool-cards.ts`）画：标题来自 `web/tool-cards.ts` 里贡献声明的 `title`，行尾只在调用失败时写失败原因；失败的原因在展开后由对话视图的详情容器画（危险色），所以失败时本组件什么也不画。

## 布局

按字段逐行排布，缩进在展开区里，左边弱色的名（56px 列）、右边的值：

1. **工具**：记下的工具名，等宽字。
2. **分类**（`format: 2` 有值时）：本地化的问题领域分类。
3. **错误码**（有值时）：等宽字。
4. **简述**：脱敏后的简述，保留换行，长词可折行。
5. **预期** / **步骤**（有值时）：脱敏后的预期行为与复现步骤，保留换行，长词可折行。

窄屏同一结构，名列不变、值折行；不溢出。兼容仅含 `tool` 与 `issue` 的 `format: 1` 历史记录。

## 交互

没有。展开与收起是行的事（点整行、键盘回车与空格），报告的管理在反馈窗口的“Agent 遇到的问题”页。

## 数据

```ts
defineProps<{
    /** 这次 `report_issue` 调用的视图。 */
    call: ToolCallView;
    /** 会话编号（包装组件传来）；这里不用它。 */
    sessionId?: string | null;
}>();
```

没有 emits，没有插槽，没有 expose；未声明的 attribute 落到根节点。

值按整份单一来源读取：工具结果带有对象形态的 `details`（服务端记下的、脱敏之后的那一份）时，全部字段（`tool`、`category`、`errorCode`、`issue`、`expected`、`steps`）严格只从 `details` 读取，绝不逐字段回退到未脱敏的 `call.args`；结果尚无 `details` 时（调用进行中）才从 `call.args` 读取。当 `details` 存在且 `issue` 为空串（脱敏失败）时，简述位置显示淡色的“脱敏失败，未保存原文”（`data-feedback-card-redact-failed`），并隐藏错误码、预期与步骤。

可观察属性：根节点 `data-feedback-card="issue"`、`data-state`（`running`、`done`）；脱敏失败时的简述格 `data-feedback-card-redact-failed`。

## 状态

| 状态 | 出现时 | 展开后 |
|---|---|---|
| `running` | 调用还在生成或执行 | 参数里已有的工具与结构化字段 |
| `done` | 调用成功 | 服务端记下的脱敏后工具、分类、错误码、简述、预期与步骤；脱敏失败时显示“脱敏失败，未保存原文”且不回退原文参数 |
| 失败（出错、参数不合、结果不明） | | 本组件不画；失败原因由详情容器画 |

过渡：展开与收起沿用对话视图的行，本组件不另加。

## 不支持

- 行的图标：接收者给 `card`、`line` 的行统一用缺省图标（贡献声明目前只有 `title`，没有 `icon`）。

## 隐藏通道理由

- `state:inject`：文字经宿主注入的翻译端口取。
