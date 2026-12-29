---
标签: [state:inject]
---

# AgentWelcome

对话还没有消息时的第一屏（[`ui/agent-conversation-view.md`](../../../../../docs/specs/ui/agent-conversation-view.md) 的“空状态”）：欢迎、最近对话、试试这些。有归属的会话（bot 档，`identity` 给了）画头像、名字与起手式，不画最近对话。与只写一句“还没有消息”不同，它把用户最可能的下一步摆出来：回到最近的会话，或者点一条开场指令填进输入框。版式照旧应用的第一屏（`AgentChatEmptyState`）。

它是 `AgentConversationView` 的零件，不单独导出；数据由视图的 `welcome` 属性给。

## 布局

自上而下：欢迎（图标、标题、一句说明）、最近对话、试试这些，竖直居中在消息区里（宽屏上限 560px，bot 档 680px 顶对齐）。

- 最近对话：标题行左边“最近对话”，右边“查看全部（N）”；下面至多 3 张卡片，每张一行：图标、会话标题（单行截断）、时间、箭头。时间的写法与会话列表相同（同一天写时刻，前一天写“昨天”，同一年写月日）。
- 试试这些：标题行左边“试试这些”，右边“点击填入输入框”；宽容器下排成三列柔和卡片（浅底细边、至多两行截断、悬停显示全文），容器窄于 520px 时折成一列。图标都用强调色。

`390×844` 下起手式自动折为一列，卡片标题与指令截断，时间不让。

有 `identity`（bot 档）时：48px 圆角方头像（读不出来时退回星标徽章）与名字替换欢迎图标与标题，竖直方向顶对齐（上边距 32px），不居中：起手式随 Profile 目录晚到时只是在下面多出一块，头像与名字不动。最近对话与“查看全部”都不画。

## 交互

- 点卡片发 `select`，带会话 id。
- 点“查看全部”发 `open-sessions`；`canOpenSessions` 为假时不画它。
- 点一条指令发 `starter`，带指令全文；视图把它交给宿主（`composer.fill`）并聚焦输入框。
- `blocked` 给了（会话不能发言）：起手式 `aria-disabled`、点了不发 `starter`，悬停写 `blocked.reason`（为空时写指令全文，不挂空提示）。`blocked.actions` 非空时（岗位不可用、已归档）“试试这些”标题行右边的“点击填入输入框”换成这些按钮（`data-welcome-action`），点了发 `act`，带动作 id，视图转成 `availability.act`；`actions` 为空时（打开失败）右边什么也不画，恢复动作只在输入框上方的提示条里有一份。视图只在 `profile-unavailable`、`archived`、`load-error` 三种状态给 `blocked`；`unselected`、`empty` 是没有会话可发言的宿主用的，第一屏与改动前相同，起手式照常可点。

## 数据

```ts
type AgentWelcomeView = {
    /** 欢迎的标题；不给时写“开始一段对话”。宿主写自己的品牌（NeuroBook 写“NeuroBook 创作工作区”）。 */
    title?: string;
    /** 最近对话，最近的在前；只显示前 3 条。空数组时这一块不画。 */
    recent: ReadonlyArray<{id: string; title: string; at: number}>;
    /** “查看全部（N）”的 N。 */
    total: number;
    /** 开场指令；只显示前 3 条。空数组时这一块不画。 */
    starters: ReadonlyArray<{text: string; icon?: string}>;
};

type AgentWelcomeProps = {
    welcome: AgentWelcomeView;
    /** 卡片的时间按它算，同视图的 `ctx.now`。 */
    now: number;
    /** 有会话列表可开（视图有 `sessions` 插槽）。 */
    canOpenSessions: boolean;
    /** 有归属的会话的身份（`ctx.session.identity`）：给了就画头像与名字、不画最近对话。 */
    identity?: {name: string; avatar?: string};
    /** 会话不能发言时：起手式的悬停原因与恢复动作；`null` 或不给表示可以发言。 */
    blocked?: {reason: string; actions: ReadonlyArray<{id: string; label: string}>} | null;
};

type AgentWelcomeEmits = {
    (e: "select", sessionId: string): void;
    (e: "open-sessions"): void;
    (e: "starter", text: string): void;
    (e: "act", id: string): void;
};
```

没有插槽、没有 expose；attrs 落在根 `section` 上。

## 状态

- 欢迎下面那句说明随内容变：有最近对话时“从最近对话继续写，或试试下面的指令”，只有最近对话时“从最近对话继续写，或在下面输入”，只有指令时“在下面输入，或试试下面的指令”，都没有时“在下面输入，开始一段对话”；有 `identity` 时“和{名字}说点什么，或点一条试试”，没有指令或起手式点不了（`blocked`）时“和{名字}说点什么”。说明按实际画出的内容判断：最近对话只在组件里过滤一次（有 `identity` 时为空），列表、“查看全部”与说明读同一个值。
- 加载中、第一屏、消息流之间保持直接替换，不过渡（首次显示不播入场，第一屏与消息流在同一条 `v-if` 链里，不是换页）。
- 第一屏内部的状态变化有过渡，都只淡入淡出、取 `--motion-fast` 与 `--ease-layout`、不位移（所以减弱动效下也保留）：起手式在第一屏出现之后才到时整块淡入；起手式可点与不可点之间 `opacity` 渐变；“点击填入输入框”与恢复按钮在同一位置先淡出再淡入（起手式的标题行设了与按钮同高的最小高度，互换时下面的列表不位移）；头像读不出来时换成徽章、说明文字随状态更换也各自淡出再淡入。首次显示不播（`Transition` 不设 `appear`）。
- 会话标题为空写“未命名会话”。

## 不支持

不取数、不刷新：最近对话由宿主取好给它。不显示已归档的、子会话（宿主不给）。指令文字不翻译，Profile 声明里写什么就显示什么。

## 隐藏通道理由

- `state:inject`：经 `useAgentText` 读翻译端口取界面文字，与视图的其它零件相同。
