---
标签: [state:local, state:inject]
别名: ["插进来的消息", "Inserted Entry"]
---

# AgentInsertedEntry

对话里一条“插进来的消息”（`source: "custom"` 的系统消息：命令写的事件、后台任务的回执、插件发的提醒）。它在分轮视图里自成一组（`ConversationTurn.inserted`），不收进任何一轮的“过程”，由 `AgentConversationTurn` 画在轮与轮之间、或一轮被它拆开的两组之间。规则见 [`ui/agent-conversation-view.md`](../../../../../docs/specs/ui/agent-conversation-view.md) 的“分轮视图”。

收在“过程”里的系统提醒（`reminder` 等）仍由 `AgentTurnBlock` 的信息条目画，不走这里。

## 布局

- 平时是一行：信息图标、标签、正文首行（单行截断，经注入的 `markdownPreview` 去掉 Markdown 标记），行尾是展开箭头。整行是按钮，键盘可达（内嵌焦点环 `nb-ui-focus-ring-inset`），`aria-expanded` 随开合。读屏不播报新到的消息：已知限制，由后续决定。
- 标签是系统消息的 `label`（经宿主的文字解析）。`modelVisible === false`（模型看不到的）时标签后挂“仅你可见”（英文 “Only visible to you”）：眼睛划线图标加文字，不只靠颜色。
- 点开后全文在这一行下面的一张轻量卡片里：淡框（`--divider`）、不铺底色、没有头像、角色行与操作栏，一眼看出不是谁说的话。正文用 `AgentMarkdown`，淡色小字。点开时这一行里的首行预览淡出，行高与箭头位置不变。
- 正文为空时这一行不可点开：画成普通一行，没有展开箭头、没有 `aria-expanded`、没有悬停底色。
- 不随回复气泡缩进，左缘与角色行的头像对齐。窄屏下首行先收（省略号），标签与“仅你可见”最后收。

## 数据

```ts
type AgentInsertedEntryProps = {
    /** 要画的消息，必填；`source` 应是 `custom`，其它来源不读 `modelVisible`。 */
    message: SystemMessageView;
    /** 必填；全文里 Markdown 的图片经 resolveMarkdownAsset 换算。 */
    services: AgentConversationServices;
    /** 刚到的消息：挂载时淡入一次。默认 false；打开历史会话时挂上来的不播入场。 */
    entering?: boolean;
};

type AgentInsertedEntryEmits = {
    /** 用户意图：全文里 Markdown 的链接与引用，原样转交宿主。 */
    (e: "action", action: ViewAction): void;
};
```

没有插槽和 expose。未声明的 attribute、`class` 与 `style` 落到根节点。根节点带 `data-inserted`；模型看不到的带 `data-model-hidden`。

## 状态

- **收起 / 展开**：展开状态在组件里，默认收起。箭头 `transform` 旋转 90 度，用 `--motion-move`、`--ease-layout`；卡片的高度与透明度由 nb-ui 的 `Collapsible` 过渡（同一组令牌），只在动画进行中裁切。首行预览的透明度用 `--motion-fast`。来回切换都是 `transition`，进行中反向点击从当前位置折返，过渡期间按钮不停用。
- **悬停**：整行底色与字色 `--motion-fast`；正文为空的那一行不响应悬停。
- **新出现（`entering`）**：只淡入（透明度，`--motion-base`、`--ease-layout`），没有位移，所以不推动下面的内容。首次挂载（打开历史会话）、`entering` 为假时直接出现在终态，不播入场。`entering` 由 `AgentConversationTurn` 判：消息时间比宿主 `now` 早不超过 5 秒、晚不超过 1 秒。
- **减弱动效**：库把位移类令牌清零后，箭头直接换到终态、卡片直接出现，状态仍由箭头方向与卡片可见表达；淡入保留。

## 隐藏通道理由

`state:local`：展开与否，随组件卸载回到收起（整组不会被收起，只有换会话或离开视图才卸载）。`state:inject`：文字解析与 `markdownPreview` 取自对话视图注入的宿主（`useAgentText`、`useAgentRenderers`）。

## 样式变量

`--nb-agent-markdown-color`、`--nb-agent-markdown-size`：在卡片内改成淡色小字，见 `AgentMarkdown`。
