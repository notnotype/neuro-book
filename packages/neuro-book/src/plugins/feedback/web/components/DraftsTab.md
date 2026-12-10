---
标签: [state:local, state:inject, env:portal]
别名: ["草稿页签", "草稿列表", "Drafts tab"]
验证入口: FeedbackWindow
---

# DraftsTab

“草稿”页签的内容（[`feedback.messages`](../../../../../../../docs/specs/feedback/messages.md) 输出 15 到 17）：用户的草稿与 Agent 起草、被用户打开过的草稿放在一张列表里，每行能打开或删除；右上是“新建反馈”。正在发送的反馈不在这里，在“已发送”页签（[`SentTab`](SentTab.md)）。由 [`FeedbackWindow`](FeedbackWindow.md) 摆出。

## 布局

左右留白 20px，上下留白。第一份摘要还在读（`session.indexState` 为 `loading`）时整页居中一个 `EmptyState`（转圈、“正在读取草稿”，`role="status"`）；第一次读不到（`failed`）时是 `EmptyState`（断开图标、“没能读取草稿”，`role="alert"`）加次要按钮“重试”（`session.retryIndex`）。这两种状态下不画“还没有草稿”也不给“新建反馈”：草稿其实在，只是没读到，不能说成没有。读到之后断线不回到这里，列表留着旧的。读到了而没有草稿时整页居中一个 `EmptyState`（文件图标、“还没有草稿”、主按钮“新建反馈”）。有草稿时是一个 `ListGroup`，标题“草稿”：

- **标题行右端**：用户的草稿满 20 份时先出现一行红色小字“已满 20 份”，右边是小号次要按钮“新建反馈”（加号图标），满 20 份时停用并带说明提示（“用户的草稿已满 20 份，请先删除一些”）。
- **每一行**（`ListRow`，可点，整行贴边、行间分隔线）：
  - 主行：标题（去掉首尾空白；没写标题的写淡色的“无标题草稿”）；一行放不下时截断，窄窗口里改为换行。
  - 副行：类别徽标；被退回的草稿再加红色徽标“需修改”；然后是来源：Agent 起草的草稿写来源对话的标题（对话已删时写“来自一次已删除的对话”），带闪光图标；用户自己的写“我的草稿”。
  - 右端：更新时间（月日加时分，本机时区，按界面语言排），再右是“草稿操作”菜单按钮（打开、删除草稿）。
- 行增减与移动：淡变加 4px 位移。

## 交互

- **打开**：点行，或菜单里的“打开”：`session.enter({kind: "draft", id})`，成功后切到“写反馈”；用户亲手打开的 Agent 草稿归用户（服务端的 `openDraft`）。
- **新建**：`session.enter({kind: "new"})`，成功后切到“写反馈”，焦点到正文。
- **删除**：菜单里的“删除草稿”：弹 `AlertDialog`（危险色，“删除这份草稿？”“删除后无法恢复。”，按钮“取消”“删除草稿”）；确认才 `session.deleteDraft`。没编辑过、标题与摘录都空的草稿（`edited` 为假）直接删，不确认。没删成（与服务端断了）时列表原样，外壳页脚的状态行写“没能删除草稿，稍后再试”（`session.actionFailure`，换页签或下一次动作时清掉；见 [`FeedbackWindow`](FeedbackWindow.md)），不在列表上方插横幅。
- 键盘：行可聚焦，Enter 或空格打开，菜单按钮可用 Tab 到达。

## 数据

```ts
// 没有 props、model、emits、slots、expose；attrs 落在最外层的根元素上。
// 会话与会话标题从 `FEEDBACK_WINDOW_KEY` 注入（见 `../session-context.ts`）。
```

| 属性 | 在哪 |
|---|---|
| `data-feedback-draft="<草稿编号>"` | 每一行；另带 `data-owner="user|agent"` |
| `data-feedback-new` | “新建反馈”按钮（标题行与空态里各一个，同一时刻只有一个在画） |
| `data-feedback-load-state="loading|failed"` | 读取中或读不到时的整页占位；读到之后没有 |
| `data-feedback-retry` | 读不到时的“重试”按钮 |

## 状态

- 读取中、读不到、空、有行、满 20 份五种；满 20 份时“新建反馈”停用，原因在悬停提示与行首的红字里。
- 行增减淡变（`--motion-fast`）。

## 不支持

- 排序与筛选；批量删除；在列表里直接改标题。
- Agent 的草稿与用户的草稿分开列：来源写在副行里，不分组。

## 隐藏通道理由

- `state:local`：待删除的草稿与确认框的开合只属于这一次打开。
- `state:inject`：会话由外壳注入，时间格式取翻译端口的 `locale`，文字取 `window.*`。
- `env:portal`：删除确认框是 nb-ui `AlertDialog`，规则同 `AlertDialog`。
