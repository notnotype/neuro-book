---
标签: [state:local, state:inject, env:portal]
别名: ["已发送页签", "正在发送", "Sent tab"]
验证入口: FeedbackWindow
---

# SentTab

“已发送”页签的内容（[`feedback.messages`](../../../../../../../docs/specs/feedback/messages.md) 输出 12、13、16、22）：上面是“正在发送”一组（确认之后还没有定论的反馈：有的请求还没发出、能取消回草稿，有的请求已经发出过、结果不明、只能放弃），下面是已发送的列表（新的在上，只留标题、类别、正文前 200 个字与发送日期）。由 [`FeedbackWindow`](FeedbackWindow.md) 摆出。

## 布局

左右留白 20px。第一份摘要还在读（`session.indexState` 为 `loading`）时整页居中一个 `EmptyState`（转圈、“正在读取已发送的反馈”，`role="status"`）；第一次读不到（`failed`）时是 `EmptyState`（断开图标、“没能读取已发送的反馈”，`role="alert"`）加次要按钮“重试”（`session.retryIndex`）；这两种状态下不画“还没有已发送的反馈”（没读到不是没有）。读到了而两组都没有内容时整页居中一个 `EmptyState`（发送图标、“还没有已发送的反馈”）。

- **“正在发送”一组**：有待发的才展开（`Collapsible`，0 与非 0 之间高度过渡），一个 `ListGroup`，标题“正在发送”；待发满 5 份时标题行右端写红色小字“已满 5 份”。组里是带细框、浅底的一块，每份一条（行间分隔线）：
  - 主行：标题；副行：类别徽标，再是状态“还没发出过”（空心圆点）或“请求已发出过”（实心圆点）。
  - 右端的按钮：请求没发出过时是“取消发送”（小号次要按钮；这一次尝试正在途中时停用）；发出过时是“放弃发送”。
  - 点“放弃发送”后，这一条下面就地展开一行确认：红字“开发者可能已经收到，确定放弃发送？”，右边“保留”（幽灵按钮）与“确认放弃”（危险按钮）；展开时“放弃发送”带 `aria-expanded`。不弹对话框。
- **“已发送”一组**：`ListGroup`，标题“已发送”，已满 50 份时标题行右端写红字“已满 50 份”。每行：标题（常规字重）；副行：类别徽标与正文摘录（单行截断，悬停看全文）；右端：发送日期（只到日，本机时区，按界面语言排）与“已发送操作”菜单（从本机删除）。组里没有行但有待发时写淡色一句“还没有已发送的反馈”。
- 行增减淡变加 4px 位移。

## 交互

- **取消发送**：`session.cancelPending(draftId)`：回成 `cancelled` 时反馈回到草稿列表（编号不变、版本重新开始）；回 `not-cancellable`（这时已经发出了）时列表随服务端的下一次推送刷新，“取消发送”换成“放弃发送”。
- **放弃发送**：先展开确认，再 `session.abandonPending(draftId)`；确认展开时，这一条已经不在待发里（被别处处理或已发送）则确认自动收起。切走页签再回来确认也收起。
- **从本机删除**：菜单里的“从本机删除”：弹 `AlertDialog`（危险色，“从本机删除这条记录？”“只删本机这一行，不影响开发者已收到的反馈。”，按钮“取消”“删除记录”），确认才 `session.deleteSent(draftId)`。
- 取消、放弃、从本机删除没做成（与服务端断了）时列表原样，外壳页脚的状态行写“没能取消发送，稍后再试”“没能放弃发送，稍后再试”“没能删除这条记录，稍后再试”（`session.actionFailure`，换页签或下一次动作时清掉）；服务端回 `not-cancellable` 时写“请求已经发出，取消不了了”。
- 待发、已发送行的动作都按草稿编号（`draftId`）走：服务端给窗口看的待发摘要里没有消息编号。

## 数据

```ts
// 没有 props、model、emits、slots、expose；attrs 落在最外层的根元素上。
// 会话从 `FEEDBACK_WINDOW_KEY` 注入（见 `../session-context.ts`）。
```

| 属性 | 在哪 |
|---|---|
| `data-feedback-pending="<草稿编号>"` | “正在发送”里的每一条；另带 `data-sent-ever="true|false"` |
| `data-feedback-sent="<消息编号>"` | 已发送的每一行（`SentMessage.messageId`） |
| `data-feedback-cancel`、`data-feedback-abandon` | 一条待发里的“取消发送”“放弃发送”按钮 |
| `data-feedback-load-state="loading|failed"`、`data-feedback-retry` | 读取中或读不到时的整页占位，与失败时的“重试”按钮 |
| `data-feedback-abandon-confirm`、`data-feedback-abandon-keep`、`data-feedback-abandon-ok` | 展开的确认行，与它的“保留”“确认放弃”两个按钮 |

## 状态

- 待发数量 0 与非 0：整组展开与收起（`--motion-move`、`--ease-layout`）。
- 确认行的展开与收起：`Collapsible` 的高度过渡，按钮原地不动。
- 行增减淡变（`--motion-fast`）。

## 不支持

- 重发已发出过的请求、编辑待发的内容（只能取消回到草稿，或放弃）。
- 查看已发送的完整正文：只留前 200 个字。
- 一键清空已发送记录。

## 隐藏通道理由

- `state:local`：展开着的放弃确认、待删除的已发送行只属于这一次打开。
- `state:inject`：会话由外壳注入，时间格式取翻译端口的 `locale`，文字取 `window.*`。
- `env:portal`：“从本机删除”的确认框是 nb-ui `AlertDialog`，规则同 `AlertDialog`。
