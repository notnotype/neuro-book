---
标签: [state:local, state:inject, state:shared-read]
别名: ["反馈草稿卡片", "feedback_draft 卡片", "Feedback draft card"]
---

# FeedbackDraftCard

对话里 `feedback_draft` 工具调用的卡片（[`feedback.messages`](../../../../../../../docs/specs/feedback/messages.md) 输出 7、23）：Agent 把整理好的反馈存成草稿之后，在对话里常显一张卡，写着草稿标题、正文的前两行与右边的动作，用户点“审阅”打开反馈窗口里的这份草稿。卡片经 `agent.toolCards` 登记为 `node`（常显、切开思维链，[`agent.conversation`](../../../../../../../docs/specs/agent/conversation.md) 输出 71）。卡片的特点是它跟着草稿的去向变：草稿还在、正在发送、已发送、已经不在，四种状态下高度不变，只换右边的动作与文字色。

## 布局

一张 nb-ui `CollapsibleCard`（不可折叠，正文常显）：

1. **头部**：图标、标题（草稿标题；空标题写“未命名草稿”）、状态图标（正在发送时转圈，已发送时勾，失败时感叹号）；头部最右是动作位。
2. **动作位**：草稿 `draft` 是次要按钮“审阅”；`pending` 是幽灵按钮“正在发送”；`sent` 是幽灵按钮“已发送”；`missing` 是淡色徽标“草稿已不在”；调用失败是危险色徽标“失败”；调用还在生成或执行、或还没读到草稿所在的摘要时没有动作。按钮是 `xs`（24px 高）。
3. **正文**：弱色小字，固定两行高（`min-height` 两行加 `line-clamp: 2`），内容是草稿正文的摘要；失败时写失败原因（危险色）。正文区没有内容时仍占两行，所以四种状态与进行中之间切换，卡片不改变高度。

草稿已不在时整张卡片降到 72% 不透明度。窄屏同一结构：标题先被省略，动作位不收缩；英文的“Sending”“Draft gone”窄屏下不溢出。

## 交互

- “审阅”、“正在发送”、“已发送”可点，点了调宿主给的 `openFeedbackDraft(草稿编号)`：窗口打开并选中这份草稿（或待发、已发送里的那一份）。草稿是 Agent 的时，归用户由窗口那边在打开时做，卡片不调远程。
- “草稿已不在”与失败不可点。
- 键盘：按钮用 Tab 到达，回车或空格触发。

## 数据

```ts
defineProps<{
    /** 这次 `feedback_draft` 调用的视图；草稿编号取自 `call.result.details.draft`，标题与正文的后备取自 `call.args`。 */
    call: ToolCallView;
    /** 会话编号（包装组件传来，没有选中会话时为 null）；卡片不用它。 */
    sessionId?: string | null;
}>();
```

没有 emits，没有插槽，没有 expose；未声明的 attribute 落到根节点。

草稿所在的状态来自共享的摘要订阅（`../draft-index.ts` 的 `useDraftIndex`），按草稿编号在内存里查。草稿编号给不出来时（调用还没成功）按调用本身的状态画，不查。

可观察属性（供测试与 e2e）：根节点 `data-feedback-card="draft"`、`data-state`（`draft`、`pending`、`sent`、`missing`；调用没有结果或失败时是 `running`、`error`，摘要还没读到时是 `loading`）、`data-draft-id`（草稿编号，不显示）；“审阅”按钮 `data-feedback-card-review`，“正在发送”“已发送”按钮 `data-feedback-card-open`。

## 状态

| 状态 | 出现时 | 头部状态图标 | 动作位 | 正文 |
|---|---|---|---|---|
| `running` | 调用还在生成或执行 | 转圈 | 无 | `args` 里已有的正文，没有时空 |
| `loading` | 调用成功，摘要还没读到 | 无 | 无 | `args` 的正文 |
| `draft` | 草稿在本机 | 无 | “审阅” | 草稿摘要 |
| `pending` | 这份在待发里 | 转圈 | “正在发送” | 见过的草稿摘要，没见过用 `args` 的正文 |
| `sent` | 这份在已发送里 | 勾 | “已发送” | 已发送摘要 |
| `missing` | 哪里都找不到（删了、被挤掉，或调用成功却没有编号） | 无 | “草稿已不在”徽标 | `args` 的正文；整张降到 72% 不透明度 |
| `error` | 调用失败、被拒、结果不明 | 感叹号，边框危险色 | “失败”徽标 | 失败原因（危险色） |

过渡：动作位内容整体替换，旧的淡出、新的淡入（`opacity`，`--motion-fast`、`--ease-layout`，先出后入）；不位移、不改高度。降到 72% 不透明度同样走 `opacity` 的 `--motion-fast`。头部状态图标与边框色的变化沿用 `CollapsibleCard`。首次挂载不播入场；没有位移，减弱动效下只有 `--motion-fast` 的透明度与颜色过渡，令牌本身如此。

## 不支持

- 不能在卡片里改草稿、删草稿或发送；这些只在反馈窗口里做。
- 不显示草稿类别、联系方式与环境。
- 不写“Agent 的草稿还没被认领”之类的说明：归属变化在点“审阅”时由窗口处理，卡片不提示。

## 隐藏通道理由

- `state:shared-read`：一页对话里可能有几十张卡，每张各订一次远程事件既浪费也会让各卡状态不同步，所以所有卡读同一份模块级的摘要（`useDraftIndex`）。摘要来自服务端插件，卡片的父级（对话视图）不持有它，也不该为这一种工具卡持有，所以不能由父组件传入。订阅与读取由这份共享摘要自己建立（第一张卡挂载时订阅、最后一张卸载时退订），卡片不发请求，所以没有 `io:` 标签；远程接口由入口交给它（`provideDraftIndexApi`），测试与 Lab 交进内存实现。
- `state:inject`：取界面文字，以及宿主给的 `openFeedbackDraft`（见 `../card-context.ts`）。卡片在对话视图的组件树里，打开窗口是反馈插件窗口的事，卡片不能直接依赖窗口组件。
