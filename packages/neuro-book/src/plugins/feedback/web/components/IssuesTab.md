---
标签: [state:local, state:inject, env:portal]
别名: ["Agent 遇到的问题页签", "问题报告列表", "Issues tab"]
验证入口: FeedbackWindow
---

# IssuesTab

“Agent 遇到的问题”页签的内容（[`feedback.issue-reports`](../../../../../../../docs/specs/feedback/issue-reports.md) 输出 7、8、9、10）：上面是发送设置的现状与前提不成立的原因，下面是 Agent 经 `report_issue` 记下的问题报告（新的在上）。设置还没回答而且有待发的报告时，上面换成询问：两个按钮 `自动发送` 与 `不发送`。由 [`FeedbackWindow`](FeedbackWindow.md) 在 `issues` 插槽没有内容时摆出。

## 布局

左右留白 20px。从上到下：

- **顶部块**（读到发送设置之后才有，带细框、浅底）：
  - 设置没回答、有待发的报告：询问页。一句“选了自动发送，下面这些和以后的都会发出”；前提不成立时下面一行淡色原因（此构建不发送 / 已关闭（环境变量）/ 基础统计已关 / 还没看过发送说明）；再下面是两个小号次要按钮“自动发送”“不发送”（顺序同设置页那一行，Spec 写的是这个顺序），右端“全部清空”（有报告时）。前提不成立时两个按钮停用并 `aria-describedby` 指向原因。
  - 其余：一行设置现状（“已选择自动发送”“已选择不发送”；设置没回答而没有待发的报告时不写这一句）、前提不成立时同行写原因；右端“全部清空”（有报告时）。一句也没有、也没有按钮时整块不画。
  - 询问页与现状行互换时淡变。
- **报告列表**：一个 `ListGroup`，标题“问题记录”。每份一行（行间分隔线）：
  - 主行：工具名（等宽）、`format: 2` 分类（有值时）、错误码（等宽、危险色，有值时）与状态徽标（待发送 警告色、已发送 成功色、不发送 中性、被拒 危险色）。
  - 副行：简述原文（至多 2000 字，保留换行与折行，可选中，里面的 `<path>`、`<url>` 这类占位画成等宽小块；脱敏失败的那份写淡色“脱敏失败，未保存原文”）；`format: 2` 若有预期行为、复现步骤或近期失败工具记录，在分隔线下逐项列出全部将要发送的纯文本字段（预期行为、复现步骤同样保留换行并标亮占位，近期失败工具逐行显示工具名、错误码与相对时间）；兼容无结构化字段的 `format: 1` 老记录；下面一行环境：应用版本 · 渠道 · 形态 · 系统 · 语言。
  - 右端：记下的时间（月日时分，本机时区）与“删除”（幽灵小按钮，危险色；读屏读“删除这份报告”）。
- 第一份列表读到之前（`store.loaded` 与 `store.disconnected` 都为假）：整页居中一个 `EmptyState`（转圈、“正在读取问题报告”，`role="status"`）；第一次读不到（`disconnected` 且没读到过）：`EmptyState`（断开图标、“没能读取问题报告”，`role="alert"`）加次要按钮“重试”（`store.retry`）。这两种状态不写“还没有问题报告”。读到之后断线仍画旧的列表。
- 读到了而没有报告：整页居中一个 `EmptyState`（旗标图标、“还没有问题报告”）。
- 行增减淡变加 4px 位移。

## 交互

- **询问页的两个按钮**：`IssuesStore.answer("auto"|"never")`。写下之后服务端重读，页面随之换成现状行；选了“不发送”时待发的报告变成“不发送”状态。前提不成立时服务端不写，按钮本来就停用。
- **删除**：不确认，直接 `IssuesStore.remove(reportId)`；失败（断开）时列表原样不动。
- **全部清空**：先弹 `AlertDialog`（危险色，“清空全部 n 份问题报告？”“清空后无法恢复。”，按钮“取消”“全部清空”），确认才 `IssuesStore.clear()`。
- 组件不碰远程：数据与动作都在注入的 `IssuesStore`（`../issues.ts`），所以设置页的发送设置行回答之后，这里也随服务端的推送更新。

## 数据

```ts
// 没有 props、model、emits、slots、expose；attrs 落在最外层的根元素上。
// `IssuesStore` 从 `FEEDBACK_WINDOW_KEY` 注入（见 `../session-context.ts` 的 `useIssuesStore`）。
```

| 属性 | 在哪 |
|---|---|
| `data-feedback-issue="<报告编号>"` | 列表里的每一行；另带 `data-status="pending|sent|rejected|never"` |
| `data-feedback-issue-setting="unasked|auto|never"` | 顶部块；读到发送设置之前没有 |
| `data-feedback-issue-choice="auto|never"` | 询问页的两个按钮 |
| `data-feedback-issue-block="dev|env|basic-off|no-notice"` | 前提不成立的原因那一行 |
| `data-feedback-issue-delete`、`data-feedback-issue-clear` | 一行里的“删除”，顶部块里的“全部清空” |
| `data-feedback-issue-redact-failed` | 脱敏失败那份的副行 |
| `data-feedback-issue-category`、`data-feedback-issue-error-code`、`data-feedback-issue-fields`、`data-feedback-issue-expected`、`data-feedback-issue-steps`、`data-feedback-issue-recent-errors` | `format: 2` 报告的分类、错误码与结构化诊断详情区 |
| `data-feedback-load-state="loading|failed"`、`data-feedback-retry` | 读取中或读不到时的整页占位，与失败时的“重试”按钮 |

## 状态

- 询问页与现状行互换、行增减淡变（`--motion-fast`）。

## 不支持

- 编辑、重发一份报告；查看报告的完整内容（窗口里只给工具名与简述，原文不留在这里）。
- 单份删除前的确认（一份一份删是低成本的，只有清空要确认）。
- 读不到时的断线提示：读不到的页面保留原来的数据（没读到过时什么也不画）。

## 隐藏通道理由

- `state:local`：待确认的“全部清空”只属于这一次打开。
- `state:inject`：数据由外壳注入的 `IssuesStore` 提供，时间格式取翻译端口的 `locale`，文字取 `window.issues.*` 与 `issues.*`。
- `env:portal`：清空的确认框是 nb-ui `AlertDialog`，规则同 `AlertDialog`。
