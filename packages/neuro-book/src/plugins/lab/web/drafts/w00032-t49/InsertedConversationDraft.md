---
标签: [state:local]
---
# InsertedConversationDraft（w00032 t49 第 1 轮静态稿）

插进对话的消息（扩展事件、后台任务的回执、插件发的提醒）在对话里怎么画。规则已定（t49 README 的“决定”）：按日志顺序排；模型看得到的默认显示，看不到的标出来；插在一轮中间时把这一轮拆成两组。这一轮只比外观与拆组的样子。

## 布局与交互

- 场景组件用真实的 `AgentConversationTurn` 画各轮，按对话视图的内容列封顶；在轮与轮之间（`between`、`several`）或拆开的两组之间（`split`）插 `InsertedEntryDraft`。
- `InsertedEntryDraft` 两种画法：
  - `line`：信息条目的一行（图标、标题、正文首行），常显，点开在下面挂细竖线展开全文；正文为空时不可点。
  - `card`：轻量卡片，一圈淡框、不铺发言的底色、没有头像与操作栏；正文三行以内直接全显，更长的露三行、底部渐隐，点“展开”看全文，不设内滚。
- 模型看不到的：标题后挂“仅你可见”的标记（图标加文字，不只靠颜色）。
- 与头像左缘对齐，不随气泡缩进；连着几条间距收紧到 6px。

## 数据

```ts
type Props = {variant: "line" | "card"; scenario: "between" | "split" | "empty" | "several" | "english"; openLong?: boolean};
```

## 状态

- 展开与收起：箭头 `transform` 用 `--motion-move`、`--ease-layout`；正文高度不过渡（静态稿，实现时按设计语言的“展开收起的高度”补）。
- 悬停：底色与字色 `--motion-fast`。
- 新出现（命令刚执行完）：静态稿不画，实现时淡入，见评审板。
