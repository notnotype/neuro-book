---
标签: [state:local, state:inject]
别名: ["对话轮次", "Turn"]
---

# AgentConversationTurn

分轮视图里的一轮：一条用户消息，加上 Agent 一侧按时间顺序排列的内容，对话气泡版式：角色行在上，内容缩进到角色名下。它用 `buildTurn` 把消息分成三层：常显层（Agent 说出的 content、人机交互控件、信息条目）、默认折叠的思维链、轮末汇总（改动文件与用量）。已结束的轮次再整轮收起：翻看历史时只看到最终回复和改动文件，过程收成一行。

## 布局

两个说话者版式相同：上面一行角色行，下面缩进 24px 的内容。角色行依次是小头像、大写角色名、附加信息，右端是常显的消息操作条（有多个分支时分支切换在最前）；头像与名称取自注册表的“角色”扩展点。

- 用户：附加信息为时间，还在发送时加转圈和“发送中”；下面是带淡强调色的气泡，内容由 `AgentUserContent` 画（文字、附件与“仅显示预览”）。宿主注入的 `promptBareness` 判这条消息“只有表情”（没有附件、正文没被省略时才问）时不画气泡，内容直接放在气泡的位置（左缩进同气泡、字号同气泡）。投递状态未知时气泡下面是 `AgentDeliveryNotice`。
- Agent：
  - 角色行附加信息为模型、时间，运行中加转圈和状态标签（等待回答、出错、已停止也在这里）。操作条作用于结果所在的消息（最终回复，或宿主声明为结果的节点所在的消息；复制在后一种情况发 `tool.copy`），没有结果时不显示。消息宽度不超过 400px 时不显示时间，模型名截断但至少露出开头几个字。
  - 内容分“过程”和“结果”。结果是末尾连续的最终回复与错误，其余都是过程；结果之间夹着的信息条目与没有文字的消息的附注留在结果里，分隔线移到轮末汇总下方。结果工具被退回的那几次（出错、参数无效、运行结束时还没有结果）是过程里思维链的一行，全部被退回时这一轮没有结果。每个块由 `AgentTurnBlock` 画出。
  - 运行中与等待回答时，过程按时间顺序全部显示：思维链摘要行、运行中的中间 content、人机交互控件、信息条目、steer 等。
  - 已结束（完成、出错、被停止）时，过程收成一行整轮摘要“过程 · 14 次操作 · 读了 7 个文件，改了 2 个”（失败时末尾加危险色“1 次失败”），下面只有结果。点击展开后，过程挂在从摘要图标垂下的竖线上，缩进一级。文案由 `process-summary.ts` 生成。最新一轮出错或被停止时默认展开，其余默认收起。
  - 被停止时末尾显示“已停止”。
  - 轮末汇总一行：左边是改动文件条 `AgentFileChanges`（一排文件小标签，没改文件不显示），右边是用量（用时、tokens、输入、输出、缓存读取与费用，悬停显示明细）；同一行放不下时用量折到下一行靠右。
- 最终回复之后的分隔线放在轮末汇总下方。一轮中途的分隔线（`processDividers`：压缩、重取开场、清空上下文等）在整轮收起时也显示，放在整轮摘要行与结果之间；展开时它们就在过程里，不重复。
- 对话里还没有轮次时的分隔线（`leading`：空对话里先重取开场、清空上下文）单独成行，放在最前面，不画 Agent 的角色行与整轮摘要；只有这些线时这一轮没有 Agent 一侧。
- 开头不完整的轮次（用户消息在尚未加载的历史里）直接从 Agent 一侧开始；“更早的内容”由对话视图顶部的历史行表示。

## 交互

- 点击整轮摘要展开或收起过程；手动操作过的轮次不再跟随自动规则。
- 运行结束、整轮自动收起时，键盘焦点若在被收起的过程里，移到整轮摘要行。
- 投递状态未知的用户消息与 steer：“重新发送”发出 `message.resend`，“移除”发出 `message.dismiss`。

## 样式变量

- `--nb-agent-block-indent`：内容相对角色行的缩进，在根上声明为 24px（16px 头像加 8px 间距）；整轮展开时过程容器里改成 10px。`AgentTurnBlock`、`AgentChainBlock` 读它。
- `--nb-agent-markdown-color`、`--nb-agent-markdown-size`：见 `AgentMarkdown`。

## 数据

```ts
type AgentConversationTurnProps = {
    /** 这一轮的消息，必填；由 splitIntoTurnGroups 切出，第一条是普通用户消息或开场内容。 */
    messages: readonly MessageView[];
    /** 对话视图的 ctx，必填；读取运行状态、历史、Workflow、分支、会话与交互许可，node 组件也会拿到它。 */
    ctx: AgentConversationContext;
    /** 必填；回复里 Markdown 的图片经 resolveMarkdownAsset 换算，附件经 resolveAttachmentUrl 显示。 */
    services: AgentConversationServices;
    /** 必填；角色、工具渲染器与消息操作从这里取。 */
    registry: AgentViewRegistry;
    /** 是否最新一轮，必填；最新一轮跟随运行状态。 */
    latest: boolean;
    /** 是否第一轮，必填；历史未加载完时第一轮可能开头不完整，此时不计算用时。 */
    first: boolean;
    /** 对话视图的 processDisclosure；"live" 时运行中与等待回答的这一轮里思维链与工具组默认展开。默认 "collapsed"。 */
    processDisclosure?: "collapsed" | "live";
};

type AgentConversationTurnEmits = {
    /** 用户意图，原样转交宿主。 */
    (e: "action", action: ViewAction): void;
};
```

没有插槽和 expose。未声明的 attribute、`class` 与 `style` 落到根节点。

## 隐藏通道理由

`state:local`：整轮是否被手动展开或收起（未操作时跟随默认规则，所以运行结束时自动收起）。块内的展开状态由 `AgentTurnBlock` 自持。父组件用含会话 id 的 key 挂载每一轮，切换会话时这些状态随组件一起重建；开头不完整的轮次补上用户消息后沿用原来的 key，状态不丢。
