---
标签: [state:local, state:inject]
别名: ["发送前确认", "清样", "发送结果", "Preview step"]
验证入口: FeedbackWindow
---

# PreviewStep

写反馈的后两步（[`feedback.messages`](../../../../../../../docs/specs/feedback/messages.md) 输出 10、11、14、21）：发送前确认（把将要发送的内容按“清样”摆给用户：对照板、环境块、去向、原文），与发送之后的结果页（已记入、结果不明）。两步在同一个组件里，由 `session.step` 选：`preview` 画确认，`result` 画结果；`edit` 不画（那是 [`ComposeStep`](ComposeStep.md)）。由 [`FeedbackWindow`](FeedbackWindow.md) 摆出；页脚的“上一步”“发送”在外壳里，这里只管正文。

## 布局

### 发送前确认

一列，块与块之间 16px，左右留白 20px：

1. **对照板**（`data-feedback-summary`）：带细框的圆角板，上半是四行“名：值”：类别、标题、正文、联系方式（没留写淡色的“未留”）；值去掉首尾空白，保留换行。下半是环境块：一个“附上应用版本与环境”的勾选框，勾上后在它下面展开五项（应用版本、发行渠道、运行形态、系统、界面语言，放得下时两列，窄窗口一项一行；文字沿用 `environment.*` 的条目）；勾选框原地不动。
2. **去向**（`data-feedback-destination`）：一行次要色小字，带地球图标：“发给 NeuroBook 官方站，服务器在美国洛杉矶。”正文不为空时同一行接着写“不要写姓名等能认出身份的信息，除非自己愿意。”（`data-feedback-identity-reminder`，messages.md 输出 9）。
3. **原文**（`data-feedback-raw`）：默认收起的 `CollapsibleCard`，标题“将要发送的原文”；展开后是 `CodeBlock`，标题行是收件的路径 `POST /feedback/v1/messages`，内容是缩进的 JSON，换行显示。勾上环境时原文里随之多出 `environment`。收起时根元素带 `data-collapsed`。

### 结果

窗口正中一块：大图标（已记入是强调色的对勾圆圈，结果不明是警告色的钟）、一句话标题（“已发送，谢谢”“已保存，稍后自动发送”）、两个按钮：次要按钮“查看已发送”或“查看正在发送”，主按钮“完成”。根元素带 `data-feedback-result="recorded|uncertain"`，`role="status"`。

## 交互

- **勾选环境**：`session.setIncludeEnvironment`（存下，预览的版本随之前进），展开的五项与原文同时变化；勾选框在提交中停用。
- **展开原文**：只是看，不影响草稿；离开这一步再回来时重新收起。
- **查看已发送、查看正在发送**：`session.setTab("sent")`。
- **完成**：`session.finish()`，回到编辑页的新空白草稿。
- **焦点**：进入确认一步时落到对照板（`tabindex=-1`）的开头；进入结果页时落到“完成”。
- **被退回**：服务端判不合格或超出大小上限时没有结果页：会话把草稿读回、回到编辑一步，页脚写原因（见 `FeedbackWindow` 的状态行）；这个组件在那时已经换成 `ComposeStep`。

## 数据

```ts
// 没有 props、model、emits、slots、expose；attrs 落在最外层的根元素上。
// 会话、环境从 `FEEDBACK_WINDOW_KEY` 注入（见 `../session-context.ts`）。
```

| 属性 | 在哪 |
|---|---|
| `data-feedback-summary` | 对照板 |
| `data-feedback-env-toggle` | 勾选框；`data-feedback-env-list` 在展开的五项上 |
| `data-feedback-destination` | 去向一行 |
| `data-feedback-raw`（收起时另带 `data-collapsed`） | 原文的 `CollapsibleCard` 根 |
| `data-feedback-result` | 结果页 |
| `data-feedback-view-sent`、`data-feedback-view-pending`、`data-feedback-done` | 结果页的按钮 |

## 状态

- 环境五项的展开与收起：高度与透明度过渡（`--motion-move`、`--ease-layout`）。
- 原文的展开与收起：`CollapsibleCard` 自己的过渡。
- 结果页的图标不播放动画；换步的过渡由外壳做。

## 不支持

- 在这一步改标题、正文（回上一步改）。
- 逐字段的“摘要行”属性（`data-feedback-summary-row`）：`DescriptionList` 没有给每一行挂属性的口子，库缺这一项（见交付说明）；e2e 按对照板的文字读，不按行定位。
- 原文的复制与导出；隐私政策的链接。

## 隐藏通道理由

- `state:local`：原文卡片的展开状态只属于这一步的这一次，离开即丢。
- `state:inject`：会话与环境由外壳注入；文字经翻译端口取（`window.*`、`environment.*`）。
