---
标签: [state:inject]
别名: ["写反馈编辑页", "信笺编辑", "Compose step"]
验证入口: FeedbackWindow
---

# ComposeStep

写反馈的第一步，信笺式的编辑页（[`feedback.messages`](../../../../../../../docs/specs/feedback/messages.md) 输出 1 到 9、19）：类别、标题、正文、联系方式与“附上应用版本与环境”都在一页上，输入随时存进本地缓冲并自动保存。没有打开的草稿时画空态。由 [`FeedbackWindow`](FeedbackWindow.md) 在“写反馈”页签的编辑一步摆出；它不持有草稿，输入框读写 `session.buffer`，一切动作经注入的会话做。

## 布局

一列，左右留白 20px（窗口的 `--fb-pad-x`），可滚动的正文区里自己撑满高度：

1. **顶行**：左边 `SegmentedControl`（问题、建议、其他，小号），右边“AI 助手起草”徽标（强调色的柔和徽标，带闪光图标；草稿的 `origin` 是 `agent` 时才有，用户改了字之后仍留着，只看来源）。放不下时徽标折到下一行。
2. **标题行**：一个行内样式的 `Input`（大一号、粗），没有可见标签，读屏名“标题”；下沿一条分隔线。字数计数在右端，见下。
3. **正文**：撑满剩下的高度的 `Textarea`（无框，行高 1.75），没有可见标签，读屏名“正文”；至少 76px 高。
4. **字数计数行**：右对齐，固定 16px 高，字数出现与消失不推动别的东西。
5. **附加项**：上沿一条分隔线；一行“联系方式”（行内标签、一个 `Input`，下面一句灰色的说明），一行“附上应用版本与环境”的 `Checkbox`，与联系方式的输入框左对齐。

窗口窄于 390px 时：标题字号收到常规，勾选框与输入框左对齐到最左。字段不合格时只给输入框画出错外观（`invalid`），原因写在窗口页脚的状态行里，不在字段下面另画一行，也不推动布局。

## 空态

`session.buffer` 为 null（还没读到、用户的草稿已满 20 份、或刚删掉当前草稿）时整页画 `EmptyState`：

- 用户的草稿满 20 份（`session.draftsFull`，或草稿列表里用户的草稿已有 20 份）：标题“用户的草稿已有 20 份”，说明“先删掉一些草稿，再新建反馈。”，按钮“查看草稿”（切到“草稿”页签）。
- 其它：标题“当前没有打开的草稿”，按钮“新建反馈”（`session.enter({kind: "new"})`，成功后焦点落到正文）。

## 交互

- **输入**：每次输入立即改缓冲（`session.edit`），输入停下来之后由会话存；保存状态与失败原因在窗口页脚。切类别、勾环境同样走 `session.edit`。冲突（草稿在别处改过）或正在提交时输入框、类别与勾选都停用；点页脚的“重新载入”恢复。
- **字数计数**：标题到 70 个码点、正文到 3500 个码点才出现，写作“`n`/`上限`”（标题 100、正文 5000，去掉首尾空白后的码点数），超出上限变危险色并加粗；输入框不设 `maxlength`，超出照样能写，点“下一步”时才拦（草稿的存储上限比发送上限宽一成，见 `DRAFT_LIMITS`）。
- **焦点**：被“下一步”拦下、或新建之后，焦点按 `session.focusRequest` 由窗口外壳交到对应字段；本组件不另管焦点。
- **键盘**：Tab 顺序是类别、标题、正文、联系方式、勾选；Enter 在标题里不提交，不跳走。

## 数据

```ts
// 没有 props、model、emits、slots、expose；attrs 落在最外层的根元素上。
// 会话与环境从 `FEEDBACK_WINDOW_KEY` 注入（见 `../session-context.ts`），没有提供方时开发构建抛错。
```

属性（给 e2e 与 Lab 找位置；输入框读 attrs 落在哪一层的细节：无装饰的 `Input` 的属性落在 `<input>` 上，带装饰时落在外层包装上，所以按组件而不是按元素类型写）：

| 属性 | 在哪 |
|---|---|
| `data-feedback-category` | 类别的 `SegmentedControl`；选项的值在各选项的 `data-value` 上 |
| `data-feedback-ai-badge` | “AI 助手起草”徽标 |
| `data-feedback-title`、`data-feedback-body`、`data-feedback-contact` | 对应的输入控件 |
| `data-feedback-env-toggle` | “附上应用版本与环境”的勾选 |
| `data-feedback-title-count`、`data-feedback-body-count` | 字数计数；超限时另带 `data-over` |

## 状态

- 徽标出现与消失：淡变（`--motion-fast`）。字数计数同。
- 输入过程中只有字数计数的颜色过渡（`--motion-fast`），没有位移。
- 其余过渡由外壳在步骤之间做（见 `FeedbackWindow`）。

## 不支持

- 附件与截图；富文本；联系方式的格式校验（只按长度与控制字符校验）。
- 在本组件里保存、校验或请求服务端：都是 `FeedbackSession` 的事。

## 隐藏通道理由

- `state:inject`：会话、环境与会话标题由外壳经 `FEEDBACK_WINDOW_KEY` 注入，子组件不自己建会话，Lab 与测试换一份会话就能挂；文字经翻译端口（`nbook.feedback`，`window.*`）取。
